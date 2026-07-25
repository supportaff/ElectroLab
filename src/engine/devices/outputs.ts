import { booleanParam, numberParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device, TwoTerminalDevice } from './base';
import { THERMAL_VOLTAGE } from './semiconductors';

/**
 * Pins: `[a, b]`. Params: `ratedVoltage` (V), `ratedPower` (W).
 *
 * An incandescent lamp, whose filament resistance rises sharply as it heats.
 * The cold-to-hot ratio is why a bulb draws a large inrush current at
 * switch-on, and modelling it means the lamp dims realistically on a weak
 * supply instead of behaving like a plain resistor.
 */
export class Lamp extends TwoTerminalDevice {
  private readonly ratedVoltage: number;
  private readonly ratedPower: number;
  private readonly hotResistance: number;
  private readonly coldResistance: number;
  /** Filament temperature as a 0…1 fraction of its rated operating point. */
  private temperature = 0;
  private lastConductance: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.ratedVoltage = Math.max(0.1, numberParam(source, 'ratedVoltage', 6));
    this.ratedPower = Math.max(1e-4, numberParam(source, 'ratedPower', 0.6));
    this.hotResistance = (this.ratedVoltage * this.ratedVoltage) / this.ratedPower;
    // Tungsten is roughly ten times less resistive when cold.
    this.coldResistance = this.hotResistance / 10;
    this.lastConductance = 1 / this.coldResistance;
  }

  get dynamic(): boolean {
    return true;
  }

  reset(): void {
    this.temperature = 0;
    this.lastConductance = 1 / this.coldResistance;
  }

  private resistanceAt(temperature: number): number {
    return this.coldResistance + (this.hotResistance - this.coldResistance) * temperature;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    // At the operating point the filament has already reached its final
    // temperature, so solve directly for the hot resistance.
    if (context.dcOperatingPoint) this.temperature = 1;
    this.lastConductance = 1 / this.resistanceAt(this.temperature);
    stamper.conductance(this.nodes[0], this.nodes[1], this.lastConductance);
  }

  stampAc(stamper: AcStamper): void {
    stamper.admittance(this.nodes[0], this.nodes[1], this.lastConductance, 0);
  }

  currentThrough(solution: Float64Array): number {
    return voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.lastConductance;
  }

  commit(solution: Float64Array, context: SolveContext): void {
    if (context.dt <= 0) return;
    // First-order thermal lag with a ~200 ms time constant.
    const dissipated = Math.abs(
      voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.currentThrough(solution),
    );
    const target = Math.min(1.5, dissipated / this.ratedPower);
    const alpha = Math.min(1, context.dt / 0.2);
    this.temperature += (target - this.temperature) * alpha;
  }

  /** Normalised brightness in 0…1. */
  brightness(solution: Float64Array): number {
    const voltage = Math.abs(voltageAcross(solution, this.nodes[0], this.nodes[1]));
    const dissipated = voltage * voltage * this.lastConductance;
    return Math.min(1, Math.pow(dissipated / this.ratedPower, 0.6));
  }

  checkRatings(solution: Float64Array): string | null {
    const voltage = Math.abs(voltageAcross(solution, this.nodes[0], this.nodes[1]));
    if (voltage > this.ratedVoltage * 1.3) {
      return `${this.ref} has ${voltage.toFixed(1)} V across it but is rated for ${this.ratedVoltage} V — the filament would burn out.`;
    }
    return null;
  }
}

/** Pins: `[a, b]`. A piezo buzzer: a fixed resistance that reports whether it sounds. */
export class Buzzer extends TwoTerminalDevice {
  private readonly conductance: number;
  private readonly threshold: number;
  readonly frequency: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.conductance = 1 / Math.max(1, numberParam(source, 'resistance', 100));
    this.threshold = numberParam(source, 'threshold', 2);
    this.frequency = Math.max(1, numberParam(source, 'frequency', 2300));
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

  isSounding(solution: Float64Array): boolean {
    return voltageAcross(solution, this.nodes[0], this.nodes[1]) >= this.threshold;
  }
}

/**
 * Pins: `[+, -]`. Params: `resistance` (Ω), `inductance` (H), `backEmfConstant`
 * (V·s/rad), `inertia` (kg·m²), `friction` (N·m·s/rad).
 *
 * A brushed DC motor with its mechanical state simulated alongside the
 * electrical one. Back-EMF rising with speed is what makes a real motor draw a
 * large stall current and a small running current — the single most
 * counter-intuitive thing about motors, and invisible if you model one as a
 * resistor.
 */
export class Motor extends TwoTerminalDevice {
  private readonly windingResistance: number;
  private readonly windingInductance: number;
  private readonly backEmfConstant: number;
  private readonly torqueConstant: number;
  private readonly inertia: number;
  private readonly friction: number;
  private angularVelocity = 0;
  private previousCurrent = 0;

  constructor(source: NetlistDevice) {
    super(source);
    this.windingResistance = Math.max(0.01, numberParam(source, 'resistance', 8));
    this.windingInductance = Math.max(1e-6, numberParam(source, 'inductance', 2e-3));
    this.backEmfConstant = Math.max(1e-6, numberParam(source, 'backEmfConstant', 0.02));
    // For an ideal motor the torque and back-EMF constants are numerically equal.
    this.torqueConstant = this.backEmfConstant;
    this.inertia = Math.max(1e-9, numberParam(source, 'inertia', 2e-6));
    this.friction = Math.max(0, numberParam(source, 'friction', 2e-6));
  }

  get branchCount(): number {
    return 1;
  }

