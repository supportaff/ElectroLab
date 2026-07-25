import type { CompileIssue } from '../compile';
import type { SolveFailure } from './solver';

export interface AnalysisProblem {
  code: CompileIssue['code'] | SolveFailure['code'];
  message: string;
  deviceId?: string;
}

export type AnalysisOutcome<T> =
  { ok: true; data: T; warnings: string[] } | { ok: false; problems: AnalysisProblem[] };

/** Per-device measurements extracted from a solved circuit. */
export interface DeviceMeasurement {
  id: string;
  ref: string;
  kind: string;
  /** Voltage at each pin relative to ground. */
  pinVoltages: number[];
  /** Current flowing into each pin. Sums to zero. */
  pinCurrents: number[];
  /** Voltage across pins 0 and 1 — the "across" quantity for two-terminal parts. */
  voltage: number;
  /** Current into pin 0 — the "through" quantity. */
  current: number;
  /** Power absorbed, in watts. Negative means the device is delivering power. */
  power: number;
  /** Set when the device is being operated beyond its ratings. */
  warning?: string;
}

export function problemsFrom(issues: CompileIssue[]): AnalysisProblem[] {
  return issues.map((issue) => ({
    code: issue.code,
    message: issue.message,
    deviceId: issue.deviceId,
  }));
}
