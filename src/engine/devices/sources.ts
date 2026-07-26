import { numberParam, stringParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device, TwoTerminalDevice } from './base';

export type WaveformShape = 'sine' | 'square' | 'triangle' | 'sawtooth' | 'pulse' | 'dc' | 'noise';

export interface WaveformSpec {
  shape: WaveformShape;
  /** Peak amplitude about the offset, in volts or amps. */
  amplitude: number;
  offset: number;
  frequency: number;
  /** Phase in degrees. */
  phase: number;
  /** Fraction of the period spent high, for square and pulse shapes. */
  dutyCycle: number;
  /** Rise and fall time for pulse shapes, in seconds. */
  riseTime: number;
  /** Seconds before the waveform starts; the source sits at `offset` until then. */
  delay: number;
  /** Exponential decay constant in 1/s. 0 disables damping. */
  damping: number;
}

export function readWaveform(source: NetlistDevice, defaultShape: WaveformShape): WaveformSpec {
  return {
    shape: (stringParam(source, 'shape', defaultShape) as WaveformShape) ?? defaultShape,
    amplitude: numberParam(source, 'amplitude', 5),
    offset: numberParam(source, 'offset', 0),
    frequency: Math.max(0, numberParam(source, 'frequency', 1000)),
    phase: numberParam(source, 'phase', 0),
    dutyCycle: Math.min(Math.max(numberParam(source, 'dutyCycle', 0.5), 0.001), 0.999),
    riseTime: Math.max(0, numberParam(source, 'riseTime', 0)),
    delay: Math.max(0, numberParam(source, 'delay', 0)),
    damping: numberParam(source, 'damping', 0),
  };
}

/**
 * Evaluates a waveform at time `t`.
 *
 * Square and pulse edges are given a finite rise time (defaulting to 0.1% of
 * the period) rather than being truly vertical. Perfectly instantaneous edges
 * make the trapezoidal integrator ring, which students would reasonably read
 * as a bug in their circuit rather than in the numerics.
 */
export function evaluateWaveform(spec: WaveformSpec, time: number): number {
  if (spec.shape === 'dc') return spec.offset + spec.amplitude;

  const elapsed = time - spec.delay;
  if (elapsed < 0) return spec.offset;

  const period = spec.frequency > 0 ? 1 / spec.frequency : Infinity;
  if (!Number.isFinite(period)) return spec.offset + spec.amplitude;

  const phaseShift = (spec.phase / 360) * period;
  let position = ((elapsed + phaseShift) % period) / period;
  if (position < 0) position += 1;

  let value: number;
  switch (spec.shape) {
    case 'sine':
      value = Math.sin(2 * Math.PI * position);
      break;
    case 'triangle':
      value = position < 0.5 ? 4 * position - 1 : 3 - 4 * position;
      break;
    case 'sawtooth':
      value = 2 * position - 1;
      break;
    case 'square':
    case 'pulse': {
      const edge = spec.riseTime > 0 ? spec.riseTime / period : 0.001;
      const high = spec.dutyCycle;
      if (position < edge) value = -1 + (2 * position) / edge;
      else if (position < high) value = 1;
      else if (position < high + edge) value = 1 - (2 * (position - high)) / edge;
      else value = -1;
      // A pulse swings between offset and offset+amplitude; a square is bipolar.
      if (spec.shape === 'pulse') value = (value + 1) / 2;
      break;
    }
    case 'noise':
      value = Math.random() * 2 - 1;
      break;
    default:
      value = 0;
  }

  const envelope = spec.damping > 0 ? Math.exp(-spec.damping * elapsed) : 1;
  return spec.offset + spec.amplitude * value * envelope;
}

/**
 * Pins: `[positive, negative]`.
 *
 * Covers every independent voltage source in the library: a battery is a DC
 * shape, a signal generator a sine, a clock a pulse. `seriesResistance` models
 * internal resistance, which is what makes a battery sag under load — worth
 * seeing rather than idealising away.
 */
