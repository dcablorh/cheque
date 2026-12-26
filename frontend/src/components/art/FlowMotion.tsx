'use client';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
gsap.registerPlugin(useGSAP);

/** Delegate interaction to the active control so dense transaction tables stay idle. */
export function FlowMotion() {
  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const active = new Set<gsap.core.Timeline>();
      function play(event: Event) {
        if (!(event.target instanceof Element)) return;
        const control = event.target.closest('a, button, summary');
        if (!control || (event instanceof PointerEvent && event.relatedTarget instanceof Node && control.contains(event.relatedTarget))) return;
        const path = control.querySelector<SVGPathElement>('.mark-action');
        if (!path || gsap.isTweening(path)) return;
        const timeline = gsap.timeline({onComplete: () => {active.delete(timeline);}});
        active.add(timeline);
        timeline.fromTo(path, {strokeDasharray: 1, strokeDashoffset: 1}, {
          strokeDashoffset: 0, duration: .38, ease: 'power2.out', clearProps:'strokeDasharray,strokeDashoffset',
        });
      }
      document.addEventListener('pointerover', play);
      document.addEventListener('focusin', play);
      return () => {
        document.removeEventListener('pointerover', play);
        document.removeEventListener('focusin', play);
        active.forEach(timeline => timeline.revert());
      };
    });
    return () => media.revert();
  }, []);
  return null;
}
