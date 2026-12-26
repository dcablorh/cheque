/**
 * Ledger event normalisation for payroll reconciliation. Events are identified by
 * (network, tx hash, event index) so replaying a stream produces the same result.
 */

export const PAYROLL_EVENT_TYPES = ['FUND', 'CLAIM', 'REFUND'] as const;
export type PayrollEventType = (typeof PAYROLL_EVENT_TYPES)[number];

export interface NormalisedLedgerEvent {
  network: string;
  txHash: string;
  eventIndex: number;
  ledgerSequence: number;
  type: PayrollEventType;
  commitmentHex: string | null;
  amountStroops: string | null;
}

const HASH_RE = /^[0-9a-f]{64}$/i;

export function normaliseLedgerEvents(input: unknown, network: string): {
  events: NormalisedLedgerEvent[];
  duplicates: number;
  rejected: { index: number; message: string }[];
} {
  const list = Array.isArray(input) ? input : [];
  const seen = new Set<string>();
  const events: NormalisedLedgerEvent[] = [];
  const rejected: { index: number; message: string }[] = [];
  let duplicates = 0;

  if (list.length > 500) rejected.push({ index: 500, message: 'Maximum 500 events per batch.' });

  list.slice(0, 500).forEach((raw, index) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const txHash = typeof item.txHash === 'string' ? item.txHash.trim().toLowerCase() : '';
    const eventIndex = Number(item.eventIndex);
    const ledgerSequence = Number(item.ledgerSequence ?? item.ledger);
    const type = typeof item.type === 'string' ? item.type.toUpperCase() : '';
    const commitmentHex = typeof item.commitmentHex === 'string' ? item.commitmentHex.trim().toLowerCase() : null;
    const amountStroops = item.amountStroops !== undefined && item.amountStroops !== null ? String(item.amountStroops) : null;

    if (!HASH_RE.test(txHash)) return rejected.push({ index, message: 'txHash must be 64 hex characters.' });
    if (!Number.isInteger(eventIndex) || eventIndex < 0) return rejected.push({ index, message: 'eventIndex must be a non-negative integer.' });
    if (!Number.isInteger(ledgerSequence) || ledgerSequence <= 0) return rejected.push({ index, message: 'ledgerSequence must be a positive integer.' });
    if (!(PAYROLL_EVENT_TYPES as readonly string[]).includes(type)) return rejected.push({ index, message: 'type must be FUND, CLAIM or REFUND.' });
    if (commitmentHex !== null && !HASH_RE.test(commitmentHex)) return rejected.push({ index, message: 'commitmentHex must be 64 hex characters.' });
    if (amountStroops !== null && !/^\d{1,19}$/.test(amountStroops)) return rejected.push({ index, message: 'amountStroops must be an integer string.' });

    const id = `${network}:${txHash}:${eventIndex}`;
    if (seen.has(id)) {
      duplicates += 1;
      return;
    }
    seen.add(id);
    events.push({
      network,
      txHash,
      eventIndex,
      ledgerSequence,
      type: type as PayrollEventType,
      commitmentHex,
      amountStroops,
    });
  });

  return { events, duplicates, rejected };
}

/** Deterministic claim tally from an ordered event stream (replay-safe). */
export function tallyClaimEvents(events: NormalisedLedgerEvent[]): {
  claimedCommitments: string[];
  totalClaimedStroops: bigint;
} {
  const seen = new Set<string>();
  let total = 0n;
  for (const event of events) {
    if (event.type !== 'CLAIM' || !event.commitmentHex) continue;
    if (seen.has(event.commitmentHex)) continue;
    seen.add(event.commitmentHex);
    if (event.amountStroops) total += BigInt(event.amountStroops);
  }
  return { claimedCommitments: [...seen], totalClaimedStroops: total };
}
