import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, SESSION_TTL_SECS, adminConfigured, checkPassword, signSession } from '@/lib/admin/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Best-effort brute-force brake per client IP (per server instance).
const attempts = new Map<string, { n: number; until: number }>();

function safeNext(v: FormDataEntryValue | null): string {
  const s = typeof v === 'string' ? v : '';
  return s.startsWith('/admin') && !s.startsWith('//') ? s : '/admin';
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
  if (a && a.n >= 5 && a.until > now) return back('locked');

  const password = String(form.get('password') ?? '');
  if (!(await checkPassword(password))) {
    const n = a && a.until > now ? a.n + 1 : 1;
    attempts.set(ip, { n, until: now + 15 * 60_000 });
    await new Promise((r) => setTimeout(r, 400));
    return back('invalid');
  }
  attempts.delete(ip);
  const value = await signSession();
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
