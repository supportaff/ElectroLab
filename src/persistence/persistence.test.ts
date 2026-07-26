import { describe, expect, it } from 'vitest';
import { ledCircuit, transistorSwitch, voltageDivider } from '@/examples/circuits';
import { extractNetlist } from '@/schematic/netlist';
import { emptySchematic } from '@/schematic/types';
import { exportSvg, transientToCsv } from './exporters';
import { parseSchematicFile, serialiseSchematic, suggestedFilename } from './format';
import { decodeShareLink, encodeShareLink } from './share';
import { exportSpiceNetlist } from './spice';

describe('.elab file format', () => {
  it('round-trips a circuit without losing anything', () => {
    const original = voltageDivider();
    const parsed = parseSchematicFile(serialiseSchematic(original));

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.schematic.name).toBe(original.name);
    expect(parsed.schematic.symbols).toHaveLength(original.symbols.length);
    expect(parsed.schematic.wires).toHaveLength(original.wires.length);
    expect(parsed.schematic.junctions).toHaveLength(original.junctions.length);

    // The reloaded circuit must still connect up the same way.
    const before = extractNetlist(original);
    const after = extractNetlist(parsed.schematic);
    expect(after.nets.length).toBe(before.nets.length);
  });

  it('rejects a file that is not JSON', () => {
    const parsed = parseSchematicFile('not a circuit');
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/not valid JSON/i);
  });

  it('rejects JSON that is not an ElectroLab file', () => {
    const parsed = parseSchematicFile('{"hello":"world"}');
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/not saved by ElectroLab/i);
  });

  it('refuses a file from a newer version rather than mangling it', () => {
    const parsed = parseSchematicFile(
      JSON.stringify({ format: 'electrolab', version: 99, schematic: emptySchematic() }),
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/newer version/i);
  });

  it('migrates a pre-versioned file and fills in what it lacks', () => {
    const legacy = {
      format: 'electrolab',
      version: 0,
      schematic: {
        id: 'old',
        name: 'Legacy circuit',
        symbols: [],
        wires: [],
        // No junctions or annotations — these did not exist yet.
      },
    };

    const parsed = parseSchematicFile(JSON.stringify(legacy));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.migrated).toBe(true);
    expect(parsed.schematic.junctions).toEqual([]);
    expect(parsed.schematic.annotations).toEqual([]);
    expect(parsed.schematic.name).toBe('Legacy circuit');
  });

  it('suggests a safe filename', () => {
    const circuit = { ...emptySchematic('My  LED / Circuit!!') };
    expect(suggestedFilename(circuit)).toBe('my-led-circuit.elab');
    expect(suggestedFilename({ ...emptySchematic('') }, 'svg')).toMatch(/\.svg$/);
  });
});

describe('SPICE export', () => {
  it('writes recognisable cards and uses node 0 for ground', () => {
    const netlist = exportSpiceNetlist(voltageDivider());

    expect(netlist).toMatch(/^\* Voltage divider/m);
    expect(netlist).toMatch(/^R1 \S+ \S+ 1000$/m);
    expect(netlist).toMatch(/^R2 \S+ \S+ 2000$/m);
    expect(netlist).toMatch(/^VT1 \S+ 0 DC 9$|^V\S* \S+ 0 DC 9$/m);
    expect(netlist).toMatch(/\.end/);
  });

  it('emits a model card for every semiconductor it uses', () => {
    const netlist = exportSpiceNetlist(ledCircuit());
    expect(netlist).toMatch(/^D\S* \S+ \S+ LED_RED$/m);
    expect(netlist).toMatch(/^\.model LED_RED D\(/m);
  });

  it('writes a transistor with collector, base and emitter in SPICE order', () => {
    const netlist = exportSpiceNetlist(transistorSwitch());
    expect(netlist).toMatch(/^Q1 \S+ \S+ \S+ 2N3904$/m);
    expect(netlist).toMatch(/^\.model 2N3904 NPN\(/m);
  });

  it('never uses SI prefixes, which SPICE would read differently', () => {
    const netlist = exportSpiceNetlist(ledCircuit());
    // A stray `220k` or `1M` here would silently change the circuit's meaning.
    for (const line of netlist.split('\n')) {
      if (line.startsWith('*') || line.startsWith('.')) continue;
      expect(line).not.toMatch(/\d\s*[kKMG](?![a-zA-Z])/);
    }
  });
});

describe('SVG export', () => {
  it('produces a standalone document sized to the circuit', () => {
    const svg = exportSvg(voltageDivider());

    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain('<title>Voltage divider</title>');
    expect(svg).toMatch(/viewBox="[-\d.]+ [-\d.]+ [\d.]+ [\d.]+"/);
    expect(svg.trimEnd()).toMatch(/<\/svg>$/);
  });

  it('draws every wire and includes component labels', () => {
    const circuit = voltageDivider();
    const svg = exportSvg(circuit);

    const polylines = svg.match(/<polyline/g) ?? [];
    expect(polylines.length).toBeGreaterThanOrEqual(circuit.wires.length);
    expect(svg).toContain('>R1<');
    expect(svg).toContain('>BT1<');
  });

  it('escapes text so a circuit name cannot break the document', () => {
    const circuit = { ...voltageDivider(), name: 'A & B <script>' };
    const svg = exportSvg(circuit);
    expect(svg).toContain('A &amp; B &lt;script&gt;');
    expect(svg).not.toContain('<script>');
  });
});

describe('CSV export', () => {
  it('writes one row per sample with a column per signal', () => {
    const csv = transientToCsv({
      time: Float64Array.from([0, 1e-3, 2e-3]),
      netVoltages: { out: Float64Array.from([0, 3.2, 4.3]) },
      deviceCurrents: { r1: Float64Array.from([0.01, 0.007, 0.005]) },
      finalMeasurements: {
        r1: {
          id: 'r1',
          ref: 'R1',
          kind: 'resistor',
          pinVoltages: [],
          pinCurrents: [],
          voltage: 0,
          current: 0,
          power: 0,
        },
      },
      extrasOverTime: [],
    });

    const lines = csv.split('\n');
    expect(lines[0]).toBe('time_s,V(out),I(R1)');
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe('0.001,3.2,0.007');
  });
});

describe('share links', () => {
  it('round-trips a circuit through a URL fragment', async () => {
    const original = voltageDivider();
    const link = await encodeShareLink(original, 'https://example.test/');

    expect(link).toContain('#/lab?c=');
    // The payload has to survive being pasted into a chat client or an email,
    // so it must use the URL-safe alphabet with no padding.
    const payload = link.slice(link.indexOf('c=') + 2);
    expect(payload).not.toMatch(/[+/=]/);

    const restored = await decodeShareLink(link.slice(link.indexOf('#')));
    expect(restored).not.toBeNull();
    expect(restored!.symbols).toHaveLength(original.symbols.length);
    expect(restored!.name).toBe(original.name);
  });

  it('compresses rather than just encoding', async () => {
    const link = await encodeShareLink(transistorSwitch(), 'https://example.test/');
    const payload = link.slice(link.indexOf('c=') + 2);
    const raw = serialiseSchematic(transistorSwitch());
    // Deflate should comfortably beat base64's 4/3 expansion of the raw JSON.
    expect(payload.length).toBeLessThan(raw.length);
  });

  it('returns null for a fragment with no circuit in it', async () => {
    expect(await decodeShareLink('#/lab')).toBeNull();
    expect(await decodeShareLink('#/lab?c=not-valid-payload')).toBeNull();
  });
});
