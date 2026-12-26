/**
 * Confidential B2B payroll: publish a batch of hidden salary commitments, hand each
 * employee a one-time claim link, and let an accountant pull a watch-only audit bundle.
 *
 * The API never holds a salary in plaintext at rest:
 *  - the claimable row is encrypted under the claim token (only the link holder can open it)
 *  - the auditor copy is encrypted to the auditor's X25519 view key
 *  - the batch itself stores only commitments, a root, and the public total
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {
  amountToStroops,
  auditRowsToCsv,
  computeCommitmentRoot,
  computeNullifier,
  computeSalaryCommitment,
  createPayrollClaimToken,
  decryptClaimPayload,
  encryptClaimPayload,
  encryptRowForAuditor,
  hashPayrollClaimToken,
  hashEmployeeRef,
  isHex32,
  randomHex32,
  stroopsToUsdc,
  withTransaction,
  type AuditCsvRow,
} from '@cheque/core';
import { submitSponsoredTransaction, validateSponsorClaimXdr } from './payroll-sponsor.js';
import { verifyPayrollClaim } from './payroll-claim-verification.js';
import { verifyPayrollFunding } from './payroll-funding.js';
import type { SenderAuthService } from '@cheque/notify';

const MAX_ROWS = 500;
const CONTRACT_RE = /^C[A-Z2-7]{55}$/;

export interface PayrollRowRequest {
  employeeRef: string;
  employeeName?: string;
  amount: string;
}

export interface PayrollDeps {
  app: FastifyInstance;
  pool: Pool;
  authService: SenderAuthService;
  appUrl?: string;
}

interface BatchRow {
  id: string;
  batch_id_hex: string;
  sender_id: string;
  label: string;
  token_contract: string;
  vault_contract: string | null;
  auditor_public_key: string;
  total_stroops: string;
  row_count: number;
  commitment_root: string;
  status: string;
  fund_tx_hash: string | null;
  expires_at: string;
  created_at: string;
}

interface RowRecord {
  id: string;
  batch_id: string;
  row_index: number;
  commitment_hex: string;
  nullifier_hex: string;
  claim_token_hash: string;
  claim_envelope: string;
  auditor_envelope: unknown;
  claimed: boolean;
  claimed_at: string | null;
  claim_tx_hash: string | null;
}

export function validateBatchInput(body: unknown): {
  label: string;
  tokenContract: string;
  vaultContract: string | null;
  auditorPublicKey: string;
  expiresAt: Date;
  rows: { employeeRef: string; employeeName?: string; amountStroops: bigint }[];
} {
  const input = (body ?? {}) as Record<string, unknown>;
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) throw new Error('A batch label is required.');

  const tokenContract = typeof input.tokenContract === 'string' ? input.tokenContract.trim() : '';
  if (!CONTRACT_RE.test(tokenContract)) throw new Error('Invalid token contract address.');
  const envVault = (process.env.PAYROLL_VAULT_CONTRACT_ID ?? '').trim();
  const vaultRaw = (typeof input.vaultContract === 'string' ? input.vaultContract.trim() : '') || envVault;
  if (vaultRaw && !CONTRACT_RE.test(vaultRaw)) throw new Error('Invalid vault contract address.');
  const vaultContract = vaultRaw || null;

  const auditorPublicKey = typeof input.auditorPublicKey === 'string' ? input.auditorPublicKey.trim().toLowerCase() : '';
  if (!isHex32(auditorPublicKey)) throw new Error('Invalid auditor view public key.');

  const expiresAt = new Date(String(input.expiresAt ?? ''));
  if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    throw new Error('Batch expiry must be in the future.');
  }

  if (!Array.isArray(input.rows) || input.rows.length === 0) throw new Error('At least one payroll row is required.');
  if (input.rows.length > MAX_ROWS) throw new Error(`A batch can hold at most ${MAX_ROWS} rows.`);

  const seen = new Set<string>();
  const rows = input.rows.map((raw, index) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const employeeRef = typeof row.employeeRef === 'string' ? row.employeeRef.trim() : '';
    if (!employeeRef) throw new Error(`Row ${index + 1}: employeeRef is required.`);
    const key = employeeRef.toLowerCase();
    if (seen.has(key)) throw new Error(`Row ${index + 1}: duplicate employeeRef.`);
    seen.add(key);
    const amountStroops = amountToStroops(row.amount as string | number);
    const employeeName = typeof row.employeeName === 'string' && row.employeeName.trim() ? row.employeeName.trim() : undefined;
    return { employeeRef, employeeName, amountStroops };
  });

  return { label, tokenContract, vaultContract, auditorPublicKey, expiresAt, rows };
}

/** Builds everything needed to persist one batch without touching the database. */
export function buildBatchPlan(input: ReturnType<typeof validateBatchInput>) {
  const batchIdHex = randomHex32();
  const totalStroops = input.rows.reduce((sum, row) => sum + row.amountStroops, 0n);
  if (totalStroops <= 0n) throw new Error('Batch total must be positive.');

  const rows = input.rows.map((row, index) => {
    const employeeRefHashHex = hashEmployeeRef(row.employeeRef);
    const blindingHex = randomHex32();
    const preimage = {
      batchIdHex,
      employeeRefHashHex,
      amountStroops: row.amountStroops,
      blindingHex,
      employeeRef: row.employeeRef,
      employeeName: row.employeeName,
    };
    const commitmentHex = computeSalaryCommitment(preimage);
    const nullifierHex = computeNullifier(commitmentHex);
    const claimToken = createPayrollClaimToken();
    return {
      index,
      employeeRef: row.employeeRef,
      employeeName: row.employeeName,
      amountStroops: row.amountStroops,
      commitmentHex,
      nullifierHex,
      claimToken,
      claimTokenHash: hashPayrollClaimToken(claimToken),
      claimEnvelope: encryptClaimPayload(claimToken, preimage),
      auditorEnvelope: encryptRowForAuditor(input.auditorPublicKey, {
        ...preimage,
        amountStroops: row.amountStroops,
      }),
    };
  });

  return {
    batchIdHex,
    totalStroops,
    commitmentRoot: computeCommitmentRoot(rows.map((row) => row.commitmentHex)),
    rows,
  };
}

