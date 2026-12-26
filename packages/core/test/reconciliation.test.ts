import { describe, it, expect } from 'vitest';
import { normaliseLedgerEvents, tallyClaimEvents } from '../src/reconciliation.js';

const tx = (n: number) => n.toString(16).padStart(64, '0');
const commitment = 'ab'.repeat(32);

describe('ledger event normalisation', () => {
  it('accepts valid events and rejects malformed ones without failing the batch', () => {
    const result = normaliseLedgerEvents(
      [
        { txHash: tx(1), eventIndex: 0, ledgerSequence: 100, type: 'CLAIM', commitmentHex: commitment, amountStroops: '500' },
        { txHash: 'nope', eventIndex: 0, ledgerSequence: 100, type: 'CLAIM' },
        { txHash: tx(2), eventIndex: -1, ledgerSequence: 100, type: 'CLAIM' },
        { txHash: tx(3), eventIndex: 0, ledgerSequence: 0, type: 'CLAIM' },
        { txHash: tx(4), eventIndex: 0, ledgerSequence: 100, type: 'BURN' },
      ],
      'TESTNET',
    );
    expect(result.events).toHaveLength(1);
    expect(result.rejected).toHaveLength(4);
  });

  it('deduplicates events by network, tx hash and event index', () => {
    const event = { txHash: tx(1), eventIndex: 0, ledgerSequence: 100, type: 'CLAIM', commitmentHex: commitment };
    const result = normaliseLedgerEvents([event, { ...event }, { ...event, eventIndex: 1 }], 'TESTNET');
    expect(result.events).toHaveLength(2);
    expect(result.duplicates).toBe(1);
  });

  it('replays to the same claim tally with no double credit', () => {
    const events = [
      { txHash: tx(1), eventIndex: 0, ledgerSequence: 100, type: 'CLAIM', commitmentHex: commitment, amountStroops: '500' },
      { txHash: tx(1), eventIndex: 1, ledgerSequence: 100, type: 'CLAIM', commitmentHex: commitment, amountStroops: '500' },
      { txHash: tx(2), eventIndex: 0, ledgerSequence: 101, type: 'CLAIM', commitmentHex: 'cd'.repeat(32), amountStroops: '250' },
    ];
    const first = normaliseLedgerEvents(events, 'TESTNET');
    const second = normaliseLedgerEvents(events, 'TESTNET');
    const a = tallyClaimEvents(first.events);
    const b = tallyClaimEvents(second.events);
    expect(a).toEqual(b);
    expect(a.totalClaimedStroops).toBe(750n);
    expect(a.claimedCommitments).toHaveLength(2);
  });
});
