import type { Netlist, NetlistDevice } from '@engine/model/netlist';
import { placePoint, pointKey, pointOnSegment, type Point } from './geometry';
import { componentDefinition } from './library';
import type { Schematic, SchematicSymbol } from './types';

/** A resolved pin: which symbol, which pin index, and where it sits. */
export interface PlacedPin {
  symbolId: string;
  symbolRef: string;
  pinIndex: number;
  pinName: string;
  position: Point;
}

export interface ExtractedNet {
  /** Stable, human-readable net name. */
  name: string;
  /** Every grid point belonging to this net. */
  points: Point[];
  pins: PlacedPin[];
  isGround: boolean;
}

export interface ExtractionResult {
  netlist: Netlist;
  nets: ExtractedNet[];
  /** Net name for each grid point, so the canvas can colour wires by node. */
  netAtPoint: Map<string, string>;
  /** Pins that connect to nothing else — usually an unfinished circuit. */
  danglingPins: PlacedPin[];
  /** Grid points where three or more wire ends meet, needing a junction dot. */
  impliedJunctions: Point[];
}

/** Disjoint-set over grid point keys. */
class UnionFind {
  private readonly parent = new Map<string, string>();

  add(key: string): void {
    if (!this.parent.has(key)) this.parent.set(key, key);
  }

  find(key: string): string {
    this.add(key);
    let root = key;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    // Path compression keeps repeated lookups cheap on long wire runs.
    let cursor = key;
    while (this.parent.get(cursor) !== root) {
      const next = this.parent.get(cursor)!;
      this.parent.set(cursor, root);
      cursor = next;
    }
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootA, rootB);
  }

  keys(): string[] {
    return [...this.parent.keys()];
  }
}

/** Every pin of every symbol, in absolute canvas coordinates. */
export function placedPins(schematic: Schematic): PlacedPin[] {
  const pins: PlacedPin[] = [];
  for (const symbol of schematic.symbols) {
    const definition = componentDefinition(symbol.kind);
    if (!definition) continue;
    definition.pins.forEach((pin, pinIndex) => {
      pins.push({
        symbolId: symbol.id,
        symbolRef: symbol.ref,
        pinIndex,
        pinName: pin.name,
        position: placePoint(pin.position, symbol.position, symbol.rotation, symbol.mirrored),
      });
    });
  }
  return pins;
}

/**
 * Turns a drawn schematic into a netlist.
 *
 * The connectivity rules are the ones every schematic tool uses, chosen
 * because they let a student route a wire across a busy sheet without
 * accidentally shorting everything it passes:
 *
 * - Points that coincide are connected.
 * - A wire's endpoint landing anywhere on another wire connects to it.
 * - Two wires merely crossing do **not** connect unless a junction dot says so.
 * - A component pin sitting anywhere on a wire connects to it, so students do
 *   not have to land wire endpoints on pins with pixel precision.
 * - Net labels sharing a name are connected, wire or no wire.
 */