  get dynamic(): boolean {
    return true;
  }

  reset(): void {
    this.angularVelocity = 0;
    this.previousCurrent = 0;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const branch = this.branches[0];
    const backEmf = this.backEmfConstant * this.angularVelocity;

    if (context.dcOperatingPoint || context.dt <= 0) {
      stamper.voltageSource(branch, this.nodes[0], this.nodes[1], backEmf);
      stamper.addMatrix(branch, branch, -this.windingResistance);
      return;
    }

    const trapezoidal = context.integration === 'trapezoidal';
    const reactance = ((trapezoidal ? 2 : 1) * this.windingInductance) / context.dt;
    stamper.voltageSource(
      branch,
      this.nodes[0],
      this.nodes[1],
      backEmf - reactance * this.previousCurrent,
    );
    stamper.addMatrix(branch, branch, -(reactance + this.windingResistance));
  }

  stampAc(stamper: AcStamper, omega: number): void {
    const branch = this.branches[0];
    stamper.voltageSource(branch, this.nodes[0], this.nodes[1], 0, 0);
    stamper.addMatrix(branch, branch, -this.windingResistance, -omega * this.windingInductance);
  }

  currentThrough(solution: Float64Array): number {
    return solution[this.branches[0]];
  }

  commit(solution: Float64Array, context: SolveContext): void {
    const current = solution[this.branches[0]];
    this.previousCurrent = current;

    if (context.dcOperatingPoint) {
      // Steady state: electromagnetic torque exactly balances friction.
      this.angularVelocity =
        this.friction > 0 ? (this.torqueConstant * current) / this.friction : 0;
      return;
    }
    if (context.dt <= 0) return;

    const torque = this.torqueConstant * current - this.friction * this.angularVelocity;
    this.angularVelocity += (torque / this.inertia) * context.dt;
  }

  /** Shaft speed in revolutions per minute. */
  speedRpm(): number {
    return (this.angularVelocity * 60) / (2 * Math.PI);
  }
}

/**
 * Pins: `[a, b, c, d, e, f, g, dp, common]`.
 *
 * A seven-segment LED display. Each segment is an independent diode sharing a
 * common terminal, so the same part works as common-anode or common-cathode
 * depending on the `commonAnode` parameter.
 */
export class SevenSegmentDisplay extends Device {
  private static readonly SEGMENT_COUNT = 8;
  private readonly commonAnode: boolean;
  private readonly saturationCurrent: number;
  private readonly thermalVoltage: number;
  private readonly seriesConductance: number;
  private readonly ratedCurrent: number;
  private readonly segmentCurrents = new Float64Array(SevenSegmentDisplay.SEGMENT_COUNT);

  constructor(source: NetlistDevice) {
    super(source);
    this.commonAnode = booleanParam(source, 'commonAnode', false);
    const forwardVoltage = numberParam(source, 'forwardVoltage', 2.0);
    const emission = 2.2;
    this.thermalVoltage = THERMAL_VOLTAGE * emission;
    this.saturationCurrent = 0.01 / Math.exp(forwardVoltage / this.thermalVoltage);
    this.seriesConductance = 1 / Math.max(1, numberParam(source, 'seriesResistance', 20));
    this.ratedCurrent = Math.max(1e-4, numberParam(source, 'ratedCurrent', 0.02));
  }

  get pinCount(): number {
    return SevenSegmentDisplay.SEGMENT_COUNT + 1;
  }

  get nonlinear(): boolean {
    return true;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const common = this.nodes[SevenSegmentDisplay.SEGMENT_COUNT];

    for (let segment = 0; segment < SevenSegmentDisplay.SEGMENT_COUNT; segment++) {
      const pin = this.nodes[segment];
      const anode = this.commonAnode ? common : pin;
      const cathode = this.commonAnode ? pin : common;

      const voltage = voltageAcross(context.solution, anode, cathode);
      const exponential = Math.exp(Math.min(voltage / this.thermalVoltage, 60));
      const current = this.saturationCurrent * (exponential - 1);
      const conductance =
        (this.saturationCurrent / this.thermalVoltage) * exponential + context.gmin;

      // Series resistance folded in as a conductance divider keeps this to one
      // stamp per segment instead of eight extra internal nodes.
      const effective =
        (conductance * this.seriesConductance) / (conductance + this.seriesConductance);
      const equivalentCurrent = (current - conductance * voltage) * (effective / conductance);

      stamper.conductance(anode, cathode, effective);
      stamper.currentSource(anode, cathode, equivalentCurrent);
      this.segmentCurrents[segment] = effective * voltage + equivalentCurrent;
    }
  }

  stampAc(stamper: AcStamper): void {
    const common = this.nodes[SevenSegmentDisplay.SEGMENT_COUNT];
    for (let segment = 0; segment < SevenSegmentDisplay.SEGMENT_COUNT; segment++) {
      stamper.admittance(this.nodes[segment], common, this.seriesConductance * 0.5, 0);
    }
  }

  pinCurrent(pin: number): number {
    if (pin < SevenSegmentDisplay.SEGMENT_COUNT) {
      return this.commonAnode ? -this.segmentCurrents[pin] : this.segmentCurrents[pin];
    }
    let total = 0;
    for (const current of this.segmentCurrents) total += current;
    return this.commonAnode ? total : -total;
  }

  /** Per-segment brightness in 0…1, in the order a…g then decimal point. */
  segmentBrightness(): number[] {
    return Array.from(this.segmentCurrents, (current) =>
      Math.min(1, Math.max(0, current / this.ratedCurrent)),
    );
  }
}
