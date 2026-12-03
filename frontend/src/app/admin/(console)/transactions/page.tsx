import Link from 'next/link';
import { loadAdminData } from '@/lib/admin/chain';
import { explorer } from '@/lib/admin/config';
import { shortAddr } from '@/lib/admin/model';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { Card, Empty, ExtLink, KindPill, PageHeader, Table, Tabs, Td, WalletLink, When } from '@/components/admin/ui';
import { formatUsdc } from '@/components/admin/format';

export const dynamic = 'force-dynamic';
const PAGE = 50;

export default async function TransactionsPage({ searchParams }: { searchParams: { kind?: string; page?: string } }) {
  const data = await loadAdminData();
  const ex = explorer(data.network);
  const kinds = Array.from(new Set(data.events.map((e) => e.kind)));
  const kind = searchParams.kind && kinds.includes(searchParams.kind) ? searchParams.kind : 'all';
  const rows = kind === 'all' ? data.events : data.events.filter((e) => e.kind === kind);
  const page = Math.max(1, Number(searchParams.page) || 1);
  const slice = rows.slice((page - 1) * PAGE, page * PAGE);
  const label: Record<string, string> = { created: 'Created', locked: 'Locked', redeemed: 'Claimed', cancelled: 'Cancelled', refunded: 'Refunded', unlocked: 'Unlocked', vetoed: 'Vetoed', config: 'Config', gv_new: 'Giveaways', gv_claim: 'Giveaway claims', gv_close: 'Giveaways closed', fee: 'Fee' };

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow="Soroban contract events" title="Transactions">
        <AutoRefresh fetchedAt={data.fetchedAt} />
      </PageHeader>
      <Tabs
        active={kind}
        items={[
          { key: 'all', label: 'All', href: '/admin/transactions', count: data.events.length },
          ...kinds.map((k) => ({ key: k, label: label[k] ?? k, href: `/admin/transactions?kind=${k}`, count: data.events.filter((e) => e.kind === k).length })),
        ]}
      />
      <Card>
        {slice.length ? (
          <Table head={['Time (GMT)', 'Event', 'Cheque', 'Amount', 'From / to', 'Signed by', 'Transaction · ledger']}>
            {slice.map((e) => (
              <tr key={e.id}>
                <Td className="text-ink-soft"><When ts={e.ts} /></Td>
                <Td><KindPill kind={e.kind} /></Td>
                <Td className="font-mono text-[13px]">{e.chequeId ? shortAddr(e.chequeId, 6) : '—'}</Td>
                <Td className="font-bold">{e.amount ? `${formatUsdc(BigInt(e.amount))} USDC` : '—'}</Td>
                <Td><WalletLink address={e.kind === 'created' || e.kind === 'gv_new' ? e.funder : e.to ?? e.address} labels={data.labels} /></Td>
                <Td><WalletLink address={e.initiator} labels={data.labels} /></Td>
                <Td>
                  <span className="block">{e.txHash ? <ExtLink href={ex.tx(e.txHash)}>{shortAddr(e.txHash, 6)}</ExtLink> : <ExtLink href={ex.op(e.toid)}>operation</ExtLink>}</span>
                  <span className="block font-mono text-xs text-ink-mute">ledger {e.ledger.toLocaleString('en-US')}</span>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No events in this view.</Empty>
        )}
        {rows.length > PAGE && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-ink-mute">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, rows.length)} of {rows.length}</span>
            <div className="flex gap-2">
              {page > 1 && <Link className="btn-ghost btn-sm" href={`/admin/transactions?kind=${kind}&page=${page - 1}`}>Previous</Link>}
              {page * PAGE < rows.length && <Link className="btn-ghost btn-sm" href={`/admin/transactions?kind=${kind}&page=${page + 1}`}>Next</Link>}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
