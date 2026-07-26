import { clsx } from 'clsx';
import { useMemo, useState } from 'react';
import {
  CATEGORY_ORDER,
  searchComponents,
  type ComponentCategory,
  type ComponentDefinition,
} from '@/schematic/library';
import { Shapes } from './ShapeView';
import { useEditor } from './store';

/**
 * The component palette.
 *
 * Clicking arms a component rather than starting a drag. Arming works on
 * touch, keyboards and mice alike, and it lets a student place five resistors
 * with five clicks instead of five drags — which is what building a circuit
 * actually involves.
 */
export function Palette() {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<ComponentCategory>>(new Set());
  const armComponent = useEditor((state) => state.armComponent);
  const placingKind = useEditor((state) => state.placingKind);

  const results = useMemo(() => searchComponents(query), [query]);
  const searching = query.trim().length > 0;

  const grouped = useMemo(() => {
    const map = new Map<ComponentCategory, ComponentDefinition[]>();
    for (const definition of results) {
      const list = map.get(definition.category) ?? [];
      list.push(definition);
      map.set(definition.category, list);
    }
    return map;
  }, [results]);

  const toggleCategory = (category: ComponentCategory) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });

  return (
    <div className="flex h-full flex-col border-r border-line bg-surface-1">
      <div className="border-b border-line p-2">
        <label className="sr-only" htmlFor="palette-search">
          Search components
        </label>
        <input
          id="palette-search"
          type="search"
          className="field"
          placeholder="Search components…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {results.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-ink-faint">
            Nothing matches “{query}”. Try “resistor”, “led” or “logic”.
          </p>
        )}

        {CATEGORY_ORDER.map((category) => {
          const items = grouped.get(category);
          if (!items || items.length === 0) return null;
          const isCollapsed = !searching && collapsed.has(category);

          return (
            <section key={category} className="mb-2">
              <button
                type="button"
                className="flex w-full items-center gap-1 rounded px-1 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted hover:text-ink"
                onClick={() => toggleCategory(category)}
                aria-expanded={!isCollapsed}
              >
                <svg
                  viewBox="0 0 12 12"
                  className={clsx('h-3 w-3 transition-transform', isCollapsed && '-rotate-90')}
                  fill="currentColor"
                >
                  <path d="M6 8.5 2 4h8z" />
                </svg>
                {category}
                <span className="ml-auto font-normal text-ink-faint">{items.length}</span>
              </button>

              {!isCollapsed && (
                <div className="grid grid-cols-2 gap-1 pt-1">
                  {items.map((definition) => (
                    <button
                      key={definition.kind}
                      type="button"
                      title={definition.description}
                      onClick={() =>
                        armComponent(placingKind === definition.kind ? null : definition.kind)
                      }
                      className={clsx(
                        'group flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors',
                        placingKind === definition.kind
                          ? 'border-accent bg-accent/10'
                          : 'border-transparent hover:border-line hover:bg-surface-2',
                      )}
                    >
                      <Thumbnail definition={definition} />
                      <span className="text-[10px] leading-tight text-ink-muted group-hover:text-ink">
                        {definition.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {placingKind && (
        <div className="border-t border-line bg-accent/10 px-3 py-2 text-[11px] text-ink-muted">
          Click the canvas to place. Hold <kbd className="font-mono">Shift</kbd> to place several.
        </div>
      )}
    </div>
  );
}

/** A small preview of a symbol, auto-fitted to the tile. */
function Thumbnail({ definition }: { definition: ComponentDefinition }) {
  return (
    <svg
      viewBox="-46 -40 92 80"
      className="h-9 w-full text-ink-muted group-hover:text-ink"
      stroke="currentColor"
      fill="none"
      aria-hidden="true"
    >
      <Shapes shapes={definition.shapes} />
    </svg>
  );
}
