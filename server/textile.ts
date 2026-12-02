import https from "node:https";
import { isAddress } from "viem";
import { formatTokenAmount, parseTokenAmount } from "../shared/corridors.js";
import type { CorridorConfig, QuoteResult } from "../shared/types.js";
import {
  DEMO_SANDBOX_OWNER,
  getTenantFirmQuote,
  normalizeOwnerKey,
  saveTenantFirmQuote,
} from "./state.js";

const TEXTILE_API_BASE = "https://api.textilecredit.com/v2";
const claimTokensByRfqId = new Map<string, string>();

export interface StoredFirmQuoteRecord {
  rfqId: string;
  quote: QuoteResult;
  corridorId: string;
  chainId: number;
  sellTokenAddress: `0x${string}`;
  buyTokenAddress: `0x${string}`;
  sellAmountAtomic: string;
  taker: `0x${string}`;
  spender: `0x${string}`;
  expiresAtMs: number;
}

const firmQuotesByRfqId = new Map<string, StoredFirmQuoteRecord>();

export function clearStoredFirmQuotesForTests(): void {
  claimTokensByRfqId.clear();
  firmQuotesByRfqId.clear();
}

function validateFirmQuoteInputs(params: {
  rfqId?: string;
  corridor: CorridorConfig;
  taker?: `0x${string}`;
}): { ok: true; rfqId: string; taker: `0x${string}` } | { ok: false; message: string } {
  const { rfqId, corridor, taker } = params;
  if (!corridor.textileSupported) {
    return {
      ok: false,
      message: `Unsupported corridor: Textile FX does not support ${corridor.chainName}.`,
    };
  }
  if (!taker || !isAddress(taker)) {
    return {
      ok: false,
      message: "Altana smart wallet address is missing; cannot verify firm quote binding.",
    };
  }
  if (!rfqId) {
    return {
      ok: false,
      message: "A locked Textile FX firm quote (rfqId) is required before live payout execution. Indicative previews cannot be executed.",
    };
  }
  return { ok: true, rfqId, taker };
}

function validateFirmQuoteRecord(params: {
  rfqId: string;
  record: StoredFirmQuoteRecord | null | undefined;
  corridor: CorridorConfig;
  amountUsdt: string;
  taker: `0x${string}`;
  nowMs: number;
}):
  | { ok: true; quote: QuoteResult }
  | { ok: false; message: string } {
  const { rfqId, record, corridor, amountUsdt, taker, nowMs } = params;
  if (!record) {
    return {
      ok: false,
      message: `Firm quote "${rfqId}" was not issued for this business or has already been cleared. Request a fresh firm quote.`,
    };
  }
  if (record.quote.mode !== "firm_quote") {
    return {
      ok: false,
      message: "Indicative previews cannot be used as firm quotes for live execution.",
    };
  }
  if (!Number.isFinite(record.expiresAtMs) || nowMs >= record.expiresAtMs) {
    return {
      ok: false,
      message: "Firm Textile FX quote has expired. Request a fresh firm quote before approving.",
    };
  }
  if (
    record.chainId !== corridor.chainId ||
    record.sellTokenAddress.toLowerCase() !== corridor.sellToken.address.toLowerCase() ||
    record.buyTokenAddress.toLowerCase() !== corridor.buyToken.address.toLowerCase()
  ) {
    return {
      ok: false,
      message: "Firm quote corridor or network no longer matches the selected payout corridor.",
    };
  }
  if (record.taker.toLowerCase() !== taker.toLowerCase()) {
    return {
      ok: false,
      message: "Firm quote taker wallet does not match the active Altana smart wallet.",
    };
  }

  let requestedAtomic: string;
  try {
    const parsed = parseTokenAmount(amountUsdt, corridor.sellToken.decimals);
    if (parsed <= 0n) {
      return { ok: false, message: "Payout amount must be greater than 0." };
    }
    requestedAtomic = parsed.toString();
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Invalid payout amount.",
    };
  }

  if (record.sellAmountAtomic !== requestedAtomic) {
    return {
      ok: false,
      message: "Payout amount changed after the firm quote was locked. Request a fresh firm quote.",
    };
  }

  const swapTo = record.quote.transactions?.swap?.to;
  if (
    !swapTo ||
    !corridor.settlementContracts.some((c) => c.toLowerCase() === swapTo.toLowerCase()) ||
    !corridor.settlementContracts.some((c) => c.toLowerCase() === record.spender.toLowerCase())
  ) {
    return {
      ok: false,
      message: "Firm quote settlement contract is not in the corridor allowlist.",
    };
  }

  return { ok: true, quote: record.quote };
}

