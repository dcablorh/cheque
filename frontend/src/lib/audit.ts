const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, n => String.fromCharCode(n)).join(''));
const decode = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export async function sealReport(report: unknown) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(report));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return {
    file: JSON.stringify({ version: 1, iv: encode(iv), data: encode(new Uint8Array(encrypted)) }),
    viewingKey: encode(new Uint8Array(await crypto.subtle.exportKey('raw', key))),
  };
}

export async function openReport(file: string, viewingKey: string) {
  const { version, iv, data } = JSON.parse(file);
  if (version !== 1) throw new Error('Unsupported report');
  const key = await crypto.subtle.importKey('raw', decode(viewingKey.trim()), 'AES-GCM', false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, key, decode(data));
  return JSON.stringify(JSON.parse(new TextDecoder().decode(decrypted)), null, 2);
}
