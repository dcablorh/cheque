import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, SESSION_TTL_SECS, adminConfigured, backendConfigured, matchEnvLogin, signSession } from '@/lib/admin/session';
import { adminApi, type AdminRecord } from '@/lib/admin/users-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Best-effort brute-force brake per client IP (per server instance). Accounts also lock in the API.
const attempts = new Map<string, { n: number; until: number }>();

function safeNext(v: FormDataEntryValue | null): string {
  const s = typeof v === 'string' ? v : '';
  return s.startsWith('/admin') && !s.startsWith('//') && !s.startsWith('/admin/login') ? s : '/admin';
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const next = safeNext(form.get('next'));
  const back = (err: string) => {
    const u = new URL('/admin/login', req.url);
    u.searchParams.set('error', err);
    if (next !== '/admin') u.searchParams.set('next', next);
    return NextResponse.redirect(u, 303);
  };
  if (!adminConfigured()) return back('not-configured');

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && a.n >= 8 && a.until > now) return back('locked');

  const identifier = String(form.get('identifier') ?? '');
  const password = String(form.get('password') ?? '');

  let session: { id: string; ep: number } | null = null;
  const env = await matchEnvLogin(identifier, password);
  if (env) {
    session = { id: 'env', ep: 0 };
    if (backendConfigured()) await adminApi('/admin/audit/event', { method: 'POST', body: { action: 'login' }, actor: { id: 'env', label: env.identifier } });
  } else if (backendConfigured() && identifier.trim()) {
    const res = await adminApi<{ admin: AdminRecord }>('/admin/auth/login', { method: 'POST', body: { identifier, password } });
    if (res.ok) session = { id: res.data.admin.id, ep: res.data.admin.sessionEpoch };
    else if (res.status === 423) return back('account-locked');
    else if (res.status >= 500) return back('api-down');
  }

  if (!session) {
    const n = a && a.until > now ? a.n + 1 : 1;
    attempts.set(ip, { n, until: now + 15 * 60_000 });
    await new Promise((r) => setTimeout(r, 400));
    return back('invalid');
  }
  attempts.delete(ip);
  const value = await signSession(session.id, session.ep);
  const res = NextResponse.redirect(new URL(next, req.url), 303);
  res.cookies.set(ADMIN_COOKIE, value!, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_TTL_SECS,
  });
  return res;
}
