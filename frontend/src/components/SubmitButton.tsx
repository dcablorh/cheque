'use client';

import { useEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui';

/**
 * Submit button for plain HTML forms: shows a spinner while the server checks what was sent, and
 * stops a second press. The browser's own required-field checks run first.
 */
export function SubmitButton({ children, pendingLabel, className = 'btn-primary w-full' }: { children: React.ReactNode; pendingLabel: string; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const form = ref.current?.form;
    const onSubmit = () => setBusy(true);
    // Coming back with the browser's Back button must not leave the button stuck.
    const onShow = () => setBusy(false);
    form?.addEventListener('submit', onSubmit);
    window.addEventListener('pageshow', onShow);
    return () => {
      form?.removeEventListener('submit', onSubmit);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  return (
    <button ref={ref} className={className} disabled={busy} aria-busy={busy}>
      {busy ? (
        <>
          <Spinner className="h-5 w-5" /> {pendingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}
