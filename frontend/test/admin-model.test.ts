import { describe, expect, it } from 'vitest';
import { buildSnapshot, formatUsdc, type ChainEvent } from '../src/lib/admin/model';
import { normalizeEventId } from '../src/lib/admin/decode';

const A = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const B = 'GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const AUTH = 'GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const DAY = 86_400;
const T0 = 1_795_000_000;

let seq = 1n;
function ev(kind: string, chequeId: string, ts: number, extra: Partial<ChainEvent> = {}): ChainEvent {
  const toid = ((5_000_000n + seq++) << 32n) + 4096n + 1n;
  return { id: `${toid - 1n}-1`, toid: toid.toString(), ledger: Number(toid >> 32n), ts, contract: 'C1', kind, chequeId, ...extra };
}

describe('admin event ids', () => {
  it('collapses RPC and stellar.expert ids for the same event', () => {
    const rpc = normalizeEventId('0025846692280569856-0000000001');
    const expert = normalizeEventId('025846692280569857-0001');
    expect(rpc.id).toBe(expert.id);
    expect(rpc.toid).toBe('25846692280569857'); // Horizon operation id
  });
});

describe('buildSnapshot', () => {
  const events: ChainEvent[] = [
    ev('created', 'c1', T0, { funder: A, refundTo: A, amount: '50000000', expiresAt: T0 + 2 * DAY, initiator: A }),
    ev('locked', 'c1', T0 + 60, { to: B, initiator: AUTH }),
    ev('redeemed', 'c1', T0 + 65, { to: B, amount: '50000000', initiator: AUTH }),
    ev('created', 'c2', T0 + DAY, { funder: A, refundTo: A, amount: '20000000', expiresAt: T0 + 3 * DAY, initiator: A }),
    ev('cancelled', 'c2', T0 + DAY + 10, { to: A, amount: '20000000', initiator: A }),
    ev('created', 'c3', T0 + DAY, { funder: B, refundTo: B, amount: '15000000', expiresAt: T0 + DAY + 3600, initiator: B }),
    ev('created', 'c4', T0 + DAY, { funder: B, refundTo: B, amount: '30000000', expiresAt: T0 + 10 * DAY, initiator: B }),
  ];
  const snap = buildSnapshot(events, { now: T0 + 2 * DAY, roles: { [AUTH]: 'Claim authority' } });

  it('derives cheque states, including time-based expiry', () => {
    const by = Object.fromEntries(snap.cheques.map((c) => [c.id, c.status]));
    expect(by).toEqual({ c1: 'REDEEMED', c2: 'CANCELLED', c3: 'EXPIRED', c4: 'ACTIVE' });
  });

  it('computes platform totals from the event log', () => {
    const t = snap.totals;
    expect([t.created, t.redeemed, t.cancelled, t.expired, t.active]).toEqual([4, 1, 1, 1, 1]);
    expect(formatUsdc(t.createdVolume)).toBe('11.50');
    expect(formatUsdc(t.redeemedVolume)).toBe('5.00');
    expect(formatUsdc(t.outstandingVolume)).toBe('4.50');
    expect(t.onChainFeesCollected).toBe(0n);
    expect(t.uniqueSenders).toBe(2);
    expect(t.uniqueRecipients).toBe(1);
  });

  it('aggregates per-wallet activity', () => {
    const a = snap.wallets.find((w) => w.address === A)!;
    const b = snap.wallets.find((w) => w.address === B)!;
    expect([a.sentCount, formatUsdc(a.sentVolume), a.refundedCount]).toEqual([2, '7.00', 1]);
    expect([b.sentCount, b.receivedCount, formatUsdc(b.receivedVolume)]).toEqual([2, 1, '5.00']);
    expect(snap.wallets.find((w) => w.address === AUTH)!.roles).toContain('Claim authority');
  });

  it('builds a gap-free daily series', () => {
    expect(snap.daily.map((d) => [d.created, d.redeemed, d.cancelled])).toEqual([
      [1, 1, 0],
      [3, 0, 1],
      [0, 0, 0],
    ]);
  });

  it('formats stroops', () => {
    expect(formatUsdc(12_345_678_900n)).toBe('1,234.57');
    expect(formatUsdc(1_000n, 7)).toBe('0.0001000');
    expect(formatUsdc(99_999_999n)).toBe('10.00');
  });
});

describe('giveaways in the dashboard', () => {
  it('counts the money still held for giveaways and their fees', () => {
    const base = { contract: 'C', ledger: 1, ts: 1_700_000_000 };
    const ev = (n: number, kind: string, amount: string, fee?: string) => ({ ...base, id: `${n}-0`, toid: String(n), kind, amount, fee, chequeId: 'ab' });
    const t = buildSnapshot([ev(1, 'gv_new', '300', '4'), ev(2, 'gv_claim', '100'), ev(3, 'gv_new', '50', '1'), ev(4, 'gv_close', '200')]).totals;
    expect(t.giveawayHeld).toBe(50n);
    expect(t.onChainFeesCollected).toBe(5n);
    expect(t.created).toBe(0);
  });
});
