import Link from 'next/link';
import { Search } from 'lucide-react';
import { loadAdminData } from '@/lib/admin/chain';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { Card, Empty, PageHeader, Table, Tabs, Td, WalletLink, When } from '@/components/admin/ui';
import { ago, formatUsdc } from '@/components/admin/format';
import type { WalletStats } from '@/lib/admin/model';

export const dynamic = 'force-dynamic';

const SORTS: Record<string, { label: string; fn: (a: WalletStats, b: WalletStats) => number }> = {
  recent: { label: 'Most recent', fn: (a, b) => b.lastSeen - a.lastSeen },
  volume: { label: 'Volume', fn: (a, b) => Number(b.sentVolume + b.receivedVolume - (a.sentVolume + a.receivedVolume)) },
  sent: { label: 'Most sent', fn: (a, b) => b.sentCount - a.sentCount },
  received: { label: 'Most received', fn: (a, b) => b.receivedCount - a.receivedCount },
};

export default async function WalletsPage({ searchParams }: { searchParams: { q?: string; sort?: string } }) {
  const data = await loadAdminData();
  const sort = searchParams.sort && SORTS[searchParams.sort] ? searchParams.sort : 'recent';
  const q = (searchParams.q ?? '').trim().toUpperCase();
  const rows = data.wallets
    .filter((w) => !q || w.address.includes(q) || (data.labels[w.address] ?? '').toUpperCase().includes(q))
    .sort(SORTS[sort].fn);

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader eyebrow={`${data.wallets.length} addresses on-chain`} title="Wallets">
        <AutoRefresh fetchedAt={data.fetchedAt} />
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs active={sort} items={Object.entries(SORTS).map(([k, v]) => ({ key: k, label: v.label, href: `/admin/wallets?sort=${k}${q ? `&q=${q}` : ''}` }))} />
        <form className="relative w-full sm:w-[340px]" action="/admin/wallets">
          <input type="hidden" name="sort" value={sort} />
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-moss" />
          <input name="q" defaultValue={searchParams.q} placeholder="Search address or label" className="field !h-11 !pl-10 text-sm" />
        </form>
      </div>
      <Card>
        {rows.length ? (
          <Table head={['Wallet', 'Role', 'Sent', 'Received', 'Returned', 'Txs signed', 'First seen', 'Last activity']}>
            {rows.map((w) => (
              <tr key={w.address}>
                <Td><WalletLink address={w.address} labels={data.labels} /></Td>
                <Td className="text-xs font-bold text-ink-soft">{w.roles.join(', ') || 'Signer'}</Td>
                <Td><b className="block leading-tight">{w.sentCount}</b><span className="block text-xs text-ink-mute">{formatUsdc(w.sentVolume)} USDC</span></Td>
                <Td><b className="block leading-tight">{w.receivedCount}</b><span className="block text-xs text-ink-mute">{formatUsdc(w.receivedVolume)} USDC</span></Td>
                <Td><b className="block leading-tight">{w.refundedCount}</b><span className="block text-xs text-ink-mute">{formatUsdc(w.refundedVolume)} USDC</span></Td>
                <Td>{w.txCount}</Td>
                <Td className="text-ink-soft"><When ts={w.firstSeen} /></Td>
                <Td className="text-ink-soft">{ago(w.lastSeen)}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>{q ? <>No wallet matches “{searchParams.q}”. <Link className="underline" href="/admin/wallets">Clear</Link></> : 'No wallets yet.'}</Empty>
        )}
      </Card>
    </div>
  );
}
