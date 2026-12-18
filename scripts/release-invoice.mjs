import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const token = process.env.SENCHEQ_APPROVAL;
const endpoint = new URL(process.env.SENCHEQ_API || 'http://localhost:3000/api/');
if (!['localhost', '127.0.0.1'].includes(endpoint.hostname) && endpoint.protocol !== 'https:') {
  throw new Error('Use HTTPS for remote agent requests.');
}
if (!token || !process.argv[2]) throw new Error('Provide SENCHEQ_APPROVAL and an approved invoice file path.');
const invoiceHash = createHash('sha256').update(await readFile(process.argv[2])).digest('hex');
if (process.env.VERIFIER_PROTOCOL || process.env.VERIFIER_URL) {
  const { verifyMilestone } = await import('../integrations/agent/verify.mjs');
  await verifyMilestone(invoiceHash);
}
const deadline = Date.now() + 3600000;
while (true) {
  const res = await fetch(new URL('agents/release', endpoint.href.replace(/\/?$/, '/')), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ invoiceHash }),
  });
  if (res.status === 200) {
    console.log('Released', (await res.json()).txHash);
    break;
  }
  if (![202, 503].includes(res.status) || Date.now() > deadline) {
    throw new Error('Agent release stopped. HTTP ' + res.status);
  }
  const { releaseAt } = await res.json();
  console.log('Awaiting release', releaseAt ?? 'pending confirmation');
  await wait(releaseAt ? Math.max(15000, Math.min(900000, Date.parse(releaseAt) - Date.now())) : 30000);
}
