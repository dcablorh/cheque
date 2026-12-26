import { describe, it, expect } from 'vitest';
import {
  auditRowsCsv,
  computeCommitmentHex,
  decryptAuditBundle,
  generateAuditorKeyPair,
  summariseDecrypted,
} from '../src/lib/auditor.js';

describe('client-side auditor workflow', () => {
  it('generates a view key pair', async () => {
    const pair = await generateAuditorKeyPair();
    expect(pair.publicKeyHex).toMatch(/^[0-9a-f]{64}$/);
    expect(pair.privateKeyHex).toMatch(/^[0-9a-f]{64}$/);
  });

  it('recomputes a commitment and exports CSV totals', async () => {
    const commitment = await computeCommitmentHex({
      batchIdHex: '11'.repeat(32),
      employeeRefHashHex: '22'.repeat(32),
      amountStroops: '42000000000',
      blindingHex: '33'.repeat(32),
    });
    expect(commitment).toMatch(/^[0-9a-f]{64}$/);
    const csv = auditRowsCsv('March', [
      {
        rowIndex: 0,
        commitmentHex: commitment,
        claimed: true,
        claimedAt: '2026-03-31T10:00:00.000Z',
        txHash: '44'.repeat(32),
        employeeRef: 'ama@example.com',
        employeeName: 'Ama, Mensah',
        amountStroops: '42000000000',
        verified: true,
      },
    ]);
    expect(csv.split('\n')[1]).toContain('"Ama, Mensah"');
    expect(csv.split('\n')[1]).toContain(',4200,');
    const summary = summariseDecrypted([
      { rowIndex: 0, commitmentHex: commitment, claimed: true, employeeRef: 'a', amountStroops: '100', verified: true },
      { rowIndex: 1, commitmentHex: commitment, claimed: false, employeeRef: 'b', amountStroops: '50', verified: true },
    ]);
    expect(summary.claimedStroops).toBe(100n);
    expect(summary.unclaimedStroops).toBe(50n);
  });

  it('rejects a bundle encrypted to another key', async () => {
    const bundle = {
      manifest: {
        batchIdHex: '11'.repeat(32),
        totalStroops: '100',
        rows: [
          {
            rowIndex: 0,
            commitmentHex: 'ab'.repeat(32),
            claimed: false,
            auditorEnvelope: { v: 1 as const, epk: 'cd'.repeat(32), iv: '00'.repeat(12), ct: '00'.repeat(20) },
          },
        ],
      },
    };
    await expect(decryptAuditBundle('33'.repeat(32), bundle)).resolves.toMatchObject({ verified: false });
  });
});

describe('auditor decrypt round-trip', () => {
  it('decrypts a row, recomputes the commitment and verifies totals', async () => {
    const nodeCrypto = await import('node:crypto');
    const auditor = nodeCrypto.generateKeyPairSync('x25519');
    const auditorPrivRaw = auditor.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
    const ephemeral = nodeCrypto.generateKeyPairSync('x25519');
    const epkRaw = ephemeral.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
    const shared = nodeCrypto.diffieHellman({ privateKey: ephemeral.privateKey, publicKey: auditor.publicKey });
    const key = Buffer.from(nodeCrypto.hkdfSync('sha256', shared, Buffer.alloc(0), Buffer.from('sencheq:payroll:v1:auditor-key'), 32));

    const batchIdHex = '11'.repeat(32);
    const plaintext = {
      batchIdHex,
      employeeRefHashHex: '22'.repeat(32),
      amountStroops: '42000000000',
      blindingHex: '33'.repeat(32),
      employeeRef: 'ama@example.com',
      employeeName: 'Ama',
    };
    const commitmentHex = await computeCommitmentHex(plaintext);
    const iv = nodeCrypto.randomBytes(12);
    const cipher = nodeCrypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('auditor'));
    const ct = Buffer.concat([cipher.update(JSON.stringify(plaintext), 'utf8'), cipher.final(), cipher.getAuthTag()]);

    const result = await decryptAuditBundle(auditorPrivRaw.toString('hex'), {
      manifest: {
        batchIdHex,
        totalStroops: '42000000000',
        rows: [
          {
            rowIndex: 0,
            commitmentHex,
            claimed: true,
            auditorEnvelope: { v: 1, epk: epkRaw.toString('hex'), iv: iv.toString('hex'), ct: ct.toString('hex') },
          },
        ],
      },
    });
    expect(result.verified).toBe(true);
    expect(result.rows[0]).toMatchObject({ employeeRef: 'ama@example.com', amountStroops: '42000000000', verified: true });
    expect(result.totalStroops).toBe(42_000_000_000n);
  });
});
