# The simulation engine

How ElectroLab turns a drawing into numbers.

## Modified Nodal Analysis

The engine writes one equation per node — Kirchhoff's current law, "everything
flowing in sums to zero" — plus one extra equation for every component that
needs its own current as an unknown.

For a circuit with _N_ non-ground nodes and _B_ such components, the system is
(_N_+_B_) × (_N_+_B_). Node voltages come first, then branch currents. The
solver relies on that ordering when it applies convergence tolerances, since
volts and amps need different absolute thresholds.

Ground is node −1 and is simply omitted. Every stamping primitive ignores
negative indices, which puts ground handling in exactly one place instead of in
forty device models.

### Stamping

Devices never touch the matrix directly. They call primitives on `Stamper`:

| Primitive                                        | Contributes                                  |
| ------------------------------------------------ | -------------------------------------------- |
| `conductance(a, b, g)`                           | A resistance between two nodes               |
| `currentSource(a, b, i)`                         | A fixed current from `a` to `b`              |
| `voltageSource(branch, +, −, v)`                 | A fixed voltage, using one branch unknown    |
| `vccs` / `vcvs` / `cccs` / `ccvs`                | The four controlled sources                  |
| `nonlinear(nodes, currents, jacobian, voltages)` | One Newton step of any multi-terminal device |

That last one deserves attention. Given the terminal currents at the present
iterate and the Jacobian ∂I<sub>k</sub>/∂V<sub>j</sub>, it contributes the
linearised model and moves the constant part to the right-hand side. Every
transistor and diode goes through it, so the sign conventions are established
once rather than re-derived per device.

## Solving nonlinear circuits

A circuit with a diode in it has no closed-form answer. The engine iterates:

1. Guess a solution (zero, or the previous timestep's answer).
2. Linearise every device about that guess.
3. Solve the linear system.
4. Repeat until the answer stops moving.

Two things make this work in practice rather than in theory.

### Junction limiting

The exponential in a diode equation overflows long before Newton would have
converged. Each iteration's junction voltage step is therefore bounded, using
SPICE's `pnjlim`.

But limiting creates a trap. While a junction voltage is being clamped, the
_node_ voltages barely move — which looks exactly like convergence. Early
versions of this engine reported a diode across a 9 V battery as passing
7 picoamps, because Newton stopped after two iterations.

The fix is the same one SPICE uses: a device that limits itself sets a flag
(`Stamper.limitingApplied`), and the solver refuses to declare convergence on
an iteration where any device did so.

### Homotopy fallbacks

When plain Newton fails, the solver tries two classic continuation methods
before giving up:

- **Gmin stepping** — bridge every node to ground with a large conductance so
  the first solve is trivially well behaved, then relax it toward zero,
  carrying each solution forward as the next guess.
- **Source stepping** — bring every independent source up from zero in stages.
  A circuit with no energy in it always has the trivial solution, and each
  small increase keeps Newton inside its region of convergence.

Between them these rescue latches, comparators and most first attempts at a
transistor circuit.

## Conditioning

MNA matrices span an enormous dynamic range. A conducting diode contributes
about 10¹⁵ siemens; a 10 MΩ resistor contributes 10⁻⁷.

The original singularity check compared each pivot against a fraction of the
largest entry anywhere in the matrix. With one diode conducting, every ordinary
entry looked like zero and perfectly valid circuits were reported unsolvable.

Both solvers now **equilibrate rows** — scale each row to a maximum magnitude
of 1 — before factorising. After that, a pivot near zero really does mean a
degenerate network, and the threshold is a plain constant.

## Dynamic components

Capacitors and inductors are replaced each timestep by a companion model: a
conductance plus a source, derived from the integration rule.

With trapezoidal integration (the default), a capacitor becomes

```
G_eq = 2C/dt        I_eq = G_eq·v(t−dt) + i(t−dt)
```

Trapezoidal is chosen over backward Euler because it does not artificially damp
oscillation — an LC tank must actually ring, and resonance is something
students need to see rather than be told about.

At the DC operating point capacitors open and inductors short, which is why an
inductor carries a branch-current unknown: it gives the DC solve a well-defined
short circuit and makes the winding current directly measurable.

## Transient stepping

The loop marches forward, starting from the DC operating point so the circuit
does not spend its first millisecond settling from an arbitrary zero state.

When a step fails to converge the solver quarters it and retries, rather than
aborting the run. A switching circuit routinely needs a far smaller step for a
few microseconds around an edge, and failing the whole simulation for that
would be useless. When steps converge easily the step grows again, up to the
nominal value.

## AC analysis

The circuit is solved for its DC operating point, then linearised about it and
solved once per frequency in the complex domain.

That two-step structure is what makes a Bode plot of a transistor amplifier
mean anything: the gain being plotted is the gain at the bias point the student
actually chose, not at an idealised one.

## Device models

| Device              | Model                                                 | Chosen because                                                                                                                        |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Diode / LED / Zener | Shockley with series resistance and reverse breakdown | Breakdown is anchored to the datasheet test current, so a Zener regulates at its labelled voltage rather than a volt off              |
| BJT                 | Ebers-Moll with Early effect                          | Shows cut-off, active gain, saturation and finite output impedance without Gummel-Poon's parameter count                              |
| MOSFET              | Level 1 (Shichman-Hodges), drain/source symmetric     | Square-law saturation and triode are the two regions courses teach                                                                    |
| Op-amp              | Single-pole macromodel with `tanh` saturation         | Clips at the rails, rolls off at its gain-bandwidth product, and settles over time — three behaviours an ideal gain block cannot show |
| Lamp                | Resistance rising with filament temperature           | Inrush current at switch-on is real and visible                                                                                       |
| Motor               | R + L with back-EMF and a mechanical state            | Explains why stall current is large and running current is not                                                                        |
| Logic gates         | Real thresholds, real drive resistance, hysteresis    | A gate output can sag under load, which a boolean simulator can never show                                                            |

The op-amp's supply rails are parameters rather than pins. That is a teaching
decision: a beginner should be able to build a working inverting amplifier
without first wiring a dual supply, and the rails still clip the output exactly
as real ones would.

## Extending it

To add a component:

1. Write a class in `src/engine/devices/` extending `Device` or
   `TwoTerminalDevice`. Implement `stamp`, `stampAc` and `pinCurrent`.
2. Register it in `src/engine/devices/index.ts`.
3. Add a symbol in `src/schematic/library.ts` — **with pins in the same order
   the device declares them.**
4. Add a test that checks it against a known result.

If the device is nonlinear, return `true` from `nonlinear` and call
`stamper.markLimited()` whenever you clamp a state variable. If it stores
energy, return `true` from `dynamic` and implement `commit`.
