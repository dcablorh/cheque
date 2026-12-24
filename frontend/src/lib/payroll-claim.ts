import {
  Address,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';

const RPC_URL = process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const PASSPHRASE = Networks.TESTNET;

export interface PayrollClaimPayload {
  vaultContract: string;
  batchIdHex: string;
  employeeRefHashHex: string;
  amountStroops: string;
  blindingHex: string;
}

function bytes32(hex: string): xdr.ScVal {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('Malformed claim payload.');
  return xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
}

/**
 * Calls claim(batch_id, employee_ref_hash, amount, blinding, to) on the payroll vault and
 * waits for a finalized ledger result. Returns the confirmed transaction hash.
 */
export async function submitPayrollClaim(
  payload: PayrollClaimPayload,
  to: string,
  sign: (xdr: string, networkPassphrase: string) => Promise<string>,
): Promise<string> {
  if (!payload.vaultContract) throw new Error('This batch has no vault contract configured.');
  const server = new rpc.Server(RPC_URL);
  const contract = new Contract(payload.vaultContract);
  const op = contract.call(
    'claim',
    bytes32(payload.batchIdHex),
    bytes32(payload.employeeRefHashHex),
    nativeToScVal(BigInt(payload.amountStroops), { type: 'i128' }),
    bytes32(payload.blindingHex),
    new Address(to).toScVal(),
  );

  const tx = new TransactionBuilder(await server.getAccount(to), { networkPassphrase: PASSPHRASE, fee: '10000' })
    .addOperation(op)
    .setTimeout(180)
    .build();
  const prepared = await server.prepareTransaction(tx);
  if (BigInt(prepared.fee) > BigInt(10_000_000)) throw new Error('Network fee exceeds 1 XLM.');

  const signed = TransactionBuilder.fromXDR(await sign(prepared.toXDR(), PASSPHRASE), PASSPHRASE);
  const sent = await server.sendTransaction(signed);
  if (!['PENDING', 'DUPLICATE'].includes(sent.status)) {
    throw new Error(`Submission failed: ${sent.status}`);
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const result = await server.getTransaction(sent.hash);
    if (result.status === 'SUCCESS') return sent.hash;
    if (result.status === 'FAILED') throw new Error(`Transaction failed: ${sent.hash}`);
  }
  throw new Error(`Confirmation pending. Check this transaction before retrying: ${sent.hash}`);
}
