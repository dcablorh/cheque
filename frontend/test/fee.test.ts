import { describe, expect, it } from 'vitest';
import { feePercent, platformFee } from '../src/lib/api';

describe('sender-facing fee (matches the API: integer, half up, 130 bps)', () => {
  it('charges 1.3%', () => {
    expect(platformFee(100, 130)).toBe(1.3);
    expect(platformFee(1.5, 130)).toBe(0.02);
    expect(platformFee(15.5, 130)).toBe(0.2);
    expect(platformFee(1234.56, 130)).toBe(16.05); // 16.049... -> 1605 minor
    expect(platformFee(0.38, 130)).toBe(0);
    expect(platformFee(0.39, 130)).toBe(0.01);
  });
  it('is zero when no fee is collected or no amount', () => {
    expect(platformFee(100, 0)).toBe(0);
    expect(platformFee(0, 130)).toBe(0);
    expect(platformFee(NaN, 130)).toBe(0);
  });
  it('prints the rate from config, never a hardcoded 1%', () => {
    expect(feePercent(130)).toBe('1.3');
    expect(feePercent(100)).toBe('1');
    expect(feePercent(25)).toBe('0.25');
  });
  it('agrees with the API rounding for a sweep of amounts', () => {
    for (let minor = 1; minor < 20_000; minor += 13) {
      const apiMinor = Math.floor((minor * 130 * 2 + 10_000) / 20_000);
      expect(Math.round(platformFee(minor / 100, 130) * 100)).toBe(apiMinor);
    }
  });
});

describe('platform fee cap in the web app', () => {
  it('never shows more than the cap, in the cheque currency', () => {
    expect(platformFee(10_000, 130, 775)).toBe(130);
    expect(platformFee(100_000, 130, 775)).toBe(775);
    expect(platformFee(100_000, 130)).toBe(1300);
  });
});
