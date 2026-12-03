/**
 * Sends a CCTP burn at most once, even across crashes and retries. The burn's transaction hash is
 * saved BEFORE it is sent; a retry asks the chain what happened to that hash before sending another.
 */
import type { CctpAdapter, CctpFeeQuote } from '@cheque/chain';
import type { DestinationChain } from '@cheque/core';

export interface PendingBurn {
  hash: string;
  /** Unix seconds after which the network can no longer accept it. */
  expiresAt: number;
  /** Unix seconds when it was saved. */
  savedAt: number;
}

export interface BurnStore {
  pending: PendingBurn | null;
  /** Saves the new attempt only if the stored hash is still `previous`; false means someone else moved it. */
  save(next: { hash: string; expiresAt: number }, previous: string | null): Promise<boolean>;
}

/** The chain cannot tell us what happened to an earlier attempt: a person has to look. */
export class BurnUnknownError extends Error {
  constructor(hash: string) {
    super(`Cannot tell whether burn ${hash} went through; check it on the explorer before doing anything.`);
    this.name = 'BurnUnknownError';
  }
}

export async function burnOnce(
  adapter: CctpAdapter,
  store: BurnStore,
  params: { amountStroops: bigint; chain: Exclude<DestinationChain, 'stellar'>; recipientAddress: string },
  now = () => Math.floor(Date.now() / 1000)
): Promise<{ burnTx: string; quote?: CctpFeeQuote }> {
  const previous = store.pending;
  if (previous) {
    const found = await adapter.burnStatus(previous.hash);
    if (found.status === 'SUCCESS') return { burnTx: previous.hash };
    if (found.status === 'NOT_FOUND') {
      if (now() <= previous.expiresAt + 30) throw new Error(`Burn ${previous.hash} is still pending; checking again later.`);
      // Absence only proves anything if the node's history reaches back to when we sent it.
      if (found.oldestCloseTime > previous.savedAt) throw new BurnUnknownError(previous.hash);
    }
    // FAILED, or expired without ever landing: safe to send a new one.
  }
  return adapter.burnToDestination({
    ...params,
    onBurnSigned: async (next) => {
      if (!(await store.save(next, previous?.hash ?? null))) throw new Error('Another worker is already sending this burn.');
    },
  });
}
