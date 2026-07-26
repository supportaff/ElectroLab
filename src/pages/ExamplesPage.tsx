import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useEditor } from '@/editor/store';
import { Shapes } from '@/editor/ShapeView';
import { SymbolView } from '@/editor/SymbolView';
import { EXAMPLE_CIRCUITS, type ExampleCircuit } from '@/examples/circuits';
import { boundsOf } from '@/schematic/geometry';
import { symbolPinPositions } from '@/schematic/netlist';
import { useSimulation } from '@/simulation/store';

const CATEGORIES = ['All', 'Fundamentals', 'AC & filters', 'Semiconductors', 'Power', 'Digital'];

/** A gallery of ready-made circuits, each one click away from the lab. */
export function ExamplesPage() {
  const [category, setCategory] = useState('All');
  const loadSchematic = useEditor((state) => state.loadSchematic);
  const setMode = useSimulation((state) => state.setMode);
  const navigate = useNavigate();

  const visible = useMemo(
    () =>
      category === 'All'
        ? EXAMPLE_CIRCUITS
        : EXAMPLE_CIRCUITS.filter((example) => example.category === category),
    [category],
  );

  const open = (example: ExampleCircuit) => {
    loadSchematic(example.build());
    setMode('live');
    navigate('/lab');
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl px-6 py-10">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Example circuits</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
            Working circuits to open, run and take apart. Every one of them is wired up and ready to
            simulate — change a value and watch what it does to everything else.
          </p>
        </header>

        <div className="mt-6 flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
          {CATEGORIES.map((entry) => (
            <button
              key={entry}
              className={`btn text-xs ${category === entry ? 'btn-primary' : ''}`}
              onClick={() => setCategory(entry)}
              aria-pressed={category === entry}
            >
              {entry}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((example) => (
            <button
              key={example.id}
              className="panel group flex flex-col overflow-hidden text-left transition-colors hover:border-accent"
              onClick={() => open(example)}
            >
              <Preview example={example} />
              <div className="flex-1 p-3">
                <h2 className="text-sm font-semibold">{example.title}</h2>
                <p className="mt-1 text-xs leading-snug text-ink-muted">{example.summary}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {example.concepts.slice(0, 3).map((concept) => (
                    <span key={concept} className="chip">
                      {concept.replace(/-/g, ' ')}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * A thumbnail rendered from the circuit itself.
 *
 * Auto-fitting the viewBox to the schematic's own bounds means a new example
 * never needs a hand-drawn preview image that could fall out of step with it.
 */
function Preview({ example }: { example: ExampleCircuit }) {
  const schematic = useMemo(() => example.build(), [example]);

  const viewBox = useMemo(() => {
    const points = [
      ...schematic.symbols.flatMap((symbol) => symbolPinPositions(symbol)),
      ...schematic.wires.flatMap((wire) => wire.points),
    ];
    const bounds = boundsOf(points);
    if (!bounds) return '-100 -100 200 200';
    const padding = 60;
    return `${bounds.x - padding} ${bounds.y - padding} ${bounds.width + padding * 2} ${bounds.height + padding * 2}`;
  }, [schematic]);

  return (
    <div className="border-b border-line bg-surface-0 p-2">
      <svg viewBox={viewBox} className="h-28 w-full" aria-hidden="true">
        <g>
          {schematic.wires.map((wire) => (
            <polyline
              key={wire.id}
              points={wire.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              className="stroke-ink-faint"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ))}
        </g>
        {schematic.symbols.map((symbol) => (
          <SymbolView key={symbol.id} symbol={symbol} showPins={false} showLabels={false} />
        ))}
      </svg>
    </div>
  );
}

/** Re-exported so the palette and the gallery stay visually identical. */
export { Shapes };
