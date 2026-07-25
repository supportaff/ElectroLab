import { numberParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device, TwoTerminalDevice } from './base';

/** Keeps a user-entered value out of the degenerate range without surprising them. */
function clamp(value: number, minimum: number, maximum = Number.MAX_VALUE): number {
  if (!Number.isFinite(value)) return maximum;
  return Math.min(Math.max(value, minimum), maximum);
}

/** Pins: `[a, b]`. Params: `resistance` (Ω). */
export class Resistor extends TwoTerminalDevice {
  private readonly resistance: number;
  private readonly ratedPower: number;

  constructor(source: NetlistDevice) {
    super(source);
    // A 0 Ω resistor is a wire, not a division by zero; 1 µΩ behaves the same
    // in every measurable way and keeps the matrix well conditioned.
    this.resistance = clamp(numberParam(source, 'resistance', 1000), 1e-6, 1e15);
    this.ratedPower = Math.max(0, numberParam(source, 'ratedPower', 0.25));
  }

  private get conductance(): number {
    return 1 / this.resistance;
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

  checkRatings(solution: Float64Array, context: SolveContext): string | null {
    const rating = this.ratedPower;
    if (rating <= 0) return null;
    const dissipated = this.power(solution, context);
    if (dissipated > rating * 1.5) {
      return `${this.ref} is dissipating ${dissipated.toFixed(2)} W but is rated for ${rating} W — it would burn out.`;
    }
    if (dissipated > rating) {
      return `${this.ref} is running at ${dissipated.toFixed(2)} W, over its ${rating} W rating.`;
    }
    return null;
  }
}

/**
 * Pins: `[a, b]`. Params: `capacitance` (F), `initialVoltage` (V), `esr` (Ω).
 *
 * Modelled with a companion conductance-plus-source pair. At the DC operating
 * point a capacitor is an open circuit, so it contributes only `gmin` — just
 * enough to stop an otherwise floating node from making the matrix singular.
 */
export class Capacitor extends TwoTerminalDevice {
  private readonly capacitance: number;
  private readonly initialVoltage: number;
  private previousVoltage = 0;
  private previousCurrent = 0;
  private equivalentConductance = 0;
  private equivalentCurrent = 0;

  constructor(source: NetlistDevice) {
    super(source);
    this.capacitance = clamp(numberParam(source, 'capacitance', 1e-6), 1e-18, 1e3);
    this.initialVoltage = numberParam(source, 'initialVoltage', 0);
    this.previousVoltage = this.initialVoltage;
  }

  get dynamic(): boolean {
    return true;
  }

  reset(): void {
    this.previousVoltage = this.initialVoltage;
    this.previousCurrent = 0;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [a, b] = this.nodes;

    if (context.dcOperatingPoint || context.dt <= 0) {
      // Open circuit. `gmin` keeps both plates tied to the rest of the network.
      this.equivalentConductance = context.gmin;
      this.equivalentCurrent = 0;
      stamper.conductance(a, b, context.gmin);
      return;
    }

    if (context.integration === 'trapezoidal') {
      this.equivalentConductance = (2 * this.capacitance) / context.dt;
      this.equivalentCurrent =
        this.equivalentConductance * this.previousVoltage + this.previousCurrent;
    } else {
      this.equivalentConductance = this.capacitance / context.dt;
      this.equivalentCurrent = this.equivalentConductance * this.previousVoltage;
    }

    stamper.conductance(a, b, this.equivalentConductance);
    // The history term injects current into pin 0 — the charge already stored.
    stamper.currentSource(b, a, this.equivalentCurrent);
  }

  stampAc(stamper: AcStamper, omega: number): void {
    stamper.admittance(this.nodes[0], this.nodes[1], 0, omega * this.capacitance);
  }

  currentThrough(solution: Float64Array, context: SolveContext): number {
    if (context.dcOperatingPoint || context.dt <= 0) return 0;
    const voltage = voltageAcross(solution, this.nodes[0], this.nodes[1]);
    return this.equivalentConductance * voltage - this.equivalentCurrent;
  }

  commit(solution: Float64Array, context: SolveContext): void {
    this.previousCurrent = this.currentThrough(solution, context);
    this.previousVoltage = voltageAcross(solution, this.nodes[0], this.nodes[1]);
  }

  /** Energy stored on the plates, in joules — surfaced by the explain panel. */
  storedEnergy(solution: Float64Array): number {
    const voltage = voltageAcross(solution, this.nodes[0], this.nodes[1]);
    return 0.5 * this.capacitance * voltage * voltage;
  }
}

/**
 * Pins: `[a, b]`. Params: `inductance` (H), `initialCurrent` (A),
 * `seriesResistance` (Ω).
 *
 * Inductors carry a branch-current unknown, which makes the winding current
 * directly measurable and gives the DC solve a well-defined short circuit.
 */
export class Inductor extends TwoTerminalDevice {
  private readonly inductance: number;
  private readonly seriesResistance: number;
  private readonly initialCurrent: number;
  private previousCurrent = 0;
  private previousVoltage = 0;

