import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CircleCheck,
  Lock,
  MessageCircle,
  Plus,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Smartphone,
  Wallet,
  Zap,
} from 'lucide-react';
import { ChequePaper, CorridorMap, Divider, Illustration, Logo, Marker, NetworkBadge, Shape, type NetworkId } from '@/components/ui';
import { Flag } from '@/components/Flag';
import { Reveal } from '@/components/Reveal';
import { MobileDock } from '@/components/MobileDock';
import { ControlDemo, CountUp, ScrollBar } from '@/components/Extras';

const CHANNELS = ['WhatsApp', 'Telegram', 'Instagram', 'Messenger', 'iMessage', 'SMS', 'Email'];

const STEPS = [
  {
    n: '01',
    title: 'Write the cheque',
    body: 'The recipient’s name and an amount in cedis, naira or US dollars. You see the exact total before you send.',
  },
  {
    n: '02',
    title: 'Send the link',
    body: 'Paste it into any chat. If you can message them, you can pay them. Nothing for them to install.',
  },
  {
    n: '03',
    title: 'They open it',
    body: 'Whoever holds the link can claim the cheque. They see the amount and choose where the money goes.',
  },
  {
    n: '04',
    title: 'They cash it',
    body: 'The money goes to the USDC wallet they choose, wherever they live, in minutes. Local cash-out is coming country by country.',
  },
];

/**
 * Claiming works anywhere: the money lands in a USDC wallet, which has no borders. These are
 * just a sample of places for the ticker; the list is not a limit.
 */
const ANYWHERE = [
  { code: 'GH', name: 'Ghana' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'US', name: 'United States' },
  { code: 'KE', name: 'Kenya' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'PH', name: 'Philippines' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'IN', name: 'India' },
  { code: 'BR', name: 'Brazil' },
  { code: 'EU', name: 'Europe' },
  { code: 'CA', name: 'Canada' },
];

/** Local cash-out (mobile money, bank) is coming country by country. First in line: */
const CASHOUT_SOON = [
  { code: 'GH', name: 'Ghana', local: 'Mobile Money', note: 'MTN, Telecel and AT' },
  { code: 'NG', name: 'Nigeria', local: 'Bank transfer', note: 'Any Nigerian bank account' },
  { code: 'US', name: 'United States', local: 'Bank transfer (ACH)', note: 'Routing and account number' },
];

const FEATURES = [
  {
    icon: MessageCircle, art: "feature-send-money",
    title: 'Works in any chat',
    body: 'A cheque is a link. Send it on WhatsApp, Telegram, Instagram, iMessage, SMS or email.',
  },
  {
    icon: Smartphone, art: "feature-global",
    title: 'No app, no account',
    body: 'Your recipient needs the link and a minute. There is nothing to sign up for.',
  },
  {
    icon: ShieldCheck, art: "feature-secure",
    title: 'The link is the key',
    body: 'Each link is a long random secret that cannot be guessed. Send it only to the person it is for.',
  },
  {
    icon: Lock, art: "feature-cards",
    title: 'Money set aside',
    body: 'The moment you issue the cheque, the money is set aside for it. Nobody can spend it but the person who claims.',
  },
  {
    icon: RotateCcw, art: "feature-rates",
    title: 'Unclaimed comes back',
    body: 'Every cheque has an expiry. If nobody claims it in time, it comes back to you automatically.',
  },
  {
    icon: Zap, art: "feature-fast",
    title: 'Arrives in minutes',
    body: 'No multi-day waits and no middle banks taking a cut.',
  },
];

