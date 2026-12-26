import { describe, it, expect } from 'vitest';
import {
  decryptClaimPayload,
  decryptRowWithAuditorKey,
  generateAuditorKeyPair,
} from '@cheque/core';
import { buildAuditCsv, buildBatchPlan, validateBatchInput } from '../src/payroll-service.js';

const tokenContract = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';

function sampleInput(rows = [
  { employeeRef: 'ama@example.com', employeeName: 'Ama Mensah', amount: '4200.00' },
  { employeeRef: 'kofi@example.com', amount: '3100.50' },
]) {
  const auditor = generateAuditorKeyPair();
  const input = validateBatchInput({
    label: 'March payroll',
    tokenContract,
    auditorPublicKey: auditor.publicKeyHex,
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    rows,
  });
  return { auditor, input };
}

describe('payroll batch plan', () => {
  it('rejects invalid batches', () => {
    expect(() => validateBatchInput({})).toThrow(/label/i);
    const { input } = sampleInput();
    expect(() => validateBatchInput({ ...input, tokenContract: 'nope', rows: [{ employeeRef: 'a', amount: '1' }] })).toThrow(/token contract/i);
    expect(() =>
      validateBatchInput({
        ...input,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        rows: [{ employeeRef: 'a', amount: '1' }],
      }),
    ).toThrow(/future/i);
    expect(() =>
      validateBatchInput({
        ...input,
        rows: [
          { employeeRef: 'a', amount: '1' },
          { employeeRef: 'A', amount: '2' },
        ],
      }),
    ).toThrow(/duplicate/i);
    expect(() => validateBatchInput({ ...input, rows: [{ employeeRef: 'a', amount: '0' }] })).toThrow();
  });

  it('encrypts each row for the auditor and seals claim links separately', () => {
    const { auditor, input } = sampleInput();
    const plan = buildBatchPlan(input);
    expect(plan.rows).toHaveLength(2);
    expect(plan.totalStroops).toBe(73_005_000_000n);
    expect(plan.commitmentRoot).toMatch(/^[0-9a-f]{64}$/);

    const first = plan.rows[0];
    const fromClaim = decryptClaimPayload(first.claimToken, first.claimEnvelope);
    expect(fromClaim.employeeRef).toBe('ama@example.com');
    expect(fromClaim.amountStroops).toBe(42_000_000_000n);

    const fromAudit = decryptRowWithAuditorKey(auditor.privateKeyHex, first.auditorEnvelope);
    expect(fromAudit.amountStroops).toBe(42_000_000_000n);
    expect(JSON.stringify(first.auditorEnvelope)).not.toContain('ama');
    expect(JSON.stringify(first.auditorEnvelope)).not.toContain('4200');
  });

  it('builds the tax CSV from decrypted rows', () => {
    const csv = buildAuditCsv('March payroll', [
      {
        commitmentHex: 'ab'.repeat(32),
        claimed: true,
        claimedAt: '2026-03-31T10:00:00.000Z',
        txHash: 'cd'.repeat(32),
        employeeRef: 'ama@example.com',
        employeeName: 'Ama Mensah',
        amountStroops: '42000000000',
      },
    ]);
    expect(csv.split('\n')[1]).toContain('ama@example.com');
    expect(csv.split('\n')[1]).toContain('4200');
  });
});
