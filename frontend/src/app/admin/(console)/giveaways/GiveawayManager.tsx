'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, Gift, Wallet } from 'lucide-react';
import { Card, Empty } from '@/components/admin/ui';
import { ErrorNote, Illustration, Spinner, SuccessNote } from '@/components/ui';
import { fmtTime } from '@/components/admin/format';
import { shortAddress, useWallet } from '@/lib/wallet';
import { createGiveaway, listGiveaways, prepareGiveawayTx, retryGiveawayPayouts, submitGiveawayTx } from './actions';
import type { Giveaway, GiveawayList } from './types';

const DURATIONS = [
  { hours: 24, label: '1 day' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '1 week' },
  { hours: 696, label: '29 days' },
];
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 });

function status(g: Giveaway): { label: string; cls: string } {
  if (g.state === 'PENDING_FUNDING') return { label: 'Not funded', cls: 'bg-warning-100 text-[#7A5600]' };
  if (g.state === 'CLOSED') return { label: 'Closed', cls: 'bg-green-900/5 text-ink-soft' };
  if (g.claimed >= g.slots) return { label: 'All claimed', cls: 'bg-lime-100 text-green-800' };
  if (g.expired) return { label: 'Expired', cls: 'bg-danger-100 text-[#9C1D12]' };
  return { label: 'Open', cls: 'bg-lime-100 text-green-800' };
}

