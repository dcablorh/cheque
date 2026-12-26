# Sencheq testnet integrations

Run these commands from the repository root with Node 22 and pnpm 11. The agent and confidential clients have isolated lockfiles because their Stellar SDK versions differ. Keep keys and invoice files outside the checkout.

## Treasury

Set the API variable `BLEND_TESTNET_POOL` to the verified Blend pool contract for the configured USDC issuer. Restart the API. Open Treasury and connect a wallet or create a passkey wallet. Use a discoverable passkey with PRF support and keep access to the same domain. This derives a dedicated testnet Ed25519 account. Activate the account and trustline before transferring test USDC. Supply and withdraw require separate wallet confirmations. Payroll can calculate a shortfall for the next cheque and request a withdrawal.

## Confidential payroll

Run `pnpm --dir integrations/confidential install --frozen-lockfile` and `node integrations/confidential/check.mjs` to verify the local proof engine.

Use a [testnet confidential token deployment](https://docs.openzeppelin.com/stellar-contracts/tokens/confidential/build-with-the-sdk) with the holders allowlisted and auditor 0 registered. Set `CT_TOKEN`, `CT_VERIFIER`, `CT_AUDITOR` to its three contract addresses. Set `CT_FROM_LEDGER` to the ledger before registration. For each holder, provide their own testnet `CT_SIGNER_SECRET` and persistent random 32-byte `CT_ROOT_HEX`. Back up this root securely. The local state directory is ~/.sencheq/<token>/<holder>. Sync within the RPC event retention window.

Run `node integrations/confidential/payroll.mjs` followed by one operation.

- `register` binds this holder to the token. Register each sender and recipient separately.
- `deposit 10.00` moves public tokens into the receiving balance. Run `merge` to make received funds spendable.
- `payroll <encrypted-file>` uses the file exported from Payroll and its `CT_RUN_KEY`. Run once on one signer device. Retry with the same file and state directory. If an entry is pending, reconcile it on-chain before any further submission.
- `withdraw 5.00` returns spendable funds to the holder's public balance.
- `audit` uses the separate auditor's `CT_AUDITOR_KEY` and prints verified event amounts in stroops. It needs no holder credentials.

## Invoice agent

On Agents approve a single invoice with a dedicated wallet. Keep the wallet sequence unused until release. Set `SENCHEQ_API` to the API URL including /api/ and `SENCHEQ_APPROVAL` to the one-use credential. Run `node scripts/release-invoice.mjs <invoice-file>`. Matching the file starts a 15-minute veto period. Keep the process running through confirmation. A veto cancels the server's scheduled submission. An expired Stellar transaction needs fresh approval.

For a paid verification service, install with `pnpm --dir integrations/agent install --ignore-workspace --frozen-lockfile`. Set `VERIFIER_PROTOCOL` to x402 or mpp, `VERIFIER_URL` to the HTTPS service, `VERIFIER_SECRET` to a separate testnet service wallet, `VERIFIER_PAYEE` to the expected destination and `VERIFIER_MAX_STROOPS` to the service fee ceiling in test USDC base units. The client sends a GET with invoiceHash and checks for JSON containing approved=true and the same invoiceHash before requesting release. The service check runs in the agent. The API enforces the credential, matching digest, signed transaction and veto period. A fresh paid lookup can incur another verification fee.
