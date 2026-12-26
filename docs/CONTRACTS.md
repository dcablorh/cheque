# Contract ABI — confidential payroll vault

Contract crate: `contract/payroll` (Soroban SDK 22.0.0). Network: Stellar testnet.
Existing `contract/cheque` is unchanged.

## Commitment hashing (v1, SHA-256)

```
commitment = sha256("sencheq:payroll:v1:commitment"
                    || batch_id(32)
                    || employee_ref_hash(32)
                    || amount_be16
                    || blinding(32))
nullifier  = sha256("sencheq:payroll:v1:nullifier" || commitment)
```

Mirrored in `packages/core/src/confidential.ts`. Test vector sync between TS and Rust is verified by a shared fixed test vector in both `packages/core/test/confidential.test.ts` and `contract/payroll/src/test.rs`.

## State

- `Batch { funder, refund_to, total, claimed_total, row_count, expires_at, closed }`
- Storage keys: `Token`, `Batch(batch_id)`, `Commit(batch_id, commitment)`,
  `Claimed(batch_id, nullifier)`.

## Entry points

| ABI | Authorization | Rules |
|---|---|---|
| `init(token)` | first caller once | Stores the SAC token address. |
| `create_batch(funder, batch_id, refund_to, commitments, total, expires_at)` | `funder` | `total > 0`, 1..=500 rows, future expiry, unique batch id, no duplicate commitments; transfers `total` into the vault. |
| `claim(batch_id, employee_ref_hash, amount, blinding, to)` | `to` | Batch open and unexpired; commitment matches; nullifier unused; `claimed_total + amount <= total`; marks nullifier then transfers. Emits `pay_claim`. |
| `refund(batch_id, caller)` | `caller` (funder or refund_to) | Only after expiry and not closed; transfers remaining balance; emits `pay_refund`. |
| `get_batch(batch_id)` | none | Read-only batch view. |
| `commitment_of(batch_id, employee_ref_hash, amount, blinding)` | none | Recomputes the commitment for client verification. |
| `has_claimed(batch_id, commitment)` | none | Checks the nullifier set. |
| `token()` | none | SAC token address. |

## Known limits

- Claiming reveals `amount` in the transaction and event. Public SAC transfers expose
  amounts, so this is a **metadata-private** baseline, not confidential settlement.
- No protocol-level approval credentials yet; org approval policy is enforced off-chain in
  the API and should be bound to the funded batch by the approver before funding.
- No ZK verifier; BN254/Poseidon integration is future work.

## Live Stellar Testnet deployment (verified 2026-12-26)

| Field | Value |
|---|---|
| Network | Stellar Testnet (`Test SDF Network ; September 2015`) |
| Payroll Vault Contract ID | `CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI` |
| WASM Hash | `f1fbf77f76852a4793df087e10f3380a0162f62c5cdb39ba446a177527d87577` (24 KB, `wasm32v1-none`) |
| Initialized Token (Circle USDC SAC) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |
| Deployer | `GBPHYCOEZSDSPXSSSQRYYAICAGCVYCFZFI2GJTT5IZBFZ6OOYQ5LW33X` |

### Measured Testnet transactions

| Step | Tx Hash | Ledger | Fee Charged (stroops) |
|---|---|---|---|
| WASM upload | [`bd0ef19d...1335`](https://stellar.expert/explorer/testnet/tx/bd0ef19d0a44f79d83f167cb25b1a8113ab6a7d9e2c61cc2e464067e153d1335) | `6445189` | `18,822,152` |
| Contract deploy | [`fcf6e59c...b8c`](https://stellar.expert/explorer/testnet/tx/fcf6e59c50a091aca3e15b6f307e4d041668dfbf0a2a712b254f185a35800b8c) | `6445190` | `14,878` |
| `init(USDC SAC)` | [`79795f86...3daa`](https://stellar.expert/explorer/testnet/tx/79795f866e4d6e31e8f83fbae2f2455fb99f47446108e7a019b5f74ba7903daa) | `6445191` | `75,082,042` |
| `create_batch` (2 rows, 2.00 USDC) | [`78ca6f9b...d936`](https://stellar.expert/explorer/testnet/tx/78ca6f9b98aa0056c06560b84fd5b41337b3febe1e1d0ffcb828d8d72b75d936) | `6445269` | `390,564` |
| Direct `claim` (1.00 USDC) | [`16dad76f...31a`](https://stellar.expert/explorer/testnet/tx/16dad76f5d927cb41ec8932ecbe78f7e8a6e24d3b644ca008590c94dc2ecb31a) | `6445270` | `96,653` |
| Sponsored fee-bump `claim` (1.00 USDC) | [`2806a5fb...af06`](https://stellar.expert/explorer/testnet/tx/2806a5fb66b3456e48e40a5163c67847b91b9ccb793e356d4656ef58059faf06) | `6445271` | `96,753` |

Reproduce end-to-end on Testnet with `pnpm exec tsx scripts/e2e-payroll-vault.ts`.
