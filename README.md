# ElectroLab

A browser-based Electrical & Electronics Virtual Laboratory.

**Build → Simulate → Measure → Learn.** Drag components onto a canvas, wire
them up, and watch real voltages and currents appear. No hardware, no install,
no account — ElectroLab is a static site that runs entirely in the browser.

It is built for people learning electronics: students, hobbyists, teachers, and
engineers who want to try something quickly. The difference from a plain
circuit simulator is that ElectroLab tries to _explain_ — when a circuit fails
it says why and what to do about it, and when it works it walks through the law
that makes it work with your own numbers substituted in.

---

## What it does

**Build.** A canvas with 35 components — passives, sources, semiconductors,
switches, indicators, logic and instruments. Grid snapping, orthogonal wire
routing, junction dots, rotate and mirror, marquee selection, clipboard, and
undo that treats a whole drag as one step.

**Simulate.** A Modified Nodal Analysis engine with four analyses:

| Analysis        | What it answers                                |
| --------------- | ---------------------------------------------- |
| Operating point | What does this circuit settle at?              |
| Transient       | What does it do over time?                     |
| AC sweep        | How does it respond to frequency?              |
| DC sweep        | What is this component's characteristic curve? |

Nonlinear devices are solved by Newton-Raphson with gmin stepping and source
stepping fallbacks, so a first transistor circuit converges without anyone
having to hear the words "initial guess".

**Measure.** The canvas becomes an instrument: wires colour by potential, LEDs
and lamps light up, meters print their readings, and transistors report which
region they are in. Alongside it there is an oscilloscope with per-channel
measurements, a Bode plotter that prints the cutoffs rather than making you
read them off a log axis, a logic analyser, and a full meter table.

**Learn.** Seven lessons from Ohm's law to digital logic, each with worked
circuits, a build-it task checked against your own schematic, and a quiz whose
wrong answers explain the misconception behind them. Plus an explanation panel
that recognises what you have built and talks you through it.

---

## Running it

```bash
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

```bash
npm test           # unit tests
npm run test:watch # unit tests in watch mode
npm run lint       # ESLint
npm run build      # production build into dist/
npm run preview    # serve the production build
```

Node 20 or newer.

---

## Deploying

`npm run build` produces a fully static `dist/` directory. There is no server
component, no database and no API — the simulation runs in a Web Worker in the
user's browser.

- **Netlify / Vercel / Cloudflare Pages** — build command `npm run build`,
  publish directory `dist`. Nothing else to configure.
- **GitHub Pages** — set the base path, since the site is served from a
  subdirectory: `ELECTROLAB_BASE=/your-repo-name/ npm run build`. The included
  workflow in `.github/workflows/deploy.yml` does this for you.
- **A school's own web server** — copy `dist/` anywhere it can serve files.
  ElectroLab uses hash routing, so deep links work without rewrite rules.

Projects are stored in `localStorage`, so they stay on the user's own machine.

---

## How it is organised

```
src/
├── engine/        Simulation core. No DOM, no React.
│   ├── math/      Linear algebra, complex numbers, SI unit parsing
│   ├── model/     Netlist types
│   ├── mna/       Matrix stamping primitives
│   ├── devices/   Component models
│   └── analysis/  Solver and the four analyses
├── schematic/     Geometry, symbol library, net extraction
├── editor/        Canvas, palette, inspector, editing state
├── simulation/    Web Worker client and the results store
├── instruments/   Oscilloscope, meters, Bode plotter, logic analyser
├── learn/         Rule checker, explanation engine, lessons
├── persistence/   File format, export, share links
├── examples/      Worked circuits
└── pages/         Top-level routes
```

The engine has no dependency on the UI, which is what lets the same code run
in a worker, in a test, and inside a lesson's answer checker. See
[`docs/architecture.md`](docs/architecture.md) for the reasoning, and
[`docs/engine.md`](docs/engine.md) for how the simulation actually works.

---

## Keyboard shortcuts

| Key                        | Action                               |
| -------------------------- | ------------------------------------ |
| `V`                        | Select tool                          |
| `W`                        | Wire tool                            |
| `R` / `Shift+R`            | Rotate selection                     |
| `M`                        | Mirror selection                     |
| `Delete`                   | Delete selection                     |
| `Ctrl/⌘ Z`                 | Undo                                 |
| `Ctrl/⌘ Shift Z`           | Redo                                 |
| `Ctrl/⌘ A`                 | Select all                           |
| `Ctrl/⌘ C` / `X` / `V`     | Copy / cut / paste                   |
| `Esc`                      | Cancel and return to the select tool |
| Scroll                     | Zoom                                 |
| Middle drag, or `Alt` drag | Pan                                  |

Double-click a switch, button or logic input to toggle it while the simulation
runs. Double-click a wire to put a probe on it.

---

## Writing values

Values are typed the way they are printed on components. Unlike SPICE — where
`M` means milli and trips everyone up — ElectroLab uses conventional SI casing.

| You type               | You get                          |
| ---------------------- | -------------------------------- |
| `4k7`, `4.7k`, `4700`  | 4.7 kΩ                           |
| `2u2`, `2.2u`, `2.2µ`  | 2.2 µF                           |
| `1M`                   | 1 MΩ                             |
| `5m`                   | 5 mΩ                             |
| `10meg`                | 10 MΩ (SPICE spelling, accepted) |
| `100nF`, `1kΩ`, `12 V` | Units are ignored                |

---

## Contributing

See [`docs/contributing.md`](docs/contributing.md). In short: everything must
pass `npm run lint`, `npx tsc -b --noEmit` and `npm test`, and new component
models need a test that checks them against a known result.

Adding a component means touching two places — a device model in
`src/engine/devices/` and a symbol in `src/schematic/library.ts`. The pin order
in the symbol must match the device's declared pin order; the netlist compiler
depends on that pairing.

---

## Accuracy, and what this is not

ElectroLab's models are chosen for teaching, not for tape-out. Transistors use
Ebers-Moll with the Early effect rather than Gummel-Poon; MOSFETs are level 1;
op-amps are a single-pole macromodel with supply clipping. That is enough to
show cut-off, saturation, gain-bandwidth roll-off and rail clipping honestly,
and not enough to design a production circuit against.

Where a model is simplified in a way that matters, the code says so. If you
need SPICE accuracy, export the netlist and take it to ngspice or LTspice —
`File → Export SPICE netlist` writes a deck for exactly that.

---

## Licence

MIT. See [`LICENSE`](LICENSE).
