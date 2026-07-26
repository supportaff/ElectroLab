import type { AnalysisProblem } from '@engine/analysis/types';
import type { Netlist } from '@engine/model/netlist';
import { create } from 'zustand';
import { createSimulationClient, type SimulationClient } from './client';
import type { AcPayload, DcPayload, DcSweepPayload, TransientPayload } from './protocol';

export type SimulationMode = 'off' | 'live' | 'transient' | 'ac' | 'sweep';
export type SimulationStatus = 'idle' | 'running' | 'ready' | 'error';

export interface Probe {
  id: string;
  /** Net for a voltage probe, or the device whose current is measured. */
  net?: string;
  deviceId?: string;
  deviceRef?: string;
  kind: 'voltage' | 'current';
  colour: string;
  label: string;
  visible: boolean;
}

export interface TransientSettings {
  stopTime: number;
  timeStep: number;
  adaptive: boolean;
  useOperatingPoint: boolean;
}

export interface AcSettings {
  startFrequency: number;
  stopFrequency: number;
  pointsPerDecade: number;
  /** Net whose response is plotted. */
  outputNet: string | null;
}

export interface SweepSettings {
  deviceRef: string;
  parameter: string;
  start: number;
  stop: number;
  points: number;
}

/** Channel colours, matched to the `ch` palette in the Tailwind theme. */
export const CHANNEL_COLOURS = ['#38bdf8', '#fbbf24', '#f472b6', '#4ade80', '#c084fc', '#fb923c'];

interface SimulationState {
  mode: SimulationMode;
  status: SimulationStatus;
  problems: AnalysisProblem[];
  warnings: string[];

  dc: DcPayload | null;
  transient: TransientPayload | null;
  ac: AcPayload | null;
  sweep: DcSweepPayload | null;

  /** Index into the transient time array currently being displayed. */
  playhead: number;
  playing: boolean;
  playbackSpeed: number;

  transientSettings: TransientSettings;
  acSettings: AcSettings;
  sweepSettings: SweepSettings;

  probes: Probe[];

  setMode: (mode: SimulationMode) => void;
  runDc: (netlist: Netlist) => Promise<void>;
  runTransient: (netlist: Netlist) => Promise<void>;
  runAc: (netlist: Netlist) => Promise<void>;
  runSweep: (netlist: Netlist) => Promise<void>;
  stop: () => void;
  clearResults: () => void;

  setPlayhead: (index: number) => void;
  setPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;

  updateTransientSettings: (patch: Partial<TransientSettings>) => void;
  updateAcSettings: (patch: Partial<AcSettings>) => void;
  updateSweepSettings: (patch: Partial<SweepSettings>) => void;

  addVoltageProbe: (net: string) => void;
  addCurrentProbe: (deviceId: string, deviceRef: string) => void;
  removeProbe: (id: string) => void;
  toggleProbe: (id: string) => void;
  clearProbes: () => void;
}

let client: SimulationClient | null = null;

function simulationClient(): SimulationClient {
  if (!client) client = createSimulationClient();
  return client;
}

let probeCounter = 0;

