import { describe, expect, it } from 'vitest';
import { circuit } from '../test/circuitBuilder';
import { runDcSweep } from './dcSweep';
import { runOperatingPoint, type OperatingPointResult } from './operatingPoint';
import type { AnalysisOutcome } from './types';

function solved(outcome: AnalysisOutcome<OperatingPointResult>): OperatingPointResult {
  if (!outcome.ok) throw new Error(outcome.problems.map((p) => p.message).join('; '));
  return outcome.data;
}

describe('diodes', () => {
  it('drops roughly 0.7 V when forward biased', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 5)
          .resistor('R1', 'in', 'anode', 1000)
          .diode('D1', 'anode', 'gnd')
          .ground('gnd')
          .build(),
      ),
    );

    const forwardVoltage = result.netVoltages['anode'];
    expect(forwardVoltage).toBeGreaterThan(0.55);
    expect(forwardVoltage).toBeLessThan(0.85);
  });

  it('blocks current when reverse biased', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 5)
          .resistor('R1', 'in', 'cathode', 1000)
          .diode('D1', 'gnd', 'cathode')
          .ground('gnd')
          .build(),
      ),
    );

    const diode = Object.values(result.devices).find((d) => d.ref === 'D1')!;
    // Only leakage flows, so essentially the whole supply appears across it.
    expect(Math.abs(diode.current)).toBeLessThan(1e-6);
    expect(result.netVoltages['cathode']).toBeGreaterThan(4.9);
  });

  it('rectifies: a series diode passes one polarity only', () => {
    const forward = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 5)
          .diode('D1', 'in', 'out')
          .resistor('RL', 'out', 'gnd', 1000)
          .ground('gnd')
          .build(),
      ),
    );
    const reverse = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', -5)
          .diode('D1', 'in', 'out')
          .resistor('RL', 'out', 'gnd', 1000)
          .ground('gnd')
          .build(),
      ),
    );

    expect(forward.netVoltages['out']).toBeGreaterThan(4);
    expect(Math.abs(reverse.netVoltages['out'])).toBeLessThan(0.01);
  });

  it('regulates at its breakdown voltage when used as a Zener', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 12)
          .resistor('R1', 'in', 'out', 470)
          .add('zener', 'D1', ['gnd', 'out'], { zenerVoltage: 5.1 })
          .ground('gnd')
          .build(),
      ),
    );

    // The Zener holds its node near 5.1 V despite a 12 V supply.
    expect(result.netVoltages['out']).toBeGreaterThan(4.7);
    expect(result.netVoltages['out']).toBeLessThan(5.6);
  });

  it('produces a monotonically rising I-V curve under a DC sweep', () => {
    const outcome = runDcSweep(
      circuit()
        .vdc('V1', 'in', 'gnd', 0)
        .resistor('R1', 'in', 'anode', 10)
        .diode('D1', 'anode', 'gnd')
        .ground('gnd')
        .build(),
      { deviceRef: 'V1', parameter: 'amplitude', start: 0, stop: 1.2, points: 40 },
    );

    if (!outcome.ok) throw new Error(outcome.problems.map((p) => p.message).join('; '));
    const currents = Object.entries(outcome.data.deviceCurrents).find(([id]) =>
      id.startsWith('D1'),
    )![1];

    for (let i = 1; i < currents.length; i++) {
      expect(currents[i]).toBeGreaterThanOrEqual(currents[i - 1] - 1e-12);
    }
    // By 1.2 V through 10 Ω the diode is well into conduction.
    expect(currents[currents.length - 1]).toBeGreaterThan(0.01);
  });

  it('warns when an LED is driven past its rated current', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 5)
          .add('led', 'LED1', ['in', 'gnd'], { colour: 'red', ratedCurrent: 0.02 })
          .ground('gnd')
          .build(),
      ),
    );

    const led = Object.values(result.devices).find((d) => d.ref === 'LED1')!;
    expect(led.warning).toBeDefined();
    expect(led.warning).toMatch(/series resistor/i);
  });
});

