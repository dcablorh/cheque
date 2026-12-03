import Link from 'next/link';
import { AlertTriangle, Database } from 'lucide-react';
import { loadAdminData } from '@/lib/admin/chain';
import { backendOverview } from '@/lib/admin/backend';
import { loadTreasury } from '@/lib/admin/treasury';
import { explorer } from '@/lib/admin/config';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { Chart } from '@/components/admin/Chart';
import { SERIES } from '@/components/admin/colors';
import { Figure, OutcomeBar } from '@/components/admin/Breakdown';
import { analyze } from '@/lib/admin/analytics';
import { Card, Empty, ExtLink, Kpi, KindPill, PageHeader, Table, Td, WalletLink } from "@/components/admin/ui";
import { ago, duration, fmtDay, formatUsdc, micro, minor, num } from '@/components/admin/format';
import { shortAddr } from '@/lib/admin/model';

export const dynamic = 'force-dynamic';

const RANGES = { '7d': 7, '30d': 30, all: 0 } as const;

export default async function AdminOverview({ searchParams }: { searchParams: { range?: string } }) {
  const [data, backend] = await Promise.all([loadAdminData(), backendOverview()]);
  const treasury = await loadTreasury(data.contracts.find((c) => c.fee)?.fee?.treasury ?? process.env.FEE_TREASURY_ADDRESS ?? (backend.ok ? backend.data.feeTreasury : null));
  const t = data.totals;
  const ex = explorer(data.network);
  const range = (searchParams.range && searchParams.range in RANGES ? searchParams.range : '30d') as keyof typeof RANGES;
  const a = analyze(data.cheques, data.daily, RANGES[range]);
  const dayLabels = a.days.map(fmtDay);
  const amount = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const period = range === 'all' ? 'all time' : `last ${RANGES[range]} days`;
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

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi tone="dark" label="Total volume" value={formatUsdc(t.createdVolume)} unit="USDC" hint={`${num(t.created)} cheques · avg ${formatUsdc(t.avgCheque)} USDC`} />
        <Kpi label="Claimed" value={num(t.redeemed)} hint={`${formatUsdc(t.redeemedVolume)} USDC paid out`} />
        <Kpi label="Pending" value={num(t.active + t.locked)} hint={`${formatUsdc(t.outstandingVolume)} USDC still in escrow`} />
        <Kpi label="Not claimed" rows={[['Expired', t.expired], ['Cancelled', t.cancelled], ['Refunded', t.refunded]]} hint={`${formatUsdc(t.cancelledVolume + t.refundedVolume)} USDC returned to senders`} />
        <Kpi
          tone="lime"
          label="Escrow balance (live)"
          value={escrowKnown ? formatUsdc(escrow) : '—'}
          unit="USDC"
          hint={
            !escrowKnown
              ? 'Ledger read failed'
              : escrow === t.outstandingVolume + t.giveawayHeld
                ? `Matches open cheques${t.giveawayHeld > 0n ? ' and giveaways' : ''} ✓`
                : `Open cheques: ${formatUsdc(t.outstandingVolume)} USDC · giveaways: ${formatUsdc(t.giveawayHeld)} USDC`
          }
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
            USDC received by the fee treasury: each payment is one sender paying the platform fee for one cheque, in the same transaction that created it.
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

      <div className="mb-4 mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="display text-[28px] text-green-900">Analytics</h2>
        <nav className="flex gap-1 rounded-full border border-green-900/10 bg-white p-1" aria-label="Chart period">
          {Object.keys(RANGES).map((r) => (
            <Link
              key={r}
              href={`/admin?range=${r}`}
              scroll={false}
              aria-current={r === range ? 'page' : undefined}
              className={`rounded-full px-4 py-1.5 text-xs font-bold ${r === range ? 'bg-green-900 text-cream-100' : 'text-ink-soft hover:bg-green-900/5'}`}
            >
              {r === 'all' ? 'All' : r}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Card title="Volume sent" className="min-w-0 xl:col-span-2">
          <Figure value={amount(a.totalVolume)} unit="USDC" caption={`written into cheques, ${period}`} />
          <Chart type="bar" labels={dayLabels} unit="USDC" summary={`Daily cheque volume, ${period}`} series={[{ name: 'Volume', color: SERIES.green, values: a.volume }]} />
        </Card>
        <Card title="Outcomes" className="min-w-0">
          <Figure value={a.claimRate == null ? '—' : `${Math.round(a.claimRate * 100)}%`} caption="claim rate of finished cheques" />
          <OutcomeBar outcomes={a.outcomes} />
        </Card>

        <Card title="Cheques per day" className="min-w-0 xl:col-span-2">
          <Figure value={num(a.cheques)} caption={`cheques created, ${period}`} />
          <Chart
            type="bar"
            labels={dayLabels}
            summary={`Cheques created and claimed per day, ${period}`}
            series={[
              { name: 'Created', color: SERIES.green, values: a.created },
              { name: 'Claimed', color: SERIES.pink, values: a.claimed },
            ]}
          />
        </Card>
        <Card title="Cheque size" className="min-w-0">
          <Figure value={a.medianAmount == null ? '—' : amount(a.medianAmount)} unit="USDC" caption="median cheque" />
          <Chart type="bar" labels={a.sizes.map((b) => b.label)} summary="Cheques by amount in USDC" series={[{ name: 'Cheques', color: SERIES.green, values: a.sizes.map((b) => b.count) }]} />
        </Card>

        <Card title="Running total" className="min-w-0 xl:col-span-2">
          <Figure value={amount(a.totalPaidOut)} unit="USDC" caption={`paid out to recipients, ${period}`} />
          <Chart
            type="area"
            labels={dayLabels}
            unit="USDC"
            summary={`Cumulative USDC sent and claimed, ${period}`}
            series={[
              { name: 'Sent', color: SERIES.green, values: a.cumVolume },
              { name: 'Claimed', color: SERIES.pink, values: a.cumPaidOut },
            ]}
          />
        </Card>
        <Card title="Time to claim" className="min-w-0">
          <Figure value={a.medianClaimSecs == null ? '—' : duration(a.medianClaimSecs)} caption="median, from created to claimed" />
          <Chart type="bar" labels={a.claimTimes.map((b) => b.label)} summary="Claimed cheques by time to claim" series={[{ name: 'Claims', color: SERIES.green, values: a.claimTimes.map((b) => b.count) }]} />
        </Card>

        <Card title="Active wallets" className="min-w-0 xl:col-span-2">
          <Figure value={num(Math.max(0, ...a.activeWallets))} caption={`busiest day, ${period}`} />
          <Chart type="line" labels={dayLabels} summary={`Wallets active per day, ${period}`} series={[{ name: 'Active wallets', color: SERIES.green, values: a.activeWallets }]} />
        </Card>
        <Card title="Top wallets" className="min-w-0" action={<Link href="/admin/wallets" className="text-sm font-bold text-brand-700 hover:underline">All wallets</Link>}>
          <p className="mb-3 text-[13px] text-ink-mute">By volume sent and received, all time</p>
          {top.length ? (
            <ul className="space-y-3">
              {top.map((w) => (
                <li key={w.address}>
                  <div className="flex items-start justify-between gap-3">
                    <WalletLink address={w.address} labels={data.labels} />
                    <p className="text-sm font-bold tabular-nums">{formatUsdc(w.sentVolume + w.receivedVolume)} USDC</p>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-cream-200">
                    <div className="h-2 rounded-full bg-[#1F8A3B]" style={{ width: `${Number(((w.sentVolume + w.receivedVolume) * 100n) / (top[0].sentVolume + top[0].receivedVolume))}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-ink-mute">
                    {w.sentCount} sent · {w.receivedCount} received · {ago(w.lastSeen)}
                  </p>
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
                <Td><WalletLink address={e.kind === 'created' || e.kind === 'gv_new' ? e.funder : e.to ?? e.initiator} labels={data.labels} /></Td>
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
