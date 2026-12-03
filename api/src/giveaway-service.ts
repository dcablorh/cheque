/**
 * Giveaways: an admin's wallet escrows one pot; anyone with the public link claims one equal share,
 * once per verified email, per phone and per payout wallet. The contract enforces the money side
 * (total, one share per claimant hash, slot count); this module verifies people and drives payouts.
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import {
  MIN_CCTP_NET_MICRO,
  computeFeeStroops,
  generateSessionToken,
  hashSessionToken,
  microUsdcToString,
  normalizeEvmAddress,
  quantizeStroopsToSixDecimals,
  stroopsToMicroUsdc,
  usdcToStroops,
  validateDestinationAddress,
  type DestinationChain,
  type OutboxItem,
} from '@cheque/core';
import {
  ContractError,
  ContractErrorCode,
  deriveChequeIdHex,
  type CctpAdapter,
  type ChequeContractClient,
  type KeySigner,
} from '@cheque/chain';
import { normalizeEmail, otpEmail, type EmailClient, type OtpService } from '@cheque/notify';
import { logger, type Env } from '@cheque/shared';
import { hasUsdcTrustline, maskEmail, quoteCrossChainPayout } from './cheque-service.js';
import { safeEqual } from './admin-routes.js';
import { RateLimiter } from './rate-limit.js';
import { clientIp } from './client-ip.js';
import { burnOnce, BurnUnknownError } from './cctp-burn.js';

/** Shares must stay under the contract's delay threshold (50 USDC). */
const MAX_SHARE_STROOPS = 500_000_000n;
const MIN_SHARE_STROOPS = 1_000_000n; // 0.1 USDC
const MAX_WINNERS = 10_000;

export type GiveawayChain = Pick<
  ChequeContractClient,
  'getFee' | 'prepareCreateGiveaway' | 'prepareCancelGiveaway' | 'submitSignedTransaction' | 'getGiveaway' | 'hasClaimed' | 'claimShare'
>;

const usdc = (stroops: bigint | string) => microUsdcToString(stroopsToMicroUsdc(BigInt(stroops)));

