# Admin dashboard

`/admin` on the web app is the operator console: platform totals, every cheque, the transaction
feed, every wallet that has touched the escrow contract with a per-wallet page, usage over time,
and contract health. It reads live data only. Nothing is mocked.

## Data sources

| Data | Source | Notes |
|---|---|---|
| Contract events (created, locked, redeemed, cancelled, refunded, config) | Stellar RPC `getEvents` + stellar.expert's public event index | RPC keeps about 7 days of events, so the index fills in full history. Events are merged by transaction id, so the same event counts once. |
| Transaction hash + signer per event | Horizon `/operations/{id}` | Cached for 30 days (operations are immutable). |
| Contract config, admin/authority/guardian, paused | Stellar RPC simulation of the contract's view functions | |
| USDC actually held in escrow | Stellar RPC simulation of the USDC SAC `balance(contract)` | Checked against the sum of open cheques. |
| Wallet balances (XLM, USDC) | Horizon `/accounts/{id}` | Wallet detail page. |
| Platform fee treasury: balance and every USDC payment received | Horizon `/accounts/{treasury}` and `/payments` | Needs `FEE_TREASURY_ADDRESS`. Real on-chain inflows, not an estimate. |
| App states, sender accounts, platform fee paid per cheque, payouts by chain, Circle CCTP fees, corridors | Sencheq API `GET /api/admin/*` (Postgres) | Optional. Needs `ADMIN_API_URL` + `ADMIN_API_TOKEN`. |

Cheque status comes from the event log: `created` -> Pending, `locked` -> Claiming, `redeemed`
-> Claimed, `cancelled` / `refunded`. An open cheque past `expires_at` shows as Expired.

## Accounts, roles and access

Each person signs in with their own email (or username) and password. Accounts live in the app's
Postgres (`admin_users`, created by the migration that runs automatically when the API starts) and
are managed through the API's `/api/admin/*` endpoints, which are protected by `ADMIN_API_TOKEN`
and called server-to-server only.

| Role | Can do |
|---|---|
| Super admin | Everything, plus the **Admins** page: add, invite, change roles, disable, remove, reset passwords, read the audit log |
| Admin | The whole dashboard including System health and wallet app records (sender emails) |
| Viewer | Read-only: overview, cheques, transactions, wallets. No System page, no app records |

- **First super admin (bootstrap, no lockout):** set `SUPER_ADMIN_EMAIL` + `SUPER_ADMIN_PASSWORD`
  (12+ characters) on the frontend, or just `ADMIN_PASSWORD` (blank username). This environment
  account always works, even with the database down. It is shown on the Admins page as read-only and
  never counts as one of the database super admins. Use it to create the real accounts.
- **Adding an admin:** enter email + role. They receive an invite email with a one-time link (valid
  48 hours) where they set their own password and land in the dashboard. "Resend invite" issues a
  fresh link and voids the old one. You can instead set a temporary password (shown once); they must
  change it at first sign-in. Usernames without an email address get the one-time link on screen.
- **Forgot password:** `/admin/forgot` emails a one-time link (valid 60 minutes). The answer is the
  same whether or not the address belongs to an admin.
- **Safety rules, enforced by the API:** the last enabled super admin cannot be removed, disabled
  or demoted; you cannot change your own role, disable or remove yourself. Role changes, disabling,
  removal and password resets sign that person out immediately (session epoch). Role and status are
  re-read from the database on every request, and the Admins page returns a 404 to anyone who is
  not a super admin (checked on the server, not only hidden in the nav).
- **Passwords:** scrypt (N=2^15, r=8, p=1) with a per-password salt. Invite and reset tokens are
  stored only as SHA-256 hashes. 5 failed sign-ins lock an account for 15 minutes.
- **Audit log:** who did what and when (sign-ins and sign-outs, failed sign-ins and lockouts,
  admin added, role changed, disabled, enabled, removed, password reset, invite sent). It is
  shown at the bottom of the Admins page.
- The session is an HttpOnly, SameSite=Strict cookie signed with HMAC-SHA256 (8 hours) carrying
  only the admin id and session epoch. `ADMIN_SESSION_SECRET` (32+ characters) sets the key.
- `src/middleware.ts` gates `/admin/*`, and every page and server action re-checks on the server.
- 8 wrong passwords from one IP lock that IP out for 15 minutes (per server instance).

### Email

