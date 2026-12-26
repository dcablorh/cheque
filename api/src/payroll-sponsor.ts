/**
 * Bounded fee sponsorship for payroll claims.
 *
 * The employee signs the claim transaction; the sponsor wraps it in a fee bump and pays
 * the network fee. The relayer only accepts a testnet transaction that calls `claim` on
 * the batch's own vault with the exact preimage from that claim link, under a fee cap.
 */
import {
  Address,
  Keypair,
  Networks,
  Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';

export const MAX_SPONSOR_FEE_STROOPS = 10_000_000n; // 1 XLM cap

export interface ExpectedClaim {
  contractId: string;
  batchIdHex: string;
  employeeRefHashHex: string;
  amountStroops: string;
  blindingHex: string;
}

export interface SponsorValidation {
  source: string;
  destination: string;
  innerFee: bigint;
}

function bytesHex(value: unknown): string | null {
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) return Buffer.from(value).toString('hex');
  if (Array.isArray(value)) return Buffer.from(value as number[]).toString('hex');
  return null;
}

export function validateSponsorClaimXdr(
  signedXdr: string,
  expected: ExpectedClaim,
  networkPassphrase: string = Networks.TESTNET,
): SponsorValidation {
  let tx: unknown;
  try {
    tx = TransactionBuilder.fromXDR(signedXdr, networkPassphrase);
  } catch {
    throw new Error('Transaction could not be parsed.');
  }
  if (!(tx instanceof Transaction)) throw new Error('Only a direct claim transaction can be sponsored.');
  const inner = tx as Transaction;
  if (inner.operations.length !== 1) throw new Error('Sponsored transaction must contain exactly one operation.');
  const op = inner.operations[0] as unknown as {
    type: string;
    func?: { type?: string; invokeContract?: { contractAddress: unknown; functionName: unknown; args: unknown[] } };
  };
  if (op.type !== 'invokeHostFunction' || op.func?.type !== 'hostFunctionTypeInvokeContract' || !op.func.invokeContract) {
    throw new Error('Sponsored transaction must invoke the payroll vault.');
  }
  const inv = op.func.invokeContract;
  if (String(inv.functionName) !== 'claim') throw new Error('Only payroll claim operations can be sponsored.');
  const contractId = Address.fromScAddress(inv.contractAddress as Parameters<typeof Address.fromScAddress>[0]).toString();
  if (contractId !== expected.contractId) throw new Error('Claim targets a different contract.');
  const args = inv.args;
  if (!Array.isArray(args) || args.length !== 5) throw new Error('Unexpected claim arguments.');
  const native = args.map((arg) => scValToNative(arg as Parameters<typeof scValToNative>[0]));
  if (bytesHex(native[0]) !== expected.batchIdHex.toLowerCase()) throw new Error('Claim batch does not match this link.');
  if (bytesHex(native[1]) !== expected.employeeRefHashHex.toLowerCase()) throw new Error('Claim recipient reference does not match this link.');
  if (String(native[2]) !== expected.amountStroops) throw new Error('Claim amount does not match this link.');
  if (bytesHex(native[3]) !== expected.blindingHex.toLowerCase()) throw new Error('Claim blinding does not match this link.');
  const destination = String(native[4]);
  if (!/^G[A-Z2-7]{55}$/.test(destination)) throw new Error('Claim destination is not a valid Stellar account.');
  const innerFee = BigInt(inner.fee);
  if (innerFee <= 0n || innerFee > MAX_SPONSOR_FEE_STROOPS) throw new Error('Claim transaction fee exceeds the sponsor limit.');
  return { source: inner.source, destination, innerFee };
}

export async function submitSponsoredTransaction(input: {
  signedXdr: string;
  sponsorSecret: string;
  rpcUrl: string;
  networkPassphrase?: string;
}): Promise<{ txHash: string }> {
  const passphrase = input.networkPassphrase ?? Networks.TESTNET;
  const inner = TransactionBuilder.fromXDR(input.signedXdr, passphrase);
  if (!(inner instanceof Transaction)) throw new Error('Inner transaction is not a direct transaction.');
  const sponsor = Keypair.fromSecret(input.sponsorSecret);
  const maxFee = BigInt(inner.fee) + 100_000n;
  if (maxFee > MAX_SPONSOR_FEE_STROOPS) throw new Error('Claim fee exceeds the sponsor limit.');
  const feeBump = TransactionBuilder.buildFeeBumpTransaction(
    sponsor,
    maxFee.toString(),
    inner,
    passphrase,
  );
  feeBump.sign(sponsor);

  const server = new rpc.Server(input.rpcUrl);
  const sent = await server.sendTransaction(feeBump);
  if (!['PENDING', 'DUPLICATE'].includes(sent.status)) throw new Error(`Sponsored submission failed: ${sent.status}`);
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const result = await server.getTransaction(sent.hash);
    if (result.status === 'SUCCESS') return { txHash: sent.hash };
    if (result.status === 'FAILED') throw new Error(`Sponsored transaction failed: ${sent.hash}`);
  }
  throw new Error(`Sponsored transaction pending. Check this hash before retrying: ${sent.hash}`);
}
