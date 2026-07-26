import type { DeviceKind } from '@engine/model/netlist';
import type { DcPayload } from '@/simulation/protocol';
import { extractNetlist, type ExtractionResult } from '@/schematic/netlist';
import type { Schematic, SchematicSymbol } from '@/schematic/types';

export type Severity = 'error' | 'warning' | 'tip';

export interface RuleFinding {
  /** Stable identifier for the rule that produced this finding. */
  rule: string;
  severity: Severity;
  /** Short headline, e.g. "LED has no series resistor". */
  title: string;
  /** What is wrong, in plain language. */
  message: string;
  /** What to do about it. Omitted when the finding is purely informational. */
  fix?: string;
  /** Symbols to highlight on the canvas. */
  symbolIds: string[];
  netNames?: string[];
}

/**
 * Components that conduct at DC.
 *
 * Capacitors and transformer windings are excluded deliberately: a node
 * reachable only through them has no DC path to ground, which is exactly the
 * condition the floating-node rule is looking for.
 */
const DC_CONDUCTIVE: Set<DeviceKind> = new Set([
  'resistor',
  'inductor',
  'potentiometer',
  'diode',
  'led',
  'zener',
  'npn',
  'pnp',
  'nmos',
  'pmos',
  'switch',
  'spdt',
  'pushbutton',
  'relay',
  'fuse',
  'lamp',
  'buzzer',
  'motor',
  'sevenSegment',
  'ammeter',
  'voltmeter',
  'vdc',
  'vac',
  'vpulse',
  'battery',
  'idc',
  'iac',
  'vcvs',
  'vccs',
  'ccvs',
  'cccs',
  'opamp',
]);

const SOURCE_KINDS: Set<DeviceKind> = new Set([
  'vdc',
  'vac',
  'vpulse',
  'battery',
  'idc',
  'iac',
  'logicInput',
  'clock',
]);

/**
 * Parts whose pins are internally referenced to ground.
 *
 * A logic gate's output is driven against ground inside the device, and its
 * inputs sit on a pull-down — there is no separate return pin to wire up. To
 * the floating-node check these pins are grounded, and treating them otherwise
 * would report every digital circuit as unsolvable.
 */
const GROUND_REFERENCED: Set<DeviceKind> = new Set([
  'logicAnd',
  'logicOr',
  'logicNot',
  'logicNand',
  'logicNor',
  'logicXor',
  'logicXnor',
  'dFlipFlop',
  'clock',
  'logicInput',
  'logicOutput',
  'opamp',
]);

/** Parts that limit current, and so can protect a semiconductor downstream. */
const CURRENT_LIMITING: Set<DeviceKind> = new Set([
  'resistor',
  'potentiometer',
  'lamp',
  'motor',
  'buzzer',
  'fuse',
  'inductor',
]);

/**
 * Checks a circuit for the mistakes that actually stop students getting
 * results, and explains each one.
 *
 * Every finding carries a `fix` because "Error: floating node N3" teaches
 * nothing. The point of this module is not to validate a schematic but to be
 * the lab demonstrator who walks past your bench and says what is wrong.
 */
export function checkCircuit(schematic: Schematic, dc?: DcPayload | null): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const extraction = extractNetlist(schematic);
  const simulated = schematic.symbols.filter(
    (symbol) => symbol.kind !== 'netLabel' && symbol.kind !== 'ground',
  );

  if (simulated.length === 0) return findings;

  checkGround(schematic, extraction, findings);
  checkPowerSource(schematic, findings);
  checkDanglingPins(schematic, extraction, findings);
  checkFloatingNodes(schematic, extraction, findings);
  checkShortedSources(schematic, extraction, findings);
  checkParallelSources(schematic, extraction, findings);
  checkMeterPlacement(schematic, extraction, findings);
  checkUnprotectedIndicators(schematic, extraction, findings);
  checkOpAmpInputs(schematic, extraction, findings);
  if (dc) checkRatings(schematic, dc, findings);

  return findings;
}