export function GiveawayManager({ initial }: { initial: GiveawayList | null }) {
  const [list, setList] = useState(initial);
  const [total, setTotal] = useState('');
  const [winners, setWinners] = useState('');
  const [hours, setHours] = useState(72);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [copied, setCopied] = useState('');
  const { address, connect, sign, busy: connecting, error: walletError } = useWallet();

  const count = Math.floor(Number(winners) || 0);
  // Everyone gets the same: the total split evenly, rounded down to 6 decimals (what USDC moves in).
  const share = count > 0 ? Math.floor(((Number(total) || 0) / count) * 1e6 + 1e-6) / 1e6 : 0;
  const pot = Math.round(share * count * 1e6) / 1e6;
  const bps = list?.fee?.bps ?? 0;
  const cap = list?.fee?.maxUsdc ?? 0;
  const raw = (pot * bps) / 10_000;
  const fee = cap > 0 ? Math.min(raw, cap) : raw;
  const valid = share >= 0.1 && share < 50 && count >= 1 && count <= 10_000;

  async function reload() {
    const r = await listGiveaways();
    if (r.ok) setList(r.data);
  }

  /** prepare on the server -> the wallet signs here -> submit on the server. */
  async function signAndSubmit(id: string, op: 'create' | 'cancel') {
    const prep = await prepareGiveawayTx(id, op);
    if (!prep.ok) throw new Error(prep.message);
    const signed = await sign(prep.data.xdr, prep.data.networkPassphrase);
    const sent = await submitGiveawayTx(id, op, signed);
    if (!sent.ok) throw new Error(sent.message);
  }

  async function run(key: string, success: string, work: () => Promise<void>) {
    setBusy(key);
    setError('');
    setDone('');
    try {
      await work();
      setDone(success);
    } catch (e) {
      setError((e as Error).message || 'The wallet did not sign.');
    } finally {
      await reload();
      setBusy('');
    }
  }

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!address) return;
    run('create', 'Giveaway funded. Copy its link and share it.', async () => {
      const r = await createGiveaway({ totalAmount: total, winners: count, expiryHours: hours, message, funderAddress: address });
      if (!r.ok) throw new Error(r.message);
      await signAndSubmit(r.data.id, 'create');
      setTotal('');
      setWinners('');
      setMessage('');
    });
  };

  // While a giveaway is open, claims arrive on their own: keep the counts live.
  const live = !!list?.giveaways.some((g) => g.state === 'ACTIVE' && !g.expired && g.paid < g.slots);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(reload, 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(''), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const link = (slug: string) => `${window.location.origin}/g/${slug}`;
  async function copy(slug: string) {
    try {
      await navigator.clipboard.writeText(link(slug));
      setCopied(slug);
    } catch {
      setError(`Copy this link: ${link(slug)}`);
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <Card title="New giveaway" className="h-fit min-w-0 animate-rise">
        <form onSubmit={create} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">Total USDC</span>
              <input className="field" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ''))} placeholder="100" required />
            </label>
            <label className="block">
              <span className="label">People</span>
              <input className="field" inputMode="numeric" value={winners} onChange={(e) => setWinners(e.target.value.replace(/\D/g, ''))} placeholder="20" required />
            </label>
          </div>
          <label className="block">
            <span className="label">Open for</span>
            <select className="field" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {DURATIONS.map((d) => (
                <option key={d.hours} value={d.hours}>{d.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Message (optional)</span>
            <textarea className="field" rows={2} maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Happy holidays from Sencheq" />
          </label>

          <dl className="space-y-1.5 rounded-md bg-cream-100 p-4 text-sm">
            <div className="flex justify-between gap-3"><dt>Each person gets</dt><dd className="font-bold tabular-nums">{money(share)} USDC</dd></div>
            <div className="flex justify-between gap-3"><dt>Shared out</dt><dd className="font-bold tabular-nums">{money(pot)} USDC</dd></div>
            <div className="flex justify-between gap-3"><dt>Fee</dt><dd className="font-bold tabular-nums">{money(fee)} USDC</dd></div>
            <div className="flex justify-between gap-3 border-t border-green-900/10 pt-1.5"><dt className="font-bold">You pay</dt><dd className="font-bold tabular-nums">{money(pot + fee)} USDC</dd></div>
          </dl>
          <p className="text-xs text-ink-mute">
            No recipient details needed: just share the link.
            {list?.crossChainReady && share >= 0.1 && share < 2 ? ' Shares this small may be too low to claim on Base or Solana.' : ''}
          </p>
          {share > 0 && !valid && <ErrorNote>{share < 0.1 ? 'Each person needs to get at least 0.1 USDC.' : 'Each person’s share is too large. Add more people.'}</ErrorNote>}
          {list && !list.emailReady && <ErrorNote>Email sending is not configured on the API, so winners cannot verify or claim.</ErrorNote>}

          {address ? (
            <button className="btn-primary w-full" disabled={!valid || !!busy || !list}>
              {busy === 'create' ? <Spinner className="h-5 w-5" /> : <Gift className="h-5 w-5" />}
              {busy === 'create' ? 'Check your wallet…' : 'Fund giveaway'}
            </button>
          ) : (
            <button type="button" className="btn-primary w-full" onClick={() => connect()} disabled={connecting}>
              <Wallet className="h-5 w-5" /> Connect wallet to fund
            </button>
          )}
          {address && <p className="text-center text-xs text-ink-mute">Paying from {shortAddress(address)}. You sign once.</p>}
          <ErrorNote>{error || walletError}</ErrorNote>
          <SuccessNote>{done}</SuccessNote>
        </form>
      </Card>

      <Card title="Your giveaways" className="min-w-0 animate-rise [animation-delay:80ms]">
        {!list?.giveaways.length ? (
          <div className="py-4 text-center">
            <Illustration name="state-empty-recipients" className="mx-auto h-36" />
            <div className="mt-3">
              <Empty>No giveaways yet. Fund your first one and share the link.</Empty>
            </div>
          </div>
        ) : (
          <ul className="space-y-4">
            {list.giveaways.map((g) => {
              const s = status(g);
              const mine = address === g.funderAddress;
              return (
                <li key={g.id} className="animate-rise rounded-md border border-green-900/10 p-4 transition duration-200 ease-brand hover:border-green-900/30">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold">{money(Number(g.potUsdc))} USDC · {g.slots} people · {money(Number(g.shareUsdc))} each</p>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${s.cls}`}>{s.label}</span>
                  </div>
                  {g.message && <p className="mt-1 break-words text-sm text-ink-soft">{g.message}</p>}
                  <div className="mt-3 h-2 rounded-full bg-cream-200">
                    <div className="h-2 rounded-full bg-[#1F8A3B] transition-[width] duration-700 ease-brand" style={{ width: `${Math.min(100, (g.claimed / g.slots) * 100)}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-ink-mute">
                    {g.claimed} of {g.slots} claimed · {g.paid} paid · ends {fmtTime(Math.floor(Date.parse(g.expiresAt) / 1000))} · by {g.createdBy}
                  </p>
                  {g.attention > 0 && (
                    <p className="mt-1 text-xs font-bold text-[#9C1D12]">
                      {g.attention} payout(s) hit a problem.{' '}
                      <button
                        type="button"
                        className="underline"
                        disabled={!!busy}
                        onClick={() =>
                          run(`retry-${g.id}`, 'Payouts queued again. Nothing already sent is sent twice.', async () => {
                            const r = await retryGiveawayPayouts(g.id);
                            if (!r.ok) throw new Error(r.message);
                          })
                        }
                      >
                        Try again
                      </button>
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {g.state === 'ACTIVE' && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => copy(g.slug)}>
                        {copied === g.slug ? <Check className="h-4 w-4 animate-pop" /> : <Copy className="h-4 w-4" />} {copied === g.slug ? 'Copied' : 'Copy link'}
                      </button>
                    )}
                    {g.state === 'ACTIVE' && g.claimed < g.slots && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        disabled={!!busy || !mine}
                        onClick={() => run(g.id, 'Giveaway closed. Unclaimed money is back in your wallet.', () => signAndSubmit(g.id, 'cancel'))}
                      >
                        {busy === g.id ? 'Check your wallet…' : 'Close and refund'}
                      </button>
                    )}
                    {g.state === 'PENDING_FUNDING' && !g.expired && (
                      <button type="button" className="btn-ghost btn-sm" disabled={!!busy || !mine} onClick={() => run(g.id, 'Giveaway funded.', () => signAndSubmit(g.id, 'create'))}>
                        {busy === g.id ? 'Check your wallet…' : 'Fund now'}
                      </button>
                    )}
                  </div>
                  {!mine && g.state !== 'CLOSED' && <p className="mt-2 text-xs text-ink-mute">Only {shortAddress(g.funderAddress)} can sign for this giveaway.</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
