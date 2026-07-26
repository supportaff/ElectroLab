import type { DeviceKind, ParamValue } from '@engine/model/netlist';
import type { Point, Rotation } from './geometry';
import { defaultParams } from './library';
import { createId, emptySchematic, type Schematic, type SchematicSymbol } from './types';

interface PlaceOptions {
  rotation?: Rotation;
  mirrored?: boolean;
  params?: Record<string, ParamValue>;
}

/**
 * Builds a schematic in code.
 *
 * Lessons, worked examples and tests all need circuits that are already wired
 * up. Expressing them as code rather than as stored JSON keeps them readable
 * and reviewable in the diff, and means a change to the component library
 * cannot leave a stale copy of a circuit behind.
 */
export class SchematicBuilder {
  private readonly symbols: SchematicSymbol[] = [];
  private readonly wires: Schematic['wires'] = [];
  private readonly junctions: Schematic['junctions'] = [];
  private readonly annotations: Schematic['annotations'] = [];
  private sequence = 0;

  place(kind: DeviceKind, ref: string, position: Point, options: PlaceOptions = {}): this {
    this.sequence += 1;
    this.symbols.push({
      id: `${ref}-${this.sequence}`,
      kind,
      ref,
      position,
      rotation: options.rotation ?? 0,
      mirrored: options.mirrored ?? false,
      params: { ...defaultParams(kind), ...options.params },
    });
    return this;
  }

  wire(...points: Point[]): this {
    this.sequence += 1;
    this.wires.push({ id: `wire-${this.sequence}`, points });
    return this;
  }

  junction(position: Point): this {
    this.sequence += 1;
    this.junctions.push({ id: `junction-${this.sequence}`, position });
    return this;
  }

  note(position: Point, text: string): this {
    this.sequence += 1;
    this.annotations.push({ id: `note-${this.sequence}`, position, text });
    return this;
  }

  build(name: string, description?: string): Schematic {
    return {
      ...emptySchematic(name),
      id: createId('sch'),
      name,
      description,
      symbols: this.symbols,
      wires: this.wires,
      junctions: this.junctions,
      annotations: this.annotations,
    };
  }
}

export function schematic(): SchematicBuilder {
  return new SchematicBuilder();
}

/** Shorthand for a point, to keep circuit definitions readable. */
export const at = (x: number, y: number): Point => ({ x, y });
