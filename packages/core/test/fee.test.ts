import { describe, expect, it } from 'vitest';
import { computeFeeMinor, computeFeeStroops } from '../src/money.js';

describe('platform fee at 130 bps (1.3%)', () => {
  it('rounds minor units half up, in integers', () => {
    expect(computeFeeMinor(10_000, 130)).toBe(130); // 100.00 -> 1.30
    expect(computeFeeMinor(150, 130)).toBe(2); // 1.50 -> 1.95 minor -> 0.02
    expect(computeFeeMinor(1_550, 130)).toBe(20); // 15.50 -> 20.15 -> 0.20
    expect(computeFeeMinor(1, 130)).toBe(0); // 0.01 -> 0.013 minor
    expect(computeFeeMinor(39, 130)).toBe(1); // 0.39 -> 0.507 -> 1
    expect(computeFeeMinor(38, 130)).toBe(0); // 0.38 -> 0.494 -> 0
    expect(computeFeeMinor(123_456_789, 130)).toBe(1_604_938); // exact: 1_604_938.257 -> down
  });
  it('never drifts for any amount (matches exact rational rounding)', () => {
    for (let face = 0; face < 50_000; face += 7) {
      const exact = Math.floor((face * 130 * 2 + 10_000) / 20_000);
      expect(computeFeeMinor(face, 130)).toBe(exact);
    }
  });
  it('is zero when the fee is off', () => {
    expect(computeFeeMinor(10_000, 0)).toBe(0);
    expect(computeFeeStroops(10_000_000n, 0)).toBe(0n);
  });
  it('computes the USDC fee at 6 decimals, half up, never zero', () => {
    expect(computeFeeStroops(1_000_000_000n, 130)).toBe(13_000_000n); // 100 USDC -> 1.3 USDC
    expect(computeFeeStroops(15_000_000n, 130)).toBe(195_000n); // 1.5 USDC -> 0.0195
    expect(computeFeeStroops(1_947_030n, 130)).toBe(25_310n);
    expect(computeFeeStroops(1_000n, 130)).toBe(10n); // dust still pays 1 micro-USDC
    expect(computeFeeStroops(10_000_000n, 130) % 10n).toBe(0n);
  });
});

describe('platform fee cap', () => {
  it('matches the contract: 1.3% up to 50 USDC', () => {
    const cap = 500_000_000n;
    expect(computeFeeStroops(38_000_000_000n, 130, cap)).toBe(494_000_000n);
    expect(computeFeeStroops(40_000_000_000n, 130, cap)).toBe(cap);
    expect(computeFeeStroops(1_000_000_000_000n, 130, cap)).toBe(cap);
    expect(computeFeeStroops(40_000_000_000n, 130)).toBe(520_000_000n);
  });
});
