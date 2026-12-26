# Architecture

```
                         Browser (Sencheq web, Next.js)
   ┌───────────────────────────────────────────────────────────────────────┐
   │ /app/organization  /app/recipients  /app/batches  /app/treasury       │
   │ /app/audit (client-side decrypt)   /app/employee   /payroll/claim/... │
   └───────────────┬──────────────────────────────────────┬────────────────┘
                   │ bearer JWT (email OTP)               │ wallet sign / sponsor
                   ▼                                      ▼
      ┌─────────────────────────────┐          ┌──────────────────────────┐
      │ Fastify API (monolith)      │          │ Stellar testnet RPC      │
      │ auth, orgs, permissions     │          │ PayrollVault contract    │
      │ payroll batches, approvals  │◀────────▶│ (commitments, nullifiers │
      │ funding intents, claims     │  events  │  vault, refund)          │
      │ ledger indexer + tick       │          └──────────────────────────┘
      │ recurring schedules         │
      │ bounded fee sponsor         │
      └──────────────┬──────────────┘
                     ▼
      ┌─────────────────────────────┐
      │ PostgreSQL                  │
      │ users, organizations,       │
      │ memberships, invitations,   │
      │ policies, audit_events,     │
      │ recipients (sealed),        │
      │ payroll batches/rows,       │
      │ approvals, funding intents, │
      │ ledger events, cursors,     │
      │ schedules, runs             │
      └─────────────────────────────┘
```

## Package map

| Path | Role |
|---|---|
| `frontend/` | Next.js app, existing Sencheq workspace + enterprise screens, client-side auditor WebCrypto |
| `api/` | Fastify service: cheques, giveaways, admin, organizations, enterprise payroll, recurring, indexer, sponsor |
| `packages/core` | Domain logic: money, commitments, auditor crypto, org roles/policies, CSV, reconciliation, recurring |
| `packages/chain` | Stellar/Soroban client used by existing flows |
| `packages/notify` | Email OTP, JWT auth, email templates |
| `packages/shared` | Env parsing and logging |
| `contract/cheque` | Existing escrow contract (unchanged) |
| `contract/payroll` | Confidential payroll vault contract (new) |

## Trust boundaries

Detailed in `docs/THREAT_MODEL.md`: browser untrusted, API holds data key and sponsor key,
database holds sealed envelopes, contract enforces one-time claims and refunds.
