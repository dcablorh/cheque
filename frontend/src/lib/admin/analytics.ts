/**
 * Pure analytics for the overview charts, derived from the cheques already read off-chain events.
 * `days` limits everything to a trailing window (0 = since the first cheque). Amounts are plain USDC
 * numbers because they only feed charts; money totals elsewhere stay in bigint stroops.
 */
import { dayKey, type ChequeView, type DayPoint } from './model';

const DAY = 86_400;
const usdc = (stroops: bigint) => Number(stroops) / 1e7;

export interface Bucket {
  label: string;
  count: number;
}

export interface Analytics {
  days: string[];
  created: number[];
  claimed: number[];
  activeWallets: number[];
  volume: number[];
  paidOut: number[];
  cumVolume: number[];
  cumPaidOut: number[];
  /** Outcome of the cheques created inside the window. */
  outcomes: { claimed: number; pending: number; expired: number; cancelled: number; refunded: number };
  sizes: Bucket[];
  claimTimes: Bucket[];
  cheques: number;
  totalVolume: number;
  totalPaidOut: number;
  /** Claimed share of cheques that are no longer pending; null until one has finished. */
  claimRate: number | null;
  medianClaimSecs: number | null;
  medianAmount: number | null;
}

const SIZE_BUCKETS: [string, number][] = [['< 1', 1], ['1–5', 5], ['5–10', 10], ['10–25', 25], ['25–100', 100], ['100+', Infinity]];
const TIME_BUCKETS: [string, number][] = [['< 5m', 300], ['5–15m', 900], ['15–60m', 3600], ['1–6h', 21_600], ['6–24h', DAY], ['1d+', Infinity]];

function histogram(values: number[], buckets: [string, number][]): Bucket[] {
  const out = buckets.map(([label]) => ({ label, count: 0 }));
  for (const v of values) out[buckets.findIndex(([, max]) => v < max)].count += 1;
  return out;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function analyze(cheques: ChequeView[], daily: DayPoint[], days: number, now = Math.floor(Date.now() / 1000)): Analytics {
  const points = days ? daily.slice(-days) : daily;
  const keys = points.map((p) => p.day);
  const index = new Map(keys.map((k, i) => [k, i]));
  const since = days ? Date.parse(`${dayKey(now - (days - 1) * DAY)}T00:00:00Z`) / 1000 : 0;
  const inRange = cheques.filter((c) => c.createdAt >= since);

  const paidOut = keys.map(() => 0);
  for (const c of cheques) {
    if (c.status !== 'REDEEMED' || !c.closedAt) continue;
    const i = index.get(dayKey(c.closedAt));
    if (i != null) paidOut[i] += usdc(c.amount);
  }
  const volume = points.map((p) => usdc(p.volume));
  const running = (xs: number[]) => {
    let t = 0;
    return xs.map((x) => (t += x));
  };

  const count = (...s: ChequeView['status'][]) => inRange.filter((c) => s.includes(c.status)).length;
  const outcomes = {
    claimed: count('REDEEMED'),
    pending: count('ACTIVE', 'LOCKED'),
    expired: count('EXPIRED'),
    cancelled: count('CANCELLED'),
    refunded: count('REFUNDED'),
  };
  const finished = inRange.length - outcomes.pending;
  const amounts = inRange.map((c) => usdc(c.amount));
  const claimSecs = inRange.filter((c) => c.status === 'REDEEMED' && c.closedAt).map((c) => c.closedAt! - c.createdAt);

  return {
    days: keys,
    created: points.map((p) => p.created),
    claimed: points.map((p) => p.redeemed),
    activeWallets: points.map((p) => p.activeWallets),
    volume,
    paidOut,
    cumVolume: running(volume),
    cumPaidOut: running(paidOut),
    outcomes,
    sizes: histogram(amounts, SIZE_BUCKETS),
    claimTimes: histogram(claimSecs, TIME_BUCKETS),
    cheques: inRange.length,
    totalVolume: volume.reduce((a, b) => a + b, 0),
    totalPaidOut: paidOut.reduce((a, b) => a + b, 0),
    claimRate: finished ? outcomes.claimed / finished : null,
    medianClaimSecs: median(claimSecs),
    medianAmount: median(amounts),
  };
}
