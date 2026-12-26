import { FlowMark, type MarkName } from '@/components/art/FlowMark';
import { Children, cloneElement, isValidElement } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { ChequeStatus } from '@/lib/admin/model';
import { shortAddr } from '@/lib/admin/model';
import { fmtTime } from './format';

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="console-heading mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow text-ink-mute">{eyebrow}</p>
        <h1 className="display mt-1 text-[40px] text-green-900 sm:text-[52px]">{title}</h1>
      </div>
      {children}
    </div>
  );
}

export function Kpi({
  label,
  value,
  unit,
  hint,
  rows,
  tone = 'light',
}: {
  label: string;
  value?: React.ReactNode;
  /** Several related counts, one labelled line each, in place of a single value. */
  rows?: [string, React.ReactNode][];
  unit?: string;
  hint?: React.ReactNode;
  tone?: 'light' | 'dark' | 'lime';
}) {
  const cls =
    tone === 'dark'
      ? 'bg-green-900 text-cream-100 border-transparent'
      : tone === 'lime'
        ? 'bg-lime-500 text-green-900 border-transparent'
        : 'bg-white text-green-900 border-green-900/10';
  return (
    <div className={`min-w-0 rounded-lg border p-4 sm:p-5 ${cls}`}>
      <p className={`text-[12px] font-bold uppercase tracking-[.12em] ${tone === 'dark' ? 'text-cream-100/60' : 'text-ink-mute'}`}>{label}</p>
      {rows ? (
        <dl className="mt-2 space-y-1">
          {rows.map(([name, count]) => (
            <div key={name} className="flex items-baseline justify-between gap-3">
              <dt className="text-sm font-bold text-ink-soft">{name}</dt>
              <dd className="wide text-lg leading-tight">{count}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5">
          <span className="wide text-[26px] leading-none sm:text-[30px]">{value}</span>
          {unit && <span className={`text-sm font-bold ${tone === 'dark' ? 'text-lime-400' : 'text-ink-soft'}`}>{unit}</span>}
        </p>
      )}
      {hint && <p className={`mt-2 text-[13px] ${tone === 'dark' ? 'text-cream-100/70' : 'text-ink-mute'}`}>{hint}</p>}
    </div>
  );
}

export function Card({ title, action, children, className = '' }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card p-5 sm:p-6 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-[15px] font-bold uppercase tracking-[.08em] text-green-900">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  ACTIVE: { label: 'Pending claim', cls: 'bg-warning-100 text-[#7A5600]' },
  LOCKED: { label: 'Claiming', cls: 'bg-cream-200 text-green-900' },
  REDEEMED: { label: 'Claimed', cls: 'bg-lime-100 text-green-800' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-green-900/5 text-ink-soft' },
  REFUNDED: { label: 'Refunded', cls: 'bg-green-900/5 text-ink-soft' },
  EXPIRED: { label: 'Expired', cls: 'bg-danger-100 text-[#9C1D12]' },
};

export function ChequeStatusPill({ status }: { status: ChequeStatus | string }) {
  const s = STATUS[status] ?? { label: status, cls: 'bg-green-900/5 text-ink-soft' };
  return <span className={`inline-flex h-[24px] items-center whitespace-nowrap rounded-full px-2.5 text-xs font-bold ${s.cls}`}>{s.label}</span>;
}

const KIND: Record<string, { label: string; cls: string }> = {
  created: { label: 'Cheque created', cls: 'bg-pink-100 text-[#8A1F6E]' },
  locked: { label: 'Claim locked', cls: 'bg-cream-200 text-green-900' },
  unlocked: { label: 'Lock released', cls: 'bg-cream-200 text-green-900' },
  vetoed: { label: 'Claim vetoed', cls: 'bg-danger-100 text-[#9C1D12]' },
  redeemed: { label: 'Claimed', cls: 'bg-lime-100 text-green-800' },
  cancelled: { label: 'Cancelled', cls: 'bg-green-900/5 text-ink-soft' },
  refunded: { label: 'Refunded', cls: 'bg-warning-100 text-[#7A5600]' },
  gv_new: { label: 'Giveaway funded', cls: 'bg-pink-100 text-[#8A1F6E]' },
  gv_claim: { label: 'Giveaway claim', cls: 'bg-lime-100 text-green-800' },
  gv_close: { label: 'Giveaway closed', cls: 'bg-green-900/5 text-ink-soft' },
  fee: { label: 'Fee change', cls: 'bg-green-900 text-lime-400' },
  config: { label: 'Config change', cls: 'bg-green-900 text-lime-400' },
  paused: { label: 'Paused', cls: 'bg-danger-100 text-[#9C1D12]' },
  unpaused: { label: 'Unpaused', cls: 'bg-lime-100 text-green-800' },
};

const eventMarks: Record<string, MarkName> = {
  created: 'issued', locked: 'locked', unlocked: 'unlocked', vetoed: 'veto', redeemed: 'redeemed',
  cancelled: 'cancelled', refunded: 'refunded', gv_new: 'gift', gv_claim: 'claimed', gv_close: 'closed',
  fee: 'fee', config: 'config', paused: 'paused', unpaused: 'resumed',
};

export function KindPill({ kind }: { kind: string }) {
  const s = KIND[kind] ?? { label: kind, cls: 'bg-green-900 text-lime-400' };
  return <span className={`inline-flex h-[24px] items-center whitespace-nowrap rounded-full px-2.5 text-xs font-bold ${s.cls}`}><FlowMark name={eventMarks[kind] ?? 'transfer'} />{s.label}</span>;
}

export const KIND_LABELS = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [k, v.label]));

export function WalletLink({ address, labels }: { address?: string; labels?: Record<string, string> }) {
  if (!address) return <span className="text-ink-mute">—</span>;
  const label = labels?.[address];
  return (
    <Link href={`/admin/wallets/${address}`} className="group inline-flex flex-col leading-tight hover:text-brand-700" title={address}>
      <span className="font-mono text-[13px] font-medium underline-offset-2 group-hover:underline">{shortAddr(address, 5)}</span>
      {label && <span className="text-[11px] font-bold text-pink-500">{label}</span>}
    </Link>
  );
}

export function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono text-[13px] text-brand-700 underline-offset-2 hover:underline">
      {children}
      <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md bg-cream-100 px-4 py-6 text-center text-sm text-ink-mute">{children}</p>;
}

/** Rows stack into labelled lines when the card is too narrow for columns (see .admin-table in globals.css). */
export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  const rows = Children.map(children, (row) => {
    if (!isValidElement<{ children?: React.ReactNode }>(row)) return row;
    const cells = Children.map(row.props.children, (cell, i) => (isValidElement<{ label?: string }>(cell) ? cloneElement(cell, { label: head[i] }) : cell));
    return cloneElement(row, undefined, cells);
  });
  return (
    <div className="admin-table-wrap -mx-5 overflow-x-auto sm:-mx-6">
      <table className="admin-table w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-green-900/10 text-[11px] font-bold uppercase tracking-[.1em] text-ink-mute">
            {head.map((h) => (
              <th key={h} className="whitespace-nowrap px-2.5 py-2.5 first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-green-900/5">{rows}</tbody>
      </table>
    </div>
  );
}

export function Td({ children, className = '', label }: { children?: React.ReactNode; className?: string; label?: string }) {
  return (
    <td data-label={label} className={`whitespace-nowrap px-2.5 py-3 align-middle first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6 ${className}`}>
      <div>{children}</div>
    </td>
  );
}

/** Date over time, so date columns stay narrow and line up. */
export function When({ ts }: { ts: number | null | undefined }) {
  const [date, time] = fmtTime(ts).split(', ');
  return (
    <span className="inline-block leading-tight">
      <span className="block">{date}</span>
      {time && <span className="block text-xs text-ink-mute">{time}</span>}
    </span>
  );
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string; count?: number }[]; active: string }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-bold transition ${
            t.key === active ? 'border-green-900 bg-green-900 text-cream-100' : 'border-green-900/15 bg-white text-green-900 hover:border-green-900/40'
          }`}
        >
          {t.label}
          {t.count != null && <span className={`text-xs ${t.key === active ? 'text-lime-400' : 'text-ink-mute'}`}>{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}
