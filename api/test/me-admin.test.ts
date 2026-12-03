import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import fastify from 'fastify';
import sensible from '@fastify/sensible';
import { getPool, runMigrations } from '@cheque/core';
import { loadEnv } from '@cheque/shared';
import { registerChequeRoutes } from '../src/cheque-service.js';

// The Admin button in the app follows this flag; it must be true only for real, active admins.
describe('GET /me admin flag', () => {
  const people = { plain: crypto.randomUUID(), admin: crypto.randomUUID(), disabled: crypto.randomUUID(), owner: crypto.randomUUID() };
  const mail = (id: string) => `Me-${id}@Example.com`;
  let current = '';
  const app = fastify();

  beforeAll(async () => {
    const pool = getPool();
    await runMigrations(pool);
    for (const id of Object.values(people)) await pool.query(`INSERT INTO users (id, email, name) VALUES ($1, $2, 'Me')`, [id, mail(id).toLowerCase()]);
    for (const [id, disabled] of [[people.admin, false], [people.disabled, true]] as const) {
      await pool.query(`INSERT INTO admin_users (id, identifier, name, role, disabled) VALUES ($1, $2, 'A', 'admin', $3)`, [crypto.randomUUID(), mail(id), disabled]);
    }
    await app.register(sensible);
    registerChequeRoutes({
      app,
      pool,
      env: { ...loadEnv(), SUPER_ADMIN_EMAIL: ` ${mail(people.owner)} ` },
      authService: { verifyAccessToken: () => ({ sub: current }) } as any,
      chainEnabled: false,
    });
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  it('is true for active admins and the owner only', async () => {
    const flags: Record<string, boolean> = {};
    for (const [who, id] of Object.entries(people)) {
      current = id;
      flags[who] = (await app.inject({ method: 'GET', url: '/me', headers: { authorization: 'Bearer x' } })).json().isAdmin;
    }
    expect(flags).toEqual({ plain: false, admin: true, disabled: false, owner: true });
  });
});
