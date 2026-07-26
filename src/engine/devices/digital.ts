import { booleanParam, numberParam, type DeviceKind, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type SolveContext, type Stamper } from '../mna/stamper';
import { Device } from './base';
import { evaluateWaveform, readWaveform, type WaveformSpec } from './sources';

/** Input leakage resistance. An unconnected logic input reads low. */
const INPUT_RESISTANCE = 1e7;
/** Output drive resistance, roughly that of a 74HC-family output stage. */
const OUTPUT_RESISTANCE = 50;

/**
 * ElectroLab's digital parts are analogue underneath: inputs are compared
 * against real thresholds and outputs drive real voltages through a real
 * source resistance.
 *
 * That choice costs a little speed but buys the thing a pure logic simulator
 * can never show — that a gate output loaded too heavily sags below the
 * threshold of the gate it feeds, and that mixing logic with analogue parts
 * has consequences.
 */
export interface LogicLevels {
  supply: number;
  /** Input voltage above which a low input is considered to have gone high. */
  highThreshold: number;
  /** Input voltage below which a high input is considered to have gone low. */
  lowThreshold: number;
}

function readLogicLevels(source: NetlistDevice): LogicLevels {
  const supply = Math.max(0.5, numberParam(source, 'supplyVoltage', 5));
  return {
    supply,
    // Schmitt-style hysteresis stops a slowly rising edge from making the
    // output chatter, which would otherwise stall the event-settling loop.
    highThreshold: supply * 0.6,
    lowThreshold: supply * 0.4,
  };
}

function levelFrom(voltage: number, currentlyHigh: boolean, levels: LogicLevels): boolean {
  if (currentlyHigh) return voltage > levels.lowThreshold;
  return voltage > levels.highThreshold;
}

export type GateKind = Extract<
  DeviceKind,
  'logicAnd' | 'logicOr' | 'logicNot' | 'logicNand' | 'logicNor' | 'logicXor' | 'logicXnor'
>;

function applyGate(kind: GateKind, inputs: boolean[]): boolean {
  switch (kind) {
    case 'logicAnd':
      return inputs.every(Boolean);
    case 'logicNand':
      return !inputs.every(Boolean);
    case 'logicOr':
      return inputs.some(Boolean);
    case 'logicNor':
      return !inputs.some(Boolean);
    case 'logicXor':
      return inputs.filter(Boolean).length % 2 === 1;
    case 'logicXnor':
      return inputs.filter(Boolean).length % 2 === 0;
    case 'logicNot':
      return !inputs[0];
  }
}

/** Pins: `[in₀ … inₙ₋₁, out]`. Params: `inputs` (count), `supplyVoltage` (V). */
export class LogicGate extends Device {
  private readonly gateKind: GateKind;
  private readonly inputCount: number;
  private readonly levels: LogicLevels;
  private readonly outputResistance: number;
  private inputStates: boolean[];
  private outputHigh = false;

  constructor(source: NetlistDevice) {
    super(source);
    this.gateKind = source.kind as GateKind;
    const requested = Math.round(numberParam(source, 'inputs', 2));
    this.inputCount = this.gateKind === 'logicNot' ? 1 : Math.min(8, Math.max(2, requested));
    this.levels = readLogicLevels(source);
    this.outputResistance = Math.max(1, numberParam(source, 'outputResistance', OUTPUT_RESISTANCE));
    this.inputStates = new Array(this.inputCount).fill(false);
    this.outputHigh = applyGate(this.gateKind, this.inputStates);
  }

  get pinCount(): number {
    return this.inputCount + 1;
  }

  get branchCount(): number {
    return 1;
  }

  get eventDriven(): boolean {
    return true;
  }

  reset(): void {
    this.inputStates = new Array(this.inputCount).fill(false);
    this.outputHigh = applyGate(this.gateKind, this.inputStates);
  }

