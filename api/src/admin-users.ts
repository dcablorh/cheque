import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { adminInviteEmail, adminPasswordResetEmail, type EmailContent } from '@cheque/notify';

/**
 * Multi-admin accounts for the Sencheq admin dashboard, stored in Postgres (admin_users) with an
 * append-only audit trail (admin_audit_log). All routes sit behind ADMIN_API_TOKEN (see
 * admin-routes.ts). The dashboard's server forwards who is acting in `x-admin-actor`
 * ("env" for the environment-configured break-glass super admin, otherwise an admin_users id);
 * management routes re-check that actor's role in the database, so a regular admin can never
 * manage admins even if the dashboard were bypassed.
 */

export const ADMIN_ROLES = ['super_admin', 'admin', 'viewer'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: Buffer, len: number, opts: crypto.ScryptOptions) => Promise<Buffer>;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const INVITE_HOURS = 48;
const RESET_MINUTES = 60;
const FORGOT_COOLDOWN_SECS = 60;
export const MIN_PASSWORD = 12;

/** scrypt$N$r$p$saltB64$hashB64 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Always burn a scrypt even for unknown users/no password, so timing doesn't reveal which exist.
  const parts = (stored ?? '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    await scrypt(password, Buffer.alloc(16), 64, SCRYPT);
    return false;
  }
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const got = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem,
  });
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

function sha256(v: string): string {
  return crypto.createHash('sha256').update(v).digest('hex');
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function generateTempPassword(len = 16): string {
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

export function normalizeIdentifier(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._@+-]{2,253}$/.test(v) ? v : null;
}

function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== 'string') return 'Password is required.';
  if (pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 200) return 'Password is too long.';
  return null;
}

interface AdminRow extends QueryResultRow {
  id: string;
  identifier: string;
  name: string;
  role: AdminRole;
  password_hash: string | null;
  must_change_password: boolean;
  disabled: boolean;
  session_epoch: number;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  failed_attempts: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_by: string | null;
  created_at: Date;
}

function publicAdmin(r: AdminRow) {
  const now = Date.now();
  return {
    id: r.id,
    identifier: r.identifier,
    name: r.name,
    role: r.role,
    disabled: r.disabled,
    mustChangePassword: r.must_change_password,
    hasPassword: !!r.password_hash,
    pendingInvite: !!r.invite_token_hash && !!r.invite_expires_at && r.invite_expires_at.getTime() > now,
    inviteExpiresAt: r.invite_expires_at,
    locked: !!r.locked_until && r.locked_until.getTime() > now,
    lastLoginAt: r.last_login_at,
    createdBy: r.created_by,
    createdAt: r.created_at,
    sessionEpoch: r.session_epoch,
  };
}

type Db = Pool | PoolClient;

async function audit(
  db: Db,
  actor: { id: string | null; label: string },
  action: string,
  target?: { id?: string | null; label?: string | null },
  detail: Record<string, unknown> = {},
) {
  await db.query(
    `INSERT INTO admin_audit_log (actor_id, actor_label, action, target_id, target_label, detail)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
    [actor.id, actor.label.slice(0, 254), action, target?.id ?? null, target?.label ?? null, JSON.stringify(detail)],
  );
}

interface Actor {
  id: string | null; // null for the env break-glass super admin
  label: string;
  role: AdminRole;
}

export function registerAdminUserRoutes(deps: {
  app: FastifyInstance;
  pool: Pool;
  guard: (request: FastifyRequest, reply: FastifyReply) => boolean;
  /** Same mailer as the rest of the app (Brevo via EMAIL_API_KEY; captured locally in dev/test). */
  emailClient: { sendEmail(p: { to: string; subject: string; text: string; html?: string }): Promise<unknown> };
  /** Public origin of the dashboard, used in emailed links (NEXT_PUBLIC_APP_URL). */
  appUrl: string;
}): void {
  const { app, pool, guard, emailClient } = deps;
  const appUrl = deps.appUrl.replace(/\/$/, '');
  const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

  /** Resolves the acting admin from the trusted dashboard server's headers; null = reply already sent. */
  async function actorOf(request: FastifyRequest, reply: FastifyReply): Promise<Actor | null> {
    const raw = String(request.headers['x-admin-actor'] ?? '');
    if (raw === 'env') {
      const label = String(request.headers['x-admin-actor-label'] ?? 'env super admin').replace(/[^\w@.+\- ]/g, '').slice(0, 120) || 'env super admin';
      return { id: null, label: `${label} (env)`, role: 'super_admin' };
    }
    if (!isUuid(raw)) {
      reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Missing admin actor.' });
      return null;
    }
    const res = await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [raw]);
    const row = res.rows[0];
    if (!row || row.disabled) {
      reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Admin account is not active.' });
      return null;
    }
    return { id: row.id, label: row.identifier, role: row.role };
  }

  async function superActor(request: FastifyRequest, reply: FastifyReply): Promise<Actor | null> {
    if (!guard(request, reply)) return null;
    const actor = await actorOf(request, reply);
    if (!actor) return null;
    if (actor.role !== 'super_admin') {
      reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Super admin only.' });
      return null;
    }
    return actor;
  }

  const inTx = async <T>(fn: (c: PoolClient) => Promise<T>): Promise<T> => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  };

  /** Number of super admins other than `excludeId` that can still sign in. Locks them to avoid races. */
  async function otherActiveSupers(c: PoolClient, excludeId: string): Promise<number> {
    const res = await c.query(
      `SELECT id FROM admin_users
        WHERE role = 'super_admin' AND disabled = FALSE AND password_hash IS NOT NULL AND id <> $1
        FOR UPDATE`,
      [excludeId],
    );
    return res.rowCount ?? 0;
  }

  function credential(mode: unknown, password: unknown): { error?: string; mode: 'password' | 'invite'; password?: string } {
    if (mode === 'invite') return { mode: 'invite' };
    const supplied = typeof password === 'string' && password.length > 0;
    if (supplied) {
      const problem = passwordProblem(password);
      if (problem) return { mode: 'password', error: problem };
      return { mode: 'password', password: password as string };
    }
    return { mode: 'password', password: generateTempPassword() };
  }

  type LinkKind = 'invite' | 'reset';
  const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

  /** Stores a fresh one-time token (replacing any earlier one) and returns the raw token. */
  async function issueLink(db: Db, id: string, kind: LinkKind): Promise<string> {
    const token = crypto.randomBytes(32).toString('base64url');
    await db.query(
      `UPDATE admin_users
          SET invite_token_hash = $2,
              invite_expires_at = NOW() + ($3 || ' minutes')::interval,
              invite_sent_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [id, sha256(token), String(kind === 'invite' ? INVITE_HOURS * 60 : RESET_MINUTES)],
    );
    return token;
  }

  /** Emails the link when the identifier is an email address. Never throws. */
  async function deliver(
    row: Pick<AdminRow, 'identifier' | 'name' | 'role'>,
    token: string,
    kind: LinkKind,
    invitedBy: string,
  ): Promise<{ emailSent: boolean; emailError?: string }> {
    if (!isEmail(row.identifier)) return { emailSent: false, emailError: 'This admin uses a username, not an email address, so no email can be sent.' };
    const url = `${appUrl}/admin/invite/${token}`;
    const mail: EmailContent =
      kind === 'invite'
        ? adminInviteEmail({ name: row.name, role: row.role, invitedBy, url, hours: INVITE_HOURS })
        : adminPasswordResetEmail({ name: row.name, url, minutes: RESET_MINUTES });
    try {
      await emailClient.sendEmail({ to: row.identifier, subject: mail.subject, text: mail.text, html: mail.html });
      return { emailSent: true };
    } catch (e) {
      return { emailSent: false, emailError: (e as Error).message.slice(0, 200) };
    }
  }

  // ---- Sign-in (called server-to-server by the dashboard's login route) ----------------------

  app.post<{ Body: { identifier?: string; password?: string } }>('/admin/auth/login', async (request, reply) => {
    if (!guard(request, reply)) return;
    const id = normalizeIdentifier(request.body?.identifier);
    const password = typeof request.body?.password === 'string' ? request.body.password : '';
    const res = id ? await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE LOWER(identifier) = $1`, [id]) : { rows: [] as AdminRow[] };
    const row = res.rows[0];
    if (row?.locked_until && row.locked_until.getTime() > Date.now()) {
      return reply.code(423).send({ statusCode: 423, error: 'Locked', message: 'Too many failed attempts. Try again later.' });
    }
    const ok = await verifyPassword(password, row?.password_hash ?? null);
    if (!row || !ok || row.disabled) {
      if (row && !row.disabled) {
        const attempts = row.failed_attempts + 1;
        const lock = attempts >= MAX_FAILED;
        await pool.query(
          `UPDATE admin_users SET failed_attempts = $2, locked_until = CASE WHEN $3 THEN NOW() + ($4 || ' minutes')::interval ELSE locked_until END, updated_at = NOW() WHERE id = $1`,
          [row.id, lock ? 0 : attempts, lock, String(LOCK_MINUTES)],
        );
        await audit(pool, { id: row.id, label: row.identifier }, lock ? 'login_locked' : 'login_failed');
      }
      return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Invalid credentials.' });
    }
    await pool.query(`UPDATE admin_users SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1`, [row.id]);
    await audit(pool, { id: row.id, label: row.identifier }, 'login');
    return { admin: publicAdmin({ ...row, last_login_at: new Date() }) };
  });

  /** Fresh account state for an existing session (role changes, disable and password resets apply at once). */
  app.get<{ Params: { id: string }; Querystring: { epoch?: string } }>('/admin/auth/session/:id', async (request, reply) => {
    if (!guard(request, reply)) return;
    if (!isUuid(request.params.id)) return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Invalid session.' });
    const res = await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [request.params.id]);
    const row = res.rows[0];
    if (!row || row.disabled || String(row.session_epoch) !== String(request.query.epoch ?? '')) {
      return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Session is no longer valid.' });
    }
    return { admin: publicAdmin(row) };
  });

  app.post<{ Body: { currentPassword?: string; newPassword?: string } }>('/admin/auth/change-password', async (request, reply) => {
    if (!guard(request, reply)) return;
    const actor = await actorOf(request, reply);
    if (!actor) return;
    if (!actor.id) return reply.badRequest('The environment super admin changes its password in the environment settings.');
    const problem = passwordProblem(request.body?.newPassword);
    if (problem) return reply.badRequest(problem);
    const res = await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [actor.id]);
    const row = res.rows[0];
    if (!row || !(await verifyPassword(request.body?.currentPassword ?? '', row.password_hash))) {
      return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Current password is incorrect.' });
    }
    if (request.body!.newPassword === request.body!.currentPassword) return reply.badRequest('Choose a different password.');
    const hash = await hashPassword(request.body!.newPassword!);
    const upd = await pool.query<AdminRow>(
      `UPDATE admin_users SET password_hash = $2, must_change_password = FALSE, session_epoch = session_epoch + 1, updated_at = NOW()
        WHERE id = $1 RETURNING *`,
      [row.id, hash],
    );
    await audit(pool, actor, 'password_changed', { id: row.id, label: row.identifier });
    return { admin: publicAdmin(upd.rows[0]) };
  });

  /** Public "forgot password": always answers the same, so it cannot be used to find out who is an admin. */
  app.post<{ Body: { identifier?: string } }>('/admin/auth/forgot', async (request, reply) => {
    if (!guard(request, reply)) return;
    const id = normalizeIdentifier(request.body?.identifier);
    if (id && isEmail(id)) {
      const row = (await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE LOWER(identifier) = $1 AND disabled = FALSE`, [id])).rows[0];
      const cooled = row?.invite_sent_at && Date.now() - row.invite_sent_at.getTime() < FORGOT_COOLDOWN_SECS * 1000;
      if (row && !cooled) {
        const kind: LinkKind = row.password_hash ? 'reset' : 'invite';
        const token = await issueLink(pool, row.id, kind);
        const sent = await deliver(row, token, kind, 'a super admin');
        await audit(pool, { id: row.id, label: row.identifier }, 'forgot_password', { id: row.id, label: row.identifier }, { emailSent: sent.emailSent });
      }
    }
    return { ok: true };
  });

  // ---- Invite links --------------------------------------------------------------------------

  app.get<{ Params: { token: string } }>('/admin/auth/invite/:token', async (request, reply) => {
    if (!guard(request, reply)) return;
    const res = await pool.query<AdminRow>(
      `SELECT * FROM admin_users WHERE invite_token_hash = $1 AND invite_expires_at > NOW() AND disabled = FALSE`,
      [sha256(request.params.token)],
    );
    if (!res.rows[0]) return reply.notFound('This invite link is invalid or has expired.');
    return { name: res.rows[0].name, identifier: res.rows[0].identifier, role: res.rows[0].role };
  });

  app.post<{ Params: { token: string }; Body: { password?: string } }>('/admin/auth/invite/:token/accept', async (request, reply) => {
    if (!guard(request, reply)) return;
    const problem = passwordProblem(request.body?.password);
    if (problem) return reply.badRequest(problem);
    const hash = await hashPassword(request.body!.password!);
    // One-time: the token is cleared in the same statement that sets the password.
    const res = await pool.query<AdminRow>(
      `UPDATE admin_users
          SET password_hash = $2, invite_token_hash = NULL, invite_expires_at = NULL, invite_sent_at = NULL, must_change_password = FALSE,
              session_epoch = session_epoch + 1, last_login_at = NOW(), failed_attempts = 0, locked_until = NULL, updated_at = NOW()
        WHERE invite_token_hash = $1 AND invite_expires_at > NOW() AND disabled = FALSE
        RETURNING *`,
      [sha256(request.params.token), hash],
    );
    const row = res.rows[0];
    if (!row) return reply.notFound('This invite link is invalid or has expired.');
    await audit(pool, { id: row.id, label: row.identifier }, 'invite_accepted', { id: row.id, label: row.identifier });
    return { admin: publicAdmin(row) };
  });

  // ---- Management (super admin only) ---------------------------------------------------------

  app.get('/admin/users', async (request, reply) => {
    if (!(await superActor(request, reply))) return;
    const res = await pool.query<AdminRow>(
      `SELECT * FROM admin_users ORDER BY CASE role WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, created_at`,
    );
    return { admins: res.rows.map(publicAdmin) };
  });

  app.post<{ Body: { identifier?: string; name?: string; role?: string; mode?: string; password?: string } }>('/admin/users', async (request, reply) => {
    const actor = await superActor(request, reply);
    if (!actor) return;
    const identifier = normalizeIdentifier(request.body?.identifier);
    if (!identifier) return reply.badRequest('Enter an email or username (3+ characters; letters, numbers and . _ @ + -).');
    const name = String(request.body?.name ?? '').trim().slice(0, 120) || identifier;
    const role = request.body?.role as AdminRole;
    if (!ADMIN_ROLES.includes(role)) return reply.badRequest('Role must be super_admin, admin or viewer.');
    const cred = credential(request.body?.mode, request.body?.password);
    if (cred.error) return reply.badRequest(cred.error);

    const hash = cred.password ? await hashPassword(cred.password) : null;
    try {
      const res = await pool.query<AdminRow>(
        `INSERT INTO admin_users (identifier, name, role, password_hash, must_change_password, created_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [identifier, name, role, hash, cred.mode === 'password', actor.label],
      );
      let row = res.rows[0];
      let delivery: { emailSent: boolean; emailError?: string } | undefined;
      let inviteToken: string | undefined;
      if (cred.mode === 'invite') {
        inviteToken = await issueLink(pool, row.id, 'invite');
        row = (await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [row.id])).rows[0];
        delivery = await deliver(row, inviteToken, 'invite', actor.label);
      }
      await audit(pool, actor, 'admin_created', { id: row.id, label: row.identifier }, { role, credential: cred.mode, emailSent: delivery?.emailSent });
      return reply.code(201).send({
        admin: publicAdmin(row),
        // Shown once; only hashes are stored. The raw link is returned only when it could not be emailed.
        temporaryPassword: cred.mode === 'password' && !request.body?.password ? cred.password : undefined,
        inviteToken: delivery && !delivery.emailSent ? inviteToken : undefined,
        emailSent: delivery?.emailSent,
        emailError: delivery?.emailError,
        inviteExpiresInHours: inviteToken ? INVITE_HOURS : undefined,
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') return reply.conflict('An admin with that email or username already exists.');
      throw e;
    }
  });

  app.patch<{ Params: { id: string }; Body: { role?: string; disabled?: boolean; name?: string } }>('/admin/users/:id', async (request, reply) => {
    const actor = await superActor(request, reply);
    if (!actor) return;
    const { id } = request.params;
    if (!isUuid(id)) return reply.notFound('Admin not found');
    const body = request.body ?? {};
    if (body.role !== undefined && !ADMIN_ROLES.includes(body.role as AdminRole)) return reply.badRequest('Invalid role.');
    return inTx(async (c) => {
      const cur = (await c.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!cur) return reply.notFound('Admin not found');
      const demoting = body.role !== undefined && body.role !== 'super_admin' && cur.role === 'super_admin';
      const disabling = body.disabled === true && !cur.disabled;
      if ((demoting || disabling) && actor.id === cur.id) {
        return reply.conflict('You cannot demote or disable your own account. Ask another super admin.');
      }
      if ((demoting || disabling) && cur.role === 'super_admin' && !cur.disabled && cur.password_hash) {
        if ((await otherActiveSupers(c, cur.id)) === 0) {
          return reply.conflict('This is the last super admin. Add another super admin first.');
        }
      }
      const role = body.role ?? cur.role;
      const disabled = body.disabled ?? cur.disabled;
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 120) || cur.name : cur.name;
      // Role changes and disabling end existing sessions at once.
      const bump = role !== cur.role || (disabled && !cur.disabled);
      const upd = await c.query<AdminRow>(
        `UPDATE admin_users SET role = $2, disabled = $3, name = $4, session_epoch = session_epoch + $5, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [id, role, disabled, name, bump ? 1 : 0],
      );
      const t = { id, label: cur.identifier };
      if (role !== cur.role) await audit(c, actor, 'role_changed', t, { from: cur.role, to: role });
      if (disabled !== cur.disabled) await audit(c, actor, disabled ? 'admin_disabled' : 'admin_enabled', t);
      if (name !== cur.name) await audit(c, actor, 'name_changed', t);
      return { admin: publicAdmin(upd.rows[0]) };
    });
  });

  app.post<{ Params: { id: string }; Body: { mode?: string; password?: string } }>('/admin/users/:id/reset-password', async (request, reply) => {
    const actor = await superActor(request, reply);
    if (!actor) return;
    const { id } = request.params;
    if (!isUuid(id)) return reply.notFound('Admin not found');
    const emailMode = request.body?.mode === 'email' || request.body?.mode === 'invite';
    const cur = (await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [id])).rows[0];
    if (!cur) return reply.notFound('Admin not found');
    if (emailMode) {
      // Emailed reset: the current password keeps working until the link is used.
      const token = await issueLink(pool, id, 'reset');
      const delivery = await deliver(cur, token, 'reset', actor.label);
      await audit(pool, actor, 'password_reset', { id, label: cur.identifier }, { credential: 'email', emailSent: delivery.emailSent });
      const row = (await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [id])).rows[0];
      return { admin: publicAdmin(row), emailSent: delivery.emailSent, emailError: delivery.emailError, inviteToken: delivery.emailSent ? undefined : token, inviteExpiresInMinutes: RESET_MINUTES };
    }
    const cred = credential('password', request.body?.password);
    if (cred.error) return reply.badRequest(cred.error);
    const hash = await hashPassword(cred.password!);
    const res = await pool.query<AdminRow>(
      `UPDATE admin_users
          SET password_hash = $2, must_change_password = TRUE, invite_token_hash = NULL, invite_expires_at = NULL,
              session_epoch = session_epoch + 1, failed_attempts = 0, locked_until = NULL, updated_at = NOW()
        WHERE id = $1 RETURNING *`,
      [id, hash],
    );
    await audit(pool, actor, 'password_reset', { id, label: cur.identifier }, { credential: 'password' });
    return { admin: publicAdmin(res.rows[0]), temporaryPassword: request.body?.password ? undefined : cred.password };
  });

  /** New invite email for someone who has not set a password yet (the old link stops working). */
  app.post<{ Params: { id: string } }>('/admin/users/:id/resend-invite', async (request, reply) => {
    const actor = await superActor(request, reply);
    if (!actor) return;
    const { id } = request.params;
    if (!isUuid(id)) return reply.notFound('Admin not found');
    const cur = (await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [id])).rows[0];
    if (!cur) return reply.notFound('Admin not found');
    if (cur.password_hash) return reply.conflict('This admin has already set a password. Use "Send reset link" instead.');
    if (cur.disabled) return reply.conflict('This admin is disabled.');
    const token = await issueLink(pool, id, 'invite');
    const delivery = await deliver(cur, token, 'invite', actor.label);
    await audit(pool, actor, 'invite_resent', { id, label: cur.identifier }, { emailSent: delivery.emailSent });
    const row = (await pool.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1`, [id])).rows[0];
    return { admin: publicAdmin(row), emailSent: delivery.emailSent, emailError: delivery.emailError, inviteToken: delivery.emailSent ? undefined : token, inviteExpiresInHours: INVITE_HOURS };
  });

  app.delete<{ Params: { id: string } }>('/admin/users/:id', async (request, reply) => {
    const actor = await superActor(request, reply);
    if (!actor) return;
    const { id } = request.params;
    if (!isUuid(id)) return reply.notFound('Admin not found');
    return inTx(async (c) => {
      const cur = (await c.query<AdminRow>(`SELECT * FROM admin_users WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!cur) return reply.notFound('Admin not found');
      if (actor.id === cur.id) return reply.conflict('You cannot remove your own account. Ask another super admin.');
      if (cur.role === 'super_admin' && !cur.disabled && cur.password_hash && (await otherActiveSupers(c, cur.id)) === 0) {
        return reply.conflict('This is the last super admin and cannot be removed.');
      }
      await c.query(`DELETE FROM admin_users WHERE id = $1`, [id]);
      await audit(c, actor, 'admin_removed', { id: null, label: cur.identifier }, { role: cur.role });
      return { ok: true };
    });
  });

  // ---- Audit log -----------------------------------------------------------------------------

  app.get<{ Querystring: { limit?: string } }>('/admin/audit', async (request, reply) => {
    if (!(await superActor(request, reply))) return;
    const limit = Math.min(Math.max(Number(request.query.limit) || 100, 1), 500);
    const res = await pool.query(
      `SELECT id::text, actor_label AS "actor", action, target_label AS "target", detail, created_at AS "at"
         FROM admin_audit_log ORDER BY id DESC LIMIT $1`,
      [limit],
    );
    return { events: res.rows };
  });

  /** Lets the dashboard record session events it owns (env-admin login, logout). */
  app.post<{ Body: { action?: string } }>('/admin/audit/event', async (request, reply) => {
    if (!guard(request, reply)) return;
    const actor = await actorOf(request, reply);
    if (!actor) return;
    const action = request.body?.action;
    if (action !== 'login' && action !== 'logout') return reply.badRequest('Unsupported action.');
    await audit(pool, actor, action);
    return { ok: true };
  });
}
