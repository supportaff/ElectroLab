import { at, schematic } from '@/schematic/builder';
import type { Schematic } from '@/schematic/types';

/**
 * Worked circuits shipped with ElectroLab.
 *
 * Each one is a complete, solvable circuit chosen because it demonstrates a
 * single idea clearly. They are used three ways — as the example gallery, as
 * lesson starting points, and as fixtures in tests — so a change that breaks
 * one is caught immediately.
 *
 * Layout convention: supplies sit on the left at x = 0, the signal path runs
 * left to right along y = -60, and the ground return runs along y = 60.
 */

export interface ExampleCircuit {
  id: string;
  title: string;
  summary: string;
  category: 'Fundamentals' | 'AC & filters' | 'Semiconductors' | 'Digital' | 'Power';
  concepts: string[];
  build: () => Schematic;
}

/** 9 V across a 1 kΩ / 2 kΩ divider — 6 V on the midpoint. */
export function voltageDivider(): Schematic {
  return (
    schematic()
      .place('battery', 'BT1', at(0, 0), { params: { amplitude: 9 } })
      .place('resistor', 'R1', at(160, -60), { rotation: 90, params: { resistance: 1000 } })
      .place('resistor', 'R2', at(160, 60), { rotation: 90, params: { resistance: 2000 } })
      .place('ground', 'GND1', at(0, 120))
      .wire(at(0, -30), at(0, -90), at(160, -90))
      // R1's lower pin and R2's upper pin form the divider's output node.
      .wire(at(160, -30), at(160, 30))
      .wire(at(160, 90), at(160, 120), at(0, 120))
      .wire(at(0, 30), at(0, 120))
      .junction(at(0, 120))
      .note(at(200, 5), 'Output — 6 V')
      .build('Voltage divider', 'Two resistors splitting a supply in a fixed ratio.')
  );
}

/** 5 V, 220 Ω and a red LED — about 15 mA. */
export function ledCircuit(): Schematic {
  return schematic()
    .place('vdc', 'V1', at(0, 0), { params: { amplitude: 5 } })
    .place('resistor', 'R1', at(140, -90), { params: { resistance: 220 } })
    .place('led', 'LED1', at(300, -90), { rotation: 90, params: { colour: 'red' } })
    .place('ground', 'GND1', at(0, 110))
    .wire(at(0, -30), at(0, -90), at(110, -90))
    .wire(at(170, -90), at(300, -90), at(300, -120))
    .wire(at(300, -60), at(300, 90), at(0, 90))
    .wire(at(0, 30), at(0, 90))
    .junction(at(0, 90))
    .build('LED with series resistor', 'The first circuit almost everyone builds.');
}

/** Three resistors in parallel across a supply. */
export function parallelResistors(): Schematic {
  return schematic()
    .place('battery', 'BT1', at(0, 0), { params: { amplitude: 12 } })
    .place('resistor', 'R1', at(140, 0), { rotation: 90, params: { resistance: 100 } })
    .place('resistor', 'R2', at(240, 0), { rotation: 90, params: { resistance: 220 } })
    .place('resistor', 'R3', at(340, 0), { rotation: 90, params: { resistance: 470 } })
    .place('ground', 'GND1', at(0, 120))
    .wire(at(0, -30), at(0, -80), at(340, -80))
    .wire(at(140, -80), at(140, -30))
    .wire(at(240, -80), at(240, -30))
    .wire(at(340, -80), at(340, -30))
    .wire(at(0, 30), at(0, 80), at(340, 80))
    .wire(at(140, 30), at(140, 80))
    .wire(at(240, 30), at(240, 80))
    .wire(at(340, 30), at(340, 80))
    .wire(at(0, 80), at(0, 120))
    .junction(at(140, -80))
    .junction(at(240, -80))
    .junction(at(140, 80))
    .junction(at(240, 80))
    .junction(at(0, 80))
    .build('Parallel resistors', 'Same voltage, currents that divide by resistance.');
}

