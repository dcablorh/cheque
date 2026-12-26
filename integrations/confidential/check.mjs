import assert from 'node:assert/strict';
import { generateKeys, buildTransferWitness, CircuitProver, auditTransfer } from 'stellar-confidential-token-sdk';
import { loadCircuit } from 'stellar-confidential-token-sdk/proving/artifacts';

const sender = generateKeys(123n);
const recipient = generateKeys(123n);
const auditor = generateKeys(123n);
const transfer = buildTransferWitness({
  keys: sender, pvkB: recipient.PVK, v: 50000000n, r: 0n, amount: 17500000n,
  kAudR: auditor.Y, kAudS: auditor.Y,
});
assert.equal(transfer.next.v, 32500000n);
const audit = auditTransfer(auditor.sk, transfer.payload);
assert.equal(audit.amount, 17500000n);
assert.equal(audit.channelsAgree, true);
console.log('Confidential balance and auditor channels agree.');
const prover = new CircuitProver(loadCircuit('transfer'));
try {
  const proof = await prover.prove(transfer.inputs);
  assert.ok(await prover.verify(proof));
  console.log('Transfer proof verified.');
} finally {
  await prover.destroy();
}
