import { clsx } from 'clsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GRID,
  distanceToSegment,
  pointKey,
  rectFromPoints,
  rectsIntersect,
  routeOrthogonal,
  snapToGrid,
  type Point,
  type Rect,
} from '@/schematic/geometry';
import { extractNetlist, placedPins } from '@/schematic/netlist';
import { symbolPinPositions } from '@/schematic/netlist';
import type { Schematic } from '@/schematic/types';
import { EmptyCanvasHint } from './EmptyCanvasHint';
import { useEditor } from './store';
import { SymbolView, type SymbolLiveState } from './SymbolView';

export interface CanvasOverlay {
  /** Live state per symbol id — brightness, readouts, error highlighting. */
  symbolStates?: Record<string, SymbolLiveState>;
  /** Net voltages used to colour wires while a simulation runs. */
  netVoltages?: Record<string, number>;
  /** Symbol ids to flag as the cause of an error. */
  problemIds?: string[];
}

interface Props {
  overlay?: CanvasOverlay;
  /** Called when a component is clicked in a way that toggles it (switch, button). */
  onInteract?: (symbolId: string) => void;
  className?: string;
}

type DragMode =
  | { kind: 'none' }
  | { kind: 'pan'; startClient: Point; startViewport: Point }
  | { kind: 'select'; origin: Point; current: Point; additive: boolean }
  | { kind: 'move'; last: Point }
  | { kind: 'wire'; start: Point; current: Point; preferHorizontal: boolean };

/**
 * The schematic canvas.
 *
 * Rendered as SVG rather than a bitmap canvas: symbols stay crisp at any zoom,
 * every element is a real DOM node that can be hit-tested and made focusable,
 * and exporting a schematic to a vector image needs no second renderer.
 */