export function resolveAndValidateServerFirmQuote(params: {
  rfqId?: string;
  corridor: CorridorConfig;
  amountUsdt: string;
  taker?: `0x${string}`;
  nowMs?: number;
}):
  | { ok: true; quote: QuoteResult }
  | { ok: false; message: string } {
  const inputCheck = validateFirmQuoteInputs(params);
  if (!inputCheck.ok) {
    return inputCheck;
  }
  const record = firmQuotesByRfqId.get(inputCheck.rfqId);
  return validateFirmQuoteRecord({
    rfqId: inputCheck.rfqId,
    record,
    corridor: params.corridor,
    amountUsdt: params.amountUsdt,
    taker: inputCheck.taker,
    nowMs: params.nowMs ?? Date.now(),
  });
}

export async function resolveAndValidateTenantFirmQuote(params: {
  rfqId?: string;
  ownerAddress: string;
  corridor: CorridorConfig;
  amountUsdt: string;
  taker?: `0x${string}`;
  nowMs?: number;
}): Promise<
  | { ok: true; quote: QuoteResult }
  | { ok: false; message: string }
> {
  const inputCheck = validateFirmQuoteInputs(params);
  if (!inputCheck.ok) {
    return inputCheck;
  }
  const record = await getTenantFirmQuote(inputCheck.rfqId, params.ownerAddress);
  return validateFirmQuoteRecord({
    rfqId: inputCheck.rfqId,
    record,
    corridor: params.corridor,
    amountUsdt: params.amountUsdt,
    taker: inputCheck.taker,
    nowMs: params.nowMs ?? Date.now(),
  });
}

