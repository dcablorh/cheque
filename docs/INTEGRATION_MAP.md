# Integration Map — Phase 0 discovery

Date: 2026-12-24. Branch: `sen_2`. Baseline: `d72f50c` plus the 10 confidential-payroll
commits (`e4c1122`).

## Actual repository architecture (inspected)

| Area | Reality in this repo |
|---|---|
| Monorepo | pnpm workspaces at root. Packages: `api`, `frontend`, `packages/{core,chain,notify,shared}`, `contract/cheque` (Soroban), `contract/payroll` (new this branch), `integrations/{agent,confidential}` (isolated lockfiles). |
| Web | Next.js App Router in `frontend/` (not `apps/web`). Routes: `/`, `/app`, `/app/{payroll,treasury,audit,agents}`, `/c/[token]` claim page, `/g/[token]` giveaway, `/admin/*` console. Brand: Sencheq, Public Sans, cream/green/lime tokens in `globals.css` + `tailwind.config.ts`. |
| API | Fastify 4 in `api/src/app.ts`, all routes under `/api`, registered in `buildApp()`. Services: cheque, giveaway, cctp, chain, admin, payroll (new). |
| Auth | Email OTP → JWT access token via `SenderAuthService` (`packages/notify/src/auth.ts`), users table in Postgres. Admin console uses its own signed cookie session. No wallet-native accounts; wallets connect client-side through Stellar Wallets Kit / WalletConnect. |
| Database | PostgreSQL via `pg`, schema applied idempotently from `SCHEMA_SQL` in `packages/core/src/migrations.ts` on API start. |
| Chain | Stellar testnet-first. `@stellar/stellar-sdk` ^17.2.1 in web/root, `@stellar/stellar-sdk` ^14.2.0 in `integrations/confidential`. Soroban contracts compiled with `soroban-sdk = 22.0.0` (`contract/cheque`), new `contract/payroll` uses the same. No Protocol 30 / CAP-74/75 host functions in use yet. |
| Design | Warm editorial "editorial money" theme: cream canvas `#F3EDE4`, forest ink `#122315`, lime `#4ED44A`. The v3 brief's quiet-enterprise palette is a fallback only; per the controlling instruction we keep the existing Sencheq visual system. |
| Deployment | Vercel frontend + Render API/Postgres/Redis (`render.yaml`, `vercel.json`), plus serverless cron tick. |
| Tests | Vitest at root (`vitest.config.ts`). Existing API tests need a running Postgres. `packages/core` has pure tests. Rust tests cannot run here (no cargo/rustc). |
| Tools available | Node v26.15.1, git, repo-local vitest/tsc. Missing on this machine: `pnpm` on PATH, Docker, Postgres, `stellar` CLI, Rust toolchain. |

## Baseline verification (this environment)

- `packages/core` tsc build: pass.
- `api` tsc build: pass.
- `vitest` for the new payroll suites: 11/11 pass.
- Full API integration suites and Rust contract tests: **blocked** (no Postgres / no Rust).
- Working tree clean at start of Phase 0.

## Decisions

| Capability | Decision | Detail |
|---|---|---|
| Product surface | **Reuse + extend** | Keep Sencheq routes and `Workspace` shell. Add org switcher and enterprise sections in the existing navigation rather than new app. |
| Identity | **Extend** | Users stay as-is. Add organizations, memberships, invitations with roles OWNER/ADMIN/FINANCE/APPROVER/AUDITOR/EMPLOYEE. Personal cheques keep working. |
| Auth | **Reuse** | No new auth provider. Reuse `SenderAuthService.verifyAccessToken`. |
| Database | **Additive migrations** | New tables only; existing tables untouched. Personal organizations are backfilled idempotently. |
| Confidential payroll | **Extend existing module** | `payroll_batches`/`payroll_rows` from this branch are kept and gain an optional `organization_id`. Commitments are SHA-256 today; Poseidon/BN254 tracked separately as blocked until a Rust toolchain + Protocol 30 SDK are available. |
| Contract | **Extend workspace** | `contract/payroll` is the enterprise vault; `contract/cheque` stays untouched. Requires Rust to compile — blocked here. |
| Design tokens | **Reuse** | Keep existing tokens/components; no new palette. |
| Wallet | **Reuse** | Existing WalletButton / Stellar Wallets Kit stays. No duplicate wallet abstraction. |
| Outbox | **Reuse** | Existing transactional outbox is the notification path; org audit trail is a dedicated table. |
| External rails / SSO / SCIM | **Blocked** | No verified partner or IdP; keep labeled planned. |

## Existing routes to preserve

- Web: `/`, `/app`, `/app/treasury`, `/app/payroll`, `/app/audit`, `/app/agents`, `/c/[token]`, `/g/[token]`, `/admin/*`.
- API: `/api/health`, `/api/auth/*`, `/api/me`, cheques, claims, giveaways, admin, `/api/payroll/*`.

## New (planned / in progress)

- Docs: `INTEGRATION_MAP.md`, `BUILD_STATUS.md`, `COMPATIBILITY.md`, `STELLAR_2026.md`, `CONTRACTS.md`, `ADR/`.
- Phase 1: `organizations`, `organization_members`, `organization_invitations`, `organization_policies`, `audit_events`; `/api/organizations/*`.
- Phase 2: org-scoped batches, approvals, funding intents, reconciliation, exports.
- Phase 3: enterprise UI inside existing Sencheq workspace.
