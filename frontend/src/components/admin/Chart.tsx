'use client';

import { useEffect, useRef, useState } from 'react';

export interface Series {
  name: string;
  color: string;
  values: number[];
}

const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Round axis step: 1, 2, 5 × 10ⁿ, whole numbers only for counts. */
function niceStep(max: number, whole: boolean): number {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const step = ([1, 2, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
  return whole ? Math.max(1, Math.ceil(step)) : step;
}

/**
 * Bar, line or area chart on one shared y-axis, with a hover/touch tooltip and a table view.
 * Drawn at its real pixel width so labels stay readable on phones.
 */
export function Chart({
  type,
  labels,
  series,
  unit = '',
  height = 220,
  summary,
}: {
  type: 'bar' | 'line' | 'area';
  labels: string[];
  series: Series[];
  unit?: string;
  height?: number;
  summary: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const all = series.flatMap((s) => s.values);
  if (!labels.length || !all.some((v) => v > 0)) {
    return <p className="flex items-center justify-center rounded-md bg-cream-100 px-4 text-sm text-ink-mute" style={{ height }}>No activity in this period.</p>;
  }

  const whole = all.every(Number.isInteger);
  const step = niceStep(Math.max(...all), whole);
  const top = Math.ceil(Math.max(...all) / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const pad = { l: 34, r: 8, t: 10, b: 26 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const slot = iw / labels.length;
  const x = (i: number) => pad.l + slot * i + slot / 2;
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const base = pad.t + ih;
  // Short category axes (histograms) keep every label; long date axes are thinned.
  const every = labels.length <= 7 ? 1 : Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(iw / 62))));
  const barW = Math.max(2, Math.min(24, (slot * 0.7 - (series.length - 1) * 2) / series.length));
  const bar = (cx: number, v: number) => {
    const h = base - y(v);
    const r = Math.min(4, barW / 2, h);
    return `M${cx},${base}v${r - h}q0,${-r} ${r},${-r}h${barW - 2 * r}q${r},0 ${r},${r}v${h - r}z`;
  };
  const path = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');

  return (
    <div>
      {series.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-4 text-xs font-bold text-ink-soft">
          {series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} /> {s.name}
            </span>
          ))}
        </div>
      )}
      <div ref={box} className="relative">
        <svg
          width={width}
          height={height}
          className="block max-w-full touch-pan-y"
          role="img"
          aria-label={summary}
          onPointerMove={(e) => {
            const px = e.clientX - e.currentTarget.getBoundingClientRect().left - pad.l;
            setHover(Math.max(0, Math.min(labels.length - 1, Math.floor(px / slot))));
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="#122315" strokeOpacity={t ? 0.07 : 0.22} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#4A5A4D">
                {fmt(t)}
              </text>
            </g>
          ))}
          {hover != null && <rect x={pad.l + slot * hover} y={pad.t} width={slot} height={ih} fill="#122315" fillOpacity=".05" />}
          {type === 'bar'
            ? series.map((s, si) =>
                s.values.map((v, i) =>
                  v > 0 ? <path key={`${s.name}-${i}`} d={bar(x(i) - (series.length * barW + (series.length - 1) * 2) / 2 + si * (barW + 2), v)} fill={s.color} /> : null,
                ),
              )
            : series.map((s) => (
                <g key={s.name}>
                  {type === 'area' && <path d={`${path(s.values)}L${x(labels.length - 1)},${base}L${x(0)},${base}Z`} fill={s.color} fillOpacity=".12" />}
                  <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                  {hover != null && <circle cx={x(hover)} cy={y(s.values[hover])} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />}
                </g>
              ))}
          {labels.map((l, i) =>
            (labels.length - 1 - i) % every === 0 ? (
              <text key={l} x={Math.min(x(i), width - 22)} y={height - 8} textAnchor="middle" fontSize="11" fill="#4A5A4D">
                {l}
              </text>
            ) : null,
          )}
        </svg>
        {hover != null && (
          <div
            className="pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-sm bg-green-900 px-3 py-2 text-xs text-cream-100 shadow-toast"
            style={x(hover) > width / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }}
          >
            <p className="mb-0.5 font-bold">{labels[hover]}</p>
            {series.map((s) => (
              <p key={s.name} className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.name}: <b>{fmt(s.values[hover])}</b> {unit}
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="mt-2 text-xs text-ink-mute">
        <summary className="cursor-pointer font-bold">View as table</summary>
        <div className="mt-2 max-h-48 overflow-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="py-1 pr-3" />
                {series.map((s) => (
                  <th key={s.name} className="py-1 pr-3 text-right">{s.name}{unit ? ` (${unit})` : ''}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((l, i) => (
                <tr key={l} className="border-t border-green-900/5">
                  <td className="py-1 pr-3">{l}</td>
                  {series.map((s) => (
                    <td key={s.name} className="py-1 pr-3 text-right tabular-nums">{fmt(s.values[i])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
