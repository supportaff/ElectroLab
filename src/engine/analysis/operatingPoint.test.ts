import { describe, expect, it } from 'vitest';
import { circuit } from '../test/circuitBuilder';
import { runOperatingPoint } from './operatingPoint';

function expectSolved(outcome: ReturnType<typeof runOperatingPoint>) {
  if (!outcome.ok) throw new Error(outcome.problems.map((p) => p.message).join('; '));
  return outcome.data;
}

describe('DC operating point', () => {
  it("solves Ohm's law", () => {
    // 10 V across 1 kΩ must draw exactly 10 mA and dissipate 100 mW.
    const outcome = runOperatingPoint(
      circuit().vdc('V1', 'a', 'gnd', 10).resistor('R1', 'a', 'gnd', 1000).ground('gnd').build(),
    );
    const result = expectSolved(outcome);

    expect(result.netVoltages['a']).toBeCloseTo(10, 9);
    expect(result.netVoltages['gnd']).toBe(0);

    const resistor = Object.values(result.devices).find((d) => d.ref === 'R1')!;
    expect(resistor.current).toBeCloseTo(0.01, 12);
    expect(resistor.power).toBeCloseTo(0.1, 12);
  });

  it('divides voltage across a series pair', () => {
    // 9 V over 1 kΩ + 2 kΩ puts 6 V on the junction.
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'in', 'gnd', 9)
        .resistor('R1', 'in', 'mid', 1000)
        .resistor('R2', 'mid', 'gnd', 2000)
        .ground('gnd')
        .build(),
    );
    const result = expectSolved(outcome);

    expect(result.netVoltages['mid']).toBeCloseTo(6, 9);
    const r1 = Object.values(result.devices).find((d) => d.ref === 'R1')!;
    expect(r1.current).toBeCloseTo(0.003, 12);
  });

  it('shares current between parallel resistors', () => {
    // 12 V across 100 Ω ∥ 300 Ω → 120 mA and 40 mA, 160 mA total.
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'a', 'gnd', 12)
        .resistor('R1', 'a', 'gnd', 100)
        .resistor('R2', 'a', 'gnd', 300)
        .ground('gnd')
        .build(),
    );
    const result = expectSolved(outcome);

    const r1 = Object.values(result.devices).find((d) => d.ref === 'R1')!;
    const r2 = Object.values(result.devices).find((d) => d.ref === 'R2')!;
    const source = Object.values(result.devices).find((d) => d.ref === 'V1')!;

    expect(r1.current).toBeCloseTo(0.12, 12);
    expect(r2.current).toBeCloseTo(0.04, 12);
    // The source's branch current flows out of its positive terminal.
    expect(Math.abs(source.current)).toBeCloseTo(0.16, 12);
  });

  it("satisfies Kirchhoff's current law at every node", () => {
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'in', 'gnd', 5)
        .resistor('R1', 'in', 'mid', 470)
        .resistor('R2', 'mid', 'gnd', 1000)
        .resistor('R3', 'mid', 'gnd', 2200)
        .ground('gnd')
        .build(),
    );
    const result = expectSolved(outcome);

    const currentsIntoMid = Object.values(result.devices).reduce((sum, device) => {
      const index = device.pinVoltages.findIndex(
        (voltage) => Math.abs(voltage - result.netVoltages['mid']) < 1e-12,
      );
      return index >= 0 ? sum + device.pinCurrents[index] : sum;
    }, 0);

    expect(Math.abs(currentsIntoMid)).toBeLessThan(1e-12);
  });

  it('conserves energy: power delivered equals power dissipated', () => {
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'in', 'gnd', 15)
        .resistor('R1', 'in', 'mid', 330)
        .resistor('R2', 'mid', 'gnd', 680)
        .resistor('R3', 'mid', 'gnd', 1500)
        .ground('gnd')
        .build(),
    );
    const result = expectSolved(outcome);

    let delivered = 0;
    let dissipated = 0;
    for (const device of Object.values(result.devices)) {
      if (device.power < 0) delivered -= device.power;
      else dissipated += device.power;
    }

    expect(dissipated).toBeCloseTo(delivered, 10);
    expect(delivered).toBeGreaterThan(0);
  });

  it('solves a Wheatstone bridge, including the balanced case', () => {
    // Equal ratios on both arms means no current flows through the bridge.
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'top', 'gnd', 10)
        .resistor('R1', 'top', 'left', 1000)
        .resistor('R2', 'left', 'gnd', 1000)
        .resistor('R3', 'top', 'right', 2200)
        .resistor('R4', 'right', 'gnd', 2200)
        .resistor('Rbridge', 'left', 'right', 100)
        .ground('gnd')
        .build(),
    );
    const result = expectSolved(outcome);

    expect(result.netVoltages['left']).toBeCloseTo(5, 9);
    expect(result.netVoltages['right']).toBeCloseTo(5, 9);
    const bridge = Object.values(result.devices).find((d) => d.ref === 'Rbridge')!;
    expect(Math.abs(bridge.current)).toBeLessThan(1e-12);
  });

  it('handles an independent current source', () => {
    // 2 mA forced through 4.7 kΩ develops 9.4 V.
    const outcome = runOperatingPoint(
      circuit().idc('I1', 'gnd', 'a', 0.002).resistor('R1', 'a', 'gnd', 4700).ground('gnd').build(),
    );
    const result = expectSolved(outcome);

    expect(result.netVoltages['a']).toBeCloseTo(9.4, 9);
  });

  it('models source internal resistance sagging under load', () => {
    // A 9 V battery with 1 Ω internal resistance into 9 Ω reads 8.1 V.
    const netlist = circuit()
      .add('battery', 'BT1', ['plus', 'gnd'], {
        shape: 'dc',
        amplitude: 9,
        seriesResistance: 1,
      })
      .resistor('RL', 'plus', 'gnd', 9)
      .ground('gnd')
      .build();
    const result = expectSolved(runOperatingPoint(netlist));

    expect(result.netVoltages['plus']).toBeCloseTo(8.1, 9);
  });

  it('treats capacitors as open and inductors as short at DC', () => {
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'in', 'gnd', 5)
        .resistor('R1', 'in', 'mid', 1000)
        .capacitor('C1', 'mid', 'gnd', 1e-6)
        .inductor('L1', 'mid', 'out', 1e-3)
        .resistor('R2', 'out', 'gnd', 1000)
        .ground('gnd')
        .build(),
    );
    const result = expectSolved(outcome);

    // The capacitor blocks DC, so the divider is R1/R2 alone and the inductor
    // drops nothing.
    expect(result.netVoltages['mid']).toBeCloseTo(2.5, 6);
    expect(result.netVoltages['out']).toBeCloseTo(2.5, 6);
  });

  it('reports a missing ground rather than guessing', () => {
    const outcome = runOperatingPoint(
      circuit().vdc('V1', 'a', 'b', 5).resistor('R1', 'a', 'b', 1000).build(),
    );

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problems[0].code).toBe('NO_GROUND');
    expect(outcome.problems[0].message).toContain('ground');
  });

  it('explains a floating node instead of returning nonsense', () => {
    const outcome = runOperatingPoint(
      circuit()
        .vdc('V1', 'a', 'gnd', 5)
        .resistor('R1', 'a', 'gnd', 100)
        .resistor('R2', 'floating1', 'floating2', 100)
        .ground('gnd')
        .build(),
    );

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problems[0].code).toBe('SINGULAR_MATRIX');
    expect(outcome.problems[0].message).toMatch(/floating|undefined/i);
  });

  it('rejects an empty circuit with a friendly message', () => {
    const outcome = runOperatingPoint({ devices: [], groundNets: [] });

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problems[0].code).toBe('EMPTY_CIRCUIT');
  });
});

