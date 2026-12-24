# Stellar 2026 protocol coverage — Sencheq

Status: planning record. No Protocol 30 capability is claimed as implemented.

| CAP / feature | Benefit | Sencheq module | Status in repo | Limitation / next step |
|---|---|---|---|---|
| CAP-75 Poseidon / Poseidon2 | Cheap ZK-friendly commitments | Payroll commitment scheme | **Blocked** — current commitments use SHA-256 in `packages/core/src/confidential.ts` and `contract/payroll` | Requires Rust toolchain + SDK 30 support; swap behind a versioned interface with cross-language vectors. |
| CAP-74 / CAP-80 BN254 | Membership / policy proofs | Payroll policy proof (P1) | **Blocked** | No verified verifier or circuit in repo. |
| CAP-82 checked 256-bit arithmetic | Overflow-safe settlement math | Money math | Not used; TS uses bigint, Rust uses i128 with checked total guard | Evaluate when contract is upgraded. |
| CAP-78 limited TTL extensions | Contract storage lifetime | Both contracts | Existing TTL constants only | Re-verify expiry/restoration against SDK 30. |
| CAP-84 / CAP-79 muxed addresses | Treasury deposit routing | Treasury deposits | **Blocked** | Not implemented. |
| CAP-71 authentication delegation | Scoped approvals / passkeys | Org approvals + claim delegation | **Blocked** | No credential format verified on this machine. |
| CAP-87 ML-DSA | Treasury approval signatures | High-value approvals (P1) | **Blocked** | Network signatures remain Ed25519; only selected authorization could use ML-DSA. |
| CAP-85 externally managed executables | Tenant vault fleets | Enterprise expansion (P2) | **Blocked** | Requires upgrade/migration plan. |
| CAP-86 sparse symbol-keyed maps | State migration | Contracts | Not used | Consider at next contract version. |
| Passkeys (P-256, pre-2026) | Gasless employee claims | Claim portal | Existing passkey treasury flow in codebase | Claim page integration pending; sponsor fee bounds not yet implemented. |

## Evidence policy

No transaction hashes, contract IDs or testnet deployments are fabricated. When a Rust
toolchain and Stellar CLI are available, record network, contract ID, tx hash, ledger and
measured resource cost here.
