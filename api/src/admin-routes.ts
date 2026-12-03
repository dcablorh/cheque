import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { registerAdminUserRoutes } from './admin-users.js';

/**
 * Read-only admin endpoints for the Sencheq admin dashboard (frontend /admin).
 * They expose the off-chain side of the platform that the Soroban contract cannot show:
 * DB cheque states (incl. never-funded ones), the platform fee booked in the double-entry
 * ledger, payouts by destination chain with the Circle CCTP forwarding fee, sender accounts,
 * and per-wallet history keyed by funder / destination address.
 *
 * Auth: `Authorization: Bearer <ADMIN_API_TOKEN>`, compared in constant time. The token lives
 * only in server env (API + the dashboard's server runtime); it is never sent to browsers.
 */
export interface AdminRouteDeps {
  app: FastifyInstance;
  pool: Pool;
  token?: string;
  feeBps: number;
  feeTreasury?: string;
  emailClient: { sendEmail(p: { to: string; subject: string; text: string; html?: string }): Promise<unknown> };
  appUrl: string;
}

export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function registerAdminRoutes({ app, pool, token, feeBps, feeTreasury, emailClient, appUrl }: AdminRouteDeps): void {
  const guard = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (!token) {
      reply.code(503).send({ statusCode: 503, error: 'Service Unavailable', message: 'ADMIN_API_TOKEN is not configured.' });
      return false;
    }
    const header = request.headers.authorization ?? '';
    if (!header.startsWith('Bearer ') || !safeEqual(header.slice(7), token)) {
      reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Invalid admin token.' });
      return false;
    }
    reply.header('cache-control', 'no-store');
    return true;
  };

  registerAdminUserRoutes({ app, pool, guard, emailClient, appUrl });

  app.get('/admin/overview', async (request, reply) => {
    if (!guard(request, reply)) return;
    const [states, fees, feeUsdc, payouts, users, funding, daily, corridors] = await Promise.all([
      pool.query(
        `SELECT state, COUNT(*)::int AS count,
                COALESCE(SUM(usdc_amount_stroops), 0)::text AS stroops
           FROM cheques GROUP BY state ORDER BY state`,
      ),
      // Platform fee actually collected: ledger-booked fees for cheques whose create transaction (which also
      // pays the treasury) is confirmed on-chain (fee_tx_hash). Fiat minor units per currency, plus the USDC paid.
      pool.query(
        `SELECT l.currency, COALESCE(SUM(l.credit_minor - l.debit_minor), 0)::text AS minor,
                COUNT(DISTINCT l.cheque_id)::int AS cheques
           FROM ledger_entries l JOIN cheques c ON c.id = l.cheque_id
          WHERE l.account = 'fees' AND c.fee_tx_hash IS NOT NULL
          GROUP BY l.currency ORDER BY l.currency`,
      ),
      pool.query(
        `SELECT COALESCE(SUM(fee_usdc_stroops) FILTER (WHERE fee_tx_hash IS NOT NULL), 0)::text AS "paidStroops",
                COUNT(*) FILTER (WHERE fee_tx_hash IS NOT NULL)::int AS "paidCheques",
                COALESCE(SUM(fee_usdc_stroops) FILTER (WHERE fee_tx_hash IS NULL AND state = 'PENDING_FUNDING'), 0)::text AS "owedStroops",
                COALESCE(SUM(fee_minor) FILTER (WHERE fee_usdc_stroops IS NULL AND fee_minor > 0), 0)::text AS "legacyUncollectedMinor",
                COUNT(*) FILTER (WHERE fee_usdc_stroops IS NULL AND fee_minor > 0)::int AS "legacyUncollectedCheques"
           FROM cheques`,
      ),
      pool.query(
        `SELECT COALESCE(dest_chain, 'stellar') AS chain, status, COUNT(*)::int AS count,
                COALESCE(SUM(fee_quote_minor), 0)::text AS fee_micro,
                COALESCE(SUM(net_amount_minor), 0)::text AS net_micro
           FROM payouts GROUP BY 1, 2 ORDER BY 1, 2`,
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days')::int AS last7d,
                (SELECT COUNT(DISTINCT sender_id)::int FROM cheques) AS senders
           FROM users`,
      ),
      pool.query(
        `SELECT CASE WHEN funder_address IS NULL THEN 'platform' ELSE 'wallet' END AS mode, COUNT(*)::int AS count
           FROM cheques GROUP BY 1`,
      ),
      pool.query(
        `SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS created,
                COUNT(*) FILTER (WHERE state = 'SETTLED')::int AS settled
           FROM cheques WHERE created_at > NOW() - INTERVAL '90 days'
          GROUP BY 1 ORDER BY 1`,
      ),
      pool.query(
        `SELECT corridor, currency, COUNT(*)::int AS count,
                COALESCE(SUM(face_amount_minor), 0)::text AS face_minor,
                COALESCE(SUM(fee_minor), 0)::text AS fee_minor
           FROM cheques GROUP BY 1, 2 ORDER BY 3 DESC`,
      ),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      feeBps,
      feeTreasury: feeTreasury ?? null,
      feeUsdc: feeUsdc.rows[0],
      states: states.rows,
      feesBooked: fees.rows,
      payouts: payouts.rows,
      users: users.rows[0],
      fundingModes: funding.rows,
      daily: daily.rows,
      corridors: corridors.rows,
    };
  });

  app.get<{ Querystring: { limit?: string } }>('/admin/cheques', async (request, reply) => {
    if (!guard(request, reply)) return;
    const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 200);
    const res = await pool.query(
      `SELECT c.id, c.public_code AS "publicCode", c.state, c.corridor, c.currency,
              c.face_amount_minor::text AS "faceMinor", c.fee_minor::text AS "feeMinor",
              c.usdc_amount_stroops::text AS "stroops", c.funder_address AS "funderAddress",
              c.created_at AS "createdAt", c.expires_at AS "expiresAt", u.email AS "senderEmail",
              d.account_ref AS "destination", d.chain AS "destChain",
              p.status AS "payoutStatus", p.fee_quote_minor::text AS "cctpFeeMicro"
         FROM cheques c
         JOIN users u ON u.id = c.sender_id
         LEFT JOIN LATERAL (SELECT account_ref, chain FROM destinations WHERE cheque_id = c.id ORDER BY created_at DESC LIMIT 1) d ON TRUE
         LEFT JOIN LATERAL (SELECT status, fee_quote_minor FROM payouts WHERE cheque_id = c.id ORDER BY created_at DESC LIMIT 1) p ON TRUE
        ORDER BY c.created_at DESC LIMIT $1`,
      [limit],
    );
    return { cheques: res.rows };
  });

  app.get<{ Params: { address: string } }>('/admin/wallets/:address', async (request, reply) => {
    if (!guard(request, reply)) return;
    const address = request.params.address.trim();
    if (!/^[A-Za-z0-9]{20,64}$/.test(address)) return reply.badRequest('Invalid address');
    const res = await pool.query(
      `SELECT c.id, c.public_code AS "publicCode", c.state, c.corridor, c.currency,
              c.face_amount_minor::text AS "faceMinor", c.fee_minor::text AS "feeMinor",
              c.usdc_amount_stroops::text AS "stroops", c.created_at AS "createdAt",
              u.email AS "senderEmail", c.payee_name AS "payeeName",
              CASE WHEN c.funder_address = $1 THEN 'sent' ELSE 'received' END AS direction,
              d.chain AS "destChain", p.status AS "payoutStatus", p.fee_quote_minor::text AS "cctpFeeMicro"
         FROM cheques c
         JOIN users u ON u.id = c.sender_id
         LEFT JOIN LATERAL (SELECT account_ref, chain FROM destinations WHERE cheque_id = c.id ORDER BY created_at DESC LIMIT 1) d ON TRUE
         LEFT JOIN LATERAL (SELECT status, fee_quote_minor FROM payouts WHERE cheque_id = c.id ORDER BY created_at DESC LIMIT 1) p ON TRUE
        WHERE c.funder_address = $1 OR d.account_ref = $1
        ORDER BY c.created_at DESC LIMIT 500`,
      [address],
    );
    const senders = [...new Set(res.rows.filter((r) => r.direction === 'sent').map((r) => r.senderEmail as string))];
    return { address, linkedSenderEmails: senders, cheques: res.rows };
  });
}
