/**
 * Real testnet check of giveaways against CHEQUE_CONTRACT_ID: one signature funds the pot and pays the
 * fee, winners are paid on Stellar, one share goes to Base through Circle CCTP (when configured), and
 * closing returns the rest. Usage: pnpm tsx scripts/e2e-giveaway-testnet.ts
 */
import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { computeFeeStroops } from '@cheque/core';
import { loadEnv } from '@cheque/shared';
import { ChequeContractClient, ContractError, EnvKeypairSigner } from '../packages/chain/src/index.js';
import { buildCctpAdapterFromEnv } from '../api/src/cctp-runtime.js';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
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
async function account(): Promise<Keypair> {
  const kp = Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot HTTP ${r.status}`);
  await classic(kp, Operation.changeTrust({ asset: USDC }));
  return kp;
}

async function main() {
  const chain = new ChequeContractClient({
    rpcUrl: process.env.STELLAR_SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org',
    networkPassphrase: Networks.TESTNET,
    contractId: need('CHEQUE_CONTRACT_ID'),
  });
  const authority = new EnvKeypairSigner(need('CLAIM_AUTHORITY_SECRET'));
  const fee = await chain.getFee();

  const funder = await account();
  await classic(funder, Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '4000', destination: funder.publicKey(), destAsset: USDC, destAmount: '12' }));
  const winners = [await account(), await account()];

  const sign = async (xdr: string, functionName: string) => {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as Transaction;
    must(tx.operations.length === 1, `${functionName}: one operation, so the wallet asks once`);
    tx.sign(funder);
    return chain.submitSignedTransaction(tx.toXDR(), { source: funder.publicKey(), functionName });
  };

  const id = crypto.randomBytes(32).toString('hex');
  const share = 25_000_000n; // 2.5 USDC
  const slots = 4;
  const pot = share * BigInt(slots);
  const due = computeFeeStroops(pot, fee.bps, fee.maxFee);

  console.log('1. Fund the pot with one signature');
  const [f0, t0] = [await usdcOf(funder.publicKey()), await usdcOf(fee.treasury)];
  const prep = await chain.prepareCreateGiveaway({ funderPublicKey: funder.publicKey(), giveawayIdHex: id, shareStroops: share, slots, expiresAt: Math.floor(Date.now() / 1000) + 86_400 });
  console.log('   tx', (await sign(prep.xdr, 'create_giveaway')).txHash);
  must((await usdcOf(fee.treasury)) - t0 === due, `treasury received ${Number(due) / 1e7} USDC`);
  must(f0 - (await usdcOf(funder.publicKey())) === pot + due, 'funder paid pot + fee');

  console.log('2. Two winners are paid on Stellar');
  const claimants = [0, 1, 2].map(() => crypto.randomBytes(32).toString('hex'));
  for (let i = 0; i < 2; i++) {
    await chain.claimShare(authority, { giveawayIdHex: id, claimantHex: claimants[i], to: winners[i].publicKey() });
    must((await usdcOf(winners[i].publicKey())) === share, `winner ${i + 1} received 2.5 USDC`);
  }
  must(await chain.hasClaimed(id, claimants[0]), 'the contract remembers who claimed');
  let refused = false;
  try {
    await chain.claimShare(authority, { giveawayIdHex: id, claimantHex: claimants[0], to: winners[1].publicKey() });
  } catch (e) {
    refused = e instanceof ContractError;
  }
  must(refused, 'the same person cannot claim twice');

  console.log('3. One share goes to Base through Circle');
  const settlementSecret = process.env.SETTLEMENT_ACCOUNT_SECRET;
  const cctp = buildCctpAdapterFromEnv(loadEnv());
  let slotsPaid = 2;
  if (settlementSecret && cctp) {
    const settlement = Keypair.fromSecret(settlementSecret).publicKey();
    await chain.claimShare(authority, { giveawayIdHex: id, claimantHex: claimants[2], to: settlement });
    slotsPaid = 3;
    const burn = await cctp.burnToDestination({ amountStroops: share, chain: 'base', recipientAddress: '0x000000000000000000000000000000000000dEaD' });
    console.log('   Stellar burn tx', burn.burnTx);
    const forwarded = await cctp.waitForForward(burn.burnTx, { timeoutMs: 180_000, pollMs: 5_000 });
    must(!!forwarded.forwardTxHash, `minted on Base Sepolia: ${forwarded.forwardTxHash}`);
  } else {
    console.log('   skipped: settlement account or CCTP is not configured');
  }

  console.log('4. Close: the unclaimed remainder comes back');
  const before = await usdcOf(funder.publicKey());
  await sign((await chain.prepareCancelGiveaway(funder.publicKey(), id)).xdr, 'cancel_giveaway');
  must((await usdcOf(funder.publicKey())) - before === share * BigInt(slots - slotsPaid), 'remainder returned to the funder');
  const state = await chain.getGiveaway(id);
  must(state.closed && state.claimed === slotsPaid, `closed with ${slotsPaid} of ${slots} claimed`);
  console.log('\nRESULT: PASS');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
