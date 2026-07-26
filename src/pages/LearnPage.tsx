import { clsx } from 'clsx';
import { Link } from 'react-router-dom';
import { LESSONS } from '@/learn/lessons';
import { useProgress } from '@/learn/progress';
import type { Difficulty } from '@/learn/types';

const DIFFICULTY_STYLE: Record<Difficulty, string> = {
  beginner: 'bg-ok/15 text-ok',
  intermediate: 'bg-warn/15 text-warn',
  advanced: 'bg-danger/15 text-danger',
};

/**
 * The lesson index.
 *
 * Prerequisites are shown rather than enforced. Someone arriving already
 * knowing Ohm's law should be able to jump straight to transistors; the
 * ordering is advice, not a gate.
 */
export function LearnPage() {
  const completedLessons = useProgress((state) => state.completedLessons);
  const reset = useProgress((state) => state.reset);
  const completed = new Set(completedLessons);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-6 py-10">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">
            Learn electronics by building it
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            Each lesson pairs a short explanation with a circuit you can take apart. Change a value,
            press Run, and see what happens — the point is to build intuition, not to memorise
            formulas.
          </p>
        </header>

        <div className="mt-6 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
            <div
              className="h-full rounded-full bg-accent transition-[width]"
              style={{ width: `${(completed.size / LESSONS.length) * 100}%` }}
            />
          </div>
          <span className="shrink-0 text-xs tabular text-ink-muted">
            {completed.size} of {LESSONS.length} done
          </span>
          {completed.size > 0 && (
            <button className="btn btn-ghost text-xs" onClick={reset}>
              Reset
            </button>
          )}
        </div>

        <ol className="mt-6 space-y-3">
          {LESSONS.map((lesson, index) => {
            const isComplete = completed.has(lesson.id);
            const missing = lesson.prerequisites.filter(
              (prerequisite) => !completed.has(prerequisite),
            );

            return (
              <li key={lesson.id}>
                <Link
                  to={`/learn/${lesson.id}`}
                  className="panel flex items-start gap-4 p-4 transition-colors hover:border-accent"
                >
                  <span
                    className={clsx(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-medium',
                      isComplete ? 'bg-ok text-white' : 'bg-surface-3 text-ink-muted',
                    )}
                    aria-hidden="true"
                  >
                    {isComplete ? '✓' : index + 1}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h2 className="text-sm font-semibold">{lesson.title}</h2>
                      <span
                        className={clsx(
                          'rounded-full px-2 py-0.5 text-[10px] font-medium',
                          DIFFICULTY_STYLE[lesson.difficulty],
                        )}
                      >
                        {lesson.difficulty}
                      </span>
                      <span className="text-[11px] text-ink-faint">{lesson.minutes} min</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-muted">{lesson.summary}</p>
                    {missing.length > 0 && (
                      <p className="mt-1.5 text-[11px] text-ink-faint">
                        Best after: {missing.join(', ')}
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
