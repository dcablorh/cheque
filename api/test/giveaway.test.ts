import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import fastify, { type FastifyInstance } from 'fastify';
import sensible from '@fastify/sensible';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { getPool, runMigrations, type OutboxItem } from '@cheque/core';
import { ContractError, ContractErrorCode, deriveChequeIdHex } from '@cheque/chain';
import { OtpService, normalizeEmail } from '@cheque/notify';
import { loadEnv } from '@cheque/shared';
import { canonicalEmail, createGiveawayOperationHandler, registerGiveawayRoutes } from '../src/giveaway-service.js';

const TOKEN = 'giveaway-test-admin-token-0123456789abcdef';
const funder = Keypair.random().publicKey();
const treasury = Keypair.random().publicKey();
const settlement = Keypair.random().publicKey();
const wallet = () => Keypair.random().publicKey();
const phone = () => crypto.randomUUID();

/** In-memory stand-in for the contract. */
const onChain = new Map<string, any>();
const paid = new Map<string, string>(); // `${giveaway}:${claimant}` -> recipient
let failClaims: Error | null = null;
const pending: { share: bigint; slots: number; id: string }[] = [];
const chain = {
  getFee: async () => ({ treasury, bps: 130, maxFee: 500_000_000n }),
  prepareCreateGiveaway: async (p: any) => (pending.push({ id: p.giveawayIdHex, share: p.shareStroops, slots: p.slots }), { xdr: 'CREATE', networkPassphrase: 'test' }),
  prepareCancelGiveaway: async () => ({ xdr: 'CANCEL', networkPassphrase: 'test' }),
  submitSignedTransaction: async (xdr: string) => {
    const p = pending.at(-1)!;
    if (xdr === 'CREATE') onChain.set(p.id, { funder, share: p.share, slots: p.slots, closed: false });
    else onChain.get(p.id).closed = true;
    return { txHash: crypto.randomBytes(32).toString('hex'), ledger: 1 };
  },
  getGiveaway: async (id: string) => onChain.get(id),
  hasClaimed: async (id: string, claimant: string) => paid.has(`${id}:${claimant}`),
  claimShare: async (_a: unknown, p: any) => {
    if (failClaims) throw failClaims;
    paid.set(`${p.giveawayIdHex}:${p.claimantHex}`, p.to);
    return { txHash: crypto.randomBytes(32).toString('hex'), ledger: 2, result: undefined };
  },
} as any;

let burns = 0;
const cctp = {
  quoteForwardFee: async () => ({ forwardFeeMicro: { med: 200_000n } }),
  burnToDestination: async () => (burns++, { burnTx: 'burn-' + burns, quote: { forwardFeeMicro: { med: 200_000n } } }),
  waitForForward: async () => ({ forwardTxHash: '0xminted' }),
} as any;

const mail: { to: string; text: string }[] = [];
let app: FastifyInstance;
const adminHeaders = { authorization: `Bearer ${TOKEN}`, 'x-admin-actor': 'env', 'x-admin-actor-label': 'owner' };
const handler = createGiveawayOperationHandler({ pool: getPool(), chain, authority: {} as any, settlementPublicKey: settlement, cctp });

/** Runs the queued payout work for one giveaway, like the outbox worker does. */
async function drain(giveawayId: string, attempts = 0) {
  for (;;) {
    const row = (await getPool().query(`DELETE FROM outbox WHERE id = (SELECT id FROM outbox WHERE topic = 'chain:giveaway' AND aggregate_id = $1 ORDER BY created_at LIMIT 1) RETURNING *`, [giveawayId])).rows[0];
    if (!row) return;
    await handler({ payload: row.payload, aggregateId: giveawayId, attempts, maxAttempts: 3 } as OutboxItem);
  }
}

async function giveaway(winners: number, amount = String(5 * winners)) {
  const created = (await app.inject({ method: 'POST', url: '/admin/giveaways', headers: adminHeaders, payload: { totalAmount: amount, winners, expiryHours: 24, funderAddress: funder, message: 'Happy holidays' } })).json();
  await app.inject({ method: 'POST', url: `/admin/giveaways/${created.id}/tx/prepare`, headers: adminHeaders, payload: { op: 'create' } });
  const funded = (await app.inject({ method: 'POST', url: `/admin/giveaways/${created.id}/tx/submit`, headers: adminHeaders, payload: { op: 'create', signedXdr: 'CREATE' } })).json();
  expect(funded.state).toBe('ACTIVE');
  return funded as { id: string; slug: string; feeUsdc: string; potUsdc: string };
}

