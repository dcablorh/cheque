'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { Logo } from '@/components/ui';

const LINKS = [
  { href: '#platform', label: 'Platform' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#corridors', label: 'Everywhere' },
  { href: '#questions', label: 'Questions' },
];

/**
 * Site header: a soft-lime announcement strip on top and a floating white pill of a nav under it.
 * The pill sits over the cream canvas with a hairline border — no shadow — and on phones the
 * links fold into a sheet.
 */
export function LandingNav() {
  const [dismissed, setDismissed] = useState(false);
  const [open, setOpen] = useState(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem('sencheq-announce-dismissed') === '1') setDismissed(true);
    const onScroll = () => setStuck(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Lock the page while the phone sheet is open, and close it on Escape.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function dismiss() {
    setDismissed(true);
    try {
      sessionStorage.setItem('sencheq-announce-dismissed', '1');
    } catch {
      /* private mode, fine */
    }
  }

  return (
    <header className="nav-wrap">
      {!dismissed && (
        <div className="announce" role="region" aria-label="Announcement">
          <div className="announce-inner">
            <span className="announce-tag">New</span>
            <p className="announce-text">
              Local cash-out is on the way to Ghana, Nigeria and the United States.
              <a href="#corridors" className="announce-link">
                See what&apos;s coming
              </a>
            </p>
            <button type="button" className="announce-close" onClick={dismiss} aria-label="Dismiss announcement">
              <X size={16} strokeWidth={2} aria-hidden />
            </button>
          </div>
        </div>
      )}

      <div className={`nav-rail ${stuck ? 'is-stuck' : ''}`}>
        <nav className="nav-pill" aria-label="Main">
          <Link href="/" aria-label="sencheq home" className="nav-logo">
            <Logo />
          </Link>

          <div className="nav-links">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} className="nav-link">
                {l.label}
              </a>
            ))}
          </div>

          <div className="nav-actions">
            <Link href="/app" className="nav-signin">
              Sign in
            </Link>
            <Link href="/app/payroll" className="btn-primary btn-sm nav-cta">
              Get started <ArrowUpRight size={15} aria-hidden />
            </Link>
            <button
              type="button"
              className="nav-burger"
              aria-expanded={open}
              aria-controls="phone-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
            </button>
          </div>
        </nav>
      </div>

      {open && (
        <div id="phone-menu" className="nav-sheet" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="nav-sheet-card">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} className="nav-sheet-link" onClick={() => setOpen(false)}>
                {l.label}
              </a>
            ))}
            <div className="nav-sheet-actions">
              <Link href="/app" className="btn-ghost w-full" onClick={() => setOpen(false)}>
                Sign in
              </Link>
              <Link href="/app/payroll" className="btn-primary w-full" onClick={() => setOpen(false)}>
                Get started <ArrowUpRight size={16} aria-hidden />
              </Link>
            </div>
          </div>
          <button type="button" className="nav-sheet-scrim" aria-label="Close menu" onClick={() => setOpen(false)} tabIndex={-1} />
        </div>
      )}
    </header>
  );
}
