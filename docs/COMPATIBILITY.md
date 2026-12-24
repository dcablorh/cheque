# Compatibility record

Environment verified 2026-12-24 on this machine.

| Item | Observed | Status / limitation |
|---|---|---|
| Node | v26.15.1 | Works for tsc and Vitest in this repo. |
| pnpm | Not on PATH (packageManager `pnpm@10.13.1`) | Use repo-local `node_modules/.bin/*` binaries; CI should install pnpm via corepack. |
| PostgreSQL / Docker | Not running / Docker not installed | API integration tests requiring a database are blocked here. |
| Rust / cargo | Not installed | `contract/cheque` and `contract/payroll` cannot be compiled or tested here. |
| Stellar CLI | Not installed | Testnet deploy and live tx evidence blocked. |
| `@stellar/stellar-sdk` | `^17.2.1` (web/root), `^14.2.0` in `integrations/confidential` | Existing code compiles with 17.2.1. |
| `soroban-sdk` | `22.0.0` in both contracts | Protocol 30 / CAP-74 / CAP-75 / CAP-87 APIs are **not** verified in this environment. |
| Protocol 30 features (BN254, Poseidon, ML-DSA, CAP-71 delegation, CAP-84 muxed contracts) | Not exercised | Marked blocked; no native support claimed. |
| Passkeys (WebAuthn / PRF) | Existing treasury passkey flow present in codebase; not re-verified on this machine | Kept as-is; no new passkey stack added. |
| Network | Testnet-first; no mainnet deployment authorized | All new UI/API labels testnet unless configured. |
| Existing tests | `packages/core` + `api` tsc pass; new payroll Vitest suites 11/11 | Full DB-backed suites require Postgres. |

## Sources checked

- Repository `package.json`, `frontend/package.json`, contract `Cargo.toml`.
- Local toolchain probes (`node -v`, `which cargo rustc docker stellar pnpm`).
- Referenced official docs entry points from the brief were not fetchable through a verified
  local check in this session; no unverified capability is assumed.
