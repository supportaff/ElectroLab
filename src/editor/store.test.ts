import { beforeEach, describe, expect, it } from 'vitest';
import { extractNetlist } from '@/schematic/netlist';
import { emptySchematic } from '@/schematic/types';
import { simplifyPolyline, useEditor } from './store';

const reset = () => useEditor.getState().newSchematic('Test');

describe('editor store', () => {
  beforeEach(reset);

  it('places a component with an auto-numbered reference', () => {
    const store = useEditor.getState();
    store.addSymbol('resistor', { x: 0, y: 0 });
    store.addSymbol('resistor', { x: 100, y: 0 });
    store.addSymbol('capacitor', { x: 200, y: 0 });

    const refs = useEditor.getState().schematic.symbols.map((symbol) => symbol.ref);
    expect(refs).toEqual(['R1', 'R2', 'C1']);
  });

  it('snaps placement to the grid', () => {
    useEditor.getState().addSymbol('resistor', { x: 37, y: -44 });
    expect(useEditor.getState().schematic.symbols[0].position).toEqual({ x: 40, y: -40 });
  });

  it('undoes and redoes a placement', () => {
    const store = useEditor.getState();
    store.addSymbol('resistor', { x: 0, y: 0 });
    expect(useEditor.getState().schematic.symbols).toHaveLength(1);

    useEditor.getState().undo();
    expect(useEditor.getState().schematic.symbols).toHaveLength(0);

    useEditor.getState().redo();
    expect(useEditor.getState().schematic.symbols).toHaveLength(1);
  });

  it('records a whole drag as a single undo step', () => {
    const store = useEditor.getState();
    const id = store.addSymbol('resistor', { x: 0, y: 0 })!;
    useEditor.getState().select([id]);

    // Simulate a drag: one interaction, many incremental moves.
    useEditor.getState().beginInteraction();
    for (let i = 0; i < 10; i++) useEditor.getState().moveSelection(10, 0);
    useEditor.getState().endInteraction();

    expect(useEditor.getState().schematic.symbols[0].position.x).toBe(100);

    useEditor.getState().undo();
    expect(useEditor.getState().schematic.symbols[0].position.x).toBe(0);
  });

  it('rotates a single symbol in place', () => {
    const store = useEditor.getState();
    const id = store.addSymbol('resistor', { x: 50, y: 50 })!;
    useEditor.getState().select([id]);
    useEditor.getState().rotateSelection(1);

    const symbol = useEditor.getState().schematic.symbols[0];
    expect(symbol.rotation).toBe(90);
    expect(symbol.position).toEqual({ x: 50, y: 50 });
  });

  it('pastes a copy with a fresh reference and id', () => {
    const store = useEditor.getState();
    const id = store.addSymbol('resistor', { x: 0, y: 0 })!;
    useEditor.getState().select([id]);
    useEditor.getState().copySelection();
    useEditor.getState().paste({ x: 100, y: 0 });

    const symbols = useEditor.getState().schematic.symbols;
    expect(symbols).toHaveLength(2);
    expect(symbols[1].id).not.toBe(symbols[0].id);
    expect(symbols[1].ref).toBe('R2');
    expect(symbols[1].position).toEqual({ x: 100, y: 0 });
    // Parameters are copied, not shared.
    expect(symbols[1].params).not.toBe(symbols[0].params);
  });

  it('deletes only the selection', () => {
    const store = useEditor.getState();
    const first = store.addSymbol('resistor', { x: 0, y: 0 })!;
    store.addSymbol('resistor', { x: 100, y: 0 });

    useEditor.getState().select([first]);
    useEditor.getState().deleteSelection();

    const symbols = useEditor.getState().schematic.symbols;
    expect(symbols).toHaveLength(1);
    expect(symbols[0].ref).toBe('R2');
  });

  it('toggles a junction on and off at the same point', () => {
    const store = useEditor.getState();
    store.addJunctionAt({ x: 20, y: 20 });
    expect(useEditor.getState().schematic.junctions).toHaveLength(1);

    useEditor.getState().addJunctionAt({ x: 20, y: 20 });
    expect(useEditor.getState().schematic.junctions).toHaveLength(0);
  });

  it('keeps the point under the cursor fixed while zooming', () => {
    useEditor.getState().setViewport({ x: 0, y: 0, zoom: 1 });
    const focus = { x: 200, y: 150 };
    useEditor.getState().zoomBy(2, focus);

    const { viewport } = useEditor.getState();
    // The canvas point at the focus must map to the same screen offset.
    const screenBefore = { x: (focus.x - 0) * 1, y: (focus.y - 0) * 1 };
    const screenAfter = {
      x: (focus.x - viewport.x) * viewport.zoom,
      y: (focus.y - viewport.y) * viewport.zoom,
    };
    expect(screenAfter.x).toBeCloseTo(screenBefore.x, 6);
    expect(screenAfter.y).toBeCloseTo(screenBefore.y, 6);
  });

  it('clamps the zoom range', () => {
    for (let i = 0; i < 40; i++) useEditor.getState().zoomBy(2);
    expect(useEditor.getState().viewport.zoom).toBeLessThanOrEqual(6);

    for (let i = 0; i < 60; i++) useEditor.getState().zoomBy(0.5);
    expect(useEditor.getState().viewport.zoom).toBeGreaterThanOrEqual(0.2);
  });

  it('loading a schematic clears the undo history', () => {
    const store = useEditor.getState();
    store.addSymbol('resistor', { x: 0, y: 0 });
    useEditor.getState().loadSchematic(emptySchematic('Fresh'));

    expect(useEditor.getState().past).toHaveLength(0);
    expect(useEditor.getState().schematic.name).toBe('Fresh');
  });

  it('builds a solvable netlist from symbols placed by the store', () => {
    const store = useEditor.getState();
    // Two resistors abutting: R1's right pin and R2's left pin share (30,0).
    store.addSymbol('resistor', { x: 0, y: 0 });
    store.addSymbol('resistor', { x: 60, y: 0 });

    const { nets } = extractNetlist(useEditor.getState().schematic);
    expect(nets.some((net) => net.pins.length === 2)).toBe(true);
  });
});

describe('simplifyPolyline', () => {
  it('removes duplicate points', () => {
    expect(
      simplifyPolyline([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
  });

  it('merges collinear runs into one segment', () => {
    expect(
      simplifyPolyline([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 10 },
      ]),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
    ]);
  });

  it('keeps corners', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 40, y: 20 },
    ];
    expect(simplifyPolyline(points)).toEqual(points);
  });
});
