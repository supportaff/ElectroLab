import { describe, expect, it } from 'vitest';
import { formatValue, parseValue } from './units';

describe('parseValue', () => {
  it('reads plain and exponent notation', () => {
    expect(parseValue('4700')).toBe(4700);
    expect(parseValue('-2.5')).toBe(-2.5);
    expect(parseValue('1e-3')).toBe(1e-3);
    expect(parseValue('.5')).toBe(0.5);
  });

  it('applies SI prefixes with conventional casing', () => {
    expect(parseValue('4.7k')).toBeCloseTo(4700, 9);
    expect(parseValue('2.2u')).toBeCloseTo(2.2e-6, 15);
    expect(parseValue('100n')).toBeCloseTo(1e-7, 15);
    // Unlike SPICE, `m` is milli and `M` is mega — the way students write them.
    expect(parseValue('5m')).toBeCloseTo(5e-3, 12);
    expect(parseValue('1M')).toBeCloseTo(1e6, 6);
    expect(parseValue('10meg')).toBeCloseTo(1e7, 6);
  });

  it('accepts the infix notation printed on components', () => {
    expect(parseValue('4k7')).toBeCloseTo(4700, 9);
    expect(parseValue('1R2')).toBeCloseTo(1.2, 12);
    expect(parseValue('2u2')).toBeCloseTo(2.2e-6, 15);
  });

  it('ignores trailing unit symbols and whitespace', () => {
    expect(parseValue(' 1 kΩ ')).toBeCloseTo(1000, 9);
    expect(parseValue('100nF')).toBeCloseTo(1e-7, 15);
    expect(parseValue('12 V')).toBe(12);
    expect(parseValue('1.5mH')).toBeCloseTo(1.5e-3, 12);
  });

  it('returns null for input it cannot understand', () => {
    expect(parseValue('')).toBeNull();
    expect(parseValue('abc')).toBeNull();
    expect(parseValue('12..3')).toBeNull();
    expect(parseValue('1qqqqqq')).toBeNull();
  });
});

describe('formatValue', () => {
  it('picks a readable SI prefix', () => {
    expect(formatValue(4700, { unit: 'Ω' })).toBe('4.7 kΩ');
    expect(formatValue(0.0000022, { unit: 'F' })).toBe('2.2 µF');
    expect(formatValue(1500000, { unit: 'Hz' })).toBe('1.5 MHz');
    expect(formatValue(0.005, { unit: 'A' })).toBe('5 mA');
  });

  it('handles zero, negatives and extremes', () => {
    expect(formatValue(0, { unit: 'V' })).toBe('0 V');
    expect(formatValue(-3.3, { unit: 'V' })).toBe('-3.3 V');
    expect(formatValue(Infinity, { unit: 'Ω' })).toBe('∞');
    expect(formatValue(1e20, { unit: 'Ω' })).toContain('e+');
  });

  it('round-trips through the parser', () => {
    for (const value of [1, 4700, 2.2e-6, 1e6, 0.033, 1e-11]) {
      const parsed = parseValue(formatValue(value, { precision: 6 }));
      expect(parsed).not.toBeNull();
      expect(parsed as number).toBeCloseTo(value, Math.max(0, -Math.log10(value) + 6));
    }
  });
});
