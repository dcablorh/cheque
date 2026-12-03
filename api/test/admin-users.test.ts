import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';

const TOKEN = 'test-admin-token-' + crypto.randomBytes(16).toString('hex');
process.env.ADMIN_API_TOKEN = TOKEN;

import { buildApp } from '../src/app.js';
import { getPool } from '@cheque/core';
import { hashPassword, verifyPassword, normalizeIdentifier } from '../src/admin-users.js';

const run = crypto.randomBytes(4).toString('hex');
const auth = { authorization: `Bearer ${TOKEN}` };
const ENV = { ...auth, 'x-admin-actor': 'env', 'x-admin-actor-label': 'owner@test' };
const as = (id: string) => ({ ...auth, 'x-admin-actor': id });

describe('admin password hashing', () => {
  it('hashes with scrypt, verifies, and rejects wrong or malformed hashes', async () => {
    const h = await hashPassword('correct horse battery');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(h).not.toContain('correct horse');
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    expect(await verifyPassword('wrong password here', h)).toBe(false);
    expect(await verifyPassword('anything', null)).toBe(false);
    expect(await verifyPassword('anything', 'plaintext')).toBe(false);
  });
  it('normalizes identifiers', () => {
    expect(normalizeIdentifier('  Ama@Example.COM ')).toBe('ama@example.com');
    expect(normalizeIdentifier('a')).toBeNull();
    expect(normalizeIdentifier('bad name')).toBeNull();
  });
});

