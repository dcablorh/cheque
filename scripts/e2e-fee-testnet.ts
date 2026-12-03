/**
 * Real end-to-end check of the on-chain platform fee on testnet: a throwaway sender (friendbot XLM,
 * USDC bought on the testnet DEX) signs ONE create transaction, then lock/redeem and cancel run
 * against the deployed contract. Usage: pnpm tsx scripts/e2e-fee-testnet.ts
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { computeFeeStroops } from '@cheque/core';
import { ChequeContractClient, EnvKeypairSigner } from '../packages/chain/src/index.js';

const envLocal = path.resolve(process.cwd(), '.env.local');
dotenv.config(fs.existsSync(envLocal) ? { path: envLocal } : undefined);
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is missing`);
  return v;
};

const ISSUER = process.env.USDC_ISSUER_ADDRESS || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const USDC = new Asset('USDC', ISSUER);
const horizon = new Horizon.Server(process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org');
const must = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log('  ✓', msg);
};

async function classic(kp: Keypair, ...ops: Parameters<TransactionBuilder['addOperation']>[0][]) {
  const b = new TransactionBuilder(await horizon.loadAccount(kp.publicKey()), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET });
  for (const o of ops) b.addOperation(o);
  const tx = b.setTimeout(60).build();
  tx.sign(kp);
  return horizon.submitTransaction(tx);
}

async function usdcOf(pk: string): Promise<bigint> {
  const a = await horizon.loadAccount(pk);
  const line = a.balances.find((b) => 'asset_code' in b && b.asset_code === 'USDC' && b.asset_issuer === ISSUER);
  if (!line) return 0n;
  const [w, f = ''] = line.balance.split('.');
  return BigInt(w) * 10_000_000n + BigInt(f.padEnd(7, '0').slice(0, 7));
}

async function main() {
  const chain = new ChequeContractClient({
    rpcUrl: process.env.STELLAR_SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org',
    networkPassphrase: Networks.TESTNET,
    contractId: need('CHEQUE_CONTRACT_ID'),
  });
  const authority = new EnvKeypairSigner(need('CLAIM_AUTHORITY_SECRET'));
  const fee = await chain.getFee();
  console.log(`Contract fee: ${fee.bps} bps, max ${Number(fee.maxFee) / 1e7} USDC -> ${fee.treasury}`);

  const sender = Keypair.random();
  const recipient = Keypair.random();
  for (const k of [sender, recipient]) {
    const r = await fetch(`https://friendbot.stellar.org?addr=${k.publicKey()}`);
    if (!r.ok) throw new Error(`friendbot HTTP ${r.status}`);
  }
  await classic(recipient, Operation.changeTrust({ asset: USDC }));
  await classic(
    sender,
    Operation.changeTrust({ asset: USDC }),
    Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '2000', destination: sender.publicKey(), destAsset: USDC, destAmount: '5' })
  );

  /** Prepares an unsigned create exactly as the API does, signs it once and submits it. */
  const create = async (amount: bigint) => {
    const chequeIdHex = crypto.randomBytes(32).toString('hex');
    const prep = await chain.prepareCreateCheque({
      funderPublicKey: sender.publicKey(),
      chequeIdHex,
      refundTo: sender.publicKey(),
      amountStroops: amount,
      expiresAt: Math.floor(Date.now() / 1000) + 86_400,
    });
    const tx = TransactionBuilder.fromXDR(prep.xdr, Networks.TESTNET) as Transaction;
    must(tx.operations.length === 1, 'one operation, so the wallet asks once');
    tx.sign(sender);
    const sent = await chain.submitSignedTransaction(tx.toXDR(), { source: sender.publicKey(), functionName: 'create_cheque' });
    return { chequeIdHex, txHash: sent.txHash };
  };

  const amount = 20_000_000n; // 2 USDC
  const due = computeFeeStroops(amount, fee.bps, fee.maxFee);

  console.log('\n1. Create (cheque + fee in one signature)');
  const [s0, t0] = [await usdcOf(sender.publicKey()), await usdcOf(fee.treasury)];
  const a = await create(amount);
  console.log('   tx', a.txHash);
  const [s1, t1] = [await usdcOf(sender.publicKey()), await usdcOf(fee.treasury)];
  must(t1 - t0 === due, `treasury received ${Number(due) / 1e7} USDC`);
  must(s0 - s1 === amount + due, 'sender paid cheque + fee');
  must((await chain.getCheque(a.chequeIdHex)).amount === amount, 'escrow holds the cheque amount only');

  console.log('\n2. Claim (lock, redeem)');
  await chain.lock(authority, { chequeIdHex: a.chequeIdHex, to: recipient.publicKey(), lockSecs: 600 });
  await chain.redeem(authority, a.chequeIdHex);
  must((await usdcOf(recipient.publicKey())) === amount, 'recipient received the full cheque amount');

  console.log('\n3. Cancel (amount comes back, fee stays)');
  const b = await create(amount);
  const [s2, t2] = [await usdcOf(sender.publicKey()), await usdcOf(fee.treasury)];
  const cancel = TransactionBuilder.fromXDR((await chain.prepareCancel(sender.publicKey(), b.chequeIdHex)).xdr, Networks.TESTNET) as Transaction;
  cancel.sign(sender);
  await chain.submitSignedTransaction(cancel.toXDR(), { source: sender.publicKey(), functionName: 'cancel' });
  must((await usdcOf(sender.publicKey())) - s2 === amount, 'cheque amount returned to the sender');
  must((await usdcOf(fee.treasury)) === t2, 'treasury keeps the fee');
  console.log('\nRESULT: PASS');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
