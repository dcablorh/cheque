import { authed } from './api';

const LINKS_KEY = 'cheque.links.v1';
export const readLinks = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(LINKS_KEY) ?? '{}');
  } catch {
    return {};
  }
};
export const saveLink = (id: string, url: string) => {
  try {
    localStorage.setItem(LINKS_KEY, JSON.stringify({ ...readLinks(), [id]: url }));
  } catch {
    /* storage unavailable */
  }
};

/** prepare -> wallet signs -> submit, for a deposit ('create', fee included) or a cancel. */
export async function runWalletTx(
  id: string,
  op: 'create' | 'cancel',
  sign: (xdr: string, networkPassphrase: string) => Promise<string>
) {
  const prep = await authed<{ xdr: string; networkPassphrase: string }>(`/cheques/${id}/tx/prepare`, {
    method: 'POST',
    body: JSON.stringify({ op }),
  });
  const signedXdr = await sign(prep.xdr, prep.networkPassphrase);
  return authed<{ state: string; txHash: string }>(`/cheques/${id}/tx/submit`, {
    method: 'POST',
    body: JSON.stringify({ op, signedXdr }),
  });
}