export function Canvas({ overlay, onInteract, className }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [drag, setDrag] = useState<DragMode>({ kind: 'none' });
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<Point>({ x: 0, y: 0 });

  const schematic = useEditor((state) => state.schematic);
  const selectedIds = useEditor((state) => state.selectedIds);
  const tool = useEditor((state) => state.tool);
  const placingKind = useEditor((state) => state.placingKind);
  const viewport = useEditor((state) => state.viewport);
  const store = useEditor;

  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Track the container's size so the viewBox always matches the pixel area.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) setSize({ width: box.width, height: box.height });
    });
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, []);

  const toCanvas = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: viewport.x + (clientX - rect.left) / viewport.zoom,
        y: viewport.y + (clientY - rect.top) / viewport.zoom,
      };
    },
    [viewport],
  );

  const connectivity = useMemo(() => extractNetlist(schematic), [schematic]);
  const pins = useMemo(() => placedPins(schematic), [schematic]);
  const pinKeys = useMemo(() => new Set(pins.map((pin) => pointKey(pin.position))), [pins]);

  /** Nearest pin or wire vertex within snapping distance, for wire drawing. */
  const snapTarget = useCallback(
    (position: Point): Point => {
      const snapped = { x: snapToGrid(position.x), y: snapToGrid(position.y) };
      if (pinKeys.has(pointKey(snapped))) return snapped;
      return snapped;
    },
    [pinKeys],
  );

  // ─── Pointer handling ──────────────────────────────────────────────────────

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button === 1 || (event.button === 0 && event.altKey)) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({
        kind: 'pan',
        startClient: { x: event.clientX, y: event.clientY },
        startViewport: { x: viewport.x, y: viewport.y },
      });
      return;
    }
    if (event.button !== 0) return;

    const position = toCanvas(event.clientX, event.clientY);
    const snapped = snapTarget(position);
    event.currentTarget.setPointerCapture(event.pointerId);

    if (tool === 'place' && placingKind) {
      store.getState().addSymbol(placingKind, snapped);
      // Stay armed when shift is held, so a row of resistors is one gesture.
      if (!event.shiftKey) store.getState().setTool('select');
      return;
    }

    if (tool === 'junction') {
      store.getState().addJunctionAt(snapped);
      return;
    }

    if (tool === 'wire') {
      setDrag({ kind: 'wire', start: snapped, current: snapped, preferHorizontal: true });
      return;
    }

    const hit = findAt(schematic, position, viewport.zoom);

    if (tool === 'erase') {
      if (hit) store.getState().deleteById(hit);
      return;
    }

    if (hit) {
      if (event.shiftKey) {
        store.getState().toggleSelected(hit);
      } else if (!selected.has(hit)) {
        store.getState().select([hit]);
      }
      store.getState().beginInteraction();
      setDrag({ kind: 'move', last: snapped });
      return;
    }

    if (!event.shiftKey) store.getState().clearSelection();
    setDrag({ kind: 'select', origin: position, current: position, additive: event.shiftKey });
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const position = toCanvas(event.clientX, event.clientY);
    setCursor({ x: snapToGrid(position.x), y: snapToGrid(position.y) });

    switch (drag.kind) {
      case 'pan': {
        const dx = (event.clientX - drag.startClient.x) / viewport.zoom;
        const dy = (event.clientY - drag.startClient.y) / viewport.zoom;
        store.getState().setViewport({
          x: drag.startViewport.x - dx,
          y: drag.startViewport.y - dy,
        });
        break;
      }
      case 'select':
        setDrag({ ...drag, current: position });
        break;
      case 'move': {
        const snapped = snapTarget(position);
        const dx = snapped.x - drag.last.x;
        const dy = snapped.y - drag.last.y;
        if (dx !== 0 || dy !== 0) {
          store.getState().moveSelection(dx, dy);
          setDrag({ kind: 'move', last: snapped });
        }
        break;
      }
      case 'wire': {
        const snapped = snapTarget(position);
        // Follow the dominant direction of travel so the corner turns the way
        // the hand is moving rather than always the same way.
        const preferHorizontal =
          Math.abs(snapped.x - drag.start.x) >= Math.abs(snapped.y - drag.start.y);
        setDrag({ ...drag, current: snapped, preferHorizontal });
        break;
      }
      case 'none': {
        if (tool === 'select' || tool === 'erase') {
          setHoverId(findAt(schematic, position, viewport.zoom));
        } else if (hoverId) {
          setHoverId(null);
        }
        break;
      }
    }
  };

  const handlePointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    event.currentTarget.releasePointerCapture(event.pointerId);

    switch (drag.kind) {
      case 'select': {
        const rect = rectFromPoints(drag.origin, drag.current);
        // A click with no movement is a click, not an empty marquee.
        if (rect.width > 3 || rect.height > 3) {
          store.getState().select(idsWithin(schematic, rect), drag.additive);
        }
        break;
      }
      case 'move':
        store.getState().endInteraction();
        break;
      case 'wire': {
        const points = routeOrthogonal(drag.start, drag.current, drag.preferHorizontal);
        if (
          points.length >= 2 &&
          (drag.start.x !== drag.current.x || drag.start.y !== drag.current.y)
        ) {
          store.getState().addWire(points);
        }
        break;
      }
      default:
        break;
    }

    setDrag({ kind: 'none' });
  };

  const handleDoubleClick = (event: React.MouseEvent<SVGSVGElement>) => {
    const position = toCanvas(event.clientX, event.clientY);
    const hit = findAt(schematic, position, viewport.zoom);
    if (hit && onInteract) onInteract(hit);
  };

  const handleWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    if (event.ctrlKey || event.metaKey || !event.shiftKey) {
      const focus = toCanvas(event.clientX, event.clientY);
      store.getState().zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12, focus);
    } else {
      store.getState().setViewport({
        x: viewport.x + event.deltaX / viewport.zoom,
        y: viewport.y + event.deltaY / viewport.zoom,
      });
    }
  };

  // ─── Keyboard shortcuts ────────────────────────────────────────────────────

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // Never steal keys from a field the user is typing in.
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (target?.isContentEditable) return;

      const state = store.getState();
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) state.redo();
        else state.undo();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        state.redo();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        state.selectAll();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'c') {
        state.copySelection();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'x') {
        state.cutSelection();
        return;
      }
      if (modifier && event.key.toLowerCase() === 'v') {
        state.paste(cursor);
        return;
      }

      switch (event.key) {
        case 'Delete':
        case 'Backspace':
          event.preventDefault();
          state.deleteSelection();
          break;
        case 'r':
        case 'R':
          state.rotateSelection(event.shiftKey ? -1 : 1);
          break;
        case 'm':
        case 'M':
          state.mirrorSelection();
          break;
        case 'w':
        case 'W':
          state.setTool('wire');
          break;
        case 'v':
        case 'V':
          state.setTool('select');
          break;
        case 'Escape':
          state.setTool('select');
          state.clearSelection();
          setDrag({ kind: 'none' });
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store, cursor]);

  // ─── Render ────────────────────────────────────────────────────────────────

  const viewBox = `${viewport.x} ${viewport.y} ${size.width / viewport.zoom} ${size.height / viewport.zoom}`;
  const gridVisible = viewport.zoom > 0.45;

  const wirePoints =
    drag.kind === 'wire' ? routeOrthogonal(drag.start, drag.current, drag.preferHorizontal) : null;

  const marquee: Rect | null =
    drag.kind === 'select' ? rectFromPoints(drag.origin, drag.current) : null;

  const junctionPoints = useMemo(() => {
    const explicit = schematic.junctions.map((junction) => junction.position);
    return [...explicit, ...connectivity.impliedJunctions];
  }, [schematic.junctions, connectivity.impliedJunctions]);

  return (
    <div
      ref={containerRef}
      className={clsx('relative h-full w-full overflow-hidden bg-surface-0', className)}
    >
      <svg
        ref={svgRef}
        viewBox={viewBox}
        className={clsx(
          'h-full w-full touch-none',
          tool === 'wire' && 'cursor-crosshair',
          tool === 'place' && 'cursor-copy',
          tool === 'erase' && 'cursor-not-allowed',
          drag.kind === 'pan' && 'cursor-grabbing',
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        role="application"
        aria-label="Circuit canvas"
      >
        <defs>
          <pattern id="grid-dots" width={GRID} height={GRID} patternUnits="userSpaceOnUse">
            <circle cx={0} cy={0} r={0.6} className="fill-ink-faint" opacity={0.55} />
          </pattern>
        </defs>

        {gridVisible && (
          <rect
            x={viewport.x}
            y={viewport.y}
            width={size.width / viewport.zoom}
            height={size.height / viewport.zoom}
            fill="url(#grid-dots)"
          />
        )}

        {/* Origin crosshair, so students have a fixed reference on a blank sheet. */}
        <g className="stroke-ink-faint" opacity={0.35} strokeWidth={1}>
          <line x1={-20} y1={0} x2={20} y2={0} />
          <line x1={0} y1={-20} x2={0} y2={20} />
        </g>

        {/* Wires */}
        <g>
          {schematic.wires.map((wire) => {
            const net = connectivity.netAtPoint.get(pointKey(wire.points[0]));
            const voltage = net ? overlay?.netVoltages?.[net] : undefined;
            return (
              <polyline
                key={wire.id}
                data-wire-id={wire.id}
                points={wire.points.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                strokeWidth={selected.has(wire.id) ? 3 : 2}
                strokeLinecap="round"
                strokeLinejoin="round"
                stroke={
                  selected.has(wire.id)
                    ? 'rgb(var(--accent))'
                    : voltage !== undefined
                      ? voltageColour(voltage, overlay?.netVoltages)
                      : 'rgb(var(--wire))'
                }
                className={clsx(hoverId === wire.id && 'opacity-80')}
              />
            );
          })}
        </g>

        {/* Junction dots */}
        <g>
          {junctionPoints.map((position, index) => (
            <circle
              key={`${position.x},${position.y},${index}`}
              cx={position.x}
              cy={position.y}
              r={3.4}
              className="fill-ink"
            />
          ))}
        </g>

        {/* Symbols */}
        <g>
          {schematic.symbols.map((symbol) => (
            <SymbolView
              key={symbol.id}
              symbol={symbol}
              selected={selected.has(symbol.id)}
              hovered={hoverId === symbol.id}
              live={{
                ...overlay?.symbolStates?.[symbol.id],
                problem: overlay?.problemIds?.includes(symbol.id),
              }}
            />
          ))}
        </g>

        {/* Annotations */}
        <g>
          {schematic.annotations.map((annotation) => (
            <text
              key={annotation.id}
              x={annotation.position.x}
              y={annotation.position.y}
              fontSize={annotation.size ?? 12}
              className={clsx(
                'select-none',
                selected.has(annotation.id) ? 'fill-accent' : 'fill-ink-muted',
              )}
            >
              {annotation.text}
            </text>
          ))}
        </g>

        {/* Unconnected pin markers — a gentle nudge, not an error */}
        <g>
          {connectivity.danglingPins.map((pin, index) => (
            <circle
              key={index}
              cx={pin.position.x}
              cy={pin.position.y}
              r={4}
              fill="none"
              className="stroke-warn"
              strokeWidth={1.4}
              opacity={0.8}
            />
          ))}
        </g>

        {/* Wire being drawn */}
        {wirePoints && (
          <polyline
            points={wirePoints.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            className="stroke-accent"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
        )}

        {/* Marquee selection */}
        {marquee && (
          <rect
            x={marquee.x}
            y={marquee.y}
            width={marquee.width}
            height={marquee.height}
            className="fill-accent/10 stroke-accent"
            strokeWidth={1}
            strokeDasharray="4 3"
          />
        )}

        {/* Cursor crosshair while drawing */}
        {(tool === 'wire' || tool === 'place' || tool === 'junction') && (
          <circle cx={cursor.x} cy={cursor.y} r={3} className="fill-accent" opacity={0.7} />
        )}
      </svg>

      {schematic.symbols.length === 0 && schematic.wires.length === 0 && <EmptyCanvasHint />}

      <div className="pointer-events-none absolute bottom-2 right-3 select-none text-[11px] text-ink-faint tabular">
        {cursor.x}, {cursor.y} · {Math.round(viewport.zoom * 100)}%
      </div>
    </div>
  );
}

/** Colours a wire by its potential, blue for low through red for high. */
function voltageColour(voltage: number, all?: Record<string, number>): string {
  let maximum = 1;
  if (all) {
    for (const value of Object.values(all)) maximum = Math.max(maximum, Math.abs(value));
  }
  const normalised = Math.max(-1, Math.min(1, voltage / maximum));
  if (normalised >= 0) {
    const mix = normalised;
    return `rgb(${Math.round(120 + 135 * mix)}, ${Math.round(160 - 100 * mix)}, ${Math.round(230 - 160 * mix)})`;
  }
  const mix = -normalised;
  return `rgb(${Math.round(120 - 60 * mix)}, ${Math.round(160 + 40 * mix)}, ${Math.round(230 - 30 * mix)})`;
}

/** Topmost item at a canvas position, symbols first then wires. */
function findAt(schematic: Schematic, position: Point, zoom: number): string | null {
  const tolerance = Math.max(4, 8 / zoom);

  // Later symbols are drawn on top, so search back to front.
  for (let i = schematic.symbols.length - 1; i >= 0; i--) {
    const symbol = schematic.symbols[i];
    const pins = symbolPinPositions(symbol);
    const extent = pins.length > 0 ? 34 : 24;
    if (
      Math.abs(position.x - symbol.position.x) <= extent &&
      Math.abs(position.y - symbol.position.y) <= extent
    ) {
      return symbol.id;
    }
  }

  for (let i = schematic.wires.length - 1; i >= 0; i--) {
    const wire = schematic.wires[i];
    for (let j = 1; j < wire.points.length; j++) {
      if (distanceToSegment(position, wire.points[j - 1], wire.points[j]) <= tolerance) {
        return wire.id;
      }
    }
  }

  for (const annotation of schematic.annotations) {
    if (
      Math.abs(position.x - annotation.position.x) <= 60 &&
      Math.abs(position.y - annotation.position.y) <= 14
    ) {
      return annotation.id;
    }
  }

  return null;
}

/** Ids of everything fully or partly inside a marquee rectangle. */
function idsWithin(schematic: Schematic, rect: Rect): string[] {
  const ids: string[] = [];

  for (const symbol of schematic.symbols) {
    const box: Rect = {
      x: symbol.position.x - 30,
      y: symbol.position.y - 30,
      width: 60,
      height: 60,
    };
    if (rectsIntersect(box, rect)) ids.push(symbol.id);
  }

  for (const wire of schematic.wires) {
    if (
      wire.points.some(
        (p) =>
          p.x >= rect.x &&
          p.x <= rect.x + rect.width &&
          p.y >= rect.y &&
          p.y <= rect.y + rect.height,
      )
    ) {
      ids.push(wire.id);
    }
  }

  for (const junction of schematic.junctions) {
    const { x, y } = junction.position;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      ids.push(junction.id);
    }
  }

  for (const annotation of schematic.annotations) {
    const { x, y } = annotation.position;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      ids.push(annotation.id);
    }
  }

  return ids;
}
