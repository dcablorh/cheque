import { describe, it, expect, vi } from 'vitest';
import { burnOnce, BurnUnknownError, type PendingBurn } from '../src/cctp-burn.js';

const params = { amountStroops: 10_000_000n, chain: 'base' as const, recipientAddress: '0x000000000000000000000000000000000000dEaD' };

function setup(pending: PendingBurn | null, status: { status: string; oldestCloseTime: number }) {
  const sent: string[] = [];
  const adapter = {
    burnStatus: vi.fn(async () => status),
    burnToDestination: vi.fn(async (p: any) => {
      await p.onBurnSigned({ hash: 'new', expiresAt: 2_000 });
      sent.push('new');
      return { burnTx: 'new', quote: {} };
    }),
  } as any;
  const store = { pending, save: vi.fn(async () => true) };
  return { adapter, store, sent };
}
const old: PendingBurn = { hash: 'old', expiresAt: 1_000, savedAt: 900 };
const at = (t: number) => () => t;

describe('burn at most once', () => {
  it('saves the hash before sending the first burn', async () => {
    const { adapter, store, sent } = setup(null, { status: 'NOT_FOUND', oldestCloseTime: 0 });
    expect((await burnOnce(adapter, store, params)).burnTx).toBe('new');
    expect(store.save).toHaveBeenCalledWith({ hash: 'new', expiresAt: 2_000 }, null);
    expect(sent).toEqual(['new']);
  });
  it('adopts an earlier burn that went through, without sending another', async () => {
    const { adapter, store, sent } = setup(old, { status: 'SUCCESS', oldestCloseTime: 0 });
    expect((await burnOnce(adapter, store, params, at(5_000))).burnTx).toBe('old');
    expect(sent).toEqual([]);
  });
  it('waits while the earlier burn could still land', async () => {
    const { adapter, store, sent } = setup(old, { status: 'NOT_FOUND', oldestCloseTime: 0 });
    await expect(burnOnce(adapter, store, params, at(1_010))).rejects.toThrow(/pending/);
    expect(sent).toEqual([]);
  });
  it('sends again when the earlier one failed or expired unused', async () => {
    for (const status of ['FAILED', 'NOT_FOUND']) {
      const { adapter, store, sent } = setup(old, { status, oldestCloseTime: 100 });
      expect((await burnOnce(adapter, store, params, at(5_000))).burnTx).toBe('new');
      expect(sent).toEqual(['new']);
    }
  });
  it('refuses to guess when the history no longer reaches back', async () => {
    const { adapter, store, sent } = setup(old, { status: 'NOT_FOUND', oldestCloseTime: 950 });
    await expect(burnOnce(adapter, store, params, at(500_000))).rejects.toBeInstanceOf(BurnUnknownError);
    expect(sent).toEqual([]);
  });
  it('does not send when another worker took over', async () => {
    const { adapter, store, sent } = setup(null, { status: 'NOT_FOUND', oldestCloseTime: 0 });
    store.save.mockResolvedValue(false);
    await expect(burnOnce(adapter, store, params)).rejects.toThrow(/Another worker/);
    expect(sent).toEqual([]);
  });
});
