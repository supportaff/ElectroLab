import { Link } from 'react-router-dom';
import { useEditor } from './store';
import { ledCircuit } from '@/examples/circuits';
import { useSimulation } from '@/simulation/store';

/**
 * What a first-time user sees instead of an empty grid.
 *
 * A blank canvas with a palette beside it is a reasonable interface for
 * someone who already knows what they are doing, and an intimidating one for
 * everybody else. This offers the three things a newcomer might actually want,
 * and gets out of the way the moment anything is placed.
 */
export function EmptyCanvasHint() {
  const loadSchematic = useEditor((state) => state.loadSchematic);
  const armComponent = useEditor((state) => state.armComponent);
  const setMode = useSimulation((state) => state.setMode);

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
      <div className="pointer-events-auto max-w-md animate-fade-in rounded-lg border border-line bg-surface-1/95 p-6 text-center shadow-panel">
        <h2 className="text-base font-semibold">Build your first circuit</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
          Pick a component from the palette and click the canvas to place it. Draw wires between
          pins, then press Run to see the voltages and currents appear.
        </p>

        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            className="btn btn-primary"
            onClick={() => {
              loadSchematic(ledCircuit());
              setMode('live');
            }}
          >
            Open a working example
          </button>
          <button className="btn" onClick={() => armComponent('resistor')}>
            Start with a resistor
          </button>
        </div>

        <p className="mt-4 text-xs text-ink-faint">
          New to electronics?{' '}
          <Link to="/learn" className="text-accent hover:underline">
            Start with the lessons
          </Link>
          , or browse the{' '}
          <Link to="/examples" className="text-accent hover:underline">
            example circuits
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
