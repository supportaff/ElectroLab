import { compileNetlist, type CompiledCircuit } from '../compile';
import { ComplexMatrix, decibels, phase, solveComplexSystem, type Complex } from '../math/complex';
import type { Netlist } from '../model/netlist';
import { AcStamper } from '../mna/acStamper';
import { CircuitSolver, type SolverOptions } from './solver';
import { problemsFrom, type AnalysisOutcome } from './types';

export type SweepScale = 'decade' | 'octave' | 'linear';

export interface AcOptions extends Partial<SolverOptions> {
  startFrequency: number;
  stopFrequency: number;
  /** Points per decade/octave, or total points for a linear sweep. */
  pointsPerDecade?: number;
  scale?: SweepScale;
}

export interface AcResult {
  frequencies: Float64Array;
  /** Complex node voltage per net at each frequency. */
  netPhasors: Record<string, Complex[]>;
  /** Magnitude in dB per net. */
  netMagnitudeDb: Record<string, Float64Array>;
  /** Phase in degrees per net, unwrapped. */
  netPhaseDegrees: Record<string, Float64Array>;
  circuit: CompiledCircuit;
}

/** Builds the frequency points for a sweep. */
export function sweepFrequencies(
  start: number,
  stop: number,
  pointsPer: number,
  scale: SweepScale,
): Float64Array {
  const low = Math.max(1e-6, Math.min(start, stop));
  const high = Math.max(low * 1.0000001, Math.max(start, stop));

  if (scale === 'linear') {
    const count = Math.max(2, Math.round(pointsPer));
    const points = new Float64Array(count);
    const stepSize = (high - low) / (count - 1);
    for (let i = 0; i < count; i++) points[i] = low + i * stepSize;
    return points;
  }

  const perDecade = scale === 'octave' ? pointsPer / Math.log10(2) : pointsPer;
  const decades = Math.log10(high / low);
  const count = Math.max(2, Math.round(decades * perDecade) + 1);
  const points = new Float64Array(count);
  const ratio = Math.pow(high / low, 1 / (count - 1));
  for (let i = 0; i < count; i++) points[i] = low * Math.pow(ratio, i);
  return points;
}

/**
 * Small-signal frequency response.
 *
 * The circuit is first solved for its DC operating point, then linearised
 * about it and solved once per frequency in the complex domain. That two-step
 * structure is what lets a Bode plot of a transistor amplifier mean anything:
 * the gain being plotted is the gain at the bias point the student actually
 * chose, not at some idealised one.
 */
export function runAcSweep(netlist: Netlist, options: AcOptions): AnalysisOutcome<AcResult> {
  const compiled = compileNetlist(netlist);
  if (!compiled.ok) return { ok: false, problems: problemsFrom(compiled.errors) };

  const { circuit } = compiled;
  const solver = new CircuitSolver(circuit, options);
  solver.reset();

  const operatingPoint = solver.solveOperatingPoint();
  if (!operatingPoint.converged) {
    return {
      ok: false,
      problems: [
        {
          code: operatingPoint.failure?.code ?? 'NO_CONVERGENCE',
          message:
            (operatingPoint.failure?.message ?? 'The circuit could not be solved.') +
            ' A frequency response is measured around the DC operating point, so that has to ' +
            'work first.',
        },
      ],
    };
  }

  const frequencies = sweepFrequencies(
    options.startFrequency,
    options.stopFrequency,
    options.pointsPerDecade ?? 20,
    options.scale ?? 'decade',
  );

  const size = Math.max(1, circuit.unknownCount);
  const netPhasors: Record<string, Complex[]> = {};
  for (const name of circuit.nodeNames) netPhasors[name] = [];
  for (const net of circuit.groundNets) netPhasors[net] = [];

  const warnings: string[] = [];

  for (let index = 0; index < frequencies.length; index++) {
    const omega = 2 * Math.PI * frequencies[index];
    const matrix = new ComplexMatrix(size);
    const rhs = new Float64Array(size * 2);
    const stamper = new AcStamper(matrix, rhs);

    for (const device of circuit.devices) device.stampAc(stamper, omega, operatingPoint.solution);

    const { x, singular } = solveComplexSystem(matrix, rhs);
    if (singular && warnings.length === 0) {
      warnings.push(
        'The circuit is singular at some frequencies, so parts of the response may be unreliable.',
      );
    }

    circuit.nodeNames.forEach((name, node) => {
      netPhasors[name].push({ re: x[node * 2], im: x[node * 2 + 1] });
    });
    for (const net of circuit.groundNets) netPhasors[net].push({ re: 0, im: 0 });
  }

  const netMagnitudeDb: Record<string, Float64Array> = {};
  const netPhaseDegrees: Record<string, Float64Array> = {};

  for (const [net, phasors] of Object.entries(netPhasors)) {
    netMagnitudeDb[net] = Float64Array.from(phasors, decibels);
    netPhaseDegrees[net] = unwrapPhase(
      Float64Array.from(phasors, (z) => (phase(z) * 180) / Math.PI),
    );
  }

  return {
    ok: true,
    warnings,
    data: { frequencies, netPhasors, netMagnitudeDb, netPhaseDegrees, circuit },
  };
}

