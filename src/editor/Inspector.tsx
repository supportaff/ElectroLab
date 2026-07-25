import { clsx } from 'clsx';
import { useState } from 'react';
import { componentDefinition, type ParamDefinition } from '@/schematic/library';
import type { SchematicSymbol } from '@/schematic/types';
import { useEditor } from './store';
import { ValueField } from './ValueField';

/**
 * The property inspector.
 *
 * Parameters marked `advanced` start hidden. A beginner setting a resistor's
 * value should see one field, not eleven; the full model is one click away for
 * anyone who wants it.
 */
export function Inspector() {
  const selectedIds = useEditor((state) => state.selectedIds);
  const schematic = useEditor((state) => state.schematic);
  const symbols = schematic.symbols.filter((symbol) => selectedIds.includes(symbol.id));

  if (symbols.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-sm text-ink-muted">Nothing selected</p>
        <p className="max-w-[14rem] text-xs text-ink-faint">
          Click a component to change its value, or pick one from the palette to add it.
        </p>
      </div>
    );
  }

  if (symbols.length > 1) {
    return <MultiSelectionPanel count={symbols.length} />;
  }

  return <SymbolPanel symbol={symbols[0]} />;
}

function MultiSelectionPanel({ count }: { count: number }) {
  const rotateSelection = useEditor((state) => state.rotateSelection);
  const mirrorSelection = useEditor((state) => state.mirrorSelection);
  const deleteSelection = useEditor((state) => state.deleteSelection);

  return (
    <div className="p-3">
      <h2 className="text-sm font-semibold">{count} items selected</h2>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button className="btn" onClick={() => rotateSelection(1)}>
          Rotate
        </button>
        <button className="btn" onClick={mirrorSelection}>
          Mirror
        </button>
        <button className="btn text-danger" onClick={deleteSelection}>
          Delete
        </button>
      </div>
    </div>
  );
}

function SymbolPanel({ symbol }: { symbol: SchematicSymbol }) {
  const definition = componentDefinition(symbol.kind);
  const setParam = useEditor((state) => state.setParam);
  const updateSymbol = useEditor((state) => state.updateSymbol);
  const rotateSelection = useEditor((state) => state.rotateSelection);
  const mirrorSelection = useEditor((state) => state.mirrorSelection);
  const deleteSelection = useEditor((state) => state.deleteSelection);
  const [showAdvanced, setShowAdvanced] = useState(false);

  if (!definition) return null;

  const basic = definition.params.filter((parameter) => !parameter.advanced);
  const advanced = definition.params.filter((parameter) => parameter.advanced);

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-3 py-2.5">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold">{definition.name}</h2>
          <span className="chip">{definition.category}</span>
        </div>
        <p className="mt-1 text-xs leading-snug text-ink-muted">{definition.description}</p>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div>
          <label className="label" htmlFor="symbol-ref">
            Reference
          </label>
          <input
            id="symbol-ref"
            className="field mt-1"
            value={symbol.ref}
            onChange={(event) => updateSymbol(symbol.id, { ref: event.target.value })}
          />
        </div>

        {basic.map((parameter) => (
          <ParameterField
            key={parameter.key}
            parameter={parameter}
            symbol={symbol}
            onChange={(value) => setParam(symbol.id, parameter.key, value)}
          />
        ))}

        {advanced.length > 0 && (
          <div className="rounded-md border border-line">
            <button
              type="button"
              className="flex w-full items-center justify-between px-2.5 py-2 text-xs font-medium text-ink-muted hover:text-ink"
              onClick={() => setShowAdvanced((current) => !current)}
              aria-expanded={showAdvanced}
            >
              Advanced settings
              <svg
                viewBox="0 0 12 12"
                className={clsx('h-3 w-3 transition-transform', !showAdvanced && '-rotate-90')}
                fill="currentColor"
              >
                <path d="M6 8.5 2 4h8z" />
              </svg>
            </button>
            {showAdvanced && (
              <div className="space-y-3 border-t border-line p-2.5">
                {advanced.map((parameter) => (
                  <ParameterField
                    key={parameter.key}
                    parameter={parameter}
                    symbol={symbol}
                    onChange={(value) => setParam(symbol.id, parameter.key, value)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        <div>
          <span className="label">Pins</span>
          <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
            {definition.pins.map((pin, index) => (
              <li key={index} className="flex justify-between">
                <span>{pin.name}</span>
                <span className="font-mono text-ink-faint">{index + 1}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <footer className="flex flex-wrap gap-1.5 border-t border-line p-2">
        <button className="btn" onClick={() => rotateSelection(1)} title="Rotate (R)">
          Rotate
        </button>
        <button className="btn" onClick={mirrorSelection} title="Mirror (M)">
          Mirror
        </button>
        <label className="btn cursor-pointer">
          <input
            type="checkbox"
            className="mr-1"
            checked={!symbol.hideValue}
            onChange={(event) => updateSymbol(symbol.id, { hideValue: !event.target.checked })}
          />
          Value
        </label>
        <button className="btn ml-auto text-danger" onClick={deleteSelection} title="Delete (Del)">
          Delete
        </button>
      </footer>
    </div>
  );
}

function ParameterField({
  parameter,
  symbol,
  onChange,
}: {
  parameter: ParamDefinition;
  symbol: SchematicSymbol;
  onChange: (value: string | number | boolean) => void;
}) {
  const raw = symbol.params[parameter.key] ?? parameter.default;
  const fieldId = `param-${symbol.id}-${parameter.key}`;

  return (
    <div>
      <label className="label" htmlFor={fieldId}>
        {parameter.label}
      </label>

      <div className="mt-1">
        {parameter.kind === 'value' && (
          <ValueField
            id={fieldId}
            value={typeof raw === 'number' ? raw : Number(raw) || 0}
            unit={parameter.unit}
            onChange={onChange}
            min={parameter.min}
            max={parameter.max}
          />
        )}

        {parameter.kind === 'number' && (
          <div className="flex items-center gap-2">
            {parameter.min !== undefined && parameter.max !== undefined ? (
              <>
                <input
                  id={fieldId}
                  type="range"
                  className="flex-1 accent-[rgb(var(--accent))]"
                  min={parameter.min}
                  max={parameter.max}
                  step={parameter.step ?? 0.01}
                  value={Number(raw)}
                  onChange={(event) => onChange(Number(event.target.value))}
                />
                <span className="w-12 shrink-0 text-right text-xs tabular text-ink-muted">
                  {Number(raw).toFixed(parameter.step && parameter.step >= 1 ? 0 : 2)}
                </span>
              </>
            ) : (
              <input
                id={fieldId}
                type="number"
                className="field tabular"
                value={Number(raw)}
                step={parameter.step ?? 'any'}
                onChange={(event) => onChange(Number(event.target.value))}
              />
            )}
          </div>
        )}

        {parameter.kind === 'boolean' && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              id={fieldId}
              type="checkbox"
              checked={Boolean(raw)}
              onChange={(event) => onChange(event.target.checked)}
            />
            <span className="text-ink-muted">{raw ? 'Yes' : 'No'}</span>
          </label>
        )}

        {parameter.kind === 'select' && (
          <select
            id={fieldId}
            className="field"
            value={String(raw)}
            onChange={(event) => onChange(event.target.value)}
          >
            {parameter.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}

        {parameter.kind === 'text' && (
          <input
            id={fieldId}
            className="field"
            value={String(raw)}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </div>

      {parameter.hint && (
        <p className="mt-1 text-[11px] leading-snug text-ink-faint">{parameter.hint}</p>
      )}
    </div>
  );
}
