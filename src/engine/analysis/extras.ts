import type { CompiledCircuit } from '../compile';
import { DFlipFlop, LogicGate, LogicInput, LogicOutput } from '../devices/digital';
import { OperationalAmplifier } from '../devices/opamp';
import { Buzzer, Lamp, Motor, SevenSegmentDisplay } from '../devices/outputs';
import { Capacitor, Inductor } from '../devices/passive';
import { BipolarTransistor, Led, Mosfet } from '../devices/semiconductors';
import { Fuse, Relay, Switch } from '../devices/switches';
import type { SolveContext } from '../mna/stamper';

/**
 * Per-device state that is not a voltage or a current.
 *
 * These are the things a student actually looks at — whether the LED is lit,
 * which region the transistor is in, whether the fuse has blown. Extracting
 * them here keeps the UI free of `instanceof` checks against engine internals,
 * and keeps the values structured-cloneable so they survive the trip back from
 * the simulation worker.
 */
export interface DeviceExtras {
  /** 0…1 light output, for LEDs and lamps. */
  brightness?: number;
  /** Colour of an illuminated part. */
  colour?: string;
  /** Per-segment levels of a seven-segment display. */
  segments?: number[];
  /** Which region a transistor is operating in. */
  region?: string;
  /** Small-signal current gain at the operating point. */
  currentGain?: number;
  /** Motor shaft speed in rpm. */
  speedRpm?: number;
  /** Logic level of a digital part's output. */
  logicHigh?: boolean;
  /** Input levels of a logic gate. */
  logicInputs?: boolean[];
  /** True when an op-amp's output has hit a rail. */
  saturated?: boolean;
  /** True when a fuse has blown. */
  blown?: boolean;
  /** True when a switch or relay contact is closed. */
  closed?: boolean;
  /** True when a buzzer is sounding. */
  sounding?: boolean;
  /** Energy stored in a reactive component, in joules. */
  storedEnergy?: number;
}

/**
 * Reads display state from every device in a solved circuit.
 * Devices with nothing extra to report are omitted rather than given an empty
 * object, so the UI can treat presence as meaningful.
 */
export function collectDeviceExtras(
  circuit: CompiledCircuit,
  solution: Float64Array,
  context: SolveContext,
): Record<string, DeviceExtras> {
  const extras: Record<string, DeviceExtras> = {};

  for (const device of circuit.devices) {
    const entry: DeviceExtras = {};

    if (device instanceof Led) {
      entry.brightness = device.brightness(solution);
      entry.colour = device.colour;
    } else if (device instanceof Lamp) {
      entry.brightness = device.brightness(solution);
      entry.colour = '#fde68a';
    } else if (device instanceof SevenSegmentDisplay) {
      entry.segments = device.segmentBrightness();
    } else if (device instanceof BipolarTransistor) {
      entry.region = device.operatingRegion(solution);
      entry.currentGain = device.currentGain();
    } else if (device instanceof Mosfet) {
      entry.region = device.operatingRegion(solution);
    } else if (device instanceof OperationalAmplifier) {
      entry.saturated = device.isSaturated(solution);
    } else if (device instanceof Motor) {
      entry.speedRpm = device.speedRpm();
    } else if (device instanceof Buzzer) {
      entry.sounding = device.isSounding(solution);
    } else if (device instanceof Fuse) {
      entry.blown = device.hasBlown;
    } else if (device instanceof Relay) {
      entry.closed = device.isEnergised;
    } else if (device instanceof Switch) {
      entry.closed = device.isClosed;
    } else if (device instanceof LogicGate) {
      const state = device.logicState();
      entry.logicHigh = state.output;
      entry.logicInputs = state.inputs;
    } else if (device instanceof DFlipFlop) {
      entry.logicHigh = device.outputState();
    } else if (device instanceof LogicInput) {
      entry.logicHigh = device.isHigh;
    } else if (device instanceof LogicOutput) {
      entry.logicHigh = device.isHigh;
    } else if (device instanceof Capacitor) {
      entry.storedEnergy = device.storedEnergy(solution);
    } else if (device instanceof Inductor) {
      entry.storedEnergy = device.storedEnergy(solution);
    }

    if (Object.keys(entry).length > 0) extras[device.id] = entry;

    void context;
  }

  return extras;
}
