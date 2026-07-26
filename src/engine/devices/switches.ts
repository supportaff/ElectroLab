import { booleanParam, numberParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device, TwoTerminalDevice } from './base';

/** Closed-contact resistance in ohms — small, but never zero. */
const ON_RESISTANCE = 0.01;
/** Open-contact resistance. Large enough to be an open circuit, small enough to stay solvable. */
const OFF_RESISTANCE = 1e9;

/**
 * Pins: `[a, b]`. Params: `closed` (boolean).
 *
 * Contacts are modelled as a resistance rather than an ideal open, so an open
 * switch never strands a section of the circuit and produces a singular matrix.
 * A student who opens a switch should see the voltage go away, not an error.
 */
export class Switch extends TwoTerminalDevice {
  protected closed: boolean;
  private readonly onResistance: number;
  private readonly offResistance: number;

  constructor(source: NetlistDevice, closedParam = 'closed') {
    super(source);
    this.closed = booleanParam(source, closedParam, false);
    this.onResistance = Math.max(1e-6, numberParam(source, 'onResistance', ON_RESISTANCE));
    this.offResistance = Math.max(1e3, numberParam(source, 'offResistance', OFF_RESISTANCE));
  }

  protected get conductance(): number {
    return 1 / (this.closed ? this.onResistance : this.offResistance);
  }

  stamp(stamper: Stamper): void {
    stamper.conductance(this.nodes[0], this.nodes[1], this.conductance);
  }

  stampAc(stamper: AcStamper): void {
    stamper.admittance(this.nodes[0], this.nodes[1], this.conductance, 0);
  }

  currentThrough(solution: Float64Array): number {
    return voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.conductance;
  }

  get isClosed(): boolean {
    return this.closed;
  }
}

/** Pins: `[a, b]`. Params: `pressed` (boolean). A momentary push-to-make button. */
export class PushButton extends Switch {
  constructor(source: NetlistDevice) {
    super(source, 'pressed');
    // A normally-closed button inverts the sense of `pressed`.
    if (booleanParam(source, 'normallyClosed', false)) this.closed = !this.closed;
  }
}

/**
 * Pins: `[common, normallyClosed, normallyOpen]`. Params: `position` (0 | 1).
 *
 * A changeover switch. Both contacts are always stamped — one conducting, one
 * not — which keeps the matrix structure identical in either position.
 */
export class ChangeoverSwitch extends Device {
  private position: number;
  private readonly onConductance = 1 / ON_RESISTANCE;
  private readonly offConductance = 1 / OFF_RESISTANCE;

  constructor(source: NetlistDevice) {
    super(source);
    this.position = numberParam(source, 'position', 0) >= 0.5 ? 1 : 0;
  }

  get pinCount(): number {
    return 3;
  }

  private conductanceTo(pin: 1 | 2): number {
    const active = pin === 1 ? this.position === 0 : this.position === 1;
    return active ? this.onConductance : this.offConductance;
  }

  stamp(stamper: Stamper): void {
    stamper.conductance(this.nodes[0], this.nodes[1], this.conductanceTo(1));
    stamper.conductance(this.nodes[0], this.nodes[2], this.conductanceTo(2));
  }

  stampAc(stamper: AcStamper): void {
    stamper.admittance(this.nodes[0], this.nodes[1], this.conductanceTo(1), 0);
    stamper.admittance(this.nodes[0], this.nodes[2], this.conductanceTo(2), 0);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const throughNc = voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.conductanceTo(1);
    const throughNo = voltageAcross(solution, this.nodes[0], this.nodes[2]) * this.conductanceTo(2);
    if (pin === 0) return throughNc + throughNo;
    if (pin === 1) return -throughNc;
    return -throughNo;
  }
}

/**
 * Pins: `[a, b]`. Params: `ratedCurrent` (A).
 *
 * A fuse that latches open once its rating is exceeded. Because the blown
 * state persists until the circuit is reset, students see the same
 * consequence a real bench fuse delivers: the circuit stops, and replacing the
 * fuse without fixing the fault just blows it again.
 */
export class Fuse extends TwoTerminalDevice {
  private readonly ratedCurrent: number;
  private readonly coldResistance: number;
  private blown = false;

  constructor(source: NetlistDevice) {
    super(source);
    this.ratedCurrent = Math.max(1e-6, numberParam(source, 'ratedCurrent', 1));
    this.coldResistance = Math.max(1e-4, numberParam(source, 'resistance', 0.05));
    this.blown = booleanParam(source, 'blown', false);
  }

  get eventDriven(): boolean {
    return true;
  }

  private get conductance(): number {
    return this.blown ? 1 / OFF_RESISTANCE : 1 / this.coldResistance;
  }

  reset(): void {
    this.blown = false;
  }

  stamp(stamper: Stamper): void {
    stamper.conductance(this.nodes[0], this.nodes[1], this.conductance);
  }

