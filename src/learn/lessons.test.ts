import { describe, expect, it } from 'vitest';
import { runOperatingPoint } from '@engine/analysis/operatingPoint';
import { extractNetlist } from '@/schematic/netlist';
import { LESSONS, lessonById } from './lessons';

describe('lesson content', () => {
  it('has unique ids and resolvable prerequisites', () => {
    const ids = new Set(LESSONS.map((lesson) => lesson.id));
    expect(ids.size).toBe(LESSONS.length);
    for (const lesson of LESSONS) {
      for (const prerequisite of lesson.prerequisites) {
        expect(lessonById(prerequisite), `${lesson.id} requires ${prerequisite}`).toBeDefined();
      }
    }
  });

  it('every demo and starter circuit solves', () => {
    for (const lesson of LESSONS) {
      for (const block of lesson.blocks) {
        const circuit =
          block.kind === 'demo' ? block.circuit : block.kind === 'task' ? block.task.starter : null;
        if (!circuit) continue;
        const outcome = runOperatingPoint(extractNetlist(circuit).netlist);
        if (!outcome.ok) {
          throw new Error(
            `${lesson.id}: "${circuit.name}" does not solve — ${outcome.problems.map((p) => p.message).join('; ')}`,
          );
        }
      }
    }
  });

  it('every quiz has exactly one correct answer and feedback everywhere', () => {
    for (const lesson of LESSONS) {
      for (const block of lesson.blocks) {
        if (block.kind !== 'quiz') continue;
        const correct = block.question.options.filter((option) => option.correct);
        expect(correct, `${lesson.id}/${block.question.id}`).toHaveLength(1);
        for (const option of block.question.options) {
          expect(option.feedback, `${block.question.id}: "${option.text}"`).toBeTruthy();
        }
        expect(block.question.explanation.length).toBeGreaterThan(40);
      }
    }
  });

  it('every task has at least one check', () => {
    for (const lesson of LESSONS) {
      for (const block of lesson.blocks) {
        if (block.kind !== 'task') continue;
        expect(block.task.checks.length, `${lesson.id}/${block.task.id}`).toBeGreaterThan(0);
      }
    }
  });
});
