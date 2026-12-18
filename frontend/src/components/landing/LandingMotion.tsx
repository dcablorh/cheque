'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP, ScrollTrigger);

/**
 * One motion layer for the whole landing page. Everything is opt-in through data attributes so
 * server-rendered sections stay plain HTML: with JS off or reduced motion on, nothing is hidden.
 *   .hero-pill / .hero-line / .hero-sub / .hero-actions / .hero-trust / .hero-art / .hero-chip — intro
 *   [data-reveal] — fade and rise once when it enters the viewport
 *   [data-reveal-group] with [data-reveal-item] children — staggered reveal
 *   .float-chip — gentle idle drift (desktop only)
 */
export function LandingMotion({ children }: { children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        /* ---- hero intro ---- */
        const intro = gsap.timeline({ defaults: { ease: 'power3.out' } });
        const lineMasks = gsap.utils.toArray<HTMLElement>('.hero-line-mask');
        gsap.set('.hero-line', { yPercent: 110 });
        gsap.set('.hero-line-mask', { overflow: 'hidden' });

        intro
          .from('.hero-pill', { y: 14, opacity: 0, duration: 0.5 })
          .to('.hero-line', { yPercent: 0, duration: 1, stagger: 0.09 }, '-=0.2')
          .from('.hero-sub', { y: 16, opacity: 0, duration: 0.6 }, '-=0.7')
          .from('.hero-actions', { y: 12, opacity: 0, duration: 0.5 }, '-=0.45')
          .from('.hero-trust', { opacity: 0, duration: 0.5 }, '-=0.35')
          .from('.hero-art', { y: 56, scale: 0.96, opacity: 0, duration: 1 }, '-=0.5')
          .from('.hero-chip', { y: 18, opacity: 0, duration: 0.5, stagger: 0.12 }, '-=0.6')
          .from('.hero-cue', { opacity: 0, duration: 0.4 }, '-=0.3');

        /* ---- scroll reveals, one block at a time ---- */
        gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
          gsap.from(el, {
            y: 26,
            opacity: 0,
            duration: 0.8,
            ease: 'power3.out',
            scrollTrigger: { trigger: el, start: 'top 88%', once: true },
          });
        });

        /* ---- staggered groups (cards, steps, stats) ---- */
        gsap.utils.toArray<HTMLElement>('[data-reveal-group]').forEach((group) => {
          const items = group.querySelectorAll('[data-reveal-item]');
          if (!items.length) return;
          gsap.from(items, {
            y: 24,
            opacity: 0,
            duration: 0.7,
            stagger: 0.07,
            ease: 'power3.out',
            scrollTrigger: { trigger: group, start: 'top 85%', once: true },
          });
        });

        /* ---- the hero art drifts a little slower than the page ---- */
        const art = root.current?.querySelector('.hero-art-inner');
        if (art) {
          gsap.to(art, {
            yPercent: -5,
            ease: 'none',
            scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
          });
        }

        /* ---- idle drift on the floating pieces ---- */
        gsap.utils.toArray<HTMLElement>('.float-chip').forEach((chip, i) => {
          gsap.to(chip, {
            y: i % 2 ? 9 : -9,
            duration: 2.8 + i * 0.5,
            ease: 'sine.inOut',
            yoyo: true,
            repeat: -1,
          });
        });

        return () => {
          intro.kill();
        };
      });

      return () => mm.revert();
    },
    { scope: root }
  );

  return (
    <div ref={root} className="landing-root">
      {children}
    </div>
  );
}
