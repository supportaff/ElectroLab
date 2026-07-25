import type { DeviceKind, NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import type { SolveContext, Stamper } from '../mna/stamper';
import { voltageAcross } from '../mna/stamper';

/**
 * Base class for every simulated component.
 *
 * A device owns three responsibilities: declaring how many unknowns it adds to
 * the system, stamping itself into the matrix for a given solve, and reporting
 * physically meaningful quantities (pin currents, power) back to the UI so
 * probes and the explanation engine have something to talk about.
 */
export abstract class Device {
  readonly id: string;
  readonly ref: string;
  readonly kind: DeviceKind;

  /** Matrix index per pin, in declared pin order. `-1` means ground. */
  nodes: number[] = [];
  /** Indices of the extra unknowns (branch currents) this device owns. */
  branches: number[] = [];
  /**
   * Matrix indices of nodes that exist only inside the device's model — the
   * gain node of an op-amp macromodel, for instance. They behave exactly like
   * circuit nodes in the matrix but never appear on the schematic.
   */
  internalNodes: number[] = [];

  constructor(source: NetlistDevice) {
    this.id = source.id;
    this.ref = source.ref;
    this.kind = source.kind;
  }

  /** Number of pins, fixing the length of `nets` and `nodes`. */
  abstract get pinCount(): number;

  /** Extra unknowns required. Voltage sources and inductors need one each. */
  get branchCount(): number {
    return 0;
  }

  /** Hidden nodes the device's internal model needs. */
  get internalNodeCount(): number {
    return 0;
  }

  /** True when the device's stamp depends on the current solution iterate. */
  get nonlinear(): boolean {
    return false;
  }

  /** True when the device stores energy or otherwise depends on time. */
  get dynamic(): boolean {
    return false;
  }

  /**
   * True when the device can change state discontinuously between timesteps
   * (switches, logic gates, comparators). The transient loop re-solves after a
   * state change so the waveform never shows a half-switched sample.
   */
  get eventDriven(): boolean {
    return false;
  }

  /** Stamps the device for a DC or transient solve. */
  abstract stamp(stamper: Stamper, context: SolveContext): void;

  /**
   * Stamps the small-signal model at angular frequency `omega`, linearised
   * about the DC operating point in `operatingPoint`.
   */
  abstract stampAc(stamper: AcStamper, omega: number, operatingPoint: Float64Array): void;

  /**
   * Called once with the accepted solution after each transient step so the
   * device can roll its internal history forward.
   */
  commit(_solution: Float64Array, _context: SolveContext): void {}

  /** Resets internal history — called before every fresh analysis run. */
  reset(): void {}

  /**
   * Lets an event-driven device update discrete state (a comparator flipping,
   * a relay pulling in). Returning `true` asks the solver to re-iterate.
   */
  updateState(_solution: Float64Array, _context: SolveContext): boolean {
    return false;
  }

  /**
   * Current flowing from the external circuit *into* pin `pin`, in amps.
   * Summed over all pins this is zero, which the test suite checks.
   */
  abstract pinCurrent(pin: number, solution: Float64Array, context: SolveContext): number;

  /** Instantaneous power absorbed by the device, in watts. */
  power(solution: Float64Array, context: SolveContext): number {
    let total = 0;
    for (let pin = 0; pin < this.pinCount; pin++) {
      const node = this.nodes[pin];
      const voltage = node < 0 ? 0 : solution[node];
      total += voltage * this.pinCurrent(pin, solution, context);
    }
    return total;
  }

  /** Voltage across the first two pins — the usual "across" quantity. */
  terminalVoltage(solution: Float64Array): number {
    return voltageAcross(solution, this.nodes[0], this.nodes[1]);
  }

  /**
   * Optional guard rail: return a message when the device is being operated
   * outside its ratings so the lab can warn instead of silently melting.
   */
  checkRatings(_solution: Float64Array, _context: SolveContext): string | null {
    return null;
  }
}

/**
 * A two-terminal device whose behaviour is a pure conductance plus an offset
 * current, which covers resistors and every companion model.
 */
export abstract class TwoTerminalDevice extends Device {
  get pinCount(): number {
    return 2;
  }

  pinCurrent(pin: number, solution: Float64Array, context: SolveContext): number {
    const current = this.currentThrough(solution, context);
    return pin === 0 ? current : -current;
  }

  /** Current flowing in at pin 0 and out at pin 1. */
  abstract currentThrough(solution: Float64Array, context: SolveContext): number;
}
