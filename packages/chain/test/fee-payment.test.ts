import { describe, it, expect } from 'vitest';
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { ChequeContractClient, stroopsToAmount } from '../src/client.js';
import { deriveChequeIdHex } from '../src/cheque-id.js';

const issuer = Keypair.random().publicKey();
const usdc = { code: 'USDC', issuer };
const treasury = Keypair.random().publicKey();
const funderKp = Keypair.random();
const funder = funderKp.publicKey();
const chequeId = deriveChequeIdHex('11111111-2222-4333-8444-555555555555');

function client() {
  const c = new ChequeContractClient({ rpcUrl: 'https://rpc.invalid', networkPassphrase: Networks.TESTNET, contractId: 'C' + 'A'.repeat(55) });
  const sent: string[] = [];
  (c.rpcServer as any).getAccount = async (k: string) => new Account(k, '100');
  (c.rpcServer as any).sendTransaction = async (tx: any) => (sent.push(tx.hash().toString('hex')), { status: 'PENDING', hash: tx.hash().toString('hex') });
  (c as any).pollTransaction = async (hash: string) => ({ txHash: hash, ledger: 7 });
  return { c, sent };
}

const expectation = { source: funder, treasury, usdc, amountStroops: 838_710n, chequeIdHex: chequeId };

function signed(opts: { amount?: string; dest?: string; asset?: Asset; memo?: string; ops?: number } = {}) {
  const b = new TransactionBuilder(new Account(funder, '100'), { fee: '10000', networkPassphrase: Networks.TESTNET });
  for (let i = 0; i < (opts.ops ?? 1); i++) {
    b.addOperation(Operation.payment({ destination: opts.dest ?? treasury, asset: opts.asset ?? new Asset('USDC', issuer), amount: opts.amount ?? '0.0838710' }));
  }
  const tx = b.addMemo(Memo.hash(opts.memo ?? chequeId)).setTimeout(300).build();
  tx.sign(funderKp);
  return tx.toXDR();
}

describe('platform fee payment transaction', () => {
  it('formats stroops as a 7-decimal amount', () => {
    expect(stroopsToAmount(13_000_000n)).toBe('1.3000000');
    expect(stroopsToAmount(838_710n)).toBe('0.0838710');
    expect(stroopsToAmount(1n)).toBe('0.0000001');
  });

  it('prepares one USDC payment to the treasury with the cheque id as memo', async () => {
    const { c } = client();
    const prep = await c.prepareFeePayment({ funderPublicKey: funder, treasury, usdc, amountStroops: 838_710n, chequeIdHex: chequeId });
    const tx = TransactionBuilder.fromXDR(prep.xdr, Networks.TESTNET) as any;
    expect(tx.operations).toHaveLength(1);
    expect(tx.source).toBe(funder);
    expect(tx.operations[0]).toMatchObject({ type: 'payment', destination: treasury, amount: '0.0838710' });
    expect(tx.operations[0].asset.getCode()).toBe('USDC');
    expect(tx.operations[0].asset.getIssuer()).toBe(issuer);
    expect(tx.memo.type).toBe('hash');
    expect(Buffer.from(tx.memo.value).toString('hex')).toBe(chequeId);
  });

  it('relays exactly the requested payment', async () => {
    const { c, sent } = client();
    const res = await c.submitSignedFeePayment(signed(), expectation);
    expect(sent).toHaveLength(1);
    expect(res.ledger).toBe(7);
  });

  it('refuses anything else: wrong amount, destination, asset, memo, extra ops', async () => {
    const { c, sent } = client();
    const bad = [
      signed({ amount: '0.0838711' }),
      signed({ amount: '1.0000000' }),
      signed({ dest: Keypair.random().publicKey() }),
      signed({ asset: new Asset('USDC', Keypair.random().publicKey()) }),
      signed({ asset: Asset.native() }),
      signed({ memo: deriveChequeIdHex('99999999-2222-4333-8444-555555555555') }),
      signed({ ops: 2 }),
    ];
    for (const xdr of bad) await expect(c.submitSignedFeePayment(xdr, expectation)).rejects.toThrow(/expected fee payment/);
    expect(sent).toHaveLength(0);
  });

  it('refuses a transaction from a different source account', async () => {
    const { c, sent } = client();
    await expect(c.submitSignedFeePayment(signed(), { ...expectation, source: Keypair.random().publicKey() })).rejects.toThrow(/expected fee payment/);
    expect(sent).toHaveLength(0);
  });
});
