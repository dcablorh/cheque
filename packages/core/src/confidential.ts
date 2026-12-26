/**
 * Confidential payroll primitives.
 *
 * A payroll batch publishes one commitment per employee:
 *   commitment = sha256("sencheq:payroll:v1:commitment" || batch_id || employee_ref_hash
 *                       || amount_stroops_be16 || blinding)
 *
 * The contract holds the batch total in USDC and only releases a row when the claimant
 * presents the (amount, blinding, employee_ref_hash) preimage of a stored commitment.
 * Each commitment can be redeemed once. Salaries are never stored in plaintext in the
 * database: the claimable row is encrypted under the one-time claim token, and the
 * accountant's copy is encrypted to the auditor's X25519 view key.
 *
 * The commitment uses SHA-256 because it is available natively on Soroban. A Poseidon
 * variant can replace it behind the same interface once a ZK verifier is wired on-chain.
 */
import crypto from 'node:crypto';
import { x25519 } from '@noble/curves/ed25519.js';

export const PAYROLL_DOMAIN = 'sencheq:payroll:v1';

const tag = (name: string) => Buffer.from(`${PAYROLL_DOMAIN}:${name}`, 'utf8');

export const USDC_DECIMALS = 7;
const STROOPS_PER_USDC = 10_000_000n;

export interface PayrollRowInput {
  /** Employer's own identifier for the employee (email, staff id). Kept off-chain. */
  employeeRef: string;
  employeeName?: string;
  amountStroops: bigint;
}

export interface PayrollRowPreimage {
  batchIdHex: string;
  employeeRefHashHex: string;
  amountStroops: bigint;
  blindingHex: string;
}

export interface AuditorRowPlaintext extends PayrollRowPreimage {
  employeeRef: string;
  employeeName?: string;
}

export interface AuditorEnvelope {
  v: 1;
  epk: string;
  iv: string;
  ct: string;
}

const HEX32 = /^[0-9a-f]{64}$/i;

export function isHex32(value: string): boolean {
  return HEX32.test(value);
}

function hexToBuf(value: string, name: string): Buffer {
  if (!isHex32(value)) throw new Error(`${name} must be 32-byte hex.`);
  return Buffer.from(value, 'hex');
}

