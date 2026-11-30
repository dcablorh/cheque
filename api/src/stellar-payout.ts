import {
  Horizon,
  Keypair,
  Asset,
  Operation,
  TransactionBuilder,
  Memo,
} from '@stellar/stellar-sdk';
import type { Env } from '@cheque/shared';
import { logger } from '@cheque/shared';

export interface StellarPayoutResult {
  txHash: string;
  ledger: number;
}

export async function sendEscrowUsdc(
  env: Env,
  params: { destination: string; amount: string; memo?: string; memoType?: 'text' | 'id' },
): Promise<StellarPayoutResult> {
  const secret = env.STELLAR_ESCROW_SECRET_KEY || env.FUNDING_ACCOUNT_SECRET;
  if (!secret) throw new Error('STELLAR_ESCROW_SECRET_KEY (or FUNDING_ACCOUNT_SECRET) is not configured');
  const keypair = Keypair.fromSecret(secret);
  const horizon = new Horizon.Server(env.STELLAR_HORIZON_URL);
  const account = await horizon.loadAccount(keypair.publicKey());
  const usdc = new Asset(env.USDC_ASSET_CODE, env.USDC_ISSUER_ADDRESS);
  const fee = await horizon.fetchBaseFee();

  let memo: Memo | undefined;
  if (params.memo) {
    if (params.memoType === 'id' && /^\d+$/.test(params.memo)) {
      memo = Memo.id(params.memo);
    } else {
      memo = Memo.text(params.memo);
    }
  }

  const builder = new TransactionBuilder(account, {
    fee: fee.toString(),
    networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE,
  }).addOperation(
    Operation.payment({
      destination: params.destination,
      asset: usdc,
      amount: params.amount,
    }),
  );
  if (memo) builder.addMemo(memo);
  const tx = builder.setTimeout(120).build();
  tx.sign(keypair);

  try {
    const res = await horizon.submitTransaction(tx);
    return { txHash: res.hash, ledger: res.ledger };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // If already submitted, recover hash
    const txHash = Buffer.from(tx.hash()).toString('hex');
    try {
      const existing = await horizon.transactions().transaction(txHash).call();
      return { txHash: existing.hash, ledger: existing.ledger_attr };
    } catch {
      throw new Error(`Stellar payout failed: ${msg}`);
    }
  }
}
