/**
 * SI value parsing and formatting.
 *
 * Students type values the way they are written on a component: `4k7`, `2.2u`,
 * `10meg`, `100nF`, `1M`. Unlike SPICE — where `M` means milli and trips
 * everyone up — ElectroLab uses conventional SI casing: `m` is milli and `M`
 * is mega. `meg` is accepted too so SPICE netlists still import correctly.
 */

const PREFIXES: Record<string, number> = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
};

/** Ordered largest-first so formatting picks the most readable prefix. */
const FORMAT_STEPS: Array<{ factor: number; symbol: string }> = [
  { factor: 1e12, symbol: 'T' },
  { factor: 1e9, symbol: 'G' },
  { factor: 1e6, symbol: 'M' },
  { factor: 1e3, symbol: 'k' },
  { factor: 1, symbol: '' },
  { factor: 1e-3, symbol: 'm' },
  { factor: 1e-6, symbol: 'µ' },
  { factor: 1e-9, symbol: 'n' },
  { factor: 1e-12, symbol: 'p' },
  { factor: 1e-15, symbol: 'f' },
];

/**
 * Parses an engineering-notation string into a number.
 * Returns `null` when the text cannot be understood, so callers can keep the
 * user's raw text in the input and show a validation hint instead of
 * silently substituting a wrong value.
 *
 * Accepted forms: `4700`, `4.7k`, `4k7`, `-2.2e-3`, `10meg`, `100 nF`, `1MΩ`.
 */
export function parseValue(input: string): number | null {
  const text = input.trim().replace(/\s+/g, '').replace(/,/g, '');
  if (text === '') return null;

  // Plain number, optionally in exponent form.
  const plain = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
  if (plain.test(text)) return Number(text);

  // `meg` is checked before single-letter prefixes so `10meg` is not read as milli.
  const megMatch = /^([+-]?(?:\d+\.?\d*|\.\d+))meg([a-zA-ZΩ°µμ]*)$/.exec(text);
  if (megMatch) return Number(megMatch[1]) * 1e6;

  // Infix form used on component bodies and schematics: 4k7 = 4.7k, 1R2 = 1.2.
  const infix = /^([+-]?\d+)([fpnuµμmkKMGTR])(\d+)$/.exec(text);
  if (infix) {
    const [, whole, prefix, fraction] = infix;
    const multiplier = prefix === 'R' ? 1 : PREFIXES[prefix];
    if (multiplier === undefined) return null;
    const sign = whole.startsWith('-') ? -1 : 1;
    const magnitude = Math.abs(Number(whole)) + Number(`0.${fraction}`);
    return sign * magnitude * multiplier;
  }

  // Suffix form: number, optional prefix, optional unit letters we can ignore.
  const suffix =
    /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([fpnuµμmkKMGTR]?)([a-zA-ZΩ°%]*)$/.exec(text);
  if (suffix) {
    const [, numberPart, prefix, unitPart] = suffix;
    // Guard against `1man` and similar noise: the trailing unit must look like one.
    if (unitPart.length > 4) return null;
    const multiplier = prefix === '' || prefix === 'R' ? 1 : PREFIXES[prefix];
    if (multiplier === undefined) return null;
    return Number(numberPart) * multiplier;
  }

  return null;
}

export interface FormatOptions {
  /** Unit symbol appended after the prefix, e.g. `V`, `Ω`, `F`. */
  unit?: string;
  /** Significant digits to show. Defaults to 4. */
  precision?: number;
  /** Include a space between the number and the unit. Defaults to true. */
  space?: boolean;
}

/**
 * Formats a number using engineering notation with an SI prefix.
 * Values outside the femto-to-tera range fall back to exponent notation rather
 * than printing an absurd string of zeros.
 */
export function formatValue(value: number, options: FormatOptions = {}): string {
  const { unit = '', precision = 4, space = true } = options;
  const separator = space ? ' ' : '';

  if (!Number.isFinite(value)) {
    return value > 0 ? '∞' : value < 0 ? '-∞' : 'NaN';
  }
  if (value === 0) return `0${unit ? separator + unit : ''}`;

  const magnitude = Math.abs(value);
  if (magnitude >= 1e15 || magnitude < 1e-15) {
    return `${value.toExponential(Math.max(0, precision - 1))}${unit ? separator + unit : ''}`;
  }

  const step = FORMAT_STEPS.find((candidate) => magnitude >= candidate.factor) ?? FORMAT_STEPS[4];
  const scaled = value / step.factor;
  const digits = Math.max(0, precision - Math.max(1, Math.floor(Math.log10(Math.abs(scaled))) + 1));
  const text = trimZeros(scaled.toFixed(digits));
  const symbol = step.symbol + unit;
  return symbol ? `${text}${separator}${symbol}` : text;
}

function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
}

/** Formats seconds with a sensible time prefix (`1.5 ms`, `20 µs`). */
export function formatTime(seconds: number, precision = 4): string {
  return formatValue(seconds, { unit: 's', precision });
}

/** Formats hertz (`1.5 kHz`, `440 Hz`). */
export function formatFrequency(hertz: number, precision = 4): string {
  return formatValue(hertz, { unit: 'Hz', precision });
}

/** Round-trips a value through the formatter for display in editable fields. */
export function formatForInput(value: number): string {
  return formatValue(value, { precision: 6, space: false });
}
