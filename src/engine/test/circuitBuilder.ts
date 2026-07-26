import type { DeviceKind, Netlist, NetlistDevice, ParamValue } from '../model/netlist';

/**
 * A tiny builder so tests read like circuits rather than like JSON.
 *
 *   const netlist = circuit()
 *     .vdc('V1', 'in', 'gnd', 9)
 *     .resistor('R1', 'in', 'out', 1000)
 *     .resistor('R2', 'out', 'gnd', 2000)
 *     .ground('gnd')
 *     .build();
 */
export class CircuitBuilder {
  private readonly devices: NetlistDevice[] = [];
  private readonly grounds = new Set<string>();
  private counter = 0;

  add(
    kind: DeviceKind,
    ref: string,
    nets: string[],
    params: Record<string, ParamValue> = {},
  ): this {
    this.counter += 1;
    this.devices.push({ id: `${ref}#${this.counter}`, kind, ref, nets, params });
    return this;
  }

  resistor(ref: string, a: string, b: string, resistance: number): this {
    return this.add('resistor', ref, [a, b], { resistance });
  }

  capacitor(ref: string, a: string, b: string, capacitance: number, initialVoltage = 0): this {
    return this.add('capacitor', ref, [a, b], { capacitance, initialVoltage });
  }

  inductor(ref: string, a: string, b: string, inductance: number, initialCurrent = 0): this {
    return this.add('inductor', ref, [a, b], { inductance, initialCurrent });
  }

  vdc(ref: string, positive: string, negative: string, volts: number): this {
    return this.add('vdc', ref, [positive, negative], { shape: 'dc', amplitude: volts, offset: 0 });
  }

  vsine(
    ref: string,
    positive: string,
    negative: string,
    amplitude: number,
    frequency: number,
    extra: Record<string, ParamValue> = {},
  ): this {
    return this.add('vac', ref, [positive, negative], {
      shape: 'sine',
      amplitude,
      frequency,
      acMagnitude: amplitude,
      ...extra,
    });
  }

  idc(ref: string, from: string, to: string, amps: number): this {
    return this.add('idc', ref, [from, to], { shape: 'dc', amplitude: amps, offset: 0 });
  }

  diode(
    ref: string,
    anode: string,
    cathode: string,
    params: Record<string, ParamValue> = {},
  ): this {
    return this.add('diode', ref, [anode, cathode], params);
  }

  ground(net: string): this {
    this.grounds.add(net);
    return this;
  }

  build(): Netlist {
    return { devices: this.devices, groundNets: [...this.grounds] };
  }
}

export function circuit(): CircuitBuilder {
  return new CircuitBuilder();
}
