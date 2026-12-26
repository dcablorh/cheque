import {
  Address, Asset, Contract, Keypair, Networks, Operation, StrKey, Transaction,
  TransactionBuilder, nativeToScVal, rpc, xdr,
} from '@stellar/stellar-sdk';

const endpoint = 'https://soroban-testnet.stellar.org';
const networkPassphrase = Networks.TESTNET;
const server = () => new rpc.Server(endpoint);
type Sign = (xdr: string, network: string) => Promise<string>;

export function units(amount: string) {
  if (!/^\d{1,10}(\.\d{1,7})?$/.test(amount)) throw new Error('Enter a USDC amount with up to seven decimals.');
  const [whole, part = ''] = amount.split('.');
  const n = BigInt(whole + part.padEnd(7, '0'));
  if (!n) throw new Error('Enter a positive amount.');
  return n;
}

export function blendOperation(pool: string, token: string, owner: string, amount: bigint, withdraw: boolean) {
  const account = new Address(owner).toScVal();
  const request = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('address'), val: new Address(token).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('amount'), val: nativeToScVal(amount, { type: 'i128' }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('request_type'), val: nativeToScVal(withdraw ? 1 : 0, { type: 'u32' }) }),
  ]);
  return new Contract(pool).call('submit', account, account, account, xdr.ScVal.scvVec([request]));
}

async function submit(tx: Transaction, sign: Sign) {
  const signed = TransactionBuilder.fromXDR(await sign(tx.toXDR(), networkPassphrase), networkPassphrase);
  if (!signed.hash().every((byte, i) => byte === tx.hash()[i])) throw new Error('Wallet returned a different transaction.');
  const connection = server();
  const sent = await connection.sendTransaction(signed);
  if (!['PENDING', 'DUPLICATE'].includes(sent.status)) throw new Error('Submission failed: ' + sent.status);
  for (let attempt = 0; attempt < 30; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const result = await connection.getTransaction(sent.hash);
    if (result.status === 'SUCCESS') return sent.hash;
    if (result.status === 'FAILED') throw new Error('Transaction failed: ' + sent.hash);
  }
  throw new Error('Confirmation pending. Check this hash before retrying: ' + sent.hash);
}

export async function moveReserve(pool: string, asset: { code: string; issuer: string }, owner: string,
  amount: string, withdraw: boolean, sign: Sign) {
  const connection = server();
  const token = new Asset(asset.code, asset.issuer).contractId(networkPassphrase);
  const op = blendOperation(pool, token, owner, units(amount), withdraw);
  const tx = new TransactionBuilder(await connection.getAccount(owner), { networkPassphrase, fee: '10000' })
    .addOperation(op).setTimeout(180).build();
  const prepared = await connection.prepareTransaction(tx);
  if (BigInt(prepared.fee) > BigInt(10000000)) throw new Error('Network fee exceeds 1 XLM.');
  return submit(prepared, sign);
}

export async function setupTestAccount(owner: string, asset: { code: string; issuer: string }, sign: Sign) {
  const lookup = await fetch('https://horizon-testnet.stellar.org/accounts/' + owner);
  if (lookup.status === 404) {
    const funded = await fetch('https://friendbot.stellar.org/?addr=' + encodeURIComponent(owner));
    if (!funded.ok) throw new Error('Test account funding failed. Try again later.');
  } else if (!lookup.ok) throw new Error('Could not read test account.');
  const tx = new TransactionBuilder(await server().getAccount(owner), { networkPassphrase, fee: '10000' })
    .addOperation(Operation.changeTrust({ asset: new Asset(asset.code, asset.issuer) })).setTimeout(180).build();
  return submit(tx, sign);
}

const challenge = () => crypto.getRandomValues(new Uint8Array(32));
const domain = new TextEncoder().encode('sencheq:stellar:testnet:signer:v1');

async function passkey(credential?: number[]) {
  const assertion = await navigator.credentials.get({ publicKey: {
    challenge: challenge(), userVerification: 'required',
    allowCredentials: credential ? [{ type: 'public-key', id: new Uint8Array(credential) }] : [],
    extensions: { prf: { eval: { first: domain } } } as AuthenticationExtensionsClientInputs,
  } }) as PublicKeyCredential | null;
  if (!assertion) throw new Error('Passkey cancelled.');
  const output = assertion.getClientExtensionResults() as { prf?: { results?: { first: ArrayBuffer } } };
  const bytes = output.prf?.results?.first;
  if (!bytes) throw new Error('This device needs a passkey with PRF support.');
  const seed = new Uint8Array(bytes);
  try {
    return { account: Keypair.fromSecret(StrKey.encodeEd25519SecretSeed(seed)), id: Array.from(new Uint8Array(assertion.rawId)) };
  } finally { seed.fill(0); }
}

export async function connectPasskey(create: boolean) {
  let credential: number[] | undefined;
  if (create) {
    const result = await navigator.credentials.create({ publicKey: {
      rp: { name: 'Sencheq testnet' },
      user: { id: challenge(), name: 'Sencheq testnet wallet', displayName: 'Sencheq testnet wallet' },
      challenge: challenge(), pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
    } }) as PublicKeyCredential | null;
    if (!result) throw new Error('Passkey creation cancelled.');
    credential = Array.from(new Uint8Array(result.rawId));
  }
  const { account, id } = await passkey(credential);
  localStorage.setItem('sencheq.passkey.' + account.publicKey(), JSON.stringify(id));
  return account.publicKey();
}

export async function signPasskey(owner: string, encoded: string, network: string) {
  if (network !== networkPassphrase) throw new Error('This passkey is for testnet only.');
  const tx = TransactionBuilder.fromXDR(encoded, network);
  if (!(tx instanceof Transaction) || tx.source !== owner || tx.operations.length !== 1 ||
      !['invokeHostFunction', 'changeTrust'].includes(tx.operations[0].type) || BigInt(tx.fee) > BigInt(10000000)) {
    throw new Error('Unexpected passkey transaction.');
  }
  const { account } = await passkey(JSON.parse(localStorage.getItem('sencheq.passkey.' + owner)!));
  if (account.publicKey() !== owner) throw new Error('The passkey belongs to another wallet.');
  tx.sign(account);
  return tx.toXDR();
}