export class VoltageSource extends TwoTerminalDevice {
  readonly waveform: WaveformSpec;
  private readonly seriesResistance: number;
  /** Small-signal magnitude used by AC sweeps. */
  private readonly acMagnitude: number;
  private readonly acPhase: number;

  constructor(source: NetlistDevice, defaultShape: WaveformShape) {
    super(source);
    this.waveform = readWaveform(source, defaultShape);
    this.seriesResistance = Math.max(0, numberParam(source, 'seriesResistance', 0));
    this.acMagnitude = numberParam(source, 'acMagnitude', defaultShape === 'dc' ? 0 : 1);
    this.acPhase = numberParam(source, 'acPhase', 0);
  }

  get branchCount(): number {
    return 1;
  }

  get dynamic(): boolean {
    return this.waveform.shape !== 'dc';
  }

  valueAt(time: number): number {
    return evaluateWaveform(this.waveform, time);
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    // During the DC operating point a time-varying source sits at t = 0 so the
    // circuit settles at a defined starting state.
    const time = context.dcOperatingPoint ? 0 : context.time;
    const value = this.valueAt(time) * context.sourceScale;
    stamper.voltageSource(this.branches[0], this.nodes[0], this.nodes[1], value);
    if (this.seriesResistance > 0) {
      stamper.addMatrix(this.branches[0], this.branches[0], -this.seriesResistance);
    }
  }

  stampAc(stamper: AcStamper): void {
    const radians = (this.acPhase * Math.PI) / 180;
    stamper.voltageSource(
      this.branches[0],
      this.nodes[0],
      this.nodes[1],
      this.acMagnitude * Math.cos(radians),
      this.acMagnitude * Math.sin(radians),
    );
    if (this.seriesResistance > 0) {
      stamper.addMatrix(this.branches[0], this.branches[0], -this.seriesResistance, 0);
    }
  }

  currentThrough(solution: Float64Array): number {
    return solution[this.branches[0]];
  }
}

/** Pins: `[from, to]`. Pushes current out of pin 0 and into pin 1. */
export class CurrentSource extends TwoTerminalDevice {
  readonly waveform: WaveformSpec;
  private readonly acMagnitude: number;
  private readonly acPhase: number;
  private lastValue = 0;

  constructor(source: NetlistDevice, defaultShape: WaveformShape) {
    super(source);
    this.waveform = readWaveform(source, defaultShape);
    this.acMagnitude = numberParam(source, 'acMagnitude', defaultShape === 'dc' ? 0 : 1);
    this.acPhase = numberParam(source, 'acPhase', 0);
  }

  get dynamic(): boolean {
    return this.waveform.shape !== 'dc';
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const time = context.dcOperatingPoint ? 0 : context.time;
    this.lastValue = evaluateWaveform(this.waveform, time) * context.sourceScale;
    stamper.currentSource(this.nodes[0], this.nodes[1], this.lastValue);
  }

  stampAc(stamper: AcStamper): void {
    const radians = (this.acPhase * Math.PI) / 180;
    stamper.currentSource(
      this.nodes[0],
      this.nodes[1],
      this.acMagnitude * Math.cos(radians),
      this.acMagnitude * Math.sin(radians),
    );
  }

  currentThrough(): number {
    return this.lastValue;
  }
}

/** Pins: `[out+, out-, control+, control-]`. Params: `gain` (V/V). */
export class Vcvs extends Device {
  private readonly gain: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.gain = numberParam(source, 'gain', 1);
  }

  get pinCount(): number {
    return 4;
  }

  get branchCount(): number {
    return 1;
  }

  stamp(stamper: Stamper): void {
    const [outPos, outNeg, controlPos, controlNeg] = this.nodes;
    stamper.vcvs(this.branches[0], outPos, outNeg, controlPos, controlNeg, this.gain);
  }

  stampAc(stamper: AcStamper): void {
    const [outPos, outNeg, controlPos, controlNeg] = this.nodes;
    stamper.vcvs(this.branches[0], outPos, outNeg, controlPos, controlNeg, this.gain);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const current = solution[this.branches[0]];
    if (pin === 0) return current;
    if (pin === 1) return -current;
    return 0; // Control terminals draw no current.
  }
}