export function randomHex32(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function sha256Hex(...parts: (Buffer | string)[]): string {
  const hash = crypto.createHash('sha256');
  for (const part of parts) {
    hash.update(typeof part === 'string' ? Buffer.from(part, 'utf8') : part);
  }
  return hash.digest('hex');
}

export function amountToStroops(value: string | number): bigint {
  const text = String(value).trim();
  if (!/^\d{1,12}(\.\d{1,7})?$/.test(text)) throw new Error('Invalid USDC amount.');
  const [whole, fraction = ''] = text.split('.');
  const stroops = BigInt(whole) * STROOPS_PER_USDC + BigInt(fraction.padEnd(USDC_DECIMALS, '0'));
  if (stroops <= 0n) throw new Error('Amount must be positive.');
  return stroops;
}

export function stroopsToUsdc(stroops: bigint | string): string {
  const value = BigInt(stroops);
  if (value < 0n) throw new Error('Amount cannot be negative.');
  const whole = value / STROOPS_PER_USDC;
  const fraction = (value % STROOPS_PER_USDC).toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

/** Employee references are normalised and hashed before they ever leave the API. */
export function hashEmployeeRef(employeeRef: string): string {
  const normalised = employeeRef.trim().toLowerCase();
  if (!normalised) throw new Error('employeeRef is required.');
  return sha256Hex(tag('employee'), normalised);
}

function amountBytes(amountStroops: bigint): Buffer {
  if (amountStroops <= 0n) throw new Error('Amount must be positive.');
  if (amountStroops > (1n << 127n) - 1n) throw new Error('Amount is too large.');
  const out = Buffer.alloc(16);
  out.writeBigUInt64BE(amountStroops >> 64n, 0);
  out.writeBigUInt64BE(amountStroops & 0xffffffffffffffffn, 8);
  return out;
}

export function computeSalaryCommitment(preimage: PayrollRowPreimage): string {
  const batchId = hexToBuf(preimage.batchIdHex, 'batchIdHex');
  const employeeRefHash = hexToBuf(preimage.employeeRefHashHex, 'employeeRefHashHex');
  const blinding = hexToBuf(preimage.blindingHex, 'blindingHex');
  return sha256Hex(tag('commitment'), batchId, employeeRefHash, amountBytes(preimage.amountStroops), blinding);
}

export function computeNullifier(commitmentHex: string): string {
  const commitment = hexToBuf(commitmentHex, 'commitmentHex');
  return sha256Hex(tag('nullifier'), commitment);
}

/** Merkle-style binary root over the batch commitments (odd leaves are promoted). */
export function computeCommitmentRoot(commitmentsHex: string[]): string {
  if (commitmentsHex.length === 0) throw new Error('A batch needs at least one commitment.');
  let level = commitmentsHex.map((c) => hexToBuf(c, 'commitmentHex'));
  while (level.length > 1) {
    const next: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(crypto.createHash('sha256').update(tag('node')).update(left).update(right).digest());
    }
    level = next;
  }
  return level[0].toString('hex');
}

// --- Claim links ---------------------------------------------------------------------------

export function createPayrollClaimToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashPayrollClaimToken(token: string): string {
  return sha256Hex(tag('claim-token'), token);
}

function claimKey(token: string): Buffer {
  return crypto.createHash('sha256').update(tag('claim-key')).update(token).digest();
}

function encryptWithKey(key: Buffer, plaintext: string, aad?: string): AuditorEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tagBytes = cipher.getAuthTag();
  return { v: 1, epk: '', iv: iv.toString('hex'), ct: Buffer.concat([ct, tagBytes]).toString('hex') };
}

function decryptWithKey(key: Buffer, envelope: AuditorEnvelope, aad?: string): string {
  const iv = Buffer.from(envelope.iv, 'hex');
  const raw = Buffer.from(envelope.ct, 'hex');
  if (raw.length < 16) throw new Error('Malformed envelope.');
  const ct = raw.subarray(0, raw.length - 16);
  const authTag = raw.subarray(raw.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

function serialiseRow(row: AuditorRowPlaintext): string {
  return JSON.stringify({ ...row, amountStroops: row.amountStroops.toString() });
}

function parseRow(text: string): AuditorRowPlaintext {
  const raw = JSON.parse(text) as Omit<AuditorRowPlaintext, 'amountStroops'> & { amountStroops: string };
  return { ...raw, amountStroops: BigInt(raw.amountStroops) };
}

/** Encrypts the claimable row so only a holder of the claim token can read it. */
export function encryptClaimPayload(token: string, payload: AuditorRowPlaintext): string {
  return JSON.stringify(encryptWithKey(claimKey(token), serialiseRow(payload), 'claim'));
}

export function decryptClaimPayload(token: string, encrypted: string): AuditorRowPlaintext {
  return parseRow(decryptWithKey(claimKey(token), JSON.parse(encrypted), 'claim'));
}

// --- Auditor view key ----------------------------------------------------------------------

export interface AuditorKeyPair {
  publicKeyHex: string;
  privateKeyHex: string;
}

export function generateAuditorKeyPair(): AuditorKeyPair {
  const { secretKey, publicKey } = x25519.keygen();
  return {
    publicKeyHex: Buffer.from(publicKey).toString('hex'),
    privateKeyHex: Buffer.from(secretKey).toString('hex'),
  };
}

export function deriveAuditorPublicKey(privateKeyHex: string): string {
  const secret = hexToBuf(privateKeyHex, 'auditor private key');
  return Buffer.from(x25519.getPublicKey(secret)).toString('hex');
}

function sharedKey(secretKey: Buffer, publicKey: Buffer): Buffer {
  const shared = x25519.getSharedSecret(secretKey, publicKey);
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(shared), Buffer.alloc(0), tag('auditor-key'), 32));
}

