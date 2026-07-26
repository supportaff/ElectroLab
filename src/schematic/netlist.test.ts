import type { DeviceKind, ParamValue } from '@engine/model/netlist';
import { describe, expect, it } from 'vitest';
import { runOperatingPoint } from '@engine/analysis/operatingPoint';
import type { Point, Rotation } from './geometry';
import { extractNetlist } from './netlist';
import { defaultParams } from './library';
import { emptySchematic, type Schematic, type SchematicSymbol } from './types';

let counter = 0;

function symbol(
  kind: DeviceKind,
  ref: string,
  position: Point,
  options: { rotation?: Rotation; mirrored?: boolean; params?: Record<string, ParamValue> } = {},
): SchematicSymbol {
  counter += 1;
  return {
    id: `${ref}_${counter}`,
    kind,
    ref,
    position,
    rotation: options.rotation ?? 0,
    mirrored: options.mirrored ?? false,
    params: { ...defaultParams(kind), ...options.params },
  };
}

function wire(...points: Point[]) {
  counter += 1;
  return { id: `w${counter}`, points };
}

function sheet(parts: Partial<Schematic>): Schematic {
  return { ...emptySchematic('Test'), ...parts };
}

describe('net extraction', () => {
  it('joins two pins sharing a grid point', () => {
    // R1 right pin at (30,0); R2 left pin at (30,0) when placed at (60,0).
    const schematic = sheet({
      symbols: [
        symbol('resistor', 'R1', { x: 0, y: 0 }),
        symbol('resistor', 'R2', { x: 60, y: 0 }),
      ],
    });

    const { nets } = extractNetlist(schematic);
    const shared = nets.find((net) => net.pins.length === 2);

    expect(shared).toBeDefined();
    expect(shared!.pins.map((pin) => pin.symbolRef).sort()).toEqual(['R1', 'R2']);
  });

  it('connects pins through a wire', () => {
    const schematic = sheet({
      symbols: [
        symbol('resistor', 'R1', { x: 0, y: 0 }),
        symbol('resistor', 'R2', { x: 0, y: 100 }),
      ],
      wires: [wire({ x: 30, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 100 }, { x: 30, y: 100 })],
    });

    const { nets } = extractNetlist(schematic);
    const joined = nets.find((net) => net.pins.length === 2);

    expect(joined).toBeDefined();
    expect(joined!.pins.map((pin) => pin.symbolRef).sort()).toEqual(['R1', 'R2']);
  });

  it('connects a pin that lands part-way along a wire', () => {
    // R2's left pin sits at (0,0), in the middle of a wire running -60→60.
    const schematic = sheet({
      symbols: [symbol('resistor', 'R2', { x: 30, y: 0 })],
      wires: [wire({ x: -60, y: 0 }, { x: 60, y: 0 })],
    });

    const { nets } = extractNetlist(schematic);
    const net = nets.find((candidate) =>
      candidate.points.some((point) => point.x === -60 && point.y === 0),
    );

    expect(net!.pins.some((pin) => pin.symbolRef === 'R2')).toBe(true);
  });

  it('does not connect wires that merely cross', () => {
    const schematic = sheet({
      wires: [wire({ x: -50, y: 0 }, { x: 50, y: 0 }), wire({ x: 0, y: -50 }, { x: 0, y: 50 })],
    });

    const { netAtPoint } = extractNetlist(schematic);
    // The two wires cross at the origin but keep separate net identities.
    expect(netAtPoint.get('-50,0')).not.toBe(netAtPoint.get('0,-50'));
  });

  it('connects crossing wires when a junction is placed', () => {
    const schematic = sheet({
      wires: [wire({ x: -50, y: 0 }, { x: 50, y: 0 }), wire({ x: 0, y: -50 }, { x: 0, y: 50 })],
      junctions: [{ id: 'j1', position: { x: 0, y: 0 } }],
    });

    const { netAtPoint } = extractNetlist(schematic);
    expect(netAtPoint.get('-50,0')).toBe(netAtPoint.get('0,-50'));
  });

  it('merges every ground symbol into one net named GND', () => {
    const schematic = sheet({
      symbols: [
        symbol('ground', 'GND1', { x: 0, y: 0 }),
        symbol('ground', 'GND2', { x: 200, y: 0 }),
      ],
    });

    const { nets, netlist } = extractNetlist(schematic);
    const grounds = nets.filter((net) => net.isGround);

    expect(grounds).toHaveLength(1);
    expect(grounds[0].name).toBe('GND');
    expect(netlist.groundNets).toEqual(['GND']);
  });

  it('joins net labels that share a name, with no wire between them', () => {
    const schematic = sheet({
      symbols: [
        symbol('resistor', 'R1', { x: 0, y: 0 }),
        symbol('netLabel', 'NET1', { x: 50, y: 0 }, { params: { name: 'VCC' } }),
        symbol('resistor', 'R2', { x: 0, y: 200 }),
        symbol('netLabel', 'NET2', { x: 50, y: 200 }, { params: { name: 'VCC' } }),
      ],
    });

    const { nets } = extractNetlist(schematic);
    const vcc = nets.find((net) => net.name === 'VCC');

    expect(vcc).toBeDefined();
    const refs = vcc!.pins.map((pin) => pin.symbolRef).sort();
    expect(refs).toEqual(['NET1', 'NET2', 'R1', 'R2']);
  });

  it('accounts for rotation when placing pins', () => {
    // Rotated 90°, a resistor's pins move from (±30, 0) to (0, ±30).
    const schematic = sheet({
      symbols: [symbol('resistor', 'R1', { x: 0, y: 0 }, { rotation: 90 })],
    });

    const { nets } = extractNetlist(schematic);
    const positions = nets.flatMap((net) => net.pins.map((pin) => pin.position));

    expect(positions).toContainEqual({ x: 0, y: -30 });
    expect(positions).toContainEqual({ x: 0, y: 30 });
  });

  it('reports pins that are not connected to anything', () => {
    const schematic = sheet({
      symbols: [symbol('resistor', 'R1', { x: 0, y: 0 })],
    });

    const { danglingPins } = extractNetlist(schematic);
    expect(danglingPins).toHaveLength(2);
  });

  it('marks a junction where three wires meet', () => {
    const schematic = sheet({
      wires: [
        wire({ x: 0, y: 0 }, { x: 50, y: 0 }),
        wire({ x: 0, y: 0 }, { x: -50, y: 0 }),
        wire({ x: 0, y: 0 }, { x: 0, y: 50 }),
      ],
    });

    const { impliedJunctions } = extractNetlist(schematic);
    expect(impliedJunctions).toContainEqual({ x: 0, y: 0 });
  });

  it('produces a netlist the engine can actually solve', () => {
    // A drawn 9 V source across a 1 kΩ / 2 kΩ divider.
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }, { params: { amplitude: 9 } }),
        symbol(
          'resistor',
          'R1',
          { x: 100, y: -30 },
          { rotation: 90, params: { resistance: 1000 } },
        ),
        symbol('resistor', 'R2', { x: 100, y: 30 }, { rotation: 90, params: { resistance: 2000 } }),
        symbol('ground', 'GND1', { x: 0, y: 50 }),
      ],
      wires: [
        // Battery + up and across to the top of R1.
        wire({ x: 0, y: -30 }, { x: 100, y: -30 }, { x: 100, y: -60 }),
        // Battery − down to ground and across to the bottom of R2.
        wire({ x: 0, y: 30 }, { x: 0, y: 30 }),
        wire({ x: 100, y: 60 }, { x: 0, y: 60 }, { x: 0, y: 30 }),
      ],
      junctions: [],
    });

    const { netlist } = extractNetlist(schematic);
    const outcome = runOperatingPoint(netlist);

    if (!outcome.ok) throw new Error(outcome.problems.map((problem) => problem.message).join('; '));

    // The junction between the two resistors must sit at 6 V.
    const midpoint = Object.entries(outcome.data.netVoltages).find(
      ([, voltage]) => Math.abs(voltage - 6) < 1e-6,
    );
    expect(midpoint).toBeDefined();
  });
});
