import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import {
  executeOnchainPayout,
  getAttributionConfig,
  grantOnchainSession,
  registerOnchainErc8004Identity,
} from "../server/altana.js";
import { appendActivity, findDuplicateActivity } from "../server/state.js";
import type { QuoteResult, SessionPermissionsConfig } from "../shared/types.js";

const STATE_FILE = path.resolve(process.cwd(), ".nera-state.json");

describe("server safety gates, attribution validation, and idempotency", () => {
  const prevEnv = { ...process.env };
  let hadStateFile = false;
  let originalState = "";

  beforeEach(() => {
    hadStateFile = fs.existsSync(STATE_FILE);
    originalState = hadStateFile ? fs.readFileSync(STATE_FILE, "utf8") : "";
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    if (hadStateFile) {
      fs.writeFileSync(STATE_FILE, originalState, "utf8");
    } else if (fs.existsSync(STATE_FILE)) {
      fs.unlinkSync(STATE_FILE);
    }
  });

  it("blocks Celo mainnet session grant, identity registration, and payout execution by default", async () => {
    delete process.env.ENABLE_MAINNET_EXECUTION;
    const corridor = getCorridorConfig("celo-mainnet", "cNGN");
    const permissions: SessionPermissionsConfig = {
      spendCapUsdt: "100",
      spendCapLocal: "200000",
      expiryHours: 24,
      allowedContracts: corridor.settlementContracts,
      allowTokenApproval: true,
      allowSwapExecution: true,
      allowFreelancerTransfer: true,
    };

    const grant = await grantOnchainSession({ mode: "celo-mainnet", permissions });
    expect(grant.ok).toBe(false);

    const identity = await registerOnchainErc8004Identity({
      mode: "celo-mainnet",
      name: "Nera",
      description: "Test",
      endpoint: "http://localhost:5173",
    });
    expect(identity.ok).toBe(false);

    const mockQuote: QuoteResult = {
      mode: "firm_quote",
      chainId: 42220,
      sellSymbol: "USD₮",
      buySymbol: "cNGN",
      sellDecimals: 6,
      buyDecimals: 6,
      sellAmountAtomic: parseTokenAmount("10", 6).toString(),
      takerPaysAtomic: parseTokenAmount("10", 6).toString(),
      buyAmountAtomic: parseTokenAmount("14000", 6).toString(),
      feeAmountAtomic: "2000",
      rateRay: "1400",
      effectiveRateDisplay: "1 USD₮ ≈ 1,400.00 cNGN",
      rfqId: "rfq_mock",
      expiresAt: new Date(Date.now() + 30_000).toISOString(),
      spender: corridor.settlementContracts[0],
      transactions: {
        swap: {
          to: corridor.settlementContracts[0],
          data: "0x1234",
          value: "0",
          chainId: 42220,
        },
      },
      fetchedAt: new Date().toISOString(),
      note: "mock",
    };

    const exec = await executeOnchainPayout({
      mode: "celo-mainnet",
      corridor,
      quote: mockQuote,
      recipientWallet: "0x1111111111111111111111111111111111111111",
    });
    expect(exec.ok).toBe(false);
    if (!exec.ok) {
      expect(exec.error).toContain("ENABLE_MAINNET_EXECUTION=true");
    }
  });

  it("validates CELO_ATTRIBUTION_CODE safely without throwing on invalid characters", () => {
    delete process.env.CELO_ATTRIBUTION_CODE;
    expect(getAttributionConfig().status).toBe("not_configured");

    process.env.CELO_ATTRIBUTION_CODE = "Invalid-Code!";
    const invalid = getAttributionConfig();
    expect(invalid.status).toBe("invalid");

    process.env.CELO_ATTRIBUTION_CODE = "celo_test1234";
    const valid = getAttributionConfig();
    expect(valid.status).toBe("configured");
    expect(valid.combinedCodes).toEqual(["altana", "celo_test1234"]);
  });

  it("prevents duplicate retries for pending or confirmed payouts, while allowing new attempts after failure", () => {
    if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);

    appendActivity({
      id: "pay_fail_1",
      idempotencyKey: "draft_retry_ok",
      mode: "simulated",
      status: "failed",
      recipientName: "Amara",
      recipientWallet: "0x1111111111111111111111111111111111111111",
      sellAmountDisplay: "10",
      sellSymbol: "USD₮",
      buyAmountDisplay: "14,000",
      buySymbol: "cNGN",
      feeDisplay: "0.002 USD₮",
      rateDisplay: "1 USD₮ ≈ 1,400 cNGN",
      createdAt: new Date().toISOString(),
    });
    expect(findDuplicateActivity({ idempotencyKey: "draft_retry_ok" })).toBeUndefined();

    appendActivity({
      id: "pay_pending_1",
      idempotencyKey: "draft_locked",
      rfqId: "rfq_locked",
      mode: "testnet",
      status: "pending",
      recipientName: "Amara",
      recipientWallet: "0x1111111111111111111111111111111111111111",
      sellAmountDisplay: "10",
      sellSymbol: "USD₮",
      buyAmountDisplay: "14,000",
      buySymbol: "cNGN",
      feeDisplay: "0.005 USD₮",
      rateDisplay: "1 USD₮ ≈ 1,400 cNGN",
      createdAt: new Date().toISOString(),
    });
    expect(findDuplicateActivity({ idempotencyKey: "draft_locked" })?.status).toBe("pending");
    expect(findDuplicateActivity({ rfqId: "rfq_locked" })?.id).toBe("pay_pending_1");
  });
});
