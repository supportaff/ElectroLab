import { formatValue } from '@engine/math/units';
import type { DcPayload } from '@/simulation/protocol';
import { extractNetlist, type ExtractionResult } from '@/schematic/netlist';
import type { Schematic, SchematicSymbol } from '@/schematic/types';

export interface Explanation {
  /** Headline naming what the circuit is, e.g. "Voltage divider". */
  title: string;
  /** One or two sentences on what it does. */
  summary: string;
  /** Worked steps, each with the general rule and the numbers substituted in. */
  steps: ExplanationStep[];
  /** Concepts this circuit demonstrates, for linking to lessons. */
  concepts: string[];
}

export interface ExplanationStep {
  heading: string;
  /** The law or rule being applied, stated generally. */
  rule?: string;
  /** The same rule with this circuit's actual values in it. */
  working?: string;
  /** Plain-language commentary. */
  note?: string;
}

/**
 * Describes what a circuit is doing, in the way a demonstrator would.
 *
 * Recognising a topology is what makes the difference between a readout and an
 * explanation. "N2 is 6 V" is a fact; "R1 and R2 divide the 9 V supply in the
 * ratio of their resistances, putting 6 V on the midpoint" is the thing worth
 * learning. Where no pattern matches, the generic path still walks through
 * Ohm's law and power for every component, so there is always something to read.
 */
export function explainCircuit(schematic: Schematic, dc: DcPayload | null): Explanation | null {
  const simulated = schematic.symbols.filter(
    (symbol) => symbol.kind !== 'ground' && symbol.kind !== 'netLabel',
  );
  if (simulated.length === 0) return null;

  const extraction = extractNetlist(schematic);

  const recognisers = [
    recogniseVoltageDivider,
    recogniseLedIndicator,
    recogniseRcFilter,
    recogniseRectifier,
    recogniseInvertingAmplifier,
    recogniseNonInvertingAmplifier,
    recogniseTransistorSwitch,
    recogniseSeriesLoop,
    recogniseParallelBank,
  ];

  for (const recognise of recognisers) {
    const explanation = recognise(schematic, extraction, dc);
    if (explanation) return explanation;
  }

  return genericExplanation(schematic, extraction, dc);
}

type Recogniser = (
  schematic: Schematic,
  extraction: ExtractionResult,
  dc: DcPayload | null,
) => Explanation | null;

const kindsOf = (schematic: Schematic, kind: string) =>
  schematic.symbols.filter((symbol) => symbol.kind === kind);

function netsOf(symbolId: string, extraction: ExtractionResult): string[] {
  return extraction.netlist.devices.find((device) => device.id === symbolId)?.nets ?? [];
}

function voltageOf(dc: DcPayload | null, net: string): number | null {
  if (!dc) return null;
  const value = dc.netVoltages[net];
  return value === undefined ? null : value;
}

function measurementOf(dc: DcPayload | null, symbolId: string) {
  return dc?.devices[symbolId] ?? null;
}

