'use client';

import { FlowMark } from '@/components/art/FlowMark';
import { PaymentModel } from '@/components/art/PaymentModel';
import { TestInbox } from '@/components/TestInbox';

import { WorkspaceNav } from '@/components/Workspace';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronRight, Copy, ExternalLink, LogOut, Mail, MessageCircle, Plus, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import {
  ApiError,
  authed,
  fmtDate,
  fmtMoney,
  platformFee,
  publicApi,
  sanitizeAmount,
  session,
  timeLeft,
  type AppConfig,
  type ChequeDetail,
  type ChequeSummary,
} from '@/lib/api';
import { SignaturePad } from '@/components/SignaturePad';
import { DepositCard } from '@/components/DepositCard';
import { WalletButton } from '@/components/WalletButton';
import { AccountMenu } from '@/components/AccountMenu';
import { shortAddress, useWallet } from '@/lib/wallet';
import {
  ChequePaper,
  DotsLoader,
  EmptyState,
  ErrorNote,
  Illustration,
  Burst,
  ProgressBar,
  Logo,
  Marker,
  PageLoader,
  Shape,
  Skeleton,
  Spinner,
  SentNotice,
  StatusPill,
  SuccessCheck,
  SuccessNote,
  Toast,
} from '@/components/ui';
import { COUNTRIES, COUNTRY_LIST, type CountryCode } from '@/lib/countries';
import { Flag } from '@/components/Flag';
import { OtpInput } from '@/components/Extras';

import { readLinks, saveLink, runWalletTx } from '@/lib/funding';

/**
 * Recipient-facing share messages. One is picked at random when the share panel opens, so every
 * cheque announcement reads a little different. Each takes (payee, sender, amount) and returns
 * the message without the claim link — channels append the link themselves.
 */
const SHARE_LINES = [
  (p: string, s: string, a: string) =>
    `🎉 Hi ${p}! ${s} just sent you a cheque for ${a}. Open the link to claim it — no app, no sign-up, and you choose where the money goes.`,
  (p: string, s: string, a: string) =>
    `✉️ Good news, ${p} — a cheque for ${a} from ${s} is waiting for you. Claiming takes under a minute: open the link and pick where the money lands.`,
  (p: string, s: string, a: string) =>
    `💸 ${s} sent you ${a} by cheque. Open it whenever you're ready and choose where it goes — your wallet, your call.`,
  (p: string, s: string, a: string) =>
    `📮 Something good in the post today, ${p}: a ${a} cheque from ${s}. Tap the link, tell us where to send it, done.`,
];

type View = 'list' | 'new' | { shared: string; depositError?: string };

export default function SenderApp() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    setSignedIn(!!session.get());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const next = new URLSearchParams(location.search).get('next');
    if (next && ['payroll', 'treasury', 'agents'].includes(next)) location.replace('/app/' + next);
  }, [signedIn]);

  if (!ready) return null;
  return signedIn ? (
    <Dashboard onSignOut={() => { session.clear(); setSignedIn(false); }} />
  ) : (
    <SignIn onDone={() => setSignedIn(true)} />
  );
}

/* -------------------------------------------------------------------------- sign in */

