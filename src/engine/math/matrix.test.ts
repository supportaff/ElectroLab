import { describe, expect, it } from 'vitest';
import { DenseMatrix, luFactor, luSolve, solveLinearSystem } from './matrix';

function matrixFrom(rows: number[][]): DenseMatrix {
  const matrix = new DenseMatrix(rows.length);
  rows.forEach((row, i) => row.forEach((value, j) => matrix.set(i, j, value)));
  return matrix;
}

describe('LU factorisation', () => {
  it('solves a well-conditioned system', () => {
    const matrix = matrixFrom([
      [4, -2, 1],
      [-2, 4, -2],
      [1, -2, 4],
    ]);
    const { x, singular } = solveLinearSystem(matrix, Float64Array.from([11, -16, 17]));

    expect(singular).toBe(false);
    expect(x[0]).toBeCloseTo(1, 9);
    expect(x[1]).toBeCloseTo(-2, 9);
    expect(x[2]).toBeCloseTo(3, 9);
  });

  it('pivots when the natural pivot is zero', () => {
    const matrix = matrixFrom([
      [0, 1],
      [1, 0],
    ]);
    const { x, singular } = solveLinearSystem(matrix, Float64Array.from([2, 3]));

    expect(singular).toBe(false);
    expect(x[0]).toBeCloseTo(3, 12);
    expect(x[1]).toBeCloseTo(2, 12);
  });

  it('reports a singular matrix and the offending row', () => {
    const matrix = matrixFrom([
      [1, 2],
      [2, 4],
    ]);
    const decomposition = luFactor(matrix);

    expect(decomposition.singular).toBe(true);
    expect(decomposition.singularRow).toBe(1);
  });

  it('stays accurate for the wide magnitude range circuits produce', () => {
    // A 1 MΩ resistor next to a 1 mΩ one spans nine orders of magnitude —
    // exactly the conditioning a real schematic hands the solver.
    const matrix = matrixFrom([
      [1e-6 + 1e3, -1e3],
      [-1e3, 1e3 + 1e-9],
    ]);
    const decomposition = luFactor(matrix);
    const x = luSolve(decomposition, Float64Array.from([1e-3, 0]));

    expect(decomposition.singular).toBe(false);
    // Verify by substituting back into the original equations.
    const residual0 = (1e-6 + 1e3) * x[0] - 1e3 * x[1] - 1e-3;
    const residual1 = -1e3 * x[0] + (1e3 + 1e-9) * x[1];
    expect(Math.abs(residual0)).toBeLessThan(1e-9);
    expect(Math.abs(residual1)).toBeLessThan(1e-9);
  });

  it('reuses a factorisation across right-hand sides', () => {
    const decomposition = luFactor(
      matrixFrom([
        [2, 0],
        [0, 4],
      ]),
    );

    const first = luSolve(decomposition, Float64Array.from([2, 4]));
    expect([first[0], first[1]]).toEqual([1, 1]);

    const second = luSolve(decomposition, Float64Array.from([6, 8]));
    expect([second[0], second[1]]).toEqual([3, 2]);
  });
});
