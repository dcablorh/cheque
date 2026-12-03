import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';

const TOKEN = 'test-admin-token-' + crypto.randomBytes(16).toString('hex');
process.env.ADMIN_API_TOKEN = TOKEN;

import { buildApp } from '../src/app.js';
import { getPool, generateClaimToken } from '@cheque/core';

describe('Admin API (/api/admin/*)', () => {
  let app: FastifyInstance;
  const wallet = 'G' + crypto.randomBytes(20).toString('hex').toUpperCase().slice(0, 55).padEnd(55, 'A');
  const payee = 'G' + 'B'.repeat(55);

  beforeAll(async () => {
    const bundle = await buildApp();
    app = bundle.app;
    await app.ready();
    const pool = getPool();
    const userId = crypto.randomUUID();
    const chequeId = crypto.randomUUID();
    const { claimTokenHash, publicCode } = generateClaimToken();
    await pool.query(`INSERT INTO users (id, email, name) VALUES ($1, $2, 'Admin Test')`, [userId, `admin-${userId}@example.com`]);
    await pool.query(
      `INSERT INTO cheques (id, public_code, claim_token_hash, sender_id, payee_name, face_amount_minor, fee_minor,
          state, expires_at, corridor, currency, funder_address, usdc_amount_stroops)
       VALUES ($1,$2,$3,$4,'Ama',10000,100,'SETTLED',NOW() + INTERVAL '1 day','GH','GHS',$5, 64500000)`,
      [chequeId, publicCode, claimTokenHash, userId, wallet],
    );
    // Only fees whose payment is confirmed on-chain count as booked.
    await pool.query(`UPDATE cheques SET fee_tx_hash = $2 WHERE id = $1`, [chequeId, crypto.randomBytes(32).toString('hex')]);
    await pool.query(
      `INSERT INTO ledger_entries (tx_id, account, credit_minor, cheque_id, currency, description)
       VALUES ($1, 'fees', 100, $2, 'GHS', 'test fee')`,
      [crypto.randomUUID(), chequeId],
    );
    const dest = await pool.query(
      `INSERT INTO destinations (cheque_id, type, account_ref, chain) VALUES ($1, 'USDC', $2, 'stellar') RETURNING id`,
      [chequeId, payee],
    );
    await pool.query(
      `INSERT INTO payouts (cheque_id, destination_id, status, idempotency_key, amount_minor, dest_chain)
       VALUES ($1, $2, 'CONFIRMED', $3, 10000, 'stellar')`,
      [chequeId, dest.rows[0].id, crypto.randomUUID()],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects requests without the admin token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/overview' });
    expect(res.statusCode).toBe(401);
    const wrong = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { authorization: 'Bearer nope' } });
    expect(wrong.statusCode).toBe(401);
  });

  it('returns live DB aggregates for the overview', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/overview', headers: { authorization: `Bearer ${TOKEN}` } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body.feeBps).toBeTypeOf('number');
    expect(body.states.find((s: { state: string }) => s.state === 'SETTLED').count).toBeGreaterThanOrEqual(1);
    expect(Number(body.feesBooked.find((f: { currency: string }) => f.currency === 'GHS').minor)).toBeGreaterThanOrEqual(100);
    expect(body.users.total).toBeGreaterThanOrEqual(1);
    expect(body.payouts.some((p: { chain: string }) => p.chain === 'stellar')).toBe(true);
  });

  it('returns app records for a wallet as sender and as recipient', async () => {
    const sent = await app.inject({ method: 'GET', url: `/api/admin/wallets/${wallet}`, headers: { authorization: `Bearer ${TOKEN}` } });
    expect(sent.statusCode).toBe(200);
    expect(sent.json().cheques[0].direction).toBe('sent');
    expect(sent.json().linkedSenderEmails[0]).toMatch(/@example.com$/);
    const recv = await app.inject({ method: 'GET', url: `/api/admin/wallets/${payee}`, headers: { authorization: `Bearer ${TOKEN}` } });
    expect(recv.json().cheques.some((c: { direction: string }) => c.direction === 'received')).toBe(true);
  });

  it('lists recent cheques', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/cheques?limit=5', headers: { authorization: `Bearer ${TOKEN}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json().cheques.length).toBeGreaterThanOrEqual(1);
  });
});
