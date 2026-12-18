import { Mppx, stellar } from '@stellar/mpp/charge/client';
import { USDC_SAC_TESTNET } from '@stellar/mpp';
import { x402Client } from '@x402/core/client';
import { createEd25519Signer } from '@x402/stellar';
import { ExactStellarScheme } from '@x402/stellar/exact/client';
import { wrapFetchWithPayment } from '@x402/fetch';

const network = 'stellar:testnet';

export function permitted(request, recipient, limit) {
  return request.network === network && request.asset === USDC_SAC_TESTNET &&
    !!recipient && request.payTo === recipient && /^\d+$/.test(request.amount) &&
    BigInt(request.amount) > 0n && BigInt(request.amount) <= limit;
}

export async function verifyMilestone(invoiceHash) {
  const { VERIFIER_URL, VERIFIER_PAYEE, VERIFIER_MAX_STROOPS, VERIFIER_SECRET, VERIFIER_PROTOCOL } = process.env;
  const url = new URL(VERIFIER_URL);
  if (url.protocol !== 'https:' || !VERIFIER_SECRET || !VERIFIER_PAYEE || !/^\d+$/.test(VERIFIER_MAX_STROOPS)) {
    throw new Error('Configure an HTTPS verifier, dedicated testnet signer, payee and fee cap.');
  }
  url.searchParams.set('invoiceHash', invoiceHash);
  const limit = BigInt(VERIFIER_MAX_STROOPS);
  let paidFetch;
  if (VERIFIER_PROTOCOL === 'x402') {
    const signer = createEd25519Signer(VERIFIER_SECRET, network);
    const client = new x402Client().register(network, new ExactStellarScheme(signer));
    client.registerPolicy((version, quotes) => quotes.filter(q =>
      version === 2 && q.scheme === 'exact' && permitted(q, VERIFIER_PAYEE, limit)));
    paidFetch = wrapFetchWithPayment(fetch, client);
  } else if (VERIFIER_PROTOCOL === 'mpp') {
    const client = Mppx.create({
      polyfill: false,
      methods: [stellar.charge({ secretKey: VERIFIER_SECRET, mode: 'pull' })],
      async onChallenge(challenge, helpers) {
        const request = challenge.request;
        if (!permitted({ network: request.methodDetails?.network, asset: request.currency,
          payTo: request.recipient, amount: request.amount }, VERIFIER_PAYEE, limit)) {
          throw new Error('Verifier payment is outside the configured policy.');
        }
        return helpers.createCredential();
      },
    });
    paidFetch = client.fetch;
  } else throw new Error('Choose x402 or mpp.');
  const response = await paidFetch(url.toString(), { redirect: 'error', signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error('Verification failed. HTTP ' + response.status);
  const result = await response.json();
  if (result.invoiceHash !== invoiceHash || result.approved !== true) throw new Error('Invoice was not approved by the verifier.');
}
