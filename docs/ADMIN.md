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
| `FEE_BPS` | API | no (default `130` = 1.3%) |
| `FEE_TREASURY_ADDRESS` | API, and frontend for the dashboard (or read from the API) | yes to collect the fee |
| `ADMIN_CONTRACT_IDS`, `ADMIN_WALLET_LABELS` | frontend | no |
| `STELLAR_SOROBAN_RPC_URL`, `STELLAR_HORIZON_URL`, `ADMIN_EVENTS_INDEXER_URL` | frontend | no (testnet defaults; set the index URL to `off` to use RPC only) |

Rollout: deploy the API first (the migration creates `admin_users`, `admin_audit_log` and the
fee columns on `cheques`), then the frontend. Sign in with the environment super admin, open
Admins, and invite the team.

## Platform fee

The escrow contract takes no fee: `create_cheque` escrows exactly the face amount, and `redeem`,
`cancel` and `refund` pay out that same amount. The platform fee (`FEE_BPS`, default 130 =
**1.3%** of face) is collected separately, in USDC, from the sender's own wallet:

1. The sender creates the cheque. The API records the fee: `fee_minor` in the cheque's currency,
   rounded half up in integers (100.00 -> 1.30, 1.50 -> 0.02), and `fee_usdc_stroops`, 1.3% of the
   cheque's USDC amount at 6 decimals.
2. The wallet signs a USDC `payment` of that fee to `FEE_TREASURY_ADDRESS`, with the cheque id hash
   as memo. The API only relays it if it is exactly that payment.
3. Only then does the wallet sign `create_cheque` for the face amount. The cheque turns ACTIVE when
   the deposit is confirmed on-chain. A retry skips the fee step if the fee is already paid.

Why two signatures: a Soroban transaction may contain only one contract-call operation, so the
fee payment cannot share a transaction with `create_cheque`. Doing it this way needs no contract
redeploy.

- The fee is **not refunded** when a cheque is cancelled or expires; the face amount is.
- With no `FEE_TREASURY_ADDRESS`, no fee is charged and the app shows none.
- The treasury needs a USDC trustline. Cheques funded by the platform's own wallet (not a sender
  wallet) are not charged.
- "Fees collected (treasury)" on the Overview is read from Horizon: every USDC payment into the
  treasury. "Fee paid per cheque (DB)" counts only cheques whose fee transaction is confirmed.
  Older cheques showed a fee that was never collected; the overview counts them separately.
- End-to-end check against testnet: `pnpm tsx scripts/e2e-fee-testnet.ts`.
