import { useId, useState } from 'react';

export interface SeriesConfig {
  label: string;
  color: string;
  values: number[];
}

export function AreaChart({
  labels,
  series,
  unit = '',
  maxOverride,
  height = 190,
}: {
  labels: string[];
  series: SeriesConfig[];
  unit?: string;
  maxOverride?: number;
  height?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 640;
  const padX = 8;
  const padTop = 14;
  const padBottom = 18;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const count = Math.max(2, labels.length);
  const allVals = series.flatMap((s) => s.values);
  const rawMax = maxOverride ?? Math.max(10, ...allVals);
  const maxVal = rawMax <= 0 ? 10 : rawMax * 1.12;

  const getX = (i: number) =>
    padX + (count <= 1 ? 0 : (i / (count - 1)) * innerW);
  const getY = (val: number) =>
    padTop + innerH - Math.min(1, Math.max(0, val / maxVal)) * innerH;

  const buildPath = (vals: number[]) => {
    if (vals.length === 0) return { line: '', area: '' };
    const pts = vals.map((v, i) => [getX(i), getY(v)] as const);
    const line = pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L ${pts[pts.length - 1][0].toFixed(1)} ${(
      padTop + innerH
    ).toFixed(1)} L ${pts[0][0].toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;
    return { line, area };
  };

  return (
    <div className="relative w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const idx = Math.round(((relX - padX) / innerW) * (count - 1));
          setHoverIdx(Math.max(0, Math.min(count - 1, idx)));
        }}
      >
        <defs>
          {series.map((s, idx) => (
            <linearGradient
              key={s.label}
              id={`grad-${uid}-${idx}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={s.color} stopOpacity="0.34" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + innerH * (1 - frac);
          const gridVal = maxVal * frac;
          return (
            <g key={frac}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="rgba(148, 163, 184, 0.11)"
                strokeDasharray="3 4"
              />
              {frac > 0 && (
                <text
                  x={padX + 2}
                  y={y - 4}
                  fill="rgba(148, 163, 184, 0.55)"
                  fontSize="10"
                >
                  {gridVal >= 10 ? gridVal.toFixed(0) : gridVal.toFixed(1)}
                  {unit}
                </text>
              )}
            </g>
          );
        })}

        {/* Series areas and lines */}
        {series.map((s, idx) => {
          const { line, area } = buildPath(s.values);
          if (!line) return null;
          return (
            <g key={s.label}>
              <path d={area} fill={`url(#grad-${uid}-${idx})`} />
              <path
                d={line}
                fill="none"
                stroke={s.color}
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {/* Hover line & dots */}
        {hoverIdx !== null && labels[hoverIdx] !== undefined && (
          <g>
            <line
              x1={getX(hoverIdx)}
              x2={getX(hoverIdx)}
              y1={padTop}
              y2={padTop + innerH}
              stroke="rgba(226, 232, 240, 0.25)"
              strokeWidth="1"
            />
            {series.map((s) => {
              const val = s.values[hoverIdx];
              if (val === undefined) return null;
              return (
                <circle
                  key={s.label}
                  cx={getX(hoverIdx)}
                  cy={getY(val)}
                  r="4"
                  fill={s.color}
                  stroke="#090C12"
                  strokeWidth="2"
                />
              );
            })}
          </g>
        )}
      </svg>

      {/* Legend / Hover readout */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          {series.map((s) => {
            const val =
              hoverIdx !== null && s.values[hoverIdx] !== undefined
                ? s.values[hoverIdx]
                : s.values[s.values.length - 1];
            return (
              <div key={s.label} className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: s.color }}
                />
                <span>{s.label}:</span>
                <span className="tabular-nums font-semibold text-slate-200">
                  {val !== undefined ? `${val.toFixed(1)}${unit}` : '—'}
                </span>
              </div>
            );
          })}
        </div>
        <span className="tabular-nums text-[11px] text-slate-500">
          {hoverIdx !== null && labels[hoverIdx]
            ? new Date(labels[hoverIdx]).toLocaleTimeString('nl-NL', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : 'Live'}
        </span>
      </div>
    </div>
  );
}
