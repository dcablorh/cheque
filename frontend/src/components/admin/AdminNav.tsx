'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, ArrowLeftRight, FileText, Gift, LayoutDashboard, Users, Wallet } from 'lucide-react';

const ITEMS = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/cheques', label: 'Cheques', icon: FileText },
  { href: '/admin/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { href: '/admin/wallets', label: 'Wallets', icon: Wallet },
  { href: '/admin/giveaways', label: 'Giveaways', icon: Gift, cap: 'giveaways' },
  { href: '/admin/system', label: 'System', icon: Activity, cap: 'system' },
  { href: '/admin/admins', label: 'Admins', icon: Users, cap: 'admins' },
] as const;

/** `giveaways`, `system` and `admins` are shown only to roles that may open them (the pages re-check on the server). */
export function AdminNav({ showSystem, showAdmins, showGiveaways }: { showSystem: boolean; showAdmins: boolean; showGiveaways: boolean }) {
  const allowed = { giveaways: showGiveaways, system: showSystem, admins: showAdmins };
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col">
      {ITEMS.filter((i) => !('cap' in i) || allowed[i.cap]).map(({ href, label, icon: Icon }) => {
        const active = href === '/admin' ? path === '/admin' : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex h-11 shrink-0 items-center gap-3 rounded-full px-4 text-[15px] font-bold transition lg:rounded-md ${
              active ? 'bg-lime-500 text-green-900' : 'text-cream-100/80 hover:bg-cream-100/10 hover:text-cream-100'
            }`}
          >
            <Icon className="h-[18px] w-[18px]" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
