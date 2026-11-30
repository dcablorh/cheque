'use client';

import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ClipboardPaste, ExternalLink, Clock, Lock, X, ShieldCheck, Smartphone, Wallet, XCircle } from 'lucide-react';
import {
  ApiError,
  detectDestinationChain,
  explorerTxUrl,
  fmtDate,
  fmtMoney,
  isDestinationAddress,
  publicApi,
  timeLeft,
  type DestinationChain,
} from '@/lib/api';
import { COUNTRIES, type CountryCode } from '@/lib/countries';
import { ChequePaper, Divider, DotsLoader, ErrorNote, Burst, FailureNote, Illustration, Logo, Marker, NETWORKS, NetworkBadge, NetworkIcon, type NetworkId, SendingAnim, SentNotice, ProcessingRail, Shape, Skeleton, Spinner, SuccessCheck } from '@/components/ui';
import { useWallet, shortAddress } from '@/lib/wallet';
import { OtpInput } from '@/components/Extras';

interface PublicCheque {
  publicCode: string;
  corridor?: CountryCode;
  state: string;
  payee: string;
  payeeFullName?: string | null;
  senderFirstName: string | null;
  amount: string;
  currency: string;
  note: string | null;
  signature?: string | null;
  expiresAt: string;
  createdAt?: string;
}
interface ClaimStatus extends PublicCheque {
  destination: string | null;
  destinationChain?: DestinationChain | null;
  txHash: string | null;
  burnTxHash?: string | null;
  forwardTxHash?: string | null;
  explorerUrl?: string | null;
  stellarRedeemTx?: string | null;
  feeUsdc?: string | null;
  netUsdc?: string | null;
  payoutStatus?: string | null;
  payoutError?: string | null;
  network: string;
  cctpEnabled?: boolean;
  requiresEmailOtp?: boolean;
}

interface PayoutQuote {
  chain: DestinationChain;
  amountUsdc: string;
  feeUsdc: string;
  netUsdc: string;
  includeRecipientSetup: boolean;
  minNetUsdc: string;
  sufficient?: boolean;
}

type Step = 'summary' | 'verify' | 'destination';

const RAILS: { id: DestinationChain; title: string; hint: string; placeholder: string }[] = [
  { id: 'stellar', title: 'USDC wallet', hint: 'Arrives in minutes', placeholder: 'G…' },
  { id: 'base', title: 'Base', hint: 'Arrives in minutes', placeholder: '0x…' },
  { id: 'solana', title: 'Solana', hint: 'Paste your wallet address, not a token account', placeholder: 'Solana wallet address' },
];

const DEAD: Record<string, { title: string; body: string }> = {
  CANCELLED: { title: 'Cheque cancelled', body: 'The sender cancelled this cheque.' },
  EXPIRED: { title: 'Cheque expired', body: 'This cheque was not claimed in time and is being returned to the sender.' },
  REFUNDING: { title: 'Cheque expired', body: 'This cheque was not claimed in time and is being returned to the sender.' },
  REFUNDED: { title: 'Cheque expired', body: 'This cheque was not claimed in time and has been returned to the sender.' },
  FAILED: { title: 'Payout failed', body: 'The mobile money payout did not complete. You can retry.' },
};

function chainLabel(chain?: DestinationChain | null): string {
  if (chain === 'base') return 'Base';
  if (chain === 'solana') return 'Solana';
  return 'USDC wallet';
}

