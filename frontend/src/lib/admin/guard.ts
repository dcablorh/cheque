import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ADMIN_COOKIE, verifySession } from './session';

/** Second check inside every admin page, in case the middleware matcher is ever changed. */
export async function requireAdmin(): Promise<void> {
  if (!(await verifySession(cookies().get(ADMIN_COOKIE)?.value))) redirect('/admin/login');
}
