import type { CheckResult, EvaluationInput, LessonTask, TaskCheck, TaskEvaluation } from './types';

/**
 * Grades a student's circuit against a task.
 *
 * Every failing check returns guidance rather than a verdict. "Not quite —
 * the output is 3.2 V, and you are aiming for 5 V" moves someone forward;
 * a red cross does not.
 */
export function evaluateTask(task: LessonTask, input: EvaluationInput): TaskEvaluation {
  const results = task.checks.map((check) => evaluateCheck(check, input));
  return { passed: results.every((result) => result.passed), results };
}

function evaluateCheck(check: TaskCheck, input: EvaluationInput): CheckResult {
  const { schematic, dc, errorCount, solved } = input;

  switch (check.kind) {
    case 'hasComponent': {
      const found = schematic.symbols.filter(
        (symbol) => symbol.kind === check.componentKind,
      ).length;
      const required = check.count ?? 1;
      return {
        label: check.label,
        passed: found >= required,
        detail:
          found >= required
            ? undefined
            : found === 0
              ? 'This component is not on the canvas yet.'
              : `Found ${found}, and ${required} are needed.`,
      };
    }

    case 'solves':
      return {
        label: check.label,
        passed: solved,
        detail: solved ? undefined : 'The circuit does not solve yet — check the Problems tab.',
      };

    case 'noErrors':
      return {
        label: check.label,
        passed: errorCount === 0,
        detail:
          errorCount === 0
            ? undefined
            : `There ${errorCount === 1 ? 'is 1 problem' : `are ${errorCount} problems`} to fix first.`,
      };

    case 'nodeVoltage': {
      if (!dc) return notRunYet(check.label);
      const value = check.net ? dc.netVoltages[check.net] : undefined;
      if (value === undefined) {
        return {
          label: check.label,
          passed: false,
          detail: check.net ? `There is no node called ${check.net}.` : 'No node found.',
        };
      }
      return compare(check.label, value, check.expected, check.tolerance, 'V');
    }

    case 'anyNodeVoltage': {
      if (!dc) return notRunYet(check.label);
      const values = Object.values(dc.netVoltages);
      const best = closestTo(values, check.expected);
      return compare(check.label, best, check.expected, check.tolerance, 'V');
    }

    case 'componentCurrent': {
      if (!dc) return notRunYet(check.label);
      const measurement = Object.values(dc.devices).find((device) => device.ref === check.ref);
      if (!measurement) {
        return {
          label: check.label,
          passed: false,
          detail: `There is no component called ${check.ref} in the circuit.`,
        };
      }
      return compare(
        check.label,
        Math.abs(measurement.current),
        Math.abs(check.expected),
        check.tolerance,
        'A',
      );
    }

    case 'anyCurrent': {
      if (!dc) return notRunYet(check.label);
      const values = Object.values(dc.devices).map((device) => Math.abs(device.current));
      const best = closestTo(values, Math.abs(check.expected));
      return compare(check.label, best, Math.abs(check.expected), check.tolerance, 'A');
    }

    case 'power': {
      if (!dc) return notRunYet(check.label);
      const passed = dc.totalPower <= check.maximum;
      return {
        label: check.label,
        passed,
        detail: passed
          ? undefined
          : `The circuit is drawing ${dc.totalPower.toFixed(3)} W, above the ${check.maximum} W limit.`,
      };
    }
  }
}

function notRunYet(label: string): CheckResult {
  return { label, passed: false, detail: 'Press Run to simulate the circuit first.' };
}

function closestTo(values: number[], target: number): number {
  if (values.length === 0) return Number.NaN;
  return values.reduce((best, value) =>
    Math.abs(value - target) < Math.abs(best - target) ? value : best,
  );
}

function compare(
  label: string,
  actual: number,
  expected: number,
  tolerance: number,
  unit: string,
): CheckResult {
  if (!Number.isFinite(actual)) {
    return { label, passed: false, detail: 'Nothing to measure yet.' };
  }
  const passed = Math.abs(actual - expected) <= tolerance;
  return {
    label,
    passed,
    detail: passed
      ? undefined
      : `Currently ${format(actual, unit)}, and the target is ${format(expected, unit)} (± ${format(tolerance, unit)}).`,
  };
}

function format(value: number, unit: string): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 1 || magnitude === 0) return `${value.toPrecision(3)} ${unit}`;
  if (magnitude >= 1e-3) return `${(value * 1e3).toPrecision(3)} m${unit}`;
  return `${(value * 1e6).toPrecision(3)} µ${unit}`;
}
