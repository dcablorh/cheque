import { describe, expect, it } from 'vitest';
import { Account, Address, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { validateFundingXdr } from '../src/payroll-funding.js';

describe('payroll funding verification', () => {
  const source = Keypair.random().publicKey();
  const vault = 'CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI';
  const expected = {
    vaultContract: vault,
    tokenContract: vault,
    batchIdHex: 'ab'.repeat(32),
    totalStroops: '20000000',
    expiresAt: new Date('2030-01-01T00:00:00Z'),
    commitments: ['cd'.repeat(32)],
  };
  const bytes = (hex: string) => xdr.ScVal.scvBytes(Buffer.from(hex, 'hex'));
  const tx = new TransactionBuilder(new Account(source, '1'), { networkPassphrase: Networks.TESTNET, fee: '100' })
    .addOperation(new Contract(vault).call('create_batch',
      new Address(source).toScVal(), bytes(expected.batchIdHex), new Address(source).toScVal(),
      xdr.ScVal.scvVec(expected.commitments.map(bytes)), nativeToScVal(20000000n, { type: 'i128' }),
      nativeToScVal(1893456000n, { type: 'u64' }),
    )).setTimeout(180).build().toXDR();

  it('accepts the approved batch and rejects changed values', () => {
    expect(validateFundingXdr(tx, expected)).toBe(source);
    expect(() => validateFundingXdr(tx, { ...expected, totalStroops: '1' })).toThrow();
    expect(() => validateFundingXdr(tx, { ...expected, commitments: ['ef'.repeat(32)] })).toThrow();
    expect(() => validateFundingXdr(tx, { ...expected, batchIdHex: '00'.repeat(32) })).toThrow();
    expect(() => validateFundingXdr(tx, { ...expected, expiresAt: new Date('2031-01-01') })).toThrow();
  });
});