  stamp(stamper: Stamper): void {
    for (let i = 0; i < this.inputCount; i++) {
      stamper.conductance(this.nodes[i], -1, 1 / INPUT_RESISTANCE);
    }
    const output = this.nodes[this.inputCount];
    stamper.voltageSource(this.branches[0], output, -1, this.outputHigh ? this.levels.supply : 0);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance);
  }

  stampAc(stamper: AcStamper): void {
    // A gate holding a static level is, to a small signal, just its output
    // resistance to ground.
    for (let i = 0; i < this.inputCount; i++) {
      stamper.admittance(this.nodes[i], -1, 1 / INPUT_RESISTANCE, 0);
    }
    const output = this.nodes[this.inputCount];
    stamper.voltageSource(this.branches[0], output, -1, 0, 0);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance, 0);
  }

  updateState(solution: Float64Array): boolean {
    let changed = false;
    for (let i = 0; i < this.inputCount; i++) {
      const node = this.nodes[i];
      const voltage = node < 0 ? 0 : solution[node];
      const level = levelFrom(voltage, this.inputStates[i], this.levels);
      if (level !== this.inputStates[i]) {
        this.inputStates[i] = level;
        changed = true;
      }
    }

    const output = applyGate(this.gateKind, this.inputStates);
    if (output !== this.outputHigh) {
      this.outputHigh = output;
      changed = true;
    }
    return changed;
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    if (pin === this.inputCount) return solution[this.branches[0]];
    const node = this.nodes[pin];
    const voltage = node < 0 ? 0 : solution[node];
    return voltage / INPUT_RESISTANCE;
  }

  /** Present logic state, for the truth-table view and probe overlays. */
  logicState(): { inputs: boolean[]; output: boolean } {
    return { inputs: [...this.inputStates], output: this.outputHigh };
  }
}

/**
 * Pins: `[d, clock, q, qbar]`.
 *
 * A positive-edge-triggered D flip-flop. The stored value updates in `commit`,
 * once per accepted timestep, which is what gives it the one-step propagation
 * delay a real flip-flop has — and prevents a shift register built from
 * several of them from collapsing into a single combinational path.
 */
export class DFlipFlop extends Device {
  private readonly levels: LogicLevels;
  private readonly outputResistance: number;
  private stored = false;
  private dataHigh = false;
  private clockHigh = false;
  private previousClockHigh = false;

  constructor(source: NetlistDevice) {
    super(source);
    this.levels = readLogicLevels(source);
    this.outputResistance = Math.max(1, numberParam(source, 'outputResistance', OUTPUT_RESISTANCE));
    this.stored = booleanParam(source, 'initialState', false);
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

  get eventDriven(): boolean {
    return true;
  }

  reset(): void {
    this.stored = false;
    this.dataHigh = false;
    this.clockHigh = false;
    this.previousClockHigh = false;
  }

  stamp(stamper: Stamper): void {
    const [data, clock, q, qbar] = this.nodes;
    stamper.conductance(data, -1, 1 / INPUT_RESISTANCE);
    stamper.conductance(clock, -1, 1 / INPUT_RESISTANCE);

    stamper.voltageSource(this.branches[0], q, -1, this.stored ? this.levels.supply : 0);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance);
    stamper.voltageSource(this.branches[1], qbar, -1, this.stored ? 0 : this.levels.supply);
    stamper.addMatrix(this.branches[1], this.branches[1], -this.outputResistance);
  }

  stampAc(stamper: AcStamper): void {
    const [data, clock, q, qbar] = this.nodes;
    stamper.admittance(data, -1, 1 / INPUT_RESISTANCE, 0);
    stamper.admittance(clock, -1, 1 / INPUT_RESISTANCE, 0);
    stamper.voltageSource(this.branches[0], q, -1, 0, 0);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance, 0);
    stamper.voltageSource(this.branches[1], qbar, -1, 0, 0);
    stamper.addMatrix(this.branches[1], this.branches[1], -this.outputResistance, 0);
  }

  updateState(solution: Float64Array): boolean {
    const dataVoltage = this.nodes[0] < 0 ? 0 : solution[this.nodes[0]];
    const clockVoltage = this.nodes[1] < 0 ? 0 : solution[this.nodes[1]];
    this.dataHigh = levelFrom(dataVoltage, this.dataHigh, this.levels);
    this.clockHigh = levelFrom(clockVoltage, this.clockHigh, this.levels);
    // Sampling happens at commit time, so no re-iteration is needed here.
    return false;
  }

  commit(): void {
    if (this.clockHigh && !this.previousClockHigh) this.stored = this.dataHigh;
    this.previousClockHigh = this.clockHigh;
  }

  pinCurrent(pin: number, solution: Float64Array): number {
    if (pin === 2) return solution[this.branches[0]];
    if (pin === 3) return solution[this.branches[1]];
    const node = this.nodes[pin];
    const voltage = node < 0 ? 0 : solution[node];
    return voltage / INPUT_RESISTANCE;
  }

  outputState(): boolean {
    return this.stored;
  }
}

