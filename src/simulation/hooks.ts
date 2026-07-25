import { useEffect, useMemo } from 'react';
import type { DeviceExtras } from '@engine/analysis/extras';
import { formatValue } from '@engine/math/units';
import type { ParamValue } from '@engine/model/netlist';
import { useEditor } from '@/editor/store';
import type { SymbolLiveState } from '@/editor/SymbolView';
import { extractNetlist } from '@/schematic/netlist';
import { useSimulation } from './store';

/** How long a whole transient run takes to play back on screen, in seconds. */
const PLAYBACK_DURATION = 4;

/**
 * Re-solves the operating point whenever the circuit changes.
 *
 * The run is debounced so that dragging a potentiometer or typing into a value
 * field does not queue one solve per keystroke, but the delay is short enough
 * that the readouts feel attached to the edit rather than lagging behind it.
 */
export function useLiveSimulation(): void {
  const schematic = useEditor((state) => state.schematic);
  const mode = useSimulation((state) => state.mode);
  const runDc = useSimulation((state) => state.runDc);

  useEffect(() => {
    if (mode !== 'live') return;
    const handle = window.setTimeout(() => {
      runDc(extractNetlist(schematic).netlist);
    }, 60);
    return () => window.clearTimeout(handle);
  }, [schematic, mode, runDc]);
}

/**
 * Drives the transient playhead from an animation frame loop.
 *
 * Playback is stretched to a fixed wall-clock duration rather than run in real
 * time. A 20 ms simulation played at true speed is over before the eye
 * registers it; what a student needs is to watch the capacitor charge.
 */
export function useTransientPlayback(): void {
  const playing = useSimulation((state) => state.playing);
  const transient = useSimulation((state) => state.transient);
  const speed = useSimulation((state) => state.playbackSpeed);
  const setPlayhead = useSimulation((state) => state.setPlayhead);

  useEffect(() => {
    if (!playing || !transient || transient.time.length < 2) return;

    const sampleCount = transient.time.length;
    let frame = 0;
    let previous = performance.now();
    let position = useSimulation.getState().playhead;

    const tick = (now: number) => {
      const elapsed = (now - previous) / 1000;
      previous = now;
      position += (sampleCount / PLAYBACK_DURATION) * speed * elapsed;
      if (position >= sampleCount - 1) position = 0; // Loop.
      setPlayhead(position);
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, transient, speed, setPlayhead]);
}

export interface CanvasLiveOverlay {
  symbolStates: Record<string, SymbolLiveState>;
  netVoltages: Record<string, number>;
  problemIds: string[];
}

/**
 * Builds the canvas overlay from whichever result is currently in view.
 *
 * During transient playback the wire colours and meter readings follow the
 * playhead; otherwise they show the operating point. Either way the canvas
 * shows one coherent moment in time rather than a mix of both.
 */
export function useCanvasOverlay(): CanvasLiveOverlay {
  const mode = useSimulation((state) => state.mode);
  const dc = useSimulation((state) => state.dc);
  const transient = useSimulation((state) => state.transient);
  const playhead = useSimulation((state) => state.playhead);
  const problems = useSimulation((state) => state.problems);
  const symbols = useEditor((state) => state.schematic.symbols);

  return useMemo(() => {
    const symbolStates: Record<string, SymbolLiveState> = {};
    let netVoltages: Record<string, number> = {};

    if (mode === 'transient' && transient && transient.time.length > 0) {
      const index = Math.min(playhead, transient.time.length - 1);
      for (const [net, samples] of Object.entries(transient.netVoltages)) {
        netVoltages[net] = samples[index] ?? 0;
      }
      const byId = new Map(symbols.map((symbol) => [symbol.id, symbol]));
      for (const [id, samples] of Object.entries(transient.deviceCurrents)) {
        const current = samples[index] ?? 0;
        const symbol = byId.get(id);
        symbolStates[id] = {
          readout: formatValue(current, { unit: 'A', precision: 3 }),
          // Indicators have to stay lit through playback: watching an LED
          // brighten as a capacitor charges is the point of the animation, and
          // it would be lost if light output only existed at the operating point.
          ...(symbol ? indicatorState(symbol.kind, symbol.params, current) : {}),
        };
      }
    } else if (dc) {
      netVoltages = dc.netVoltages;
      for (const [id, extras] of Object.entries(dc.extras)) {
        symbolStates[id] = liveStateFrom(extras);
      }
      for (const [id, measurement] of Object.entries(dc.devices)) {
        const readout = meterReadout(measurement.kind, measurement.voltage, measurement.current);
        if (readout) symbolStates[id] = { ...symbolStates[id], readout };
        if (measurement.warning) symbolStates[id] = { ...symbolStates[id], problem: true };
      }
    }

    return {
      symbolStates,
      netVoltages,
      problemIds: problems.map((problem) => problem.deviceId).filter((id): id is string => !!id),
    };
  }, [mode, dc, transient, playhead, problems, symbols]);
}

const LED_GLOW_COLOURS: Record<string, string> = {
  red: '#ef4444',
  orange: '#fb923c',
  yellow: '#facc15',
  green: '#4ade80',
  blue: '#60a5fa',
  white: '#f8fafc',
  infrared: '#7f1d1d',
};

/**
 * Light output for an indicator at a sampled current.
 *
 * Mirrors the engine's own brightness curves so a part looks the same during
 * playback as it does at the operating point.
 */
function indicatorState(
  kind: string,
  params: Record<string, ParamValue>,
  current: number,
): SymbolLiveState {
  const magnitude = Math.abs(current);

  if (kind === 'led') {
    const rated = Math.max(1e-6, Number(params.ratedCurrent ?? 0.02));
    if (magnitude <= 1e-6) return { brightness: 0 };
    const ratio = magnitude / rated;
    return {
      brightness: Math.min(1, Math.log10(1 + 9 * Math.min(ratio, 1.5))),
      glowColour: LED_GLOW_COLOURS[String(params.colour ?? 'red')] ?? '#ef4444',
    };
  }

  if (kind === 'lamp') {
    const ratedVoltage = Math.max(0.1, Number(params.ratedVoltage ?? 6));
    const ratedPower = Math.max(1e-4, Number(params.ratedPower ?? 0.6));
    const ratedCurrent = ratedPower / ratedVoltage;
    return {
      brightness: Math.min(1, Math.pow(magnitude / ratedCurrent, 1.2)),
      glowColour: '#fde68a',
    };
  }

  return {};
}

function liveStateFrom(extras: DeviceExtras): SymbolLiveState {
  const state: SymbolLiveState = {};
  if (extras.brightness !== undefined) state.brightness = extras.brightness;
  if (extras.colour) state.glowColour = extras.colour;
  if (extras.segments) state.segments = extras.segments;
  if (extras.blown) state.problem = true;
  if (extras.logicHigh !== undefined) state.readout = extras.logicHigh ? '1' : '0';
  if (extras.speedRpm !== undefined && Math.abs(extras.speedRpm) > 1) {
    state.readout = `${Math.round(extras.speedRpm)} rpm`;
  }
  return state;
}

/** Meters print their reading in place of their value annotation. */
function meterReadout(kind: string, voltage: number, current: number): string | null {
  if (kind === 'voltmeter') return formatValue(voltage, { unit: 'V', precision: 4 });
  if (kind === 'ammeter') return formatValue(current, { unit: 'A', precision: 4 });
  return null;
}
