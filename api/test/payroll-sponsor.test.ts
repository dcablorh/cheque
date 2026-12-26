import { describe, it, expect } from 'vitest';
import {
  Account,
  Asset,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  xdr,
  Address,
} from '@stellar/stellar-sdk';
import { validateSponsorClaimXdr } from '../src/payroll-sponsor.js';

const employee = Keypair.random();
const recipient = Keypair.random();
const vault = new Asset('USDC', Keypair.random().publicKey()).contractId(Networks.TESTNET);

function buildClaimTx(overrides: { contract?: string; amount?: bigint; fn?: string } = {}) {
  const contract = new Contract(overrides.contract ?? vault);
  const op = contract.call(
    overrides.fn ?? 'claim',
    xdr.ScVal.scvBytes(Buffer.from('11'.repeat(32), 'hex')),
    xdr.ScVal.scvBytes(Buffer.from('22'.repeat(32), 'hex')),
    nativeToScVal(overrides.amount ?? 500n, { type: 'i128' }),
    xdr.ScVal.scvBytes(Buffer.from('33'.repeat(32), 'hex')),
    new Address(recipient.publicKey()).toScVal(),
  );
  return new TransactionBuilder(new Account(employee.publicKey(), '1'), {
    fee: '10000',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(op)
    .setTimeout(60)
    .build();
}

const expected = {
  contractId: vault,
  batchIdHex: '11'.repeat(32),
  employeeRefHashHex: '22'.repeat(32),
  amountStroops: '500',
  blindingHex: '33'.repeat(32),
};

describe('sponsored claim validation', () => {
  it('accepts a matching claim transaction and reports its destination and fee', () => {
    const result = validateSponsorClaimXdr(buildClaimTx().toXDR(), expected);
    expect(result.source).toBe(employee.publicKey());
    expect(result.destination).toBe(recipient.publicKey());
    expect(result.innerFee).toBe(10000n);
  });

  it('rejects an altered amount', () => {
    expect(() => validateSponsorClaimXdr(buildClaimTx({ amount: 501n }).toXDR(), expected)).toThrow(/amount/i);
  });

  it('rejects a different contract or function', () => {
    const otherVault = new Asset('USDC', Keypair.random().publicKey()).contractId(Networks.TESTNET);
    expect(() => validateSponsorClaimXdr(buildClaimTx({ contract: otherVault }).toXDR(), expected)).toThrow(/contract/i);
    expect(() => validateSponsorClaimXdr(buildClaimTx({ fn: 'refund' }).toXDR(), expected)).toThrow(/claim/i);
  });
});
