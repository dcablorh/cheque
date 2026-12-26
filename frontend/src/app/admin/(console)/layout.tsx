import type { Metadata } from 'next';
import Link from 'next/link';
import { LogOut, ShieldCheck, UserCircle } from 'lucide-react';
import { Logo } from '@/components/ui';
import { AdminNav } from '@/components/admin/AdminNav';
import { requireAdmin } from '@/lib/admin/guard';
import { adminConfig } from '@/lib/admin/config';
import { can, ROLE_LABEL } from '@/lib/admin/roles';

export const metadata: Metadata = { title: 'Admin | sencheq', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  const cfg = adminConfig();
  return (
    <div className="min-h-screen bg-paper lg:flex lg:gap-2 lg:p-3">
      <aside className="on-dark sticky top-0 z-30 bg-green-900 px-4 py-3 text-cream-100 lg:top-3 lg:h-[calc(100vh-24px)] lg:overflow-y-auto lg:rounded-2xl lg:w-[240px] lg:shrink-0 lg:px-5 lg:py-7">
        <div className="flex items-center justify-between gap-3 lg:block">
          <div className="flex items-center gap-2">
            <Logo tone="light" className="!h-7" />
            <span className="badge-dark !h-6 !text-[11px] uppercase">Admin</span>
          </div>
          <form action="/admin/api/logout" method="post" className="lg:hidden">
            <button className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-bold text-cream-100/80 hover:bg-cream-100/10" aria-label="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </form>
        </div>
        <div className="mt-3 lg:mt-8">
          <AdminNav showSystem={can(me.role, 'view_system')} showAdmins={can(me.role, 'manage_admins')} showGiveaways={can(me.role, 'manage_giveaways')} />
        </div>
        <div className="mt-8 hidden space-y-3 text-[13px] text-cream-100/60 lg:block">
          <p className="inline-flex items-center gap-2 rounded-full bg-cream-100/10 px-3 py-1.5 font-bold text-lime-400">
            <ShieldCheck className="h-4 w-4" /> Stellar {cfg.network === 'PUBLIC' ? 'Mainnet' : 'Testnet'}
          </p>
          <p className="break-all font-mono text-[11px] leading-relaxed">Contract {cfg.contracts.join(', ')}</p>
          <div className="rounded-md bg-cream-100/10 p-3">
            <p className="flex items-center gap-2 text-sm font-bold text-cream-100">
              <UserCircle className="h-5 w-5 shrink-0 text-lime-400" />
              <span className="min-w-0 truncate" data-testid="me-name">{me.name}</span>
            </p>
            <p className="mt-1 text-[12px] font-bold uppercase tracking-[.1em] text-lime-400" data-testid="me-role">{ROLE_LABEL[me.role]}</p>
            {!me.env && (
              <Link href="/admin/account" className="mt-2 inline-block text-[12px] font-bold text-cream-100/80 underline-offset-2 hover:underline">
                Account &amp; password
              </Link>
            )}
          </div>
          <form action="/admin/api/logout" method="post">
            <button className="btn-ghost-light btn-sm w-full">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
