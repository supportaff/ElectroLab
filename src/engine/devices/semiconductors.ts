import { numberParam, stringParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device, TwoTerminalDevice } from './base';

/** Thermal voltage kT/q at 300 K, in volts. */
export const THERMAL_VOLTAGE = 0.025852;

/**
 * Emission voltage governing how sharp the reverse-breakdown knee is.
 * Avalanche breakdown is abrupt, so this stays at the ideal thermal voltage
 * rather than picking up the forward junction's emission coefficient.
 */
const BREAKDOWN_THERMAL_VOLTAGE = THERMAL_VOLTAGE;

/**
 * SPICE's `pnjlim` junction limiting.
 *
 * The exponential in a diode equation overflows to infinity long before
 * Newton's method would have converged, so each iteration's voltage step is
 * bounded. Without this, a student placing a diode across a 9 V battery gets
 * `NaN` instead of a lesson.
 */
export function limitJunctionVoltage(
  next: number,
  previous: number,
  thermalVoltage: number,
  criticalVoltage: number,
): number {
  if (next > criticalVoltage && Math.abs(next - previous) > 2 * thermalVoltage) {
    if (previous > 0) {
      const argument = 1 + (next - previous) / thermalVoltage;
      return argument > 0 ? previous + thermalVoltage * Math.log(argument) : criticalVoltage;
    }
    return thermalVoltage * Math.log(next / thermalVoltage);
  }
  return next;
}

/** Voltage above which the exponential is steep enough to need limiting. */
export function criticalVoltageFor(saturationCurrent: number, thermalVoltage: number): number {
  return thermalVoltage * Math.log(thermalVoltage / (Math.SQRT2 * saturationCurrent));
}

interface JunctionEvaluation {
  current: number;
  conductance: number;
}

/** Shockley diode current and its slope, with a linear tail below cut-in. */
function evaluateJunction(
  voltage: number,
  saturationCurrent: number,
  thermalVoltage: number,
): JunctionEvaluation {
  if (voltage >= -3 * thermalVoltage) {
    const exponential = Math.exp(Math.min(voltage / thermalVoltage, 60));
    return {
      current: saturationCurrent * (exponential - 1),
      conductance: (saturationCurrent / thermalVoltage) * exponential,
    };
  }
  // Deep reverse bias: the exponential has collapsed, leaving leakage only.
  // Modelled with a small slope so the node never becomes numerically isolated.
  const ratio = (3 * thermalVoltage) / voltage;
  return {
    current: -saturationCurrent * (1 + ratio * ratio * ratio),
    conductance: (saturationCurrent * 3 * (ratio * ratio * ratio)) / voltage,
  };
}

export interface DiodeModel {
  saturationCurrent: number;
  emissionCoefficient: number;
  seriesResistance: number;
  /** Reverse breakdown voltage as a positive number. 0 disables breakdown. */
  breakdownVoltage: number;
  /** Current flowing at exactly the breakdown voltage — the datasheet test current. */
  breakdownCurrent: number;
  /** Forward voltage quoted on a datasheet, used for explanations. */
  forwardVoltage: number;
}

const DIODE_MODELS: Record<string, DiodeModel> = {
  // 1N4148 small-signal silicon switching diode.
  '1N4148': {
    saturationCurrent: 4.35e-9,
    emissionCoefficient: 1.9,
    seriesResistance: 0.6,
    breakdownVoltage: 75,
    breakdownCurrent: 5e-3,
    forwardVoltage: 0.7,
  },
  // 1N4007 general-purpose rectifier.
  '1N4007': {
    saturationCurrent: 7.0e-9,
    emissionCoefficient: 2.0,
    seriesResistance: 0.04,
    breakdownVoltage: 1000,
    breakdownCurrent: 5e-3,
    forwardVoltage: 0.7,
  },
  // 1N5817 Schottky — the low forward drop is the whole point of it.
  '1N5817': {
    saturationCurrent: 2.2e-5,
    emissionCoefficient: 1.2,
    seriesResistance: 0.05,
    breakdownVoltage: 20,
    breakdownCurrent: 5e-3,
    forwardVoltage: 0.32,
  },
};