/** Encrypts an employee row to the auditor's read-only view key. */
export function encryptRowForAuditor(auditorPublicKeyHex: string, row: AuditorRowPlaintext): AuditorEnvelope {
  const auditorPub = hexToBuf(auditorPublicKeyHex, 'auditorPublicKeyHex');
  const ephemeral = x25519.keygen();
  const key = sharedKey(Buffer.from(ephemeral.secretKey), auditorPub);
  const envelope = encryptWithKey(key, serialiseRow(row), 'auditor');
  return { ...envelope, epk: Buffer.from(ephemeral.publicKey).toString('hex') };
}

/** Decrypts a row with the auditor's private view key. Never sends the key anywhere. */
export function decryptRowWithAuditorKey(privateKeyHex: string, envelope: AuditorEnvelope): AuditorRowPlaintext {
  const secret = hexToBuf(privateKeyHex, 'auditor private key');
  const epk = hexToBuf(envelope.epk, 'envelope epk');
  const key = sharedKey(secret, epk);
  return parseRow(decryptWithKey(key, envelope, 'auditor'));
}

export interface AuditCsvRow {
  batchLabel: string;
  employeeRef: string;
  employeeName?: string;
  amountStroops: string;
  commitmentHex: string;
  claimed: boolean;
  claimedAt?: string | null;
  txHash?: string | null;
}

function csvCell(value: string | undefined | null): string {
  const text = value ?? '';
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Tax-ready CSV: one line per employee with the decrypted salary and claim status. */
export function auditRowsToCsv(rows: AuditCsvRow[]): string {
  const header = ['batch', 'employee_ref', 'employee_name', 'amount_usdc', 'stroops', 'commitment', 'claimed', 'claimed_at', 'tx_hash'];
  const lines = rows.map((row) =>
    [
      csvCell(row.batchLabel),
      csvCell(row.employeeRef),
      csvCell(row.employeeName),
      csvCell(stroopsToUsdc(row.amountStroops)),
      csvCell(row.amountStroops),
      csvCell(row.commitmentHex),
      row.claimed ? 'yes' : 'no',
      csvCell(row.claimedAt),
      csvCell(row.txHash),
    ].join(','),
  );
  return [header.join(','), ...lines].join('\n');
}

/** Aggregates for the watch-only solvency check. */
// --- Off-chain metadata envelopes -----------------------------------------------------------

/** Encrypts personal recipient metadata with the server's 32-byte data key. */
export function sealMetadata(keyHex: string, payload: unknown): string {
  return JSON.stringify(encryptWithKey(hexToBuf(keyHex, 'metadata key'), JSON.stringify(payload), 'metadata'));
}

export function openMetadata<T>(keyHex: string, sealed: string): T {
  return JSON.parse(decryptWithKey(hexToBuf(keyHex, 'metadata key'), JSON.parse(sealed) as AuditorEnvelope, 'metadata')) as T;
}

export function summariseBatch(rows: { amountStroops: bigint; claimed: boolean }[]): {
  totalStroops: bigint;
  claimedStroops: bigint;
  unclaimedStroops: bigint;
  rowCount: number;
  claimedCount: number;
} {
  let totalStroops = 0n;
  let claimedStroops = 0n;
  let claimedCount = 0;
  for (const row of rows) {
    totalStroops += row.amountStroops;
    if (row.claimed) {
      claimedStroops += row.amountStroops;
      claimedCount += 1;
    }
  }
  return {
    totalStroops,
    claimedStroops,
    unclaimedStroops: totalStroops - claimedStroops,
    rowCount: rows.length,
    claimedCount,
  };
}
