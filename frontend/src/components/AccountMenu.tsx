'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, LogOut, ShieldCheck } from 'lucide-react';

/** Account pill (avatar + name) that opens a small menu with the email and sign out. Matches the wallet chip. */
export function AccountMenu({ name, email, isAdmin, onSignOut }: { name?: string | null; email?: string | null; isAdmin?: boolean; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const initial = (name ?? email ?? '?').trim().charAt(0).toUpperCase();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account"
        className="inline-flex h-11 max-w-[220px] items-center gap-2 rounded-full border-[1.5px] border-green-900/15 bg-white py-1 pl-1 pr-3 text-sm font-bold transition duration-150 hover:border-green-900/40"
      >
        <span aria-hidden className="display grid h-8 w-8 shrink-0 place-items-center rounded-full bg-green-900 text-[16px] !leading-none text-lime-500">
          {initial}
        </span>
        <span className="hidden min-w-0 truncate sm:block">{name ?? 'Account'}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 transition duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-[calc(100%+8px)] z-50 w-[260px] animate-rise rounded-lg border border-green-900/10 bg-white p-3 shadow-toast">
          <div className="flex items-center gap-3 rounded-md bg-cream-100 p-3">
            <span aria-hidden className="display grid h-9 w-9 shrink-0 place-items-center rounded-full bg-green-900 text-[18px] !leading-none text-lime-500">
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{name ?? 'Sender'}</p>
              <p className="truncate text-xs text-ink-mute">{email}</p>
            </div>
          </div>
          {isAdmin && (
            <Link href="/admin" role="menuitem" className="mt-2 flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-bold text-green-900 hover:bg-lime-100">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Admin dashboard
            </Link>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className="mt-2 flex h-11 w-full items-center gap-3 rounded-md px-3 text-sm font-bold text-cedi hover:bg-danger-100"
          >
            <LogOut className="h-4 w-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
