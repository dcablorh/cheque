<p align="center">
  <img src="frontend/public/brand/og.jpg" alt="sencheq: if you can send a message, you can send money" width="720">
</p>

# sencheq

**If you can send a message, you can send money.**

sencheq is a cross-border digital cheque. You write a cheque for someone in another country, get a link, and send it on WhatsApp, Telegram, Instagram, SMS or email. Whoever holds the link opens it, sees the cheque, and chooses where the money goes. They need no app and no account. If nobody claims it in time, it comes back to you.

**Works in any country.** The money is paid out as USDC, so anyone with a Stellar, Base or Solana wallet can claim it, wherever they live. Senders write the cheque in Ghanaian cedis (GHS), Nigerian naira (NGN) or US dollars (USD) today. Local cash-out (mobile money and bank transfer) is coming soon, starting with Ghana, Nigeria and the United States.

> **Status: early build.** Money moves in USDC on test networks. Wallet payouts work from anywhere; local cash-out is being connected and is not live yet. Regulatory approval for holding and paying out customer funds is still open, so settle it before any real money moves.

## How it works

1. **Write.** Enter the recipient's name and the amount in their currency. Add an optional note, your signature, and an expiry (24 hours, 48 hours or 7 days). The fee is shown before you confirm.
2. **Send the link.** Share it in any chat. Only send it to the person it is for: whoever holds the link can claim.
3. **They open it.** They see the cheque, confirm their email with a 6-digit code if you added one, and paste a wallet address. We recognise the network from the address.
4. **It arrives.** The money lands in their wallet, usually in under a minute. You both see it marked paid.
5. **Or it comes back.** Cancel any time before it is claimed. If it expires unclaimed, it returns to you automatically.

Under the hood every cheque is locked in a Soroban escrow contract on Stellar as USDC until it is claimed or refunded. Payouts to Base and Solana go through Circle CCTP. None of this is shown in the interface: people see a cheque, a link and a wallet.

## The look

<p>
  <img src="frontend/public/brand/illustrations/feature-send-money.svg" alt="" width="160">
  <img src="frontend/public/brand/illustrations/state-success-sent.svg" alt="" width="160">
  <img src="frontend/public/brand/illustrations/feature-secure.svg" alt="" width="160">
</p>

Bold, blunt, human money. Dark forest green and cream, one electric lime for every action, huge condensed Anton headlines with a single pink marker word, and DM Sans for everything else. The cheque is always the hero, drawn as a real landscape cheque with a PAID stamp. Success rains banknotes.

The full system (tokens, components, screens, motion, voice and accessibility rules) is in **[docs/DESIGN.md](docs/DESIGN.md)**. Brand art lives in `frontend/public/brand/`.

## Principles

- **The user sees a cheque, not a blockchain.** Chains, escrow and settlement stay out of the interface.
- **The sender says who. The recipient says where.**
- **Money is locked once and leaves once.** A cheque can be redeemed only one time, enforced on-chain.
- **Nothing is silently lost.** Every state change is recorded, and unclaimed money goes back.
- **Providers are replaceable.** Settlement sits behind an adapter interface.

## What Is New for Stellar Hacks: Full Orbit (Dec 14–29, 2026)

Under Section 4.3 of the Stellar Hacks: Full Orbit rules, only work built during **Dec 14–29, 2026** is scored. Sencheq's original digital-cheque escrow (`contract/cheque`) and CCTP flows existed prior to Dec 14 on `main`. On branch `sen_2`, **70+ new commits built between Dec 18 and Dec 26, 2026** add an entire **Enterprise Confidential Payroll** subsystem on top of Sencheq:

