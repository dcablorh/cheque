import 'server-only';
import { Account, Address, Keypair, Networks, Operation, rpc, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { adminConfig, type AdminConfig } from './config';
import { decodeContractEvent, normalizeEventId, scvFromB64 } from './decode';
import { buildSnapshot, type ChainEvent, type Snapshot } from './model';

/**
 * Live on-chain data for the admin dashboard. Sources, in order of authority:
 *  1. Stellar RPC getEvents: the network's own event stream, but only the last ~7 days.
 *  2. stellar.expert's public event index for the contract: full history since deploy.
 *  3. Horizon /operations/{id}: transaction hash and source account for each event.
 *  4. Stellar RPC getLedgerEntries: current contract config/roles and the escrow's USDC balance.
 * Results are merged by event id, so the same event from two sources counts once.
 */

const HORIZON_OP_TTL = 60 * 60 * 24 * 30; // operations are immutable

async function fetchJson<T>(url: string, init: RequestInit & { next?: { revalidate?: number } } = {}, timeoutMs = 15_000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface ExpertEvent {
  id: string;
  ts: number;
  contract: string;
  initiator?: string;
  topicsXdr: string[];
  bodyXdr: string;
}

async function indexerEvents(cfg: AdminConfig, contract: string): Promise<ChainEvent[]> {
  if (!cfg.indexerUrl) return [];
  const out: ChainEvent[] = [];
  let url: string | null = `${cfg.indexerUrl}/contract/${contract}/events?order=asc&limit=200`;
  for (let page = 0; url && page < 100; page++) {
    const body: { _embedded?: { records?: ExpertEvent[] }; _links?: { next?: { href?: string } } } = await fetchJson(url, {
      cache: 'no-store',
    });
    const records = body._embedded?.records ?? [];
    for (const r of records) {
      const e = decodeContractEvent({
        rawId: r.id,
        ts: r.ts,
        contract: r.contract ?? contract,
        topics: r.topicsXdr.map(scvFromB64),
        value: scvFromB64(r.bodyXdr),
        initiator: r.initiator,
      });
      if (e) out.push(e);
    }
    const next = body._links?.next?.href;
    url = records.length === 200 && next ? new URL(next, cfg.indexerUrl).toString() : null;
  }
  return out;
}

async function rpcEvents(cfg: AdminConfig, contract: string): Promise<{ events: ChainEvent[]; oldestLedger: number; latestLedger: number }> {
  const server = new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith('http://') });
  const health = await server.getHealth();
  const oldest = (health as unknown as { oldestLedger: number }).oldestLedger;
  const latest = (health as unknown as { latestLedger: number }).latestLedger;
  const out: ChainEvent[] = [];
  let cursor: string | undefined;
  // RPC scans a bounded ledger range per call (10k ledgers on SDF's servers), so keep following the
  // cursor until it reaches the latest ledger, not just until a page comes back short.
  for (let page = 0; page < 60; page++) {
    const req = cursor
      ? { filters: [{ type: 'contract' as const, contractIds: [contract] }], cursor, limit: 1000 }
      : { filters: [{ type: 'contract' as const, contractIds: [contract] }], startLedger: oldest + 1, limit: 1000 };
    const res = await server.getEvents(req as Parameters<typeof server.getEvents>[0]);
    for (const ev of res.events) {
      const e = decodeContractEvent({
        rawId: ev.id,
        ts: Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000),
        contract,
        topics: ev.topic,
        value: ev.value,
        txHash: ev.txHash,
      });
      if (e) out.push(e);
    }
    const next = (res as unknown as { cursor?: string }).cursor;
    if (!next || next === cursor) break;
    cursor = next;
    const cursorLedger = Number(BigInt(next.split('-')[0]) >> 32n);
    if (res.events.length < 1000 && cursorLedger >= latest) break;
  }
  return { events: out, oldestLedger: oldest, latestLedger: latest };
}