export default function ClaimPage() {
  const { token } = useParams<{ token: string }>();
  const [cheque, setCheque] = useState<ClaimStatus | null>(null);
  const [missing, setMissing] = useState(false);
  const [step, setStep] = useState<Step>('summary');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [chain, setChain] = useState<DestinationChain>('stellar');
  const [address, setAddress] = useState('');
  const [quote, setQuote] = useState<PayoutQuote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [otp, setOtp] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [momoProvider, setMomoProvider] = useState<'MTN' | 'VOD' | 'ATL'>('MTN');
  const [momoPhone, setMomoPhone] = useState('');
  const [momoBusy, setMomoBusy] = useState(false);
  const [momoError, setMomoError] = useState('');
  const [momoDone, setMomoDone] = useState(false);
  const idem = useRef('');
  const { address: walletAddress, connect, busy: walletBusy } = useWallet();

  const refresh = useCallback(async () => {
    try {
      const stored = typeof window !== 'undefined' ? window.sessionStorage.getItem(`claim-session-${token}`) : null;
      const t = sessionToken || stored || '';
      setCheque(
        await publicApi.get<ClaimStatus>(`/claim/${token}/status`, t ? { 'x-claim-session': t } : undefined),
      );
      setLoadError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setMissing(true);
      else setLoadError(e instanceof ApiError ? e.message : 'Could not load this cheque.');
    }
  }, [token, sessionToken]);

  const addressTouched = address.trim().length > 0;
  const addressValid = isDestinationAddress(chain, address);
  const dateLabel = (c: PublicCheque) => (c.createdAt ? fmtDate(c.createdAt) : undefined);

  useEffect(() => {
    idem.current = crypto.randomUUID();
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  // Poll while a payout is in flight.
  useEffect(() => {
    if (!cheque || !['AUTHORIZED', 'SETTLING'].includes(cheque.state)) return;
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [cheque, refresh]);

  // Fetch CCTP payout quote only when we're on the destination step and CCTP is enabled.
  useEffect(() => {
    if (!token || step !== 'destination' || chain === 'stellar' || !cheque?.cctpEnabled) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const q = new URLSearchParams({ chain });
        if (addressValid) q.set('address', address.trim());
        const res = await publicApi.get<PayoutQuote>(`/claim/${token}/payout-quote?${q.toString()}`);
        if (!cancelled) {
          setQuote(res);
          setQuoteError('');
        }
      } catch (e) {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(e instanceof ApiError ? e.message : 'Could not work out the network fee.');
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token, chain, address, addressValid, step, cheque?.cctpEnabled]);

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError('');
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  const redeem = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await publicApi.post(`/claim/${token}/redeem`, {
        destination: { type: 'USDC', chain, accountRef: address.trim() },
        idempotencyKey: idem.current,
        sessionToken: sessionToken || undefined,
      });
      await refresh();
    });
  };

  // The address picks the network: when detection changes, follow it and reset quote state.
  const detectedChain = detectDestinationChain(address);
  useEffect(() => {
    if (!detectedChain || detectedChain === chain) return;
    setChain(detectedChain);
    setQuote(null);
    setError('');
    idem.current = crypto.randomUUID();
  }, [detectedChain, chain]);

  if (missing) return <Shell><Dead art="state-not-found" icon={XCircle} title="Link not valid" body="This cheque link doesn't exist. Check that you copied the whole link." /></Shell>;
  if (!cheque) {
    return (
      <Shell>
        {loadError ? (
          <div className="card animate-rise space-y-4 p-8 text-center">
            <p className="font-semibold">We could not load this cheque.</p>
            <p className="text-sm text-ink-soft">{loadError}</p>
            <button className="btn-primary" onClick={() => { setLoadError(''); refresh(); }}>Try again</button>
          </div>
        ) : (
          <div className="space-y-5" aria-busy="true" aria-label="Loading cheque">
            <Skeleton className="h-[268px] w-full rounded-md" />
            <div className="card space-y-4 p-7">
              <Skeleton className="h-8 w-2/3 rounded-[6px]" />
              <Skeleton className="h-4 w-1/2 rounded-[6px]" />
              <Skeleton className="h-12 w-full rounded-md" />
            </div>
            <div className="flex justify-center"><DotsLoader /></div>
          </div>
        )}
      </Shell>
    );
  }

  const paper = (
    <ChequePaper currency={cheque.currency} amountValue={cheque.amount} amount={fmtMoney(cheque.amount, cheque.currency)} payee={cheque.payeeFullName ?? cheque.payee} from={cheque.senderFirstName} signature={cheque.signature} date={dateLabel(cheque)} note={cheque.note} code={cheque.publicCode} />
  );

  const receiptHref =
    cheque.explorerUrl ??
    (cheque.txHash ? explorerTxUrl(cheque.destinationChain ?? 'stellar', cheque.txHash, cheque.network) : null);
  const receiptLabel =
    (cheque.destinationChain ?? 'stellar') === 'stellar'
      ? 'View receipt'
      : `View receipt on ${chainLabel(cheque.destinationChain)}`;

  if (cheque.state === 'SETTLED' || cheque.state === 'PAID') {
    const net = cheque.netUsdc ? `${cheque.netUsdc} USDC` : fmtMoney(cheque.amount, cheque.currency);
    const toNet: NetworkId | null = cheque.destinationChain ?? 'stellar';
    return (
      <Shell wide>
        {/* the cheque is the hero: big, centred, with the cash falling over it */}
        <div className="relative">
          <Burst />
          <div className="rise-1 mx-auto max-w-[900px] [filter:drop-shadow(0_24px_40px_rgba(11,26,15,.28))]">
            <ChequePaper currency={cheque.currency} amountValue={cheque.amount} amount={fmtMoney(cheque.amount, cheque.currency)} payee={cheque.payeeFullName ?? cheque.payee} from={cheque.senderFirstName} signature={cheque.signature} date={dateLabel(cheque)} note={cheque.note} code={cheque.publicCode} stamp="Paid" />
          </div>
        </div>

        {/* everything else shrinks to one calm strip */}
        <div className="rise-3 mx-auto mt-6 max-w-xl rounded-lg bg-white p-4 sm:p-5" role="status">
          <div className="flex items-center gap-4">
            <SuccessCheck className="h-12 w-12 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold leading-tight">It is yours: {net}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
                {toNet && <NetworkBadge id={toNet} className="!py-0.5 !text-xs" />}
                <span className="font-mono text-xs">{cheque.destination ? `${cheque.destination.slice(0, 6)}…${cheque.destination.slice(-4)}` : ''}</span>
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-green-900/10 pt-3">
            {receiptHref ? (
              <a className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 underline underline-offset-4" target="_blank" rel="noreferrer" href={receiptHref}>
                {receiptLabel} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            ) : <span />}
            <a href="/app" className="btn-dark btn-sm">Send a cheque of your own</a>
          </div>
        </div>
      </Shell>
    );
  }

  if (['AUTHORIZED', 'SETTLING', 'OFFRAMP_PENDING'].includes(cheque.state)) {
    const dest = cheque.destinationChain ?? 'stellar';
    const failed = cheque.payoutStatus === 'FAILED';
    return (
      <Shell>
        {paper}
        <div className="card mt-5 space-y-4 p-6" aria-busy={!failed}>
          {failed ? (
            <FailureNote
              title="Payout needs a manual recovery"
              body={
                <>
                  {cheque.payoutError ?? 'Your money is safe and the payout did not complete.'}
                  <br />
                  Keep this page open — support can complete the payout from here.
                </>
              }
            />
          ) : (
            <>
              <div className="flex flex-col items-center gap-4 text-center">
                <SendingAnim />
                <div>
                  <p className="text-lg font-bold">Sending your money…</p>
                  <p className="text-sm text-ink-soft">This usually takes under a minute. You can keep this page open.</p>
                </div>
              </div>
              <ProcessingRail steps={['Cheque opened', 'On its way', 'Delivered']} active={1} />
            </>
          )}
        </div>
      </Shell>
    );
  }

  if (DEAD[cheque.state]) {
    return <Shell><Dead art={cheque.state === 'PENDING_FUNDING' ? 'state-maintenance' : 'state-error'} icon={cheque.state === 'PENDING_FUNDING' ? Clock : XCircle} {...DEAD[cheque.state]} /></Shell>;
  }

  const cctpAvailable = cheque.cctpEnabled ?? false;
  const requiresOtp = cheque.requiresEmailOtp ?? false;
  const rail = RAILS.find((r) => r.id === chain)!;
  const netTooLow = quote != null && chain !== 'stellar' && quote.sufficient === false;
  const bridgingBlocked = !!detectedChain && detectedChain !== 'stellar' && !cctpAvailable;

  return (
    <Shell>
      <div className="animate-rise space-y-5">
<h1 className="display text-center text-[clamp(34px,8vw,52px)] !leading-[1.1]">          {cheque.senderFirstName ?? 'Someone'} sent you <Marker>{fmtMoney(cheque.amount, cheque.currency)}</Marker>        </h1>
        {paper}
        <p className="flex items-center justify-center gap-2 text-sm font-bold text-ink-mute">
          <Clock className="h-4 w-4" aria-hidden /> {timeLeft(cheque.expiresAt)}
        </p>

        {step === 'summary' && (
          <div className="card space-y-4 p-6">
            <div className="flex gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />
              <p className="text-sm text-ink-soft">
                This cheque is paid in USDC. Claim it, then paste the wallet address where you want the money.
              </p>
            </div>
            <ErrorNote>{error}</ErrorNote>
            <button className="btn-primary sticky bottom-4 z-10 w-full shadow-toast sm:static sm:shadow-none" disabled={busy} onClick={() => run(async () => {
              try {
                const res = await publicApi.post<{ skipped?: boolean; sentTo?: string }>(`/claim/${token}/otp/send`, {});
                if (res.sentTo) setSentTo(res.sentTo);
                if (res.skipped) {
                  setStep('destination');
                  return;
                }
                setOtpSent(true);
                setStep('verify');
              } catch (e) {
                // If email verification isn't configured, fall through to direct claim.
                if (e instanceof ApiError && e.status === 503) setStep('destination');
                else throw e;
              }
            })}>
              {busy && <Spinner />} Claim {fmtMoney(cheque.amount, cheque.currency)}
            </button>
          </div>
        )}

        {step === 'verify' && (
          <form onSubmit={(e) => {
            e.preventDefault();
            return run(async () => {
              const res = await publicApi.post<{ sessionToken: string }>(`/claim/${token}/otp/verify`, { otp: otp.trim() });
              setSessionToken(res.sessionToken);
              try { window.sessionStorage.setItem(`claim-session-${token}`, res.sessionToken); } catch {}
              await refresh();
              setStep('destination');
            });
          }} className="card space-y-5 p-6">
            <div>
              <h2 className="display text-[clamp(28px,4.5vw,36px)]">Verify your email</h2>
              <SentNotice to={sentTo} />
            </div>
            <div>
              <label className="label" htmlFor="otp">Verification code</label>
              <OtpInput id="otp" value={otp} onChange={setOtp} autoFocus />
            </div>
            <ErrorNote>{error}</ErrorNote>
            <button className="btn-primary w-full" disabled={busy || otp.length !== 6}>
              {busy && <Spinner />} Verify
            </button>
            <button type="button" className="w-full text-sm text-ink-mute underline" disabled={busy} onClick={() => run(async () => {
              const again = await publicApi.post<{ sentTo?: string }>(`/claim/${token}/otp/send`, {});
              if (again.sentTo) setSentTo(again.sentTo);
              setOtpSent(true);
            })}>Resend code</button>
          </form>
        )}

        {step === 'destination' && (
          <form onSubmit={redeem} className="card space-y-5 p-6">
            <div>
              <h2 className="display text-[clamp(28px,4.5vw,36px)]">Where should it go?</h2>
              <p className="mt-1 text-sm text-ink-soft">Paste your wallet address. We spot the network for you.</p>
            </div>

            {/* the three networks we pay out to: the one your address belongs to lights up */}
            <div className="grid grid-cols-3 gap-2" role="list" aria-label="Supported networks">
              {(['stellar', 'base', 'solana'] as NetworkId[]).map((id) => {
                const on = detectedChain === id;
                return (
                  <div
                    key={id}
                    role="listitem"
                    className={`relative rounded-md border-[1.5px] px-2 py-3 text-center transition duration-200 ease-brand ${
                      on ? 'scale-[1.03] border-lime-500 bg-lime-100' : detectedChain ? 'border-green-900/10 opacity-45' : 'border-green-900/15 bg-white'
                    }`}
                  >
                    <NetworkIcon id={id} className="mx-auto h-9 w-9" />
                    <p className="mt-1.5 text-sm font-bold">{NETWORKS[id].name}</p>
                    <p className="text-[11px] leading-tight text-ink-mute">{NETWORKS[id].hint}</p>
                    {on && (
                      <span className="absolute -right-1.5 -top-1.5 grid h-6 w-6 animate-pop place-items-center rounded-full bg-lime-500 text-green-900">
                        <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div>
              <label className="label" htmlFor="addr">Wallet address</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
                  {detectedChain ? <NetworkIcon id={detectedChain} className="h-8 w-8 animate-pop" /> : <Wallet className="h-6 w-6 text-moss" aria-hidden />}
                </span>
                <input id="addr" className="field !pl-14 !pr-24 font-mono text-sm" placeholder="Paste address here" spellCheck={false}
                  autoCapitalize="none" autoComplete="off" aria-invalid={addressTouched && !addressValid} aria-describedby="addr-help"
                  value={address} onChange={(e) => setAddress(e.target.value.trim())} />
                <div className="absolute right-2 top-1/2 -translate-y-1/2">
                  {addressTouched ? (
                    <button type="button" aria-label="Clear address" onClick={() => setAddress('')} className="grid h-10 w-10 place-items-center rounded-full text-ink-mute hover:bg-green-900/5">
                      <X className="h-5 w-5" aria-hidden />
                    </button>
                  ) : (
                    <button type="button" onClick={async () => { try { setAddress((await navigator.clipboard.readText()).trim()); } catch { /* clipboard blocked */ } }} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-green-900 px-3 text-sm font-bold text-cream-100 hover:bg-green-700">
                      <ClipboardPaste className="h-4 w-4" aria-hidden /> Paste
                    </button>
                  )}
                </div>
              </div>

              <div id="addr-help" className="mt-2 min-h-[24px] text-sm" aria-live="polite">
                {!addressTouched ? (
                  <span className="text-ink-mute">
                    e.g. <span className="font-mono text-xs">{NETWORKS.stellar.example}</span>, <span className="font-mono text-xs">{NETWORKS.base.example}</span> or <span className="font-mono text-xs">{NETWORKS.solana.example}</span>
                  </span>
                ) : !detectedChain ? (
                  <span className="font-bold text-cedi">That does not look like a wallet address. Check it and try again.</span>
                ) : bridgingBlocked ? (
                  <span className="font-bold text-[#7A5600]">{NETWORKS[detectedChain].name} payouts are not available right now. Use a different wallet address.</span>
                ) : (
                  <span className="flex flex-wrap items-center gap-2 text-ink-soft">
                    <NetworkBadge id={detectedChain} />
                    {detectedChain === 'stellar'
                      ? 'Recognised. It must already be set up to hold USDC.'
                      : detectedChain === 'base'
                        ? 'Recognised. No gas needed: the network fee comes out of the amount.'
                        : 'Recognised. Use your wallet address, not a token account.'}
                  </span>
                )}
              </div>
              {!addressTouched && (walletAddress ? (
                <button type="button" className="mt-2 text-sm font-bold text-brand-700 underline underline-offset-4" onClick={() => setAddress(walletAddress)}>
                  Use my connected wallet ({shortAddress(walletAddress)})
                </button>
              ) : !walletBusy ? (
                <button type="button" className="mt-2 text-sm font-bold text-brand-700 underline underline-offset-4" onClick={connect}>
                  Or connect a wallet
                </button>
              ) : null)}
            </div>

            {quote && (
              <div className="rounded-md bg-cream-100 p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-ink-soft">You will receive</span>
                  <span className="display text-[28px] !leading-none">{chain === 'stellar' ? quote.amountUsdc : quote.netUsdc} USDC</span>
                </div>
                {chain !== 'stellar' && (
                  <p className="mt-2 flex items-center justify-between text-xs text-ink-mute">
                    <span>Network fee{quote.includeRecipientSetup ? ' (includes token account setup)' : ''}</span>
                    <span className="font-bold">{quote.feeUsdc} USDC</span>
                  </p>
                )}
              </div>
            )}
            {quoteError && chain !== 'stellar' && <p className="text-xs font-bold text-cedi">{quoteError}</p>}
            {netTooLow && quote && (
              <p className="text-xs font-bold text-cedi">
                After the network fee this would deliver less than {quote.minNetUsdc} USDC. Try a different wallet address instead.
              </p>
            )}

            {/* Mobile Money off-ramp (Ghana) */}
            <div className="rounded-md border-[1.5px] border-green-900/15 bg-white p-3.5">
              <p className="text-xs font-bold uppercase tracking-[.1em] text-ink-mute">Mobile Money (Ghana)</p>
              <div className="mt-2 space-y-2">
                <select className="field" value={momoProvider} onChange={(e) => setMomoProvider(e.target.value as 'MTN' | 'VOD' | 'ATL')}>
                  <option value="MTN">MTN</option>
                  <option value="VOD">Telecel</option>
                  <option value="ATL">AirtelTigo</option>
                </select>
                <input className="field" placeholder="+233... or 024..." value={momoPhone} onChange={(e) => setMomoPhone(e.target.value)} />
                <button type="button" className="btn-primary w-full" disabled={momoBusy || !momoPhone.trim() || momoDone} onClick={() => run(async () => {
                  setMomoBusy(true);
                  setMomoError('');
                  try {
                    const res = await publicApi.post<{ state: string }>('/offramp/create-order', {
                      chequeToken: token,
                      phoneNumber: momoPhone.trim(),
                      provider: momoProvider,
                    });
                    setMomoDone(true);
                    await refresh();
                  } catch (e) {
                    setMomoError(e instanceof ApiError ? e.message : 'Off-ramp failed.');
                  } finally {
                    setMomoBusy(false);
                  }
                })}>
                  {momoBusy && <Spinner />} {momoDone ? 'Submitted' : 'Claim to Mobile Money'}
                </button>
                {momoError && <p className="text-xs font-bold text-cedi">{momoError}</p>}
              </div>
            </div>

            <ErrorNote>{error}</ErrorNote>
            <button className="btn-primary w-full" disabled={busy || !addressValid || netTooLow || bridgingBlocked}>
              {busy && <Spinner />} {bridgingBlocked ? 'Payout unavailable' : `Get my ${chain === 'stellar' ? fmtMoney(cheque.amount, cheque.currency) : `${quote?.netUsdc ?? ''} USDC`}`}
            </button>
          </form>
        )}
      </div>
    </Shell>
  );
}

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen">
      <div className="on-dark relative overflow-hidden bg-green-900 pb-16 pt-5 text-cream-100 sm:pb-20">
        <Shape name="swoosh-trio" className="absolute -right-40 -top-24 hidden w-[520px] max-w-none opacity-25 sm:block" />
        <div className="relative z-10 mx-auto flex h-10 max-w-xl items-center justify-between px-5">
          <Logo tone="light" />
          <span className="badge bg-green-700 text-lime-500">
            <Lock className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Private link
          </span>
        </div>
        <Divider kind="dark-to-cream" className="absolute inset-x-0 -bottom-[3px]" />
      </div>
      <main className={`mx-auto mt-6 px-5 pb-16 ${wide ? "max-w-3xl" : "max-w-xl"}`}>
        {children}
        <p className="mt-8 text-center text-xs text-ink-mute">sencheq is not a bank. Fees are shown before you confirm.</p>
      </main>
    </div>
  );
}

function Dead({
  icon: Icon,
  title,
  body,
  art = 'state-error',
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
  art?: string;
}) {
  return (
    <div className="card animate-rise space-y-3 p-10 text-center">
      <Illustration name={art} className="mx-auto h-36 w-auto" />
      <span className="sr-only"><Icon /></span>
      <h1 className="display text-[clamp(36px,6vw,52px)]">{title}</h1>
      <p className="mx-auto max-w-sm text-sm text-ink-soft">{body}</p>
    </div>
  );
}
