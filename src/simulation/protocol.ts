import type { AcOptions } from '@engine/analysis/ac';
import { runAcSweep } from '@engine/analysis/ac';
import type { DcSweepOptions } from '@engine/analysis/dcSweep';
import { runDcSweep } from '@engine/analysis/dcSweep';
import { collectDeviceExtras, type DeviceExtras } from '@engine/analysis/extras';
import { runOperatingPoint } from '@engine/analysis/operatingPoint';
import { CircuitSolver } from '@engine/analysis/solver';
import type { TransientOptions } from '@engine/analysis/transient';
import { runTransient } from '@engine/analysis/transient';
import type { AnalysisProblem, DeviceMeasurement } from '@engine/analysis/types';
import type { Complex } from '@engine/math/complex';
import type { Netlist } from '@engine/model/netlist';

/**
 * The wire protocol between the UI and the simulation worker.
 *
 * Everything crossing this boundary must survive `structuredClone`, which the
 * engine's own result types do not: they carry compiled `Device` instances and
 * `Map`s. Converting here — rather than letting the UI reach into the engine —
 * is what makes running in a worker and running inline interchangeable.
 */

export type AnalysisRequest =
  | { id: number; kind: 'dc'; netlist: Netlist }
  | { id: number; kind: 'transient'; netlist: Netlist; options: TransientOptions }
  | { id: number; kind: 'ac'; netlist: Netlist; options: AcOptions }
  | { id: number; kind: 'dcSweep'; netlist: Netlist; options: DcSweepOptions };

/**
 * `Omit` that distributes across a union rather than collapsing it.
 *
 * A plain `Omit<AnalysisRequest, 'id'>` reduces the four request variants to
 * only the keys they share, silently discarding `options` from the type — so
 * every analysis would look like a bare DC request to the compiler.
 */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A request before the client assigns it an id. */
export type AnalysisRequestInit = DistributiveOmit<AnalysisRequest, 'id'>;

export interface DcPayload {
  netVoltages: Record<string, number>;
  devices: Record<string, DeviceMeasurement>;
  extras: Record<string, DeviceExtras>;
  totalPower: number;
  iterations: number;
}

export interface TransientPayload {
  time: Float64Array;
  netVoltages: Record<string, Float64Array>;
  deviceCurrents: Record<string, Float64Array>;
  finalMeasurements: Record<string, DeviceMeasurement>;
  /** Display state sampled at each recorded step, for playback. */
  extrasOverTime: Array<Record<string, DeviceExtras>>;
  truncatedAt?: number;
}

export interface AcPayload {
  frequencies: Float64Array;
  netMagnitudeDb: Record<string, Float64Array>;
  netPhaseDegrees: Record<string, Float64Array>;
  netPhasors: Record<string, Complex[]>;
}

export interface DcSweepPayload {
  values: Float64Array;
  netVoltages: Record<string, Float64Array>;
  deviceCurrents: Record<string, Float64Array>;
  failedPoints: number[];
}

export type AnalysisPayload =
  | { kind: 'dc'; data: DcPayload }
  | { kind: 'transient'; data: TransientPayload }
  | { kind: 'ac'; data: AcPayload }
  | { kind: 'dcSweep'; data: DcSweepPayload };

export type AnalysisResponse =
  | { id: number; ok: true; payload: AnalysisPayload; warnings: string[] }
  | { id: number; ok: false; problems: AnalysisProblem[] };

/**
 * Runs one analysis and returns a cloneable response.
 * Called by the worker, and directly by the inline fallback and by tests.
 */
export function executeAnalysis(request: AnalysisRequest): AnalysisResponse {
  try {
    switch (request.kind) {
      case 'dc':
        return runDc(request.id, request.netlist);
      case 'transient':
        return runTransientAnalysis(request.id, request.netlist, request.options);
      case 'ac':
        return runAc(request.id, request.netlist, request.options);
      case 'dcSweep':
        return runSweep(request.id, request.netlist, request.options);
    }
  } catch (error) {
    // A thrown error is a bug in the engine, not a modelling mistake by the
    // user — say so plainly instead of dressing it up as a circuit problem.
    return {
      id: request.id,
      ok: false,
      problems: [
        {
          code: 'NO_CONVERGENCE',
          message: `The simulator hit an internal error: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
      ],
    };
  }
}

function runDc(id: number, netlist: Netlist): AnalysisResponse {
  const outcome = runOperatingPoint(netlist);
  if (!outcome.ok) return { id, ok: false, problems: outcome.problems };

  const { circuit, solution } = outcome.data;
  const solver = new CircuitSolver(circuit);
  const context = solver.makeContext(0, 0, solution, true);

  return {
    id,
    ok: true,
    warnings: outcome.warnings,
    payload: {
      kind: 'dc',
      data: {
        netVoltages: outcome.data.netVoltages,
        devices: outcome.data.devices,
        extras: collectDeviceExtras(circuit, solution, context),
        totalPower: outcome.data.totalPower,
        iterations: outcome.data.iterations,
      },
    },
  };
}

function runTransientAnalysis(
  id: number,
  netlist: Netlist,
  options: TransientOptions,
): AnalysisResponse {
  const outcome = runTransient(netlist, options);
  if (!outcome.ok) return { id, ok: false, problems: outcome.problems };

  const { time, netVoltages, deviceCurrents, finalMeasurements, truncatedAt } = outcome.data;

  return {
    id,
    ok: true,
    warnings: outcome.warnings,
    payload: {
      kind: 'transient',
      data: {
        time,
        netVoltages,
        deviceCurrents,
        finalMeasurements,
        // Playback state is reconstructed on demand from the waveforms rather
        // than stored per step; keeping a full device snapshot for every sample
        // would multiply memory use for a run that may hold 100k points.
        extrasOverTime: [],
        truncatedAt,
      },
    },
  };
}

function runAc(id: number, netlist: Netlist, options: AcOptions): AnalysisResponse {
  const outcome = runAcSweep(netlist, options);
  if (!outcome.ok) return { id, ok: false, problems: outcome.problems };

  return {
    id,
    ok: true,
    warnings: outcome.warnings,
    payload: {
      kind: 'ac',
      data: {
        frequencies: outcome.data.frequencies,
        netMagnitudeDb: outcome.data.netMagnitudeDb,
        netPhaseDegrees: outcome.data.netPhaseDegrees,
        netPhasors: outcome.data.netPhasors,
      },
    },
  };
}

function runSweep(id: number, netlist: Netlist, options: DcSweepOptions): AnalysisResponse {
  const outcome = runDcSweep(netlist, options);
  if (!outcome.ok) return { id, ok: false, problems: outcome.problems };

  return {
    id,
    ok: true,
    warnings: outcome.warnings,
    payload: {
      kind: 'dcSweep',
      data: {
        values: outcome.data.values,
        netVoltages: outcome.data.netVoltages,
        deviceCurrents: outcome.data.deviceCurrents,
        failedPoints: outcome.data.failedPoints,
      },
    },
  };
}