/** 1 kΩ and 159 nF — a 1 kHz low-pass corner. */
export function rcLowPass(): Schematic {
  return schematic()
    .place('vac', 'V1', at(0, 0), { params: { amplitude: 1, frequency: 1000, acMagnitude: 1 } })
    .place('resistor', 'R1', at(160, -90), { params: { resistance: 1000 } })
    .place('capacitor', 'C1', at(300, 0), { rotation: 90, params: { capacitance: 159e-9 } })
    .place('ground', 'GND1', at(0, 110))
    .wire(at(0, -30), at(0, -90), at(130, -90))
    .wire(at(190, -90), at(300, -90), at(300, -30))
    .wire(at(300, 30), at(300, 90), at(0, 90))
    .wire(at(0, 30), at(0, 90))
    .junction(at(0, 90))
    .note(at(345, -85), 'Output')
    .build('RC low-pass filter', 'Passes slow signals, attenuates fast ones.');
}

/** A half-wave rectifier with a reservoir capacitor. */
export function rectifier(): Schematic {
  return (
    schematic()
      .place('vac', 'V1', at(0, 0), { params: { amplitude: 10, frequency: 50 } })
      .place('diode', 'D1', at(160, -90), {})
      .place('capacitor', 'C1', at(300, 0), { rotation: 90, params: { capacitance: 100e-6 } })
      .place('resistor', 'RL', at(430, 0), { rotation: 90, params: { resistance: 1000 } })
      .place('ground', 'GND1', at(0, 110))
      .wire(at(0, -30), at(0, -90), at(130, -90))
      .wire(at(190, -90), at(430, -90))
      .wire(at(300, -90), at(300, -30))
      .wire(at(430, -90), at(430, -30))
      // One return rail spanning the whole circuit, so the load reaches it too.
      .wire(at(430, 90), at(0, 90))
      .wire(at(300, 30), at(300, 90))
      .wire(at(430, 30), at(430, 90))
      .wire(at(0, 30), at(0, 90))
      .junction(at(300, -90))
      .junction(at(300, 90))
      .junction(at(0, 90))
      .build('Half-wave rectifier', 'Turning AC into rough DC, then smoothing it.')
  );
}

/**
 * An NPN switching a lamp from a small base current.
 *
 * The two supplies are kept on separate vertical runs. Sharing one would put
 * both of VIN's terminals on the same rail, shorting it out — which is easy to
 * do by accident and produces a circuit that looks perfectly reasonable.
 */
export function transistorSwitch(): Schematic {
  return (
    schematic()
      .place('vdc', 'VCC', at(0, -60), { params: { amplitude: 9 } })
      .place('vdc', 'VIN', at(100, 160), { params: { amplitude: 5 } })
      .place('resistor', 'RB', at(200, 60), { params: { resistance: 4700 } })
      .place('lamp', 'LP1', at(340, -100), {
        rotation: 90,
        params: { ratedVoltage: 9, ratedPower: 1 },
      })
      .place('npn', 'Q1', at(320, 60), {})
      .place('ground', 'GND1', at(0, 280))
      // Supply rail across the top to the lamp.
      .wire(at(0, -90), at(0, -140), at(340, -140), at(340, -130))
      .wire(at(340, -70), at(340, 30))
      // Base drive.
      .wire(at(100, 130), at(100, 60), at(170, 60))
      .wire(at(230, 60), at(290, 60))
      // Ground rail along the bottom.
      .wire(at(0, 260), at(340, 260))
      .wire(at(0, -30), at(0, 260))
      .wire(at(100, 190), at(100, 260))
      .wire(at(340, 90), at(340, 260))
      .junction(at(0, 260))
      .junction(at(100, 260))
      .junction(at(340, 260))
      .note(at(400, -100), 'Load')
      .build('Transistor switch', 'A few milliamps of base current controlling a lamp.')
  );
}