describe('bipolar transistors', () => {
  it('amplifies base current by roughly beta in the active region', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VCC', 'vcc', 'gnd', 10)
          .vdc('VB', 'bias', 'gnd', 2)
          .resistor('RB', 'bias', 'base', 100000)
          .resistor('RC', 'vcc', 'collector', 1000)
          .add('npn', 'Q1', ['collector', 'base', 'gnd'], { model: '2N3904' })
          .ground('gnd')
          .build(),
      ),
    );

    const transistor = Object.values(result.devices).find((d) => d.ref === 'Q1')!;
    const collectorCurrent = transistor.pinCurrents[0];
    const baseCurrent = transistor.pinCurrents[1];

    expect(baseCurrent).toBeGreaterThan(0);
    expect(collectorCurrent).toBeGreaterThan(0);
    // Base-emitter drop leaves about 1.3 V across RB → roughly 13 µA.
    expect(baseCurrent).toBeGreaterThan(5e-6);
    expect(baseCurrent).toBeLessThan(30e-6);
    // With beta ≈ 200 the transistor saturates against the 1 kΩ collector load.
    expect(collectorCurrent / baseCurrent).toBeGreaterThan(5);
  });

  it('is off when the base sits at ground', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VCC', 'vcc', 'gnd', 10)
          .resistor('RC', 'vcc', 'collector', 1000)
          .add('npn', 'Q1', ['collector', 'gnd', 'gnd'], {})
          .ground('gnd')
          .build(),
      ),
    );

    // Cut off: the collector is pulled all the way up to the supply.
    expect(result.netVoltages['collector']).toBeGreaterThan(9.9);
  });

  it('saturates when the base is driven hard', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VCC', 'vcc', 'gnd', 5)
          .vdc('VB', 'bias', 'gnd', 5)
          .resistor('RB', 'bias', 'base', 1000)
          .resistor('RC', 'vcc', 'collector', 1000)
          .add('npn', 'Q1', ['collector', 'base', 'gnd'], {})
          .ground('gnd')
          .build(),
      ),
    );

    // A saturated silicon transistor sits at a couple of hundred millivolts.
    expect(result.netVoltages['collector']).toBeLessThan(0.4);
    expect(result.netVoltages['collector']).toBeGreaterThan(0);
  });

  it('works as a PNP with the supply polarity reversed', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VEE', 'vee', 'gnd', -5)
          .vdc('VB', 'bias', 'gnd', -5)
          .resistor('RB', 'bias', 'base', 1000)
          .resistor('RC', 'vee', 'collector', 1000)
          .add('pnp', 'Q1', ['collector', 'base', 'gnd'], {})
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['collector']).toBeGreaterThan(-0.4);
    expect(result.netVoltages['collector']).toBeLessThan(0);
  });
});

describe('MOSFETs', () => {
  it('stays off below the threshold voltage', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VDD', 'vdd', 'gnd', 10)
          .vdc('VG', 'gate', 'gnd', 1)
          .resistor('RD', 'vdd', 'drain', 1000)
          .add('nmos', 'M1', ['drain', 'gate', 'gnd'], { thresholdVoltage: 2 })
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['drain']).toBeGreaterThan(9.9);
  });

  it('turns on hard when the gate is driven well above threshold', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VDD', 'vdd', 'gnd', 10)
          .vdc('VG', 'gate', 'gnd', 10)
          .resistor('RD', 'vdd', 'drain', 1000)
          .add('nmos', 'M1', ['drain', 'gate', 'gnd'], {
            thresholdVoltage: 2,
            transconductance: 0.5,
          })
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['drain']).toBeLessThan(0.5);
  });

  it('draws no gate current', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('VDD', 'vdd', 'gnd', 10)
          .vdc('VG', 'gate', 'gnd', 5)
          .resistor('RD', 'vdd', 'drain', 1000)
          .add('nmos', 'M1', ['drain', 'gate', 'gnd'], { thresholdVoltage: 2 })
          .ground('gnd')
          .build(),
      ),
    );

    const mosfet = Object.values(result.devices).find((d) => d.ref === 'M1')!;
    expect(Math.abs(mosfet.pinCurrents[1])).toBeLessThan(1e-9);
  });
});

describe('operational amplifiers', () => {
  it('follows its input as a unity-gain buffer', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 3)
          .add('opamp', 'U1', ['in', 'out', 'out'], {})
          .resistor('RL', 'out', 'gnd', 10000)
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['out']).toBeCloseTo(3, 3);
  });

  it('inverts and amplifies by the feedback ratio', () => {
    // Rf/Rin = 10 k / 1 k gives a gain of −10.
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 0.5)
          .resistor('Rin', 'in', 'inv', 1000)
          .resistor('Rf', 'inv', 'out', 10000)
          .add('opamp', 'U1', ['gnd', 'inv', 'out'], {})
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['out']).toBeCloseTo(-5, 2);
    // The inverting input is held at a virtual ground by the feedback.
    expect(Math.abs(result.netVoltages['inv'])).toBeLessThan(0.001);
  });

  it('amplifies without inverting when configured as a non-inverting stage', () => {
    // 1 + Rf/Rg = 1 + 9 k / 1 k = 10.
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 0.4)
          .add('opamp', 'U1', ['in', 'fb', 'out'], {})
          .resistor('Rg', 'fb', 'gnd', 1000)
          .resistor('Rf', 'out', 'fb', 9000)
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['out']).toBeCloseTo(4, 2);
  });

  it('clips at the supply rail instead of running away', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 2)
          .resistor('Rin', 'in', 'inv', 1000)
          .resistor('Rf', 'inv', 'out', 100000)
          .add('opamp', 'U1', ['gnd', 'inv', 'out'], {
            supplyPositive: 12,
            supplyNegative: -12,
          })
          .ground('gnd')
          .build(),
      ),
    );

    // A gain of −100 on 2 V wants −200 V; the rail stops it near −11 V.
    expect(result.netVoltages['out']).toBeGreaterThan(-12);
    expect(result.netVoltages['out']).toBeLessThan(-9);
    const opamp = Object.values(result.devices).find((d) => d.ref === 'U1')!;
    expect(opamp.warning).toMatch(/saturated/i);
  });

  it('acts as a comparator with no feedback path', () => {
    const above = solved(
      runOperatingPoint(
        circuit()
          .vdc('VREF', 'ref', 'gnd', 2.5)
          .vdc('VIN', 'in', 'gnd', 3)
          .add('opamp', 'U1', ['in', 'ref', 'out'], { supplyPositive: 5, supplyNegative: 0 })
          .resistor('RL', 'out', 'gnd', 100000)
          .ground('gnd')
          .build(),
      ),
    );
    const below = solved(
      runOperatingPoint(
        circuit()
          .vdc('VREF', 'ref', 'gnd', 2.5)
          .vdc('VIN', 'in', 'gnd', 2)
          .add('opamp', 'U1', ['in', 'ref', 'out'], { supplyPositive: 5, supplyNegative: 0 })
          .resistor('RL', 'out', 'gnd', 100000)
          .ground('gnd')
          .build(),
      ),
    );

    expect(above.netVoltages['out']).toBeGreaterThan(4);
    expect(below.netVoltages['out']).toBeLessThan(1);
  });
});

