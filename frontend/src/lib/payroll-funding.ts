import { Address, Contract, Networks, Transaction, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';

export interface PayrollFunding {
  vaultContract: string;
  tokenContract: string;
  batchIdHex: string;
  totalStroops: string;
  expiresAt: string;
  commitments: string[];
}

const rpcUrl = process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ?? 'https://soroban-testnet.stellar.org';

function bytes32(hex: string) {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('Invalid payroll commitment.');
  return xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
}

export async function fundPayroll(
  funding: PayrollFunding,
  source: string,
  sign: (xdr: string, network: string) => Promise<string>,
  onSigned: (hash: string) => void,
): Promise<string> {
  const server = new rpc.Server(rpcUrl);
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error('Connect to Stellar testnet to fund payroll.');
  const account = await server.getAccount(source);
  const vault = new Contract(funding.vaultContract);
  const readToken = new TransactionBuilder(account, { networkPassphrase: Networks.TESTNET, fee: '10000' })
    .addOperation(vault.call('token')).setTimeout(30).build();
  const simulation = await server.simulateTransaction(readToken);
  if (rpc.Api.isSimulationError(simulation) || !simulation.result ||
      String(scValToNative(simulation.result.retval)) !== funding.tokenContract) {
    throw new Error('The vault token does not match this payroll batch.');
  }
  const operation = vault.call('create_batch',
    new Address(source).toScVal(), bytes32(funding.batchIdHex), new Address(source).toScVal(),
    xdr.ScVal.scvVec(funding.commitments.map(bytes32)),
    nativeToScVal(BigInt(funding.totalStroops), { type: 'i128' }),
    nativeToScVal(BigInt(Math.floor(new Date(funding.expiresAt).getTime() / 1000)), { type: 'u64' }),
  );
  const fundingAccount = await server.getAccount(source);
  const unsigned = new TransactionBuilder(fundingAccount, { networkPassphrase: Networks.TESTNET, fee: '10000' })
    .addOperation(operation).setTimeout(180).build();
  const prepared = await server.prepareTransaction(unsigned);
  if (BigInt(prepared.fee) > 10000000n) throw new Error('Network fee exceeds 1 XLM.');
  const signed = TransactionBuilder.fromXDR(await sign(prepared.toXDR(), Networks.TESTNET), Networks.TESTNET);
  if (!(signed instanceof Transaction) || !signed.hash().every((byte, index) => byte === prepared.hash()[index])) {
    throw new Error('Wallet returned a different transaction.');
  }
  const hash = Buffer.from(signed.hash()).toString('hex');
  onSigned(hash);
  const sent = await server.sendTransaction(signed);
  if (sent.status === 'ERROR') {
    onSigned('');
    throw new Error('The network rejected the transaction. Review the wallet and try again.');
  }
  if (!['PENDING', 'DUPLICATE'].includes(sent.status)) throw new Error(`Transaction was not accepted: ${sent.status}. Check ${hash} before retrying.`);
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const result = await server.getTransaction(hash);
    if (result.status === 'SUCCESS') return hash;
    if (result.status === 'FAILED') throw new Error(`Transaction failed: ${hash}`);
  }
  throw new Error(`Confirmation is pending. Check transaction ${hash} before retrying.`);
}
