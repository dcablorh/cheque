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
 * the contract takes the fee in the same wallet-signed transaction as the deposit.
 */
const treasury = Keypair.random().publicKey();
const funder = Keypair.random().publicKey();
const userId = crypto.randomUUID();
const calls: { fn: string; arg: any }[] = [];

const CAP = 500_000_000n; // 50 USDC
const fakeChain = {
  getFee: async () => ({ treasury, bps: 130, maxFee: CAP }),
  prepareCreateCheque: async (a: any) => (calls.push({ fn: 'prepareCreate', arg: a }), { xdr: 'CREATE_XDR', networkPassphrase: 'test' }),
  submitSignedTransaction: async () => ({ txHash: crypto.randomBytes(32).toString('hex'), ledger: 2 }),
  getCheque: async (_id: string) => ({ funder, amount: onChainAmount }),
} as any;
let onChainAmount = '0';

function build(chainClient: any) {
  const app = fastify();
  const env = { ...loadEnv(), NEXT_PUBLIC_APP_URL: 'http://localhost:3000' };
  return app.register(sensible).then(() => {
    registerChequeRoutes({
      app,
      pool: getPool(),
      env,
      authService: { verifyAccessToken: () => ({ sub: userId }) } as any,
      chainEnabled: true,
      fundingPublicKey: Keypair.random().publicKey(),
      chainClient,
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
    app = await build(fakeChain);
    noFeeApp = await build({ ...fakeChain, getFee: async () => ({ treasury, bps: 0, maxFee: 0n }) });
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
    expect(on.feeMaxUsdc).toBe(50);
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

  it('takes one signature, and records the fee as paid by that transaction', async () => {
    const c = (await create(app, 100)).json();
    const prepare = (op: string) => app.inject({ method: 'POST', url: `/cheques/${c.id}/tx/prepare`, headers: H, payload: { op } });
    expect((await prepare('fee')).statusCode).toBe(400);
    expect((await prepare('create')).json()).toMatchObject({ xdr: 'CREATE_XDR' });
    onChainAmount = c.usdcAmountStroops;
    const dep = (await app.inject({ method: 'POST', url: `/cheques/${c.id}/tx/submit`, headers: H, payload: { op: 'create', signedXdr: 'S' } })).json();
    expect(dep.state).toBe('ACTIVE');
    const row = (await getPool().query(`SELECT fee_tx_hash, fee_paid_at FROM cheques WHERE id = $1`, [c.id])).rows[0];
    expect(row.fee_tx_hash).toBe(dep.txHash);
    expect(row.fee_paid_at).toBeTruthy();
  });

  it('caps the fee at 50 USDC', async () => {
    const c = (await create(app, 100_000)).json(); // about 6,451 USDC
    expect(c.feeUsdcStroops).toBe(CAP.toString());
    expect(c.feeMinor).toBe(77500); // 50 USDC at 15.5
  });

  it('charges nothing when the contract fee is off, or without a wallet', async () => {
    const c = (await create(noFeeApp, 100)).json();
    expect(c.feeMinor).toBe(0);
    expect(c.feeUsdcStroops).toBeNull();
    expect((await create(app, 100, false)).json().feeMinor).toBe(0);
  });

  it('rounds the minor-unit fee half up at 130 bps', async () => {
    expect((await create(app, 1.5)).json().feeMinor).toBe(2);
    expect((await create(app, 15.5)).json().feeMinor).toBe(20);
  });
});
