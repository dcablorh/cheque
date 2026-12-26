import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Networks, StrKey } from '@stellar/stellar-sdk';
import {
  ChainClient, keypairSigner, CircuitProver, StateEngine, deriveSk, deriveKeys,
  buildRegisterWitness, buildTransferWitness, buildWithdrawWitness,
  submitRegister, submitDeposit, submitMerge, submitTransfer, submitWithdraw, fetchEvents, auditTransfer,
} from 'stellar-confidential-token-sdk';
import { loadCircuit } from 'stellar-confidential-token-sdk/proving/artifacts';
import { JsonFileStore } from 'stellar-confidential-token-sdk/state/json-store';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error('Missing ' + name);
  return value;
}

function amount(value) {
  if (!/^\d{1,10}(\.\d{1,7})?$/.test(value)) throw new Error('Invalid token amount.');
  const [whole, part = ''] = value.split('.');
  const units = BigInt(whole + part.padEnd(7, '0'));
  if (units <= 0n) throw new Error('Amount must be positive.');
  return units;
}

const [command, input] = process.argv.slice(2);
const token = required('CT_TOKEN');
const contracts = { token, verifier: required('CT_VERIFIER'), auditor: required('CT_AUDITOR') };
if (!Object.values(contracts).every(id => StrKey.isValidContract(id))) throw new Error('Invalid testnet contract.');
const networkPassphrase = Networks.TESTNET;
const client = new ChainClient({ rpcUrl: 'https://soroban-testnet.stellar.org', networkPassphrase, contracts });
const fromLedger = Number(required('CT_FROM_LEDGER'));
if (!Number.isSafeInteger(fromLedger) || fromLedger <= 0) throw new Error('Set the first registration ledger.');

if (command === 'audit') {
  const auditor = BigInt(required('CT_AUDITOR_KEY'));
  const { events } = await fetchEvents(client, { startLedger: fromLedger });
  const audited = [];
  for (const event of events.filter(e => e.type === 'transfer')) {
    const result = auditTransfer(auditor, event);
    if (!result.channelsAgree) throw new Error('Auditor channels disagree.');
    audited.push({ hash: event.txHash, stroops: result.amount.toString() });
  }
  console.log(JSON.stringify(audited));
} else {
  await runHolder();
}

async function runHolder() {
  const signer = keypairSigner(required('CT_SIGNER_SECRET'), networkPassphrase);
  const owner = signer.publicKey;
  const root = required('CT_ROOT_HEX');
  if (!/^[0-9a-f]{64}$/i.test(root)) throw new Error('Use a persistent random 32-byte root.');
  const { sk, addrF } = deriveSk(Buffer.from(root, 'hex'), token, owner);
  const keys = deriveKeys(sk, addrF);
  const path = join(homedir(), '.sencheq', token, owner);
  await mkdir(path, { recursive: true, mode: 0o700 });
  const engine = new StateEngine({ client, address: owner, keys, fromLedger,
    store: new JsonFileStore(join(path, 'balances.json')) });
  if (command === 'merge') return console.log((await submitMerge(client, signer, owner)).hash);
  if (command === 'deposit') return console.log((await submitDeposit(client, signer, owner, owner, amount(input))).hash);
  if (!['register', 'withdraw', 'payroll'].includes(command)) throw new Error('Expected register, deposit, merge, payroll, withdraw or audit.');
  const prover = new CircuitProver(loadCircuit(command === 'payroll' ? 'transfer' : command));
  try {
    if (command === 'register') {
      const witness = buildRegisterWitness(keys, owner);
      const { proof } = await prover.prove(witness.inputs);
      console.log((await submitRegister(client, signer, owner, 0, witness, proof)).hash);
      return;
    }
    if (command === 'withdraw') {
      await engine.sync();
      const { v, r } = await engine.spendableForProof();
      const account = await client.confidentialBalance(owner);
      const units = amount(input);
      const witness = buildWithdrawWitness({ keys, v, r, amount: units, kAudS: await client.auditorKey(account.auditorId) });
      const { proof } = await prover.prove(witness.inputs);
      console.log((await submitWithdraw(client, signer, owner, owner, units, witness, proof)).hash);
      return;
    }
    const envelope = JSON.parse(await readFile(input, 'utf8'));
    const key = await crypto.subtle.importKey('raw', Buffer.from(required('CT_RUN_KEY'), 'base64'), 'AES-GCM', false, ['decrypt']);
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(envelope.iv, 'base64') },
      key, Buffer.from(envelope.data, 'base64'));
    const run = JSON.parse(new TextDecoder().decode(bytes));
    if (run.token !== token || run.owner !== owner || !Array.isArray(run.payments) || !run.payments.length ||
        run.payments.length > 250 || !/^[0-9a-f-]{36}$/.test(run.id)) throw new Error('Check the token, signer and run.');
    const recipients = new Set();
    for (const payment of run.payments) {
      if (!StrKey.isValidEd25519PublicKey(payment.address) || payment.address === owner || recipients.has(payment.address)) {
        throw new Error('Invalid or repeated recipient.');
      }
      recipients.add(payment.address);
      amount(payment.amount);
    }
    for (const payment of run.payments) {
      const ref = createHash('sha256').update(run.id + payment.address).digest('hex');
      const receipt = join(path, ref);
      const prior = await readFile(receipt, 'utf8').catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (prior === 'pending') throw new Error('Reconcile pending transaction before retrying: ' + ref);
      if (prior) { console.log(prior); continue; }
      await engine.sync();
      const { v, r } = await engine.spendableForProof();
      const sender = await client.confidentialBalance(owner);
      const recipient = await client.confidentialBalance(payment.address);
      const witness = buildTransferWitness({
        keys, v, r, amount: amount(payment.amount), pvkB: recipient.viewingPublicKey,
        kAudS: await client.auditorKey(sender.auditorId), kAudR: await client.auditorKey(recipient.auditorId),
      });
      const proof = await prover.prove(witness.inputs);
      if (!(await prover.verify(proof))) throw new Error('Proof verification failed.');
      await writeFile(receipt, 'pending', { flag: 'wx', mode: 0o600 });
      const result = await submitTransfer(client, signer, owner, payment.address, witness, proof.proof);
      await writeFile(receipt, result.hash);
      console.log(result.hash);
    }
  } finally { await prover.destroy(); }
}
