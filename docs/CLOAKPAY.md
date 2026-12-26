# CloakPay — Confidential B2B Payroll & Watch-Only Audit Desk

Status: slices 1 (contract + crypto core) and 2 (API + DB) are implemented.
The product keeps the Sencheq name and visual system, with a business-payroll focus.

## One-liner

Companies fund a Soroban USDC vault and publish payroll batches where individual
salaries are hidden behind on-chain Poseidon commitments. Employees claim USDC through
private links or passkeys with zero XLM gas. Accountants hold a read-only Auditor View
Key to verify total solvency and export tax-ready CSVs.

## Problem

Stellar's enterprise stablecoin blocker is public salary leakage. A plain Soroban
transfer exposes every salary to every block explorer, competitor and employee. Generic
mixers hide the money but break the compliance trail an employer needs (totals,
solvency proof, per-employee tax records). CloakPay keeps per-employee amounts private
while giving one designated auditor a scoped, read-only disclosure path.

## Actors

| Actor | Holds | Can do |
|---|---|---|
| Employer / payer | Treasury wallet or passkey, USDC | Create batch, commit salary ciphertexts, fund vault, cancel/refund |
| Employee / claimant | Private claim link or passkey, claim secret | Claim their single salary, no XLM gas |
| Auditor / accountant | Watch-only view key pair | Read totals, verify solvency, export CSV, never move funds |
| Chain observer | Public chain data | See batch count, commitments, total vault balance, claim nullifiers — not salaries |

## Core primitives

1. **Salary commitment** — for each row, the employer generates a random blinding
   `r` and publishes
   `C_i = sha256("sencheq:payroll:v1:commitment" || batch_id || employee_id_hash || amount_be16 || r_i)`
   to Soroban. The vault is funded with the public batch total `T = Σ salary_i`.
   SHA-256 is used because it is native on Soroban; a Poseidon variant can replace it
   behind the same interface when a ZK verifier is wired on-chain.
2. **Claim envelope** — a private link/passkey-derived key wraps `(salary_i, r_i,
   employee_id_hash)`. The claim call reveals `C_i` preimage to the contract and a
   one-time nullifier `N_i = Poseidon(r_i, claim_secret)`; the contract verifies the
   commitment, checks the nullifier is unused, and transfers USDC to the claim
   destination. Zero XLM gas via fee sponsorship (or a paymaster contract).
3. **Solvency** — the contract guarantees every commitment in a funded batch is
   claimable once. Auditor verifies `vault_balance ≥ Σ unclaimed commitments` by
   comparing on-chain totals and nullifier set.
4. **Auditor View Key** — a read-only asymmetric key. The employer encrypts each
   row's `(employee_id, salary, blinding)` to the auditor's public key and stores the
   ciphertext on IPFS or in the API. The auditor decrypts locally to produce tax CSVs
   and a signed solvency report; the view key cannot sign claims or move funds.
5. **Selective disclosure** — employee-level disclosure only with the view key.
   Public chain exposes aggregate totals and per-batch commitment roots.

## Architecture mapped to this repo

| Layer | Existing | CloakPay addition |
|---|---|---|
| Contract | `contract/cheque` Soroban escrow | New `contract/cloakpay` (or module): batches, commitments, nullifiers, vault, claim with sponsor |
| Crypto | — | Poseidon over BN254/BLS12-381 (Stellar native field: BN254), commitment + nullifier helpers in `packages/core/src/cloakpay` |
| API | `api/` Fastify | Batches, commitments, encrypted row blobs, auditor export, claim links |
| API DB | Postgres migrations in `packages/core` | `payroll_batches`, `payroll_rows`, `payroll_claims`, `auditor_keys` |
| Web app | `frontend/src/app/app/*` | `payroll` (batch builder), `audit` (watch-only desk), `claim` (gasless passkey claim) |
| Integration | `integrations/confidential` OpenZeppelin CT | Reuse where compatible; CloakPay's own commitment path is independent of CT if needed |
| Docs | `docs/*` | This file replaces the product direction; README rebrand to CloakPay |

## Screens

1. **Landing** — CloakPay positioning: confidential payroll on Stellar, auditor-ready.
2. **Payroll desk (`/app/payroll`)** — upload CSV or paste rows, preview total, encrypt
   rows to auditor key, publish batch, fund vault, download claim links.
3. **Claim page (`/c/[token]`)** — shows only the recipient's own amount after link
   unlock; one tap claim with passkey, sponsored fee.
4. **Auditor desk (`/app/audit`)** — enter watch-only view key; see batches with totals,
   vault balance, claimed vs unclaimed, solvency check, CSV export (tax-ready).
5. **Admin** — existing admin console unchanged where possible.

## Differentiators vs. generic mixer

- One claimable commitment per employee row, bound to a batch and a nullifier.
- Totals and vault solvency are public; individual amounts are not.
- Auditor disclosure is explicit, scoped and read-only, not a backdoor.
- Tax CSV export and solvency report are first-class outputs.

## Build order

- [x] 1. Crypto helpers (`packages/core/src/confidential.ts`) + `contract/payroll`
  (commitments, nullifiers, funded vault, one-time claim, expiry refund).
- [x] 2. API routes (`api/src/payroll-service.ts`) + payroll tables in
  `packages/core/src/migrations.ts`.
- [ ] 3. Payroll desk and claim flow with passkey + fee sponsorship.
- [ ] 4. Auditor desk with view key decrypt, solvency check, CSV export.
- [ ] 5. Landing/README copy updated for the business confidential-payroll focus
  (Sencheq name stays).

## Implemented API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/payroll/batches` | sender | Validate rows, build commitments, seal claim links, return them once |
| GET | `/api/payroll/batches` | sender | List own batches with claimed counts |
| GET | `/api/payroll/batches/:id` | sender | Batch + row commitment/claim status |
| POST | `/api/payroll/batches/:id/activate` | sender | Record the on-chain funding tx hash |
| GET | `/api/payroll/batches/:id/audit` | sender | Watch-only bundle with rows encrypted to the auditor key |
| POST | `/api/payroll/claim/:token` | link | Decrypt and return this employee's claim preimage |
| POST | `/api/payroll/claim/:token/complete` | link | Mark the row claimed after the on-chain tx |

## Open questions

- BN254 Poseidon parameters and verifier strategy on Soroban (native pairing vs. host
  functions available in current SDK).
- Passkey + fee sponsorship: smart wallet contract vs. launchtube-style sponsor.
- Where auditor-encrypted rows live (API DB vs. IPFS/Arweave) and retention policy.
- Whether to build on OpenZeppelin confidential token SDK (`integrations/confidential`)
  or a dedicated commitment contract.
