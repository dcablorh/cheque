/**
 * Soroban ledger indexer for the payroll vault.
 *
 * Pulls contract events from Stellar RPC, decodes the payroll contract's event shapes and
 * feeds them into the idempotent ledger-event ingestion. Replaying the same ledger range
 * cannot double-credit claims because ingestion is keyed by (network, tx hash, event index).
 */
import type { Pool } from 'pg';
import { scValToNative, xdr } from '@stellar/stellar-sdk';
import { normaliseLedgerEvents, withTransaction, type NormalisedLedgerEvent } from '@cheque/core';
import { recordAuditEvent } from './organization-service.js';

export interface RawContractEvent {
  id: string;
  ledger: number;
  contractId?: unknown;
  topic: unknown[];
  value: unknown;
  txHash?: string;
}

export interface DecodedPayrollEvent {
  batchIdHex: string;
  type: 'FUND' | 'CLAIM' | 'REFUND';
  txHash: string;
  eventIndex: number;
  ledgerSequence: number;
  commitmentHex: string | null;
  amountStroops: string | null;
}

function hexBytes(value: unknown): string | null {
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) return Buffer.from(value).toString('hex');
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex');
  if (Array.isArray(value)) return Buffer.from(value as number[]).toString('hex');
  return null;
}

function eventIndexFromId(rawId: string, fallback: number): number {
  const suffix = rawId.split('-')[1];
  const n = suffix ? Number(suffix) : Number.NaN;
  if (Number.isInteger(n) && n >= 0) return n % 1_000_000_000;
  return fallback;
}

/** Decodes one `getEvents` entry emitted by the payroll contract. */
export function decodePayrollContractEvent(raw: RawContractEvent, fallbackIndex = 0): DecodedPayrollEvent | null {
  if (!raw.txHash) return null;
  const toNative = (value: unknown): unknown => {
    if (typeof value === 'string') return scValToNative(xdr.ScVal.fromXDR(value, 'base64'));
    if (value && typeof value === 'object' && typeof (value as { switch?: unknown }).switch === 'function') {
      return scValToNative(value as unknown as xdr.ScVal);
    }
    if (value && typeof value === 'object' && typeof (value as { toXDR?: unknown }).toXDR === 'function') {
      return scValToNative(xdr.ScVal.fromXDR((value as { toXDR(enc: string): string }).toXDR('base64'), 'base64'));
    }
    return value;
  };
  let topics: unknown[];
  let data: unknown;
  try {
    topics = raw.topic.map(toNative);
    data = toNative(raw.value);
  } catch {
    return null;
  }
  const name = String(topics[0] ?? '');
  const batchIdHex = hexBytes(topics[1]);
  if (!batchIdHex || batchIdHex.length !== 64) return null;
  const base = {
    batchIdHex,
    txHash: raw.txHash.toLowerCase(),
    eventIndex: eventIndexFromId(raw.id, fallbackIndex),
    ledgerSequence: raw.ledger,
  };

  if (name === 'batch_new') {
    const total = Array.isArray(data) ? data[0] : null;
    return { ...base, type: 'FUND', commitmentHex: null, amountStroops: total != null ? String(total) : null };
  }
  if (name === 'pay_claim') {
    const commitmentHex = hexBytes(topics[2]);
    const amount = Array.isArray(data) ? data[0] : null;
    return {
      ...base,
      type: 'CLAIM',
      commitmentHex: commitmentHex && commitmentHex.length === 64 ? commitmentHex : null,
      amountStroops: amount != null ? String(amount) : null,
    };
  }
  if (name === 'pay_refund') {
    const remainder = Array.isArray(data) ? data[0] : data;
    return { ...base, type: 'REFUND', commitmentHex: null, amountStroops: remainder != null ? String(remainder) : null };
  }
  return null;
}

export function selectBatchEvents(decoded: DecodedPayrollEvent[], batchIdHex: string): DecodedPayrollEvent[] {
  return decoded.filter((event) => event.batchIdHex === batchIdHex);
}

export interface IngestResult {
  ingested: number;
  duplicates: number;
  rejected: { index: number; message: string }[];
  total: number;
  totalClaimedStroops: string;
}

