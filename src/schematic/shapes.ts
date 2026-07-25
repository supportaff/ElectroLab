/**
 * Declarative symbol geometry.
 *
 * Symbols are data rather than JSX so the same definition drives the canvas,
 * the palette thumbnails, and SVG export — three renderers that would
 * otherwise drift apart. Coordinates are in canvas units, centred on the
 * symbol's origin, with pins on grid multiples.
 */

export type Shape =
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number; width?: number }
  | { type: 'polyline'; points: number[]; width?: number; closed?: boolean; fill?: boolean }
  | {
      type: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      radius?: number;
      fill?: boolean;
    }
  | { type: 'circle'; cx: number; cy: number; r: number; fill?: boolean; width?: number }
  | { type: 'path'; d: string; fill?: boolean; width?: number }
  | {
      type: 'text';
      x: number;
      y: number;
      text: string;
      size?: number;
      anchor?: 'start' | 'middle' | 'end';
    };

export const line = (x1: number, y1: number, x2: number, y2: number, width?: number): Shape => ({
  type: 'line',
  x1,
  y1,
  x2,
  y2,
  width,
});

export const polyline = (
  points: number[],
  options: { closed?: boolean; fill?: boolean } = {},
): Shape => ({
  type: 'polyline',
  points,
  ...options,
});

export const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  options: { radius?: number; fill?: boolean } = {},
): Shape => ({ type: 'rect', x, y, width, height, ...options });

export const circle = (cx: number, cy: number, r: number, fill = false): Shape => ({
  type: 'circle',
  cx,
  cy,
  r,
  fill,
});

export const path = (d: string, fill = false): Shape => ({ type: 'path', d, fill });

export const label = (
  x: number,
  y: number,
  text: string,
  size = 9,
  anchor: 'start' | 'middle' | 'end' = 'middle',
): Shape => ({ type: 'text', x, y, text, size, anchor });

/** The zig-zag body shared by every resistor-like symbol. */
export function zigzag(halfWidth: number, amplitude: number, peaks = 6): Shape {
  const points: number[] = [-halfWidth, 0];
  const span = (halfWidth * 2) / peaks;
  for (let i = 0; i < peaks; i++) {
    const x = -halfWidth + span * (i + 0.5);
    points.push(x, i % 2 === 0 ? -amplitude : amplitude);
  }
  points.push(halfWidth, 0);
  return polyline(points);
}

/** Sine-wave glyph used inside AC source circles. */
export function sineGlyph(radius: number): Shape {
  const r = radius * 0.7;
  return path(`M ${-r} 0 Q ${-r / 2} ${-r} 0 0 T ${r} 0`);
}

export interface ShapeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Bounding box of a shape list, in the symbol's local frame.
 *
 * Used to place reference and value annotations clear of the body. Deriving
 * this from the geometry rather than hard-coding an offset per component means
 * a tall symbol like a battery and a wide one like a resistor each get labels
 * where there is actually room, with no per-symbol tuning to keep in sync.
 */
export function boundsOfShapes(shapes: Shape[]): ShapeBounds {
  const bounds: ShapeBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  const include = (x: number, y: number) => {
    if (x < bounds.minX) bounds.minX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y > bounds.maxY) bounds.maxY = y;
  };

  for (const shape of shapes) {
    switch (shape.type) {
      case 'line':
        include(shape.x1, shape.y1);
        include(shape.x2, shape.y2);
        break;
      case 'polyline':
        for (let i = 0; i < shape.points.length; i += 2) {
          include(shape.points[i], shape.points[i + 1]);
        }
        break;
      case 'rect':
        include(shape.x, shape.y);
        include(shape.x + shape.width, shape.y + shape.height);
        break;
      case 'circle':
        include(shape.cx - shape.r, shape.cy - shape.r);
        include(shape.cx + shape.r, shape.cy + shape.r);
        break;
      case 'path': {
        // Sample the numeric literals in the path data. Control points always
        // lie within a curve's convex hull, so this never under-estimates.
        const numbers = shape.d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
        for (let i = 0; i + 1 < numbers.length; i += 2) include(numbers[i], numbers[i + 1]);
        break;
      }
      case 'text': {
        const size = shape.size ?? 9;
        const width = shape.text.length * size * 0.6;
        const offset = shape.anchor === 'end' ? -width : shape.anchor === 'middle' ? -width / 2 : 0;
        include(shape.x + offset, shape.y - size);
        include(shape.x + offset + width, shape.y);
        break;
      }
    }
  }

  return bounds;
}

/** Arrowhead pointing along +x, used for current sources and signal flow. */
export function arrowHead(x: number, y: number, size = 4): Shape {
  return polyline([x - size, y - size, x + size, y, x - size, y + size], {
    closed: true,
    fill: true,
  });
}