async function verify(slug: string, email: string): Promise<string> {
  const sent = await app.inject({ method: 'POST', url: `/giveaway/${slug}/otp/send`, payload: { email } });
  expect(sent.statusCode).toBe(200);
  const otp = mail.at(-1)!.text.match(/\b\d{6}\b/)![0];
  const res = (await app.inject({ method: 'POST', url: `/giveaway/${slug}/otp/verify`, payload: { email, otp } })).json();
  return res.sessionToken;
}

const claim = (slug: string, sessionToken: string, extra: Record<string, unknown> = {}) =>
  app.inject({ method: 'POST', url: `/giveaway/${slug}/claim`, payload: { sessionToken, deviceId: phone(), chain: 'stellar', address: wallet(), ...extra } });
const email = () => `winner-${crypto.randomBytes(6).toString('hex')}@example.com`;

beforeAll(async () => {
  await runMigrations(getPool());
  const env = { ...loadEnv(), ADMIN_API_TOKEN: TOKEN, STELLAR_HORIZON_URL: 'http://127.0.0.1:1', SETTLEMENT_ACCOUNT_PUBLIC: settlement, REDIS_URL: '' };
  // No resend cooldown, so each test can ask for codes freely.
  const otp = new OtpService({ salt: env.OTP_SALT, normalize: normalizeEmail, resendCooldownSeconds: 0 });
  app = fastify();
  await app.register(sensible);
  registerGiveawayRoutes({ app, pool: getPool(), env, chainClient: chain, emailOtpService: otp, emailClient: { sendEmail: async (m: any) => (mail.push(m), {}) } as any, cctpAdapter: cctp });
  await app.ready();
});
afterAll(async () => {
  await app.close();
});