function postJson<T>(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<{ status: number; ok: boolean; json: T }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const parsed = new URL(url);
    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...headers,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          try {
            const data = JSON.parse(text) as T;
            const status = res.statusCode ?? 500;
            resolve({ status, ok: status >= 200 && status < 300, json: data });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

export function formatEffectiveRate(
  takerPaysAtomic: string,
  buyAmountAtomic: string,
  sellDecimals: number,
  buyDecimals: number,
  buySymbol: string,
): string {
  const sell = Number(formatTokenAmount(takerPaysAtomic, sellDecimals, 6).replace(/,/g, ""));
  const buy = Number(formatTokenAmount(buyAmountAtomic, buyDecimals, 6).replace(/,/g, ""));
  if (!Number.isFinite(sell) || !Number.isFinite(buy) || sell <= 0) {
    return `— ${buySymbol} / USD₮`;
  }
  const rate = buy / sell;
  const formatted = rate.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `1 USD₮ ≈ ${formatted} ${buySymbol}`;
}

export function getTextileApiKeyForChain(chainId: number): string | undefined {
  if (chainId === 42220) {
    return process.env.TEXTILE_API_KEY?.trim() || undefined;
  }
  if (chainId === 97 || chainId === 84532) {
    return process.env.TEXTILE_TEST_API_KEY?.trim() || undefined;
  }
  return undefined;
}

function buildUnavailablePreview(params: {
  corridor: CorridorConfig;
  sellAmountAtomic: string;
  fetchedAt: string;
  unavailableReason: NonNullable<QuoteResult["unavailableReason"]>;
  quoteReason?: string;
  availableSellAmountAtomic?: string;
  note: string;
}): QuoteResult {
  const {
    corridor,
    sellAmountAtomic,
    fetchedAt,
    unavailableReason,
    quoteReason,
    availableSellAmountAtomic,
    note,
  } = params;
  return {
    mode: "unavailable",
    unavailableReason,
    quoteReason,
    chainId: corridor.chainId,
    sellSymbol: corridor.sellToken.symbol,
    buySymbol: corridor.buyToken.symbol,
    sellDecimals: corridor.sellToken.decimals,
    buyDecimals: corridor.buyToken.decimals,
    sellAmountAtomic,
    takerPaysAtomic: sellAmountAtomic,
    buyAmountAtomic: "0",
    feeAmountAtomic: "0",
    rateRay: "0",
    effectiveRateDisplay: "—",
    availableSellAmountAtomic,
    fetchedAt,
    note,
  };
}

function formatNoQuoteNote(params: {
  corridor: CorridorConfig;
  amountUsdt: string;
  reason?: string;
  status?: string;
  availableSellAmount?: string;
}): string {
  const { corridor, amountUsdt, reason, status, availableSellAmount } = params;
  if (reason === "no_makers_online") {
    return `Supported ${corridor.chainName} corridor (${corridor.sellToken.symbol} → ${corridor.buyToken.symbol}), but no Textile FX makers are currently online.`;
  }
  if (availableSellAmount && availableSellAmount !== "0") {
    const depth = formatTokenAmount(availableSellAmount, corridor.sellToken.decimals, 2);
    return `Supported ${corridor.chainName} corridor, quote currently unavailable for ${amountUsdt} ${corridor.sellToken.symbol} (available maker depth: ${depth} ${corridor.sellToken.symbol}).`;
  }
  return `Supported ${corridor.chainName} corridor, quote currently unavailable (${reason ?? status ?? "no_quote"}).`;
}

export async function fetchTextilePreview(params: {
  corridor: CorridorConfig;
  amountUsdt: string;
}): Promise<QuoteResult> {
  const { corridor, amountUsdt } = params;
  const fetchedAt = new Date().toISOString();

  let sellAmountAtomic = "0";
  try {
    const parsedAmount = parseTokenAmount(amountUsdt, corridor.sellToken.decimals);
    if (parsedAmount <= 0n) throw new Error("Amount must be greater than 0.");
    sellAmountAtomic = parsedAmount.toString();
  } catch (err) {
    return buildUnavailablePreview({
      corridor,
      sellAmountAtomic: "0",
      fetchedAt,
      unavailableReason: "invalid_amount",
      note: err instanceof Error ? err.message : "Invalid USD₮ amount.",
    });
  }

  if (!corridor.textileSupported) {
    return buildUnavailablePreview({
      corridor,
      sellAmountAtomic,
      fetchedAt,
      unavailableReason: "unsupported_corridor",
      note: `Unsupported corridor: Textile FX does not have a settlement reactor on ${corridor.chainName}.`,
    });
  }

  try {
    const res = await postJson<{
      data?: {
        status?: string;
        sellAmount?: string;
        buyAmount?: string;
        feeAmount?: string;
        takerPays?: string;
        rateRay?: string;
        availableSellAmount?: string;
        reason?: string;
      };
      error?: { code?: string; message?: string };
    }>(
      `${TEXTILE_API_BASE}/rfq/preview`,
      {
        chainId: corridor.chainId,
        sellToken: corridor.sellToken.address,
        buyToken: corridor.buyToken.address,
        sellAmount: sellAmountAtomic,
      },
      {},
      15_000,
    );

    const json = res.json;

    if (!res.ok || !json.data) {
      return buildUnavailablePreview({
        corridor,
        sellAmountAtomic,
        fetchedAt,
        unavailableReason: "network_error",
        quoteReason: json.error?.code,
        note: json.error?.message ?? `Supported corridor, but Textile preview failed (HTTP ${res.status}).`,
      });
    }

    if (json.data.status !== "preview" || !json.data.buyAmount) {
      return buildUnavailablePreview({
        corridor,
        sellAmountAtomic,
        fetchedAt,
        unavailableReason: "no_quote",
        quoteReason: json.data.reason ?? json.data.status,
        availableSellAmountAtomic: json.data.availableSellAmount,
        note: formatNoQuoteNote({
          corridor,
          amountUsdt,
          reason: json.data.reason,
          status: json.data.status,
          availableSellAmount: json.data.availableSellAmount,
        }),
      });
    }

    const takerPays = json.data.takerPays ?? json.data.sellAmount ?? sellAmountAtomic;
    const buyAmount = json.data.buyAmount;

    return {
      mode: "live_preview",
      chainId: corridor.chainId,
      sellSymbol: corridor.sellToken.symbol,
      buySymbol: corridor.buyToken.symbol,
      sellDecimals: corridor.sellToken.decimals,
      buyDecimals: corridor.buyToken.decimals,
      sellAmountAtomic,
      takerPaysAtomic: takerPays,
      buyAmountAtomic: buyAmount,
      feeAmountAtomic: json.data.feeAmount ?? "0",
      rateRay: json.data.rateRay ?? "0",
      effectiveRateDisplay: formatEffectiveRate(
        takerPays,
        buyAmount,
        corridor.sellToken.decimals,
        corridor.buyToken.decimals,
        corridor.buyToken.symbol,
      ),
      availableSellAmountAtomic: json.data.availableSellAmount,
      fetchedAt,
      note: "Live indicative rate from Textile FX published maker levels (not yet a firm reserved quote).",
    };
  } catch (err) {
    return buildUnavailablePreview({
      corridor,
      sellAmountAtomic,
      fetchedAt,
      unavailableReason: "network_error",
      note:
        err instanceof Error
          ? `Supported corridor, but Textile FX is currently unreachable: ${err.message}`
          : "Supported corridor, but Textile FX is currently unreachable.",
    });
  }
}

export async function requestTextileFirmQuote(params: {
  corridor: CorridorConfig;
  amountUsdt: string;
  taker: `0x${string}`;
  ownerAddress?: string;
}): Promise<
  | { ok: true; quote: QuoteResult }
  | { ok: false; code: "missing_api_key" | "no_quote" | "request_failed"; message: string }
> {
  const { corridor, amountUsdt, taker, ownerAddress } = params;
  if (!corridor.textileSupported) {
    return {
      ok: false,
      code: "request_failed",
      message: `Unsupported corridor: Textile FX does not support firm quotes on ${corridor.chainName}.`,
    };
  }

  const apiKey = getTextileApiKeyForChain(corridor.chainId);
  if (!apiKey) {
    const envName = corridor.chainId === 42220 ? "TEXTILE_API_KEY" : "TEXTILE_TEST_API_KEY";
    return {
      ok: false,
      code: "missing_api_key",
      message: `${envName} is not configured on the server. Add a Textile FX API key in .env to request firm quotes for Altana smart accounts.`,
    };
  }

  let sellAmountAtomic: string;
  try {
    const parsedAmount = parseTokenAmount(amountUsdt, corridor.sellToken.decimals);
    if (parsedAmount <= 0n) {
      return { ok: false, code: "request_failed", message: "Payout amount must be greater than 0." };
    }
    sellAmountAtomic = parsedAmount.toString();
  } catch (err) {
    return {
      ok: false,
      code: "request_failed",
      message: err instanceof Error ? err.message : "Invalid USD₮ payout amount.",
    };
  }

  let res: {
    status: number;
    ok: boolean;
    json: {
      data?: {
        rfqId?: string;
        claimToken?: string;
        status?: string;
        reason?: string;
        quote?: {
          sellAmount: string;
          buyAmount: string;
          feeAmount: string;
          takerPays: string;
          rateRay: string;
          expiresAt: string;
          orderDeadline: string;
          reactor: `0x${string}`;
          spender?: `0x${string}`;
        };
        transactions?: {
          approval?: { to: `0x${string}`; data: `0x${string}`; value: string; chainId: number };
          swap?: { to: `0x${string}`; data: `0x${string}`; value: string; chainId: number };
        };
      };
      error?: { code?: string; message?: string };
    };
  };

  try {
    res = await postJson(
      `${TEXTILE_API_BASE}/rfq/request`,
      {
        chainId: corridor.chainId,
        sellToken: corridor.sellToken.address,
        buyToken: corridor.buyToken.address,
        sellAmount: sellAmountAtomic,
        taker,
        // Leave Textile's attribution off so Nera's ERC-8021 tag via Altana is the sole attribution tag.
        includeAttribution: false,
      },
      { Authorization: `Bearer ${apiKey}` },
      75_000,
    );
  } catch (err) {
    return {
      ok: false,
      code: "request_failed",
      message:
        err instanceof Error
          ? `Textile firm quote request failed: ${err.message}`
          : "Textile firm quote request failed.",
    };
  }

  const json = res.json;

  if (!res.ok || !json.data) {
    return {
      ok: false,
      code: "request_failed",
      message: json.error?.message ?? `Textile firm quote failed (HTTP ${res.status}).`,
    };
  }

  if (json.data.status === "no_quote" || !json.data.quote || !json.data.transactions?.swap) {
    return {
      ok: false,
      code: "no_quote",
      message: `No maker quote available (${json.data.reason ?? json.data.status ?? "no_quote"}).`,
    };
  }

  const q = json.data.quote;
  const swapTx = json.data.transactions.swap;
  const spender = q.spender ?? swapTx.to;
  const rfqId = json.data.rfqId?.trim();
  const expiresAtMs = Date.parse(q.expiresAt);

  if (!rfqId) {
    return {
      ok: false,
      code: "request_failed",
      message: "Textile firm quote response is missing rfqId.",
    };
  }
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return {
      ok: false,
      code: "request_failed",
      message: "Textile returned an invalid or already-expired firm quote.",
    };
  }
  if (q.sellAmount !== sellAmountAtomic || BigInt(q.buyAmount || "0") <= 0n) {
    return {
      ok: false,
      code: "request_failed",
      message: "Textile returned mismatched or zero sell/buy amounts.",
    };
  }
  if (
    !isAddress(swapTx.to) ||
    !isAddress(spender) ||
    !isAddress(q.reactor) ||
    !swapTx.data?.startsWith("0x") ||
    swapTx.data.length <= 2 ||
    swapTx.chainId !== corridor.chainId ||
    !corridor.settlementContracts.some((c) => c.toLowerCase() === swapTx.to.toLowerCase()) ||
    !corridor.settlementContracts.some((c) => c.toLowerCase() === spender.toLowerCase())
  ) {
    return {
      ok: false,
      code: "request_failed",
      message: `Textile returned unexpected settlement contract (${swapTx.to}) or chainId (${swapTx.chainId}).`,
    };
  }

  if (json.data.claimToken) {
    claimTokensByRfqId.set(rfqId, json.data.claimToken);
  }

  const firmQuote: QuoteResult = {
    mode: "firm_quote",
    chainId: corridor.chainId,
    sellSymbol: corridor.sellToken.symbol,
    buySymbol: corridor.buyToken.symbol,
    sellDecimals: corridor.sellToken.decimals,
    buyDecimals: corridor.buyToken.decimals,
    sellAmountAtomic: q.sellAmount,
    takerPaysAtomic: q.takerPays,
    buyAmountAtomic: q.buyAmount,
    feeAmountAtomic: q.feeAmount,
    rateRay: q.rateRay,
    effectiveRateDisplay: formatEffectiveRate(
      q.takerPays,
      q.buyAmount,
      corridor.sellToken.decimals,
      corridor.buyToken.decimals,
      corridor.buyToken.symbol,
    ),
    rfqId,
    expiresAt: q.expiresAt,
    orderDeadline: q.orderDeadline,
    reactor: q.reactor,
    spender,
    transactions: json.data.transactions,
    fetchedAt: new Date().toISOString(),
    note: "Firm Textile FX quote bound to Altana smart wallet. Execute before expiry.",
  };

  const storedRecord: StoredFirmQuoteRecord = {
    rfqId,
    quote: firmQuote,
    corridorId: corridor.id,
    chainId: corridor.chainId,
    sellTokenAddress: corridor.sellToken.address,
    buyTokenAddress: corridor.buyToken.address,
    sellAmountAtomic,
    taker,
    spender,
    expiresAtMs,
  };
  firmQuotesByRfqId.set(rfqId, storedRecord);
  await saveTenantFirmQuote({
    ...storedRecord,
    ownerAddress: normalizeOwnerKey(ownerAddress ?? DEMO_SANDBOX_OWNER),
    claimToken: json.data.claimToken ?? undefined,
  });

  return {
    ok: true,
    quote: firmQuote,
  };
}

export async function submitTextileSwapHash(params: {
  chainId: number;
  rfqId: string;
  txHash: string;
  ownerAddress?: string;
}): Promise<void> {
  const apiKey = getTextileApiKeyForChain(params.chainId);
  let claimToken = claimTokensByRfqId.get(params.rfqId);
  if (!claimToken && params.ownerAddress) {
    const persisted = await getTenantFirmQuote(params.rfqId, params.ownerAddress);
    claimToken = persisted?.claimToken ?? undefined;
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (claimToken) headers["X-Rfq-Claim"] = claimToken;

  await postJson(
    `${TEXTILE_API_BASE}/rfq/${params.rfqId}/submit`,
    { txHash: params.txHash },
    headers,
    10_000,
  ).catch(() => undefined);
}