/** An inverting op-amp stage with a gain of −10. */
export function invertingAmplifier(): Schematic {
  return schematic()
    .place('vdc', 'V1', at(0, 0), { params: { amplitude: 0.5 } })
    .place('resistor', 'Rin', at(180, -60), { params: { resistance: 1000 } })
    .place('resistor', 'Rf', at(340, -180), { params: { resistance: 10000 } })
    .place('opamp', 'U1', at(360, -40), {})
    .place('ground', 'GND1', at(0, 140))
    .place('ground', 'GND2', at(300, 40))
    .wire(at(0, -30), at(0, -60), at(150, -60))
    .wire(at(210, -60), at(260, -60), at(260, -30))
    .wire(at(260, -30), at(330, -30))
    .wire(at(260, -30), at(260, -180), at(310, -180))
    .wire(at(370, -180), at(430, -180), at(430, -40), at(400, -40))
    .wire(at(330, -50), at(300, -50), at(300, 20))
    .wire(at(0, 30), at(0, 140))
    .junction(at(260, -30))
    .note(at(470, -40), 'Output — −5 V')
    .build('Inverting amplifier', 'Gain set by two resistors, not by the op-amp.');
}

/** An LC tank ringing after being kicked by a charged capacitor. */
export function lcOscillator(): Schematic {
  return schematic()
    .place('capacitor', 'C1', at(120, 0), {
      rotation: 90,
      params: { capacitance: 1e-6, initialVoltage: 5 },
    })
    .place('inductor', 'L1', at(280, 0), { rotation: 90, params: { inductance: 1e-3 } })
    .place('resistor', 'R1', at(420, 0), { rotation: 90, params: { resistance: 100000 } })
    .place('ground', 'GND1', at(120, 140))
    .wire(at(120, -30), at(120, -80), at(420, -80))
    .wire(at(280, -80), at(280, -30))
    .wire(at(420, -80), at(420, -30))
    .wire(at(120, 30), at(120, 80), at(420, 80))
    .wire(at(280, 30), at(280, 80))
    .wire(at(420, 30), at(420, 80))
    .wire(at(120, 80), at(120, 120))
    .junction(at(280, -80))
    .junction(at(280, 80))
    .junction(at(120, 80))
    .note(at(180, -110), 'Rings at 5.03 kHz')
    .build('LC oscillator', 'Energy sloshing between a capacitor and an inductor.');
}

/** Two inputs into an AND gate, with a probe on the output. */
export function logicGateDemo(): Schematic {
  return schematic()
    .place('logicInput', 'IN1', at(0, -60), { params: { value: true } })
    .place('logicInput', 'IN2', at(0, 60), { params: { value: false } })
    .place('logicAnd', 'G1', at(220, 0), {})
    .place('logicOutput', 'OUT1', at(400, 0), {})
    .place('ground', 'GND1', at(0, 200))
    .wire(at(30, -60), at(120, -60), at(120, -10), at(190, -10))
    .wire(at(30, 60), at(120, 60), at(120, 10), at(190, 10))
    .wire(at(260, 0), at(370, 0))
    .build('AND gate', 'Digital logic built on real voltages and thresholds.');
}

/**
 * An op-amp relaxation oscillator.
 *
 * R2 and R3 form a divider that sets the comparator threshold from the supply
 * and the output, while R1 charges C1 towards whatever the output is doing.
 * Each time the capacitor crosses the threshold the output flips, and the
 * threshold moves with it — which is what makes it oscillate rather than settle.
 */
