import { clsx } from 'clsx';
import { useCallback, useState } from 'react';
import { Canvas } from '@/editor/Canvas';
import { Inspector } from '@/editor/Inspector';
import { Palette } from '@/editor/Palette';
import { Toolbar } from '@/editor/Toolbar';
import { useEditor } from '@/editor/store';
import { InstrumentPanel } from '@/instruments/InstrumentPanel';
import { ExplainPanel } from '@/learn/ExplainPanel';
import { FileMenu } from '@/persistence/FileMenu';
import { useAutosave, useShareLink } from '@/persistence/hooks';
import { SimulationBar } from '@/instruments/SimulationBar';
import { pointKey } from '@/schematic/geometry';
import { extractNetlist } from '@/schematic/netlist';
import { useCanvasOverlay, useLiveSimulation, useTransientPlayback } from '@/simulation/hooks';
import { useSimulation } from '@/simulation/store';

/**
 * The lab workspace: palette, canvas, inspector, and the instrument bench.
 *
 * The simulation runs continuously while "Run" is on, so a value typed into
 * the inspector updates every reading on screen without a separate step. That
 * immediacy is the whole point — the loop from change to consequence is what
 * builds intuition.
 */
export function LabPage() {
  const schematic = useEditor((state) => state.schematic);
  const renameSchematic = useEditor((state) => state.renameSchematic);
  const setParam = useEditor((state) => state.setParam);
  const [instrumentsCollapsed, setInstrumentsCollapsed] = useState(false);
  const [sidePanel, setSidePanel] = useState<'inspect' | 'explain'>('inspect');

  const addVoltageProbe = useSimulation((state) => state.addVoltageProbe);
  const addCurrentProbe = useSimulation((state) => state.addCurrentProbe);

  useLiveSimulation();
  useTransientPlayback();
  useAutosave();
  useShareLink();
  const overlay = useCanvasOverlay();

  /**
   * Double-clicking a part either toggles it or probes it. Flipping a switch by
   * clicking it — rather than by editing a checkbox in a side panel — is what
   * makes a virtual breadboard feel like a real one.
   */
  const handleInteract = useCallback(
    (targetId: string) => {
      const symbol = schematic.symbols.find((candidate) => candidate.id === targetId);

      if (symbol) {
        switch (symbol.kind) {
          case 'switch':
            setParam(targetId, 'closed', !symbol.params.closed);
            return;
          case 'pushbutton':
            setParam(targetId, 'pressed', !symbol.params.pressed);
            return;
          case 'spdt':
            setParam(targetId, 'position', Number(symbol.params.position) >= 0.5 ? 0 : 1);
            return;
          case 'logicInput':
            setParam(targetId, 'value', !symbol.params.value);
            return;
          default:
            // Any other part: watch its current on the oscilloscope.
            addCurrentProbe(symbol.id, symbol.ref);
            return;
        }
      }

      // Double-clicking a wire probes the net it belongs to.
      const wire = schematic.wires.find((candidate) => candidate.id === targetId);
      if (wire && wire.points.length > 0) {
        const { netAtPoint } = extractNetlist(schematic);
        const net = netAtPoint.get(pointKey(wire.points[0]));
        if (net) addVoltageProbe(net);
      }
    },
    [schematic, setParam, addCurrentProbe, addVoltageProbe],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-surface-1 px-3 py-1.5">
        <FileMenu />
        <label className="sr-only" htmlFor="circuit-name">
          Circuit name
        </label>
        <input
          id="circuit-name"
          className="min-w-0 flex-1 border-none bg-transparent text-sm font-medium text-ink outline-none placeholder:text-ink-faint"
          value={schematic.name}
          onChange={(event) => renameSchematic(event.target.value)}
          placeholder="Untitled circuit"
        />
        <span className="text-xs text-ink-faint">
          {schematic.symbols.length} components · {schematic.wires.length} wires
        </span>
      </div>

      <Toolbar />

      <div className="flex min-h-0 flex-1">
        <aside className="w-52 shrink-0">
          <Palette />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <Canvas overlay={overlay} onInteract={handleInteract} />
          </div>

          <SimulationBar />

          <div
            className="shrink-0 overflow-hidden"
            style={{ height: instrumentsCollapsed ? 'auto' : '19rem' }}
          >
            <InstrumentPanel
              collapsed={instrumentsCollapsed}
              onToggleCollapsed={() => setInstrumentsCollapsed((current) => !current)}
            />
          </div>
        </div>

        <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-surface-1">
          <div role="tablist" aria-label="Side panel" className="flex border-b border-line">
            {(['inspect', 'explain'] as const).map((tab) => (
              <button
                key={tab}
                role="tab"
                aria-selected={sidePanel === tab}
                className={clsx(
                  'flex-1 border-b-2 px-3 py-1.5 text-xs capitalize transition-colors',
                  sidePanel === tab
                    ? 'border-accent font-medium text-ink'
                    : 'border-transparent text-ink-muted hover:text-ink',
                )}
                onClick={() => setSidePanel(tab)}
              >
                {tab === 'inspect' ? 'Inspect' : 'Explain'}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1" role="tabpanel">
            {sidePanel === 'inspect' ? <Inspector /> : <ExplainPanel />}
          </div>
        </aside>
      </div>
    </div>
  );
}
