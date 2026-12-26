# Build status ledger

Last updated: 2026-12-26. Branch `sen_2`. Testnet-first. Handoff log: **[HANDOFF.md](HANDOFF.md)**.

| ID | Requirement | Priority | Status | Evidence / blockers |
|---|---|---|---|---|
| CL-01 | Organization, membership roles, treasury workspace | P0 | Verified (API + UI + DB) | `api/src/organization-service.ts`, `frontend/src/components/OrganizationDesk.tsx`, `/app/organization`. Unit + Postgres integration tests pass (`RUN_DB_TESTS=1`). |
| CL-02 | Recipient directory + CSV import | P0 | Verified (API + UI + DB) | `parseRecipientCsv` + `/organizations/:orgId/recipients/*` with sealed metadata (`PAYROLL_DATA_KEY`). `/app/recipients` import screen shows row errors and directory. |
| CL-03 | Payroll composer (integer units, immutable approved version) | P0 | Partial (API + UI verified; spreadsheet view optional) | Org-scoped batch create/submit/revise hash (`computeBatchVersionHash`) + commitments + `PAYROLL_VAULT_CONTRACT_ID` env default. |
| CL-04 | Approval policies (thresholds, M-of-N, invalidation) | P0 | Verified (API + DB) | Policy routes + `payroll_approvals` with version/hash binding, self-approval guard (403), duplicate decision conflict (409). Tested end-to-end against Postgres. |
| CL-05 | Batch vault commitments, nullifiers, expiry | P0 | Verified on Stellar Testnet | `contract/payroll` compiled (`wasm32v1-none`, 24 KB), 4/4 Rust tests pass (including cross-language TS/Rust SHA-256 vector), deployed & initialized with Circle USDC SAC at `CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI`. |
| CL-06 | Claim portal, one-time claim + bounded fee sponsorship | P0 | Verified on Stellar Testnet | `/payroll/claim/[token]` + `/api/payroll/claim/:token/sponsor` (cap 1 XLM, verifies preimage/contract/function). Live Testnet evidence: `create_batch` `78ca6f9b...d936` (ledger 6445269), direct `claim` `16dad76f...31a` (ledger 6445270), fee-bumped sponsored `claim` `2806a5fb...af06` (ledger 6445271). |
| CL-07 | Privacy model, metadata-private labeling | P0 | Verified (SHA-256 baseline) | SHA-256 commitments + encrypted off-chain rows; public SAC transfers honestly labeled metadata-private. Poseidon/BN254/ML-DSA remain blocked on verified Protocol 30 tooling. |
| CL-08 | Auditor workspace (read-only decrypt, verify, export) | P0 | Verified (client-side) | `/app/audit` decrypts rows in-browser (WebCrypto X25519 + HKDF + AES-GCM), recomputes commitments locally, flags tampering, exports CSV. No private view key leaves browser. |
| CL-09 | Reconciliation + resumable Soroban indexer | P0 | Verified on Stellar Testnet | `POST .../ledger-sync` auto-starts from `fund_tx_hash` ledger, decodes live SDK v17 ScVal events, ingests `batch_new` + `pay_claim` + `pay_refund`. Live Testnet sync verified: `ingested: 3, totalClaimedStroops: "20000000"`, replay returns `ingested: 0, duplicates: 3`. |
| CL-10 | Employee portal | P1 | Verified (API + UI + DB) | `/app/employee` lists rows matching the verified account email hash, with claim status and private claim links. |
| CL-11 | Recurring payroll | P1 | Verified (API + tick + UI + DB) | `payroll_schedules` + `payroll_schedule_runs` unique period key; draft-only batches; once-per-period idempotency verified against Postgres. |
| CL-12 | Accounting exports / webhooks | P1 | Partial | Tax-ready CSV export implemented; external accounting connectors/webhooks not built. |
| CL-13 | Recovery / off-ramp | P1 | Partial | Contract `refund` after expiry verified in unit tests; no live fiat off-ramp partner yet. |
| CL-12b | Funding intents + confirmation | P0 | Verified (API + DB + Testnet) | Idempotent intent creation and tx-hash confirmation; batch becomes `ACTIVE` only after confirmation. |
| CL-14 | SSO/SCIM/retention | P2 | Blocked | No verified IdP/partner. |
| Phase 6 | Security review, runbooks, CI, rate limits, release checklist | — | Done (Testnet) | `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/RELEASE_CHECKLIST.md`, `.github/workflows/ci.yml`, payroll route rate limits in `api/src/app.ts`. Independent review & KMS still required before real funds. |
| P0-Stellar | Poseidon commitments (CAP-75) | P0 | Blocked | Requires verified Protocol 30 SDK host support. SHA-256 baseline in use. |
| P0-Stellar | Scoped approval credentials (CAP-71) + passkey claim | P0 | Blocked | Not implemented; existing passkey treasury flow untouched. |
| P1-Stellar | BN254 proof verifier | P1 | Blocked | No reviewed circuit/verifier. |
| P1-Stellar | ML-DSA approval pilot | P1 | Blocked | Not verified. |

## Verified checks (2026-12-26)

- `cargo test --workspace --manifest-path contract/Cargo.toml`: **25/25 pass** (21 cheque + 4 payroll, including Rust/TS cross-language vector).
- `cargo build --release --target wasm32v1-none --manifest-path contract/Cargo.toml -p payroll-contract`: **pass** (24 KB WASM).
- `RUN_DB_TESTS=1 pnpm test` (with PostgreSQL 17): **36/36 test files, 255/255 tests pass** (including `api/test/payroll-enterprise.test.ts`).
- `pnpm build` (all packages + `api` + `frontend` Next.js production build): **pass**.
- Live Stellar Testnet E2E (`scripts/e2e-payroll-vault.ts`): **pass** — deployed `CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI`, funded 2.00 Circle Testnet USDC batch, executed direct claim + fee-bumped sponsored claim, and synced all 3 contract events via Soroban RPC indexer with replay idempotency verified.
