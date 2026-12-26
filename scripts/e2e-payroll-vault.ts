
import crypto from 'node:crypto';
import {
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import { buildApp } from '../api/src/app.js';
import { generateAuditorKeyPair } from '@cheque/core';

const RPC_URL = 'https://soroban-testnet.stellar.org';
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const VAULT_ID = process.env.PAYROLL_VAULT_CONTRACT_ID ?? 'CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI';
const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const USDC_SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const USDC_ASSET = new Asset('USDC', USDC_ISSUER);

const horizon = new Horizon.Server(HORIZON_URL);
const soroban = new rpc.Server(RPC_URL);

async function fund(kp: Keypair, label: string) {
  const r = await fetch('https://friendbot.stellar.org/?addr=' + kp.publicKey());
  if (!r.ok) throw new Error('Friendbot failed for ' + label + ': ' + r.status);
  console.log('Funded', label, kp.publicKey());
}

async function addUsdcTrustline(kp: Keypair, label: string) {
  const acct = await horizon.loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(acct, { fee: '10000', networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: USDC_ASSET }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  await horizon.submitTransaction(tx);
  console.log('Trustline added for', label);
}

async function buyTestnetUsdc(kp: Keypair, amountUsdc: string) {
  const acct = await horizon.loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(acct, { fee: '10000', networkPassphrase: Networks.TESTNET })
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: '500',
        destination: kp.publicKey(),
        destAsset: USDC_ASSET,
        destAmount: amountUsdc,
        path: [],
      }),
    )
    .setTimeout(60)
    .build();
  tx.sign(kp);
  const res = await horizon.submitTransaction(tx);
  console.log('Bought', amountUsdc, 'USDC on Testnet SDEX, tx:', res.hash);
}

async function sendSorobanTx(kp: Keypair, op: xdr.Operation) {
  const acct = await soroban.getAccount(kp.publicKey());
  const built = new TransactionBuilder(acct, { fee: '100000', networkPassphrase: Networks.TESTNET })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const prepared = await soroban.prepareTransaction(built);
  prepared.sign(kp);
  const sent = await soroban.sendTransaction(prepared);
  if (!['PENDING', 'DUPLICATE'].includes(sent.status)) {
    throw new Error('sendTransaction failed: ' + JSON.stringify(sent));
  }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const res = await soroban.getTransaction(sent.hash);
    if (res.status === 'SUCCESS') return { txHash: sent.hash, ledger: res.ledger };
    if (res.status === 'FAILED') throw new Error('Soroban tx failed: ' + sent.hash);
  }
  throw new Error('Timed out waiting for ' + sent.hash);
}

async function buildSignedClaimXdr(kp: Keypair, claim: {
  vaultContract: string;
  batchIdHex: string;
  employeeRefHashHex: string;
  amountStroops: string;
  blindingHex: string;
}) {
  const acct = await soroban.getAccount(kp.publicKey());
  const contract = new Contract(claim.vaultContract);
  const op = contract.call(
    'claim',
    xdr.ScVal.scvBytes(Buffer.from(claim.batchIdHex, 'hex')),
    xdr.ScVal.scvBytes(Buffer.from(claim.employeeRefHashHex, 'hex')),
    nativeToScVal(BigInt(claim.amountStroops), { type: 'i128' }),
    xdr.ScVal.scvBytes(Buffer.from(claim.blindingHex, 'hex')),
    new Address(kp.publicKey()).toScVal(),
  );
  const built = new TransactionBuilder(acct, { fee: '100000', networkPassphrase: Networks.TESTNET })
    .addOperation(op)
    .setTimeout(180)
    .build();
  const prepared = await soroban.prepareTransaction(built);
  prepared.sign(kp);
  return prepared.toXDR();
}

async function txDetails(hash: string) {
  const r = await fetch(HORIZON_URL + '/transactions/' + hash);
  const j = (await r.json()) as { ledger?: number; fee_charged?: string; successful?: boolean; source_account?: string };
  return { hash, ledger: j.ledger, fee_charged_stroops: j.fee_charged, successful: j.successful, source: j.source_account };
}

