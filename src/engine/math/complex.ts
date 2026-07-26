/**
 * Complex arithmetic and a complex dense solver, used by AC (frequency-domain)
 * analysis where every unknown is a phasor.
 *
 * Values are stored as interleaved (re, im) pairs in a single Float64Array so
 * a frequency sweep can reuse one allocation across hundreds of points.
 */

export interface Complex {
  re: number;
  im: number;
}

export const complex = (re: number, im = 0): Complex => ({ re, im });

export function magnitude(z: Complex): number {
  return Math.hypot(z.re, z.im);
}

/** Phase in radians, in (-π, π]. */
export function phase(z: Complex): number {
  return Math.atan2(z.im, z.re);
}

/** Magnitude expressed in decibels (20·log10|z|), floored so 0 maps to -300 dB. */
export function decibels(z: Complex): number {
  const m = magnitude(z);
  return m > 0 ? 20 * Math.log10(m) : -300;
}

export function addComplex(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

export function subComplex(a: Complex, b: Complex): Complex {
  return { re: a.re - b.re, im: a.im - b.im };
}

export function mulComplex(a: Complex, b: Complex): Complex {
  return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
}

export function divComplex(a: Complex, b: Complex): Complex {
  const denominator = b.re * b.re + b.im * b.im;
  if (denominator === 0) return { re: 0, im: 0 };
  return {
    re: (a.re * b.re + a.im * b.im) / denominator,
    im: (a.im * b.re - a.re * b.im) / denominator,
  };
}

/** Square matrix of complex numbers, row-major, interleaved re/im. */
export class ComplexMatrix {
  readonly n: number;
  readonly data: Float64Array;

  constructor(n: number) {
    this.n = n;
    this.data = new Float64Array(n * n * 2);
  }

  clear(): void {
    this.data.fill(0);
  }

  add(i: number, j: number, re: number, im: number): void {
    const index = (i * this.n + j) * 2;
    this.data[index] += re;
    this.data[index + 1] += im;
  }

  get(i: number, j: number): Complex {
    const index = (i * this.n + j) * 2;
    return { re: this.data[index], im: this.data[index + 1] };
  }

  maxAbs(): number {
    let max = 0;
    for (let i = 0; i < this.data.length; i += 2) {
      const value = Math.hypot(this.data[i], this.data[i + 1]);
      if (value > max) max = value;
    }
    return max;
  }
}

export interface ComplexSolution {
  /** Interleaved re/im solution vector of length 2n. */
  x: Float64Array;
  singular: boolean;
}

/**
 * Solves a complex linear system by Gaussian elimination with partial
 * pivoting. Both `matrix` and `rhs` are consumed.
 */
export function solveComplexSystem(matrix: ComplexMatrix, rhs: Float64Array): ComplexSolution {
  const n = matrix.n;
  const a = matrix.data;
  const b = rhs;
  let singular = false;

  // Row equilibration, for the same reason the real solver needs it: an AC
  // matrix mixes admittances spanning many orders of magnitude, and a single
  // global tolerance would misjudge most of them as zero.
  for (let row = 0; row < n; row++) {
    let largest = 0;
    for (let k = 0; k < n; k++) {
      const value = Math.hypot(a[(row * n + k) * 2], a[(row * n + k) * 2 + 1]);
      if (value > largest) largest = value;
    }
    if (largest === 0) {
      singular = true;
      continue;
    }
    const factor = 1 / largest;
    for (let k = 0; k < n; k++) {
      a[(row * n + k) * 2] *= factor;
      a[(row * n + k) * 2 + 1] *= factor;
    }
    b[row * 2] *= factor;
    b[row * 2 + 1] *= factor;
  }

  const epsilon = 1e-14;

  for (let col = 0; col < n; col++) {
    let best = col;
    let bestValue = Math.hypot(a[(col * n + col) * 2], a[(col * n + col) * 2 + 1]);
    for (let row = col + 1; row < n; row++) {
      const value = Math.hypot(a[(row * n + col) * 2], a[(row * n + col) * 2 + 1]);
      if (value > bestValue) {
        bestValue = value;
        best = row;
      }
    }

    if (bestValue <= epsilon) {
      singular = true;
      a[(col * n + col) * 2] = epsilon;
      continue;
    }

    if (best !== col) {
      for (let k = 0; k < n; k++) {
        const p = (col * n + k) * 2;
        const q = (best * n + k) * 2;
        let tmp = a[p];
        a[p] = a[q];
        a[q] = tmp;
        tmp = a[p + 1];
        a[p + 1] = a[q + 1];
        a[q + 1] = tmp;
      }
      let tmp = b[col * 2];
      b[col * 2] = b[best * 2];
      b[best * 2] = tmp;
      tmp = b[col * 2 + 1];
      b[col * 2 + 1] = b[best * 2 + 1];
      b[best * 2 + 1] = tmp;
    }

    const pivotRe = a[(col * n + col) * 2];
    const pivotIm = a[(col * n + col) * 2 + 1];
    const pivotNorm = pivotRe * pivotRe + pivotIm * pivotIm;

    for (let row = col + 1; row < n; row++) {
      const targetRe = a[(row * n + col) * 2];
      const targetIm = a[(row * n + col) * 2 + 1];
      if (targetRe === 0 && targetIm === 0) continue;

      // factor = a[row][col] / a[col][col]
      const factorRe = (targetRe * pivotRe + targetIm * pivotIm) / pivotNorm;
      const factorIm = (targetIm * pivotRe - targetRe * pivotIm) / pivotNorm;

      a[(row * n + col) * 2] = 0;
      a[(row * n + col) * 2 + 1] = 0;

      for (let k = col + 1; k < n; k++) {
        const sourceRe = a[(col * n + k) * 2];
        const sourceIm = a[(col * n + k) * 2 + 1];
        a[(row * n + k) * 2] -= factorRe * sourceRe - factorIm * sourceIm;
        a[(row * n + k) * 2 + 1] -= factorRe * sourceIm + factorIm * sourceRe;
      }

      const rhsRe = b[col * 2];
      const rhsIm = b[col * 2 + 1];
      b[row * 2] -= factorRe * rhsRe - factorIm * rhsIm;
      b[row * 2 + 1] -= factorRe * rhsIm + factorIm * rhsRe;
    }
  }

  // Back substitution.
  const x = new Float64Array(n * 2);
  for (let i = n - 1; i >= 0; i--) {
    let sumRe = b[i * 2];
    let sumIm = b[i * 2 + 1];
    for (let j = i + 1; j < n; j++) {
      const coefficientRe = a[(i * n + j) * 2];
      const coefficientIm = a[(i * n + j) * 2 + 1];
      sumRe -= coefficientRe * x[j * 2] - coefficientIm * x[j * 2 + 1];
      sumIm -= coefficientRe * x[j * 2 + 1] + coefficientIm * x[j * 2];
    }
    const diagonalRe = a[(i * n + i) * 2];
    const diagonalIm = a[(i * n + i) * 2 + 1];
    const norm = diagonalRe * diagonalRe + diagonalIm * diagonalIm;
    x[i * 2] = (sumRe * diagonalRe + sumIm * diagonalIm) / norm;
    x[i * 2 + 1] = (sumIm * diagonalRe - sumRe * diagonalIm) / norm;
  }

  return { x, singular };
}