/** Two resistors in series across a source, with the output taken at the join. */
const recogniseVoltageDivider: Recogniser = (schematic, extraction, dc) => {
  const resistors = kindsOf(schematic, 'resistor');
  if (resistors.length !== 2) return null;

  const sources = schematic.symbols.filter(
    (symbol) => symbol.kind === 'vdc' || symbol.kind === 'battery',
  );
  if (sources.length !== 1) return null;

  const [top, bottom] = resistors;
  const topNets = netsOf(top.id, extraction);
  const bottomNets = netsOf(bottom.id, extraction);

  // Find the node the two resistors share — the divider's output.
  const shared = topNets.find((net) => bottomNets.includes(net));
  if (!shared) return null;

  const groundNets = new Set(extraction.nets.filter((net) => net.isGround).map((net) => net.name));
  if (groundNets.has(shared)) return null;

  const supplyNet = topNets.find((net) => net !== shared);
  const returnNet = bottomNets.find((net) => net !== shared);
  if (!supplyNet || !returnNet || !groundNets.has(returnNet)) return null;

  const upper = Number(top.params.resistance ?? 0);
  const lower = Number(bottom.params.resistance ?? 0);
  if (!(upper > 0) || !(lower > 0)) return null;

  const supplyVoltage = voltageOf(dc, supplyNet);
  const outputVoltage = voltageOf(dc, shared);
  const current = measurementOf(dc, top.id)?.current ?? null;

  const steps: ExplanationStep[] = [
    {
      heading: 'The same current flows through both resistors',
      rule: 'Components in series share one current — there is nowhere else for it to go.',
      working:
        supplyVoltage !== null && current !== null
          ? `I = V ÷ (R₁ + R₂) = ${formatValue(supplyVoltage, { unit: 'V' })} ÷ ${formatValue(upper + lower, { unit: 'Ω' })} = ${formatValue(current, { unit: 'A' })}`
          : `I = V ÷ (R₁ + R₂) = V ÷ ${formatValue(upper + lower, { unit: 'Ω' })}`,
    },
    {
      heading: 'Each resistor drops its share of the voltage',
      rule: 'V_out = V_in × R₂ ÷ (R₁ + R₂)',
      working:
        supplyVoltage !== null && outputVoltage !== null
          ? `V_out = ${formatValue(supplyVoltage, { unit: 'V' })} × ${formatValue(lower, { unit: 'Ω' })} ÷ ${formatValue(upper + lower, { unit: 'Ω' })} = ${formatValue(outputVoltage, { unit: 'V' })}`
          : `V_out = V_in × ${formatValue(lower, { unit: 'Ω' })} ÷ ${formatValue(upper + lower, { unit: 'Ω' })}`,
      note:
        'The ratio is what matters, not the absolute values. Ten times both resistances and the ' +
        'output voltage is unchanged — but the current, and so the wasted power, falls tenfold.',
    },
    {
      heading: 'Watch what happens when you load it',
      note:
        'Connecting anything to the output puts resistance in parallel with the lower resistor, ' +
        'which pulls the output voltage down. This is why a divider makes a poor power supply.',
    },
  ];

  return {
    title: 'Voltage divider',
    summary: `${top.ref} and ${bottom.ref} split the supply voltage between them. The output at ${shared} is a fixed fraction of the input, set by the ratio of the two resistances.`,
    steps,
    concepts: ['ohms-law', 'series-circuits', 'voltage-divider'],
  };
};

/** An LED with a series resistor — the first circuit almost everyone builds. */
const recogniseLedIndicator: Recogniser = (schematic, extraction, dc) => {
  const leds = kindsOf(schematic, 'led');
  const resistors = kindsOf(schematic, 'resistor');
  if (leds.length !== 1 || resistors.length !== 1) return null;

  const led = leds[0];
  const resistor = resistors[0];
  const ledNets = netsOf(led.id, extraction);
  const resistorNets = netsOf(resistor.id, extraction);
  if (!resistorNets.some((net) => ledNets.includes(net))) return null;

  const ledMeasurement = measurementOf(dc, led.id);
  const resistorMeasurement = measurementOf(dc, resistor.id);
  const resistance = Number(resistor.params.resistance ?? 0);
  const supply = schematic.symbols.find(
    (symbol) => symbol.kind === 'vdc' || symbol.kind === 'battery',
  );
  const supplyVoltage = supply ? Number(supply.params.amplitude ?? 0) : null;

  const forwardVoltage = ledMeasurement?.voltage ?? null;
  const current = ledMeasurement?.current ?? null;

  return {
    title: 'LED with a current-limiting resistor',
    summary: `${resistor.ref} sets the current through ${led.ref}. The LED itself does not limit current — it holds a roughly fixed voltage and would take as much as the circuit could supply.`,
    steps: [
      {
        heading: 'The LED takes its forward voltage first',
        rule: 'A conducting LED holds a nearly constant forward voltage, set by the colour of the light it emits.',
        working:
          forwardVoltage !== null
            ? `V_LED ≈ ${formatValue(forwardVoltage, { unit: 'V' })} (${String(led.params.colour ?? 'red')})`
            : undefined,
      },
      {
        heading: 'The resistor gets whatever is left over',
        rule: 'V_R = V_supply − V_LED',
        working:
          supplyVoltage !== null && forwardVoltage !== null
            ? `V_R = ${formatValue(supplyVoltage, { unit: 'V' })} − ${formatValue(forwardVoltage, { unit: 'V' })} = ${formatValue(supplyVoltage - forwardVoltage, { unit: 'V' })}`
            : undefined,
      },
      {
        heading: 'That drop sets the current',
        rule: 'I = V_R ÷ R',
        working:
          resistorMeasurement && resistance > 0
            ? `I = ${formatValue(resistorMeasurement.voltage, { unit: 'V' })} ÷ ${formatValue(resistance, { unit: 'Ω' })} = ${formatValue(resistorMeasurement.current, { unit: 'A' })}`
            : undefined,
        note:
          current !== null
            ? `About ${formatValue(current, { unit: 'A' })} — most indicator LEDs are comfortable between 5 and 20 mA.`
            : undefined,
      },
      {
        heading: 'Try changing the resistor',
        note:
          'Halving the resistance roughly doubles the current and the brightness. Remove it ' +
          'entirely and the current is limited only by the supply, which is how LEDs get destroyed.',
      },
    ],
    concepts: ['ohms-law', 'diodes', 'led-current-limiting'],
  };
};

