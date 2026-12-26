import { Networks, rpc } from '@stellar/stellar-sdk';
import { decodePayrollContractEvent } from './payroll-indexer.js';

export async function verifyPayrollClaim(
  hash: string,
  expected: { vaultContract: string; batchIdHex: string; commitmentHex: string },
  rpcUrl: string,
): Promise<void> {
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error('Claim verification requires Stellar testnet.');
  const transaction = await server.getTransaction(hash);
  if (transaction.status !== 'SUCCESS') throw new Error('Claim transaction is not confirmed.');
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const result = await server.getEvents(cursor
      ? { filters: [{ type: 'contract', contractIds: [expected.vaultContract] }], cursor, limit: 1000 }
      : { filters: [{ type: 'contract', contractIds: [expected.vaultContract] }], startLedger: transaction.ledger, limit: 1000 });
    for (const event of result.events) {
      if (event.ledger > transaction.ledger) throw new Error('No matching claim event.');
      const decoded = decodePayrollContractEvent({
        id: event.id, ledger: event.ledger, topic: event.topic, value: event.value,
        txHash: (event as unknown as { txHash?: string }).txHash,
      });
      if (decoded?.type === 'CLAIM' && decoded.txHash === hash.toLowerCase() &&
          decoded.batchIdHex === expected.batchIdHex.toLowerCase() &&
          decoded.commitmentHex === expected.commitmentHex.toLowerCase()) return;
    }
    const next = result.cursor;
    if (!next || next === cursor || result.events.length < 1000) break;
    cursor = next;
  }
  throw new Error('No matching claim event.');
}
