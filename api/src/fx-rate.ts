import type { FiatCurrency } from '@cheque/core';
import type { Env } from '@cheque/shared';
import { logger } from '@cheque/shared';

export interface FxQuote {
  /** Units of the currency per 1 USDC. */
  rate: string;
  source: string;
  updatedAt: Date;
}


interface Feed {
  url: string;
  cached?: { rates: Record<string, number>; fetchedAt: number };
  pending?: Promise<void>;
}

export class FxRateService {
  private readonly feeds: Feed[];
  private readonly fallbacks: Partial<Record<FiatCurrency, string>>;

  constructor(private readonly env: Env, private readonly fetchFn: typeof fetch = fetch) {
    this.feeds = [...new Set([env.FX_PROVIDER_URL, env.FX_SECONDARY_URL])]
      .filter((url): url is string => !!url)
      .map(url => ({ url }));
    this.fallbacks = { GHS: env.FX_GHS_PER_USDC, NGN: env.FX_NGN_PER_USDC };
  }

  async getQuote(currency: FiatCurrency): Promise<FxQuote> {
    if (currency === 'USD') return { rate: '1.000000', source: 'peg', updatedAt: new Date() };

    const results = await Promise.allSettled(this.feeds.map(async feed => {
      if (!feed.cached || Date.now() - feed.cached.fetchedAt >= this.env.FX_CACHE_TTL_SECONDS * 1000) {
        feed.pending ??= this.refresh(feed).finally(() => { feed.pending = undefined; });
        await feed.pending;
      }
      const { rates, fetchedAt } = feed.cached!;
      const value = rates[currency];
      if (!Number.isFinite(value) || value < 0.000001) throw new Error('Invalid FX rate');
      return { value, fetchedAt, host: new URL(feed.url).host };
    }));
    const quotes = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    if (!quotes.length) {
      const rate = this.fallbacks[currency];
      if (!rate || Number(rate) <= 0) throw new Error('No available FX quote for ' + currency);
      logger.warn('Using fallback FX rate for ' + currency);
      return { rate, source: 'env-fallback', updatedAt: new Date() };
    }
    const values = quotes.map(q => q.value);
    const spread = (Math.max(...values) / Math.min(...values) - 1) * 100;
    if (spread > this.env.FX_MAX_SPREAD_PERCENT) throw new Error('FX sources disagree for ' + currency);
    return {
      rate: (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(6),
      source: quotes.map(q => q.host).join('+'),
      updatedAt: new Date(Math.min(...quotes.map(q => q.fetchedAt))),
    };
  }

  private async refresh(feed: Feed) {
    const response = await this.fetchFn(feed.url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error('FX feed unavailable');
    const body = await response.json() as { rates?: Record<string, number>; base?: string; base_code?: string };
    if (!body.rates || (body.base ?? body.base_code ?? 'USD') !== 'USD') throw new Error('Invalid FX feed');
    feed.cached = { rates: body.rates, fetchedAt: Date.now() };
  }
}
