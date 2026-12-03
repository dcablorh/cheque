/**
 * Upgrades the deployed testnet contract (CHEQUE_CONTRACT_ID) to the locally built WASM, keeping its
 * address and storage. Run `pnpm build:contract` first. Usage: pnpm tsx scripts/upgrade-contract.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { Keypair, Operation, rpc, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { ChequeContractClient, EnvKeypairSigner } from '../packages/chain/src/index.js';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

async function main() {
  const passphrase = process.env.STELLAR_NETWORK_PASSPHRASE || 'Test SDF Network ; September 2015';
  if (passphrase.startsWith('Public Global')) throw new Error('Testnet only.');
  const { CHEQUE_CONTRACT_ID: contractId, CONTRACT_ADMIN_SECRET: secret } = process.env;
  if (!contractId || !secret) throw new Error('CHEQUE_CONTRACT_ID and CONTRACT_ADMIN_SECRET are required.');
  const rpcUrl = process.env.STELLAR_SOROBAN_RPC_URL || 'https://soroban-testnet.stellar.org';
  const server = new rpc.Server(rpcUrl);
  const admin = Keypair.fromSecret(secret);
  const wasm = fs.readFileSync(path.resolve('contract/target/wasm32v1-none/release/cheque_contract.wasm'));
  const hash = crypto.createHash('sha256').update(wasm).digest();

  const upload = new TransactionBuilder(await server.getAccount(admin.publicKey()), { fee: '1000000', networkPassphrase: passphrase })
    .addOperation(Operation.uploadContractWasm({ wasm }))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(upload);
  prepared.sign(admin);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error('WASM upload rejected');
  const done = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`WASM upload ${done.status}`);

  const client = new ChequeContractClient({ rpcUrl, networkPassphrase: passphrase, contractId });
  const result = await client.invokeContract({ functionName: 'upgrade', args: [xdr.ScVal.scvBytes(hash)], signer: new EnvKeypairSigner(secret) });
  const fee = await client.getFee();
  console.log(`Upgraded ${contractId} to ${hash.toString('hex').slice(0, 16)}… (tx ${result.txHash}). Fee still ${fee.bps} bps.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
