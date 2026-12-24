import { describe, it, expect } from 'vitest';
import { Address, Keypair, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { decodePayrollContractEvent, selectBatchEvents } from '../src/payroll-indexer.js';

const batchIdHex = '11'.repeat(32);
const commitmentHex = 'ab'.repeat(32);
const txHash = '22'.repeat(32);

function b64(val: xdr.ScVal): string {
  return val.toXDR('base64');
}

function escrowTopics(): string[] {
  return [b64(xdr.ScVal.scvSymbol('pay_claim')), b64(xdr.ScVal.scvBytes(Buffer.from(batchIdHex, 'hex')))];
}

describe('payroll contract event decoder', () => {
  it('decodes a pay_claim event', () => {
    const event = {
      id: '0000000001-0000000007',
      ledger: 123,
      contractId: 'C' + 'A'.repeat(55),
      txHash,
      topic: [...escrowTopics(), b64(xdr.ScVal.scvBytes(Buffer.from(commitmentHex, 'hex')))],
      value: b64(
        xdr.ScVal.scvVec([
          nativeToScVal(500_000_000n, { type: 'i128' }),
          new Address(Keypair.random().publicKey()).toScVal(),
          xdr.ScVal.scvBytes(Buffer.alloc(32, 2)),
        ]),
      ),
    };
    const decoded = decodePayrollContractEvent(event);
    expect(decoded).toMatchObject({
      batchIdHex,
      type: 'CLAIM',
      txHash,
      eventIndex: 7,
      ledgerSequence: 123,
      commitmentHex,
      amountStroops: '500000000',
    });
  });

  it('decodes a batch_new funding event', () => {
    const event = {
      id: '0000000001-0000000000',
      ledger: 100,
      txHash,
      topic: [
        b64(xdr.ScVal.scvSymbol('batch_new')),
        b64(xdr.ScVal.scvBytes(Buffer.from(batchIdHex, 'hex'))),
      ],
      value: b64(
        xdr.ScVal.scvVec([
          nativeToScVal(1_000_000_000n, { type: 'i128' }),
          nativeToScVal(5, { type: 'u32' }),
          nativeToScVal(9999999999n, { type: 'u64' }),
        ]),
      ),
    };
    const decoded = decodePayrollContractEvent(event);
    expect(decoded).toMatchObject({ type: 'FUND', amountStroops: '1000000000', batchIdHex });
  });

  it('ignores unrelated contract events and malformed values', () => {
    expect(decodePayrollContractEvent({ id: '1-0', ledger: 1, topic: [], value: 'not-xdr', txHash })).toBeNull();
    const unrelated = {
      id: '1-0',
      ledger: 1,
      txHash,
      topic: [b64(xdr.ScVal.scvSymbol('transfer')), b64(xdr.ScVal.scvBytes(Buffer.alloc(32)))],
      value: b64(nativeToScVal(1, { type: 'u32' })),
    };
    expect(decodePayrollContractEvent(unrelated)).toBeNull();
  });

  it('selects only events belonging to the batch', () => {
    const otherBatch = '33'.repeat(32);
    const base = {
      id: '1-0',
      ledger: 1,
      txHash,
      type: 'FUND' as const,
      eventIndex: 0,
      ledgerSequence: 1,
      commitmentHex: null,
      amountStroops: '1',
    };
    const selected = selectBatchEvents(
      [{ ...base, batchIdHex }, { ...base, batchIdHex: otherBatch }],
      batchIdHex,
    );
    expect(selected).toHaveLength(1);
    expect(selected[0].batchIdHex).toBe(batchIdHex);
  });
});