/** A resistor and capacitor forming a first-order filter. */
const recogniseRcFilter: Recogniser = (schematic, extraction) => {
  const resistors = kindsOf(schematic, 'resistor');
  const capacitors = kindsOf(schematic, 'capacitor');
  if (resistors.length !== 1 || capacitors.length !== 1) return null;

  const resistor = resistors[0];
  const capacitor = capacitors[0];
  const resistorNets = netsOf(resistor.id, extraction);
  const capacitorNets = netsOf(capacitor.id, extraction);
  const shared = resistorNets.find((net) => capacitorNets.includes(net));
  if (!shared) return null;

  const resistance = Number(resistor.params.resistance ?? 0);
  const capacitance = Number(capacitor.params.capacitance ?? 0);
  if (!(resistance > 0) || !(capacitance > 0)) return null;

  const timeConstant = resistance * capacitance;
  const cutoff = 1 / (2 * Math.PI * timeConstant);

  const groundNets = new Set(extraction.nets.filter((net) => net.isGround).map((net) => net.name));
  const capacitorToGround = capacitorNets.some((net) => groundNets.has(net));
  const lowPass = capacitorToGround && shared !== undefined;

  return {
    title: lowPass ? 'RC low-pass filter' : 'RC high-pass filter',
    summary: lowPass
      ? `${resistor.ref} and ${capacitor.ref} pass slow changes and hold back fast ones. Signals above the cutoff frequency are progressively attenuated.`
      : `${capacitor.ref} blocks DC and passes changing signals through to ${resistor.ref}. Slow signals are attenuated, fast ones pass.`,
    steps: [
      {
        heading: 'The time constant sets the speed',
        rule: 'τ = R × C',
        working: `τ = ${formatValue(resistance, { unit: 'Ω' })} × ${formatValue(capacitance, { unit: 'F' })} = ${formatValue(timeConstant, { unit: 's' })}`,
        note: 'After one time constant the capacitor reaches 63% of the way to its final voltage; after five it is there for practical purposes.',
      },
      {
        heading: 'The same τ sets the cutoff frequency',
        rule: 'f_c = 1 ÷ (2π × R × C)',
        working: `f_c = 1 ÷ (2π × ${formatValue(timeConstant, { unit: 's' })}) = ${formatValue(cutoff, { unit: 'Hz' })}`,
        note: 'At the cutoff the output is 3 dB down — about 71% of the input — and shifted 45° in phase.',
      },
      {
        heading: 'Two views of one circuit',
        note:
          'Run a transient to watch the capacitor charge; run a frequency sweep to see the same ' +
          'behaviour as a roll-off. The time constant and the cutoff frequency are the same fact ' +
          'told two ways.',
      },
    ],
    concepts: ['capacitors', 'time-constant', 'filters', 'frequency-response'],
  };
};

const recogniseRectifier: Recogniser = (schematic) => {
  const diodes = schematic.symbols.filter(
    (symbol) => symbol.kind === 'diode' || symbol.kind === 'zener',
  );
  const acSources = kindsOf(schematic, 'vac');
  if (diodes.length === 0 || acSources.length !== 1) return null;

  const smoothing = kindsOf(schematic, 'capacitor');
  const bridge = diodes.length >= 4;

  return {
    title: bridge ? 'Bridge rectifier' : 'Half-wave rectifier',
    summary: bridge
      ? 'Four diodes steer both halves of the AC waveform in the same direction through the load, so the output is a series of positive humps at twice the input frequency.'
      : 'A single diode passes only the positive half of each cycle. The negative half is blocked entirely, so the output is a train of positive humps.',
    steps: [
      {
        heading: 'A diode conducts one way only',
        rule: 'Current flows from anode to cathode once the forward voltage is exceeded — around 0.7 V for silicon.',
        note: 'That 0.7 V is lost from the output. In a bridge, two diodes conduct at once, so about 1.4 V is lost.',
      },
      {
        heading: bridge ? 'Both halves are used' : 'Half of each cycle is discarded',
        note: bridge
          ? 'Because both halves contribute, the ripple frequency is twice the mains frequency and the average output is higher.'
          : 'The output is zero for half of every cycle, which is why half-wave supplies need much larger smoothing capacitors.',
      },
      ...(smoothing.length > 0
        ? [
            {
              heading: 'The reservoir capacitor fills in the gaps',
              rule: 'The capacitor charges to the peak, then discharges into the load between peaks.',
              note: 'A bigger capacitor or a lighter load means less ripple. Run a transient and look at the sawtooth on top of the DC.',
            },
          ]
        : [
            {
              heading: 'Add a capacitor to smooth it',
              note: 'A capacitor across the load holds the voltage up between peaks, turning the humps into rough DC with ripple on top.',
            },
          ]),
    ],
    concepts: ['diodes', 'rectification', 'power-supplies', 'ripple'],
  };
};

