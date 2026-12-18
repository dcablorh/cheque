import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, Check, Clock, Globe2, Lock, Mail, ShieldCheck, Smartphone, Wallet } from 'lucide-react';
import { Logo } from '@/components/ui';
import { PayPreview } from '@/components/PayPreview';
import { Flag } from '@/components/Flag';
import { MobileDock } from '@/components/MobileDock';
import { LandingNav } from '@/components/landing/LandingNav';
import { PlatformTabs } from '@/components/landing/PlatformTabs';
import { LandingMotion } from '@/components/landing/LandingMotion';
import './landing.css';

const STEPS = [
  ['Prepare the run', 'Import a CSV or enter each recipient and amount. Review the total and fees before you fund anything.'],
  ['Approve each cheque', 'Authorise the payments with your wallet. Share each private claim link with its recipient.'],
  ['Follow the payment', 'See which cheques are waiting, claimed or refunded. Export an encrypted report for your records.'],
];

const WHY = [
  {
    n: '01',
    title: 'One link',
    body: 'Share a private claim link on WhatsApp, Telegram, Instagram, SMS or email. Whoever holds the link can claim, so send it only to the person it is for.',
  },
  {
    n: '02',
    title: 'No app, no account',
    body: 'They open the link, confirm their email with a 6-digit code if you added one, and paste a wallet address. We spot the network from the address.',
  },
  {
    n: '03',
    title: 'Nothing lost',
    body: 'Cancel any time before it is claimed. If nobody claims it in time, the money comes back to you automatically.',
  },
];

const CORRIDORS = [
  { code: 'GH', name: 'Ghana', currency: 'GHS' },
  { code: 'NG', name: 'Nigeria', currency: 'NGN' },
  { code: 'US', name: 'United States', currency: 'USD' },
  { code: 'KE', name: 'Kenya', currency: 'KES' },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP' },
  { code: 'PH', name: 'Philippines', currency: 'PHP' },
];

const CLAIM_STEPS = [
  { icon: Mail, title: 'Open the link', body: 'They see the cheque, the amount and who it is from, drawn like a real landscape cheque.' },
  { icon: Lock, title: 'Confirm by email', body: 'If you added their email, a 6-digit code keeps the link private to them.' },
  { icon: Wallet, title: 'Paste a wallet', body: 'We recognise Stellar, Base or Solana from the address and show the fee before they confirm.' },
];

const QUESTIONS: [string, string][] = [
  [
    'How does a recipient get paid?',
    'They open their private cheque link, verify their email when prompted and enter a supported USDC wallet address. The claim page shows the available networks and any transfer fee.',
  ],
  [
    'Can I send just one payment?',
    'Yes. Open Cheques to write a single payment, add a note and choose when it expires — 24 hours, 48 hours or 7 days.',
  ],
  [
    'What happens to an unclaimed cheque?',
    'An expired, unclaimed cheque returns to its funding wallet. Its status shows when the refund has completed. You can also cancel any time before it is claimed.',
  ],
  [
    'Which currencies can I write a cheque in?',
    'Ghanaian cedis (GHS), Nigerian naira (NGN) and US dollars (USD) today. More corridors are being added, and the fee is always shown before you confirm.',
  ],
  [
    'Does the recipient need an app or an account?',
    'No. They open the link in any browser, confirm their email if you added one, and paste a wallet address. We recognise Stellar, Base or Solana from the address.',
  ],
  [
    'Can my team receive a bank deposit?',
    'The current payroll flow pays USDC to wallets. Local cash-out — mobile money and bank transfer — is being connected, starting with Ghana, Nigeria and the United States.',
  ],
];

