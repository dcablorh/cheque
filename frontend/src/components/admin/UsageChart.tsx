import type { DayPoint } from '@/lib/admin/model';
import { fmtDay, formatUsdc } from './format';

/**
 * Daily activity: bars = cheques created, line = cheques claimed, dots = USDC volume label on hover.
 * Pure SVG so it renders on the server with no chart dependency.
 */
export function UsageChart({ points }: { points: DayPoint[] }) {
  if (!points.length) return <p className="text-sm text-ink-mute">No activity yet.</p>;
  const W = 760;
  const H = 240;
  const pad = { l: 34, r: 12, t: 12, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = Math.max(1, ...points.map((p) => Math.max(p.created, p.redeemed, p.activeWallets)));
  const step = iw / points.length;
  const bw = Math.max(3, Math.min(22, step * 0.55));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const x = (i: number) => pad.l + step * i + step / 2;
  const ticks = Array.from(new Set([0, Math.ceil(max / 2), max]));
  const line = (key: 'redeemed' | 'activeWallets') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Daily cheques created and claimed">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#122315" strokeOpacity=".08" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#4A5A4D">
              {t}
            </text>
          </g>
        ))}
        {points.map((p, i) => (
          <g key={p.day}>
            <rect
              x={x(i) - bw / 2}
              y={y(p.created)}
              width={bw}
              height={Math.max(0, pad.t + ih - y(p.created))}
              rx={Math.min(4, bw / 2)}
              fill="#4ED44A"
            >
              <title>{`${fmtDay(p.day)}: ${p.created} created (${formatUsdc(p.volume)} USDC), ${p.redeemed} claimed, ${p.cancelled + p.refunded} cancelled/refunded, ${p.activeWallets} active wallets`}</title>
            </rect>
            {i % labelEvery === 0 && (
              <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#4A5A4D">
                {fmtDay(p.day)}
              </text>
            )}
          </g>
        ))}
        <path d={line('activeWallets')} fill="none" stroke="#E85DC8" strokeWidth="2" strokeDasharray="4 4" />
        <path d={line('redeemed')} fill="none" stroke="#122315" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((p, i) =>
          p.redeemed ? <circle key={p.day} cx={x(i)} cy={y(p.redeemed)} r="3.5" fill="#122315" /> : null,
        )}
      </svg>
      <div className="mt-3 flex flex-wrap gap-4 text-xs font-bold text-ink-soft">
        <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded-sm bg-lime-500" /> Cheques created</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 bg-green-900" /> Cheques claimed</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 border-t-2 border-dashed border-pink-500" /> Active wallets</span>
      </div>
    </div>
  );
}
