/**
 * Enterprise payroll: org-scoped batches, approval policy enforcement, funding intents,
 * recipient directory and reconciliation exports.
 *
 * Amounts remain metadata-private: commitments and totals are public, per-row salaries are
 * only in encrypted envelopes (claim token for the employee, auditor key for the accountant).
 * Public SAC transfers still reveal the claimed amount — never label this confidential settlement.
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {
  amountToStroops,
  computeBatchVersionHash,
  computeCommitmentRoot,
  evaluateApprovalPolicy,
  hashEmployeeRef,
  normaliseLedgerEvents,
  openMetadata,
  parseRecipientCsv,
  permissionsFor,
  sealMetadata,
  stroopsToUsdc,
  withTransaction,
  type OrgPermission,
  type OrgRole,
  type OrganizationPolicy,
} from '@cheque/core';
import type { SenderAuthService } from '@cheque/notify';
import { buildBatchPlan, validateBatchInput } from './payroll-service.js';
import { mapPolicy, recordAuditEvent } from './organization-service.js';
import { syncPayrollBatchEvents } from './payroll-indexer.js';
import { verifyPayrollFunding } from './payroll-funding.js';

const CONTRACT_RE = /^C[A-Z2-7]{55}$/;

export interface EnterprisePayrollDeps {
  app: FastifyInstance;
  pool: Pool;
  authService: SenderAuthService;
  appUrl?: string;
}

interface MembershipRow {
  role: OrgRole;
}

export function recipientExternalHash(externalId: string): string {
  return hashEmployeeRef(externalId);
}

export function registerEnterprisePayrollRoutes({ app, pool, authService, appUrl }: EnterprisePayrollDeps) {
  const dataKey = () => process.env.PAYROLL_DATA_KEY;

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

  const requireOrg = async (
    request: FastifyRequest,
    reply: FastifyReply,
    permission: OrgPermission,
  ): Promise<{ userId: string; role: OrgRole; orgId: string } | null> => {
    const orgId = (request.params as { orgId?: string }).orgId ?? '';
    const userId = requireUser(request, reply);
    if (!userId) return null;
    const res = await pool.query(
      `SELECT role FROM organization_members
        WHERE org_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [orgId, userId],
    );
    const role = res.rows[0]?.role as OrgRole | undefined;
    if (!role) {
      reply.notFound('Organization not found.');
      return null;
    }
    const allowed = permissionsFor(role).includes(permission);
    if (!allowed) {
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
    return { userId, role, orgId };
  };

  const loadPolicy = async (orgId: string): Promise<OrganizationPolicy> => {
    const res = await pool.query(`SELECT * FROM organization_policies WHERE org_id = $1`, [orgId]);
    if (!res.rows[0]) {
      return { approvalThresholdStroops: 0n, approversRequired: 1, selfApprovalAllowed: false, claimExpiryDays: 14 };
    }
    return mapPolicy(res.rows[0]);
  };

  // ---- Recipients -------------------------------------------------------------------------

  app.post<{ Params: { orgId: string }; Body: { csv?: string } }>(
    '/organizations/:orgId/recipients/import',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'recipient.manage');
      if (!auth) return;
      const key = dataKey();
      if (!key) return reply.code(503).send({ error: 'PAYROLL_DATA_KEY is not configured.' });
      const csv = typeof request.body?.csv === 'string' ? request.body.csv : '';
      if (!csv.trim()) return reply.badRequest('CSV content is required.');
      const parsed = parseRecipientCsv(csv);
      let imported = 0;
      let duplicates = 0;
      for (const row of parsed.rows) {
        const externalHash = recipientExternalHash(row.externalId);
        const existing = await pool.query(
          `SELECT 1 FROM recipients WHERE organization_id = $1 AND external_id_hash = $2`,
          [auth.orgId, externalHash],
        );
        if (existing.rowCount) {
          duplicates += 1;
          parsed.errors.push({ line: row.line, message: 'recipient already exists in this organization' });
          continue;
        }
        await pool.query(
          `INSERT INTO recipients
             (organization_id, external_id_hash, sealed_name, sealed_destination, currency, default_amount_stroops, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            auth.orgId,
            externalHash,
            sealMetadata(key, { name: row.name, externalId: row.externalId }),
            sealMetadata(key, { destination: row.destination }),
            row.currency,
            row.amountStroops.toString(),
            auth.userId,
          ],
        );
        imported += 1;
      }
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'recipients.imported',
        entityType: 'recipient',
        metadata: { imported, errors: parsed.errors.length, duplicates },
      });
      return { imported, errors: parsed.errors, rows: parsed.rows.map((r) => ({ line: r.line, externalId: r.externalId })) };
    },
  );

  app.get<{ Params: { orgId: string } }>('/organizations/:orgId/recipients', async (request, reply) => {
    const auth = await requireOrg(request, reply, 'recipient.read');
    if (!auth) return;
    const key = dataKey();
    if (!key) return reply.code(503).send({ error: 'PAYROLL_DATA_KEY is not configured.' });
    const res = await pool.query(
      `SELECT * FROM recipients WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC`,
      [auth.orgId],
    );
    const recipients = res.rows.map((row) => {
      let name = '';
      let externalId = '';
      let destination = '';
      try {
        const n = openMetadata<{ name: string; externalId: string }>(key, row.sealed_name);
        name = n.name;
        externalId = n.externalId;
        destination = openMetadata<{ destination: string }>(key, row.sealed_destination).destination;
      } catch {
        name = '';
      }
      return {
        id: row.id,
        name,
        externalId,
        destination,
        currency: row.currency,
        defaultAmountUsdc: row.default_amount_stroops ? stroopsToUsdc(row.default_amount_stroops) : null,
        createdAt: row.created_at,
      };
    });
    return { recipients };
  });

  app.patch<{ Params: { orgId: string; recipientId: string }; Body: Record<string, unknown> }>(
    '/organizations/:orgId/recipients/:recipientId',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'recipient.manage');
      if (!auth) return;
      const key = dataKey();
      if (!key) return reply.code(503).send({ error: 'PAYROLL_DATA_KEY is not configured.' });
      const found = await pool.query(
        `SELECT * FROM recipients WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE'`,
        [request.params.recipientId, auth.orgId],
      );
      const row = found.rows[0];
      if (!row) return reply.notFound('Recipient not found.');
      const currentName = openMetadata<{ name: string; externalId: string }>(key, row.sealed_name);
      const currentDest = openMetadata<{ destination: string }>(key, row.sealed_destination);
      const body = request.body ?? {};
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : currentName.name;
      const destination = typeof body.destination === 'string' && body.destination.trim() ? body.destination.trim() : currentDest.destination;
      if (name.length > 120 || destination.length < 4 || destination.length > 160) {
        return reply.badRequest('Invalid recipient name or destination.');
      }
      let amountStroops: string | null = row.default_amount_stroops ? String(row.default_amount_stroops) : null;
      if (body.defaultAmount !== undefined) {
        try {
          amountStroops = amountToStroops(body.defaultAmount as string | number).toString();
        } catch (e) {
          return reply.badRequest((e as Error).message);
        }
      }
      const destinationChanged = destination !== currentDest.destination;
      await pool.query(
        `UPDATE recipients
            SET sealed_name = $1, sealed_destination = $2, default_amount_stroops = $3, updated_at = NOW()
          WHERE id = $4 AND organization_id = $5`,
        [
          sealMetadata(key, { ...currentName, name }),
          sealMetadata(key, { destination }),
          amountStroops,
          request.params.recipientId,
          auth.orgId,
        ],
      );
      if (destinationChanged) {
        await pool.query(
          `UPDATE payroll_batches
              SET status = 'DRAFT', version = version + 1, approved_at = NULL, approved_by = NULL, updated_at = NOW()
            WHERE organization_id = $1 AND status = 'AWAITING_APPROVAL'`,
          [auth.orgId],
        );
      }
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'recipient.updated',
        entityType: 'recipient',
        entityId: request.params.recipientId,
        metadata: { destinationChanged },
      });
      return { ok: true, destinationChanged };
    },
  );

  // ---- Payroll batches (org scoped) -------------------------------------------------------

  app.get<{ Params: { orgId: string } }>('/organizations/:orgId/payroll/batches', async (request, reply) => {
    const auth = await requireOrg(request, reply, 'batch.read');
    if (!auth) return;
    const res = await pool.query(
      `SELECT b.*,
              (SELECT COUNT(*)::int FROM payroll_rows r WHERE r.batch_id = b.id AND r.claimed = TRUE) AS claimed_count
         FROM payroll_batches b
        WHERE b.organization_id = $1
        ORDER BY b.created_at DESC`,
      [auth.orgId],
    );
    return {
      batches: res.rows.map((row) => ({
        id: row.id,
        batchIdHex: row.batch_id_hex,
        label: row.label,
        status: row.status,
        version: row.version,
        totalStroops: String(row.total_stroops),
        totalUsdc: stroopsToUsdc(row.total_stroops),
        rowCount: row.row_count,
        claimedCount: Number(row.claimed_count ?? 0),
        commitmentRoot: row.commitment_root,
        batchHash: row.batch_hash,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      })),
    };
  });

  app.post<{ Params: { orgId: string } }>('/organizations/:orgId/payroll/batches', async (request, reply) => {
    const auth = await requireOrg(request, reply, 'batch.create');
    if (!auth) return;
    let input: ReturnType<typeof validateBatchInput>;
    try {
      input = validateBatchInput(request.body);
    } catch (e) {
      return reply.badRequest((e as Error).message);
    }
    const plan = buildBatchPlan(input);
    const baseUrl = (appUrl ?? '').replace(/\/$/, '');
    const expiresAtIso = input.expiresAt.toISOString();
    const batchHash = computeBatchVersionHash({
      orgId: auth.orgId,
      batchIdHex: plan.batchIdHex,
      version: 1,
      tokenContract: input.tokenContract,
      totalStroops: plan.totalStroops,
      commitments: plan.rows.map((r) => r.commitmentHex),
      expiresAt: expiresAtIso,
    });

    const batch = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO payroll_batches
           (batch_id_hex, sender_id, organization_id, created_by, label, token_contract, vault_contract,
            auditor_public_key, total_stroops, row_count, commitment_root, expires_at, version, batch_hash)
         VALUES ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10, $11, 1, $12)
         RETURNING *`,
        [
          plan.batchIdHex,
          auth.userId,
          auth.orgId,
          input.label,
          input.tokenContract,
          input.vaultContract,
          input.auditorPublicKey,
          plan.totalStroops.toString(),
          plan.rows.length,
          plan.commitmentRoot,
          expiresAtIso,
          batchHash,
        ],
      );
      const row = inserted.rows[0];
      for (const item of plan.rows) {
        await client.query(
          `INSERT INTO payroll_rows
             (batch_id, row_index, commitment_hex, nullifier_hex, claim_token_hash, claim_envelope, auditor_envelope, claim_token_sealed)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            row.id,
            item.index,
            item.commitmentHex,
            item.nullifierHex,
            item.claimTokenHash,
            item.claimEnvelope,
            JSON.stringify(item.auditorEnvelope),
            dataKey() ? sealMetadata(dataKey() as string, { token: item.claimToken }) : null,
          ],
        );
      }
      await recordAuditEvent(client, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'batch.created',
        entityType: 'batch',
        entityId: row.id,
        metadata: { rowCount: plan.rows.length, totalStroops: plan.totalStroops.toString(), version: 1 },
      });
      return row;
    });

    return reply.code(201).send({
      batch: {
        id: batch.id,
        batchIdHex: batch.batch_id_hex,
        label: batch.label,
        status: batch.status,
        version: batch.version,
        totalStroops: String(batch.total_stroops),
        totalUsdc: stroopsToUsdc(batch.total_stroops),
        commitmentRoot: batch.commitment_root,
        batchHash: batch.batch_hash,
        expiresAt: batch.expires_at,
      },
      rows: plan.rows.map((row) => ({
        rowIndex: row.index,
        commitmentHex: row.commitmentHex,
        claimLink: baseUrl ? `${baseUrl}/payroll/claim/${row.claimToken}` : `/payroll/claim/${row.claimToken}`,
        amountUsdc: stroopsToUsdc(row.amountStroops),
      })),
    });
  });

  app.post<{ Params: { orgId: string; id: string } }>(
    '/organizations/:orgId/payroll/batches/:id/submit',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.create');
      if (!auth) return;
      const updated = await pool.query(
        `UPDATE payroll_batches
            SET status = 'AWAITING_APPROVAL', submitted_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND organization_id = $2 AND status = 'DRAFT'
          RETURNING *`,
        [request.params.id, auth.orgId],
      );
      if (!updated.rowCount) return reply.notFound('Draft batch not found.');
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'batch.submitted',
        entityType: 'batch',
        entityId: request.params.id,
      });
      return { batch: { id: updated.rows[0].id, status: updated.rows[0].status, version: updated.rows[0].version } };
    },
  );

  app.post<{ Params: { orgId: string; id: string }; Body: { decision?: string } }>(
    '/organizations/:orgId/payroll/batches/:id/approve',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.approve');
      if (!auth) return;
      const decision = request.body?.decision === 'REJECTED' ? 'REJECTED' : 'APPROVED';
      const policy = await loadPolicy(auth.orgId);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const found = await client.query(
          `SELECT * FROM payroll_batches WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
          [request.params.id, auth.orgId],
        );
        const batch = found.rows[0];
        if (!batch) {
          await client.query('ROLLBACK');
          return reply.notFound('Batch not found.');
        }
        if (batch.status !== 'AWAITING_APPROVAL') {
          await client.query('ROLLBACK');
          return reply.conflict('Batch is not awaiting approval.');
        }
        if (!policy.selfApprovalAllowed && batch.created_by === auth.userId) {
          await recordAuditEvent(client, {
            orgId: auth.orgId,
            actorUserId: auth.userId,
            action: 'batch.approval_denied',
            entityType: 'batch',
            entityId: batch.id,
            outcome: 'DENIED',
          });
          await client.query('COMMIT');
          return reply.forbidden('Self-approval is disabled by organization policy.');
        }
        const inserted = await client.query(
          `INSERT INTO payroll_approvals (batch_id, approver_user_id, version, batch_hash, decision)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (batch_id, approver_user_id, version) DO NOTHING
           RETURNING id`,
          [batch.id, auth.userId, batch.version, batch.batch_hash ?? '', decision],
        );
        if (!inserted.rowCount) {
          await client.query('ROLLBACK');
          return reply.conflict('You already recorded a decision for this version.');
        }
        if (decision === 'REJECTED') {
          await client.query(
            `UPDATE payroll_batches SET status = 'DRAFT', updated_at = NOW() WHERE id = $1`,
            [batch.id],
          );
          await recordAuditEvent(client, {
            orgId: auth.orgId,
            actorUserId: auth.userId,
            action: 'batch.rejected',
            entityType: 'batch',
            entityId: batch.id,
          });
          await client.query('COMMIT');
          return { batch: { id: batch.id, status: 'DRAFT' } };
        }
        const countRes = await client.query(
          `SELECT COUNT(*)::int AS n FROM payroll_approvals
            WHERE batch_id = $1 AND version = $2 AND decision = 'APPROVED'`,
          [batch.id, batch.version],
        );
        const approvals = Number(countRes.rows[0].n);
        const evaluation = evaluateApprovalPolicy(policy, BigInt(batch.total_stroops));
        const approvalRequired = evaluation.requiresApproval;
        let nextStatus = 'APPROVED';
        if (approvalRequired && approvals < evaluation.approvalsNeeded) nextStatus = 'AWAITING_APPROVAL';
        await client.query(
          `UPDATE payroll_batches
              SET status = $1::text,
                  approved_at = CASE WHEN $1::text = 'APPROVED' THEN NOW() ELSE approved_at END,
                  approved_by = CASE WHEN $1::text = 'APPROVED' THEN $2::uuid ELSE approved_by END,
                  updated_at = NOW()
            WHERE id = $3`,
          [nextStatus, auth.userId, batch.id],
        );
        await recordAuditEvent(client, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          action: 'batch.approved',
          entityType: 'batch',
          entityId: batch.id,
          metadata: { approvals, approvalsNeeded: evaluation.approvalsNeeded, status: nextStatus },
        });
        await client.query('COMMIT');
        return {
          batch: { id: batch.id, status: nextStatus, approvals, approvalsNeeded: evaluation.approvalsNeeded },
        };
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
  );

  app.post<{ Params: { orgId: string; id: string } }>(
    '/organizations/:orgId/payroll/batches/:id/funding-intents',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.fund');
      if (!auth) return;
      const found = await pool.query(
        `SELECT * FROM payroll_batches WHERE id = $1 AND organization_id = $2`,
        [request.params.id, auth.orgId],
      );
      const batch = found.rows[0];
      if (!batch) return reply.notFound('Batch not found.');
      if (batch.status !== 'APPROVED') return reply.conflict('Batch must be approved before funding.');
      if (!batch.vault_contract) return reply.conflict('Configure a payroll vault before funding.');
      const rows = await pool.query(
        `SELECT commitment_hex FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`, [batch.id],
      );
      const funding = {
        vaultContract: batch.vault_contract,
        tokenContract: batch.token_contract,
        batchIdHex: batch.batch_id_hex,
        totalStroops: String(batch.total_stroops),
        expiresAt: batch.expires_at,
        commitments: rows.rows.map(row => row.commitment_hex),
      };
      const headerKey = request.headers['idempotency-key'];
      const idempotencyKey =
        typeof headerKey === 'string' && headerKey.trim()
          ? headerKey.trim().slice(0, 120)
          : `batch:${batch.id}:v${batch.version}`;
      const existing = await pool.query(
        `SELECT * FROM payroll_funding_intents WHERE idempotency_key = $1`,
        [idempotencyKey],
      );
      if (existing.rows[0]) {
        const intent = existing.rows[0];
        if (intent.batch_id !== batch.id) return reply.conflict('Idempotency key belongs to another batch.');
        return { fundingIntent: mapFundingIntent(intent), funding, reused: true };
      }
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      const inserted = await pool.query(
        `INSERT INTO payroll_funding_intents
           (organization_id, batch_id, amount_stroops, asset_contract, idempotency_key, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          auth.orgId,
          batch.id,
          String(batch.total_stroops),
          batch.token_contract,
          idempotencyKey,
          auth.userId,
          expiresAt.toISOString(),
        ],
      );
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'funding_intent.created',
        entityType: 'batch',
        entityId: batch.id,
        metadata: { amountStroops: String(batch.total_stroops) },
      });
      return reply.code(201).send({ fundingIntent: mapFundingIntent(inserted.rows[0]), funding });
    },
  );

  app.post<{ Params: { orgId: string; id: string; intentId: string }; Body: { txHash?: string } }>(
    '/organizations/:orgId/payroll/batches/:id/funding-intents/:intentId/confirm',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.fund');
      if (!auth) return;
      const txHash = typeof request.body?.txHash === 'string' ? request.body.txHash.trim() : '';
      if (!/^[0-9a-f]{64}$/i.test(txHash)) return reply.badRequest('A valid transaction hash is required.');
      const snapshot = await pool.query(
        `SELECT b.*, i.status AS intent_status, i.tx_hash AS intent_tx_hash
           FROM payroll_batches b JOIN payroll_funding_intents i ON i.batch_id = b.id
          WHERE b.id = $1 AND b.organization_id = $2 AND i.id = $3`,
        [request.params.id, auth.orgId, request.params.intentId],
      );
      const batch = snapshot.rows[0];
      if (!batch) return reply.notFound('Funding intent not found.');
      if (batch.intent_status === 'CONFIRMED') {
        if (batch.intent_tx_hash !== txHash) return reply.conflict('Funding intent was confirmed with another transaction.');
        return { fundingIntent: { id: request.params.intentId, status: 'CONFIRMED', txHash }, batch: { id: batch.id, status: batch.status } };
      }
      if (batch.status !== 'APPROVED' || !batch.vault_contract) return reply.conflict('Approved batch and vault are required.');
      const rows = await pool.query(`SELECT commitment_hex FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`, [batch.id]);
      try {
        await verifyPayrollFunding(txHash, {
          vaultContract: batch.vault_contract,
          tokenContract: batch.token_contract,
          batchIdHex: batch.batch_id_hex,
          totalStroops: String(batch.total_stroops),
          expiresAt: new Date(batch.expires_at),
          commitments: rows.rows.map(row => row.commitment_hex),
        }, process.env.STELLAR_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org');
      } catch {
        return reply.code(422).send({ message: 'Unable to verify this funding transaction on Stellar testnet. Check the transaction and try again.' });
      }
      const result = await withTransaction(async (client) => {
        const intentRes = await client.query(
          `SELECT * FROM payroll_funding_intents
            WHERE id = $1 AND batch_id = $2 AND organization_id = $3 FOR UPDATE`,
          [request.params.intentId, request.params.id, auth.orgId],
        );
        const intent = intentRes.rows[0];
        if (!intent) return { error: 'not_found' as const };
        if (intent.status === 'CONFIRMED') {
          if (intent.tx_hash !== txHash) return { error: 'inactive' as const };
          const current = await client.query(`SELECT * FROM payroll_batches WHERE id = $1`, [intent.batch_id]);
          return { intent, batch: current.rows[0] };
        }
        if (intent.status === 'EXPIRED' || intent.status === 'FAILED') return { error: 'inactive' as const };
        const updated = await client.query(
          `UPDATE payroll_batches
              SET status = 'ACTIVE', fund_tx_hash = $1, updated_at = NOW()
            WHERE id = $2 AND organization_id = $3 AND status = 'APPROVED' AND batch_hash = $4
            RETURNING *`,
          [txHash, request.params.id, auth.orgId, batch.batch_hash],
        );
        if (!updated.rowCount) return { error: 'batch_state' as const };
        await client.query(
          `UPDATE payroll_funding_intents SET status = 'CONFIRMED', tx_hash = $1, updated_at = NOW() WHERE id = $2`,
          [txHash, intent.id],
        );
        await recordAuditEvent(client, {
          orgId: auth.orgId,
          actorUserId: auth.userId,
          action: 'batch.funded',
          entityType: 'batch',
          entityId: request.params.id,
          metadata: { txHash },
        });
        return { batch: updated.rows[0], intent: { ...intent, status: 'CONFIRMED', tx_hash: txHash } };
      });
      if ('error' in result) {
        if (result.error === 'not_found') return reply.notFound('Funding intent not found.');
        return reply.conflict('Funding intent cannot be confirmed in its current state.');
      }
      return {
        fundingIntent: mapFundingIntent(result.intent),
        batch: { id: (result.batch as any).id, status: (result.batch as any).status },
      };
    },
  );

  app.get<{ Params: { orgId: string; id: string } }>(
    '/organizations/:orgId/payroll/batches/:id/reconciliation',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.read');
      if (!auth) return;
      const found = await pool.query(
        `SELECT * FROM payroll_batches WHERE id = $1 AND organization_id = $2`,
        [request.params.id, auth.orgId],
      );
      const batch = found.rows[0];
      if (!batch) return reply.notFound('Batch not found.');
      const stats = await pool.query(
        `SELECT COUNT(*)::int AS total_rows,
                COUNT(*) FILTER (WHERE claimed = TRUE)::int AS claimed_rows
           FROM payroll_rows WHERE batch_id = $1`,
        [batch.id],
      );
      const approvals = await pool.query(
        `SELECT decision, COUNT(*)::int AS n FROM payroll_approvals
          WHERE batch_id = $1 AND version = $2 GROUP BY decision`,
        [batch.id, batch.version],
      );
      const intents = await pool.query(
        `SELECT id, status, amount_stroops, asset_contract, tx_hash, expires_at
           FROM payroll_funding_intents WHERE batch_id = $1 ORDER BY created_at DESC LIMIT 5`,
        [batch.id],
      );
      const totalRows = Number(stats.rows[0].total_rows);
      const claimedRows = Number(stats.rows[0].claimed_rows);
      return {
        batch: {
          id: batch.id,
          status: batch.status,
          version: batch.version,
          batchHash: batch.batch_hash,
          totalStroops: String(batch.total_stroops),
          totalUsdc: stroopsToUsdc(batch.total_stroops),
          expiresAt: batch.expires_at,
          fundTxHash: batch.fund_tx_hash,
        },
        liabilities: {
          totalRows,
          claimedRows,
          unclaimedRows: totalRows - claimedRows,
          metadataPrivate: true,
          note: 'Per-row amounts are encrypted. Public SAC transfers reveal claimed amounts.',
        },
        approvals: approvals.rows,
        fundingIntents: intents.rows.map(mapFundingIntent),
      };
    },
  );

  app.get<{ Params: { orgId: string; id: string } }>(
    '/organizations/:orgId/payroll/batches/:id/export',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'audit.export');
      if (!auth) return;
      const found = await pool.query(
        `SELECT * FROM payroll_batches WHERE id = $1 AND organization_id = $2`,
        [request.params.id, auth.orgId],
      );
      const batch = found.rows[0];
      if (!batch) return reply.notFound('Batch not found.');
      const rowsRes = await pool.query(
        `SELECT row_index, commitment_hex, auditor_envelope, claimed, claimed_at, claim_tx_hash
           FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`,
        [batch.id],
      );
      const manifest = {
        version: 1,
        network: 'TESTNET',
        batchIdHex: batch.batch_id_hex,
        batchHash: batch.batch_hash,
        commitmentRoot: batch.commitment_root,
        totalStroops: String(batch.total_stroops),
        rowCount: batch.row_count,
        fundTxHash: batch.fund_tx_hash,
        exportedAt: new Date().toISOString(),
        rows: rowsRes.rows.map((r) => ({
          rowIndex: r.row_index,
          commitmentHex: r.commitment_hex,
          claimed: r.claimed,
          claimedAt: r.claimed_at,
          txHash: r.claim_tx_hash,
          auditorEnvelope: r.auditor_envelope,
        })),
      };
      const manifestHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(manifest))
        .digest('hex');
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'batch.exported',
        entityType: 'batch',
        entityId: batch.id,
        metadata: { manifestHash },
      });
      return { manifest: { ...manifest, manifestHash } };
    },
  );

  /** Returns claim links for a batch so a later draft (e.g. recurring) can be distributed. */
  app.get<{ Params: { orgId: string; id: string } }>(
    '/organizations/:orgId/payroll/batches/:id/claim-links',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.create');
      if (!auth) return;
      const key = dataKey();
      if (!key) return reply.code(503).send({ error: 'PAYROLL_DATA_KEY is not configured.' });
      const found = await pool.query(
        `SELECT id FROM payroll_batches WHERE id = $1 AND organization_id = $2`,
        [request.params.id, auth.orgId],
      );
      if (!found.rowCount) return reply.notFound('Batch not found.');
      const rows = await pool.query(
        `SELECT row_index, claim_token_sealed FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`,
        [request.params.id],
      );
      const baseUrl = (appUrl ?? '').replace(/\/$/, '');
      const links = rows.rows
        .filter((row) => row.claim_token_sealed)
        .map((row) => {
          try {
            const { token } = openMetadata<{ token: string }>(key, row.claim_token_sealed);
            return {
              rowIndex: row.row_index,
              claimLink: baseUrl ? `${baseUrl}/payroll/claim/${token}` : `/payroll/claim/${token}`,
            };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      return { links };
    },
  );

  /** Ingests finalized ledger events for replay-safe reconciliation (idempotent per tx+index). */
  app.post<{ Params: { orgId: string; id: string }; Body: { events?: unknown[]; network?: string } }>(
    '/organizations/:orgId/payroll/batches/:id/ledger-events',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.fund');
      if (!auth) return;
      const found = await pool.query(
        `SELECT * FROM payroll_batches WHERE id = $1 AND organization_id = $2`,
        [request.params.id, auth.orgId],
      );
      const batch = found.rows[0];
      if (!batch) return reply.notFound('Batch not found.');
      const network = typeof request.body?.network === 'string' ? request.body.network.toUpperCase() : 'TESTNET';
      if (!['TESTNET', 'PUBLIC', 'FUTURENET', 'LOCAL'].includes(network)) return reply.badRequest('Unknown network.');
      const normalised = normaliseLedgerEvents(request.body?.events, network);
      let ingested = 0;
      let dbDuplicates = 0;
      const result = await withTransaction(async (client) => {
        for (const event of normalised.events) {
          const inserted = await client.query(
            `INSERT INTO payroll_ledger_events
               (organization_id, batch_id, network, tx_hash, event_index, ledger_sequence, event_type, commitment_hex, amount_stroops)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (network, tx_hash, event_index) DO NOTHING
             RETURNING id`,
            [
              auth.orgId,
              batch.id,
              event.network,
              event.txHash,
              event.eventIndex,
              event.ledgerSequence,
              event.type,
              event.commitmentHex,
              event.amountStroops,
            ],
          );
          if (!inserted.rowCount) {
            dbDuplicates += 1;
            continue;
          }
          ingested += 1;
          if (event.type === 'CLAIM' && event.commitmentHex) {
            const row = await client.query(
              `SELECT id, nullifier_hex, claimed FROM payroll_rows
                WHERE batch_id = $1 AND commitment_hex = $2 FOR UPDATE`,
              [batch.id, event.commitmentHex],
            );
            const target = row.rows[0];
            if (target && !target.claimed) {
              await client.query(
                `UPDATE payroll_rows
                    SET claimed = TRUE, claimed_at = NOW(), claim_tx_hash = $1
                  WHERE id = $2`,
                [event.txHash, target.id],
              );
              await client.query(
                `INSERT INTO payroll_claims (row_id, nullifier_hex, tx_hash) VALUES ($1, $2, $3)
                 ON CONFLICT (nullifier_hex) DO NOTHING`,
                [target.id, target.nullifier_hex, event.txHash],
              );
            }
          }
        }
        return undefined;
      });
      void result;
      await recordAuditEvent(pool, {
        orgId: auth.orgId,
        actorUserId: auth.userId,
        action: 'ledger.events_ingested',
        entityType: 'batch',
        entityId: batch.id,
        metadata: { ingested, rejected: normalised.rejected.length },
      });
      return {
        ingested,
        duplicates: normalised.duplicates + dbDuplicates,
        rejected: normalised.rejected,
        total: normalised.events.length,
      };
    },
  );

  /** Pulls new vault events from Stellar RPC and ingests them (resumable cursor). */
  app.post<{ Params: { orgId: string; id: string }; Body?: { startLedger?: number } }>(
    '/organizations/:orgId/payroll/batches/:id/ledger-sync',
    async (request, reply) => {
      const auth = await requireOrg(request, reply, 'batch.fund');
      if (!auth) return;
      const rawStart = request.body?.startLedger;
      const startLedgerOverride =
        typeof rawStart === 'number' && Number.isInteger(rawStart) && rawStart > 0 ? rawStart : undefined;
      try {
        const result = await syncPayrollBatchEvents({
          pool,
          orgId: auth.orgId,
          batchId: request.params.id,
          rpcUrl: process.env.STELLAR_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org',
          network: process.env.STELLAR_NETWORK ?? 'TESTNET',
          startLedgerOverride,
          actorUserId: auth.userId,
        });
        return result;
      } catch (e) {
        return reply.code(502).send({ error: `Ledger sync failed: ${(e as Error).message}` });
      }
    },
  );
}

function mapFundingIntent(row: Record<string, any>) {
  return {
    id: row.id,
    batchId: row.batch_id,
    amountStroops: String(row.amount_stroops),
    amountUsdc: stroopsToUsdc(row.amount_stroops),
    assetContract: row.asset_contract,
    status: row.status,
    txHash: row.tx_hash,
    idempotencyKey: row.idempotency_key,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export const _testing = { computeCommitmentRoot, CONTRACT_RE };
