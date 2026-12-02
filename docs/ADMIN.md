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
| App states, sender accounts, platform fee booked, payouts by chain, Circle CCTP fees, corridors | Sencheq API `GET /api/admin/*` (Postgres) | Optional. Needs `ADMIN_API_URL` + `ADMIN_API_TOKEN`. |

Cheque status comes from the event log: `created` -> Pending, `locked` -> Claiming, `redeemed`
-> Claimed, `cancelled` / `refunded`. An open cheque past `expires_at` shows as Expired.

## Access

- `ADMIN_PASSWORD` (frontend, 12+ characters) turns the dashboard on. Sign in at `/admin/login`.
- The session is an HttpOnly, SameSite=Strict cookie signed with HMAC-SHA256 (8 hours).
  `ADMIN_SESSION_SECRET` (32+ characters) sets the signing key; otherwise it is derived from the
  password, so changing the password signs everyone out.
- `src/middleware.ts` gates `/admin/*`, and every admin page checks the session again on the server.
- 5 wrong passwords from one IP lock that IP out for 15 minutes (per server instance).
- The API's `/api/admin/*` endpoints need `Authorization: Bearer $ADMIN_API_TOKEN` and are called
  server-to-server only. The token never reaches the browser.

## Environment

| Variable | Where | Required |
|---|---|---|
| `ADMIN_PASSWORD` | frontend (Vercel) | yes |
| `ADMIN_SESSION_SECRET` | frontend | no |
| `ADMIN_CONTRACT_IDS` | frontend | no (defaults to `CHEQUE_CONTRACT_ID`, then the live testnet contract) |
| `ADMIN_WALLET_LABELS` | frontend | no |
| `ADMIN_API_URL` | frontend | no (for example `https://cheque-api-h89r.onrender.com/api`) |
| `ADMIN_API_TOKEN` | frontend **and** API (Render) | no, but both must match to show DB metrics |
| `STELLAR_SOROBAN_RPC_URL`, `STELLAR_HORIZON_URL`, `ADMIN_EVENTS_INDEXER_URL` | frontend | no (testnet defaults; set the index URL to `off` to use RPC only) |

## Fees

The escrow contract takes no fee: `create_cheque` escrows the exact amount, and `redeem`,
`cancel`, and `refund` pay out that same amount. The dashboard works out "fees collected on-chain"
as escrowed minus paid out, so it is 0 today. The API books a `FEE_BPS` platform fee
(default 1%) in its ledger when a cheque is funded. The dashboard shows that as "booked (DB)". No
USDC transfer collects that fee today.