  stampAc(stamper: AcStamper): void {
    stamper.admittance(this.nodes[0], this.nodes[1], this.conductance, 0);
  }

  currentThrough(solution: Float64Array): number {
    return voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.conductance;
  }

  updateState(solution: Float64Array): boolean {
    if (this.blown) return false;
    if (Math.abs(this.currentThrough(solution)) > this.ratedCurrent) {
      this.blown = true;
      return true;
    }
    return false;
  }

  get hasBlown(): boolean {
    return this.blown;
  }

  checkRatings(): string | null {
    return this.blown
      ? `${this.ref} has blown — the current exceeded its ${this.ratedCurrent} A rating. Find the fault before replacing it.`
      : null;
  }
}

/**
 * Pins: `[coil+, coil-, common, normallyClosed, normallyOpen]`.
 *
 * An electromechanical relay: a resistive-inductive coil whose current pulls
 * the contacts over. Hysteresis between the pull-in and drop-out currents is
 * modelled explicitly, because without it the contacts would chatter every
 * time the coil current sat near the threshold.
 */
export class Relay extends Device {
  private readonly coilResistance: number;
  private readonly coilInductance: number;
  private readonly pullInCurrent: number;
  private readonly dropOutCurrent: number;
  private energised = false;
  private previousCoilCurrent = 0;
  private readonly onConductance = 1 / ON_RESISTANCE;
  private readonly offConductance = 1 / OFF_RESISTANCE;

  constructor(source: NetlistDevice) {
    super(source);
    this.coilResistance = Math.max(1, numberParam(source, 'coilResistance', 120));
    this.coilInductance = Math.max(1e-6, numberParam(source, 'coilInductance', 0.05));
    this.pullInCurrent = Math.max(1e-6, numberParam(source, 'pullInCurrent', 0.03));
    // Real relays release well below their pull-in current.
    this.dropOutCurrent = this.pullInCurrent * 0.6;
  }

  get pinCount(): number {
    return 5;
  }

  get branchCount(): number {
    return 1;
  }

  get dynamic(): boolean {
    return true;
  }

  get eventDriven(): boolean {
    return true;
  }

  reset(): void {
    this.energised = false;
    this.previousCoilCurrent = 0;
  }

  private conductanceTo(pin: 3 | 4): number {
    const active = pin === 3 ? !this.energised : this.energised;
    return active ? this.onConductance : this.offConductance;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [coilPositive, coilNegative, common, normallyClosed, normallyOpen] = this.nodes;
    const branch = this.branches[0];

    if (context.dcOperatingPoint || context.dt <= 0) {
      stamper.voltageSource(branch, coilPositive, coilNegative, 0);
      stamper.addMatrix(branch, branch, -this.coilResistance);
    } else {
      const trapezoidal = context.integration === 'trapezoidal';
      const reactance = ((trapezoidal ? 2 : 1) * this.coilInductance) / context.dt;
      stamper.voltageSource(
        branch,
        coilPositive,
        coilNegative,
        -reactance * this.previousCoilCurrent,
      );
      stamper.addMatrix(branch, branch, -(reactance + this.coilResistance));
    }

    stamper.conductance(common, normallyClosed, this.conductanceTo(3));
    stamper.conductance(common, normallyOpen, this.conductanceTo(4));
  }

  stampAc(stamper: AcStamper, omega: number): void {
    const [coilPositive, coilNegative, common, normallyClosed, normallyOpen] = this.nodes;
    const branch = this.branches[0];
    stamper.voltageSource(branch, coilPositive, coilNegative, 0, 0);
    stamper.addMatrix(branch, branch, -this.coilResistance, -omega * this.coilInductance);
    stamper.admittance(common, normallyClosed, this.conductanceTo(3), 0);
    stamper.admittance(common, normallyOpen, this.conductanceTo(4), 0);
  }

  updateState(solution: Float64Array): boolean {
    const coilCurrent = Math.abs(solution[this.branches[0]]);
    if (!this.energised && coilCurrent >= this.pullInCurrent) {
      this.energised = true;
      return true;
    }
    if (this.energised && coilCurrent <= this.dropOutCurrent) {
      this.energised = false;
      return true;
    }
    return false;
  }

  commit(solution: Float64Array): void {
    this.previousCoilCurrent = solution[this.branches[0]];
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const coil = solution[this.branches[0]];
    const throughNc = voltageAcross(solution, this.nodes[2], this.nodes[3]) * this.conductanceTo(3);
    const throughNo = voltageAcross(solution, this.nodes[2], this.nodes[4]) * this.conductanceTo(4);
    switch (pin) {
      case 0:
        return coil;
      case 1:
        return -coil;
      case 2:
        return throughNc + throughNo;
      case 3:
        return -throughNc;
      default:
        return -throughNo;
    }
  }

  get isEnergised(): boolean {
    return this.energised;
  }
}
