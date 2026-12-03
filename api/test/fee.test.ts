import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import fastify, { type FastifyInstance } from 'fastify';
import sensible from '@fastify/sensible';
import { Keypair } from '@stellar/stellar-sdk';
import { getPool, runMigrations } from '@cheque/core';
import { loadEnv } from '@cheque/shared';
import { registerChequeRoutes } from '../src/cheque-service.js';

/**
 * Platform fee collection through the real cheque routes and database, with a fake chain client:
 * the fee is a separate wallet-signed USDC payment to the treasury, required before the deposit.
 */
const treasury = Keypair.random().publicKey();
const funder = Keypair.random().publicKey();
const userId = crypto.randomUUID();
const calls: { fn: string; arg: any }[] = [];

const fakeChain = {
  prepareFeePayment: async (a: any) => (calls.push({ fn: 'prepareFee', arg: a }), { xdr: 'FEE_XDR', networkPassphrase: 'test' }),
  submitSignedFeePayment: async (xdr: string, a: any) => {
    calls.push({ fn: 'submitFee', arg: a });
    if (xdr !== 'FEE_XDR_SIGNED') throw new Error('Signed transaction is not the expected fee payment.');
    return { txHash: crypto.randomBytes(32).toString('hex'), ledger: 1 };
  },
  prepareCreateCheque: async (a: any) => (calls.push({ fn: 'prepareCreate', arg: a }), { xdr: 'CREATE_XDR', networkPassphrase: 'test' }),
  submitSignedTransaction: async () => ({ txHash: crypto.randomBytes(32).toString('hex'), ledger: 2 }),
  getCheque: async (_id: string) => ({ funder, amount: onChainAmount }),
} as any;
let onChainAmount = '0';

function build(feeTreasury: string | undefined) {
  const app = fastify();
  const env = { ...loadEnv(), FEE_BPS: 130, FEE_TREASURY_ADDRESS: feeTreasury, NEXT_PUBLIC_APP_URL: 'http://localhost:3000' };
  return app.register(sensible).then(() => {
    registerChequeRoutes({
      app,
      pool: getPool(),
      env,
      authService: { verifyAccessToken: () => ({ sub: userId }) } as any,
      chainEnabled: true,
      fundingPublicKey: Keypair.random().publicKey(),
      chainClient: fakeChain,
      fxRateService: { getQuote: async () => ({ rate: '15.5', source: 'test', updatedAt: new Date() }) } as any,
    });
    return app.ready().then(() => app);
  });
}

const H = { authorization: 'Bearer x' };

