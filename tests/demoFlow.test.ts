import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import { evaluatePayoutPolicy } from "../shared/policy.js";
import type {
  ActiveSessionInfo,
  PayoutActivityItem,
  PayoutDraft,
  QuoteResult,
  SessionPermissionsConfig,
} from "../shared/types.js";
import { app } from "../server/index.js";
import { signInTestOwner } from "./helpers/authTestHelper.js";

const STATE_FILE = path.join(os.tmpdir(), `nera-demo-test-${process.pid}.json`);

function makeDemoDraft(overrides: Partial<PayoutDraft> = {}): PayoutDraft {
  return {
    id: `demo_draft_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    recipientName: "Amara Okafor",
    recipientWallet: "0x1111111111111111111111111111111111111111",
    outsideTeamConfirmed: true,
    recipientConsentConfirmed: true,
    amountUsdt: "25",
    destinationCurrency: "cNGN",
    note: "Design sprint payout",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeDemoPreviewQuote(amountUsdt = "25"): QuoteResult {
  const corridor = getCorridorConfig("celo-mainnet", "cNGN");
  const sellAtomic = parseTokenAmount(amountUsdt, corridor.sellToken.decimals);
  return {
    mode: "live_preview",
    chainId: corridor.chainId,
    sellSymbol: corridor.sellToken.symbol,
    buySymbol: corridor.buyToken.symbol,
    sellDecimals: corridor.sellToken.decimals,
    buyDecimals: corridor.buyToken.decimals,
    sellAmountAtomic: sellAtomic.toString(),
    takerPaysAtomic: sellAtomic.toString(),
    buyAmountAtomic: parseTokenAmount("39000", corridor.buyToken.decimals).toString(),
    feeAmountAtomic: "5000",
    rateRay: "1560",
    effectiveRateDisplay: "1 USD₮ ≈ 1,560.00 cNGN",
    fetchedAt: new Date().toISOString(),
    note: "Indicative Textile FX preview (simulated demo)",
  };
}

function makeDemoPermissions(
  overrides: Partial<SessionPermissionsConfig> = {},
): SessionPermissionsConfig {
  const corridor = getCorridorConfig("celo-mainnet", "cNGN");
  return {
    spendCapUsdt: "250",
    spendCapLocal: "400000",
    expiryHours: 24,
    allowedContracts: [...corridor.settlementContracts],
    allowTokenApproval: true,
    allowSwapExecution: true,
    allowFreelancerTransfer: true,
    ...overrides,
  };
}

async function callApi(
  method: "GET" | "POST",
  route: string,
  body?: Record<string, unknown>,
  headersOverride?: Record<string, string>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Failed to bind ephemeral server");
  }
  try {
    const res = await fetch(`http://127.0.0.1:${addr.port}${route}`, {
      method,
      headers: headersOverride ?? (body ? { "Content-Type": "application/json" } : undefined),
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function withDemoServer<T>(
  fn: (baseUrl: string, server: http.Server) => Promise<T>,
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("Failed to bind ephemeral server");
  }
  try {
    return await fn(`http://127.0.0.1:${addr.port}`, server);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Demo mode end-to-end payout workflow", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.NERA_STATE_FILE = STATE_FILE;
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
  });

  it("rejects invalid demo input (bad wallet, missing consent, zero amount, or missing quote)", async () => {
    const corridor = getCorridorConfig("celo-mainnet", "cNGN");
    const session: ActiveSessionInfo = {
      status: "ui_draft",
      allowedContracts: corridor.settlementContracts,
    };

    const badWalletPolicy = evaluatePayoutPolicy({
      mode: "demo",
      draft: makeDemoDraft({ recipientWallet: "0xnot-an-address" }),
      corridor,
      quote: makeDemoPreviewQuote("25"),
      permissions: makeDemoPermissions(),
      session,
    });
    expect(badWalletPolicy.allowed).toBe(false);
    expect(badWalletPolicy.checks.find((c) => c.id === "recipient_address")?.passed).toBe(false);

    const noConsentRes = await callApi("POST", "/api/payout/execute", {
      mode: "demo",
      draft: makeDemoDraft({ recipientConsentConfirmed: false }),
      quote: makeDemoPreviewQuote("25"),
      permissions: makeDemoPermissions(),
      ownerApproved: true,
    });
    expect(noConsentRes.status).toBe(400);
    expect(noConsentRes.json.ok).toBe(false);

    const missingQuoteRes = await callApi("POST", "/api/payout/execute", {
      mode: "demo",
      draft: makeDemoDraft(),
      quote: null,
      permissions: makeDemoPermissions(),
      ownerApproved: true,
    });
    expect(missingQuoteRes.status).toBe(400);
    expect(missingQuoteRes.json.ok).toBe(false);
  });

  it("rejects demo payout when a required permission or spend cap denies the action", async () => {
    const deniedActionRes = await callApi("POST", "/api/payout/execute", {
      mode: "demo",
      draft: makeDemoDraft(),
      quote: makeDemoPreviewQuote("25"),
      permissions: makeDemoPermissions({ allowFreelancerTransfer: false }),
      ownerApproved: true,
    });
    expect(deniedActionRes.status).toBe(400);
    expect(deniedActionRes.json.ok).toBe(false);

    const overCapRes = await callApi("POST", "/api/payout/execute", {
      mode: "demo",
      draft: makeDemoDraft({ amountUsdt: "25" }),
      quote: makeDemoPreviewQuote("25"),
      permissions: makeDemoPermissions({ spendCapUsdt: "10" }),
      ownerApproved: true,
    });
    expect(overCapRes.status).toBe(400);
    expect(overCapRes.json.ok).toBe(false);
  });

  it("requires explicit owner approval before recording a demo simulation", async () => {
    const unapprovedRes = await callApi("POST", "/api/payout/execute", {
      mode: "demo",
      draft: makeDemoDraft(),
      quote: makeDemoPreviewQuote("25"),
      permissions: makeDemoPermissions(),
      ownerApproved: false,
    });
    expect(unapprovedRes.status).toBe(400);
    expect(unapprovedRes.json.ok).toBe(false);
    expect(String(unapprovedRes.json.error)).toContain("Explicit owner approval is required");
  });

  it("records a clearly labeled SIMULATED DEMO ledger entry and blocks repeated submission", async () => {
    const draft = makeDemoDraft({ id: "demo_fixed_key_1" });
    const quote = makeDemoPreviewQuote("25");
    const permissions = makeDemoPermissions();

    await withDemoServer(async (baseUrl, server) => {
      const auth = await signInTestOwner(server);
      const successRes = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({
          mode: "demo",
          draft,
          quote,
          permissions,
          ownerApproved: true,
          idempotencyKey: draft.id,
        }),
      });
      const successJson = (await successRes.json()) as Record<string, unknown>;

      expect(successRes.status).toBe(200);
      expect(successJson.ok).toBe(true);
      expect(successJson.simulated).toBe(true);

      const item = successJson.item as PayoutActivityItem;
      expect(item.mode).toBe("simulated");
      expect(item.status).toBe("confirmed");
      expect(item.txHash).toBeUndefined();
      expect(item.callsId).toBeUndefined();
      expect(item.explorerUrl).toBeUndefined();
      expect(item.recipientName).toBe("Amara Okafor");
      expect(item.buyAmountDisplay).toBe("39,000");

      // Ledger persists for the authenticated owner and is returned by GET /api/status
      const statusRes = await fetch(`${baseUrl}/api/status?mode=demo`, {
        headers: { Cookie: auth.cookieHeader },
      });
      const statusJson = (await statusRes.json()) as Record<string, unknown>;
      expect(statusRes.status).toBe(200);
      const activities = statusJson.activities as PayoutActivityItem[];
      expect(activities).toHaveLength(1);
      expect(activities[0]?.id).toBe(item.id);
      expect(activities[0]?.mode).toBe("simulated");

      // Repeated submission with the same idempotency key is rejected (409)
      const duplicateRes = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({
          mode: "demo",
          draft,
          quote,
          permissions,
          ownerApproved: true,
          idempotencyKey: draft.id,
        }),
      });
      const duplicateJson = (await duplicateRes.json()) as Record<string, unknown>;
      expect(duplicateRes.status).toBe(409);
      expect(duplicateJson.ok).toBe(false);
      expect(String(duplicateJson.error)).toContain("Duplicate payout prevented");

      // Repeated submission of the same draft.id even with a different idempotencyKey is rejected (409)
      const retryDifferentKeyRes = await fetch(`${baseUrl}/api/payout/execute`, {
        method: "POST",
        headers: auth.headers,
        body: JSON.stringify({
          mode: "demo",
          draft,
          quote,
          permissions,
          ownerApproved: true,
          idempotencyKey: "retry_alt_key_1",
        }),
      });
      const retryJson = (await retryDifferentKeyRes.json()) as Record<string, unknown>;
      expect(retryDifferentKeyRes.status).toBe(409);
      expect(retryJson.ok).toBe(false);

      const finalStatus = await fetch(`${baseUrl}/api/status?mode=demo`, {
        headers: { Cookie: auth.cookieHeader },
      });
      const finalJson = (await finalStatus.json()) as Record<string, unknown>;
      expect((finalJson.activities as PayoutActivityItem[])).toHaveLength(1);
    });
  });

  it("produces exactly one SIMULATED DEMO ledger entry under concurrent rapid approvals", async () => {
    const draft = makeDemoDraft({ id: "demo_concurrent_1" });
    const quote = makeDemoPreviewQuote("25");
    const permissions = makeDemoPermissions();
    const payload = {
      mode: "demo",
      draft,
      quote,
      permissions,
      ownerApproved: true,
      idempotencyKey: draft.id,
    };

    await withDemoServer(async (baseUrl, server) => {
      const auth = await signInTestOwner(server);
      const [r1, r2] = await Promise.all([
        fetch(`${baseUrl}/api/payout/execute`, {
          method: "POST",
          headers: auth.headers,
          body: JSON.stringify(payload),
        }),
        fetch(`${baseUrl}/api/payout/execute`, {
          method: "POST",
          headers: auth.headers,
          body: JSON.stringify(payload),
        }),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const statusRes = await fetch(`${baseUrl}/api/status?mode=demo`, {
        headers: { Cookie: auth.cookieHeader },
      });
      const statusJson = (await statusRes.json()) as Record<string, unknown>;
      const activities = statusJson.activities as PayoutActivityItem[];
      expect(activities).toHaveLength(1);
      expect(activities[0]?.mode).toBe("simulated");
      expect(activities[0]?.draftId).toBe(draft.id);
    });
  });
});
