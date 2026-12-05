import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@altananetwork/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@altananetwork/sdk")>();
  return {
    ...actual,
    erc8004AgentCount: vi.fn(async () => 0n),
  };
});
import { evaluatePayoutPolicy } from "../shared/policy.js";
import type {
  ActiveSessionInfo,
  CorridorConfig,
  IdentityAttributionStatus,
  PayoutActivityItem,
  PayoutDraft,
  QuoteResult,
  SessionPermissionsConfig,
} from "../shared/types.js";
import { executeOnchainPayout, getWalletAndIdentityStatus } from "../server/altana.js";
import { IdentityPanel } from "../src/components/IdentityPanel.js";
import { PayoutDetailDialog } from "../src/components/PayoutDetailDialog.js";

const TEST_CORRIDOR: CorridorConfig = {
  id: "celo-usdt-cngn",
  chainId: 42220,
  chainName: "Celo Mainnet",
  sellToken: {
    symbol: "USDT",
    name: "Tether USD",
    address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
    decimals: 6,
  },
  buyToken: {
    symbol: "cNGN",
    name: "Compliant Naira",
    address: "0x17CDB2a01e7a34CbB3DD4b83260B05d0274C8dab",
    decimals: 6,
  },
  feeBps: 25,
  textileSupported: true,
  settlementContracts: ["0x3333333333333333333333333333333333333333"],
  explorerBaseUrl: "https://celoscan.io",
};

const TEST_QUOTE: QuoteResult = {
  mode: "firm_quote",
  chainId: 42220,
  sellSymbol: "USDT",
  buySymbol: "cNGN",
  sellDecimals: 6,
  buyDecimals: 6,
  sellAmountAtomic: "25000000",
  takerPaysAtomic: "25000000",
  buyAmountAtomic: "40000000000",
  feeAmountAtomic: "100000",
  rateRay: "1600000000000000000000000000000",
  effectiveRateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  reactor: "0x3333333333333333333333333333333333333333",
  transactions: {
    swap: {
      to: "0x3333333333333333333333333333333333333333",
      data: "0x12345678",
      value: "0",
      chainId: 42220,
    },
  },
  fetchedAt: new Date().toISOString(),
  note: "Firm quote",
};

const TEST_DRAFT: PayoutDraft = {
  id: "draft-1",
  recipientName: "Ama",
  recipientWallet: "0x1111111111111111111111111111111111111111",
  outsideTeamConfirmed: true,
  recipientConsentConfirmed: true,
  amountUsdt: "25",
  destinationCurrency: "cNGN",
  note: "November design work",
  createdAt: new Date().toISOString(),
};

const TEST_PERMISSIONS: SessionPermissionsConfig = {
  spendCapUsdt: "200",
  spendCapLocal: "400000",
  expiryHours: 24,
  allowedContracts: ["0x3333333333333333333333333333333333333333"],
  allowTokenApproval: true,
  allowSwapExecution: true,
  allowFreelancerTransfer: true,
};

const TEST_SESSION: ActiveSessionInfo = {
  status: "enforced_onchain",
  walletAddress: "0x2222222222222222222222222222222222222222",
  chainId: 42220,
  expiryUnix: Math.floor(Date.now() / 1000) + 86400,
  spendCapUsdt: "200",
  spendCapLocal: "400000",
  allowedContracts: ["0x3333333333333333333333333333333333333333"],
};

const BASE_TEXTILE_ALTANA = {
  textile: {
    hasLiveKey: false,
    hasTestKey: false,
    previewAvailable: true,
  },
  altana: {
    configured: false,
    mainnetExecutionEnabled: false,
  },
};

const READY_IDENTITY: IdentityAttributionStatus = {
  attribution: {
    status: "configured",
    code: "nera-celo-01",
    verifiedOnTx: false,
  },
  erc8004: {
    status: "registered",
    agentId: "42",
    chainId: 42220,
    registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
    agentPageUrl: "https://8004scan.io/agents/celo/42",
  },
  ...BASE_TEXTILE_ALTANA,
};