const FAQ = [
  {
    q: 'Does my recipient need an account or an app?',
    a: 'No. They open the link and choose where the money goes. That is all.',
  },
  {
    q: 'Which countries can I send to?',
    a: 'Any country. If your recipient has a USDC wallet on Stellar, Base or Solana, they can claim it wherever they live. You write the cheque in Ghanaian cedis, Nigerian naira or US dollars today.',
  },
  {
    q: 'How does the recipient receive the money?',
    a: 'Today they receive USDC in their own wallet, in any country. Local cash-out is coming soon, starting with Mobile Money in Ghana and bank accounts in Nigeria and the US. The claim page shows what is available.',
  },
  {
    q: 'What if I send the cheque to the wrong person?',
    a: 'You can cancel and get your money back any time before the recipient starts claiming it. After that, it is on its way to whoever claimed it.',
  },
  {
    q: 'What if it is never claimed?',
    a: 'Every cheque has an expiry (24 hours, 48 hours or 7 days, you choose). If it is still unclaimed when it expires, the money comes back to you automatically.',
  },
  {
    q: 'Can I add a note or my signature?',
    a: 'Yes. Add a short note and draw your signature, and both appear on the cheque your recipient opens.',
  },
  {
    q: 'Is the link safe to share in a group chat?',
    a: 'Only share it with the person it is for. Anyone who holds the link can claim the cheque, so keep it out of public groups.',
  },
];

/** Circle-cropped flag chip, per the brand kit. */
function FlagDot({ code, name, size = 32 }: { code: string; name: string; size?: number }) {
  return <Flag round code={code} title={name} className={size > 32 ? 'h-12 w-12' : 'h-8 w-8'} />;
}

function SectionHead({ eyebrow, title, light }: { eyebrow: string; title: React.ReactNode; light?: boolean }) {
  return (
    <Reveal>
      <p className={`eyebrow ${light ? 'text-lime-500' : 'text-brand-700'}`}>{eyebrow}</p>
      <h2 className="display mt-4 text-[clamp(38px,7vw,84px)]">{title}</h2>
    </Reveal>
  );
}