/** Forward voltage and emission coefficient for each LED colour. */
const LED_COLOURS: Record<string, { forwardVoltage: number; emission: number }> = {
  red: { forwardVoltage: 1.8, emission: 2.2 },
  orange: { forwardVoltage: 2.0, emission: 2.3 },
  yellow: { forwardVoltage: 2.1, emission: 2.3 },
  green: { forwardVoltage: 2.2, emission: 2.4 },
  blue: { forwardVoltage: 3.0, emission: 3.0 },
  white: { forwardVoltage: 3.1, emission: 3.0 },
  infrared: { forwardVoltage: 1.3, emission: 2.0 },
};

/**
 * Pins: `[anode, cathode]`.
 *
 * A PN junction solved by Newton-Raphson, with reverse breakdown so that
 * Zeners — and the consequences of exceeding a rectifier's rating — behave
 * the way the datasheet says they will.
 */
export class Diode extends TwoTerminalDevice {
  protected readonly saturationCurrent: number;
  protected readonly thermalVoltage: number;
  protected readonly seriesConductance: number;
  protected readonly breakdownVoltage: number;
  protected readonly breakdownCurrent: number;
  protected readonly criticalVoltage: number;
  readonly forwardVoltage: number;
  /** Junction voltage carried between Newton iterations for limiting. */
  protected previousJunctionVoltage = 0;
  protected lastCurrent = 0;
  protected lastConductance = 0;

  constructor(source: NetlistDevice, defaults?: Partial<DiodeModel>) {
    super(source);
    const modelName = stringParam(source, 'model', '1N4148');
    const model = { ...(DIODE_MODELS[modelName] ?? DIODE_MODELS['1N4148']), ...defaults };

    this.saturationCurrent = Math.max(
      1e-18,
      numberParam(source, 'saturationCurrent', model.saturationCurrent),
    );
    const emission = Math.max(
      0.1,
      numberParam(source, 'emissionCoefficient', model.emissionCoefficient),
    );
    this.thermalVoltage = THERMAL_VOLTAGE * emission;
    const seriesResistance = Math.max(
      1e-3,
      numberParam(source, 'seriesResistance', model.seriesResistance),
    );
    this.seriesConductance = 1 / seriesResistance;
    this.breakdownVoltage = Math.abs(
      numberParam(source, 'breakdownVoltage', model.breakdownVoltage),
    );
    this.breakdownCurrent = Math.max(
      1e-9,
      numberParam(source, 'breakdownCurrent', model.breakdownCurrent),
    );
    this.forwardVoltage = numberParam(source, 'forwardVoltage', model.forwardVoltage);
    this.criticalVoltage = criticalVoltageFor(this.saturationCurrent, this.thermalVoltage);
  }

  get nonlinear(): boolean {
    return true;
  }

  get internalNodeCount(): number {
    return 1;
  }

  reset(): void {
    this.previousJunctionVoltage = 0;
    this.lastCurrent = 0;
    this.lastConductance = 0;
  }