/** Pins: `[out+, out-, control+, control-]`. Params: `transconductance` (A/V). */
export class Vccs extends Device {
  private readonly transconductance: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.transconductance = numberParam(source, 'transconductance', 1e-3);
  }

  get pinCount(): number {
    return 4;
  }

  stamp(stamper: Stamper): void {
    const [outPos, outNeg, controlPos, controlNeg] = this.nodes;
    stamper.vccs(outPos, outNeg, controlPos, controlNeg, this.transconductance);
  }

  stampAc(stamper: AcStamper): void {
    const [outPos, outNeg, controlPos, controlNeg] = this.nodes;
    stamper.vccs(outPos, outNeg, controlPos, controlNeg, this.transconductance);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const control = voltageAcross(solution, this.nodes[2], this.nodes[3]);
    const current = this.transconductance * control;
    if (pin === 0) return current;
    if (pin === 1) return -current;
    return 0;
  }
}

/**
 * Pins: `[out+, out-, sense+, sense-]`. Params: `transresistance` (V/A).
 *
 * The controlling current is sensed by an internal zero-volt source, which is
 * why this device claims two branch unknowns.
 */
export class Ccvs extends Device {
  private readonly transresistance: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.transresistance = numberParam(source, 'transresistance', 1);
  }

  get pinCount(): number {
    return 4;
  }

  get branchCount(): number {
    return 2;
  }

  stamp(stamper: Stamper): void {
    const [outPos, outNeg, sensePos, senseNeg] = this.nodes;
    const [outputBranch, senseBranch] = this.branches;
    stamper.voltageSource(senseBranch, sensePos, senseNeg, 0);
    stamper.ccvs(outputBranch, outPos, outNeg, senseBranch, this.transresistance);
  }

  stampAc(stamper: AcStamper): void {
    const [outPos, outNeg, sensePos, senseNeg] = this.nodes;
    const [outputBranch, senseBranch] = this.branches;
    stamper.voltageSource(senseBranch, sensePos, senseNeg, 0, 0);
    stamper.ccvs(outputBranch, outPos, outNeg, senseBranch, this.transresistance);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const output = solution[this.branches[0]];
    const sense = solution[this.branches[1]];
    switch (pin) {
      case 0:
        return output;
      case 1:
        return -output;
      case 2:
        return sense;
      default:
        return -sense;
    }
  }
}

/** Pins: `[out+, out-, sense+, sense-]`. Params: `gain` (A/A). */
export class Cccs extends Device {
  private readonly gain: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.gain = numberParam(source, 'gain', 1);
  }

  get pinCount(): number {
    return 4;
  }

  get branchCount(): number {
    return 1;
  }

  stamp(stamper: Stamper): void {
    const [outPos, outNeg, sensePos, senseNeg] = this.nodes;
    const senseBranch = this.branches[0];
    stamper.voltageSource(senseBranch, sensePos, senseNeg, 0);
    stamper.cccs(outPos, outNeg, senseBranch, this.gain);
  }

  stampAc(stamper: AcStamper): void {
    const [outPos, outNeg, sensePos, senseNeg] = this.nodes;
    const senseBranch = this.branches[0];
    stamper.voltageSource(senseBranch, sensePos, senseNeg, 0, 0);
    stamper.cccs(outPos, outNeg, senseBranch, this.gain);
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    const sense = solution[this.branches[0]];
    switch (pin) {
      case 0:
        return this.gain * sense;
      case 1:
        return -this.gain * sense;
      case 2:
        return sense;
      default:
        return -sense;
    }
  }
}
