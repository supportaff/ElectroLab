import { DenseMatrix } from '../math/matrix';

/** Node index used for ground. Ground rows/columns are omitted from the matrix. */
export const GROUND = -1;

export type IntegrationMethod = 'backward-euler' | 'trapezoidal';

export interface SolveContext {
  /** Wall-clock time of the step being solved, in seconds. 0 for DC. */
  time: number;
  /** Timestep in seconds. 0 means a static (DC / operating point) solve. */
  dt: number;
  /** Solution from the previous Newton-Raphson iteration. */
  solution: Float64Array;
  /** Last accepted solution, one timestep back. */
  previous: Float64Array;
  /**
   * Conductance added from every node to ground. Newton's method cannot start
   * from a matrix with isolated nodes (a reverse-biased diode looks like an
   * open circuit), so the solver raises `gmin` and walks it back down.
   */
  gmin: number;
  /**
   * Homotopy factor in [0, 1] applied to independent sources. Ramping sources
   * up from zero rescues circuits where a cold start lands Newton in a region
   * with no gradient — latches and comparators, mostly.
   */
  sourceScale: number;
  integration: IntegrationMethod;
  /** Set while solving for the DC operating point: capacitors open, inductors short. */
  dcOperatingPoint: boolean;
}

/**
 * Accumulates Modified Nodal Analysis contributions into the system matrix.
 *
 * Every device expresses itself through these primitives rather than touching
 * the matrix directly, which keeps ground handling (`GROUND` rows are simply
 * dropped) in exactly one place instead of in forty device models.
 */
export class Stamper {
  readonly matrix: DenseMatrix;
  readonly rhs: Float64Array;

  constructor(matrix: DenseMatrix, rhs: Float64Array) {
    this.matrix = matrix;
    this.rhs = rhs;
  }

  reset(): void {
    this.matrix.clear();
    this.rhs.fill(0);
  }

  /** Raw matrix entry. Silently ignores ground rows/columns. */
  addMatrix(row: number, column: number, value: number): void {
    if (row < 0 || column < 0 || value === 0) return;
    this.matrix.add(row, column, value);
  }

  /** Raw right-hand-side entry. */
  addRhs(row: number, value: number): void {
    if (row < 0 || value === 0) return;
    this.rhs[row] += value;
  }

  /**
   * A conductance `g` bridging nodes `a` and `b` — the standard 2×2 pattern
   * that underpins resistors and every linearised device.
   */
  conductance(a: number, b: number, g: number): void {
    if (g === 0) return;
    this.addMatrix(a, a, g);
    this.addMatrix(b, b, g);
    this.addMatrix(a, b, -g);
    this.addMatrix(b, a, -g);
  }

  /**
   * An independent current source pushing `current` amps *out of* node `a`,
   * through the source, and *into* node `b`.
   */
  currentSource(a: number, b: number, current: number): void {
    if (current === 0) return;
    this.addRhs(a, -current);
    this.addRhs(b, current);
  }

  /**
   * An independent voltage source `v = V(pos) - V(neg)` occupying the extra
   * unknown at `branch`, whose value is the current flowing pos → neg inside
   * the source.
   */
  voltageSource(branch: number, pos: number, neg: number, voltage: number): void {
    this.addMatrix(pos, branch, 1);
    this.addMatrix(neg, branch, -1);
    this.addMatrix(branch, pos, 1);
    this.addMatrix(branch, neg, -1);
    this.rhs[branch] += voltage;
  }

  /**
   * Voltage-controlled current source: `I(a → b) = gm · (V(cp) − V(cn))`.
   * Also the linearised form of every transconductance device.
   */
  vccs(a: number, b: number, controlPos: number, controlNeg: number, gm: number): void {
    if (gm === 0) return;
    this.addMatrix(a, controlPos, gm);
    this.addMatrix(a, controlNeg, -gm);
    this.addMatrix(b, controlPos, -gm);
    this.addMatrix(b, controlNeg, gm);
  }

  /** Voltage-controlled voltage source: `V(pos) − V(neg) = gain · (V(cp) − V(cn))`. */
  vcvs(
    branch: number,
    pos: number,
    neg: number,
    controlPos: number,
    controlNeg: number,
    gain: number,
  ): void {
    this.addMatrix(pos, branch, 1);
    this.addMatrix(neg, branch, -1);
    this.addMatrix(branch, pos, 1);
    this.addMatrix(branch, neg, -1);
    this.addMatrix(branch, controlPos, -gain);
    this.addMatrix(branch, controlNeg, gain);
  }

  /**
   * Current-controlled current source: `I(a → b) = gain · I(controlBranch)`.
   * The controlling current must already have a branch unknown, which is why
   * CCCS/CCVS models insert a zero-volt sensing source.
   */
  cccs(a: number, b: number, controlBranch: number, gain: number): void {
    this.addMatrix(a, controlBranch, gain);
    this.addMatrix(b, controlBranch, -gain);
  }

  /** Current-controlled voltage source: `V(pos) − V(neg) = r · I(controlBranch)`. */
  ccvs(
    branch: number,
    pos: number,
    neg: number,
    controlBranch: number,
    transresistance: number,
  ): void {
    this.addMatrix(pos, branch, 1);
    this.addMatrix(neg, branch, -1);
    this.addMatrix(branch, pos, 1);
    this.addMatrix(branch, neg, -1);
    this.addMatrix(branch, controlBranch, -transresistance);
  }
}

/** Voltage across a node pair in a solution vector, honouring ground. */
export function nodeVoltage(solution: Float64Array, node: number): number {
  return node < 0 ? 0 : solution[node];
}

export function voltageAcross(solution: Float64Array, a: number, b: number): number {
  return nodeVoltage(solution, a) - nodeVoltage(solution, b);
}
