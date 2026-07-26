import type { Schematic } from '@/schematic/types';
import { emptySchematic } from '@/schematic/types';

/**
 * The `.elab` file format.
 *
 * Circuits students build are worth keeping, so the format is versioned from
 * the first release and every load runs through the migration chain. A file
 * saved today must still open in a year, even after the schematic model
 * changes underneath it.
 */
export const CURRENT_FORMAT_VERSION = 1;

export interface ElabFile {
  format: 'electrolab';
  version: number;
  savedAt: string;
  schematic: Schematic;
  /** Optional metadata the app can round-trip without interpreting. */
  meta?: Record<string, unknown>;
}

export function serialiseSchematic(schematic: Schematic, meta?: Record<string, unknown>): string {
  const file: ElabFile = {
    format: 'electrolab',
    version: CURRENT_FORMAT_VERSION,
    savedAt: new Date().toISOString(),
    schematic,
    meta,
  };
  return JSON.stringify(file, null, 2);
}

export type ParseResult =
  | { ok: true; schematic: Schematic; version: number; migrated: boolean }
  | { ok: false; error: string };

/**
 * Reads a `.elab` file.
 *
 * Failures return a message rather than throwing, because the most likely
 * cause is a student opening the wrong file — which deserves an explanation,
 * not a stack trace.
 */
export function parseSchematicFile(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: 'That file is not valid JSON, so it cannot be an ElectroLab circuit.',
    };
  }

  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: 'That file does not contain a circuit.' };
  }

  const file = raw as Partial<ElabFile>;
  if (file.format !== 'electrolab') {
    return {
      ok: false,
      error: 'That file was not saved by ElectroLab. Look for a file ending in .elab.',
    };
  }

  const version = typeof file.version === 'number' ? file.version : 0;
  if (version > CURRENT_FORMAT_VERSION) {
    return {
      ok: false,
      error:
        `This circuit was saved by a newer version of ElectroLab (format ${version}). ` +
        'Refresh the page to pick up the latest version, then try again.',
    };
  }

  if (!file.schematic || typeof file.schematic !== 'object') {
    return { ok: false, error: 'That file is an ElectroLab file, but it has no circuit in it.' };
  }

  const migrated = migrate(file.schematic as Schematic, version);
  const normalised = normalise(migrated);

  return { ok: true, schematic: normalised, version, migrated: version < CURRENT_FORMAT_VERSION };
}

/**
 * Brings an older schematic up to the current shape.
 *
 * Each step is deliberately small and additive. When version 2 arrives, add a
 * `if (from < 2)` block here rather than rewriting the loader.
 */
function migrate(schematic: Schematic, from: number): Schematic {
  let working = schematic;

  if (from < 1) {
    // Pre-versioned drafts had no junction or annotation arrays.
    working = {
      ...working,
      junctions: working.junctions ?? [],
      annotations: working.annotations ?? [],
    };
  }

  return working;
}

/** Fills in anything missing so the editor never meets a half-formed schematic. */
function normalise(schematic: Partial<Schematic>): Schematic {
  const base = emptySchematic(schematic.name ?? 'Untitled circuit');
  return {
    ...base,
    id: schematic.id ?? base.id,
    name: schematic.name ?? base.name,
    description: schematic.description,
    symbols: (schematic.symbols ?? []).map((symbol) => ({
      ...symbol,
      rotation: symbol.rotation ?? 0,
      mirrored: symbol.mirrored ?? false,
      params: symbol.params ?? {},
    })),
    wires: (schematic.wires ?? []).filter((wire) => Array.isArray(wire.points)),
    junctions: schematic.junctions ?? [],
    annotations: schematic.annotations ?? [],
  };
}

/** A filesystem-safe filename for a circuit. */
export function suggestedFilename(schematic: Schematic, extension = 'elab'): string {
  const slug =
    schematic.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'circuit';
  return `${slug}.${extension}`;
}
