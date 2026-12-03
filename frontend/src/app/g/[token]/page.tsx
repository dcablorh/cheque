'use client';

import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Check, ClipboardPaste, Gift } from 'lucide-react';
import { ApiError, detectDestinationChain, explorerTxUrl, isDestinationAddress, publicApi, type DestinationChain } from '@/lib/api';
import { Burst, ErrorNote, FailureNote, Illustration, Logo, NetworkIcon, PageLoader, ProcessingRail, SendingAnim, SentNotice, Shape, Spinner, SuccessCheck } from '@/components/ui';
import { OtpInput } from '@/components/Extras';

interface View {
  message: string | null;
  shareUsdc: string;
  slots: number;
  remaining: number;
  status: 'OPEN' | 'ENDED' | 'EXPIRED' | 'FULL';
  network: string;
  chains: DestinationChain[];
  claimsAvailable: boolean;
}
interface ClaimState {
  status: 'PENDING' | 'BURNING' | 'FORWARDING' | 'PAID' | 'FAILED';
  chain: DestinationChain;
  stellarTx: string | null;
  forwardTx: string | null;
}
interface Quote {
  feeUsdc: string;
  netUsdc: string;
  sufficient: boolean;
}

const NAMES: Record<DestinationChain, { name: string; placeholder: string }> = {
  stellar: { name: 'Stellar', placeholder: 'G…' },
  base: { name: 'Base', placeholder: '0x…' },
  solana: { name: 'Solana', placeholder: 'Solana wallet address' },
};
const CLOSED = {
  ENDED: ['Giveaway ended', 'The organiser has closed this giveaway.'],
  EXPIRED: ['Giveaway expired', 'This giveaway is no longer open.'],
  FULL: ['All claimed', 'Every share has already gone to someone. Better luck next time.'],
} as const;

/** One ID per phone/browser, kept in storage and a cookie, so a repeat claim is recognised. */
function deviceId(): string {
  const key = 'sencheq_device';
  const cookie = document.cookie.match(new RegExp(`(?:^|; )${key}=([^;]+)`))?.[1];
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(key);
  } catch {}
  const id = cookie || stored || crypto.randomUUID();
  try {
    window.localStorage.setItem(key, id);
  } catch {}
  document.cookie = `${key}=${id}; path=/; max-age=31536000; samesite=lax`;
  return id;
}