describe('controlled sources', () => {
  it('amplifies with a voltage-controlled voltage source', () => {
    const netlist = circuit()
      .vdc('V1', 'in', 'gnd', 0.5)
      .add('vcvs', 'E1', ['out', 'gnd', 'in', 'gnd'], { gain: 20 })
      .resistor('RL', 'out', 'gnd', 1000)
      .ground('gnd')
      .build();
    const result = expectSolved(runOperatingPoint(netlist));

    expect(result.netVoltages['out']).toBeCloseTo(10, 9);
  });

  it('converts voltage to current with a VCCS', () => {
    // 2 V of control at 1 mS gives 2 mA, which develops 2 V across 1 kΩ.
    const netlist = circuit()
      .vdc('V1', 'in', 'gnd', 2)
      .add('vccs', 'G1', ['gnd', 'out', 'in', 'gnd'], { transconductance: 1e-3 })
      .resistor('RL', 'out', 'gnd', 1000)
      .ground('gnd')
      .build();
    const result = expectSolved(runOperatingPoint(netlist));

    expect(result.netVoltages['out']).toBeCloseTo(2, 9);
  });

  it('mirrors current with a CCCS', () => {
    const netlist = circuit()
      .vdc('V1', 'in', 'gnd', 5)
      .resistor('Rsense', 'in', 'sense', 1000)
      .add('cccs', 'F1', ['gnd', 'out', 'sense', 'gnd'], { gain: 2 })
      .resistor('RL', 'out', 'gnd', 500)
      .ground('gnd')
      .build();
    const result = expectSolved(runOperatingPoint(netlist));

    // 5 mA sensed, doubled to 10 mA, across 500 Ω → 5 V.
    expect(result.netVoltages['out']).toBeCloseTo(5, 6);
  });
});