  /** Junction current and slope, including reverse breakdown. */
  protected evaluate(voltage: number): JunctionEvaluation {
    const forward = evaluateJunction(voltage, this.saturationCurrent, this.thermalVoltage);
    if (this.breakdownVoltage <= 0) return forward;

    // Reverse breakdown, anchored so that the knee current flows at exactly the
    // quoted breakdown voltage. Anchoring matters: a Zener is specified by the
    // voltage it holds at its test current, and a model that merely "starts
    // conducting somewhere near Vz" would regulate a volt off the label.
    const excess = -(voltage + this.breakdownVoltage);
    if (excess < -20 * BREAKDOWN_THERMAL_VOLTAGE) return forward;

    const exponential = Math.exp(Math.min(excess / BREAKDOWN_THERMAL_VOLTAGE, 60));
    return {
      current: forward.current - this.breakdownCurrent * exponential,
      conductance:
        forward.conductance + (this.breakdownCurrent / BREAKDOWN_THERMAL_VOLTAGE) * exponential,
    };
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [anode, cathode] = this.nodes;
    const internal = this.internalNodes[0];

    // The junction sits between the anode and an internal node; the series
    // resistance bridges that internal node to the cathode.
    const raw = voltageAcross(context.solution, anode, internal);
    const junctionVoltage = limitJunctionVoltage(
      raw,
      this.previousJunctionVoltage,
      this.thermalVoltage,
      this.criticalVoltage,
    );
    if (junctionVoltage !== raw) stamper.markLimited();
    this.previousJunctionVoltage = junctionVoltage;

    const { current, conductance } = this.evaluate(junctionVoltage);
    this.lastCurrent = current;
    this.lastConductance = conductance;

    const equivalentCurrent = current - conductance * junctionVoltage;
    stamper.conductance(anode, internal, conductance + context.gmin);
    stamper.currentSource(anode, internal, equivalentCurrent);
    stamper.conductance(internal, cathode, this.seriesConductance);
  }

  stampAc(stamper: AcStamper): void {
    const [anode, cathode] = this.nodes;
    const internal = this.internalNodes[0];
    // Small-signal resistance at the operating point.
    stamper.admittance(anode, internal, Math.max(this.lastConductance, 1e-12), 0);
    stamper.admittance(internal, cathode, this.seriesConductance, 0);
  }

  currentThrough(solution: Float64Array): number {
    return voltageAcross(solution, this.internalNodes[0], this.nodes[1]) * this.seriesConductance;
  }

  checkRatings(solution: Float64Array): string | null {
    const voltage = voltageAcross(solution, this.nodes[0], this.nodes[1]);
    if (this.breakdownVoltage > 0 && voltage < -this.breakdownVoltage) {
      return `${this.ref} is in reverse breakdown at ${voltage.toFixed(1)} V (rated ${this.breakdownVoltage} V).`;
    }
    return null;
  }
}

/**
 * Pins: `[anode, cathode]`. Params: `colour`, `ratedCurrent` (A).
 *
 * An LED is a diode with a colour-dependent forward voltage, plus a brightness
 * readout so the schematic can actually light up. Exceeding the rated current
 * reports a warning instead of silently continuing — burning out an LED by
 * forgetting the series resistor is the single most common beginner mistake,
 * and it should be visible rather than fatal.
 */
export class Led extends Diode {
  readonly colour: string;
  private readonly ratedCurrent: number;

  constructor(source: NetlistDevice) {
    const colour = stringParam(source, 'colour', 'red');
    const profile = LED_COLOURS[colour] ?? LED_COLOURS.red;
    // Choose Is so the junction reaches its quoted forward voltage at 15 mA.
    const thermal = THERMAL_VOLTAGE * profile.emission;
    const saturationCurrent = 0.015 / Math.exp(profile.forwardVoltage / thermal);

    super(source, {
      saturationCurrent,
      emissionCoefficient: profile.emission,
      seriesResistance: 2,
      breakdownVoltage: 5,
      breakdownCurrent: 5e-3,
      forwardVoltage: profile.forwardVoltage,
    });

    this.colour = colour;
    this.ratedCurrent = Math.max(1e-6, numberParam(source, 'ratedCurrent', 0.02));
  }

  /** Normalised brightness in 0…1, following the eye's roughly log response. */
  brightness(solution: Float64Array): number {
    const current = this.currentThrough(solution);
    if (current <= 1e-6) return 0;
    const ratio = current / this.ratedCurrent;
    return Math.min(1, Math.log10(1 + 9 * Math.min(ratio, 1.5)));
  }