/** Tiny product mock for each step, so the steps show the thing rather than describe it. */
function StepVisual({ i }: { i: number }) {
  if (i === 0)
    return (
      <div className="w-full max-w-[210px] space-y-2 rounded-md bg-white p-3 shadow-[0_0_0_1.5px_rgba(18,35,21,.1)]">
        <div className="rounded-[10px] border-[1.5px] border-green-900/15 px-3 py-2 text-sm font-bold">Kojo Mensah</div>
        <div className="flex items-center justify-between rounded-[10px] border-[1.5px] border-green-900 px-3 py-2">
          <span className="display text-[22px] !leading-none tabular-nums">₵500.00</span>
          <span className="h-5 w-0.5 animate-pulse-soft bg-green-900" aria-hidden />
        </div>
        <div className="rounded-full bg-lime-500 py-2 text-center text-xs font-bold">Issue cheque</div>
      </div>
    );
  if (i === 1)
    return (
      <div className="w-full max-w-[220px] space-y-2">
        <div className="ml-auto w-fit max-w-[90%] rounded-[18px] rounded-br-sm bg-lime-100 px-3 py-2 text-[13px] font-bold">Sent you ₵500.00</div>
        <div className="ml-auto w-fit max-w-[95%] truncate rounded-[18px] rounded-br-sm bg-white px-3 py-2 font-mono text-[11px] text-green-800">sencheq.com/c/8fK2…</div>
        <p className="text-right text-[11px] font-bold text-ink-mute">Delivered</p>
      </div>
    );
  if (i === 2)
    return (
      <div className="w-full max-w-[210px] rounded-md bg-green-900 p-4 text-center text-cream-100">
        <p className="text-xs text-cream-100/70">Ama sent you</p>
        <p className="display text-[34px] !leading-none">₵500.00</p>
        <div className="mt-3 rounded-full bg-lime-500 py-2 text-xs font-bold text-green-900">Claim ₵500.00</div>
      </div>
    );
  return (
    <div className="flex flex-col items-center gap-3">
      <span className="inline-flex items-center gap-2 rounded-full bg-green-900 px-4 py-2.5 text-sm font-bold text-cream-100">
        <CircleCheck className="h-5 w-5 text-lime-500" aria-hidden /> ₵500.00 delivered
      </span>
      <span className="font-mono text-[11px] font-bold text-green-900/70">to your USDC wallet</span>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <ScrollBar />
      <MobileDock />
      <nav className="on-dark sticky top-0 z-40 bg-green-900 text-cream-100">
        <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-4 px-5">
          <Link href="/" aria-label="sencheq home"><Logo tone="light" /></Link>
          <div className="flex items-center gap-2 sm:gap-6">
            <a href="#how" className="hidden text-[15px] font-semibold hover:text-lime-500 sm:inline">How it works</a>
            <a href="#control" className="hidden text-[15px] font-semibold hover:text-lime-500 sm:inline">Control</a>
            <a href="#faq" className="hidden text-[15px] font-semibold hover:text-lime-500 sm:inline">FAQ</a>
            <Link href="/app" className="btn-primary btn-sm">Write a cheque</Link>
          </div>
        </div>
      </nav>

      {/* hero */}
      <header className="on-dark relative overflow-hidden bg-green-900 text-cream-100">
        <Shape name="swoosh-trio" className="absolute -left-40 bottom-10 hidden w-[620px] max-w-none opacity-60 sm:block" />
        <Shape name="burst-pink" className="absolute right-[4%] top-24 hidden w-24 animate-bob lg:block" />
        <div className="relative z-10 mx-auto max-w-[1200px] px-5 pb-6 pt-10 text-center sm:pb-8 sm:pt-24">
          <p className="badge-dark animate-rise bg-green-700">Send money across borders by link</p>
          <h1 className="display mt-6 text-[clamp(44px,11.5vw,150px)] !leading-[1.05]">
            <span className="block animate-rise [animation-delay:60ms]">If you can <br className="sm:hidden" />send a message,</span>
            <span className="block animate-rise [animation-delay:160ms]">you can send <Marker>money.</Marker></span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl animate-rise text-base text-cream-100/85 sm:mt-8 sm:text-lg [animation-delay:260ms]">
            Write a cheque, send the link on WhatsApp, Telegram or Instagram. Your recipient needs no account and no
            app. They open it and choose where the money goes. Unclaimed cheques come straight back.
          </p>
          <div className="mx-auto mt-6 flex w-full max-w-xs animate-rise sm:mt-8 flex-col gap-3 [animation-delay:340ms] sm:max-w-none sm:flex-row sm:items-center sm:justify-center">
            <Link href="/app" className="btn-primary btn-lg w-full sm:w-auto">
              Write a cheque <ArrowRight className="h-5 w-5" />
            </Link>
            <a href="#how" className="btn-ghost-light btn-lg hidden sm:inline-flex">See how it works</a>
          </div>
        </div>
        {/* the cheque is the hero */}
        <Reveal className="relative z-10 mx-auto mt-6 max-w-[760px] px-5 pb-40 sm:pb-40">
          <div className="-rotate-2">
            <ChequePaper currency="GHS" amountValue={500} date="12 Nov 2026" amount="₵500.00" payee="Kojo Mensah" from="Ama" note="For rent, thank you" code="CHQ-82F9K2" stamp="Paid" />
          </div>
          <div className="absolute -bottom-2 right-3 z-20 w-[250px] rotate-2 rounded-[22px] rounded-br-md bg-lime-100 p-3.5 text-left text-green-900 sm:-bottom-4 sm:right-8 sm:w-[290px]" role="img" aria-label="A chat message from Ama with the claim link">
            <p className="text-[13px] font-bold text-green-800">Ama</p>
            <p className="mt-0.5 text-[15px] leading-snug">Sent you ₵500.00. Open this to claim it.</p>
            <p className="mt-2 truncate rounded-full bg-white px-3 py-1.5 font-mono text-xs text-green-800">sencheq.com/c/8fK2…</p>
          </div>
        </Reveal>
        <Divider kind="dark-to-cream" className="absolute inset-x-0 -bottom-[3px]" />
      </header>

      {/* works with any messaging app */}
      <section aria-label="Works with" className="bg-cream-100">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-center gap-x-3 gap-y-3 px-5 py-10 sm:gap-x-4">
          <span className="w-full text-center text-sm font-bold text-ink-mute sm:w-auto sm:pr-2">Send it on</span>
          {CHANNELS.map((c) => (
            <span key={c} className="rounded-full border-[1.5px] border-green-900/15 bg-white px-4 py-2 text-[15px] font-bold">
              {c}
            </span>
          ))}
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="mx-auto max-w-[1200px] scroll-mt-20 px-5 pb-24 pt-12">
        <SectionHead eyebrow="How it works" title={<>Four steps.<br />No sign-up for them.</>} />
        <p className="mt-3 text-sm font-bold text-ink-mute sm:hidden">Swipe through the steps →</p>
        <ol className="snap-row mt-6 grid gap-5 sm:mt-12 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.n} delay={i * 90} className={`group flex flex-col overflow-hidden rounded-lg transition duration-200 ease-brand hover:-translate-y-1 ${i === 3 ? 'bg-lime-500 text-green-900' : 'bg-white'}`}>
              <div className={`m-3 grid h-44 place-items-center overflow-hidden rounded-[20px] p-4 ${i === 3 ? 'bg-lime-400/60' : 'bg-cream-100'}`}>
                <StepVisual i={i} />
              </div>
              <div className="flex flex-1 flex-col p-6 pt-3">
                <div className="flex items-center gap-3">
                  <span className={`display grid h-10 w-10 place-items-center rounded-full text-[20px] !leading-none ${i === 3 ? 'bg-green-900 text-lime-500' : 'bg-lime-500 text-green-900'}`}>{i + 1}</span>
                  <h3 className="text-xl font-bold">{s.title}</h3>
                </div>
                <p className={`mt-3 text-[15px] ${i === 3 ? 'text-green-900/85' : 'text-ink-mute'}`}>{s.body}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </section>

      <Divider kind="cream-to-dark" />

      {/* anywhere: claiming has no borders, local cash-out is coming country by country */}
      <section id="countries" className="on-dark -mt-px scroll-mt-20 overflow-hidden bg-green-900 text-cream-100">
        <div className="mx-auto max-w-[1200px] px-5 pb-12 pt-6">
          <SectionHead light eyebrow="Anywhere" title={<>Send it to<br /><span className="text-lime-500">any country.</span></>} />
          <Reveal delay={120}>
            <p className="mt-6 max-w-lg text-lg text-cream-100/85">
              If they have a USDC wallet, they can claim it, wherever they live. No borders, no correspondent banks, no
              waiting days.
            </p>
          </Reveal>
        </div>

        {/* ticker: a sample of places, all equal, because the wallet is the same everywhere */}
        <Reveal delay={200}>
          <div aria-hidden className="overflow-hidden py-2 [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
            <div className="marquee-track">
              {[...ANYWHERE, ...ANYWHERE].map((c, i) => (
                <span key={`${c.code}-${i}`} className="mr-3 inline-flex h-12 shrink-0 items-center gap-3 rounded-full border-[1.5px] border-cream-100/20 bg-green-700 pl-2 pr-5">
                  <FlagDot code={c.code} name={c.name} />
                  <span className="text-[15px] font-bold">{c.name}</span>
                </span>
              ))}
              {[0, 1].map((k) => (
                <span key={`more-${k}`} className="mr-3 inline-flex h-12 shrink-0 items-center rounded-full bg-lime-500 px-5 text-[15px] font-bold text-green-900">
                  and everywhere else
                </span>
              ))}
            </div>
          </div>
        </Reveal>

        <div className="mx-auto max-w-[1200px] px-5 pb-20 pt-10">
          <Reveal>
            <div className="grid gap-4 md:grid-cols-[1.1fr_1fr]">
              {/* live now, everywhere */}
              <div className="rounded-lg bg-lime-500 p-6 text-green-900">
                <span className="badge bg-green-900 text-lime-500"><Wallet className="mr-1.5 h-3.5 w-3.5" aria-hidden /> Live in every country</span>
                <h3 className="display mt-4 text-[clamp(32px,4vw,44px)] !leading-none">Paid to a USDC wallet</h3>
                <p className="mt-3 max-w-md text-[15px] text-green-900/85">
                  They paste their wallet address and we recognise the network. The money arrives in minutes.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {(['stellar', 'base', 'solana'] as NetworkId[]).map((id) => (
                    <NetworkBadge key={id} id={id} />
                  ))}
                </div>
              </div>
              {/* coming soon, country by country */}
              <div className="rounded-lg bg-green-700 p-6">
                <span className="badge border border-cream-100/30 bg-transparent text-cream-100/85">Coming soon</span>
                <h3 className="display mt-4 text-[clamp(28px,3.5vw,36px)] !leading-none">Local cash-out</h3>
                <p className="mt-3 text-[15px] text-cream-100/80">Straight to mobile money or a bank account, starting with:</p>
                <ul className="mt-4 space-y-3">
                  {CASHOUT_SOON.map((c) => (
                    <li key={c.code} className="flex items-center gap-3">
                      <FlagDot code={c.code} name={c.name} />
                      <span className="min-w-0">
                        <span className="block text-[15px] font-bold">{c.name}: {c.local}</span>
                        <span className="block text-xs text-cream-100/60">{c.note}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Reveal>
          <Reveal delay={120}>
            <p className="mt-6 text-[15px] text-cream-100/75">
              Write the cheque in Ghanaian cedis, Nigerian naira or US dollars. More currencies are on the way.
            </p>
          </Reveal>
        </div>
        <CorridorMap className="pointer-events-none hidden h-[220px] w-full opacity-90 md:block" />
      </section>

      <Divider kind="dark-to-cream" className="-mt-px" />

      {/* why */}
      <section id="why" className="mx-auto max-w-[1200px] scroll-mt-20 px-5 pb-24 pt-6">
        <SectionHead eyebrow="Why cheques" title={<>The simplest way<br />to send it home.</>} />
        <p className="mt-3 text-sm font-bold text-ink-mute sm:hidden">Swipe for more →</p>
        <div className="snap-row mt-6 grid gap-4 sm:mt-12 sm:grid-cols-2 lg:grid-cols-6">
          {FEATURES.map((f, i) => {
            // a bento: wide dark and lime tiles break up the white ones
            const look = [
              'lg:col-span-3 bg-green-900 text-cream-100',
              'lg:col-span-3 bg-white',
              'lg:col-span-2 bg-white',
              'lg:col-span-2 bg-lime-500 text-green-900',
              'lg:col-span-2 bg-white',
              'lg:col-span-6 bg-green-900 text-cream-100',
            ][i];
            const dark = look.includes('green-900 text-cream');
            const lime = look.includes('lime-500');
            const wide = i === 0 || i === 5;
            return (
              <Reveal key={f.title} delay={(i % 3) * 90} className={`group relative overflow-hidden rounded-lg p-6 transition duration-200 ease-brand hover:-translate-y-1 ${look} ${wide ? 'sm:flex sm:items-center sm:gap-6' : ''}`}>
                <div className={wide ? 'sm:flex-1' : ''}>
                  <span className={`grid h-11 w-11 place-items-center rounded-full transition duration-200 group-hover:rotate-[-8deg] group-hover:scale-110 ${dark ? 'bg-lime-500 text-green-900' : lime ? 'bg-green-900 text-lime-500' : 'bg-green-900 text-lime-500'}`}>
                    <f.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className={`mt-5 font-bold ${wide ? 'display text-[clamp(30px,4vw,44px)] !leading-none' : 'text-2xl'}`}>{f.title}</h3>
                  <p className={`mt-3 max-w-md text-[15px] ${dark ? 'text-cream-100/80' : lime ? 'text-green-900/85' : 'text-ink-mute'}`}>{f.body}</p>
                </div>
                {wide && <Illustration name={f.art} className="mt-5 hidden w-44 shrink-0 rounded-[20px] sm:mt-0 sm:block" />}
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* safety */}
      <section id="safe" className="on-dark relative scroll-mt-20 overflow-hidden bg-green-900 text-cream-100">
        <div className="relative mx-auto max-w-[1200px] px-5 py-24">
          <div className="grid items-center gap-12 md:grid-cols-[1.2fr_1fr]">
            <div>
              <p className="eyebrow text-lime-500">Safe by design</p>
              <h2 className="display mt-4 text-[clamp(44px,7vw,92px)]">
                Not claimed?
                <br />
                <span className="text-lime-500">It comes back.</span>
              </h2>
              <p className="mt-6 max-w-md text-lg text-cream-100/85">
                Every cheque has an expiry. Until it is claimed, the money stays set aside for it. If nobody claims
                it, the money returns to you automatically.
              </p>
              <ul className="mt-6 space-y-3 text-[15px]">
                {[
                  'The money is set aside the moment you issue the cheque',
                  'Cancel any time before the recipient starts claiming',
                  'Expired cheques are refunded without you asking',
                ].map((t) => (
                  <li key={t} className="flex items-start gap-3">
                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-lime-500" aria-hidden /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex justify-center">
<div className="w-full max-w-[380px] rounded-xl bg-cream-100 p-6 text-green-900">                <div className="flex items-center justify-between">                  <p className="text-sm font-bold text-ink-mute">Cheque CHQ-82F9K2</p>                  <span className="badge">Waiting to be claimed</span>                </div>                <p className="display mt-3 text-[56px] !leading-none">₵500.00</p>                <p className="mt-1 text-[15px] text-ink-mute">For Kojo Mensah. Expires in 47h 12m.</p>                <ol className="mt-6 space-y-4">                  {[                    { t: 'You issue it', d: 'The money is set aside', done: true },                    { t: 'You share the link', d: 'Only the person holding it can claim', done: true },                    { t: 'They claim it, or it comes back', d: 'Expired cheques return to you', done: false },                  ].map((s) => (                    <li key={s.t} className="flex gap-3">                      <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${s.done ? 'border-lime-500 bg-lime-500' : 'border-green-900/25'}`}>                        {s.done && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}                      </span>                      <span><span className="block font-bold">{s.t}</span><span className="text-sm text-ink-mute">{s.d}</span></span>                    </li>                  ))}                </ol>              </div>
            </div>
          </div>
          <div className="mt-12 grid grid-cols-3 gap-2 sm:mt-16 sm:gap-4">
            {[
              { k: '3', v: 'wallet networks you can get paid on' },
              { k: '100%', v: 'returned if unclaimed' },
              { k: '0', v: 'apps for the recipient' },
            ].map((s) => (
              <div key={s.v} className="rounded-lg bg-green-700 px-3 py-5 text-center sm:px-6 sm:py-8 sm:text-left">
                <p className="display text-[clamp(40px,9vw,88px)] !leading-none text-lime-500"><CountUp to={parseInt(s.k, 10)} suffix={s.k.endsWith("%") ? "%" : ""} /></p>
                <p className="mt-2 text-xs font-bold text-cream-100/80 sm:mt-3 sm:text-[15px]">{s.v}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Divider kind="dark-to-cream" className="-mt-px" />

      {/* control */}
      <section id="control" className="mx-auto max-w-[1200px] scroll-mt-20 px-5 pb-24 pt-6">
        <div className="grid items-center gap-12 md:grid-cols-2">
          <div>
            <SectionHead eyebrow="You decide" title={<>Your cheque,<br />your <Marker>rules.</Marker></>} />
            <ul className="mt-8 space-y-3 text-[17px]">
              {[
                'Choose how long it stays open: 24 hours, 48 hours or 7 days',
                'Add a note and draw your own signature',
                'Change your mind? Cancel before it is claimed',
                'Watch it go from sent to paid in real time',
              ].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-lime-500 text-green-900"><Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /></span> {t}
                </li>
              ))}
            </ul>
            <Link href="/app" className="btn-primary mt-8">
              Try it now <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
          <ControlDemo />
        </div>
      </section>

      {/* faq */}
      <section id="faq" className="mx-auto max-w-[900px] scroll-mt-20 px-5 pb-24">
        <SectionHead eyebrow="FAQ" title="Questions." />
        <div className="mt-10 space-y-3">
          {FAQ.map((f) => (
            <details key={f.q} className="group rounded-lg bg-white px-6 py-5 open:bg-cream-50">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-md text-left text-lg font-bold focus:outline-none focus-visible:shadow-focus [&::-webkit-details-marker]:hidden">
                {f.q}
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-green-900 text-lime-500 transition duration-200 group-open:rotate-45">
                  <Plus className="h-4 w-4" aria-hidden />
                </span>
              </summary>
              <p className="mt-3 max-w-2xl text-ink-mute">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* final CTA */}
      <section id="start" className="relative overflow-hidden bg-lime-500 text-green-900">
        <Shape name="swoosh-dark" className="absolute -left-20 bottom-0 w-[560px] max-w-none opacity-25" />
        <Shape name="confetti" className="absolute -right-10 top-0 hidden w-[420px] max-w-none opacity-80 sm:block" />
        <Shape name="burst-pink" className="absolute left-[8%] top-12 hidden w-20 animate-bob md:block" />
        <div className="relative mx-auto max-w-[1200px] px-5 py-24 text-center">
          <h2 className="display text-[clamp(52px,10vw,128px)]">
            Write your
            <br />
            first cheque.
          </h2>
          <p className="mx-auto mt-6 max-w-sm text-lg">It takes under a minute. If you can send a message, you can send a cheque.</p>
          <Link href="/app" className="btn-dark btn-lg mt-8">
            Get started <ArrowRight className="h-5 w-5" />
          </Link>
        </div>
      </section>

      <footer className="on-dark relative overflow-hidden bg-green-900 pb-0 text-cream-100">
        {/* slogan ticker */}
        <div aria-hidden className="overflow-hidden bg-lime-500 py-3 text-green-900 sm:py-4">
          <div className="marquee-track">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="display flex shrink-0 items-center gap-5 pr-5 text-[22px] !leading-none sm:text-[30px]">
                <span>If you can send a message, you can send money</span>
                <Shape name="burst-pink" className="h-6 w-6 sm:h-8 sm:w-8" />
              </span>
            ))}
          </div>
        </div>

        <div className="mx-auto grid max-w-[1200px] gap-12 px-5 pb-10 pt-14 md:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <Link href="/" aria-label="sencheq home"><Logo tone="light" /></Link>
            <p className="mt-5 max-w-xs text-[17px] text-cream-100/85">
              Write a cheque. Send the link. They choose where the money goes.
            </p>
            <Link href="/app" className="btn-primary mt-6">
              Write a cheque <ArrowRight className="h-5 w-5" aria-hidden />
            </Link>
          </div>
          <nav aria-label="Explore">
            <p className="eyebrow text-lime-500">Explore</p>
            <ul className="mt-4 space-y-3 text-[17px] font-semibold">
              {[
                ['How it works', '#how'],
                ['Anywhere', '#countries'],
                ['Why cheques', '#why'],
                ['Your rules', '#control'],
                ['Questions', '#faq'],
              ].map(([t, h]) => (
                <li key={h}><a href={h} className="underline-offset-4 hover:text-lime-500 hover:underline">{t}</a></li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Get started">
            <p className="eyebrow text-lime-500">Get started</p>
            <ul className="mt-4 space-y-3 text-[17px] font-semibold">
              <li><Link href="/app" className="underline-offset-4 hover:text-lime-500 hover:underline">Sign in</Link></li>
              <li><Link href="/app" className="underline-offset-4 hover:text-lime-500 hover:underline">New cheque</Link></li>
            </ul>
            <p className="mt-8 inline-flex items-center gap-2 rounded-full bg-green-700 px-4 py-2 text-sm font-bold">
              <span className="h-2 w-2 animate-pulse-soft rounded-full bg-lime-500" aria-hidden /> Claim from any country
            </p>
          </nav>
        </div>

        {/* cheque tear-off line */}
        <div aria-hidden className="mx-auto flex max-w-[1200px] items-center gap-3 px-5 text-cream-100/40">
          <Scissors className="h-5 w-5 shrink-0 -rotate-90" />
          <span className="h-0 flex-1 border-t-2 border-dashed border-cream-100/25" />
        </div>

        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-6 text-xs text-cream-100/60">
          <span>sencheq sends cross-border cheques. It is not a bank. Fees are shown before you confirm.</span>
          <span>© sencheq</span>
        </div>

        {/* oversized wordmark, cropped by the page edge */}
        <div aria-hidden className="select-none px-2 pb-24 text-center sm:pb-0">
          <p className="display -mb-[0.06em] text-[clamp(96px,27vw,380px)] !leading-[.82] text-green-700">
            sencheq
          </p>
        </div>
      </footer>
    </>
  );
}
