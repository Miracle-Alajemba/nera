import { describe, expect, it } from "vitest";
import { zeroAddress } from "viem";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import { evaluatePayoutPolicy } from "../shared/policy.js";
import type { ActiveSessionInfo, PayoutDraft, QuoteResult, SessionPermissionsConfig } from "../shared/types.js";

const corridor = getCorridorConfig("celo-mainnet", "cNGN");

const baseDraft: PayoutDraft = {
  id: "d1",
  recipientName: "Amara Okafor",
  recipientWallet: "0x1111111111111111111111111111111111111111",
  outsideTeamConfirmed: true,
  recipientConsentConfirmed: true,
  amountUsdt: "50",
  destinationCurrency: "cNGN",
  createdAt: new Date().toISOString(),
};

const basePermissions: SessionPermissionsConfig = {
  spendCapUsdt: "250",
  spendCapLocal: "400000",
  expiryHours: 24,
  allowedContracts: corridor.settlementContracts,
  allowTokenApproval: true,
  allowSwapExecution: true,
  allowFreelancerTransfer: true,
};

const baseQuote: QuoteResult = {
  mode: "firm_quote",
  chainId: 42220,
  sellSymbol: "USD₮",
  buySymbol: "cNGN",
  sellDecimals: 6,
  buyDecimals: 6,
  sellAmountAtomic: parseTokenAmount("50", 6).toString(),
  takerPaysAtomic: parseTokenAmount("50", 6).toString(),
  buyAmountAtomic: parseTokenAmount("72000", 6).toString(),
  feeAmountAtomic: "10000",
  rateRay: "1440000000000000000000000000",
  effectiveRateDisplay: "1 USD₮ ≈ 1,440.00 cNGN",
  rfqId: "rfq_123",
  expiresAt: new Date(Date.now() + 50_000).toISOString(),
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
  note: "Firm quote",
};

const activeSession: ActiveSessionInfo = {
  status: "enforced_onchain",
  walletAddress: "0x2222222222222222222222222222222222222222",
  chainId: 42220,
  expiryUnix: Math.floor(Date.now() / 1000) + 3600,
  spendCapUsdt: "250",
  spendCapLocal: "400000",
  buyTokenAddress: corridor.buyToken.address,
  buySymbol: "cNGN",
  allowedContracts: corridor.settlementContracts,
};

describe("evaluatePayoutPolicy", () => {
  it("allows a valid live payout within caps, allowlist, consent, and active session", () => {
    const res = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: baseQuote,
      permissions: basePermissions,
      session: activeSession,
      identity: {
        erc8004: {
          status: "registered",
          registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
          chainId: 42220,
          agentId: "42",
        },
        attribution: {
          status: "configured",
          code: "nera-celo-01",
        },
        textile: { hasLiveKey: true, hasTestKey: false, previewAvailable: true },
        altana: { configured: true, mainnetExecutionEnabled: true },
      },
    });
    expect(res.allowed).toBe(true);
    expect(res.enforcementLayer).toBe("altana_onchain_session");
  });

  it("blocks payouts exceeding the USD₮ spend cap even if client permissions claim higher", () => {
    const res = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: { ...baseDraft, amountUsdt: "300" },
      corridor,
      quote: {
        ...baseQuote,
        sellAmountAtomic: parseTokenAmount("300", 6).toString(),
        takerPaysAtomic: parseTokenAmount("300", 6).toString(),
      },
      permissions: { ...basePermissions, spendCapUsdt: "999999" },
      session: activeSession,
    });
    expect(res.allowed).toBe(false);
    expect(res.checks.find((c) => c.id === "spend_cap")?.passed).toBe(false);
  });

  it("blocks payouts when the session is revoked or expired", () => {
    const revoked = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: baseQuote,
      permissions: basePermissions,
      session: { ...activeSession, status: "revoked" },
    });
    expect(revoked.allowed).toBe(false);
    expect(revoked.checks.find((c) => c.id === "session_validity")?.passed).toBe(false);

    const expired = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: baseQuote,
      permissions: basePermissions,
      session: { ...activeSession, expiryUnix: Math.floor(Date.now() / 1000) - 10 },
    });
    expect(expired.allowed).toBe(false);
    expect(expired.checks.find((c) => c.id === "session_validity")?.passed).toBe(false);
  });

  it("blocks indicative preview quotes in live execution mode, but allows them in demo mode", () => {
    const previewQuote: QuoteResult = {
      ...baseQuote,
      mode: "live_preview",
      rfqId: undefined,
      expiresAt: undefined,
      transactions: undefined,
    };

    const liveRes = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: previewQuote,
      permissions: basePermissions,
      session: activeSession,
    });
    expect(liveRes.allowed).toBe(false);
    expect(liveRes.checks.find((c) => c.id === "quote_freshness")?.passed).toBe(false);

    const demoRes = evaluatePayoutPolicy({
      mode: "demo",
      draft: baseDraft,
      corridor,
      quote: previewQuote,
      permissions: basePermissions,
      session: { status: "ui_draft", allowedContracts: corridor.settlementContracts },
    });
    expect(demoRes.allowed).toBe(true);
    expect(demoRes.enforcementLayer).toBe("ui_policy_draft");
  });

  it("blocks stale quotes whose chain, token, or amount do not match the draft", () => {
    const wrongAmount = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: { ...baseDraft, amountUsdt: "75" },
      corridor,
      quote: baseQuote,
      permissions: basePermissions,
      session: activeSession,
    });
    expect(wrongAmount.allowed).toBe(false);
    expect(wrongAmount.checks.find((c) => c.id === "quote_freshness")?.passed).toBe(false);

    const wrongChain = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: { ...baseQuote, chainId: 97 },
      permissions: basePermissions,
      session: activeSession,
    });
    expect(wrongChain.allowed).toBe(false);
    expect(wrongChain.checks.find((c) => c.id === "quote_freshness")?.passed).toBe(false);
  });

  it("blocks expired firm quotes", () => {
    const res = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: { ...baseQuote, expiresAt: new Date(Date.now() - 1000).toISOString() },
      permissions: basePermissions,
      session: activeSession,
    });
    expect(res.allowed).toBe(false);
    expect(res.checks.find((c) => c.id === "quote_freshness")?.passed).toBe(false);
  });

  it("blocks payouts targeting an unallowlisted settlement contract", () => {
    const res = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: baseDraft,
      corridor,
      quote: { ...baseQuote, spender: "0x9999999999999999999999999999999999999999" },
      permissions: basePermissions,
      session: activeSession,
    });
    expect(res.allowed).toBe(false);
    expect(res.checks.find((c) => c.id === "contract_allowlist")?.passed).toBe(false);
  });

  it("blocks zero-address and self-payouts to the agent wallet itself", () => {
    const zeroRes = evaluatePayoutPolicy({
      mode: "demo",
      draft: { ...baseDraft, recipientWallet: zeroAddress },
      corridor,
      quote: { ...baseQuote, mode: "live_preview", expiresAt: undefined },
      permissions: basePermissions,
      session: activeSession,
    });
    expect(zeroRes.allowed).toBe(false);
    expect(zeroRes.checks.find((c) => c.id === "recipient_address")?.passed).toBe(false);

    const selfRes = evaluatePayoutPolicy({
      mode: "celo-mainnet",
      draft: { ...baseDraft, recipientWallet: activeSession.walletAddress! },
      corridor,
      quote: baseQuote,
      permissions: basePermissions,
      session: activeSession,
    });
    expect(selfRes.allowed).toBe(false);
    expect(selfRes.checks.find((c) => c.id === "recipient_address")?.passed).toBe(false);
  });
});
