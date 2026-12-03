/**
 * Real end-to-end test of platform fee collection on Stellar testnet.
 *
 * Uses the real cheque routes (Fastify + Postgres) and the real ChequeContractClient against the
 * deployed testnet contract. Everything else is throwaway: fresh sender and treasury keypairs
 * (never written to disk) funded by friendbot, USDC bought from the testnet DEX with XLM.
 *
 *   1. POST /cheques (wallet funded)         -> fee 1.3% recorded, escrow stays face-only
 *   2. /tx/prepare fee -> wallet signs -> /tx/submit    -> USDC payment sender -> treasury
 *   3. /tx/prepare create -> wallet signs -> /tx/submit -> face amount escrowed, cheque ACTIVE
 *   4. assert treasury received exactly the fee, escrow holds face only, sender paid face + fee
 *   5. cancel (wallet signed) -> face returns to the sender; fee stays with the treasury
 *
 * Usage: DATABASE_URL=... pnpm tsx scripts/e2e-fee-testnet.ts
 */
import crypto from 'node:crypto';
import fastify from 'fastify';
import sensible from '@fastify/sensible';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { Asset, Horizon, Keypair, Operation, TransactionBuilder, Networks, BASE_FEE } from '@stellar/stellar-sdk';
import { getPool, runMigrations } from '@cheque/core';
import { loadEnv } from '@cheque/shared';
import { ChequeContractClient } from '../packages/chain/src/index.js';
import { registerChequeRoutes } from '../api/src/cheque-service.js';

const envLocal = path.resolve(process.cwd(), '.env.local');
dotenv.config(fs.existsSync(envLocal) ? { path: envLocal } : undefined);

const HORIZON = process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org';
const RPC = process.env.STELLAR_SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';
const CONTRACT = process.env.CHEQUE_CONTRACT_ID || 'CDEVYL76NJ4HCI5JC57W5WIKKZYL6WTQHQXRGNNOIWEF3OENWD7Z5H3O';
const ISSUER = process.env.USDC_ISSUER_ADDRESS || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const USDC = new Asset('USDC', ISSUER);
const horizon = new Horizon.Server(HORIZON);

const sender = Keypair.random();
const treasury = Keypair.random();
const log = (...a: unknown[]) => console.log(...a);
const must = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  log('  ✓', msg);
};

async function friendbot(pk: string) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${pk}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
}

async function submit(kp: Keypair, ops: any[]) {
  const acc = await horizon.loadAccount(kp.publicKey());
  const b = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET });
  for (const o of ops) b.addOperation(o);
  const tx = b.setTimeout(60).build();
  tx.sign(kp);
  return horizon.submitTransaction(tx);
}

async function usdc(pk: string): Promise<bigint> {
  const a = await horizon.loadAccount(pk);
  const l = a.balances.find((b: any) => b.asset_code === 'USDC' && b.asset_issuer === ISSUER) as any;
  if (!l) return 0n;
  const [w, f = ''] = l.balance.split('.');
  return BigInt(w) * 10_000_000n + BigInt(f.padEnd(7, '0').slice(0, 7));
}

