import { numberParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device } from './base';

/** Internal transimpedance node resistance. Fixes the gm/C scaling. */
const GAIN_NODE_RESISTANCE = 1e6;

/**
 * Pins: `[in+, in-, out]`.
 *
 * A single-pole op-amp macromodel: a saturating transconductance stage feeding
 * an internal gain node, then a unity-gain output buffer with finite output
 * resistance.
 *
 * That structure buys three behaviours a plain "output = gain × difference"
 * block cannot show, and all three matter in teaching:
 *
 * - the output clips at the supply rails instead of reaching ±100 kV;
 * - gain rolls off above the gain-bandwidth product, so a student sees why
 *   their amplifier stops working at high frequency;
 * - the dominant pole makes feedback loops settle over time rather than
 *   instantaneously, which is what makes stability a visible phenomenon.
 *
 * Supply rails are parameters rather than pins so that beginners can build a
 * working inverting amplifier without first wiring a dual supply; the rails
 * still limit the output exactly as real ones would.
 */
export class OperationalAmplifier extends Device {
  private readonly openLoopGain: number;
  private readonly gainBandwidth: number;
  private readonly supplyPositive: number;
  private readonly supplyNegative: number;
  private readonly outputResistance: number;
  private readonly inputConductance: number;
  private readonly slewRate: number;
  private readonly compensationCapacitance: number;

  private previousGainNodeVoltage = 0;
  private previousGainNodeCurrent = 0;
  private lastTransconductance = 0;

  constructor(source: NetlistDevice) {
    super(source);
    this.openLoopGain = Math.max(1, numberParam(source, 'openLoopGain', 1e5));
    this.gainBandwidth = Math.max(1, numberParam(source, 'gainBandwidth', 1e6));
    this.supplyPositive = numberParam(source, 'supplyPositive', 15);
    this.supplyNegative = numberParam(source, 'supplyNegative', -15);
    this.outputResistance = Math.max(1e-3, numberParam(source, 'outputResistance', 75));
    this.inputConductance = 1 / Math.max(1e3, numberParam(source, 'inputResistance', 1e12));
    this.slewRate = Math.max(0, numberParam(source, 'slewRate', 0.5e6));

    // Place the dominant pole so that gain × bandwidth matches the datasheet.
    this.compensationCapacitance =
      this.openLoopGain / (2 * Math.PI * this.gainBandwidth * GAIN_NODE_RESISTANCE);
  }

  get pinCount(): number {
    return 3;
  }

  get branchCount(): number {
    return 1;
  }

  get internalNodeCount(): number {
    return 1;
  }

  get nonlinear(): boolean {
    return true;
  }

  get dynamic(): boolean {
    return true;
  }

  reset(): void {
    this.previousGainNodeVoltage = 0;
    this.previousGainNodeCurrent = 0;
  }

