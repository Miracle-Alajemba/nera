import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import type { PayoutActivityItem, PayoutDraft, QuoteResult } from "../shared/types.js";
import { parseBatchCsv } from "../src/components/BatchPayoutPanel.js";
import { PayoutDetailDialog, buildPayoutReceiptPayload } from "../src/components/PayoutDetailDialog.js";
import { PayoutForm } from "../src/components/PayoutForm.js";
import { buildPayoutReceiptPdf } from "../src/lib/pdfReceipt.js";

describe("PayoutForm FX benchmark & PayoutDetailDialog receipt export", () => {
  it("renders Textile FX vs. Bank Wire benchmark savings in PayoutForm", () => {
    const corridor = getCorridorConfig("celo-mainnet", "cNGN");
    const sellAtomic = parseTokenAmount("25", corridor.sellToken.decimals).toString();
    const buyAtomic = parseTokenAmount("36250", corridor.buyToken.decimals).toString();

    const draft: PayoutDraft = {
      id: "draft_bench_1",
      recipientName: "Amara Okafor",
      recipientWallet: "0x1111111111111111111111111111111111111111",
      outsideTeamConfirmed: true,
      recipientConsentConfirmed: true,
      amountUsdt: "25",
      destinationCurrency: "cNGN",
      createdAt: new Date().toISOString(),
    };

    const quote: QuoteResult = {
      mode: "live_preview",
      chainId: corridor.chainId,
      sellSymbol: corridor.sellToken.symbol,
      buySymbol: corridor.buyToken.symbol,
      sellDecimals: corridor.sellToken.decimals,
      buyDecimals: corridor.buyToken.decimals,
      sellAmountAtomic: sellAtomic,
      takerPaysAtomic: sellAtomic,
      buyAmountAtomic: buyAtomic,
      feeAmountAtomic: "5000",
      rateRay: "1450",
      effectiveRateDisplay: "1 USD₮ ≈ 1,450.00 cNGN",
      fetchedAt: new Date().toISOString(),
      note: "Indicative preview",
    };

    const html = renderToStaticMarkup(
      <PayoutForm
        mode="demo"
        draft={draft}
        onChangeDraft={() => undefined}
        corridor={corridor}
        quote={quote}
        loadingPreview={false}
        loadingFirmQuote={false}
        firmQuoteError={null}
        hasFirmKey={false}
        hasWallet={false}
        onRefreshPreview={() => undefined}
        onRequestFirmQuote={() => undefined}
        onOpenReview={() => undefined}
      />,
    );

    expect(html).toContain("Textile FX vs. Bank Wire benchmark:");
    expect(html).toContain("0.0050 USD₮");
    expect(html).toContain("$16.00");
    expect(html).toContain("Est. ~$15.99 saved");
    expect(html).toContain("Recipient Gets");
  });

  it("parses and validates Batch CSV rows for multi-recipient payouts", () => {
    const rows = parseBatchCsv(
      [
        "name,wallet,amountUsdt,currency,note",
        "Amara Okafor,0x1111111111111111111111111111111111111111,25,cNGN,Sprint 1",
        "Invalid Row,not-a-wallet,0,cNGN,Bad",
      ].join("\n"),
      "demo",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].error).toBeNull();
    expect(rows[0].recipientName).toBe("Amara Okafor");
    expect(rows[0].destinationCurrency).toBe("cNGN");
    expect(rows[1].error).toBe("Invalid 0x wallet address");
  });

  it("builds truthful receipt JSON and renders Download Receipt in PayoutDetailDialog", () => {
    const simulatedItem: PayoutActivityItem = {
      id: "sim_receipt_1",
      idempotencyKey: "sim_receipt_1",
      draftId: "draft_1",
      mode: "simulated",
      status: "confirmed",
      recipientName: "Amara Okafor",
      recipientWallet: "0x1111111111111111111111111111111111111111",
      sellAmountDisplay: "25",
      sellSymbol: "USD₮",
      buyAmountDisplay: "36,250",
      buySymbol: "cNGN",
      feeDisplay: "0.005 USD₮",
      rateDisplay: "1 USD₮ ≈ 1,450.00 cNGN",
      networkName: "Demo Sandbox (Celo Mainnet preview)",
      chainId: 42220,
      createdAt: "2026-12-04T12:00:00.000Z",
    };

    const receipt = buildPayoutReceiptPayload(simulatedItem);
    expect(receipt.simulated).toBe(true);
    expect(receipt.txHash).toBeNull();
    expect(receipt.attributionVerified).toBe(false);
    expect(receipt.sellAmount).toBe("25 USD₮");
    expect(receipt.buyAmount).toBe("36,250 cNGN");

    const html = renderToStaticMarkup(
      <PayoutDetailDialog item={simulatedItem} onClose={() => undefined} />,
    );
    expect(html).toContain("Download Receipt (PDF)");

    const pdfText = new TextDecoder().decode(buildPayoutReceiptPdf(receipt));
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("NERA CROSS-BORDER PAYOUT RECEIPT");
    expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);
  });
});
