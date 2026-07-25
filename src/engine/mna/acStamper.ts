import { ComplexMatrix } from '../math/complex';

/**
 * Frequency-domain counterpart of {@link Stamper}.
 *
 * AC analysis replaces every conductance with a complex admittance and solves
 * once per frequency point. Devices are linearised about the DC operating
 * point first, so a transistor amplifier's small-signal gain comes out of the
 * same machinery as a passive RC filter's roll-off.
 */
export class AcStamper {
  readonly matrix: ComplexMatrix;
  /** Interleaved re/im right-hand side of length 2n. */
  readonly rhs: Float64Array;

  constructor(matrix: ComplexMatrix, rhs: Float64Array) {
    this.matrix = matrix;
    this.rhs = rhs;
  }

  reset(): void {
    this.matrix.clear();
    this.rhs.fill(0);
  }

  addMatrix(row: number, column: number, re: number, im: number): void {
    if (row < 0 || column < 0 || (re === 0 && im === 0)) return;
    this.matrix.add(row, column, re, im);
  }

  addRhs(row: number, re: number, im: number): void {
    if (row < 0) return;
    this.rhs[row * 2] += re;
    this.rhs[row * 2 + 1] += im;
  }

  /** Complex admittance `y = re + j·im` bridging nodes `a` and `b`. */
  admittance(a: number, b: number, re: number, im: number): void {
    if (re === 0 && im === 0) return;
    this.addMatrix(a, a, re, im);
    this.addMatrix(b, b, re, im);
    this.addMatrix(a, b, -re, -im);
    this.addMatrix(b, a, -re, -im);
  }

  currentSource(a: number, b: number, re: number, im: number): void {
    this.addRhs(a, -re, -im);
    this.addRhs(b, re, im);
  }

  voltageSource(branch: number, pos: number, neg: number, re: number, im: number): void {
    this.addMatrix(pos, branch, 1, 0);
    this.addMatrix(neg, branch, -1, 0);
    this.addMatrix(branch, pos, 1, 0);
    this.addMatrix(branch, neg, -1, 0);
    this.rhs[branch * 2] += re;
    this.rhs[branch * 2 + 1] += im;
  }

  vccs(a: number, b: number, controlPos: number, controlNeg: number, gm: number): void {
    if (gm === 0) return;
    this.addMatrix(a, controlPos, gm, 0);
    this.addMatrix(a, controlNeg, -gm, 0);
    this.addMatrix(b, controlPos, -gm, 0);
    this.addMatrix(b, controlNeg, gm, 0);
  }

  vcvs(
    branch: number,
    pos: number,
    neg: number,
    controlPos: number,
    controlNeg: number,
    gain: number,
  ): void {
    this.addMatrix(pos, branch, 1, 0);
    this.addMatrix(neg, branch, -1, 0);
    this.addMatrix(branch, pos, 1, 0);
    this.addMatrix(branch, neg, -1, 0);
    this.addMatrix(branch, controlPos, -gain, 0);
    this.addMatrix(branch, controlNeg, gain, 0);
  }

  cccs(a: number, b: number, controlBranch: number, gain: number): void {
    this.addMatrix(a, controlBranch, gain, 0);
    this.addMatrix(b, controlBranch, -gain, 0);
  }

  ccvs(
    branch: number,
    pos: number,
    neg: number,
    controlBranch: number,
    transresistance: number,
  ): void {
    this.addMatrix(pos, branch, 1, 0);
    this.addMatrix(neg, branch, -1, 0);
    this.addMatrix(branch, pos, 1, 0);
    this.addMatrix(branch, neg, -1, 0);
    this.addMatrix(branch, controlBranch, -transresistance, 0);
  }
}
