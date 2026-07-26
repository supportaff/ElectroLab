import { componentDefinition } from '@/schematic/library';
import { boundsOf, placePoint, type Point } from '@/schematic/geometry';
import type { Shape } from '@/schematic/shapes';
import { symbolPinPositions } from '@/schematic/netlist';
import type { Schematic, SchematicSymbol } from '@/schematic/types';
import { describeValue } from '@/editor/SymbolView';
import type { TransientPayload, AcPayload } from '@/simulation/protocol';

export interface SvgOptions {
  /** Padding around the circuit's bounding box, in canvas units. */
  padding?: number;
  /** Colours suited to printing on white paper rather than to the screen. */
  theme?: 'light' | 'dark';
  includeLabels?: boolean;
}

/**
 * Renders a schematic to a standalone SVG string.
 *
 * The serialiser walks the same `Shape` data the canvas renders, so an
 * exported diagram cannot drift away from what the student saw. It is written
 * by hand rather than via `react-dom/server` to keep that dependency — and
 * roughly 15 kB — out of the client bundle.
 */
export function exportSvg(schematic: Schematic, options: SvgOptions = {}): string {
  const { padding = 60, theme = 'light', includeLabels = true } = options;

  const colours =
    theme === 'dark'
      ? { background: '#0b1020', ink: '#e2e8f0', wire: '#94a3b8', muted: '#94a3b8' }
      : { background: '#ffffff', ink: '#0f172a', wire: '#334155', muted: '#475569' };

  const points: Point[] = [
    ...schematic.symbols.flatMap((symbol) => symbolPinPositions(symbol)),
    ...schematic.wires.flatMap((wire) => wire.points),
    ...schematic.annotations.map((annotation) => annotation.position),
  ];
  const bounds = boundsOf(points) ?? { x: -100, y: -100, width: 200, height: 200 };

  const x = bounds.x - padding;
  const y = bounds.y - padding;
  const width = bounds.width + padding * 2;
  const height = bounds.height + padding * 2;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}" width="${Math.round(width)}" height="${Math.round(height)}">`,
  );
  parts.push(`<title>${escapeXml(schematic.name)}</title>`);
  parts.push(
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${colours.background}"/>`,
  );

  // Wires first, so symbol bodies sit on top of them.
  for (const wire of schematic.wires) {
    const d = wire.points.map((p) => `${p.x},${p.y}`).join(' ');
    parts.push(
      `<polyline points="${d}" fill="none" stroke="${colours.wire}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }

  for (const junction of schematic.junctions) {
    parts.push(
      `<circle cx="${junction.position.x}" cy="${junction.position.y}" r="3.4" fill="${colours.ink}"/>`,
    );
  }

  for (const symbol of schematic.symbols) {
    const definition = componentDefinition(symbol.kind);
    if (!definition) continue;

    const transform = `translate(${symbol.position.x} ${symbol.position.y}) rotate(${symbol.rotation}) scale(${symbol.mirrored ? -1 : 1} 1)`;
    parts.push(`<g transform="${transform}" stroke="${colours.ink}" fill="none">`);
    for (const shape of definition.shapes) parts.push(shapeToSvg(shape, colours.ink));
    parts.push('</g>');

    if (includeLabels) parts.push(labelsToSvg(symbol, colours.muted));
  }

  for (const annotation of schematic.annotations) {
    parts.push(
      `<text x="${annotation.position.x}" y="${annotation.position.y}" font-size="${annotation.size ?? 12}" font-family="sans-serif" fill="${colours.muted}">${escapeXml(annotation.text)}</text>`,
    );
  }

  parts.push('</svg>');
  return parts.join('\n');
}

function shapeToSvg(shape: Shape, ink: string): string {
  switch (shape.type) {
    case 'line':
      return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" stroke-width="${shape.width ?? 1.6}" stroke-linecap="round"/>`;
    case 'polyline': {
      const points = pairsToString(shape.points);
      return shape.closed
        ? `<polygon points="${points}" stroke-width="${shape.width ?? 1.6}" fill="${shape.fill ? ink : 'none'}" stroke-linejoin="round"/>`
        : `<polyline points="${points}" stroke-width="${shape.width ?? 1.6}" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    case 'rect':
      return `<rect x="${shape.x}" y="${shape.y}" width="${shape.width}" height="${shape.height}" rx="${shape.radius ?? 0}" stroke-width="1.6" fill="${shape.fill ? ink : 'none'}"/>`;
    case 'circle':
      return `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" stroke-width="${shape.width ?? 1.6}" fill="${shape.fill ? ink : 'none'}"/>`;
    case 'path':
      return `<path d="${shape.d}" stroke-width="${shape.width ?? 1.6}" fill="${shape.fill ? ink : 'none'}" stroke-linejoin="round" stroke-linecap="round"/>`;
    case 'text':
      return `<text x="${shape.x}" y="${shape.y}" font-size="${shape.size ?? 9}" text-anchor="${shape.anchor ?? 'middle'}" font-family="sans-serif" fill="${ink}" stroke="none">${escapeXml(shape.text)}</text>`;
  }
}

function labelsToSvg(symbol: SchematicSymbol, colour: string): string {
  if (symbol.kind === 'ground') return '';

  const definition = componentDefinition(symbol.kind);
  if (!definition) return '';

  // Mirrors the on-canvas placement rule: side labels for tall symbols,
  // stacked labels for wide ones.
  const pins = definition.pins.map((pin) =>
    placePoint(pin.position, { x: 0, y: 0 }, symbol.rotation, symbol.mirrored),
  );
  const spanX = Math.max(...pins.map((p) => Math.abs(p.x)), 20);
  const spanY = Math.max(...pins.map((p) => Math.abs(p.y)), 20);
  const vertical = spanY > spanX;

  const anchor = vertical ? 'start' : 'middle';
  const labelX = symbol.position.x + (vertical ? spanX + 10 : 0);
  const refY = symbol.position.y + (vertical ? -3 : -spanY - 10);
  const valueY = symbol.position.y + (vertical ? 11 : spanY + 20);

  const value = symbol.hideValue ? '' : describeValue(symbol);
  const lines = [
    `<text x="${labelX}" y="${refY}" font-size="10" text-anchor="${anchor}" font-family="sans-serif" fill="${colour}">${escapeXml(symbol.ref)}</text>`,
  ];
  if (value) {
    lines.push(
      `<text x="${labelX}" y="${valueY}" font-size="10" text-anchor="${anchor}" font-family="sans-serif" fill="${colour}">${escapeXml(value)}</text>`,
    );
  }
  return lines.join('\n');
}

function pairsToString(values: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < values.length; i += 2) parts.push(`${values[i]},${values[i + 1]}`);
  return parts.join(' ');
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Rasterises an SVG string to a PNG blob.
 *
 * The SVG is passed to the browser as a data URL rather than an object URL, so
 * the image is same-origin and the canvas stays untainted — an object URL
 * would make `toBlob` throw a security error in some browsers.
 */
export async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const dimensions = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg);
  const width = dimensions ? Number(dimensions[3]) : 800;
  const height = dimensions ? Number(dimensions[4]) : 600;

  const image = new Image();
  const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('The diagram could not be rendered to an image.'));
    image.src = encoded;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot render to a canvas.');

  context.scale(scale, scale);
  context.drawImage(image, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The image could not be encoded.'));
    }, 'image/png');
  });
}

