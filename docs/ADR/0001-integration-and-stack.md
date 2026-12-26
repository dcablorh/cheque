# ADR 0001 — Extend Sencheq in place; keep existing stack and brand

Status: accepted (2026-12-24)

## Context

The enterprise specification proposes `apps/web`, `apps/worker`, `packages/ui`,
`packages/domain`, `packages/stellar`, `contracts/`, Playwright and a quiet-enterprise
palette. The controlling instruction says to inspect first and treat the proposed stack
and palette as fallbacks. Sencheq already has a working pnpm monorepo, Next.js app,
Fastify API, PostgreSQL schema, Soroban contracts, testnet wallet integration and its own
design system.

## Decision

- Keep the existing layout: `frontend/`, `api/`, `packages/{core,chain,notify,shared}`,
  `contract/{cheque,payroll}`.
- Keep Sencheq naming, components, navigation, tokens and typography.
- Add enterprise capability additively: organizations, memberships, roles, invitations,
  policies and audit events in new tables and new API modules.
- Keep personal cheques and giveaways untouched and accessible.
- No migration hot-path dependency on a new service or queue.

## Consequences

- The v3 stack table is recorded as not applicable where it conflicts with the repo.
- Worker functionality stays in the existing API outbox/worker and serverless tick.
- E2E Playwright is not added yet; Vitest remains the gate until browser testing is set up.
- Rollback for Phase 1 is dropping the new tables; no existing column is altered.
