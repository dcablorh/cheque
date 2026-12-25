# Build status ledger

Last updated: 2026-12-24. Branch `sen_2`. Testnet-first. Remaining work for the next developer: **[HANDOFF.md](HANDOFF.md)**.

| ID | Requirement | Priority | Status | Evidence / blockers |
|---|---|---|---|---|
| CL-01 | Organization, membership roles, treasury workspace | P0 | Implemented (API + UI), DB test blocked | `api/src/organization-service.ts`, `frontend/src/components/OrganizationDesk.tsx`, `/app/organization`. Unit tests pass; Postgres-backed route tests blocked here. Wallet balance stays in existing Treasury. |
| CL-02 | Recipient directory + CSV import | P0 | Implemented (API + UI), DB test blocked | `parseRecipientCsv` + `/organizations/:orgId/recipients/*` with sealed metadata (`PAYROLL_DATA_KEY`). `/app/recipients` import screen shows row errors and directory. |
| CL-03 | Payroll composer (integer units, immutable approved version) | P0 | Partial | Org-scoped batch create/submit/revise hash (`computeBatchVersionHash`) + existing commitments. Spreadsheet UI pending. |
| CL-04 | Approval policies (thresholds, M-of-N, invalidation) | P0 | Implemented (API), DB test blocked | Policy routes + `payroll_approvals` with version/hash binding, self-approval guard, duplicate decision conflict. |
| CL-05 | Batch vault commitments, nullifiers, expiry | P0 | Implemented (unverified on-chain) | `contract/payroll` written; Rust tests not run (no cargo). |
| CL-06 | Claim portal, one-time claim | P0 | Implemented (testnet flow), live evidence pending | `/payroll/claim/[token]` connects wallet, signs the Soroban `claim`, supports bounded fee sponsorship (`/payroll/claim/:token/sponsor`, cap 1 XLM, verifies exact preimage/contract/function) with direct-submit fallback, records receipt. Validation tests pass; live tx not run. |
| CL-07 | Privacy model, metadata-private labeling | P0 | Partial | SHA-256 commitments + encrypted off-chain rows; public SAC transfers labeled metadata-private. Poseidon blocked. |
| CL-08 | Auditor workspace (read-only decrypt, verify, export) | P0 | Implemented (client-side) | `/app/audit` Auditor workspace decrypts rows in-browser (WebCrypto X25519 + HKDF + AES-GCM), recomputes commitments locally, flags tampering, exports CSV. View key generator in batch composer. Round-trip test passes; no key leaves browser. |
| CL-09 | Reconciliation | P0 | Partial | API reconciliation + ledger event ingestion + resumable Soroban RPC indexer (`POST .../ledger-sync`, cursor table, `/internal/tick` hook, UI Sync ledger). Event decoder unit-tested with synthetic XDR; live testnet sync pending contract deployment. |
| CL-10 | Employee portal | P1 | Implemented (API + UI), DB test blocked | `/app/employee` My pay lists rows whose hashed employee reference matches the verified account email, with claim status and private claim links. |
| CL-11 | Recurring payroll | P1 | Implemented (API + tick + UI), DB test blocked | `payroll_schedules` + `payroll_schedule_runs` unique period key; draft-only batches; `/app/batches` schedule controls. Unit tests pass. |
| CL-12 | Accounting exports / webhooks | P1 | Partial | CSV generator in core; connectors later. |
| CL-13 | Recovery / off-ramp | P1 | Partial | Contract refund after expiry; no fiat partner. |
| CL-12b | Funding intents + confirmation | P0 | Implemented (API), DB test blocked | Idempotent intent creation and tx-hash confirmation; batch becomes ACTIVE only after confirmation. |
| CL-14 | SSO/SCIM/retention | P2 | Blocked | No verified IdP/partner. |
| Phase 6 | Security review, runbooks, CI, release checklist | — | Done (docs/CI) | `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/RELEASE_CHECKLIST.md`, `.github/workflows/ci.yml`. Independent review still required before real funds. |
| P0-Stellar | Poseidon commitments (CAP-75) | P0 | Blocked | No Rust toolchain / SDK 30 verified. SHA-256 fallback in use. |
| P0-Stellar | Scoped approval credentials (CAP-71) + passkey claim | P0 | Blocked | Not implemented; existing passkey treasury flow untouched. |
| P1-Stellar | BN254 proof verifier | P1 | Blocked | No reviewed circuit/verifier. |
| P1-Stellar | ML-DSA approval pilot | P1 | Blocked | Not verified. |

## Verified checks this session

- `tsc` packages/core: pass.
- `tsc` api: pass.
- Vitest payroll/confidential suites: 11/11 pass.
- Rust contract tests: not run (cargo missing).
- DB-backed API integration tests: not run (Postgres down).
