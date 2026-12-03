import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { StrKey } from '@stellar/stellar-sdk';
import { requireAdmin } from '@/lib/admin/guard';
import { can } from '@/lib/admin/roles';
import { accountBalances, loadAdminData } from '@/lib/admin/chain';
import { backendWallet } from '@/lib/admin/backend';
import { explorer } from '@/lib/admin/config';
import { shortAddr } from '@/lib/admin/model';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { Card, ChequeStatusPill, Empty, ExtLink, Kpi, KindPill, PageHeader, Table, Td, WalletLink, When } from '@/components/admin/ui';
import { fmtTime, formatUsdc, micro, minor } from '@/components/admin/format';

export const dynamic = 'force-dynamic';

export default async function WalletPage({ params }: { params: { address: string } }) {
  const address = decodeURIComponent(params.address);
  if (!StrKey.isValidEd25519PublicKey(address) && !StrKey.isValidContract(address)) notFound();
  const me = await requireAdmin();
  const seeRecords = can(me.role, 'view_wallet_records');
  const [data, balances, db] = await Promise.all([
    loadAdminData(),
    accountBalances(address),
    seeRecords ? backendWallet(address) : Promise.resolve({ ok: false as const, reason: 'App records (sender emails) are hidden from viewers.' }),
  ]);
  const ex = explorer(data.network);
  const w = data.wallets.find((x) => x.address === address);
  const events = data.events.filter((e) => e.funder === address || e.to === address || e.initiator === address || e.refundTo === address);
  const sent = data.cheques.filter((c) => c.funder === address);
  const received = data.cheques.filter((c) => c.paidTo === address);
  const label = data.labels[address];

  return (
    <div className="mx-auto max-w-[1280px]">
      <Link href="/admin/wallets" className="mb-3 inline-flex items-center gap-1.5 text-sm font-bold text-ink-soft hover:text-green-900">
        <ArrowLeft className="h-4 w-4" /> All wallets
      </Link>
      <PageHeader eyebrow={label ?? (w?.roles.join(' · ') || 'Wallet')} title={shortAddr(address, 6)}>
        <AutoRefresh fetchedAt={data.fetchedAt} />
      </PageHeader>
      <p className="-mt-3 mb-6 flex flex-wrap items-center gap-3 break-all font-mono text-[13px] text-ink-soft">
        {address} <ExtLink href={ex.account(address)}>stellar.expert</ExtLink>
      </p>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi tone="dark" label="USDC balance (live)" value={balances.usdc != null ? Number(balances.usdc).toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : '—'} unit="USDC"
          hint={balances.error ?? (balances.exists ? (balances.hasUsdcTrustline ? `${Number(balances.xlm ?? 0).toFixed(2)} XLM` : 'No USDC trustline') : 'Account not found on Horizon')} />
        <Kpi label="Cheques sent" value={w?.sentCount ?? 0} hint={`${formatUsdc(w?.sentVolume ?? 0n)} USDC`} />
        <Kpi label="Cheques received" value={w?.receivedCount ?? 0} hint={`${formatUsdc(w?.receivedVolume ?? 0n)} USDC`} />
        <Kpi label="Last activity" value={w ? fmtTime(w.lastSeen).split(',')[0] : '—'} hint={w ? `First seen ${fmtTime(w.firstSeen)}` : 'No contract activity'} />
      </div>

      <Card className="mt-5" title={`Activity (${events.length})`}>
        {events.length ? (
          <Table head={['Time (GMT)', 'Event', 'Role', 'Cheque', 'Amount', 'Counterparty', 'Transaction']}>
            {events.map((e) => {
              const role =
                e.funder === address
                  ? 'Sender'
                  : e.to === address
                    ? e.kind === 'locked'
                      ? 'Claim target'
                      : e.kind === 'redeemed'
                        ? 'Paid out to'
                        : 'Refunded to'
                    : e.initiator === address
                      ? 'Signer'
                      : 'Refund address';
              const counter = e.kind === 'created' ? undefined : data.cheques.find((c) => c.id === e.chequeId)?.funder;
              return (
                <tr key={e.id}>
                  <Td className="text-ink-soft"><When ts={e.ts} /></Td>
                  <Td><KindPill kind={e.kind} /></Td>
                  <Td className="text-xs font-bold text-ink-soft">{role}</Td>
                  <Td className="font-mono text-[13px]">{e.chequeId ? shortAddr(e.chequeId, 6) : '—'}</Td>
                  <Td className="font-bold">{e.amount ? `${formatUsdc(BigInt(e.amount))} USDC` : '—'}</Td>
                  <Td>{counter && counter !== address ? <WalletLink address={counter} labels={data.labels} /> : <span className="text-ink-mute">—</span>}</Td>
                  <Td>{e.txHash ? <ExtLink href={ex.tx(e.txHash)}>{shortAddr(e.txHash, 6)}</ExtLink> : <ExtLink href={ex.op(e.toid)}>operation</ExtLink>}</Td>
                </tr>
              );
            })}
          </Table>
        ) : (
          <Empty>This address has no events on the cheque contract.</Empty>
        )}
      </Card>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card title={`Cheques sent (${sent.length})`}>
          {sent.length ? (
            <ul className="divide-y divide-green-900/5">
              {sent.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
                  <span className="font-mono text-[13px]">{shortAddr(c.id, 6)}</span>
                  <ChequeStatusPill status={c.status} />
                  <span className="font-bold">{formatUsdc(c.amount)} USDC</span>
                  <span className="text-ink-mute">{fmtTime(c.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>None.</Empty>
          )}
        </Card>
        <Card title={`Cheques received (${received.length})`}>
          {received.length ? (
            <ul className="divide-y divide-green-900/5">
              {received.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 text-sm">
                  <span className="font-mono text-[13px]">{shortAddr(c.id, 6)}</span>
                  <WalletLink address={c.funder} labels={data.labels} />
                  <span className="font-bold">{formatUsdc(c.amount)} USDC</span>
                  <span className="text-ink-mute">{fmtTime(c.closedAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>None.</Empty>
          )}
        </Card>
      </div>

      <Card className="mt-5" title="App records (database)">
        {db.ok ? (
          db.data.cheques.length ? (
            <>
              {db.data.linkedSenderEmails.length > 0 && (
                <p className="mb-3 text-sm text-ink-soft">Funded by sender account{db.data.linkedSenderEmails.length > 1 ? 's' : ''}: <b>{db.data.linkedSenderEmails.join(', ')}</b></p>
              )}
              <Table head={['Code', 'Direction', 'App state', 'Face', 'Fee booked', 'Payout', 'Created']}>
                {db.data.cheques.map((c) => (
                  <tr key={c.id}>
                    <Td className="font-mono text-[13px]">{c.publicCode}</Td>
                    <Td className="capitalize">{c.direction}</Td>
                    <Td className="text-xs font-bold">{c.state}</Td>
                    <Td className="font-bold">{minor(c.faceMinor)} {c.currency}</Td>
                    <Td>{minor(c.feeMinor)} {c.currency}</Td>
                    <Td className="text-xs">{c.destChain ? `${c.destChain} · ${c.payoutStatus ?? '—'}${c.cctpFeeMicro ? ` · Circle fee ${micro(c.cctpFeeMicro)}` : ''}` : '—'}</Td>
                    <Td className="text-ink-soft"><When ts={Math.floor(new Date(c.createdAt).getTime() / 1000)} /></Td>
                  </tr>
                ))}
              </Table>
            </>
          ) : (
            <Empty>No app records reference this address.</Empty>
          )
        ) : (
          <p className="text-sm text-ink-mute">{db.reason}</p>
        )}
      </Card>
    </div>
  );
}
