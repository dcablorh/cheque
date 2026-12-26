/**
 * Recurring payroll schedules. The scheduler only creates DRAFT batches for the current
 * period; approval, funding and claim expiry stay explicit. One draft per period is
 * enforced by a unique (schedule_id, period_key) row.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {
  advanceRunDate,
  computeBatchVersionHash,
  isPayrollCadence,
  openMetadata,
  periodKeyFor,
  permissionsFor,
  sealMetadata,
  withTransaction,
  type OrgPermission,
  type OrgRole,
} from '@cheque/core';
import type { SenderAuthService } from '@cheque/notify';
import { buildBatchPlan, validateBatchInput } from './payroll-service.js';
import { recordAuditEvent } from './organization-service.js';

export interface RecurringDeps {
  app: FastifyInstance;
  pool: Pool;
  authService: SenderAuthService;
  appUrl?: string;
}

interface ScheduleRow {
  id: string;
  organization_id: string;
  label: string;
  token_contract: string;
  vault_contract: string | null;
  auditor_public_key: string;
  cadence: string;
  cutoff_days: number;
  claim_expiry_days: number;
  sealed_template: string;
  next_run_at: string;
  active: boolean;
  created_by: string | null;
  last_run_at: string | null;
}

interface TemplateRow {
  employeeRef: string;
  employeeName?: string;
  amountStroops: string;
}

function mapSchedule(row: ScheduleRow) {
  return {
    id: row.id,
    label: row.label,
    cadence: row.cadence,
    cutoffDays: Number(row.cutoff_days),
    claimExpiryDays: Number(row.claim_expiry_days),
    tokenContract: row.token_contract,
    vaultContract: row.vault_contract,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    active: row.active,
  };
}

export function registerRecurringRoutes({ app, pool, authService }: RecurringDeps) {
  const requireOrg = async (
    request: FastifyRequest,
    reply: FastifyReply,
    permission: OrgPermission,
  ): Promise<{ userId: string; role: OrgRole; orgId: string } | null> => {
    const orgId = (request.params as { orgId?: string }).orgId ?? '';
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      reply.unauthorized('Missing bearer token');
      return null;
    }
    let userId: string;
    try {
      userId = authService.verifyAccessToken(header.slice(7)).sub;
    } catch (e) {
      reply.unauthorized((e as Error).message);
      return null;
    }
    const res = await pool.query(
      `SELECT role FROM organization_members WHERE org_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [orgId, userId],
    );
    const role = res.rows[0]?.role as OrgRole | undefined;
    if (!role) {
      reply.notFound('Organization not found.');
      return null;
    }
    if (!permissionsFor(role).includes(permission)) {
      reply.forbidden(`Your role (${role}) cannot ${permission}.`);
      return null;
    }
    return { userId, role, orgId };
  };

  app.get<{ Params: { orgId: string } }>('/organizations/:orgId/payroll/schedules', async (request, reply) => {
    const auth = await requireOrg(request, reply, 'batch.read');
    if (!auth) return;
    const res = await pool.query(
      `SELECT * FROM payroll_schedules WHERE organization_id = $1 ORDER BY created_at DESC`,
      [auth.orgId],
    );
    return { schedules: (res.rows as ScheduleRow[]).map(mapSchedule) };
  });

  app.post<{ Params: { orgId: string }; Body: Record<string, unknown> }>(
    '/organizations/:orgId/payroll/schedules',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.create');
      if (!auth) return;
      const key = process.env.PAYROLL_DATA_KEY;
      if (!key) return reply.code(503).send({ error: 'PAYROLL_DATA_KEY is not configured.' });
      const body = request.body ?? {};
      const cadence = body.cadence;
      if (!isPayrollCadence(cadence)) return reply.badRequest('cadence must be WEEKLY, BIWEEKLY or MONTHLY.');
      const cutoffDays = body.cutoffDays === undefined ? 2 : Number(body.cutoffDays);
      if (!Number.isInteger(cutoffDays) || cutoffDays < 0 || cutoffDays > 30) return reply.badRequest('cutoffDays must be 0 to 30.');
      const claimExpiryDays = body.claimExpiryDays === undefined ? 7 : Number(body.claimExpiryDays);
      if (!Number.isInteger(claimExpiryDays) || claimExpiryDays < 1 || claimExpiryDays > 90) return reply.badRequest('claimExpiryDays must be 1 to 90.');

      let validated: ReturnType<typeof validateBatchInput>;
      try {
        validated = validateBatchInput({
          ...body,
          expiresAt: new Date(Date.now() + claimExpiryDays * 86_400_000).toISOString(),
        });
      } catch (e) {
        return reply.badRequest((e as Error).message);
      }
      const template: TemplateRow[] = validated.rows.map((row) => ({
        employeeRef: row.employeeRef,
        ...(row.employeeName ? { employeeName: row.employeeName } : {}),
        amountStroops: row.amountStroops.toString(),
      }));
      const firstRun = body.firstRunAt ? new Date(String(body.firstRunAt)) : new Date();
      if (Number.isNaN(firstRun.getTime())) return reply.badRequest('firstRunAt is not a valid date.');
      const expiresAt = new Date(firstRun.getTime() + claimExpiryDays * 86_400_000);
      const inserted = await pool.query(
        `INSERT INTO payroll_schedules
           (organization_id, label, token_contract, vault_contract, auditor_public_key, cadence,
            cutoff_days, claim_expiry_days, sealed_template, next_run_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          auth.orgId,
          validated.label,
          validated.tokenContract,
          validated.vaultContract,
          validated.auditorPublicKey,
          cadence,
          cutoffDays,
          claimExpiryDays,
          sealMetadata(key, { rows: template, expiresAt: expiresAt.toISOString() }),
          firstRun.toISOString(),
          auth.userId,
        ],
      );
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'schedule.created',
        entityType: 'schedule',
        entityId: inserted.rows[0].id,
        metadata: { cadence, rows: template.length },
      });
      return reply.code(201).send({ schedule: mapSchedule(inserted.rows[0] as ScheduleRow) });
    },
  );

  app.patch<{ Params: { orgId: string; scheduleId: string }; Body: { active?: boolean } }>(
    '/organizations/:orgId/payroll/schedules/:scheduleId',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.create');
      if (!auth) return;
      if (typeof request.body?.active !== 'boolean') return reply.badRequest('active must be a boolean.');
      const updated = await pool.query(
        `UPDATE payroll_schedules SET active = $1, updated_at = NOW()
          WHERE id = $2 AND organization_id = $3 RETURNING *`,
        [request.body.active, request.params.scheduleId, auth.orgId],
      );
      if (!updated.rowCount) return reply.notFound('Schedule not found.');
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: request.body.active ? 'schedule.resumed' : 'schedule.paused',
        entityType: 'schedule',
        entityId: request.params.scheduleId,
      });
      return { schedule: mapSchedule(updated.rows[0] as ScheduleRow) };
    },
  );
}

/**
 * Called from the background tick: turns due schedules into DRAFT batches exactly once per
 * period. Never approves or funds anything.
 */
