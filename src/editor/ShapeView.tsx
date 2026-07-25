import type { Shape } from '@/schematic/shapes';

/**
 * Renders one declarative shape as SVG.
 *
 * Strokes and fills come from `currentColor` so a symbol's appearance is set
 * entirely by the class on its parent group. That is what lets the same symbol
 * data render as a normal part, a selected part, a palette thumbnail, and an
 * exported SVG without any of them knowing about the others.
 */
export function ShapeView({ shape, index }: { shape: Shape; index: number }) {
  const key = `${shape.type}-${index}`;

  switch (shape.type) {
    case 'line':
      return (
        <line
          key={key}
          x1={shape.x1}
          y1={shape.y1}
          x2={shape.x2}
          y2={shape.y2}
          strokeWidth={shape.width ?? 1.6}
          strokeLinecap="round"
        />
      );

    case 'polyline': {
      const points = pairs(shape.points);
      return shape.closed ? (
        <polygon
          key={key}
          points={points}
          strokeWidth={shape.width ?? 1.6}
          fill={shape.fill ? 'currentColor' : 'none'}
          strokeLinejoin="round"
        />
      ) : (
        <polyline
          key={key}
          points={points}
          strokeWidth={shape.width ?? 1.6}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      );
    }

    case 'rect':
      return (
        <rect
          key={key}
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={shape.radius ?? 0}
          strokeWidth={1.6}
          fill={shape.fill ? 'currentColor' : 'none'}
        />
      );

    case 'circle':
      return (
        <circle
          key={key}
          cx={shape.cx}
          cy={shape.cy}
          r={shape.r}
          strokeWidth={shape.width ?? 1.6}
          fill={shape.fill ? 'currentColor' : 'none'}
        />
      );

    case 'path':
      return (
        <path
          key={key}
          d={shape.d}
          strokeWidth={shape.width ?? 1.6}
          fill={shape.fill ? 'currentColor' : 'none'}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      );

    case 'text':
      return (
        <text
          key={key}
          x={shape.x}
          y={shape.y}
          fontSize={shape.size ?? 9}
          textAnchor={shape.anchor ?? 'middle'}
          fill="currentColor"
          stroke="none"
          className="select-none font-sans"
        >
          {shape.text}
        </text>
      );
  }
}

function pairs(values: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < values.length; i += 2) parts.push(`${values[i]},${values[i + 1]}`);
  return parts.join(' ');
}

/** Renders a whole shape list. */
export function Shapes({ shapes }: { shapes: Shape[] }) {
  return (
    <>
      {shapes.map((shape, index) => (
        <ShapeView key={index} shape={shape} index={index} />
      ))}
    </>
  );
}
