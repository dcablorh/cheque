import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, SESSION_TTL_SECS, signSession } from '@/lib/admin/session';
import { adminApi, type AdminRecord } from '@/lib/admin/users-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Sets the password from a one-time emailed link, then signs the person straight in. */
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const token = String(form.get('token') ?? '');
  const password = String(form.get('password') ?? '');
  const confirm = String(form.get('confirm') ?? '');
  const back = (err: string) => {
    const u = new URL(`/admin/invite/${encodeURIComponent(token)}`, req.url);
    u.searchParams.set('error', err);
    return NextResponse.redirect(u, 303);
  };
  if (!/^[\w-]{20,80}$/.test(token)) return back('invalid-link');
  if (password.length < 12) return back('short');
  if (password !== confirm) return back('mismatch');
  const res = await adminApi<{ admin: AdminRecord }>(`/admin/auth/invite/${encodeURIComponent(token)}/accept`, { method: 'POST', body: { password } });
  if (!res.ok) return back(res.status === 404 ? 'invalid-link' : 'failed');
  const value = await signSession(res.data.admin.id, res.data.admin.sessionEpoch);
  if (!value) return back('failed');
  const out = NextResponse.redirect(new URL('/admin', req.url), 303);
  out.cookies.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_TTL_SECS,
  });
  return out;
}
