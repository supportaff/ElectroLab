# Architecture

This document covers the boundaries that matter and why they are where they
are. For how the simulation itself works, see [`engine.md`](engine.md).

## The shape of the thing

```
  Schematic  ──extract──▶  Netlist  ──compile──▶  CompiledCircuit  ──solve──▶  Results
  (pixels)                 (nets)                 (matrix indices)             (numbers)
     ▲                                                                            │
     └──────────────────────── overlay, meters, explanations ─────────────────────┘
```

Four representations, each one narrower than the last:

- **Schematic** — what the user drew. Symbols at coordinates, wires as
  polylines, junction dots. Knows about rotation and mirroring.
- **Netlist** — what is connected to what. Devices with net names per pin. No
  geometry at all.
- **CompiledCircuit** — devices with matrix row indices assigned, ready to
  stamp. No names.
- **Results** — voltages, currents and per-device state.

Each arrow is a pure function, which is what makes the whole pipeline testable
without a browser.

## The engine is independent of the UI

`src/engine/` imports nothing from React, the DOM, or any other part of the
app. This is the single most load-bearing decision in the codebase, and it buys
three things:

1. The engine runs in a Web Worker, so a long transient does not freeze editing.
2. Tests run the engine directly against hand-solved circuits, with no
   rendering involved. Most of the test suite is this.
3. Lessons check a student's answer by running the same engine the canvas runs.

The rule is enforced by convention rather than tooling, so it is worth stating
plainly: **nothing in `src/engine/` may import from outside `src/engine/`.**

## The worker boundary

Everything crossing into the worker must survive `structuredClone`. Engine
result types do not — they carry `Map`s and live `Device` instances — so
`src/simulation/protocol.ts` converts them into plain payloads on the way out.

That module is the only place that knows both sides. A test clones every
payload shape, so a `Map` sneaking into a result fails immediately rather than
at runtime in a browser that has workers enabled.

The worker is optional: `createSimulationClient()` falls back to running inline
when `Worker` is unavailable or a content policy blocks module workers.
ElectroLab still simulates, just on the main thread.

## Connectivity

Net extraction (`src/schematic/netlist.ts`) is a union-find over grid points.
The rules are the ones every schematic tool uses:

- Coincident points connect.
- A wire endpoint landing anywhere along another wire connects to it.
- Wires that merely cross do **not** connect without a junction dot.
- A component pin landing anywhere along a wire connects to it.
- Net labels sharing a name connect, wire or no wire.

The last rule on that list is a deliberate softening of standard EDA behaviour:
requiring students to land a wire endpoint exactly on a pin, to the pixel,
would make wiring a chore. Everything is on a fixed grid, so "coincident" is an
exact integer comparison with no tolerance band and no ambiguity about intent.

## State

Three Zustand stores, each owning one thing:

| Store                 | Owns                                                   |
| --------------------- | ------------------------------------------------------ |
| `editor/store.ts`     | The schematic, selection, tool, viewport, undo history |
| `simulation/store.ts` | Analysis results, run settings, probes, playback       |
| `learn/progress.ts`   | Completed lessons and quiz answers                     |

Undo history lives entirely in the editor store and holds whole `Schematic`
snapshots. Snapshots rather than a command log: circuits are small, snapshots
cannot drift out of sync with the document, and a bug in an undo command is a
class of problem this codebase now cannot have. `beginInteraction()` /
`endInteraction()` bracket a drag so it records as one step.

## Symbols are data

A component's geometry is a list of `Shape` objects, not JSX. Three renderers
consume it — the canvas, palette thumbnails, and SVG export — and expressing it
as data is what keeps them from drifting apart. An exported diagram is drawn
from the same source as the one on screen.

The corollary is that a symbol's pin order must match its device model's
declared pin order. The netlist compiler pairs them positionally, so a mismatch
would produce a circuit that looks right and is wired wrong — the worst class of
bug this editor could have. There is no type-level enforcement of this; it is
checked by the example-circuit tests, which solve every shipped circuit.

## Errors are explanations

Every failure path returns a message written for someone learning, not for
someone debugging. The solver does not report "singular matrix at row 4"; it
reports which node has no path to ground and what to do about it. The rule
checker returns a `fix` alongside every finding.

This is a product decision expressed in code structure: `AnalysisProblem` and
`RuleFinding` both carry prose, and there is no error type that carries only a
code.

## Testing

The suite is weighted towards the engine, and towards circuits with known
answers — RC time constants, LC resonance, filter cutoffs, transistor regions,
op-amp gains. A model that passes those is a model that will not embarrass a
student in front of a class.

The example circuits are also fixtures: a test solves every shipped circuit and
runs the rule checker over it. That caught four wiring errors in hand-placed
coordinates before they reached anybody.
