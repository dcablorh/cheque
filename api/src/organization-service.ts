/**
 * Organizations, memberships, invitations, policies and the audit trail.
 *
 * Every route is tenant-scoped: membership in the organization is checked before any
 * read or write, and cross-tenant lookups fail as not-found so tenants cannot probe each
 * other. Financial actions are further limited by role (see packages/core/organizations).
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import {
  MAX_APPROVERS_REQUIRED,
  evaluateApprovalPolicy,
  isOrgRole,
  normalizeOrgName,
  parsePolicyPatch,
  permissionsFor,
  validateInvitationRole,
  type OrgPermission,
  type OrgRole,
  type OrganizationPolicy,
} from '@cheque/core';
import type { SenderAuthService } from '@cheque/notify';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface OrganizationDeps {
  app: FastifyInstance;
  pool: Pool;
  authService: SenderAuthService;
  appUrl?: string;
}

export interface AuditEventInput {
  orgId: string;
  actorUserId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  outcome?: 'OK' | 'DENIED' | 'ERROR';
  /** Never put salaries, claim tokens or secrets in metadata. */
  metadata?: Record<string, string | number | boolean | null>;
}

export async function recordAuditEvent(
  db: Pool | PoolClient,
  event: AuditEventInput,
): Promise<void> {
  await db.query(
    `INSERT INTO audit_events (org_id, actor_user_id, action, entity_type, entity_id, outcome, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      event.orgId,
      event.actorUserId ?? null,
      event.action,
      event.entityType ?? null,
      event.entityId ?? null,
      event.outcome ?? 'OK',
      JSON.stringify(event.metadata ?? {}),
    ],
  );
}

export function createInvitationToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  return { token, tokenHash };
}

export function hashInvitationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function orgSlug(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'org';
  return `${base}-${crypto.randomBytes(4).toString('hex')}`;
}

export function mapPolicy(row: Record<string, unknown>): OrganizationPolicy & { updatedAt: string } {
  return {
    approvalThresholdStroops: BigInt(String(row.approval_threshold_stroops ?? 0)),
    approversRequired: Number(row.approvers_required ?? 1),
    selfApprovalAllowed: Boolean(row.self_approval_allowed),
    claimExpiryDays: Number(row.claim_expiry_days ?? 14),
    updatedAt: String(row.updated_at ?? ''),
  };
}

export function registerOrganizationRoutes({ app, pool, authService, appUrl }: OrganizationDeps) {
  const requireUser = (request: FastifyRequest, reply: FastifyReply): string | null => {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      reply.unauthorized('Missing bearer token');
      return null;
    }
    try {
      return authService.verifyAccessToken(header.slice(7)).sub;
    } catch (e) {
      reply.unauthorized((e as Error).message);
      return null;
    }
  };

  const loadMembership = async (userId: string, orgId: string): Promise<OrgRole | null> => {
    const res = await pool.query(
      `SELECT role FROM organization_members
        WHERE org_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [orgId, userId],
    );
    const role = res.rows[0]?.role;
    return isOrgRole(role) ? role : null;
  };

  /** Returns the caller's role when the permission is granted; otherwise replies and returns null. */
  const requirePermission = async (
    request: FastifyRequest,
    reply: FastifyReply,
    orgId: string,
    permission: OrgPermission,
  ): Promise<{ userId: string; role: OrgRole } | null> => {
    const userId = requireUser(request, reply);
    if (!userId) return null;
    const role = await loadMembership(userId, orgId);
    if (!role) {
      reply.notFound('Organization not found.');
      return null;
    }
    if (!permissionsFor(role).includes(permission)) {
      await recordAuditEvent(pool, {
        orgId,
        actorUserId: userId,
        action: permission,
        outcome: 'DENIED',
        entityType: 'permission',
      }).catch(() => undefined);
      reply.forbidden(`Your role (${role}) cannot ${permission}.`);
      return null;
    }
    return { userId, role };
  };

  const currentPolicy = async (orgId: string) => {
    const res = await pool.query(`SELECT * FROM organization_policies WHERE org_id = $1`, [orgId]);
    return res.rows[0] ? mapPolicy(res.rows[0]) : null;
  };

  // ---- Organizations ----------------------------------------------------------------------

  app.get('/organizations', async (request, reply) => {
    const userId = requireUser(request, reply);
    if (!userId) return;
    const res = await pool.query(
      `SELECT o.id, o.name, o.slug, o.network, o.created_at, m.role,
              (SELECT COUNT(*)::int FROM organization_members x WHERE x.org_id = o.id AND x.status = 'ACTIVE') AS member_count
         FROM organizations o
         JOIN organization_members m ON m.org_id = o.id AND m.user_id = $2 AND m.status = 'ACTIVE'
        WHERE TRUE
        ORDER BY o.created_at ASC`,
      [userId, userId],
    );
    return {
      organizations: res.rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        network: row.network,
        role: row.role,
        memberCount: Number(row.member_count),
        createdAt: row.created_at,
        permissions: permissionsFor(row.role as OrgRole),
      })),
    };
  });

  app.post<{ Body: { name?: string } }>('/organizations', async (request, reply) => {
    const userId = requireUser(request, reply);
    if (!userId) return;
    let name: string;
    try {
      name = normalizeOrgName(request.body?.name);
    } catch (e) {
      return reply.badRequest((e as Error).message);
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO organizations (name, slug, created_by) VALUES ($1, $2, $3) RETURNING *`,
        [name, orgSlug(name), userId],
      );
      const org = inserted.rows[0];
      await client.query(
        `INSERT INTO organization_members (org_id, user_id, role) VALUES ($1, $2, 'OWNER')`,
        [org.id, userId],
      );
      await client.query(`INSERT INTO organization_policies (org_id) VALUES ($1)`, [org.id]);
      await recordAuditEvent(client, {
        orgId: org.id,
        actorUserId: userId,
        action: 'org.created',
        entityType: 'organization',
        entityId: org.id,
      });
      await client.query('COMMIT');
      return reply.code(201).send({
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          network: org.network,
          role: 'OWNER',
          createdAt: org.created_at,
          permissions: permissionsFor('OWNER'),
        },
      });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  });

  app.get<{ Params: { id: string } }>('/organizations/:id', async (request, reply) => {
    const auth = await requirePermission(request, reply, request.params.id, 'org.read');
    if (!auth) return;
    const orgRes = await pool.query(`SELECT * FROM organizations WHERE id = $1`, [request.params.id]);
    const org = orgRes.rows[0];
    if (!org) return reply.notFound('Organization not found.');
    const membersRes = await pool.query(
      `SELECT m.user_id, m.role, m.status, m.created_at, u.email, u.name
         FROM organization_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.org_id = $1
        ORDER BY m.created_at ASC`,
      [request.params.id],
    );
    const invitesRes = await pool.query(
      `SELECT id, email, role, expires_at, created_at
         FROM organization_invitations
        WHERE org_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()
        ORDER BY created_at DESC`,
      [request.params.id],
    );
    return {
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        network: org.network,
        createdAt: org.created_at,
      },
      role: auth.role,
      permissions: permissionsFor(auth.role),
      policy: await currentPolicy(request.params.id),
      members: membersRes.rows.map((row) => ({
        userId: row.user_id,
        email: row.email,
        name: row.name,
        role: row.role,
        status: row.status,
        createdAt: row.created_at,
      })),
      invitations: invitesRes.rows.map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
    };
  });

  app.patch<{ Params: { id: string }; Body: { name?: string } }>('/organizations/:id', async (request, reply) => {
    const auth = await requirePermission(request, reply, request.params.id, 'org.manage');
    if (!auth) return;
    let name: string;
    try {
      name = normalizeOrgName(request.body?.name);
    } catch (e) {
      return reply.badRequest((e as Error).message);
    }
    const updated = await pool.query(
      `UPDATE organizations SET name = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [name, request.params.id],
    );
    await recordAuditEvent(pool, {
      orgId: request.params.id,
      actorUserId: auth.userId,
      action: 'org.updated',
      entityType: 'organization',
      entityId: request.params.id,
    });
    return {
      organization: {
        id: updated.rows[0].id,
        name: updated.rows[0].name,
        slug: updated.rows[0].slug,
        network: updated.rows[0].network,
      },
    };
  });

  // ---- Invitations ------------------------------------------------------------------------

  app.post<{ Params: { id: string }; Body: { email?: string; role?: string } }>(
    '/organizations/:id/invitations',
    async (request, reply) => {
      const auth = await requirePermission(request, reply, request.params.id, 'org.invite');
      if (!auth) return;
      const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply.badRequest('A valid email address is required.');
      let role: OrgRole;
      try {
        role = validateInvitationRole(request.body?.role, auth.role);
      } catch (e) {
        return reply.badRequest((e as Error).message);
      }
      const existingMember = await pool.query(
        `SELECT 1 FROM organization_members m JOIN users u ON u.id = m.user_id
          WHERE m.org_id = $1 AND lower(u.email) = $2 AND m.status = 'ACTIVE'`,
        [request.params.id, email],
      );
      if (existingMember.rowCount) return reply.conflict('That email already belongs to this organization.');

      const { token, tokenHash } = createInvitationToken();
      const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);
      const inserted = await pool.query(
        `INSERT INTO organization_invitations (org_id, email, role, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, expires_at`,
        [request.params.id, email, role, tokenHash, auth.userId, expiresAt.toISOString()],
      );
      await recordAuditEvent(pool, {
        orgId: request.params.id,
        actorUserId: auth.userId,
        action: 'invitation.created',
        entityType: 'invitation',
        entityId: inserted.rows[0].id,
        metadata: { role },
      });
      const baseUrl = (appUrl ?? '').replace(/\/$/, '');
      return reply.code(201).send({
        invitation: {
          id: inserted.rows[0].id,
          email,
          role,
          expiresAt: inserted.rows[0].expires_at,
          token,
          acceptUrl: baseUrl ? `${baseUrl}/app/settings?invite=${token}` : `/app/settings?invite=${token}`,
        },
      });
    },
  );

  app.post<{ Params: { id: string }; Body: { token?: string } }>(
    '/organizations/:id/invitations/accept',
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (!userId) return;
      const token = typeof request.body?.token === 'string' ? request.body.token.trim() : '';
      if (token.length < 20) return reply.badRequest('An invitation token is required.');
      const tokenHash = hashInvitationToken(token);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const invRes = await client.query(
          `SELECT i.* FROM organization_invitations i
            WHERE i.org_id = $1 AND i.token_hash = $2
              AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > NOW()
            FOR UPDATE`,
          [request.params.id, tokenHash],
        );
        const invitation = invRes.rows[0];
        if (!invitation) {
          await client.query('ROLLBACK');
          return reply.notFound('Invitation not found or expired.');
        }
        const userRes = await client.query(`SELECT id, email FROM users WHERE id = $1`, [userId]);
        const user = userRes.rows[0];
        if (!user || user.email.toLowerCase() !== String(invitation.email).toLowerCase()) {
          await client.query('ROLLBACK');
          return reply.forbidden('This invitation was issued for a different email address.');
        }
        const membership = await client.query(
          `INSERT INTO organization_members (org_id, user_id, role)
           VALUES ($1, $2, $3)
           ON CONFLICT (org_id, user_id) DO NOTHING
           RETURNING role`,
          [request.params.id, userId, invitation.role],
        );
        await client.query(
          `UPDATE organization_invitations SET accepted_at = NOW(), accepted_by = $1 WHERE id = $2`,
          [userId, invitation.id],
        );
        await recordAuditEvent(client, {
          orgId: request.params.id,
          actorUserId: userId,
          action: 'invitation.accepted',
          entityType: 'invitation',
          entityId: invitation.id,
          metadata: { role: invitation.role },
        });
        await client.query('COMMIT');
        return {
          organizationId: request.params.id,
          role: membership.rows[0]?.role ?? invitation.role,
        };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  );

  // ---- Members ----------------------------------------------------------------------------

  app.patch<{ Params: { id: string; userId: string }; Body: { role?: string } }>(
    '/organizations/:id/members/:userId',
    async (request, reply) => {
      const auth = await requirePermission(request, reply, request.params.id, 'org.members');
      if (!auth) return;
      const role = request.body?.role;
      if (!isOrgRole(role)) return reply.badRequest('Unknown role.');
      if (role === 'OWNER' && auth.role !== 'OWNER') return reply.forbidden('Only an owner can grant ownership.');
      const target = await pool.query(
        `SELECT role FROM organization_members WHERE org_id = $1 AND user_id = $2 FOR UPDATE`,
        [request.params.id, request.params.userId],
      );
      if (!target.rowCount) return reply.notFound('Member not found.');
      if (target.rows[0].role === 'OWNER' && role !== 'OWNER') {
        const owners = await pool.query(
          `SELECT COUNT(*)::int AS n FROM organization_members
            WHERE org_id = $1 AND role = 'OWNER' AND status = 'ACTIVE'`,
          [request.params.id],
        );
        if (Number(owners.rows[0].n) <= 1) return reply.badRequest('An organization needs at least one owner.');
      }
      await pool.query(
        `UPDATE organization_members SET role = $1, updated_at = NOW()
          WHERE org_id = $2 AND user_id = $3`,
        [role, request.params.id, request.params.userId],
      );
      await recordAuditEvent(pool, {
        orgId: request.params.id,
        actorUserId: auth.userId,
        action: 'member.role_updated',
        entityType: 'member',
        entityId: request.params.userId,
        metadata: { role },
      });
      return { ok: true, userId: request.params.userId, role };
    },
  );

  app.delete<{ Params: { id: string; userId: string } }>(
    '/organizations/:id/members/:userId',
    async (request, reply) => {
      const auth = await requirePermission(request, reply, request.params.id, 'org.members');
      if (!auth) return;
      const target = await pool.query(
        `SELECT role FROM organization_members WHERE org_id = $1 AND user_id = $2`,
        [request.params.id, request.params.userId],
      );
      if (!target.rowCount) return reply.notFound('Member not found.');
      if (target.rows[0].role === 'OWNER') {
        const owners = await pool.query(
          `SELECT COUNT(*)::int AS n FROM organization_members
            WHERE org_id = $1 AND role = 'OWNER' AND status = 'ACTIVE'`,
          [request.params.id],
        );
        if (Number(owners.rows[0].n) <= 1) return reply.badRequest('An organization needs at least one owner.');
      }
      await pool.query(
        `DELETE FROM organization_members WHERE org_id = $1 AND user_id = $2`,
        [request.params.id, request.params.userId],
      );
      await recordAuditEvent(pool, {
        orgId: request.params.id,
        actorUserId: auth.userId,
        action: 'member.removed',
        entityType: 'member',
        entityId: request.params.userId,
      });
      return { ok: true };
    },
  );

  // ---- Policies ---------------------------------------------------------------------------

  app.get<{ Params: { id: string } }>('/organizations/:id/policies', async (request, reply) => {
    const auth = await requirePermission(request, reply, request.params.id, 'org.policy.read');
    if (!auth) return;
    const policy = await currentPolicy(request.params.id);
    if (!policy) return reply.notFound('Organization not found.');
    return {
      policy: {
        approvalThresholdStroops: policy.approvalThresholdStroops.toString(),
        approversRequired: policy.approversRequired,
        selfApprovalAllowed: policy.selfApprovalAllowed,
        claimExpiryDays: policy.claimExpiryDays,
        updatedAt: policy.updatedAt,
      },
    };
  });

  app.patch<{ Params: { id: string } }>('/organizations/:id/policies', async (request, reply) => {
    const auth = await requirePermission(request, reply, request.params.id, 'org.policy.manage');
    if (!auth) return;
    let patch;
    try {
      patch = parsePolicyPatch(request.body);
    } catch (e) {
      return reply.badRequest((e as Error).message);
    }
    const existing = await currentPolicy(request.params.id);
    if (!existing) return reply.notFound('Organization not found.');
    const next = { ...existing, ...patch };
    const updated = await pool.query(
      `UPDATE organization_policies
          SET approval_threshold_stroops = $1,
              approvers_required = $2,
              self_approval_allowed = $3,
              claim_expiry_days = $4,
              updated_by = $5,
              updated_at = NOW()
        WHERE org_id = $6
        RETURNING *`,
      [
        next.approvalThresholdStroops.toString(),
        next.approversRequired,
        next.selfApprovalAllowed,
        next.claimExpiryDays,
        auth.userId,
        request.params.id,
      ],
    );
    await recordAuditEvent(pool, {
      orgId: request.params.id,
      actorUserId: auth.userId,
      action: 'policy.updated',
      entityType: 'policy',
      entityId: request.params.id,
      metadata: {
        approversRequired: next.approversRequired,
        selfApprovalAllowed: next.selfApprovalAllowed,
        claimExpiryDays: next.claimExpiryDays,
      },
    });
    return { policy: mapPolicy(updated.rows[0]) };
  });

  // ---- Audit trail ------------------------------------------------------------------------

  app.get<{ Params: { id: string }; Querystring: { limit?: string; before?: string } }>(
    '/organizations/:id/audit',
    async (request, reply) => {
      const auth = await requirePermission(request, reply, request.params.id, 'org.audit.read');
      if (!auth) return;
      const limit = Math.min(Math.max(Number(request.query.limit ?? 50) || 50, 1), 200);
      const before = request.query.before ? new Date(request.query.before) : null;
      if (before && Number.isNaN(before.getTime())) return reply.badRequest('Invalid cursor.');
      const res = await pool.query(
        `SELECT id, actor_user_id, action, entity_type, entity_id, outcome, metadata, created_at
           FROM audit_events
          WHERE org_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2)
          ORDER BY created_at DESC
          LIMIT $3`,
        [request.params.id, before ? before.toISOString() : null, limit],
      );
      const events = res.rows.map((row) => ({
        id: row.id,
        actorUserId: row.actor_user_id,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        outcome: row.outcome,
        metadata: row.metadata,
        createdAt: row.created_at,
      }));
      const nextCursor = events.length === limit ? String(events[events.length - 1].createdAt) : null;
      return { events, nextCursor };
    },
  );
}

/** Pure helper: the policy fields that should be shown to a non-admin role. */
export function publicPolicy(policy: OrganizationPolicy) {
  return {
    approvalThresholdStroops: policy.approvalThresholdStroops.toString(),
    approversRequired: policy.approversRequired,
    selfApprovalAllowed: policy.selfApprovalAllowed,
    claimExpiryDays: policy.claimExpiryDays,
  };
}

/** Exposed for tests: threshold evaluation without a database. */
export function policyRequiresApproval(policy: OrganizationPolicy, totalStroops: bigint): boolean {
  return evaluateApprovalPolicy(policy, totalStroops).requiresApproval;
}

export const MAX_APPROVERS = MAX_APPROVERS_REQUIRED;
