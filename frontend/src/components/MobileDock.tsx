'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';

/**
 * Phone-only floating action dock: a lime pill that slides up once the hero is behind you and
 * tucks away again when the closing call to action is on screen, so it never doubles up.
 */
export function MobileDock({ href = '/app', label = 'Write a cheque', hideNear = '#start, footer' }: { href?: string; label?: string; hideNear?: string }) {
  const [past, setPast] = useState(false);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const onScroll = () => setPast(window.scrollY > 520);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const els = Array.from(document.querySelectorAll(hideNear));
    const seen = new Set<Element>();
    let io: IntersectionObserver | undefined;
    if (els.length && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => { entries.forEach((e) => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))); setNear(seen.size > 0); }, { threshold: 0.15 });
      els.forEach((el) => io!.observe(el));
    }
    return () => {
      window.removeEventListener('scroll', onScroll);
      io?.disconnect();
    };
  }, [hideNear]);

  const show = past && !near;
  return (
    <div
      aria-hidden={!show}
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition duration-300 ease-brand sm:hidden ${
        show ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'
      }`}
    >
      <Link
        href={href}
        tabIndex={show ? 0 : -1}
        className="btn-primary pointer-events-auto w-full shadow-toast"
      >
        {label} <ArrowRight className="h-5 w-5" aria-hidden />
      </Link>
    </div>
  );
}