async function main() {
  log('Sender  :', sender.publicKey());
  log('Treasury:', treasury.publicKey());
  await Promise.all([friendbot(sender.publicKey()), friendbot(treasury.publicKey())]);
  await submit(treasury, [Operation.changeTrust({ asset: USDC })]);
  await submit(sender, [
    Operation.changeTrust({ asset: USDC }),
    Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '400', destination: sender.publicKey(), destAsset: USDC, destAmount: '5' }),
  ]);
  const startSender = await usdc(sender.publicKey());
  log('Sender bought USDC on the testnet DEX:', Number(startSender) / 1e7);

  const pool = getPool();
  await runMigrations(pool);
  const userId = crypto.randomUUID();
  await pool.query(`INSERT INTO users (id, email, name) VALUES ($1, $2, 'Fee E2E')`, [userId, `fee-e2e-${userId}@example.com`]);

  const chain = new ChequeContractClient({ rpcUrl: RPC, networkPassphrase: Networks.TESTNET, contractId: CONTRACT });
  const app = fastify();
  await app.register(sensible);
  const env = { ...loadEnv(), FEE_BPS: 130, FEE_TREASURY_ADDRESS: treasury.publicKey(), NEXT_PUBLIC_APP_URL: 'http://localhost:3000', USDC_ISSUER_ADDRESS: ISSUER };
  registerChequeRoutes({
    app, pool, env,
    authService: { verifyAccessToken: () => ({ sub: userId }) } as any,
    chainEnabled: true,
    fundingPublicKey: Keypair.random().publicKey(),
    chainClient: chain,
    fxRateService: { getQuote: async () => ({ rate: '15.5', source: 'e2e', updatedAt: new Date() }) } as any,
  });
  await app.ready();
  const H = { authorization: 'Bearer e2e' };
  const call = async (method: 'POST', url: string, payload: unknown) => {
    const r = await app.inject({ method, url, headers: H, payload: payload as object });
    if (r.statusCode >= 300) throw new Error(`${url} -> ${r.statusCode} ${r.body}`);
    return r.json();
  };
  const walletSign = (xdr: string) => {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    tx.sign(sender);
    return tx.toXDR();
  };

  log('\n1. Create a 31.00 GHS cheque from the wallet');
  const c = await call('POST', '/cheques', { payeeName: 'Fee E2E', corridor: 'GH', amount: 31, expiryHours: 48, funderAddress: sender.publicKey() });
  const face = BigInt(c.usdcAmountStroops);
  const fee = BigInt(c.feeUsdcStroops);
  log('   face', Number(face) / 1e7, 'USDC · fee', Number(fee) / 1e7, 'USDC · fee (GHS minor)', c.feeMinor, 'of', 3100);
  must(c.feeMinor === 40, '1.3% of 31.00 GHS = 0.40 GHS (0.403 rounds half up)');
  must(fee === (face * 130n) / 10_000n, 'USDC fee is exactly 1.3% of the escrowed face');

  log('\n2. Pay the fee (wallet-signed USDC payment to the treasury)');
  const treasuryBefore = await usdc(treasury.publicKey());
  const prep = await call('POST', `/cheques/${c.id}/tx/prepare`, { op: 'fee' });
  must(prep.feeRequired === true, 'server asks for a fee payment');
  const feeRes = await call('POST', `/cheques/${c.id}/tx/submit`, { op: 'fee', signedXdr: walletSign(prep.xdr) });
  log('   FEE TX', feeRes.txHash);

  log('\n3. Deposit the face amount into escrow');
  const prep2 = await call('POST', `/cheques/${c.id}/tx/prepare`, { op: 'create' });
  const dep = await call('POST', `/cheques/${c.id}/tx/submit`, { op: 'create', signedXdr: walletSign(prep2.xdr) });
  log('   DEPOSIT TX', dep.txHash);
  must(dep.state === 'ACTIVE', 'cheque is ACTIVE');

  log('\n4. Check the chain');
  const treasuryAfter = await usdc(treasury.publicKey());
  const senderAfter = await usdc(sender.publicKey());
  const onChain = await chain.getCheque(crypto.createHash('sha256').update(c.id).digest('hex'));
  must(treasuryAfter - treasuryBefore === fee, `treasury received exactly the fee (${Number(fee) / 1e7} USDC)`);
  must(BigInt(onChain.amount) === face, 'escrow holds the face amount only');
  must(startSender - senderAfter === face + fee, 'sender paid face + fee in total');
  const row = (await pool.query(`SELECT fee_tx_hash, state FROM cheques WHERE id = $1`, [c.id])).rows[0];
  must(row.fee_tx_hash === feeRes.txHash && row.state === 'ACTIVE', 'database links the fee tx to the cheque');
  const pays = await horizon.payments().forAccount(treasury.publicKey()).order('desc').limit(5).join('transactions').call();
  const rec: any = pays.records.find((p: any) => p.transaction_hash === feeRes.txHash);
  must(rec && rec.to === treasury.publicKey() && rec.asset_code === 'USDC', 'Horizon shows the fee as a USDC payment into the treasury');

  log('\n5. Cancel: the face comes back, the fee stays');
  const cp = await call('POST', `/cheques/${c.id}/tx/prepare`, { op: 'cancel' });
  const cx = await call('POST', `/cheques/${c.id}/tx/submit`, { op: 'cancel', signedXdr: walletSign(cp.xdr) });
  log('   CANCEL TX', cx.txHash);
  const senderEnd = await usdc(sender.publicKey());
  must(startSender - senderEnd === fee, 'sender is out only the fee after the refund');
  must((await usdc(treasury.publicKey())) === treasuryAfter, 'treasury keeps the fee');

  log('\nRESULT: PASS');
  log(JSON.stringify({ sender: sender.publicKey(), treasury: treasury.publicKey(), cheque: c.id, feeTx: feeRes.txHash, depositTx: dep.txHash, cancelTx: cx.txHash, feeUsdc: Number(fee) / 1e7, faceUsdc: Number(face) / 1e7 }, null, 2));
  await app.close();
  await pool.end();
}

main().catch((e) => {
  console.error('\nFAILED:', e);
  process.exit(1);
});
