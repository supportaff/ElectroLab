import type { DeviceKind, ParamValue } from '@engine/model/netlist';
import type { Point } from './geometry';
import {
  arrowHead,
  circle,
  label,
  line,
  path,
  polyline,
  rect,
  sineGlyph,
  zigzag,
  type Shape,
} from './shapes';

export interface PinDefinition {
  /** Name shown in tooltips and used by the explain panel. */
  name: string;
  /** Position in the symbol's local frame. Must land on a grid multiple. */
  position: Point;
}

export type ParamKind = 'value' | 'number' | 'boolean' | 'select' | 'text';

export interface ParamDefinition {
  key: string;
  label: string;
  kind: ParamKind;
  default: ParamValue;
  /** Unit symbol for `value` parameters, e.g. `Ω`, `F`, `V`. */
  unit?: string;
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  /** One-line explanation shown beneath the field. */
  hint?: string;
  /** Hide behind an "advanced" disclosure so beginners see a short form. */
  advanced?: boolean;
}

export type ComponentCategory =
  'Passive' | 'Sources' | 'Semiconductors' | 'Switching' | 'Outputs' | 'Digital' | 'Instruments';

export interface ComponentDefinition {
  kind: DeviceKind;
  name: string;
  category: ComponentCategory;
  /** Extra search terms, so "pot" finds the potentiometer. */
  keywords: string[];
  /** Prefix for auto-generated reference designators. */
  refPrefix: string;
  pins: PinDefinition[];
  params: ParamDefinition[];
  shapes: Shape[];
  /** Parameter rendered as the symbol's value annotation. */
  valueParam?: string;
  valueUnit?: string;
  /** One-sentence description shown in the palette and on hover. */
  description: string;
}

const p = (x: number, y: number): Point => ({ x, y });

/** Standard two-terminal lead-in stubs. */
const leads = (half = 30, body = 20): Shape[] => [line(-half, 0, -body, 0), line(body, 0, half, 0)];

const RESISTANCE: ParamDefinition = {
  key: 'resistance',
  label: 'Resistance',
  kind: 'value',
  unit: 'Ω',
  default: 1000,
  hint: 'Try 4k7, 100R or 2.2M — the notation printed on real parts works.',
};

const POWER_RATING: ParamDefinition = {
  key: 'ratedPower',
  label: 'Power rating',
  kind: 'value',
  unit: 'W',
  default: 0.25,
  advanced: true,
  hint: 'ElectroLab warns you when the part exceeds this.',
};

const WAVEFORM_PARAMS: ParamDefinition[] = [
  {
    key: 'shape',
    label: 'Waveform',
    kind: 'select',
    default: 'sine',
    options: [
      { value: 'sine', label: 'Sine' },
      { value: 'square', label: 'Square' },
      { value: 'triangle', label: 'Triangle' },
      { value: 'sawtooth', label: 'Sawtooth' },
      { value: 'pulse', label: 'Pulse' },
      { value: 'dc', label: 'DC' },
    ],
  },
  { key: 'amplitude', label: 'Amplitude', kind: 'value', unit: 'V', default: 5 },
  { key: 'frequency', label: 'Frequency', kind: 'value', unit: 'Hz', default: 1000 },
  { key: 'offset', label: 'DC offset', kind: 'value', unit: 'V', default: 0, advanced: true },
  { key: 'phase', label: 'Phase', kind: 'number', unit: '°', default: 0, advanced: true },
  {
    key: 'dutyCycle',
    label: 'Duty cycle',
    kind: 'number',
    default: 0.5,
    min: 0.01,
    max: 0.99,
    step: 0.01,
    advanced: true,
    hint: 'Fraction of each cycle spent high, for square and pulse shapes.',
  },
];

/**
 * Every component ElectroLab can place.
 *
 * Pin order matches the engine's device models exactly — the netlist compiler
 * relies on that correspondence, so a symbol's pins are listed in the order the
 * device expects rather than in the order they appear on screen.
 */
