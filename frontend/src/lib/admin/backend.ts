import 'server-only';
import { adminConfig } from './config';

/**
 * Off-chain metrics from the Sencheq API's read-only /admin endpoints (api/src/admin-routes.ts).
 * Server-to-server only: ADMIN_API_TOKEN never leaves the server. Returns a reason instead of
 * throwing so the dashboard still renders the on-chain view when the API is unset or asleep.
 */
export type Backend<T> = { ok: true; data: T } | { ok: false; reason: string };

export interface BackendOverview {
  generatedAt: string;
  feeBps: number;
  feeTreasury?: string | null;
  feeUsdc?: { paidStroops: string; paidCheques: number; owedStroops: string; legacyUncollectedMinor: string; legacyUncollectedCheques: number };
  states: { state: string; count: number; stroops: string }[];
  feesBooked: { currency: string; minor: string; cheques: number }[];
  payouts: { chain: string; status: string; count: number; fee_micro: string; net_micro: string }[];
  users: { total: number; last7d: number; senders: number };
  fundingModes: { mode: string; count: number }[];
  daily: { day: string; created: number; settled: number }[];
  corridors: { corridor: string; currency: string; count: number; face_minor: string; fee_minor: string }[];
}

export interface BackendWalletCheque {
  id: string;
  publicCode: string;
  state: string;
  corridor: string;
  currency: string;
  faceMinor: string;
  feeMinor: string;
  stroops: string | null;
  createdAt: string;
  senderEmail: string;
  payeeName: string;
  direction: 'sent' | 'received';
  destChain: string | null;
  payoutStatus: string | null;
  cctpFeeMicro: string | null;
}

async function call<T>(path: string): Promise<Backend<T>> {
  const cfg = adminConfig();
  if (!cfg.backendUrl || !cfg.backendToken) {
    return { ok: false, reason: 'Set ADMIN_API_URL and ADMIN_API_TOKEN to add off-chain (database) metrics.' };
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    const res = await fetch(`${cfg.backendUrl}${path}`, {
      headers: { authorization: `Bearer ${cfg.backendToken}` },
      cache: 'no-store',
      signal: ctl.signal,
    });
    if (!res.ok) return { ok: false, reason: `Sencheq API answered HTTP ${res.status} for ${path}` };
    return { ok: true, data: (await res.json()) as T };
  } catch (e) {
    return { ok: false, reason: `Sencheq API unreachable: ${(e as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}

export const backendOverview = () => call<BackendOverview>('/admin/overview');
export const backendWallet = (address: string) =>
  call<{ address: string; linkedSenderEmails: string[]; cheques: BackendWalletCheque[] }>(`/admin/wallets/${encodeURIComponent(address)}`);
