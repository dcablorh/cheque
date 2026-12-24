import { describe, it, expect } from 'vitest';
import { computeBatchVersionHash, parseRecipientCsv } from '../src/recipients.js';
import { openMetadata, sealMetadata } from '../src/confidential.js';

const KEY = '11'.repeat(32);

describe('recipient CSV import', () => {
  it('parses a headed CSV and preserves row order', () => {
    const csv = [
      'name,externalId,currency,amount,destination',
      'Ama Mensah,emp-001,USD,4200.00,GABC',
      'Kofi Boateng,emp-002,USD,3100.50,GXYZ',
    ].join('\n');
    const result = parseRecipientCsv(csv);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ name: 'Ama Mensah', externalId: 'emp-001', currency: 'USD', destination: 'GABC' });
    expect(result.rows[0].amountStroops).toBe(42_000_000_000n);
    expect(result.rows[1].amountStroops).toBe(31_005_000_000n);
  });

  it('reports mixed valid and invalid rows without dropping the good ones', () => {
    const csv = [
      'name,externalId,currency,amount,destination',
      'Ama,emp-1,USD,100,GABC',
      'Bad Row,emp-2,USD,-5,GABC',
      ',emp-3,USD,10,GABC',
      'Duplicate,emp-1,USD,50,GABC',
      'Kofi,emp-4,EUR,1234.12345678,GXYZ',
    ].join('\n');
    const result = parseRecipientCsv(csv);
    expect(result.rows.map((r) => r.externalId)).toEqual(['emp-1']);
    expect(result.errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
    expect(result.errors[2].message).toMatch(/duplicate/i);
  });

  it('supports quoted names with commas', () => {
    const csv = 'name,externalId,currency,amount,destination\n"Mensah, Ama",e1,USD,10,GABC';
    const result = parseRecipientCsv(csv);
    expect(result.errors).toEqual([]);
    expect(result.rows[0].name).toBe('Mensah, Ama');
  });
});

describe('batch version hash', () => {
  it('changes when any field or row commitment changes', () => {
    const base = {
      orgId: 'org-1',
      batchIdHex: 'ab'.repeat(32),
      version: 1,
      tokenContract: 'C' + 'A'.repeat(55),
      totalStroops: 100n,
      commitments: ['cd'.repeat(32)],
      expiresAt: '2026-12-31T00:00:00.000Z',
    };
    const hash = computeBatchVersionHash(base);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeBatchVersionHash({ ...base })).toBe(hash);
    expect(computeBatchVersionHash({ ...base, version: 2 })).not.toBe(hash);
    expect(computeBatchVersionHash({ ...base, commitments: ['ef'.repeat(32)] })).not.toBe(hash);
  });
});

describe('recipient metadata seal', () => {
  it('round-trips with the data key and rejects another key', () => {
    const sealed = sealMetadata(KEY, { name: 'Ama', destination: 'GABC' });
    expect(sealed).not.toContain('Ama');
    expect(openMetadata(KEY, sealed)).toEqual({ name: 'Ama', destination: 'GABC' });
    expect(() => openMetadata('22'.repeat(32), sealed)).toThrow();
  });
});
