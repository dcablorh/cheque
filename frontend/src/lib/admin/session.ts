/**
 * Admin session cookie, shared by middleware (Edge runtime) and server code (Node), so it only uses
 * Web Crypto. Cookie value: `<expiresAtSeconds>.<base64url HMAC-SHA256(expiresAt)>`.
 * Key: ADMIN_SESSION_SECRET, or (if unset) one derived from ADMIN_PASSWORD, so changing the
 * password signs everyone out. Nothing here is ever bundled for the browser.
 */
export const ADMIN_COOKIE = 'sencheq_admin';
export const SESSION_TTL_SECS = 60 * 60 * 8; // 8 hours

function b64url(buf: ArrayBuffer): string {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function secretMaterial(): string | null {
  const explicit = process.env.ADMIN_SESSION_SECRET;
  if (explicit && explicit.length >= 32) return explicit;
  const pw = process.env.ADMIN_PASSWORD;
  return pw ? `sencheq-admin-session:${pw}` : null;
}

async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}

/** Constant-time string compare (lengths leak, contents don't). */
export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function adminConfigured(): boolean {
  return !!process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 12;
}

export async function signSession(now = Math.floor(Date.now() / 1000)): Promise<string | null> {
  const secret = secretMaterial();
  if (!secret) return null;
  const exp = String(now + SESSION_TTL_SECS);
  return `${exp}.${await hmac(`admin:${exp}`, secret)}`;
}

export async function verifySession(value: string | undefined, now = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (!value || !adminConfigured()) return false;
  const secret = secretMaterial();
  if (!secret) return false;
  const [exp, sig] = value.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < now) return false;
  return timingSafeEqualStr(sig, await hmac(`admin:${exp}`, secret));
}

/** Compares a submitted password to ADMIN_PASSWORD via HMAC digests (constant time, equal lengths). */
export async function checkPassword(submitted: string): Promise<boolean> {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw || !adminConfigured()) return false;
  const k = 'sencheq-admin-password-check';
  return timingSafeEqualStr(await hmac(submitted, k), await hmac(pw, k));
}