Invite and reset emails go through the app's existing provider (Brevo, `EmailClient`):
`EMAIL_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` on the API. The link points at
`NEXT_PUBLIC_APP_URL` (set it to the dashboard's origin). In local development without a key, emails
are captured instead of sent and returned by the test harness. Set `EMAIL_SANDBOX=1` to send through
Brevo with the `X-Sib-Sandbox: drop` header (the request is validated by Brevo but not delivered).
If the provider rejects an email, the Admins page shows the one-time link so you can pass it on.

## Environment

| Variable | Where | Required |
|---|---|---|
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME` | frontend (Vercel) | one of these or `ADMIN_PASSWORD` |
| `ADMIN_PASSWORD` | frontend | legacy single-password fallback |
| `ADMIN_SESSION_SECRET` | frontend | recommended |
| `ADMIN_API_URL` | frontend | yes for multi-admin (for example `https://cheque-api-h89r.onrender.com/api`) |
| `ADMIN_API_TOKEN` | frontend **and** API (Render) | yes; both must match |
| `EMAIL_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `NEXT_PUBLIC_APP_URL` | API | for invite and reset emails |
| `EMAIL_SANDBOX` | API | no (`1` = Brevo sandbox, nothing delivered) |
| `FEE_BPS`, `FEE_MAX_USDC` | contract deploy | no (defaults `130` = 1.3%, `50`) |
| `FEE_TREASURY_ADDRESS` | contract deploy | yes |
| `ADMIN_CONTRACT_IDS`, `ADMIN_WALLET_LABELS` | frontend | no |
| `STELLAR_SOROBAN_RPC_URL`, `STELLAR_HORIZON_URL`, `ADMIN_EVENTS_INDEXER_URL` | frontend | no (testnet defaults; set the index URL to `off` to use RPC only) |

Rollout: deploy the API first (the migration creates `admin_users`, `admin_audit_log` and the
fee columns on `cheques`), then the frontend. Sign in with the environment super admin, open
Admins, and invite the team.

## Platform fee

The escrow contract charges the fee itself. `create_cheque` moves the cheque amount into escrow and,
in the same call, **1.3%** on top to the treasury, never more than **50 USDC** (so every cheque from
about 3,846 USDC up pays exactly 50). The sender signs once; both transfers happen or neither does.

- The rate, cap and treasury live in the contract. They are set at deploy time from `FEE_BPS`,
  `FEE_MAX_USDC` and `FEE_TREASURY_ADDRESS`, and the admin can change them later with `set_fee`.
  The API reads them from the contract.
- The fee is rounded half up to 6 decimals of USDC. The cheque's own currency shows the same 1.3%,
  or the cap converted at the cheque's rate.
- The fee is **not refunded** when a cheque is cancelled or expires; the cheque amount is.
- The treasury needs a USDC trustline. On testnet: `pnpm tsx scripts/setup-fee-treasury.ts`.
- Cheques the platform funds from its own wallet are charged by the contract too, but no fee is
  recorded against a sender.
- "Fees collected (treasury)" on the Overview is read from Horizon: every USDC transfer into the
  treasury. "Fee paid per cheque (DB)" counts cheques whose create transaction is confirmed.
- End-to-end check against testnet: `pnpm tsx scripts/e2e-fee-testnet.ts`.

## Giveaways

Admins and super admins (not viewers) fund one pot from their own wallet at `/admin/giveaways`:
the total amount to share, the number of people, how long it stays open and an optional message. The
total is split evenly (rounded down to 6 decimals). No recipient details are entered. One signature escrows the pot and pays the platform fee on top.

- Share the link (`/g/<code>`). A winner verifies an email code, picks Stellar, Base or Solana and
  pastes an address.
- One claim per verified email (`+tag` and Gmail dot variants count as one), per phone and per payout
  wallet. The phone rule is a device ID in the browser: private browsing or a second browser gets
  around it.
- Each share must be at least 0.1 and under 50 USDC; up to 10,000 winners.
- Closing returns the unclaimed money to the funding wallet; the fee is not returned. Money left in an
  expired giveaway stays there until the funder closes it (anyone may also call `refund_giveaway`).
- Needs on the API: `EMAIL_API_KEY` (claims are refused in production without it),
  `CLAIM_AUTHORITY_SECRET`, Redis for the payout queue, and for Base / Solana
  `SETTLEMENT_ACCOUNT_PUBLIC` and `SETTLEMENT_ACCOUNT_SECRET`.
- Cross-chain sends retry on their own. Each transfer's ID is saved before it is sent, and a retry
  checks it first, so nothing is sent twice. If a payout still stops, the admin page shows **Try again**.
  Only if the chain no longer has the history to answer does it need a manual look.
- Live testnet check: `pnpm tsx scripts/e2e-giveaway-testnet.ts`. Upgrade a deployed testnet contract
  with `pnpm build:contract && pnpm tsx scripts/upgrade-contract.ts`.
