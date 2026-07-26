import { clsx } from 'clsx';
import { useEditor, type Tool } from './store';

interface ToolSpec {
  tool: Tool;
  label: string;
  shortcut: string;
  icon: JSX.Element;
}

const TOOLS: ToolSpec[] = [
  {
    tool: 'select',
    label: 'Select and move',
    shortcut: 'V',
    icon: <path d="M4 2 L4 16 L8 12 L11 18 L13 17 L10 11 L15 11 Z" />,
  },
  {
    tool: 'wire',
    label: 'Draw wire',
    shortcut: 'W',
    icon: <path d="M3 15 h6 v-9 h9" fill="none" stroke="currentColor" strokeWidth="2" />,
  },
  {
    tool: 'junction',
    label: 'Place junction dot',
    shortcut: 'J',
    icon: (
      <>
        <path d="M2 10 h16 M10 2 v16" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="10" cy="10" r="3" />
      </>
    ),
  },
  {
    tool: 'erase',
    label: 'Delete items',
    shortcut: 'E',
    icon: (
      <path
        d="M5 6 h10 l-1 11 h-8 Z M8 6 V4 h4 v2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    ),
  },
];

export function Toolbar() {
  const tool = useEditor((state) => state.tool);
  const setTool = useEditor((state) => state.setTool);
  const undo = useEditor((state) => state.undo);
  const redo = useEditor((state) => state.redo);
  const canUndo = useEditor((state) => state.past.length > 0);
  const canRedo = useEditor((state) => state.future.length > 0);
  const rotateSelection = useEditor((state) => state.rotateSelection);
  const mirrorSelection = useEditor((state) => state.mirrorSelection);
  const hasSelection = useEditor((state) => state.selectedIds.length > 0);
  const zoomBy = useEditor((state) => state.zoomBy);
  const resetView = useEditor((state) => state.resetView);

  return (
    <div className="flex items-center gap-1 border-b border-line bg-surface-1 px-2 py-1.5">
      <div className="flex items-center gap-0.5" role="group" aria-label="Drawing tools">
        {TOOLS.map((spec) => (
          <button
            key={spec.tool}
            type="button"
            className={clsx('btn btn-icon', tool === spec.tool && 'btn-primary')}
            onClick={() => setTool(spec.tool)}
            title={`${spec.label} (${spec.shortcut})`}
            aria-label={spec.label}
            aria-pressed={tool === spec.tool}
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
              {spec.icon}
            </svg>
          </button>
        ))}
      </div>

      <Divider />

      <button
        className="btn btn-icon"
        onClick={undo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <path d="M7 6 3 10l4 4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3 10h8a5 5 0 0 1 0 10H8" strokeLinecap="round" />
        </svg>
      </button>
      <button
        className="btn btn-icon"
        onClick={redo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <path d="M13 6l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M17 10H9a5 5 0 0 0 0 10h3" strokeLinecap="round" />
        </svg>
      </button>

      <Divider />

      <button
        className="btn btn-icon"
        onClick={() => rotateSelection(1)}
        disabled={!hasSelection}
        title="Rotate (R)"
        aria-label="Rotate selection"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <path d="M15 5a7 7 0 1 0 2 5" strokeLinecap="round" />
          <path d="M17 3v4h-4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <button
        className="btn btn-icon"
        onClick={mirrorSelection}
        disabled={!hasSelection}
        title="Mirror (M)"
        aria-label="Mirror selection"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <path d="M10 3v14" strokeDasharray="2 2" />
          <path d="M7 6 3 10l4 4zM13 6l4 4-4 4z" strokeLinejoin="round" />
        </svg>
      </button>

      <Divider />

      <button
        className="btn btn-icon"
        onClick={() => zoomBy(1.2)}
        title="Zoom in"
        aria-label="Zoom in"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13 13l4 4M9 6.5v5M6.5 9h5" strokeLinecap="round" />
        </svg>
      </button>
      <button
        className="btn btn-icon"
        onClick={() => zoomBy(1 / 1.2)}
        title="Zoom out"
        aria-label="Zoom out"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13 13l4 4M6.5 9h5" strokeLinecap="round" />
        </svg>
      </button>
      <button className="btn" onClick={resetView} title="Reset the view to the origin">
        Reset view
      </button>
    </div>
  );
}

function Divider() {
  return <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />;
}