function checkGround(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  if (extraction.nets.some((net) => net.isGround)) return;
  findings.push({
    rule: 'no-ground',
    severity: 'error',
    title: 'No ground reference',
    message:
      'Voltage is always a difference between two points, so the simulator needs to know which ' +
      'point counts as 0 V. Without a ground symbol there is no answer to "what is the voltage here?".',
    fix: 'Add a Ground symbol and connect it to the negative terminal of your supply.',
    symbolIds: schematic.symbols
      .filter((symbol) => SOURCE_KINDS.has(symbol.kind))
      .map((symbol) => symbol.id),
  });
}

function checkPowerSource(schematic: Schematic, findings: RuleFinding[]): void {
  const hasSource = schematic.symbols.some((symbol) => SOURCE_KINDS.has(symbol.kind));
  const hasCharged = schematic.symbols.some(
    (symbol) =>
      (symbol.kind === 'capacitor' && Number(symbol.params.initialVoltage ?? 0) !== 0) ||
      (symbol.kind === 'inductor' && Number(symbol.params.initialCurrent ?? 0) !== 0),
  );
  if (hasSource || hasCharged) return;

  findings.push({
    rule: 'no-source',
    severity: 'warning',
    title: 'Nothing is powering this circuit',
    message:
      'There is no battery, supply or signal generator, and no component starts with stored ' +
      'energy — so every voltage and current will solve to zero.',
    fix: 'Add a Battery or DC supply from the Sources section of the palette.',
    symbolIds: [],
  });
}

function checkDanglingPins(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  const bySymbol = new Map<string, string[]>();
  for (const pin of extraction.danglingPins) {
    const list = bySymbol.get(pin.symbolId) ?? [];
    list.push(pin.pinName);
    bySymbol.set(pin.symbolId, list);
  }
  if (bySymbol.size === 0) return;

  const affected = [...bySymbol.entries()].map(([symbolId, pins]) => {
    const symbol = schematic.symbols.find((candidate) => candidate.id === symbolId);
    return `${symbol?.ref ?? symbolId} (${pins.join(', ')})`;
  });

  findings.push({
    rule: 'dangling-pin',
    severity: 'warning',
    title: `${bySymbol.size} component${bySymbol.size === 1 ? '' : 's'} not fully connected`,
    message: `These pins have nothing attached: ${affected.join('; ')}. Current cannot flow through a component that is only connected at one end.`,
    fix: 'Draw a wire from each unconnected pin, or drag the component so its pin meets an existing wire.',
    symbolIds: [...bySymbol.keys()],
  });
}

/**
 * Finds nets with no conducting path back to ground at DC.
 *
 * This is the rule that catches the single most confusing failure in circuit
 * simulation: everything looks connected, but a section reaches the rest of
 * the circuit only through a capacitor, so its voltage is undefined and the
 * solver reports a singular matrix.
 */
function checkFloatingNodes(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  const groundNets = new Set(extraction.nets.filter((net) => net.isGround).map((net) => net.name));
  if (groundNets.size === 0) return; // Already reported by the ground rule.

  const adjacency = buildNetGraph(schematic, extraction);

  // Pins on ground-referenced parts reach ground inside the device.
  const groundName = [...groundNets][0];
  for (const symbol of schematic.symbols) {
    if (!GROUND_REFERENCED.has(symbol.kind)) continue;
    for (const net of netsOfSymbol(symbol.id, extraction)) {
      adjacency.set(groundName, [...(adjacency.get(groundName) ?? []), net]);
      adjacency.set(net, [...(adjacency.get(net) ?? []), groundName]);
    }
  }

  const reachable = new Set<string>(groundNets);
  const queue = [...groundNets];

  while (queue.length > 0) {
    const net = queue.pop()!;
    for (const neighbour of adjacency.get(net) ?? []) {
      if (reachable.has(neighbour)) continue;
      reachable.add(neighbour);
      queue.push(neighbour);
    }
  }

  const floating = extraction.nets.filter((net) => !reachable.has(net.name) && net.pins.length > 0);
  if (floating.length === 0) return;

  const symbolIds = [...new Set(floating.flatMap((net) => net.pins.map((pin) => pin.symbolId)))];

  findings.push({
    rule: 'floating-node',
    severity: 'error',
    title: `${floating.length} node${floating.length === 1 ? ' has' : 's have'} no path to ground`,
    message:
      `The node${floating.length === 1 ? '' : 's'} ${floating.map((net) => net.name).join(', ')} ` +
      'cannot be reached from ground through any component that conducts DC. Capacitors and ' +
      'transformer windings block DC, so a section connected only through them has no defined voltage.',
    fix: 'Add a resistor to ground (a bias or pull-down resistor), or connect the section to the rest of the circuit.',
    symbolIds,
    netNames: floating.map((net) => net.name),
  });
}