  constructor(source: NetlistDevice) {
    super(source);
    this.inductance = clamp(numberParam(source, 'inductance', 1e-3), 1e-15, 1e6);
    this.seriesResistance = Math.max(0, numberParam(source, 'seriesResistance', 0));
    this.initialCurrent = numberParam(source, 'initialCurrent', 0);
    this.previousCurrent = this.initialCurrent;
  }

  get branchCount(): number {
    return 1;
  }

  get dynamic(): boolean {
    return true;
  }

  reset(): void {
    this.previousCurrent = this.initialCurrent;
    this.previousVoltage = 0;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [a, b] = this.nodes;
    const branch = this.branches[0];

    if (context.dcOperatingPoint || context.dt <= 0) {
      // Short circuit through the winding resistance.
      stamper.voltageSource(branch, a, b, 0);
      stamper.addMatrix(branch, branch, -this.seriesResistance);
      return;
    }

    const equivalentResistance =
      context.integration === 'trapezoidal'
        ? (2 * this.inductance) / context.dt
        : this.inductance / context.dt;

    const history =
      context.integration === 'trapezoidal'
        ? -equivalentResistance * this.previousCurrent - this.previousVoltage
        : -equivalentResistance * this.previousCurrent;

    stamper.voltageSource(branch, a, b, history);
    stamper.addMatrix(branch, branch, -(equivalentResistance + this.seriesResistance));
  }

  stampAc(stamper: AcStamper, omega: number): void {
    const branch = this.branches[0];
    stamper.voltageSource(branch, this.nodes[0], this.nodes[1], 0, 0);
    stamper.addMatrix(branch, branch, -this.seriesResistance, -omega * this.inductance);
  }

  currentThrough(solution: Float64Array): number {
    return solution[this.branches[0]];
  }

  commit(solution: Float64Array, context: SolveContext): void {
    this.previousCurrent = solution[this.branches[0]];
    // The inductive part of the terminal voltage, excluding the resistive drop.
    this.previousVoltage =
      voltageAcross(solution, this.nodes[0], this.nodes[1]) -
      this.seriesResistance * this.previousCurrent;
    void context;
  }

  /** Energy stored in the magnetic field, in joules. */
  storedEnergy(solution: Float64Array): number {
    const current = solution[this.branches[0]];
    return 0.5 * this.inductance * current * current;
  }
}

/**
 * Pins: `[a, wiper, b]`. Params: `resistance` (Ω), `position` (0…1).
 *
 * A potentiometer is two resistors sharing the wiper node. Track ends are
 * clamped away from exactly 0 Ω so a fully rotated pot is still solvable.
 */
export class Potentiometer extends Device {
  private readonly total: number;
  private readonly position: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.total = clamp(numberParam(source, 'resistance', 10000), 1e-3, 1e12);
    this.position = clamp(numberParam(source, 'position', 0.5), 0, 1);
  }

  get pinCount(): number {
    return 3;
  }

  private get upperConductance(): number {
    return 1 / Math.max(this.total * this.position, 1e-3);
  }

  private get lowerConductance(): number {
    return 1 / Math.max(this.total * (1 - this.position), 1e-3);
  }

  stamp(stamper: Stamper): void {
    stamper.conductance(this.nodes[0], this.nodes[1], this.upperConductance);
    stamper.conductance(this.nodes[1], this.nodes[2], this.lowerConductance);
  }

  stampAc(stamper: AcStamper): void {
    stamper.admittance(this.nodes[0], this.nodes[1], this.upperConductance, 0);
    stamper.admittance(this.nodes[1], this.nodes[2], this.lowerConductance, 0);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const upper = voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.upperConductance;
    const lower = voltageAcross(solution, this.nodes[1], this.nodes[2]) * this.lowerConductance;
    if (pin === 0) return upper;
    if (pin === 1) return lower - upper;
    return -lower;
  }
}

/**
 * Pins: `[p1, p2, s1, s2]`. Params: `primaryInductance` (H), `ratio` (Ns/Np),
 * `coupling` (0…1), `primaryResistance`, `secondaryResistance` (Ω).
 *
 * Two magnetically coupled inductors. Expressing it this way — rather than as
 * an ideal turns-ratio block — means students can see real transformer
 * behaviour: leakage, finite magnetising current, and no DC transfer.
 */
export class Transformer extends Device {
  private readonly primaryInductance: number;
  private readonly secondaryInductance: number;
  private readonly mutualInductance: number;
  private readonly primaryResistance: number;
  private readonly secondaryResistance: number;
  private previousPrimaryCurrent = 0;
  private previousSecondaryCurrent = 0;
  private previousPrimaryVoltage = 0;
  private previousSecondaryVoltage = 0;

