import { useId, useState } from 'react';

export interface UniFiSeries {
  label: string;
  color: string;
  values: number[];
}

/**
 * Generates smooth cubic-bezier SVG path segments (Catmull-Rom -> Bezier)
 * so throughput lines look fluid instead of jagged triangles.
 */
function buildSmoothPath(points: readonly (readonly [number, number])[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)} L ${points[1][0].toFixed(1)} ${points[1][1].toFixed(1)}`;
  }

  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

export function UniFiChart({
  labels,
  series,
  barValues,
  barLabel = 'Clients',
  unit = ' Mbps',
  maxOverride,
  height = 240,
}: {
  labels: string[];
  series: UniFiSeries[];
  barValues?: number[];
  barLabel?: string;
  unit?: string;
  maxOverride?: number;
  height?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 920;
  const padLeft = 36;
  const padRight = 46;
  const padTop = 16;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const count = Math.max(2, labels.length);
  const allVals = series.flatMap((s) => s.values);
  const rawMax = maxOverride ?? Math.max(5, ...allVals);
  const maxVal = rawMax <= 0 ? 5 : rawMax * 1.15;

  const maxBar = barValues && barValues.length ? Math.max(5, ...barValues) * 1.25 : 50;

  const getX = (i: number) => padLeft + (count <= 1 ? 0 : (i / (count - 1)) * innerW);
  const getY = (val: number) =>
    padTop + innerH - Math.min(1, Math.max(0, val / maxVal)) * innerH;
  const getBarY = (val: number) =>
    padTop + innerH - Math.min(1, Math.max(0, val / maxBar)) * innerH;

  // Pick ~5 evenly spaced time tick labels
  const tickIndices =
    labels.length >= 2
      ? Array.from(new Set([0, Math.floor((labels.length - 1) * 0.25), Math.floor((labels.length - 1) * 0.5), Math.floor((labels.length - 1) * 0.75), labels.length - 1]))
      : [];

  const barWidth = Math.max(4, innerW / Math.max(12, count) - 1.5);

  return (
    <div className="relative w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const idx = Math.round(((relX - padLeft) / innerW) * (count - 1));
          setHoverIdx(Math.max(0, Math.min(count - 1, idx)));
        }}
      >
        <defs>
          {/* Subtle UniFi pixel-matrix background pattern */}
          <pattern id={`grid-${uid}`} width="10" height="10" patternUnits="userSpaceOnUse">
            <path
              d="M 10 0 L 0 0 0 10"
              fill="none"
              stroke="rgba(148, 163, 184, 0.055)"
              strokeWidth="0.7"
            />
          </pattern>

          {series.map((s, idx) => (
            <linearGradient key={s.label} id={`ugrad-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.32" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {/* Chart background matrix */}
        <rect
          x={padLeft}
          y={padTop}
          width={innerW}
          height={innerH}
          fill={`url(#grid-${uid})`}
          rx="4"
        />

        {/* Horizontal grid lines + Left (Bars) & Right (Throughput) Axis labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + innerH * (1 - frac);
          const rightVal = maxVal * frac;
          const leftVal = maxBar * frac;
          return (
            <g key={frac}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="rgba(148, 163, 184, 0.12)"
                strokeWidth="0.8"
              />
              {barValues && barValues.length > 0 && (
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="rgba(148, 163, 184, 0.55)"
                  fontSize="10"
                >
                  {leftVal.toFixed(0)}
                </text>
              )}
              <text
                x={width - padRight + 6}
                y={y + 3}
                textAnchor="start"
                fill="rgba(148, 163, 184, 0.55)"
                fontSize="10"
              >
                {rightVal >= 10 ? rightVal.toFixed(0) : rightVal.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Background Stepped Client Bars (UniFi style) */}
        {barValues &&
          barValues.map((val, i) => {
            const x = getX(i) - barWidth / 2;
            const y = getBarY(val);
            const h = Math.max(0, padTop + innerH - y);
            return (
              <rect
                key={`b-${i}`}
                x={Math.max(padLeft, x)}
                y={y}
                width={Math.min(barWidth, padLeft + innerW - Math.max(padLeft, x))}
                height={h}
                fill={hoverIdx === i ? 'rgba(148, 163, 184, 0.24)' : 'rgba(148, 163, 184, 0.13)'}
                rx="1"
              />
            );
          })}

        {/* Smooth Series Areas & Lines */}
        {series.map((s, idx) => {
          if (s.values.length === 0) return null;
          const pts = s.values.map((v, i) => [getX(i), getY(v)] as const);
          const line = buildSmoothPath(pts);
          const area = `${line} L ${pts[pts.length - 1][0].toFixed(1)} ${(padTop + innerH).toFixed(
            1
          )} L ${pts[0][0].toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;
          return (
            <g key={s.label}>
              <path d={area} fill={`url(#ugrad-${uid}-${idx})`} />
              <path
                d={line}
                fill="none"
                stroke={s.color}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {/* X-axis Time Labels */}
        {tickIndices.map((idx, pos) => {
          const isLast = pos === tickIndices.length - 1;
          const label = isLast
            ? 'Nu'
            : new Date(labels[idx]).toLocaleTimeString('nl-NL', {
                hour: '2-digit',
                minute: '2-digit',
              });
          return (
            <text
              key={idx}
              x={getX(idx)}
              y={height - 6}
              textAnchor={idx === 0 ? 'start' : isLast ? 'end' : 'middle'}
              fill="rgba(148, 163, 184, 0.6)"
              fontSize="10"
            >
              {label}
            </text>
          );
        })}

        {/* Hover Crosshair & Dots */}
        {hoverIdx !== null && labels[hoverIdx] !== undefined && (
          <g>
            <line
              x1={getX(hoverIdx)}
              x2={getX(hoverIdx)}
              y1={padTop}
              y2={padTop + innerH}
              stroke="rgba(226, 232, 240, 0.35)"
              strokeDasharray="3 3"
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
                  r="4.5"
                  fill={s.color}
                  stroke="#090C12"
                  strokeWidth="2"
                />
              );
            })}
          </g>
        )}
      </svg>

      {/* Floating Hover Tooltip */}
      {hoverIdx !== null && labels[hoverIdx] !== undefined && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-xl border border-slate-700/90 bg-[#0D131F]/95 px-3 py-2 text-xs shadow-2xl backdrop-blur-md"
          style={{
            left: hoverIdx > count * 0.65 ? undefined : '14%',
            right: hoverIdx > count * 0.65 ? '14%' : undefined,
          }}
        >
          <div className="mb-1 tabular-nums text-[11px] font-semibold text-slate-300">
            {new Date(labels[hoverIdx]).toLocaleTimeString('nl-NL')}
          </div>
          {series.map((s) => (
            <div key={s.label} className="flex items-center justify-between gap-4 tabular-nums">
              <span className="flex items-center gap-1.5 text-slate-400">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
              <span className="font-semibold text-white">
                {(s.values[hoverIdx] ?? 0).toFixed(1)}
                {unit}
              </span>
            </div>
          ))}
          {barValues && barValues[hoverIdx] !== undefined && (
            <div className="mt-1 flex items-center justify-between gap-4 border-t border-slate-800 pt-1 tabular-nums">
              <span className="text-slate-400">{barLabel}</span>
              <span className="font-semibold text-slate-200">{barValues[hoverIdx]}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