export function extractNetlist(schematic: Schematic): ExtractionResult {
  const union = new UnionFind();
  const pins = placedPins(schematic);

  // Wire vertices are joined along each polyline.
  for (const wire of schematic.wires) {
    for (let i = 0; i < wire.points.length; i++) {
      union.add(pointKey(wire.points[i]));
      if (i > 0) union.union(pointKey(wire.points[i - 1]), pointKey(wire.points[i]));
    }
  }

  for (const pin of pins) union.add(pointKey(pin.position));
  for (const junction of schematic.junctions) union.add(pointKey(junction.position));

  // A wire endpoint or junction dot lying on another wire joins that wire.
  const attachPoints: Point[] = [
    ...schematic.wires.flatMap((wire) => [wire.points[0], wire.points[wire.points.length - 1]]),
    ...schematic.junctions.map((junction) => junction.position),
    ...pins.map((pin) => pin.position),
  ].filter(Boolean);

  for (const wire of schematic.wires) {
    for (let i = 1; i < wire.points.length; i++) {
      const a = wire.points[i - 1];
      const b = wire.points[i];
      for (const candidate of attachPoints) {
        if (pointOnSegment(candidate, a, b)) {
          union.union(pointKey(candidate), pointKey(a));
        }
      }
    }
  }

  // Net labels bind by name across the whole sheet.
  const labelGroups = new Map<string, string[]>();
  for (const symbol of schematic.symbols) {
    if (symbol.kind !== 'netLabel') continue;
    const name = String(symbol.params.name ?? '').trim();
    if (!name) continue;
    const pin = pins.find((candidate) => candidate.symbolId === symbol.id);
    if (!pin) continue;
    const group = labelGroups.get(name) ?? [];
    group.push(pointKey(pin.position));
    labelGroups.set(name, group);
  }
  for (const group of labelGroups.values()) {
    for (let i = 1; i < group.length; i++) union.union(group[0], group[i]);
  }

  // Ground symbols all reference the same node.
  const groundKeys: string[] = [];
  for (const symbol of schematic.symbols) {
    if (symbol.kind !== 'ground') continue;
    const pin = pins.find((candidate) => candidate.symbolId === symbol.id);
    if (pin) groundKeys.push(pointKey(pin.position));
  }
  for (let i = 1; i < groundKeys.length; i++) union.union(groundKeys[0], groundKeys[i]);

  // Group points into nets and give each a stable name.
  const groups = new Map<string, string[]>();
  for (const key of union.keys()) {
    const root = union.find(key);
    const group = groups.get(root) ?? [];
    group.push(key);
    groups.set(root, group);
  }

  const groundRoots = new Set(groundKeys.map((key) => union.find(key)));
  const explicitNames = new Map<string, string>();
  for (const [name, group] of labelGroups) {
    explicitNames.set(union.find(group[0]), name);
  }

  const nets: ExtractedNet[] = [];
  const netAtPoint = new Map<string, string>();
  let anonymousCounter = 0;

  // Sort roots so net numbering is deterministic across runs.
  const sortedRoots = [...groups.keys()].sort();

  for (const root of sortedRoots) {
    const keys = groups.get(root)!;
    const isGround = groundRoots.has(root);
    let name: string;
    if (isGround) name = 'GND';
    else if (explicitNames.has(root)) name = explicitNames.get(root)!;
    else {
      anonymousCounter += 1;
      name = `N${anonymousCounter}`;
    }

    const netPoints = keys.map((key) => {
      const [x, y] = key.split(',').map(Number);
      return { x, y };
    });
    const netPins = pins.filter((pin) => union.find(pointKey(pin.position)) === root);

    nets.push({ name, points: netPoints, pins: netPins, isGround });
    for (const key of keys) netAtPoint.set(key, name);
  }

  // Build the engine-facing netlist.
  const devices: NetlistDevice[] = [];
  for (const symbol of schematic.symbols) {
    const definition = componentDefinition(symbol.kind);
    if (!definition) continue;

    const symbolPins = pins.filter((pin) => pin.symbolId === symbol.id);
    symbolPins.sort((a, b) => a.pinIndex - b.pinIndex);

    devices.push({
      id: symbol.id,
      kind: symbol.kind,
      ref: symbol.ref,
      nets: symbolPins.map(
        (pin) => netAtPoint.get(pointKey(pin.position)) ?? `${symbol.id}_pin${pin.pinIndex}`,
      ),
      params: { ...symbol.params },
    });
  }

  const groundNets = nets.filter((net) => net.isGround).map((net) => net.name);

  // A pin is dangling when it shares its net with nothing else.
  const danglingPins = pins.filter((pin) => {
    const net = nets.find((candidate) => candidate.pins.includes(pin));
    if (!net) return true;
    if (net.isGround) return false;
    // A single-pin symbol on a net of its own is genuinely unconnected.
    return net.pins.length < 2 && net.points.length < 2;
  });

  return {
    netlist: { devices, groundNets, title: schematic.name },
    nets,
    netAtPoint,
    danglingPins,
    impliedJunctions: findImpliedJunctions(schematic),
  };
}

/**
 * Points where three or more wire ends meet, or a wire ends on another wire.
 * The canvas draws a dot at each so the connection is visible without the user
 * having to place one by hand.
 */
export function findImpliedJunctions(schematic: Schematic): Point[] {
  const endpointCounts = new Map<string, { point: Point; count: number }>();

  const note = (candidate: Point) => {
    const key = pointKey(candidate);
    const entry = endpointCounts.get(key) ?? { point: candidate, count: 0 };
    entry.count += 1;
    endpointCounts.set(key, entry);
  };

  for (const wire of schematic.wires) {
    if (wire.points.length === 0) continue;
    note(wire.points[0]);
    note(wire.points[wire.points.length - 1]);
  }

  const junctions: Point[] = [];
  for (const { point: candidate, count } of endpointCounts.values()) {
    if (count >= 3) junctions.push(candidate);
  }

  // A wire ending part-way along another wire is always a real connection.
  for (const wire of schematic.wires) {
    const ends = [wire.points[0], wire.points[wire.points.length - 1]].filter(Boolean);
    for (const end of ends) {
      for (const other of schematic.wires) {
        if (other.id === wire.id) continue;
        for (let i = 1; i < other.points.length; i++) {
          const a = other.points[i - 1];
          const b = other.points[i];
          const isEndpointOfOther =
            (end.x === a.x && end.y === a.y) || (end.x === b.x && end.y === b.y);
          if (!isEndpointOfOther && pointOnSegment(end, a, b)) {
            if (!junctions.some((j) => j.x === end.x && j.y === end.y)) junctions.push(end);
          }
        }
      }
    }
  }

  return junctions;
}

/** Absolute pin positions for one symbol, in declared pin order. */
export function symbolPinPositions(symbol: SchematicSymbol): Point[] {
  const definition = componentDefinition(symbol.kind);
  if (!definition) return [];
  return definition.pins.map((pin) =>
    placePoint(pin.position, symbol.position, symbol.rotation, symbol.mirrored),
  );
}
