import { clsx } from 'clsx';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Canvas } from '@/editor/Canvas';
import { useEditor } from '@/editor/store';
import { Multimeter } from '@/instruments/Multimeter';
import { SimulationBar } from '@/instruments/SimulationBar';
import { evaluateTask } from '@/learn/evaluate';
import { LESSONS, lessonById } from '@/learn/lessons';
import { useProgress } from '@/learn/progress';
import { checkCircuit } from '@/learn/rules';
import type { LessonBlock, LessonTask, QuizQuestion, TaskEvaluation } from '@/learn/types';
import { extractNetlist } from '@/schematic/netlist';
import { useCanvasOverlay, useLiveSimulation, useTransientPlayback } from '@/simulation/hooks';
import { useSimulation } from '@/simulation/store';

/**
 * A lesson with a working lab beside it.
 *
 * Reading about a voltage divider and experimenting with one should not be two
 * separate activities in two separate places. Every demo loads into the canvas
 * on the right, and tasks are checked against whatever the student has actually
 * built there.
 */
export function LessonPage() {
  const { lessonId } = useParams<{ lessonId: string }>();
  const lesson = lessonId ? lessonById(lessonId) : undefined;
  const navigate = useNavigate();

  const completeLesson = useProgress((state) => state.completeLesson);
  const isComplete = useProgress((state) =>
    lesson ? state.completedLessons.includes(lesson.id) : false,
  );

  useLiveSimulation();
  useTransientPlayback();
  const overlay = useCanvasOverlay();

  if (!lesson) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-ink-muted">That lesson does not exist.</p>
        <Link to="/learn" className="btn">
          Back to lessons
        </Link>
      </div>
    );
  }

  const index = LESSONS.findIndex((entry) => entry.id === lesson.id);
  const next = LESSONS[index + 1];

  return (
    <div className="flex h-full">
      <article className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-6 py-8">
          <Link to="/learn" className="text-xs text-ink-muted hover:text-ink">
            ← All lessons
          </Link>

          <h1 className="mt-3 text-2xl font-semibold tracking-tight">{lesson.title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">{lesson.summary}</p>

          <div className="mt-8 space-y-5">
            {lesson.blocks.map((block, blockIndex) => (
              <Block key={blockIndex} block={block} />
            ))}
          </div>

          <footer className="mt-10 flex flex-wrap items-center gap-3 border-t border-line pt-6">
            <button
              className={clsx('btn', isComplete ? 'text-ok' : 'btn-primary')}
              onClick={() => completeLesson(lesson.id)}
              disabled={isComplete}
            >
              {isComplete ? '✓ Completed' : 'Mark as complete'}
            </button>
            {next && (
              <button className="btn" onClick={() => navigate(`/learn/${next.id}`)}>
                Next: {next.title} →
              </button>
            )}
          </footer>
        </div>
      </article>

      <aside className="flex w-[46%] min-w-[24rem] shrink-0 flex-col border-l border-line">
        <div className="min-h-0 flex-1">
          <Canvas overlay={overlay} />
        </div>
        <SimulationBar />
        <div className="h-56 shrink-0 overflow-hidden border-t border-line bg-surface-1">
          <Multimeter />
        </div>
      </aside>
    </div>
  );
}

