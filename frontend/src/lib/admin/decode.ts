import { Address, scValToNative, xdr } from '@stellar/stellar-sdk';
import type { ChainEvent } from './model';

/**
 * RPC ids are "<TOID of the tx, op 0>-<event index>" ("0025846692280569856-0000000001"), while
 * stellar.expert uses Horizon's 1-based operation id ("025846692280569857-0001"). Soroban
 * transactions carry exactly one operation, so both collapse to the transaction-level TOID.
 * `toid` is returned as the Horizon operation id (tx TOID + 1) for /operations lookups and links.
 */
export function normalizeEventId(raw: string): { id: string; toid: string } {
  const [toidRaw, idxRaw = '0'] = raw.split('-');
  const txToid = (BigInt(toidRaw) >> 12n) << 12n;
  return { id: `${txToid}-${Number(idxRaw)}`, toid: (txToid + 1n).toString() };
}

export function ledgerOfToid(toid: string): number {
  return Number(BigInt(toid) >> 32n);
}

function native(v: xdr.ScVal): unknown {
  return scValToNative(v);
}

function asAddress(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (v instanceof Address) return v.toString();
  return undefined;
}

function asNum(v: unknown): number | undefined {
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number') return v;
  return undefined;
}

/**
 * Decodes one cheque-contract event (topics + body as ScVal) into a flat ChainEvent.
 * Shapes follow contract/cheque/src/lib.rs `env.events().publish(...)` calls.
 */
export function decodeContractEvent(params: {
  rawId: string;
  ts: number;
  contract: string;
  topics: xdr.ScVal[];
  value: xdr.ScVal;
  txHash?: string;
  initiator?: string;
}): ChainEvent | null {
  const { id, toid } = normalizeEventId(params.rawId);
  if (!params.topics.length) return null;
  const kind = String(native(params.topics[0]));
  const e: ChainEvent = {
    id,
    toid,
    ledger: ledgerOfToid(toid),
    ts: params.ts,
    contract: params.contract,
    kind,
    txHash: params.txHash,
    initiator: params.initiator,
  };
  if (params.topics[1]) {
    const t1 = native(params.topics[1]);
    if (t1 instanceof Uint8Array) e.chequeId = Buffer.from(t1).toString('hex');
  }
  let body: unknown;
  try {
    body = native(params.value);
  } catch {
    body = undefined;
  }
  const arr = Array.isArray(body) ? body : [];
  switch (kind) {
    case 'created':
      e.funder = asAddress(arr[0]);
      e.refundTo = asAddress(arr[1]);
      e.amount = arr[2] != null ? String(arr[2]) : undefined;
      e.expiresAt = asNum(arr[3]);
      e.fee = arr[4] != null ? String(arr[4]) : undefined; // absent on the pre-fee contract
      break;
    case 'gv_new': // (funder, refund_to, share, slots, expires_at, fee): the pot is share x slots
      e.funder = asAddress(arr[0]);
      e.refundTo = asAddress(arr[1]);
      e.amount = arr[2] != null && arr[3] != null ? String(BigInt(arr[2] as bigint) * BigInt(arr[3] as number)) : undefined;
      e.expiresAt = asNum(arr[4]);
      e.fee = arr[5] != null ? String(arr[5]) : undefined;
      break;
    case 'gv_claim':
    case 'gv_close':
      e.to = asAddress(arr[0]);
      e.amount = arr[1] != null ? String(arr[1]) : undefined;
      break;
    case 'locked':
      e.to = asAddress(arr[0]);
      e.unlockAfter = asNum(arr[1]);
      e.executableAfter = asNum(arr[2]);
      break;
    case 'redeemed':
    case 'cancelled':
    case 'refunded':
      e.to = asAddress(arr[0]);
      e.amount = arr[1] != null ? String(arr[1]) : undefined;
      break;
    case 'config':
      e.paused = typeof body === 'boolean' ? body : undefined;
      break;
    case 'authority':
    case 'guardian':
    case 'adm_prop':
    case 'adm_acc':
      e.address = asAddress(body);
      break;
  }
  return e;
}

export function scvFromB64(b64: string): xdr.ScVal {
  return xdr.ScVal.fromXDR(b64, 'base64');
}