const recogniseInvertingAmplifier: Recogniser = (schematic, extraction, dc) => {
  const opamps = kindsOf(schematic, 'opamp');
  if (opamps.length !== 1) return null;

  const opamp = opamps[0];
  const [nonInverting, inverting, output] = netsOf(opamp.id, extraction);
  const groundNets = new Set(extraction.nets.filter((net) => net.isGround).map((net) => net.name));
  if (!groundNets.has(nonInverting)) return null;

  const resistors = kindsOf(schematic, 'resistor');
  const feedback = resistors.find((symbol) => {
    const nets = netsOf(symbol.id, extraction);
    return nets.includes(inverting) && nets.includes(output);
  });
  const input = resistors.find((symbol) => {
    const nets = netsOf(symbol.id, extraction);
    return nets.includes(inverting) && !nets.includes(output);
  });
  if (!feedback || !input) return null;

  const feedbackValue = Number(feedback.params.resistance ?? 0);
  const inputValue = Number(input.params.resistance ?? 0);
  const gain = inputValue > 0 ? -(feedbackValue / inputValue) : 0;
  const outputVoltage = voltageOf(dc, output);
  const invertingVoltage = voltageOf(dc, inverting);

  return {
    title: 'Inverting amplifier',
    summary: `${opamp.ref} amplifies the input by ${gain.toFixed(2)}× and flips its sign. The gain is set entirely by the two resistors, not by the op-amp.`,
    steps: [
      {
        heading: 'The inverting input sits at a virtual ground',
        rule: 'Negative feedback drives the output until the two inputs are at the same voltage.',
        working:
          invertingVoltage !== null
            ? `V(−) = ${formatValue(invertingVoltage, { unit: 'V', precision: 3 })}, held at the same potential as the grounded (+) input`
            : undefined,
        note: 'No current flows into the op-amp input itself, so all the input current continues through the feedback resistor.',
      },
      {
        heading: 'The gain is a ratio of resistors',
        rule: 'Gain = −R_f ÷ R_in',
        working: `Gain = −${formatValue(feedbackValue, { unit: 'Ω' })} ÷ ${formatValue(inputValue, { unit: 'Ω' })} = ${gain.toFixed(2)}`,
        note: 'The op-amp’s own gain is around 100,000 and barely matters — feedback is what makes the result predictable.',
      },
      ...(outputVoltage !== null
        ? [
            {
              heading: 'The output',
              working: `V_out = ${formatValue(outputVoltage, { unit: 'V', precision: 4 })}`,
              note: 'Push the input high enough and the output will run into the supply rail and stop following the formula. Try it.',
            },
          ]
        : []),
    ],
    concepts: ['op-amps', 'negative-feedback', 'virtual-ground', 'gain'],
  };
};