/** Shared idempotent ingestion used by both the API route and the background indexer. */
export async function ingestLedgerEvents(
  pool: Pool,
  input: { orgId: string; batchId: string; network: string; events: unknown[]; actorUserId?: string | null },
): Promise<IngestResult> {
  const normalised = normaliseLedgerEvents(input.events, input.network);
  let ingested = 0;
  let dbDuplicates = 0;
  await withTransaction(async (client) => {
    for (const event of normalised.events) {
      const inserted = await client.query(
        `INSERT INTO payroll_ledger_events
           (organization_id, batch_id, network, tx_hash, event_index, ledger_sequence, event_type, commitment_hex, amount_stroops)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (network, tx_hash, event_index) DO NOTHING
         RETURNING id`,
        [
          input.orgId,
          input.batchId,
          event.network,
          event.txHash,
          event.eventIndex,
          event.ledgerSequence,
          event.type,
          event.commitmentHex,
          event.amountStroops,
        ],
      );
      if (!inserted.rowCount) {
        dbDuplicates += 1;
        continue;
      }
      ingested += 1;
      if (event.type === 'CLAIM' && event.commitmentHex) {
        const row = await client.query(
          `SELECT id, nullifier_hex, claimed FROM payroll_rows
            WHERE batch_id = $1 AND commitment_hex = $2 FOR UPDATE`,
          [input.batchId, event.commitmentHex],
        );
        const target = row.rows[0];
        if (target && !target.claimed) {
          await client.query(
            `UPDATE payroll_rows
                SET claimed = TRUE, claimed_at = NOW(), claim_tx_hash = $1
              WHERE id = $2`,
            [event.txHash, target.id],
          );
          await client.query(
            `INSERT INTO payroll_claims (row_id, nullifier_hex, tx_hash) VALUES ($1, $2, $3)
             ON CONFLICT (nullifier_hex) DO NOTHING`,
            [target.id, target.nullifier_hex, event.txHash],
          );
        }
      }
    }
  });
  const claimedTotal = await pool.query(
    `SELECT COALESCE(SUM(amount_stroops), 0) AS total FROM payroll_ledger_events
      WHERE batch_id = $1 AND event_type = 'CLAIM'`,
    [input.batchId],
  );
  await recordAuditEvent(pool, {
    orgId: input.orgId,
    actorUserId: input.actorUserId ?? null,
    action: 'ledger.events_ingested',
    entityType: 'batch',
    entityId: input.batchId,
    metadata: { ingested, rejected: normalised.rejected.length },
  });
  return {
    ingested,
    duplicates: normalised.duplicates + dbDuplicates,
    rejected: normalised.rejected,
    total: normalised.events.length,
    totalClaimedStroops: String(claimedTotal.rows[0]?.total ?? '0'),
  };
}

export interface SyncDeps {
  pool: Pool;
  orgId: string;
  batchId: string;
  rpcUrl: string;
  network: string;
  startLedgerOverride?: number;
  actorUserId?: string | null;
}

/**
 * Fetches new contract events for one batch's vault, starting after the saved cursor.
 * Uses the public RPC getEvents page cursor so a partial failure can resume safely.
 */
