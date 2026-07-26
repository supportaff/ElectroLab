import type { DeviceKind, NetlistDevice } from '../model/netlist';
import type { Device } from './base';
import { ClockSource, DFlipFlop, LogicGate, LogicInput, LogicOutput } from './digital';
import { Ammeter, Voltmeter } from './meters';
import { OperationalAmplifier } from './opamp';
import { Buzzer, Lamp, Motor, SevenSegmentDisplay } from './outputs';
import { Capacitor, Inductor, Potentiometer, Resistor, Transformer } from './passive';
import { BipolarTransistor, Diode, Led, Mosfet, ZenerDiode } from './semiconductors';
import { Cccs, Ccvs, CurrentSource, Vccs, Vcvs, VoltageSource } from './sources';
import { ChangeoverSwitch, Fuse, PushButton, Relay, Switch } from './switches';

export type DeviceFactory = (source: NetlistDevice) => Device;

/**
 * Maps netlist kinds onto device models.
 *
 * Kinds that carry no electrical behaviour — `ground`, `netLabel` — are absent
 * on purpose: the compiler treats them as annotations that shape the net graph
 * rather than as components to stamp.
 */
export const DEVICE_FACTORIES: Partial<Record<DeviceKind, DeviceFactory>> = {
  resistor: (source) => new Resistor(source),
  capacitor: (source) => new Capacitor(source),
  inductor: (source) => new Inductor(source),
  potentiometer: (source) => new Potentiometer(source),
  transformer: (source) => new Transformer(source),

  vdc: (source) => new VoltageSource(source, 'dc'),
  battery: (source) => new VoltageSource(source, 'dc'),
  vac: (source) => new VoltageSource(source, 'sine'),
  vpulse: (source) => new VoltageSource(source, 'pulse'),
  idc: (source) => new CurrentSource(source, 'dc'),
  iac: (source) => new CurrentSource(source, 'sine'),

  vcvs: (source) => new Vcvs(source),
  vccs: (source) => new Vccs(source),
  ccvs: (source) => new Ccvs(source),
  cccs: (source) => new Cccs(source),

  diode: (source) => new Diode(source),
  led: (source) => new Led(source),
  zener: (source) => new ZenerDiode(source),
  npn: (source) => new BipolarTransistor(source, 1),
  pnp: (source) => new BipolarTransistor(source, -1),
  nmos: (source) => new Mosfet(source, 1),
  pmos: (source) => new Mosfet(source, -1),
  opamp: (source) => new OperationalAmplifier(source),

  switch: (source) => new Switch(source),
  pushbutton: (source) => new PushButton(source),
  spdt: (source) => new ChangeoverSwitch(source),
  relay: (source) => new Relay(source),
  fuse: (source) => new Fuse(source),

  lamp: (source) => new Lamp(source),
  buzzer: (source) => new Buzzer(source),
  motor: (source) => new Motor(source),
  sevenSegment: (source) => new SevenSegmentDisplay(source),

  logicAnd: (source) => new LogicGate(source),
  logicOr: (source) => new LogicGate(source),
  logicNot: (source) => new LogicGate(source),
  logicNand: (source) => new LogicGate(source),
  logicNor: (source) => new LogicGate(source),
  logicXor: (source) => new LogicGate(source),
  logicXnor: (source) => new LogicGate(source),
  dFlipFlop: (source) => new DFlipFlop(source),
  clock: (source) => new ClockSource(source),
  logicInput: (source) => new LogicInput(source),
  logicOutput: (source) => new LogicOutput(source),

  ammeter: (source) => new Ammeter(source),
  voltmeter: (source) => new Voltmeter(source),
};

/** Kinds that exist only to annotate the schematic and are never stamped. */
export const ANNOTATION_KINDS = new Set<DeviceKind>(['ground', 'netLabel']);

export function createDevice(source: NetlistDevice): Device | null {
  const factory = DEVICE_FACTORIES[source.kind];
  return factory ? factory(source) : null;
}

export * from './base';
export * from './digital';
export * from './meters';
export * from './opamp';
export * from './outputs';
export * from './passive';
export * from './semiconductors';
export * from './sources';
export * from './switches';
