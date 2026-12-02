import 'server-only';

/**
 * Server-only admin configuration. Everything here is read from process.env at request time and is
 * never sent to the browser (no NEXT_PUBLIC_ prefix). Defaults point at the live testnet deployment
 * recorded in render.yaml / docs/NETWORK.md, so the dashboard works with only ADMIN_PASSWORD set.
 */
const DEFAULT_CONTRACT = 'CDEVYL76NJ4HCI5JC57W5WIKKZYL6WTQHQXRGNNOIWEF3OENWD7Z5H3O';

const DEFAULT_LABELS: Record<string, string> = {
  GC7NESFNIKPLWIYW2APKFSEXX54GXTFBNALMJ73LPJZGYKMIIIB3WYST: 'Sencheq settlement (cross-chain)',
  GAYSXQKLWK7ZD4BMA3BAQPUF5LOSGNINMCKBWZ7WYD262XBAICKQ7JD7: 'Sencheq platform funding',
};

function list(v: string | undefined): string[] {
  return (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function adminConfig() {
  const network = (process.env.ADMIN_STELLAR_NETWORK ?? process.env.STELLAR_NETWORK ?? 'TESTNET').toUpperCase() === 'PUBLIC'
    ? 'PUBLIC'
    : 'TESTNET';
  const testnet = network === 'TESTNET';
  const contracts = list(process.env.ADMIN_CONTRACT_IDS ?? process.env.CHEQUE_CONTRACT_ID);
  const labels: Record<string, string> = { ...DEFAULT_LABELS };
  // ADMIN_WALLET_LABELS="GABC...=Treasury,GDEF...=Ops"
  for (const pair of list(process.env.ADMIN_WALLET_LABELS)) {
    const [addr, ...rest] = pair.split('=');
    if (addr && rest.length) labels[addr.trim()] = rest.join('=').trim();
  }
  const indexer = process.env.ADMIN_EVENTS_INDEXER_URL ?? `https://api.stellar.expert/explorer/${testnet ? 'testnet' : 'public'}`;
  return {
    network,
    contracts: contracts.length ? contracts : [DEFAULT_CONTRACT],
    rpcUrl: process.env.STELLAR_SOROBAN_RPC_URL ?? (testnet ? 'https://soroban-testnet.stellar.org' : 'https://mainnet.sorobanrpc.com'),
    horizonUrl: process.env.STELLAR_HORIZON_URL ?? (testnet ? 'https://horizon-testnet.stellar.org' : 'https://horizon.stellar.org'),
    /** Full-history event indexer. RPC only keeps ~7 days of events; set to "off" to use RPC alone. */
    indexerUrl: indexer === 'off' ? null : indexer.replace(/\/$/, ''),
    usdcSac: process.env.USDC_SAC_CONTRACT_ID ?? 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
    usdcIssuer: process.env.USDC_ISSUER_ADDRESS ?? 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    labels,
    /** Optional: the Sencheq API (e.g. https://cheque-api-xxxx.onrender.com/api) for off-chain metrics. */
    backendUrl: process.env.ADMIN_API_URL?.replace(/\/$/, '') ?? null,
    backendToken: process.env.ADMIN_API_TOKEN ?? null,
  };
}

export type AdminConfig = ReturnType<typeof adminConfig>;

export function explorer(network: string) {
  const base = `https://stellar.expert/explorer/${network === 'PUBLIC' ? 'public' : 'testnet'}`;
  return {
    tx: (hash: string) => `${base}/tx/${hash}`,
    op: (toid: string) => `${base}/op/${toid}`,
    account: (addr: string) => `${base}/${addr.startsWith('C') ? 'contract' : 'account'}/${addr}`,
    contract: (id: string) => `${base}/contract/${id}`,
  };
}
