import type { SwitchPortInfo } from '../types';

export function RouterFaceplateSvg({
  model,
  ports,
  ledEnabled,
}: {
  model: string;
  ports: SwitchPortInfo[];
  ledEnabled: boolean;
}) {
  const ethPorts = ports.filter((p) => p.kind === 'wan' || p.kind === 'lan');
  const usbPorts = ports.filter((p) => p.kind === 'usb');

  const slots: SwitchPortInfo[] =
    ethPorts.length > 0
      ? ethPorts.slice(0, 9)
      : [
          { id: 'wan', label: 'WAN', kind: 'wan', up: true, speed_mbps: 1000, duplex: 'Full' },
          ...Array.from({ length: 8 }, (_, i) => ({
            id: `lan_${i + 1}`,
            label: `LAN ${i + 1}`,
            kind: 'lan' as const,
            up: false,
            speed_mbps: 0,
            duplex: 'Full',
          })),
        ];

  return (
    <div className="rounded-xl border border-slate-800/90 bg-gradient-to-b from-[#171E2E] to-[#0E131E] p-3">
      <div className="mb-2 flex items-center justify-between text-[10px] text-slate-400">
        <span className="font-semibold tracking-wider text-slate-300 uppercase">{model}</span>
        <span className="flex items-center gap-1">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              ledEnabled ? 'bg-sky-400 shadow-[0_0_6px_#38BDF8]' : 'bg-slate-700'
            }`}
          />
          {ledEnabled ? 'LEDs Aan' : 'LEDs Uit'}
        </span>
      </div>

      {/* Physical RJ45 port bar (WAN + LAN 1..8) */}
      <div className="flex items-center justify-between gap-1 rounded-lg border border-slate-800 bg-[#090C12] px-2 py-2">
        {slots.map((port) => {
          const activeColor = !port.up
            ? 'border-slate-800 bg-slate-900/70 text-slate-600'
            : port.kind === 'wan'
              ? 'border-sky-500/60 bg-sky-500/20 text-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.2)]'
              : port.speed_mbps >= 1000
                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.2)]'
                : 'border-amber-500/60 bg-amber-500/20 text-amber-300';

          return (
            <div
              key={port.id}
              title={`${port.label}: ${port.up ? `${port.speed_mbps} Mbps` : 'Leeg'}`}
              className="flex flex-1 flex-col items-center gap-1"
            >
              <div
                className={`flex h-5 w-full max-w-[26px] items-center justify-center rounded-xs border ${activeColor}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    !port.up
                      ? 'bg-slate-800'
                      : port.kind === 'wan'
                        ? 'bg-sky-400'
                        : port.speed_mbps >= 1000
                          ? 'bg-emerald-400'
                          : 'bg-amber-400'
                  }`}
                />
              </div>
              <span className="text-[8px] font-medium text-slate-500">
                {port.kind === 'wan' ? 'WAN' : port.label.replace(/\D/g, '') || port.label}
              </span>
            </div>
          );
        })}
      </div>

      {/* USB Ports Row */}
      {usbPorts.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5">
          {usbPorts.map((u) => (
            <div
              key={u.id}
              className={`flex flex-1 items-center justify-between rounded-lg border px-2.5 py-1 text-[10px] ${
                u.up
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                  : 'border-slate-800 bg-slate-900/60 text-slate-500'
              }`}
            >
              <span className="font-semibold">{u.label}</span>
              <span>{u.up ? 'Aangesloten' : 'Leeg'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