export async function runDuePayrollSchedules(
  pool: Pool,
  options: { dataKey?: string; now?: Date; limit?: number } = {},
): Promise<{ processed: number; created: { scheduleId: string; batchId: string }[]; errors: { scheduleId: string; error: string }[] }> {
  const key = options.dataKey ?? process.env.PAYROLL_DATA_KEY;
  const now = options.now ?? new Date();
  const limit = options.limit ?? 5;
  const created: { scheduleId: string; batchId: string }[] = [];
  const errors: { scheduleId: string; error: string }[] = [];
  if (!key) return { processed: 0, created, errors };
  const due = await pool.query(
    `SELECT * FROM payroll_schedules WHERE active = TRUE AND next_run_at <= $1 ORDER BY next_run_at ASC LIMIT $2`,
    [now.toISOString(), limit],
  );
  for (const schedule of due.rows as ScheduleRow[]) {
    try {
      const outcome = await withTransaction(async (client) => {
        const periodKey = periodKeyFor(now, schedule.cadence as never);
        const run = await client.query(
          `INSERT INTO payroll_schedule_runs (schedule_id, period_key) VALUES ($1, $2)
           ON CONFLICT (schedule_id, period_key) DO NOTHING RETURNING id`,
          [schedule.id, periodKey],
        );
        if (!run.rowCount) {
          // Already generated for this period; just advance the schedule clock.
          await client.query(
            `UPDATE payroll_schedules SET next_run_at = $1, updated_at = NOW() WHERE id = $2`,
            [advanceRunDate(new Date(schedule.next_run_at), schedule.cadence as never).toISOString(), schedule.id],
          );
          return null;
        }
        const template = openMetadata<{ rows: TemplateRow[]; expiresAt: string }>(key, schedule.sealed_template);
        const expiresAt = new Date(now.getTime() + Number(schedule.claim_expiry_days) * 86_400_000);
        const input = {
          label: schedule.label,
          tokenContract: schedule.token_contract,
          vaultContract: schedule.vault_contract,
          auditorPublicKey: schedule.auditor_public_key,
          expiresAt,
          rows: template.rows.map((row) => ({
            employeeRef: row.employeeRef,
            employeeName: row.employeeName,
            amountStroops: BigInt(row.amountStroops),
          })),
        };
        const plan = buildBatchPlan(input);
        const batchHash = computeBatchVersionHash({
          orgId: schedule.organization_id,
          batchIdHex: plan.batchIdHex,
          version: 1,
          tokenContract: schedule.token_contract,
          totalStroops: plan.totalStroops,
          commitments: plan.rows.map((r) => r.commitmentHex),
          expiresAt: expiresAt.toISOString(),
        });
        const inserted = await client.query(
          `INSERT INTO payroll_batches
             (batch_id_hex, sender_id, organization_id, created_by, label, token_contract, vault_contract,
              auditor_public_key, total_stroops, row_count, commitment_root, expires_at, version, batch_hash)
           VALUES ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10, $11, 1, $12)
           RETURNING *`,
          [
            plan.batchIdHex,
            schedule.created_by,
            schedule.organization_id,
            schedule.label,
            schedule.token_contract,
            schedule.vault_contract,
            schedule.auditor_public_key,
            plan.totalStroops.toString(),
            plan.rows.length,
            plan.commitmentRoot,
            expiresAt.toISOString(),
            batchHash,
          ],
        );
        const batch = inserted.rows[0];
        for (const item of plan.rows) {
          await client.query(
            `INSERT INTO payroll_rows
               (batch_id, row_index, commitment_hex, nullifier_hex, claim_token_hash, claim_envelope, auditor_envelope, claim_token_sealed)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [
              batch.id,
              item.index,
              item.commitmentHex,
              item.nullifierHex,
              item.claimTokenHash,
              item.claimEnvelope,
              JSON.stringify(item.auditorEnvelope),
              sealMetadata(key, { token: item.claimToken }),
            ],
          );
        }
        await client.query(
          `UPDATE payroll_schedule_runs SET batch_id = $1 WHERE schedule_id = $2 AND period_key = $3`,
          [batch.id, schedule.id, periodKey],
        );
        await client.query(
          `UPDATE payroll_schedules
              SET last_run_at = NOW(), next_run_at = $1, updated_at = NOW()
            WHERE id = $2`,
          [advanceRunDate(new Date(schedule.next_run_at), schedule.cadence as never).toISOString(), schedule.id],
        );
        await recordAuditEvent(client, {
          orgId: schedule.organization_id,
          actorUserId: schedule.created_by,
          action: 'schedule.batch_created',
          entityType: 'batch',
          entityId: batch.id,
          metadata: { periodKey, rows: plan.rows.length },
        });
        return { batchId: batch.id as string };
      });
      if (outcome) created.push({ scheduleId: schedule.id, batchId: outcome.batchId });
    } catch (e) {
      errors.push({ scheduleId: schedule.id, error: (e as Error).message });
    }
  }
  return { processed: due.rows.length, created, errors };
}