- **New Soroban Payroll Vault (`contract/payroll`):** SHA-256 salary commitments, nullifier double-claim protection, funded batch vaults, and post-expiry employer refunds. Live on Stellar Testnet at **[`CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI`](https://lab.stellar.org/r/testnet/contract/CDG5MXVNJKNVFYG4VXQCIYRLUZGW52FWTWE3DMTZMMSJE56Q7PL7RFYI)** (initialized with Circle Testnet USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`).
- **Live Testnet Verification (Dec 26, 2026):**
  - `create_batch` (2 rows, 2.00 USDC): [`78ca6f9b...d936`](https://stellar.expert/explorer/testnet/tx/78ca6f9b98aa0056c06560b84fd5b41337b3febe1e1d0ffcb828d8d72b75d936) (ledger `6445269`, 390,564 stroops)
  - Direct `claim` (1.00 USDC): [`16dad76f...31a`](https://stellar.expert/explorer/testnet/tx/16dad76f5d927cb41ec8932ecbe78f7e8a6e24d3b644ca008590c94dc2ecb31a) (ledger `6445270`, 96,653 stroops)
  - Fee-bumped sponsored `claim` (1.00 USDC, relayer-paid fee): [`2806a5fb...af06`](https://stellar.expert/explorer/testnet/tx/2806a5fb66b3456e48e40a5163c67847b91b9ccb793e356d4656ef58059faf06) (ledger `6445271`, 96,753 stroops)
  - Resumable Soroban RPC indexer (`POST .../ledger-sync`): ingested all 3 events (`FUND` + 2 `CLAIM` = 2.00 USDC) with verified replay idempotency.
- **New Enterprise Backend & Database Modules:** Organizations, RBAC roles, invitations, M-of-N approval policies with self-approval guards, sealed recipient directory + CSV import, funding intents, resumable Soroban event indexer, recurring draft-only schedules, bounded fee-bump sponsorship, employee self-service API, and payroll route rate limiting.
- **New Web Workspace Screens:** `/app/organization`, `/app/recipients`, `/app/batches`, `/app/employee`, `/app/audit` (in-browser X25519 auditor decryption + local commitment verification + CSV export), and `/payroll/claim/[token]`.
- **New Security, Ops & Verification Artifacts:** `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `docs/DEMO.md`, `docs/CONTRACTS.md`, `scripts/e2e-payroll-vault.ts`, and GitHub Actions CI (`.github/workflows/ci.yml`).

## Enterprise payroll (confidential metadata baseline)

Sencheq now includes business workspaces for modular payroll:

- **Organization workspace** (`/app/organization`): organizations, invitations, roles (owner, admin, finance, approver, auditor, employee), approval policy, audit trail.
- **Recipients** (`/app/recipients`): CSV import with per-row errors, recipient metadata encrypted at rest (`PAYROLL_DATA_KEY`).
- **Batches** (`/app/batches`): draft → submit → M-of-N approval → funding intent → confirmed funding; recurring schedules create drafts only; claim links; reconciliation with a resumable Soroban ledger indexer.
- **Claim page** (`/payroll/claim/[token]`): wallet-signed one-time claim with bounded fee sponsorship and direct-submit fallback.
- **Auditor workspace** (`/app/audit`): read-only, client-side decryption with an X25519 view key, local commitment verification and tax-ready CSV export.

**Privacy label:** metadata-private baseline. Commitments and totals are public; a claim is a public SAC transfer and therefore reveals the claimed amount. Poseidon/BN254/ML-DSA work is tracked as blocked on verified Protocol 30 tooling in `docs/STELLAR_2026.md`.

**Picking this up? Start with `docs/HANDOFF.md`.** See `docs/ARCHITECTURE.md`, `docs/DEMO.md`, `docs/BUILD_STATUS.md`, `docs/INTEGRATION_MAP.md`, `docs/CONTRACTS.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md` and `docs/RELEASE_CHECKLIST.md`.

## Repository layout

| Path | What it is |
|---|---|
| `frontend/` | Next.js web app: landing page (`/`), sender app (`/app`) and claim page (`/c/[token]`) |
| `api/` | Fastify API: cheques, claims, auth, configuration and the outbox worker |
| `packages/core` | Domain logic: state machine, money, corridors, ledger, outbox, migrations |
| `packages/chain` | Stellar and Soroban client, signing, idempotent chain operations |
| `packages/notify` | Email delivery (Brevo), branded email templates, OTP service, auth tokens |
| `packages/shared` | Environment parsing and logging |
| `contract/cheque` | Soroban escrow contract (Rust) |
| `scripts/` | Testnet bootstrap, contract deploy and end-to-end flows |
| `docs/` | Product, design, deployment and contract documentation |

## Documentation

| Doc | What it covers |
|---|---|
| [docs/DESIGN.md](docs/DESIGN.md) | Brand and design system: colour, type, components, screens, motion, voice |
| [docs/BRAND_PROMPTS.md](docs/BRAND_PROMPTS.md) | Briefs for generating new brand assets that match the system |
| [docs/SETUP.md](docs/SETUP.md) | Local setup: environment, database, email |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Production: frontend on Vercel, API, Postgres and Redis on Render |
| [docs/TECHNICAL.md](docs/TECHNICAL.md) | Architecture and how the services fit together |
| [docs/CONTRACT.md](docs/CONTRACT.md) | Soroban escrow contract specification |
| [docs/NETWORK.md](docs/NETWORK.md) | Testnet contract IDs, USDC addresses and recorded transactions |
| [docs/SPEC.md](docs/SPEC.md) | Core product specification |
| [docs/PRD.md](docs/PRD.md) | Product requirements (source: `docs/sendcheq_PRD_v4.docx`) |
| [docs/cheque.md](docs/cheque.md) | Implementation spec for the Ghana corridor |
| [docs/moropay.md](docs/moropay.md) | MoraPay off-ramp and on-ramp integration guide |
| [docs/morapay/](docs/morapay/README.md) | Mirrored MoraPay developer documentation |

## Quick start

Requirements: Node 20+, pnpm 10, Docker (for Postgres and Redis). Rust and the `wasm32v1-none` target are only needed to build the contract.

```bash
# 1. install dependencies
pnpm install

# 2. start Postgres and Redis
docker compose up -d

# 3. create your env file and fill in the blanks
cp .env.example .env

# 4. create testnet accounts and fund them (writes the public keys to .env.local)
pnpm bootstrap:testnet

# 5. run the API (port 3001) and the web app (port 3100)
pnpm dev
```

Open http://localhost:3100 and sign in with your email. The API runs its database migrations on start. Without an email API key, sign-in codes are printed to the API console.

### Useful commands

| Command | Does |
|---|---|
| `pnpm dev` | Runs the API and the web app together |
| `pnpm test` | Runs the unit tests in every package |
| `pnpm build` | Builds all packages and the frontend |
| `pnpm build:contract` | Builds the Soroban contract to WASM |
| `pnpm deploy:contract` | Deploys the contract to testnet |
| `pnpm e2e:contract` | Runs the contract flow end to end |
| `pnpm e2e:wallet` | Runs the wallet funding flow end to end |
| `pnpm e2e:cctp` | Creates a testnet cheque and claims it to Base or Solana |

## Configuration

All settings live in `.env`. See `.env.example` for the full list with comments. The main groups:

- **Database and cache:** `DATABASE_URL`, `REDIS_URL`
- **Stellar:** `STELLAR_NETWORK`, Horizon and Soroban RPC URLs, USDC issuer, `CHEQUE_CONTRACT_ID`, and the testnet account keys
- **Email:** the Brevo API key (`EMAIL_API_KEY`) for sign-in codes, claim verification and cheque notifications. Set `NEXT_PUBLIC_APP_URL` on the API too, so emails can load their images.
- **Pricing:** `ENABLED_CORRIDORS`, FX settings per corridor, and `FEE_BPS` (130 bps = 1.3%, default) and `FEE_TREASURY_ADDRESS`
- **Security:** `JWT_SECRET` and `OTP_SALT`. Change both before any shared deployment.
- **Site URL (frontend):** `NEXT_PUBLIC_APP_URL`, used for link previews. On Vercel it falls back to the production domain if unset.
- **Wallets (frontend):** `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`, a free Reown (WalletConnect) Cloud project id from https://cloud.reown.com. Phone browsers have no wallet extensions, so mobile wallet apps (LOBSTR, Freighter, xBull…) can only connect through WalletConnect. Add your site's domain to the project's allowed domains. It is public and inlined at build time, so rebuild after changing it.

Never commit secret keys. The `.env` files are ignored by git.

## Deploying

The frontend runs on Vercel and the API, Postgres and Redis on Render, both deployed from `main`. See [docs/DEPLOY.md](docs/DEPLOY.md). Changes to the API (including email templates) need the API redeployed, not just the frontend.

## Status and known limits

- Funding and payouts run on test networks (Stellar testnet, Base Sepolia, Solana Devnet).
- Mobile money (MTN, Telecel, AirtelTigo) and bank payouts go through a settlement adapter that only has a mock implementation so far. The claim page shows them as "Coming soon".
- FX rates fall back to placeholders when the rate provider is unreachable. Use live quotes before launch.
- Testnet contract and transaction IDs are recorded in [docs/NETWORK.md](docs/NETWORK.md).

## Contributing

Work on a branch, open a pull request into `main`, and keep changes focused. Run `pnpm test` and `pnpm build` before you push. For anything visual, follow [docs/DESIGN.md](docs/DESIGN.md) and check it at phone width.
