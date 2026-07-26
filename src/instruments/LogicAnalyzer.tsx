import { useMemo } from 'react';
import { formatTime } from '@engine/math/units';
import { useEditor } from '@/editor/store';
import { extractNetlist } from '@/schematic/netlist';
import { useSimulation } from '@/simulation/store';
import { Plot, type PlotSeries } from './Plot';

const DIGITAL_KINDS = new Set([
  'logicAnd',
  'logicOr',
  'logicNot',
  'logicNand',
  'logicNor',
  'logicXor',
  'logicXnor',
  'dFlipFlop',
  'clock',
  'logicInput',
  'logicOutput',
]);

/**
 * A timing diagram for the digital nets in a circuit.
 *
 * Traces are stacked with a fixed offset instead of sharing one axis, which is
 * how a real logic analyser presents them: for digital signals the question is
 * always "what is high when", never "how many volts".
 */
export function LogicAnalyzer() {
  const transient = useSimulation((state) => state.transient);
  const playhead = useSimulation((state) => state.playhead);
  const schematic = useEditor((state) => state.schematic);

  /** Nets touched by at least one digital part. */
  const digitalNets = useMemo(() => {
    const { nets } = extractNetlist(schematic);
    const digitalSymbolIds = new Set(
      schematic.symbols.filter((symbol) => DIGITAL_KINDS.has(symbol.kind)).map((s) => s.id),
    );
    return nets
      .filter((net) => !net.isGround && net.pins.some((pin) => digitalSymbolIds.has(pin.symbolId)))
      .map((net) => net.name);
  }, [schematic]);

  const supplyVoltage = useMemo(() => {
    const symbol = schematic.symbols.find((candidate) => DIGITAL_KINDS.has(candidate.kind));
    return Number(symbol?.params.supplyVoltage ?? 5) || 5;
  }, [schematic.symbols]);

  const series = useMemo<PlotSeries[]>(() => {
    if (!transient) return [];
    const threshold = supplyVoltage / 2;

    return digitalNets
      .map((net, index): PlotSeries | null => {
        const samples = transient.netVoltages[net];
        if (!samples) return null;
        // Squash each trace to a 0…0.8 band and stack it above the previous one.
        const offset = (digitalNets.length - 1 - index) * 1.2;
        const levels = new Float64Array(samples.length);
        for (let i = 0; i < samples.length; i++) {
          levels[i] = offset + (samples[i] > threshold ? 0.8 : 0);
        }
        return {
          id: net,
          label: net,
          colour: '#4ade80',
          x: transient.time,
          y: levels,
          step: true,
        };
      })
      .filter((entry): entry is PlotSeries => entry !== null);
  }, [transient, digitalNets, supplyVoltage]);

  if (digitalNets.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="max-w-xs text-xs text-ink-faint">
          No digital signals found. Add logic gates, a clock or a logic input to see a timing
          diagram here.
        </p>
      </div>
    );
  }

  const markerTime =
    transient && transient.time.length > 0
      ? transient.time[Math.min(playhead, transient.time.length - 1)]
      : undefined;

  return (
    <div className="flex h-full">
      <div className="flex w-20 shrink-0 flex-col justify-around border-r border-line py-3 text-right">
        {digitalNets.map((net) => (
          <span key={net} className="truncate px-2 text-[11px] text-ink-muted" title={net}>
            {net}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <Plot
          series={series}
          xLabel="Time"
          xUnit="s"
          yDomain={[-0.3, digitalNets.length * 1.2]}
          marker={markerTime}
          height={Math.max(160, digitalNets.length * 42 + 50)}
          interactive={false}
          emptyMessage="Run a transient simulation to capture the timing diagram."
        />
        {markerTime !== undefined && (
          <p className="px-2 pb-1 text-[11px] text-ink-faint tabular">
            t = {formatTime(markerTime)}
          </p>
        )}
      </div>
    </div>
  );
}
