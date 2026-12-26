'use client';

import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

const destinations = [
  { name: 'Stellar', end: 95, ink: '#b8f398' },
  { name: 'Base', end: 180, ink: '#eee9bd' },
  { name: 'Solana', end: 265, ink: '#efb7c9' },
];

export function SettlementMap() {
  const root = useRef<SVGSVGElement>(null);
  useGSAP(() => {
    const motion = gsap.matchMedia();
    motion.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.settlement-route', { strokeDasharray: 1, strokeDashoffset: 1, duration: 1.2, stagger: 0.15, ease: 'power2.out' });
      gsap.from('.settlement-stop', { opacity: 0, x: -6, duration: 0.4, stagger: 0.15, delay: 0.65 });
    });
    return () => motion.revert();
  }, { scope: root });

  return <svg className="settlement-map" ref={root} viewBox="0 0 540 340" role="img" aria-label="A business payroll wallet routes USDC to recipients on Stellar, Base or Solana.">
    <defs>
      <pattern id="map-dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#66836b" /></pattern>
      <clipPath id="map-globe"><circle cx="214" cy="175" r="137" /></clipPath>
    </defs>
    <rect width="540" height="340" rx="24" fill="url(#map-dots)" />
    <g clipPath="url(#map-globe)" stroke="#53765a" fill="#203e2a" transform="rotate(-16 214 175)">
      <circle cx="214" cy="175" r="137" />
      {[42, 92, 126].map(r => <ellipse key={r} cx="214" cy="175" rx={r} ry="137" fill="none" />)}
      {[65, 120, 175, 230, 285].map(y => <path key={y} d={`M70 ${y} Q214 ${y + 37} 358 ${y}`} fill="none" />)}
    </g>
    {destinations.map(({name,end,ink}) => <g key={name}>
      <path className="settlement-route" pathLength="1" d={`M100 180 C210 180 225 ${end} 349 ${end}`} fill="none" stroke={ink} strokeWidth="3" />
      <g className="settlement-stop"><rect x="349" y={end-22} width="146" height="44" rx="22" fill={ink}/>
        <circle cx="370" cy={end} r="4" fill="#183820" /><text x="385" y={end+6} fill="#122315" fontSize="19" fontWeight="600">{name}</text>
      </g>
    </g>)}
    <circle cx="100" cy="180" r="27" fill="#183820" stroke="#b8f398" strokeWidth="2" />
    <path d="M87 171h24v18H87z M92 166h14v5 M102 178h9" fill="none" stroke="#b8f398" strokeWidth="2.5" strokeLinejoin="round" />
  </svg>;
}
