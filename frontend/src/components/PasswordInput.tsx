'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/** A password field with a show/hide button. Hidden until the person asks to see it. */
export function PasswordInput({
  className = 'field',
  wrapperClassName = '',
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { wrapperClassName?: string }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <span className={`relative block ${wrapperClassName}`}>
      <input {...props} type={shown ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${className} !pr-12`} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full text-current opacity-60 transition hover:opacity-100 focus-visible:opacity-100 [.on-dark_&]:text-cream-100"
      >
        <Icon className="h-5 w-5" aria-hidden />
      </button>
    </span>
  );
}
