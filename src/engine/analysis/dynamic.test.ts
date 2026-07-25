import { describe, expect, it } from 'vitest';
import { circuit } from '../test/circuitBuilder';
import { runAcSweep, summariseBode } from './ac';
import { runTransient, summariseWaveform, type TransientResult } from './transient';
import type { AnalysisOutcome } from './types';

function solved<T>(outcome: AnalysisOutcome<T>): T {
  if (!outcome.ok) throw new Error(outcome.problems.map((p) => p.message).join('; '));
  return outcome.data;
}

/** Value of a waveform at the sample nearest `target` seconds. */
function sampleAt(result: TransientResult, net: string, target: number): number {
  const { time } = result;
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < time.length; i++) {
    const distance = Math.abs(time[i] - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return result.netVoltages[net][best];
}

describe('transient analysis', () => {
  it('charges an RC network on the textbook exponential', () => {
    // τ = 1 kΩ × 1 µF = 1 ms. After one τ the capacitor holds 63.2% of 10 V.
    const result = solved(
      runTransient(
        circuit()
          .vdc('V1', 'in', 'gnd', 10)
          .resistor('R1', 'in', 'out', 1000)
          .capacitor('C1', 'out', 'gnd', 1e-6)
          .ground('gnd')
          .build(),
        { stopTime: 5e-3, timeStep: 1e-6, useOperatingPoint: false, adaptive: false },
      ),
    );

    expect(sampleAt(result, 'out', 1e-3)).toBeCloseTo(6.32, 1);
    expect(sampleAt(result, 'out', 2e-3)).toBeCloseTo(8.65, 1);
    expect(sampleAt(result, 'out', 3e-3)).toBeCloseTo(9.5, 1);
    // Five time constants is close enough to fully charged.
    expect(sampleAt(result, 'out', 5e-3)).toBeGreaterThan(9.9);
  });

  it('discharges a pre-charged capacitor through a resistor', () => {
    const result = solved(
      runTransient(
        circuit()
          .capacitor('C1', 'out', 'gnd', 1e-6, 10)
          .resistor('R1', 'out', 'gnd', 1000)
          .ground('gnd')
          .build(),
        { stopTime: 3e-3, timeStep: 1e-6, useOperatingPoint: false, adaptive: false },
      ),
    );

    // After one time constant, 36.8% of the initial charge remains.
    expect(sampleAt(result, 'out', 1e-3)).toBeCloseTo(3.68, 1);
    expect(sampleAt(result, 'out', 3e-3)).toBeLessThan(0.6);
  });

  it('builds current in an RL circuit at the matching time constant', () => {
    // τ = L/R = 10 mH / 100 Ω = 100 µs; the final current is 12 V / 100 Ω.
    const result = solved(
      runTransient(
        circuit()
          .vdc('V1', 'in', 'gnd', 12)
          .inductor('L1', 'in', 'mid', 10e-3)
          .resistor('R1', 'mid', 'gnd', 100)
          .ground('gnd')
          .build(),
        { stopTime: 500e-6, timeStep: 1e-7, useOperatingPoint: false, adaptive: false },
      ),
    );

    const inductorId = Object.keys(result.deviceCurrents).find((id) => id.startsWith('L1'))!;
    const currents = result.deviceCurrents[inductorId];
    const index = Array.from(result.time).findIndex((t) => t >= 100e-6);

    expect(currents[index]).toBeCloseTo(0.12 * 0.632, 2);
    expect(currents[currents.length - 1]).toBeCloseTo(0.12, 2);
  });

  it('oscillates an LC tank at its resonant frequency', () => {
    // f = 1 / (2π√(LC)) with L = 1 mH, C = 1 µF → about 5.03 kHz.
    const expected = 1 / (2 * Math.PI * Math.sqrt(1e-3 * 1e-6));
    const result = solved(
      runTransient(
        circuit()
          .capacitor('C1', 'tank', 'gnd', 1e-6, 5)
          .inductor('L1', 'tank', 'gnd', 1e-3)
          .resistor('R1', 'tank', 'gnd', 1e6)
          .ground('gnd')
          .build(),
        {
          stopTime: 2e-3,
          timeStep: 2e-7,
          useOperatingPoint: false,
          adaptive: false,
          integration: 'trapezoidal',
        },
      ),
    );

    const statistics = summariseWaveform(result.time, result.netVoltages['tank']);
    expect(statistics.frequency).toBeGreaterThan(expected * 0.93);
    expect(statistics.frequency).toBeLessThan(expected * 1.07);
    // A high-Q tank should still be swinging at the end of the run.
    expect(statistics.peakToPeak).toBeGreaterThan(8);
  });

  it('reproduces a sine source faithfully', () => {
    const result = solved(
      runTransient(
        circuit()
          .vsine('V1', 'in', 'gnd', 5, 1000)
          .resistor('R1', 'in', 'gnd', 1000)
          .ground('gnd')
          .build(),
        { stopTime: 5e-3, timeStep: 2e-6, adaptive: false },
      ),
    );

    const statistics = summariseWaveform(result.time, result.netVoltages['in']);
    expect(statistics.frequency).toBeCloseTo(1000, -1);
    expect(statistics.peakToPeak).toBeCloseTo(10, 1);
    // The RMS of a 5 V peak sine is 5/√2 ≈ 3.54 V.
    expect(statistics.rms).toBeCloseTo(3.54, 1);
    expect(Math.abs(statistics.mean)).toBeLessThan(0.2);
  });

  it('half-wave rectifies a sine, keeping only the positive half', () => {
    const result = solved(
      runTransient(
        circuit()
          .vsine('V1', 'in', 'gnd', 10, 50)
          .diode('D1', 'in', 'out')
          .resistor('RL', 'out', 'gnd', 1000)
          .ground('gnd')
          .build(),
        { stopTime: 40e-3, timeStep: 20e-6, adaptive: false },
      ),
    );

    const output = result.netVoltages['out'];
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const value of output) {
      if (value < minimum) minimum = value;
      if (value > maximum) maximum = value;
    }

    // The negative half is blocked, and the positive peak loses a diode drop.
    expect(minimum).toBeGreaterThan(-0.1);
    expect(maximum).toBeGreaterThan(9);
    expect(maximum).toBeLessThan(10);
    // A half-wave rectified sine has a positive average.
    expect(summariseWaveform(result.time, output).mean).toBeGreaterThan(1);
  });

  it('smooths a rectified waveform with a reservoir capacitor', () => {
    const result = solved(
      runTransient(
        circuit()
          .vsine('V1', 'in', 'gnd', 10, 50)
          .diode('D1', 'in', 'out')
          .capacitor('C1', 'out', 'gnd', 100e-6)
          .resistor('RL', 'out', 'gnd', 1000)
          .ground('gnd')
          .build(),
        { stopTime: 100e-3, timeStep: 20e-6, adaptive: false, useOperatingPoint: false },
      ),
    );

    // Look at the last cycle, once the reservoir has filled.
    const start = Array.from(result.time).findIndex((t) => t >= 80e-3);
    const tail = result.netVoltages['out'].slice(start);
    const statistics = summariseWaveform(result.time.slice(start), tail);

    expect(statistics.mean).toBeGreaterThan(8);
    // Smoothing should leave far less ripple than the 9 V unsmoothed swing.
    expect(statistics.peakToPeak).toBeLessThan(3);
  });

  it('switches a transient run from the DC operating point without a jump', () => {
    const result = solved(
      runTransient(
        circuit()
          .vdc('V1', 'in', 'gnd', 5)
          .resistor('R1', 'in', 'out', 1000)
          .capacitor('C1', 'out', 'gnd', 1e-6)
          .ground('gnd')
          .build(),
        { stopTime: 1e-3, timeStep: 1e-6, useOperatingPoint: true, adaptive: false },
      ),
    );

    // Starting from the operating point, the capacitor is already charged.
    for (const value of result.netVoltages['out']) {
      expect(value).toBeCloseTo(5, 3);
    }
  });

  it('reports a problem instead of producing nonsense for an unsolvable circuit', () => {
    const outcome = runTransient(circuit().resistor('R1', 'a', 'b', 100).build(), {
      stopTime: 1e-3,
      timeStep: 1e-6,
    });

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problems[0].code).toBe('NO_GROUND');
  });
});

