import { clsx } from 'clsx';
import { formatValue } from '@engine/math/units';
import { componentDefinition } from '@/schematic/library';
import { boundsOfShapes } from '@/schematic/shapes';
import type { SchematicSymbol } from '@/schematic/types';
import { Shapes } from './ShapeView';

export interface SymbolLiveState {
  /** 0…1 emitted-light level, for LEDs and lamps. */
  brightness?: number;
  /** Display colour for an illuminated part. */
  glowColour?: string;
  /** Text drawn in place of the value, e.g. a meter reading. */
  readout?: string;
  /** Highlights the part as the source of an error. */
  problem?: boolean;
  /** Per-segment levels for a seven-segment display. */
  segments?: number[];
}

interface Props {
  symbol: SchematicSymbol;
  selected?: boolean;
  hovered?: boolean;
  live?: SymbolLiveState;
  /** Draw pin dots. Off for palette thumbnails and print output. */
  showPins?: boolean;
  showLabels?: boolean;
}

const LED_GLOW: Record<string, string> = {
  red: '#ef4444',
  orange: '#fb923c',
  yellow: '#facc15',
  green: '#4ade80',
  blue: '#60a5fa',
  white: '#f8fafc',
  infrared: '#7f1d1d',
};

/**
 * Draws one placed component.
 *
 * Mirroring is applied inside the rotation so the transform matches
 * `transformPoint` exactly — if these two ever disagreed, pins would render in
 * one place and connect in another, which is the worst class of bug this
 * editor could have.
 */
export function SymbolView({
  symbol,
  selected = false,
  hovered = false,
  live,
  showPins = true,
  showLabels = true,
}: Props) {
  const definition = componentDefinition(symbol.kind);
  if (!definition) return null;

  const placement = labelPlacement(symbol);
  const transform = `translate(${symbol.position.x} ${symbol.position.y}) rotate(${symbol.rotation}) scale(${symbol.mirrored ? -1 : 1} 1)`;

  const valueText = describeValue(symbol);
  const readout = live?.readout;

  const glow =
    live?.brightness && live.brightness > 0.02
      ? (live.glowColour ?? LED_GLOW[String(symbol.params.colour ?? 'red')] ?? '#fbbf24')
      : null;

  return (
    <g
      data-symbol-id={symbol.id}
      className={clsx(
        'transition-colors',
        live?.problem
          ? 'text-danger'
          : selected
            ? 'text-accent'
            : hovered
              ? 'text-ink'
              : 'text-ink-muted',
      )}
    >
      <g transform={transform} stroke="currentColor" fill="none">
        {/* A transparent hit area makes thin symbols comfortable to click. */}
        <rect
          x={-42}
          y={-42}
          width={84}
          height={84}
          fill="transparent"
          stroke="none"
          pointerEvents="all"
        />

        {glow && (
          <circle
            cx={0}
            cy={0}
            r={14 + 10 * (live?.brightness ?? 0)}
            fill={glow}
            stroke="none"
            opacity={0.15 + 0.4 * (live?.brightness ?? 0)}
            pointerEvents="none"
          />
        )}

        <g style={glow ? { color: glow } : undefined}>
          <Shapes shapes={definition.shapes} />
        </g>

        {live?.segments && <SevenSegmentOverlay levels={live.segments} />}

        {showPins &&
          definition.pins.map((pin, index) => (
            <circle
              key={index}
              cx={pin.position.x}
              cy={pin.position.y}
              r={2.6}
              className="fill-current"
              stroke="none"
              opacity={0.75}
            />
          ))}
      </g>

      {showLabels && placement && (
        <g
          transform={`translate(${symbol.position.x} ${symbol.position.y})`}
          className="pointer-events-none select-none"
          fill="currentColor"
          stroke="none"
        >
          <text
            x={placement.x}
            y={placement.refY}
            fontSize={10}
            textAnchor={placement.anchor}
            className="font-medium"
          >
            {symbol.ref}
          </text>
          {(readout ?? (!symbol.hideValue && valueText)) && (
            <text
              x={placement.x}
              y={placement.valueY}
              fontSize={10}
              textAnchor={placement.anchor}
              className={clsx('tabular', readout && 'fill-accent font-medium')}
            >
              {readout ?? valueText}
            </text>
          )}
        </g>
      )}
    </g>
  );
}

