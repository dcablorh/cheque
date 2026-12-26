/**
 * Employee portal: an authenticated user can see the payroll rows addressed to their
 * own verified account email. Rows are matched by the hashed employee reference and the
 * claim link is returned only for those matches.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {
  decryptClaimPayload,
  hashEmployeeRef,
  openMetadata,
  stroopsToUsdc,
  type AuditorRowPlaintext,
} from '@cheque/core';
import type { SenderAuthService } from '@cheque/notify';

export interface EmployeeDeps {
  app: FastifyInstance;
  pool: Pool;
  authService: SenderAuthService;
  appUrl?: string;
}

export function registerEmployeeRoutes({ app, pool, authService, appUrl }: EmployeeDeps) {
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

  app.get('/employee/claims', async (request, reply) => {
    const userId = requireUser(request, reply);
    if (!userId) return;
    const key = process.env.PAYROLL_DATA_KEY;
    if (!key) return reply.code(503).send({ error: 'PAYROLL_DATA_KEY is not configured.' });

    const userRes = await pool.query(`SELECT email FROM users WHERE id = $1`, [userId]);
    const email = userRes.rows[0]?.email as string | undefined;
    if (!email) return { claims: [] };
    const emailHash = hashEmployeeRef(email);

    const membershipRes = await pool.query(
      `SELECT org_id FROM organization_members WHERE user_id = $1 AND status = 'ACTIVE'`,
      [userId],
    );
    const orgIds = membershipRes.rows.map((row) => row.org_id as string);
    if (orgIds.length === 0) return { claims: [] };

    const rowsRes = await pool.query(
      `SELECT r.claim_token_sealed, r.claim_envelope, r.commitment_hex, r.claimed, r.claimed_at, r.claim_tx_hash,
              b.label, b.expires_at, b.status, b.token_contract, o.name AS org_name
         FROM payroll_rows r
         JOIN payroll_batches b ON b.id = r.batch_id
         JOIN organizations o ON o.id = b.organization_id
        WHERE b.organization_id = ANY($1::uuid[])
          AND r.claim_token_sealed IS NOT NULL
        ORDER BY b.created_at DESC
        LIMIT 500`,
      [orgIds],
    );

    const baseUrl = (appUrl ?? '').replace(/\/$/, '');
    const claims: Record<string, unknown>[] = [];
    for (const row of rowsRes.rows) {
      try {
        const { token } = openMetadata<{ token: string }>(key, row.claim_token_sealed);
        const preimage = decryptClaimPayload(token, row.claim_envelope) as AuditorRowPlaintext;
        if (preimage.employeeRefHashHex.toLowerCase() !== emailHash.toLowerCase()) continue;
        const expired = new Date(row.expires_at).getTime() < Date.now();
        claims.push({
          batchLabel: row.label,
          organizationName: row.org_name,
          amountStroops: preimage.amountStroops.toString(),
          amountUsdc: stroopsToUsdc(preimage.amountStroops),
          commitmentHex: row.commitment_hex,
          claimed: row.claimed,
          claimedAt: row.claimed_at,
          txHash: row.claim_tx_hash,
          expiresAt: row.expires_at,
          expired,
          claimLink: baseUrl ? `${baseUrl}/payroll/claim/${token}` : `/payroll/claim/${token}`,
        });
      } catch {
        // Skip rows that cannot be opened with the current data key.
      }
    }
    claims.sort((a, b) => {
      const aClaimable = a.claimed === false && a.expired === false ? 0 : 1;
      const bClaimable = b.claimed === false && b.expired === false ? 0 : 1;
      return aClaimable - bClaimable;
    });
    return { claims };
  });
}
