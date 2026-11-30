import { isAddress, zeroAddress } from "viem";
import { CELO_LOCAL_STABLES } from "./corridors.js";
import type { CorridorCurrencyCode } from "./types.js";

export interface PayoutProposal {
  parserMode: "deterministic_demo_parser";
  rawInstruction: string;
  proposedDraft: {
    recipientName: string;
    recipientWallet: string;
    amountUsdt: string;
    destinationCurrency?: CorridorCurrencyCode;
    note: string;
    // Always false: owner must explicitly confirm outside-team & consent checkboxes.
    outsideTeamConfirmed: false;
    recipientConsentConfirmed: false;
  };
  missingFields: Array<
    "recipientName" | "recipientWallet" | "amountUsdt" | "destinationCurrency"
  >;
  ambiguities: string[];
  warnings: string[];
  plainLanguageSummary: string[];
}

const SUPPORTED_CURRENCIES: CorridorCurrencyCode[] = [
  "cNGN",
  "IDRX",
  "wBRL",
  "wARS",
  "wMXN",
  "wCOP",
];

const UNSUPPORTED_DESTINATION_CODES = [
  "EURC",
  "USDC",
  "NGN",
  "KES",
  "GHS",
  "ZAR",
  "GBP",
  "EUR",
  "PHP",
  "INR",
];

function normalizeCurrency(token: string): CorridorCurrencyCode | undefined {
  const lower = token.toLowerCase();
  return SUPPORTED_CURRENCIES.find((c) => c.toLowerCase() === lower);
}

/**
 * Deterministic, non-LLM parser for Demo Sandbox payout descriptions.
 * Treats all extracted values strictly as an unapproved proposal:
 * - Never invents a wallet address
 * - Never assumes recipient consent or outside-team status
 * - Never overrides spend caps, allowlists, or owner approval
 */