export const useSimulation = create<SimulationState>((set, get) => ({
  mode: 'off',
  status: 'idle',
  problems: [],
  warnings: [],

  dc: null,
  transient: null,
  ac: null,
  sweep: null,

  playhead: 0,
  playing: false,
  playbackSpeed: 1,

  transientSettings: {
    stopTime: 0.02,
    timeStep: 1e-5,
    adaptive: true,
    useOperatingPoint: true,
  },
  acSettings: {
    startFrequency: 1,
    stopFrequency: 1e6,
    pointsPerDecade: 25,
    outputNet: null,
  },
  sweepSettings: {
    deviceRef: '',
    parameter: 'amplitude',
    start: 0,
    stop: 10,
    points: 51,
  },

  probes: [],

  setMode: (mode) => set({ mode, playing: false }),

  runDc: async (netlist) => {
    set({ status: 'running' });
    const response = await simulationClient().run({ kind: 'dc', netlist });
    if (!response.ok) {
      // Keep the previous readings on screen; a half-built circuit fails on
      // nearly every keystroke and blanking the panel each time is noise.
      set({ status: 'error', problems: response.problems, warnings: [] });
      return;
    }
    if (response.payload.kind !== 'dc') return;
    set({
      status: 'ready',
      problems: [],
      warnings: response.warnings,
      dc: response.payload.data,
    });
  },

  runTransient: async (netlist) => {
    const { transientSettings } = get();
    set({ status: 'running', mode: 'transient', playing: false, playhead: 0 });

    const response = await simulationClient().run({
      kind: 'transient',
      netlist,
      options: {
        stopTime: transientSettings.stopTime,
        timeStep: transientSettings.timeStep,
        adaptive: transientSettings.adaptive,
        useOperatingPoint: transientSettings.useOperatingPoint,
      },
    });

    if (!response.ok) {
      set({ status: 'error', problems: response.problems, transient: null });
      return;
    }
    if (response.payload.kind !== 'transient') return;

    set({
      status: 'ready',
      problems: [],
      warnings: response.warnings,
      transient: response.payload.data,
      playhead: 0,
      playing: true,
    });
  },

  runAc: async (netlist) => {
    const { acSettings } = get();
    set({ status: 'running', mode: 'ac' });

    const response = await simulationClient().run({
      kind: 'ac',
      netlist,
      options: {
        startFrequency: acSettings.startFrequency,
        stopFrequency: acSettings.stopFrequency,
        pointsPerDecade: acSettings.pointsPerDecade,
      },
    });

    if (!response.ok) {
      set({ status: 'error', problems: response.problems, ac: null });
      return;
    }
    if (response.payload.kind !== 'ac') return;

    set({
      status: 'ready',
      problems: [],
      warnings: response.warnings,
      ac: response.payload.data,
    });
  },

  runSweep: async (netlist) => {
    const { sweepSettings } = get();
    set({ status: 'running', mode: 'sweep' });

    const response = await simulationClient().run({
      kind: 'dcSweep',
      netlist,
      options: { ...sweepSettings },
    });

    if (!response.ok) {
      set({ status: 'error', problems: response.problems, sweep: null });
      return;
    }
    if (response.payload.kind !== 'dcSweep') return;

    set({
      status: 'ready',
      problems: [],
      warnings: response.warnings,
      sweep: response.payload.data,
    });
  },

  stop: () => {
    simulationClient().cancel();
    set({ status: 'idle', playing: false, mode: 'off' });
  },

  clearResults: () =>
    set({ dc: null, transient: null, ac: null, sweep: null, problems: [], warnings: [] }),

  setPlayhead: (index) =>
    set((state) => {
      const length = state.transient?.time.length ?? 0;
      return { playhead: Math.max(0, Math.min(length - 1, Math.round(index))) };
    }),

  setPlaying: (playing) => set({ playing }),
  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),

  updateTransientSettings: (patch) =>
    set((state) => ({ transientSettings: { ...state.transientSettings, ...patch } })),
  updateAcSettings: (patch) => set((state) => ({ acSettings: { ...state.acSettings, ...patch } })),
  updateSweepSettings: (patch) =>
    set((state) => ({ sweepSettings: { ...state.sweepSettings, ...patch } })),

  addVoltageProbe: (net) =>
    set((state) => {
      if (state.probes.some((probe) => probe.kind === 'voltage' && probe.net === net)) return {};
      probeCounter += 1;
      return {
        probes: [
          ...state.probes,
          {
            id: `probe${probeCounter}`,
            net,
            kind: 'voltage',
            colour: CHANNEL_COLOURS[state.probes.length % CHANNEL_COLOURS.length],
            label: `V(${net})`,
            visible: true,
          },
        ],
      };
    }),

  addCurrentProbe: (deviceId, deviceRef) =>
    set((state) => {
      if (state.probes.some((probe) => probe.kind === 'current' && probe.deviceId === deviceId)) {
        return {};
      }
      probeCounter += 1;
      return {
        probes: [
          ...state.probes,
          {
            id: `probe${probeCounter}`,
            deviceId,
            deviceRef,
            kind: 'current',
            colour: CHANNEL_COLOURS[state.probes.length % CHANNEL_COLOURS.length],
            label: `I(${deviceRef})`,
            visible: true,
          },
        ],
      };
    }),

  removeProbe: (id) =>
    set((state) => ({ probes: state.probes.filter((probe) => probe.id !== id) })),

  toggleProbe: (id) =>
    set((state) => ({
      probes: state.probes.map((probe) =>
        probe.id === id ? { ...probe, visible: !probe.visible } : probe,
      ),
    })),

  clearProbes: () => set({ probes: [] }),
}));

/** Time in seconds at the current playhead, or 0 when there is no run loaded. */
export function playheadTime(state: SimulationState): number {
  const { transient, playhead } = state;
  if (!transient || transient.time.length === 0) return 0;
  return transient.time[Math.min(playhead, transient.time.length - 1)];
}

/** Net voltages at the playhead, for driving the canvas overlay during playback. */
export function voltagesAtPlayhead(state: SimulationState): Record<string, number> {
  const { transient, playhead } = state;
  if (!transient) return state.dc?.netVoltages ?? {};

  const index = Math.min(playhead, transient.time.length - 1);
  const voltages: Record<string, number> = {};
  for (const [net, samples] of Object.entries(transient.netVoltages)) {
    voltages[net] = samples[index] ?? 0;
  }
  return voltages;
}