function SignIn({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault();
    if (!email.trim()) return setError('Enter a valid email address.');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await publicApi.post('/auth/email/otp/request', { email: email.trim() });
      setStep('code');
      setResendIn(30);
      setNotice(step === 'code' ? 'A new code is on its way.' : '');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const t = await publicApi.post<{ accessToken: string; refreshToken: string; user: { name?: string } }>(
        '/auth/email/otp/verify',
        { email: email.trim(), otp: code, name: name.trim() || undefined }
      );
      session.set({ accessToken: t.accessToken, refreshToken: t.refreshToken, email: email.trim(), name: t.user?.name });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin-shell grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* poster panel */}
      <aside className="on-dark relative hidden overflow-hidden bg-green-900 text-cream-100 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <PaymentModel kind="cheque" className="pointer-events-none absolute -right-10 top-8 h-[42vh] w-[110%] max-w-none object-contain opacity-95" />
        <Link href="/" className="relative justify-self-start" aria-label="sencheq home">
          <Logo tone="light" />
        </Link>
        <div className="relative mt-[30vh] max-w-lg">
          <p className="eyebrow text-lime-300">Send to settled</p>
          <h2 className="display mt-4 text-[clamp(52px,5.6vw,88px)] !leading-[1.0]">
            Your payroll workspace.
          </h2>
          <p className="mt-6 max-w-md text-[17px] leading-relaxed text-cream-100/80">
            Write a cheque, send the link on any chat app. Your recipient needs no account and no app. They open it and
            choose where the money goes.
          </p>
          <ul className="mt-7 grid gap-2 text-[15px] text-cream-100/80">
            {['Fees shown before you confirm', 'Any Stellar, Base or Solana wallet', 'Cancel any time before it is claimed'].map((line) => (
              <li key={line} className="flex items-center gap-2.5">
                <Check className="h-4 w-4 shrink-0 text-lime-400" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-cream-100/70">sencheq is not a bank. Fees are shown before you confirm.</p>
      </aside>

      {/* form column */}
      <div className="relative flex min-h-screen flex-col justify-center px-5 py-10 sm:px-10">
        <div className="mx-auto w-full max-w-md">
          <div className="flex items-center justify-between lg:hidden">
            <Link href="/">
              <Logo />
            </Link>
          </div>
          <Link
            href="/"
            className="mt-6 inline-flex items-center gap-1.5 text-sm text-ink-soft transition hover:text-ink lg:mt-0"
          >
            ← Back to home
          </Link>

          <span className="pill-tag mt-8 inline-flex">{step === 'email' ? 'Sign in' : 'Verify'}</span>
          <h1 className="display mt-4 text-[clamp(38px,6vw,60px)]"><FlowMark name={step === 'email' ? 'signin' : 'verify'} /> {step === 'email' ? 'Welcome back.'  : 'Enter your code.'}</h1>
{step === 'email' ? (            <p className="mt-3 text-ink-soft">Sign in with your email. We will send you a one-time code.</p>          ) : (            <div className="mt-5"><SentNotice to={email} again={!!notice} /></div>          )}

          <TestInbox />
          {step === 'email' ? (
            <form onSubmit={requestCode} className="mt-8 space-y-5">
              <div>
                <label className="label" htmlFor="email">Email address</label>
                <input id="email" className="field" type="email" autoComplete="email" placeholder="you@example.com"
                  value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              </div>
              <ErrorNote>{error}</ErrorNote>
              <button className="btn-primary w-full" disabled={busy || !email.trim()}>
                {busy && <Spinner />} Send code
              </button>
            </form>
          ) : (
            <form onSubmit={verify} className="mt-8 space-y-5">
              <div>
                <label className="label" htmlFor="code">6-digit code</label>
                <OtpInput id="code" value={code} onChange={setCode} autoFocus />
              </div>
              <div>
                <label className="label" htmlFor="name">Your name <span className="font-normal normal-case text-ink-mute">(first time only)</span></label>
                <input id="name" className="field" placeholder="Ama Owusu" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <ErrorNote>{error}</ErrorNote>
              <button className="btn-primary w-full" disabled={busy || code.length !== 6}>
                {busy && <Spinner />} Verify and continue
              </button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="text-ink-soft underline underline-offset-4 disabled:no-underline disabled:opacity-50"
                  onClick={() => { setStep('email'); setCode(''); setError(''); setNotice(''); }}>
                  Use a different email
                </button>
                <button type="button" className="text-ink-soft underline underline-offset-4 disabled:no-underline disabled:opacity-50"
                  onClick={() => requestCode()} disabled={busy || resendIn > 0}>
                  {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}

/* -------------------------------------------------------------------------- dashboard */

function Dashboard({ onSignOut }: { onSignOut: () => void }) {
  const [view, setView] = useState<View>('list');
  const [cheques, setCheques] = useState<ChequeSummary[] | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  // Only a shortcut: the admin area still asks for the admin password.
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    authed<{ isAdmin?: boolean }>('/me')
      .then((me) => setIsAdmin(!!me.isAdmin))
      .catch(() => undefined);
  }, []);
  const [error, setError] = useState('');
  const s = session.get();

  const load = useCallback(async () => {
    try {
      const r = await authed<{ cheques: ChequeSummary[] }>('/cheques');
      setCheques(r.cheques);
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onSignOut();
      setError(e instanceof ApiError ? e.message : 'Could not load cheques.');
    }
  }, [onSignOut]);

  useEffect(() => {
    load();
    publicApi.get<AppConfig>('/config').then(setConfig).catch(() => undefined);
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  const shared = typeof view === 'object' ? cheques?.find((c) => c.id === view.shared) : undefined;

  return (
    <main className="cheques-shell mx-auto max-w-5xl px-4 pb-28 pt-5 sm:px-5 sm:pb-20 sm:pt-6">
      <header className="app-bar">
        <Link href="/" className="shrink-0" aria-label="sencheq home"><Logo /></Link>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <WalletButton />
          {isAdmin && (
            <Link href="/admin" className="inline-flex h-11 animate-rise items-center gap-2 rounded-full bg-green-900 px-4 text-sm font-bold text-lime-400 transition hover:bg-green-700">
              <ShieldCheck className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Admin</span>
              <span className="sr-only sm:hidden">Admin dashboard</span>
            </Link>
          )}
          <AccountMenu name={s?.name} email={s?.email} isAdmin={isAdmin} onSignOut={onSignOut} />
        </div>
      </header>
      <WorkspaceNav active="cheques" />

      {config && (!config.chainEnabled || !config.corridors.length) && (
        <p className="mt-6 rounded-md bg-warning-100 px-4 py-3 text-sm text-[#5c4300]">
          Sending is switched off right now, so new cheques cannot be issued. Please try again later.
        </p>
      )}

      {view === 'new' && config && config.corridors.length > 0 && (
        <NewCheque
          config={config}
          onCancel={() => setView('list')}
          onCreated={(id, depositError) => {
            load();
            setView({ shared: id, depositError });
          }}
        />
      )}

      {typeof view === 'object' && (
        <SharePanel
          cheque={shared}
          id={view.shared}
          initialError={view.depositError}
          onRefresh={load}
          onBack={() => setView('list')}
        />
      )}

      {view === 'list' && (
        <>
          <div className="mt-8 flex flex-col gap-4 sm:mt-10 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow text-brand-700">Hi {(s?.name ?? 'there').split(' ')[0]}</p>
              <h1 className="display mt-1 text-[clamp(40px,6vw,60px)]">Your cheques</h1>
              <p className="mt-1 text-sm text-ink-soft">Everything you have sent, and where it stands.</p>
            </div>
            <button className="btn-primary hidden sm:inline-flex" onClick={() => setView('new')} disabled={!config?.chainEnabled || !config.corridors.length}>
              <Plus className="h-4 w-4" /> New cheque
            </button>
          </div>

          {cheques && cheques.length > 0 && (
            <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-4">
              {[
                { k: 'Waiting', v: cheques.filter((c) => ['ACTIVE', 'CLAIMING', 'PENDING_FUNDING'].includes(c.state)).length, cls: 'bg-lime-500 text-green-900' },
                { k: 'Paid', v: cheques.filter((c) => c.state === 'SETTLED').length, cls: 'bg-green-900 text-cream-100' },
                { k: 'All cheques', v: cheques.length, cls: 'bg-white border border-[color:var(--hairline)]' },
              ].map((t) => (
                <div key={t.k} className={`rounded-lg px-4 py-3 sm:px-5 sm:py-4 ${t.cls}`}>
                  <p className="display text-[34px] !leading-none tabular-nums sm:text-[44px]">{t.v}</p>
                  <p className="mt-1 text-xs font-bold opacity-80 sm:text-sm">{t.k}</p>
                </div>
              ))}
            </div>
          )}

          <div className="mt-6 space-y-3">
            <ErrorNote>{error}</ErrorNote>
            {cheques === null && !error && (
              <div className="space-y-3" aria-busy="true" aria-label="Loading cheques">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-[76px] w-full rounded-lg" />
                ))}
                <div className="flex justify-center pt-4"><DotsLoader /></div>
              </div>
            )}
            {cheques?.length === 0 && (
              <div className="card">
                <EmptyState
                  art="transactions"
                  title="No cheques yet"
                  body="Write your first cheque. It takes under a minute."
                  action={
                    <button className="btn-primary" onClick={() => setView('new')} disabled={!config?.chainEnabled || !config.corridors.length}>
                      <Plus className="h-5 w-5" aria-hidden /> New cheque
                    </button>
                  }
                />
              </div>
            )}
            {cheques?.map((c) => {
              const tone = ['ACTIVE', 'CLAIMING'].includes(c.state)
                ? 'bg-lime-500 text-green-900'
                : c.state === 'SETTLED'
                  ? 'bg-green-900 text-lime-500'
                  : ['CANCELLED', 'EXPIRED', 'REFUNDED', 'REFUNDING'].includes(c.state)
                    ? 'bg-cream-200 text-ink-mute'
                    : 'bg-warning-100 text-[#7A5600]';
              return (
                <button key={c.id} onClick={() => setView({ shared: c.id })}
                  className="card group flex w-full flex-wrap items-center gap-x-4 gap-y-3 p-4 text-left transition duration-200 ease-brand hover:-translate-y-0.5 hover:border-green-900/30 sm:flex-nowrap sm:p-5">
                  <span aria-hidden className={`display grid h-12 w-12 shrink-0 place-items-center rounded-full text-[22px] !leading-none ${tone}`}>
                    {c.payeeName.trim().charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1 basis-[calc(100%-4rem)] sm:basis-auto">
                    <p className="truncate display text-[28px]">{c.payeeName}</p>
                    <p className="mt-1 truncate font-mono text-xs text-ink-mute">
                      {c.publicCode} · {['ACTIVE', 'CLAIMING'].includes(c.state) ? timeLeft(c.expiresAt) : fmtDate(c.createdAt)}
                    </p>
                  </div>
                  <StatusPill state={c.state} />
                  <p className="ml-auto text-right display text-[32px] tabular-nums sm:ml-0 sm:min-w-24">{fmtMoney(c.amount, c.currency)}</p>
                  <ChevronRight className="hidden h-4 w-4 text-ink-mute transition duration-200 group-hover:translate-x-1 sm:block" aria-hidden />
                </button>
              );
            })}
          </div>
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:hidden">
            <button className="btn-primary pointer-events-auto w-full shadow-toast" onClick={() => setView('new')} disabled={!config?.chainEnabled || !config.corridors.length}>
              <Plus className="h-5 w-5" aria-hidden /> New cheque
            </button>
          </div>
        </>
      )}
    </main>
  );
}

/* -------------------------------------------------------------------------- new cheque */

const EXPIRIES = [
  { h: 24, label: '24 hours' },
  { h: 48, label: '48 hours' },
  { h: 168, label: '7 days' },
];

function NewCheque({
  config,
  onCancel,
  onCreated,
}: {
  config: AppConfig;
  onCancel: () => void;
  onCreated: (id: string, depositError?: string) => void;
}) {
  const [corridor, setCorridor] = useState<CountryCode>(config.corridors[0]?.code ?? 'GH');
  const [name, setName] = useState('');
  const [payeeEmail, setPayeeEmail] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const [depositOk, setDepositOk] = useState(false);
  const { address, sign } = useWallet();
  const [chequeNo] = useState(() => {
    const cs = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    return 'CHQ-' + Array.from({ length: 6 }, () => cs[Math.floor(Math.random() * cs.length)]).join('');
  });
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const [hours, setHours] = useState(48);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const country = COUNTRIES[corridor];
  const limits = config.corridors.find((x) => x.code === corridor) ?? config.corridors[0];
  const amt = Number(amount);
  const maxFee = (config.feeMaxUsdc ?? 0) * Number(limits?.perUsdc ?? 0);
  const fee = useMemo(() => platformFee(amt, config.feeBps, maxFee), [amt, config.feeBps, maxFee]);
  const outOfRange = !!limits && amt > 0 && (amt < limits.minAmount || amt > limits.maxAmount);
  const valid = name.trim().length >= 2 && !!limits && amt >= limits.minAmount && amt <= limits.maxAmount && depositOk;
  // Tell the sender what is still missing, instead of leaving a silently disabled button.
  const missing: string[] = [];
  if (name.trim().length < 2) missing.push('recipient name');
  if (!limits || amt <= 0) missing.push('amount');
  else if (outOfRange) missing.push('an amount within the limits');
  if (config.walletFunding && !depositOk) missing.push('a USDC wallet with enough funds');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await authed<{ id: string; claimUrl: string }>('/cheques', {
        method: 'POST',
        body: JSON.stringify({
          payeeName: name.trim(),
          payeeEmail: payeeEmail.trim() || undefined,
          corridor,
          amount: amt,
          note: note.trim() || undefined,
          signature: signature ?? undefined,
          publicCode: chequeNo,
          funderAddress: config.walletFunding ? address ?? undefined : undefined,
          expiryHours: hours,
        }),
      });
      saveLink(r.id, r.claimUrl);
      let depositError: string | undefined;
      if (config.walletFunding && address) {
        try {
          await runWalletTx(r.id, 'create', sign);
        } catch (err) {
          // The cheque exists; the share screen offers "Deposit now" to retry.
          depositError =
            err instanceof ApiError
              ? err.message
              : (err as Error)?.message || 'Wallet deposit was not completed. Click "Deposit now" below to finish funding.';
        }
      }
      onCreated(r.id, depositError);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  // 16px on phones so iOS does not zoom when a field is focused; 14px from sm up.
  const input = '';
  return (
    <form onSubmit={submit} className="mt-6 animate-rise space-y-5">
      <div>
        <h1 className="display text-[clamp(36px,6vw,52px)]">New cheque</h1>
        <p className="mt-1 text-sm text-ink-soft">Write it, share the link. Whoever holds the link can claim it.</p>
      </div>

      <ChequePaper currency={country.currency} amountValue={amt || 0} amount={fmtMoney(amt || 0, country.currency)} payee={name.trim() || 'Recipient name'} note={note.trim() || null}
        from={session.get()?.name ?? 'You'} code={chequeNo} date={today} signature={signature} />

      <div className="card space-y-6 p-4 sm:p-6">
        <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label className="label !mb-1.5" htmlFor="corridor">Sending to</label>
          <div className="relative">
            <Flag
              round
              code={corridor}
              title={country.name}
              className="pointer-events-none absolute left-3.5 top-1/2 h-6 w-6 -translate-y-1/2"
            />
            <select id="corridor" className={`field ${input} !pl-12`} value={corridor}
              onChange={(e) => { setCorridor(e.target.value as CountryCode); setAmount(''); }}>
              {config.corridors.map((x) => (
                <option key={x.code} value={x.code}>{x.name} · {x.currency}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="label !mb-1.5" htmlFor="payee">Recipient name</label>
          <input id="payee" className={`field ${input}`} placeholder="Kojo Mensah" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>

        <div>
          <label className="label !mb-1.5" htmlFor="payeeEmail">Recipient email <span className="font-normal normal-case text-ink-mute">(for claim alert)</span></label>
          <input id="payeeEmail" className={`field ${input}`} type="email" placeholder="kojo@example.com" value={payeeEmail} onChange={(e) => setPayeeEmail(e.target.value)} />
        </div>

        <div>
          <label className="label !mb-1.5" htmlFor="amount">Amount ({country.currency})</label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-mute">{country.symbol}</span>
            <input id="amount" className={`field ${input} !pl-9 tabular-nums`} inputMode="decimal" aria-invalid={outOfRange} aria-describedby="amount-help" autoComplete="off" placeholder="0.00"
              value={amount} onChange={(e) => setAmount(sanitizeAmount(e.target.value))} />
          </div>
          {limits && (
            <p id="amount-help" className={`mt-1.5 text-xs ${outOfRange ? 'font-semibold text-cedi' : 'text-ink-mute'}`}>
              {outOfRange
                ? amt > limits.maxAmount
                  ? `Too high: the most you can send is ${fmtMoney(limits.maxAmount, country.currency)}.`
                  : `Too low: the least you can send is ${fmtMoney(limits.minAmount, country.currency)}.`
                : `${fmtMoney(limits.minAmount, country.currency)} to ${fmtMoney(limits.maxAmount, country.currency)}`}
            </p>
          )}
        </div>

        <div>
          <label className="label !mb-1.5" htmlFor="note">Note <span className="font-normal normal-case">(optional)</span></label>
          <input id="note" className={`field ${input}`} maxLength={80} placeholder="For rent" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <div>
          <span className="label !mb-1.5">Expires after</span>
          <div className="flex gap-2">
            {EXPIRIES.map((x) => (
              <button type="button" key={x.h} onClick={() => setHours(x.h)} aria-pressed={hours === x.h}
                className={`min-h-[40px] flex-1 rounded-full border-[1.5px] px-3 py-2 text-sm font-bold transition duration-150 ${hours === x.h ? 'border-green-900 bg-green-900 text-lime-500' : 'border-green-900/15 bg-white text-ink-soft hover:border-green-900/35'}`}>
                {x.label}
              </button>
            ))}
          </div>
        </div>
        </div>
        <div className="border-t border-green-900/10 pt-5">
          <span className="label !mb-1.5">Your signature <span className="font-normal text-ink-mute">(optional, it appears on the cheque)</span></span>
          <div className="relative overflow-hidden rounded-md border-[1.5px] border-green-900/15 bg-white">
            <SignaturePad onChange={setSignature} className="h-36 sm:h-40" hint="Draw your signature here" />
          </div>
        </div>
      </div>

      {limits && (
        <DepositCard
          config={config}
          corridor={limits}
          amount={amt || 0}
          fee={fee}
          onAmountChange={(v) => setAmount(v > 0 ? String(v) : '')}
          onReady={setDepositOk}
        />
      )}

      <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-green-900/10 bg-cream-100 px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <p className="w-full text-xs text-ink-mute sm:w-auto sm:max-w-xs text-ink-mute">
          {!valid && !busy && missing.length > 0
            ? `To issue, add ${missing.join(', ')}.`
            : 'Unclaimed cheques are refunded to the depositing wallet when they expire.'}
        </p>
        <div className="flex w-full gap-3 sm:w-auto">
          <button type="button" className="btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="btn-primary flex-1 sm:flex-none" disabled={!valid || busy}>
            {busy ? <Spinner /> : <Send className="h-4 w-4" />} {busy ? 'Issuing…' : 'Issue cheque'}
          </button>
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </form>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${bold ? 'font-semibold text-ink' : 'text-ink-soft'}`}>
      <span>{k}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
}

/* -------------------------------------------------------------------------- share / detail */

function SharePanel({
  cheque,
  id,
  initialError,
  onRefresh,
  onBack,
}: {
  cheque?: ChequeSummary;
  id: string;
  initialError?: string;
  onRefresh: () => void;
  onBack: () => void;
}) {
  const { address, sign } = useWallet();
  const [url, setUrl] = useState<string>();
  const [detail, setDetail] = useState<ChequeDetail | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError ?? '');

  useEffect(() => setUrl(readLinks()[id]), [id]);
  useEffect(() => {
    setError(initialError ?? '');
  }, [initialError, id]);
  useEffect(() => {
    let live = true;
    authed<ChequeDetail>(`/cheques/${id}`)
      .then((d) => live && setDetail(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, cheque?.state]);

  if (!cheque) return <PageLoader label="Loading your cheque" />;

  const live = cheque.state === 'ACTIVE';
  const walletMismatch = !!cheque.funderAddress && !!address && address !== cheque.funderAddress;
  const needsWalletConnect = !!cheque.funderAddress && !address;
  const payeeEmail = detail?.payeeEmail ?? cheque.payeeEmail ?? null;
  const payout = detail?.payout ?? null;
  const payeeFirst = cheque.payeeName.split(' ')[0];
  const senderFirst = session.get()?.name?.trim().split(' ')[0] || 'Someone';
  const amountLabel = fmtMoney(cheque.amount, cheque.currency);
  // Picked once per mount; the panel only renders after `url` resolves, so no SSR mismatch.
  const [shareLine] = useState(() => SHARE_LINES[Math.floor(Math.random() * SHARE_LINES.length)]);
  const shareText = url ? shareLine(payeeFirst, senderFirst, amountLabel) : '';
  const allShares = url && shareText
    ? [
        {
          label: 'WhatsApp',
          href: `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${url}`)}`,
          icon: MessageCircle,
        },
        {
          label: 'Telegram',
          href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(
            `${shareText}\n`
          )}`,
          icon: Send,
        },
        {
          label: 'Email',
          href: `mailto:?subject=${encodeURIComponent(`${amountLabel} cheque from ${senderFirst}`)}&body=${encodeURIComponent(
            `${shareText}\n\n${url}\n\nSent with sencheq — if you can send a message, you can send money.`
          )}`,
          icon: Mail,
        },
      ]
    : [];
  const primaryShare = allShares[0];
  const otherShares = allShares.slice(1);

  async function copy() {
    if (!url) return;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard can be blocked (insecure origin, permissions). Let them select the text instead.
      setCopyFailed(true);
    }
  }

  async function depositNow() {
    setBusy(true);
    setError('');
    try {
      await runWalletTx(id, 'create', sign);
      onRefresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message || 'Deposit failed.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    const isUnfunded = cheque?.state === 'PENDING_FUNDING';
    if (!confirm(isUnfunded ? 'Discard this unfunded cheque?' : 'Cancel this cheque and refund it?')) return;
    setBusy(true);
    setError('');
    try {
      if (cheque?.funderAddress && !isUnfunded) await runWalletTx(id, 'cancel', sign);
      else await authed(`/cheques/${id}/cancel`, { method: 'POST' });
      onRefresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message || 'Could not cancel.');
    } finally {
      setBusy(false);
    }
  }

  const destLabel = payout?.destChain === 'base' ? 'Base' : payout?.destChain === 'solana' ? 'Solana' : '';

  return (
    <div className="mt-8 animate-rise">
      <button onClick={onBack} className="mb-4 text-sm font-semibold text-ink-soft hover:text-ink">← All cheques</button>
      <ChequePaper currency={cheque.currency} amountValue={cheque.amount} date={fmtDate(cheque.createdAt)} amount={fmtMoney(cheque.amount, cheque.currency)} payee={cheque.payeeName} note={cheque.note} signature={cheque.signature} code={cheque.publicCode}
        stamp={cheque.state === 'SETTLED' ? 'Paid' : cheque.state === 'CANCELLED' ? 'Void' : undefined}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <StatusPill state={cheque.state} />
            <span className="text-ink-soft">
              {['ACTIVE', 'CLAIMING'].includes(cheque.state) ? timeLeft(cheque.expiresAt) : ''}
            </span>
          </div>
        } />

      {cheque.state === 'PENDING_FUNDING' && cheque.funderAddress && (
        <div className="mt-4 space-y-3 rounded-md bg-warning-100 px-4 py-3 text-sm text-[#5c4300]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {needsWalletConnect
                ? `Connect wallet ${shortAddress(cheque.funderAddress)} to approve the USDC deposit.`
                : walletMismatch
                  ? `Wrong wallet connected. Switch to ${shortAddress(cheque.funderAddress)} to deposit.`
                  : 'Waiting for your USDC deposit. Approve it in your wallet to activate this cheque.'}
            </span>
            <div className="flex items-center gap-2">
              {needsWalletConnect ? (
                <WalletButton />
              ) : (
                <button type="button" className="btn-primary !py-2" onClick={depositNow} disabled={busy || walletMismatch}>
                  {busy && <Spinner />} Deposit now
                </button>
              )}
              <button type="button" className="btn-ghost !py-2" onClick={cancel} disabled={busy}>
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
      {cheque.state === 'PENDING_FUNDING' && !cheque.funderAddress && (
<div className="mt-4 rounded-md bg-warning-100 px-4 py-4 text-[#5c4300]">          <p className="text-sm font-bold">Securing your funds. This usually takes a few seconds.</p>          <ProgressBar className="mt-3 !bg-white/60" />        </div>
      )}

      {payeeEmail && ['PENDING_FUNDING', 'ACTIVE'].includes(cheque.state) && (
        <p className="mt-4 flex items-center gap-2 rounded-md border border-sage/60 bg-paper px-4 py-2.5 text-xs text-ink-soft">
          <Mail className="h-3.5 w-3.5 shrink-0 text-brand-700" />
          {cheque.state === 'ACTIVE'
            ? `Claim alert queued for ${payeeEmail}. They will verify this email before claiming.`
            : `Claim alert will be emailed to ${payeeEmail} as soon as funding confirms.`}
        </p>
      )}

      {live && (
        <div className="card mt-5 space-y-4 p-6">
          <div>
            <div className="flex items-center gap-4"><SuccessCheck className="h-14 w-14 shrink-0" /><div><p className="eyebrow text-brand-700">Cheque issued</p><h2 className="display text-[clamp(28px,4.5vw,36px)]">Send it to {cheque.payeeName.split(' ')[0]}</h2></div></div>
            <p className="mt-1 text-sm text-ink-soft">Share the claim link. Whoever holds this link can claim the money, so send it only to them.</p>
          </div>
          {url ? (
            <>
              <div className="flex items-center gap-2 rounded-md border border-ink/10 bg-paper px-3 py-2">
                <code className="min-w-0 flex-1 truncate text-sm" title={url}>{url}</code>
                <button onClick={copy} className="btn-ghost !px-3 !py-2" aria-label={copied ? 'Link copied' : 'Copy claim link'} title="Copy link">
                  {copied ? <Check className="h-4 w-4 text-brand-700" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              {copyFailed && <p className="text-xs text-cedi">Could not copy automatically. Select the link above and copy it.</p>}
              {primaryShare && (
                <a href={primaryShare.href} target="_blank" rel="noreferrer" className="btn-primary w-full">
                  <primaryShare.icon className="h-4 w-4" /> Send on {primaryShare.label}
                </a>
              )}
              <div className="grid grid-cols-2 gap-3">
                {otherShares.map((s) => (
                  <a key={s.label} href={s.href} target="_blank" rel="noreferrer" className="btn-ghost w-full">
                    <s.icon className="h-4 w-4" /> {s.label}
                  </a>
                ))}
              </div>
            </>
          ) : (
            <p className="rounded-md bg-paper px-4 py-3 text-sm text-ink-soft">
              The claim link is only shown once, on the device that created this cheque, and isn&apos;t available here.
            </p>
          )}
        </div>
      )}

      <ErrorNote>{error}</ErrorNote>
      {live && (
        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          {walletMismatch && (
            <span className="text-xs text-cedi">Connect {shortAddress(cheque.funderAddress!)} to cancel.</span>
          )}
          {needsWalletConnect ? (
            <WalletButton />
          ) : (
            <button className="btn-danger" onClick={cancel} disabled={busy || walletMismatch}>{busy && <Spinner />} Cancel & refund</button>
          )}
        </div>
      )}
      {cheque.state === 'SETTLED' && (
        <div className="relative mt-5">
          <Burst notes={12} coins={7} />
          <div className="card space-y-3 p-6 text-center" role="status">
            <SuccessCheck className="mx-auto h-20 w-20" />
            <p className="eyebrow text-brand-700">Delivered</p>
            <h2 className="display text-[clamp(30px,6vw,44px)] !leading-none">{cheque.payeeName} has been paid</h2>
            <p className="mx-auto max-w-sm text-sm text-ink-soft">
              {fmtMoney(cheque.amount, cheque.currency)} reached {cheque.payeeName.split(' ')[0]}{payout && destLabel ? ` on ${destLabel}` : ''}. Nothing more for you to do.
            </p>
            {payout?.explorerUrl && (
              <a href={payout.explorerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 underline underline-offset-4">
                View receipt <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            )}
          </div>
        </div>
      )}
      {['CANCELLED', 'EXPIRED', 'REFUNDING', 'REFUNDED'].includes(cheque.state) && (
        <div className="card mt-5 p-6 text-center" role="status">
          <Illustration name="state-empty-transactions" className="mx-auto h-32 w-auto" />
          <h2 className="display mt-2 text-[clamp(28px,5vw,36px)]">{cheque.state === 'CANCELLED' ? 'Cheque cancelled' : cheque.state === 'REFUNDED' ? 'Money returned' : 'Coming back to you'}</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">
            {cheque.state === 'CANCELLED'
              ? 'You cancelled this cheque. The money is on its way back to you.'
              : cheque.state === 'REFUNDED'
                ? 'This cheque was not claimed in time, so the full amount has been returned to you.'
                : 'This cheque was not claimed in time. The money is being returned to you now.'}
          </p>
        </div>
      )}
      <p className="mt-6 text-center text-xs text-ink-mute">
        <button onClick={onRefresh} className="inline-flex items-center gap-1 underline"><RefreshCw className="h-3 w-3" />Refresh</button>
      </p>
      {copied && <Toast>Link copied</Toast>}
    </div>
  );
}