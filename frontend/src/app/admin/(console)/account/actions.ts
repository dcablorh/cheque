'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/admin/guard';
import { ADMIN_COOKIE, SESSION_TTL_SECS, signSession } from '@/lib/admin/session';
import { adminApi, type AdminRecord } from '@/lib/admin/users-api';

export interface AccountState {
  ok?: boolean;
  message?: string;
}

export async function changePassword(_prev: AccountState, form: FormData): Promise<AccountState> {
  const me = await requireAdmin();
  if (me.env) return { message: 'This account signs in with environment settings; change its password there.' };
  const current = String(form.get('current') ?? '');
  const next = String(form.get('next') ?? '');
  if (next !== String(form.get('confirm') ?? '')) return { message: 'The two new passwords do not match.' };
  const res = await adminApi<{ admin: AdminRecord }>('/admin/auth/change-password', {
    method: 'POST',
    body: { currentPassword: current, newPassword: next },
    actor: me.actor,
  });
  if (!res.ok) return { message: res.message };
  // The password change ends old sessions; keep this browser signed in with the new epoch.
  const value = await signSession(res.data.admin.id, res.data.admin.sessionEpoch);
  if (value) {
    cookies().set(ADMIN_COOKIE, value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: SESSION_TTL_SECS,
    });
  }
  // Setting the cookie refreshes the page tree, which would drop form state: confirm via the URL instead.
  redirect(me.mustChangePassword ? '/admin' : '/admin/account?updated=1');
}
