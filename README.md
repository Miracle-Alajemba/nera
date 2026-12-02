# Nera

Nera is a non-custodial cross-border freelancer-payout desk for small businesses on **Celo**, paying international contractors from **USD₮** into local stablecoins (**cNGN**, **IDRX**, **wBRL**, **wARS**, **wMXN**, **wCOP**) with owner-defined spending limits, contract allowlists, and explicit pre-transaction approval.

Built for the **Agents Open for Business** hackathon, targeting:
1. **Stablecoin Corridors — Textile FX** (`USD₮ → cNGN / IDRX / wFIAT` on Celo)
2. **Altana Smart Agentic Wallets** (non-custodial smart accounts with scoped onchain session keys, daily spend caps, contract allowlists, expiry, and single-tx revocation)

- **Loops Agent Wallet:** `0x214028084498361C6Bb495891da86C80088F6c50`
- **Loops Attribution Tag (ERC-8021):** `celo_d9e3c2fd94e6`

> **Scope note:** Nera is strictly a direct freelancer-payout product. It intentionally excludes milestone escrow, milestone approvals, batch payroll, and bank off-ramps.

---

## Demo Flow vs. Real Payouts

Nera strictly separates **Demo Sandbox** simulations from **real onchain execution**:

1. **Demo Sandbox (`mode = "demo"`, default):**
   - Queries **real, read-only** Textile FX indicative rates (`POST https://api.textilecredit.com/v2/rfq/preview`, no API key required).
   - Evaluates the deterministic policy engine (`shared/policy.ts`: recipient address, outside-team + consent confirmations, USD₮/local spend caps, contract allowlist, session window, and quote freshness).
   - Records payouts labeled **`[SIMULATED DEMO]`** (`mode: "simulated"`, `status: "confirmed"`) with **no** `txHash`, **no** `callsId`, **no** Altana session grant, and **no** blockchain broadcast.
   - Unauthenticated visitors can run Demo Sandbox simulations without seeing any other business's data (`GET /api/status` returns non-sensitive readiness only and `activities: []`).

2. **Durable Neon Postgres Ledger & Owner Auth:**
   - **Verified Owner Authentication (`server/auth.ts`):** EIP-191 wallet challenge/signature (`POST /api/auth/challenge`, `POST /api/auth/verify`) issues an `HttpOnly`, `SameSite=Lax` session cookie and per-session `x-csrf-token` with single-use nonce replay protection.
   - **Neon Postgres Persistence (`migrations/001_init.sql`, `server/db.ts`, `server/state.ts`):** When `DATABASE_URL` or `POSTGRES_URL` is configured, auth challenges/sessions, per-business Altana sessions, ERC-8004 identity records, Textile firm quotes, payout locks, and `payout_activities` are persisted in Postgres and isolated by authenticated `owner_address`.
   - **Fail-closed Vercel guard:** On Vercel (`VERCEL=1`), live modes (`bsc-testnet`, `celo-mainnet`) fail closed with HTTP `503` if `DATABASE_URL` is missing. Local dev without `DATABASE_URL` falls back to `.nera-state.json` (and `/tmp/nera-state.json` on Vercel for Demo Sandbox only).

3. **Real Payout Path (Gated / Not Live Yet):**
   - Requires an authenticated owner, a verified onchain-enforced Altana session, a server-issued Textile firm quote (`POST /api/fx/quote` bound to corridor, amount, expiry, and Altana wallet), ERC-8004 registration on Celo Mainnet, `celo_d9e3c2fd94e6` appended to `quote.transactions.swap.data` (`tagTextileSwapCalldata`), and `ENABLE_MAINNET_EXECUTION=true`.

---

## Current Integration Status (Honest Summary)

