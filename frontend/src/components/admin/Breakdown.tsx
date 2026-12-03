import type { Analytics } from '@/lib/admin/analytics';

// Status colours: reserved for outcomes, and always paired with a text label and count.
const PARTS: { key: keyof Analytics['outcomes']; label: string; color: string }[] = [
  { key: 'claimed', label: 'Claimed', color: '#1F8A3B' },
  { key: 'pending', label: 'Pending', color: '#E0A100' },
  { key: 'expired', label: 'Expired', color: '#C2281C' },
  { key: 'cancelled', label: 'Cancelled', color: '#8A978C' },
  { key: 'refunded', label: 'Refunded', color: '#4A5A4D' },
];

/** One stacked bar showing what happened to cheques, with every count listed under it. */
export function OutcomeBar({ outcomes }: { outcomes: Analytics['outcomes'] }) {
  const total = Object.values(outcomes).reduce((a, b) => a + b, 0);
  return (
    <div>
      <div className="flex h-5 gap-0.5 overflow-hidden rounded-full bg-cream-200" role="img" aria-label="Share of cheques by outcome">
        {PARTS.filter((p) => outcomes[p.key]).map((p) => (
          <span key={p.key} style={{ flexGrow: outcomes[p.key], background: p.color }} title={`${p.label}: ${outcomes[p.key]}`} />
        ))}
      </div>
      <ul className="mt-4 space-y-2 text-sm">
        {PARTS.map((p) => (
          <li key={p.key} className="grid grid-cols-[1fr_3rem_3.5rem] items-center gap-2">
            <span className="inline-flex items-center gap-2 font-medium">
              <i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} /> {p.label}
            </span>
            <b className="text-right tabular-nums">{outcomes[p.key]}</b>
            <span className="text-right text-xs tabular-nums text-ink-mute">{total ? Math.round((outcomes[p.key] / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Headline figure above a chart. */
export function Figure({ value, unit, caption }: { value: string; unit?: string; caption: string }) {
  return (
    <p className="mb-3 flex flex-wrap items-baseline gap-x-2">
      <span className="wide text-2xl leading-none">{value}</span>
      {unit && <span className="text-sm font-bold text-ink-soft">{unit}</span>}
      <span className="text-[13px] text-ink-mute">{caption}</span>
    </p>
  );
}