describe('giveaways', () => {
  it('treats email aliases as one person', () => {
    expect(canonicalEmail('Ama.Mensah+gift@GoogleMail.com')).toBe('amamensah@gmail.com');
    expect(canonicalEmail('a.b+x@work.io')).toBe('a.b@work.io');
  });

  it('funds once, charges 1.3% on the pot and takes no recipient details', async () => {
    const g = await giveaway(20);
    expect(g.potUsdc).toBe('100.000000');
    expect(g.feeUsdc).toBe('1.300000');
    const view = (await app.inject({ method: 'GET', url: `/giveaway/${g.slug}` })).json();
    expect(view).toMatchObject({ shareUsdc: '5.000000', remaining: 20, status: 'OPEN', claimsAvailable: true });
    expect(view.chains).toEqual(['stellar', 'base', 'solana']);
    expect(JSON.stringify(view)).not.toContain(funder);
  });

  it('needs the admin token, refuses oversize shares and unfunded links', async () => {
    expect((await app.inject({ method: 'GET', url: '/admin/giveaways' })).statusCode).toBe(401);
    const big = await app.inject({ method: 'POST', url: '/admin/giveaways', headers: adminHeaders, payload: { totalAmount: '100', winners: 2, funderAddress: funder } });
    expect(big.statusCode).toBe(400);
    const draft = (await app.inject({ method: 'POST', url: '/admin/giveaways', headers: adminHeaders, payload: { totalAmount: '2', winners: 2, funderAddress: funder } })).json();
    expect((await app.inject({ method: 'GET', url: `/giveaway/${draft.slug}` })).statusCode).toBe(404);
  });

  it('splits the total evenly and leaves the dust with the admin', async () => {
    const g = await giveaway(3, '10');
    expect(g.potUsdc).toBe('9.999999');
    expect((await app.inject({ method: 'GET', url: `/giveaway/${g.slug}` })).json().shareUsdc).toBe('3.333333');
  });

  it('allows one claim per email, per phone and per wallet, and pays it', async () => {
    const g = await giveaway(5);
    const first = email();
    const device = phone();
    const address = wallet();
    const ok = await claim(g.slug, await verify(g.slug, first), { deviceId: device, address });
    expect(ok.statusCode).toBe(202);

    const alias = first.replace('@', '+again@');
    expect((await claim(g.slug, await verify(g.slug, alias))).json().message).toMatch(/email/i);
    expect((await claim(g.slug, await verify(g.slug, email()), { deviceId: device })).json().message).toMatch(/phone/i);
    expect((await claim(g.slug, await verify(g.slug, email()), { address })).json().message).toMatch(/wallet/i);
    expect((await claim(g.slug, 'not-a-session')).statusCode).toBe(401);

    await drain(g.id);
    const status = (await app.inject({ method: 'GET', url: `/giveaway/${g.slug}/claim/${ok.json().claimId}` })).json();
    expect(status.status).toBe('PAID');
    expect([...paid.entries()].filter(([k]) => k.startsWith(deriveChequeIdHex(g.id))).map(([, to]) => to)).toEqual([address]);
  });

  it('never hands out more shares than there are, even all at once', async () => {
    const g = await giveaway(3);
    const sessions: string[] = [];
    for (let i = 0; i < 8; i++) sessions.push(await verify(g.slug, email()));
    const results = await Promise.all(sessions.map((s) => claim(g.slug, s)));
    expect(results.filter((r) => r.statusCode === 202)).toHaveLength(3);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(5);
    expect((await app.inject({ method: 'GET', url: `/giveaway/${g.slug}` })).json()).toMatchObject({ remaining: 0, status: 'FULL' });
  });

  it('frees the place when the payment never happened', async () => {
    const g = await giveaway(1);
    const who = email();
    const device = phone();
    const first = await claim(g.slug, await verify(g.slug, who), { deviceId: device });
    failClaims = new ContractError(ContractErrorCode.InvalidRecipient);
    await drain(g.id);
    failClaims = null;
    expect((await app.inject({ method: 'GET', url: `/giveaway/${g.slug}/claim/${first.json().claimId}` })).json().status).toBe('FAILED');
    expect((await claim(g.slug, await verify(g.slug, who), { deviceId: device })).statusCode).toBe(202);
  });

  it('sends a Base claim through the settlement account and burns only once', async () => {
    const g = await giveaway(2);
    const res = await claim(g.slug, await verify(g.slug, email()), { chain: 'base', address: '0x000000000000000000000000000000000000dEaD' });
    expect(res.statusCode).toBe(202);
    const before = burns;
    await drain(g.id);
    expect(burns).toBe(before + 1);
    expect([...paid.entries()].find(([k]) => k.startsWith(deriveChequeIdHex(g.id)))![1]).toBe(settlement);
    await handler({ payload: { operation: 'burn', claimId: res.json().claimId }, attempts: 0, maxAttempts: 3 } as unknown as OutboxItem);
    expect(burns).toBe(before + 1);
    expect((await app.inject({ method: 'GET', url: `/giveaway/${g.slug}/claim/${res.json().claimId}` })).json()).toMatchObject({ status: 'PAID', forwardTx: '0xminted' });
    expect(StrKey.isValidEd25519PublicKey(settlement)).toBe(true);
  });

  it('retries a cross-chain send that failed, without paying twice', async () => {
    const g = await giveaway(2);
    const res = await claim(g.slug, await verify(g.slug, email()), { chain: 'base', address: '0x00000000000000000000000000000000000beef1' });
    expect(res.statusCode).toBe(202);
    const good = cctp.burnToDestination;
    cctp.burnToDestination = async () => {
      throw new Error('Circle is unreachable');
    };
    await drain(g.id).catch(() => undefined); // pays the share, then the burn throws and would be retried
    await drain(g.id).catch(() => undefined);
    cctp.burnToDestination = good;
    const before = burns;
    const retried = (await app.inject({ method: 'POST', url: `/admin/giveaways/${g.id}/retry`, headers: adminHeaders })).json();
    expect(retried).toEqual({ retried: 1 });
    await drain(g.id);
    expect(burns).toBe(before + 1);
    expect((await app.inject({ method: 'GET', url: `/giveaway/${g.slug}/claim/${res.json().claimId}` })).json().status).toBe('PAID');
    expect((await app.inject({ method: 'POST', url: `/admin/giveaways/${g.id}/retry`, headers: adminHeaders })).json().retried).toBe(0);
  });

  it('stops claims once the admin closes it', async () => {
    const g = await giveaway(4);
    await app.inject({ method: 'POST', url: `/admin/giveaways/${g.id}/tx/prepare`, headers: adminHeaders, payload: { op: 'cancel' } });
    const closed = (await app.inject({ method: 'POST', url: `/admin/giveaways/${g.id}/tx/submit`, headers: adminHeaders, payload: { op: 'cancel', signedXdr: 'CANCEL' } })).json();
    expect(closed.state).toBe('CLOSED');
    expect((await app.inject({ method: 'POST', url: `/giveaway/${g.slug}/otp/send`, payload: { email: email() } })).statusCode).toBe(409);
  });
});