| Component | Current Status | Notes |
| --- | --- | --- |
| **Demo Sandbox & Policy Engine** | **Working** | Live read-only Textile previews, deterministic policy checks, `[SIMULATED DEMO]` ledger, privacy-safe unauthenticated `/api/status`. |
| **Owner Auth & Neon Postgres Schema** | **Implemented & unit-tested** | EIP-191 cookie/CSRF auth, tenant isolation, `migrations/001_init.sql`, and Vercel `migrations/**` bundling. Local TCP `5432` to Neon timed out in this network; Vercel Production runs with `DATABASE_URL`. |
| **Textile FX Firm Quotes & Swap Tagging** | **Implemented & unit-tested (not run live)** | Server-side `rfqId` binding and ERC-8021 `celo_d9e3c2fd94e6` suffix on `transactions.swap.data` verified via calldata decoding tests; no live Celo Mainnet swap executed yet. |
| **ERC-8021 Attribution (`celo_d9e3c2fd94e6`)** | **Configured in code; 0 live txs sent** | Post-confirmation `verifyTx` checks are wired for payouts and ERC-8004 registration, but no Celo Mainnet transaction has been broadcast yet. |
| **Altana Session Authorization (`0x2140...6c50`)** | **Blocked (external Altana RP-ID)** | `0x214028084498361C6Bb495891da86C80088F6c50` was created on Altana's hosted passkey origin (`rpId`), so WebAuthn recovery/signing from Nera's origin fails. Requires Altana cross-origin approval or origin-supported session grant. |
| **ERC-8004 Registration (`42220`)** | **Hardened & gated (not executed)** | Independent gate `ENABLE_ERC8004_REGISTRATION` (disabled), Loops-wallet session authorization check, CELO gas preflight, `pending_uri`/`pending_readback` duplicate-mint recovery, readback check, and `verifyTx` check. Blocked from running live until Altana authorization is resolved. |
| **Celo Mainnet Payout Execution** | **Disabled** | `ENABLE_MAINNET_EXECUTION` is unset/disabled; no mainnet payout can be triggered. |

---

## Architecture

- **Frontend (`src/`):** React + TypeScript + Vite dashboard (`OwnerWalletCard`, `AltanaPasskeyCard`, `WalletSetupGuide`, `PermissionsPanel`, `PayoutForm`, `ReviewModal`, `ActivityList`). Never holds private keys or Textile API keys in the browser.
- **Shared Policy & Corridors (`shared/`):**
  - `shared/corridors.ts`: Verified token, Textile settlement, and ERC-8004 registry addresses for Celo Mainnet (`42220`) and BNB Smart Chain Testnet (`97`).
  - `shared/policy.ts`: Deterministic policy checks before any simulated or live payout.
- **Backend & Serverless Entry (`server/`, `api/index.ts`, `vercel.json`):**
  - `server/index.ts`: Express 5 API with `/api/auth/*`, `/api/status`, `/api/fx/*`, `/api/wallet/*`, `/api/identity/register`, and `/api/payout/*`.
  - `server/auth.ts`: EIP-191 challenge/verify, `HttpOnly` session cookies, replay protection, and CSRF/Origin validation.
  - `server/db.ts` & `migrations/001_init.sql`: Neon/Postgres pool and idempotent schema migration.
  - `server/state.ts`: Tenant-scoped Postgres + local fallback persistence.
  - `server/textile.ts`: Textile FX v2 preview & server-bound firm-quote validation.
  - `server/altana.ts`: `@altananetwork/sdk` v1.2.0 payout call builder (`tagTextileSwapCalldata`), scoped session preparation/verification, and hardened ERC-8004 registration.

---

## Setup & Local Development

### Prerequisites
- Node.js 20+ and npm

### Install & Run
```bash
npm install
cp .env.example .env
npm run dev
```
- Web UI: `http://localhost:5173`
- API server: `http://localhost:8787` (proxied at `/api`)
- For local Neon Postgres, store `DATABASE_URL` in `.env.local` (gitignored; never overwrite `.env` or commit secrets).

### Environment Variables (`.env` / `.env.local`, never committed)
- `PORT` — API server port (default `8787`)
- `NERA_NETWORK_MODE` — `demo` (default), `bsc-testnet`, or `celo-mainnet`
- `ENABLE_MAINNET_EXECUTION` — must be `"true"` to permit Celo mainnet payouts (keep `"false"`/unset for Demo)
- `ENABLE_ERC8004_REGISTRATION` — independent gate for Celo mainnet ERC-8004 registration (keep `"false"`/unset until ready; cannot enable payouts)
- `DATABASE_URL` / `POSTGRES_URL` — Postgres connection string (Neon)
- `TEXTILE_TEST_API_KEY` / `TEXTILE_API_KEY` — Textile FX keys (server-side only)
- `ALTANA_ADMIN_PRIVATE_KEY` / `ALTANA_SESSION_PRIVATE_KEY` — Server-side Altana keys (never committed)
- `CELO_ATTRIBUTION_CODE` — `celo_d9e3c2fd94e6`
- `GITHUB_REPO_SLUG` — `Miracle-Alajemba/nera`

### Checks & Tests
```bash
npm run typecheck
npm run lint
npm test
npm run build
```
