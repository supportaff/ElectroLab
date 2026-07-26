import { create } from 'zustand';
import type { Schematic } from '@/schematic/types';
import { parseSchematicFile, serialiseSchematic } from './format';

const INDEX_KEY = 'electrolab:projects';
const PROJECT_PREFIX = 'electrolab:project:';
const RECOVERY_KEY = 'electrolab:recovery';

export interface ProjectSummary {
  id: string;
  name: string;
  savedAt: string;
  componentCount: number;
}

function readIndex(): ProjectSummary[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    return raw ? (JSON.parse(raw) as ProjectSummary[]) : [];
  } catch {
    return [];
  }
}

function writeIndex(projects: ProjectSummary[]): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(projects));
  } catch {
    /* Storage full or unavailable — handled by the caller's save result. */
  }
}

export type SaveResult = { ok: true } | { ok: false; error: string };

interface ProjectState {
  projects: ProjectSummary[];
  refresh: () => void;
  save: (schematic: Schematic) => SaveResult;
  load: (id: string) => Schematic | null;
  remove: (id: string) => void;
  /** Writes a crash-recovery snapshot, separate from the saved project list. */
  snapshot: (schematic: Schematic) => void;
  recoverSnapshot: () => Schematic | null;
  clearSnapshot: () => void;
}

/**
 * Local project storage.
 *
 * Everything lives in `localStorage`: ElectroLab has no accounts and no server,
 * so a student's work stays on their own machine. The recovery snapshot is kept
 * apart from saved projects so that an autosave can never overwrite something
 * the user deliberately saved.
 */
export const useProjects = create<ProjectState>((set, get) => ({
  projects: readIndex(),

  refresh: () => set({ projects: readIndex() }),

  save: (schematic) => {
    try {
      localStorage.setItem(PROJECT_PREFIX + schematic.id, serialiseSchematic(schematic));
    } catch {
      return {
        ok: false,
        error:
          'There was no room to save this circuit. Your browser’s storage for this site is full — ' +
          'delete a saved project and try again, or export the circuit as a file instead.',
      };
    }

    const summary: ProjectSummary = {
      id: schematic.id,
      name: schematic.name,
      savedAt: new Date().toISOString(),
      componentCount: schematic.symbols.length,
    };

    const projects = [summary, ...get().projects.filter((entry) => entry.id !== schematic.id)];
    writeIndex(projects);
    set({ projects });
    return { ok: true };
  },

  load: (id) => {
    try {
      const raw = localStorage.getItem(PROJECT_PREFIX + id);
      if (!raw) return null;
      const parsed = parseSchematicFile(raw);
      return parsed.ok ? parsed.schematic : null;
    } catch {
      return null;
    }
  },

  remove: (id) => {
    try {
      localStorage.removeItem(PROJECT_PREFIX + id);
    } catch {
      /* Nothing to do — the index entry is removed either way. */
    }
    const projects = get().projects.filter((entry) => entry.id !== id);
    writeIndex(projects);
    set({ projects });
  },

  snapshot: (schematic) => {
    try {
      localStorage.setItem(RECOVERY_KEY, serialiseSchematic(schematic));
    } catch {
      /* A failed snapshot must never interrupt editing. */
    }
  },

  recoverSnapshot: () => {
    try {
      const raw = localStorage.getItem(RECOVERY_KEY);
      if (!raw) return null;
      const parsed = parseSchematicFile(raw);
      return parsed.ok ? parsed.schematic : null;
    } catch {
      return null;
    }
  },

  clearSnapshot: () => {
    try {
      localStorage.removeItem(RECOVERY_KEY);
    } catch {
      /* Ignore. */
    }
  },
}));
