import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import type { PayoutDraft, QuoteResult, SessionPermissionsConfig } from "../shared/types.js";
import { deriveAuthorizedSessionPermissions } from "../server/altana.js";
import { app } from "../server/index.js";
import { saveState, saveTenantSession, type PersistedSessionState } from "../server/state.js";
import { signInTestOwner } from "./helpers/authTestHelper.js";

const STATE_FILE = path.join(os.tmpdir(), `nera-auth-test-${process.pid}.json`);

function makeMockDraft(overrides: Partial<PayoutDraft> = {}): PayoutDraft {
  return {
    id: `draft_${Date.now()}_${Math.random().toString(16).slice(2)}`,
    recipientName: "Amara Okafor",
    recipientWallet: "0x1111111111111111111111111111111111111111",
    outsideTeamConfirmed: true,
    recipientConsentConfirmed: true,
    amountUsdt: "10",
    destinationCurrency: "cNGN",
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeMockQuote(mode: "bsc-testnet" | "celo-mainnet" = "bsc-testnet"): QuoteResult {
  const corridor = getCorridorConfig(mode, "cNGN");
  return {
    mode: "firm_quote",
    chainId: corridor.chainId,
    sellSymbol: corridor.sellToken.symbol,
    buySymbol: corridor.buyToken.symbol,
    sellDecimals: corridor.sellToken.decimals,
    buyDecimals: corridor.buyToken.decimals,
    sellAmountAtomic: parseTokenAmount("10", corridor.sellToken.decimals).toString(),
    takerPaysAtomic: parseTokenAmount("10", corridor.sellToken.decimals).toString(),
    buyAmountAtomic: parseTokenAmount("14000", corridor.buyToken.decimals).toString(),
    feeAmountAtomic: "5000000000000000",
    rateRay: "1400",
    effectiveRateDisplay: "1 USD₮ ≈ 1,400.00 cNGN",
    rfqId: `rfq_${Date.now()}_${Math.random().toString(16).slice(2)}`,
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
    note: "mock firm quote",
  };
}

function makePersistedSession(
  overrides: Partial<PersistedSessionState> = {},
): PersistedSessionState {
  const corridor = getCorridorConfig("bsc-testnet", "cNGN");
  return {
    walletAddress: "0x2222222222222222222222222222222222222222",
    publicKey: "0x3333333333333333333333333333333333333333",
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
    buySymbol: corridor.buyToken.symbol,
    allowedContracts: [...corridor.settlementContracts],
    ...overrides,
  };
}

async function postExecute(
  body: Record<string, unknown>,
  options?: {
    seedSession?: PersistedSessionState | null;
  },
): Promise<{
  status: number;
  json: Record<string, unknown>;
}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Failed to bind ephemeral server");
  }
  try {
    const isDemo = body.mode === "demo";
    let headers: Record<string, string> = { "Content-Type": "application/json" };
    if (!isDemo) {
      const auth = await signInTestOwner(server);
      headers = auth.headers;
      if (options?.seedSession !== undefined) {
        await saveTenantSession(auth.ownerAddress, options.seedSession);
      } else {
        const disk = (await import("../server/state.js")).loadState();
        if (disk.session) {
          await saveTenantSession(auth.ownerAddress, disk.session);
        }
      }
    }
    const res = await fetch(`http://127.0.0.1:${address.port}/api/payout/execute`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("server-side payout authorization", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.NERA_STATE_FILE = STATE_FILE;
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...prevEnv };
    if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
  });

  it("derives valid authorized actions solely from a persisted active Altana session", () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    const session = makePersistedSession();
    const auth = deriveAuthorizedSessionPermissions({ session, corridor });

    expect(auth.ok).toBe(true);
    expect(auth.permissions.allowTokenApproval).toBe(true);
    expect(auth.permissions.allowSwapExecution).toBe(true);
    expect(auth.permissions.allowFreelancerTransfer).toBe(true);
    expect(auth.permissions.spendCapUsdt).toBe("100");
    expect(auth.permissions.allowedContracts).toEqual(corridor.settlementContracts);
  });

  it("rejects live payout when client JSON tries to flip denied actions to allowed", async () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    // Persisted session lacks buyToken transfer permission
    const underScoped = makePersistedSession({
      permissions: {
        calls: [
          { to: corridor.sellToken.address, signature: "approve(address,uint256)" },
          { to: corridor.settlementContracts[0] },
        ],
      },
    });
    saveState({ session: underScoped, identity: null, activities: [] });

    const spoofedClientPermissions: SessionPermissionsConfig = {
      spendCapUsdt: "999999",
      spendCapLocal: "999999999",
      expiryHours: 168,
      allowedContracts: corridor.settlementContracts,
      allowTokenApproval: true,
      allowSwapExecution: true,
      allowFreelancerTransfer: true,
    };

    const { status, json } = await postExecute({
      mode: "bsc-testnet",
      draft: makeMockDraft(),
      quote: makeMockQuote("bsc-testnet"),
      permissions: spoofedClientPermissions,
      ownerApproved: true,
    });

    expect(status).toBe(400);
    expect(json.ok).toBe(false);
    expect(String(json.error)).toContain("cNGN.transfer");
  });

  it("rejects live payout when session is missing, revoked, expired, or scoped to another chain/token", async () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    const spoofedPermissions: SessionPermissionsConfig = {
      spendCapUsdt: "100",
      spendCapLocal: "200000",
      expiryHours: 24,
      allowedContracts: corridor.settlementContracts,
      allowTokenApproval: true,
      allowSwapExecution: true,
      allowFreelancerTransfer: true,
    };

    // 1. Missing session
    saveState({ session: null, identity: null, activities: [] });
    const missingRes = await postExecute({
      mode: "bsc-testnet",
      draft: makeMockDraft(),
      quote: makeMockQuote("bsc-testnet"),
      permissions: spoofedPermissions,
      ownerApproved: true,
    });
    expect(missingRes.status).toBe(400);
    expect(String(missingRes.json.error)).toContain("No active onchain Altana session");

    // 2. Revoked session
    saveState({
      session: makePersistedSession({ status: "revoked" }),
      identity: null,
      activities: [],
    });
    const revokedRes = await postExecute({
      mode: "bsc-testnet",
      draft: makeMockDraft(),
      quote: makeMockQuote("bsc-testnet"),
      permissions: spoofedPermissions,
      ownerApproved: true,
    });
    expect(revokedRes.status).toBe(400);
    expect(String(revokedRes.json.error)).toContain("revoked");

    // 3. Expired session
    saveState({
      session: makePersistedSession({ expiry: Math.floor(Date.now() / 1000) - 60 }),
      identity: null,
      activities: [],
    });
    const expiredRes = await postExecute({
      mode: "bsc-testnet",
      draft: makeMockDraft(),
      quote: makeMockQuote("bsc-testnet"),
      permissions: spoofedPermissions,
      ownerApproved: true,
    });
    expect(expiredRes.status).toBe(400);
    expect(String(expiredRes.json.error)).toContain("expired");

    // 4. Wrong chain / wrong token scope
    const wrongChain = deriveAuthorizedSessionPermissions({
      session: makePersistedSession({ chainId: 42220 }),
      corridor,
    });
    expect(wrongChain.ok).toBe(false);

    const wrongToken = deriveAuthorizedSessionPermissions({
      session: makePersistedSession({
        buyTokenAddress: "0x9999999999999999999999999999999999999999",
        buySymbol: "IDRX",
      }),
      corridor,
    });
    expect(wrongToken.ok).toBe(false);
  });

  it("preserves simulated Demo mode execution without invoking onchain signing or broadcast", async () => {
    const corridor = getCorridorConfig("demo", "cNGN");
    const quote: QuoteResult = {
      mode: "live_preview",
      chainId: corridor.chainId,
      sellSymbol: corridor.sellToken.symbol,
      buySymbol: corridor.buyToken.symbol,
      sellDecimals: corridor.sellToken.decimals,
      buyDecimals: corridor.buyToken.decimals,
      sellAmountAtomic: parseTokenAmount("10", corridor.sellToken.decimals).toString(),
      takerPaysAtomic: parseTokenAmount("10", corridor.sellToken.decimals).toString(),
      buyAmountAtomic: parseTokenAmount("15000", corridor.buyToken.decimals).toString(),
      feeAmountAtomic: "2000",
      rateRay: "1500",
      effectiveRateDisplay: "1 USD₮ ≈ 1,500.00 cNGN",
      fetchedAt: new Date().toISOString(),
      note: "mock demo preview",
    };

    const { status, json } = await postExecute({
      mode: "demo",
      draft: makeMockDraft(),
      quote,
      permissions: {
        spendCapUsdt: "100",
        spendCapLocal: "200000",
        expiryHours: 24,
        allowedContracts: corridor.settlementContracts,
        allowTokenApproval: true,
        allowSwapExecution: true,
        allowFreelancerTransfer: true,
      },
      ownerApproved: true,
    });

    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.simulated).toBe(true);
    expect((json.item as { mode?: string })?.mode).toBe("simulated");
  });
});
