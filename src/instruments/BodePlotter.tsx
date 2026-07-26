import { useMemo } from 'react';
import { summariseBode } from '@engine/analysis/ac';
import { formatFrequency } from '@engine/math/units';
import { useSimulation, CHANNEL_COLOURS } from '@/simulation/store';
import { Plot, type PlotSeries } from './Plot';

/**
 * Magnitude and phase against frequency.
 *
 * The −3 dB points and bandwidth are computed and printed rather than left for
 * the student to read off a log axis by eye: the skill being taught is what a
 * cutoff frequency *means*, not how accurately one can interpolate between
 * gridlines.
 */
export function BodePlotter() {
  const ac = useSimulation((state) => state.ac);
  const probes = useSimulation((state) => state.probes);
  const acSettings = useSimulation((state) => state.acSettings);
  const updateAcSettings = useSimulation((state) => state.updateAcSettings);

  const availableNets = useMemo(() => (ac ? Object.keys(ac.netMagnitudeDb).sort() : []), [ac]);

  // Default to whichever net a probe is already watching, so switching to the
  // Bode view does not require setting up the measurement a second time.
  const selectedNet =
    acSettings.outputNet && availableNets.includes(acSettings.outputNet)
      ? acSettings.outputNet
      : (probes.find((probe) => probe.kind === 'voltage' && probe.net)?.net ??
        availableNets.find((net) => net !== 'GND') ??
        null);

  const magnitudeSeries = useMemo<PlotSeries[]>(() => {
    if (!ac || !selectedNet) return [];
    return [
      {
        id: 'magnitude',
        label: `|V(${selectedNet})|`,
        colour: CHANNEL_COLOURS[0],
        x: ac.frequencies,
        y: ac.netMagnitudeDb[selectedNet] ?? new Float64Array(),
      },
    ];
  }, [ac, selectedNet]);

  const phaseSeries = useMemo<PlotSeries[]>(() => {
    if (!ac || !selectedNet) return [];
    return [
      {
        id: 'phase',
        label: `∠V(${selectedNet})`,
        colour: CHANNEL_COLOURS[1],
        x: ac.frequencies,
        y: ac.netPhaseDegrees[selectedNet] ?? new Float64Array(),
      },
    ];
  }, [ac, selectedNet]);

  const summary = useMemo(() => {
    if (!ac || !selectedNet) return null;
    const magnitude = ac.netMagnitudeDb[selectedNet];
    if (!magnitude) return null;
    return summariseBode(ac.frequencies, magnitude);
  }, [ac, selectedNet]);

  if (!ac) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="max-w-xs text-xs text-ink-faint">
          Run a frequency sweep to see how gain and phase change with frequency.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto">
      <div className="flex items-center gap-2 border-b border-line px-2 py-1.5">
        <label className="text-[11px] text-ink-muted" htmlFor="bode-net">
          Output
        </label>
        <select
          id="bode-net"
          className="field h-7 py-0 text-xs"
          value={selectedNet ?? ''}
          onChange={(event) => updateAcSettings({ outputNet: event.target.value })}
        >
          {availableNets.map((net) => (
            <option key={net} value={net}>
              {net}
            </option>
          ))}
        </select>
      </div>

      <Plot
        series={magnitudeSeries}
        xScale="log"
        xLabel="Frequency"
        xUnit="Hz"
        yLabel="Gain"
        yUnit="dB"
        height={190}
      />
      <Plot
        series={phaseSeries}
        xScale="log"
        xLabel="Frequency"
        xUnit="Hz"
        yLabel="Phase"
        yUnit="°"
        height={160}
      />

      {summary && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line p-2 text-[11px]">
          <Metric label="Gain at DC" value={`${summary.dcGainDb.toFixed(1)} dB`} />
          <Metric label="Peak gain" value={`${summary.peakGainDb.toFixed(1)} dB`} />
          <Metric
            label="Lower −3 dB"
            value={summary.lowerCutoff ? formatFrequency(summary.lowerCutoff) : '—'}
          />
          <Metric
            label="Upper −3 dB"
            value={summary.upperCutoff ? formatFrequency(summary.upperCutoff) : '—'}
          />
          <Metric
            label="Bandwidth"
            value={summary.bandwidth ? formatFrequency(summary.bandwidth) : '—'}
          />
          <Metric label="Peak at" value={formatFrequency(summary.peakFrequency)} />
        </dl>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="tabular font-medium">{value}</dd>
    </div>
  );
}
