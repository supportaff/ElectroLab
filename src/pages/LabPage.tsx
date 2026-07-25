import { useCallback } from 'react';
import { Canvas } from '@/editor/Canvas';
import { Inspector } from '@/editor/Inspector';
import { Palette } from '@/editor/Palette';
import { Toolbar } from '@/editor/Toolbar';
import { useEditor } from '@/editor/store';

/**
 * The lab workspace: palette on the left, canvas in the middle, inspector on
 * the right. Instruments and the simulation runner attach in the next phase.
 */
export function LabPage() {
  const schematic = useEditor((state) => state.schematic);
  const renameSchematic = useEditor((state) => state.renameSchematic);
  const setParam = useEditor((state) => state.setParam);

  /**
   * Double-clicking an interactive part toggles it. Being able to flip a
   * switch by clicking it — rather than by editing a checkbox in a side
   * panel — is what makes a virtual breadboard feel like a real one.
   */
  const handleInteract = useCallback(
    (symbolId: string) => {
      const symbol = schematic.symbols.find((candidate) => candidate.id === symbolId);
      if (!symbol) return;

      switch (symbol.kind) {
        case 'switch':
          setParam(symbolId, 'closed', !symbol.params.closed);
          break;
        case 'pushbutton':
          setParam(symbolId, 'pressed', !symbol.params.pressed);
          break;
        case 'spdt':
          setParam(symbolId, 'position', Number(symbol.params.position) >= 0.5 ? 0 : 1);
          break;
        case 'logicInput':
          setParam(symbolId, 'value', !symbol.params.value);
          break;
        default:
          break;
      }
    },
    [schematic.symbols, setParam],
  );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-surface-1 px-3 py-1.5">
        <label className="sr-only" htmlFor="circuit-name">
          Circuit name
        </label>
        <input
          id="circuit-name"
          className="min-w-0 flex-1 border-none bg-transparent text-sm font-medium text-ink outline-none placeholder:text-ink-faint"
          value={schematic.name}
          onChange={(event) => renameSchematic(event.target.value)}
          placeholder="Untitled circuit"
        />
        <span className="text-xs text-ink-faint">
          {schematic.symbols.length} components · {schematic.wires.length} wires
        </span>
      </div>

      <Toolbar />

      <div className="flex min-h-0 flex-1">
        <aside className="w-52 shrink-0">
          <Palette />
        </aside>

        <div className="min-w-0 flex-1">
          <Canvas onInteract={handleInteract} />
        </div>

        <aside className="w-72 shrink-0 border-l border-line bg-surface-1">
          <Inspector />
        </aside>
      </div>
    </div>
  );
}