  /** Output swing available above and below the mid-supply point. */
  private get swing(): { centre: number; span: number } {
    const headroom = Math.min(1.5, (this.supplyPositive - this.supplyNegative) * 0.05);
    const centre = (this.supplyPositive + this.supplyNegative) / 2;
    const span = Math.max(0.1, (this.supplyPositive - this.supplyNegative) / 2 - headroom);
    return { centre, span };
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [nonInverting, inverting, output] = this.nodes;
    const gainNode = this.internalNodes[0];
    const branch = this.branches[0];
    const { centre, span } = this.swing;

    const differential = voltageAcross(context.solution, nonInverting, inverting);

    // Saturating transconductance. tanh is smooth everywhere, so Newton keeps
    // a usable gradient even when the output is hard against a rail — a hard
    // clamp would stall the solver exactly when a comparator is most useful.
    const normalised = (this.openLoopGain * differential) / span;
    const clamped = Math.tanh(Math.max(-40, Math.min(40, normalised)));
    const targetCurrent = ((span * clamped + centre) / GAIN_NODE_RESISTANCE) * context.sourceScale;
    const transconductance =
      ((this.openLoopGain * (1 - clamped * clamped)) / GAIN_NODE_RESISTANCE) * context.sourceScale;
    this.lastTransconductance = transconductance;

    // Current forced into the gain node, linearised about the present iterate.
    const equivalentCurrent = targetCurrent - transconductance * differential;
    stamper.vccs(-1, gainNode, nonInverting, inverting, transconductance);
    stamper.currentSource(-1, gainNode, equivalentCurrent);

    // Gain node: resistance sets DC gain, capacitance sets the dominant pole.
    stamper.conductance(gainNode, -1, 1 / GAIN_NODE_RESISTANCE);

    if (!context.dcOperatingPoint && context.dt > 0) {
      const trapezoidal = context.integration === 'trapezoidal';
      const conductance = ((trapezoidal ? 2 : 1) * this.compensationCapacitance) / context.dt;
      const history = trapezoidal
        ? conductance * this.previousGainNodeVoltage + this.previousGainNodeCurrent
        : conductance * this.previousGainNodeVoltage;
      stamper.conductance(gainNode, -1, conductance);
      stamper.currentSource(-1, gainNode, history);
    }

    // Differential input resistance.
    stamper.conductance(nonInverting, inverting, this.inputConductance);

    // Unity-gain output buffer: V(out) − Rout·I = V(gainNode).
    stamper.voltageSource(branch, output, -1, 0);
    stamper.addMatrix(branch, gainNode, -1);
    stamper.addMatrix(branch, branch, -this.outputResistance);
  }

  stampAc(stamper: AcStamper, omega: number): void {
    const [nonInverting, inverting, output] = this.nodes;
    const gainNode = this.internalNodes[0];
    const branch = this.branches[0];

    stamper.vccs(-1, gainNode, nonInverting, inverting, this.lastTransconductance);
    stamper.admittance(
      gainNode,
      -1,
      1 / GAIN_NODE_RESISTANCE,
      omega * this.compensationCapacitance,
    );
    stamper.admittance(nonInverting, inverting, this.inputConductance, 0);

    stamper.voltageSource(branch, output, -1, 0, 0);
    stamper.addMatrix(branch, gainNode, -1, 0);
    stamper.addMatrix(branch, branch, -this.outputResistance, 0);
  }

  commit(solution: Float64Array, context: SolveContext): void {
    const gainNode = this.internalNodes[0];
    const voltage = solution[gainNode];

    if (!context.dcOperatingPoint && context.dt > 0) {
      const trapezoidal = context.integration === 'trapezoidal';
      const conductance = ((trapezoidal ? 2 : 1) * this.compensationCapacitance) / context.dt;
      const history = trapezoidal
        ? conductance * this.previousGainNodeVoltage + this.previousGainNodeCurrent
        : conductance * this.previousGainNodeVoltage;
      this.previousGainNodeCurrent = conductance * voltage - history;
    }

    this.previousGainNodeVoltage = voltage;
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    if (pin === 2) return solution[this.branches[0]];
    // Input current is the differential leakage; the sign follows pin order.
    const leakage = voltageAcross(solution, this.nodes[0], this.nodes[1]) * this.inputConductance;
    return pin === 0 ? leakage : -leakage;
  }

  /** True when the output has run into a supply rail. */
  isSaturated(solution: Float64Array): boolean {
    const output = this.nodes[2] < 0 ? 0 : solution[this.nodes[2]];
    const { centre, span } = this.swing;
    return Math.abs(output - centre) > span * 0.98;
  }

  checkRatings(solution: Float64Array): string | null {
    if (!this.isSaturated(solution)) return null;
    const output = this.nodes[2] < 0 ? 0 : solution[this.nodes[2]];
    return (
      `${this.ref} is saturated at ${output.toFixed(2)} V — its output has hit the supply rail. ` +
      'Either the input is too large for the gain, or there is no negative feedback.'
    );
  }

  /** Maximum output slew in volts per second, for the explanation panel. */
  get maximumSlewRate(): number {
    return this.slewRate;
  }
}