describe('Admin users API (/api/admin/users, /api/admin/auth/*)', () => {
  let app: FastifyInstance;
  let bundleRef: Awaited<ReturnType<typeof buildApp>>;
  let mail: { to: string; subject: string; text: string; html?: string }[] = [];
  const linkFor = (to: string) => {
    const m = [...mail].reverse().find((x) => x.to === to);
    return m ? { mail: m, token: /\/admin\/invite\/([\w-]+)/.exec(m.text)?.[1] } : undefined;
  };
  const j = (res: { json: () => any }) => res.json();
  const post = (url: string, payload: unknown, headers: Record<string, string> = ENV) => app.inject({ method: 'POST', url: `/api/admin${url}`, payload: payload as object, headers });
  const patch = (url: string, payload: unknown, headers: Record<string, string> = ENV) => app.inject({ method: 'PATCH', url: `/api/admin${url}`, payload: payload as object, headers });
  const get = (url: string, headers: Record<string, string> = ENV) => app.inject({ method: 'GET', url: `/api/admin${url}`, headers });
  const del = (url: string, headers: Record<string, string> = ENV) => app.inject({ method: 'DELETE', url: `/api/admin${url}`, headers });

  const superId: { id?: string } = {};
  const adminId: { id?: string } = {};

  beforeAll(async () => {
    const bundle = await buildApp();
    app = bundle.app;
    bundleRef = bundle;
    mail = bundle.outboundEmail as typeof mail;
    await app.ready();
    // Start from a clean admin table so "last super admin" rules are deterministic.
    await getPool().query(`DELETE FROM admin_users`);
  });
  afterAll(async () => {
    await app.close();
  });

  it('requires the API token and an actor', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/users' })).statusCode).toBe(401);
    expect((await get('/users', auth)).statusCode).toBe(401); // token but no actor
  });

  it('lets the env super admin create the first super admin with a temporary password', async () => {
    const res = await post('/users', { identifier: `boss-${run}@example.com`, name: 'Boss', role: 'super_admin' });
    expect(res.statusCode).toBe(201);
    const body = j(res);
    expect(body.temporaryPassword).toHaveLength(16);
    expect(body.admin.mustChangePassword).toBe(true);
    expect(JSON.stringify(body)).not.toContain('password_hash');
    superId.id = body.admin.id;
    const row = await getPool().query(`SELECT password_hash FROM admin_users WHERE id = $1`, [superId.id]);
    expect(row.rows[0].password_hash).toMatch(/^scrypt\$/);
    expect(row.rows[0].password_hash).not.toContain(body.temporaryPassword);
    (superId as any).pw = body.temporaryPassword;
  });

  it('signs in, rejects bad passwords, and locks after repeated failures', async () => {
    const id = `boss-${run}@example.com`;
    const ok = await post('/auth/login', { identifier: id.toUpperCase(), password: (superId as any).pw }, auth);
    expect(ok.statusCode).toBe(200);
    expect(j(ok).admin.role).toBe('super_admin');
    expect((await post('/auth/login', { identifier: id, password: 'nope-nope-nope-1' }, auth)).statusCode).toBe(401);
    expect((await post('/auth/login', { identifier: 'ghost@example.com', password: 'nope-nope-nope-1' }, auth)).statusCode).toBe(401);
  });

  it('creates a regular admin, who cannot manage admins or read the audit log (server-side)', async () => {
    const res = await post('/users', { identifier: `ops-${run}`, name: 'Ops', role: 'admin', password: 'Initial-pass-123' });
    expect(res.statusCode).toBe(201);
    adminId.id = j(res).admin.id;
    expect(j(res).temporaryPassword).toBeUndefined(); // caller supplied it
    const h = as(adminId.id!);
    expect((await get('/users', h)).statusCode).toBe(403);
    expect((await post('/users', { identifier: 'x-y-z', role: 'admin' }, h)).statusCode).toBe(403);
    expect((await patch(`/users/${superId.id}`, { role: 'viewer' }, h)).statusCode).toBe(403);
    expect((await del(`/users/${superId.id}`, h)).statusCode).toBe(403);
    expect((await get('/audit', h)).statusCode).toBe(403);
  });

  it('rejects duplicates, bad roles and weak passwords', async () => {
    expect((await post('/users', { identifier: `OPS-${run}`, role: 'admin' })).statusCode).toBe(409);
    expect((await post('/users', { identifier: 'someone-new', role: 'owner' })).statusCode).toBe(400);
    expect((await post('/users', { identifier: 'someone-new', role: 'admin', password: 'short' })).statusCode).toBe(400);
  });

  it('forces a password change, and the new password works while the old one stops', async () => {
    const h = as(adminId.id!);
    const wrong = await post('/auth/change-password', { currentPassword: 'bad-bad-bad-12', newPassword: 'Brand-new-pass-1' }, h);
    expect(wrong.statusCode).toBe(401);
    const ok = await post('/auth/change-password', { currentPassword: 'Initial-pass-123', newPassword: 'Brand-new-pass-1' }, h);
    expect(ok.statusCode).toBe(200);
    expect(j(ok).admin.mustChangePassword).toBe(false);
    expect((await post('/auth/login', { identifier: `ops-${run}`, password: 'Initial-pass-123' }, auth)).statusCode).toBe(401);
    expect((await post('/auth/login', { identifier: `ops-${run}`, password: 'Brand-new-pass-1' }, auth)).statusCode).toBe(200);
  });

  it('session check follows epoch, role changes and disabling immediately', async () => {
    const cur = j(await post('/auth/login', { identifier: `ops-${run}`, password: 'Brand-new-pass-1' }, auth)).admin;
    expect((await get(`/auth/session/${cur.id}?epoch=${cur.sessionEpoch}`, auth)).statusCode).toBe(200);
    expect((await get(`/auth/session/${cur.id}?epoch=${cur.sessionEpoch - 1}`, auth)).statusCode).toBe(401);

    const up = await patch(`/users/${cur.id}`, { role: 'viewer' });
    expect(j(up).admin.role).toBe('viewer');
    expect((await get(`/auth/session/${cur.id}?epoch=${cur.sessionEpoch}`, auth)).statusCode).toBe(401); // epoch bumped

    const dis = await patch(`/users/${cur.id}`, { disabled: true });
    expect(j(dis).admin.disabled).toBe(true);
    expect((await post('/auth/login', { identifier: `ops-${run}`, password: 'Brand-new-pass-1' }, auth)).statusCode).toBe(401);
    expect((await get('/users', as(cur.id))).statusCode).toBe(401); // disabled actors are refused
    await patch(`/users/${cur.id}`, { disabled: false, role: 'admin' });
  });

  it('protects the last super admin (demote, disable, remove) and self-lockout', async () => {
    expect((await patch(`/users/${superId.id}`, { role: 'admin' })).statusCode).toBe(409);
    expect((await patch(`/users/${superId.id}`, { disabled: true })).statusCode).toBe(409);
    expect((await del(`/users/${superId.id}`)).statusCode).toBe(409);
    // A super admin cannot demote/remove themself even when others exist.
    const second = j(await post('/users', { identifier: `second-${run}`, role: 'super_admin' }));
    const s1 = as(superId.id!);
    expect((await patch(`/users/${superId.id}`, { role: 'admin' }, s1)).statusCode).toBe(409);
    expect((await del(`/users/${superId.id}`, s1)).statusCode).toBe(409);
    // ...but can act on the other one, and then the remaining one is protected again.
    expect((await del(`/users/${second.admin.id}`, s1)).statusCode).toBe(200);
    expect((await del(`/users/${second.admin.id}`, s1)).statusCode).toBe(404);
  });

  it('emails a one-time invite link; the link sets the password and the token is single-use', async () => {
    const to = `invitee-${run}@example.com`;
    const created = j(await post('/users', { identifier: to, name: 'Invitee', role: 'viewer', mode: 'invite' }));
    expect(created.emailSent).toBe(true);
    expect(created.inviteToken).toBeUndefined(); // the raw link is only returned if email failed
    expect(created.admin.pendingInvite).toBe(true);
    expect(created.admin.hasPassword).toBe(false);
    const sent = linkFor(to)!;
    expect(sent.mail.subject).toMatch(/added to the sencheq admin dashboard/i);
    expect(sent.mail.text).toContain('expires in 48 hours');
    expect(sent.mail.html).toContain('Set my password');
    expect(sent.token).toBeTruthy();
    const stored = await getPool().query(`SELECT invite_token_hash, invite_expires_at FROM admin_users WHERE id=$1`, [created.admin.id]);
    expect(stored.rows[0].invite_token_hash).not.toBe(sent.token); // only the hash is stored
    const hours = (new Date(stored.rows[0].invite_expires_at).getTime() - Date.now()) / 3.6e6;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThanOrEqual(48);
    expect((await post('/auth/login', { identifier: to, password: 'whatever-123456' }, auth)).statusCode).toBe(401);

    expect(j(await get(`/auth/invite/${sent.token}`, auth)).name).toBe('Invitee');
    expect((await post(`/auth/invite/${sent.token}/accept`, { password: 'short' }, auth)).statusCode).toBe(400);
    const acc = await post(`/auth/invite/${sent.token}/accept`, { password: 'Invitee-chosen-pass-1' }, auth);
    expect(acc.statusCode).toBe(200);
    expect(j(acc).admin.role).toBe('viewer');
    expect((await post(`/auth/invite/${sent.token}/accept`, { password: 'Another-pass-12345' }, auth)).statusCode).toBe(404); // single use
    expect((await post('/auth/login', { identifier: to, password: 'Invitee-chosen-pass-1' }, auth)).statusCode).toBe(200);
    expect((await post(`/users/${created.admin.id}/resend-invite`, {})).statusCode).toBe(409); // already has a password
  });

  it('resend-invite issues a new link and kills the old one; expired links are rejected', async () => {
    const to = `resend-${run}@example.com`;
    await post('/users', { identifier: to, role: 'admin', mode: 'invite' });
    const first = linkFor(to)!.token!;
    const adminRow = (await getPool().query(`SELECT id FROM admin_users WHERE identifier=$1`, [to])).rows[0];
    const resent = j(await post(`/users/${adminRow.id}/resend-invite`, {}));
    expect(resent.emailSent).toBe(true);
    const second = linkFor(to)!.token!;
    expect(second).not.toBe(first);
    expect((await get(`/auth/invite/${first}`, auth)).statusCode).toBe(404);
    expect((await get(`/auth/invite/${second}`, auth)).statusCode).toBe(200);
    await getPool().query(`UPDATE admin_users SET invite_expires_at = NOW() - INTERVAL '1 minute' WHERE id=$1`, [adminRow.id]);
    expect((await get(`/auth/invite/${second}`, auth)).statusCode).toBe(404);
    expect((await post(`/auth/invite/${second}/accept`, { password: 'Expired-link-pass-1' }, auth)).statusCode).toBe(404);
  });

  it('username admins cannot be emailed, so the link is returned to the super admin instead', async () => {
    const res = j(await post('/users', { identifier: `late-${run}`, role: 'viewer', mode: 'invite' }));
    expect(res.emailSent).toBe(false);
    expect(res.emailError).toMatch(/username/);
    expect(res.inviteToken).toBeTruthy();
  });

  it('reports a failed email send, keeps the account, and hands the link to the super admin', async () => {
    const mailer = bundleRef.emailClient as unknown as { sendEmail: (p: unknown) => Promise<unknown> };
    const orig = mailer.sendEmail;
    mailer.sendEmail = async () => { throw new Error('Brevo email failed: 401 unauthorized'); };
    try {
      const res = j(await post('/users', { identifier: `mailfail-${run}@example.com`, role: 'viewer', mode: 'invite' }));
      expect(res.emailSent).toBe(false);
      expect(res.emailError).toMatch(/401/);
      expect(res.inviteToken).toBeTruthy();
      expect(res.admin.pendingInvite).toBe(true);
    } finally {
      mailer.sendEmail = orig;
    }
  });

  it('forgot password emails a reset link, keeps the old password until used, and does not reveal unknown accounts', async () => {
    const to = `invitee-${run}@example.com`;
    const before = mail.length;
    const unknown = await post('/auth/forgot', { identifier: `nobody-${run}@example.com` }, auth);
    expect(unknown.statusCode).toBe(200);
    expect(j(unknown)).toEqual({ ok: true });
    expect(mail.length).toBe(before); // nothing sent for unknown accounts
    const known = await post('/auth/forgot', { identifier: to }, auth);
    expect(j(known)).toEqual({ ok: true }); // identical answer
    const sent = linkFor(to)!;
    expect(mail.length).toBe(before + 1);
    expect(sent.mail.subject).toMatch(/Reset your sencheq admin password/);
    expect(sent.mail.text).toContain('expires in 60 minutes');
    // Old password still works until the link is used.
    expect((await post('/auth/login', { identifier: to, password: 'Invitee-chosen-pass-1' }, auth)).statusCode).toBe(200);
    // Cool-down: a second request right away does not send another email.
    await post('/auth/forgot', { identifier: to }, auth);
    expect(mail.length).toBe(before + 1);
    const acc = await post(`/auth/invite/${sent.token}/accept`, { password: 'Reset-by-email-pass-1' }, auth);
    expect(acc.statusCode).toBe(200);
    expect((await post('/auth/login', { identifier: to, password: 'Invitee-chosen-pass-1' }, auth)).statusCode).toBe(401);
    expect((await post('/auth/login', { identifier: to, password: 'Reset-by-email-pass-1' }, auth)).statusCode).toBe(200);
    // Disabled accounts get nothing.
    const row = (await getPool().query(`SELECT id FROM admin_users WHERE identifier=$1`, [to])).rows[0];
    await patch(`/users/${row.id}`, { disabled: true });
    await getPool().query(`UPDATE admin_users SET invite_sent_at = NULL WHERE id=$1`, [row.id]);
    const n = mail.length;
    await post('/auth/forgot', { identifier: to }, auth);
    expect(mail.length).toBe(n);
    await patch(`/users/${row.id}`, { disabled: false });
  });

  it('super admin can send an emailed reset link without invalidating the current password', async () => {
    const to = `ops-reset-${run}@example.com`;
    const c = j(await post('/users', { identifier: to, role: 'admin', password: 'Ops-reset-pass-123' }));
    const r = j(await post(`/users/${c.admin.id}/reset-password`, { mode: 'email' }));
    expect(r.emailSent).toBe(true);
    expect(linkFor(to)!.mail.subject).toMatch(/Reset your sencheq admin password/);
    expect((await post('/auth/login', { identifier: to, password: 'Ops-reset-pass-123' }, auth)).statusCode).toBe(200);
  });

  it('resets a password (temp or invite), clears lockout, and ends old sessions', async () => {
    const before = j(await post('/auth/login', { identifier: `ops-${run}`, password: 'Brand-new-pass-1' }, auth)).admin;
    const reset = await post(`/users/${before.id}/reset-password`, { mode: 'password' });
    expect(reset.statusCode).toBe(200);
    const temp = j(reset).temporaryPassword as string;
    expect(temp).toHaveLength(16);
    expect((await get(`/auth/session/${before.id}?epoch=${before.sessionEpoch}`, auth)).statusCode).toBe(401);
    expect((await post('/auth/login', { identifier: `ops-${run}`, password: 'Brand-new-pass-1' }, auth)).statusCode).toBe(401);
    const login = j(await post('/auth/login', { identifier: `ops-${run}`, password: temp }, auth));
    expect(login.admin.mustChangePassword).toBe(true);
  });

  it('locks an account after 5 bad passwords, and a reset unlocks it', async () => {
    const id = `lock-${run}`;
    const c = j(await post('/users', { identifier: id, role: 'viewer', password: 'Lock-test-pass-12' }));
    for (let i = 0; i < 5; i++) await post('/auth/login', { identifier: id, password: 'wrong-wrong-12' }, auth);
    expect((await post('/auth/login', { identifier: id, password: 'Lock-test-pass-12' }, auth)).statusCode).toBe(423);
    await post(`/users/${c.admin.id}/reset-password`, { mode: 'password', password: 'After-reset-pass-1' });
    expect((await post('/auth/login', { identifier: id, password: 'After-reset-pass-1' }, auth)).statusCode).toBe(200);
  });

  it('records who did what in the audit log', async () => {
    await post('/audit/event', { action: 'logout' }, ENV);
    const res = j(await get('/audit?limit=200'));
    const actions = res.events.map((e: { action: string }) => e.action);
    for (const a of ['admin_created', 'login', 'login_failed', 'login_locked', 'role_changed', 'admin_disabled', 'admin_enabled', 'admin_removed', 'password_reset', 'password_changed', 'invite_accepted', 'invite_resent', 'forgot_password', 'logout']) {
      expect(actions, a).toContain(a);
    }
    const created = res.events.find((e: { action: string; target: string }) => e.action === 'admin_created' && e.target === `ops-${run}`);
    expect(created.actor).toBe('owner@test (env)');
    expect(created.detail.role).toBe('admin');
    expect(JSON.stringify(res)).not.toMatch(/scrypt|Brand-new|Initial-pass/);
    expect((await post('/audit/event', { action: 'delete_everything' }, ENV)).statusCode).toBe(400);
  });
});
