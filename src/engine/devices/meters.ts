import { numberParam, type NetlistDevice } from '../model/netlist';
import type { AcStamper } from '../mna/acStamper';
import { voltageAcross, type Stamper } from '../mna/stamper';
import { TwoTerminalDevice } from './base';

/**
 * Pins: `[in, out]`. An ammeter is an ideal zero-volt source, so it reads the
 * branch current without disturbing the circuit.
 *
 * Wiring one in parallel with a source is the classic beginner's short
 * circuit; the rule checker looks for exactly that and explains it.
 */
export class Ammeter extends TwoTerminalDevice {
  private readonly burdenResistance: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.burdenResistance = Math.max(0, numberParam(source, 'burdenResistance', 0));
  }

  get branchCount(): number {
    return 1;
  }

  stamp(stamper: Stamper): void {
    stamper.voltageSource(this.branches[0], this.nodes[0], this.nodes[1], 0);
    if (this.burdenResistance > 0) {
      stamper.addMatrix(this.branches[0], this.branches[0], -this.burdenResistance);
    }
  }

  stampAc(stamper: AcStamper): void {
    stamper.voltageSource(this.branches[0], this.nodes[0], this.nodes[1], 0, 0);
    if (this.burdenResistance > 0) {
      stamper.addMatrix(this.branches[0], this.branches[0], -this.burdenResistance, 0);
    }
  }

  currentThrough(solution: Float64Array): number {
    return solution[this.branches[0]];
  }
}

/**
 * Pins: `[+, -]`. A voltmeter is a large resistance — 10 MΩ by default, like a
 * real digital multimeter — rather than a true open circuit, so that connecting
 * one always leaves the node defined.
 */
export class Voltmeter extends TwoTerminalDevice {
  private readonly inputResistance: number;

  constructor(source: NetlistDevice) {
    super(source);
    this.inputResistance = Math.max(1, numberParam(source, 'inputResistance', 1e7));
  }

  private get conductance(): number {
    return 1 / this.inputResistance;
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

  reading(solution: Float64Array): number {
    return voltageAcross(solution, this.nodes[0], this.nodes[1]);
  }
}