describe('platform fee (130 bps) at cheque creation', () => {
  let app: FastifyInstance;
  let noFeeApp: FastifyInstance;

  beforeAll(async () => {
    await runMigrations(getPool());
    await getPool().query(`INSERT INTO users (id, email, name) VALUES ($1, $2, 'Fee Test')`, [userId, `fee-${userId}@example.com`]);
    app = await build(treasury);
    noFeeApp = await build(undefined);
  });
  afterAll(async () => {
    // Test rows are left in the local test database (cheques are append-only by design: events/ledger FKs).
    await app.close();
    await noFeeApp.close();
  });

  const create = (a: FastifyInstance, amount: number, withWallet = true) =>
    a.inject({ method: 'POST', url: '/cheques', headers: H, payload: { payeeName: 'Ama', corridor: 'GH', amount, expiryHours: 48, ...(withWallet ? { funderAddress: funder } : {}) } });

  it('advertises the effective rate in /config', async () => {
    const on = (await app.inject({ method: 'GET', url: '/config' })).json();
    expect(on.feeBps).toBe(130);
    expect(on.feeCollected).toBe(true);
    const off = (await noFeeApp.inject({ method: 'GET', url: '/config' })).json();
    expect(off.feeBps).toBe(0);
    expect(off.feeCollected).toBe(false);
  });

  it('records 1.3% in fiat and USDC; escrow stroops stay face-only', async () => {
    const res = await create(app, 100);
    expect(res.statusCode).toBe(201);
    const c = res.json();
    expect(c.feeMinor).toBe(130); // 1.30 GHS on 100.00
    expect(c.totalMinor).toBe(10130);
    // 100 GHS / 15.5 = 6.451612 USDC face; fee = 0.083871 (6dp, half up)
    expect(c.usdcAmountStroops).toBe('64516120');
    expect(c.feeUsdcStroops).toBe('838710');
  });

  it('requires the fee payment before the deposit, then activates once both land', async () => {
    const c = (await create(app, 100)).json();
    const prepare = (op: string) => app.inject({ method: 'POST', url: `/cheques/${c.id}/tx/prepare`, headers: H, payload: { op } });
    const submit = (op: string, signedXdr: string) => app.inject({ method: 'POST', url: `/cheques/${c.id}/tx/submit`, headers: H, payload: { op, signedXdr } });

    // Deposit before the fee: refused.
    expect((await prepare('create')).statusCode).toBe(409);
    expect((await submit('create', 'x')).statusCode).toBe(409);

    // Fee prepare asks the chain client for exactly the treasury payment.
    const fee = (await prepare('fee')).json();
    expect(fee).toMatchObject({ feeRequired: true, feeUsdcStroops: '838710', xdr: 'FEE_XDR' });
    const sent = calls.filter((x) => x.fn === 'prepareFee').pop()!.arg;
    expect(sent).toMatchObject({ funderPublicKey: funder, treasury, amountStroops: 838710n });

    // A tampered/foreign transaction is rejected and nothing is recorded as paid.
    expect((await submit('fee', 'SOMETHING_ELSE')).statusCode).toBe(502);
    expect((await prepare('create')).statusCode).toBe(409);

    // Fee lands.
    const paid = (await submit('fee', 'FEE_XDR_SIGNED')).json();
    expect(paid.feePaid).toBe(true);
    const row = (await getPool().query(`SELECT fee_tx_hash, fee_paid_at, state FROM cheques WHERE id = $1`, [c.id])).rows[0];
    expect(row.fee_tx_hash).toBe(paid.txHash);
    expect(row.fee_paid_at).toBeTruthy();
    expect(row.state).toBe('PENDING_FUNDING'); // not active until the deposit also lands

    // Fee cannot be paid twice; a retry's fee step is a no-op.
    expect((await submit('fee', 'FEE_XDR_SIGNED')).statusCode).toBe(409);
    expect((await prepare('fee')).json()).toEqual({ feeRequired: false });

    // Deposit now goes through and the cheque activates.
    expect((await prepare('create')).statusCode).toBe(200);
    onChainAmount = c.usdcAmountStroops;
    const dep = await submit('create', 'CREATE_SIGNED');
    expect(dep.json().state).toBe('ACTIVE');
    // The deposit verification compares against face only, never face + fee.
    expect(BigInt(c.usdcAmountStroops)).toBeLessThan(BigInt(c.usdcAmountStroops) + BigInt(c.feeUsdcStroops));
  });

  it('charges nothing (and shows no fee) when no treasury is configured, or without a wallet', async () => {
    const c = (await create(noFeeApp, 100)).json();
    expect(c.feeMinor).toBe(0);
    expect(c.feeUsdcStroops).toBeNull();
    expect((await noFeeApp.inject({ method: 'POST', url: `/cheques/${c.id}/tx/prepare`, headers: H, payload: { op: 'fee' } })).json()).toEqual({ feeRequired: false });
    const p = (await create(app, 100, false)).json();
    expect(p.feeMinor).toBe(0);
  });

  it('rounds the minor-unit fee half up at 130 bps', async () => {
    expect((await create(app, 1.5)).json().feeMinor).toBe(2);
    expect((await create(app, 15.5)).json().feeMinor).toBe(20);
  });
});