/**
 * Removes the ±180° jumps `atan2` introduces, so a phase plot reads as one
 * continuous curve rather than a sawtooth.
 */
export function unwrapPhase(degrees: Float64Array): Float64Array {
  const unwrapped = Float64Array.from(degrees);
  let offset = 0;
  for (let i = 1; i < unwrapped.length; i++) {
    const difference = degrees[i] - degrees[i - 1];
    if (difference > 180) offset -= 360;
    else if (difference < -180) offset += 360;
    unwrapped[i] = degrees[i] + offset;
  }
  return unwrapped;
}

export interface BodeSummary {
  /** Low-frequency gain in dB. */
  dcGainDb: number;
  /** Peak gain in dB and the frequency it occurs at. */
  peakGainDb: number;
  peakFrequency: number;
  /** −3 dB frequencies relative to the peak. `null` when the curve never crosses. */
  lowerCutoff: number | null;
  upperCutoff: number | null;
  /** −3 dB bandwidth in Hz, when both cutoffs exist. */
  bandwidth: number | null;
}

/**
 * Extracts the numbers a student is actually asked to report from a Bode plot,
 * so the answer does not depend on how carefully they can read a log axis.
 */
export function summariseBode(frequencies: Float64Array, magnitudeDb: Float64Array): BodeSummary {
  if (frequencies.length === 0) {
    return {
      dcGainDb: 0,
      peakGainDb: 0,
      peakFrequency: 0,
      lowerCutoff: null,
      upperCutoff: null,
      bandwidth: null,
    };
  }

  let peakGainDb = -Infinity;
  let peakIndex = 0;
  for (let i = 0; i < magnitudeDb.length; i++) {
    if (magnitudeDb[i] > peakGainDb) {
      peakGainDb = magnitudeDb[i];
      peakIndex = i;
    }
  }

  const target = peakGainDb - 3;
  const lowerCutoff = crossingBelow(frequencies, magnitudeDb, target, peakIndex, -1);
  const upperCutoff = crossingBelow(frequencies, magnitudeDb, target, peakIndex, 1);

  return {
    dcGainDb: magnitudeDb[0],
    peakGainDb,
    peakFrequency: frequencies[peakIndex],
    lowerCutoff,
    upperCutoff,
    bandwidth: lowerCutoff !== null && upperCutoff !== null ? upperCutoff - lowerCutoff : null,
  };
}

/** Walks outward from the peak to find where the response first drops below `target`. */
function crossingBelow(
  frequencies: Float64Array,
  magnitudeDb: Float64Array,
  target: number,
  from: number,
  direction: 1 | -1,
): number | null {
  for (let i = from; i >= 0 && i < magnitudeDb.length; i += direction) {
    if (magnitudeDb[i] > target) continue;
    const previous = i - direction;
    if (previous < 0 || previous >= magnitudeDb.length) return frequencies[i];
    // Interpolate on a log-frequency axis, which is where the curve is linear.
    const span = magnitudeDb[previous] - magnitudeDb[i];
    const fraction = span === 0 ? 0 : (magnitudeDb[previous] - target) / span;
    const logLow = Math.log10(frequencies[previous]);
    const logHigh = Math.log10(frequencies[i]);
    return Math.pow(10, logLow + fraction * (logHigh - logLow));
  }
  return null;
}
