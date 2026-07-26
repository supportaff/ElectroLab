import type { DeviceKind, ParamValue } from '@engine/model/netlist';
import { describe, expect, it } from 'vitest';
import { defaultParams } from '@/schematic/library';
import type { Point } from '@/schematic/geometry';
import { emptySchematic, type Schematic, type SchematicSymbol } from '@/schematic/types';
import { checkCircuit } from './rules';

let counter = 0;

function symbol(
  kind: DeviceKind,
  ref: string,
  position: Point,
  params: Record<string, ParamValue> = {},
): SchematicSymbol {
  counter += 1;
  return {
    id: `${ref}_${counter}`,
    kind,
    ref,
    position,
    rotation: 0,
    mirrored: false,
    params: { ...defaultParams(kind), ...params },
  };
}

function wire(...points: Point[]) {
  counter += 1;
  return { id: `w${counter}`, points };
}

function sheet(parts: Partial<Schematic>): Schematic {
  return { ...emptySchematic('Rules test'), ...parts };
}

const rulesIn = (schematic: Schematic) => checkCircuit(schematic).map((finding) => finding.rule);

describe('electrical rule checks', () => {
  it('says nothing about an empty sheet', () => {
    expect(checkCircuit(emptySchematic())).toEqual([]);
  });

  it('reports a missing ground', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('resistor', 'R1', { x: 100, y: 0 }),
      ],
    });

    const findings = checkCircuit(schematic);
    const ground = findings.find((finding) => finding.rule === 'no-ground');
    expect(ground).toBeDefined();
    expect(ground!.severity).toBe('error');
    expect(ground!.fix).toMatch(/ground symbol/i);
  });

  it('reports a circuit with no power source', () => {
    const schematic = sheet({
      symbols: [
        symbol('resistor', 'R1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
      ],
    });
    expect(rulesIn(schematic)).toContain('no-source');
  });

  it('reports components that are only connected at one end', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 50 }),
        symbol('resistor', 'R1', { x: 300, y: 300 }),
      ],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'dangling-pin');
    expect(finding).toBeDefined();
    expect(finding!.message).toContain('R1');
  });

  it('reports a node reachable only through a capacitor', () => {
    // BT1 → R1 → node, then only a capacitor onward to an isolated resistor.
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
        symbol('resistor', 'R1', { x: 100, y: -30 }),
        symbol('capacitor', 'C1', { x: 220, y: -30 }),
        symbol('resistor', 'R2', { x: 340, y: -30 }),
      ],
      wires: [wire({ x: 0, y: -30 }, { x: 70, y: -30 }), wire({ x: 0, y: 30 }, { x: 0, y: 40 })],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'floating-node');
    expect(finding).toBeDefined();
    expect(finding!.message).toMatch(/block DC/i);
  });

  it('reports a short circuit across a source', () => {
    // Both battery terminals land on the same wire.
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 100, y: 60 }),
      ],
      wires: [wire({ x: 0, y: -30 }, { x: 60, y: -30 }, { x: 60, y: 30 }, { x: 0, y: 30 })],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'shorted-source');
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe('error');
  });

  it('reports two sources set to different voltages in parallel', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }, { amplitude: 9 }),
        symbol('battery', 'BT2', { x: 0, y: 0 }, { amplitude: 5 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
        symbol('resistor', 'R1', { x: 100, y: 0 }),
      ],
      wires: [wire({ x: 0, y: 30 }, { x: 0, y: 40 })],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'conflicting-sources');
    expect(finding).toBeDefined();
    expect(finding!.message).toContain('9');
    expect(finding!.message).toContain('5');
  });

  it('accepts two identical sources in parallel', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }, { amplitude: 9 }),
        symbol('battery', 'BT2', { x: 0, y: 0 }, { amplitude: 9 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
      ],
      wires: [wire({ x: 0, y: 30 }, { x: 0, y: 40 })],
    });

    expect(rulesIn(schematic)).not.toContain('conflicting-sources');
  });

  it('reports an LED with nothing to limit its current', () => {
    // Battery straight across an LED, no resistor anywhere in the loop.
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('led', 'LED1', { x: 120, y: 0 }, { colour: 'red' }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
      ],
      wires: [
        wire({ x: 0, y: -30 }, { x: 90, y: -30 }, { x: 90, y: 0 }),
        wire({ x: 150, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 30 }, { x: 0, y: 30 }),
        wire({ x: 0, y: 30 }, { x: 0, y: 40 }),
      ],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'led-without-resistor');
    expect(finding).toBeDefined();
    expect(finding!.fix).toMatch(/220/);
  });

  it('accepts an LED that has a series resistor', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('resistor', 'R1', { x: 120, y: -30 }, { resistance: 220 }),
        symbol('led', 'LED1', { x: 260, y: -30 }, { colour: 'red' }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
      ],
      wires: [
        wire({ x: 0, y: -30 }, { x: 90, y: -30 }),
        wire({ x: 150, y: -30 }, { x: 230, y: -30 }),
        wire({ x: 290, y: -30 }, { x: 340, y: -30 }, { x: 340, y: 30 }, { x: 0, y: 30 }),
        wire({ x: 0, y: 30 }, { x: 0, y: 40 }),
      ],
    });

    expect(rulesIn(schematic)).not.toContain('led-without-resistor');
  });

  it('reports an ammeter wired in parallel rather than in series', () => {
    // R1 from A to B, and AM1 also from A to B — the ammeter shorts it out.
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
        symbol('resistor', 'R1', { x: 150, y: -60 }),
        symbol('ammeter', 'AM1', { x: 150, y: 0 }),
      ],
      wires: [
        wire({ x: 120, y: -60 }, { x: 120, y: 0 }),
        wire({ x: 180, y: -60 }, { x: 180, y: 0 }),
        wire({ x: 0, y: -30 }, { x: 120, y: -30 }),
        wire({ x: 180, y: -30 }, { x: 240, y: -30 }, { x: 240, y: 30 }, { x: 0, y: 30 }),
        wire({ x: 0, y: 30 }, { x: 0, y: 40 }),
      ],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'ammeter-in-parallel');
    expect(finding).toBeDefined();
    expect(finding!.message).toMatch(/short circuit/i);
  });

  it('accepts an ammeter wired in series', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
        symbol('ammeter', 'AM1', { x: 120, y: -30 }),
        symbol('resistor', 'R1', { x: 260, y: -30 }),
      ],
      wires: [
        wire({ x: 0, y: -30 }, { x: 90, y: -30 }),
        wire({ x: 150, y: -30 }, { x: 230, y: -30 }),
        wire({ x: 290, y: -30 }, { x: 340, y: -30 }, { x: 340, y: 30 }, { x: 0, y: 30 }),
        wire({ x: 0, y: 30 }, { x: 0, y: 40 }),
      ],
    });

    expect(rulesIn(schematic)).not.toContain('ammeter-in-parallel');
  });

  it('reports a voltmeter placed in series', () => {
    const schematic = sheet({
      symbols: [
        symbol('battery', 'BT1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
        symbol('voltmeter', 'VM1', { x: 120, y: -30 }),
        symbol('resistor', 'R1', { x: 260, y: -30 }),
      ],
      wires: [
        wire({ x: 0, y: -30 }, { x: 90, y: -30 }),
        wire({ x: 150, y: -30 }, { x: 230, y: -30 }),
        wire({ x: 290, y: -30 }, { x: 340, y: -30 }, { x: 340, y: 30 }, { x: 0, y: 30 }),
        wire({ x: 0, y: 30 }, { x: 0, y: 40 }),
      ],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'voltmeter-in-series');
    expect(finding).toBeDefined();
    expect(finding!.fix).toMatch(/across/i);
  });

  it('reports an unconnected op-amp input', () => {
    const schematic = sheet({
      symbols: [
        symbol('opamp', 'U1', { x: 0, y: 0 }),
        symbol('battery', 'BT1', { x: -200, y: 0 }),
        symbol('ground', 'GND1', { x: -200, y: 60 }),
      ],
      wires: [wire({ x: -200, y: 30 }, { x: -200, y: 40 })],
    });

    const finding = checkCircuit(schematic).find((entry) => entry.rule === 'floating-opamp-input');
    expect(finding).toBeDefined();
    expect(finding!.severity).toBe('error');
  });

  it('surfaces rating warnings from a solved circuit', () => {
    const schematic = sheet({
      symbols: [
        symbol('resistor', 'R1', { x: 0, y: 0 }),
        symbol('ground', 'GND1', { x: 0, y: 60 }),
      ],
    });

    const findings = checkCircuit(schematic, {
      netVoltages: {},
      devices: {
        [schematic.symbols[0].id]: {
          id: schematic.symbols[0].id,
          ref: 'R1',
          kind: 'resistor',
          pinVoltages: [10, 0],
          pinCurrents: [0.1, -0.1],
          voltage: 10,
          current: 0.1,
          power: 1,
          warning: 'R1 is dissipating 1.00 W but is rated for 0.25 W — it would burn out.',
        },
      },
      extras: {},
      totalPower: 1,
      iterations: 2,
    });

    const finding = findings.find((entry) => entry.rule === 'exceeds-rating');
    expect(finding).toBeDefined();
    expect(finding!.message).toMatch(/burn out/i);
  });
});