function mapBatch(row: BatchRow, claimedCount?: number, claimedStroops?: string) {
  return {
    id: row.id,
    batchIdHex: row.batch_id_hex,
    label: row.label,
    tokenContract: row.token_contract,
    vaultContract: row.vault_contract,
    auditorPublicKey: row.auditor_public_key,
    totalStroops: String(row.total_stroops),
    totalUsdc: stroopsToUsdc(row.total_stroops),
    rowCount: row.row_count,
    commitmentRoot: row.commitment_root,
    status: row.status,
    fundTxHash: row.fund_tx_hash,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    ...(claimedCount !== undefined ? { claimedCount } : {}),
    ...(claimedStroops !== undefined
      ? { claimedStroops: String(claimedStroops), claimedUsdc: stroopsToUsdc(claimedStroops) }
      : {}),
  };
}

/** Recomputes the auditor CSV from a decrypted audit bundle. */
export function buildAuditCsv(
  batchLabel: string,
  rows: { commitmentHex: string; claimed: boolean; claimedAt?: string | null; txHash?: string | null; employeeRef: string; employeeName?: string; amountStroops: string }[],
): string {
  const csvRows: AuditCsvRow[] = rows.map((row) => ({
    batchLabel,
    employeeRef: row.employeeRef,
    employeeName: row.employeeName,
    amountStroops: row.amountStroops,
    commitmentHex: row.commitmentHex,
    claimed: row.claimed,
    claimedAt: row.claimedAt,
    txHash: row.txHash,
  }));
  return auditRowsToCsv(csvRows);
}

