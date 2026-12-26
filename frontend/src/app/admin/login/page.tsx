import type { Metadata } from 'next';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { Logo } from '@/components/ui';
import { adminConfigured, backendConfigured } from '@/lib/admin/session';
import { PasswordInput } from '@/components/PasswordInput';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata: Metadata = { title: 'Admin sign in | sencheq', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  invalid: 'Those details are not right.',
  locked: 'Too many attempts. Try again in 15 minutes.',
  'account-locked': 'This account is locked after too many failed attempts. Try again in 15 minutes, or reset your password.',
  'api-down': 'Could not reach the Sencheq API. Try again in a minute.',
  'not-configured': 'Admin access is not configured on this deployment.',
};

export default function AdminLogin({ searchParams }: { searchParams: { error?: string; next?: string } }) {
  const configured = adminConfigured();
  const error = searchParams.error ? ERRORS[searchParams.error] : null;
  return (
    <main className="operator-entry on-dark flex min-h-screen items-center justify-center bg-green-900 px-4">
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
              Set <code className="font-mono">SUPER_ADMIN_EMAIL</code> and <code className="font-mono">SUPER_ADMIN_PASSWORD</code> (12+ characters), or <code className="font-mono">ADMIN_PASSWORD</code>, in the server environment to enable the admin dashboard.
            </p>
          ) : (
            <form action="/admin/api/login" method="post" className="mt-6 space-y-4">
              <input type="hidden" name="next" value={searchParams.next ?? '/admin'} />
              <label className="block">
                <span className="label">Email or username</span>
                <input name="identifier" type="text" autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} className="field" placeholder="you@company.com" />
              </label>
              <label className="block">
                <span className="label">Password</span>
                <PasswordInput name="password" required autoComplete="current-password" className="field" aria-invalid={!!error} />
              </label>
              {error && (
                <p role="alert" className="rounded-md bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
                  {error}
                </p>
              )}
              <SubmitButton pendingLabel="Checking…">Sign in</SubmitButton>
              {backendConfigured() && (
                <p className="text-center text-sm">
                  <Link href="/admin/forgot" className="font-bold text-lime-400 underline-offset-2 hover:underline">
                    Forgot password?
                  </Link>
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
