/**
 * Recipient CSV parsing for payroll import. Never silently drops a row: every invalid
 * line is returned with its line number and reason so the composer can fix it.
 */
import crypto from 'node:crypto';
import { amountToStroops } from './confidential.js';

export interface ParsedRecipientRow {
  line: number;
  name: string;
  externalId: string;
  currency: string;
  amountStroops: bigint;
  destination: string;
}

export interface RecipientCsvError {
  line: number;
  message: string;
}

export interface RecipientCsvResult {
  rows: ParsedRecipientRow[];
  errors: RecipientCsvError[];
}

const CURRENCY_RE = /^[A-Z]{3}$/;

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseRecipientCsv(csv: string, maxRows = 500): RecipientCsvResult {
  const lines = csv.replace(/\r\n?/g, '\n').split('\n');
  const rows: ParsedRecipientRow[] = [];
  const errors: RecipientCsvError[] = [];
  const seenIds = new Map<string, number>();

  let start = 0;
  let columns: { name: number; externalId: number; currency: number; amount: number; destination: number } | null = null;

  const first = lines.findIndex((l) => l.trim() !== '');
  if (first >= 0) {
    const header = splitCsvLine(lines[first]).map((h) => h.toLowerCase().replace(/[\s_-]/g, ''));
    const idx = {
      name: header.indexOf('name'),
      externalId: header.indexOf('externalid'),
      currency: header.indexOf('currency'),
      amount: header.indexOf('amount'),
      destination: header.indexOf('destination'),
    };
    if (idx.name >= 0 && idx.externalId >= 0 && idx.amount >= 0 && idx.destination >= 0) {
      columns = { ...idx, currency: idx.currency >= 0 ? idx.currency : -1 };
      start = first + 1;
    }
  }

  if (!columns) {
    // No header: fixed order name, externalId, currency, amount, destination.
    columns = { name: 0, externalId: 1, currency: 2, amount: 3, destination: 4 };
    start = 0;
  }

  const dataLines = lines.slice(start).map((text, i) => ({ text, line: start + i + 1 })).filter((entry) => entry.text.trim() !== '');
  if (dataLines.length > maxRows) {
    errors.push({ line: start + maxRows + 1, message: `Maximum ${maxRows} recipients per import.` });
  }

  for (const { text, line } of dataLines.slice(0, maxRows)) {
    const fields = splitCsvLine(text);
    const get = (index: number) => (index >= 0 ? fields[index]?.trim() ?? '' : '');
    const name = get(columns.name);
    const externalId = get(columns.externalId);
    const currency = (get(columns.currency) || 'USD').toUpperCase();
    const amount = get(columns.amount);
    const destination = get(columns.destination);

    const problems: string[] = [];
    if (name.length < 1 || name.length > 120) problems.push('name is required');
    if (externalId.length < 1 || externalId.length > 120) problems.push('externalId is required');
    if (!CURRENCY_RE.test(currency)) problems.push('currency must be a 3-letter code');
    if (destination.length < 4 || destination.length > 160) problems.push('destination is required');
    let amountStroops = 0n;
    try {
      amountStroops = amountToStroops(amount);
    } catch {
      problems.push('amount must be a positive decimal with up to 7 places');
    }
    if (externalId) {
      const key = externalId.toLowerCase();
      const firstLine = seenIds.get(key);
      if (firstLine !== undefined) problems.push(`duplicate externalId (first seen on line ${firstLine})`);
      else seenIds.set(key, line);
    }
    if (problems.length > 0) {
      errors.push({ line, message: problems.join('; ') });
      continue;
    }
    rows.push({ line, name, externalId, currency, amountStroops, destination });
  }

  return { rows, errors };
}

/** Canonical hash of a payroll batch version for approval binding. */
export function computeBatchVersionHash(input: {
  orgId: string;
  batchIdHex: string;
  version: number;
  tokenContract: string;
  totalStroops: bigint;
  commitments: string[];
  expiresAt: string;
}): string {
  const hash = crypto.createHash('sha256');
  hash.update('sencheq:payroll:v1:batch-version\0');
  hash.update(input.orgId);
  hash.update('\0');
  hash.update(input.batchIdHex);
  hash.update('\0');
  hash.update(String(input.version));
  hash.update('\0');
  hash.update(input.tokenContract);
  hash.update('\0');
  hash.update(String(input.totalStroops));
  hash.update('\0');
  hash.update(input.expiresAt);
  hash.update('\0');
  for (const commitment of input.commitments) {
    hash.update(commitment);
    hash.update('\0');
  }
  return hash.digest('hex');
}
