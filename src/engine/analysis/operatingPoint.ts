import { compileNetlist, type CompiledCircuit } from '../compile';
import type { Device } from '../devices/base';
import type { Netlist } from '../model/netlist';
import type { SolveContext } from '../mna/stamper';
import { CircuitSolver, type SolverOptions } from './solver';
import { problemsFrom, type AnalysisOutcome, type DeviceMeasurement } from './types';

export interface OperatingPointResult {
  /** Voltage of every net, including ground nets at exactly 0 V. */
  netVoltages: Record<string, number>;
  /** Measurements keyed by device id. */
  devices: Record<string, DeviceMeasurement>;
  /** Total power delivered by sources, in watts. */
  totalPower: number;
  /** Raw solution vector, for callers that need branch currents directly. */
  solution: Float64Array;
  circuit: CompiledCircuit;
  iterations: number;
}

/**
 * Computes the steady-state DC operating point.
 *
 * This is the answer to "what does my circuit do when I switch it on and wait":
 * capacitors have finished charging, inductors are behaving as wire, and every
 * node has settled. It is also the linearisation point every AC sweep starts
 * from.
 */
export function runOperatingPoint(
  netlist: Netlist,
  options: Partial<SolverOptions> = {},
): AnalysisOutcome<OperatingPointResult> {
  const compiled = compileNetlist(netlist);
  if (!compiled.ok) return { ok: false, problems: problemsFrom(compiled.errors) };

  const { circuit } = compiled;
  const solver = new CircuitSolver(circuit, options);
  solver.reset();

  const result = solver.solveOperatingPoint();
  if (!result.converged) {
    return {
      ok: false,
      problems: [
        {
          code: result.failure?.code ?? 'NO_CONVERGENCE',
          message: result.failure?.message ?? 'The circuit could not be solved.',
        },
      ],
    };
  }

  const context = solver.makeContext(0, 0, new Float64Array(circuit.unknownCount), true);
  const measurements = measureDevices(circuit, result.solution, context);

  return {
    ok: true,
    warnings: compiled.warnings.map((issue) => issue.message),
    data: {
      netVoltages: collectNetVoltages(circuit, result.solution),
      devices: measurements.byId,
      totalPower: measurements.sourcePower,
      solution: result.solution,
      circuit,
      iterations: result.iterations,
    },
  };
}

export function collectNetVoltages(
  circuit: CompiledCircuit,
  solution: Float64Array,
): Record<string, number> {
  const voltages: Record<string, number> = {};
  for (const [net, index] of circuit.nodeIndex) {
    voltages[net] = index < 0 ? 0 : solution[index];
  }
  return voltages;
}

/**
 * Extracts per-device voltages, currents and power from a solved system.
 * Devices delivering power report negative absorbed power; summing only those
 * gives the total the sources are supplying.
 */
export function measureDevices(
  circuit: CompiledCircuit,
  solution: Float64Array,
  context: SolveContext,
): { byId: Record<string, DeviceMeasurement>; sourcePower: number } {
  const byId: Record<string, DeviceMeasurement> = {};
  let sourcePower = 0;

  for (const device of circuit.devices) {
    const measurement = measureDevice(device, solution, context);
    byId[device.id] = measurement;
    if (measurement.power < 0) sourcePower -= measurement.power;
  }

  return { byId, sourcePower };
}

export function measureDevice(
  device: Device,
  solution: Float64Array,
  context: SolveContext,
): DeviceMeasurement {
  const pinVoltages: number[] = [];
  const pinCurrents: number[] = [];

  for (let pin = 0; pin < device.pinCount; pin++) {
    const node = device.nodes[pin];
    pinVoltages.push(node < 0 ? 0 : solution[node]);
    pinCurrents.push(device.pinCurrent(pin, solution, context));
  }

  const measurement: DeviceMeasurement = {
    id: device.id,
    ref: device.ref,
    kind: device.kind,
    pinVoltages,
    pinCurrents,
    voltage: pinVoltages.length > 1 ? pinVoltages[0] - pinVoltages[1] : (pinVoltages[0] ?? 0),
    current: pinCurrents[0] ?? 0,
    power: device.power(solution, context),
  };

  const warning = device.checkRatings(solution, context);
  if (warning) measurement.warning = warning;

  return measurement;
}