  checkRatings(solution: Float64Array): string | null {
    const current = this.currentThrough(solution);
    if (current > this.ratedCurrent * 2) {
      return (
        `${this.ref} is passing ${(current * 1000).toFixed(0)} mA — more than double its ` +
        `${(this.ratedCurrent * 1000).toFixed(0)} mA rating. A real LED would burn out. ` +
        'Add a series resistor to limit the current.'
      );
    }
    if (current > this.ratedCurrent * 1.2) {
      return `${this.ref} is running at ${(current * 1000).toFixed(0)} mA, above its ${(this.ratedCurrent * 1000).toFixed(0)} mA rating.`;
    }
    return null;
  }
}

/** Pins: `[anode, cathode]`. Params: `zenerVoltage` (V). */
export class ZenerDiode extends Diode {
  constructor(source: NetlistDevice) {
    super(source, {
      saturationCurrent: 1e-12,
      emissionCoefficient: 1.5,
      seriesResistance: 1,
      breakdownVoltage: Math.abs(numberParam(source, 'zenerVoltage', 5.1)),
      breakdownCurrent: Math.max(1e-6, numberParam(source, 'breakdownCurrent', 5e-3)),
      forwardVoltage: 0.7,
    });
  }

  checkRatings(): string | null {
    // Operating in breakdown is the entire purpose of a Zener, so the
    // inherited warning would be actively misleading here.
    return null;
  }
}

export interface BipolarModel {
  saturationCurrent: number;
  forwardBeta: number;
  reverseBeta: number;
  earlyVoltage: number;
  baseResistance: number;
}

const BJT_MODELS: Record<string, BipolarModel> = {
  '2N3904': {
    saturationCurrent: 6.7e-15,
    forwardBeta: 200,
    reverseBeta: 4,
    earlyVoltage: 74,
    baseResistance: 10,
  },
  '2N2222': {
    saturationCurrent: 3.06e-14,
    forwardBeta: 220,
    reverseBeta: 6,
    earlyVoltage: 75,
    baseResistance: 10,
  },
  BC547: {
    saturationCurrent: 1.8e-14,
    forwardBeta: 290,
    reverseBeta: 6,
    earlyVoltage: 62,
    baseResistance: 10,
  },
};

/**
 * Pins: `[collector, base, emitter]`.
 *
 * Ebers-Moll transport model with Early-effect output conductance. It captures
 * everything an introductory course needs — cut-off, active-region current
 * gain, saturation, and the fact that a transistor is not a perfect current
 * source — without the parameter count of Gummel-Poon.
 */
export class BipolarTransistor extends Device {
  private readonly polarity: number;
  private readonly saturationCurrent: number;
  private readonly forwardBeta: number;
  private readonly reverseBeta: number;
  private readonly earlyVoltage: number;
  private readonly criticalVoltage: number;
  private previousBaseEmitter = 0;
  private previousBaseCollector = 0;
  private lastCollectorCurrent = 0;
  private lastBaseCurrent = 0;
  private lastTransconductance = 0;
  private lastInputConductance = 0;
  private lastOutputConductance = 0;

  constructor(source: NetlistDevice, polarity: 1 | -1) {
    super(source);
    const modelName = stringParam(source, 'model', '2N3904');
    const model = BJT_MODELS[modelName] ?? BJT_MODELS['2N3904'];

    this.polarity = polarity;
    this.saturationCurrent = Math.max(
      1e-18,
      numberParam(source, 'saturationCurrent', model.saturationCurrent),
    );
    this.forwardBeta = Math.max(1, numberParam(source, 'forwardBeta', model.forwardBeta));
    this.reverseBeta = Math.max(0.01, numberParam(source, 'reverseBeta', model.reverseBeta));
    this.earlyVoltage = Math.max(1, numberParam(source, 'earlyVoltage', model.earlyVoltage));
    this.criticalVoltage = criticalVoltageFor(this.saturationCurrent, THERMAL_VOLTAGE);
  }

  get pinCount(): number {
    return 3;
  }

