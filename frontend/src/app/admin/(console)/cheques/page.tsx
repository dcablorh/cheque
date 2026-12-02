import Link from 'next/link';
import { loadAdminData } from '@/lib/admin/chain';
import { explorer } from '@/lib/admin/config';
import { shortAddr, type ChequeStatus } from '@/lib/admin/model';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { Card, ChequeStatusPill, Empty, ExtLink, PageHeader, Table, Tabs, Td, WalletLink } from '@/components/admin/ui';
import { fmtTime, formatUsdc } from '@/components/admin/format';

export const dynamic = 'force-dynamic';

const FILTERS: { key: string; label: string; match: (s: ChequeStatus) => boolean }[] = [
  { key: 'all', label: 'All', match: () => true },
  { key: 'pending', label: 'Pending', match: (s) => s === 'ACTIVE' || s === 'LOCKED' },
  { key: 'claimed', label: 'Claimed', match: (s) => s === 'REDEEMED' },
  { key: 'expired', label: 'Expired', match: (s) => s === 'EXPIRED' },
  { key: 'cancelled', label: 'Cancelled', match: (s) => s === 'CANCELLED' },
  { key: 'refunded', label: 'Refunded', match: (s) => s === 'REFUNDED' },
];

const PAGE = 50;

export default async function ChequesPage({ searchParams }: { searchParams: { status?: string; page?: string } }) {
  const data = await loadAdminData();
  const ex = explorer(data.network);
  const f = FILTERS.find((x) => x.key === searchParams.status) ?? FILTERS[0];
  const rows = data.cheques.filter((c) => f.match(c.status));
  const page = Math.max(1, Number(searchParams.page) || 1);
  const slice = rows.slice((page - 1) * PAGE, page * PAGE);

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow="Escrow" title="Cheques">
        <AutoRefresh fetchedAt={data.fetchedAt} />
      </PageHeader>
      <Tabs
        active={f.key}
        items={FILTERS.map((x) => ({ key: x.key, label: x.label, href: `/admin/cheques?status=${x.key}`, count: data.cheques.filter((c) => x.match(c.status)).length }))}
      />
      <Card>
        {slice.length ? (
          <Table head={['Cheque', 'Status', 'Amount', 'Sender', 'Paid to', 'Created', 'Expires / closed', 'Transactions']}>
            {slice.map((c) => (
              <tr key={c.id}>
                <Td className="font-mono text-[13px]" >{shortAddr(c.id, 6)}</Td>
                <Td><ChequeStatusPill status={c.status} /></Td>
                <Td className="font-bold">{formatUsdc(c.amount)} USDC</Td>
                <Td><WalletLink address={c.funder} labels={data.labels} /></Td>
                <Td>{c.paidTo ? <WalletLink address={c.paidTo} labels={data.labels} /> : c.status === 'CANCELLED' || c.status === 'REFUNDED' ? <span className="text-xs text-ink-mute">back to sender</span> : <span className="text-ink-mute">—</span>}</Td>
                <Td className="text-ink-soft">{fmtTime(c.createdAt)}</Td>
                <Td className="text-ink-soft">{c.closedAt ? fmtTime(c.closedAt) : fmtTime(c.expiresAt)}</Td>
                <Td>
                  <div className="flex flex-col gap-0.5">
                    {c.createTx && <ExtLink href={ex.tx(c.createTx)}>create</ExtLink>}
                    {c.closeTx && <ExtLink href={ex.tx(c.closeTx)}>{c.status === 'REDEEMED' ? 'claim' : c.status.toLowerCase()}</ExtLink>}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No cheques in this view.</Empty>
        )}
        {rows.length > PAGE && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-ink-mute">
              {(page - 1) * PAGE + 1}–{Math.min(page * PAGE, rows.length)} of {rows.length}
            </span>
            <div className="flex gap-2">
              {page > 1 && <Link className="btn-ghost btn-sm" href={`/admin/cheques?status=${f.key}&page=${page - 1}`}>Previous</Link>}
              {page * PAGE < rows.length && <Link className="btn-ghost btn-sm" href={`/admin/cheques?status=${f.key}&page=${page + 1}`}>Next</Link>}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