export default function Home() {
  return (
    <LandingMotion>
      <LandingNav />

      <main className="landing">
        {/* ------------------------------------------------------------ hero */}
        <section className="hero" id="top">
          <div className="page-x hero-inner">
            <span className="hero-pill pill-tag">
              <span className="hero-pill-dot" aria-hidden />
              Cross-border payroll · GHS · NGN · USD
            </span>
            <h1>
              <span className="hero-line-mask">
                <span className="hero-line">One pay run.</span>
              </span>
              <span className="hero-line-mask">
                <span className="hero-line">
                  A cheque for <span className="hl">everyone</span>.
                </span>
              </span>
            </h1>
            <p className="hero-sub">
              Send payroll across borders. Review each payment, fund it from your wallet and give each person a private
              link to claim USDC. No app. No account.
            </p>
            <div className="hero-actions">
              <Link href="/app/payroll" className="btn-primary btn-lg">
                Open payroll <ArrowRight size={18} aria-hidden />
              </Link>
              <a href="#how-it-works" className="btn-ghost btn-lg">
                See how it works
              </a>
            </div>
            <p className="hero-trust">
              <span>
                <Check size={15} aria-hidden /> Fees shown before you confirm
              </span>
              <span>
                <Check size={15} aria-hidden /> Any Stellar, Base or Solana wallet
              </span>
              <span>
                <Check size={15} aria-hidden /> Cancel any time before it is claimed
              </span>
            </p>
          </div>

          <div className="hero-stage">
            <div className="hero-art">
              <div className="hero-art-inner">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/redesign/cheque-3d.jpg"
                  width={1024}
                  height={1024}
                  alt="A sencheq cheque rendered as a soft matte object with a lime tear-off stub"
                  fetchPriority="high"
                />
              </div>
            </div>

            <div className="hero-chip hero-chip-a float-chip">
              <span className="hero-chip-icon">
                <Check size={15} strokeWidth={3} aria-hidden />
              </span>
              <span>
                <strong>Cheque issued</strong>
                <span className="hero-chip-sub">Link copied · GHS 4,200.00</span>
              </span>
            </div>

            <div className="hero-chip hero-chip-b float-chip">
              <span className="hero-chip-avatar">A</span>
              <span>
                <strong>Ama claimed ₵1,240.00</strong>
                <span className="hero-chip-sub">
                  <span className="hero-chip-live" aria-hidden /> Paid on Stellar · just now
                </span>
              </span>
            </div>
          </div>

          <a className="hero-cue" href="#platform" aria-label="Scroll to platform overview">
            <ArrowDown size={18} aria-hidden />
          </a>
        </section>

        {/* ------------------------------------------------------- statement */}
        <section className="statement">
          <div className="page-x statement-inner">
            <p className="eyebrow statement-eyebrow" data-reveal>
              Send to settled
            </p>
            <h2 data-reveal>From a pay run to money in their wallets, without leaving the chat.</h2>
            <p className="statement-body" data-reveal>
              sencheq is the modern way to pay people across borders. Review each payment, fund it from your wallet and
              hand each person a private link. They choose where it lands — their wallet, their call.
            </p>
          </div>
        </section>

        {/* -------------------------------------------------------- platform */}
        <section className="section platform" id="platform">
          <div className="page-x">
            <div className="section-head center" data-reveal>
              <p className="eyebrow">Platform overview</p>
              <h2>Not just another payout tool.</h2>
              <p>
                sencheq is the modern workspace to manage everything a pay run needs: the run itself, the cheques, the
                reserve, the approvals and the record — in one calm place.
              </p>
            </div>
            <PlatformTabs />
          </div>
        </section>

        {/* ------------------------------------------------------ how it works */}
        <section className="section flow" id="how-it-works">
          <div className="page-x flow-grid">
            <div className="flow-copy" data-reveal>
              <p className="eyebrow">How it works</p>
              <h2>From a list to a pay run.</h2>
              <ol className="flow-steps">
                {STEPS.map(([title, body], i) => (
                  <li key={title}>
                    <span className="flow-num" aria-hidden>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <Link href="/app/payroll" className="link-quiet flow-link">
                Open payroll <ArrowUpRight size={16} aria-hidden />
              </Link>
            </div>
            <div className="flow-preview" data-reveal>
              <PayPreview />
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------------- why */}
        <section className="section why">
          <div className="page-x">
            <div className="section-head" data-reveal>
              <p className="eyebrow">Why sencheq?</p>
              <h2>Payroll, without the runaround.</h2>
              <p>Everything is built around one idea: the sender says who, the recipient says where.</p>
            </div>
            <div className="why-grid" data-reveal-group>
              {WHY.map((w) => (
                <article key={w.n} className="why-card" data-reveal-item>
                  <span className="why-num">{w.n}</span>
                  <h3>{w.title}</h3>
                  <p>{w.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- claim story */}
        <section className="section claim">
          <div className="page-x claim-grid">
            <div className="claim-art" data-reveal>
              <div className="claim-art-frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/redesign/wallet-3d.jpg"
                  width={1024}
                  height={1024}
                  loading="lazy"
                  alt="A matte forest green wallet holding a lime cheque"
                />
              </div>
              <div className="claim-chip float-chip" aria-hidden>
                <Wallet size={16} aria-hidden />
                <span>
                  <strong>Arrives in under a minute</strong>
                  <span>USDC wallet, Base or Solana</span>
                </span>
              </div>
            </div>
            <div className="claim-copy" data-reveal>
              <p className="eyebrow">The claim</p>
              <h2>
                Their link. <span className="claim-em">Their wallet.</span>
              </h2>
              <p className="claim-body">
                Each recipient can check their amount, choose a destination and see their receipt. They can follow the
                payment from the same link.
              </p>
              <ul className="claim-steps">
                {CLAIM_STEPS.map(({ icon: Icon, title, body }) => (
                  <li key={title}>
                    <span className="claim-step-icon">
                      <Icon size={17} aria-hidden />
                    </span>
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <Link href="/app" className="btn-primary">
                Write a cheque <ArrowUpRight size={18} aria-hidden />
              </Link>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------- corridors */}
        <section className="section corridors" id="corridors">
          <div className="page-x">
            <div className="section-head center" data-reveal>
              <p className="eyebrow">Everywhere</p>
              <h2>Works in any country.</h2>
              <p>
                The money is paid out as USDC, so anyone with a Stellar, Base or Solana wallet can claim it, wherever
                they live. Write today in Ghanaian cedis, Nigerian naira or US dollars.
              </p>
            </div>
          </div>

          <div className="ticker" aria-hidden>
            <div className="marquee-track">
              {[...CORRIDORS, ...CORRIDORS].map((c, i) => (
                <span className="ticker-item" key={`${c.code}-${i}`}>
                  <Flag code={c.code} className="h-5 w-7 rounded-[3px] shadow-none" />
                  <span className="ticker-name">{c.name}</span>
                  <span className="ticker-cur">{c.currency}</span>
                </span>
              ))}
              {[0, 1].map((i) => (
                <span className="ticker-item ticker-item-more" key={`more-${i}`}>
                  <Globe2 size={18} aria-hidden />
                  <span className="ticker-name">and everywhere else</span>
                </span>
              ))}
            </div>
          </div>

          <div className="page-x corridor-grid" data-reveal-group>
            <article className="corridor-card" data-reveal-item>
              <span className="corridor-icon">
                <BadgeCheck size={20} aria-hidden />
              </span>
              <h3>Write today</h3>
              <p>Ghanaian cedis, Nigerian naira and US dollars. The fee is shown before you confirm, every time.</p>
              <div className="corridor-chips">
                {CORRIDORS.slice(0, 3).map((c) => (
                  <span key={c.code} className="corridor-chip">
                    <Flag code={c.code} className="h-3.5 w-5" /> {c.currency}
                  </span>
                ))}
              </div>
            </article>
            <article className="corridor-card corridor-card-dark" data-reveal-item>
              <span className="corridor-icon corridor-icon-lime">
                <Wallet size={20} aria-hidden />
              </span>
              <h3>Anywhere with a wallet</h3>
              <p>Payouts land as USDC on Stellar, Base or Solana. The address picks the network — nothing to configure.</p>
              <p className="corridor-note">Works in every country today.</p>
            </article>
            <article className="corridor-card" data-reveal-item>
              <span className="corridor-icon">
                <Smartphone size={20} aria-hidden />
              </span>
              <h3>
                Local cash-out <span className="corridor-soon">Coming soon</span>
              </h3>
              <p>Mobile money and bank payouts are being connected, starting with Ghana, Nigeria and the United States.</p>
              <div className="corridor-chips">
                <span className="corridor-chip">Mobile money</span>
                <span className="corridor-chip">Bank transfer</span>
              </div>
            </article>
          </div>
        </section>

        {/* -------------------------------------------------------- trust band */}
        <section className="trust-band on-dark">
          <div className="page-x">
            <div className="trust-head" data-reveal>
              <p className="eyebrow trust-eyebrow">Safe by design</p>
              <h2>Money that behaves.</h2>
            </div>
            <div className="trust-grid" data-reveal-group>
              <div className="trust-col" data-reveal-item>
                <span className="trust-icon">
                  <Clock size={18} aria-hidden />
                </span>
                <h3>Reliable</h3>
                <ul>
                  <li>Money is locked once and leaves once.</li>
                  <li>Unclaimed cheques return to your wallet automatically.</li>
                  <li>Cancel any time before it is claimed.</li>
                </ul>
              </div>
              <div className="trust-col" data-reveal-item>
                <span className="trust-icon">
                  <Globe2 size={18} aria-hidden />
                </span>
                <h3>Trusted</h3>
                <ul>
                  <li>Wallet payouts to Stellar, Base and Solana.</li>
                  <li>Local cash-out coming to Ghana, Nigeria and the US.</li>
                  <li>Every state change recorded, from issued to refunded.</li>
                </ul>
              </div>
              <div className="trust-col" data-reveal-item>
                <span className="trust-icon">
                  <ShieldCheck size={18} aria-hidden />
                </span>
                <h3>Secure</h3>
                <ul>
                  <li>Private claim links, for the person they were written for.</li>
                  <li>Email verification with a 6-digit code.</li>
                  <li>Encrypted reports that open on your device.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- faq */}
        <section className="section faq" id="questions">
          <div className="page-x faq-grid">
            <div className="faq-intro" data-reveal>
              <p className="eyebrow">Questions</p>
              <h2>Payroll questions</h2>
              <p>
                Everything about writing a cheque, sending the link and getting paid. Still unsure?{' '}
                <Link href="/app" className="link-quiet">
                  Start a pay run
                </Link>{' '}
                and the fee and limits are shown as you go.
              </p>
            </div>
            <div className="faq-list" data-reveal>
              {QUESTIONS.map(([q, a], i) => (
                <details key={q} open={i === 0}>
                  <summary>
                    <span>{q}</span>
                    <span className="faq-plus" aria-hidden />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- cta */}
        <section className="final-cta" id="start">
          <div className="page-x">
            <div className="final-cta-panel" data-reveal>
              <p className="eyebrow">Start a pay run</p>
              <h2>
                If you can send a message,
                <br />
                you can send <span className="hl">money</span>.
              </h2>
              <p className="final-cta-body">
                Write a cheque, get a link, share it in any chat. They choose where it goes. If nobody claims it, it comes
                back to you.
              </p>
              <div className="final-cta-actions">
                <Link href="/app/payroll" className="btn-primary btn-lg">
                  Open payroll <ArrowRight size={18} aria-hidden />
                </Link>
                <Link href="/app" className="btn-ghost btn-lg">
                  Write one cheque
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer on-dark">
        <div className="page-x">
          <div className="footer-top">
            <div className="footer-brand">
              <Logo tone="light" />
              <p>Cross-border payroll and digital cheques. If you can send a message, you can send money.</p>
              <Link href="/app/payroll" className="btn-primary btn-sm">
                Get started <ArrowUpRight size={15} aria-hidden />
              </Link>
            </div>
            <nav className="footer-cols" aria-label="Footer">
              <div>
                <h3>Product</h3>
                <Link href="/app/payroll">Payroll</Link>
                <Link href="/app">Cheques</Link>
                <Link href="/app/treasury">Treasury</Link>
                <Link href="/app/agents">Agents</Link>
                <Link href="/app/audit">Audit</Link>
              </div>
              <div>
                <h3>Learn</h3>
                <a href="#platform">Platform</a>
                <a href="#how-it-works">How it works</a>
                <a href="#corridors">Everywhere</a>
                <a href="#questions">Questions</a>
              </div>
              <div>
                <h3>Start</h3>
                <Link href="/app">Sign in</Link>
                <Link href="/app/payroll">Open payroll</Link>
                <Link href="/app">Write a cheque</Link>
              </div>
            </nav>
          </div>
          <div className="footer-bottom">
            <p>© {new Date().getFullYear()} sencheq · sencheq is not a bank. Fees are shown before you confirm.</p>
            <p>Early build · money moves in USDC on test networks.</p>
          </div>
        </div>
        <p className="footer-word" aria-hidden>
          sencheq
        </p>
      </footer>

      <MobileDock href="/app/payroll" label="Open payroll" hideNear="#start, footer" />
    </LandingMotion>
  );
}
