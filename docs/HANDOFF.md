# Handoff — what is done, what to continue

Branch: `sen_2` (pushed to `origin/sen_2`, latest `a2b624a` + this doc).
Status ledger: `docs/BUILD_STATUS.md`. Release gate: `docs/RELEASE_CHECKLIST.md`.

## Already implemented (do not redo)

- Phase 0 docs: `INTEGRATION_MAP.md`, `ADR/0001`, `COMPATIBILITY.md`, `STELLAR_2026.md`, `CONTRACTS.md`.
- Phase 1: organizations, memberships, roles, invitations, policies, audit trail
  (`api/src/organization-service.ts`, `packages/core/src/organizations.ts`).
- Phase 2: recipients CSV + sealed metadata, payroll batches, approvals, funding intents,
  reconciliation, ledger event ingestion, resumable Soroban indexer, recurring schedules,
  bounded fee sponsor (`api/src/enterprise-payroll-service.ts`, `recurring-service.ts`,
  `payroll-indexer.ts`, `payroll-sponsor.ts`, `employee-service.ts`).
- Phase 3 UI in existing Sencheq workspace: `/app/organization`, `/app/recipients`,
  `/app/batches`, `/app/employee`, `/app/audit` (client-side auditor decrypt),
  `/payroll/claim/[token]` (wallet claim + sponsor fallback).
- Contract: `contract/payroll` (SHA-256 commitments, nullifiers, funded vault, claim,
  expiry refund). Not compiled locally.
- Phase 6 docs: `THREAT_MODEL.md`, `RUNBOOK.md`, `ARCHITECTURE.md`, `DEMO.md`, CI workflow.

## How to run / verify locally

```bash
corepack enable && corepack prepare pnpm@10.13.1 --activate
pnpm install --frozen-lockfile
docker compose up -d                     # Postgres + Redis
cp .env.example .env                     # add PAYROLL_DATA_KEY (64 hex) + FEE_SOURCE_SECRET
pnpm --filter @cheque/shared build && pnpm --filter @cheque/core build
pnpm dev                                 # API :3001, web :3100
pnpm test                                # or targeted suites below
```

Targeted unit suites (no DB required):

```bash
pnpm exec vitest run packages/core/test/confidential.test.ts \
  packages/core/test/organizations.test.ts packages/core/test/recipients.test.ts \
  packages/core/test/reconciliation.test.ts packages/core/test/recurring.test.ts \
  api/test/payroll.test.ts api/test/payroll-indexer.test.ts \
  api/test/payroll-sponsor.test.ts frontend/test/auditor.test.ts
```

DB integration test (requires Postgres):

```bash
RUN_DB_TESTS=1 DATABASE_URL=postgresql://... PAYROLL_DATA_KEY=<64hex> \
  pnpm exec vitest run api/test/payroll-enterprise.test.ts
```

Contract tests / deploy (requires Rust + Stellar CLI):

```bash
cargo test --workspace --manifest-path contract/Cargo.toml
pnpm build:contract
pnpm deploy:contract        # see docs/CONTRACTS.md and scripts/
```

## Completed on 2026-12-26 (handoff execution)

- **#1 DB integration tests:** Fixed `payroll_batches.status` width (`VARCHAR(16)` -> `VARCHAR(24)`), explicit Postgres parameter casts in batch approval SQL, and DB-level duplicate tracking in `payroll-indexer.ts` + `enterprise-payroll-service.ts`. `RUN_DB_TESTS=1 pnpm test` passes **36/36 test files (255/255 tests)** on PostgreSQL 17.
- **#2 Contract compile + Testnet deploy:** Fixed 3 Soroban SDK 22 issues in `contract/payroll/src/lib.rs` (`Hash<32>::into()`, `Symbol::new(&env, "pay_refund")`), added cross-language TS/Rust commitment vector test (**25/25 cargo tests pass**), built `payroll_contract.wasm` (24 KB), deployed & initialized with Circle Testnet USDC SAC at `CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI`, and wired `PAYROLL_VAULT_CONTRACT_ID` default.
- **#3 Live Testnet claim + fee sponsorship + indexer sync:** Verified `create_batch` (`78ca6f9b...d936`), direct `claim` (`16dad76f...31a`), fee-bumped sponsored `claim` (`2806a5fb...af06`), and live Soroban RPC `ledger-sync` (fixed SDK v17 ScVal decoding and `fund_tx_hash` starting ledger; ingested all 3 events with replay idempotency). Reproducible via `scripts/e2e-payroll-vault.ts`.
- **#5 Rate limiting:** Added preHandler rate limits on remaining payroll read/write routes in `api/src/app.ts`.

