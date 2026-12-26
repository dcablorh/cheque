'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { Flag } from './Flag';

const team = [
  { name: 'Ama Owusu', country: 'Ghana', code: 'GH', amount: 1240 },
  { name: 'Tunde Adeyemi', country: 'Nigeria', code: 'NG', amount: 980 },
  { name: 'Maya Santos', country: 'Philippines', code: 'PH', amount: 1150 },
  { name: 'Nia Kamau', country: 'Kenya', code: 'KE', amount: 820 },
];
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/**
 * Interactive pay-run preview: tick people in and watch the total follow. Used on the landing
 * page as the live example of a payroll run.
 */
export function PayPreview() {
  const [selected, setSelected] = useState(team.map(() => true));
  const total = team.reduce((sum, person, i) => sum + (selected[i] ? person.amount : 0), 0);
  const count = selected.filter(Boolean).length;
  return (
    <figure className="pay-preview">
      <figcaption className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-[11px] font-semibold uppercase tracking-[.12em] text-ink-mute">Live example</span>
          <strong className="mt-1 block text-xl tracking-[-.03em] sm:text-2xl">Team payroll</strong>
        </span>
        <span className="pill-tag">Interactive</span>
      </figcaption>
      <fieldset className="mt-5 border-0 p-0">
        <legend className="mb-1 text-[13px] text-ink-mute">Select people to include</legend>
        {team.map((person, i) => (
          <label key={person.code} className="preview-person">
            <input
              type="checkbox"
              checked={selected[i]}
              className="peer sr-only"
              onChange={() => setSelected((current) => current.map((value, index) => (index === i ? !value : value)))}
            />
            <span className="grid h-5 w-5 place-items-center rounded-[6px] border border-green-900/25 text-transparent peer-checked:bg-green-900 peer-checked:text-lime-300 peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2">
              <Check size={14} strokeWidth={3} aria-hidden />
            </span>
            <span className="min-w-0 grow peer-[:not(:checked)]:opacity-55">
              <strong className="block leading-tight">{person.name}</strong>
              <span className="mt-1 flex items-center gap-1.5 text-[13px] text-ink-mute">
                <Flag code={person.code} className="h-3 w-[18px]" />
                {person.country}
              </span>
            </span>
            <span className="font-semibold tabular-nums peer-[:not(:checked)]:line-through">{money.format(person.amount)}</span>
          </label>
        ))}
      </fieldset>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-2 border-t border-[color:var(--hairline-strong)] pt-5">
        <span className="text-sm text-ink-soft">
          Before fees
          <br />
          <span className="text-ink-mute">
            {count} {count === 1 ? 'cheque' : 'cheques'}
          </span>
        </span>
        <output className="display text-[32px] tabular-nums sm:text-[40px]">{money.format(total)}</output>
      </div>
    </figure>
  );
}