function checkShortedSources(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  for (const symbol of schematic.symbols) {
    if (!SOURCE_KINDS.has(symbol.kind) || symbol.kind === 'idc' || symbol.kind === 'iac') continue;

    const nets = netsOfSymbol(symbol.id, extraction);
    if (nets.length < 2 || nets[0] !== nets[1]) continue;

    findings.push({
      rule: 'shorted-source',
      severity: 'error',
      title: `${symbol.ref} is short circuited`,
      message:
        `Both terminals of ${symbol.ref} are connected to the same node, so it is being asked to ` +
        'hold two different voltages at one point. A real supply would deliver as much current as ' +
        'it could and probably be damaged.',
      fix: 'Put a load — at minimum a resistor — between the two terminals.',
      symbolIds: [symbol.id],
    });
  }
}

function checkParallelSources(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  const voltageSources = schematic.symbols.filter(
    (symbol) => symbol.kind === 'vdc' || symbol.kind === 'battery' || symbol.kind === 'vac',
  );

  for (let i = 0; i < voltageSources.length; i++) {
    for (let j = i + 1; j < voltageSources.length; j++) {
      const first = voltageSources[i];
      const second = voltageSources[j];
      const a = netsOfSymbol(first.id, extraction);
      const b = netsOfSymbol(second.id, extraction);
      if (a.length < 2 || b.length < 2) continue;

      const sameOrientation = a[0] === b[0] && a[1] === b[1];
      const opposedOrientation = a[0] === b[1] && a[1] === b[0];
      if (!sameOrientation && !opposedOrientation) continue;

      const firstValue = Number(first.params.amplitude ?? 0);
      const secondValue = Number(second.params.amplitude ?? 0);
      const effectiveSecond = sameOrientation ? secondValue : -secondValue;
      if (Math.abs(firstValue - effectiveSecond) < 1e-9) continue;

      findings.push({
        rule: 'conflicting-sources',
        severity: 'error',
        title: `${first.ref} and ${second.ref} disagree`,
        message:
          `Two ideal voltage sources are connected across the same pair of nodes but are set to ` +
          `different voltages (${firstValue} V and ${effectiveSecond} V). There is no voltage that ` +
          'satisfies both, so the circuit has no solution.',
        fix: 'Remove one source, set them to the same voltage, or put a resistor between them.',
        symbolIds: [first.id, second.id],
      });
    }
  }
}

/**
 * Checks that meters are wired the way their construction requires.
 *
 * Note what this deliberately does *not* do: ask whether removing the meter
 * would disconnect the circuit. In any complete loop the answer is always no —
 * the rest of the loop still joins the two nodes the long way round — so that
 * test would call every correctly-placed ammeter a mistake. The questions that
 * do distinguish the cases are local ones.
 */
