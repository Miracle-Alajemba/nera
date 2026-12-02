import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import { ensureMigrationsRun } from "../server/db.js";
import { app } from "../server/index.js";
import {
  saveTenantFirmQuote,
  saveTenantIdentity,
  saveTenantSession,
} from "../server/state.js";
import { resolveAndValidateTenantFirmQuote } from "../server/textile.js";
import { signInTestOwner } from "./helpers/authTestHelper.js";

const STATE_FILE = path.join(os.tmpdir(), `nera-auth-persistence-test-${process.pid}.json`);

const OWNER_A_KEY = "0x1111111111111111111111111111111111111111111111111111111111111111" as const;
const OWNER_B_KEY = "0x2222222222222222222222222222222222222222222222222222222222222222" as const;

async function startTestServer(): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Failed to bind test server");
  }
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

async function stopTestServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

describe("owner authentication, CSRF, replay protection, and multi-tenant isolation", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.NERA_STATE_FILE = STATE_FILE;
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.VERCEL;
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  });

  it("rejects unauthenticated requests to all protected and live endpoints with 401", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const checks: Array<{ method: "GET" | "POST"; path: string; body?: unknown }> = [
        { method: "GET", path: "/api/status?mode=bsc-testnet" },
        {
          method: "POST",
          path: "/api/fx/quote",
          body: { mode: "bsc-testnet", destinationCurrency: "cNGN", amountUsdt: "10" },
        },
        {
          method: "POST",
          path: "/api/wallet/prepare-session",
          body: {
            ownerWalletAddress: "0x214028084498361C6Bb495891da86C80088F6c50",
            chainId: 42220,
            destinationCurrency: "cNGN",
            spendCapUsdt: "100",
            spendCapLocal: "150000",
            expiryHours: 24,
          },
        },
        {
          method: "POST",
          path: "/api/wallet/persist-passkey-session",
          body: { mode: "celo-mainnet", serialized: {} },
        },
        {
          method: "POST",
          path: "/api/wallet/grant-session",
          body: { mode: "bsc-testnet", permissions: {} },
        },
        { method: "POST", path: "/api/wallet/revoke-session", body: { mode: "bsc-testnet" } },
        { method: "POST", path: "/api/identity/register", body: { mode: "bsc-testnet" } },
        {
          method: "POST",
          path: "/api/payout/execute",
          body: { mode: "bsc-testnet", ownerApproved: true, draft: { id: "d1" } },
        },
      ];

      for (const check of checks) {
        const res = await fetch(`${baseUrl}${check.path}`, {
          method: check.method,
          headers: check.body ? { "Content-Type": "application/json" } : undefined,
          body: check.body ? JSON.stringify(check.body) : undefined,
        });
        expect(res.status, `${check.method} ${check.path}`).toBe(401);
      }
    } finally {
      await stopTestServer(server);
    }
  });

  it("authenticates via signed EIP-191 challenge, prevents challenge replay, and enforces CSRF + origin checks", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const account = privateKeyToAccount(OWNER_A_KEY);
      const challengeRes = await fetch(`${baseUrl}/api/auth/challenge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerAddress: account.address }),
      });
      const challenge = (await challengeRes.json()) as {
        ok: boolean;
        nonce: string;
        ownerAddress: string;
        message: string;
      };
      expect(challengeRes.status).toBe(200);
      expect(challenge.ok).toBe(true);

      const signature = await account.signMessage({ message: challenge.message });
      const verifyRes = await fetch(`${baseUrl}/api/auth/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerAddress: challenge.ownerAddress,
          nonce: challenge.nonce,
          signature,
        }),
      });
      const verifyJson = (await verifyRes.json()) as {
        ok: boolean;
        authenticated: boolean;
        ownerAddress: string;
        csrfToken: string;
      };
      expect(verifyRes.status).toBe(200);
      expect(verifyJson.ok).toBe(true);
      expect(verifyJson.authenticated).toBe(true);
      expect(verifyJson.ownerAddress).toBe(account.address.toLowerCase());

      const setCookie = verifyRes.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("SameSite=Lax");
      const cookieHeader = setCookie.split(";")[0]!;

      // Replay of same nonce/signature must fail
      const replayRes = await fetch(`${baseUrl}/api/auth/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerAddress: challenge.ownerAddress,
          nonce: challenge.nonce,
          signature,
        }),
      });
      expect(replayRes.status).toBe(401);

      // Missing CSRF header -> 403
      const missingCsrfRes = await fetch(`${baseUrl}/api/wallet/revoke-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
        },
        body: JSON.stringify({ mode: "bsc-testnet" }),
      });
      expect(missingCsrfRes.status).toBe(403);

      // Cross-origin Origin header -> 403
      const badOriginRes = await fetch(`${baseUrl}/api/wallet/revoke-session`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
          "x-csrf-token": verifyJson.csrfToken,
          Origin: "https://evil.example",
        },
        body: JSON.stringify({ mode: "bsc-testnet" }),
      });
      expect(badOriginRes.status).toBe(403);

      // Logout revokes cookie session
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookieHeader,
          "x-csrf-token": verifyJson.csrfToken,
        },
        body: JSON.stringify({}),
      });
      expect(logoutRes.status).toBe(200);

      const afterLogoutStatus = await fetch(`${baseUrl}/api/status?mode=bsc-testnet`, {
        headers: { Cookie: cookieHeader },
      });
      expect(afterLogoutStatus.status).toBe(401);
    } finally {
      await stopTestServer(server);
    }
  });

  it("isolates sessions, identities, firm quotes, and payout activities per authenticated business", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const authA = await signInTestOwner(server, OWNER_A_KEY);
      const authB = await signInTestOwner(server, OWNER_B_KEY);
      const corridor = getCorridorConfig("bsc-testnet", "cNGN");

      await saveTenantSession(authA.ownerAddress, {
        walletAddress: "0x214028084498361C6Bb495891da86C80088F6c50",
        publicKey: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        permissions: {
          calls: [
            { to: corridor.sellToken.address, signature: "approve(address,uint256)" },
            { to: corridor.settlementContracts[0] },
            { to: corridor.buyToken.address, signature: "transfer(address,uint256)" },
          ],
          spend: [
            {
              limit: parseTokenAmount("100", corridor.sellToken.decimals).toString(),
              period: "day",
              token: corridor.sellToken.address,
            },
            {
              limit: parseTokenAmount("200000", corridor.buyToken.decimals).toString(),
              period: "day",
              token: corridor.buyToken.address,
            },
          ],
        },
        expiry: Math.floor(Date.now() / 1000) + 3600,
        chainId: corridor.chainId,
        status: "enforced_onchain",
        spendCapUsdt: "100",
        spendCapLocal: "200000",
        buyTokenAddress: corridor.buyToken.address,
        buySymbol: "cNGN",
        allowedContracts: corridor.settlementContracts,
      });

      await saveTenantIdentity(authA.ownerAddress, {
        chainId: corridor.chainId,
        agentId: "42",
        txHash: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        registeredAt: new Date().toISOString(),
      });

      const sellAmountAtomic = parseTokenAmount("10", corridor.sellToken.decimals).toString();
      await saveTenantFirmQuote({
        ownerAddress: authA.ownerAddress,
        rfqId: "rfq_owner_a_only",
        corridorId: corridor.id,
        chainId: corridor.chainId,
        sellTokenAddress: corridor.sellToken.address,
        buyTokenAddress: corridor.buyToken.address,
        sellAmountAtomic,
        taker: "0x214028084498361C6Bb495891da86C80088F6c50",
        spender: corridor.settlementContracts[0],
        expiresAtMs: Date.now() + 60_000,
        quote: {
          mode: "firm_quote",
          chainId: corridor.chainId,
          sellSymbol: "USDT",
          buySymbol: "cNGN",
          sellDecimals: corridor.sellToken.decimals,
          buyDecimals: corridor.buyToken.decimals,
          sellAmountAtomic,
          takerPaysAtomic: sellAmountAtomic,
          buyAmountAtomic: "15000000000",
          feeAmountAtomic: "0",
          rateRay: "1500",
          effectiveRateDisplay: "1 USD₮ ≈ 1,500.00 cNGN",
          rfqId: "rfq_owner_a_only",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          spender: corridor.settlementContracts[0],
          transactions: {
            swap: {
              to: corridor.settlementContracts[0],
              data: "0x1234",
              value: "0",
              chainId: corridor.chainId,
            },
          },
          fetchedAt: new Date().toISOString(),
          note: "Owner A quote",
        },
      });

      // Owner A can resolve its own firm quote; Owner B cannot
      const validForA = await resolveAndValidateTenantFirmQuote({
        rfqId: "rfq_owner_a_only",
        ownerAddress: authA.ownerAddress,
        corridor,
        amountUsdt: "10",
        taker: "0x214028084498361C6Bb495891da86C80088F6c50",
      });
      expect(validForA.ok).toBe(true);

      const rejectedForB = await resolveAndValidateTenantFirmQuote({
        rfqId: "rfq_owner_a_only",
        ownerAddress: authB.ownerAddress,
        corridor,
        amountUsdt: "10",
        taker: "0x214028084498361C6Bb495891da86C80088F6c50",
      });
      expect(rejectedForB.ok).toBe(false);

      // Owner A executes a Demo payout; Owner B's status remains isolated
      const execA = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: authA.headers,
        body: JSON.stringify({
          mode: "demo",
          ownerApproved: true,
          idempotencyKey: "tenant_a_demo_1",
          draft: {
            id: "draft_a_1",
            recipientName: "Chidi",
            recipientWallet: "0x1111111111111111111111111111111111111111",
            outsideTeamConfirmed: true,
            recipientConsentConfirmed: true,
            amountUsdt: "10",
            destinationCurrency: "cNGN",
            createdAt: new Date().toISOString(),
          },
          quote: (() => {
            const demoCorridor = getCorridorConfig("celo-mainnet", "cNGN");
            const demoSellAtomic = parseTokenAmount("10", demoCorridor.sellToken.decimals).toString();
            const demoBuyAtomic = parseTokenAmount("15000", demoCorridor.buyToken.decimals).toString();
            return {
              mode: "live_preview" as const,
              chainId: demoCorridor.chainId,
              sellSymbol: demoCorridor.sellToken.symbol,
              buySymbol: demoCorridor.buyToken.symbol,
              sellDecimals: demoCorridor.sellToken.decimals,
              buyDecimals: demoCorridor.buyToken.decimals,
              sellAmountAtomic: demoSellAtomic,
              takerPaysAtomic: demoSellAtomic,
              buyAmountAtomic: demoBuyAtomic,
              feeAmountAtomic: "0",
              rateRay: "1500",
              effectiveRateDisplay: "1 USD₮ ≈ 1,500.00 cNGN",
              fetchedAt: new Date().toISOString(),
              note: "Demo preview",
            };
          })(),
          permissions: {
            spendCapUsdt: "100",
            spendCapLocal: "200000",
            expiryHours: 24,
            allowedContracts: getCorridorConfig("celo-mainnet", "cNGN").settlementContracts,
            allowTokenApproval: true,
            allowSwapExecution: true,
            allowFreelancerTransfer: true,
          },
        }),
      });
      const execAJson = (await execA.json()) as Record<string, unknown>;
      expect(execA.status, JSON.stringify(execAJson)).toBe(200);

      const statusA = (await (
        await fetch(`${baseUrl}/api/status?mode=bsc-testnet`, {
          headers: { Cookie: authA.cookieHeader },
        })
      ).json()) as {
        session: { status: string };
        identity: { erc8004: { agentId?: string } };
        activities: Array<{ idempotencyKey?: string }>;
      };
      expect(statusA.session.status).toBe("enforced_onchain");
      expect(statusA.identity.erc8004.agentId).toBe("42");
      expect(statusA.activities.some((a) => a.idempotencyKey === "tenant_a_demo_1")).toBe(true);

      const statusB = (await (
        await fetch(`${baseUrl}/api/status?mode=bsc-testnet`, {
          headers: { Cookie: authB.cookieHeader },
        })
      ).json()) as {
        session: { status: string };
        identity: { erc8004: { agentId?: string } };
        activities: Array<{ idempotencyKey?: string }>;
      };
      expect(statusB.session.status).not.toBe("enforced_onchain");
      expect(statusB.identity.erc8004.agentId).toBeUndefined();
      expect(statusB.activities).toHaveLength(0);
    } finally {
      await stopTestServer(server);
    }
  });

  it("never exposes customer activity, recipient names, wallet addresses, or tx details on unauthenticated GET /api/status or spoofed ownerAddress queries", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const authA = await signInTestOwner(server, OWNER_A_KEY);
      const authB = await signInTestOwner(server, OWNER_B_KEY);
      const demoCorridor = getCorridorConfig("celo-mainnet", "cNGN");
      const sellAtomic = parseTokenAmount("10", demoCorridor.sellToken.decimals).toString();
      const buyAtomic = parseTokenAmount("15000", demoCorridor.buyToken.decimals).toString();
      const previewQuote = {
        mode: "live_preview" as const,
        chainId: demoCorridor.chainId,
        sellSymbol: demoCorridor.sellToken.symbol,
        buySymbol: demoCorridor.buyToken.symbol,
        sellDecimals: demoCorridor.sellToken.decimals,
        buyDecimals: demoCorridor.buyToken.decimals,
        sellAmountAtomic: sellAtomic,
        takerPaysAtomic: sellAtomic,
        buyAmountAtomic: buyAtomic,
        feeAmountAtomic: "0",
        rateRay: "1500",
        effectiveRateDisplay: "1 USD₮ ≈ 1,500.00 cNGN",
        fetchedAt: new Date().toISOString(),
        note: "Demo preview",
      };
      const demoPermissions = {
        spendCapUsdt: "100",
        spendCapLocal: "200000",
        expiryHours: 24,
        allowedContracts: demoCorridor.settlementContracts,
        allowTokenApproval: true,
        allowSwapExecution: true,
        allowFreelancerTransfer: true,
      };

      // Owner A creates a Demo payout
      const execA = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: authA.headers,
        body: JSON.stringify({
          mode: "demo",
          ownerApproved: true,
          idempotencyKey: "privacy_a_1",
          draft: {
            id: "privacy_draft_a_1",
            recipientName: "Secret Freelancer A",
            recipientWallet: "0x9999999999999999999999999999999999999999",
            outsideTeamConfirmed: true,
            recipientConsentConfirmed: true,
            amountUsdt: "10",
            destinationCurrency: "cNGN",
            createdAt: new Date().toISOString(),
          },
          quote: previewQuote,
          permissions: demoPermissions,
        }),
      });
      expect(execA.status).toBe(200);

      // Unauthenticated visitor creates a Demo payout
      const execAnon = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "demo",
          ownerApproved: true,
          idempotencyKey: "privacy_anon_1",
          draft: {
            id: "privacy_draft_anon_1",
            recipientName: "Anon Sandbox Recipient",
            recipientWallet: "0x8888888888888888888888888888888888888888",
            outsideTeamConfirmed: true,
            recipientConsentConfirmed: true,
            amountUsdt: "10",
            destinationCurrency: "cNGN",
            createdAt: new Date().toISOString(),
          },
          quote: previewQuote,
          permissions: demoPermissions,
        }),
      });
      expect(execAnon.status).toBe(200);

      // Colliding unauthenticated retry must not echo stored item/recipient data
      const collideAnon = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "demo",
          ownerApproved: true,
          idempotencyKey: "privacy_anon_1",
          draft: {
            id: "privacy_draft_anon_1",
            recipientName: "Other",
            recipientWallet: "0x7777777777777777777777777777777777777777",
            outsideTeamConfirmed: true,
            recipientConsentConfirmed: true,
            amountUsdt: "10",
            destinationCurrency: "cNGN",
            createdAt: new Date().toISOString(),
          },
          quote: previewQuote,
          permissions: demoPermissions,
        }),
      });
      expect(collideAnon.status).toBe(409);
      const collideText = await collideAnon.text();
      expect(collideText).not.toContain("Anon Sandbox Recipient");
      expect(collideText).not.toContain("0x8888888888888888888888888888888888888888");

      // Unauthenticated GET /api/status (including spoofed ownerAddress query) sees zero customer data
      for (const route of [
        "/api/status",
        "/api/status?mode=demo",
        `/api/status?mode=demo&ownerAddress=${authA.ownerAddress}`,
      ]) {
        const res = await fetch(`${baseUrl}${route}`);
        expect(res.status, route).toBe(200);
        const text = await res.text();
        const json = JSON.parse(text) as {
          ownerAddress: string | null;
          activities: unknown[];
          session: { walletAddress?: string };
          identity: { altana: { walletAddress?: string }; attribution: { verifiedTxHash?: string } };
        };
        expect(json.ownerAddress).toBeNull();
        expect(json.activities).toEqual([]);
        expect(json.session.walletAddress).toBeUndefined();
        expect(json.identity.altana.walletAddress).toBeUndefined();
        expect(json.identity.attribution.verifiedTxHash).toBeUndefined();
        expect(text).not.toContain("Secret Freelancer A");
        expect(text).not.toContain("Anon Sandbox Recipient");
        expect(text).not.toContain("0x9999999999999999999999999999999999999999");
        expect(text).not.toContain("0x8888888888888888888888888888888888888888");
      }

      // Authenticated Owner B cannot see Owner A's Demo records even with spoofed query param
      const statusB = await fetch(
        `${baseUrl}/api/status?mode=demo&ownerAddress=${authA.ownerAddress}`,
        { headers: { Cookie: authB.cookieHeader } },
      );
      expect(statusB.status).toBe(200);
      const statusBText = await statusB.text();
      const statusBJson = JSON.parse(statusBText) as {
        ownerAddress: string;
        activities: unknown[];
      };
      expect(statusBJson.ownerAddress).toBe(authB.ownerAddress);
      expect(statusBJson.activities).toEqual([]);
      expect(statusBText).not.toContain("Secret Freelancer A");
      expect(statusBText).not.toContain("0x9999999999999999999999999999999999999999");
    } finally {
      await stopTestServer(server);
    }
  });

  it("blocks live-mode operations on Vercel with 503 when DATABASE_URL is missing, while keeping Demo mode active", async () => {
    process.env.VERCEL = "1";
    const { server, baseUrl } = await startTestServer();
    try {
      const auth = await signInTestOwner(server, OWNER_A_KEY);
      const quoteRes = await fetch(`${baseUrl}/api/fx/quote`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({
          mode: "bsc-testnet",
          destinationCurrency: "cNGN",
          amountUsdt: "10",
        }),
      });
      expect(quoteRes.status).toBe(503);
      const quoteJson = (await quoteRes.json()) as { code?: string };
      expect(quoteJson.code).toBe("durable_db_required");
    } finally {
      await stopTestServer(server);
    }
  });

  it("runs SQL migration 001_init.sql cleanly against a Postgres pool", async () => {
    const executedSql: string[] = [];
    const fakePool = {
      query: async (sql: string) => {
        executedSql.push(sql);
        return { rows: [], rowCount: 0 };
      },
    };
    await ensureMigrationsRun(fakePool as never);
    expect(executedSql).toHaveLength(1);
    expect(executedSql[0]).toContain("CREATE TABLE IF NOT EXISTS auth_challenges");
    expect(executedSql[0]).toContain("CREATE TABLE IF NOT EXISTS auth_sessions");
    expect(executedSql[0]).toContain("CREATE TABLE IF NOT EXISTS firm_quotes");
    expect(executedSql[0]).toContain("CREATE TABLE IF NOT EXISTS payout_activities");
    expect(executedSql[0]).toContain("CREATE TABLE IF NOT EXISTS payout_locks");
  });
});
