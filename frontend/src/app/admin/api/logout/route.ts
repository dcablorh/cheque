import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, backendConfigured, envSuperAdmins, verifySession } from '@/lib/admin/session';
import { adminApi } from '@/lib/admin/users-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const claims = await verifySession(req.cookies.get(ADMIN_COOKIE)?.value);
  if (claims && backendConfigured()) {
    const label = claims.id === 'env' ? envSuperAdmins()[0]?.identifier : undefined;
    await adminApi('/admin/audit/event', { method: 'POST', body: { action: 'logout' }, actor: { id: claims.id, label } });
  }
  const res = NextResponse.redirect(new URL('/admin/login', req.url), 303);
  res.cookies.set(ADMIN_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0, sameSite: 'strict' });
  return res;
}
