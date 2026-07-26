import { compileNetlist, type CompiledCircuit } from '../compile';
import type { Netlist, ParamValue } from '../model/netlist';
import { measureDevices } from './operatingPoint';
import { CircuitSolver, type SolverOptions } from './solver';
import { problemsFrom, type AnalysisOutcome } from './types';

export interface DcSweepOptions extends Partial<SolverOptions> {
  /** Device whose parameter is being swept, by id or reference designator. */
  deviceRef: string;
  /** Parameter to vary — usually `amplitude` for a source or `resistance`. */
  parameter: string;
  start: number;
  stop: number;
  /** Number of points, inclusive of both endpoints. */
  points: number;
}

export interface DcSweepResult {
  /** The swept parameter's value at each point. */
  values: Float64Array;
  /** Voltage of each net across the sweep. */
  netVoltages: Record<string, Float64Array>;
  /** Current into pin 0 of each device across the sweep. */
  deviceCurrents: Record<string, Float64Array>;
  circuit: CompiledCircuit;
  /** Points where the solver failed, reported rather than silently skipped. */
  failedPoints: number[];
}

/**
 * Sweeps one parameter and records the operating point at each value.
 *
 * This is the analysis behind every characteristic curve in an electronics
 * course: a diode's I-V curve, a transistor's transfer characteristic, the
 * output of a divider as a potentiometer turns. Each point is solved starting
 * from the previous solution, which both speeds convergence and traces
 * hysteretic circuits in the direction the student is sweeping.
 */
export function runDcSweep(
  netlist: Netlist,
  options: DcSweepOptions,
): AnalysisOutcome<DcSweepResult> {
  const target = netlist.devices.find(
    (device) => device.id === options.deviceRef || device.ref === options.deviceRef,
  );

  if (!target) {
    return {
      ok: false,
      problems: [
        {
          code: 'UNKNOWN_DEVICE',
          message: `There is no component called "${options.deviceRef}" to sweep.`,
        },
      ],
    };
  }

  const pointCount = Math.max(2, Math.round(options.points));
  const values = new Float64Array(pointCount);
  const stepSize = (options.stop - options.start) / (pointCount - 1);
  for (let i = 0; i < pointCount; i++) values[i] = options.start + i * stepSize;

  // Compile once per point: a swept value can change a device's model
  // (a resistance, a source shape), and re-reading parameters is cheap next to
  // the solve itself.
  let circuit: CompiledCircuit | null = null;
  const nodeSamples = new Map<string, number[]>();
  const currentSamples = new Map<string, number[]>();
  const failedPoints: number[] = [];
  let previousSolution: Float64Array | undefined;
  const warnings: string[] = [];

  for (let index = 0; index < pointCount; index++) {
    const swept: Netlist = {
      ...netlist,
      devices: netlist.devices.map((device) =>
        device.id === target.id
          ? {
              ...device,
              params: { ...device.params, [options.parameter]: values[index] as ParamValue },
            }
          : device,
      ),
    };

    const compiled = compileNetlist(swept);
    if (!compiled.ok) return { ok: false, problems: problemsFrom(compiled.errors) };
    circuit = compiled.circuit;

    const solver = new CircuitSolver(circuit, options);
    solver.reset();
    const result = solver.solveOperatingPoint(previousSolution);

    if (!result.converged) {
      failedPoints.push(values[index]);
      if (warnings.length === 0 && result.failure) warnings.push(result.failure.message);
      // Keep the previous solution so the sweep can pick up after a bad point.
      pushSamples(
        circuit,
        nodeSamples,
        currentSamples,
        previousSolution ?? result.solution,
        solver,
      );
      continue;
    }

    previousSolution = Float64Array.from(result.solution);
    pushSamples(circuit, nodeSamples, currentSamples, result.solution, solver);
  }

  if (!circuit) {
    return {
      ok: false,
      problems: [{ code: 'EMPTY_CIRCUIT', message: 'There is nothing to sweep.' }],
    };
  }

  if (failedPoints.length > 0) {
    warnings.push(
      `${failedPoints.length} of ${pointCount} sweep points did not converge and are shown as ` +
        'the last valid value.',
    );
  }

  const netVoltages: Record<string, Float64Array> = {};
  for (const [net, samples] of nodeSamples) netVoltages[net] = Float64Array.from(samples);
  const deviceCurrents: Record<string, Float64Array> = {};
  for (const [id, samples] of currentSamples) deviceCurrents[id] = Float64Array.from(samples);

  return {
    ok: true,
    warnings,
    data: { values, netVoltages, deviceCurrents, circuit, failedPoints },
  };
}

function pushSamples(
  circuit: CompiledCircuit,
  nodeSamples: Map<string, number[]>,
  currentSamples: Map<string, number[]>,
  solution: Float64Array,
  solver: CircuitSolver,
): void {
  circuit.nodeNames.forEach((name, index) => {
    if (!nodeSamples.has(name)) nodeSamples.set(name, []);
    nodeSamples.get(name)!.push(solution[index]);
  });
  for (const net of circuit.groundNets) {
    if (!nodeSamples.has(net)) nodeSamples.set(net, []);
    nodeSamples.get(net)!.push(0);
  }

  const context = solver.makeContext(0, 0, solution, true);
  const measurements = measureDevices(circuit, solution, context).byId;
  for (const [id, measurement] of Object.entries(measurements)) {
    if (!currentSamples.has(id)) currentSamples.set(id, []);
    currentSamples.get(id)!.push(measurement.current);
  }
}