function checkMeterPlacement(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  const sourceIds = new Set(
    schematic.symbols.filter((symbol) => SOURCE_KINDS.has(symbol.kind)).map((s) => s.id),
  );

  for (const symbol of schematic.symbols) {
    if (symbol.kind !== 'ammeter' && symbol.kind !== 'voltmeter') continue;

    const nets = netsOfSymbol(symbol.id, extraction);
    if (nets.length < 2 || nets[0] === nets[1]) continue;

    if (symbol.kind === 'ammeter') {
      // An ammeter is in parallel when some other component spans exactly the
      // same pair of nodes — the ammeter is then a short across that part.
      const shadowed = schematic.symbols.find((candidate) => {
        if (candidate.id === symbol.id) return false;
        if (!DC_CONDUCTIVE.has(candidate.kind)) return false;
        const candidateNets = netsOfSymbol(candidate.id, extraction);
        return (
          candidateNets.length === 2 &&
          candidateNets.includes(nets[0]) &&
          candidateNets.includes(nets[1])
        );
      });

      if (shadowed) {
        findings.push({
          rule: 'ammeter-in-parallel',
          severity: 'error',
          title: `${symbol.ref} is wired in parallel with ${shadowed.ref}`,
          message:
            'An ammeter is almost a piece of wire — it has to be, so that measuring does not ' +
            `change the current it is measuring. Connecting ${symbol.ref} across ${shadowed.ref} ` +
            `puts a short circuit around it, so nearly all the current bypasses ${shadowed.ref}. ` +
            'On a real bench this is how you blow the meter fuse.',
          fix: `Break the wire where you want to measure and insert ${symbol.ref} into the gap, so all the current has to flow through it.`,
          symbolIds: [symbol.id, shadowed.id],
        });
      }
      continue;
    }

    // A voltmeter is in series when one of its nodes joins it to exactly one
    // other component: that component's current has nowhere to go but through
    // the meter. Measuring directly across a source is exempt, since that is a
    // legitimate open-circuit voltage measurement.
    const trapped = nets.slice(0, 2).find((netName) => {
      const net = extraction.nets.find((candidate) => candidate.name === netName);
      if (!net || net.isGround || net.pins.length !== 2) return false;
      const other = net.pins.find((pin) => pin.symbolId !== symbol.id);
      return other !== undefined && !sourceIds.has(other.symbolId);
    });

    if (trapped) {
      findings.push({
        rule: 'voltmeter-in-series',
        severity: 'warning',
        title: `${symbol.ref} is wired in series`,
        message:
          'A voltmeter has a very high resistance so that it draws almost no current. Putting ' +
          `${symbol.ref} in line with the circuit makes that resistance the dominant load, so ` +
          'almost no current flows anywhere and every other reading collapses.',
        fix: `Connect ${symbol.ref} across the component you want to measure, leaving the original wire in place.`,
        symbolIds: [symbol.id],
      });
    }
  }
}

/** Flags LEDs that have no current-limiting component anywhere in their loop. */
function checkUnprotectedIndicators(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  const leds = schematic.symbols.filter((symbol) => symbol.kind === 'led');
  if (leds.length === 0) return;

  for (const led of leds) {
    const nets = netsOfSymbol(led.id, extraction);
    if (nets.length < 2) continue;

    // Build the graph without any current-limiting part — and without this LED
    // itself, which would otherwise short its own anode to its own cathode and
    // make every LED look unprotected.
    const adjacency = buildNetGraph(
      { ...schematic, symbols: schematic.symbols.filter((symbol) => symbol.id !== led.id) },
      extraction,
      CURRENT_LIMITING,
    );

    // Walk outward from the anode without passing through anything that limits
    // current. Reaching the cathode means the whole loop is unprotected.
    const reachable = new Set([nets[0]]);
    const queue = [nets[0]];
    while (queue.length > 0) {
      const net = queue.pop()!;
      for (const neighbour of adjacency.get(net) ?? []) {
        if (reachable.has(neighbour)) continue;
        reachable.add(neighbour);
        queue.push(neighbour);
      }
    }

    if (!reachable.has(nets[1])) continue;

    findings.push({
      rule: 'led-without-resistor',
      severity: 'warning',
      title: `${led.ref} has no series resistor`,
      message:
        'An LED is a diode: once it turns on, its voltage barely changes no matter how much ' +
        'current flows. Nothing in this loop limits that current, so it is set by the supply and ' +
        'the wiring alone — which in a real circuit destroys the LED almost instantly.',
      fix: `Add a resistor in series with ${led.ref}. For a 5 V supply and a red LED, 220 Ω gives about 15 mA.`,
      symbolIds: [led.id],
    });
  }
}

