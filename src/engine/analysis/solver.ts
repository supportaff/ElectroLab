import type { CompiledCircuit } from '../compile';
import { DenseMatrix, luFactor, luSolve } from '../math/matrix';
import { Stamper, type IntegrationMethod, type SolveContext } from '../mna/stamper';

export interface SolverOptions {
  /** Newton-Raphson iteration cap per solve attempt. */
  maxIterations: number;
  /** Absolute voltage tolerance, in volts. */
  voltageTolerance: number;
  /** Absolute current tolerance, in amps. */
  currentTolerance: number;
  /** Relative tolerance applied to both voltages and currents. */
  relativeTolerance: number;
  /** Baseline conductance from every nonlinear junction to ground. */
  gmin: number;
  integration: IntegrationMethod;
  /** Cap on discrete-state settling passes (switches, logic, comparators). */
  maxEventPasses: number;
}

export const DEFAULT_SOLVER_OPTIONS: SolverOptions = {
  maxIterations: 100,
  voltageTolerance: 1e-6,
  currentTolerance: 1e-9,
  relativeTolerance: 1e-4,
  gmin: 1e-12,
  integration: 'trapezoidal',
  maxEventPasses: 40,
};

export type SolveFailureCode = 'SINGULAR_MATRIX' | 'NO_CONVERGENCE' | 'UNSTABLE';

export interface SolveFailure {
  code: SolveFailureCode;
  message: string;
  /** Unknown label implicated by a singular matrix, when identifiable. */
  unknown?: string;
}

export interface SolveResult {
  converged: boolean;
  solution: Float64Array;
  iterations: number;
  failure?: SolveFailure;
}

/**
 * Solves a compiled circuit.
 *
 * Linear networks are solved in a single factorisation. Anything nonlinear
 * goes through Newton-Raphson, and when that fails to converge the solver
 * falls back to two classic homotopy strategies — gmin stepping, then source
 * stepping — before giving up. That fallback chain is what lets a student's
 * first transistor circuit converge without them ever hearing the words
 * "initial guess".
 */
export class CircuitSolver {
  readonly circuit: CompiledCircuit;
  readonly options: SolverOptions;

  private readonly matrix: DenseMatrix;
  private readonly rhs: Float64Array;
  private readonly stamper: Stamper;
  private readonly iterate: Float64Array;
  private readonly candidate: Float64Array;

  constructor(circuit: CompiledCircuit, options: Partial<SolverOptions> = {}) {
    this.circuit = circuit;
    this.options = { ...DEFAULT_SOLVER_OPTIONS, ...options };

    const size = Math.max(1, circuit.unknownCount);
    this.matrix = new DenseMatrix(size);
    this.rhs = new Float64Array(size);
    this.stamper = new Stamper(this.matrix, this.rhs);
    this.iterate = new Float64Array(size);
    this.candidate = new Float64Array(size);
  }

  /** Clears device history so a new analysis starts from a defined state. */
  reset(): void {
    for (const device of this.circuit.devices) device.reset();
    this.iterate.fill(0);
  }

  /**
   * Finds the DC operating point: capacitors open, inductors short, every
   * time-varying source held at t = 0.
   */
  solveOperatingPoint(initialGuess?: Float64Array): SolveResult {
    return this.solve({
      time: 0,
      dt: 0,
      dcOperatingPoint: true,
      initialGuess,
      previous: new Float64Array(this.iterate.length),
    });
  }

  /** Advances one transient step of length `dt` ending at `time`. */
  solveTimestep(
    time: number,
    dt: number,
    previous: Float64Array,
    initialGuess?: Float64Array,
  ): SolveResult {
    return this.solve({
      time,
      dt,
      dcOperatingPoint: false,
      previous,
      initialGuess: initialGuess ?? previous,
    });
  }

  private solve(request: {
    time: number;
    dt: number;
    dcOperatingPoint: boolean;
    previous: Float64Array;
    initialGuess?: Float64Array;
  }): SolveResult {
    const { time, dt, dcOperatingPoint, previous, initialGuess } = request;

    if (initialGuess) this.iterate.set(initialGuess);
    else this.iterate.fill(0);

    const context: SolveContext = {
      time,
      dt,
      solution: this.iterate,
      previous,
      gmin: this.options.gmin,
      sourceScale: 1,
      integration: this.options.integration,
      dcOperatingPoint,
    };

    // Straight Newton first — this succeeds for the overwhelming majority of
    // circuits, and every linear one.
    const direct = this.newtonRaphson(context);
    if (direct.converged || direct.failure?.code === 'SINGULAR_MATRIX') return direct;

    const gminStepped = this.gminStepping(context);
    if (gminStepped.converged) return gminStepped;

    const sourceStepped = this.sourceStepping(context);
    if (sourceStepped.converged) return sourceStepped;

    return direct;
  }

  /**
   * Gmin stepping: bridge every node to ground with a large conductance so the
   * first solve is trivially well behaved, then relax it back toward zero,
   * carrying the solution forward as the next initial guess.
   */
  private gminStepping(context: SolveContext): SolveResult {
    const target = this.options.gmin;
    let last: SolveResult = { converged: false, solution: this.iterate, iterations: 0 };

    for (let gmin = 1e-3; gmin > target; gmin /= 10) {
      last = this.newtonRaphson({ ...context, gmin, solution: this.iterate });
      if (!last.converged) return last;
    }

    return this.newtonRaphson({ ...context, gmin: target, solution: this.iterate });
  }

