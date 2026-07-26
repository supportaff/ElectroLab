/**
 * Schematic geometry.
 *
 * Everything on the canvas lives on a fixed grid. Snapping is not a
 * convenience here — it is what makes connectivity decidable: two things are
 * connected exactly when they occupy the same grid point, with no tolerance
 * band and no ambiguity about what the user meant.
 */

/** Canvas units per grid step. Symbol pins always land on a multiple of this. */
export const GRID = 10;

export interface Point {
  x: number;
  y: number;
}

export type Rotation = 0 | 90 | 180 | 270;

export const point = (x: number, y: number): Point => ({ x, y });

export function snapToGrid(value: number): number {
  return Math.round(value / GRID) * GRID;
}

export function snapPoint(p: Point): Point {
  return { x: snapToGrid(p.x), y: snapToGrid(p.y) };
}

export function pointsEqual(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Stable string key for a grid point, used to index connectivity maps. */
export function pointKey(p: Point): string {
  return `${p.x},${p.y}`;
}

export function parsePointKey(key: string): Point {
  const [x, y] = key.split(',').map(Number);
  return { x, y };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Applies a symbol's rotation and mirroring to a point defined in its local
 * frame. Mirroring is applied first, about the vertical axis, matching how the
 * toolbar button reads: "flip left-to-right, then rotate".
 */
export function transformPoint(local: Point, rotation: Rotation, mirrored: boolean): Point {
  const x = mirrored ? -local.x : local.x;
  const y = local.y;

  switch (rotation) {
    case 90:
      return { x: -y, y: x };
    case 180:
      return { x: -x, y: -y };
    case 270:
      return { x: y, y: -x };
    default:
      return { x, y };
  }
}

/** Absolute canvas position of a symbol-local point. */
export function placePoint(
  local: Point,
  origin: Point,
  rotation: Rotation,
  mirrored: boolean,
): Point {
  const rotated = transformPoint(local, rotation, mirrored);
  return { x: origin.x + rotated.x, y: origin.y + rotated.y };
}

export function nextRotation(rotation: Rotation, direction: 1 | -1 = 1): Rotation {
  const steps: Rotation[] = [0, 90, 180, 270];
  const index = steps.indexOf(rotation);
  return steps[(index + direction + 4) % 4];
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function rectContains(rect: Rect, p: Point): boolean {
  return (
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
  );
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  );
}

export function expandRect(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + by * 2,
    height: rect.height + by * 2,
  };
}

/** Bounding box of a set of points, or `null` when the set is empty. */
export function boundsOf(points: Point[]): Rect | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * True when `p` lies on the axis-aligned segment `a`–`b`, endpoints included.
 * Only horizontal and vertical segments exist on a schematic, so this needs no
 * floating-point tolerance.
 */
export function pointOnSegment(p: Point, a: Point, b: Point): boolean {
  if (a.x === b.x) {
    return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  }
  if (a.y === b.y) {
    return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
  }
  // Diagonal segments are rejected rather than approximated: allowing them
  // would make "is this pin on this wire" a question of rounding.
  return false;
}

/** Squared distance from a point to an axis-aligned segment, for hit testing. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/**
 * Routes an orthogonal path between two points.
 *
 * Wires are drawn as at most two segments with a single corner. `preferHorizontal`
 * decides which way the corner turns, and the caller flips it as the user drags
 * so the wire follows the direction of travel rather than snapping arbitrarily.
 */
export function routeOrthogonal(from: Point, to: Point, preferHorizontal: boolean): Point[] {
  if (from.x === to.x || from.y === to.y) return [from, to];
  const corner = preferHorizontal ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
  return [from, corner, to];
}