/** One person, one key: ignores case, "+tag" suffixes and the dots Gmail ignores. */
export function canonicalEmail(email: string): string {
  const [rawLocal, rawDomain = ''] = email.trim().toLowerCase().split('@');
  const domain = rawDomain === 'googlemail.com' ? 'gmail.com' : rawDomain;
  let local = rawLocal.split('+')[0];
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

const keyed = (salt: string, value: string) => crypto.createHmac('sha256', salt).update(value).digest('hex');

async function enqueue(pool: Pool, giveawayId: string, claimId: string, operation: 'pay' | 'burn' | 'wait'): Promise<void> {
  await pool.query(
    `INSERT INTO outbox (id, topic, aggregate_type, aggregate_id, payload, status, next_run_at, max_attempts, backoff_ms)
     VALUES ($1, 'chain:giveaway', 'giveaway', $2, $3, 'PENDING', NOW(), 12, 5000)`,
    [crypto.randomUUID(), giveawayId, JSON.stringify({ operation, claimId })]
  );
}

interface GiveawayRow {
  id: string;
  slug: string;
  message: string | null;
  shareStroops: string;
  slots: number;
  feeStroops: string;
  feeTreasury: string | null;
  funderAddress: string;
  expiresAt: Date;
  state: 'PENDING_FUNDING' | 'ACTIVE' | 'CLOSED';
  createTxHash: string | null;
  closeTxHash: string | null;
  createdBy: string;
  createdAt: Date;
  taken: number;
  paid: number;
  attention: number;
}

const SELECT = `
  SELECT g.id, g.slug, g.message, g.share_stroops::text AS "shareStroops", g.slots,
         g.fee_stroops::text AS "feeStroops", g.fee_treasury AS "feeTreasury", g.funder_address AS "funderAddress",
         g.expires_at AS "expiresAt", g.state, g.create_tx_hash AS "createTxHash", g.close_tx_hash AS "closeTxHash",
         g.created_by AS "createdBy", g.created_at AS "createdAt",
         (SELECT COUNT(*)::int FROM giveaway_claims c WHERE c.giveaway_id = g.id AND c.status <> 'FAILED') AS taken,
         (SELECT COUNT(*)::int FROM giveaway_claims c WHERE c.giveaway_id = g.id AND c.status = 'PAID') AS paid,
         (SELECT COUNT(*)::int FROM giveaway_claims c WHERE c.giveaway_id = g.id AND c.status IN ('PENDING','BURNING','FORWARDING') AND c.last_error IS NOT NULL) AS attention
    FROM giveaways g`;

export function registerGiveawayRoutes(deps: {
  app: FastifyInstance;
  pool: Pool;
  env: Env;
  chainClient?: GiveawayChain;
  emailOtpService?: OtpService;
  emailClient?: Pick<EmailClient, 'sendEmail'>;
  cctpAdapter?: CctpAdapter;
}): void {
  const { app, pool, env, chainClient } = deps;
  // Never run claims without real verification: in production that needs a configured mailer.
  const emailReady = !!deps.emailClient && !!deps.emailOtpService && (env.NODE_ENV !== 'production' || !!env.EMAIL_API_KEY);
  const crossChainReady = !!deps.cctpAdapter && !!env.SETTLEMENT_ACCOUNT_PUBLIC;

  const limiter = new RateLimiter(env.REDIS_URL);
  app.addHook('preHandler', async (request, reply) => {
    const path = request.url.split('?')[0];
    if (!/\/giveaway\//.test(path)) return;
    const ip = clientIp(request, env.TRUSTED_PROXY_HOPS);
    const sends = path.endsWith('/otp/send');
    const result = await limiter.check(`rl:giveaway:${sends ? 'send' : 'any'}:${ip}`, sends ? 20 : 120, 60);
    if (!result.allowed) {
      return reply.code(429).send({ statusCode: 429, error: 'Too Many Requests', message: `Too many requests. Retry in ${result.retryAfter} seconds.` });
    }
  });

  const load = async (column: 'id' | 'slug', value: string): Promise<GiveawayRow | undefined> => {
    if (column === 'id' && !/^[0-9a-f-]{36}$/i.test(value)) return undefined;
    return (await pool.query<GiveawayRow>(`${SELECT} WHERE g.${column} = $1`, [value])).rows[0];
  };

  // ---- Admin (server-to-server from the dashboard) ------------------------------------------

  /** The acting admin, or null after replying. Viewers may look but not create or cancel. */
  const admin = async (request: FastifyRequest, reply: FastifyReply, write: boolean): Promise<{ id: string | null; label: string } | null> => {
    const header = request.headers.authorization ?? '';
    if (!env.ADMIN_API_TOKEN) {
      reply.serviceUnavailable('ADMIN_API_TOKEN is not configured.');
      return null;
    }
    if (!header.startsWith('Bearer ') || !safeEqual(header.slice(7), env.ADMIN_API_TOKEN)) {
      reply.unauthorized('Invalid admin token.');
      return null;
    }
    reply.header('cache-control', 'no-store');
    const raw = String(request.headers['x-admin-actor'] ?? '');
    if (raw === 'env') {
      const label = String(request.headers['x-admin-actor-label'] ?? 'owner').replace(/[^\w@.+\- ]/g, '').slice(0, 120) || 'owner';
      return { id: null, label: `${label} (env)` };
    }
    const row = /^[0-9a-f-]{36}$/i.test(raw)
      ? (await pool.query(`SELECT id, identifier, role, disabled FROM admin_users WHERE id = $1`, [raw])).rows[0]
      : undefined;
    if (!row || row.disabled) {
      reply.unauthorized('Admin account is not active.');
      return null;
    }
    if (write && row.role === 'viewer') {
      reply.forbidden('Viewers cannot manage giveaways.');
      return null;
    }
    return { id: row.id, label: row.identifier };
  };

  const audit = (actor: { id: string | null; label: string }, action: string, id: string, detail: Record<string, unknown> = {}) =>
    pool.query(
      `INSERT INTO admin_audit_log (actor_id, actor_label, action, target_id, target_label, detail) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [actor.id, actor.label.slice(0, 254), action, id, 'giveaway', JSON.stringify(detail)]
    );

  const adminView = (g: GiveawayRow) => ({
    id: g.id,
    slug: g.slug,
    message: g.message,
    shareUsdc: usdc(g.shareStroops),
    slots: g.slots,
    potUsdc: usdc(BigInt(g.shareStroops) * BigInt(g.slots)),
    feeUsdc: usdc(g.feeStroops),
    claimed: g.taken,
    paid: g.paid,
    attention: g.attention,
    state: g.state,
    expired: g.expiresAt.getTime() <= Date.now(),
    expiresAt: g.expiresAt,
    createdAt: g.createdAt,
    createdBy: g.createdBy,
    funderAddress: g.funderAddress,
    createTxHash: g.createTxHash,
    closeTxHash: g.closeTxHash,
  });

  app.get('/admin/giveaways', async (request, reply) => {
    if (!(await admin(request, reply, false))) return;
    const rows = (await pool.query<GiveawayRow>(`${SELECT} ORDER BY g.created_at DESC LIMIT 100`)).rows;
    const fee = await chainClient?.getFee().catch(() => undefined);
    return {
      giveaways: rows.map(adminView),
      fee: fee ? { bps: fee.bps, maxUsdc: Number(fee.maxFee) / 1e7 } : null,
      network: env.STELLAR_NETWORK,
      emailReady,
      crossChainReady,
    };
  });

  app.post<{ Body: { totalAmount?: string; winners?: number; expiryHours?: number; message?: string; funderAddress?: string } }>(
    '/admin/giveaways',
    async (request, reply) => {
      const actor = await admin(request, reply, true);
      if (!actor) return;
      if (!chainClient) return reply.serviceUnavailable('Chain settlement is not configured.');
      const b = request.body ?? {};
      if (!/^\d{1,7}(\.\d{1,6})?$/.test(String(b.totalAmount ?? ''))) return reply.badRequest('Enter the total amount you are sharing, in USDC.');
      const winners = Number(b.winners);
      if (!Number.isInteger(winners) || winners < 1 || winners > MAX_WINNERS) return reply.badRequest(`The number of people must be between 1 and ${MAX_WINNERS}.`);
      // Split evenly, rounding down to 6 decimals; any dust stays in the admin's wallet.
      const share = quantizeStroopsToSixDecimals(BigInt(usdcToStroops(String(b.totalAmount))) / BigInt(winners));
      const hours = Number(b.expiryHours ?? 72);
      if (share < MIN_SHARE_STROOPS) return reply.badRequest('Each person needs to get at least 0.1 USDC.');
      if (share >= MAX_SHARE_STROOPS) return reply.badRequest('Each person’s share is too large. Add more people.');
      if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 30 - 1) return reply.badRequest('The giveaway can run for 1 hour up to 29 days.');
      if (validateDestinationAddress('stellar', String(b.funderAddress ?? ''))) return reply.badRequest('Connect the Stellar wallet that will fund the giveaway.');
      const message = typeof b.message === 'string' ? b.message.trim().slice(0, 280) : '';

      const fee = await chainClient.getFee();
      const total = share * BigInt(winners);
      const feeStroops = fee.bps > 0 ? computeFeeStroops(total, fee.bps, fee.maxFee) : 0n;
      const id = crypto.randomUUID();
      const slug = crypto.randomBytes(12).toString('base64url');
      await pool.query(
        `INSERT INTO giveaways (id, slug, message, share_stroops, slots, fee_stroops, fee_treasury, funder_address, expires_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8, NOW() + ($9 || ' hours')::interval, $10)`,
        [id, slug, message || null, share.toString(), winners, feeStroops.toString(), fee.treasury, b.funderAddress, String(hours), actor.label]
      );
      await audit(actor, 'giveaway_created', id, { winners, share: usdc(share) });
      return reply.code(201).send(adminView((await load('id', id))!));
    }
  );

  app.post<{ Params: { id: string }; Body: { op?: string } }>('/admin/giveaways/:id/tx/prepare', async (request, reply) => {
    if (!(await admin(request, reply, true))) return;
    if (!chainClient) return reply.serviceUnavailable('Chain settlement is not configured.');
    const op = request.body?.op;
    if (op !== 'create' && op !== 'cancel') return reply.badRequest('op must be "create" or "cancel".');
    const g = await load('id', request.params.id);
    if (!g) return reply.notFound('Giveaway not found');
    const need = op === 'create' ? 'PENDING_FUNDING' : 'ACTIVE';
    if (g.state !== need) return reply.conflict(`Giveaway is ${g.state}; expected ${need}.`);
    try {
      const idHex = deriveChequeIdHex(g.id);
      if (op === 'cancel') return await chainClient.prepareCancelGiveaway(g.funderAddress, idHex);
      const fee = await chainClient.getFee();
      const due = fee.bps > 0 ? computeFeeStroops(BigInt(g.shareStroops) * BigInt(g.slots), fee.bps, fee.maxFee) : 0n;
      if (due !== BigInt(g.feeStroops) || (due > 0n && fee.treasury !== g.feeTreasury)) {
        return reply.conflict('The platform fee has changed since this giveaway was written. Please create it again.');
      }
      return await chainClient.prepareCreateGiveaway({
        funderPublicKey: g.funderAddress,
        giveawayIdHex: idHex,
        shareStroops: BigInt(g.shareStroops),
        slots: g.slots,
        expiresAt: Math.floor(g.expiresAt.getTime() / 1000),
      });
    } catch (e) {
      return reply.badRequest((e as Error).message);
    }
  });

  app.post<{ Params: { id: string }; Body: { op?: string; signedXdr?: string } }>('/admin/giveaways/:id/tx/submit', async (request, reply) => {
    const actor = await admin(request, reply, true);
    if (!actor) return;
    if (!chainClient) return reply.serviceUnavailable('Chain settlement is not configured.');
    const { op, signedXdr } = request.body ?? {};
    if ((op !== 'create' && op !== 'cancel') || typeof signedXdr !== 'string') return reply.badRequest('op and signedXdr are required.');
    const g = await load('id', request.params.id);
    if (!g) return reply.notFound('Giveaway not found');
    const need = op === 'create' ? 'PENDING_FUNDING' : 'ACTIVE';
    if (g.state !== need) return reply.conflict(`Giveaway is ${g.state}; expected ${need}.`);
    let txHash: string;
    try {
      ({ txHash } = await chainClient.submitSignedTransaction(signedXdr, {
        source: g.funderAddress,
        functionName: op === 'create' ? 'create_giveaway' : 'cancel_giveaway',
      }));
    } catch (e) {
      return reply.badGateway((e as Error).message);
    }
    // Trust the chain, not the client.
    const onChain = await chainClient.getGiveaway(deriveChequeIdHex(g.id));
    if (op === 'create') {
      if (onChain.funder !== g.funderAddress || onChain.share !== BigInt(g.shareStroops) || onChain.slots !== g.slots) {
        return reply.conflict('On-chain deposit does not match this giveaway.');
      }
      await pool.query(`UPDATE giveaways SET state = 'ACTIVE', create_tx_hash = $2, updated_at = NOW() WHERE id = $1`, [g.id, txHash]);
    } else {
      if (!onChain.closed) return reply.conflict('The giveaway is still open on-chain.');
      await pool.query(`UPDATE giveaways SET state = 'CLOSED', close_tx_hash = $2, updated_at = NOW() WHERE id = $1`, [g.id, txHash]);
    }
    await audit(actor, op === 'create' ? 'giveaway_funded' : 'giveaway_closed', g.id, { txHash });
    return adminView((await load('id', g.id))!);
  });

  /** Re-queues payouts that stopped with an error. Safe to press twice: nothing is ever paid again. */
  app.post<{ Params: { id: string } }>('/admin/giveaways/:id/retry', async (request, reply) => {
    const actor = await admin(request, reply, true);
    if (!actor) return;
    const g = await load('id', request.params.id);
    if (!g) return reply.notFound('Giveaway not found');
    const stuck = (
      await pool.query(
        `SELECT c.id, c.status FROM giveaway_claims c
          WHERE c.giveaway_id = $1 AND c.status IN ('PENDING', 'BURNING', 'FORWARDING') AND c.last_error IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.topic = 'chain:giveaway' AND o.aggregate_id = c.giveaway_id::text
                             AND o.payload->>'claimId' = c.id::text AND o.status IN ('PENDING', 'PROCESSING'))`,
        [g.id]
      )
    ).rows as { id: string; status: string }[];
    for (const c of stuck) {
      await enqueue(pool, g.id, c.id, c.status === 'PENDING' ? 'pay' : c.status === 'BURNING' ? 'burn' : 'wait');
    }
    await audit(actor, 'giveaway_retried', g.id, { claims: stuck.length });
    return { retried: stuck.length };
  });

  // ---- Public claim link ---------------------------------------------------------------------

  /** The giveaway if it can be claimed from right now; otherwise replies with why not. */
  const open = async (slug: string, reply: FastifyReply): Promise<GiveawayRow | undefined> => {
    const g = await load('slug', slug);
    if (!g || g.state === 'PENDING_FUNDING') reply.notFound('This giveaway link is not valid.');
    else if (g.state === 'CLOSED') reply.conflict('This giveaway has ended.');
    else if (g.expiresAt.getTime() <= Date.now()) reply.conflict('This giveaway has expired.');
    else if (g.taken >= g.slots) reply.conflict('Every share has been claimed.');
    else return g;
    return undefined;
  };

  app.get<{ Params: { slug: string } }>('/giveaway/:slug', async (request, reply) => {
    const g = await load('slug', request.params.slug);
    if (!g || g.state === 'PENDING_FUNDING') return reply.notFound('This giveaway link is not valid.');
    const remaining = Math.max(0, g.slots - g.taken);
    const status = g.state === 'CLOSED' ? 'ENDED' : g.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : remaining === 0 ? 'FULL' : 'OPEN';
    return {
      message: g.message,
      shareUsdc: usdc(g.shareStroops),
      slots: g.slots,
      remaining,
      status,
      expiresAt: g.expiresAt,
      network: env.STELLAR_NETWORK,
      chains: crossChainReady ? ['stellar', 'base', 'solana'] : ['stellar'],
      claimsAvailable: emailReady && !!chainClient,
    };
  });

  app.post<{ Params: { slug: string }; Body: { email?: string } }>('/giveaway/:slug/otp/send', async (request, reply) => {
    if (!emailReady) return reply.serviceUnavailable('Email verification is not set up, so claims are closed.');
    const g = await open(request.params.slug, reply);
    if (!g) return;
    const email = normalizeEmail(String(request.body?.email ?? ''));
    if (!email.isValid) return reply.badRequest('Enter a valid email address.');
    try {
      const { otp } = await deps.emailOtpService!.createOtpSession({ contact: email.value });
      await deps.emailClient!.sendEmail({ to: email.value, ...otpEmail({ code: otp, purpose: 'claim your giveaway' }) });
      return { success: true, sentTo: maskEmail(email.value) };
    } catch (e) {
      const msg = (e as Error).message;
      return msg.includes('Too many requests') || msg.includes('Please wait') ? reply.tooManyRequests(msg) : reply.badRequest(msg);
    }
  });

  app.post<{ Params: { slug: string }; Body: { email?: string; otp?: string } }>('/giveaway/:slug/otp/verify', async (request, reply) => {
    if (!emailReady) return reply.serviceUnavailable('Email verification is not set up, so claims are closed.');
    const g = await open(request.params.slug, reply);
    if (!g) return;
    const email = normalizeEmail(String(request.body?.email ?? ''));
    const otp = String(request.body?.otp ?? '').trim();
    if (!email.isValid || !otp) return reply.badRequest('email and otp are required');
    try {
      if (!(await deps.emailOtpService!.verifyOtp(email.value, otp))) return reply.unauthorized('Invalid verification code.');
    } catch (e) {
      return reply.unauthorized((e as Error).message);
    }
    const token = generateSessionToken();
    await pool.query(
      `INSERT INTO giveaway_sessions (token_hash, giveaway_id, email_hash, expires_at) VALUES ($1,$2,$3, NOW() + INTERVAL '30 minutes')`,
      [hashSessionToken(token), g.id, keyed(env.OTP_SALT, `${g.id}:${canonicalEmail(email.value)}`)]
    );
    return { sessionToken: token, expiresIn: 1800 };
  });

  app.get<{ Params: { slug: string }; Querystring: { chain?: string; address?: string } }>('/giveaway/:slug/quote', async (request, reply) => {
    const g = await load('slug', request.params.slug);
    if (!g || g.state === 'PENDING_FUNDING') return reply.notFound('This giveaway link is not valid.');
    const chain = request.query.chain;
    if (chain !== 'base' && chain !== 'solana') return reply.badRequest('chain must be base or solana');
    if (!crossChainReady) return reply.serviceUnavailable('Cross-chain claims are not configured.');
    const address = String(request.query.address ?? '').trim();
    const fallback = chain === 'solana' ? '11111111111111111111111111111111' : '0x0000000000000000000000000000000000000001';
    const q = await quoteCrossChainPayout(deps.cctpAdapter!, chain, address || fallback, BigInt(g.shareStroops));
    return {
      feeUsdc: microUsdcToString(q.quote.forwardFeeMicro.med),
      netUsdc: microUsdcToString(q.netMicro < 0n ? 0n : q.netMicro),
      sufficient: q.netMicro >= MIN_CCTP_NET_MICRO,
    };
  });

  app.post<{ Params: { slug: string }; Body: { sessionToken?: string; deviceId?: string; chain?: string; address?: string } }>(
    '/giveaway/:slug/claim',
    async (request, reply) => {
      if (!emailReady || !chainClient) return reply.serviceUnavailable('Claims are not available right now.');
      const g = await open(request.params.slug, reply);
      if (!g) return;
      const { sessionToken, deviceId } = request.body ?? {};
      const chain = (request.body?.chain ?? 'stellar') as DestinationChain;
      if (!['stellar', 'base', 'solana'].includes(chain)) return reply.badRequest('chain must be stellar, base, or solana');
      if (typeof deviceId !== 'string' || deviceId.length < 16 || deviceId.length > 100) return reply.badRequest('This phone could not be identified. Reload the page.');
      const session = (
        await pool.query(
          `SELECT email_hash FROM giveaway_sessions WHERE token_hash = $1 AND giveaway_id = $2 AND expires_at > NOW()`,
          [hashSessionToken(String(sessionToken ?? '')), g.id]
        )
      ).rows[0] as { email_hash: string } | undefined;
      if (!session) return reply.unauthorized('Verify your email first.');

      let address = String(request.body?.address ?? '').trim();
      const invalid = validateDestinationAddress(chain, address);
      if (invalid) return reply.badRequest(invalid);
      if (chain === 'base') address = normalizeEvmAddress(address);
      if (chain === 'stellar') {
        if ((await hasUsdcTrustline(env, address)) === false) {
          return reply.badRequest("This wallet can't receive USDC yet (no USDC trustline). Add USDC to the wallet first, or use another address.");
        }
      } else {
        if (!crossChainReady) return reply.serviceUnavailable('Cross-chain claims are not configured. Claim to a Stellar address.');
        const q = await quoteCrossChainPayout(deps.cctpAdapter!, chain, address, BigInt(g.shareStroops));
        if (q.netMicro < MIN_CCTP_NET_MICRO) return reply.badRequest('After the cross-chain fee this share is too small. Claim to a Stellar address instead.');
      }

      // A person already paid on-chain can never get a second row, whatever our records say.
      if (await chainClient.hasClaimed(deriveChequeIdHex(g.id), session.email_hash)) {
        return reply.conflict('This email has already claimed from this giveaway.');
      }

      const claimId = crypto.randomUUID();
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        // Lock the giveaway so concurrent claims cannot overshoot the winner count.
        await db.query(`SELECT 1 FROM giveaways WHERE id = $1 FOR UPDATE`, [g.id]);
        const taken = (await db.query(`SELECT COUNT(*)::int AS n FROM giveaway_claims WHERE giveaway_id = $1 AND status <> 'FAILED'`, [g.id])).rows[0].n;
        if (taken >= g.slots) {
          await db.query('ROLLBACK');
          return reply.conflict('Every share has been claimed.');
        }
        await db.query(
          `INSERT INTO giveaway_claims (id, giveaway_id, email_hash, device_hash, chain, address) VALUES ($1,$2,$3,$4,$5,$6)`,
          [claimId, g.id, session.email_hash, keyed(env.OTP_SALT, `device:${g.id}:${deviceId}`), chain, address]
        );
        await db.query('COMMIT');
      } catch (e) {
        await db.query('ROLLBACK').catch(() => undefined);
        const constraint = (e as { constraint?: string }).constraint ?? '';
        if (constraint.includes('email')) return reply.conflict('This email has already claimed from this giveaway.');
        if (constraint.includes('device')) return reply.conflict('This phone has already claimed from this giveaway.');
        if (constraint.includes('wallet')) return reply.conflict('This wallet has already claimed from this giveaway.');
        throw e;
      } finally {
        db.release();
      }
      await enqueue(pool, g.id, claimId, 'pay');
      return reply.code(202).send({ claimId, status: 'PENDING' });
    }
  );

  app.get<{ Params: { slug: string; claimId: string } }>('/giveaway/:slug/claim/:claimId', async (request, reply) => {
    if (!/^[0-9a-f-]{36}$/i.test(request.params.claimId)) return reply.notFound('Claim not found');
    const row = (
      await pool.query(
        `SELECT c.status, c.chain, c.stellar_tx AS "stellarTx", c.forward_tx AS "forwardTx",
                CASE WHEN c.status = 'FAILED' THEN c.last_error END AS error
           FROM giveaway_claims c JOIN giveaways g ON g.id = c.giveaway_id
          WHERE c.id = $1 AND g.slug = $2`,
        [request.params.claimId, request.params.slug]
      )
    ).rows[0];
    return row ?? reply.notFound('Claim not found');
  });
}

/** Contract answers that no retry can change. Nothing was paid, so the claim's place is freed. */
const TERMINAL = new Set<ContractErrorCode>([
  ContractErrorCode.GiveawayFull,
  ContractErrorCode.InvalidState,
  ContractErrorCode.ChequeExpired,
  ContractErrorCode.ChequeNotFound,
  ContractErrorCode.InvalidRecipient,
]);

/** Outbox handler for `chain:giveaway`: pay the share, then (Base / Solana) burn and wait via CCTP. */
export function createGiveawayOperationHandler(deps: {
  pool: Pool;
  chain: Pick<GiveawayChain, 'claimShare' | 'hasClaimed'>;
  authority: KeySigner;
  settlementPublicKey?: string;
  cctp?: CctpAdapter;
}) {
  const { pool, chain } = deps;

  return async function handle(item: OutboxItem): Promise<void> {
    const { operation, claimId } = (item.payload ?? {}) as { operation?: string; claimId?: string };
    const claim = (
      await pool.query(
        `SELECT c.id, c.giveaway_id AS "giveawayId", c.email_hash AS "claimant", c.chain, c.address, c.status,
                c.burn_tx AS "burnTx", g.share_stroops::text AS "share",
                c.pending_tx AS "pendingTx", c.pending_expires::float8 AS "pendingExpires", c.pending_at::float8 AS "pendingAt"
           FROM giveaway_claims c JOIN giveaways g ON g.id = c.giveaway_id WHERE c.id = $1`,
        [claimId]
      )
    ).rows[0] as
      | { id: string; giveawayId: string; claimant: string; chain: DestinationChain; address: string; status: string; burnTx: string | null; share: string; pendingTx: string | null; pendingExpires: number | null; pendingAt: number | null }
      | undefined;
    if (!claim || claim.status === 'PAID' || claim.status === 'FAILED') return;
    const set = (sql: string, params: unknown[] = []) =>
      pool.query(`UPDATE giveaway_claims SET ${sql}, updated_at = NOW() WHERE id = $1`, [claim.id, ...params]);
    const lastAttempt = item.attempts + 1 >= item.maxAttempts;

    if (operation === 'pay') {
      if (claim.status !== 'PENDING') return;
      const idHex = deriveChequeIdHex(claim.giveawayId);
      const to = claim.chain === 'stellar' ? claim.address : deps.settlementPublicKey!;
      if (!(await chain.hasClaimed(idHex, claim.claimant))) {
        try {
          const { txHash } = await chain.claimShare(deps.authority, { giveawayIdHex: idHex, claimantHex: claim.claimant, to });
          await set('stellar_tx = $2, last_error = NULL', [txHash]);
        } catch (err) {
          const message = (err as Error).message;
          const terminal = err instanceof ContractError && TERMINAL.has(err.code);
          // Free the place only when the chain confirms this person was not paid.
          if ((terminal || lastAttempt) && !(await chain.hasClaimed(idHex, claim.claimant))) {
            await set(`status = 'FAILED', last_error = $2`, [message.slice(0, 500)]);
            logger.warn(`[giveaway] claim ${claim.id} failed: ${message}`);
            return;
          }
          await set('last_error = $2', [message.slice(0, 500)]);
          throw err;
        }
      }
      if (claim.chain === 'stellar') {
        await set(`status = 'PAID', last_error = NULL`);
        return;
      }
      await enqueue(pool, claim.giveawayId, claim.id, 'burn');
      return;
    }

    if (!deps.cctp) throw new Error('Cross-chain payouts are not configured.');
    const destChain = claim.chain as 'base' | 'solana';

    if (operation === 'burn') {
      if (claim.burnTx) {
        await enqueue(pool, claim.giveawayId, claim.id, 'wait');
        return;
      }
      await set(`status = 'BURNING'`);
      try {
        const result = await burnOnce(
          deps.cctp,
          {
            pending: claim.pendingTx ? { hash: claim.pendingTx, expiresAt: Number(claim.pendingExpires), savedAt: Number(claim.pendingAt) } : null,
            save: async (next, previous) =>
              !!(
                await pool.query(
                  `UPDATE giveaway_claims SET pending_tx = $2, pending_expires = $3, pending_at = $4, updated_at = NOW()
                    WHERE id = $1 AND pending_tx IS NOT DISTINCT FROM $5`,
                  [claim.id, next.hash, next.expiresAt, Math.floor(Date.now() / 1000), previous]
                )
              ).rowCount,
          },
          { amountStroops: BigInt(claim.share), chain: destChain, recipientAddress: claim.address }
        );
        await set(`status = 'FORWARDING', burn_tx = $2, cctp_fee_micro = COALESCE($3, cctp_fee_micro), last_error = NULL`, [
          result.burnTx,
          result.quote?.forwardFeeMicro.med.toString() ?? null,
        ]);
        await enqueue(pool, claim.giveawayId, claim.id, 'wait');
      } catch (err) {
        await set('last_error = $2', [(err as Error).message.slice(0, 500)]);
        // Retrying is safe (burnOnce checks first), except when the chain can no longer answer.
        if (!(err instanceof BurnUnknownError) && !lastAttempt) throw err;
        logger.error(`[giveaway] cross-chain burn needs a look for claim ${claim.id}: ${(err as Error).message}`);
      }
      return;
    }

    if (operation === 'wait') {
      if (!claim.burnTx) return;
      try {
        const { forwardTxHash } = await deps.cctp.waitForForward(claim.burnTx, { timeoutMs: 15_000, pollMs: 3_000 });
        await set(`status = 'PAID', forward_tx = $2, last_error = NULL`, [forwardTxHash]);
      } catch (err) {
        await set('last_error = $2', [(err as Error).message.slice(0, 500)]);
        if (!lastAttempt) throw err;
        logger.error(`[giveaway] gave up waiting for the cross-chain mint of claim ${claim.id}`);
      }
      return;
    }
    throw new Error(`Unknown giveaway operation ${operation}`);
  };
}
