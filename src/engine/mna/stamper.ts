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

  /**
   * Set when a device clamped its own state during this iteration.
   *
   * Junction limiting deliberately stops a diode's voltage from taking the
   * enormous step Newton asks for on a cold start. While that is happening the
   * node voltages barely move, which looks exactly like convergence — so a
   * limited iteration must never be accepted as the answer. This is the same
   * guard SPICE calls `icheck`.
   */
  limitingApplied = false;

  constructor(matrix: DenseMatrix, rhs: Float64Array) {
    this.matrix = matrix;
    this.rhs = rhs;
  }

  reset(): void {
    this.matrix.clear();
    this.rhs.fill(0);
    this.limitingApplied = false;
  }

  /** Called by a device when it clamped a state variable this iteration. */
  markLimited(): void {
    this.limitingApplied = true;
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

  /**
   * Stamps one Newton-Raphson step of an arbitrary nonlinear multi-terminal
   * device.
   *
   * Given the terminal currents at the present iterate and the Jacobian
   * `∂I_k/∂V_j`, this contributes the linearised model
   * `I_k ≈ I_k⁰ + Σ_j J_kj (V_j − V_j⁰)`, moving the constant part to the
   * right-hand side. Every transistor and diode in the library goes through
   * here, so the sign conventions are established exactly once.
   *
   * @param nodes Matrix index per terminal (`GROUND` allowed).
   * @param currents Current flowing *into* each terminal at the present iterate.
   * @param jacobian `jacobian[k][j] = ∂I_k/∂V_j`.
   * @param voltages Node voltage per terminal at the present iterate.
   */
  nonlinear(
    nodes: readonly number[],
    currents: readonly number[],
    jacobian: readonly (readonly number[])[],
    voltages: readonly number[],
  ): void {
    for (let k = 0; k < nodes.length; k++) {
      let constant = currents[k];
      const row = jacobian[k];
      for (let j = 0; j < nodes.length; j++) {
        const derivative = row[j];
        if (derivative === 0) continue;
        this.addMatrix(nodes[k], nodes[j], derivative);
        constant -= derivative * voltages[j];
      }
      this.addRhs(nodes[k], -constant);
    }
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
