# Release checklist

Status for `sen_2`. Testnet only. Checked items verified on 2026-12-26.

## Build and tests

- [x] `packages/core` tsc build passes
- [x] `packages/shared` tsc build passes
- [x] `api` tsc build passes
- [x] `frontend` Next.js production build passes
- [x] Unit suites without DB pass (confidential, organizations, recipients, reconciliation,
      recurring, payroll plan, payroll indexer, sponsor validation, auditor client)
- [x] DB-backed API integration tests — `RUN_DB_TESTS=1 pnpm test` passes (36/36 files, 255/255 tests against PostgreSQL 17, including `api/test/payroll-enterprise.test.ts`)
- [x] Rust contract tests — `cargo test --workspace --manifest-path contract/Cargo.toml` passes (25/25: 21 cheque + 4 payroll including TS/Rust cross-language commitment vector)
- [x] Live testnet contract deploy and transaction evidence — `CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI` initialized with Circle Testnet USDC SAC; `create_batch`, direct `claim`, fee-bumped sponsored `claim`, and Soroban RPC `ledger-sync` verified on Testnet (see `docs/CONTRACTS.md`)

## Functional acceptance (mapped to tests/docs)

- [x] Organization roles and deny-by-default permissions — `organizations.test.ts`
- [x] Policy thresholds / M-of-N / self-approval guard — `organizations.test.ts`, `payroll-enterprise.test.ts`
- [x] Recipient CSV mixed valid/invalid rows, quoted fields, duplicates — `recipients.test.ts`
- [x] Commitments, claim envelopes, auditor envelopes, CSV — `confidential.test.ts`, `contract/payroll/src/test.rs`
- [x] Batch version hash changes on any edit — `recipients.test.ts`
- [x] Ledger event replay idempotency — `reconciliation.test.ts`, `payroll-indexer.test.ts`, live Testnet `ledger-sync`
- [x] Sponsored claim validation rejects altered amount/contract/function — `payroll-sponsor.test.ts`, live Testnet fee-bump
- [x] Auditor decrypt + commitment verify + tamper detection — `auditor.test.ts`
- [x] Recurring schedule period keys and date advance — `recurring.test.ts`, `payroll-enterprise.test.ts`
- [x] Runtime DB behaviour (migrations, routes, tenant isolation) — verified against PostgreSQL 17

## Security / operations

- [x] Threat model documented — `docs/THREAT_MODEL.md`
- [x] Runbook, key rotation, backup/restore drill, contract recovery — `docs/RUNBOOK.md`
- [x] No secrets in repo; `.env` ignored
- [x] CI workflow added — `.github/workflows/ci.yml`
- [x] Rate limiting on payroll routes — `api/src/app.ts` preHandler (`/payroll/claim/*`, `/organizations/*/payroll/*`, `/organizations/*/recipients/import`, `/employee/*`)
- [ ] Independent security review & KMS key storage before real funds

## Honest limitations to show in submission

- Metadata-private baseline only: public SAC claim transfers reveal amounts.
- Commitments use SHA-256; Poseidon/BN254/ML-DSA are blocked on verified Protocol 30 support.
- Direct vault funding in the UI records a tx hash after wallet submission; there is no client-side transaction builder for `create_batch` yet (CLI / `scripts/e2e-payroll-vault.ts` builds and submits it).
- Employee portal (`/app/employee`) matches rows by hashing the verified account email; rows keyed by another identifier will not appear there.
- External fiat rails, SSO/SCIM, accounting connectors, and KMS key rotation are not implemented.
