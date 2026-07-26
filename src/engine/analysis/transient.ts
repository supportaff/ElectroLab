import { compileNetlist, type CompiledCircuit } from '../compile';
import type { Netlist } from '../model/netlist';
import { CircuitSolver, type SolverOptions } from './solver';
import { measureDevices } from './operatingPoint';
import { problemsFrom, type AnalysisOutcome, type DeviceMeasurement } from './types';

export interface TransientOptions extends Partial<SolverOptions> {
  /** Total simulated duration in seconds. */
  stopTime: number;
  /** Nominal timestep in seconds. Also the maximum when stepping adaptively. */
  timeStep: number;
  /** Discard everything before this time — useful for skipping start-up. */
  startTime?: number;
  /**
   * Let the solver shrink the timestep when a signal is changing quickly.
   * Off gives evenly spaced samples, which is easier to export and to reason
   * about; on gives accuracy through fast edges without a tiny fixed step.
   */
  adaptive?: boolean;
  /** Smallest timestep the adaptive controller may take. */
  minimumTimeStep?: number;
  /** Cap on stored samples, so a long run cannot exhaust memory. */
  maximumSamples?: number;
  /**
   * Start from the DC operating point instead of from zero. Turning this off is
   * how a student watches a capacitor charge from empty.
   */
  useOperatingPoint?: boolean;
}

export interface TransientResult {
  /** Sample times in seconds. */
  time: Float64Array;
  /** Voltage waveform per net, keyed by net name. */
  netVoltages: Record<string, Float64Array>;
  /** Current waveform per device, keyed by device id — current into pin 0. */
  deviceCurrents: Record<string, Float64Array>;
  /** Device measurements at the final sample. */
  finalMeasurements: Record<string, DeviceMeasurement>;
  circuit: CompiledCircuit;
  /** Warnings raised during the run, deduplicated. */
  warnings: string[];
  /** Set when the run stopped early; the samples collected so far are valid. */
  truncatedAt?: number;
}

const MAX_SAMPLES_DEFAULT = 200_000;

/**
 * Runs a time-domain simulation.
 *
 * The loop is a straightforward march through time, but two details matter for
 * a teaching tool. First, the run starts from the DC operating point by
 * default, so a circuit does not spend its first millisecond settling from an
 * arbitrary zero state. Second, when a step fails to converge the solver
 * halves the step and retries rather than aborting — a switching circuit
 * routinely needs a much smaller step for a few microseconds around an edge,
 * and failing the whole run for that would be useless.
 */
