import { ANNOTATION_KINDS, createDevice } from './devices';
import type { Device } from './devices/base';
import type { Netlist } from './model/netlist';

export interface CompileIssue {
  code: 'NO_GROUND' | 'UNKNOWN_DEVICE' | 'PIN_COUNT_MISMATCH' | 'EMPTY_CIRCUIT' | 'UNCONNECTED_PIN';
  message: string;
  /** Device id the issue relates to, when it is device-specific. */
  deviceId?: string;
}

export interface CompiledCircuit {
  devices: Device[];
  /** Total unknowns: one per non-ground net, plus every device branch current. */
  unknownCount: number;
  /** Net name for each schematic node unknown, indexed by matrix row. */
  nodeNames: string[];
  /**
   * Count of node-type unknowns: schematic nets plus device-internal nodes.
   * Unknowns below this index are voltages; the rest are branch currents.
   */
  voltageUnknownCount: number;
  /** Human-readable label for every unknown — used in diagnostics and tests. */
  unknownLabels: string[];
  /** Net name → matrix index. Ground nets map to -1. */
  nodeIndex: Map<string, number>;
  groundNets: Set<string>;
  /** True when any device's stamp depends on the solution iterate. */
  hasNonlinearDevices: boolean;
  /** True when any device stores energy or varies with time. */
  hasDynamicDevices: boolean;
  /** True when any device can change discrete state mid-solve. */
  hasEventDrivenDevices: boolean;
}

export type CompileResult =
  | { ok: true; circuit: CompiledCircuit; warnings: CompileIssue[] }
  | { ok: false; errors: CompileIssue[]; warnings: CompileIssue[] };

/**
 * Turns a netlist into a solvable system.
 *
 * Node numbering is deliberately deterministic (nets sorted by first
 * appearance) so that a given circuit always produces the same matrix — which
 * makes failures reproducible and lets tests assert on specific unknowns.
 */
export function compileNetlist(netlist: Netlist): CompileResult {
  const errors: CompileIssue[] = [];
  const warnings: CompileIssue[] = [];

  const groundNets = new Set(netlist.groundNets);
  // A `ground` symbol anywhere on the sheet ties its net to 0 V.
  for (const device of netlist.devices) {
    if (device.kind === 'ground') {
      for (const net of device.nets) groundNets.add(net);
    }
  }

  const simulated = netlist.devices.filter((device) => !ANNOTATION_KINDS.has(device.kind));

  if (simulated.length === 0) {
    errors.push({
      code: 'EMPTY_CIRCUIT',
      message: 'There is nothing to simulate yet — add some components to the canvas.',
    });
    return { ok: false, errors, warnings };
  }

  if (groundNets.size === 0) {
    errors.push({
      code: 'NO_GROUND',
      message:
        'This circuit has no ground reference. Every voltage is measured relative to something, ' +
        'so add a ground symbol to the node you want to call 0 V.',
    });
    return { ok: false, errors, warnings };
  }

  // Assign a matrix row to every net that is not ground.
  const nodeIndex = new Map<string, number>();
  const nodeNames: string[] = [];
  for (const device of netlist.devices) {
    for (const net of device.nets) {
      if (groundNets.has(net)) {
        nodeIndex.set(net, -1);
        continue;
      }
      if (!nodeIndex.has(net)) {
        nodeIndex.set(net, nodeNames.length);
        nodeNames.push(net);
      }
    }
  }

  // First pass: instantiate devices and claim node-type unknowns. Internal
  // nodes must be numbered before any branch current so that all voltage
  // unknowns stay contiguous — the solver relies on that split when applying
  // voltage versus current convergence tolerances.
  const devices: Device[] = [];
  const nodeLabels = nodeNames.map((name) => `V(${name})`);

  for (const source of simulated) {
    const device = createDevice(source);
    if (!device) {
      errors.push({
        code: 'UNKNOWN_DEVICE',
        message: `${source.ref || source.id} uses an unsupported component type "${source.kind}".`,
        deviceId: source.id,
      });
      continue;
    }

    if (source.nets.length !== device.pinCount) {
      errors.push({
        code: 'PIN_COUNT_MISMATCH',
        message: `${source.ref} expects ${device.pinCount} connections but has ${source.nets.length}.`,
        deviceId: source.id,
      });
      continue;
    }

    device.nodes = source.nets.map((net) => nodeIndex.get(net) ?? -1);
    device.internalNodes = [];
    for (let i = 0; i < device.internalNodeCount; i++) {
      device.internalNodes.push(nodeLabels.length);
      nodeLabels.push(`V(${source.ref}:internal${i})`);
    }

    devices.push(device);
  }

  if (errors.length > 0) return { ok: false, errors, warnings };

  // Second pass: branch currents, numbered after every node unknown.
  let branchCursor = nodeLabels.length;
  const branchLabels: string[] = [];
  for (const device of devices) {
    device.branches = [];
    for (let i = 0; i < device.branchCount; i++) {
      device.branches.push(branchCursor);
      branchLabels.push(`I(${device.ref}${device.branchCount > 1 ? `:${i}` : ''})`);
      branchCursor += 1;
    }
  }

  const circuit: CompiledCircuit = {
    devices,
    unknownCount: branchCursor,
    nodeNames,
    voltageUnknownCount: nodeLabels.length,
    unknownLabels: [...nodeLabels, ...branchLabels],
    nodeIndex,
    groundNets,
    hasNonlinearDevices: devices.some((device) => device.nonlinear),
    hasDynamicDevices: devices.some((device) => device.dynamic),
    hasEventDrivenDevices: devices.some((device) => device.eventDriven),
  };

  return { ok: true, circuit, warnings };
}

/** Looks up the matrix row for a net, returning -1 for ground and unknown nets. */
export function indexOfNet(circuit: CompiledCircuit, net: string): number {
  return circuit.nodeIndex.get(net) ?? -1;
}

/** Voltage of a net in a solution vector. Ground and unknown nets read 0 V. */
export function netVoltage(circuit: CompiledCircuit, solution: Float64Array, net: string): number {
  const index = indexOfNet(circuit, net);
  return index < 0 ? 0 : solution[index];
}