## Remaining work — in priority order

### 1. Run DB-backed integration tests and fix whatever they reveal
- Start Postgres, set `RUN_DB_TESTS=1` and run `api/test/payroll-enterprise.test.ts`.
- It has never executed; expect small SQL/route mismatches (e.g. column/constraint
  issues) and fix them. Also run the existing `api/test/*.test.ts` suites.
- Verify migrations apply cleanly on an existing Sencheq database (additive, idempotent).

### 2. Compile and deploy `contract/payroll` on testnet
- No Rust toolchain was available, so `contract/payroll` was never compiled.
- Run `cargo test --workspace --manifest-path contract/Cargo.toml`; fix any SDK 22 API
  issues in `contract/payroll/src/lib.rs` and `test.rs`.
- Deploy to testnet, initialize with the testnet USDC SAC, and record:
  contract ID, network, tx hashes, ledger sequences and measured fees in
  `docs/CONTRACTS.md` / `docs/NETWORK.md` / `docs/BUILD_STATUS.md`.
- Batch creation in the UI takes the vault contract id per batch; wire a default from
  env (`PAYROLL_VAULT_CONTRACT_ID`) if desired.

### 3. Live claim evidence + fee sponsorship
- Create a batch, fund it via the real vault, claim from `/payroll/claim/[token]` with a
  testnet wallet (direct and sponsored), and run **Sync ledger** to confirm the indexer
  ingests `pay_claim`. Record tx hashes in `docs/BUILD_STATUS.md`.
- Sponsor flow has unit tests only; verify `FEE_SOURCE_SECRET` fee-bump submission on
  testnet (inner tx fee, max fee cap 1 XLM).

### 4. Protocol 30 items (currently blocked — only do with verified tooling)
- Poseidon commitments: replace SHA-256 in `packages/core/src/confidential.ts` and
  `contract/payroll/src/lib.rs` behind a versioned interface with cross-language vectors;
  update `docs/STELLAR_2026.md`.
- CAP-71 scoped approval credentials / passkey claim authorization, BN254 membership
  proofs, ML-DSA treasury approvals: spike first, keep unsupported items marked blocked.

### 5. Security hardening before any real funds
- Rate limit remaining payroll read/write routes (`api/src/app.ts` preHandler).
- Move `PAYROLL_DATA_KEY` to KMS and add a re-seal migration tool for key rotation.
- Add CSRF/CSP hardening review; independent security review.
- Recipient destination-change invalidation currently resets all `AWAITING_APPROVAL`
  batches in the org — scope it to batches containing that recipient if you link rows to
  `recipients`.

### 6. Nice-to-have P2 (not started)
- Accounting connectors/webhooks, cost centers/invoices, SSO/SCIM, local payout rails
  (only with verified partners), mainnet (requires explicit authorization).

## Known limitations to keep honest

- Metadata-private baseline only: public SAC claim transfers reveal claimed amounts.
- Commitments are SHA-256, not Poseidon.
- Some UI actions (direct vault funding transaction) submit a tx hash after the wallet
  transaction; there is no client-side transaction builder for `create_batch` yet.
- Employee portal matches rows by hashing the verified account email as the employee
  reference; rows using other references will not appear there.