export function runTransient(
  netlist: Netlist,
  options: TransientOptions,
): AnalysisOutcome<TransientResult> {
  const compiled = compileNetlist(netlist);
  if (!compiled.ok) return { ok: false, problems: problemsFrom(compiled.errors) };

  const { circuit } = compiled;
  const stopTime = Math.max(0, options.stopTime);
  const startTime = Math.max(0, options.startTime ?? 0);
  const nominalStep = Math.max(1e-15, options.timeStep);
  const minimumStep = Math.max(1e-18, options.minimumTimeStep ?? nominalStep / 1000);
  const adaptive = options.adaptive ?? true;
  const maximumSamples = options.maximumSamples ?? MAX_SAMPLES_DEFAULT;

  const solver = new CircuitSolver(circuit, options);
  solver.reset();

  const unknownCount = Math.max(1, circuit.unknownCount);
  let previous = new Float64Array(unknownCount);

  // Settle at the operating point so the run begins from a physical state.
  if (options.useOperatingPoint ?? true) {
    const operatingPoint = solver.solveOperatingPoint();
    if (!operatingPoint.converged) {
      return {
        ok: false,
        problems: [
          {
            code: operatingPoint.failure?.code ?? 'NO_CONVERGENCE',
            message:
              (operatingPoint.failure?.message ??
                'The circuit could not be solved before the run started.') +
              ' The simulation needs a valid starting state before it can step through time.',
          },
        ],
      };
    }
    previous = Float64Array.from(operatingPoint.solution);
    solver.commit(solver.makeContext(0, 0, previous, true));
  }

  const times: number[] = [];
  const nodeSamples: number[][] = circuit.nodeNames.map(() => []);
  const currentSamples = new Map<string, number[]>();
  for (const device of circuit.devices) currentSamples.set(device.id, []);

  const warnings = new Set<string>();
  let time = 0;
  let step = nominalStep;
  let truncatedAt: number | undefined;

  const record = (at: number, solution: Float64Array) => {
    if (at < startTime) return;
    if (times.length >= maximumSamples) return;
    times.push(at);
    for (let i = 0; i < nodeSamples.length; i++) nodeSamples[i].push(solution[i]);
    const context = solver.makeContext(at, step, previous);
    for (const device of circuit.devices) {
      currentSamples.get(device.id)!.push(device.pinCurrent(0, solution, context));
      const warning = device.checkRatings(solution, context);
      if (warning) warnings.add(warning);
    }
  };

  record(0, previous);

  let guard = 0;
  const guardLimit = maximumSamples * 8 + 1000;

  while (time < stopTime) {
    guard += 1;
    if (guard > guardLimit) {
      truncatedAt = time;
      warnings.add(
        'The run was stopped early because it needed far more steps than expected. ' +
          'Try a larger timestep or a shorter stop time.',
      );
      break;
    }

    const remaining = stopTime - time;
    let attempt = Math.min(step, remaining);
    let result = solver.solveTimestep(time + attempt, attempt, previous);

    // Retry with progressively smaller steps through difficult moments such as
    // a switching edge or a diode turning on.
    while (!result.converged && attempt > minimumStep) {
      attempt = Math.max(minimumStep, attempt / 4);
      result = solver.solveTimestep(time + attempt, attempt, previous);
    }

    if (!result.converged) {
      truncatedAt = time;
      warnings.add(
        result.failure?.message ?? 'The simulation could not continue past this point in time.',
      );
      break;
    }

    time += attempt;
    const solution = Float64Array.from(result.solution);
    solver.commit(solver.makeContext(time, attempt, previous));
    previous = solution;
    record(time, solution);

    if (adaptive) {
      // Converging quickly means the step can grow again; a hard step means
      // the circuit is doing something and deserves finer resolution.
      if (result.iterations <= 3) step = Math.min(nominalStep, attempt * 1.6);
      else if (result.iterations > 12) step = Math.max(minimumStep, attempt / 2);
    }

    if (times.length >= maximumSamples) {
      truncatedAt = time;
      warnings.add(
        `The run stopped after ${maximumSamples.toLocaleString()} samples. ` +
          'Increase the timestep to cover the full duration.',
      );
      break;
    }
  }

  const netVoltages: Record<string, Float64Array> = {};
  circuit.nodeNames.forEach((name, index) => {
    netVoltages[name] = Float64Array.from(nodeSamples[index]);
  });
  for (const net of circuit.groundNets) {
    netVoltages[net] = new Float64Array(times.length);
  }

  const deviceCurrents: Record<string, Float64Array> = {};
  for (const [id, samples] of currentSamples) {
    deviceCurrents[id] = Float64Array.from(samples);
  }

  const finalContext = solver.makeContext(time, step, previous);
  const finalMeasurements = measureDevices(circuit, previous, finalContext).byId;

  return {
    ok: true,
    warnings: [...warnings],
    data: {
      time: Float64Array.from(times),
      netVoltages,
      deviceCurrents,
      finalMeasurements,
      circuit,
      warnings: [...warnings],
      truncatedAt,
    },
  };
}

/** Root-mean-square of a waveform — what an AC voltmeter would read. */
export function rootMeanSquare(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < samples.length; i++) total += samples[i] * samples[i];
  return Math.sqrt(total / samples.length);
}

/** Arithmetic mean — the DC component of a waveform. */
export function meanValue(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < samples.length; i++) total += samples[i];
  return total / samples.length;
}

export interface WaveformStatistics {
  minimum: number;
  maximum: number;
  peakToPeak: number;
  mean: number;
  rms: number;
  /** Estimated fundamental frequency from zero crossings, in Hz. 0 if none. */
  frequency: number;
}

/**
 * Summarises a waveform the way an oscilloscope's measurement panel does.
 * Frequency comes from mean-crossing intervals rather than an FFT, which is
 * both cheaper and more robust for the periodic signals a lab produces.
 */
export function summariseWaveform(
  time: ArrayLike<number>,
  samples: ArrayLike<number>,
): WaveformStatistics {
  if (samples.length === 0) {
    return { minimum: 0, maximum: 0, peakToPeak: 0, mean: 0, rms: 0, frequency: 0 };
  }

  let minimum = Infinity;
  let maximum = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i] < minimum) minimum = samples[i];
    if (samples[i] > maximum) maximum = samples[i];
  }

  const mean = meanValue(samples);
  const rms = rootMeanSquare(samples);

  // Hysteresis around the mean keeps noise from producing spurious crossings.
  const amplitude = (maximum - minimum) / 2;
  const hysteresis = amplitude * 0.1;
  const crossings: number[] = [];
  let armed = samples[0] < mean;

  for (let i = 1; i < samples.length; i++) {
    if (armed && samples[i] > mean + hysteresis) {
      // Linear interpolation to the exact crossing time.
      const previous = samples[i - 1];
      const fraction = (mean - previous) / (samples[i] - previous || 1);
      crossings.push(time[i - 1] + fraction * (time[i] - time[i - 1]));
      armed = false;
    } else if (!armed && samples[i] < mean - hysteresis) {
      armed = true;
    }
  }

  let frequency = 0;
  if (crossings.length >= 2) {
    const span = crossings[crossings.length - 1] - crossings[0];
    if (span > 0) frequency = (crossings.length - 1) / span;
  }

  return { minimum, maximum, peakToPeak: maximum - minimum, mean, rms, frequency };
}