  get nonlinear(): boolean {
    return true;
  }

  reset(): void {
    this.previousBaseEmitter = 0;
    this.previousBaseCollector = 0;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [collector, base, emitter] = this.nodes;
    const solution = context.solution;
    const p = this.polarity;

    // Work in the NPN frame; a PNP is the same maths with every voltage and
    // current sign flipped.
    const rawBaseEmitter = p * voltageAcross(solution, base, emitter);
    const rawBaseCollector = p * voltageAcross(solution, base, collector);

    const baseEmitter = limitJunctionVoltage(
      rawBaseEmitter,
      this.previousBaseEmitter,
      THERMAL_VOLTAGE,
      this.criticalVoltage,
    );
    const baseCollector = limitJunctionVoltage(
      rawBaseCollector,
      this.previousBaseCollector,
      THERMAL_VOLTAGE,
      this.criticalVoltage,
    );
    if (baseEmitter !== rawBaseEmitter || baseCollector !== rawBaseCollector) {
      stamper.markLimited();
    }
    this.previousBaseEmitter = baseEmitter;
    this.previousBaseCollector = baseCollector;

    const forward = evaluateJunction(baseEmitter, this.saturationCurrent, THERMAL_VOLTAGE);
    const reverse = evaluateJunction(baseCollector, this.saturationCurrent, THERMAL_VOLTAGE);

    // Early effect: the forward transport current rises with collector-emitter
    // voltage, which is what gives a real transistor its finite output impedance.
    const collectorEmitter = baseEmitter - baseCollector;
    const earlyFactor = 1 + Math.max(0, collectorEmitter) / this.earlyVoltage;

    const rawTransport = forward.current - reverse.current;
    const transportCurrent = rawTransport * earlyFactor;

    const baseCurrent = forward.current / this.forwardBeta + reverse.current / this.reverseBeta;
    const collectorCurrent = transportCurrent - reverse.current / this.reverseBeta;

    // Jacobian with respect to the junction voltages (Vbe, Vbc).
    const gForward = forward.conductance;
    const gReverse = reverse.conductance;
    const earlySlope = Math.max(0, rawTransport) / this.earlyVoltage;

    const dCollectorDbe = gForward * earlyFactor + earlySlope;
    const dCollectorDbc = -gReverse * earlyFactor - gReverse / this.reverseBeta - earlySlope;
    const dBaseDbe = gForward / this.forwardBeta;
    const dBaseDbc = gReverse / this.reverseBeta;

    // Chain out to node voltages: Vbe = Vb − Ve and Vbc = Vb − Vc. Because both
    // the currents and the node voltages flip sign together for a PNP, the
    // Jacobian is identical in either frame — only the currents need `p`.
    const jacobian = [
      [-dCollectorDbc, dCollectorDbe + dCollectorDbc, -dCollectorDbe],
      [-dBaseDbc, dBaseDbe + dBaseDbc, -dBaseDbe],
      [
        dCollectorDbc + dBaseDbc,
        -(dCollectorDbe + dCollectorDbc + dBaseDbe + dBaseDbc),
        dCollectorDbe + dBaseDbe,
      ],
    ];

    const ic = p * collectorCurrent;
    const ib = p * baseCurrent;
    const ie = -(ic + ib);

    // The linearisation is expanded about the actual node voltages, which is
    // what the matrix is expressed in.
    const voltages = [
      collector < 0 ? 0 : solution[collector],
      base < 0 ? 0 : solution[base],
      emitter < 0 ? 0 : solution[emitter],
    ];

    stamper.nonlinear(this.nodes, [ic, ib, ie], jacobian, voltages);

    // Keep every junction weakly conducting so Newton always has a gradient.
    stamper.conductance(base, emitter, context.gmin);
    stamper.conductance(base, collector, context.gmin);

    this.lastCollectorCurrent = ic;
    this.lastBaseCurrent = ib;
    this.lastTransconductance = dCollectorDbe;
    this.lastInputConductance = dBaseDbe;
    this.lastOutputConductance = Math.max(earlySlope, 1e-12);
  }

