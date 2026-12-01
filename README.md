# Nera

Nera is a cross-border freelancer payout desk for small businesses paying international contractors from **USD₮** into local stablecoins (such as **cNGN** on Celo), with owner-defined spending limits and explicit pre-transaction approval.

Built for the **Agents Open for Business** hackathon, targeting:
1. **Stablecoin Corridors — Textile FX** (`USD₮ → cNGN` on Celo)
2. **Altana Smart Agentic Wallets** (non-custodial session keys with onchain spend caps, contract allowlists, expiry, and single-tx revocation)

> **Scope note:** Nera is strictly a direct freelancer-payout product. It intentionally excludes milestone escrow, milestone approvals, batch payroll, and bank off-ramps.

---

## Architecture

- **Frontend (`src/`):** React + TypeScript + Vite dashboard (`Manrope` / `DM Sans` / `JetBrains Mono`, dark forest-green sidebar, warm off-white canvas). Communicates only with Nera's local `/api` backend—never holds private keys or Textile API keys in the browser.
- **Shared Policy & Corridor Registry (`shared/`):**
  - `shared/corridors.ts`: Verified token and settlement contract addresses for Celo Mainnet (`42220`) and BNB Smart Chain Testnet (`97`).
  - `shared/policy.ts`: Deterministic, auditable policy evaluator checking recipient address, outside-team consent, USD₮/local spend caps, contract allowlist, session validity, and quote expiry before any transaction.
- **Backend Boundary (`server/`):**
  - `server/textile.ts`: Textile FX v2 client (`/v2/rfq/preview` public indicative quotes, `/v2/rfq/request` firm quotes with `includeAttribution: false`, and `/v2/rfq/{id}/submit`).
  - `server/altana.ts`: `@altananetwork/sdk` (`v1.2.0`) integration for counterfactual/EIP-7702 wallet creation, scoped `grantSession`, `revokeSession`, atomic `execute` (`USDT.approve` → Textile `LimitOrderReactor`/`VaultOrderExecutor` → `cNGN.transfer`), ERC-8004 identity registration, and `@celo/attribution-tags` ERC-8021 verification (`verifyTx`).
  - `server/state.ts`: Local non-secret `.nera-state.json` persistence for session metadata, ERC-8004 agent ID, and payout ledger. Private keys are never written to disk.

---

## Supported Flow

1. **Plan Payout:** Owner enters the external freelancer's name, Celo wallet address, outside-team + consent confirmations, USD₮ amount, and destination stablecoin (`cNGN` default).
2. **Live Textile FX Quote:** Fetches live indicative rates from `POST https://api.textilecredit.com/v2/rfq/preview` (no API key needed) and, when executing live, locks a 60-second firm quote bound to the Altana wallet via `POST /v2/rfq/request`.
3. **Altana Session Permissions:** Owner configures daily USD₮ and local stablecoin spend caps, allowed contracts (`USDT`, Textile `LimitOrderReactor` & `VaultOrderExecutor`, `cNGN`), and session expiry, and grants/revokes the session onchain via Altana Keystore.
4. **Explicit Owner Review Modal:** Displays exact recipient, assets, exchange rate, Textile fee, quote expiry, target contracts, deterministic policy checks, and enforcement status (`UI Draft Only` vs `Enforced Onchain`), requiring explicit owner confirmation before execution.
5. **Atomic Settlement & Attribution:** Executes `approve` (if needed) + Textile swap + `cNGN.transfer` in one Altana intent, with ERC-8021 attribution (`altana,<CELO_ATTRIBUTION_CODE>`) on the payout call and real explorer links.

---

## Setup & Local Development

### Prerequisites
- Node.js 20+ (verified with Node v24.12.0) and npm

### Install & Run
```bash
npm install
cp .env.example .env
npm run dev
```
- Web UI: `http://localhost:5173`
- API server: `http://localhost:8787` (proxied at `/api`)

### Environment Variables (`.env`, never committed)
- `PORT` — API server port (default `8787`)
- `NERA_NETWORK_MODE` — `demo`, `bsc-testnet`, or `celo-mainnet`
- `ENABLE_MAINNET_EXECUTION` — must be `"true"` to permit Celo mainnet transactions
- `TEXTILE_TEST_API_KEY` — Textile FX `tx_test_...` key for BSC Testnet (`97`)
- `TEXTILE_API_KEY` — Textile FX `tx_live_...` key for Celo Mainnet (`42220`)
- `ALTANA_ADMIN_PRIVATE_KEY` — Server-side admin private key for the Altana smart wallet
- `ALTANA_SESSION_PRIVATE_KEY` — Server-side scoped session key
- `CELO_ATTRIBUTION_CODE` — Assigned hackathon ERC-8021 code (e.g. `celo_...`)
- `GITHUB_REPO_SLUG` — Public GitHub `owner/repo` used to verify `codeFromRepo`
- `CELO_RPC_URL`, `CELO_SEPOLIA_RPC_URL`, `BSC_TESTNET_RPC_URL` — Optional custom RPC endpoints

### Checks & Tests
```bash
npm run typecheck
npm run lint
npm test
npm run build
```

---

## Safety Boundaries & Known Limitations

- **Never claims unconfigured integrations are live:** Without `ALTANA_ADMIN_PRIVATE_KEY` and `TEXTILE_API_KEY`, wallet permissions display `UI Draft Only` and demo payouts run strictly as `[SIMULATED DEMO]` entries.
- **Testnet limitation:** Textile FX has no settlement reactor on Celo Sepolia (`11142220`). Full Textile FX + Altana testnet rehearsals run on **BNB Smart Chain Testnet (`97`)**; Celo mainnet (`42220`) is required for judging.
- **Mainnet safety gate:** Mainnet execution is blocked unless `ENABLE_MAINNET_EXECUTION=true` AND the owner confirms the exact transaction in the review modal.
- **No LLM authorization:** Spend caps, contract allowlists, quote expiry, and consent checks are evaluated deterministically in `shared/policy.ts` and enforced onchain by Altana's account contract when a session is granted.

## Vercel Demo Deployment

Nera is configured to deploy the Vite SPA (`dist/`) alongside the Express API (`api/index.ts`) via `vercel.json`:

- `/api/*` requests rewrite to the Express Vercel Function (`/api/index`) before the SPA fallback (`/index.html`).
- `npm run dev` remains unchanged for local Vite + Express development.
- **Demo Mode & Ephemeral Ledger Limitation:** On Vercel Serverless Functions, the project directory is read-only, so `server/state.ts` writes Demo ledger activity to `/tmp/nera-state.json` when `NERA_STATE_FILE` is not set. Because `/tmp` is ephemeral across cold starts, redeploys, and scaled instances, Demo ledger history on Vercel is **not durable**. Keep `ENABLE_MAINNET_EXECUTION` unset/`false` for Demo deployments.
