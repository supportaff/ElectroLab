import { useEffect, useRef } from 'react';

const SHORTCUTS: Array<{ group: string; items: Array<[string, string]> }> = [
  {
    group: 'Tools',
    items: [
      ['V', 'Select and move'],
      ['W', 'Draw wires'],
      ['Esc', 'Cancel, and go back to selecting'],
    ],
  },
  {
    group: 'Editing',
    items: [
      ['R', 'Rotate the selection'],
      ['Shift R', 'Rotate the other way'],
      ['M', 'Mirror the selection'],
      ['Delete', 'Delete the selection'],
      ['Ctrl/⌘ Z', 'Undo'],
      ['Ctrl/⌘ Shift Z', 'Redo'],
      ['Ctrl/⌘ A', 'Select everything'],
      ['Ctrl/⌘ C · X · V', 'Copy, cut, paste'],
    ],
  },
  {
    group: 'The canvas',
    items: [
      ['Scroll', 'Zoom in and out'],
      ['Middle drag', 'Pan'],
      ['Alt drag', 'Pan'],
      ['Shift click', 'Add to the selection'],
      ['Shift while placing', 'Place several of the same component'],
    ],
  },
  {
    group: 'While simulating',
    items: [
      ['Double-click a switch', 'Flip it'],
      ['Double-click a wire', 'Put a scope probe on that net'],
      ['Double-click a component', 'Probe its current'],
    ],
  },
];

/** A keyboard reference, opened from the header or with `?`. */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    // Move focus into the dialog so a keyboard user is not left behind it.
    dialogRef.current?.focus();
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        tabIndex={-1}
        className="max-h-full w-full max-w-lg animate-slide-up overflow-y-auto rounded-lg border border-line bg-surface-1 p-5 shadow-panel"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="shortcuts-title" className="text-base font-semibold">
            Keyboard shortcuts
          </h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {SHORTCUTS.map((section) => (
            <section key={section.group}>
              <h3 className="label">{section.group}</h3>
              <dl className="mt-1.5 space-y-1">
                {section.items.map(([keys, description]) => (
                  <div key={keys} className="flex items-baseline gap-3 text-xs">
                    <dt className="w-40 shrink-0">
                      <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-ink">
                        {keys}
                      </kbd>
                    </dt>
                    <dd className="text-ink-muted">{description}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
