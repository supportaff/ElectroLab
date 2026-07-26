import { clsx } from 'clsx';
import { useMemo } from 'react';
import { useEditor } from '@/editor/store';
import { useSimulation } from '@/simulation/store';
import { explainCircuit } from './explain';
import { checkCircuit, sortFindings, type RuleFinding, type Severity } from './rules';

/**
 * The "why does this work?" panel.
 *
 * It answers two questions side by side: what is wrong with this circuit, and
 * what is this circuit doing. Both are derived from the schematic and the
 * simulation result, so they stay correct as the student edits.
 */
export function ExplainPanel() {
  const schematic = useEditor((state) => state.schematic);
  const select = useEditor((state) => state.select);
  const dc = useSimulation((state) => state.dc);

  const findings = useMemo(() => sortFindings(checkCircuit(schematic, dc)), [schematic, dc]);
  const explanation = useMemo(() => explainCircuit(schematic, dc), [schematic, dc]);

  if (schematic.symbols.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="max-w-xs text-xs text-ink-faint">
          Build something and ElectroLab will explain what it does — and tell you if anything is
          wrong.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full space-y-4 overflow-y-auto p-3">
      {findings.length > 0 && (
        <section>
          <h3 className="label mb-1.5">Checks</h3>
          <ul className="space-y-2">
            {findings.map((finding, index) => (
              <FindingCard
                key={`${finding.rule}-${index}`}
                finding={finding}
                onSelect={() => finding.symbolIds.length > 0 && select(finding.symbolIds)}
              />
            ))}
          </ul>
        </section>
      )}

      {explanation && (
        <section>
          <h3 className="label mb-1.5">What this circuit does</h3>
          <div className="panel p-3">
            <h4 className="text-sm font-semibold text-ink">{explanation.title}</h4>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">{explanation.summary}</p>

            <ol className="mt-3 space-y-3">
              {explanation.steps.map((step, index) => (
                <li key={index} className="border-l-2 border-line pl-3">
                  <p className="text-xs font-medium text-ink">{step.heading}</p>
                  {step.rule && (
                    <p className="mt-0.5 text-[11px] leading-snug text-ink-muted">{step.rule}</p>
                  )}
                  {step.working && (
                    <p className="mt-1 rounded bg-surface-2 px-2 py-1 font-mono text-[11px] leading-snug text-accent">
                      {step.working}
                    </p>
                  )}
                  {step.note && (
                    <p className="mt-1 text-[11px] italic leading-snug text-ink-faint">
                      {step.note}
                    </p>
                  )}
                </li>
              ))}
            </ol>

            {explanation.concepts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1">
                {explanation.concepts.map((concept) => (
                  <span key={concept} className="chip">
                    {concept.replace(/-/g, ' ')}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

const SEVERITY_STYLE: Record<Severity, { dot: string; label: string }> = {
  error: { dot: 'bg-danger', label: 'Error' },
  warning: { dot: 'bg-warn', label: 'Warning' },
  tip: { dot: 'bg-accent', label: 'Tip' },
};

function FindingCard({ finding, onSelect }: { finding: RuleFinding; onSelect: () => void }) {
  const style = SEVERITY_STYLE[finding.severity];

  return (
    <li>
      <button
        type="button"
        className="w-full rounded-md border border-line bg-surface-1 p-2.5 text-left transition-colors hover:border-ink-faint"
        onClick={onSelect}
        title={finding.symbolIds.length > 0 ? 'Select the affected components' : undefined}
      >
        <div className="flex items-center gap-1.5">
          <span className={clsx('h-2 w-2 shrink-0 rounded-full', style.dot)} aria-hidden="true" />
          <span className="sr-only">{style.label}:</span>
          <span className="text-xs font-medium text-ink">{finding.title}</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-ink-muted">{finding.message}</p>
        {finding.fix && (
          <p className="mt-1.5 flex gap-1.5 text-[11px] leading-snug text-ink">
            <span className="shrink-0 text-accent" aria-hidden="true">
              →
            </span>
            {finding.fix}
          </p>
        )}
      </button>
    </li>
  );
}