const recogniseNonInvertingAmplifier: Recogniser = (schematic, extraction, dc) => {
  const opamps = kindsOf(schematic, 'opamp');
  if (opamps.length !== 1) return null;

  const opamp = opamps[0];
  const [, inverting, output] = netsOf(opamp.id, extraction);
  const groundNets = new Set(extraction.nets.filter((net) => net.isGround).map((net) => net.name));

  const resistors = kindsOf(schematic, 'resistor');
  const feedback = resistors.find((symbol) => {
    const nets = netsOf(symbol.id, extraction);
    return nets.includes(inverting) && nets.includes(output);
  });
  const groundLeg = resistors.find((symbol) => {
    const nets = netsOf(symbol.id, extraction);
    return nets.includes(inverting) && nets.some((net) => groundNets.has(net));
  });
  if (!feedback || !groundLeg) return null;

  const feedbackValue = Number(feedback.params.resistance ?? 0);
  const groundValue = Number(groundLeg.params.resistance ?? 0);
  const gain = groundValue > 0 ? 1 + feedbackValue / groundValue : 1;
  const outputVoltage = voltageOf(dc, output);

  return {
    title: 'Non-inverting amplifier',
    summary: `${opamp.ref} amplifies the input by ${gain.toFixed(2)}× while keeping its sign. Its input draws essentially no current, so it does not load whatever is driving it.`,
    steps: [
      {
        heading: 'Feedback keeps the inputs equal',
        rule: 'The output moves until V(−) equals V(+), which is the input signal.',
      },
      {
        heading: 'The feedback network divides the output back down',
        rule: 'Gain = 1 + R_f ÷ R_g',
        working: `Gain = 1 + ${formatValue(feedbackValue, { unit: 'Ω' })} ÷ ${formatValue(groundValue, { unit: 'Ω' })} = ${gain.toFixed(2)}`,
        note: 'The gain can never be less than 1 — with R_f shorted and R_g removed you get a unity-gain buffer.',
      },
      ...(outputVoltage !== null
        ? [
            {
              heading: 'The output',
              working: `V_out = ${formatValue(outputVoltage, { unit: 'V', precision: 4 })}`,
            },
          ]
        : []),
    ],
    concepts: ['op-amps', 'negative-feedback', 'gain', 'buffers'],
  };
};

const recogniseTransistorSwitch: Recogniser = (schematic, _extraction, dc) => {
  const transistors = schematic.symbols.filter(
    (symbol) => symbol.kind === 'npn' || symbol.kind === 'pnp',
  );
  if (transistors.length !== 1) return null;

  const transistor = transistors[0];
  const extras = dc?.extras[transistor.id];
  const region = extras?.region ?? null;
  const measurement = measurementOf(dc, transistor.id);
  const collectorCurrent = measurement?.pinCurrents[0] ?? null;
  const baseCurrent = measurement?.pinCurrents[1] ?? null;

  return {
    title: region === 'saturation' ? 'Transistor switch (on)' : 'Transistor stage',
    summary:
      region === 'cut-off'
        ? `${transistor.ref} is off. Almost no collector current flows, so the load sees the full supply across it.`
        : region === 'saturation'
          ? `${transistor.ref} is fully on. Its collector has been pulled down close to the emitter, and the load takes almost the whole supply.`
          : `${transistor.ref} is in its active region, where collector current follows base current.`,
    steps: [
      {
        heading: 'The base-emitter junction is a diode',
        rule: 'Nothing happens until the base is about 0.7 V above the emitter (for an NPN).',
        note: 'Below that the transistor is off, however much voltage is on the collector.',
      },
      {
        heading: 'A small base current controls a large collector current',
        rule: 'I_C = β × I_B, while the transistor is in its active region',
        working:
          collectorCurrent !== null && baseCurrent !== null && Math.abs(baseCurrent) > 1e-12
            ? `I_C = ${formatValue(collectorCurrent, { unit: 'A' })}, I_B = ${formatValue(baseCurrent, { unit: 'A' })}, ratio = ${(collectorCurrent / baseCurrent).toFixed(0)}`
            : undefined,
      },
      {
        heading: 'Saturation is the limit',
        note:
          'Once the collector cannot fall any further, extra base current changes nothing — the ' +
          'transistor is saturated. That is the state you want for a switch, and the state you ' +
          'avoid for an amplifier.',
      },
    ],
    concepts: ['transistors', 'current-gain', 'saturation', 'switching'],
  };
};

const recogniseSeriesLoop: Recogniser = (schematic, extraction, dc) => {
  const parts = schematic.symbols.filter(
    (symbol) => symbol.kind === 'resistor' || symbol.kind === 'lamp',
  );
  if (parts.length < 2) return null;

  // Every net must have exactly two pins for the circuit to be a single loop.
  const isLoop = extraction.nets.every((net) => net.pins.length === 0 || net.pins.length === 2);
  if (!isLoop) return null;

  const total = parts.reduce((sum, symbol) => sum + Number(symbol.params.resistance ?? 0), 0);
  const current = measurementOf(dc, parts[0].id)?.current ?? null;

  return {
    title: 'Series circuit',
    summary: `${parts.map((symbol) => symbol.ref).join(', ')} are in a single loop, so exactly the same current passes through every one of them.`,
    steps: [
      {
        heading: 'Resistances add up',
        rule: 'R_total = R₁ + R₂ + …',
        working: total > 0 ? `R_total = ${formatValue(total, { unit: 'Ω' })}` : undefined,
      },
      {
        heading: 'One current, shared by all',
        rule: 'I = V ÷ R_total',
        working: current !== null ? `I = ${formatValue(current, { unit: 'A' })}` : undefined,
        note: "Kirchhoff's current law: with nowhere to branch, what goes into a component must come out.",
      },
      {
        heading: 'The voltage drops add up to the supply',
        rule: "Kirchhoff's voltage law: the drops around any loop sum to zero.",
        note: 'The largest resistance takes the largest share of the voltage.',
      },
    ],
    concepts: ['series-circuits', 'kirchhoff', 'ohms-law'],
  };
};

