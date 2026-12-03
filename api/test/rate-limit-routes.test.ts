import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { buildApp } from '../src/app.js';

// The limits were once written against paths without the /api prefix and never fired.
describe('rate limits on the real routes', () => {
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  const ip = () => `198.51.100.${crypto.randomInt(1, 250)}`;

  beforeAll(async () => {
    app = (await buildApp()).app;
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  const hit = (forwardedFor: string) =>
    app.inject({ method: 'POST', url: '/api/claim/nope/otp/send', headers: { 'x-forwarded-for': forwardedFor }, payload: {} });

  it('limits claim codes per visitor, and forged earlier addresses do not help', async () => {
    const visitor = ip();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await hit(`10.1.1.${i}, ${visitor}`)).statusCode);
    expect(codes.slice(0, 10)).not.toContain(429);
    expect(codes.slice(10)).toEqual([429, 429]);
    expect((await hit('203.0.113.200')).statusCode).not.toBe(429);
  });

  it('limits sign-in code checks', async () => {
    const visitor = '192.0.2.55';
    let last = 0;
    for (let i = 0; i < 21; i++) {
      last = (await app.inject({ method: 'POST', url: '/api/auth/email/otp/verify', headers: { 'x-forwarded-for': visitor }, payload: {} })).statusCode;
    }
    expect(last).toBe(429);
  });
});
