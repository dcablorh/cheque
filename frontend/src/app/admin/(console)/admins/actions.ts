'use server';

import { headers } from 'next/headers';
import { requireSuperAdmin } from '@/lib/admin/guard';
import { adminApi, type AdminRecord, type AuditEvent } from '@/lib/admin/users-api';

export interface ManageState {
  ok?: boolean;
  message?: string;
  /** A secret to show exactly once (temporary password or fallback invite link). */
  secret?: { label: string; value: string };
  nonce?: number;
  /** Fresh lists after every action, so the page updates without a refresh (which would remount it). */
  admins?: AdminRecord[];
  events?: AuditEvent[];
}

function origin(): string {
  const h = headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = h.get('x-forwarded-proto') ?? (host?.startsWith('localhost') ? 'http' : 'https');
  return host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_APP_URL ?? '');
}

interface Mutation {
  admin?: AdminRecord;
  temporaryPassword?: string;
  inviteToken?: string;
  emailSent?: boolean;
  emailError?: string;
}

function describeDelivery(r: Mutation, who: string, what: string): ManageState {
  if (r.emailSent) return { ok: true, message: `${what} sent to ${who}.` };
  if (r.inviteToken) {
    return {
      ok: true,
      message: `${r.emailError ?? 'The email could not be sent.'} Share this one-time link yourself.`,
      secret: { label: 'One-time link', value: `${origin()}/admin/invite/${r.inviteToken}` },
    };
  }
  return { ok: true, message: `${what} done for ${who}.` };
}

/** One entry point for every super-admin action; the role is re-checked on the server each time. */
export async function manageAdmins(_prev: ManageState, form: FormData): Promise<ManageState> {
  const me = await requireSuperAdmin();
  const intent = String(form.get('intent') ?? '');
  const id = String(form.get('id') ?? '');
  const label = String(form.get('label') ?? '');
  const nonce = Date.now();
  const call = <T>(path: string, method: string, body?: unknown) => adminApi<T>(path, { method, body, actor: me.actor });
  let out: ManageState;

  switch (intent) {
    case 'create': {
      const mode = String(form.get('mode') ?? 'invite');
      const identifier = String(form.get('identifier') ?? '').trim();
      const res = await call<Mutation>('/admin/users', 'POST', {
        identifier,
        name: String(form.get('name') ?? ''),
        role: String(form.get('role') ?? 'admin'),
        mode: mode === 'password' ? 'password' : 'invite',
        password: String(form.get('password') ?? '') || undefined,
      });
      if (!res.ok) { out = { message: res.message }; break; }
      out = res.data.temporaryPassword
        ? { ok: true, message: `Added ${identifier}. Give them this temporary password; they must change it at first sign-in.`, secret: { label: 'Temporary password', value: res.data.temporaryPassword } }
        : mode === 'password'
          ? { ok: true, message: `Added ${identifier} with the password you set. They must change it at first sign-in.` }
          : describeDelivery(res.data, identifier, 'Invite email');
      break;
    }
    case 'role': {
      const res = await call<Mutation>(`/admin/users/${id}`, 'PATCH', { role: String(form.get('role') ?? '') });
      out = res.ok ? { ok: true, message: `Role updated for ${label}.` } : { message: res.message };
      break;
    }
    case 'disable':
    case 'enable': {
      const res = await call<Mutation>(`/admin/users/${id}`, 'PATCH', { disabled: intent === 'disable' });
      out = res.ok ? { ok: true, message: `${label} ${intent === 'disable' ? 'disabled and signed out' : 're-enabled'}.` } : { message: res.message };
      break;
    }
    case 'reset_temp': {
      const res = await call<Mutation>(`/admin/users/${id}/reset-password`, 'POST', { mode: 'password' });
      out = res.ok && res.data.temporaryPassword
        ? { ok: true, message: `Password reset for ${label}. They are signed out and must change it at next sign-in.`, secret: { label: 'Temporary password', value: res.data.temporaryPassword } }
        : { message: res.ok ? 'Unexpected response.' : res.message };
      break;
    }
    case 'reset_email': {
      const res = await call<Mutation>(`/admin/users/${id}/reset-password`, 'POST', { mode: 'email' });
      out = res.ok ? describeDelivery(res.data, label, 'Reset link') : { message: res.message };
      break;
    }
    case 'resend': {
      const res = await call<Mutation>(`/admin/users/${id}/resend-invite`, 'POST');
      out = res.ok ? describeDelivery(res.data, label, 'New invite email') : { message: res.message };
      break;
    }
    case 'remove': {
      const res = await call<{ ok: true }>(`/admin/users/${id}`, 'DELETE');
      out = res.ok ? { ok: true, message: `Removed ${label}.` } : { message: res.message };
      break;
    }
    default:
      out = { message: 'Unknown action.' };
  }
  const [list, audit] = await Promise.all([
    adminApi<{ admins: AdminRecord[] }>('/admin/users', { actor: me.actor }),
    adminApi<{ events: AuditEvent[] }>('/admin/audit?limit=150', { actor: me.actor }),
  ]);
  return { ...out, nonce, admins: list.ok ? list.data.admins : undefined, events: audit.ok ? audit.data.events : undefined };
}
