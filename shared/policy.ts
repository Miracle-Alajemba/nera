import { isAddress, zeroAddress } from "viem";
import { parseTokenAmount } from "./corridors.js";
import type {
  ActiveSessionInfo,
  CorridorConfig,
  IdentityAttributionStatus,
  NetworkMode,
  PayoutDraft,
  PolicyEvaluation,
  QuoteResult,
  SessionPermissionsConfig,
} from "./types.js";

/**
 * Deterministic, auditable payout authorization check.
 * Never delegates authorization decisions to an LLM.
 */
export function evaluatePayoutPolicy(params: {
  mode?: NetworkMode;
  draft: PayoutDraft;
  corridor: CorridorConfig;
  quote: QuoteResult | null;
  permissions: SessionPermissionsConfig;
  session: ActiveSessionInfo;
  identity?: IdentityAttributionStatus;
  nowMs?: number;
}): PolicyEvaluation {
  const {
    mode = "demo",
    draft,
    corridor,
    quote,
    permissions,
    session,
    identity,
    nowMs = Date.now(),
  } = params;
  const checks: PolicyEvaluation["checks"] = [];

  // 1. Valid non-zero, non-agent recipient address
  const validAddress =
    isAddress(draft.recipientWallet) &&
    draft.recipientWallet.toLowerCase() !== zeroAddress;
  const notAgentSelf =
    !session.walletAddress ||
    draft.recipientWallet.toLowerCase() !== session.walletAddress.toLowerCase();
  checks.push({
    id: "recipient_address",
    label: "Valid external recipient wallet",
    passed: validAddress && notAgentSelf,
    detail: !validAddress
      ? "Enter a valid non-zero 0x EVM wallet address."
      : !notAgentSelf
        ? "Recipient wallet cannot be the business agent wallet itself."
        : `${draft.recipientName || "Recipient"} (${draft.recipientWallet.slice(0, 6)}...${draft.recipientWallet.slice(-4)})`,
  });

  // 2. Outside-team & recipient consent
  checks.push({
    id: "recipient_consent",
    label: "Outside-team recipient & explicit consent",
    passed: draft.outsideTeamConfirmed && draft.recipientConsentConfirmed,
    detail:
      draft.outsideTeamConfirmed && draft.recipientConsentConfirmed
        ? "Confirmed external freelancer with payout consent."
        : "Confirm the freelancer is outside the team and consented to receive this stablecoin payout.",
  });

  // 3. Amount & USD₮ spend cap (always bound by onchain session cap when active)
  const effectiveUsdtCap =
    session.status === "enforced_onchain" && session.spendCapUsdt
      ? session.spendCapUsdt
      : permissions.spendCapUsdt;
  let amountAtomic = 0n;
  let capAtomic = 0n;
  let amountValid = false;
  let withinCap = false;
  try {
    amountAtomic = parseTokenAmount(draft.amountUsdt, corridor.sellToken.decimals);
    capAtomic = parseTokenAmount(effectiveUsdtCap, corridor.sellToken.decimals);
    amountValid = amountAtomic > 0n;
    const quotePay = quote ? BigInt(quote.takerPaysAtomic || amountAtomic.toString()) : amountAtomic;
    withinCap = amountValid && quotePay <= capAtomic;
  } catch {
    amountValid = false;
    withinCap = false;
  }

  checks.push({
    id: "spend_cap",
    label: "Within owner-defined USD₮ spend cap",
    passed: withinCap,
    detail: !amountValid
      ? "Enter a valid positive USD₮ payout amount."
      : withinCap
        ? `${draft.amountUsdt} USD₮ ≤ ${effectiveUsdtCap} USD₮ daily cap.`
        : `${draft.amountUsdt} USD₮ exceeds ${effectiveUsdtCap} USD₮ daily cap.`,
  });

  // 4. Local token spend cap (for outgoing local stablecoin transfer)
  const effectiveLocalCap =
    session.status === "enforced_onchain" && session.spendCapLocal
      ? session.spendCapLocal
      : permissions.spendCapLocal;
  let localWithinCap = true;
  if (quote && quote.buyAmountAtomic !== "0") {
    try {
      const buyAtomic = BigInt(quote.buyAmountAtomic);
      const localCapAtomic = parseTokenAmount(effectiveLocalCap, corridor.buyToken.decimals);
      localWithinCap = buyAtomic <= localCapAtomic;
    } catch {
      localWithinCap = false;
    }
  }
  checks.push({
    id: "local_spend_cap",
    label: `Within ${corridor.buyToken.symbol} payout cap`,
    passed: localWithinCap,
    detail: localWithinCap
      ? `Expected ${corridor.buyToken.symbol} payout fits inside ${effectiveLocalCap} ${corridor.buyToken.symbol} cap.`
      : `Expected ${corridor.buyToken.symbol} payout exceeds ${effectiveLocalCap} ${corridor.buyToken.symbol} cap.`,
  });

  // 5. Required actions & settlement contracts allowlisted
  const actionsEnabled =
    permissions.allowTokenApproval &&
    permissions.allowSwapExecution &&
    permissions.allowFreelancerTransfer;

  const activeAllowlist =
    session.status === "enforced_onchain" && session.allowedContracts.length > 0
      ? session.allowedContracts
      : permissions.allowedContracts;

  const targetSpender = quote?.spender || quote?.transactions?.swap?.to;
  const spenderInCorridor =
    !targetSpender ||
    corridor.settlementContracts.some((c) => c.toLowerCase() === targetSpender.toLowerCase());
  const spenderAllowed =
    !targetSpender ||
    activeAllowlist.some((c) => c.toLowerCase() === targetSpender.toLowerCase());

  checks.push({
    id: "contract_allowlist",
    label: "Contracts & actions allowlisted",
    passed: actionsEnabled && spenderInCorridor && spenderAllowed,
    detail: !actionsEnabled
      ? "Enable token approval, Textile FX swap, and freelancer transfer permissions."
      : !spenderInCorridor
        ? `Settlement contract ${targetSpender} does not match verified Textile FX contracts on ${corridor.chainName}.`
        : !spenderAllowed
          ? `Settlement contract ${targetSpender} is not in the session allowlist.`
          : `Allowlist covers ${corridor.sellToken.symbol} approve, Textile settlement, and ${corridor.buyToken.symbol} transfer.`,
  });

  // 6. Session status, chain match, corridor token match & expiry
  const nowSec = Math.floor(nowMs / 1000);
  const notRevoked = session.status !== "revoked";
  const chainMatches =
    session.status !== "enforced_onchain" || session.chainId === corridor.chainId;
  const tokenMatches =
    session.status !== "enforced_onchain" ||
    !session.buyTokenAddress ||
    session.buyTokenAddress.toLowerCase() === corridor.buyToken.address.toLowerCase();
  const notExpired =
    session.status === "enforced_onchain"
      ? (session.expiryUnix ?? 0) > nowSec
      : permissions.expiryHours > 0;
  const liveSessionReady = mode === "demo" || session.status === "enforced_onchain";

  checks.push({
    id: "session_validity",
    label: mode === "demo" ? "Session draft & revocation state" : "Active onchain Altana session",
    passed: liveSessionReady && notRevoked && chainMatches && tokenMatches && notExpired,
    detail: !notRevoked
      ? "Session has been revoked; grant a new session before paying."
      : !liveSessionReady
        ? "Grant an onchain Altana session on this network before executing a live payout."
        : !chainMatches
          ? `Session is granted on chain ${session.chainId}, not ${corridor.chainName} (${corridor.chainId}).`
          : !tokenMatches
            ? `Session was scoped for ${session.buySymbol ?? "another token"}, not ${corridor.buyToken.symbol}.`
            : !notExpired
              ? "Session has expired."
              : session.status === "enforced_onchain" && session.expiryUnix
                ? `Onchain Altana session valid until ${new Date(session.expiryUnix * 1000).toISOString()}.`
                : `Draft session window: ${permissions.expiryHours}h (UI draft only, not enforced onchain).`,
  });

  // 7. Quote chain, corridor, amount & freshness / firm-quote check
  const quoteCorridorValid =
    Boolean(quote) &&
    quote!.chainId === corridor.chainId &&
    quote!.sellSymbol === corridor.sellToken.symbol &&
    quote!.buySymbol === corridor.buyToken.symbol &&
    quote!.sellDecimals === corridor.sellToken.decimals &&
    quote!.buyDecimals === corridor.buyToken.decimals &&
    amountValid &&
    quote!.sellAmountAtomic === amountAtomic.toString();

  const quoteModeValid =
    mode === "demo"
      ? quote?.mode === "live_preview" || quote?.mode === "firm_quote"
      : quote?.mode === "firm_quote" &&
        Boolean(quote.transactions?.swap?.data) &&
        quote?.transactions?.swap?.chainId === corridor.chainId;

  const quoteFresh =
    mode === "demo"
      ? !quote?.expiresAt || Date.parse(quote.expiresAt) > nowMs
      : Boolean(quote?.expiresAt) && Date.parse(quote!.expiresAt!) > nowMs;

  checks.push({
    id: "quote_freshness",
    label: mode === "demo" ? "FX quote matches corridor & amount" : "Unexpired firm Textile FX quote",
    passed: quoteCorridorValid && quoteModeValid && quoteFresh,
    detail: !quote
      ? "Fetch a Textile FX estimate or quote first."
      : !quoteCorridorValid
        ? "Quote is stale or does not match the current chain, destination token, or USD₮ amount."
        : !quoteModeValid
          ? mode === "demo"
            ? quote.unavailableReason === "unsupported_corridor" || !corridor.textileSupported
              ? "Corridor is not supported on Textile FX."
              : quote.unavailableReason === "no_quote"
                ? "Supported corridor, but Textile FX currently has no active maker quote for this amount."
                : "Textile FX quote is unavailable."
            : "Live execution requires locking a firm 60s Textile FX quote first."
          : !quoteFresh
            ? "Firm quote expired; request a fresh quote."
            : quote.expiresAt
              ? `Firm quote valid until ${new Date(quote.expiresAt).toLocaleTimeString()}.`
              : "Indicative live preview matches current corridor & amount (simulated demo only).",
  });

  // 8. Hackathon Celo Mainnet readiness (attribution tag + ERC-8004 identity)
  if (mode === "celo-mainnet") {
    const attrReady = identity?.attribution.status === "configured";
    const ercReady = identity?.erc8004.status === "registered";
    const readinessOk = attrReady && ercReady;
    const missingItems: string[] = [];
    if (!attrReady) {
      missingItems.push(
        identity?.attribution.status === "invalid"
          ? "valid CELO_ATTRIBUTION_CODE (current code is invalid)"
          : "configured CELO_ATTRIBUTION_CODE",
      );
    }
    if (!ercReady) {
      missingItems.push("registered ERC-8004 agent identity on Celo Mainnet (42220)");
    }

    checks.push({
      id: "hackathon_readiness",
      label: "Celo Mainnet hackathon readiness (ERC-8004 & ERC-8021)",
      passed: readinessOk,
      detail: readinessOk
        ? `Ready for qualifying Celo Mainnet payout: ERC-8004 #${identity?.erc8004.agentId ?? "registered"} & attribution tag ${identity?.attribution.code ?? "configured"}.`
        : `Blocked: missing ${missingItems.join(" and ")}. Attribution code must be applied before the first qualifying transaction.`,
    });
  } else if (mode === "bsc-testnet") {
    checks.push({
      id: "hackathon_readiness",
      label: "Network qualification (Rehearsal only)",
      passed: true,
      detail:
        "BNB Smart Chain Testnet (97) is rehearsal only and does not count toward the hackathon’s Celo Mainnet (42220) requirement.",
    });
  }

  return {
    allowed: checks.every((c) => c.passed),
    enforcementLayer:
      session.status === "enforced_onchain" ? "altana_onchain_session" : "ui_policy_draft",
    checks,
  };
}
