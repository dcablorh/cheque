/** Pure role rules (no I/O), shared by pages, nav and server actions. */
export type AdminRole = 'super_admin' | 'admin' | 'viewer';

export const ROLE_LABEL: Record<AdminRole, string> = { super_admin: 'Super admin', admin: 'Admin', viewer: 'Viewer' };

export const ROLE_HELP: Record<AdminRole, string> = {
  super_admin: 'Everything, plus add, remove and manage admins',
  admin: 'Full dashboard including system health and wallet app records',
  viewer: 'Read-only: overview, cheques, transactions and wallets',
};

export type Capability = 'manage_giveaways' | 'manage_admins' | 'view_system' | 'view_wallet_records' | 'view_dashboard';

const CAPS: Record<AdminRole, Capability[]> = {
  super_admin: ['manage_giveaways', 'manage_admins', 'view_system', 'view_wallet_records', 'view_dashboard'],
  admin: ['manage_giveaways', 'view_system', 'view_wallet_records', 'view_dashboard'],
  viewer: ['view_dashboard'],
};

export function can(role: AdminRole | undefined | null, cap: Capability): boolean {
  return !!role && CAPS[role]?.includes(cap) === true;
}

export const AUDIT_LABEL: Record<string, string> = {
  login: 'Signed in',
  logout: 'Signed out',
  login_failed: 'Failed sign-in',
  login_locked: 'Account locked (too many failures)',
  admin_created: 'Added admin',
  admin_removed: 'Removed admin',
  admin_disabled: 'Disabled admin',
  admin_enabled: 'Re-enabled admin',
  role_changed: 'Changed role',
  name_changed: 'Renamed admin',
  password_reset: 'Reset password',
  password_changed: 'Changed own password',
  invite_accepted: 'Accepted invite',
  giveaway_created: 'Created a giveaway',
  giveaway_funded: 'Funded a giveaway',
  giveaway_closed: 'Closed a giveaway',
  giveaway_retried: 'Retried giveaway payouts',
  invite_resent: 'Resent invite',
  forgot_password: 'Requested password reset',
};