interface LabelPlacement {
  x: number;
  refY: number;
  valueY: number;
  anchor: 'start' | 'middle' | 'end';
}

/** Local-frame extents, computed once per component kind. */
const BOUNDS_CACHE = new Map<string, ReturnType<typeof boundsOfShapes>>();

function definitionBounds(kind: string, shapes: Parameters<typeof boundsOfShapes>[0]) {
  let bounds = BOUNDS_CACHE.get(kind);
  if (!bounds) {
    bounds = boundsOfShapes(shapes);
    BOUNDS_CACHE.set(kind, bounds);
  }
  return bounds;
}

/**
 * Decides where a symbol's reference and value text should sit.
 *
 * The choice follows the symbol's real extent after rotation: a tall symbol
 * gets its labels to the side, a wide one gets them above and below. Placing
 * text without consulting the geometry is how a battery ends up with `9 V`
 * printed across its own plates.
 */
export function labelPlacement(symbol: SchematicSymbol): LabelPlacement | null {
  const definition = componentDefinition(symbol.kind);
  if (!definition) return null;
  // A ground symbol is unambiguous on sight and appears many times per sheet;
  // labelling every one adds clutter and no information.
  if (symbol.kind === 'ground') return null;

  const local = definitionBounds(symbol.kind, definition.shapes);
  const swap = symbol.rotation === 90 || symbol.rotation === 270;

  const halfWidth = swap
    ? Math.max(Math.abs(local.minY), Math.abs(local.maxY))
    : Math.max(Math.abs(local.minX), Math.abs(local.maxX));
  const halfHeight = swap
    ? Math.max(Math.abs(local.minX), Math.abs(local.maxX))
    : Math.max(Math.abs(local.minY), Math.abs(local.maxY));

  if (halfHeight > halfWidth) {
    // Taller than wide — stack the labels down the right-hand side.
    return { x: halfWidth + 8, refY: -3, valueY: 11, anchor: 'start' };
  }
  return { x: 0, refY: -halfHeight - 8, valueY: halfHeight + 16, anchor: 'middle' };
}

/** The value annotation printed beside a symbol, e.g. `4.7 kΩ`. */
export function describeValue(symbol: SchematicSymbol): string {
  const definition = componentDefinition(symbol.kind);
  if (!definition?.valueParam) return '';

  const raw = symbol.params[definition.valueParam];
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'boolean') return raw ? 'on' : 'off';
  if (typeof raw === 'string') return raw;
  return formatValue(raw, { unit: definition.valueUnit ?? '' });
}

/** Segment layout for the seven-segment display, in the symbol's local frame. */
const SEGMENT_PATHS = [
  'M -10 -20 h 20', // a
  'M 12 -18 v 16', // b
  'M 12 2 v 16', // c
  'M -10 20 h 20', // d
  'M -12 2 v 16', // e
  'M -12 -18 v 16', // f
  'M -10 0 h 20', // g
];

function SevenSegmentOverlay({ levels }: { levels: number[] }) {
  return (
    <g strokeLinecap="round" strokeWidth={4}>
      {SEGMENT_PATHS.map((d, index) => (
        <path
          key={index}
          d={d}
          stroke="#ef4444"
          opacity={0.12 + 0.88 * Math.min(1, levels[index] ?? 0)}
          fill="none"
        />
      ))}
      <circle cx={20} cy={18} r={2.5} fill="#ef4444" opacity={0.12 + 0.88 * (levels[7] ?? 0)} />
    </g>
  );
}