const recogniseParallelBank: Recogniser = (schematic, extraction, dc) => {
  const resistors = kindsOf(schematic, 'resistor');
  if (resistors.length < 2) return null;

  const first = netsOf(resistors[0].id, extraction);
  const allShareBothNets = resistors.every((symbol) => {
    const nets = netsOf(symbol.id, extraction);
    return nets.length === 2 && nets.includes(first[0]) && nets.includes(first[1]);
  });
  if (!allShareBothNets) return null;

  const conductance = resistors.reduce(
    (sum, symbol) => sum + 1 / Math.max(1e-9, Number(symbol.params.resistance ?? 0)),
    0,
  );
  const combined = 1 / conductance;
  const voltage = voltageOf(dc, first[0]);

  return {
    title: 'Parallel resistors',
    summary: `${resistors.map((symbol) => symbol.ref).join(', ')} are all connected across the same two nodes, so every one of them sees the same voltage.`,
    steps: [
      {
        heading: 'One voltage, shared by all',
        working:
          voltage !== null
            ? `V = ${formatValue(voltage, { unit: 'V' })} across every branch`
            : undefined,
        note: 'The current divides between the branches in inverse proportion to their resistance.',
      },
      {
        heading: 'Conductances add, not resistances',
        rule: '1 ÷ R_total = 1 ÷ R₁ + 1 ÷ R₂ + …',
        working: `R_total = ${formatValue(combined, { unit: 'Ω' })}`,
        note: 'The combined resistance is always smaller than the smallest branch — adding a path can only make it easier for current to flow.',
      },
    ],
    concepts: ['parallel-circuits', 'current-divider', 'ohms-law'],
  };
};

/** Falls back to walking through the circuit component by component. */
function genericExplanation(
  schematic: Schematic,
  extraction: ExtractionResult,
  dc: DcPayload | null,
): Explanation {
  const steps: ExplanationStep[] = [];
  const resistors = kindsOf(schematic, 'resistor');

  if (dc) {
    const sourcePower = dc.totalPower;
    steps.push({
      heading: 'Energy is conserved',
      rule: 'Power delivered by the sources equals power dissipated by everything else.',
      working: `Total delivered: ${formatValue(sourcePower, { unit: 'W' })}`,
    });

    for (const resistor of resistors.slice(0, 4)) {
      const measurement = measurementOf(dc, resistor.id);
      if (!measurement) continue;
      steps.push({
        heading: `${resistor.ref}`,
        rule: 'V = I × R, and P = V × I',
        working: `${formatValue(measurement.voltage, { unit: 'V' })} across it, ${formatValue(measurement.current, { unit: 'A' })} through it, dissipating ${formatValue(measurement.power, { unit: 'W' })}`,
      });
    }
  } else {
    steps.push({
      heading: 'Run the simulation to see the numbers',
      note: 'Press Run and the explanation will fill in with this circuit’s actual voltages and currents.',
    });
  }

  const nodeCount = extraction.nets.filter((net) => net.pins.length > 0).length;
  steps.push({
    heading: 'How the simulator solves it',
    rule: "Kirchhoff's current law at every node: the currents flowing in must sum to zero.",
    note: `This circuit has ${nodeCount} node${nodeCount === 1 ? '' : 's'}. The simulator writes one equation per node and solves them together — the same method you would use by hand, just faster.`,
  });

  return {
    title: 'This circuit',
    summary: `A circuit with ${schematic.symbols.length} components. It does not match a standard textbook pattern, so here is a walk through what the simulator found.`,
    steps,
    concepts: ['kirchhoff', 'ohms-law'],
  };
}

/** Human-readable name for a component, for use in prose. */
export function describeSymbol(symbol: SchematicSymbol): string {
  return symbol.ref;
}
