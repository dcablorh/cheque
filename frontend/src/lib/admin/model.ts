/**
 * Pure aggregation over decoded Soroban contract events. No I/O here: chain.ts fetches and decodes,
 * this file turns the event log into cheques, platform totals, per-wallet stats and a daily series.
 * Amounts stay in stroops (USDC has 7 decimals on Stellar) as bigint until formatting.
 */

export type ChequeKind =
  | 'created'
  | 'locked'
  | 'unlocked'
  | 'vetoed'
  | 'redeemed'
  | 'cancelled'
  | 'refunded';

export interface ChainEvent {
  /** Normalized `${toid}-${eventIndex}`; identical for the same event from RPC or stellar.expert. */
  id: string;
  /** Total order id of the operation (ledger << 32 | tx << 12 | op). */
  toid: string;
  ledger: number;
  /** Unix seconds of the ledger close. */
  ts: number;
  contract: string;
  kind: string;
  /** Hex cheque id (32 bytes) for cheque events. */
  chequeId?: string;
  /** Source account of the transaction that emitted the event. */
  initiator?: string;
  txHash?: string;
  funder?: string;
  refundTo?: string;
  to?: string;
  /** Stroops as a decimal string. */
  amount?: string;
  expiresAt?: number;
  unlockAfter?: number;
  executableAfter?: number;
  paused?: boolean;
  address?: string;
}

export type ChequeStatus = 'ACTIVE' | 'LOCKED' | 'REDEEMED' | 'CANCELLED' | 'REFUNDED' | 'EXPIRED';

export interface ChequeView {
  id: string;
  contract: string;
  funder: string;
  refundTo: string;
  amount: bigint;
  createdAt: number;
  expiresAt: number;
  createTx?: string;
  status: ChequeStatus;
  /** Address the escrow paid on redeem (recipient, or the settlement account for cross-chain claims). */
  paidTo?: string;
  closedAt?: number;
  closeTx?: string;
  events: ChainEvent[];
}

export interface WalletStats {
  address: string;
  sentCount: number;
  sentVolume: bigint;
  receivedCount: number;
  receivedVolume: bigint;
  refundedCount: number;
  refundedVolume: bigint;
  /** Transactions this account submitted (signed as source) against the contract. */
  txCount: number;
  firstSeen: number;
  lastSeen: number;
  roles: string[];
}

export interface DayPoint {
  day: string; // YYYY-MM-DD (UTC, which is also Africa/Accra)
  created: number;
  redeemed: number;
  cancelled: number;
  refunded: number;
  volume: bigint; // created volume
  activeWallets: number;
}

export interface Totals {
  created: number;
  redeemed: number;
  cancelled: number;
  refunded: number;
  active: number;
  locked: number;
  expired: number;
  createdVolume: bigint;
  redeemedVolume: bigint;
  cancelledVolume: bigint;
  refundedVolume: bigint;
  /** Value still held in escrow per the event log (active + locked + expired-unrefunded). */
  outstandingVolume: bigint;
  avgCheque: bigint;
  uniqueSenders: number;
  uniqueRecipients: number;
  uniqueWallets: number;
  /** Fee the contract keeps: it always pays out exactly the escrowed amount, so this is derived, not assumed. */
  onChainFeesCollected: bigint;
  firstEventAt: number | null;
  lastEventAt: number | null;
}

export interface Snapshot {
  events: ChainEvent[];
  cheques: ChequeView[];
  wallets: WalletStats[];
  totals: Totals;
  daily: DayPoint[];
}

const CHEQUE_KINDS = new Set(['created', 'locked', 'unlocked', 'vetoed', 'redeemed', 'cancelled', 'refunded']);

function compareEvents(a: ChainEvent, b: ChainEvent): number {
  const ta = BigInt(a.toid);
  const tb = BigInt(b.toid);
  if (ta !== tb) return ta < tb ? -1 : 1;
  const ia = Number(a.id.split('-')[1] ?? 0);
  const ib = Number(b.id.split('-')[1] ?? 0);
  return ia - ib;
}