export function parsePayoutInstruction(instruction: string): PayoutProposal {
  const raw = instruction.trim();
  const ambiguities: string[] = [];
  const warnings: string[] = [];

  // 1. Extract 42-char EVM addresses without inventing or truncating
  const fullHexMatches = Array.from(new Set(raw.match(/\b0x[0-9a-fA-F]{40}\b/g) ?? []));
  const partialOrInvalidHex = (raw.match(/\b0x[0-9a-zA-Z…._-]*/g) ?? []).filter(
    (frag) => !/^0x[0-9a-fA-F]{40}$/.test(frag),
  );

  let recipientWallet = "";
  if (fullHexMatches.length > 1) {
    ambiguities.push(
      `Multiple wallet addresses were found (${fullHexMatches.length}). Confirm one exact recipient wallet.`,
    );
  } else if (fullHexMatches.length === 1) {
    const candidate = fullHexMatches[0]!;
    if (!isAddress(candidate) || candidate.toLowerCase() === zeroAddress) {
      warnings.push("Provided wallet address is invalid or the zero address.");
    } else {
      recipientWallet = candidate;
    }
  } else if (partialOrInvalidHex.length > 0) {
    warnings.push(
      "Wallet address appears incomplete or invalid; enter a full 42-character 0x EVM address.",
    );
  }

  // Strip hex fragments before parsing numbers and text so hex digits aren't misread as amounts
  const textWithoutHex = raw.replace(/\b0x[0-9a-zA-Z…._-]*/g, " ");

  // 2. Extract destination stablecoin
  const matchedCurrencies = new Set<CorridorCurrencyCode>();
  for (const code of SUPPORTED_CURRENCIES) {
    const re = new RegExp(`\\b${code}\\b`, "i");
    if (re.test(textWithoutHex)) {
      const normalized = normalizeCurrency(code);
      if (normalized) matchedCurrencies.add(normalized);
    }
  }

  // Also check human names like "Mexican peso", "Colombian peso", "Argentine peso", "Brazilian real"
  const nameHints: Array<[RegExp, CorridorCurrencyCode]> = [
    [/\b(?:compliant\s+naira|naira)\b/i, "cNGN"],
    [/\b(?:indonesian\s+rupiah|rupiah)\b/i, "IDRX"],
    [/\b(?:brazilian\s+real)\b/i, "wBRL"],
    [/\b(?:argentine\s+peso)\b/i, "wARS"],
    [/\b(?:mexican\s+peso)\b/i, "wMXN"],
    [/\b(?:colombian\s+peso)\b/i, "wCOP"],
  ];
  for (const [pattern, code] of nameHints) {
    if (pattern.test(textWithoutHex)) matchedCurrencies.add(code);
  }

  let destinationCurrency: CorridorCurrencyCode | undefined;
  if (matchedCurrencies.size > 1) {
    ambiguities.push(
      `Multiple destination stablecoins were mentioned (${Array.from(matchedCurrencies).join(", ")}). Confirm one currency.`,
    );
  } else if (matchedCurrencies.size === 1) {
    destinationCurrency = Array.from(matchedCurrencies)[0];
  } else {
    const unsupportedMatch = UNSUPPORTED_DESTINATION_CODES.find((code) =>
      new RegExp(`\\b(?:in|to)\\s+${code}\\b`, "i").test(textWithoutHex),
    );
    if (unsupportedMatch) {
      warnings.push(
        `Destination currency "${unsupportedMatch}" is not a supported Textile FX corridor. Supported Celo currencies: ${SUPPORTED_CURRENCIES.join(", ")}.`,
      );
    }
  }

  // 3. Extract USD₮ amount
  const currencyAmountMatches = Array.from(
    textWithoutHex.matchAll(
      /(?:\$\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:usd₮|usdt|usd)\b)/gi,
    ),
  )
    .map((m) => m[1] ?? m[2] ?? "")
    .filter(Boolean);

  const verbAmountMatches = Array.from(
    textWithoutHex.matchAll(/\b(?:prepare|send|pay)\s+(?:a\s+)?(\d+(?:\.\d+)?)\b/gi),
  ).map((m) => m[1] ?? "");

  const uniqueAmounts = Array.from(
    new Set([...currencyAmountMatches, ...verbAmountMatches].filter(Boolean)),
  );

  let amountUsdt = "";
  if (uniqueAmounts.length > 1) {
    ambiguities.push(
      `Multiple payout amounts were found (${uniqueAmounts.join(", ")}). Confirm one exact USD₮ amount.`,
    );
  } else if (uniqueAmounts.length === 1) {
    const val = uniqueAmounts[0]!;
    if (Number(val) <= 0 || !Number.isFinite(Number(val))) {
      warnings.push("Payout amount must be greater than 0 USD₮.");
    } else {
      amountUsdt = val;
    }
  }

  // 4. Extract recipient name ("to <Name>" or "pay <Name> <amount>")
  let recipientName = "";
  const toNameMatch = textWithoutHex.match(
    /\bto\s+([A-Za-z][A-Za-z .'-]{0,48}?)(?=\s+(?:at|in|for|with|on)\b|\s*\(|$|[,.])/i,
  );
  const payNameMatch = textWithoutHex.match(
    /\bpay\s+([A-Za-z][A-Za-z .'-]{0,48}?)(?=\s+\d|\s+(?:at|in|for|with)\b|$|[,.])/i,
  );
  const rawName = (toNameMatch?.[1] ?? payNameMatch?.[1] ?? "").trim();
  if (rawName && !/^(?:a|an|the|usdt|usd₮)$/i.test(rawName)) {
    recipientName = rawName;
  }

  // 5. Extract optional memo ("for (the) <memo>")
  let note = "";
  const memoMatch = textWithoutHex.match(/\bfor\s+(?:the\s+)?([^.!?]+?)(?:[.!?]|$)/i);
  if (memoMatch?.[1]) {
    const candidateMemo = memoMatch[1].trim();
    if (candidateMemo && !/^\d+(?:\.\d+)?\s*(?:usd₮|usdt|usd)?$/i.test(candidateMemo)) {
      note = candidateMemo;
    }
  }

  // 6. Missing required fields & plain-language summary
  const missingFields: PayoutProposal["missingFields"] = [];
  if (!recipientName) missingFields.push("recipientName");
  if (!recipientWallet) missingFields.push("recipientWallet");
  if (!amountUsdt) missingFields.push("amountUsdt");
  if (!destinationCurrency) missingFields.push("destinationCurrency");

  const plainLanguageSummary: string[] = [];
  if (missingFields.length === 0 && ambiguities.length === 0 && warnings.length === 0) {
    const currencyLabel = destinationCurrency
      ? `${destinationCurrency} (${CELO_LOCAL_STABLES[destinationCurrency].name})`
      : "";
    plainLanguageSummary.push(
      `Prepared a proposed ${amountUsdt} USD₮ payout to ${recipientName} (${recipientWallet}) in ${currencyLabel}.`,
    );
  } else {
    if (missingFields.length > 0) {
      plainLanguageSummary.push(
        `Missing required details: ${missingFields.join(", ")}. Provide or confirm them before approving.`,
      );
    }
    plainLanguageSummary.push(...ambiguities, ...warnings);
  }
  plainLanguageSummary.push(
    "You still need to confirm outside-team status, recipient consent, live preview rate, and explicit approval before Demo execution.",
  );

  return {
    parserMode: "deterministic_demo_parser",
    rawInstruction: raw,
    proposedDraft: {
      recipientName,
      recipientWallet,
      amountUsdt,
      destinationCurrency,
      note,
      outsideTeamConfirmed: false,
      recipientConsentConfirmed: false,
    },
    missingFields,
    ambiguities,
    warnings,
    plainLanguageSummary,
  };
}