function checkOpAmpInputs(
  schematic: Schematic,
  extraction: ExtractionResult,
  findings: RuleFinding[],
): void {
  for (const symbol of schematic.symbols) {
    if (symbol.kind !== 'opamp') continue;

    const nets = netsOfSymbol(symbol.id, extraction);
    const inputNames = ['non-inverting (+)', 'inverting (−)'];
    const lonely: string[] = [];

    for (let pin = 0; pin < 2; pin++) {
      const net = extraction.nets.find((candidate) => candidate.name === nets[pin]);
      if (net && net.pins.length < 2 && !net.isGround) lonely.push(inputNames[pin]);
    }

    if (lonely.length === 0) continue;

    findings.push({
      rule: 'floating-opamp-input',
      severity: 'error',
      title: `${symbol.ref} has an unconnected input`,
      message:
        `The ${lonely.join(' and ')} input of ${symbol.ref} is not connected to anything. An ` +
        'op-amp amplifies the difference between its inputs by around a hundred thousand times, ' +
        'so an undefined input has no meaningful output.',
      fix: 'Connect the input to a signal, a reference voltage, or ground.',
      symbolIds: [symbol.id],
    });
  }
}

function checkRatings(schematic: Schematic, dc: DcPayload, findings: RuleFinding[]): void {
  for (const measurement of Object.values(dc.devices)) {
    if (!measurement.warning) continue;
    const symbol = schematic.symbols.find((candidate) => candidate.id === measurement.id);
    findings.push({
      rule: 'exceeds-rating',
      severity: 'warning',
      title: `${measurement.ref} is outside its ratings`,
      message: measurement.warning,
      fix:
        symbol?.kind === 'led'
          ? 'Increase the series resistor, or lower the supply voltage.'
          : 'Choose a part with a higher rating, or reduce the voltage or current it sees.',
      symbolIds: [measurement.id],
    });
  }
}

// ─── Graph helpers ───────────────────────────────────────────────────────────

/**
 * Net adjacency through components.
 *
 * `excludedKinds` lets a caller ask a different question of the same graph:
 * omitting current-limiting parts turns "what is connected?" into "what is
 * connected with nothing to limit the current?".
 */
function buildNetGraph(
  schematic: Schematic,
  extraction: ExtractionResult,
  excludedKinds?: Set<DeviceKind>,
): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    adjacency.set(a, [...(adjacency.get(a) ?? []), b]);
    adjacency.set(b, [...(adjacency.get(b) ?? []), a]);
  };

  for (const symbol of schematic.symbols) {
    if (!DC_CONDUCTIVE.has(symbol.kind)) continue;
    if (excludedKinds?.has(symbol.kind)) continue;

    const nets = netsOfSymbol(symbol.id, extraction);

    // A transistor's terminals are all mutually reachable; a transformer's
    // windings are not, which is exactly what isolation means.
    if (symbol.kind === 'transformer') {
      link(nets[0], nets[1]);
      link(nets[2], nets[3]);
      continue;
    }
    if (symbol.kind === 'relay') {
      link(nets[0], nets[1]);
      link(nets[2], nets[3]);
      link(nets[2], nets[4]);
      continue;
    }
    if (symbol.kind === 'opamp') {
      // The output is driven relative to ground; the inputs draw nothing, so
      // they do not provide a path.
      continue;
    }

    for (let i = 0; i < nets.length; i++) {
      for (let j = i + 1; j < nets.length; j++) link(nets[i], nets[j]);
    }
  }

  return adjacency;
}

/** Net name at each pin of a symbol, in pin order. */
function netsOfSymbol(symbolId: string, extraction: ExtractionResult): string[] {
  const device = extraction.netlist.devices.find((candidate) => candidate.id === symbolId);
  return device?.nets ?? [];
}

/** Groups findings by severity, most serious first. */
export function sortFindings(findings: RuleFinding[]): RuleFinding[] {
  const order: Record<Severity, number> = { error: 0, warning: 1, tip: 2 };
  return [...findings].sort((a, b) => order[a.severity] - order[b.severity]);
}

export function symbolsFor(schematic: Schematic, finding: RuleFinding): SchematicSymbol[] {
  return schematic.symbols.filter((symbol) => finding.symbolIds.includes(symbol.id));
}
