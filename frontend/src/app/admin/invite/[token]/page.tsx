import type { Metadata } from 'next';
import Link from 'next/link';
import { KeyRound } from 'lucide-react';
import { Logo } from '@/components/ui';
import { adminApi } from '@/lib/admin/users-api';
import { ROLE_LABEL, type AdminRole } from '@/lib/admin/roles';
import { PasswordInput } from '@/components/PasswordInput';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata: Metadata = { title: 'Set your admin password | sencheq', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

const ERRORS: Record<string, string> = {
  short: 'Use at least 12 characters.',
  mismatch: 'The two passwords do not match.',
  'invalid-link': 'This link is invalid, already used, or has expired.',
  failed: 'Something went wrong. Try again.',
};

export default async function InvitePage({ params, searchParams }: { params: { token: string }; searchParams: { error?: string } }) {
  const res = await adminApi<{ name: string; identifier: string; role: AdminRole }>(`/admin/auth/invite/${encodeURIComponent(params.token)}`);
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
            <KeyRound className="h-5 w-5" />
          </div>
          {res.ok ? (
            <>
              <h1 className="display text-[40px] text-cream-100">Set your password</h1>
              <p className="mt-2 text-[15px] text-cream-100/70">
                Welcome, <b className="text-cream-100">{res.data.name}</b>. You are joining as <b className="text-cream-100">{ROLE_LABEL[res.data.role]}</b> ({res.data.identifier}).
              </p>
              <form action="/admin/api/invite" method="post" className="mt-6 space-y-4">
                <input type="hidden" name="token" value={params.token} />
                <label className="block">
                  <span className="label">New password (12+ characters)</span>
                  <PasswordInput name="password" required minLength={12} autoFocus autoComplete="new-password" className="field" />
                </label>
                <label className="block">
                  <span className="label">Confirm password</span>
                  <PasswordInput name="confirm" required minLength={12} autoComplete="new-password" className="field" />
                </label>
                {error && (
                  <p role="alert" className="rounded-md bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
                    {error}
                  </p>
                )}
                <SubmitButton pendingLabel="Saving…">Save and open the dashboard</SubmitButton>
              </form>
            </>
          ) : (
            <>
              <h1 className="display text-[40px] text-cream-100">Link expired</h1>
              <p role="alert" className="mt-4 rounded-md bg-danger-100 px-4 py-3 text-sm text-[#7A150C]">
                {res.status === 404 ? ERRORS['invalid-link'] : res.message}
              </p>
              <p className="mt-4 text-sm text-cream-100/70">Ask a super admin to resend your invite, or use “Forgot password” if you already have an account.</p>
              <p className="mt-4 text-center text-sm">
                <Link href="/admin/forgot" className="font-bold text-lime-400 underline-offset-2 hover:underline">Forgot password</Link>
                {' · '}
                <Link href="/admin/login" className="font-bold text-lime-400 underline-offset-2 hover:underline">Sign in</Link>
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