export const COMPONENT_LIBRARY: ComponentDefinition[] = [
  // ─── Passive ──────────────────────────────────────────────────────────────
  {
    kind: 'resistor',
    name: 'Resistor',
    category: 'Passive',
    keywords: ['ohm', 'r', 'load', 'divider'],
    refPrefix: 'R',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [RESISTANCE, POWER_RATING],
    shapes: [...leads(), zigzag(20, 7)],
    valueParam: 'resistance',
    valueUnit: 'Ω',
    description: 'Limits current and drops voltage. The workhorse of every circuit.',
  },
  {
    kind: 'capacitor',
    name: 'Capacitor',
    category: 'Passive',
    keywords: ['cap', 'farad', 'filter', 'coupling'],
    refPrefix: 'C',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [
      { key: 'capacitance', label: 'Capacitance', kind: 'value', unit: 'F', default: 1e-6 },
      {
        key: 'initialVoltage',
        label: 'Initial voltage',
        kind: 'value',
        unit: 'V',
        default: 0,
        advanced: true,
        hint: 'The charge already on the plates when a run starts.',
      },
    ],
    shapes: [line(-30, 0, -5, 0), line(5, 0, 30, 0), line(-5, -14, -5, 14), line(5, -14, 5, 14)],
    valueParam: 'capacitance',
    valueUnit: 'F',
    description: 'Stores charge. Blocks DC, passes AC — the basis of every filter.',
  },
  {
    kind: 'inductor',
    name: 'Inductor',
    category: 'Passive',
    keywords: ['coil', 'henry', 'choke', 'l'],
    refPrefix: 'L',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [
      { key: 'inductance', label: 'Inductance', kind: 'value', unit: 'H', default: 1e-3 },
      {
        key: 'seriesResistance',
        label: 'Winding resistance',
        kind: 'value',
        unit: 'Ω',
        default: 0,
        advanced: true,
      },
    ],
    shapes: [
      line(-30, 0, -20, 0),
      line(20, 0, 30, 0),
      path('M -20 0 A 5 5 0 0 1 -10 0 A 5 5 0 0 1 0 0 A 5 5 0 0 1 10 0 A 5 5 0 0 1 20 0'),
    ],
    valueParam: 'inductance',
    valueUnit: 'H',
    description: 'Stores energy in a magnetic field. Resists changes in current.',
  },
  {
    kind: 'potentiometer',
    name: 'Potentiometer',
    category: 'Passive',
    keywords: ['pot', 'variable', 'trimmer', 'volume'],
    refPrefix: 'RV',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'Wiper', position: p(0, -30) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [
      { key: 'resistance', label: 'Total resistance', kind: 'value', unit: 'Ω', default: 10000 },
      {
        key: 'position',
        label: 'Wiper position',
        kind: 'number',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.01,
        hint: 'Drag while the simulation runs to see the effect live.',
      },
    ],
    shapes: [...leads(), zigzag(20, 7), line(0, -30, 0, -12), arrowHead(0, -10, 4)],
    valueParam: 'resistance',
    valueUnit: 'Ω',
    description: 'A resistor with a movable tap. Turn it to vary voltage or resistance.',
  },
  {
    kind: 'transformer',
    name: 'Transformer',
    category: 'Passive',
    keywords: ['coupled', 'isolation', 'mains', 'turns'],
    refPrefix: 'T',
    pins: [
      { name: 'P1', position: p(-30, -20) },
      { name: 'P2', position: p(-30, 20) },
      { name: 'S1', position: p(30, -20) },
      { name: 'S2', position: p(30, 20) },
    ],
    params: [
      { key: 'ratio', label: 'Turns ratio (Ns/Np)', kind: 'number', default: 0.5 },
      {
        key: 'primaryInductance',
        label: 'Primary inductance',
        kind: 'value',
        unit: 'H',
        default: 1,
        advanced: true,
      },
      {
        key: 'coupling',
        label: 'Coupling',
        kind: 'number',
        default: 0.99,
        min: 0,
        max: 0.9999,
        step: 0.005,
        advanced: true,
      },
    ],
    shapes: [
      line(-30, -20, -12, -20),
      line(-30, 20, -12, 20),
      line(30, -20, 12, -20),
      line(30, 20, 12, 20),
      path('M -12 -20 A 5 5 0 0 0 -12 -10 A 5 5 0 0 0 -12 0 A 5 5 0 0 0 -12 10 A 5 5 0 0 0 -12 20'),
      path('M 12 -20 A 5 5 0 0 1 12 -10 A 5 5 0 0 1 12 0 A 5 5 0 0 1 12 10 A 5 5 0 0 1 12 20'),
      line(-3, -24, -3, 24),
      line(3, -24, 3, 24),
    ],
    valueParam: 'ratio',
    description: 'Couples two coils magnetically. Steps voltage up or down, and isolates.',
  },

  // ─── Sources ──────────────────────────────────────────────────────────────
  {
    kind: 'battery',
    name: 'Battery',
    category: 'Sources',
    keywords: ['cell', 'dc', 'supply', 'power', '9v'],
    refPrefix: 'BT',
    pins: [
      { name: '+', position: p(0, -30) },
      { name: '−', position: p(0, 30) },
    ],
    params: [
      { key: 'amplitude', label: 'Voltage', kind: 'value', unit: 'V', default: 9 },
      { key: 'shape', label: 'Shape', kind: 'text', default: 'dc', advanced: true },
      {
        key: 'seriesResistance',
        label: 'Internal resistance',
        kind: 'value',
        unit: 'Ω',
        default: 0,
        advanced: true,
        hint: 'Why a real battery sags under load. Try 1 Ω on an AA cell.',
      },
    ],
    shapes: [
      line(0, -30, 0, -12),
      line(0, 30, 0, 12),
      line(-14, -12, 14, -12),
      line(-7, -6, 7, -6),
      line(-14, 0, 14, 0),
      line(-7, 6, 7, 6),
      line(-14, 12, 14, 12),
      label(20, -8, '+', 11, 'start'),
    ],
    valueParam: 'amplitude',
    valueUnit: 'V',
    description: 'A steady DC voltage source. Set an internal resistance to see it sag.',
  },
  {
    kind: 'vdc',
    name: 'DC supply',
    category: 'Sources',
    keywords: ['voltage', 'source', 'bench', 'psu', 'rail'],
    refPrefix: 'V',
    pins: [
      { name: '+', position: p(0, -30) },
      { name: '−', position: p(0, 30) },
    ],
    params: [
      { key: 'amplitude', label: 'Voltage', kind: 'value', unit: 'V', default: 5 },
      { key: 'shape', label: 'Shape', kind: 'text', default: 'dc', advanced: true },
      {
        key: 'seriesResistance',
        label: 'Output resistance',
        kind: 'value',
        unit: 'Ω',
        default: 0,
        advanced: true,
      },
    ],
    shapes: [
      line(0, -30, 0, -18),
      line(0, 30, 0, 18),
      circle(0, 0, 18),
      line(-6, -6, 6, -6),
      line(0, -12, 0, 0),
      line(-6, 6, 6, 6),
    ],
    valueParam: 'amplitude',
    valueUnit: 'V',
    description: 'An ideal bench power supply holding a fixed voltage.',
  },
  {
    kind: 'vac',
    name: 'Signal generator',
    category: 'Sources',
    keywords: ['ac', 'sine', 'function', 'oscillator', 'wave'],
    refPrefix: 'V',
    pins: [
      { name: '+', position: p(0, -30) },
      { name: '−', position: p(0, 30) },
    ],
    params: [
      ...WAVEFORM_PARAMS,
      {
        key: 'acMagnitude',
        label: 'AC analysis magnitude',
        kind: 'value',
        unit: 'V',
        default: 1,
        advanced: true,
        hint: 'Amplitude used by frequency-response sweeps.',
      },
    ],
    shapes: [line(0, -30, 0, -18), line(0, 30, 0, 18), circle(0, 0, 18), sineGlyph(18)],
    valueParam: 'frequency',
    valueUnit: 'Hz',
    description: 'Produces sine, square, triangle and pulse waveforms.',
  },
  {
    kind: 'idc',
    name: 'Current source',
    category: 'Sources',
    keywords: ['amps', 'constant current', 'sink'],
    refPrefix: 'I',
    pins: [
      { name: 'From', position: p(0, -30) },
      { name: 'To', position: p(0, 30) },
    ],
    params: [
      { key: 'amplitude', label: 'Current', kind: 'value', unit: 'A', default: 1e-3 },
      { key: 'shape', label: 'Shape', kind: 'text', default: 'dc', advanced: true },
    ],
    shapes: [
      line(0, -30, 0, -18),
      line(0, 30, 0, 18),
      circle(0, 0, 18),
      line(0, -10, 0, 8),
      polyline([-4, 4, 0, 10, 4, 4], { closed: true, fill: true }),
    ],
    valueParam: 'amplitude',
    valueUnit: 'A',
    description: 'Forces a fixed current regardless of the voltage needed to do it.',
  },
  {
    kind: 'vcvs',
    name: 'Voltage-controlled source',
    category: 'Sources',
    keywords: ['vcvs', 'dependent', 'controlled', 'amplifier', 'e'],
    refPrefix: 'E',
    pins: [
      { name: 'Out +', position: p(30, -20) },
      { name: 'Out −', position: p(30, 20) },
      { name: 'Ctrl +', position: p(-30, -20) },
      { name: 'Ctrl −', position: p(-30, 20) },
    ],
    params: [{ key: 'gain', label: 'Gain', kind: 'number', unit: 'V/V', default: 10 }],
    shapes: [
      line(-30, -20, -14, -20),
      line(-30, 20, -14, 20),
      line(30, -20, 14, -20),
      line(30, 20, 14, 20),
      polyline([-14, -20, 14, 0, -14, 20], { closed: true }),
      label(-4, 4, 'A', 10, 'middle'),
    ],
    valueParam: 'gain',
    description: 'An ideal amplifier: output voltage is the gain times the control voltage.',
  },

  // ─── Semiconductors ───────────────────────────────────────────────────────
  {
    kind: 'diode',
    name: 'Diode',
    category: 'Semiconductors',
    keywords: ['rectifier', '1n4148', 'pn junction', 'one way'],
    refPrefix: 'D',
    pins: [
      { name: 'Anode', position: p(-30, 0) },
      { name: 'Cathode', position: p(30, 0) },
    ],
    params: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        default: '1N4148',
        options: [
          { value: '1N4148', label: '1N4148 — signal' },
          { value: '1N4007', label: '1N4007 — rectifier' },
          { value: '1N5817', label: '1N5817 — Schottky' },
        ],
      },
    ],
    shapes: [
      line(-30, 0, -10, 0),
      line(10, 0, 30, 0),
      polyline([-10, -12, -10, 12, 10, 0], { closed: true, fill: true }),
      line(10, -12, 10, 12, 2),
    ],
    description: 'Passes current one way only. The bar marks the cathode.',
  },
  {
    kind: 'led',
    name: 'LED',
    category: 'Semiconductors',
    keywords: ['light', 'indicator', 'lamp', 'diode'],
    refPrefix: 'LED',
    pins: [
      { name: 'Anode', position: p(-30, 0) },
      { name: 'Cathode', position: p(30, 0) },
    ],
    params: [
      {
        key: 'colour',
        label: 'Colour',
        kind: 'select',
        default: 'red',
        options: [
          { value: 'red', label: 'Red — 1.8 V' },
          { value: 'orange', label: 'Orange — 2.0 V' },
          { value: 'yellow', label: 'Yellow — 2.1 V' },
          { value: 'green', label: 'Green — 2.2 V' },
          { value: 'blue', label: 'Blue — 3.0 V' },
          { value: 'white', label: 'White — 3.1 V' },
        ],
      },
      { key: 'ratedCurrent', label: 'Rated current', kind: 'value', unit: 'A', default: 0.02 },
    ],
    shapes: [
      line(-30, 0, -10, 0),
      line(10, 0, 30, 0),
      polyline([-10, -12, -10, 12, 10, 0], { closed: true, fill: true }),
      line(10, -12, 10, 12, 2),
      line(2, -16, 10, -24),
      polyline([10, -24, 5, -22, 8, -19], { closed: true, fill: true }),
      line(10, -14, 18, -22),
      polyline([18, -22, 13, -20, 16, -17], { closed: true, fill: true }),
    ],
    description: 'Lights up when current flows. Always needs a series resistor.',
  },
  {
    kind: 'zener',
    name: 'Zener diode',
    category: 'Semiconductors',
    keywords: ['regulator', 'reference', 'breakdown', 'clamp'],
    refPrefix: 'D',
    pins: [
      { name: 'Anode', position: p(-30, 0) },
      { name: 'Cathode', position: p(30, 0) },
    ],
    params: [
      { key: 'zenerVoltage', label: 'Zener voltage', kind: 'value', unit: 'V', default: 5.1 },
    ],
    shapes: [
      line(-30, 0, -10, 0),
      line(10, 0, 30, 0),
      polyline([-10, -12, -10, 12, 10, 0], { closed: true, fill: true }),
      polyline([4, -16, 10, -12, 10, 12, 16, 16]),
    ],
    valueParam: 'zenerVoltage',
    valueUnit: 'V',
    description: 'Holds a fixed voltage when reverse biased. Used as a simple regulator.',
  },
  {
    kind: 'npn',
    name: 'NPN transistor',
    category: 'Semiconductors',
    keywords: ['bjt', 'bipolar', '2n3904', 'bc547', 'switch', 'amplifier'],
    refPrefix: 'Q',
    pins: [
      { name: 'Collector', position: p(20, -30) },
      { name: 'Base', position: p(-30, 0) },
      { name: 'Emitter', position: p(20, 30) },
    ],
    params: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        default: '2N3904',
        options: [
          { value: '2N3904', label: '2N3904' },
          { value: '2N2222', label: '2N2222' },
          { value: 'BC547', label: 'BC547' },
        ],
      },
      { key: 'forwardBeta', label: 'Current gain β', kind: 'number', default: 200, advanced: true },
    ],
    shapes: [
      line(-30, 0, -6, 0),
      line(-6, -18, -6, 18, 2.4),
      line(-6, -9, 20, -22),
      line(20, -22, 20, -30),
      line(-6, 9, 20, 22),
      line(20, 22, 20, 30),
      polyline([12, 14, 20, 22, 11, 21], { closed: true, fill: true }),
      circle(4, 0, 26),
    ],
    description: 'Turns on when the base is about 0.7 V above the emitter. Amplifies or switches.',
  },
  {
    kind: 'pnp',
    name: 'PNP transistor',
    category: 'Semiconductors',
    keywords: ['bjt', 'bipolar', 'high side', 'switch'],
    refPrefix: 'Q',
    pins: [
      { name: 'Collector', position: p(20, 30) },
      { name: 'Base', position: p(-30, 0) },
      { name: 'Emitter', position: p(20, -30) },
    ],
    params: [
      { key: 'forwardBeta', label: 'Current gain β', kind: 'number', default: 200, advanced: true },
    ],
    shapes: [
      line(-30, 0, -6, 0),
      line(-6, -18, -6, 18, 2.4),
      line(-6, -9, 20, -22),
      line(20, -22, 20, -30),
      line(-6, 9, 20, 22),
      line(20, 22, 20, 30),
      polyline([-6, 9, 3, 10, 1, 18], { closed: true, fill: true }),
      circle(4, 0, 26),
    ],
    description: 'The mirror image of an NPN: conducts when the base is pulled below the emitter.',
  },
  {
    kind: 'nmos',
    name: 'N-channel MOSFET',
    category: 'Semiconductors',
    keywords: ['fet', 'mosfet', '2n7000', 'irf540', 'switch', 'power'],
    refPrefix: 'M',
    pins: [
      { name: 'Drain', position: p(20, -30) },
      { name: 'Gate', position: p(-30, 0) },
      { name: 'Source', position: p(20, 30) },
    ],
    params: [
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        default: '2N7000',
        options: [
          { value: '2N7000', label: '2N7000 — small signal' },
          { value: 'IRF540', label: 'IRF540 — power' },
        ],
      },
      {
        key: 'thresholdVoltage',
        label: 'Threshold voltage',
        kind: 'value',
        unit: 'V',
        default: 2,
        advanced: true,
      },
    ],
    shapes: [
      line(-30, 0, -12, 0),
      line(-12, -16, -12, 16, 2.4),
      line(-4, -16, -4, -6, 2.4),
      line(-4, -5, -4, 5, 2.4),
      line(-4, 6, -4, 16, 2.4),
      line(-4, -11, 20, -11),
      line(20, -11, 20, -30),
      line(-4, 11, 20, 11),
      line(20, 11, 20, 30),
      line(-4, 0, 12, 0),
      line(12, 0, 12, 11),
      polyline([4, -4, 12, 0, 4, 4], { closed: true, fill: true }),
      circle(4, 0, 26),
    ],
    description: 'A voltage-controlled switch. The gate draws no current at all.',
  },
  {
    kind: 'opamp',
    name: 'Op-amp',
    category: 'Semiconductors',
    keywords: ['operational amplifier', '741', 'lm358', 'comparator', 'buffer'],
    refPrefix: 'U',
    pins: [
      { name: 'In +', position: p(-30, -10) },
      { name: 'In −', position: p(-30, 10) },
      { name: 'Out', position: p(40, 0) },
    ],
    params: [
      { key: 'supplyPositive', label: 'Positive supply', kind: 'value', unit: 'V', default: 15 },
      { key: 'supplyNegative', label: 'Negative supply', kind: 'value', unit: 'V', default: -15 },
      {
        key: 'openLoopGain',
        label: 'Open-loop gain',
        kind: 'value',
        default: 1e5,
        advanced: true,
      },
      {
        key: 'gainBandwidth',
        label: 'Gain-bandwidth',
        kind: 'value',
        unit: 'Hz',
        default: 1e6,
        advanced: true,
      },
    ],
    shapes: [
      line(-30, -10, -20, -10),
      line(-30, 10, -20, 10),
      line(30, 0, 40, 0),
      polyline([-20, -24, -20, 24, 30, 0], { closed: true }),
      label(-13, -6, '+', 12, 'middle'),
      label(-13, 15, '−', 12, 'middle'),
    ],
    description:
      'Amplifies the difference between its inputs. Supplies are set as parameters, not pins.',
  },

  // ─── Switching ────────────────────────────────────────────────────────────
  {
    kind: 'switch',
    name: 'Switch',
    category: 'Switching',
    keywords: ['spst', 'toggle', 'on off', 'break'],
    refPrefix: 'S',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [
      {
        key: 'closed',
        label: 'Closed',
        kind: 'boolean',
        default: false,
        hint: 'Click the switch on the canvas to flip it while running.',
      },
    ],
    shapes: [
      line(-30, 0, -14, 0),
      line(14, 0, 30, 0),
      circle(-14, 0, 3, true),
      circle(14, 0, 3, true),
      line(-13, -2, 14, -14),
    ],
    description: 'Opens and closes a connection. Click it during a simulation to toggle.',
  },
  {
    kind: 'pushbutton',
    name: 'Push button',
    category: 'Switching',
    keywords: ['momentary', 'tactile', 'press', 'key'],
    refPrefix: 'SW',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [
      { key: 'pressed', label: 'Pressed', kind: 'boolean', default: false },
      { key: 'normallyClosed', label: 'Normally closed', kind: 'boolean', default: false },
    ],
    shapes: [
      line(-30, 0, -14, 0),
      line(14, 0, 30, 0),
      circle(-14, 0, 3, true),
      circle(14, 0, 3, true),
      line(-16, -10, 16, -10),
      line(0, -10, 0, -20),
      rect(-10, -26, 20, 6, { radius: 2 }),
    ],
    description: 'Makes contact only while held down.',
  },
  {
    kind: 'spdt',
    name: 'Changeover switch',
    category: 'Switching',
    keywords: ['spdt', 'selector', 'two way', 'changeover'],
    refPrefix: 'S',
    pins: [
      { name: 'Common', position: p(-30, 0) },
      { name: 'NC', position: p(30, -20) },
      { name: 'NO', position: p(30, 20) },
    ],
    params: [
      { key: 'position', label: 'Position', kind: 'number', default: 0, min: 0, max: 1, step: 1 },
    ],
    shapes: [
      line(-30, 0, -14, 0),
      line(14, -20, 30, -20),
      line(14, 20, 30, 20),
      circle(-14, 0, 3, true),
      circle(14, -20, 3, true),
      circle(14, 20, 3, true),
      line(-13, 0, 13, -18),
    ],
    description: 'Routes one input to either of two outputs.',
  },
  {
    kind: 'fuse',
    name: 'Fuse',
    category: 'Switching',
    keywords: ['protection', 'overcurrent', 'blow', 'safety'],
    refPrefix: 'F',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [{ key: 'ratedCurrent', label: 'Rated current', kind: 'value', unit: 'A', default: 1 }],
    shapes: [...leads(), rect(-20, -8, 40, 16, { radius: 3 }), line(-20, 0, 20, 0)],
    valueParam: 'ratedCurrent',
    valueUnit: 'A',
    description: 'Breaks the circuit permanently when current exceeds its rating.',
  },
  {
    kind: 'relay',
    name: 'Relay',
    category: 'Switching',
    keywords: ['coil', 'contacts', 'isolation', 'electromechanical'],
    refPrefix: 'K',
    pins: [
      { name: 'Coil +', position: p(-40, -20) },
      { name: 'Coil −', position: p(-40, 20) },
      { name: 'Common', position: p(40, 0) },
      { name: 'NC', position: p(40, -30) },
      { name: 'NO', position: p(40, 30) },
    ],
    params: [
      { key: 'coilResistance', label: 'Coil resistance', kind: 'value', unit: 'Ω', default: 120 },
      { key: 'pullInCurrent', label: 'Pull-in current', kind: 'value', unit: 'A', default: 0.03 },
    ],
    shapes: [
      line(-40, -20, -26, -20),
      line(-40, 20, -26, 20),
      rect(-26, -20, 18, 40, { radius: 2 }),
      line(-4, -30, -4, 30),
      line(40, 0, 20, 0),
      line(40, -30, 24, -30),
      line(40, 30, 24, 30),
      circle(20, 0, 3, true),
      circle(24, -30, 3, true),
      circle(24, 30, 3, true),
      line(20, 0, 24, -28),
    ],
    description:
      'A coil that pulls a mechanical switch over. Lets a small signal control a big load.',
  },

  // ─── Outputs ──────────────────────────────────────────────────────────────
  {
    kind: 'lamp',
    name: 'Lamp',
    category: 'Outputs',
    keywords: ['bulb', 'light', 'filament', 'incandescent'],
    refPrefix: 'LP',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'B', position: p(30, 0) },
    ],
    params: [
      { key: 'ratedVoltage', label: 'Rated voltage', kind: 'value', unit: 'V', default: 6 },
      { key: 'ratedPower', label: 'Rated power', kind: 'value', unit: 'W', default: 0.6 },
    ],
    shapes: [
      line(-30, 0, -16, 0),
      line(16, 0, 30, 0),
      circle(0, 0, 16),
      line(-11, -11, 11, 11),
      line(-11, 11, 11, -11),
    ],
    valueParam: 'ratedVoltage',
    valueUnit: 'V',
    description: 'Glows brighter with more power. Its filament resistance rises as it heats.',
  },
  {
    kind: 'motor',
    name: 'DC motor',
    category: 'Outputs',
    keywords: ['spin', 'shaft', 'load', 'rpm'],
    refPrefix: 'M',
    pins: [
      { name: '+', position: p(-30, 0) },
      { name: '−', position: p(30, 0) },
    ],
    params: [
      { key: 'resistance', label: 'Winding resistance', kind: 'value', unit: 'Ω', default: 8 },
      {
        key: 'backEmfConstant',
        label: 'Back-EMF constant',
        kind: 'value',
        unit: 'V·s/rad',
        default: 0.02,
        advanced: true,
      },
    ],
    shapes: [
      line(-30, 0, -18, 0),
      line(18, 0, 30, 0),
      circle(0, 0, 18),
      label(0, 5, 'M', 16, 'middle'),
    ],
    description: 'Spins up and draws less current as it goes — that is back-EMF at work.',
  },
  {
    kind: 'buzzer',
    name: 'Buzzer',
    category: 'Outputs',
    keywords: ['piezo', 'sound', 'beep', 'alarm'],
    refPrefix: 'BZ',
    pins: [
      { name: '+', position: p(-30, 0) },
      { name: '−', position: p(30, 0) },
    ],
    params: [
      { key: 'threshold', label: 'Turn-on voltage', kind: 'value', unit: 'V', default: 2 },
      { key: 'frequency', label: 'Tone', kind: 'value', unit: 'Hz', default: 2300 },
    ],
    shapes: [
      line(-30, 0, -16, 0),
      line(16, 0, 30, 0),
      path('M -16 -16 A 16 16 0 0 1 -16 16 Z', false),
      circle(0, 0, 16),
      line(-6, 0, 6, 0),
    ],
    description: 'Sounds when enough voltage appears across it.',
  },

  // ─── Digital ──────────────────────────────────────────────────────────────
  {
    kind: 'logicAnd',
    name: 'AND gate',
    category: 'Digital',
    keywords: ['logic', 'gate', 'boolean', '7408'],
    refPrefix: 'G',
    pins: [
      { name: 'A', position: p(-30, -10) },
      { name: 'B', position: p(-30, 10) },
      { name: 'Y', position: p(40, 0) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-30, -10, -20, -10),
      line(-30, 10, -20, 10),
      line(30, 0, 40, 0),
      path('M -20 -20 L 10 -20 A 20 20 0 0 1 10 20 L -20 20 Z'),
    ],
    description: 'Output is high only when every input is high.',
  },
  {
    kind: 'logicOr',
    name: 'OR gate',
    category: 'Digital',
    keywords: ['logic', 'gate', 'boolean', '7432'],
    refPrefix: 'G',
    pins: [
      { name: 'A', position: p(-30, -10) },
      { name: 'B', position: p(-30, 10) },
      { name: 'Y', position: p(40, 0) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-30, -10, -16, -10),
      line(-30, 10, -16, 10),
      line(30, 0, 40, 0),
      path('M -20 -20 Q -6 0 -20 20 Q 10 20 30 0 Q 10 -20 -20 -20 Z'),
    ],
    description: 'Output is high when any input is high.',
  },
  {
    kind: 'logicNot',
    name: 'NOT gate',
    category: 'Digital',
    keywords: ['inverter', 'logic', 'gate', 'complement'],
    refPrefix: 'G',
    pins: [
      { name: 'A', position: p(-30, 0) },
      { name: 'Y', position: p(40, 0) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-30, 0, -20, 0),
      line(34, 0, 40, 0),
      polyline([-20, -18, -20, 18, 26, 0], { closed: true }),
      circle(30, 0, 4),
    ],
    description: 'Flips its input: high becomes low, low becomes high.',
  },
  {
    kind: 'logicNand',
    name: 'NAND gate',
    category: 'Digital',
    keywords: ['logic', 'gate', 'universal', '7400'],
    refPrefix: 'G',
    pins: [
      { name: 'A', position: p(-30, -10) },
      { name: 'B', position: p(-30, 10) },
      { name: 'Y', position: p(40, 0) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-30, -10, -20, -10),
      line(-30, 10, -20, 10),
      line(34, 0, 40, 0),
      path('M -20 -20 L 6 -20 A 20 20 0 0 1 6 20 L -20 20 Z'),
      circle(30, 0, 4),
    ],
    description: 'AND followed by NOT. Any logic circuit can be built from these alone.',
  },
  {
    kind: 'logicNor',
    name: 'NOR gate',
    category: 'Digital',
    keywords: ['logic', 'gate', 'universal', '7402'],
    refPrefix: 'G',
    pins: [
      { name: 'A', position: p(-30, -10) },
      { name: 'B', position: p(-30, 10) },
      { name: 'Y', position: p(40, 0) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-30, -10, -16, -10),
      line(-30, 10, -16, 10),
      line(34, 0, 40, 0),
      path('M -20 -20 Q -6 0 -20 20 Q 6 20 26 0 Q 6 -20 -20 -20 Z'),
      circle(30, 0, 4),
    ],
    description: 'OR followed by NOT.',
  },
  {
    kind: 'logicXor',
    name: 'XOR gate',
    category: 'Digital',
    keywords: ['exclusive', 'logic', 'gate', 'parity', '7486'],
    refPrefix: 'G',
    pins: [
      { name: 'A', position: p(-30, -10) },
      { name: 'B', position: p(-30, 10) },
      { name: 'Y', position: p(40, 0) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-30, -10, -20, -10),
      line(-30, 10, -20, 10),
      line(30, 0, 40, 0),
      path('M -26 -20 Q -12 0 -26 20'),
      path('M -20 -20 Q -6 0 -20 20 Q 10 20 30 0 Q 10 -20 -20 -20 Z'),
    ],
    description: 'Output is high when exactly one input is high. The basis of binary addition.',
  },
  {
    kind: 'dFlipFlop',
    name: 'D flip-flop',
    category: 'Digital',
    keywords: ['register', 'memory', 'latch', 'clock', 'sequential'],
    refPrefix: 'FF',
    pins: [
      { name: 'D', position: p(-40, -20) },
      { name: 'CLK', position: p(-40, 20) },
      { name: 'Q', position: p(40, -20) },
      { name: 'Q̄', position: p(40, 20) },
    ],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [
      line(-40, -20, -30, -20),
      line(-40, 20, -30, 20),
      line(30, -20, 40, -20),
      line(30, 20, 40, 20),
      rect(-30, -32, 60, 64, { radius: 3 }),
      label(-20, -16, 'D', 11, 'start'),
      label(24, -16, 'Q', 11, 'end'),
      polyline([-30, 14, -22, 20, -30, 26]),
    ],
    description: 'Copies D to Q on each rising clock edge, and remembers it until the next.',
  },
  {
    kind: 'logicInput',
    name: 'Logic input',
    category: 'Digital',
    keywords: ['switch', 'high', 'low', '0', '1', 'toggle'],
    refPrefix: 'IN',
    pins: [{ name: 'Out', position: p(30, 0) }],
    params: [
      { key: 'value', label: 'High', kind: 'boolean', default: false },
      { key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 },
    ],
    shapes: [line(20, 0, 30, 0), rect(-20, -14, 40, 28, { radius: 4 })],
    description: 'A toggle producing a clean logic 0 or 1. Click it to switch.',
  },
  {
    kind: 'logicOutput',
    name: 'Logic probe',
    category: 'Digital',
    keywords: ['indicator', 'readout', 'high', 'low', 'monitor'],
    refPrefix: 'OUT',
    pins: [{ name: 'In', position: p(-30, 0) }],
    params: [{ key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 }],
    shapes: [line(-30, 0, -20, 0), rect(-20, -14, 40, 28, { radius: 4 })],
    description: 'Shows whether the node it touches is a logic 0 or 1.',
  },
  {
    kind: 'clock',
    name: 'Clock',
    category: 'Digital',
    keywords: ['oscillator', 'square', 'timing', 'pulse'],
    refPrefix: 'CLK',
    pins: [{ name: 'Out', position: p(30, 0) }],
    params: [
      { key: 'frequency', label: 'Frequency', kind: 'value', unit: 'Hz', default: 1000 },
      { key: 'supplyVoltage', label: 'Logic supply', kind: 'value', unit: 'V', default: 5 },
      {
        key: 'dutyCycle',
        label: 'Duty cycle',
        kind: 'number',
        default: 0.5,
        min: 0.01,
        max: 0.99,
        step: 0.01,
        advanced: true,
      },
    ],
    shapes: [
      line(20, 0, 30, 0),
      rect(-20, -14, 40, 28, { radius: 4 }),
      polyline([-14, 6, -14, -6, -6, -6, -6, 6, 2, 6, 2, -6, 10, -6, 10, 6, 14, 6]),
    ],
    valueParam: 'frequency',
    valueUnit: 'Hz',
    description: 'A free-running square wave for driving sequential logic.',
  },

  // ─── Instruments & connections ────────────────────────────────────────────
  {
    kind: 'ground',
    name: 'Ground',
    category: 'Instruments',
    keywords: ['gnd', '0v', 'earth', 'reference', 'common'],
    refPrefix: 'GND',
    pins: [{ name: 'GND', position: p(0, -20) }],
    params: [],
    shapes: [
      line(0, -20, 0, 0),
      line(-14, 0, 14, 0, 2),
      line(-9, 6, 9, 6, 2),
      line(-4, 12, 4, 12, 2),
    ],
    description: 'The 0 V reference every other voltage is measured against.',
  },
  {
    kind: 'netLabel',
    name: 'Net label',
    category: 'Instruments',
    keywords: ['name', 'net', 'connect', 'vcc', 'signal'],
    refPrefix: 'NET',
    pins: [{ name: 'Net', position: p(-20, 0) }],
    params: [
      {
        key: 'name',
        label: 'Net name',
        kind: 'text',
        default: 'VCC',
        hint: 'Labels sharing a name are connected, with no wire between them.',
      },
    ],
    shapes: [
      line(-20, 0, -8, 0),
      polyline([-8, -9, 26, -9, 32, 0, 26, 9, -8, 9], { closed: true }),
    ],
    valueParam: 'name',
    description: 'Joins nets by name instead of by wire. Keeps busy schematics readable.',
  },
  {
    kind: 'ammeter',
    name: 'Ammeter',
    category: 'Instruments',
    keywords: ['current', 'amps', 'measure', 'meter', 'series'],
    refPrefix: 'AM',
    pins: [
      { name: 'In', position: p(-30, 0) },
      { name: 'Out', position: p(30, 0) },
    ],
    params: [],
    shapes: [
      line(-30, 0, -16, 0),
      line(16, 0, 30, 0),
      circle(0, 0, 16),
      label(0, 5, 'A', 15, 'middle'),
    ],
    description: 'Measures current. Wire it in series, never across a source.',
  },
  {
    kind: 'voltmeter',
    name: 'Voltmeter',
    category: 'Instruments',
    keywords: ['volts', 'measure', 'meter', 'parallel', 'potential'],
    refPrefix: 'VM',
    pins: [
      { name: '+', position: p(-30, 0) },
      { name: '−', position: p(30, 0) },
    ],
    params: [
      {
        key: 'inputResistance',
        label: 'Input resistance',
        kind: 'value',
        unit: 'Ω',
        default: 1e7,
        advanced: true,
      },
    ],
    shapes: [
      line(-30, 0, -16, 0),
      line(16, 0, 30, 0),
      circle(0, 0, 16),
      label(0, 5, 'V', 15, 'middle'),
    ],
    description: 'Measures voltage. Connect it across the part you want to measure.',
  },
];

