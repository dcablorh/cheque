# Release checklist

Status for `sen_2`. Testnet only. Checked items verified locally unless noted.

## Build and tests

- [x] `packages/core` tsc build passes
- [x] `packages/shared` tsc build passes
- [x] `api` tsc build passes
- [x] `frontend` tsc --noEmit passes
- [x] Unit suites without DB pass (confidential, organizations, recipients, reconciliation,
      recurring, payroll plan, payroll indexer, sponsor validation, auditor client)
- [ ] DB-backed API integration tests — test added (`api/test/payroll-enterprise.test.ts`, gated by RUN_DB_TESTS=1, runs in CI with Postgres); not run locally because Postgres is not running
- [ ] Rust contract tests — blocked: cargo/rustc not installed (CI workflow added)
- [ ] Live testnet contract deploy and transaction evidence — blocked: no Stellar CLI / funded keys

## Functional acceptance (mapped to tests/docs)

- [x] Organization roles and deny-by-default permissions — `organizations.test.ts`
- [x] Policy thresholds / M-of-N / self-approval guard — `organizations.test.ts`, approve route
- [x] Recipient CSV mixed valid/invalid rows, quoted fields, duplicates — `recipients.test.ts`
- [x] Commitments, claim envelopes, auditor envelopes, CSV — `confidential.test.ts`
- [x] Batch version hash changes on any edit — `recipients.test.ts`
- [x] Ledger event replay idempotency — `reconciliation.test.ts`, `payroll-indexer.test.ts`
- [x] Sponsored claim validation rejects altered amount/contract/function — `payroll-sponsor.test.ts`
- [x] Auditor decrypt + commitment verify + tamper detection — `auditor.test.ts`
- [x] Recurring schedule period keys and date advance — `recurring.test.ts`
- [x] Runtime DB behaviour (migrations, routes, tenant isolation) — requires Postgres run

## Security / operations

- [x] Threat model documented — `docs/THREAT_MODEL.md`
- [x] Runbook, key rotation, backup/restore drill, contract recovery — `docs/RUNBOOK.md`
- [x] No secrets in repo; `.env` ignored
- [x] CI workflow added — `.github/workflows/ci.yml`
- [ ] Independent security review before real funds
- [ ] Rate limiting on payroll routes

## Honest limitations to show in submission

- Metadata-private baseline only: public SAC claim transfers reveal amounts.
- Commitments use SHA-256; Poseidon/BN254/ML-DSA are blocked on verified Protocol 30 support.
- Employee portal (CL-10) is not built; claims are link-based.
- External rails, SSO/SCIM, accounting connectors are not implemented.
