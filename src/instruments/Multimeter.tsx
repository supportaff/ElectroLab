import { clsx } from 'clsx';
import { useMemo } from 'react';
import { formatValue } from '@engine/math/units';
import { useEditor } from '@/editor/store';
import { extractNetlist } from '@/schematic/netlist';
import { useSimulation } from '@/simulation/store';

/**
 * A readout panel showing every measurable quantity in the circuit at once.
 *
 * A real bench multimeter measures one thing at a time, and reproducing that
 * limitation faithfully would only make students take notes. Showing the whole
 * picture — every node voltage, every branch current, every power figure — is
 * what turns a simulator into something you can learn from.
 */
export function Multimeter() {
  const dc = useSimulation((state) => state.dc);
  const status = useSimulation((state) => state.status);
  const addVoltageProbe = useSimulation((state) => state.addVoltageProbe);
  const addCurrentProbe = useSimulation((state) => state.addCurrentProbe);
  const schematic = useEditor((state) => state.schematic);
  const select = useEditor((state) => state.select);

  const nets = useMemo(() => {
    const { nets: extracted } = extractNetlist(schematic);
    return extracted.filter((net) => net.pins.length > 0);
  }, [schematic]);

  if (!dc) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="max-w-xs text-xs text-ink-faint">
          {status === 'running'
            ? 'Solving…'
            : 'Turn on the simulation to see live voltages, currents and power.'}
        </p>
      </div>
    );
  }

  const devices = Object.values(dc.devices).sort((a, b) => a.ref.localeCompare(b.ref));

  return (
    <div className="h-full overflow-auto">
      <section>
        <h3 className="sticky top-0 z-10 border-b border-line bg-surface-1 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
          Node voltages
        </h3>
        <table className="w-full text-[11px]">
          <tbody className="tabular">
            {nets.map((net) => (
              <tr key={net.name} className="border-b border-line/60">
                <td className="px-2 py-1">
                  <span className={clsx(net.isGround && 'text-ink-faint')}>{net.name}</span>
                </td>
                <td className="px-2 py-1 text-right font-medium">
                  {formatValue(dc.netVoltages[net.name] ?? 0, { unit: 'V', precision: 4 })}
                </td>
                <td className="w-8 px-1 py-1 text-right">
                  <button
                    type="button"
                    className="text-ink-faint hover:text-accent"
                    title={`Probe ${net.name} on the oscilloscope`}
                    onClick={() => addVoltageProbe(net.name)}
                  >
                    <ProbeIcon />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h3 className="sticky top-0 z-10 border-b border-t border-line bg-surface-1 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
          Components
        </h3>
        <table className="w-full text-[11px]">
          <thead className="text-ink-faint">
            <tr>
              <th className="px-2 py-1 text-left font-medium">Part</th>
              <th className="px-2 py-1 text-right font-medium">Voltage</th>
              <th className="px-2 py-1 text-right font-medium">Current</th>
              <th className="px-2 py-1 text-right font-medium">Power</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="tabular">
            {devices.map((device) => (
              <tr
                key={device.id}
                className={clsx(
                  'cursor-pointer border-b border-line/60 hover:bg-surface-2',
                  device.warning && 'bg-danger/5',
                )}
                onClick={() => select([device.id])}
                title={device.warning ?? 'Click to select on the canvas'}
              >
                <td className="px-2 py-1">
                  {device.ref}
                  {device.warning && <span className="ml-1 text-danger">!</span>}
                </td>
                <td className="px-2 py-1 text-right">
                  {formatValue(device.voltage, { unit: 'V', precision: 3 })}
                </td>
                <td className="px-2 py-1 text-right">
                  {formatValue(device.current, { unit: 'A', precision: 3 })}
                </td>
                <td
                  className={clsx(
                    'px-2 py-1 text-right',
                    device.power < 0 ? 'text-ok' : 'text-ink-muted',
                  )}
                >
                  {formatValue(Math.abs(device.power), { unit: 'W', precision: 3 })}
                </td>
                <td className="px-1 py-1 text-right">
                  <button
                    type="button"
                    className="text-ink-faint hover:text-accent"
                    title={`Probe the current through ${device.ref}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      addCurrentProbe(device.id, device.ref);
                    }}
                  >
                    <ProbeIcon />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="flex items-baseline justify-between border-t border-line px-2 py-1.5 text-[11px]">
        <span className="text-ink-muted">Total power delivered</span>
        <span className="tabular font-medium">
          {formatValue(dc.totalPower, { unit: 'W', precision: 4 })}
        </span>
      </div>

      {Object.values(dc.devices).some((device) => device.warning) && (
        <ul className="space-y-1 border-t border-line p-2">
          {Object.values(dc.devices)
            .filter((device) => device.warning)
            .map((device) => (
              <li key={device.id} className="text-[11px] leading-snug text-danger">
                {device.warning}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function ProbeIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M10 2l4 4-6 6-4-4z" strokeLinejoin="round" />
      <path d="M4 8l-2 6 6-2" strokeLinejoin="round" />
    </svg>
  );
}