/** Transient waveforms as CSV, one column per signal. */
export function transientToCsv(result: TransientPayload): string {
  const nets = Object.keys(result.netVoltages).sort();
  const devices = Object.keys(result.deviceCurrents).sort();

  const header = [
    'time_s',
    ...nets.map((net) => `V(${net})`),
    ...devices.map((id) => `I(${result.finalMeasurements[id]?.ref ?? id})`),
  ];

  const rows: string[] = [header.join(',')];
  for (let i = 0; i < result.time.length; i++) {
    const row = [
      formatCsv(result.time[i]),
      ...nets.map((net) => formatCsv(result.netVoltages[net][i])),
      ...devices.map((id) => formatCsv(result.deviceCurrents[id][i])),
    ];
    rows.push(row.join(','));
  }
  return rows.join('\n');
}

/** Frequency response as CSV, with magnitude and phase per net. */
export function acToCsv(result: AcPayload): string {
  const nets = Object.keys(result.netMagnitudeDb).sort();
  const header = [
    'frequency_hz',
    ...nets.flatMap((net) => [`|V(${net})|_dB`, `phase(V(${net}))_deg`]),
  ];

  const rows: string[] = [header.join(',')];
  for (let i = 0; i < result.frequencies.length; i++) {
    const row = [
      formatCsv(result.frequencies[i]),
      ...nets.flatMap((net) => [
        formatCsv(result.netMagnitudeDb[net][i]),
        formatCsv(result.netPhaseDegrees[net][i]),
      ]),
    ];
    rows.push(row.join(','));
  }
  return rows.join('\n');
}

function formatCsv(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  return String(Number(value.toPrecision(8)));
}

/** Triggers a browser download of text or binary content. */
export function downloadFile(filename: string, content: string | Blob, mimeType = 'text/plain') {
  const blob = typeof content === 'string' ? new Blob([content], { type: mimeType }) : content;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
