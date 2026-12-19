'use client';

import { FlowMark } from '@/components/art/FlowMark';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowUpRight, Check, FileLock2, Landmark, Banknote, Ticket, Workflow } from 'lucide-react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);

const TABS = [
  {
    id: 'payroll',
    label: 'Payroll',
    icon: Banknote,
    href: '/app/payroll',
    title: 'A whole pay run, reviewed before you fund it.',
    body: 'Import a CSV or add each person by hand. Review every recipient, the fee and the total, then fund the run from your wallet. Each payment becomes its own cheque with its own link.',
  },
  {
    id: 'cheques',
    label: 'Cheques',
    icon: Ticket,
    href: '/app',
    title: 'A private link for every payment.',
    body: 'Write a cheque for someone in another country, get a link and send it on WhatsApp, Telegram, Instagram, SMS or email. Whoever holds the link opens it, sees the cheque and chooses where the money goes.',
  },
  {
    id: 'treasury',
    label: 'Treasury',
    icon: Landmark,
    href: '/app/treasury',
    title: 'Check your balance before payday.',
    body: 'See the funding wallet, plan a reserve and read the exchange rate for every corridor in one place. Actual returns vary, and the rate is always shown before you confirm.',
  },
  {
    id: 'agents',
    label: 'Agents',
    icon: Workflow,
    href: '/app/agents',
    title: 'Approve an invoice and queue the payment.',
    body: 'An approved invoice joins the next pay run. Every queued payment waits for your signature, so nothing leaves until you say so.',
  },
  {
    id: 'audit',
    label: 'Audit',
    icon: FileLock2,
    href: '/app/audit',
    title: 'An encrypted record you can reopen.',
    body: 'Export a report of every cheque you have written. Open it later with your viewing key — the file is unlocked on your device, never on ours.',
  },
] as const;

type TabId = (typeof TABS)[number]['id'];

