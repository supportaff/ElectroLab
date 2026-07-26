import { describe, expect, it } from 'vitest';
import { runOperatingPoint } from '@engine/analysis/operatingPoint';
import { extractNetlist } from '@/schematic/netlist';
import { checkCircuit } from '@/learn/rules';
import { EXAMPLE_CIRCUITS, ledCircuit, parallelResistors, voltageDivider } from './circuits';

/**
 * Every shipped example must solve.
 *
 * These circuits are the first thing a new user opens, and they are wired by
 * hand in code — a coordinate typo would produce a schematic that looks right
 * but has a wire ending one grid square short. Solving them here is what keeps
 * that from reaching anybody.
 */
describe('example circuits', () => {
  it.each(EXAMPLE_CIRCUITS.map((example) => [example.id, example] as const))(
    '%s builds a solvable circuit',
    (_id, example) => {
      const schematic = example.build();
      const { netlist } = extractNetlist(schematic);
      const outcome = runOperatingPoint(netlist);

      if (!outcome.ok) {
        throw new Error(
          `${example.title} failed to solve: ${outcome.problems.map((p) => p.message).join('; ')}`,
        );
      }
      expect(Object.keys(outcome.data.devices).length).toBeGreaterThan(0);
    },
  );

  it.each(EXAMPLE_CIRCUITS.map((example) => [example.id, example] as const))(
    '%s passes the rule checker with no errors',
    (_id, example) => {
      const findings = checkCircuit(example.build());
      const errors = findings.filter((finding) => finding.severity === 'error');
      if (errors.length > 0) {
        throw new Error(
          `${example.title} has rule errors: ${errors.map((e) => `${e.rule}: ${e.message}`).join(' | ')}`,
        );
      }
      expect(errors).toHaveLength(0);
    },
  );

  it('gives the divider its textbook answer', () => {
    const { netlist } = extractNetlist(voltageDivider());
    const outcome = runOperatingPoint(netlist);
    if (!outcome.ok) throw new Error('divider did not solve');

    // 9 V over 1 kΩ + 2 kΩ leaves 6 V on the midpoint.
    const voltages = Object.values(outcome.data.netVoltages);
    expect(voltages.some((value) => Math.abs(value - 6) < 1e-6)).toBe(true);
  });

  it('runs the LED at a sensible current', () => {
    const { netlist } = extractNetlist(ledCircuit());
    const outcome = runOperatingPoint(netlist);
    if (!outcome.ok) throw new Error('LED circuit did not solve');

    const led = Object.values(outcome.data.devices).find((device) => device.ref === 'LED1');
    expect(led).toBeDefined();
    // 5 V minus about 1.8 V across 220 Ω is roughly 15 mA.
    expect(led!.current).toBeGreaterThan(0.008);
    expect(led!.current).toBeLessThan(0.025);
    expect(led!.warning).toBeUndefined();
  });

  it('divides current between parallel branches', () => {
    const { netlist } = extractNetlist(parallelResistors());
    const outcome = runOperatingPoint(netlist);
    if (!outcome.ok) throw new Error('parallel circuit did not solve');

    const find = (ref: string) =>
      Object.values(outcome.data.devices).find((device) => device.ref === ref)!;

    // 12 V across 100 Ω, 220 Ω and 470 Ω.
    expect(Math.abs(find('R1').current)).toBeCloseTo(0.12, 4);
    expect(Math.abs(find('R2').current)).toBeCloseTo(12 / 220, 4);
    expect(Math.abs(find('R3').current)).toBeCloseTo(12 / 470, 4);
  });
});
