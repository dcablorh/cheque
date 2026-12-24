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

Mirrored in `packages/core/src/confidential.ts`. Test vector sync between TS and Rust is
covered by unit tests on each side (Rust tests exist but could not be run here).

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
