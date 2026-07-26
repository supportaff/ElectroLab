# Contributing

## Getting set up

```bash
npm install
npm run dev
```

Before pushing anything:

```bash
npm run format      # Prettier
npm run lint        # ESLint, zero warnings allowed
npx tsc -b --noEmit # TypeScript
npm test            # Vitest
npm run build       # Must produce a working bundle
```

CI runs all of these. They are not advisory.

## What good looks like here

**Errors explain themselves.** ElectroLab is for people learning. A message
that says what went wrong, why it matters, and what to do next is worth more
than a correct-but-opaque one. Compare:

```
✗ Error: singular matrix
✓ The voltage at node "N3" is undefined — nothing connects it to the rest of
  the circuit. Every node needs a conducting path back to ground.
```

**Comments explain decisions, not mechanics.** The code already says what it
does. A comment earns its place by saying why it does it that way, especially
when the obvious alternative is wrong. If a line looks redundant and isn't,
that is exactly the line that needs a comment.

**Tests assert on physics.** A device model's test should check it against a
number a textbook would give: an RC circuit at 63% after one time constant, a
filter 3 dB down at its cutoff, a saturated transistor at a couple of hundred
millivolts. Tests that only check the code does what the code does have caught
nothing here.

## Adding a component

Two files, and they must agree.

1. **The model** — `src/engine/devices/`. Extend `Device` (or
   `TwoTerminalDevice` for anything with two pins) and implement `stamp`,
   `stampAc` and `pinCurrent`. Register it in `devices/index.ts`.

2. **The symbol** — `src/schematic/library.ts`. Geometry is declarative
   `Shape` data, not JSX, because the canvas, the palette and SVG export all
   render from it.

**Pin order in the symbol must match the pin order the device declares.** The
netlist compiler pairs them positionally. A mismatch produces a circuit that
looks correct and is wired wrong, which is the hardest kind of bug to see.

Pins must land on grid multiples (`GRID` is 10). Connectivity is decided by
exact integer coordinate equality, so a pin at `x: 27` will never connect to
anything.

Then add the component to a circuit in `src/examples/circuits.ts` if it
warrants one — those are solved by a test, so an example that does not work
fails the build.

## Adding a lesson

Lessons are structured data in `src/learn/lessons.ts`, not markdown files. A
lesson is a list of blocks: prose, headings, formulas, callouts, demo circuits,
tasks and quizzes.

Two rules the tests enforce:

- Every demo and starter circuit must solve.
- Every quiz must have exactly one correct answer, and **every** option must
  have feedback — including the correct one. The feedback on a wrong answer is
  the most valuable text in a lesson, because it names the misconception.

Task checks describe outcomes, not arrangements. A task asking for a 5 V output
should use `anyNodeVoltage`, so that every divider ratio producing 5 V passes,
not just the one the author had in mind.

## Adding a rule check

Rule checks live in `src/learn/rules.ts`. Each returns findings carrying a
`title`, a `message` and a `fix`.

Write the test first, and write both halves of it: a circuit that should
trigger the rule, and a correct circuit that should not. The false-positive
half is the one that matters. Two rules in this codebase shipped backwards
because only the positive case was tested — a graph-bridge test that called
every correctly-wired ammeter a mistake, and a floating-node check that flagged
every digital circuit.

## Style

- British spelling in prose and identifiers (`colour`, `serialise`,
  `normalise`). The formatter does not enforce this; reviewers do.
- Descriptive names over abbreviations. `saturationCurrent`, not `is`.
- Prefer explaining a constant in a comment to naming it something cryptic.
- Prettier settings are in `.prettierrc.json`; do not fight them.

## Commit messages

A subject line under about 70 characters, then a blank line, then prose
explaining what changed and why. Mention any bug the change fixes and how it
was found — that context is the part future readers cannot reconstruct.
