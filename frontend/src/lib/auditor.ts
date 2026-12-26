/**
 * Client-side auditor decryption. The view key never leaves the browser: rows are decrypted
 * with WebCrypto X25519 + HKDF-SHA256 + AES-256-GCM and commitments are recomputed locally.
 */

const bs = (b: Uint8Array | ArrayBuffer) => b as unknown as BufferSource;
const DOMAIN = 'sencheq:payroll:v1';
const enc = new TextEncoder();

export interface AuditorEnvelope {
  v: 1;
  epk: string;
  iv: string;
  ct: string;
}

export interface DecryptedAuditRow {
  rowIndex: number;
  commitmentHex: string;
  claimed: boolean;
  claimedAt?: string | null;
  txHash?: string | null;
  employeeRef: string;
  employeeName?: string;
  amountStroops: string;
  verified: boolean;
  problem?: string;
}

export interface AuditorKeyPair {
  publicKeyHex: string;
  privateKeyHex: string;
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]*$/i.test(hex) || hex.length % 2 !== 0) throw new Error('Invalid hex value.');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function amountBytes(stroops: string): Uint8Array {
  const value = BigInt(stroops);
  const out = new Uint8Array(16);
  let rest = value;
  for (let i = 15; i >= 0; i--) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

export async function computeCommitmentHex(input: {
  batchIdHex: string;
  employeeRefHashHex: string;
  amountStroops: string;
  blindingHex: string;
}): Promise<string> {
  const payload = concatBytes(
    enc.encode(`${DOMAIN}:commitment`),
    hexToBytes(input.batchIdHex),
    hexToBytes(input.employeeRefHashHex),
    amountBytes(input.amountStroops),
    hexToBytes(input.blindingHex),
  );
  const digest = await crypto.subtle.digest('SHA-256', bs(payload));
  return bytesToHex(new Uint8Array(digest));
}

export async function generateAuditorKeyPair(): Promise<AuditorKeyPair> {
  const pair = (await crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateRaw = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  // X25519 PKCS#8 ends with the 32-byte private key.
  const privateKey = privateRaw.slice(privateRaw.length - 32);
  return { publicKeyHex: bytesToHex(publicRaw), privateKeyHex: bytesToHex(privateKey) };
}

async function decryptEnvelope(privateKeyHex: string, envelope: AuditorEnvelope): Promise<string> {
  const pkcs8 = concatBytes(hexToBytes('302e020100300506032b656e04220420'), hexToBytes(privateKeyHex));
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    bs(pkcs8),
    { name: 'X25519' },
    false,
    ['deriveBits'],
  );
  const epk = await crypto.subtle.importKey('raw', bs(hexToBytes(envelope.epk)), { name: 'X25519' }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: 'X25519', public: epk }, privateKey, 256);
  const hkdfKey = await crypto.subtle.importKey('raw', bs(shared), 'HKDF', false, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(0),
      info: enc.encode(`${DOMAIN}:auditor-key`),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bs(hexToBytes(envelope.iv)), additionalData: bs(enc.encode('auditor')) },
    aesKey,
    bs(hexToBytes(envelope.ct)),
  );
  return new TextDecoder().decode(plaintext);
}

export interface AuditBundle {
  manifest: {
    batchIdHex: string;
    totalStroops: string;
    rows: {
      rowIndex: number;
      commitmentHex: string;
      claimed: boolean;
      claimedAt?: string | null;
      txHash?: string | null;
      auditorEnvelope: AuditorEnvelope;
    }[];
  };
}

/** Decrypts every row locally and marks rows whose preimage no longer matches the commitment. */
export async function decryptAuditBundle(
  privateKeyHex: string,
  bundle: AuditBundle,
): Promise<{ rows: DecryptedAuditRow[]; totalStroops: bigint; verified: boolean }> {
  const rows: DecryptedAuditRow[] = [];
  let total = 0n;
  let verified = true;
  for (const row of bundle.manifest.rows) {
    let plaintext: {
      employeeRef: string;
      employeeName?: string;
      batchIdHex: string;
      employeeRefHashHex: string;
      amountStroops: string;
      blindingHex: string;
    };
    try {
      plaintext = JSON.parse(await decryptEnvelope(privateKeyHex, row.auditorEnvelope));
    } catch {
      verified = false;
      rows.push({
        rowIndex: row.rowIndex,
        commitmentHex: row.commitmentHex,
        claimed: row.claimed,
        claimedAt: row.claimedAt,
        txHash: row.txHash,
        employeeRef: '',
        amountStroops: '0',
        verified: false,
        problem: 'Row could not be decrypted with this view key.',
      });
      continue;
    }
    const recomputed = await computeCommitmentHex(plaintext);
    const matches = recomputed === row.commitmentHex && plaintext.batchIdHex === bundle.manifest.batchIdHex;
    if (!matches) verified = false;
    total += BigInt(plaintext.amountStroops);
    rows.push({
      rowIndex: row.rowIndex,
      commitmentHex: row.commitmentHex,
      claimed: row.claimed,
      claimedAt: row.claimedAt,
      txHash: row.txHash,
      employeeRef: plaintext.employeeRef,
      employeeName: plaintext.employeeName,
      amountStroops: plaintext.amountStroops,
      verified: matches,
      ...(matches ? {} : { problem: 'Commitment mismatch — record may have been tampered with.' }),
    });
  }
  const totalMismatch = total.toString() !== bundle.manifest.totalStroops;
  if (totalMismatch) verified = false;
  return { rows, totalStroops: total, verified };
}

function stroopsToUsdc(stroops: string): string {
  const n = BigInt(stroops);
  const whole = n / 10_000_000n;
  const frac = (n % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

function csvCell(value: string | undefined | null): string {
  const text = value ?? '';
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function auditRowsCsv(batchLabel: string, rows: DecryptedAuditRow[]): string {
  const header = ['batch', 'employee_ref', 'employee_name', 'amount_usdc', 'stroops', 'commitment', 'claimed', 'claimed_at', 'tx_hash', 'verified'];
  const lines = rows.map((row) =>
    [
      csvCell(batchLabel),
      csvCell(row.employeeRef),
      csvCell(row.employeeName),
      csvCell(stroopsToUsdc(row.amountStroops)),
      csvCell(row.amountStroops),
      csvCell(row.commitmentHex),
      row.claimed ? 'yes' : 'no',
      csvCell(row.claimedAt),
      csvCell(row.txHash),
      row.verified ? 'yes' : 'no',
    ].join(','),
  );
  return [header.join(','), ...lines].join('\n');
}

export function summariseDecrypted(rows: DecryptedAuditRow[]): {
  totalStroops: bigint;
  claimedStroops: bigint;
  unclaimedStroops: bigint;
  claimedCount: number;
} {
  let totalStroops = 0n;
  let claimedStroops = 0n;
  let claimedCount = 0;
  for (const row of rows) {
    const value = BigInt(row.amountStroops);
    totalStroops += value;
    if (row.claimed) {
      claimedStroops += value;
      claimedCount += 1;
    }
  }
  return { totalStroops, claimedStroops, unclaimedStroops: totalStroops - claimedStroops, claimedCount };
}
