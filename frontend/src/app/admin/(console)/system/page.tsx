import { CheckCircle2, XCircle } from 'lucide-react';
import { requireAdmin } from '@/lib/admin/guard';
import { loadAdminData } from '@/lib/admin/chain';
import { adminConfig, explorer } from '@/lib/admin/config';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { Card, ExtLink, PageHeader, WalletLink } from '@/components/admin/ui';
import { formatUsdc } from '@/components/admin/format';

export const dynamic = 'force-dynamic';

export default async function SystemPage() {
  await requireAdmin('view_system');
  const data = await loadAdminData();
  const cfg = adminConfig();
  const ex = explorer(data.network);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow="Health and configuration" title="System">
        <AutoRefresh fetchedAt={data.fetchedAt} />
      </PageHeader>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Data sources">
          <ul className="space-y-3">
            {data.sources.map((s, i) => (
              <li key={i} className="flex items-start gap-3 text-sm">
                {s.ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-lime-500" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />}
                <span>
                  <b>{s.name}</b>
                  <span className="block text-ink-mute">{s.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-ink-mute">
            RPC {cfg.rpcUrl} · Horizon {cfg.horizonUrl} · Index {cfg.indexerUrl ?? 'off'} · API {cfg.backendUrl ? cfg.backendUrl : 'not set'}
          </p>
        </Card>
        {data.contracts.map((c) => (
          <Card key={c.contract} title="Escrow contract" action={<ExtLink href={ex.contract(c.contract)}>explorer</ExtLink>}>
            <p className="mb-4 break-all font-mono text-[13px]">{c.contract}</p>
            {c.error ? (
              <p className="text-sm text-[#9C1D12]">{c.error}</p>
            ) : (
              <dl className="grid grid-cols-[110px_minmax(0,1fr)] sm:grid-cols-[150px_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
                <dt className="text-ink-mute">Status</dt>
                <dd className="font-bold">{c.config?.paused ? <span className="text-[#9C1D12]">Paused</span> : <span className="text-brand-700">Live</span>}</dd>
                <dt className="text-ink-mute">USDC in escrow</dt>
                <dd className="font-bold">{c.escrowBalance != null ? `${formatUsdc(c.escrowBalance)} USDC` : '—'}</dd>
                <dt className="text-ink-mute">Limits</dt>
                <dd>{c.config ? `${formatUsdc(c.config.minAmount, c.config.minAmount < 100_000n ? 7 : 2).replace(/(\.\d*?[1-9])0+$/, "$1")} – ${formatUsdc(c.config.maxAmount)} USDC` : "—"}</dd>
                <dt className="text-ink-mute">Delay rule</dt>
                <dd>{c.config ? `≥ ${formatUsdc(c.config.delayThreshold)} USDC waits ${c.config.delaySecs}s (guardian veto window)` : '—'}</dd>
                <dt className="text-ink-mute">Max claim lock</dt>
                <dd>{c.config ? `${c.config.maxLockSecs}s` : '—'}</dd>
                <dt className="text-ink-mute">Admin</dt>
                <dd><WalletLink address={c.admin} labels={data.labels} /></dd>
                <dt className="text-ink-mute">Claim authority</dt>
                <dd><WalletLink address={c.authority} labels={data.labels} /></dd>
                <dt className="text-ink-mute">Guardian</dt>
                <dd><WalletLink address={c.guardian} labels={data.labels} /></dd>
                <dt className="text-ink-mute">Token</dt>
                <dd className="break-all font-mono text-[12px]">{c.token}</dd>
                <dt className="text-ink-mute">Platform fee</dt>
                <dd>
                  {c.fee && c.fee.bps > 0 ? (
                    <>
                      {c.fee.bps / 100}% on top of each cheque{c.fee.maxFee > 0n ? `, at most ${formatUsdc(c.fee.maxFee)} USDC` : ''}, paid in the same transaction to
                      <span className="block break-all font-mono text-[12px]">{c.fee.treasury}</span>
                    </>
                  ) : (
                    'None: this contract escrows the cheque amount only.'
                  )}
                </dd>
              </dl>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
