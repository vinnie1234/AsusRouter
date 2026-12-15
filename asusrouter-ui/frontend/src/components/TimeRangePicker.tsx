import type { TimeRangeKey } from '../types';

const OPTIONS: { key: TimeRangeKey; label: string }[] = [
  { key: 'live', label: 'Live' },
  { key: '1h', label: '1u' },
  { key: '6h', label: '6u' },
  { key: '24h', label: '24u' },
  { key: '7d', label: '7d' },
  { key: '30d', label: '30d' },
];

export function TimeRangePicker({
  value,
  onChange,
  includeLive = true,
  compact = false,
}: {
  value: TimeRangeKey;
  onChange: (next: TimeRangeKey) => void;
  includeLive?: boolean;
  compact?: boolean;
}) {
  const items = includeLive ? OPTIONS : OPTIONS.filter((o) => o.key !== 'live');
  return (
    <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900/80 p-0.5 text-xs">
      {items.map((opt) => {
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => onChange(opt.key)}
            className={`cursor-pointer rounded-lg font-medium transition ${
              compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
            } ${
              active
                ? 'bg-sky-500 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