  stampAc(stamper: AcStamper): void {
    const [collector, base, emitter] = this.nodes;
    // Hybrid-pi small-signal model at the operating point.
    stamper.admittance(base, emitter, Math.max(this.lastInputConductance, 1e-12), 0);
    stamper.admittance(collector, emitter, this.lastOutputConductance, 0);
    stamper.vccs(collector, emitter, base, emitter, this.polarity * this.lastTransconductance);
  }

  pinCurrent(pin: number): number {
    switch (pin) {
      case 0:
        return this.lastCollectorCurrent;
      case 1:
        return this.lastBaseCurrent;
      default:
        return -(this.lastCollectorCurrent + this.lastBaseCurrent);
    }
  }

  /** Which region the transistor is operating in — used by the explain panel. */
  operatingRegion(solution: Float64Array): 'cut-off' | 'active' | 'saturation' | 'reverse' {
    const p = this.polarity;
    const baseEmitter = p * voltageAcross(solution, this.nodes[1], this.nodes[2]);
    const baseCollector = p * voltageAcross(solution, this.nodes[1], this.nodes[0]);
    const beOn = baseEmitter > 0.5;
    const bcOn = baseCollector > 0.5;
    if (!beOn && !bcOn) return 'cut-off';
    if (beOn && !bcOn) return 'active';
    if (beOn && bcOn) return 'saturation';
    return 'reverse';
  }

  /** Small-signal current gain at the operating point. */
  currentGain(): number {
    if (Math.abs(this.lastBaseCurrent) < 1e-15) return 0;
    return this.lastCollectorCurrent / this.lastBaseCurrent;
  }
}

export interface MosfetModel {
  thresholdVoltage: number;
  /** Transconductance parameter kp·W/L, in A/V². */
  transconductance: number;
  channelLengthModulation: number;
}

const MOSFET_MODELS: Record<string, MosfetModel> = {
  '2N7000': { thresholdVoltage: 2.0, transconductance: 0.25, channelLengthModulation: 0.01 },
  IRF540: { thresholdVoltage: 3.5, transconductance: 4.0, channelLengthModulation: 0.005 },
  BS250: { thresholdVoltage: 2.5, transconductance: 0.15, channelLengthModulation: 0.02 },
};

/**
 * Pins: `[drain, gate, source]`.
 *
 * Level-1 (Shichman-Hodges) MOSFET: square-law saturation, triode region, and
 * channel-length modulation. The gate draws no current, which is exactly the
 * property that makes MOSFETs worth teaching next to BJTs.
 */
export class Mosfet extends Device {
  private readonly polarity: number;
  private readonly thresholdVoltage: number;
  private readonly transconductanceParameter: number;
  private readonly channelLengthModulation: number;
  private lastDrainCurrent = 0;
  private lastTransconductance = 0;
  private lastOutputConductance = 0;

  constructor(source: NetlistDevice, polarity: 1 | -1) {
    super(source);
    const modelName = stringParam(source, 'model', polarity > 0 ? '2N7000' : 'BS250');
    const model = MOSFET_MODELS[modelName] ?? MOSFET_MODELS['2N7000'];

    this.polarity = polarity;
    this.thresholdVoltage = numberParam(source, 'thresholdVoltage', model.thresholdVoltage);
    this.transconductanceParameter = Math.max(
      1e-9,
      numberParam(source, 'transconductance', model.transconductance),
    );
    this.channelLengthModulation = Math.max(
      0,
      numberParam(source, 'channelLengthModulation', model.channelLengthModulation),
    );
  }

  get pinCount(): number {
    return 3;
  }

