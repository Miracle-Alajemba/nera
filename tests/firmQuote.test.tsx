import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import type { PayoutDraft, QuoteResult } from "../shared/types.js";
import { app } from "../server/index.js";
import { saveState } from "../server/state.js";
import {
  clearStoredFirmQuotesForTests,
  requestTextileFirmQuote,
  resolveAndValidateServerFirmQuote,
} from "../server/textile.js";
import { PayoutForm } from "../src/components/PayoutForm.js";

function mockHttpsJsonResponse(statusCode: number, payload: unknown) {
  return vi.spyOn(https, "request").mockImplementation((_opts, cb) => {
    const req = new EventEmitter() as EventEmitter & {
      write: (chunk: string) => void;
      end: () => void;
      destroy: (err?: Error) => void;
    };
    req.write = () => {};
    req.destroy = () => {};
    req.end = () => {
      const res = new EventEmitter() as EventEmitter & { statusCode?: number };
      res.statusCode = statusCode;
      if (typeof cb === "function") {
        (cb as (r: unknown) => void)(res);
      }
      res.emit("data", Buffer.from(JSON.stringify(payload), "utf8"));
      res.emit("end");
    };
    return req as unknown as ReturnType<typeof https.request>;
  });
}

async function postJsonLocal(
  server: http.Server,
  routePath: string,
  body: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Test HTTP server did not bind.");
  }
  const res = await fetch(`http://127.0.0.1:${addr.port}${routePath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe("Textile FX firm-quote flow & server-side binding", () => {
  const prevEnv = { ...process.env };
  const tempStateFile = path.join(os.tmpdir(), `nera-firmquote-test-${process.pid}.json`);
  const takerWallet = "0x2222222222222222222222222222222222222222" as const;

  beforeEach(() => {
    clearStoredFirmQuotesForTests();
    process.env.NERA_STATE_FILE = tempStateFile;
    process.env.TEXTILE_TEST_API_KEY = "test_textile_key";
    process.env.TEXTILE_API_KEY = "live_textile_key";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearStoredFirmQuotesForTests();
    process.env = { ...prevEnv };
    if (fs.existsSync(tempStateFile)) {
      fs.unlinkSync(tempStateFile);
    }
  });

  it("requests a valid firm quote, binds it server-side, and rejects tampering", async () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    const sellAtomic = parseTokenAmount("10", corridor.sellToken.decimals).toString();
    const futureExpiry = new Date(Date.now() + 60_000).toISOString();

    mockHttpsJsonResponse(200, {
      data: {
        rfqId: "rfq_valid_1",
        claimToken: "claim_secret_1",
        status: "quoted",
        quote: {
          sellAmount: sellAtomic,
          buyAmount: "14500000000",
          feeAmount: "5000000000000000",
          takerPays: sellAtomic,
          rateRay: "1450000000000000000000000000000",
          expiresAt: futureExpiry,
          orderDeadline: futureExpiry,
          reactor: corridor.settlementContracts[0],
          spender: corridor.settlementContracts[0],
        },
        transactions: {
          swap: {
            to: corridor.settlementContracts[0],
            data: "0xabcdef01",
            value: "0",
            chainId: corridor.chainId,
          },
        },
      },
    });

    const result = await requestTextileFirmQuote({
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.quote.mode).toBe("firm_quote");
    expect(result.quote.rfqId).toBe("rfq_valid_1");
    expect(result.quote.expiresAt).toBe(futureExpiry);
    expect(result.quote.spender).toBe(corridor.settlementContracts[0]);

    // Valid server-side resolution passes
    const resolved = resolveAndValidateServerFirmQuote({
      rfqId: "rfq_valid_1",
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(resolved.ok).toBe(true);

    // Rejects expired quote
    const expired = resolveAndValidateServerFirmQuote({
      rfqId: "rfq_valid_1",
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
      nowMs: Date.parse(futureExpiry) + 1000,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.message).toContain("expired");

    // Rejects changed amount
    const changedAmount = resolveAndValidateServerFirmQuote({
      rfqId: "rfq_valid_1",
      corridor,
      amountUsdt: "25",
      taker: takerWallet,
    });
    expect(changedAmount.ok).toBe(false);
    if (!changedAmount.ok) expect(changedAmount.message).toContain("amount");

    // Rejects changed corridor / network
    const changedCorridor = resolveAndValidateServerFirmQuote({
      rfqId: "rfq_valid_1",
      corridor: getCorridorConfig("celo-mainnet", "cNGN"),
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(changedCorridor.ok).toBe(false);
    if (!changedCorridor.ok) expect(changedCorridor.message).toContain("corridor or network");

    // Rejects changed taker wallet
    const changedWallet = resolveAndValidateServerFirmQuote({
      rfqId: "rfq_valid_1",
      corridor,
      amountUsdt: "10",
      taker: "0x9999999999999999999999999999999999999999",
    });
    expect(changedWallet.ok).toBe(false);
    if (!changedWallet.ok) expect(changedWallet.message).toContain("taker wallet");

    // Rejects missing rfqId (e.g. indicative preview)
    const missingRfq = resolveAndValidateServerFirmQuote({
      rfqId: undefined,
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(missingRfq.ok).toBe(false);
    if (!missingRfq.ok) expect(missingRfq.message).toContain("Indicative previews cannot be executed");
  });

  it("handles no_quote, provider HTTP errors, and unexpected settlement contracts safely", async () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    const sellAtomic = parseTokenAmount("10", corridor.sellToken.decimals).toString();
    const futureExpiry = new Date(Date.now() + 60_000).toISOString();

    // 1. no_quote
    mockHttpsJsonResponse(200, {
      data: { status: "no_quote", reason: "no_makers_online" },
    });
    const noQuote = await requestTextileFirmQuote({
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(noQuote.ok).toBe(false);
    if (!noQuote.ok) {
      expect(noQuote.code).toBe("no_quote");
      expect(noQuote.message).toContain("no_makers_online");
    }

    // 2. Provider HTTP 502 error
    vi.restoreAllMocks();
    mockHttpsJsonResponse(502, { error: { message: "Upstream maker timeout" } });
    const httpErr = await requestTextileFirmQuote({
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(httpErr.ok).toBe(false);
    if (!httpErr.ok) {
      expect(httpErr.code).toBe("request_failed");
      expect(httpErr.message).toContain("Upstream maker timeout");
    }

    // 3. Invalid/unallowlisted settlement contract
    vi.restoreAllMocks();
    mockHttpsJsonResponse(200, {
      data: {
        rfqId: "rfq_bad_contract",
        status: "quoted",
        quote: {
          sellAmount: sellAtomic,
          buyAmount: "14500000000",
          feeAmount: "0",
          takerPays: sellAtomic,
          rateRay: "1450",
          expiresAt: futureExpiry,
          orderDeadline: futureExpiry,
          reactor: "0xdead000000000000000000000000000000000000",
          spender: "0xdead000000000000000000000000000000000000",
        },
        transactions: {
          swap: {
            to: "0xdead000000000000000000000000000000000000",
            data: "0xabcdef",
            value: "0",
            chainId: corridor.chainId,
          },
        },
      },
    });
    const badContract = await requestTextileFirmQuote({
      corridor,
      amountUsdt: "10",
      taker: takerWallet,
    });
    expect(badContract.ok).toBe(false);
    if (!badContract.ok) {
      expect(badContract.code).toBe("request_failed");
      expect(badContract.message).toContain("unexpected settlement contract");
    }
  });

  it("rejects browser-echoed indicative previews and unissued firm quotes in POST /api/payout/execute", async () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    saveState({
      session: {
        walletAddress: takerWallet,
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
        buySymbol: "cNGN",
        allowedContracts: corridor.settlementContracts,
      },
      identity: null,
      activities: [],
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const forgedQuote: QuoteResult = {
        mode: "firm_quote",
        chainId: corridor.chainId,
        sellSymbol: "USDT",
        buySymbol: "cNGN",
        sellDecimals: corridor.sellToken.decimals,
        buyDecimals: corridor.buyToken.decimals,
        sellAmountAtomic: parseTokenAmount("10", corridor.sellToken.decimals).toString(),
        takerPaysAtomic: parseTokenAmount("10", corridor.sellToken.decimals).toString(),
        buyAmountAtomic: "999999999999",
        feeAmountAtomic: "0",
        rateRay: "9999",
        effectiveRateDisplay: "1 USD₮ ≈ 9,999.00 cNGN",
        rfqId: "rfq_forged_browser",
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
        note: "Forged",
      };

      const res = await postJsonLocal(server, "/api/payout/execute", {
        mode: "bsc-testnet",
        ownerApproved: true,
        draft: {
          id: "draft_forged",
          recipientName: "Ama",
          recipientWallet: "0x1111111111111111111111111111111111111111",
          outsideTeamConfirmed: true,
          recipientConsentConfirmed: true,
          amountUsdt: "10",
          destinationCurrency: "cNGN",
          createdAt: new Date().toISOString(),
        },
        quote: forgedQuote,
      });

      expect(res.status).toBe(400);
      expect(res.json.ok).toBe(false);
      expect(String(res.json.error)).toContain("was not issued by this server");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("renders distinct Indicative Preview and Firm Quote (Reserved) states in PayoutForm", () => {
    const corridor = getCorridorConfig("celo-mainnet", "cNGN");
    const draft: PayoutDraft = {
      id: "draft_ui",
      recipientName: "Ama",
      recipientWallet: "0x1111111111111111111111111111111111111111",
      outsideTeamConfirmed: true,
      recipientConsentConfirmed: true,
      amountUsdt: "25",
      destinationCurrency: "cNGN",
      createdAt: new Date().toISOString(),
    };

    const previewHtml = renderToStaticMarkup(
      <PayoutForm
        mode="celo-mainnet"
        draft={draft}
        onChangeDraft={vi.fn()}
        corridor={corridor}
        quote={{
          mode: "live_preview",
          chainId: 42220,
          sellSymbol: "USDT",
          buySymbol: "cNGN",
          sellDecimals: 6,
          buyDecimals: 6,
          sellAmountAtomic: "25000000",
          takerPaysAtomic: "25000000",
          buyAmountAtomic: "40000000000",
          feeAmountAtomic: "100000",
          rateRay: "1600",
          effectiveRateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
          fetchedAt: new Date().toISOString(),
          note: "Live indicative rate",
        }}
        loadingPreview={false}
        loadingFirmQuote={false}
        firmQuoteError={null}
        hasFirmKey={true}
        hasWallet={true}
        onRefreshPreview={vi.fn()}
        onRequestFirmQuote={vi.fn()}
        onOpenReview={vi.fn()}
      />,
    );
    expect(previewHtml).toContain("Indicative Preview (Not Firm)");
    expect(previewHtml).toContain("Indicative previews cannot be executed onchain");
    expect(previewHtml).toContain("Lock Firm Quote (60s)");

    const firmHtml = renderToStaticMarkup(
      <PayoutForm
        mode="celo-mainnet"
        draft={draft}
        onChangeDraft={vi.fn()}
        corridor={corridor}
        quote={{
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
          rateRay: "1600",
          effectiveRateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
          rfqId: "rfq_ui_99",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          fetchedAt: new Date().toISOString(),
          note: "Firm Textile FX quote",
        }}
        loadingPreview={false}
        loadingFirmQuote={false}
        firmQuoteError={null}
        hasFirmKey={true}
        hasWallet={true}
        onRefreshPreview={vi.fn()}
        onRequestFirmQuote={vi.fn()}
        onOpenReview={vi.fn()}
      />,
    );
    expect(firmHtml).toContain("Firm Quote (Reserved)");
    expect(firmHtml).toContain("rfq_ui_99");
    expect(firmHtml).toContain("Firm Quote Expiry");
    expect(firmHtml).toContain("Celo Mainnet · USD₮ → cNGN");
  });
});
