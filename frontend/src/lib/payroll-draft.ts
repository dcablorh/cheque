import { session } from './api';

const random = () => crypto.getRandomValues(new Uint8Array(32));
const encoder = new TextEncoder();

function account() {
  const email = session.get()?.email;
  if (!email) throw new Error('Sign in again to access your draft.');
  return 'sencheq.payroll.draft.' + email.toLowerCase();
}

type Draft = { raw: string; memo: string; code: string };
type Stored = { credential: number[]; iv: number[]; ciphertext: number[] };

async function unlock(id: number[], owner: string) {
  const extensions = { prf: { eval: { first: encoder.encode(owner) } } };
  const result = await navigator.credentials.get({ publicKey: {
    challenge: random(),
    allowCredentials: [{ type: 'public-key', id: new Uint8Array(id) }],
    userVerification: 'required',
    extensions: extensions as AuthenticationExtensionsClientInputs,
  } }) as PublicKeyCredential | null;
  const output = result?.getClientExtensionResults() as { prf?: { results?: { first: ArrayBuffer } } };
  const secret = output?.prf?.results?.first;
  if (!secret) throw new Error('Choose a passkey that supports encrypted storage (PRF).');
  return crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function saveDraft(draft: Draft) {
  const owner = account();
  const previous = localStorage.getItem(owner);
  let credential: number[];
  if (previous) {
    credential = JSON.parse(previous).credential;
  } else {
    const passkey = await navigator.credentials.create({ publicKey: {
      rp: { name: 'Sencheq payroll' },
      user: { id: random(), name: session.get()!.email, displayName: 'Payroll drafts' },
      challenge: random(),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { userVerification: 'required', residentKey: 'required' },
      extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
    } }) as PublicKeyCredential | null;
    if (!passkey) throw new Error('Passkey creation cancelled.');
    credential = Array.from(new Uint8Array(passkey.rawId));
  }
  const key = await unlock(credential, owner);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify(draft));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  localStorage.setItem(owner, JSON.stringify({
    credential, iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)),
  }));
}

export async function loadDraft(): Promise<Draft> {
  const owner = account();
  const value = localStorage.getItem(owner);
  if (!value) throw new Error('No draft saved for this account on this browser.');
  const stored: Stored = JSON.parse(value);
  const key = await unlock(stored.credential, owner);
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(stored.iv) },
    key, new Uint8Array(stored.ciphertext));
  return JSON.parse(new TextDecoder().decode(bytes));
}