/** Fills txHash / initiator from Horizon's immutable operation record. */
async function hydrate(cfg: AdminConfig, events: ChainEvent[]): Promise<void> {
  const need = events.filter((e) => !e.txHash || !e.initiator);
  const byToid = new Map<string, ChainEvent[]>();
  for (const e of need) byToid.set(e.toid, [...(byToid.get(e.toid) ?? []), e]);
  const toids = [...byToid.keys()];
  let i = 0;
  const worker = async () => {
    while (i < toids.length) {
      const toid = toids[i++];
      try {
        const op = await fetchJson<{ transaction_hash?: string; source_account?: string }>(
          `${cfg.horizonUrl}/operations/${toid}`,
          { next: { revalidate: HORIZON_OP_TTL } },
          10_000,
        );
        for (const e of byToid.get(toid) ?? []) {
          e.txHash ??= op.transaction_hash;
          e.initiator ??= op.source_account;
        }
      } catch {
        // Leave unresolved; the UI falls back to an operation link.
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
}

export interface ContractState {
  contract: string;
  admin?: string;
  authority?: string;
  guardian?: string;
  token?: string;
  /** Absent on a contract deployed before the fee moved on-chain. */
  fee?: { treasury: string; bps: number; maxFee: bigint };
  config?: { minAmount: bigint; maxAmount: bigint; maxLockSecs: number; delayThreshold: bigint; delaySecs: number; paused: boolean };
  /** USDC the contract actually holds right now, read from the USDC SAC balance entry. */
  escrowBalance?: bigint;
  error?: string;
}

async function view(cfg: AdminConfig, server: rpc.Server, contract: string, fn: string, args: xdr.ScVal[] = []): Promise<unknown> {
  const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '0'), {
    fee: '100',
    networkPassphrase: cfg.network === 'PUBLIC' ? Networks.PUBLIC : Networks.TESTNET,
  })
    .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error.slice(0, 160)}`);
  return sim.result?.retval ? scValToNative(sim.result.retval) : undefined;
}

async function contractState(cfg: AdminConfig, contract: string): Promise<ContractState> {
  const server = new rpc.Server(cfg.rpcUrl, { allowHttp: cfg.rpcUrl.startsWith('http://') });
  const state: ContractState = { contract };
  try {
    const [admin, authority, guardian, token, config, balance] = await Promise.all([
      view(cfg, server, contract, 'admin'),
      view(cfg, server, contract, 'authority'),
      view(cfg, server, contract, 'guardian'),
      view(cfg, server, contract, 'token'),
      view(cfg, server, contract, 'config') as Promise<Record<string, unknown>>,
      // The escrow's real USDC holding, straight from the USDC Stellar Asset Contract.
      view(cfg, server, cfg.usdcSac, 'balance', [new Address(contract).toScVal()]),
    ]);
    state.admin = admin != null ? String(admin) : undefined;
    state.authority = authority != null ? String(authority) : undefined;
    state.guardian = guardian != null ? String(guardian) : undefined;
    state.token = token != null ? String(token) : undefined;
    if (config) {
      state.config = {
        minAmount: BigInt(config.min_amount as bigint),
        maxAmount: BigInt(config.max_amount as bigint),
        maxLockSecs: Number(config.max_lock_secs),
        delayThreshold: BigInt(config.delay_threshold as bigint),
        delaySecs: Number(config.delay_secs),
        paused: Boolean(config.paused),
      };
    }
    state.escrowBalance = balance != null ? BigInt(balance as bigint) : 0n;
    const fee = (await view(cfg, server, contract, 'fee').catch(() => undefined)) as Record<string, unknown> | undefined;
    if (fee) state.fee = { treasury: String(fee.treasury), bps: Number(fee.bps), maxFee: BigInt(fee.max_fee as bigint) };
  } catch (e) {
    state.error = (e as Error).message;
  }
  return state;
}

export interface AdminData extends Snapshot {
  network: string;
  contracts: ContractState[];
  sources: { name: string; ok: boolean; detail: string }[];
  rpcWindow?: { oldestLedger: number; latestLedger: number };
  fetchedAt: number;
  labels: Record<string, string>;
}

let memo: { at: number; data: AdminData } | null = null;
let inflight: Promise<AdminData> | null = null;
const MEMO_MS = 15_000;

export async function loadAdminData(opts: { fresh?: boolean } = {}): Promise<AdminData> {
  if (!opts.fresh && memo && Date.now() - memo.at < MEMO_MS) return memo.data;
  inflight ??= build().finally(() => {
    inflight = null;
  });
  const data = await inflight;
  memo = { at: Date.now(), data };
  return data;
}

async function build(): Promise<AdminData> {
  const cfg = adminConfig();
  const sources: AdminData['sources'] = [];
  const merged = new Map<string, ChainEvent>();
  let rpcWindow: AdminData['rpcWindow'];

  const perContract = await Promise.all(
    cfg.contracts.map(async (contract) => {
      const [idx, live, state] = await Promise.allSettled([indexerEvents(cfg, contract), rpcEvents(cfg, contract), contractState(cfg, contract)]);
      return { contract, idx, live, state };
    }),
  );

  for (const { contract, idx, live } of perContract) {
    if (cfg.indexerUrl) {
      sources.push(
        idx.status === 'fulfilled'
          ? { name: 'stellar.expert event index', ok: true, detail: `${idx.value.length} events for ${contract.slice(0, 6)}… (full history)` }
          : { name: 'stellar.expert event index', ok: false, detail: String(idx.reason?.message ?? idx.reason) },
      );
    }
    if (idx.status === 'fulfilled') for (const e of idx.value) merged.set(e.id, e);
    if (live.status === 'fulfilled') {
      rpcWindow = { oldestLedger: live.value.oldestLedger, latestLedger: live.value.latestLedger };
      sources.push({
        name: 'Stellar RPC getEvents',
        ok: true,
        detail: `${live.value.events.length} events in ledgers ${live.value.oldestLedger}–${live.value.latestLedger}`,
      });
      for (const e of live.value.events) {
        const prev = merged.get(e.id);
        // RPC is authoritative for the window it covers; keep the indexer's initiator.
        merged.set(e.id, prev ? { ...prev, ...e, initiator: prev.initiator ?? e.initiator } : e);
      }
    } else {
      sources.push({ name: 'Stellar RPC getEvents', ok: false, detail: String(live.reason?.message ?? live.reason) });
    }
  }

  const events = [...merged.values()];
  await hydrate(cfg, events);
  const resolved = events.filter((e) => e.txHash).length;
  sources.push({ name: 'Horizon operations', ok: resolved === events.length, detail: `${resolved}/${events.length} events matched to transactions` });

  const contracts = perContract.map((p) =>
    p.state.status === 'fulfilled' ? p.state.value : { contract: p.contract, error: String(p.state.reason) },
  );
  sources.push({
    name: 'Stellar RPC ledger state',
    ok: contracts.every((c) => !c.error),
    detail: contracts.map((c) => (c.error ? c.error : 'contract config + USDC escrow balance')).join('; '),
  });

  const roles: Record<string, string> = { ...cfg.labels };
  for (const c of contracts) {
    if (c.admin) roles[c.admin] ??= 'Contract admin';
    if (c.authority) roles[c.authority] ??= 'Claim authority (Sencheq)';
    if (c.guardian) roles[c.guardian] ??= 'Guardian';
  }

  const snap = buildSnapshot(events, { roles });
  return { ...snap, network: cfg.network, contracts, sources, rpcWindow, fetchedAt: Date.now(), labels: roles };
}

export interface AccountBalances {
  exists: boolean;
  xlm?: string;
  usdc?: string;
  hasUsdcTrustline?: boolean;
  error?: string;
}

/** Live Horizon balances for a classic G account. */
export async function accountBalances(address: string): Promise<AccountBalances> {
  const cfg = adminConfig();
  if (!address.startsWith('G')) return { exists: false, error: 'Not a classic account' };
  try {
    const res = await fetch(`${cfg.horizonUrl}/accounts/${address}`, { cache: 'no-store' });
    if (res.status === 404) return { exists: false };
    if (!res.ok) return { exists: false, error: `Horizon HTTP ${res.status}` };
    const acct = (await res.json()) as { balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[] };
    const xlm = acct.balances.find((b) => b.asset_type === 'native')?.balance;
    const usdc = acct.balances.find((b) => b.asset_code === 'USDC' && b.asset_issuer === cfg.usdcIssuer);
    return { exists: true, xlm, usdc: usdc?.balance, hasUsdcTrustline: !!usdc };
  } catch (e) {
    return { exists: false, error: (e as Error).message };
  }
}

export { normalizeEventId };
