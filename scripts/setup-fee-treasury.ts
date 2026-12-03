/**
 * Creates a testnet account to receive the platform fee: funds it with friendbot, adds the USDC
 * trustline and saves FEE_TREASURY_ADDRESS / FEE_TREASURY_SECRET to .env.local. Testnet only.
 * Usage: pnpm tsx scripts/setup-fee-treasury.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';

const envPath = path.resolve(process.cwd(), '.env.local');
dotenv.config({ path: envPath });

async function main() {
  if (process.env.STELLAR_NETWORK === 'PUBLIC') throw new Error('Testnet only.');
  if (process.env.FEE_TREASURY_ADDRESS) {
    console.log(`FEE_TREASURY_ADDRESS is already set: ${process.env.FEE_TREASURY_ADDRESS}`);
    return;
  }
  const horizon = new Horizon.Server(process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org');
  const usdc = new Asset('USDC', process.env.USDC_ISSUER_ADDRESS || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
  const kp = Keypair.random();

  // Save the key first, so a network failure later can never orphan the account.
  const lines = `\n# Platform fee treasury (testnet)\nFEE_TREASURY_ADDRESS=${kp.publicKey()}\nFEE_TREASURY_SECRET=${kp.secret()}\n`;
  fs.appendFileSync(envPath, lines);

  const funded = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!funded.ok) throw new Error(`friendbot HTTP ${funded.status}`);
  const account = await horizon.loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: usdc }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  await horizon.submitTransaction(tx);
  console.log(`Treasury ready: ${kp.publicKey()} (USDC trustline added; key saved to .env.local)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
