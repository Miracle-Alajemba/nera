import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  encodeErc8004AgentUri,
  erc8004RegisterPermissions,
  parseAttribution,
  withErc8004Registration,
} from "@altananetwork/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import {
  CELO_MAINNET_CHAIN_ID,
  ERC8004_REGISTRIES,
  EXPECTED_OWNER_PASSKEY_WALLET,
  getCorridorConfig,
} from "../shared/corridors.js";
import {
  LOOPS_ASSIGNED_ATTRIBUTION_CODE,
  MIN_ERC8004_GAS_BALANCE_WEI,
  buildTaggedErc8004Calls,
  executeOnchainPayout,
  registerOnchainErc8004Identity,
} from "../server/altana.js";
import { app } from "../server/index.js";
import { getTenantIdentity, saveTenantSession } from "../server/state.js";

const STATE_FILE = path.join(os.tmpdir(), `nera-erc8004-test-${process.pid}.json`);
const TEST_OWNER = "0x1111111111111111111111111111111111111111";

const FAKE_SIGNER = {
  publicKey: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
  sign: async () => "0x" as const,
} as never;

async function seedAuthorizedLoopsSession(ownerAddress = TEST_OWNER): Promise<void> {
  await saveTenantSession(ownerAddress, {
    walletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
    publicKey: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    permissions: {
      calls: erc8004RegisterPermissions(CELO_MAINNET_CHAIN_ID),
      spend: [{ limit: "500000000000000000", period: "day" }],
    },
    expiry: Math.floor(Date.now() / 1000) + 3600,
    chainId: CELO_MAINNET_CHAIN_ID,
    status: "enforced_onchain",
    spendCapUsdt: "100",
    spendCapLocal: "150000",
    allowedContracts: [ERC8004_REGISTRIES[CELO_MAINNET_CHAIN_ID]],
  });
}

