import { clsx } from 'clsx';
import { formatTime } from '@engine/math/units';
import { ValueField } from '@/editor/ValueField';
import { useEditor } from '@/editor/store';
import { extractNetlist } from '@/schematic/netlist';
import { useSimulation } from '@/simulation/store';

/**
 * Run controls for every analysis, plus the transient playback transport.
 *
 * "Live" is deliberately the first and largest control: the default way to use
 * ElectroLab is to leave the simulation running and watch values update as the
 * circuit is edited, rather than to press run after every change.
 */
export function SimulationBar() {
  const schematic = useEditor((state) => state.schematic);
  const mode = useSimulation((state) => state.mode);
  const status = useSimulation((state) => state.status);
  const problems = useSimulation((state) => state.problems);
  const setMode = useSimulation((state) => state.setMode);
  const runDc = useSimulation((state) => state.runDc);
  const runTransient = useSimulation((state) => state.runTransient);
  const runAc = useSimulation((state) => state.runAc);
  const stop = useSimulation((state) => state.stop);

  const transient = useSimulation((state) => state.transient);
  const playing = useSimulation((state) => state.playing);
  const playhead = useSimulation((state) => state.playhead);
  const playbackSpeed = useSimulation((state) => state.playbackSpeed);
  const setPlaying = useSimulation((state) => state.setPlaying);
  const setPlayhead = useSimulation((state) => state.setPlayhead);
  const setPlaybackSpeed = useSimulation((state) => state.setPlaybackSpeed);

  const settings = useSimulation((state) => state.transientSettings);
  const updateTransientSettings = useSimulation((state) => state.updateTransientSettings);

  const netlist = () => extractNetlist(schematic).netlist;
  const live = mode === 'live';

  return (
    <div className="border-t border-line bg-surface-1">
      <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
        <button
          type="button"
          className={clsx('btn', live && 'btn-primary')}
          onClick={() => {
            if (live) {
              stop();
            } else {
              setMode('live');
              runDc(netlist());
            }
          }}
          aria-pressed={live}
          title="Solve continuously as you edit the circuit"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            {live ? (
              <>
                <rect x="4" y="3.5" width="3" height="9" rx="1" />
                <rect x="9" y="3.5" width="3" height="9" rx="1" />
              </>
            ) : (
              <path d="M5 3.5l7 4.5-7 4.5z" strokeLinejoin="round" />
            )}
          </svg>
          {live ? 'Stop' : 'Run'}
        </button>

        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />

        <button
          type="button"
          className={clsx('btn', mode === 'transient' && 'border-accent')}
          onClick={() => runTransient(netlist())}
          title="Simulate how the circuit behaves over time"
        >
          Transient
        </button>
        <button
          type="button"
          className={clsx('btn', mode === 'ac' && 'border-accent')}
          onClick={() => runAc(netlist())}
          title="Sweep frequency to plot gain and phase"
        >
          Frequency
        </button>

        <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />

        <label className="flex items-center gap-1 text-[11px] text-ink-muted" htmlFor="stop-time">
          Duration
        </label>
        <div className="w-24">
          <ValueField
            id="stop-time"
            value={settings.stopTime}
            unit="s"
            onChange={(value) => updateTransientSettings({ stopTime: Math.max(1e-9, value) })}
          />
        </div>

        <label className="flex items-center gap-1 text-[11px] text-ink-muted" htmlFor="time-step">
          Step
        </label>
        <div className="w-24">
          <ValueField
            id="time-step"
            value={settings.timeStep}
            unit="s"
            onChange={(value) => updateTransientSettings({ timeStep: Math.max(1e-15, value) })}
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          {status === 'running' && (
            <span className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
              Solving…
            </span>
          )}
          {status === 'ready' && live && (
            <span className="flex items-center gap-1.5 text-[11px] text-ok">
              <span className="h-2 w-2 rounded-full bg-ok" />
              Live
            </span>
          )}
          {status === 'error' && problems.length > 0 && (
            <span className="text-[11px] text-danger">{problems.length} problem(s)</span>
          )}
        </div>
      </div>

      {mode === 'transient' && transient && transient.time.length > 1 && (
        <div className="flex items-center gap-2 border-t border-line px-2 py-1.5">
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setPlaying(!playing)}
            aria-label={playing ? 'Pause playback' : 'Play the captured waveform'}
            title={playing ? 'Pause' : 'Play'}
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor">
              {playing ? (
                <>
                  <rect x="4" y="3.5" width="3" height="9" rx="1" />
                  <rect x="9" y="3.5" width="3" height="9" rx="1" />
                </>
              ) : (
                <path d="M5 3.5l7 4.5-7 4.5z" />
              )}
            </svg>
          </button>

          <input
            type="range"
            className="min-w-0 flex-1 accent-[rgb(var(--accent))]"
            min={0}
            max={transient.time.length - 1}
            value={playhead}
            onChange={(event) => {
              setPlaying(false);
              setPlayhead(Number(event.target.value));
            }}
            aria-label="Scrub through the captured waveform"
          />

          <span className="w-20 shrink-0 text-right text-[11px] tabular text-ink-muted">
            {formatTime(transient.time[Math.min(playhead, transient.time.length - 1)])}
          </span>

          <label className="sr-only" htmlFor="playback-speed">
            Playback speed
          </label>
          <select
            id="playback-speed"
            className="field h-7 w-20 py-0 text-xs"
            value={playbackSpeed}
            onChange={(event) => setPlaybackSpeed(Number(event.target.value))}
          >
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={4}>4×</option>
          </select>
        </div>
      )}
    </div>
  );
}
