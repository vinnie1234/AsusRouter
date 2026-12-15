import React from 'react';

export function formatUptime(seconds: number): string {
  if (!seconds || seconds <= 0) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}u ${m}m`;
  if (h > 0) return `${h}u ${m}m`;
  return `${m}m`;
}

export function formatMbps(mbps: number): string {
  if (mbps >= 100) return `${mbps.toFixed(0)} Mbps`;
  if (mbps >= 10) return `${mbps.toFixed(1)} Mbps`;
  return `${mbps.toFixed(2)} Mbps`;
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-800/80 bg-[#111622]/95 shadow-[0_10px_30px_-15px_rgba(0,0,0,0.7)] backdrop-blur-sm ${className}`}
    >
      {children}
    </div>
  );
}

export function ToggleSwitch({
  checked,
  disabled = false,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? 'border-sky-500/60 bg-sky-500/90'
          : 'border-slate-700 bg-slate-800'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-5.5' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'sky' | 'emerald' | 'amber' | 'rose';
}) {
  const tones = {
    neutral: 'border-slate-700/80 bg-slate-800/80 text-slate-300',
    sky: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
    emerald: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    rose: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function SignalBars({ rssi }: { rssi: number | null }) {
  if (rssi === null || rssi === undefined) {
    return <span className="text-xs text-slate-500">—</span>;
  }
  const strength = rssi >= -55 ? 4 : rssi >= -65 ? 3 : rssi >= -75 ? 2 : 1;
  const color =
    strength >= 3
      ? 'bg-emerald-400'
      : strength === 2
        ? 'bg-amber-400'
        : 'bg-rose-400';

  return (
    <div className="inline-flex items-center gap-2">
      <div className="flex items-end gap-0.5" title={`${rssi} dBm`}>
        {[1, 2, 3, 4].map((bar) => (
          <span
            key={bar}
            style={{ height: `${bar * 3 + 3}px` }}
            className={`w-1 rounded-xs transition-colors ${
              bar <= strength ? color : 'bg-slate-700'
            }`}
          />
        ))}
      </div>
      <span className="tabular-nums text-xs text-slate-400">{rssi} dBm</span>
    </div>
  );
}
