import { clsx } from 'clsx';
import { useMemo } from 'react';
import { summariseWaveform } from '@engine/analysis/transient';
import { formatTime, formatValue } from '@engine/math/units';
import { useSimulation } from '@/simulation/store';
import { Plot, type PlotSeries } from './Plot';

/**
 * A multi-channel oscilloscope over the transient result.
 *
 * Voltage and current share one plot rather than being split into two, because
 * seeing that a capacitor's current peaks exactly where its voltage is
 * steepest is the entire lesson — and that relationship disappears the moment
 * the two are drawn on separate axes.
 */
export function Oscilloscope() {
  const transient = useSimulation((state) => state.transient);
  const probes = useSimulation((state) => state.probes);
  const playhead = useSimulation((state) => state.playhead);
  const toggleProbe = useSimulation((state) => state.toggleProbe);
  const removeProbe = useSimulation((state) => state.removeProbe);

  const series = useMemo<PlotSeries[]>(() => {
    if (!transient) return [];
    return probes
      .map((probe): PlotSeries | null => {
        const samples =
          probe.kind === 'voltage'
            ? probe.net
              ? transient.netVoltages[probe.net]
              : undefined
            : probe.deviceId
              ? transient.deviceCurrents[probe.deviceId]
              : undefined;
        if (!samples) return null;
        return {
          id: probe.id,
          label: probe.label,
          colour: probe.colour,
          x: transient.time,
          y: samples,
          visible: probe.visible,
        };
      })
      .filter((entry): entry is PlotSeries => entry !== null);
  }, [transient, probes]);

  const markerTime =
    transient && transient.time.length > 0
      ? transient.time[Math.min(playhead, transient.time.length - 1)]
      : undefined;

  const measurements = useMemo(() => {
    if (!transient) return [];
    return series
      .filter((entry) => entry.visible !== false)
      .map((entry) => ({
        id: entry.id,
        label: entry.label,
        colour: entry.colour,
        unit: entry.label.startsWith('I(') ? 'A' : 'V',
        stats: summariseWaveform(entry.x, entry.y),
      }));
  }, [series, transient]);

  return (
    <div className="flex h-full flex-col">
      <Plot
        series={series}
        xLabel="Time"
        xUnit="s"
        yUnit="V"
        marker={markerTime}
        height={240}
        emptyMessage={
          probes.length === 0
            ? 'Add a probe by clicking a wire on the canvas, then run a transient simulation.'
            : 'Run a transient simulation to capture these signals.'
        }
      />

      {probes.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-line px-2 py-1.5">
          {probes.map((probe) => (
            <span
              key={probe.id}
              className={clsx(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                probe.visible ? 'border-line text-ink' : 'border-line text-ink-faint opacity-60',
              )}
            >
              <button
                type="button"
                onClick={() => toggleProbe(probe.id)}
                className="flex items-center gap-1.5"
                title={probe.visible ? 'Hide this channel' : 'Show this channel'}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    background: probe.visible ? probe.colour : 'transparent',
                    border: `1px solid ${probe.colour}`,
                  }}
                />
                {probe.label}
              </button>
              <button
                type="button"
                onClick={() => removeProbe(probe.id)}
                className="ml-0.5 text-ink-faint hover:text-danger"
                aria-label={`Remove probe ${probe.label}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {measurements.length > 0 && (
        <div className="min-h-0 flex-1 overflow-auto border-t border-line">
          <table className="w-full text-[11px]">
            <thead className="sticky top-0 bg-surface-1 text-ink-muted">
              <tr>
                <th className="px-2 py-1 text-left font-medium">Channel</th>
                <th className="px-2 py-1 text-right font-medium">Min</th>
                <th className="px-2 py-1 text-right font-medium">Max</th>
                <th className="px-2 py-1 text-right font-medium">Peak-peak</th>
                <th className="px-2 py-1 text-right font-medium">Mean</th>
                <th className="px-2 py-1 text-right font-medium">RMS</th>
                <th className="px-2 py-1 text-right font-medium">Freq</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {measurements.map((entry) => (
                <tr key={entry.id} className="border-t border-line">
                  <td className="px-2 py-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ background: entry.colour }} />
                      {entry.label}
                    </span>
                  </td>
                  <td className="px-2 py-1 text-right">
                    {formatValue(entry.stats.minimum, { unit: entry.unit, precision: 3 })}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {formatValue(entry.stats.maximum, { unit: entry.unit, precision: 3 })}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {formatValue(entry.stats.peakToPeak, { unit: entry.unit, precision: 3 })}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {formatValue(entry.stats.mean, { unit: entry.unit, precision: 3 })}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {formatValue(entry.stats.rms, { unit: entry.unit, precision: 3 })}
                  </td>
                  <td className="px-2 py-1 text-right">
                    {entry.stats.frequency > 0
                      ? formatValue(entry.stats.frequency, { unit: 'Hz', precision: 3 })
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {transient?.truncatedAt !== undefined && (
        <p className="border-t border-line px-2 py-1.5 text-[11px] text-warn">
          The run stopped early at {formatTime(transient.truncatedAt)}.
        </p>
      )}
    </div>
  );
}