describe('AC analysis', () => {
  it('finds the cutoff of an RC low-pass filter', () => {
    // fc = 1 / (2πRC) with 1 kΩ and 159 nF → about 1 kHz.
    const capacitance = 159e-9;
    const expected = 1 / (2 * Math.PI * 1000 * capacitance);

    const result = solved(
      runAcSweep(
        circuit()
          .vsine('V1', 'in', 'gnd', 1, 1000)
          .resistor('R1', 'in', 'out', 1000)
          .capacitor('C1', 'out', 'gnd', capacitance)
          .ground('gnd')
          .build(),
        { startFrequency: 1, stopFrequency: 1e6, pointsPerDecade: 40 },
      ),
    );

    const summary = summariseBode(result.frequencies, result.netMagnitudeDb['out']);
    expect(summary.dcGainDb).toBeCloseTo(0, 1);
    expect(summary.upperCutoff).not.toBeNull();
    expect(summary.upperCutoff!).toBeGreaterThan(expected * 0.9);
    expect(summary.upperCutoff!).toBeLessThan(expected * 1.1);
  });

  it('rolls off a low-pass filter at 20 dB per decade', () => {
    const result = solved(
      runAcSweep(
        circuit()
          .vsine('V1', 'in', 'gnd', 1, 1000)
          .resistor('R1', 'in', 'out', 1000)
          .capacitor('C1', 'out', 'gnd', 1e-6)
          .ground('gnd')
          .build(),
        { startFrequency: 10, stopFrequency: 1e6, pointsPerDecade: 20 },
      ),
    );

    const { frequencies, netMagnitudeDb } = result;
    const magnitude = netMagnitudeDb['out'];
    const at10k = magnitude[nearestIndex(frequencies, 10000)];
    const at100k = magnitude[nearestIndex(frequencies, 100000)];

    expect(at10k - at100k).toBeCloseTo(20, 0);
  });

  it('passes high frequencies through a high-pass filter', () => {
    const result = solved(
      runAcSweep(
        circuit()
          .vsine('V1', 'in', 'gnd', 1, 1000)
          .capacitor('C1', 'in', 'out', 1e-6)
          .resistor('R1', 'out', 'gnd', 1000)
          .ground('gnd')
          .build(),
        { startFrequency: 1, stopFrequency: 1e6, pointsPerDecade: 20 },
      ),
    );

    const { frequencies, netMagnitudeDb } = result;
    const magnitude = netMagnitudeDb['out'];
    expect(magnitude[nearestIndex(frequencies, 1)]).toBeLessThan(-40);
    expect(magnitude[nearestIndex(frequencies, 100000)]).toBeCloseTo(0, 1);
  });

  it('peaks at resonance in a series RLC circuit', () => {
    // f₀ = 1 / (2π√(LC)) with 10 mH and 100 nF → about 5.03 kHz.
    const expected = 1 / (2 * Math.PI * Math.sqrt(10e-3 * 100e-9));

    const result = solved(
      runAcSweep(
        circuit()
          .vsine('V1', 'in', 'gnd', 1, 1000)
          .inductor('L1', 'in', 'mid', 10e-3)
          .capacitor('C1', 'mid', 'out', 100e-9)
          .resistor('R1', 'out', 'gnd', 50)
          .ground('gnd')
          .build(),
        { startFrequency: 100, stopFrequency: 1e6, pointsPerDecade: 100 },
      ),
    );

    const summary = summariseBode(result.frequencies, result.netMagnitudeDb['out']);
    expect(summary.peakFrequency).toBeGreaterThan(expected * 0.95);
    expect(summary.peakFrequency).toBeLessThan(expected * 1.05);
  });

  it('shifts phase by 90 degrees far above an RC cutoff', () => {
    const result = solved(
      runAcSweep(
        circuit()
          .vsine('V1', 'in', 'gnd', 1, 1000)
          .resistor('R1', 'in', 'out', 1000)
          .capacitor('C1', 'out', 'gnd', 1e-6)
          .ground('gnd')
          .build(),
        { startFrequency: 1, stopFrequency: 1e6, pointsPerDecade: 20 },
      ),
    );

    const phase = result.netPhaseDegrees['out'];
    expect(phase[0]).toBeCloseTo(0, 0);
    expect(phase[phase.length - 1]).toBeCloseTo(-90, 0);
  });

  it('reports the gain-bandwidth roll-off of an op-amp stage', () => {
    const result = solved(
      runAcSweep(
        circuit()
          .vsine('V1', 'in', 'gnd', 1, 1000)
          .resistor('Rin', 'in', 'inv', 1000)
          .resistor('Rf', 'inv', 'out', 10000)
          .add('opamp', 'U1', ['gnd', 'inv', 'out'], { openLoopGain: 1e5, gainBandwidth: 1e6 })
          .ground('gnd')
          .build(),
        { startFrequency: 10, stopFrequency: 1e7, pointsPerDecade: 20 },
      ),
    );

    const summary = summariseBode(result.frequencies, result.netMagnitudeDb['out']);
    // A gain of 10 is 20 dB, and 1 MHz GBW over a gain of 10 gives ~100 kHz.
    expect(summary.dcGainDb).toBeCloseTo(20, 0);
    expect(summary.upperCutoff!).toBeGreaterThan(60e3);
    expect(summary.upperCutoff!).toBeLessThan(160e3);
  });
});

function nearestIndex(values: Float64Array, target: number): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < values.length; i++) {
    const distance = Math.abs(values[i] - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}
