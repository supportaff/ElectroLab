import type { NetlistDevice } from '@engine/model/netlist';
import { extractNetlist } from '@/schematic/netlist';
import type { Schematic } from '@/schematic/types';

/**
 * Exports a circuit as a SPICE netlist.
 *
 * The point is not to leave ElectroLab behind but to connect it to the wider
 * world: a student who has built something here can take it to LTspice or
 * ngspice, and a teacher can paste it into course notes.
 *
 * Values are written in plain exponent notation rather than SI prefixes,
 * because SPICE reads `M` as milli — the very ambiguity ElectroLab avoids in
 * its own input fields.
 */
export function exportSpiceNetlist(schematic: Schematic): string {
  const { netlist, nets } = extractNetlist(schematic);
  const groundNames = new Set(nets.filter((net) => net.isGround).map((net) => net.name));

  /** SPICE uses node 0 for ground; everything else keeps its net name. */
  const node = (net: string) => (groundNames.has(net) ? '0' : net);

  const lines: string[] = [];
  const models = new Map<string, string>();

  lines.push(`* ${schematic.name}`);
  if (schematic.description) lines.push(`* ${schematic.description}`);
  lines.push(`* Exported from ElectroLab on ${new Date().toISOString().slice(0, 10)}`);
  lines.push('');

  for (const device of netlist.devices) {
    const card = deviceCard(device, node, models);
    if (card) lines.push(card);
  }

  if (models.size > 0) {
    lines.push('');
    for (const model of models.values()) lines.push(model);
  }

  lines.push('');
  lines.push('.op');
  lines.push('.end');
  lines.push('');

  return lines.join('\n');
}

type NodeMapper = (net: string) => string;

function deviceCard(
  device: NetlistDevice,
  node: NodeMapper,
  models: Map<string, string>,
): string | null {
  const nets = device.nets.map(node);
  const number = (key: string, fallback: number) => {
    const value = device.params[key];
    return typeof value === 'number' ? value : fallback;
  };

  switch (device.kind) {
    case 'resistor':
      return `R${strip(device.ref)} ${nets[0]} ${nets[1]} ${format(number('resistance', 1000))}`;

    case 'capacitor': {
      const initial = number('initialVoltage', 0);
      const suffix = initial !== 0 ? ` IC=${format(initial)}` : '';
      return `C${strip(device.ref)} ${nets[0]} ${nets[1]} ${format(number('capacitance', 1e-6))}${suffix}`;
    }

    case 'inductor': {
      const initial = number('initialCurrent', 0);
      const suffix = initial !== 0 ? ` IC=${format(initial)}` : '';
      return `L${strip(device.ref)} ${nets[0]} ${nets[1]} ${format(number('inductance', 1e-3))}${suffix}`;
    }

    case 'potentiometer': {
      // SPICE has no potentiometer, so emit the two track halves it really is.
      const total = number('resistance', 10000);
      const position = Math.min(Math.max(number('position', 0.5), 0.001), 0.999);
      return [
        `R${strip(device.ref)}A ${nets[0]} ${nets[1]} ${format(total * position)}`,
        `R${strip(device.ref)}B ${nets[1]} ${nets[2]} ${format(total * (1 - position))}`,
      ].join('\n');
    }

    case 'vdc':
    case 'battery':
      return `V${strip(device.ref)} ${nets[0]} ${nets[1]} DC ${format(number('amplitude', 5))}`;

    case 'vac':
    case 'vpulse':
      return `V${strip(device.ref)} ${nets[0]} ${nets[1]} ${sourceFunction(device)}`;

    case 'idc':
      return `I${strip(device.ref)} ${nets[0]} ${nets[1]} DC ${format(number('amplitude', 1e-3))}`;

    case 'iac':
      return `I${strip(device.ref)} ${nets[0]} ${nets[1]} ${sourceFunction(device)}`;

    case 'diode':
    case 'led':
    case 'zener': {
      const model = diodeModelName(device);
      models.set(model, diodeModelCard(device, model));
      return `D${strip(device.ref)} ${nets[0]} ${nets[1]} ${model}`;
    }

    case 'npn':
    case 'pnp': {
      const model = String(device.params.model ?? (device.kind === 'npn' ? 'NPNGEN' : 'PNPGEN'));
      models.set(
        model,
        `.model ${model} ${device.kind.toUpperCase()}(IS=1e-14 BF=${number('forwardBeta', 200)} VAF=75)`,
      );
      // SPICE orders a BJT collector, base, emitter — the same as ElectroLab.
      return `Q${strip(device.ref)} ${nets[0]} ${nets[1]} ${nets[2]} ${model}`;
    }

    case 'nmos':
    case 'pmos': {
      const model = String(device.params.model ?? (device.kind === 'nmos' ? 'NMOSGEN' : 'PMOSGEN'));
      models.set(
        model,
        `.model ${model} ${device.kind === 'nmos' ? 'NMOS' : 'PMOS'}(VTO=${number('thresholdVoltage', 2)} KP=${format(number('transconductance', 0.25))} LAMBDA=0.01)`,
      );
      // Drain, gate, source, bulk — the bulk is tied to the source.
      return `M${strip(device.ref)} ${nets[0]} ${nets[1]} ${nets[2]} ${nets[2]} ${model}`;
    }

    case 'vcvs':
      return `E${strip(device.ref)} ${nets[0]} ${nets[1]} ${nets[2]} ${nets[3]} ${format(number('gain', 1))}`;

    case 'vccs':
      return `G${strip(device.ref)} ${nets[0]} ${nets[1]} ${nets[2]} ${nets[3]} ${format(number('transconductance', 1e-3))}`;

    case 'opamp':
      // An op-amp macromodel is a subcircuit, which is beyond a flat netlist.
      // A single-pole VCVS keeps the exported deck solvable and honest about
      // what it is, rather than silently dropping the part.
      return [
        `* ${device.ref}: op-amp exported as an ideal gain block`,
        `E${strip(device.ref)} ${nets[2]} 0 ${nets[0]} ${nets[1]} ${format(number('openLoopGain', 1e5))}`,
      ].join('\n');

    case 'switch':
    case 'pushbutton': {
      const closed = device.params.closed === true || device.params.pressed === true;
      return `R${strip(device.ref)} ${nets[0]} ${nets[1]} ${closed ? '0.01' : '1e9'} $ switch ${closed ? 'closed' : 'open'}`;
    }

    case 'lamp':
    case 'buzzer':
    case 'motor':
    case 'fuse': {
      const resistance =
        device.kind === 'lamp'
          ? Math.pow(number('ratedVoltage', 6), 2) / Math.max(1e-4, number('ratedPower', 0.6))
          : number('resistance', 100);
      return `R${strip(device.ref)} ${nets[0]} ${nets[1]} ${format(resistance)} $ ${device.kind}`;
    }

    case 'ammeter':
      return `V${strip(device.ref)} ${nets[0]} ${nets[1]} DC 0 $ ammeter`;

    case 'voltmeter':
      return `R${strip(device.ref)} ${nets[0]} ${nets[1]} ${format(number('inputResistance', 1e7))} $ voltmeter`;

    default:
      return `* ${device.ref} (${device.kind}) has no SPICE equivalent and was not exported`;
  }
}

