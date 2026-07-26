import { clsx } from 'clsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatValue } from '@engine/math/units';

export interface PlotSeries {
  id: string;
  label: string;
  colour: string;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  visible?: boolean;
  /** Drawn as steps rather than lines — used for digital timing diagrams. */
  step?: boolean;
}

export interface PlotProps {
  series: PlotSeries[];
  xLabel?: string;
  yLabel?: string;
  xUnit?: string;
  yUnit?: string;
  xScale?: 'linear' | 'log';
  /** Fixed axis ranges. Omit either to auto-fit that axis to the data. */
  xDomain?: [number, number];
  yDomain?: [number, number];
  /** Vertical marker, e.g. the transient playhead. */
  marker?: number;
  height?: number;
  className?: string;
  /** Shows a crosshair with per-series readouts on hover. */
  interactive?: boolean;
  emptyMessage?: string;
}

const MARGIN = { top: 10, right: 12, bottom: 30, left: 58 };

/**
 * A compact time- and frequency-domain plot.
 *
 * Waveforms are decimated to roughly one column of pixels before being drawn.
 * A transient run can hold a hundred thousand samples, and asking the browser
 * to lay out a path with that many vertices drops frames during playback —
 * while a min/max decimation preserves every spike the eye could resolve.
 */
export function Plot({
  series,
  xLabel,
  yLabel,
  xUnit = '',
  yUnit = '',
  xScale = 'linear',
  xDomain,
  yDomain,
  marker,
  height = 220,
  className,
  interactive = true,
  emptyMessage = 'No data yet — run a simulation to see waveforms here.',
}: PlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hoverX, setHoverX] = useState<number | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0) setWidth(box.width);
    });
    observer.observe(element);
    setWidth(element.clientWidth || 600);
    return () => observer.disconnect();
  }, []);

  const visible = useMemo(
    () => series.filter((s) => s.visible !== false && s.x.length > 0),
    [series],
  );

  const plotWidth = Math.max(40, width - MARGIN.left - MARGIN.right);
  const plotHeight = Math.max(40, height - MARGIN.top - MARGIN.bottom);

  const domains = useMemo(
    () => computeDomains(visible, xDomain, yDomain, xScale),
    [visible, xDomain, yDomain, xScale],
  );

  const toScreenX = useMemo(() => {
    const [min, max] = domains.x;
    if (xScale === 'log') {
      const logMin = Math.log10(Math.max(min, 1e-12));
      const logMax = Math.log10(Math.max(max, min * 1.0001));
      return (value: number) =>
        MARGIN.left +
        ((Math.log10(Math.max(value, 1e-12)) - logMin) / (logMax - logMin || 1)) * plotWidth;
    }
    return (value: number) => MARGIN.left + ((value - min) / (max - min || 1)) * plotWidth;
  }, [domains.x, plotWidth, xScale]);

  const toScreenY = useMemo(() => {
    const [min, max] = domains.y;
    return (value: number) =>
      MARGIN.top + plotHeight - ((value - min) / (max - min || 1)) * plotHeight;
  }, [domains.y, plotHeight]);

  const paths = useMemo(
    () =>
      visible.map((s) => ({
        id: s.id,
        colour: s.colour,
        d: buildPath(s, toScreenX, toScreenY, plotWidth, domains.x),
      })),
    [visible, toScreenX, toScreenY, plotWidth, domains.x],
  );

  const xTicks = useMemo(
    () => (xScale === 'log' ? logTicks(domains.x) : niceTicks(domains.x, 6)),
    [domains.x, xScale],
  );
  const yTicks = useMemo(() => niceTicks(domains.y, 5), [domains.y]);

  const readouts = useMemo(() => {
    if (hoverX === null) return null;
    const dataX = screenToData(hoverX, domains.x, plotWidth, xScale);
    return {
      x: dataX,
      values: visible.map((s) => ({
        id: s.id,
        label: s.label,
        colour: s.colour,
        value: sampleAt(s, dataX),
      })),
    };
  }, [hoverX, domains.x, plotWidth, xScale, visible]);

  if (visible.length === 0) {
    return (
      <div
        ref={containerRef}
        className={clsx('flex items-center justify-center rounded-md bg-surface-0 p-6', className)}
        style={{ height }}
      >
        <p className="max-w-xs text-center text-xs text-ink-faint">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div ref={containerRef} className={clsx('relative', className)}>
      <svg
        width={width}
        height={height}
        className="block select-none"
        onPointerMove={(event) => {
          if (!interactive) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const x = event.clientX - rect.left;
          setHoverX(x >= MARGIN.left && x <= MARGIN.left + plotWidth ? x : null);
        }}
        onPointerLeave={() => setHoverX(null)}
        role="img"
        aria-label={`${yLabel ?? 'Value'} against ${xLabel ?? 'time'}`}
      >
        <rect
          x={MARGIN.left}
          y={MARGIN.top}
          width={plotWidth}
          height={plotHeight}
          className="fill-surface-0 stroke-line"
          strokeWidth={1}
        />

        {/* Gridlines and tick labels */}
        <g className="text-ink-faint">
          {xTicks.map((tick) => {
            const x = toScreenX(tick);
            if (x < MARGIN.left - 1 || x > MARGIN.left + plotWidth + 1) return null;
            return (
              <g key={`x${tick}`}>
                <line
                  x1={x}
                  y1={MARGIN.top}
                  x2={x}
                  y2={MARGIN.top + plotHeight}
                  className="stroke-line"
                  strokeWidth={0.6}
                  strokeDasharray="2 3"
                />
                <text
                  x={x}
                  y={MARGIN.top + plotHeight + 14}
                  fontSize={10}
                  textAnchor="middle"
                  fill="currentColor"
                  className="tabular"
                >
                  {formatValue(tick, { unit: xUnit, precision: 3 })}
                </text>
              </g>
            );
          })}

          {yTicks.map((tick) => {
            const y = toScreenY(tick);
            return (
              <g key={`y${tick}`}>
                <line
                  x1={MARGIN.left}
                  y1={y}
                  x2={MARGIN.left + plotWidth}
                  y2={y}
                  className={clsx('stroke-line', Math.abs(tick) < 1e-15 && 'stroke-ink-faint')}
                  strokeWidth={Math.abs(tick) < 1e-15 ? 1 : 0.6}
                  strokeDasharray={Math.abs(tick) < 1e-15 ? undefined : '2 3'}
                />
                <text
                  x={MARGIN.left - 6}
                  y={y + 3}
                  fontSize={10}
                  textAnchor="end"
                  fill="currentColor"
                  className="tabular"
                >
                  {formatValue(tick, { unit: yUnit, precision: 3 })}
                </text>
              </g>
            );
          })}
        </g>

        {/* Traces */}
        <g clipPath="url(#plot-clip)">
          <defs>
            <clipPath id="plot-clip">
              <rect x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} />
            </clipPath>
          </defs>
          {paths.map((entry) => (
            <path
              key={entry.id}
              d={entry.d}
              fill="none"
              stroke={entry.colour}
              strokeWidth={1.6}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        </g>

        {/* Playhead */}
        {marker !== undefined && (
          <line
            x1={toScreenX(marker)}
            y1={MARGIN.top}
            x2={toScreenX(marker)}
            y2={MARGIN.top + plotHeight}
            className="stroke-accent"
            strokeWidth={1.4}
          />
        )}

        {/* Hover crosshair */}
        {hoverX !== null && (
          <line
            x1={hoverX}
            y1={MARGIN.top}
            x2={hoverX}
            y2={MARGIN.top + plotHeight}
            className="stroke-ink-faint"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        )}

        {xLabel && (
          <text
            x={MARGIN.left + plotWidth / 2}
            y={height - 2}
            fontSize={10}
            textAnchor="middle"
            className="fill-ink-muted"
          >
            {xLabel}
          </text>
        )}
        {yLabel && (
          <text
            x={12}
            y={MARGIN.top + plotHeight / 2}
            fontSize={10}
            textAnchor="middle"
            className="fill-ink-muted"
            transform={`rotate(-90 12 ${MARGIN.top + plotHeight / 2})`}
          >
            {yLabel}
          </text>
        )}
      </svg>

      {readouts && (
        <div
          className="pointer-events-none absolute top-2 rounded-md border border-line bg-surface-1/95 px-2 py-1.5 text-[11px] shadow-panel"
          style={{
            left: Math.min(Math.max(hoverX! + 10, 4), Math.max(4, width - 150)),
          }}
        >
          <div className="tabular text-ink-muted">
            {formatValue(readouts.x, { unit: xUnit, precision: 4 })}
          </div>
          {readouts.values.map((entry) => (
            <div key={entry.id} className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: entry.colour }}
              />
              <span className="text-ink-muted">{entry.label}</span>
              <span className="ml-auto tabular font-medium text-ink">
                {entry.value === null
                  ? '—'
                  : formatValue(entry.value, { unit: yUnit, precision: 4 })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function computeDomains(
  series: PlotSeries[],
  xDomain: [number, number] | undefined,
  yDomain: [number, number] | undefined,
  xScale: 'linear' | 'log',
): { x: [number, number]; y: [number, number] } {
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;

  for (const s of series) {
    for (let i = 0; i < s.x.length; i++) {
      const x = s.x[i];
      if (xScale === 'log' && x <= 0) continue;
      if (x < xMin) xMin = x;
      if (x > xMax) xMax = x;
    }
    for (let i = 0; i < s.y.length; i++) {
      const y = s.y[i];
      if (!Number.isFinite(y)) continue;
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
  }

  if (!Number.isFinite(xMin)) {
    xMin = 0;
    xMax = 1;
  }
  if (!Number.isFinite(yMin)) {
    yMin = 0;
    yMax = 1;
  }

  // A flat trace still needs a visible axis range, and a little headroom keeps
  // peaks from touching the frame.
  if (yMax - yMin < 1e-12) {
    const centre = (yMax + yMin) / 2 || 0;
    const span = Math.max(Math.abs(centre) * 0.1, 1);
    yMin = centre - span;
    yMax = centre + span;
  } else {
    const padding = (yMax - yMin) * 0.08;
    yMin -= padding;
    yMax += padding;
  }

  return {
    x: xDomain ?? [xMin, xMax === xMin ? xMin + 1 : xMax],
    y: yDomain ?? [yMin, yMax],
  };
}

/**
 * Builds the SVG path for one series, decimating to at most two vertices per
 * horizontal pixel (the minimum and maximum in that column) so fast transients
 * remain visible while the vertex count stays bounded.
 */
function buildPath(
  series: PlotSeries,
  toScreenX: (value: number) => number,
  toScreenY: (value: number) => number,
  plotWidth: number,
  xDomain: [number, number],
): string {
  const { x, y } = series;
  const count = Math.min(x.length, y.length);
  if (count === 0) return '';

  const targetColumns = Math.max(1, Math.round(plotWidth));
  const parts: string[] = [];

  if (count <= targetColumns * 2) {
    for (let i = 0; i < count; i++) {
      if (!Number.isFinite(y[i])) continue;
      const px = toScreenX(x[i]);
      const py = toScreenY(y[i]);
      if (parts.length === 0) parts.push(`M ${px.toFixed(2)} ${py.toFixed(2)}`);
      else if (series.step) parts.push(`H ${px.toFixed(2)} V ${py.toFixed(2)}`);
      else parts.push(`L ${px.toFixed(2)} ${py.toFixed(2)}`);
    }
    return parts.join(' ');
  }

  const [domainMin, domainMax] = xDomain;
  const columnWidth = (domainMax - domainMin) / targetColumns;
  let column = 0;
  let columnMin = Infinity;
  let columnMax = -Infinity;
  let started = false;

  const flush = () => {
    if (columnMin === Infinity) return;
    const px = toScreenX(domainMin + (column + 0.5) * columnWidth);
    const top = toScreenY(columnMax);
    const bottom = toScreenY(columnMin);
    if (!started) {
      parts.push(`M ${px.toFixed(2)} ${top.toFixed(2)}`);
      started = true;
    } else {
      parts.push(`L ${px.toFixed(2)} ${top.toFixed(2)}`);
    }
    if (Math.abs(top - bottom) > 0.5) parts.push(`L ${px.toFixed(2)} ${bottom.toFixed(2)}`);
    columnMin = Infinity;
    columnMax = -Infinity;
  };

  for (let i = 0; i < count; i++) {
    const value = y[i];
    if (!Number.isFinite(value)) continue;
    const targetColumn = Math.min(
      targetColumns - 1,
      Math.max(0, Math.floor((x[i] - domainMin) / (columnWidth || 1))),
    );
    if (targetColumn !== column) {
      flush();
      column = targetColumn;
    }
    if (value < columnMin) columnMin = value;
    if (value > columnMax) columnMax = value;
  }
  flush();

  return parts.join(' ');
}

function screenToData(
  screenX: number,
  domain: [number, number],
  plotWidth: number,
  scale: 'linear' | 'log',
): number {
  const fraction = (screenX - MARGIN.left) / (plotWidth || 1);
  if (scale === 'log') {
    const logMin = Math.log10(Math.max(domain[0], 1e-12));
    const logMax = Math.log10(Math.max(domain[1], 1e-12));
    return Math.pow(10, logMin + fraction * (logMax - logMin));
  }
  return domain[0] + fraction * (domain[1] - domain[0]);
}

/** Nearest sample to a data-space x position. */
function sampleAt(series: PlotSeries, targetX: number): number | null {
  const { x, y } = series;
  if (x.length === 0) return null;

  // Sample arrays are monotonically increasing, so binary search is exact.
  let low = 0;
  let high = x.length - 1;
  while (low < high - 1) {
    const middle = (low + high) >> 1;
    if (x[middle] <= targetX) low = middle;
    else high = middle;
  }
  const pick = Math.abs(x[low] - targetX) <= Math.abs(x[high] - targetX) ? low : high;
  return Number.isFinite(y[pick]) ? y[pick] : null;
}

/** Round tick values at 1/2/5 × 10ⁿ spacing. */
export function niceTicks([min, max]: [number, number], target: number): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];

  const rough = span / target;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const normalised = rough / magnitude;
  const step = (normalised <= 1.5 ? 1 : normalised <= 3 ? 2 : normalised <= 7 ? 5 : 10) * magnitude;

  const ticks: number[] = [];
  const first = Math.ceil(min / step) * step;
  for (let value = first; value <= max + step * 0.001; value += step) {
    // Re-round to kill the drift that accumulates over repeated addition.
    ticks.push(Number((Math.round(value / step) * step).toPrecision(12)));
  }
  return ticks;
}

/** Decade ticks for a logarithmic axis. */
export function logTicks([min, max]: [number, number]): number[] {
  const low = Math.floor(Math.log10(Math.max(min, 1e-12)));
  const high = Math.ceil(Math.log10(Math.max(max, 1e-12)));
  const ticks: number[] = [];
  for (let decade = low; decade <= high; decade++) {
    const value = Math.pow(10, decade);
    if (value >= min * 0.999 && value <= max * 1.001) ticks.push(value);
  }
  return ticks.length >= 2 ? ticks : [min, max];
}
