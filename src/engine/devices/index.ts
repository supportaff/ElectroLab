import type { DeviceKind, NetlistDevice } from '../model/netlist';
import type { Device } from './base';
import { Ammeter, Voltmeter } from './meters';
import { Capacitor, Inductor, Potentiometer, Resistor, Transformer } from './passive';
import { Cccs, Ccvs, CurrentSource, Vccs, Vcvs, VoltageSource } from './sources';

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
export * from './meters';
export * from './passive';
export * from './sources';
