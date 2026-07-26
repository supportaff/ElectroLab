import { clsx } from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useEditor } from '@/editor/store';
import { useSimulation } from '@/simulation/store';
import { acToCsv, downloadFile, exportSvg, svgToPng, transientToCsv } from './exporters';
import { parseSchematicFile, serialiseSchematic, suggestedFilename } from './format';
import { encodeShareLink } from './share';
import { exportSpiceNetlist } from './spice';
import { useProjects } from './storage';

type Notice = { tone: 'ok' | 'error'; text: string } | null;

/** Save, open, export and share, in one menu. */
export function FileMenu() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const schematic = useEditor((state) => state.schematic);
  const loadSchematic = useEditor((state) => state.loadSchematic);
  const newSchematic = useEditor((state) => state.newSchematic);

  const transient = useSimulation((state) => state.transient);
  const ac = useSimulation((state) => state.ac);

  const projects = useProjects((state) => state.projects);
  const saveProject = useProjects((state) => state.save);
  const loadProject = useProjects((state) => state.load);
  const removeProject = useProjects((state) => state.remove);

  // Close on an outside click or Escape, as a menu should.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!notice) return;
    const handle = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(handle);
  }, [notice]);

  const announce = (tone: 'ok' | 'error', text: string) => setNotice({ tone, text });

  const handleSave = () => {
    const result = saveProject(schematic);
    if (result.ok) announce('ok', `Saved “${schematic.name}”.`);
    else announce('error', result.error);
    setOpen(false);
  };

  const handleImport = async (file: File) => {
    const text = await file.text();
    const parsed = parseSchematicFile(text);
    if (!parsed.ok) {
      announce('error', parsed.error);
      return;
    }
    loadSchematic(parsed.schematic);
    announce(
      'ok',
      parsed.migrated
        ? `Opened “${parsed.schematic.name}” and updated it from an older format.`
        : `Opened “${parsed.schematic.name}”.`,
    );
  };

  const handleShare = async () => {
    try {
      const link = await encodeShareLink(schematic);
      await navigator.clipboard.writeText(link);
      announce('ok', 'Share link copied to the clipboard.');
    } catch {
      announce(
        'error',
        'The link could not be copied. Your browser may have blocked clipboard access.',
      );
    }
    setOpen(false);
  };

  const exportPng = async () => {
    try {
      const blob = await svgToPng(exportSvg(schematic, { theme: 'light' }));
      downloadFile(suggestedFilename(schematic, 'png'), blob, 'image/png');
    } catch (error) {
      announce('error', error instanceof Error ? error.message : 'The image could not be created.');
    }
    setOpen(false);
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        className="btn"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        File
        <svg viewBox="0 0 12 12" className="h-3 w-3" fill="currentColor" aria-hidden="true">
          <path d="M6 8.5 2 4h8z" />
        </svg>
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept=".elab,application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleImport(file);
          event.target.value = '';
          setOpen(false);
        }}
      />

      {open && (
        <div
          role="menu"
          className="absolute left-0 top-full z-30 mt-1 w-64 rounded-md border border-line bg-surface-1 p-1 shadow-panel"
        >
          <MenuItem
            onClick={() => {
              newSchematic();
              setOpen(false);
            }}
          >
            New circuit
          </MenuItem>
          <MenuItem onClick={handleSave}>Save to this browser</MenuItem>
          <MenuItem onClick={() => fileInputRef.current?.click()}>Open a .elab file…</MenuItem>

          <Divider />

          <MenuItem
            onClick={() => {
              downloadFile(
                suggestedFilename(schematic),
                serialiseSchematic(schematic),
                'application/json',
              );
              setOpen(false);
            }}
          >
            Download as .elab
          </MenuItem>
          <MenuItem
            onClick={() => {
              downloadFile(
                suggestedFilename(schematic, 'svg'),
                exportSvg(schematic, { theme: 'light' }),
                'image/svg+xml',
              );
              setOpen(false);
            }}
          >
            Export diagram as SVG
          </MenuItem>
          <MenuItem onClick={exportPng}>Export diagram as PNG</MenuItem>
          <MenuItem
            onClick={() => {
              downloadFile(
                suggestedFilename(schematic, 'cir'),
                exportSpiceNetlist(schematic),
                'text/plain',
              );
              setOpen(false);
            }}
          >
            Export SPICE netlist
          </MenuItem>

          <MenuItem
            disabled={!transient}
            onClick={() => {
              if (transient) {
                downloadFile(
                  suggestedFilename(schematic, 'csv'),
                  transientToCsv(transient),
                  'text/csv',
                );
              }
              setOpen(false);
            }}
          >
            Export waveform data as CSV
          </MenuItem>
          <MenuItem
            disabled={!ac}
            onClick={() => {
              if (ac) {
                downloadFile(
                  `${suggestedFilename(schematic, '').replace(/\.$/, '')}-frequency.csv`,
                  acToCsv(ac),
                  'text/csv',
                );
              }
              setOpen(false);
            }}
          >
            Export frequency response as CSV
          </MenuItem>

          <Divider />

          <MenuItem onClick={handleShare}>Copy share link</MenuItem>

          {projects.length > 0 && (
            <>
              <Divider />
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                Saved circuits
              </p>
              <ul className="max-h-48 overflow-y-auto">
                {projects.map((project) => (
                  <li key={project.id} className="flex items-center">
                    <button
                      role="menuitem"
                      className="min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left text-xs hover:bg-surface-2"
                      onClick={() => {
                        const loaded = loadProject(project.id);
                        if (loaded) loadSchematic(loaded);
                        else announce('error', 'That saved circuit could not be read.');
                        setOpen(false);
                      }}
                    >
                      {project.name}
                      <span className="ml-1 text-ink-faint">· {project.componentCount}</span>
                    </button>
                    <button
                      className="px-2 py-1.5 text-xs text-ink-faint hover:text-danger"
                      onClick={() => removeProject(project.id)}
                      aria-label={`Delete ${project.name}`}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {notice && (
        <p
          role="status"
          className={clsx(
            'absolute left-0 top-full z-40 mt-1 w-72 rounded-md border px-3 py-2 text-xs leading-snug shadow-panel',
            notice.tone === 'ok'
              ? 'border-ok/40 bg-surface-1 text-ok'
              : 'border-danger/40 bg-surface-1 text-danger',
          )}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      role="menuitem"
      className="w-full rounded px-2 py-1.5 text-left text-xs text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-ink-faint disabled:hover:bg-transparent"
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <hr className="my-1 border-line" />;
}