describe("ERC-8004 Celo Mainnet registration gates, authorization, duplicate/gas safeguards, attribution, and readback", () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.NERA_STATE_FILE = STATE_FILE;
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.ENABLE_MAINNET_EXECUTION;
    delete process.env.ENABLE_ERC8004_REGISTRATION;
    delete process.env.CELO_ATTRIBUTION_CODE;
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...prevEnv };
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
  });

  it("separates ENABLE_ERC8004_REGISTRATION from ENABLE_MAINNET_EXECUTION", async () => {
    process.env.ENABLE_MAINNET_EXECUTION = "true";
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    const blockedReg = await registerOnchainErc8004Identity({
      mode: "celo-mainnet",
      name: "Nera",
      description: "Desc",
      endpoint: "https://nera.example",
      ownerAddress: TEST_OWNER,
    });
    expect(blockedReg.ok).toBe(false);
    if (!blockedReg.ok) {
      expect(blockedReg.error).toContain("ENABLE_ERC8004_REGISTRATION=true");
    }

    delete process.env.ENABLE_MAINNET_EXECUTION;
    process.env.ENABLE_ERC8004_REGISTRATION = "true";
    const corridor = getCorridorConfig("celo-mainnet", "cNGN");
    const blockedPayout = await executeOnchainPayout({
      mode: "celo-mainnet",
      corridor,
      recipientWallet: "0x3333333333333333333333333333333333333333",
      ownerAddress: TEST_OWNER,
      quote: {
        mode: "firm_quote",
        chainId: CELO_MAINNET_CHAIN_ID,
        sellSymbol: "USD₮",
        buySymbol: "cNGN",
        sellDecimals: 6,
        buyDecimals: 6,
        sellAmountAtomic: "10000000",
        takerPaysAtomic: "10000000",
        buyAmountAtomic: "15000000000",
        feeAmountAtomic: "0",
        rateRay: "1500",
        effectiveRateDisplay: "1 USD₮ ≈ 1,500.00 cNGN",
        rfqId: "rfq_gate_test",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        fetchedAt: new Date().toISOString(),
        note: "test",
        transactions: {
          swap: {
            to: corridor.settlementContracts[0],
            data: "0x1234",
            value: "0",
            chainId: CELO_MAINNET_CHAIN_ID,
          },
        },
      },
    });
    expect(blockedPayout.ok).toBe(false);
    if (!blockedPayout.ok) {
      expect(blockedPayout.error).toContain("Mainnet execution is gated");
    }
  });

  it("requires authenticated owner on POST /api/identity/register and verifiable Loops-wallet authorization", async () => {
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Server failed to bind");
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/identity/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "celo-mainnet", name: "Nera" }),
      });
      expect(res.status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Authenticated EOA without verified Altana authorization for 0x2140...6c50 is blocked
    process.env.ENABLE_ERC8004_REGISTRATION = "true";
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    const registerAgent = vi.fn();
    const unauthorizedRes = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        registerAgent,
      },
    );
    expect(unauthorizedRes.ok).toBe(false);
    if (!unauthorizedRes.ok) {
      expect(unauthorizedRes.error).toContain("no active, verified Altana authorization");
    }
    expect(registerAgent).not.toHaveBeenCalled();
  });

  it("blocks registration when derived Altana wallet does not match Loops wallet 0x2140...6c50", async () => {
    process.env.ENABLE_ERC8004_REGISTRATION = "true";
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    await seedAuthorizedLoopsSession();
    const registerAgent = vi.fn();

    const wrongWallet = privateKeyToAccount(
      "0x2222222222222222222222222222222222222222222222222222222222222222",
    ).address;

    const result = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: wrongWallet }),
        registerAgent,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("Altana wallet/signer mismatch");
      expect(result.error).toContain(EXPECTED_OWNER_PASSKEY_WALLET);
    }
    expect(registerAgent).not.toHaveBeenCalled();
  });

  it("fails safely on insufficient or unknown native CELO gas balance before minting", async () => {
    process.env.ENABLE_ERC8004_REGISTRATION = "true";
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    await seedAuthorizedLoopsSession();
    const registerAgent = vi.fn();

    const unknownBalRes = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => {
          throw new Error("RPC balance unreachable");
        },
        registerAgent,
      },
    );
    expect(unknownBalRes.ok).toBe(false);
    if (!unknownBalRes.ok) expect(unknownBalRes.error).toContain("gas balance preflight failed");
    expect(registerAgent).not.toHaveBeenCalled();

    const lowBalRes = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => MIN_ERC8004_GAS_BALANCE_WEI - 1n,
        registerAgent,
      },
    );
    expect(lowBalRes.ok).toBe(false);
    if (!lowBalRes.ok) expect(lowBalRes.error).toContain("Insufficient native gas balance");
    expect(registerAgent).not.toHaveBeenCalled();
  });

  it("prevents duplicate mints on retries and resumes pending_uri registration", async () => {
    process.env.ENABLE_ERC8004_REGISTRATION = "true";
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    await seedAuthorizedLoopsSession();

    const record = {
      type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1" as const,
      name: "Nera",
      description: "Desc",
      image: "",
      services: [{ name: "web", endpoint: "https://nera.example" }],
      registrations: [],
    };

    // 1) Existing onchain balance > 0 with no local record blocks duplicate mint
    const registerBlocked = vi.fn();
    const dupOnchain = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => MIN_ERC8004_GAS_BALANCE_WEI * 10n,
        getAgentCount: async () => 1n,
        registerAgent: registerBlocked,
      },
    );
    expect(dupOnchain.ok).toBe(false);
    if (!dupOnchain.ok) expect(dupOnchain.error).toContain("already holds 1 ERC-8004");
    expect(registerBlocked).not.toHaveBeenCalled();

    // 2) Partial failure: register succeeds (#101), setAgentUri fails -> persists pending_uri
    const registerOnce = vi.fn(async () => ({
      agentId: 101n,
      transactionHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const,
    }));
    const partialRes = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => MIN_ERC8004_GAS_BALANCE_WEI * 10n,
        getAgentCount: async () => 0n,
        registerAgent: registerOnce,
        setAgentUri: async () => {
          throw new Error("Transient relay timeout on setAgentURI");
        },
      },
    );
    expect(partialRes.ok).toBe(false);
    expect(registerOnce).toHaveBeenCalledTimes(1);
    const pending = await getTenantIdentity(TEST_OWNER);
    expect(pending?.status).toBe("pending_uri");
    expect(pending?.agentId).toBe("101");

    // 3) Retry resumes setAgentURI + readback + attribution WITHOUT calling registerAgent again
    const registerOnRetry = vi.fn();
    const setUriOnRetry = vi.fn(async () => ({
      transactionHash: "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
    }));
    const resumedRes = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => MIN_ERC8004_GAS_BALANCE_WEI * 10n,
        registerAgent: registerOnRetry,
        setAgentUri: setUriOnRetry,
        getAgent: async () => ({
          owner: EXPECTED_OWNER_PASSKEY_WALLET,
          agentUri: encodeErc8004AgentUri(
            withErc8004Registration(record, 101n, CELO_MAINNET_CHAIN_ID),
          ),
        }),
        verifyTransactionAttribution: async () => ({
          codes: ["altana", LOOPS_ASSIGNED_ATTRIBUTION_CODE],
        }),
      },
    );
    expect(resumedRes.ok).toBe(true);
    expect(registerOnRetry).not.toHaveBeenCalled();
    expect(setUriOnRetry).toHaveBeenCalledTimes(1);
    const verified = await getTenantIdentity(TEST_OWNER);
    expect(verified?.status).toBe("verified");
    expect(verified?.attributionVerified).toBe(true);
  });

  it("blocks missing Loops tag, verifies tagged vs untagged confirmed transactions, and enforces readback", async () => {
    process.env.ENABLE_ERC8004_REGISTRATION = "true";
    await seedAuthorizedLoopsSession();
    const registerAgent = vi.fn();

    const missingTagRes = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        registerAgent,
      },
    );
    expect(missingTagRes.ok).toBe(false);
    expect(registerAgent).not.toHaveBeenCalled();

    const built = buildTaggedErc8004Calls({
      chainId: CELO_MAINNET_CHAIN_ID,
      agentUri: "data:application/json;base64,e30=",
      agentId: 77n,
      updatedAgentUri: "data:application/json;base64,eyJhZ2VudElkIjo3N30=",
      attributionCode: LOOPS_ASSIGNED_ATTRIBUTION_CODE,
    });
    expect(parseAttribution(built.registerCall.data)?.codes).toContain(
      LOOPS_ASSIGNED_ATTRIBUTION_CODE,
    );
    expect(parseAttribution(built.setUriCall!.data)?.codes).toContain(
      LOOPS_ASSIGNED_ATTRIBUTION_CODE,
    );

    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    const record = {
      type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1" as const,
      name: "Nera",
      description: "Desc",
      image: "",
      services: [{ name: "web", endpoint: "https://nera.example" }],
      registrations: [],
    };

    // Untagged confirmed transaction (e.g. SDK untaggedCalls fallback) fails closed
    const untaggedConfirmed = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => MIN_ERC8004_GAS_BALANCE_WEI * 10n,
        getAgentCount: async () => 0n,
        registerAgent: async () => ({
          agentId: 105n,
          transactionHash: "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        }),
        setAgentUri: async () => ({
          transactionHash: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
        }),
        getAgent: async () => ({
          owner: EXPECTED_OWNER_PASSKEY_WALLET,
          agentUri: encodeErc8004AgentUri(
            withErc8004Registration(record, 105n, CELO_MAINNET_CHAIN_ID),
          ),
        }),
        verifyTransactionAttribution: async () => ({ codes: ["altana"] }),
      },
    );
    expect(untaggedConfirmed.ok).toBe(false);
    if (!untaggedConfirmed.ok) {
      expect(untaggedConfirmed.error).toContain("does not carry Loops attribution");
    }
    const storedAfterUntagged = await getTenantIdentity(TEST_OWNER);
    expect(storedAfterUntagged?.status).toBe("pending_readback");
    expect(storedAfterUntagged?.attributionVerified).toBe(false);

    // Failed readback does not swallow error or mark verified
    const badReadback = await registerOnchainErc8004Identity(
      {
        mode: "celo-mainnet",
        name: "Nera",
        description: "Desc",
        endpoint: "https://nera.example",
        ownerAddress: TEST_OWNER,
      },
      {
        getSigner: () => FAKE_SIGNER,
        createWallet: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
        getNativeBalance: async () => MIN_ERC8004_GAS_BALANCE_WEI * 10n,
        getAgent: async () => ({
          owner: "0x4444444444444444444444444444444444444444",
          agentUri: encodeErc8004AgentUri(
            withErc8004Registration(record, 105n, CELO_MAINNET_CHAIN_ID),
          ),
        }),
      },
    );
    expect(badReadback.ok).toBe(false);
    if (!badReadback.ok) expect(badReadback.error).toContain("readback owner mismatch");
  });
});