export function registerPayrollRoutes({ app, pool, authService, appUrl }: PayrollDeps) {
  const requireSender = (request: FastifyRequest, reply: FastifyReply): string | null => {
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

  // ---- Employer desk ----------------------------------------------------------------------

  app.post('/payroll/batches', async (request, reply) => {
    const userId = requireSender(request, reply);
    if (!userId) return;
    let input: ReturnType<typeof validateBatchInput>;
    try {
      input = validateBatchInput(request.body);
    } catch (e) {
      return reply.badRequest((e as Error).message);
    }
    const plan = buildBatchPlan(input);
    const baseUrl = (appUrl ?? '').replace(/\/$/, '');

    const batch = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO payroll_batches
           (batch_id_hex, sender_id, label, token_contract, vault_contract, auditor_public_key,
            total_stroops, row_count, commitment_root, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          plan.batchIdHex,
          userId,
          input.label,
          input.tokenContract,
          input.vaultContract,
          input.auditorPublicKey,
          plan.totalStroops.toString(),
          plan.rows.length,
          plan.commitmentRoot,
          input.expiresAt.toISOString(),
        ],
      );
      const batchRow = inserted.rows[0] as BatchRow;
      for (const row of plan.rows) {
        await client.query(
          `INSERT INTO payroll_rows
             (batch_id, row_index, commitment_hex, nullifier_hex, claim_token_hash,
              claim_envelope, auditor_envelope)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            batchRow.id,
            row.index,
            row.commitmentHex,
            row.nullifierHex,
            row.claimTokenHash,
            row.claimEnvelope,
            JSON.stringify(row.auditorEnvelope),
          ],
        );
      }
      return batchRow;
    });

    return reply.code(201).send({
      batch: mapBatch(batch),
      rows: plan.rows.map((row) => ({
        rowIndex: row.index,
        commitmentHex: row.commitmentHex,
        claimLink: baseUrl ? `${baseUrl}/payroll/claim/${row.claimToken}` : `/payroll/claim/${row.claimToken}`,
        claimToken: row.claimToken,
        amountUsdc: stroopsToUsdc(row.amountStroops),
      })),
    });
  });

  app.get('/payroll/batches', async (request, reply) => {
    const userId = requireSender(request, reply);
    if (!userId) return;
    const res = await pool.query(
      `SELECT b.*, COALESCE(r.claimed_count, 0) AS claimed_count
         FROM payroll_batches b
         LEFT JOIN (
           SELECT batch_id, COUNT(*)::int AS claimed_count
             FROM payroll_rows
            WHERE claimed = TRUE
            GROUP BY batch_id
         ) r ON r.batch_id = b.id
        WHERE b.sender_id = $1
        ORDER BY b.created_at DESC`,
      [userId],
    );
    return {
      batches: (res.rows as (BatchRow & { claimed_count: number })[]).map((row) =>
        mapBatch(row, Number(row.claimed_count)),
      ),
    };
  });

  app.get<{ Params: { id: string } }>('/payroll/batches/:id', async (request, reply) => {
    const userId = requireSender(request, reply);
    if (!userId) return;
    const batchRes = await pool.query(`SELECT * FROM payroll_batches WHERE id = $1 AND sender_id = $2`, [
      request.params.id,
      userId,
    ]);
    const batch = batchRes.rows[0] as BatchRow | undefined;
    if (!batch) return reply.notFound('Batch not found.');
    const rowsRes = await pool.query(
      `SELECT row_index, commitment_hex, nullifier_hex, claimed, claimed_at, claim_tx_hash
         FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`,
      [batch.id],
    );
    const rows = rowsRes.rows as {
      row_index: number;
      commitment_hex: string;
      nullifier_hex: string;
      claimed: boolean;
      claimed_at: string | null;
      claim_tx_hash: string | null;
    }[];
    const claimedCount = rows.filter((r) => r.claimed).length;
    return {
      batch: mapBatch(batch, claimedCount),
      rows: rows.map((row) => ({
        rowIndex: row.row_index,
        commitmentHex: row.commitment_hex,
        nullifierHex: row.nullifier_hex,
        claimed: row.claimed,
        claimedAt: row.claimed_at,
        claimTxHash: row.claim_tx_hash,
      })),
    };
  });

  /** Marks a batch funded once its create_batch transaction is confirmed on-chain. */
  app.post<{ Params: { id: string }; Body: { txHash?: string; vaultContract?: string } }>(
    '/payroll/batches/:id/activate',
    async (request, reply) => {
      const userId = requireSender(request, reply);
      if (!userId) return;
      const txHash = typeof request.body?.txHash === 'string' ? request.body.txHash.trim() : '';
      const vaultContract = typeof request.body?.vaultContract === 'string' ? request.body.vaultContract.trim() : '';
      if (!/^[0-9a-f]{64}$/i.test(txHash)) return reply.badRequest('A valid transaction hash is required.');
      if (vaultContract && !CONTRACT_RE.test(vaultContract)) return reply.badRequest('Invalid vault contract address.');
      const found = await pool.query(
        `SELECT * FROM payroll_batches WHERE id = $1 AND sender_id = $2 AND organization_id IS NULL AND status = 'DRAFT'`,
        [request.params.id, userId],
      );
      const batch = found.rows[0];
      if (!batch) return reply.notFound('Draft batch not found.');
      const selectedVault = vaultContract || batch.vault_contract;
      if (!selectedVault) return reply.badRequest('Payroll vault is required.');
      const rows = await pool.query(`SELECT commitment_hex FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`, [batch.id]);
      try {
        await verifyPayrollFunding(txHash, {
          vaultContract: selectedVault, tokenContract: batch.token_contract,
          batchIdHex: batch.batch_id_hex, totalStroops: String(batch.total_stroops),
          expiresAt: new Date(batch.expires_at), commitments: rows.rows.map(row => row.commitment_hex),
        }, process.env.STELLAR_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org');
      } catch {
        return reply.code(422).send({ message: 'Unable to verify this funding transaction on Stellar testnet.' });
      }
      const updated = await pool.query(
        `UPDATE payroll_batches
            SET status = 'ACTIVE',
                fund_tx_hash = $1,
                vault_contract = COALESCE($2, vault_contract),
                updated_at = NOW()
          WHERE id = $3 AND sender_id = $4 AND organization_id IS NULL AND status = 'DRAFT'
          RETURNING *`,
        [txHash, vaultContract || null, request.params.id, userId],
      );
      if (!updated.rowCount) return reply.notFound('Draft batch not found.');
      return { batch: mapBatch(updated.rows[0] as BatchRow) };
    },
  );

  /** Watch-only audit bundle. The auditor decrypts each envelope with their private view key. */
  app.get<{ Params: { id: string } }>('/payroll/batches/:id/audit', async (request, reply) => {
    const userId = requireSender(request, reply);
    if (!userId) return;
    const batchRes = await pool.query(`SELECT * FROM payroll_batches WHERE id = $1 AND sender_id = $2`, [
      request.params.id,
      userId,
    ]);
    const batch = batchRes.rows[0] as BatchRow | undefined;
    if (!batch) return reply.notFound('Batch not found.');
    const rowsRes = await pool.query(
      `SELECT row_index, commitment_hex, auditor_envelope, claimed, claimed_at, claim_tx_hash
         FROM payroll_rows WHERE batch_id = $1 ORDER BY row_index`,
      [batch.id],
    );
    return {
      batch: mapBatch(batch),
      rows: (rowsRes.rows as RowRecord[]).map((row) => ({
        rowIndex: row.row_index,
        commitmentHex: row.commitment_hex,
        auditorEnvelope: row.auditor_envelope,
        claimed: row.claimed,
        claimedAt: row.claimed_at,
        txHash: row.claim_tx_hash,
      })),
    };
  });

  // ---- Employee claim link ----------------------------------------------------------------

  app.post<{ Params: { token: string } }>('/payroll/claim/:token', async (request, reply) => {
    const token = request.params.token;
    if (typeof token !== 'string' || token.length < 20) return reply.notFound('Claim link not found.');
    const tokenHash = hashPayrollClaimToken(token);
    const res = await pool.query(
      `SELECT r.*, b.batch_id_hex, b.token_contract, b.vault_contract, b.expires_at, b.status,
              b.label AS batch_label, o.name AS organization_name
         FROM payroll_rows r
         JOIN payroll_batches b ON b.id = r.batch_id
         LEFT JOIN organizations o ON o.id = b.organization_id
        WHERE r.claim_token_hash = $1`,
      [tokenHash],
    );
    const row = res.rows[0] as (RowRecord & {
      batch_id_hex: string;
      token_contract: string;
      vault_contract: string | null;
      expires_at: string;
      status: string;
      batch_label: string;
      organization_name: string | null;
    }) | undefined;
    if (!row) return reply.notFound('Claim link not found.');
    if (new Date(row.expires_at).getTime() < Date.now()) return reply.gone('This payroll batch has expired.');
    if (row.status !== 'ACTIVE') {
      if (row.status === 'DRAFT' || row.status === 'AWAITING_APPROVAL' || row.status === 'APPROVED') {
        return reply.gone('This payroll batch has not been funded yet.');
      }
      return reply.gone('This payroll batch is closed.');
    }
    let preimage;
    try {
      preimage = decryptClaimPayload(token, row.claim_envelope);
    } catch {
      return reply.badRequest('Claim link could not be opened.');
    }
    return {
      batchIdHex: row.batch_id_hex,
      batchLabel: row.batch_label,
      organizationName: row.organization_name,
      tokenContract: row.token_contract,
      vaultContract: row.vault_contract,
      commitmentHex: row.commitment_hex,
      employeeRefHashHex: preimage.employeeRefHashHex,
      amountStroops: preimage.amountStroops.toString(),
      amountUsdc: stroopsToUsdc(preimage.amountStroops),
      blindingHex: preimage.blindingHex,
      claimed: row.claimed,
      claimedAt: row.claimed_at,
      claimTxHash: row.claim_tx_hash,
      expiresAt: row.expires_at,
    };
  });

  /** Bounded fee sponsorship: the employee signs, the relayer pays the network fee. */
  app.post<{ Params: { token: string }; Body: { signedXdr?: string } }>(
    '/payroll/claim/:token/sponsor',
    async (request, reply) => {
      const token = request.params.token;
      const signedXdr = typeof request.body?.signedXdr === 'string' ? request.body.signedXdr.trim() : '';
      if (typeof token !== 'string' || token.length < 20) return reply.notFound('Claim link not found.');
      if (!signedXdr) return reply.badRequest('signedXdr is required.');
      const tokenHash = hashPayrollClaimToken(token);
      const res = await pool.query(
        `SELECT r.*, b.batch_id_hex, b.token_contract, b.vault_contract, b.expires_at, b.status
           FROM payroll_rows r
           JOIN payroll_batches b ON b.id = r.batch_id
          WHERE r.claim_token_hash = $1`,
        [tokenHash],
      );
      const row = res.rows[0] as (RowRecord & {
        batch_id_hex: string;
        token_contract: string;
        vault_contract: string | null;
        expires_at: string;
        status: string;
      }) | undefined;
      if (!row) return reply.notFound('Claim link not found.');
      if (row.claimed) return reply.conflict('This salary was already claimed.');
      if (new Date(row.expires_at).getTime() < Date.now()) return reply.gone('This payroll batch has expired.');
      if (row.status !== 'ACTIVE') return reply.gone('This payroll batch is not claimable.');
      if (!row.vault_contract) return reply.badRequest('This batch has no vault contract configured.');
      const sponsorSecret = process.env.FEE_SOURCE_SECRET;
      if (!sponsorSecret) return reply.code(503).send({ error: 'Fee sponsorship is not configured.' });
      let preimage;
      try {
        preimage = decryptClaimPayload(token, row.claim_envelope);
      } catch {
        return reply.badRequest('Claim link could not be opened.');
      }
      try {
        validateSponsorClaimXdr(signedXdr, {
          contractId: row.vault_contract,
          batchIdHex: row.batch_id_hex,
          employeeRefHashHex: preimage.employeeRefHashHex,
          amountStroops: preimage.amountStroops.toString(),
          blindingHex: preimage.blindingHex,
        });
      } catch (e) {
        return reply.badRequest((e as Error).message);
      }
      try {
        const submitted = await submitSponsoredTransaction({
          signedXdr,
          sponsorSecret,
          rpcUrl: process.env.STELLAR_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org',
          networkPassphrase: process.env.STELLAR_NETWORK_PASSPHRASE ?? 'Test SDF Network ; September 2015',
        });
        return { txHash: submitted.txHash, sponsored: true };
      } catch (e) {
        return reply.code(502).send({ error: (e as Error).message });
      }
    },
  );

  app.post<{ Params: { token: string }; Body: { txHash?: string } }>(
    '/payroll/claim/:token/complete',
    async (request, reply) => {
      const token = request.params.token;
      const txHash = typeof request.body?.txHash === 'string' ? request.body.txHash.trim() : '';
      if (typeof token !== 'string' || token.length < 20) return reply.notFound('Claim link not found.');
      if (!/^[0-9a-f]{64}$/i.test(txHash)) return reply.badRequest('A valid transaction hash is required.');
      const tokenHash = hashPayrollClaimToken(token);

      const snapshot = await pool.query(
        `SELECT r.claimed, r.claim_tx_hash, r.commitment_hex, b.batch_id_hex, b.vault_contract
           FROM payroll_rows r JOIN payroll_batches b ON b.id = r.batch_id
          WHERE r.claim_token_hash = $1`, [tokenHash],
      );
      const claim = snapshot.rows[0];
      if (!claim) return reply.notFound('Claim link not found.');
      if (claim.claimed) {
        if (claim.claim_tx_hash === txHash) return { ok: true, txHash };
        return reply.conflict('This salary was already claimed.');
      }
      if (!claim.vault_contract) return reply.conflict('Payroll vault is not configured.');
      try {
        await verifyPayrollClaim(txHash, {
          vaultContract: claim.vault_contract,
          batchIdHex: claim.batch_id_hex,
          commitmentHex: claim.commitment_hex,
        }, process.env.STELLAR_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org');
      } catch {
        return reply.code(422).send({ message: 'Unable to verify this claim on Stellar testnet. Check the transaction and try again.' });
      }

      const result = await withTransaction(async (client) => {
        const found = await client.query(
          `SELECT r.*, b.status AS batch_status, b.expires_at
             FROM payroll_rows r
             JOIN payroll_batches b ON b.id = r.batch_id
            WHERE r.claim_token_hash = $1
            FOR UPDATE`,
          [tokenHash],
        );
        const row = found.rows[0] as (RowRecord & { batch_status: string; expires_at: string }) | undefined;
        if (!row) return { error: 'not_found' as const };
        if (row.claimed) return { error: 'already_claimed' as const };
        if (row.batch_status !== 'ACTIVE') return { error: 'closed' as const };

        await client.query(
          `UPDATE payroll_rows
              SET claimed = TRUE, claimed_at = NOW(), claim_tx_hash = $1
            WHERE id = $2`,
          [txHash, row.id],
        );
        await client.query(
          `INSERT INTO payroll_claims (row_id, nullifier_hex, tx_hash) VALUES ($1, $2, $3)
           ON CONFLICT (nullifier_hex) DO NOTHING`,
          [row.id, row.nullifier_hex, txHash],
        );
        return { claimedAt: new Date().toISOString() };
      });

      if ('error' in result) {
        if (result.error === 'not_found') return reply.notFound('Claim link not found.');
        if (result.error === 'already_claimed') return reply.conflict('This salary was already claimed.');
        return reply.gone('This payroll batch is no longer claimable.');
      }
      return { ok: true, claimedAt: result.claimedAt, txHash };
    },
  );
}

/** Helper used by API tests: deterministic batch id when needed. */
export function newBatchIdHex(): string {
  return crypto.randomBytes(32).toString('hex');
}
