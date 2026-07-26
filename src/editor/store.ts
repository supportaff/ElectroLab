import type { DeviceKind, ParamValue } from '@engine/model/netlist';
import { create } from 'zustand';
import {
  boundsOf,
  nextRotation,
  pointKey,
  snapToGrid,
  type Point,
  type Rotation,
} from '@/schematic/geometry';
import { componentDefinition, defaultParams } from '@/schematic/library';
import { symbolPinPositions } from '@/schematic/netlist';
import {
  createId,
  emptySchematic,
  nextReference,
  type Annotation,
  type Junction,
  type Schematic,
  type SchematicSymbol,
  type Wire,
} from '@/schematic/types';

export type Tool = 'select' | 'wire' | 'place' | 'text' | 'junction' | 'erase';

export interface Viewport {
  /** Canvas coordinate at the top-left of the visible area. */
  x: number;
  y: number;
  zoom: number;
}

/** Everything that can be undone lives in the schematic; nothing else does. */
const HISTORY_LIMIT = 100;

export interface EditorState {
  schematic: Schematic;
  selectedIds: string[];
  tool: Tool;
  /** Component armed for placement while `tool` is `place`. */
  placingKind: DeviceKind | null;
  viewport: Viewport;
  past: Schematic[];
  future: Schematic[];
  clipboard: { symbols: SchematicSymbol[]; wires: Wire[] } | null;
  /** Set while a drag is in progress so intermediate states are not recorded. */
  interacting: boolean;

  // Document
  loadSchematic: (schematic: Schematic) => void;
  newSchematic: (name?: string) => void;
  renameSchematic: (name: string) => void;

  // Tools
  setTool: (tool: Tool) => void;
  armComponent: (kind: DeviceKind | null) => void;

  // Editing
  addSymbol: (kind: DeviceKind, position: Point) => string | null;
  updateSymbol: (id: string, patch: Partial<SchematicSymbol>) => void;
  setParam: (id: string, key: string, value: ParamValue) => void;
  addWire: (points: Point[]) => void;
  addJunctionAt: (position: Point) => void;
  addAnnotation: (position: Point, text: string) => void;
  moveSelection: (dx: number, dy: number) => void;
  rotateSelection: (direction?: 1 | -1) => void;
  mirrorSelection: () => void;
  deleteSelection: () => void;
  deleteById: (id: string) => void;

  // Selection
  select: (ids: string[], additive?: boolean) => void;
  toggleSelected: (id: string) => void;
  clearSelection: () => void;
  selectAll: () => void;

  // Clipboard
  copySelection: () => void;
  cutSelection: () => void;
  paste: (at?: Point) => void;

  // History
  beginInteraction: () => void;
  endInteraction: () => void;
  undo: () => void;
  redo: () => void;

