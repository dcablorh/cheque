import 'server-only';
import { adminConfig } from './config';

/**
 * Platform fee treasury, read straight from Horizon: its live USDC balance and every USDC payment
 * it has received. Inflows are real on-chain transfers (the cheque contract sends the fee to the
 * treasury inside the create transaction), not a database estimate.
 */
export interface TreasuryInflow {
  txHash: string;
  from: string;
  /** Stroops (7 decimals). */
  amount: bigint;
  at: number; // unix seconds
}

export interface TreasuryView {
  address: string;
  exists: boolean;
  hasTrustline: boolean;
  balance: bigint;
  inflows: TreasuryInflow[];
  total: bigint;
  last7d: bigint;
  truncated: boolean;
  error?: string;
}

function toStroops(v: string): bigint {
  const [w, f = ''] = v.split('.');
  return BigInt(w) * 10_000_000n + BigInt(f.padEnd(7, '0').slice(0, 7));
}

const PAGES = 5;

interface Movement {
  to?: string;
  from?: string;
  asset_code?: string;
  asset_issuer?: string;
  amount?: string;
}

interface PaymentRecord extends Movement {
  type: string;
  transaction_hash: string;
  created_at: string;
  asset_balance_changes?: Movement[];
}

export async function loadTreasury(address: string | null | undefined): Promise<TreasuryView | null> {
  if (!address || !/^G[A-Z2-7]{55}$/.test(address)) return null;
  const cfg = adminConfig();
  const view: TreasuryView = { address, exists: false, hasTrustline: false, balance: 0n, inflows: [], total: 0n, last7d: 0n, truncated: false };
  try {
    const acct = await fetch(`${cfg.horizonUrl}/accounts/${address}`, { cache: 'no-store' });
    if (acct.status === 404) return { ...view, error: 'Treasury account does not exist on this network yet.' };
    if (!acct.ok) return { ...view, error: `Horizon HTTP ${acct.status}` };
    const body = (await acct.json()) as { balances: { asset_code?: string; asset_issuer?: string; balance: string }[] };
    const line = body.balances.find((b) => b.asset_code === 'USDC' && b.asset_issuer === cfg.usdcIssuer);
    view.exists = true;
    view.hasTrustline = !!line;
    view.balance = line ? toStroops(line.balance) : 0n;

    let url: string | null = `${cfg.horizonUrl}/accounts/${address}/payments?order=desc&limit=200`;
    for (let page = 0; url && page < PAGES; page++) {
      const res: Response = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Horizon payments HTTP ${res.status}`);
      const json = (await res.json()) as { _embedded: { records: PaymentRecord[] }; _links: { next?: { href: string } } };
      const recs = json._embedded.records;
      for (const r of recs) {
        // A contract's token transfer shows up as the invoke operation's balance changes, not as a payment.
        const moves = r.type === 'invoke_host_function' ? (r.asset_balance_changes ?? []) : r.type === 'payment' ? [r] : [];
        for (const m of moves) {
          if (m.to !== address || m.from === address || !m.amount) continue;
          if (m.asset_code !== 'USDC' || m.asset_issuer !== cfg.usdcIssuer) continue;
          view.inflows.push({ txHash: r.transaction_hash, from: m.from ?? '', amount: toStroops(m.amount), at: Math.floor(Date.parse(r.created_at) / 1000) });
        }
      }
      url = recs.length === 200 ? (json._links.next?.href ?? null) : null;
      if (url && page === PAGES - 1) view.truncated = true;
    }
    const weekAgo = Date.now() / 1000 - 7 * 86400;
    for (const i of view.inflows) {
      view.total += i.amount;
      if (i.at >= weekAgo) view.last7d += i.amount;
    }
  } catch (e) {
    view.error = (e as Error).message;
  }
  return view;
}
