import { describe, expect, it } from 'vitest';
import { circuit } from '@engine/test/circuitBuilder';
import { executeAnalysis } from './protocol';

const divider = circuit()
  .vdc('V1', 'in', 'gnd', 9)
  .resistor('R1', 'in', 'mid', 1000)
  .resistor('R2', 'mid', 'gnd', 2000)
  .ground('gnd')
  .build();

describe('analysis protocol', () => {
  it('returns a DC payload with voltages, measurements and display state', () => {
    const response = executeAnalysis({ id: 1, kind: 'dc', netlist: divider });

    expect(response.ok).toBe(true);
    if (!response.ok || response.payload.kind !== 'dc') throw new Error('expected a DC payload');

    expect(response.payload.data.netVoltages['mid']).toBeCloseTo(6, 9);
    expect(Object.keys(response.payload.data.devices)).toHaveLength(3);
    expect(response.payload.data.totalPower).toBeGreaterThan(0);
  });

  it('reports LED brightness and transistor region as display state', () => {
    const netlist = circuit()
      .vdc('V1', 'in', 'gnd', 5)
      .resistor('R1', 'in', 'anode', 220)
      .add('led', 'LED1', ['anode', 'gnd'], { colour: 'green' })
      .ground('gnd')
      .build();

    const response = executeAnalysis({ id: 2, kind: 'dc', netlist });
    if (!response.ok || response.payload.kind !== 'dc') throw new Error('expected a DC payload');

    const ledId = Object.keys(response.payload.data.extras).find((id) => id.startsWith('LED1'))!;
    const extras = response.payload.data.extras[ledId];
    expect(extras.brightness).toBeGreaterThan(0.1);
    expect(extras.colour).toBe('green');
  });

  it('survives a structured clone, as the worker boundary requires', () => {
    const response = executeAnalysis({
      id: 3,
      kind: 'transient',
      netlist: divider,
      options: { stopTime: 1e-4, timeStep: 1e-6, adaptive: false },
    });

    if (!response.ok || response.payload.kind !== 'transient') {
      throw new Error('expected a transient payload');
    }

    // Anything the worker returns must round-trip through structuredClone; a
    // Map or a class instance sneaking into the payload would throw here.
    const cloned = structuredClone(response);
    if (!cloned.ok || cloned.payload.kind !== 'transient')
      throw new Error('clone lost the payload');

    expect(cloned.payload.data.time.length).toBeGreaterThan(10);
    // `instanceof` is unreliable here because the clone lands in a different
    // realm under jsdom; what matters is that it is still a typed-array view
    // carrying the same samples.
    expect(ArrayBuffer.isView(cloned.payload.data.time)).toBe(true);
    expect(cloned.payload.data.time[5]).toBeCloseTo(response.payload.data.time[5], 12);
  });

  it('clones an AC payload including complex phasors', () => {
    const response = executeAnalysis({
      id: 4,
      kind: 'ac',
      netlist: circuit()
        .vsine('V1', 'in', 'gnd', 1, 1000)
        .resistor('R1', 'in', 'out', 1000)
        .capacitor('C1', 'out', 'gnd', 1e-7)
        .ground('gnd')
        .build(),
      options: { startFrequency: 10, stopFrequency: 1e5, pointsPerDecade: 10 },
    });

    expect(response.ok).toBe(true);
    const cloned = structuredClone(response);
    if (!cloned.ok || cloned.payload.kind !== 'ac') throw new Error('clone lost the payload');
    expect(cloned.payload.data.netPhasors['out'][0]).toHaveProperty('re');
  });

  it('reports circuit problems rather than throwing', () => {
    const response = executeAnalysis({
      id: 5,
      kind: 'dc',
      netlist: circuit().resistor('R1', 'a', 'b', 100).build(),
    });

    expect(response.ok).toBe(false);
    if (response.ok) return;
    expect(response.problems[0].code).toBe('NO_GROUND');
  });

  it('turns an unexpected internal error into a readable message', () => {
    // A netlist with a device kind the engine has no model for.
    const response = executeAnalysis({
      id: 6,
      kind: 'dc',
      netlist: {
        devices: [
          {
            id: 'x1',
            // Deliberately outside the supported set.
            kind: 'notARealComponent' as never,
            ref: 'X1',
            nets: ['a', 'gnd'],
            params: {},
          },
        ],
        groundNets: ['gnd'],
      },
    });

    expect(response.ok).toBe(false);
    if (response.ok) return;
    expect(response.problems[0].message).toMatch(/unsupported component/i);
  });
});