const BY_KIND = new Map(COMPONENT_LIBRARY.map((definition) => [definition.kind, definition]));

export function componentDefinition(kind: DeviceKind): ComponentDefinition | undefined {
  return BY_KIND.get(kind);
}

/** Throws for unknown kinds — used where a missing definition is a bug, not user input. */
export function requireDefinition(kind: DeviceKind): ComponentDefinition {
  const definition = BY_KIND.get(kind);
  if (!definition) throw new Error(`ElectroLab: no symbol defined for component kind "${kind}"`);
  return definition;
}

export const CATEGORY_ORDER: ComponentCategory[] = [
  'Passive',
  'Sources',
  'Semiconductors',
  'Switching',
  'Outputs',
  'Digital',
  'Instruments',
];

/** Default parameter set for a newly placed component. */
export function defaultParams(kind: DeviceKind): Record<string, ParamValue> {
  const definition = componentDefinition(kind);
  if (!definition) return {};
  const params: Record<string, ParamValue> = {};
  for (const parameter of definition.params) params[parameter.key] = parameter.default;
  return params;
}

/** Case-insensitive search over names, keywords and categories. */
export function searchComponents(query: string): ComponentDefinition[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return COMPONENT_LIBRARY;
  return COMPONENT_LIBRARY.filter((definition) => {
    if (definition.name.toLowerCase().includes(needle)) return true;
    if (definition.category.toLowerCase().includes(needle)) return true;
    if (definition.description.toLowerCase().includes(needle)) return true;
    return definition.keywords.some((keyword) => keyword.includes(needle));
  });
}