function sourceFunction(device: NetlistDevice): string {
  const number = (key: string, fallback: number) => {
    const value = device.params[key];
    return typeof value === 'number' ? value : fallback;
  };

  const shape = String(device.params.shape ?? 'sine');
  const amplitude = number('amplitude', 5);
  const offset = number('offset', 0);
  const frequency = Math.max(1e-9, number('frequency', 1000));
  const acMagnitude = number('acMagnitude', amplitude);

  if (shape === 'dc') return `DC ${format(offset + amplitude)}`;

  if (shape === 'pulse' || shape === 'square') {
    const period = 1 / frequency;
    const width = period * Math.min(Math.max(number('dutyCycle', 0.5), 0.01), 0.99);
    const rise = period * 0.001;
    const low = shape === 'square' ? offset - amplitude : offset;
    const high = shape === 'square' ? offset + amplitude : offset + amplitude;
    return `PULSE(${format(low)} ${format(high)} ${format(number('delay', 0))} ${format(rise)} ${format(rise)} ${format(width)} ${format(period)}) AC ${format(acMagnitude)}`;
  }

  return `SIN(${format(offset)} ${format(amplitude)} ${format(frequency)} ${format(number('delay', 0))} ${format(number('damping', 0))}) AC ${format(acMagnitude)}`;
}

function diodeModelName(device: NetlistDevice): string {
  if (device.kind === 'zener')
    return `ZENER${Math.round(Number(device.params.zenerVoltage ?? 5.1) * 10)}`;
  if (device.kind === 'led') return `LED_${String(device.params.colour ?? 'red').toUpperCase()}`;
  return String(device.params.model ?? '1N4148').replace(/[^A-Za-z0-9]/g, '');
}

function diodeModelCard(device: NetlistDevice, model: string): string {
  if (device.kind === 'zener') {
    const voltage = Number(device.params.zenerVoltage ?? 5.1);
    return `.model ${model} D(IS=1e-12 N=1.5 BV=${format(voltage)} IBV=5e-3)`;
  }
  if (device.kind === 'led') {
    return `.model ${model} D(IS=1e-20 N=2.2 RS=2)`;
  }
  return `.model ${model} D(IS=4.35e-9 N=1.9 RS=0.6 BV=75)`;
}

/** SPICE element names already carry their type letter, so drop the prefix. */
function strip(ref: string): string {
  return ref.replace(/^[A-Za-z]+/, '') || ref;
}

/** Plain exponent notation — never an SI prefix, which SPICE reads differently. */
function format(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e-3 && magnitude < 1e6) {
    return String(Number(value.toPrecision(6)));
  }
  return value.toExponential(5);
}
