'use client';

import { Illustration } from '@/components/ui';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="grid min-h-screen place-items-center bg-cream-100 px-5 py-16 text-center">
      <div className="max-w-md">
        <Illustration name="state-error" className="mx-auto h-44 w-auto" />
        <h1 className="display mt-6 text-[clamp(40px,8vw,64px)]">Something broke</h1>
        <p className="mt-3 text-ink-mute">That one is on us. Your money is not affected. Try again in a moment.</p>
        <button className="btn-primary mt-8" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
