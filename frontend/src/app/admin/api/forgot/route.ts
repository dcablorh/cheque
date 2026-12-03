import { NextResponse, type NextRequest } from 'next/server';
import { backendConfigured } from '@/lib/admin/session';
import { adminApi } from '@/lib/admin/users-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Always answers the same way, whether or not the address belongs to an admin. */
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const identifier = String(form.get('identifier') ?? '').trim();
  if (identifier && backendConfigured()) await adminApi('/admin/auth/forgot', { method: 'POST', body: { identifier } });
  return NextResponse.redirect(new URL('/admin/forgot?sent=1', req.url), 303);
}