export function relaxationOscillator(): Schematic {
  return (
    schematic()
      .place('vdc', 'VCC', at(0, 0), { params: { amplitude: 5 } })
      .place('opamp', 'U1', at(320, 0), { params: { supplyPositive: 5, supplyNegative: 0 } })
      .place('resistor', 'R1', at(200, 140), { params: { resistance: 10000 } })
      .place('capacitor', 'C1', at(170, 240), { rotation: 90, params: { capacitance: 1e-7 } })
      .place('resistor', 'R2', at(200, -140), { params: { resistance: 10000 } })
      .place('resistor', 'R3', at(340, -220), { params: { resistance: 10000 } })
      .place('ground', 'GND1', at(0, 320))
      // Supply and ground rails.
      .wire(at(0, -30), at(0, -140), at(170, -140))
      .wire(at(0, 30), at(0, 300))
      .wire(at(0, 300), at(170, 300))
      // Threshold divider feeding the non-inverting input.
      .wire(at(230, -140), at(270, -140), at(270, -10), at(290, -10))
      .wire(at(310, -220), at(270, -220), at(270, -140))
      // Timing network on the inverting input.
      .wire(at(290, 10), at(170, 10), at(170, 140))
      .wire(at(170, 140), at(170, 210))
      .wire(at(170, 270), at(170, 300))
      // Output, fed back to both the divider and the timing resistor.
      .wire(at(360, 0), at(420, 0), at(420, -220), at(370, -220))
      .wire(at(420, 0), at(420, 140), at(230, 140))
      .junction(at(270, -140))
      .junction(at(170, 140))
      .junction(at(420, 0))
      .junction(at(170, 300))
      .build('Relaxation oscillator', 'Positive feedback and an RC making a square wave.')
  );
}

export const EXAMPLE_CIRCUITS: ExampleCircuit[] = [
  {
    id: 'voltage-divider',
    title: 'Voltage divider',
    summary: 'Two resistors split a 9 V supply. Change either value and watch the output move.',
    category: 'Fundamentals',
    concepts: ['ohms-law', 'series-circuits', 'voltage-divider'],
    build: voltageDivider,
  },
  {
    id: 'led-resistor',
    title: 'LED with a series resistor',
    summary: 'Why an LED needs a resistor, and what happens to the current when you change it.',
    category: 'Fundamentals',
    concepts: ['ohms-law', 'diodes', 'led-current-limiting'],
    build: ledCircuit,
  },
  {
    id: 'parallel-resistors',
    title: 'Parallel resistors',
    summary: 'Three branches share one voltage. The smallest resistance takes the most current.',
    category: 'Fundamentals',
    concepts: ['parallel-circuits', 'current-divider'],
    build: parallelResistors,
  },
  {
    id: 'rc-low-pass',
    title: 'RC low-pass filter',
    summary: 'Run a frequency sweep to see the roll-off, or a transient to watch it charge.',
    category: 'AC & filters',
    concepts: ['capacitors', 'time-constant', 'filters'],
    build: rcLowPass,
  },
  {
    id: 'lc-oscillator',
    title: 'LC oscillator',
    summary: 'A charged capacitor and an inductor trading energy back and forth at 5 kHz.',
    category: 'AC & filters',
    concepts: ['resonance', 'inductors', 'capacitors'],
    build: lcOscillator,
  },
  {
    id: 'rectifier',
    title: 'Half-wave rectifier',
    summary: 'AC in, rough DC out. Add or remove the capacitor to see ripple appear.',
    category: 'Power',
    concepts: ['diodes', 'rectification', 'ripple'],
    build: rectifier,
  },
  {
    id: 'transistor-switch',
    title: 'Transistor switch',
    summary: 'A small base current switching a lamp that draws a hundred times more.',
    category: 'Semiconductors',
    concepts: ['transistors', 'current-gain', 'switching'],
    build: transistorSwitch,
  },
  {
    id: 'inverting-amplifier',
    title: 'Inverting amplifier',
    summary: 'An op-amp with a gain of −10, set entirely by two resistors.',
    category: 'Semiconductors',
    concepts: ['op-amps', 'negative-feedback', 'gain'],
    build: invertingAmplifier,
  },
  {
    id: 'relaxation-oscillator',
    title: 'Relaxation oscillator',
    summary: 'Positive feedback plus an RC produces a square wave from nothing but DC.',
    category: 'Semiconductors',
    concepts: ['op-amps', 'positive-feedback', 'oscillators'],
    build: relaxationOscillator,
  },
  {
    id: 'logic-and',
    title: 'AND gate',
    summary: 'Click an input to toggle it. The gate compares real voltages against a threshold.',
    category: 'Digital',
    concepts: ['digital-logic', 'truth-tables'],
    build: logicGateDemo,
  },
];

export function exampleById(id: string): ExampleCircuit | undefined {
  return EXAMPLE_CIRCUITS.find((example) => example.id === id);
}