export default function GiveawayClaimPage() {
  const { token } = useParams<{ token: string }>();
  const [view, setView] = useState<View | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [session, setSession] = useState('');
  const [address, setAddress] = useState('');
  // The address itself says which network it is on; nobody has to pick.
  const detected = detectDestinationChain(address);
  const chain: DestinationChain = detected ?? 'stellar';
  const [quote, setQuote] = useState<Quote | null>(null);
  const [claimId, setClaimId] = useState('');
  const [claim, setClaim] = useState<ClaimState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setView(await publicApi.get<View>(`/giveaway/${token}`));
      setLoadError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setMissing(true);
      else setLoadError(e instanceof ApiError ? e.message : 'Could not load this giveaway.');
    }
  }, [token]);

  useEffect(() => {
    load();
    try {
      setClaimId(window.localStorage.getItem(`giveaway-claim-${token}`) ?? '');
    } catch {}
  }, [load, token]);

  // Follow the payout until it finishes.
  useEffect(() => {
    if (!claimId || claim?.status === 'PAID' || claim?.status === 'FAILED') return;
    const check = () => publicApi.get<ClaimState>(`/giveaway/${token}/claim/${claimId}`).then(setClaim).catch(() => undefined);
    check();
    const t = setInterval(check, 3000);
    return () => clearInterval(t);
  }, [claimId, claim?.status, token]);

  // The counter at the top must include this person's own claim.
  useEffect(() => {
    if (claim?.status === 'PAID') load();
  }, [claim?.status, load]);

  useEffect(() => {
    setQuote(null);
    if (chain === 'stellar' || !session) return;
    const q = new URLSearchParams({ chain });
    if (isDestinationAddress(chain, address)) q.set('address', address.trim());
    publicApi.get<Quote>(`/giveaway/${token}/quote?${q}`).then(setQuote).catch(() => undefined);
  }, [chain, address, session, token]);

  async function step(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const sendCode = () =>
    step(async () => {
      const r = await publicApi.post<{ sentTo: string }>(`/giveaway/${token}/otp/send`, { email: email.trim() });
      setSentTo(r.sentTo);
    });
  const verify = () =>
    step(async () => {
      const r = await publicApi.post<{ sessionToken: string }>(`/giveaway/${token}/otp/verify`, { email: email.trim(), otp: otp.trim() });
      setSession(r.sessionToken);
    });
  const submit = () =>
    step(async () => {
      const r = await publicApi.post<{ claimId: string }>(`/giveaway/${token}/claim`, { sessionToken: session, deviceId: deviceId(), chain, address: address.trim() });
      setClaim(null);
      setClaimId(r.claimId);
      try {
        window.localStorage.setItem(`giveaway-claim-${token}`, r.claimId);
      } catch {}
    });

  const failed = claim?.status === 'FAILED';
  const offered = !!detected && !!view?.chains.includes(detected);
  const valid = offered && isDestinationAddress(chain, address);
  const tx = claim?.forwardTx ?? claim?.stellarTx;

  const claimed = view ? view.slots - view.remaining : 0;
  // Email -> wallet -> sent, so people always know how far they are.
  const stage = claim?.status === 'PAID' ? 3 : claimId && !failed ? 2 : session ? 1 : 0;

  async function paste() {
    try {
      setAddress((await navigator.clipboard.readText()).trim());
    } catch {
      setError('Paste the address into the box.');
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-paper px-4 py-8">
      <Shape name="burst-pink" className="absolute -left-10 top-24 w-28 animate-float opacity-80" />
      <Shape name="burst-lime" className="absolute -right-8 top-[420px] w-24 animate-bob opacity-80" />
      {claim?.status === 'PAID' && <Burst />}
      <div className="relative mx-auto w-full max-w-[460px]">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>

        {missing ? (
          <FailureNote title="Link not valid" body="Check the link and try again." />
        ) : loadError ? (
          <ErrorNote>{loadError}</ErrorNote>
        ) : !view ? (
          <PageLoader label="Loading giveaway" />
        ) : (
          <div className="card animate-rise overflow-hidden">
            <div className="on-dark relative overflow-hidden bg-green-900 px-6 py-8 text-center text-cream-100">
              <Shape name="confetti" className="absolute inset-0 h-full w-full object-cover opacity-30" />
              <div className="relative">
                <div className="mx-auto mb-3 inline-flex h-14 w-14 animate-bob items-center justify-center rounded-full bg-lime-500 text-green-900">
                  <Gift className="h-7 w-7" aria-hidden />
                </div>
                <p className="text-[12px] font-bold uppercase tracking-[.14em] text-lime-400">You have a gift</p>
                <h1 className="display mt-1 text-[52px] leading-none">{Number(view.shareUsdc).toLocaleString('en-US', { maximumFractionDigits: 6 })} USDC</h1>
                {view.message && <p className="mt-3 break-words text-cream-100/80">{view.message}</p>}
                <div className="mx-auto mt-5 max-w-[260px]">
                  <div className="h-2 overflow-hidden rounded-full bg-cream-100/15" role="progressbar" aria-valuenow={claimed} aria-valuemin={0} aria-valuemax={view.slots} aria-label="Shares claimed">
                    <div className="h-2 rounded-full bg-lime-500 transition-[width] duration-700 ease-brand" style={{ width: `${(claimed / view.slots) * 100}%` }} />
                  </div>
                  <p className="mt-2 text-[13px] font-bold text-cream-100/70">
                    {view.remaining} of {view.slots} left{view.network !== 'PUBLIC' ? ' · test money' : ''}
                  </p>
                </div>
              </div>
            </div>

            <div key={`${stage}-${!!sentTo}`} className="animate-rise space-y-4 p-6">
              {(view.status === 'OPEN' || claimId) && view.claimsAvailable && <ProcessingRail steps={['Email', 'Wallet', 'Sent']} active={stage} />}
              {claimId && !failed ? (
                claim?.status === 'PAID' ? (
                  <div className="animate-pop text-center">
                    <SuccessCheck className="mx-auto h-24 w-24" />
                    <p className="mt-3 text-lg font-bold">Sent to your {NAMES[claim.chain].name} wallet</p>
                    {tx && (
                      <a className="mt-2 inline-block text-sm font-bold text-brand-700 underline" target="_blank" rel="noreferrer" href={explorerTxUrl(claim.forwardTx ? claim.chain : 'stellar', tx, view.network)}>
                        View transaction
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="py-2 text-center">
                    <SendingAnim />
                    <p className="mt-2 font-bold">{claim?.status === 'FORWARDING' || claim?.status === 'BURNING' ? 'Moving it to your chain…' : 'Sending your share…'}</p>
                    <p className="mt-1 text-sm text-ink-mute">This can take a minute. You can leave this page open.</p>
                  </div>
                )
              ) : view.status !== 'OPEN' ? (
                <>
                  <Illustration name="state-not-found" className="mx-auto h-32" />
                  <FailureNote title={CLOSED[view.status][0]} body={CLOSED[view.status][1]} />
                </>
              ) : !view.claimsAvailable ? (
                <FailureNote title="Claims are not open" body="Verification is unavailable right now. Try again later." />
              ) : !session ? (
                <>
                  {failed && <FailureNote title="That claim did not go through" body="Nothing was sent. You can try again." />}
                  {!sentTo ? (
                    <form onSubmit={(e) => (e.preventDefault(), sendCode())} className="space-y-4">
                      <label className="block">
                        <span className="label">Your email</span>
                        <input className="field" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                      </label>
                      <button className="btn-primary w-full" disabled={busy || !email.trim()}>
                        {busy ? <Spinner className="h-5 w-5" /> : 'Send me a code'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => (e.preventDefault(), verify())} className="space-y-4">
                      <SentNotice to={sentTo} />
                      <OtpInput id="giveaway-otp" value={otp} onChange={setOtp} autoFocus />
                      <button className="btn-primary w-full" disabled={busy || otp.length < 6}>
                        {busy ? <Spinner className="h-5 w-5" /> : 'Verify'}
                      </button>
                      <button type="button" className="w-full text-sm font-bold text-ink-soft underline" onClick={() => (setSentTo(''), setOtp(''))}>
                        Use a different email
                      </button>
                    </form>
                  )}
                </>
              ) : (
                <form onSubmit={(e) => (e.preventDefault(), submit())} className="space-y-4">
                  <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${view.chains.length}, minmax(0, 1fr))` }} aria-hidden>
                    {view.chains.map((c) => {
                      const on = detected === c;
                      return (
                        <div
                          key={c}
                          className={`relative flex h-20 flex-col items-center justify-center gap-1.5 rounded-md border-[1.5px] text-sm font-bold transition duration-200 ease-brand ${
                            on ? 'scale-[1.03] border-lime-500 bg-lime-100' : detected ? 'border-green-900/10 opacity-45' : 'border-green-900/15 bg-white'
                          }`}
                        >
                          <NetworkIcon id={c} className="h-7 w-7" />
                          {NAMES[c].name}
                          {on && (
                            <span className="absolute -right-1.5 -top-1.5 grid h-6 w-6 animate-pop place-items-center rounded-full bg-lime-500 text-green-900">
                              <Check className="h-3.5 w-3.5" strokeWidth={3} />
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <label className="block">
                    <span className="label">Where should it go?</span>
                    <input className="field font-mono !text-sm" value={address} onChange={(e) => setAddress(e.target.value.trim())} placeholder="Paste your wallet address" aria-invalid={!!address && !valid} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
                  </label>
                  <p role="status" className={`-mt-2 text-sm ${address && !valid ? 'font-bold text-[#9C1D12]' : 'text-ink-soft'}`}>
                    {!address
                      ? `${view.chains.map((c) => NAMES[c].name).join(', ')}: we recognise the network from the address.`
                      : !detected
                        ? 'That does not look like a wallet address.'
                        : !offered
                          ? `${NAMES[detected].name} is not available for this giveaway. Use a Stellar address.`
                          : `${NAMES[detected].name} wallet recognised.`}
                  </p>
                  <button type="button" onClick={paste} className="-mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 hover:underline">
                    <ClipboardPaste className="h-4 w-4" aria-hidden /> Paste address
                  </button>
                  {!offered ? null : chain === 'stellar' ? (
                    <p className="text-xs text-ink-mute">The wallet needs a USDC trustline.</p>
                  ) : (
                    quote && (
                      <p className={`text-xs ${quote.sufficient ? 'text-ink-mute' : 'font-bold text-[#9C1D12]'}`}>
                        {quote.sufficient
                          ? `Circle’s transfer fee is ${quote.feeUsdc} USDC, so you receive about ${quote.netUsdc} USDC.`
                          : 'This share is too small to send there after the transfer fee. Choose Stellar.'}
                      </p>
                    )
                  )}
                  <button className="btn-primary w-full" disabled={busy || !valid || (chain !== 'stellar' && quote?.sufficient === false)}>
                    {busy ? <Spinner className="h-5 w-5" /> : 'Claim my share'}
                  </button>
                </form>
              )}
              <ErrorNote>{error}</ErrorNote>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