export function PlatformTabs() {
  const [active, setActive] = useState<TabId>('payroll');
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tab = TABS.find((t) => t.id === active)!;

  useGSAP(
    () => {
      if (!panelRef.current) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const q = gsap.utils.selector(panelRef);
      gsap.fromTo(
        q('.tab-panel-copy > *'),
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, stagger: 0.06, ease: 'power2.out', overwrite: true }
      );
      gsap.fromTo(q('.tab-mock'), { y: 18, opacity: 0, scale: 0.98 }, { y: 0, opacity: 1, scale: 1, duration: 0.5, ease: 'power3.out', overwrite: true });
    },
    { dependencies: [active], revertOnUpdate: true }
  );

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const i = TABS.findIndex((t) => t.id === active);
    let next = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % TABS.length;
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + TABS.length) % TABS.length;
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = TABS[next].id;
    setActive(id);
    listRef.current?.querySelector<HTMLButtonElement>(`#tab-${id}`)?.focus();
  }

  return (
    <div className="platform-tabs">
      <div className="tab-list" role="tablist" aria-label="Platform overview" aria-orientation="vertical" ref={listRef} onKeyDown={onKeyDown}>
        {TABS.map((t) => {

          const on = t.id === active;
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              role="tab"
              type="button"
              aria-selected={on}
              aria-controls={`panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              className="tab-btn"
              onClick={() => setActive(t.id)}
            >
              <FlowMark name={t.id} />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="tab-panel" id={`panel-${active}`} role="tabpanel" aria-labelledby={`tab-${active}`} ref={panelRef}>
        <div className="tab-panel-copy">
          <h3>{tab.title}</h3>
          <p>{tab.body}</p>
          <Link href={tab.href} className="link-quiet tab-panel-link">
            Find out more <ArrowUpRight size={16} aria-hidden />
          </Link>
        </div>
        <div className="tab-mock" aria-hidden>
          <Mock id={active} />
        </div>
      </div>
    </div>
  );
}

/* Product mocks: small, calm UI cards in the same paper-and-hairline language as the app. */
function Mock({ id }: { id: TabId }) {
  if (id === 'payroll') {
    const people = [
      ['Ama Owusu', 'Ghana', '₵', '15,128.00'],
      ['Tunde Adeyemi', 'Nigeria', '₦', '1,452,500.00'],
      ['Maya Santos', 'Philippines', '$', '1,150.00'],
      ['Nia Kamau', 'Kenya', '$', '820.00'],
    ];
    return (
      <div className="mock-card">
        <div className="mock-head">
          <span className="mock-title">Team payroll</span>
          <span className="mock-tag">March</span>
        </div>
        <ul className="mock-list">
          {people.map(([name, country, symbol, amount]) => (
            <li key={name} className="mock-row">
              <span className="mock-avatar">{name.charAt(0)}</span>
              <span className="mock-who">
                <strong>{name}</strong>
                <span>{country}</span>
              </span>
              <span className="mock-amount">
                {symbol}
                {amount}
              </span>
              <span className="mock-check">
                <Check size={13} strokeWidth={3} aria-hidden />
              </span>
            </li>
          ))}
        </ul>
        <div className="mock-total">
          <span>4 cheques · fee shown before you confirm</span>
          <strong>$4,190.00</strong>
        </div>
      </div>
    );
  }

  if (id === 'cheques') {
    return (
      <div className="mock-card">
        <div className="mock-cheque">
          <div className="mock-cheque-top">
            <span className="mock-title">sencheq</span>
            <span className="mock-mono">No. CHQ-7K2M9P</span>
          </div>
          <p className="mock-cheque-label">Pay to the order of</p>
          <p className="mock-cheque-payee">Kojo Mensah</p>
          <div className="mock-cheque-amount">GHS 4,200.00</div>
          <p className="mock-cheque-words">Four thousand two hundred cedis only</p>
          <div className="mock-cheque-sign">A. Owusu</div>
        </div>
        <div className="mock-link">
          <span className="mock-mono">sencheq.app/c/…7K2M</span>
          <span className="mock-copy">Copy link</span>
        </div>
      </div>
    );
  }

  if (id === 'treasury') {
    return (
      <div className="mock-card">
        <div className="mock-balance">
          <span className="mock-label">Funding wallet</span>
          <strong className="mock-big">12,480.00 USDC</strong>
          <span className="mock-sub">Stellar · test network</span>
        </div>
        <ul className="mock-list">
          {[
            ['Ghana', 'GHS', '15.10'],
            ['Nigeria', 'NGN', '1,480.25'],
            ['United States', 'USD', '1.00'],
          ].map(([name, code, rate]) => (
            <li key={code} className="mock-row mock-row-flat">
              <span className="mock-who">
                <strong>{name}</strong>
                <span>{code} per USDC</span>
              </span>
              <span className="mock-amount">{rate}</span>
            </li>
          ))}
        </ul>
        <div className="mock-total">
          <span>Estimated reserve earnings · 30 days</span>
          <strong>—</strong>
        </div>
      </div>
    );
  }

  if (id === 'agents') {
    return (
      <div className="mock-card">
        <div className="mock-head">
          <span className="mock-title">Invoice queue</span>
          <span className="mock-tag">2 waiting</span>
        </div>
        <ul className="mock-list">
          {[
            ['Invoice 204', 'Studio Kente · design', '₵ 2,800.00', 'Approve'],
            ['Invoice 205', 'Ama Owusu · contract', '₵ 4,200.00', 'Approve'],
            ['Invoice 203', 'Kofi Boateng · travel', '₵ 610.00', 'Queued'],
          ].map(([title, who, amount, state]) => (
            <li key={title} className="mock-row">
              <span className="mock-who">
                <strong>{title}</strong>
                <span>{who}</span>
              </span>
              <span className="mock-amount">{amount}</span>
              <span className={`mock-state ${state === 'Queued' ? 'is-on' : ''}`}>{state}</span>
            </li>
          ))}
        </ul>
        <div className="mock-total">
          <span>Next pay run</span>
          <strong>Friday</strong>
        </div>
      </div>
    );
  }

  return (
    <div className="mock-card">
      <div className="mock-head">
        <span className="mock-title">Payroll report</span>
        <span className="mock-tag">Encrypted</span>
      </div>
      <div className="mock-file">
        <FileLock2 size={20} aria-hidden />
        <span>
          <strong>run-march.sencheq</strong>
          <span>42 cheques · opens on your device</span>
        </span>
      </div>
      <label className="mock-label" htmlFor="mock-key">
        Viewing key
      </label>
      <div className="mock-key" id="mock-key">
        ••••••••••••••••
      </div>
      <div className="mock-total">
        <span>Status</span>
        <strong>Ready to open</strong>
      </div>
    </div>
  );
}
