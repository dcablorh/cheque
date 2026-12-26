import { Address, Contract, Networks, Transaction, TransactionBuilder, rpc, scValToNative } from '@stellar/stellar-sdk';

export interface ExpectedFunding {
  vaultContract: string;
  tokenContract: string;
  batchIdHex: string;
  totalStroops: string;
  expiresAt: Date;
  commitments: string[];
}

export function validateFundingXdr(encoded: string, expected: ExpectedFunding): string {
  const transaction = TransactionBuilder.fromXDR(encoded, Networks.TESTNET);
  if (!(transaction instanceof Transaction) || transaction.operations.length !== 1) {
    throw new Error('Funding must contain one direct vault operation.');
  }
  const operation = transaction.operations[0] as unknown as {
    type: string;
    func?: { type?: string; invokeContract?: { contractAddress: Parameters<typeof Address.fromScAddress>[0]; functionName: unknown; args: Parameters<typeof scValToNative>[0][] } };
  };
  const call = operation.func?.invokeContract;
  if (operation.type !== 'invokeHostFunction' || operation.func?.type !== 'hostFunctionTypeInvokeContract' ||
      !call || Address.fromScAddress(call.contractAddress).toString() !== expected.vaultContract ||
      String(call.functionName) !== 'create_batch' || call.args.length !== 6) {
    throw new Error('Transaction does not create a batch in the expected vault.');
  }
  const args = call.args.map(scValToNative);
  const asHex = (value: unknown) => Buffer.from(value as Uint8Array).toString('hex');
  const commitments = args[3];
  if (String(args[0]) !== transaction.source || String(args[2]) !== transaction.source ||
      asHex(args[1]) !== expected.batchIdHex.toLowerCase() ||
      !Array.isArray(commitments) || commitments.length !== expected.commitments.length ||
      commitments.some((value, index) => asHex(value) !== expected.commitments[index].toLowerCase()) ||
      String(args[4]) !== expected.totalStroops ||
      String(args[5]) !== String(Math.floor(expected.expiresAt.getTime() / 1000))) {
    throw new Error('Transaction does not match the approved payroll batch.');
  }
  return transaction.source;
}

export async function verifyPayrollFunding(hash: string, expected: ExpectedFunding, rpcUrl: string): Promise<void> {
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });
  const network = await server.getNetwork();
  if (network.passphrase !== Networks.TESTNET) throw new Error('Funding verification requires Stellar testnet.');
  const result = await server.getTransaction(hash);
  if (result.status !== 'SUCCESS') throw new Error('Funding transaction is not confirmed on Stellar testnet.');
  const source = validateFundingXdr(result.envelopeXdr.toXDR('base64'), expected);
  const account = await server.getAccount(source);
  const tokenCall = new Contract(expected.vaultContract).call('token');
  const transaction = new TransactionBuilder(account, { networkPassphrase: Networks.TESTNET, fee: '10000' })
    .addOperation(tokenCall).setTimeout(30).build();
  const simulation = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(simulation) || !simulation.result ||
      String(scValToNative(simulation.result.retval)) !== expected.tokenContract) {
    throw new Error('Vault token does not match the approved payroll asset.');
  }
}
