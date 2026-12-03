/**
 * Admin session cookie, shared by middleware (Edge runtime) and server code (Node), so it only uses
 * Web Crypto. Cookie value: `<base64url JSON {id, ep, exp}>.<base64url HMAC-SHA256>`.
 *  - id: admin_users id, or "env" for the environment-configured super admin
 *  - ep: the account's session epoch; bumped on disable, role change and password reset, which
 *        ends every older session at the next request
 * Role and name are NOT stored in the cookie: they are looked up fresh on every request.
 * Key: ADMIN_SESSION_SECRET (32+), else derived from SUPER_ADMIN_PASSWORD / ADMIN_PASSWORD.
 * Nothing here is ever bundled for the browser.
 */
export const ADMIN_COOKIE = 'sencheq_admin';
export const SESSION_TTL_SECS = 60 * 60 * 8; // 8 hours

export interface SessionClaims {
  id: string;
  ep: number;
  exp: number;
}

function b64urlBytes(buf: ArrayBuffer | Uint8Array): string {
  let s = '';
  for (const b of buf instanceof Uint8Array ? buf : new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const b64urlText = (t: string) => b64urlBytes(new TextEncoder().encode(t));
function fromB64urlText(v: string): string {
  const pad = v.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((v.length + 3) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(pad), (c) => c.charCodeAt(0)));
}

export interface EnvSuperAdmin {
  /** Sign-in name (an email, or "owner" for the legacy ADMIN_PASSWORD fallback). */
  identifier: string;
  password: string;
  name: string;
  /** True when it comes from the legacy ADMIN_PASSWORD (any blank/"owner" identifier works). */
  legacy: boolean;
}

/** The break-glass super admin from the environment, so there is never a lockout. */
export function envSuperAdmins(): EnvSuperAdmin[] {
  const out: EnvSuperAdmin[] = [];
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const pw = process.env.SUPER_ADMIN_PASSWORD;
  if (email && pw && pw.length >= 12) out.push({ identifier: email, password: pw, name: process.env.SUPER_ADMIN_NAME?.trim() || email, legacy: false });
  const legacy = process.env.ADMIN_PASSWORD;
  if (legacy && legacy.length >= 12) out.push({ identifier: 'owner', password: legacy, name: 'Owner', legacy: true });
  return out;
}

export function backendConfigured(): boolean {
  return !!process.env.ADMIN_API_URL && !!process.env.ADMIN_API_TOKEN;
}

function secretMaterial(): string | null {
  const explicit = process.env.ADMIN_SESSION_SECRET;
  if (explicit && explicit.length >= 32) return explicit;
  const env = envSuperAdmins()[0];
  return env ? `sencheq-admin-session:${env.password}` : null;
}

export function adminConfigured(): boolean {
  return envSuperAdmins().length > 0 || (backendConfigured() && !!secretMaterial());
}

async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64urlBytes(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}

/** Constant-time string compare (lengths leak, contents don't). */
export function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signSession(id: string, ep: number, now = Math.floor(Date.now() / 1000)): Promise<string | null> {
  const secret = secretMaterial();
  if (!secret) return null;
  const payload = b64urlText(JSON.stringify({ id, ep, exp: now + SESSION_TTL_SECS } satisfies SessionClaims));
  return `${payload}.${await hmac(`admin-session:${payload}`, secret)}`;
}

export async function verifySession(value: string | undefined, now = Math.floor(Date.now() / 1000)): Promise<SessionClaims | null> {
  if (!value) return null;
  const secret = secretMaterial();
  if (!secret) return null;
  const [payload, sig] = value.split('.');
  if (!payload || !sig) return null;
  if (!timingSafeEqualStr(sig, await hmac(`admin-session:${payload}`, secret))) return null;
  try {
    const c = JSON.parse(fromB64urlText(payload)) as SessionClaims;
    if (typeof c.id !== 'string' || typeof c.ep !== 'number' || typeof c.exp !== 'number' || c.exp < now) return null;
    return c;
  } catch {
    return null;
  }
}

/** Does this sign-in match the environment super admin? Compares HMAC digests (constant time). */
export async function matchEnvLogin(identifier: string, password: string): Promise<EnvSuperAdmin | null> {
  const id = identifier.trim().toLowerCase();
  const k = 'sencheq-admin-password-check';
  for (const a of envSuperAdmins()) {
    const idOk = a.legacy ? id === '' || id === 'owner' : id === a.identifier;
    const pwOk = timingSafeEqualStr(await hmac(password, k), await hmac(a.password, k));
    if (idOk && pwOk) return a;
  }
  return null;
}
