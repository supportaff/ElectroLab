import { useEffect, useRef } from 'react';
import { useEditor } from '@/editor/store';
import { decodeShareLink } from './share';
import { useProjects } from './storage';

/**
 * Writes a recovery snapshot shortly after the circuit stops changing.
 *
 * A crash or an accidental tab close should never cost more than the last few
 * seconds of work. The snapshot is deliberately separate from saved projects,
 * so it can never overwrite something the user chose to keep.
 */
export function useAutosave(delayMs = 1500): void {
  const schematic = useEditor((state) => state.schematic);
  const snapshot = useProjects((state) => state.snapshot);

  useEffect(() => {
    if (schematic.symbols.length === 0) return;
    const handle = window.setTimeout(() => snapshot(schematic), delayMs);
    return () => window.clearTimeout(handle);
  }, [schematic, snapshot, delayMs]);
}

/**
 * Loads a circuit out of the URL fragment on first mount.
 *
 * Runs once and then removes the payload from the address bar, so that editing
 * a shared circuit does not leave a stale link that would overwrite the user's
 * changes if they reloaded.
 */
export function useShareLink(): void {
  const loadSchematic = useEditor((state) => state.loadSchematic);
  const consumed = useRef(false);

  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;

    const hash = window.location.hash;
    if (!hash.includes('c=')) return;

    void decodeShareLink(hash).then((schematic) => {
      if (!schematic) return;
      loadSchematic(schematic);
      window.history.replaceState(null, '', `${window.location.pathname}#/lab`);
    });
  }, [loadSchematic]);
}
