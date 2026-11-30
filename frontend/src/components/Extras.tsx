'use client';

import { useEffect, useRef, useState } from 'react';

/** Thin lime bar across the top of the page showing how far you have scrolled. */
export function ScrollBar() {
  const [p, setP] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      setP(h > 0 ? Math.min(1, window.scrollY / h) : 0);
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1">
      <div className="h-full origin-left bg-lime-500" style={{ transform: `scaleX(${p})` }} />
    </div>
  );
}

/** Counts up to `to` the first time it scrolls into view. */
export function CountUp({ to, suffix = '', prefix = '', ms = 900 }: { to: number; suffix?: string; prefix?: string; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(to);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setN(0);
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (t: number) => {
        const k = Math.min(1, (t - t0) / ms);
        setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      // rAF is paused in background tabs: make sure the real number always lands
      setTimeout(() => setN(to), ms + 200);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [to, ms]);
  return <span ref={ref}>{prefix}{n}{suffix}</span>;
}

/** Six-box one-time code field. One real input sits over the boxes, so paste and autofill just work. */
export function OtpInput({
  value,
  onChange,
  id,
  autoFocus,
  length = 6,
}: {
  value: string;
  onChange: (v: string) => void;
  id: string;
  autoFocus?: boolean;
  length?: number;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <div className="relative">
      <div className="flex gap-2 sm:gap-2.5" aria-hidden>
        {Array.from({ length }).map((_, i) => {
          const active = focused && i === Math.min(value.length, length - 1);
          return (
            <span
              key={i}
              className={`grid h-14 min-w-0 flex-1 place-items-center rounded-md border-[1.5px] bg-white font-serif text-[30px] transition duration-150 ${
                active ? 'border-green-900 shadow-focus' : value[i] ? 'border-green-900/40' : 'border-green-900/15'
              }`}
            >
              {value[i] ?? ''}
            </span>
          );
        })}
      </div>
      <input
        id={id}
        className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent opacity-0"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
        onPaste={(e) => {
          // pull the digits out of whatever was copied ("Your code is 482 913" works too)
          const digits = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
          if (digits) {
            e.preventDefault();
            onChange(digits);
          }
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </div>
  );
}

/** Interactive taste of the controls a sender has: pick how long the cheque stays open. */
export function ControlDemo() {
  const opts = [
    { h: 24, label: '24 hours' },
    { h: 48, label: '48 hours' },
    { h: 168, label: '7 days' },
  ];
  const [h, setH] = useState(48);
  const cur = opts.find((o) => o.h === h)!;
  return (
    <div className="on-dark relative overflow-hidden rounded-xl bg-green-900 p-6 text-cream-100 sm:p-8">
      <p className="text-sm font-bold text-cream-100/70">Expires after</p>
      <div className="mt-3 flex gap-2" role="group" aria-label="Expiry">
        {opts.map((o) => (
          <button
            key={o.h}
            type="button"
            aria-pressed={h === o.h}
            onClick={() => setH(o.h)}
            className={`min-h-[44px] flex-1 rounded-full border-[1.5px] px-3 text-sm font-bold transition duration-150 ${
              h === o.h ? 'border-lime-500 bg-lime-500 text-green-900' : 'border-cream-100/25 text-cream-100 hover:border-cream-100/60'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="mt-6 rounded-lg bg-green-700 p-5">
        <div className="flex items-center justify-between">
          <p className="display text-[44px] !leading-none">₵500.00</p>
          <span className="badge">Waiting to be claimed</span>
        </div>
        <div className="progress mt-5 !bg-green-900">
          <i style={{ ['--v' as string]: `${h === 24 ? 30 : h === 48 ? 55 : 85}%` } as React.CSSProperties} />
        </div>
        <p className="mt-3 text-[15px] text-cream-100/85">
          Kojo has <b className="text-lime-500">{cur.label}</b> to claim it. If they do not, it comes back to you.
        </p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold">
        {['Add a note', 'Draw your signature', 'Cancel before it is claimed'].map((t) => (
          <span key={t} className="rounded-full bg-green-700 px-4 py-2">{t}</span>
        ))}
      </div>
    </div>
  );
}
