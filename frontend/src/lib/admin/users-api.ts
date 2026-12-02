import 'server-only';
import { adminConfig } from './config';

/** Server-to-server calls to the Sencheq API's /admin/users, /admin/auth and /admin/audit routes. */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export interface AdminRecord {
  id: string;
  identifier: string;
  name: string;
  role: 'super_admin' | 'admin' | 'viewer';
  disabled: boolean;
  mustChangePassword: boolean;
  hasPassword: boolean;
  pendingInvite: boolean;
  inviteExpiresAt: string | null;
  locked: boolean;
  lastLoginAt: string | null;
  createdBy: string | null;
  createdAt: string;
  sessionEpoch: number;
}

export interface AuditEvent {
  id: string;
  actor: string;
  action: string;
  target: string | null;
  detail: Record<string, unknown>;
  at: string;
}

export async function adminApi<T>(
  path: string,
  opts: { method?: string; body?: unknown; actor?: { id: string; label?: string } } = {},
): Promise<ApiResult<T>> {
  const cfg = adminConfig();
  if (!cfg.backendUrl || !cfg.backendToken) {
    return { ok: false, status: 503, message: 'Set ADMIN_API_URL and ADMIN_API_TOKEN to manage admins.' };
  }
  const headers: Record<string, string> = { authorization: `Bearer ${cfg.backendToken}`, 'content-type': 'application/json' };
  if (opts.actor) {
    headers['x-admin-actor'] = opts.actor.id;
    if (opts.actor.label) headers['x-admin-actor-label'] = opts.actor.label;
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25_000);
  try {
    const res = await fetch(`${cfg.backendUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: 'no-store',
      signal: ctl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) return { ok: false, status: res.status, message: json.message ?? `HTTP ${res.status}` };
    return { ok: true, data: json as T };
  } catch (e) {
    return { ok: false, status: 502, message: `Sencheq API unreachable: ${(e as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}
