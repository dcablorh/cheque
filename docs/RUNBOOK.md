# Operations runbook

Testnet-first. No mainnet deployment without explicit authorization.

## Required environment

- `DATABASE_URL`, `REDIS_URL`
- `JWT_SECRET`, `OTP_SALT`
- `STELLAR_NETWORK=TESTNET`, `STELLAR_SOROBAN_RPC_URL`, `STELLAR_NETWORK_PASSPHRASE`
- `PAYROLL_DATA_KEY` — 32-byte hex key for sealed recipient metadata, claim links and schedules
- `FEE_SOURCE_SECRET` — sponsor account for bounded claim fee bumps
- `PAYROLL_VAULT_CONTRACT_ID` (optional) — batch creation currently takes the vault id per batch

## Backup and restore drill

1. Take a logical backup: `pg_dump "$DATABASE_URL" --format=custom --file=backup-$(date +%F).dump`.
2. Restore into a fresh database: `pg_restore --clean --if-exists -d "$RESTORE_DB" backup-YYYY-MM-DD.dump`.
3. Run the API once against the restored DB so migrations verify idempotently.
4. Verify: user/org counts match, a payroll batch's `commitment_root` and `total_stroops` match
   before/after, and an auditor export bundle decrypts and verifies locally.
5. Store backups encrypted; they contain sealed metadata and claim-link envelopes.

## Key rotation

- **Auditor view key**: generate a new keypair; future batches encrypt to the new public key.
  Old envelopes remain decryptable with the old private key; publish a rotation note in the audit
  trail and revoke access to old bundles where possible.
- **`PAYROLL_DATA_KEY`**: no in-place re-encryption tool yet. Rotating it requires re-sealing
  `recipients`, `payroll_rows.claim_token_sealed` and `payroll_schedules.sealed_template` with
  the new key; do not rotate without a migration window.
- **`FEE_SOURCE_SECRET`**: fund a fresh sponsor account, update env, restart, and keep the old
  account until pending transactions settle.

## Incident playbook

| Symptom | Action |
|---|---|
| Sponsor suspected abused | Remove `FEE_SOURCE_SECRET` and restart (sponsor route returns 503); claims fall back to direct submission. |
| RPC degraded | Indexer/tick catches errors; batches stop updating; keep direct claim fallback; retry later. |
| Wrong batch funded | Do not claim; after expiry call `refund(batch_id, funder)` on the vault contract. |
| Suspicious approval | Reject the batch or set status back to draft via DB only after audit; revoke membership. |
| Suspected data exposure | Rotate `PAYROLL_DATA_KEY` with re-seal, rotate auditor keys for future batches; audit_events records all access. |
| Double-claim concern | Contract nullifier prevents it; verify `payroll_claims` unique nullifier and `payroll_ledger_events`. |

## Contract recovery (no frontend)

The payroll vault can be called directly with any Stellar wallet / CLI:

- `refund(batch_id, caller)` after `expires_at` by the funder or refund address.
- `has_claimed(batch_id, commitment)` is a read-only check.
- `claim(batch_id, employee_ref_hash, amount, blinding, to)` with the preimage from the claim
  page details.

## Tick / worker

`POST /api/internal/tick` (requires `CRON_SECRET`) processes the outbox, sweeps expired cheques,
syncs up to 5 active payroll batches from RPC, and runs due payroll schedules (drafts only).
