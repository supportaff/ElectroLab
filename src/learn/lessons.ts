import { at, schematic } from '@/schematic/builder';
import {
  ledCircuit,
  logicGateDemo,
  parallelResistors,
  rcLowPass,
  rectifier,
  transistorSwitch,
  voltageDivider,
} from '@/examples/circuits';
import type { Lesson } from './types';

/**
 * The ElectroLab curriculum.
 *
 * Each lesson follows the same shape: a short idea, a circuit that shows it,
 * something to build, and a question that is only answerable if the idea
 * landed. The tasks check outcomes rather than arrangements, so a student who
 * reaches the right answer a different way still passes.
 */

/** A bare series loop for the student to complete in lesson one. */
function ohmsLawStarter() {
  return schematic()
    .place('battery', 'BT1', at(0, 0), { params: { amplitude: 9 } })
    .place('ground', 'GND1', at(0, 110))
    .wire(at(0, 30), at(0, 90))
    .wire(at(0, 90), at(0, 90))
    .note(at(140, -60), 'Add a resistor here, then wire it up')
    .build('Ohm’s law — your turn');
}

export const LESSONS: Lesson[] = [
  {
    id: 'voltage-current-resistance',
    title: 'Voltage, current and resistance',
    summary:
      'The three quantities everything else is built from, and the law that ties them together.',
    difficulty: 'beginner',
    minutes: 12,
    prerequisites: [],
    concepts: ['ohms-law', 'series-circuits'],
    blocks: [
      {
        kind: 'prose',
        text: 'Almost everything in electronics comes back to three quantities. Getting a feel for what each one *is* — not just its unit — makes the rest of the subject far easier.',
      },
      {
        kind: 'list',
        items: [
          '**Voltage** (volts, V) is a difference in electrical pressure between two points. It is always measured *between* two places, never at one — which is why every circuit needs a ground to measure against.',
          '**Current** (amps, A) is the rate of flow of charge past a point. One amp is a lot; most of the circuits you build will run on milliamps.',
          '**Resistance** (ohms, Ω) is how much a component opposes that flow.',
        ],
      },
      { kind: 'heading', text: 'Ohm’s law' },
      {
        kind: 'formula',
        expression: 'V = I × R',
        caption: 'Voltage across a resistor equals the current through it times its resistance.',
      },
      {
        kind: 'prose',
        text: 'Rearranged, the same law answers the two other questions you will ask constantly: I = V ÷ R tells you how much current a voltage will push through a resistance, and R = V ÷ I tells you what resistance you need to get a particular current.',
      },
      {
        kind: 'callout',
        tone: 'insight',
        title: 'Voltage is applied, current is a consequence',
        text: 'A battery sets the voltage. The circuit decides how much current flows. Beginners often talk about a battery "supplying 2 amps" — but the same battery will deliver a milliamp into a large resistance and blow up into a small one.',
      },
      {
        kind: 'demo',
        circuit: voltageDivider(),
        caption: 'Press Run, then change R1 or R2 in the inspector and watch every reading update.',
      },
      {
        kind: 'task',
        task: {
          id: 'build-9v-15ma',
          instruction:
            'Build a circuit that draws close to 15 mA from the 9 V battery. Add one resistor, wire it across the battery, and set its value.',
          starter: ohmsLawStarter(),
          hint: 'Rearrange Ohm’s law: R = V ÷ I. What is 9 V divided by 15 mA?',
          checks: [
            {
              kind: 'hasComponent',
              componentKind: 'resistor',
              label: 'A resistor is on the canvas',
            },
            { kind: 'noErrors', label: 'The circuit has no errors' },
            {
              kind: 'anyCurrent',
              expected: 0.015,
              tolerance: 0.002,
              label: 'Something is carrying about 15 mA',
            },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'ohm-1',
          prompt:
            'You double the resistance in a circuit but leave the supply voltage alone. What happens to the current?',
          options: [
            {
              text: 'It halves',
              correct: true,
              feedback: 'Right. I = V ÷ R, so doubling R halves I.',
            },
            {
              text: 'It doubles',
              correct: false,
              feedback: 'More resistance means more opposition to flow, so the current must fall.',
            },
            {
              text: 'It stays the same',
              correct: false,
              feedback:
                'That would be true if the source set the current. A voltage source sets voltage; current follows from the resistance.',
            },
            {
              text: 'It quadruples',
              correct: false,
              feedback: 'Current and resistance are inversely proportional, not squared.',
            },
          ],
          explanation:
            'With a fixed voltage, current is inversely proportional to resistance. Power tells a different story again: P = V² ÷ R, so doubling the resistance quarters the power.',
        },
      },
    ],
  },

  {
    id: 'series-and-parallel',
    title: 'Series and parallel',
    summary:
      'Why components in a line share a current, and components side by side share a voltage.',
    difficulty: 'beginner',
    minutes: 15,
    prerequisites: ['voltage-current-resistance'],
    concepts: ['series-circuits', 'parallel-circuits', 'kirchhoff'],
    blocks: [
      {
        kind: 'prose',
        text: 'There are only two ways to connect two components, and almost every circuit is some combination of them. The difference comes down to one question: what do they share?',
      },
      {
        kind: 'list',
        ordered: true,
        items: [
          '**In series** — end to end, in one line. They share the same **current**, because there is nowhere else for it to go. The voltage divides between them.',
          '**In parallel** — side by side, across the same two points. They share the same **voltage**, because they are connected to the same two nodes. The current divides between them.',
        ],
      },
      { kind: 'heading', text: 'Combining resistances' },
      { kind: 'formula', expression: 'Series:  R = R₁ + R₂ + R₃ …' },
      { kind: 'formula', expression: 'Parallel:  1 ÷ R = 1 ÷ R₁ + 1 ÷ R₂ + 1 ÷ R₃ …' },
      {
        kind: 'callout',
        tone: 'note',
        title: 'A sanity check that always works',
        text: 'Resistors in series always total more than the largest one. Resistors in parallel always total less than the smallest one. If your answer fails either test, you have used the wrong formula.',
      },
      {
        kind: 'demo',
        circuit: parallelResistors(),
        caption:
          'Three branches across 12 V. Look at the Meters tab: each resistor sees 12 V, but the 100 Ω branch takes more current than the other two combined.',
      },
      {
        kind: 'prose',
        text: 'The rules behind both cases are Kirchhoff’s laws. The current law says the currents flowing into any node must sum to zero — charge does not pile up. The voltage law says the voltage changes around any loop must sum to zero — you end up back where you started.',
      },
      {
        kind: 'task',
        task: {
          id: 'parallel-330',
          instruction:
            'Starting from the demo circuit, change the three resistors so the supply delivers less than 100 mA in total while every branch still carries at least 10 mA.',
          starter: parallelResistors(),
          hint: 'Total current is the sum of the branch currents. Raising every resistance lowers all of them together.',
          checks: [
            { kind: 'noErrors', label: 'The circuit still has no errors' },
            { kind: 'power', maximum: 1.2, label: 'The supply delivers under 1.2 W' },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'sp-1',
          prompt: 'Two 100 Ω resistors are connected in parallel. What is the combined resistance?',
          options: [
            {
              text: '50 Ω',
              correct: true,
              feedback: 'Correct — two equal resistors in parallel give half the value.',
            },
            {
              text: '200 Ω',
              correct: false,
              feedback:
                'That is the series total. In parallel, adding a path makes it easier for current to flow.',
            },
            {
              text: '100 Ω',
              correct: false,
              feedback:
                'Adding a second path must lower the resistance below that of one path alone.',
            },
            {
              text: '0 Ω',
              correct: false,
              feedback: 'Only a perfect short would give zero. Each branch still has 100 Ω.',
            },
          ],
          explanation:
            'For N identical resistors in parallel the total is R ÷ N. Twice as many paths means twice as much current for the same voltage, which is the same as halving the resistance.',
        },
      },
    ],
  },

  {
    id: 'voltage-dividers',
    title: 'Voltage dividers',
    summary: 'Getting a smaller voltage out of a bigger one — and why it is not a power supply.',
    difficulty: 'beginner',
    minutes: 12,
    prerequisites: ['series-and-parallel'],
    concepts: ['voltage-divider', 'series-circuits'],
    blocks: [
      {
        kind: 'prose',
        text: 'Two resistors in series across a supply split the voltage between them in proportion to their resistances. Tapping the joint between them gives a fraction of the input — the single most-used circuit fragment in electronics.',
      },
      {
        kind: 'formula',
        expression: 'V_out = V_in × R₂ ÷ (R₁ + R₂)',
        caption: 'R₂ is the resistor between the output and ground.',
      },
      {
        kind: 'callout',
        tone: 'insight',
        title: 'Only the ratio matters — until it doesn’t',
        text: '1 kΩ and 2 kΩ give the same output voltage as 10 kΩ and 20 kΩ. The difference is current: the smaller pair wastes ten times as much power, and the larger pair is ten times more easily disturbed by whatever you connect to the output.',
      },
      { kind: 'demo', circuit: voltageDivider(), caption: 'A 9 V supply divided down to 6 V.' },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'A divider is not a power supply',
        text: 'Connect a load to the output and it sits in parallel with R₂, lowering the effective resistance and dragging the output down. Dividers are for reference voltages and signals, not for powering things.',
      },
      {
        kind: 'task',
        task: {
          id: 'divider-3v3',
          instruction:
            'Change the two resistors so the output sits at 3.3 V instead of 6 V. Keep the 9 V supply.',
          starter: voltageDivider(),
          hint: '3.3 ÷ 9 is about 0.367. You need R₂ ÷ (R₁ + R₂) to equal that — try R₁ = 1.7 kΩ and R₂ = 1 kΩ.',
          checks: [
            {
              kind: 'anyNodeVoltage',
              expected: 3.3,
              tolerance: 0.15,
              label: 'A node sits at 3.3 V',
            },
            { kind: 'noErrors', label: 'The circuit has no errors' },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'div-1',
          prompt:
            'A divider made from two 10 kΩ resistors gives 6 V from a 12 V supply. You connect a 10 kΩ load to the output. What does the output become?',
          options: [
            {
              text: 'About 4 V',
              correct: true,
              feedback:
                'Right — the load parallels the lower resistor, giving 5 kΩ against 10 kΩ, so 12 × 5 ÷ 15 = 4 V.',
            },
            {
              text: 'Still 6 V',
              correct: false,
              feedback:
                'That would need the load to draw no current. A 10 kΩ load draws as much as the divider itself.',
            },
            {
              text: 'About 3 V',
              correct: false,
              feedback:
                'Close in spirit, but work it through: the lower leg becomes 10 kΩ ∥ 10 kΩ = 5 kΩ.',
            },
            {
              text: '12 V',
              correct: false,
              feedback: 'Adding a load can only pull the output down, never up.',
            },
          ],
          explanation:
            'This is exactly why dividers make poor supplies. The rule of thumb is to make the divider current at least ten times the load current if you want the output to stay put.',
        },
      },
    ],
  },

  {
    id: 'capacitors-and-time',
    title: 'Capacitors and time constants',
    summary: 'The component that makes circuits take time, and the number that says how long.',
    difficulty: 'intermediate',
    minutes: 18,
    prerequisites: ['voltage-dividers'],
    concepts: ['capacitors', 'time-constant', 'filters'],
    blocks: [
      {
        kind: 'prose',
        text: 'A capacitor stores charge. Push current in and its voltage rises; the bigger the capacitor, the more slowly it rises for the same current. That is the whole idea, and everything else follows from it.',
      },
      {
        kind: 'formula',
        expression: 'I = C × dV/dt',
        caption: 'Current is proportional to how fast the voltage is changing.',
      },
      {
        kind: 'prose',
        text: 'Two consequences fall straight out of that equation. If the voltage is not changing, no current flows — a capacitor blocks DC. And the voltage cannot jump instantly, because that would need infinite current.',
      },
      { kind: 'heading', text: 'The time constant' },
      {
        kind: 'formula',
        expression: 'τ = R × C',
        caption: 'Resistance in ohms times capacitance in farads gives seconds.',
      },
      {
        kind: 'list',
        items: [
          'After **1τ** the capacitor has covered 63% of the distance to its final voltage.',
          'After **3τ** it is 95% of the way there.',
          'After **5τ** it is 99.3% — near enough to done for any practical purpose.',
        ],
      },
      {
        kind: 'demo',
        circuit: rcLowPass(),
        caption:
          'A 1 kΩ resistor and 159 nF capacitor. Run a Transient to watch it charge, then a Frequency sweep to see the same behaviour as a roll-off above 1 kHz.',
      },
      {
        kind: 'callout',
        tone: 'insight',
        title: 'Time and frequency are the same fact',
        text: 'The cutoff frequency is f = 1 ÷ (2πτ). A circuit that takes a long time to respond is the same circuit that cannot pass fast signals — you are looking at one property through two different windows.',
      },
      {
        kind: 'task',
        task: {
          id: 'rc-1ms',
          instruction:
            'Change R1 and C1 so the time constant is 1 ms. Then run a transient and check that the output reaches about 63% of the input after 1 ms.',
          starter: rcLowPass(),
          hint: '1 kΩ × 1 µF = 1 ms. Any pair whose product is 0.001 will do.',
          checks: [
            {
              kind: 'hasComponent',
              componentKind: 'capacitor',
              label: 'The capacitor is still there',
            },
            { kind: 'solves', label: 'The circuit solves' },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'cap-1',
          prompt:
            'A 10 µF capacitor charges through a 10 kΩ resistor towards 5 V. Roughly how long until it reaches 3.2 V?',
          options: [
            {
              text: 'About 0.1 s',
              correct: true,
              feedback:
                'Right — τ = 10 kΩ × 10 µF = 0.1 s, and 3.2 V is 63% of 5 V, which is one time constant.',
            },
            {
              text: 'About 1 s',
              correct: false,
              feedback: 'Check the arithmetic: 10 × 10³ × 10 × 10⁻⁶ = 0.1.',
            },
            {
              text: 'About 10 ms',
              correct: false,
              feedback: 'That is ten times too fast — recompute R × C.',
            },
            {
              text: 'Instantly',
              correct: false,
              feedback:
                'A capacitor’s voltage can never jump; that would require infinite current.',
            },
          ],
          explanation:
            '63% of the way is the definition of one time constant, so the question is really just asking you to compute R × C.',
        },
      },
    ],
  },

  {
    id: 'diodes-and-leds',
    title: 'Diodes and LEDs',
    summary: 'One-way components, why an LED needs a resistor, and how AC becomes DC.',
    difficulty: 'intermediate',
    minutes: 16,
    prerequisites: ['voltage-dividers'],
    concepts: ['diodes', 'led-current-limiting', 'rectification'],
    blocks: [
      {
        kind: 'prose',
        text: 'A diode conducts in one direction and blocks the other. Forwards, it drops a roughly fixed voltage — about 0.7 V for silicon, 0.3 V for a Schottky, and 1.8 to 3.1 V for an LED depending on its colour. Backwards, essentially nothing flows.',
      },
      {
        kind: 'callout',
        tone: 'warning',
        title: 'An LED does not limit its own current',
        text: 'Once an LED turns on, its voltage barely changes however much current flows. Connect one directly across a supply and the current is limited only by the supply and the wiring — which destroys the LED. It always needs a series resistor.',
      },
      { kind: 'heading', text: 'Sizing the resistor' },
      {
        kind: 'formula',
        expression: 'R = (V_supply − V_LED) ÷ I_desired',
        caption: 'Subtract the LED’s forward voltage first — the resistor only gets what is left.',
      },
      {
        kind: 'prose',
        text: 'For a red LED on 5 V at 15 mA: (5 − 1.8) ÷ 0.015 = 213 Ω, so you would fit the nearest standard value, 220 Ω.',
      },
      {
        kind: 'demo',
        circuit: ledCircuit(),
        caption: 'Try changing R1 and watching both the current and the brightness on the canvas.',
      },
      { kind: 'heading', text: 'Rectification' },
      {
        kind: 'prose',
        text: 'Because a diode passes current one way only, feeding it AC gives you a series of one-sided humps. Add a capacitor across the load and it holds the voltage up between peaks, turning those humps into rough DC with ripple on top. That is the front end of nearly every mains power supply.',
      },
      {
        kind: 'demo',
        circuit: rectifier(),
        caption:
          'Run a transient over 100 ms, then delete C1 and run it again to see what the capacitor was doing.',
      },
      {
        kind: 'task',
        task: {
          id: 'led-green-10ma',
          instruction:
            'Change the LED to green and set the resistor so it runs at about 10 mA on the 5 V supply.',
          starter: ledCircuit(),
          hint: 'A green LED drops about 2.2 V. That leaves 2.8 V across the resistor, and 2.8 ÷ 0.01 = 280 Ω.',
          checks: [
            { kind: 'noErrors', label: 'No errors — the LED is within its rating' },
            {
              kind: 'componentCurrent',
              ref: 'LED1',
              expected: 0.01,
              tolerance: 0.003,
              label: 'The LED carries about 10 mA',
            },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'led-1',
          prompt:
            'You want 20 mA through a blue LED (3.0 V forward) from a 9 V supply. What resistor do you need?',
          options: [
            { text: '300 Ω', correct: true, feedback: 'Right — (9 − 3) ÷ 0.02 = 300 Ω.' },
            {
              text: '450 Ω',
              correct: false,
              feedback:
                'That would be 9 ÷ 0.02. Remember to subtract the LED’s forward voltage first.',
            },
            {
              text: '150 Ω',
              correct: false,
              feedback: 'That gives about 40 mA — double the rating, and the LED would not last.',
            },
            {
              text: '3 kΩ',
              correct: false,
              feedback: 'That gives 2 mA, so the LED would be very dim.',
            },
          ],
          explanation:
            'Always subtract the forward voltage before dividing. The resistor only ever sees the supply voltage minus whatever the diodes in the loop drop.',
        },
      },
    ],
  },

  {
    id: 'transistors',
    title: 'Transistors as switches',
    summary:
      'Using a small current to control a big one, and the three regions a transistor lives in.',
    difficulty: 'intermediate',
    minutes: 20,
    prerequisites: ['diodes-and-leds'],
    concepts: ['transistors', 'current-gain', 'switching'],
    blocks: [
      {
        kind: 'prose',
        text: 'A bipolar transistor has three terminals: base, collector and emitter. A small current into the base allows a much larger current to flow from collector to emitter. The ratio between them is β, typically somewhere between 100 and 300.',
      },
      {
        kind: 'formula',
        expression: 'I_C = β × I_B',
        caption: 'Valid while the transistor is in its active region.',
      },
      { kind: 'heading', text: 'Three regions' },
      {
        kind: 'list',
        items: [
          '**Cut-off** — the base is below about 0.7 V above the emitter. Nothing conducts; the transistor is off.',
          '**Active** — collector current follows base current, multiplied by β. This is where amplifiers live.',
          '**Saturation** — the collector has been pulled down as far as it can go, typically to about 0.2 V. Extra base current changes nothing. This is where switches live.',
        ],
      },
      {
        kind: 'callout',
        tone: 'insight',
        title: 'For a switch, aim for saturation',
        text: 'Designing a switch means deliberately supplying more base current than β strictly requires — often five to ten times more. That drives the transistor hard into saturation, minimising the voltage across it and so the heat it makes.',
      },
      {
        kind: 'demo',
        circuit: transistorSwitch(),
        caption:
          'Run this, then look at the Meters tab and compare the base current with the lamp current. Set VIN to 0 V and watch the lamp go out.',
      },
      {
        kind: 'task',
        task: {
          id: 'transistor-saturate',
          instruction:
            'Adjust RB so the transistor is firmly saturated — the lamp should be lit and the collector voltage should be under 0.5 V.',
          starter: transistorSwitch(),
          hint: 'Lowering RB increases base current. With about 4.3 V across it, RB = 1 kΩ gives roughly 4 mA of base current.',
          checks: [
            { kind: 'noErrors', label: 'The circuit has no errors' },
            {
              kind: 'anyNodeVoltage',
              expected: 0.2,
              tolerance: 0.35,
              label: 'A node sits near 0.2 V — the saturated collector',
            },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'bjt-1',
          prompt:
            'A transistor with β = 200 needs to switch 100 mA. What is the minimum base current, and what would you actually use?',
          options: [
            {
              text: '0.5 mA minimum; use about 2–5 mA',
              correct: true,
              feedback:
                'Right — 100 mA ÷ 200 = 0.5 mA, and you overdrive it to guarantee saturation.',
            },
            {
              text: '0.5 mA, and use exactly that',
              correct: false,
              feedback:
                'β varies between individual parts and with temperature. Running at the bare minimum leaves no margin.',
            },
            {
              text: '20 A',
              correct: false,
              feedback:
                'That multiplies instead of dividing — the base current is always the smaller one.',
            },
            {
              text: '100 mA',
              correct: false,
              feedback:
                'That would defeat the point; the whole purpose is for the control current to be much smaller.',
            },
          ],
          explanation:
            'Datasheets quote β over a wide range, so switch designs deliberately ignore it and supply far more base current than the minimum. The cost is a few milliamps; the benefit is a transistor that is reliably on.',
        },
      },
    ],
  },

  {
    id: 'digital-logic',
    title: 'Digital logic',
    summary: 'How gates turn voltages into ones and zeros, and why thresholds matter.',
    difficulty: 'intermediate',
    minutes: 15,
    prerequisites: ['transistors'],
    concepts: ['digital-logic', 'truth-tables'],
    blocks: [
      {
        kind: 'prose',
        text: 'Digital circuits are analogue circuits with a convention laid on top. A voltage near the supply counts as 1, a voltage near ground counts as 0, and everything in between is an undefined region a well-designed circuit passes through quickly.',
      },
      {
        kind: 'callout',
        tone: 'note',
        title: 'ElectroLab’s gates are analogue underneath',
        text: 'Inputs are compared against real thresholds and outputs drive real voltages through a real source resistance. That means you can see a gate output sag when overloaded — something a pure logic simulator can never show you.',
      },
      { kind: 'heading', text: 'The basic gates' },
      {
        kind: 'list',
        items: [
          '**AND** — output is 1 only when every input is 1.',
          '**OR** — output is 1 when any input is 1.',
          '**NOT** — output is the opposite of the input.',
          '**NAND** and **NOR** — AND and OR followed by NOT. Either one alone can build every other gate, which is why chips are made from them.',
          '**XOR** — output is 1 when exactly one input is 1. This is binary addition without the carry.',
        ],
      },
      {
        kind: 'demo',
        circuit: logicGateDemo(),
        caption:
          'Double-click either input on the canvas to toggle it, and watch the probe follow the truth table.',
      },
      {
        kind: 'task',
        task: {
          id: 'logic-build',
          instruction:
            'Build a circuit where the output is high only when input A is high and input B is low. Two gates are enough.',
          hint: 'That is A AND NOT B. Put a NOT gate on B before the AND gate.',
          checks: [
            {
              kind: 'hasComponent',
              componentKind: 'logicInput',
              count: 2,
              label: 'Two logic inputs',
            },
            { kind: 'solves', label: 'The circuit solves' },
          ],
        },
      },
      {
        kind: 'quiz',
        question: {
          id: 'logic-1',
          prompt:
            'Why are real logic gates built with a threshold gap — one voltage to register a rising edge, a lower one to register a falling edge?',
          options: [
            {
              text: 'So a slowly changing or noisy input cannot make the output chatter',
              correct: true,
              feedback:
                'Right. That gap is hysteresis, and it turns a marginal input into a clean decision.',
            },
            {
              text: 'To save power',
              correct: false,
              feedback:
                'Hysteresis is about noise immunity; power comes from the switching itself.',
            },
            {
              text: 'To make the gate faster',
              correct: false,
              feedback: 'If anything it adds a little delay. The benefit is reliability.',
            },
            {
              text: 'It is an accident of manufacturing',
              correct: false,
              feedback:
                'It is deliberately designed in, and Schmitt-trigger inputs exaggerate it on purpose.',
            },
          ],
          explanation:
            'Without hysteresis, an input sitting right at the threshold with a millivolt of noise on it would make the output oscillate. The gap means the input has to genuinely commit before the output moves.',
        },
      },
    ],
  },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((lesson) => lesson.id === id);
}

/** Lessons whose prerequisites are all in `completed`. */
export function availableLessons(completed: Set<string>): Lesson[] {
  return LESSONS.filter((lesson) =>
    lesson.prerequisites.every((prerequisite) => completed.has(prerequisite)),
  );
}