describe('switches and protection', () => {
  it('passes current only when closed', () => {
    const build = (closed: boolean) =>
      solved(
        runOperatingPoint(
          circuit()
            .vdc('V1', 'in', 'gnd', 9)
            .add('switch', 'S1', ['in', 'load'], { closed })
            .resistor('RL', 'load', 'gnd', 900)
            .ground('gnd')
            .build(),
        ),
      );

    expect(build(true).netVoltages['load']).toBeCloseTo(9, 1);
    expect(build(false).netVoltages['load']).toBeLessThan(0.01);
  });

  it('blows a fuse on overcurrent and latches open', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 12)
          .add('fuse', 'F1', ['in', 'load'], { ratedCurrent: 0.5, resistance: 0.05 })
          .resistor('RL', 'load', 'gnd', 2)
          .ground('gnd')
          .build(),
      ),
    );

    // 12 V into 2 Ω wants 6 A, far past the 0.5 A rating.
    const fuse = Object.values(result.devices).find((d) => d.ref === 'F1')!;
    expect(fuse.warning).toMatch(/blown/i);
    expect(result.netVoltages['load']).toBeLessThan(0.1);
  });

  it('leaves the fuse intact in a healthy circuit', () => {
    const result = solved(
      runOperatingPoint(
        circuit()
          .vdc('V1', 'in', 'gnd', 12)
          .add('fuse', 'F1', ['in', 'load'], { ratedCurrent: 0.5, resistance: 0.05 })
          .resistor('RL', 'load', 'gnd', 100)
          .ground('gnd')
          .build(),
      ),
    );

    const fuse = Object.values(result.devices).find((d) => d.ref === 'F1')!;
    expect(fuse.warning).toBeUndefined();
    expect(result.netVoltages['load']).toBeGreaterThan(11.9);
  });
});

describe('digital logic', () => {
  const gate = (kind: 'logicAnd' | 'logicOr' | 'logicXor' | 'logicNand', a: boolean, b: boolean) =>
    solved(
      runOperatingPoint(
        circuit()
          .add('logicInput', 'A', ['a'], { value: a })
          .add('logicInput', 'B', ['b'], { value: b })
          .add(kind, 'G1', ['a', 'b', 'y'], {})
          .add('logicOutput', 'Y', ['y'], {})
          .ground('gnd')
          .build(),
      ),
    ).netVoltages['y'] > 2.5;

  it('implements the AND truth table', () => {
    expect(gate('logicAnd', false, false)).toBe(false);
    expect(gate('logicAnd', true, false)).toBe(false);
    expect(gate('logicAnd', false, true)).toBe(false);
    expect(gate('logicAnd', true, true)).toBe(true);
  });

  it('implements the OR truth table', () => {
    expect(gate('logicOr', false, false)).toBe(false);
    expect(gate('logicOr', true, false)).toBe(true);
    expect(gate('logicOr', false, true)).toBe(true);
    expect(gate('logicOr', true, true)).toBe(true);
  });

  it('implements the XOR truth table', () => {
    expect(gate('logicXor', false, false)).toBe(false);
    expect(gate('logicXor', true, false)).toBe(true);
    expect(gate('logicXor', false, true)).toBe(true);
    expect(gate('logicXor', true, true)).toBe(false);
  });

  it('implements the NAND truth table', () => {
    expect(gate('logicNand', false, false)).toBe(true);
    expect(gate('logicNand', true, true)).toBe(false);
  });

  it('settles a chain of gates in one solve', () => {
    // NOT(NOT(A)) must reproduce A, which only works if the event loop
    // propagates through both gates before reporting convergence.
    const result = solved(
      runOperatingPoint(
        circuit()
          .add('logicInput', 'A', ['a'], { value: true })
          .add('logicNot', 'G1', ['a', 'mid'], {})
          .add('logicNot', 'G2', ['mid', 'y'], {})
          .ground('gnd')
          .build(),
      ),
    );

    expect(result.netVoltages['mid']).toBeLessThan(1);
    expect(result.netVoltages['y']).toBeGreaterThan(4);
  });
});