  // Viewport
  setViewport: (viewport: Partial<Viewport>) => void;
  zoomBy: (factor: number, focus?: Point) => void;
  zoomToFit: (width: number, height: number) => void;
  resetView: () => void;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 6;

function withHistory(state: EditorState, next: Schematic): Partial<EditorState> {
  return {
    schematic: next,
    past: [...state.past, state.schematic].slice(-HISTORY_LIMIT),
    future: [],
  };
}

export const useEditor = create<EditorState>((set, get) => ({
  schematic: emptySchematic(),
  selectedIds: [],
  tool: 'select',
  placingKind: null,
  viewport: { x: -400, y: -300, zoom: 1 },
  past: [],
  future: [],
  clipboard: null,
  interacting: false,

  loadSchematic: (schematic) =>
    set({ schematic, selectedIds: [], past: [], future: [], tool: 'select', placingKind: null }),

  newSchematic: (name) =>
    set({
      schematic: emptySchematic(name),
      selectedIds: [],
      past: [],
      future: [],
      tool: 'select',
      placingKind: null,
    }),

  renameSchematic: (name) => set((state) => withHistory(state, { ...state.schematic, name })),

  setTool: (tool) => set({ tool, placingKind: tool === 'place' ? get().placingKind : null }),

  armComponent: (kind) => set({ placingKind: kind, tool: kind ? 'place' : 'select' }),

  addSymbol: (kind, position) => {
    const definition = componentDefinition(kind);
    if (!definition) return null;

    const state = get();
    const symbol: SchematicSymbol = {
      id: createId('sym'),
      kind,
      ref: nextReference(state.schematic, definition.refPrefix),
      position: { x: snapToGrid(position.x), y: snapToGrid(position.y) },
      rotation: 0,
      mirrored: false,
      params: defaultParams(kind),
    };

    set(
      withHistory(state, {
        ...state.schematic,
        symbols: [...state.schematic.symbols, symbol],
      }),
    );
    set({ selectedIds: [symbol.id] });
    return symbol.id;
  },

  updateSymbol: (id, patch) =>
    set((state) => {
      const next = {
        ...state.schematic,
        symbols: state.schematic.symbols.map((symbol) =>
          symbol.id === id ? { ...symbol, ...patch } : symbol,
        ),
      };
      return state.interacting ? { schematic: next } : withHistory(state, next);
    }),

  setParam: (id, key, value) =>
    set((state) => {
      const next = {
        ...state.schematic,
        symbols: state.schematic.symbols.map((symbol) =>
          symbol.id === id ? { ...symbol, params: { ...symbol.params, [key]: value } } : symbol,
        ),
      };
      return state.interacting ? { schematic: next } : withHistory(state, next);
    }),

  addWire: (points) => {
    const cleaned = simplifyPolyline(points);
    if (cleaned.length < 2) return;
    set((state) =>
      withHistory(state, {
        ...state.schematic,
        wires: [...state.schematic.wires, { id: createId('w'), points: cleaned }],
      }),
    );
  },

  addJunctionAt: (position) =>
    set((state) => {
      const key = pointKey(position);
      const existing = state.schematic.junctions.find(
        (junction) => pointKey(junction.position) === key,
      );
      const junctions: Junction[] = existing
        ? state.schematic.junctions.filter((junction) => junction.id !== existing.id)
        : [...state.schematic.junctions, { id: createId('j'), position }];
      return withHistory(state, { ...state.schematic, junctions });
    }),

  addAnnotation: (position, text) =>
    set((state) => {
      const annotation: Annotation = { id: createId('note'), position, text };
      return withHistory(state, {
        ...state.schematic,
        annotations: [...state.schematic.annotations, annotation],
      });
    }),

  moveSelection: (dx, dy) =>
    set((state) => {
      const selected = new Set(state.selectedIds);
      if (selected.size === 0) return {};

      const next: Schematic = {
        ...state.schematic,
        symbols: state.schematic.symbols.map((symbol) =>
          selected.has(symbol.id)
            ? { ...symbol, position: { x: symbol.position.x + dx, y: symbol.position.y + dy } }
            : symbol,
        ),
        wires: state.schematic.wires.map((wire) =>
          selected.has(wire.id)
            ? { ...wire, points: wire.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) }
            : wire,
        ),
        junctions: state.schematic.junctions.map((junction) =>
          selected.has(junction.id)
            ? {
                ...junction,
                position: { x: junction.position.x + dx, y: junction.position.y + dy },
              }
            : junction,
        ),
        annotations: state.schematic.annotations.map((annotation) =>
          selected.has(annotation.id)
            ? {
                ...annotation,
                position: { x: annotation.position.x + dx, y: annotation.position.y + dy },
              }
            : annotation,
        ),
      };

      return state.interacting ? { schematic: next } : withHistory(state, next);
    }),

  rotateSelection: (direction = 1) =>
    set((state) => {
      const selected = new Set(state.selectedIds);
      if (selected.size === 0) return {};

      const targets = state.schematic.symbols.filter((symbol) => selected.has(symbol.id));
      if (targets.length === 0) return {};

      // Rotating several parts together turns them about the group's centre,
      // which is what "rotate this block of circuitry" should mean.
      const centre = groupCentre(targets.map((symbol) => symbol.position));

      const next: Schematic = {
        ...state.schematic,
        symbols: state.schematic.symbols.map((symbol) => {
          if (!selected.has(symbol.id)) return symbol;
          const rotation = nextRotation(symbol.rotation, direction) as Rotation;
          if (targets.length === 1) return { ...symbol, rotation };
          const offsetX = symbol.position.x - centre.x;
          const offsetY = symbol.position.y - centre.y;
          const rotated =
            direction === 1 ? { x: -offsetY, y: offsetX } : { x: offsetY, y: -offsetX };
          return {
            ...symbol,
            rotation,
            position: {
              x: snapToGrid(centre.x + rotated.x),
              y: snapToGrid(centre.y + rotated.y),
            },
          };
        }),
      };

      return withHistory(state, next);
    }),

  mirrorSelection: () =>
    set((state) => {
      const selected = new Set(state.selectedIds);
      if (selected.size === 0) return {};
      const next: Schematic = {
        ...state.schematic,
        symbols: state.schematic.symbols.map((symbol) =>
          selected.has(symbol.id) ? { ...symbol, mirrored: !symbol.mirrored } : symbol,
        ),
      };
      return withHistory(state, next);
    }),

  deleteSelection: () =>
    set((state) => {
      const selected = new Set(state.selectedIds);
      if (selected.size === 0) return {};
      const next: Schematic = {
        ...state.schematic,
        symbols: state.schematic.symbols.filter((symbol) => !selected.has(symbol.id)),
        wires: state.schematic.wires.filter((wire) => !selected.has(wire.id)),
        junctions: state.schematic.junctions.filter((junction) => !selected.has(junction.id)),
        annotations: state.schematic.annotations.filter(
          (annotation) => !selected.has(annotation.id),
        ),
      };
      return { ...withHistory(state, next), selectedIds: [] };
    }),

  deleteById: (id) => {
    set({ selectedIds: [id] });
    get().deleteSelection();
  },

  select: (ids, additive = false) =>
    set((state) => ({
      selectedIds: additive ? [...new Set([...state.selectedIds, ...ids])] : ids,
    })),

  toggleSelected: (id) =>
    set((state) => ({
      selectedIds: state.selectedIds.includes(id)
        ? state.selectedIds.filter((candidate) => candidate !== id)
        : [...state.selectedIds, id],
    })),

  clearSelection: () => set({ selectedIds: [] }),

  selectAll: () =>
    set((state) => ({
      selectedIds: [
        ...state.schematic.symbols.map((symbol) => symbol.id),
        ...state.schematic.wires.map((wire) => wire.id),
        ...state.schematic.junctions.map((junction) => junction.id),
        ...state.schematic.annotations.map((annotation) => annotation.id),
      ],
    })),

  copySelection: () =>
    set((state) => {
      const selected = new Set(state.selectedIds);
      return {
        clipboard: {
          symbols: state.schematic.symbols.filter((symbol) => selected.has(symbol.id)),
          wires: state.schematic.wires.filter((wire) => selected.has(wire.id)),
        },
      };
    }),

  cutSelection: () => {
    get().copySelection();
    get().deleteSelection();
  },

  paste: (at) =>
    set((state) => {
      const { clipboard } = state;
      if (!clipboard || (clipboard.symbols.length === 0 && clipboard.wires.length === 0)) return {};

      const origin = groupCentre([
        ...clipboard.symbols.map((symbol) => symbol.position),
        ...clipboard.wires.flatMap((wire) => wire.points),
      ]);
      // Without a target the paste lands one grid step down and right, so the
      // copy is visibly distinct from the original rather than hidden beneath it.
      const target = at ?? { x: origin.x + 20, y: origin.y + 20 };
      const dx = snapToGrid(target.x - origin.x);
      const dy = snapToGrid(target.y - origin.y);

      let working = state.schematic;
      const newIds: string[] = [];

      const symbols = clipboard.symbols.map((symbol) => {
        const definition = componentDefinition(symbol.kind);
        const ref = definition ? nextReference(working, definition.refPrefix) : symbol.ref;
        const copy: SchematicSymbol = {
          ...symbol,
          id: createId('sym'),
          ref,
          position: { x: symbol.position.x + dx, y: symbol.position.y + dy },
          params: { ...symbol.params },
        };
        // Fold each copy in as we go so successive references keep counting up.
        working = { ...working, symbols: [...working.symbols, copy] };
        newIds.push(copy.id);
        return copy;
      });

      const wires = clipboard.wires.map((wire) => {
        const copy: Wire = {
          id: createId('w'),
          points: wire.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        };
        newIds.push(copy.id);
        return copy;
      });

      const next: Schematic = {
        ...state.schematic,
        symbols: [...state.schematic.symbols, ...symbols],
        wires: [...state.schematic.wires, ...wires],
      };

      return { ...withHistory(state, next), selectedIds: newIds };
    }),

  beginInteraction: () =>
    set((state) =>
      state.interacting
        ? {}
        : {
            interacting: true,
            past: [...state.past, state.schematic].slice(-HISTORY_LIMIT),
            future: [],
          },
    ),

  endInteraction: () => set({ interacting: false }),

  undo: () =>
    set((state) => {
      const previous = state.past[state.past.length - 1];
      if (!previous) return {};
      return {
        schematic: previous,
        past: state.past.slice(0, -1),
        future: [state.schematic, ...state.future].slice(0, HISTORY_LIMIT),
        selectedIds: [],
      };
    }),

  redo: () =>
    set((state) => {
      const next = state.future[0];
      if (!next) return {};
      return {
        schematic: next,
        past: [...state.past, state.schematic].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
        selectedIds: [],
      };
    }),

  setViewport: (viewport) => set((state) => ({ viewport: { ...state.viewport, ...viewport } })),

  zoomBy: (factor, focus) =>
    set((state) => {
      const zoom = clamp(state.viewport.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (zoom === state.viewport.zoom) return {};
      if (!focus) return { viewport: { ...state.viewport, zoom } };
      // Keep the point under the cursor fixed while the scale changes.
      const scale = state.viewport.zoom / zoom;
      return {
        viewport: {
          zoom,
          x: focus.x - (focus.x - state.viewport.x) * scale,
          y: focus.y - (focus.y - state.viewport.y) * scale,
        },
      };
    }),

  zoomToFit: (width, height) =>
    set((state) => {
      const points = [
        ...state.schematic.symbols.flatMap((symbol) => symbolPinPositions(symbol)),
        ...state.schematic.wires.flatMap((wire) => wire.points),
      ];
      const bounds = boundsOf(points);
      if (!bounds || width <= 0 || height <= 0) return {};

      const padding = 80;
      const zoom = clamp(
        Math.min(width / (bounds.width + padding * 2), height / (bounds.height + padding * 2)),
        MIN_ZOOM,
        2,
      );
      return {
        viewport: {
          zoom,
          x: bounds.x + bounds.width / 2 - width / (2 * zoom),
          y: bounds.y + bounds.height / 2 - height / (2 * zoom),
        },
      };
    }),

  resetView: () => set({ viewport: { x: -400, y: -300, zoom: 1 } }),
}));

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

function groupCentre(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: snapToGrid(x / points.length), y: snapToGrid(y / points.length) };
}

/** Drops repeated points and merges collinear runs so wires stay tidy. */
export function simplifyPolyline(points: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const candidate of points) {
    const last = deduped[deduped.length - 1];
    if (!last || last.x !== candidate.x || last.y !== candidate.y) deduped.push(candidate);
  }
  if (deduped.length < 3) return deduped;

  const simplified: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const previous = simplified[simplified.length - 1];
    const current = deduped[i];
    const next = deduped[i + 1];
    const collinear =
      (previous.x === current.x && current.x === next.x) ||
      (previous.y === current.y && current.y === next.y);
    if (!collinear) simplified.push(current);
  }
  simplified.push(deduped[deduped.length - 1]);
  return simplified;
}

/** Finds whatever sits at a grid point, preferring symbols over wires. */
export function hitTest(schematic: Schematic, position: Point): string | null {
  for (const symbol of schematic.symbols) {
    const pins = symbolPinPositions(symbol);
    if (pins.some((pin) => pin.x === position.x && pin.y === position.y)) return symbol.id;
  }
  return null;
}