async function main() {
  const funder = Keypair.random();
  const empDirect = Keypair.random();
  const empSponsored = Keypair.random();
  const feeSponsor = Keypair.random();

  await Promise.all([
    fund(funder, 'funder'),
    fund(empDirect, 'empDirect'),
    fund(empSponsored, 'empSponsored'),
    fund(feeSponsor, 'feeSponsor'),
  ]);

  await Promise.all([
    addUsdcTrustline(funder, 'funder'),
    addUsdcTrustline(empDirect, 'empDirect'),
    addUsdcTrustline(empSponsored, 'empSponsored'),
  ]);

  await buyTestnetUsdc(funder, '3.0000000');

  process.env.DATABASE_URL = 'postgresql://cheque_user:cheque_pass@127.0.0.1:5432/cheque_test';
  process.env.PAYROLL_DATA_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.FEE_SOURCE_SECRET = feeSponsor.secret();
  process.env.STELLAR_SOROBAN_RPC_URL = RPC_URL;
  process.env.STELLAR_NETWORK_PASSPHRASE = Networks.TESTNET;

  const server = await buildApp();
  const app = server.app;
  await app.ready();

  async function signIn(email: string): Promise<string> {
    const r1 = await app.inject({ method: 'POST', url: '/api/auth/email/otp/request', payload: { email } });
    if (r1.statusCode !== 200) throw new Error('otp request failed: ' + r1.body);
    const sent = server.outboundEmail.filter((m: { to: string }) => m.to === email).at(-1);
    const otp = sent.text.match(/\b\d{6}\b/)![0];
    const r2 = await app.inject({ method: 'POST', url: '/api/auth/email/otp/verify', payload: { email, otp, name: 'Testnet User' } });
    if (r2.statusCode !== 200) throw new Error('otp verify failed: ' + r2.body);
    return r2.json().accessToken;
  }

  const suffix = crypto.randomBytes(4).toString('hex');
  const ownerToken = await signIn('owner-live-' + suffix + '@example.com');
  const approverToken = await signIn('approver-live-' + suffix + '@example.com');
  const auth = (t: string) => ({ authorization: 'Bearer ' + t });

  const orgRes = await app.inject({ method: 'POST', url: '/api/organizations', headers: auth(ownerToken), payload: { name: 'Live Orbit ' + suffix } });
  const orgId = orgRes.json().organization.id;

  const invRes = await app.inject({ method: 'POST', url: '/api/organizations/' + orgId + '/invitations', headers: auth(ownerToken), payload: { email: 'approver-live-' + suffix + '@example.com', role: 'APPROVER' } });
  await app.inject({ method: 'POST', url: '/api/organizations/' + orgId + '/invitations/accept', headers: auth(approverToken), payload: { token: invRes.json().invitation.token } });

  const auditor = generateAuditorKeyPair();
  const expiresAt = new Date(Date.now() + 7 * 86_400_000);
  const expiresAtUnix = Math.floor(expiresAt.getTime() / 1000);

  const batchRes = await app.inject({
    method: 'POST',
    url: '/api/organizations/' + orgId + '/payroll/batches',
    headers: auth(ownerToken),
    payload: {
      label: 'Full Orbit Live Verification ' + suffix,
      tokenContract: USDC_SAC,
      vaultContract: VAULT_ID,
      auditorPublicKey: auditor.publicKeyHex,
      expiresAt: expiresAt.toISOString(),
      rows: [
        { employeeRef: 'direct-' + suffix + '@example.com', employeeName: 'Direct Employee', amount: '1.00' },
        { employeeRef: 'sponsored-' + suffix + '@example.com', employeeName: 'Sponsored Employee', amount: '1.00' },
      ],
    },
  });
  if (batchRes.statusCode !== 201) throw new Error('batch create failed: ' + batchRes.body);
  const created = batchRes.json();
  const batchId = created.batch.id;
  const batchIdHex = created.batch.batchIdHex;
  const token0 = created.rows[0].claimLink.split('/').pop();
  const token1 = created.rows[1].claimLink.split('/').pop();
  const commitments = created.rows.map((r: { commitmentHex: string }) => xdr.ScVal.scvBytes(Buffer.from(r.commitmentHex, 'hex')));

  await app.inject({ method: 'POST', url: '/api/organizations/' + orgId + '/payroll/batches/' + batchId + '/submit', headers: auth(ownerToken), payload: {} });
  await app.inject({ method: 'POST', url: '/api/organizations/' + orgId + '/payroll/batches/' + batchId + '/approve', headers: auth(approverToken), payload: { decision: 'APPROVED' } });
  const intentRes = await app.inject({ method: 'POST', url: '/api/organizations/' + orgId + '/payroll/batches/' + batchId + '/funding-intents', headers: auth(ownerToken), payload: {} });
  const intentId = intentRes.json().fundingIntent.id;

  // On-chain create_batch
  const vault = new Contract(VAULT_ID);
  const createOp = vault.call(
    'create_batch',
    new Address(funder.publicKey()).toScVal(),
    xdr.ScVal.scvBytes(Buffer.from(batchIdHex, 'hex')),
    new Address(funder.publicKey()).toScVal(),
    xdr.ScVal.scvVec(commitments),
    nativeToScVal(20_000_000n, { type: 'i128' }), // 2.00 USDC
    nativeToScVal(BigInt(expiresAtUnix), { type: 'u64' }),
  );
  const createTx = await sendSorobanTx(funder, createOp);
  console.log('create_batch on-chain SUCCESS:', createTx);

  const confirmRes = await app.inject({
    method: 'POST',
    url: '/api/organizations/' + orgId + '/payroll/batches/' + batchId + '/funding-intents/' + intentId + '/confirm',
    headers: auth(ownerToken),
    payload: { txHash: createTx.txHash },
  });
  if (confirmRes.statusCode !== 200) throw new Error('confirm failed: ' + confirmRes.body);

  // 1. Direct claim (Row 0)
  const c0 = (await app.inject({ method: 'POST', url: '/api/payroll/claim/' + token0, payload: {} })).json();
  const directOp = vault.call(
    'claim',
    xdr.ScVal.scvBytes(Buffer.from(c0.batchIdHex, 'hex')),
    xdr.ScVal.scvBytes(Buffer.from(c0.employeeRefHashHex, 'hex')),
    nativeToScVal(BigInt(c0.amountStroops), { type: 'i128' }),
    xdr.ScVal.scvBytes(Buffer.from(c0.blindingHex, 'hex')),
    new Address(empDirect.publicKey()).toScVal(),
  );
  const directTx = await sendSorobanTx(empDirect, directOp);
  console.log('Direct claim on-chain SUCCESS:', directTx);
  await app.inject({ method: 'POST', url: '/api/payroll/claim/' + token0 + '/complete', payload: { txHash: directTx.txHash } });

  // 2. Sponsored claim (Row 1 — fee-bump via /sponsor)
  const c1 = (await app.inject({ method: 'POST', url: '/api/payroll/claim/' + token1, payload: {} })).json();
  const signedXdr = await buildSignedClaimXdr(empSponsored, c1);
  const sponsorRes = await app.inject({
    method: 'POST',
    url: '/api/payroll/claim/' + token1 + '/sponsor',
    payload: { signedXdr },
  });
  console.log('Sponsored claim API status:', sponsorRes.statusCode, sponsorRes.body);
  if (sponsorRes.statusCode !== 200) throw new Error('Sponsored claim failed: ' + sponsorRes.body);
  const sponsorTxHash = sponsorRes.json().txHash;
  await app.inject({ method: 'POST', url: '/api/payroll/claim/' + token1 + '/complete', payload: { txHash: sponsorTxHash } });

  // 3. Live Soroban ledger-sync!
  const syncRes = await app.inject({
    method: 'POST',
    url: '/api/organizations/' + orgId + '/payroll/batches/' + batchId + '/ledger-sync',
    headers: auth(ownerToken),
    payload: { startLedger: Math.max(1, (createTx.ledger ?? 1) - 5) },
  });
  console.log('Ledger-sync API status:', syncRes.statusCode, syncRes.body);

  // 4. Fetch Horizon details for all 6 txs
  const allHashes = {
    upload: 'bd0ef19d0a44f79d83f167cb25b1a8113ab6a7d9e2c61cc2e464067e153d1335',
    deploy: 'fcf6e59c50a091aca3e15b6f307e4d041668dfbf0a2a712b254f185a35800b8c',
    init: '79795f866e4d6e31e8f83fbae2f2455fb99f47446108e7a019b5f74ba7903daa',
    createBatch: createTx.txHash,
    directClaim: directTx.txHash,
    sponsoredClaim: sponsorTxHash,
  };
  const details: Record<string, unknown> = {};
  for (const [k, h] of Object.entries(allHashes)) {
    details[k] = await txDetails(h);
  }
  console.log('=== MEASURED TESTNET EVIDENCE ===');
  console.log(JSON.stringify({
    vaultContractId: VAULT_ID,
    usdcSac: USDC_SAC,
    batchIdHex,
    funder: funder.publicKey(),
    empDirect: empDirect.publicKey(),
    empSponsored: empSponsored.publicKey(),
    feeSponsor: feeSponsor.publicKey(),
    ledgerSync: syncRes.json(),
    txs: details,
  }, null, 2));

  await app.close();
  process.exit(0);
}

main().catch((e) => {
  console.error('E2E FAILED:', e);
  process.exit(1);
});
