'use server';

import { requireAdmin } from '@/lib/admin/guard';
import { adminApi } from '@/lib/admin/users-api';
import type { Giveaway, GiveawayList } from './types';

export type Result<T> = { ok: true; data: T } | { ok: false; message: string };

// Every action re-checks the role on the server; the API checks it again.
async function call<T>(path: string, method: string, body?: unknown): Promise<Result<T>> {
  const me = await requireAdmin('manage_giveaways');
  const res = await adminApi<T>(path, { method, body, actor: me.actor });
  return res.ok ? { ok: true, data: res.data } : { ok: false, message: res.message };
}

export async function listGiveaways() {
  return call<GiveawayList>('/admin/giveaways', 'GET');
}

export async function createGiveaway(input: { totalAmount: string; winners: number; expiryHours: number; message: string; funderAddress: string }) {
  return call<Giveaway>('/admin/giveaways', 'POST', input);
}

export async function prepareGiveawayTx(id: string, op: 'create' | 'cancel') {
  return call<{ xdr: string; networkPassphrase: string }>(`/admin/giveaways/${encodeURIComponent(id)}/tx/prepare`, 'POST', { op });
}

export async function submitGiveawayTx(id: string, op: 'create' | 'cancel', signedXdr: string) {
  return call<Giveaway>(`/admin/giveaways/${encodeURIComponent(id)}/tx/submit`, 'POST', { op, signedXdr });
}

export async function retryGiveawayPayouts(id: string) {
  return call<{ retried: number }>(`/admin/giveaways/${encodeURIComponent(id)}/retry`, 'POST', {});
}
