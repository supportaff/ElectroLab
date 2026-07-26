/**
 * The engine-facing circuit description.
 *
 * A `Netlist` is deliberately decoupled from the schematic: it knows nothing
 * about pixels, symbols or rotation. The editor compiles its graph of symbols
 * and wires down to nets and devices, and the same netlist can equally be
 * produced by importing a SPICE deck or by a lesson defining a circuit in code.
 */

export type DeviceKind =
  // Passive
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'potentiometer'
  | 'transformer'
  // Sources
  | 'vdc'
  | 'vac'
  | 'vpulse'
  | 'vpwl'
  | 'idc'
  | 'iac'
  | 'battery'
  // Controlled sources
  | 'vcvs'
  | 'vccs'
  | 'ccvs'
  | 'cccs'
  // Semiconductors
  | 'diode'
  | 'led'
  | 'zener'
  | 'npn'
  | 'pnp'
  | 'nmos'
  | 'pmos'
  | 'opamp'
  // Switching & protection
  | 'switch'
  | 'spdt'
  | 'pushbutton'
  | 'relay'
  | 'fuse'
  // Output & indication
  | 'lamp'
  | 'buzzer'
  | 'motor'
  | 'sevenSegment'
  // Digital
  | 'logicAnd'
  | 'logicOr'
  | 'logicNot'
  | 'logicNand'
  | 'logicNor'
  | 'logicXor'
  | 'logicXnor'
  | 'dFlipFlop'
  | 'clock'
  | 'logicInput'
  | 'logicOutput'
  // Instrumentation & connectivity
  | 'ammeter'
  | 'voltmeter'
  | 'ground'
  | 'netLabel';

export type ParamValue = number | string | boolean;

export interface NetlistDevice {
  /** Stable identity, shared with the schematic symbol it came from. */
  id: string;
  kind: DeviceKind;
  /** Human-facing reference designator, e.g. `R1`. */
  ref: string;
  /** Net name attached to each pin, in the device's declared pin order. */
  nets: string[];
  params: Record<string, ParamValue>;
}

export interface Netlist {
  devices: NetlistDevice[];
  /** Nets forced to 0 V. A netlist with no ground cannot be solved. */
  groundNets: string[];
  /** Optional title carried through to exported SPICE decks. */
  title?: string;
}

export function createNetlist(devices: NetlistDevice[], groundNets: string[] = []): Netlist {
  return { devices, groundNets };
}

/** Reads a numeric parameter, falling back when absent or unparseable. */
export function numberParam(device: NetlistDevice, name: string, fallback: number): number {
  const value = device.params[name];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function booleanParam(device: NetlistDevice, name: string, fallback: boolean): boolean {
  const value = device.params[name];
  return typeof value === 'boolean' ? value : fallback;
}

export function stringParam(device: NetlistDevice, name: string, fallback: string): string {
  const value = device.params[name];
  return typeof value === 'string' ? value : fallback;
}