  get nonlinear(): boolean {
    return true;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const [drain, gate, source] = this.nodes;
    const solution = context.solution;
    const p = this.polarity;

    // Work in the NMOS frame; a PMOS is the same square law with every voltage
    // and current negated.
    const gateSource = p * voltageAcross(solution, gate, source);
    const drainSource = p * voltageAcross(solution, drain, source);

    // A MOSFET channel is symmetric. When the drain sits below the source the
    // terminals swap roles, so solve the swapped device and mirror the result
    // rather than extrapolating the square law into a region it does not model.
    const reversed = drainSource < 0;
    const effectiveGateSource = reversed ? gateSource - drainSource : gateSource;
    const effectiveDrainSource = reversed ? -drainSource : drainSource;

    const overdrive = effectiveGateSource - this.thresholdVoltage;
    const kp = this.transconductanceParameter;
    const lambda = this.channelLengthModulation;
    const modulation = 1 + lambda * effectiveDrainSource;

    let current = 0;
    // Leakage keeps the drain node connected when the channel is off.
    let transconductance = 0;
    let outputConductance = 1e-12;

    if (overdrive > 0) {
      if (effectiveDrainSource >= overdrive) {
        // Saturation: current set by the gate, nearly independent of the drain.
        current = 0.5 * kp * overdrive * overdrive * modulation;
        transconductance = kp * overdrive * modulation;
        outputConductance += 0.5 * kp * overdrive * overdrive * lambda;
      } else {
        // Triode: the channel behaves like a voltage-controlled resistor.
        const channel = overdrive * effectiveDrainSource - 0.5 * effectiveDrainSource ** 2;
        current = kp * channel * modulation;
        transconductance = kp * effectiveDrainSource * modulation;
        outputConductance +=
          kp * (overdrive - effectiveDrainSource) * modulation + kp * channel * lambda;
      }
    }

    // Undo the terminal swap: the channel current flows the other way, and the
    // transconductance now refers to the swapped source node.
    const channelCurrent = reversed ? -current : current;
    this.lastDrainCurrent = p * channelCurrent;
    this.lastTransconductance = transconductance;
    this.lastOutputConductance = outputConductance;

    // Derivatives with respect to node voltages. Vgs = Vg − Vs, Vds = Vd − Vs,
    // and the polarity flip cancels between currents and voltages.
    const dDrainDgate = reversed ? -transconductance : transconductance;
    const dDrainDdrain = reversed ? outputConductance + transconductance : outputConductance;
    const dDrainDsource = -(dDrainDgate + dDrainDdrain);

    const jacobian = [
      [dDrainDdrain, dDrainDgate, dDrainDsource],
      [0, 0, 0],
      [-dDrainDdrain, -dDrainDgate, -dDrainDsource],
    ];

    const voltages = [
      drain < 0 ? 0 : solution[drain],
      gate < 0 ? 0 : solution[gate],
      source < 0 ? 0 : solution[source],
    ];

    const drainCurrent = p * channelCurrent;
    stamper.nonlinear(this.nodes, [drainCurrent, 0, -drainCurrent], jacobian, voltages);

    stamper.conductance(gate, source, context.gmin);
    stamper.conductance(drain, source, context.gmin);
  }

  stampAc(stamper: AcStamper): void {
    const [drain, gate, source] = this.nodes;
    stamper.admittance(drain, source, this.lastOutputConductance, 0);
    stamper.vccs(drain, source, gate, source, this.polarity * this.lastTransconductance);
  }

  pinCurrent(pin: number): number {
    if (pin === 0) return this.lastDrainCurrent;
    if (pin === 1) return 0;
    return -this.lastDrainCurrent;
  }

  operatingRegion(solution: Float64Array): 'cut-off' | 'saturation' | 'triode' {
    const p = this.polarity;
    const gateSource = p * voltageAcross(solution, this.nodes[1], this.nodes[2]);
    const drainSource = p * voltageAcross(solution, this.nodes[0], this.nodes[2]);
    const overdrive = gateSource - this.thresholdVoltage;
    if (overdrive <= 0) return 'cut-off';
    return drainSource >= overdrive ? 'saturation' : 'triode';
  }
}
