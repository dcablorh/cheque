import Link from 'next/link';
import { AlertTriangle, Database } from 'lucide-react';
import { loadAdminData } from '@/lib/admin/chain';
import { backendOverview } from '@/lib/admin/backend';
import { loadTreasury } from '@/lib/admin/treasury';
import { explorer } from '@/lib/admin/config';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { UsageChart } from '@/components/admin/UsageChart';
import { Card, Empty, ExtLink, Kpi, KindPill, PageHeader, Table, Td, WalletLink } from "@/components/admin/ui";
import { ago, formatUsdc, micro, minor, num } from '@/components/admin/format';
import { shortAddr } from '@/lib/admin/model';

export const dynamic = 'force-dynamic';

const RANGES = { '7d': 7, '30d': 30, all: 0 } as const;

export default async function AdminOverview({ searchParams }: { searchParams: { range?: string } }) {
  const [data, backend] = await Promise.all([loadAdminData(), backendOverview()]);
  const treasury = await loadTreasury(process.env.FEE_TREASURY_ADDRESS || (backend.ok ? backend.data.feeTreasury : null));
  const t = data.totals;
  const ex = explorer(data.network);
  const range = (searchParams.range && searchParams.range in RANGES ? searchParams.range : '30d') as keyof typeof RANGES;
  const days = RANGES[range];
  const points = days ? data.daily.slice(-days) : data.daily;
  const escrow = data.contracts.reduce((a, c) => a + (c.escrowBalance ?? 0n), 0n);
  const escrowKnown = data.contracts.every((c) => c.escrowBalance != null);
  const top = [...data.wallets]
    .filter((w) => w.sentVolume + w.receivedVolume > 0n)
    .sort((a, b) => Number(b.sentVolume + b.receivedVolume - (a.sentVolume + a.receivedVolume)))
    .slice(0, 6);
  const failing = data.sources.filter((s) => !s.ok);

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow="Sencheq admin" title="Platform overview">
        <AutoRefresh fetchedAt={data.fetchedAt} />
      </PageHeader>

      {failing.length > 0 && (
        <p className="mb-5 flex items-start gap-2 rounded-md bg-warning-100 px-4 py-3 text-sm text-[#7A5600]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Some data sources are degraded: {failing.map((f) => `${f.name} (${f.detail})`).join('; ')}. <Link className="underline" href="/admin/system">System status</Link>
          </span>
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi tone="dark" label="Total volume" value={formatUsdc(t.createdVolume)} unit="USDC" hint={`${num(t.created)} cheques · avg ${formatUsdc(t.avgCheque)} USDC`} />
        <Kpi label="Claimed" value={num(t.redeemed)} hint={`${formatUsdc(t.redeemedVolume)} USDC paid out`} />
        <Kpi label="Pending" value={num(t.active + t.locked)} hint={`${formatUsdc(t.outstandingVolume)} USDC still in escrow`} />
        <Kpi label="Expired · cancelled · refunded" value={`${t.expired} · ${t.cancelled} · ${t.refunded}`} hint={`${formatUsdc(t.cancelledVolume + t.refundedVolume)} USDC returned to senders`} />
        <Kpi
          tone="lime"
          label="Escrow balance (live)"
          value={escrowKnown ? formatUsdc(escrow) : '—'}
          unit="USDC"
          hint={escrowKnown ? (escrow === t.outstandingVolume ? 'Matches open cheques ✓' : `Open cheques: ${formatUsdc(t.outstandingVolume)} USDC`) : 'Ledger read failed'}
        />
        <Kpi label="Wallets" value={num(t.uniqueWallets)} hint={`${t.uniqueSenders} senders · ${t.uniqueRecipients} recipients`} />
        <Kpi
          label="Fees collected (treasury)"
          value={treasury && !treasury.error ? formatUsdc(treasury.total, 4) : '—'}
          unit="USDC"
          hint={
            !treasury
              ? 'Set FEE_TREASURY_ADDRESS to collect and track the platform fee'
              : treasury.error
                ? treasury.error
                : `${treasury.inflows.length} ${treasury.inflows.length === 1 ? 'payment' : 'payments'} received · ${formatUsdc(treasury.last7d, 4)} in the last 7 days · balance ${formatUsdc(treasury.balance, 4)}`
          }
        />
        <Kpi
          label="Fee paid per cheque (DB)"
          value={backend.ok ? backend.data.feesBooked.map((f) => `${minor(f.minor)} ${f.currency}`).join(' · ') || '0.00' : '—'}
          hint={
            backend.ok
              ? `${backend.data.feeBps / 100}% of face, only cheques whose fee payment is confirmed on-chain${
                  backend.data.feeUsdc && backend.data.feeUsdc.legacyUncollectedCheques > 0
                    ? ` · ${backend.data.feeUsdc.legacyUncollectedCheques} older cheques showed a fee that was never collected`
                    : ''
                }`
              : 'Needs ADMIN_API_URL + token'
          }
        />
      </div>

      {treasury && !treasury.error && (
        <Card
          className="mt-5"
          title="Platform fee treasury"
          action={<ExtLink href={ex.account(treasury.address)}>{shortAddr(treasury.address)}</ExtLink>}
        >
          <p className="mb-3 text-sm text-ink-soft">
            USDC received by the fee treasury: each payment is one sender paying the platform fee for one cheque (the memo is the cheque id hash).
            {treasury.truncated ? ' Showing the most recent payments.' : ''}
          </p>
          {treasury.inflows.length ? (
            <Table head={['When', 'From', 'Fee (USDC)', 'Transaction']}>
              {treasury.inflows.slice(0, 8).map((i) => (
                <tr key={i.txHash}>
                  <Td>{ago(i.at)}</Td>
                  <Td><WalletLink address={i.from} labels={data.labels} /></Td>
                  <Td className="font-bold tabular-nums">{formatUsdc(i.amount, 4)}</Td>
                  <Td><ExtLink href={ex.tx(i.txHash)}>{i.txHash.slice(0, 10)}…</ExtLink></Td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>No fee payments received yet.</Empty>
          )}
        </Card>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <Card
          title="Usage over time"
          action={
            <div className="flex gap-1">
              {Object.keys(RANGES).map((r) => (
                <Link
                  key={r}
                  href={`/admin?range=${r}`}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${r === range ? 'bg-green-900 text-cream-100' : 'text-ink-soft hover:bg-green-900/5'}`}
                >
                  {r === 'all' ? 'All' : r}
                </Link>
              ))}
            </div>
          }
        >
          <UsageChart points={points} />
        </Card>
        <Card title="Top wallets by volume" action={<Link href="/admin/wallets" className="text-sm font-bold text-brand-700 hover:underline">All wallets</Link>}>
          {top.length ? (
            <ul className="divide-y divide-green-900/5">
              {top.map((w) => (
                <li key={w.address} className="flex items-center justify-between gap-3 py-2.5">
                  <WalletLink address={w.address} labels={data.labels} />
                  <div className="text-right">
                    <p className="text-sm font-bold">{formatUsdc(w.sentVolume + w.receivedVolume)} USDC</p>
                    <p className="text-xs text-ink-mute">
                      {w.sentCount} sent · {w.receivedCount} received · {ago(w.lastSeen)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No wallet activity yet.</Empty>
          )}
        </Card>
      </div>

      <Card className="mt-5" title="Latest transactions" action={<Link href="/admin/transactions" className="text-sm font-bold text-brand-700 hover:underline">All transactions</Link>}>
        {data.events.length ? (
          <Table head={['When', 'Event', 'Cheque', 'Amount', 'Wallet', 'Transaction']}>
            {data.events.slice(0, 10).map((e) => (
              <tr key={e.id}>
                <Td className="text-ink-soft">{ago(e.ts)}</Td>
                <Td><KindPill kind={e.kind} /></Td>
                <Td className="font-mono text-[13px]">{e.chequeId ? shortAddr(e.chequeId, 6) : '—'}</Td>
                <Td className="font-bold">{e.amount ? `${formatUsdc(BigInt(e.amount))} USDC` : '—'}</Td>
                <Td><WalletLink address={e.kind === 'created' ? e.funder : e.to ?? e.initiator} labels={data.labels} /></Td>
                <Td>{e.txHash ? <ExtLink href={ex.tx(e.txHash)}>{shortAddr(e.txHash, 6)}</ExtLink> : <ExtLink href={ex.op(e.toid)}>op {e.toid.slice(-6)}</ExtLink>}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No contract events yet.</Empty>
        )}
      </Card>

      <Card className="mt-5" title="Off-chain (Sencheq API database)">
        {backend.ok ? (
          <OffChain data={backend.data} />
        ) : (
          <p className="flex items-start gap-2 text-sm text-ink-mute">
            <Database className="mt-0.5 h-4 w-4 shrink-0" /> {backend.reason} On-chain numbers above are complete without it.
          </p>
        )}
      </Card>
    </div>
  );
}

function OffChain({ data }: { data: import('@/lib/admin/backend').BackendOverview }) {
  const cctp = data.payouts.filter((p) => p.chain !== 'stellar');
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div>
        <p className="eyebrow mb-2 text-ink-mute">Cheques by app state</p>
        <ul className="space-y-1.5 text-sm">
          {data.states.map((s) => (
            <li key={s.state} className="flex justify-between gap-3">
              <span className="font-medium">{s.state.replace(/_/g, ' ').toLowerCase()}</span>
              <span className="font-bold">{s.count}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-mute">
          {data.users.total} sender accounts ({data.users.last7d} new in 7 days), {data.users.senders} have written a cheque.
          Funding: {data.fundingModes.map((f) => `${f.count} ${f.mode}`).join(', ') || 'none'}.
        </p>
      </div>
      <div>
        <p className="eyebrow mb-2 text-ink-mute">Corridors</p>
        <ul className="space-y-1.5 text-sm">
          {data.corridors.map((c) => (
            <li key={c.corridor + c.currency} className="flex justify-between gap-3">
              <span className="font-medium">{c.corridor} · {c.count} cheques</span>
              <span className="text-right">
                <b>{minor(c.face_minor)} {c.currency}</b>
                <span className="block text-xs text-ink-mute">fee booked {minor(c.fee_minor)} {c.currency}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="eyebrow mb-2 text-ink-mute">Payouts by chain</p>
        <ul className="space-y-1.5 text-sm">
          {data.payouts.map((p) => (
            <li key={p.chain + p.status} className="flex justify-between gap-3">
              <span className="font-medium capitalize">{p.chain} · {p.status.toLowerCase()}</span>
              <span className="font-bold">{p.count}</span>
            </li>
          ))}
        </ul>
        {cctp.length > 0 && (
          <p className="mt-3 text-xs text-ink-mute">
            Circle CCTP forwarding fees quoted on cross-chain claims: {micro(cctp.reduce((a, p) => a + BigInt(p.fee_micro), 0n))} USDC (paid to Circle, deducted from the recipient).
          </p>
        )}
      </div>
    </div>
  );
}
