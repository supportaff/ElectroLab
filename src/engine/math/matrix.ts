/**
 * Dense real linear algebra for Modified Nodal Analysis.
 *
 * Circuits drawn by hand in a browser are small — a busy student schematic
 * rarely exceeds a few dozen unknowns — so a dense LU factorisation with
 * partial pivoting is both fast enough and far easier to reason about than a
 * sparse solver. Everything here operates on flat typed arrays so that a
 * transient run doing thousands of solves allocates nothing per step.
 */

/** A square matrix stored row-major in a flat Float64Array. */
export class DenseMatrix {
  readonly n: number;
  readonly data: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.data = new Float64Array(n * n);
  }

  clear(): void {
    this.data.fill(0);
  }

  get(i: number, j: number): number {
    return this.data[i * this.n + j];
  }

  set(i: number, j: number, value: number): void {
    this.data[i * this.n + j] = value;
  }

  add(i: number, j: number, value: number): void {
    this.data[i * this.n + j] += value;
  }

  clone(): DenseMatrix {
    const copy = new DenseMatrix(this.n);
    copy.data.set(this.data);
    return copy;
  }

  /** Largest absolute entry — used to scale singularity tolerances. */
  maxAbs(): number {
    let max = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = Math.abs(this.data[i]);
      if (v > max) max = v;
    }
    return max;
  }
}

export interface LuDecomposition {
  readonly n: number;
  /** Combined L\U factors, row-major, rows already permuted. */
  readonly lu: Float64Array;
  /** Row permutation: `pivot[i]` is the original row now sitting at row `i`. */
  readonly pivot: Int32Array;
  /**
   * Equilibration factor applied to each original row. `luSolve` must scale the
   * right-hand side by the same amount.
   */
  readonly rowScale: Float64Array;
  /**
   * True when a pivot collapsed to (numerically) zero. The factorisation is
   * still returned so callers can inspect which row failed, but any solve
   * against it is meaningless — in circuit terms this means the network is
   * degenerate (a floating section, or two ideal sources fighting each other).
   */
  readonly singular: boolean;
  /** Index of the first zero pivot, or -1. Maps to an unknown in the MNA index. */
  readonly singularRow: number;
}

/**
 * In-place LU factorisation with partial pivoting (Doolittle / Crout).
 * The input matrix is consumed; pass a clone if you still need it.
 */
export function luFactor(matrix: DenseMatrix): LuDecomposition {
  const n = matrix.n;
  const lu = matrix.data;
  const pivot = new Int32Array(n);
  for (let i = 0; i < n; i++) pivot[i] = i;

  let singular = false;
  let singularRow = -1;

  /*
   * Equilibrate each row to a maximum magnitude of 1 before factorising.
   *
   * MNA matrices routinely span twenty orders of magnitude — a conducting
   * diode contributes ~10¹⁵ S while a 10 MΩ resistor contributes 10⁻⁷ S. Judged
   * against a single global threshold, every ordinary entry in such a matrix
   * looks like zero and the circuit would be wrongly reported as unsolvable.
   * After scaling, a pivot near zero really does mean a degenerate network.
   */
  const rowScale = new Float64Array(n);
  for (let row = 0; row < n; row++) {
    let largest = 0;
    for (let k = 0; k < n; k++) {
      const value = Math.abs(lu[row * n + k]);
      if (value > largest) largest = value;
    }
    if (largest === 0) {
      // An empty row means this unknown has no equation at all.
      rowScale[row] = 1;
      if (!singular) {
        singular = true;
        singularRow = row;
      }
      continue;
    }
    const factor = 1 / largest;
    rowScale[row] = factor;
    for (let k = 0; k < n; k++) lu[row * n + k] *= factor;
  }

  const epsilon = 1e-14;

  for (let col = 0; col < n; col++) {
    // Choose the largest-magnitude pivot in this column.
    let best = col;
    let bestValue = Math.abs(lu[col * n + col]);
    for (let row = col + 1; row < n; row++) {
      const value = Math.abs(lu[row * n + col]);
      if (value > bestValue) {
        bestValue = value;
        best = row;
      }
    }

    if (bestValue <= epsilon) {
      if (!singular) {
        singular = true;
        singularRow = col;
      }
      // Substitute a tiny pivot so the factorisation completes without NaNs;
      // callers gate on `singular` rather than inspecting the numbers.
      lu[col * n + col] = epsilon;
      continue;
    }

    if (best !== col) {
      // Swap rows `col` and `best`.
      const a = col * n;
      const b = best * n;
      for (let k = 0; k < n; k++) {
        const tmp = lu[a + k];
        lu[a + k] = lu[b + k];
        lu[b + k] = tmp;
      }
      const tmpPivot = pivot[col];
      pivot[col] = pivot[best];
      pivot[best] = tmpPivot;
    }

    const diagonal = lu[col * n + col];
    for (let row = col + 1; row < n; row++) {
      const factor = lu[row * n + col] / diagonal;
      if (factor === 0) continue;
      lu[row * n + col] = factor;
      for (let k = col + 1; k < n; k++) {
        lu[row * n + k] -= factor * lu[col * n + k];
      }
    }
  }

  return { n, lu, pivot, rowScale, singular, singularRow };
}

/**
 * Solves `A x = b` for a previously factorised `A`.
 * `rhs` is not modified; the solution is written into `out` when supplied.
 */
export function luSolve(
  decomposition: LuDecomposition,
  rhs: Float64Array,
  out?: Float64Array,
): Float64Array {
  const { n, lu, pivot, rowScale } = decomposition;
  const x = out ?? new Float64Array(n);

  // Forward substitution on the permuted, equilibrated right-hand side
  // (L has unit diagonal).
  for (let i = 0; i < n; i++) {
    const source = pivot[i];
    let sum = rhs[source] * rowScale[source];
    for (let j = 0; j < i; j++) sum -= lu[i * n + j] * x[j];
    x[i] = sum;
  }

  // Back substitution.
  for (let i = n - 1; i >= 0; i--) {
    let sum = x[i];
    for (let j = i + 1; j < n; j++) sum -= lu[i * n + j] * x[j];
    x[i] = sum / lu[i * n + i];
  }

  return x;
}

/** Convenience wrapper: factor and solve in one call. Destroys `matrix`. */
export function solveLinearSystem(
  matrix: DenseMatrix,
  rhs: Float64Array,
): { x: Float64Array; singular: boolean; singularRow: number } {
  const decomposition = luFactor(matrix);
  const x = luSolve(decomposition, rhs);
  return { x, singular: decomposition.singular, singularRow: decomposition.singularRow };
}