function Block({ block }: { block: LessonBlock }) {
  const loadSchematic = useEditor((state) => state.loadSchematic);
  const setMode = useSimulation((state) => state.setMode);

  switch (block.kind) {
    case 'heading':
      return <h2 className="pt-2 text-base font-semibold">{block.text}</h2>;

    case 'prose':
      return <p className="text-sm leading-relaxed text-ink-muted">{renderInline(block.text)}</p>;

    case 'list':
      return block.ordered ? (
        <ol className="ml-5 list-decimal space-y-2 text-sm leading-relaxed text-ink-muted">
          {block.items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ol>
      ) : (
        <ul className="ml-5 list-disc space-y-2 text-sm leading-relaxed text-ink-muted">
          {block.items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ul>
      );

    case 'formula':
      return (
        <figure className="rounded-md border border-line bg-surface-2 px-4 py-3">
          <p className="text-center font-mono text-sm text-ink">{block.expression}</p>
          {block.caption && (
            <figcaption className="mt-1.5 text-center text-[11px] text-ink-faint">
              {block.caption}
            </figcaption>
          )}
        </figure>
      );

    case 'callout': {
      const tone = {
        note: 'border-l-accent bg-accent/5',
        warning: 'border-l-warn bg-warn/5',
        insight: 'border-l-ok bg-ok/5',
      }[block.tone];
      return (
        <aside className={clsx('rounded-r-md border-l-4 px-4 py-3', tone)}>
          {block.title && <p className="text-sm font-semibold text-ink">{block.title}</p>}
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">{renderInline(block.text)}</p>
        </aside>
      );
    }

    case 'demo':
      return (
        <div className="panel p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-medium text-ink">{block.circuit.name}</p>
            <button
              className="btn btn-primary text-xs"
              onClick={() => {
                loadSchematic(block.circuit);
                setMode('live');
              }}
            >
              Load into the lab
            </button>
          </div>
          {block.caption && (
            <p className="mt-2 text-[11px] leading-snug text-ink-muted">{block.caption}</p>
          )}
        </div>
      );

    case 'task':
      return <TaskCard task={block.task} />;

    case 'quiz':
      return <QuizCard question={block.question} />;
  }
}

function TaskCard({ task }: { task: LessonTask }) {
  const loadSchematic = useEditor((state) => state.loadSchematic);
  const schematic = useEditor((state) => state.schematic);
  const dc = useSimulation((state) => state.dc);
  const status = useSimulation((state) => state.status);
  const runDc = useSimulation((state) => state.runDc);
  const setMode = useSimulation((state) => state.setMode);
  const completeTask = useProgress((state) => state.completeTask);
  const isComplete = useProgress((state) => state.completedTasks.includes(task.id));

  const [evaluation, setEvaluation] = useState<TaskEvaluation | null>(null);
  const [showHint, setShowHint] = useState(false);

  const check = async () => {
    // Always solve fresh: the student may have edited since the last run.
    const { netlist } = extractNetlist(schematic);
    setMode('live');
    await runDc(netlist);

    const latest = useSimulation.getState();
    const findings = checkCircuit(schematic, latest.dc);
    const result = evaluateTask(task, {
      schematic,
      dc: latest.dc,
      errorCount: findings.filter((finding) => finding.severity === 'error').length,
      solved: latest.status === 'ready' && latest.dc !== null,
    });

    setEvaluation(result);
    if (result.passed) completeTask(task.id);
  };

  return (
    <section className="rounded-md border border-accent/40 bg-accent/5 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">
          Your turn {isComplete && <span className="text-ok">✓</span>}
        </h3>
        {task.starter && (
          <button
            className="btn text-xs"
            onClick={() => {
              loadSchematic(task.starter!);
              setMode('live');
            }}
          >
            Load starter
          </button>
        )}
      </div>

      <p className="mt-2 text-sm leading-relaxed text-ink-muted">{task.instruction}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-primary text-xs" onClick={check} disabled={status === 'running'}>
          {status === 'running' ? 'Checking…' : 'Check my work'}
        </button>
        {task.hint && (
          <button className="btn btn-ghost text-xs" onClick={() => setShowHint((s) => !s)}>
            {showHint ? 'Hide hint' : 'Show hint'}
          </button>
        )}
      </div>

      {showHint && task.hint && (
        <p className="mt-2 rounded bg-surface-2 px-3 py-2 text-[11px] leading-snug text-ink-muted">
          {task.hint}
        </p>
      )}

      {evaluation && (
        <div className="mt-3 space-y-1.5">
          {evaluation.results.map((result, index) => (
            <div key={index} className="flex items-start gap-2 text-[11px] leading-snug">
              <span
                className={clsx('shrink-0 font-medium', result.passed ? 'text-ok' : 'text-warn')}
                aria-hidden="true"
              >
                {result.passed ? '✓' : '○'}
              </span>
              <div>
                <span className={result.passed ? 'text-ink-muted' : 'text-ink'}>
                  {result.label}
                </span>
                {result.detail && <p className="text-ink-faint">{result.detail}</p>}
              </div>
            </div>
          ))}
          {evaluation.passed && (
            <p className="pt-1 text-xs font-medium text-ok">That is it exactly — well done.</p>
          )}
        </div>
      )}

      {dc === null && evaluation === null && (
        <p className="mt-2 text-[11px] text-ink-faint">
          Build it on the canvas to the right, then press Check.
        </p>
      )}
    </section>
  );
}

function QuizCard({ question }: { question: QuizQuestion }) {
  const recordAnswer = useProgress((state) => state.recordAnswer);
  const previous = useProgress((state) => state.answeredQuestions[question.id]);
  const [selected, setSelected] = useState<number | null>(previous ?? null);

  const answered = selected !== null;

  return (
    <section className="panel p-4">
      <h3 className="text-sm font-semibold">{question.prompt}</h3>

      <ul className="mt-3 space-y-1.5">
        {question.options.map((option, index) => {
          const isSelected = selected === index;
          const reveal = answered && (isSelected || option.correct);

          return (
            <li key={index}>
              <button
                type="button"
                className={clsx(
                  'w-full rounded-md border px-3 py-2 text-left text-xs transition-colors',
                  !answered && 'border-line hover:border-accent hover:bg-surface-2',
                  answered && option.correct && 'border-ok bg-ok/10',
                  answered && isSelected && !option.correct && 'border-danger bg-danger/10',
                  answered && !isSelected && !option.correct && 'border-line opacity-50',
                )}
                onClick={() => {
                  if (answered) return;
                  setSelected(index);
                  recordAnswer(question.id, index);
                }}
                disabled={answered}
              >
                <span className="font-medium text-ink">{option.text}</span>
                {reveal && option.feedback && (
                  <span className="mt-1 block text-[11px] leading-snug text-ink-muted">
                    {option.feedback}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {answered && (
        <p className="mt-3 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-muted">
          {question.explanation}
        </p>
      )}
    </section>
  );
}

/**
 * Renders the light markdown lesson text uses: `**bold**` and `*italic*`.
 *
 * A full markdown parser would be a dependency and a rendering surface for two
 * formatting marks. The bold pattern is matched first, so the emphasis pattern
 * cannot mistake the inner pair of asterisks in `**bold**` for italics.
 */
function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={index} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) {
      return (
        <em key={index} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={index}>{part}</span>;
  });
}