  constructor(source: NetlistDevice) {
    super(source);
    this.primaryInductance = clamp(numberParam(source, 'primaryInductance', 1), 1e-9, 1e6);
    const ratio = clamp(numberParam(source, 'ratio', 1), 1e-3, 1e3);
    this.secondaryInductance = this.primaryInductance * ratio * ratio;
    const coupling = clamp(numberParam(source, 'coupling', 0.999), 0, 0.9999);
    this.mutualInductance = coupling * Math.sqrt(this.primaryInductance * this.secondaryInductance);
    this.primaryResistance = Math.max(1e-3, numberParam(source, 'primaryResistance', 0.5));
    this.secondaryResistance = Math.max(1e-3, numberParam(source, 'secondaryResistance', 0.5));
  }

  get pinCount(): number {
    return 4;
  }

  get branchCount(): number {
    return 2;
  }

  get dynamic(): boolean {
    return true;
  }

  reset(): void {
    this.previousPrimaryCurrent = 0;
    this.previousSecondaryCurrent = 0;
    this.previousPrimaryVoltage = 0;
    this.previousSecondaryVoltage = 0;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [p1, p2, s1, s2] = this.nodes;
    const [primaryBranch, secondaryBranch] = this.branches;

    if (context.dcOperatingPoint || context.dt <= 0) {
      // At DC the windings are just their copper resistance — no coupling.
      stamper.voltageSource(primaryBranch, p1, p2, 0);
      stamper.addMatrix(primaryBranch, primaryBranch, -this.primaryResistance);
      stamper.voltageSource(secondaryBranch, s1, s2, 0);
      stamper.addMatrix(secondaryBranch, secondaryBranch, -this.secondaryResistance);
      return;
    }

    const trapezoidal = context.integration === 'trapezoidal';
    const scale = (trapezoidal ? 2 : 1) / context.dt;
    const primaryReactance = this.primaryInductance * scale;
    const secondaryReactance = this.secondaryInductance * scale;
    const mutualReactance = this.mutualInductance * scale;

    let primaryHistory =
      -primaryReactance * this.previousPrimaryCurrent -
      mutualReactance * this.previousSecondaryCurrent;
    let secondaryHistory =
      -mutualReactance * this.previousPrimaryCurrent -
      secondaryReactance * this.previousSecondaryCurrent;

    if (trapezoidal) {
      primaryHistory -= this.previousPrimaryVoltage;
      secondaryHistory -= this.previousSecondaryVoltage;
    }

    stamper.voltageSource(primaryBranch, p1, p2, primaryHistory);
    stamper.addMatrix(primaryBranch, primaryBranch, -(primaryReactance + this.primaryResistance));
    stamper.addMatrix(primaryBranch, secondaryBranch, -mutualReactance);

    stamper.voltageSource(secondaryBranch, s1, s2, secondaryHistory);
    stamper.addMatrix(
      secondaryBranch,
      secondaryBranch,
      -(secondaryReactance + this.secondaryResistance),
    );
    stamper.addMatrix(secondaryBranch, primaryBranch, -mutualReactance);
  }

  stampAc(stamper: AcStamper, omega: number): void {
    const [p1, p2, s1, s2] = this.nodes;
    const [primaryBranch, secondaryBranch] = this.branches;

    stamper.voltageSource(primaryBranch, p1, p2, 0, 0);
    stamper.addMatrix(
      primaryBranch,
      primaryBranch,
      -this.primaryResistance,
      -omega * this.primaryInductance,
    );
    stamper.addMatrix(primaryBranch, secondaryBranch, 0, -omega * this.mutualInductance);

    stamper.voltageSource(secondaryBranch, s1, s2, 0, 0);
    stamper.addMatrix(
      secondaryBranch,
      secondaryBranch,
      -this.secondaryResistance,
      -omega * this.secondaryInductance,
    );
    stamper.addMatrix(secondaryBranch, primaryBranch, 0, -omega * this.mutualInductance);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const primary = solution[this.branches[0]];
    const secondary = solution[this.branches[1]];
    switch (pin) {
      case 0:
        return primary;
      case 1:
        return -primary;
      case 2:
        return secondary;
      default:
        return -secondary;
    }
  }

  commit(solution: Float64Array): void {
    this.previousPrimaryCurrent = solution[this.branches[0]];
    this.previousSecondaryCurrent = solution[this.branches[1]];
    this.previousPrimaryVoltage =
      voltageAcross(solution, this.nodes[0], this.nodes[1]) -
      this.primaryResistance * this.previousPrimaryCurrent;
    this.previousSecondaryVoltage =
      voltageAcross(solution, this.nodes[2], this.nodes[3]) -
      this.secondaryResistance * this.previousSecondaryCurrent;
  }
}
