# Demo script (under 3 minutes)

Testnet only. Every amount is USDC on Stellar testnet. No mainnet funds.

1. **Sign in** at `/app` with email OTP. Open **Organization** and create a workspace
   (e.g. "Acme Payroll"). Show the roles, default approval policy (1 approval,
   self-approval off) and the audit trail.
2. **Invite** an approver from the Members panel. Sign in as that user and accept the
   invitation token. The role badge shows `APPROVER`.
3. **Recipients**: open `/app/recipients` and import a CSV of five contractors, including
   one deliberately bad row. Show that the four good rows import and the bad row is
   reported with its line number.
4. **Generate an auditor view key** in **Batches** (shown once). Save the private key
   offline.
5. **Batch**: create a batch from the recipient rows with a testnet USDC token contract and
   vault contract. Copy the claim links.
6. **Approval**: submit the batch, attempt to approve as the creator (blocked,
   self-approval policy), then approve as the invited approver.
7. **Funding**: create a funding intent and confirm the vault transaction hash. The batch
   becomes `ACTIVE · claimable`.
8. **Claim**: open one claim link at `/payroll/claim/[token]`, connect a testnet wallet,
   claim with the sponsored fee option, and record the receipt. Show the second visit
   reports the claimed transaction.
9. **Reject replay**: paste an old event into the ledger ingestion twice and show the
   second is a duplicate; show the claim-complete endpoint returns 409 on a replay.
10. **Reconcile**: open Reconciliation for the batch and show claimed/unclaimed counts and
    the funding tx hash. Click **Sync ledger** if a vault is deployed.
11. **Audit**: open **Audit**, select the batch, paste the view key (stays in-browser),
    show local commitment verification, totals and tax-ready CSV export.

## What to say about privacy

The baseline is **metadata-private**: commitments and totals are public, salaries are
encrypted off-chain for the employee and the auditor, and the claim itself is a public
SAC transfer that reveals the claimed amount. Poseidon / BN254 / ML-DSA are tracked as
blocked pending verified Protocol 30 tooling.

## Evidence to capture when deployed

- Network: Stellar Testnet
- Vault and token contract IDs
- `create_batch` funding tx hash, `claim` tx hash, refusal/replay tx or API response
- Ledger sequences and measured resource fee
