import type { Metadata } from 'next';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { Logo } from '@/components/ui';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata: Metadata = { title: 'Reset admin password | sencheq', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default function ForgotPage({ searchParams }: { searchParams: { sent?: string } }) {
  return (
    <main className="operator-entry on-dark flex min-h-screen items-center justify-center bg-green-900 px-4">
      <div className="w-full max-w-[420px]">
        <div className="mb-8 flex items-center justify-center gap-2">
          <Logo tone="light" />
          <span className="badge-dark uppercase">Admin</span>
        </div>
        <div className="rounded-xl bg-green-700 p-7 sm:p-8">
          <div className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-full bg-lime-500 text-green-900">
            <MailCheck className="h-5 w-5" />
          </div>
          <h1 className="display text-[40px] text-cream-100">Reset password</h1>
          {searchParams.sent ? (
            <p role="status" className="mt-4 rounded-md bg-lime-100 px-4 py-3 text-sm text-green-800">
              If that address belongs to an admin, a reset link is on its way. It works once and expires in 60 minutes.
            </p>
          ) : (
            <>
              <p className="mt-2 text-[15px] text-cream-100/70">Enter your admin email and we will send you a one-time link.</p>
              <form action="/admin/api/forgot" method="post" className="mt-6 space-y-4">
                <label className="block">
                  <span className="label">Admin email</span>
                  <input name="identifier" type="email" required autoFocus autoComplete="email" className="field" />
                </label>
                <SubmitButton pendingLabel="Sending…">Email me a link</SubmitButton>
              </form>
            </>
          )}
          <p className="mt-5 text-center text-sm">
            <Link href="/admin/login" className="font-bold text-lime-400 underline-offset-2 hover:underline">
              Back to sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
