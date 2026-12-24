import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  amountToStroops,
  auditRowsToCsv,
  computeCommitmentRoot,
  computeNullifier,
  computeSalaryCommitment,
  createPayrollClaimToken,
  decryptClaimPayload,
  decryptRowWithAuditorKey,
  deriveAuditorPublicKey,
  encryptClaimPayload,
  encryptRowForAuditor,
  generateAuditorKeyPair,
  hashPayrollClaimToken,
  hashEmployeeRef,
  randomHex32,
  stroopsToUsdc,
  summariseBatch,
} from '../src/confidential.js';

const preimage = () => ({
  batchIdHex: randomHex32(),
  employeeRefHashHex: hashEmployeeRef('ama@example.com'),
  amountStroops: amountToStroops('1250.50'),
  blindingHex: randomHex32(),
});

describe('confidential payroll commitments', () => {
  it('derives a stable commitment that changes with any field', () => {
    const base = preimage();
    const commitment = computeSalaryCommitment(base);
    expect(commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(computeSalaryCommitment({ ...base })).toBe(commitment);
    expect(computeSalaryCommitment({ ...base, amountStroops: base.amountStroops + 1n })).not.toBe(commitment);
    expect(computeSalaryCommitment({ ...base, blindingHex: randomHex32() })).not.toBe(commitment);
    expect(computeSalaryCommitment({ ...base, batchIdHex: randomHex32() })).not.toBe(commitment);
  });

  it('matches the hashing rule mirrored by the Soroban contract', () => {
    const base = preimage();
    const amount = Buffer.alloc(16);
    amount.writeBigUInt64BE(base.amountStroops >> 64n, 0);
    amount.writeBigUInt64BE(base.amountStroops & 0xffffffffffffffffn, 8);
    const expected = crypto
      .createHash('sha256')
      .update(Buffer.from('sencheq:payroll:v1:commitment', 'utf8'))
      .update(Buffer.from(base.batchIdHex, 'hex'))
      .update(Buffer.from(base.employeeRefHashHex, 'hex'))
      .update(amount)
      .update(Buffer.from(base.blindingHex, 'hex'))
      .digest('hex');
    expect(computeSalaryCommitment(base)).toBe(expected);
  });

  it('derives a deterministic nullifier and a binary commitment root', () => {
    const commitments = Array.from({ length: 5 }, () => computeSalaryCommitment(preimage()));
    expect(computeNullifier(commitments[0])).toBe(computeNullifier(commitments[0]));
    expect(computeNullifier(commitments[0])).not.toBe(computeNullifier(commitments[1]));
    const root = computeCommitmentRoot(commitments);
    expect(root).toMatch(/^[0-9a-f]{64}$/);
    expect(computeCommitmentRoot([...commitments].reverse())).not.toBe(root);
  });

  it('normalises employee references so case and spaces do not leak variants', () => {
    expect(hashEmployeeRef(' Ama@Example.com ')).toBe(hashEmployeeRef('ama@example.com'));
  });
});

describe('claim links', () => {
  it('round-trips a row only with the matching claim token', () => {
    const token = createPayrollClaimToken();
    const row = { ...preimage(), employeeRef: 'ama@example.com', employeeName: 'Ama' };
    const sealed = encryptClaimPayload(token, row);
    expect(decryptClaimPayload(token, sealed)).toEqual(row);
    expect(sealed).not.toContain('Ama');
    expect(() => decryptClaimPayload(createPayrollClaimToken(), sealed)).toThrow();
    expect(hashPayrollClaimToken(token)).not.toBe(hashPayrollClaimToken(createPayrollClaimToken()));
  });
});

describe('auditor view key', () => {
  it('encrypts rows to the auditor public key and decrypts with the private view key', () => {
    const keys = generateAuditorKeyPair();
    expect(deriveAuditorPublicKey(keys.privateKeyHex)).toBe(keys.publicKeyHex);
    const row = { ...preimage(), employeeRef: 'kofi@example.com', employeeName: 'Kofi' };
    const envelope = encryptRowForAuditor(keys.publicKeyHex, row);
    expect(JSON.stringify(envelope)).not.toContain('kofi');
    expect(decryptRowWithAuditorKey(keys.privateKeyHex, envelope)).toEqual({ ...row, amountStroops: row.amountStroops });
    expect(() => decryptRowWithAuditorKey(generateAuditorKeyPair().privateKeyHex, envelope)).toThrow();
  });
});

describe('auditor outputs', () => {
  it('summarises claimed and unclaimed salaries for solvency checks', () => {
    const summary = summariseBatch([
      { amountStroops: 100_000_000n, claimed: true },
      { amountStroops: 250_000_000n, claimed: false },
    ]);
    expect(summary).toEqual({
      totalStroops: 350_000_000n,
      claimedStroops: 100_000_000n,
      unclaimedStroops: 250_000_000n,
      rowCount: 2,
      claimedCount: 1,
    });
  });

  it('renders a tax-ready CSV with escaped names and USDC amounts', () => {
    const csv = auditRowsToCsv([
      {
        batchLabel: 'March, 2026',
        employeeRef: 'ama@example.com',
        employeeName: 'Ama "A" Mensah',
        amountStroops: '12505000000',
        commitmentHex: 'ab'.repeat(32),
        claimed: true,
        claimedAt: '2026-03-31T10:00:00.000Z',
        txHash: 'cd'.repeat(32),
      },
    ]);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('batch,employee_ref,employee_name,amount_usdc,stroops,commitment,claimed,claimed_at,tx_hash');
    expect(lines[1]).toContain('"March, 2026"');
    expect(lines[1]).toContain('"Ama ""A"" Mensah"');
    expect(lines[1]).toContain(',1250.5,');
    expect(stroopsToUsdc('12505000000')).toBe('1250.5');
  });
});
