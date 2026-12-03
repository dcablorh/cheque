import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminConfigured, matchEnvLogin, signSession, verifySession } from '../src/lib/admin/session';
import { can } from '../src/lib/admin/roles';

const saved = { ...process.env };
beforeEach(() => {
  delete process.env.ADMIN_PASSWORD;
  process.env.SUPER_ADMIN_EMAIL = 'Boss@Sencheq.com';
  process.env.SUPER_ADMIN_PASSWORD = 'correct horse battery staple';
  delete process.env.ADMIN_SESSION_SECRET;
});
afterEach(() => {
  process.env = { ...saved };
});

describe('admin session cookie', () => {
  it('round-trips id and epoch', async () => {
    const v = await signSession('abc', 3);
    expect(await verifySession(v!)).toMatchObject({ id: 'abc', ep: 3 });
  });
  it('rejects tampering, expiry and a different key', async () => {
    const now = Math.floor(Date.now() / 1000);
    const v = (await signSession('abc', 1, now))!;
    const [p, s] = v.split('.');
    const forged = Buffer.from(JSON.stringify({ id: 'env', ep: 0, exp: now + 999999 })).toString('base64url');
    expect(await verifySession(`${forged}.${s}`)).toBeNull();
    expect(await verifySession(`${p}.${s.slice(0, -2)}xx`)).toBeNull();
    expect(await verifySession(v, now + 60 * 60 * 9)).toBeNull();
    process.env.ADMIN_SESSION_SECRET = 'x'.repeat(40);
    expect(await verifySession(v)).toBeNull();
    expect(await verifySession(undefined)).toBeNull();
    expect(await verifySession('garbage')).toBeNull();
  });
  it('is not configured without any credentials', async () => {
    delete process.env.SUPER_ADMIN_EMAIL;
    delete process.env.SUPER_ADMIN_PASSWORD;
    delete process.env.ADMIN_API_URL;
    expect(adminConfigured()).toBe(false);
    expect(await signSession('a', 0)).toBeNull();
  });
});

describe('environment super admin', () => {
  it('matches email case-insensitively with the right password only', async () => {
    expect(await matchEnvLogin(' boss@sencheq.com ', 'correct horse battery staple')).toBeTruthy();
    expect(await matchEnvLogin('boss@sencheq.com', 'wrong password here!')).toBeNull();
    expect(await matchEnvLogin('other@sencheq.com', 'correct horse battery staple')).toBeNull();
    expect(await matchEnvLogin('', 'correct horse battery staple')).toBeNull();
  });
  it('legacy ADMIN_PASSWORD works with a blank identifier', async () => {
    delete process.env.SUPER_ADMIN_EMAIL;
    delete process.env.SUPER_ADMIN_PASSWORD;
    process.env.ADMIN_PASSWORD = 'legacy-password-123';
    expect(await matchEnvLogin('', 'legacy-password-123')).toBeTruthy();
    expect(await matchEnvLogin('owner', 'legacy-password-123')).toBeTruthy();
    expect(await matchEnvLogin('', 'nope-nope-nope-nope')).toBeNull();
  });
  it('ignores passwords shorter than 12 characters', async () => {
    process.env.SUPER_ADMIN_PASSWORD = 'short';
    expect(await matchEnvLogin('boss@sencheq.com', 'short')).toBeNull();
  });
});

describe('role capabilities', () => {
  it('only super admins manage admins; viewers cannot see system or records', () => {
    expect(can('super_admin', 'manage_admins')).toBe(true);
    expect(can('admin', 'manage_admins')).toBe(false);
    expect(can('viewer', 'manage_admins')).toBe(false);
    expect(can('admin', 'view_system')).toBe(true);
    expect(can('viewer', 'view_system')).toBe(false);
    expect(can('viewer', 'view_wallet_records')).toBe(false);
    expect(can('viewer', 'view_dashboard')).toBe(true);
    expect(can(undefined, 'view_dashboard')).toBe(false);
  });
});
