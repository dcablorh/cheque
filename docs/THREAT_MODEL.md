# Threat model and privacy model

Status: implemented controls reflect the code on `sen_2`; testnet only. Nothing here is a
compliance certification.

## What is public, encrypted and trusted

| Data | Where it lives | Visibility |
|---|---|---|
| Batch total, commitment root, commitment per row | Postgres + payroll vault contract | Public on-chain (contract) / org API |
| Employee reference, name, salary preimage | Encrypted claim envelope (key = claim token) and auditor envelope (key = X25519 view key) | Only claim-link holder and auditor (client-side decrypt) |
| Recipient metadata (name, destination) | `recipients` table sealed with `PAYROLL_DATA_KEY` (AES-256-GCM) | API decrypts for authorized org roles; server holds the key |
| Auditor private view key | Auditor device only | Never sent to API |
| Claim tokens | Hashed (`claim_token_hash`) for lookup; sealed copy in DB when `PAYROLL_DATA_KEY` is set | Returned once at batch creation; retrievable only by `batch.create` roles |
| Ledger events | `payroll_ledger_events` | Org roles with read access |
| Sponsor secret (`FEE_SOURCE_SECRET`) | API env | Server only; signs fee-bump outer transaction |

## Trust boundaries

1. **Browser** — untrusted input. Every mutation is authenticated and permission-checked. The
   auditor view key is used in-browser via WebCrypto and never transmitted.
2. **API** — holds DB credentials, `PAYROLL_DATA_KEY` and the sponsor key. It can decrypt
   recipient metadata and claim links, so a fully compromised API can read salaries. This is
   accepted for the testnet baseline; production should move claim-link distribution to
   client-side encryption and a KMS-backed key.
3. **Database** — stores commitments, sealed envelopes and metadata; a DB-only leak does not
   expose salaries or claim tokens without `PAYROLL_DATA_KEY` / claim links.
4. **Contract** — Soroban `PayrollVault` enforces commitment membership, one-time nullifiers,
   expiry refund and conservation of the vault balance. Contract authorization is independent
   of API authorization.
5. **Relayer** — sponsors only `claim` calls on the batch's vault with the exact preimage,
   destination is any valid Stellar account chosen by the claimant, fee capped at 1 XLM.
6. **Stellar RPC** — untrusted transport; only finalized ledger success is recorded as a claim
   receipt. Timeouts stay "pending" and never show success.

## Privacy limits (must not be overstated)

- **Metadata-private, not confidential settlement.** A claim calls a public SAC transfer and
  the amount becomes visible on-chain. Only unclaimed amounts and per-row values before
  disclosure are hidden.
- Commitments currently use SHA-256, not Poseidon. Swapping to Poseidon requires the verified
  Protocol 30 toolchain.
- Encrypted rows that were ever decrypted can be copied by the auditor; revoking access cannot
  erase copies.
- Salary figures never enter logs, notifications, analytics or audit metadata.

## Threats and mitigations

| Threat | Mitigation |
|---|---|
| Cross-tenant read/write | Membership lookup on every route; not-found for non-members; audit `DENIED` events. |
| Employee alters claim amount | Claim transaction is verified against the stored preimage; commitment check on-chain. |
| Double claim / replay | Nullifier per commitment in contract; `payroll_claims` unique nullifier; ledger event ingestion unique (network, tx, index). |
| Self-approval | Organization policy flag `self_approval_allowed`, default false; duplicate approver conflict. |
| Change after approval | Batch version + `batch_hash` bound to commitments and total; recipient destination change resets pending approvals. |
| Claims before funding | Claim routes require batch status `ACTIVE`, set only after funding intent confirmation with a tx hash. |
| Expired claim drain | Contract enforces `expires_at`; refund only after expiry and to the configured refund address. |
| Stolen claim link | Link is bearer by design; it yields only that employee's row; employer can rotate by reissuing a new batch. |
| Sponsor abuse | Only claim on the batch contract with matching preimage; fee cap; inner single-operation validation; sponsor key not exposed. |
| Tampered audit bundle | Auditor recomputes every commitment and the batch total locally; mismatch fails verification. |
| Indexer replay | Cursor table + idempotent ingestion; deterministic claim tally tested. |
| RPC outage | Request fails visibly, drafts/inputs preserved, pending tx hash shown instead of retry loops. |

## Residual risks / not done

- No rate limiting on new payroll routes yet.
- No CSRF token (API is bearer-token based; browser CSP not hardened).
- No KMS/managed-key rotation; `PAYROLL_DATA_KEY` is a static env secret.
- No independent security review before real funds.