export function dayKey(ts: number): string {
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

export function buildSnapshot(
  input: ChainEvent[],
  opts: { now?: number; roles?: Record<string, string> } = {},
): Snapshot {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const roles = opts.roles ?? {};
  const events = [...input].sort(compareEvents);

  const cheques = new Map<string, ChequeView>();
  const wallets = new Map<string, WalletStats>();
  // Wallets acting per day, for the "active wallets" line.
  const dayWallets = new Map<string, Set<string>>();

  const wallet = (address: string | undefined, ts: number): WalletStats | null => {
    if (!address) return null;
    let w = wallets.get(address);
    if (!w) {
      w = {
        address,
        sentCount: 0,
        sentVolume: 0n,
        receivedCount: 0,
        receivedVolume: 0n,
        refundedCount: 0,
        refundedVolume: 0n,
        txCount: 0,
        firstSeen: ts,
        lastSeen: ts,
        roles: roles[address] ? [roles[address]] : [],
      };
      wallets.set(address, w);
    }
    w.firstSeen = Math.min(w.firstSeen, ts);
    w.lastSeen = Math.max(w.lastSeen, ts);
    let set = dayWallets.get(dayKey(ts));
    if (!set) dayWallets.set(dayKey(ts), (set = new Set()));
    set.add(address);
    return w;
  };
  const addRole = (w: WalletStats | null, role: string) => {
    if (w && !w.roles.includes(role)) w.roles.push(role);
  };

  for (const e of events) {
    const signer = wallet(e.initiator, e.ts);
    if (signer) signer.txCount += 1;
    if (!CHEQUE_KINDS.has(e.kind) || !e.chequeId) continue;
    const amount = e.amount != null ? BigInt(e.amount) : 0n;

    if (e.kind === 'created') {
      cheques.set(e.chequeId, {
        id: e.chequeId,
        contract: e.contract,
        funder: e.funder ?? '',
        refundTo: e.refundTo ?? e.funder ?? '',
        amount,
        createdAt: e.ts,
        expiresAt: e.expiresAt ?? 0,
        createTx: e.txHash,
        status: 'ACTIVE',
        events: [e],
      });
      const f = wallet(e.funder, e.ts);
      if (f) {
        f.sentCount += 1;
        f.sentVolume += amount;
        addRole(f, 'Sender');
      }
      continue;
    }

    const c = cheques.get(e.chequeId);
    if (!c) continue; // created before the indexed window; nothing reliable to attach to
    c.events.push(e);
    switch (e.kind) {
      case 'locked':
        c.status = 'LOCKED';
        break;
      case 'unlocked':
      case 'vetoed':
        c.status = 'ACTIVE';
        break;
      case 'redeemed': {
        c.status = 'REDEEMED';
        c.paidTo = e.to;
        c.closedAt = e.ts;
        c.closeTx = e.txHash;
        const r = wallet(e.to, e.ts);
        if (r) {
          r.receivedCount += 1;
          r.receivedVolume += amount || c.amount;
          addRole(r, 'Recipient');
        }
        break;
      }
      case 'cancelled':
      case 'refunded': {
        c.status = e.kind === 'cancelled' ? 'CANCELLED' : 'REFUNDED';
        c.closedAt = e.ts;
        c.closeTx = e.txHash;
        const r = wallet(e.to ?? c.refundTo, e.ts);
        if (r) {
          r.refundedCount += 1;
          r.refundedVolume += amount || c.amount;
        }
        break;
      }
    }
  }

  // Expiry is a property of time, not an event: open cheques past expires_at await refund.
  for (const c of cheques.values()) {
    if ((c.status === 'ACTIVE' || c.status === 'LOCKED') && c.expiresAt > 0 && c.expiresAt <= now) {
      c.status = 'EXPIRED';
    }
  }

  const list = [...cheques.values()].sort((a, b) => b.createdAt - a.createdAt);
  const sum = (xs: ChequeView[]) => xs.reduce((acc, c) => acc + c.amount, 0n);
  const by = (s: ChequeStatus) => list.filter((c) => c.status === s);

  const redeemedList = by('REDEEMED');
  const open = list.filter((c) => c.status === 'ACTIVE' || c.status === 'LOCKED' || c.status === 'EXPIRED');
  const createdVolume = sum(list);
  // Contract fee = escrowed in - paid out for closed cheques. The contract pays the full amount, so 0
  // unless the contract ever changes; computing it keeps the number honest instead of hard-coded.
  const closed = list.filter((c) => c.status === 'REDEEMED' || c.status === 'CANCELLED' || c.status === 'REFUNDED');
  let paidOut = 0n;
  for (const c of closed) {
    const close = c.events.find((e) => e.kind === 'redeemed' || e.kind === 'cancelled' || e.kind === 'refunded');
    paidOut += close?.amount != null ? BigInt(close.amount) : c.amount;
  }

  const senders = new Set(list.map((c) => c.funder).filter(Boolean));
  const recipients = new Set(redeemedList.map((c) => c.paidTo).filter(Boolean) as string[]);

  const totals: Totals = {
    created: list.length,
    redeemed: redeemedList.length,
    cancelled: by('CANCELLED').length,
    refunded: by('REFUNDED').length,
    active: by('ACTIVE').length,
    locked: by('LOCKED').length,
    expired: by('EXPIRED').length,
    createdVolume,
    redeemedVolume: sum(redeemedList),
    cancelledVolume: sum(by('CANCELLED')),
    refundedVolume: sum(by('REFUNDED')),
    outstandingVolume: sum(open),
    avgCheque: list.length ? createdVolume / BigInt(list.length) : 0n,
    uniqueSenders: senders.size,
    uniqueRecipients: recipients.size,
    uniqueWallets: new Set([...senders, ...recipients]).size,
    onChainFeesCollected: sum(closed) - paidOut,
    firstEventAt: events.length ? events[0].ts : null,
    lastEventAt: events.length ? events[events.length - 1].ts : null,
  };

  return {
    events: events.slice().reverse(),
    cheques: list,
    wallets: [...wallets.values()].sort((a, b) => b.lastSeen - a.lastSeen),
    totals,
    daily: buildDaily(events, dayWallets, now),
  };
}

function buildDaily(events: ChainEvent[], dayWallets: Map<string, Set<string>>, now: number): DayPoint[] {
  if (!events.length) return [];
  const points = new Map<string, DayPoint>();
  const start = new Date(dayKey(events[0].ts) + 'T00:00:00Z').getTime() / 1000;
  for (let t = start; t <= now; t += 86_400) {
    const k = dayKey(t);
    points.set(k, { day: k, created: 0, redeemed: 0, cancelled: 0, refunded: 0, volume: 0n, activeWallets: dayWallets.get(k)?.size ?? 0 });
  }
  for (const e of events) {
    const p = points.get(dayKey(e.ts));
    if (!p) continue;
    if (e.kind === 'created') {
      p.created += 1;
      p.volume += e.amount ? BigInt(e.amount) : 0n;
    } else if (e.kind === 'redeemed') p.redeemed += 1;
    else if (e.kind === 'cancelled') p.cancelled += 1;
    else if (e.kind === 'refunded') p.refunded += 1;
  }
  return [...points.values()];
}

/** Stroops (7 dp) -> "1,234.56". */
export function formatUsdc(stroops: bigint, dp = 2): string {
  const neg = stroops < 0n;
  const abs = neg ? -stroops : stroops;
  const whole = abs / 10_000_000n;
  const frac = abs % 10_000_000n;
  const scaled = Number(frac) / 1e7;
  const rounded = Math.round(scaled * 10 ** dp) / 10 ** dp;
  const carry = rounded >= 1 ? 1n : 0n;
  const fracStr = (rounded >= 1 ? 0 : rounded).toFixed(dp).slice(1);
  const wholeStr = (whole + carry).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${wholeStr}${dp > 0 ? fracStr : ''}`;
}

export function shortAddr(a: string | undefined, n = 4): string {
  if (!a) return '—';
  return a.length > n * 2 + 3 ? `${a.slice(0, n)}…${a.slice(-n)}` : a;
}