describe("Hackathon identity and transaction-tag readiness", () => {
  const prevEnv = { ...process.env };
  let tempStateFile: string;

  beforeEach(() => {
    tempStateFile = path.join(os.tmpdir(), `nera-hackathon-test-${process.pid}-${Date.now()}.json`);
    process.env.NERA_STATE_FILE = tempStateFile;
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    if (fs.existsSync(tempStateFile)) {
      fs.unlinkSync(tempStateFile);
    }
  });

  it("renders IdentityPanel readiness states for Celo Mainnet, Testnet rehearsal, and Demo Sandbox", () => {
    const verifiedIdentity: IdentityAttributionStatus = {
      attribution: {
        status: "configured",
        code: "nera-celo-01",
        verifiedOnTx: true,
        verifiedTxHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        verifiedCodes: ["nera-celo-01"],
      },
      erc8004: {
        status: "registered",
        agentId: "42",
        chainId: 42220,
        registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
        agentPageUrl: "https://8004scan.io/agents/celo/42",
      },
      ...BASE_TEXTILE_ALTANA,
    };

    const mainnetHtml = renderToStaticMarkup(
      React.createElement(IdentityPanel, {
        mode: "celo-mainnet",
        identity: verifiedIdentity,
        registering: false,
        registerError: null,
        onRegisterIdentity: () => {},
      }),
    );

    expect(mainnetHtml).toContain("Celo Mainnet (42220)");
    expect(mainnetHtml).toContain("Verified on transaction");
    expect(mainnetHtml).toContain("https://celoscan.io/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(mainnetHtml).toContain("Registered (#42)");
    expect(mainnetHtml).toContain("https://8004scan.io/agents/celo/42");
    expect(mainnetHtml).toContain("Self Agent ID");
    expect(mainnetHtml).toContain("cannot be added");

    const testnetHtml = renderToStaticMarkup(
      React.createElement(IdentityPanel, {
        mode: "bsc-testnet",
        identity: {
          attribution: { status: "not_configured" },
          erc8004: {
            status: "not_registered",
            chainId: 42220,
            registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
          },
          ...BASE_TEXTILE_ALTANA,
        },
        registering: false,
        registerError: null,
        onRegisterIdentity: () => {},
      }),
    );

    expect(testnetHtml).toContain("BSC Testnet (97)");
    expect(testnetHtml).toContain("Rehearsal Only");
    expect(testnetHtml).toContain("Not Configured");
    expect(testnetHtml).toContain("Not Registered");

    const demoHtml = renderToStaticMarkup(
      React.createElement(IdentityPanel, {
        mode: "demo",
        identity: {
          attribution: { status: "configured", code: "nera-celo-01" },
          erc8004: {
            status: "not_registered",
            chainId: 42220,
            registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
          },
          ...BASE_TEXTILE_ALTANA,
        },
        registering: false,
        registerError: null,
        onRegisterIdentity: () => {},
      }),
    );

    expect(demoHtml).toContain("Demo Sandbox");
    expect(demoHtml).toContain("Configured");
  });

  it("blocks celo-mainnet preflight in evaluatePayoutPolicy when attribution or ERC-8004 is missing", () => {
    const missingIdentityResult = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: TEST_DRAFT,
      corridor: TEST_CORRIDOR,
      quote: TEST_QUOTE,
      permissions: TEST_PERMISSIONS,
      session: TEST_SESSION,
    });
    expect(missingIdentityResult.allowed).toBe(false);
    expect(missingIdentityResult.checks.find((c) => c.id === "hackathon_readiness")?.passed).toBe(false);

    const unregisteredResult = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: TEST_DRAFT,
      corridor: TEST_CORRIDOR,
      quote: TEST_QUOTE,
      permissions: TEST_PERMISSIONS,
      session: TEST_SESSION,
      identity: {
        ...READY_IDENTITY,
        erc8004: {
          status: "not_registered",
          chainId: 42220,
          registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
        },
      },
    });
    expect(unregisteredResult.allowed).toBe(false);
    expect(unregisteredResult.checks.find((c) => c.id === "hackathon_readiness")?.passed).toBe(false);

    const readyResult = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: TEST_DRAFT,
      corridor: TEST_CORRIDOR,
      quote: TEST_QUOTE,
      permissions: TEST_PERMISSIONS,
      session: TEST_SESSION,
      identity: READY_IDENTITY,
    });
    expect(readyResult.allowed).toBe(true);
    expect(readyResult.checks.find((c) => c.id === "hackathon_readiness")?.passed).toBe(true);

    const testnetResult = evaluatePayoutPolicy({
      mode: "bsc-testnet",
      draft: TEST_DRAFT,
      corridor: { ...TEST_CORRIDOR, chainId: 97, chainName: "BSC Testnet" },
      quote: {
        ...TEST_QUOTE,
        chainId: 97,
        transactions: {
          swap: {
            ...TEST_QUOTE.transactions!.swap!,
            chainId: 97,
          },
        },
      },
      permissions: TEST_PERMISSIONS,
      session: { ...TEST_SESSION, chainId: 97 },
    });
    expect(testnetResult.allowed).toBe(true);
    const testnetCheck = testnetResult.checks.find((c) => c.id === "hackathon_readiness");
    expect(testnetCheck?.passed).toBe(true);
    expect(testnetCheck?.detail).toContain("rehearsal");
  });

  it("blocks executeOnchainPayout on celo-mainnet before RPC/signing if attribution or ERC-8004 is missing", async () => {
    process.env.ENABLE_MAINNET_EXECUTION = "true";
    process.env.CELO_RPC_URL = "http://127.0.0.1:1";
    process.env.ALTANA_SESSION_PRIVATE_KEY =
      "0x0000000000000000000000000000000000000000000000000000000000000001";
    fs.writeFileSync(
      tempStateFile,
      JSON.stringify({
        session: {
          walletAddress: "0x2222222222222222222222222222222222222222",
          publicKey: "0x0411111111111111111111111111111111111111",
          permissions: {
            calls: [
              { to: TEST_CORRIDOR.sellToken.address, signature: "approve(address,uint256)" },
              { to: TEST_CORRIDOR.settlementContracts[0] },
              { to: TEST_CORRIDOR.buyToken.address, signature: "transfer(address,uint256)" },
            ],
            spend: [
              {
                limit: "200000000",
                period: "day",
                token: TEST_CORRIDOR.sellToken.address,
              },
              {
                limit: "400000000000",
                period: "day",
                token: TEST_CORRIDOR.buyToken.address,
              },
            ],
          },
          expiry: Math.floor(Date.now() / 1000) + 86400,
          chainId: 42220,
          status: "enforced_onchain",
          spendCapUsdt: "200",
          spendCapLocal: "400000",
          allowedContracts: ["0x3333333333333333333333333333333333333333"],
        },
        identity: null,
        activities: [],
      }),
    );

    delete process.env.CELO_ATTRIBUTION_CODE;
    const missingAttr = await executeOnchainPayout({
      mode: "celo-mainnet",
      corridor: TEST_CORRIDOR,
      quote: TEST_QUOTE,
      recipientWallet: TEST_DRAFT.recipientWallet as `0x${string}`,
    });
    expect(missingAttr.ok).toBe(false);
    if (!missingAttr.ok) {
      expect(missingAttr.error).toContain("CELO_ATTRIBUTION_CODE");
    }

    process.env.CELO_ATTRIBUTION_CODE = "nera_celo_01";
    const missingErc8004 = await executeOnchainPayout({
      mode: "celo-mainnet",
      corridor: TEST_CORRIDOR,
      quote: TEST_QUOTE,
      recipientWallet: TEST_DRAFT.recipientWallet as `0x${string}`,
    });
    expect(missingErc8004.ok).toBe(false);
    if (!missingErc8004.ok) {
      expect(missingErc8004.error).toContain("ERC-8004");
    }
  }, 15_000);

  it("reports verifiedOnTx in getWalletAndIdentityStatus and renders honest PayoutDetailDialog qualification", async () => {
    process.env.CELO_ATTRIBUTION_CODE = "nera-celo-01";
    const txHash = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;
    fs.writeFileSync(
      tempStateFile,
      JSON.stringify({
        session: null,
        identity: {
          agentId: "42",
          chainId: 42220,
          txHash,
          registeredAt: new Date().toISOString(),
        },
        activities: [
          {
            id: "act-1",
            createdAt: new Date().toISOString(),
            mode: "mainnet",
            status: "confirmed",
            recipientName: "Ama",
            recipientWallet: TEST_DRAFT.recipientWallet,
            sellAmountDisplay: "25",
            sellSymbol: "USDT",
            buyAmountDisplay: "40000",
            buySymbol: "cNGN",
            feeDisplay: "0.10 USDT",
            rateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
            quoteType: "firm_quote",
            chainId: 42220,
            networkName: "Celo Mainnet",
            txHash,
            attributionVerified: true,
            attributionCodes: ["nera-celo-01"],
          },
        ],
      }),
    );

    const status = await getWalletAndIdentityStatus("celo-mainnet");
    expect(status.identity.attribution.verifiedOnTx).toBe(true);
    expect(status.identity.attribution.verifiedTxHash).toBe(txHash);
    expect(status.identity.attribution.verifiedCodes).toEqual(["nera-celo-01"]);

    const mainnetItem: PayoutActivityItem = {
      id: "act-1",
      createdAt: new Date().toISOString(),
      mode: "mainnet",
      status: "confirmed",
      recipientName: "Ama",
      recipientWallet: TEST_DRAFT.recipientWallet,
      sellAmountDisplay: "25",
      sellSymbol: "USDT",
      buyAmountDisplay: "40000",
      buySymbol: "cNGN",
      feeDisplay: "0.10 USDT",
      rateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
      quoteType: "firm_quote",
      chainId: 42220,
      networkName: "Celo Mainnet",
      txHash,
      explorerUrl: `https://celoscan.io/tx/${txHash}`,
      attributionVerified: true,
      attributionCodes: ["nera-celo-01"],
    };

    const mainnetDetailHtml = renderToStaticMarkup(
      React.createElement(PayoutDetailDialog, {
        item: mainnetItem,
        onClose: () => {},
      }),
    );
    expect(mainnetDetailHtml).toContain("Settlement verification");
    expect(mainnetDetailHtml).toContain("Celo Mainnet (attribution verified)");
    expect(mainnetDetailHtml).toContain(`https://celoscan.io/tx/${txHash}`);

    const demoItem: PayoutActivityItem = {
      ...mainnetItem,
      id: "act-demo",
      mode: "simulated",
      networkName: "Demo Sandbox",
      txHash: undefined,
      attributionVerified: undefined,
      attributionCodes: undefined,
    };
    const demoDetailHtml = renderToStaticMarkup(
      React.createElement(PayoutDetailDialog, {
        item: demoItem,
        onClose: () => {},
      }),
    );
    expect(demoDetailHtml).toContain("Simulated Demo (does not count)");
  });
});
