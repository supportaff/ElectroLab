import { clsx } from 'clsx';
import { useState } from 'react';
import { useSimulation } from '@/simulation/store';
import { BodePlotter } from './BodePlotter';
import { LogicAnalyzer } from './LogicAnalyzer';
import { Multimeter } from './Multimeter';
import { Oscilloscope } from './Oscilloscope';

type Tab = 'meters' | 'scope' | 'bode' | 'logic' | 'problems';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'meters', label: 'Meters' },
  { id: 'scope', label: 'Oscilloscope' },
  { id: 'bode', label: 'Frequency' },
  { id: 'logic', label: 'Logic' },
];

/** The instrument bench along the bottom of the lab. */
export function InstrumentPanel({
  collapsed,
  onToggleCollapsed,
}: {
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const [tab, setTab] = useState<Tab>('meters');
  const problems = useSimulation((state) => state.problems);
  const warnings = useSimulation((state) => state.warnings);
  const issueCount = problems.length + warnings.length;

  return (
    <section
      className="flex min-h-0 flex-col border-t border-line bg-surface-1"
      aria-label="Instruments"
    >
      <div className="flex items-center gap-0.5 border-b border-line px-2">
        <div role="tablist" aria-label="Instrument" className="flex">
          {TABS.map((entry) => (
            <button
              key={entry.id}
              role="tab"
              aria-selected={tab === entry.id && !collapsed}
              className={clsx(
                'border-b-2 px-3 py-1.5 text-xs transition-colors',
                tab === entry.id && !collapsed
                  ? 'border-accent font-medium text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink',
              )}
              onClick={() => {
                setTab(entry.id);
                if (collapsed) onToggleCollapsed();
              }}
            >
              {entry.label}
            </button>
          ))}
          <button
            role="tab"
            aria-selected={tab === 'problems' && !collapsed}
            className={clsx(
              'flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-xs transition-colors',
              tab === 'problems' && !collapsed
                ? 'border-accent font-medium text-ink'
                : 'border-transparent text-ink-muted hover:text-ink',
            )}
            onClick={() => {
              setTab('problems');
              if (collapsed) onToggleCollapsed();
            }}
          >
            Problems
            {issueCount > 0 && (
              <span
                className={clsx(
                  'rounded-full px-1.5 text-[10px] font-medium',
                  problems.length > 0 ? 'bg-danger/15 text-danger' : 'bg-warn/15 text-warn',
                )}
              >
                {issueCount}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-icon ml-auto"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? 'Show instruments' : 'Hide instruments'}
          title={collapsed ? 'Show instruments' : 'Hide instruments'}
        >
          <svg
            viewBox="0 0 16 16"
            className={clsx('h-4 w-4 transition-transform', collapsed && 'rotate-180')}
            fill="currentColor"
          >
            <path d="M8 10.5 3.5 6h9z" />
          </svg>
        </button>
      </div>

      {!collapsed && (
        <div className="min-h-0 flex-1 overflow-hidden" role="tabpanel">
          {tab === 'meters' && <Multimeter />}
          {tab === 'scope' && <Oscilloscope />}
          {tab === 'bode' && <BodePlotter />}
          {tab === 'logic' && <LogicAnalyzer />}
          {tab === 'problems' && <ProblemList />}
        </div>
      )}
    </section>
  );
}

function ProblemList() {
  const problems = useSimulation((state) => state.problems);
  const warnings = useSimulation((state) => state.warnings);

  if (problems.length === 0 && warnings.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <p className="text-xs text-ink-faint">No problems. The circuit solves cleanly.</p>
      </div>
    );
  }

  return (
    <ul className="h-full space-y-2 overflow-auto p-3">
      {problems.map((problem, index) => (
        <li key={`p${index}`} className="flex gap-2 text-xs leading-snug">
          <span className="mt-0.5 shrink-0 text-danger" aria-hidden="true">
            ●
          </span>
          <div>
            <p className="text-ink">{problem.message}</p>
            <p className="mt-0.5 font-mono text-[10px] text-ink-faint">{problem.code}</p>
          </div>
        </li>
      ))}
      {warnings.map((warning, index) => (
        <li key={`w${index}`} className="flex gap-2 text-xs leading-snug">
          <span className="mt-0.5 shrink-0 text-warn" aria-hidden="true">
            ●
          </span>
          <p className="text-ink-muted">{warning}</p>
        </li>
      ))}
    </ul>
  );
}
