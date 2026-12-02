import type { Metadata } from 'next';
import { Lock } from 'lucide-react';
import { Logo } from '@/components/ui';
import { adminConfigured } from '@/lib/admin/session';

export const metadata: Metadata = { title: 'Admin sign in | sencheq', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  invalid: 'That password is not right.',
  locked: 'Too many attempts. Try again in 15 minutes.',
  'not-configured': 'Admin access is not configured on this deployment.',
};

export default function AdminLogin({ searchParams }: { searchParams: { error?: string; next?: string } }) {
  const configured = adminConfigured();
  const error = searchParams.error ? ERRORS[searchParams.error] : null;
  return (
    <main className="on-dark flex min-h-screen items-center justify-center bg-green-900 px-4">
      <div className="w-full max-w-[420px]">
        <div className="mb-8 flex items-center justify-center gap-2">
          <Logo tone="light" />
          <span className="badge-dark uppercase">Admin</span>
        </div>
        <div className="rounded-xl bg-green-700 p-7 sm:p-8">
          <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-full bg-lime-500 text-green-900">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="display text-[40px] text-cream-100">Operator console</h1>
          <p className="mt-2 text-[15px] text-cream-100/70">Live platform activity, wallets and on-chain escrow. Staff only.</p>
          {!configured ? (
            <p role="alert" className="mt-6 rounded-md bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
              Set <code className="font-mono">ADMIN_PASSWORD</code> (12+ characters) in the server environment to enable the admin dashboard.
            </p>
          ) : (
            <form action="/admin/api/login" method="post" className="mt-6 space-y-4">
              <input type="hidden" name="next" value={searchParams.next ?? '/admin'} />
              <label className="block">
                <span className="label">Admin password</span>
                <input name="password" type="password" required autoFocus autoComplete="current-password" className="field" aria-invalid={!!error} />
              </label>
              {error && (
                <p role="alert" className="rounded-md bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
                  {error}
                </p>
              )}
              <button className="btn-primary w-full">Sign in</button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
