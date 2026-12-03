import { describe, expect, it } from 'vitest';
import { analyze, median } from '../src/lib/admin/analytics';
import type { ChequeView, DayPoint } from '../src/lib/admin/model';

const DAY = 86_400;
const now = Date.parse('2026-03-10T12:00:00Z') / 1000;
const cheque = (over: Partial<ChequeView>): ChequeView => ({
  id: 'x', contract: 'C', funder: 'G', refundTo: 'G', amount: 20_000_000n, createdAt: now, expiresAt: now + DAY, status: 'ACTIVE', events: [], ...over,
});
const day = (d: string, over: Partial<DayPoint> = {}): DayPoint => ({ day: d, created: 0, redeemed: 0, cancelled: 0, refunded: 0, volume: 0n, activeWallets: 0, ...over });

describe('admin analytics', () => {
  it('takes the median of odd and even lists', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('limits cheques and series to the window and totals them', () => {
    const cheques = [
      cheque({ status: 'REDEEMED', createdAt: now - 600, closedAt: now }),
      cheque({ status: 'CANCELLED', amount: 70_000_000n }),
      cheque({ status: 'ACTIVE' }),
      cheque({ status: 'REDEEMED', createdAt: now - 30 * DAY, closedAt: now - 30 * DAY }),
    ];
    const daily = [day('2026-02-08', { volume: 20_000_000n }), day('2026-03-10', { created: 3, redeemed: 1, volume: 110_000_000n })];
    const a = analyze(cheques, daily, 1, now);
    expect(a.cheques).toBe(3);
    expect(a.days).toEqual(['2026-03-10']);
    expect(a.cumVolume).toEqual([11]);
    expect(a.cumPaidOut).toEqual([2]);
    expect(a.outcomes).toEqual({ claimed: 1, pending: 1, expired: 0, cancelled: 1, refunded: 0 });
    expect(a.claimRate).toBe(0.5);
    expect(a.medianClaimSecs).toBe(600);
    expect(a.sizes.find((b) => b.label === '1–5')?.count).toBe(2);
    expect(a.claimTimes.find((b) => b.label === '5–15m')?.count).toBe(1);
  });

  it('handles an empty history', () => {
    const a = analyze([], [], 0, now);
    expect(a.claimRate).toBeNull();
    expect(a.medianAmount).toBeNull();
    expect(a.totalVolume).toBe(0);
  });
});
