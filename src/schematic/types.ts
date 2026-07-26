import type { DeviceKind, ParamValue } from '@engine/model/netlist';
import type { Point, Rotation } from './geometry';

/** A placed component on the canvas. */
export interface SchematicSymbol {
  id: string;
  kind: DeviceKind;
  /** Reference designator shown on the sheet, e.g. `R1`. Unique per schematic. */
  ref: string;
  /** Grid position of the symbol's origin. */
  position: Point;
  rotation: Rotation;
  mirrored: boolean;
  params: Record<string, ParamValue>;
  /** Hides the value annotation without deleting it. */
  hideValue?: boolean;
}

/** A drawn connection. Always an orthogonal polyline on grid points. */
export interface Wire {
  id: string;
  points: Point[];
}

/**
 * An explicit connection dot.
 *
 * Wires that merely cross do not connect — the same rule every schematic
 * capture tool uses, and the reason a student can route a wire past a node
 * without accidentally shorting it. A junction makes the connection deliberate.
 */
export interface Junction {
  id: string;
  position: Point;
}

/** A free-standing text annotation. Has no electrical meaning. */
export interface Annotation {
  id: string;
  position: Point;
  text: string;
  size?: number;
}

export interface Schematic {
  id: string;
  name: string;
  symbols: SchematicSymbol[];
  wires: Wire[];
  junctions: Junction[];
  annotations: Annotation[];
  /** Free-text description shown in the project list and lesson panel. */
  description?: string;
}

export function emptySchematic(name = 'Untitled circuit'): Schematic {
  return {
    id: createId('sch'),
    name,
    symbols: [],
    wires: [],
    junctions: [],
    annotations: [],
  };
}

let idCounter = 0;

/**
 * Generates a unique id.
 *
 * `crypto.randomUUID` is used where available so that circuits merged from two
 * browsers cannot collide; the counter fallback keeps ids stable and readable
 * in tests and in older browsers.
 */
export function createId(prefix: string): string {
  idCounter += 1;
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${random}${idCounter.toString(36)}`;
}

/** Next free reference designator for a prefix, e.g. `R` → `R3`. */
export function nextReference(schematic: Schematic, prefix: string): string {
  let highest = 0;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  for (const symbol of schematic.symbols) {
    const match = pattern.exec(symbol.ref);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${prefix}${highest + 1}`;
}

export type SelectableKind = 'symbol' | 'wire' | 'junction' | 'annotation';

export interface Selection {
  kind: SelectableKind;
  id: string;
}
