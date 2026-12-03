import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { ADMIN_COOKIE, envSuperAdmins, verifySession } from './session';
import { can, type AdminRole, type Capability } from './roles';
import { adminApi, type AdminRecord } from './users-api';

export interface CurrentAdmin {
  id: string; // "env" for the environment super admin
  name: string;
  identifier: string;
  role: AdminRole;
  env: boolean;
  mustChangePassword: boolean;
  /** Label sent to the API as the acting admin. */
  actor: { id: string; label?: string };
}

/**
 * The signed-in admin, looked up fresh from the database on every request (cached per request), so
 * disabling, a role change or a password reset takes effect immediately. Fails closed.
 */
export const getCurrentAdmin = cache(async (): Promise<CurrentAdmin | null> => {
  const claims = await verifySession(cookies().get(ADMIN_COOKIE)?.value);
  if (!claims) return null;
  if (claims.id === 'env') {
    const env = envSuperAdmins()[0];
    if (!env) return null;
    return { id: 'env', name: env.name, identifier: env.identifier, role: 'super_admin', env: true, mustChangePassword: false, actor: { id: 'env', label: env.identifier } };
  }
  const res = await adminApi<{ admin: AdminRecord }>(`/admin/auth/session/${encodeURIComponent(claims.id)}?epoch=${claims.ep}`);
  if (!res.ok) return null;
  const a = res.data.admin;
  return { id: a.id, name: a.name, identifier: a.identifier, role: a.role, env: false, mustChangePassword: a.mustChangePassword, actor: { id: a.id } };
});

/** Second check inside every admin page; the middleware only verifies the cookie signature. */
export async function requireAdmin(cap: Capability = 'view_dashboard'): Promise<CurrentAdmin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect('/admin/login');
  if (admin.mustChangePassword && headers().get('x-admin-path') !== '/admin/account') redirect('/admin/account');
  if (!can(admin.role, cap)) notFound();
  return admin;
}

/** Pages and actions for managing admins: super admins only, regular admins get a 404. */
export const requireSuperAdmin = () => requireAdmin('manage_admins');