  /**
   * Source stepping: bring every independent source up from zero in stages.
   * A circuit with no energy in it always has the trivial solution, and each
   * small increase keeps Newton inside its region of convergence.
   */
  private sourceStepping(context: SolveContext): SolveResult {
    this.iterate.fill(0);
    const stages = [0.01, 0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.97, 1];
    let last: SolveResult = { converged: false, solution: this.iterate, iterations: 0 };

    for (const sourceScale of stages) {
      last = this.newtonRaphson({ ...context, sourceScale, solution: this.iterate });
      if (!last.converged) return last;
    }

    return last;
  }

  private newtonRaphson(context: SolveContext): SolveResult {
    const { devices } = this.circuit;
    const nodeCount = this.circuit.voltageUnknownCount;
    const linear = !this.circuit.hasNonlinearDevices;
    let iterations = 0;

    for (let eventPass = 0; eventPass <= this.options.maxEventPasses; eventPass++) {
      let converged = false;

      for (let iteration = 0; iteration < this.options.maxIterations; iteration++) {
        iterations += 1;
        this.stamper.reset();

        const activeContext: SolveContext = { ...context, solution: this.iterate };
        for (const device of devices) device.stamp(this.stamper, activeContext);

        const decomposition = luFactor(this.matrix);
        if (decomposition.singular) {
          return {
            converged: false,
            solution: this.iterate,
            iterations,
            failure: {
              code: 'SINGULAR_MATRIX',
              message: describeSingularity(this.circuit, decomposition.singularRow),
              unknown: this.circuit.unknownLabels[decomposition.singularRow],
            },
          };
        }

        luSolve(decomposition, this.rhs, this.candidate);

        if (!allFinite(this.candidate)) {
          return {
            converged: false,
            solution: this.iterate,
            iterations,
            failure: {
              code: 'UNSTABLE',
              message:
                'The solution blew up to infinity. This usually means an ideal source is driving ' +
                'a short circuit, or two sources are connected in opposition.',
            },
          };
        }

        const delta = this.maxChange(this.candidate, this.iterate, nodeCount);
        const wasLimited = this.stamper.limitingApplied;
        this.iterate.set(this.candidate);

        // A linear system is exact after one solve; the second pass would only
        // confirm it, so accept immediately.
        if (linear) {
          converged = true;
          break;
        }
        // A limited iteration is still travelling toward the solution, however
        // little the node voltages moved.
        if (!wasLimited && iteration > 0 && delta < 1) {
          converged = true;
          break;
        }
      }

      if (!converged) {
        return {
          converged: false,
          solution: this.iterate,
          iterations,
          failure: {
            code: 'NO_CONVERGENCE',
            message:
              'The simulator could not settle on a stable answer. Circuits that latch, oscillate ' +
              'infinitely fast, or contain conflicting ideal sources can cause this.',
          },
        };
      }

      if (!this.circuit.hasEventDrivenDevices) {
        return { converged: true, solution: this.iterate, iterations };
      }

      const activeContext: SolveContext = { ...context, solution: this.iterate };
      let stateChanged = false;
      for (const device of devices) {
        if (device.updateState(this.iterate, activeContext)) stateChanged = true;
      }
      if (!stateChanged) {
        return { converged: true, solution: this.iterate, iterations };
      }
    }

    return {
      converged: false,
      solution: this.iterate,
      iterations,
      failure: {
        code: 'NO_CONVERGENCE',
        message:
          'Switching components kept changing state without settling — the circuit may be ' +
          'oscillating faster than the simulator can follow.',
      },
    };
  }

  /**
   * Normalised change between iterations. Values below 1 mean every unknown is
   * inside its tolerance, so a single scalar decides convergence.
   */
  private maxChange(next: Float64Array, current: Float64Array, nodeCount: number): number {
    const { voltageTolerance, currentTolerance, relativeTolerance } = this.options;
    let worst = 0;

    for (let i = 0; i < next.length; i++) {
      const absolute = i < nodeCount ? voltageTolerance : currentTolerance;
      const magnitude = Math.max(Math.abs(next[i]), Math.abs(current[i]));
      const allowed = absolute + relativeTolerance * magnitude;
      const change = Math.abs(next[i] - current[i]) / allowed;
      if (change > worst) worst = change;
    }

    return worst;
  }

  /** The most recently computed solution vector. */
  get solution(): Float64Array {
    return this.iterate;
  }

  /** Notifies every device that the current solution is final for this step. */
  commit(context: SolveContext): void {
    for (const device of this.circuit.devices) device.commit(this.iterate, context);
  }

  makeContext(
    time: number,
    dt: number,
    previous: Float64Array,
    dcOperatingPoint = false,
  ): SolveContext {
    return {
      time,
      dt,
      solution: this.iterate,
      previous,
      gmin: this.options.gmin,
      sourceScale: 1,
      integration: this.options.integration,
      dcOperatingPoint,
    };
  }
}

function allFinite(values: Float64Array): boolean {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}

/**
 * Turns a zero pivot into something a student can act on. The failing row is
 * either a node with nothing to define its voltage, or a branch whose current
 * is unconstrained — which are two very different mistakes.
 */
function describeSingularity(circuit: CompiledCircuit, row: number): string {
  const nodeCount = circuit.nodeNames.length;
  if (row < 0) {
    return 'This circuit does not have a unique solution. Check for shorted sources or floating sections.';
  }
  if (row < nodeCount) {
    return (
      `The voltage at node "${circuit.nodeNames[row]}" is undefined — nothing connects it to the ` +
      'rest of the circuit. Every node needs a conducting path back to ground.'
    );
  }
  const label = circuit.unknownLabels[row] ?? 'a component';
  return (
    `The current ${label} is undefined. This happens when ideal voltage sources are connected in ` +
    'parallel with different voltages, or form a loop with no resistance.'
  );
}