/**
 * Pins: `[out]`. A ground-referenced logic source.
 *
 * Single-pin digital sources match how students draw digital schematics —
 * nobody wires a return path back to every gate — and keep beginner circuits
 * from failing the ground check for the wrong reason.
 */
export class LogicInput extends Device {
  private readonly levels: LogicLevels;
  private readonly outputResistance: number;
  private value: boolean;

  constructor(source: NetlistDevice) {
    super(source);
    this.levels = readLogicLevels(source);
    this.outputResistance = Math.max(0.01, numberParam(source, 'outputResistance', 1));
    this.value = booleanParam(source, 'value', false);
  }

  get pinCount(): number {
    return 1;
  }

  get branchCount(): number {
    return 1;
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const level = (this.value ? this.levels.supply : 0) * context.sourceScale;
    stamper.voltageSource(this.branches[0], this.nodes[0], -1, level);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance);
  }

  stampAc(stamper: AcStamper): void {
    stamper.voltageSource(this.branches[0], this.nodes[0], -1, 0, 0);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance, 0);
  }

  pinCurrent(_pin: number, solution: Float64Array): number {
    return solution[this.branches[0]];
  }

  get isHigh(): boolean {
    return this.value;
  }
}

/** Pins: `[in]`. A high-impedance logic probe that only reads. */
export class LogicOutput extends Device {
  private readonly levels: LogicLevels;
  private high = false;

  constructor(source: NetlistDevice) {
    super(source);
    this.levels = readLogicLevels(source);
  }

  get pinCount(): number {
    return 1;
  }

  get eventDriven(): boolean {
    return true;
  }

  stamp(stamper: Stamper): void {
    stamper.conductance(this.nodes[0], -1, 1 / INPUT_RESISTANCE);
  }

  stampAc(stamper: AcStamper): void {
    stamper.admittance(this.nodes[0], -1, 1 / INPUT_RESISTANCE, 0);
  }

  updateState(solution: Float64Array): boolean {
    const voltage = this.nodes[0] < 0 ? 0 : solution[this.nodes[0]];
    const level = levelFrom(voltage, this.high, this.levels);
    if (level === this.high) return false;
    this.high = level;
    // Reading does not change the circuit, so never ask for another iteration.
    return false;
  }

  pinCurrent(_pin: number, solution: Float64Array): number {
    const voltage = this.nodes[0] < 0 ? 0 : solution[this.nodes[0]];
    return voltage / INPUT_RESISTANCE;
  }

  get isHigh(): boolean {
    return this.high;
  }
}

/** Pins: `[out]`. A ground-referenced square-wave clock. */
export class ClockSource extends Device {
  private readonly waveform: WaveformSpec;
  private readonly outputResistance: number;

  constructor(source: NetlistDevice) {
    super(source);
    const levels = readLogicLevels(source);
    this.waveform = {
      ...readWaveform(source, 'pulse'),
      shape: 'pulse',
      amplitude: levels.supply,
      offset: 0,
    };
    this.outputResistance = Math.max(0.01, numberParam(source, 'outputResistance', 1));
  }

  get pinCount(): number {
    return 1;
  }

  get branchCount(): number {
    return 1;
  }

  get dynamic(): boolean {
    return true;
  }

  valueAt(time: number): number {
    return evaluateWaveform(this.waveform, time);
  }

  stamp(stamper: Stamper, context: SolveContext): void {
    const time = context.dcOperatingPoint ? 0 : context.time;
    stamper.voltageSource(
      this.branches[0],
      this.nodes[0],
      -1,
      this.valueAt(time) * context.sourceScale,
    );
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance);
  }

  stampAc(stamper: AcStamper): void {
    stamper.voltageSource(this.branches[0], this.nodes[0], -1, 0, 0);
    stamper.addMatrix(this.branches[0], this.branches[0], -this.outputResistance, 0);
  }

  pinCurrent(_pin: number, solution: Float64Array): number {
    return solution[this.branches[0]];
  }

  get frequency(): number {
    return this.waveform.frequency;
  }
}

/** Convenience for probes: reads a node as a logic level. */
export function logicLevelAt(solution: Float64Array, node: number, supplyVoltage = 5): boolean {
  const voltage = node < 0 ? 0 : solution[node];
  return voltage > supplyVoltage / 2;
}

export { voltageAcross };
