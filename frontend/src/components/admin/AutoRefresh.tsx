'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';

/** Re-runs the server components every `seconds` (live data), plus a manual refresh button. */
export function AutoRefresh({ seconds = 30, fetchedAt }: { seconds?: number; fetchedAt: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Set after mount only: the age depends on the clock, so server and browser would render different text.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const id = setInterval(() => start(() => router.refresh()), seconds * 1000);
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      clearInterval(id);
      clearInterval(t);
    };
  }, [router, seconds]);
  useEffect(() => setNow(Date.now()), [fetchedAt]);
  const age = now === null ? 0 : Math.max(0, Math.round((now - fetchedAt) / 1000));
  return (
    <button
      type="button"
      onClick={() => start(() => router.refresh())}
      className="inline-flex h-9 items-center gap-2 rounded-full border border-green-900/15 bg-white px-4 text-sm font-bold text-green-900 hover:border-green-900/40"
      title="Data refreshes automatically every 30 seconds"
    >
      <span className={`h-2 w-2 rounded-full ${pending ? 'bg-warning' : 'bg-lime-500 animate-pulse-soft'}`} />
      {pending ? 'Refreshing…' : `Live · ${age < 5 ? 'just now' : `${age}s ago`}`}
      <RefreshCw className={`h-3.5 w-3.5 ${pending ? 'animate-spin' : ''}`} aria-hidden />
    </button>
  );
}
