import crypto from 'node:crypto';
import type { Env } from '@cheque/shared';
import { logger } from '@cheque/shared';

export interface FonbnkQuote {
  minUsd?: number;
  maxUsd?: number;
  minLocalCurrency?: number;
  maxLocalCurrency?: number;
  exchangeRate?: number;
  raw: unknown;
}

export interface FonbnkOrder {
  orderId: string;
  depositAddress: string;
  memo?: string;
  memoType?: 'text' | 'id';
  status?: string;
  raw: unknown;
}

export class FonbnkClient {
  constructor(private readonly env: Env, private readonly fetchFn: typeof fetch = fetch) {}

  private get base(): string {
    return (this.env.FONBNK_API_BASE_URL || 'https://sandbox-api.fonbnk.com').replace(/\/$/, '');
  }

  private sign(method: string, path: string, body: string, timestamp: string): string {
    const secret = this.env.FONBNK_CLIENT_SECRET || '';
    return crypto.createHmac('sha256', secret).update(`${timestamp}${method.toUpperCase()}${path}${body}`).digest('hex');
  }

  private headers(method: string, path: string, body: string): Record<string, string> {
    const timestamp = Date.now().toString();
    return {
      'Content-Type': 'application/json',
      'x-client-id': this.env.FONBNK_CLIENT_ID || '',
      'x-timestamp': timestamp,
      'x-signature': this.sign(method, path, body, timestamp),
    };
  }

  async getOfframpQuote(params: {
    amountUsdc: number;
    countryIsoCode: string;
    paymentChannel: string;
    network: string;
    asset: string;
  }): Promise<FonbnkQuote> {
    const path = '/api/offramp/best-offer';
    const qs = new URLSearchParams({
      amount: String(params.amountUsdc),
      currency: 'usd',
      countryIsoCode: params.countryIsoCode,
      paymentChannel: params.paymentChannel,
      network: params.network,
      asset: params.asset,
    });
    const url = `${this.base}${path}?${qs.toString()}`;
    const res = await this.fetchFn(url, { headers: this.headers('GET', path, '') });
    if (!res.ok) throw new Error(`Fonbnk quote failed: ${res.status} ${await res.text()}`);
    const raw = await res.json();
    return { ...(raw as Record<string, unknown>), raw };
  }

  async createOfframpOrder(params: {
    chequeId: string;
    amountUsdc: number;
    phoneNumber: string;
    provider: string;
    recipientName?: string;
    userEmail?: string;
  }): Promise<FonbnkOrder> {
    const path = '/api/v2/order';
    const body = JSON.stringify({
      userEmail: params.userEmail || 'recipient@sencheq.com',
      userIp: '127.0.0.1',
      userCountryIsoCode: 'GH',
      deposit: { paymentChannel: 'crypto', currencyType: 'crypto', currencyCode: 'STELLAR_USDC', network: 'STELLAR', asset: 'USDC' },
      payout: { paymentChannel: 'mobile_money', currencyType: 'fiat', currencyCode: 'GHS', countryIsoCode: 'GH', amount: params.amountUsdc },
      fieldsToCreateOrder: { phoneNumber: params.phoneNumber, carrierCode: params.provider },
      orderParams: params.chequeId,
    });
    const res = await this.fetchFn(`${this.base}${path}`, { method: 'POST', headers: this.headers('POST', path, body), body });
    if (!res.ok) throw new Error(`Fonbnk create order failed: ${res.status} ${await res.text()}`);
    const raw = (await res.json()) as Record<string, unknown>;
    const order = (raw.order as Record<string, unknown>) || raw;
    const depositAddress =
      (order.toAddress as string) ||
      (order.depositAddress as string) ||
      (order.fromAddress as string) ||
      '';
    const memo = (order.memo as string) || (order.blockchainMemo as string) || undefined;
    const memoType = (order.memoType as 'text' | 'id') || 'text';
    const orderId = (order._id as string) || (order.id as string) || (raw.orderId as string) || '';
    return { orderId, depositAddress, memo, memoType, status: order.status as string | undefined, raw };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    const secret = this.env.FONBNK_WEBHOOK_SECRET || '';
    if (!secret) return true;
    // V2: x-signature header
    if (signatureHeader) {
      const expected = crypto.createHash('sha256').update(rawBody).update(crypto.createHash('sha256').update(secret, 'utf8').digest('hex')).digest('hex');
      try {
        return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
      } catch {
        return false;
      }
    }
    // V1: hash in body
    try {
      const parsed = JSON.parse(rawBody) as { data?: unknown; hash?: string };
      if (!parsed.hash || !parsed.data) return false;
      const expected = crypto.createHash('sha256').update(JSON.stringify(parsed.data)).update(crypto.createHash('sha256').update(secret, 'utf8').digest('hex')).digest('hex');
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parsed.hash));
    } catch {
      return false;
    }
  }
}