export async function syncPayrollBatchEvents(deps: SyncDeps): Promise<{
  ingested: number;
  duplicates: number;
  rejected: { index: number; message: string }[];
  total: number;
  totalClaimedStroops: string;
  scanned: number;
  cursorLedger: number;
  skipped?: string;
}> {
  const found = await deps.pool.query(
    `SELECT id, batch_id_hex, organization_id, vault_contract, token_contract, fund_tx_hash
       FROM payroll_batches WHERE id = $1 AND organization_id = $2`,
    [deps.batchId, deps.orgId],
  );
  const batch = found.rows[0];
  if (!batch) throw new Error('Batch not found.');
  const contractId = batch.vault_contract || batch.token_contract;
  if (!contractId) {
    return { ingested: 0, duplicates: 0, rejected: [], total: 0, totalClaimedStroops: '0', scanned: 0, cursorLedger: 0, skipped: 'No contract id on batch.' };
  }

  const cursorRes = await deps.pool.query(
    `SELECT last_ledger FROM payroll_indexer_cursors WHERE batch_id = $1`,
    [batch.id],
  );
  const saved = cursorRes.rows[0] ? Number(cursorRes.rows[0].last_ledger) : 0;

  const { rpc } = await import('@stellar/stellar-sdk');
  const server = new rpc.Server(deps.rpcUrl, { allowHttp: deps.rpcUrl.startsWith('http://') });
  const health = (await server.getHealth()) as unknown as { oldestLedger?: number; latestLedger?: number };
  const oldest = Number(health.oldestLedger ?? 1);
  const latest = Number(health.latestLedger ?? 0);
  let initialStart = Math.max(oldest + 1, latest > 17_280 ? latest - 17_280 : 1);
  if (saved === 0 && !deps.startLedgerOverride && batch.fund_tx_hash) {
    try {
      const fundTx = (await server.getTransaction(batch.fund_tx_hash)) as { ledger?: number };
      if (fundTx.ledger && fundTx.ledger > oldest) {
        initialStart = Math.max(oldest + 1, fundTx.ledger - 2);
      }
    } catch {
      // Fall back to recent window if funding tx is outside RPC retention.
    }
  }
  const start = deps.startLedgerOverride ?? (saved > 0 ? saved + 1 : initialStart);
  if (latest === 0 || start > latest) {
    return { ingested: 0, duplicates: 0, rejected: [], total: 0, totalClaimedStroops: '0', scanned: 0, cursorLedger: saved };
  }

  const decoded: DecodedPayrollEvent[] = [];
  let cursor: string | undefined;
  let scanned = 0;
  let highestLedger = saved;
  for (let page = 0; page < 20; page++) {
    const req = cursor
      ? { filters: [{ type: 'contract' as const, contractIds: [contractId] }], cursor, limit: 1000 }
      : { filters: [{ type: 'contract' as const, contractIds: [contractId] }], startLedger: start, limit: 1000 };
    const res = await server.getEvents(req as Parameters<typeof server.getEvents>[0]);
    const events = res.events ?? [];
    scanned += events.length;
    events.forEach((ev, index) => {
      const decodedEvent = decodePayrollContractEvent(
        {
          id: ev.id,
          ledger: ev.ledger,
          contractId: String(ev.contractId ?? ''),
          topic: ev.topic as unknown[],
          value: ev.value as unknown,
          txHash: (ev as unknown as { txHash?: string }).txHash,
        },
        index,
      );
      if (decodedEvent) {
        decoded.push(decodedEvent);
        if (decodedEvent.ledgerSequence > highestLedger) highestLedger = decodedEvent.ledgerSequence;
      }
    });
    const next = (res as unknown as { cursor?: string }).cursor;
    if (!next || next === cursor) break;
    cursor = next;
    const cursorLedger = Number(BigInt(next.split('-')[0]) >> 32n);
    if (cursorLedger > highestLedger) highestLedger = cursorLedger;
    if (events.length < 1000 && cursorLedger >= latest) break;
  }

  const forBatch = selectBatchEvents(decoded, batch.batch_id_hex);
  const ingest = await ingestLedgerEvents(deps.pool, {
    orgId: deps.orgId,
    batchId: batch.id,
    network: deps.network,
    actorUserId: deps.actorUserId,
    events: forBatch.map((event) => ({
      txHash: event.txHash,
      eventIndex: event.eventIndex,
      ledgerSequence: event.ledgerSequence,
      type: event.type,
      commitmentHex: event.commitmentHex,
      amountStroops: event.amountStroops,
    })),
  });

  const nextCursor = Math.max(saved, Math.min(highestLedger, latest));
  await deps.pool.query(
    `INSERT INTO payroll_indexer_cursors (batch_id, last_ledger, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (batch_id) DO UPDATE SET last_ledger = GREATEST(payroll_indexer_cursors.last_ledger, EXCLUDED.last_ledger), updated_at = NOW()`,
    [batch.id, nextCursor],
  );

  return { ...ingest, scanned, cursorLedger: nextCursor };
}

/** Called from the serverless tick: sync up to `limit` ACTIVE batches that have a vault contract. */
export async function syncActivePayrollBatches(pool: Pool, rpcUrl: string, network: string, limit = 5) {
  const res = await pool.query(
    `SELECT id, organization_id FROM payroll_batches
      WHERE status = 'ACTIVE' AND vault_contract IS NOT NULL
      ORDER BY updated_at ASC LIMIT $1`,
    [limit],
  );
  const results: { batchId: string; ingested: number; error?: string }[] = [];
  for (const row of res.rows) {
    try {
      const synced = await syncPayrollBatchEvents({
        pool,
        orgId: row.organization_id,
        batchId: row.id,
        rpcUrl,
        network,
      });
      results.push({ batchId: row.id, ingested: synced.ingested });
    } catch (e) {
      results.push({ batchId: row.id, ingested: 0, error: (e as Error).message });
    }
  }
  return results;
}

export type { NormalisedLedgerEvent };
