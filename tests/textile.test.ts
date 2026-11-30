import { EventEmitter } from "node:events";
import https from "node:https";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CELO_LOCAL_STABLES,
  formatTokenAmount,
  getCorridorConfig,
  parseTokenAmount,
} from "../shared/corridors.js";
import { fetchTextilePreview, formatEffectiveRate } from "../server/textile.js";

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

describe("corridors, token metadata, and Textile preview handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses accurate official names for wMXN, wARS, and wCOP on Celo", () => {
    expect(CELO_LOCAL_STABLES.wMXN.name).toBe("Ripio Mexican Peso");
    expect(CELO_LOCAL_STABLES.wARS.name).toBe("Ripio Argentine Peso");
    expect(CELO_LOCAL_STABLES.wCOP.name).toBe("Ripio Colombian Peso");
    expect(CELO_LOCAL_STABLES.wBRL.name).toBe("Wrapped Brazilian Real");
  });

  it("parses and formats 6-decimal Celo USD₮ and cNGN accurately", () => {
    const atomic = parseTokenAmount("12.5", 6);
    expect(atomic).toBe(12_500_000n);
    expect(formatTokenAmount(atomic, 6, 2)).toBe("12.5");
  });

  it("parses 18-decimal BSC testnet USD₮ accurately", () => {
    const corridor = getCorridorConfig("bsc-testnet", "cNGN");
    expect(corridor.sellToken.decimals).toBe(18);
    expect(parseTokenAmount("1", 18)).toBe(1_000_000_000_000_000_000n);
  });

  it("formats effective Textile FX rate from atomic amounts", () => {
    const rate = formatEffectiveRate("1000000", "1439268763", 6, 6, "cNGN");
    expect(rate).toBe("1 USD₮ ≈ 1,439.27 cNGN");
  });

  it("distinguishes supported corridor no_quote (no_makers_online / depth) from unsupported corridor", async () => {
    mockHttpsJsonResponse(200, {
      data: {
        status: "no_quote",
        reason: "no_makers_online",
      },
    });

    const wmxnCorridor = getCorridorConfig("celo-mainnet", "wMXN");
    const wmxnQuote = await fetchTextilePreview({
      corridor: wmxnCorridor,
      amountUsdt: "10",
    });

    expect(wmxnQuote.mode).toBe("unavailable");
    expect(wmxnQuote.unavailableReason).toBe("no_quote");
    expect(wmxnQuote.quoteReason).toBe("no_makers_online");
    expect(wmxnQuote.effectiveRateDisplay).toBe("—");
    expect(wmxnQuote.buyAmountAtomic).toBe("0");
    expect(wmxnQuote.note).toContain("Supported Celo Mainnet corridor");
    expect(wmxnQuote.note).toContain("no Textile FX makers are currently online");

    vi.restoreAllMocks();
    mockHttpsJsonResponse(200, {
      data: {
        status: "no_quote",
        reason: "no_valid_quote",
        availableSellAmount: "2663822",
      },
    });

    const wcopCorridor = getCorridorConfig("celo-mainnet", "wCOP");
    const wcopQuote = await fetchTextilePreview({
      corridor: wcopCorridor,
      amountUsdt: "10",
    });

    expect(wcopQuote.mode).toBe("unavailable");
    expect(wcopQuote.unavailableReason).toBe("no_quote");
    expect(wcopQuote.availableSellAmountAtomic).toBe("2663822");
    expect(wcopQuote.note).toContain("Supported Celo Mainnet corridor");
    expect(wcopQuote.note).toContain("2.66 USD₮");

    const unsupportedQuote = await fetchTextilePreview({
      corridor: { ...wcopCorridor, textileSupported: false },
      amountUsdt: "10",
    });
    expect(unsupportedQuote.mode).toBe("unavailable");
    expect(unsupportedQuote.unavailableReason).toBe("unsupported_corridor");
    expect(unsupportedQuote.note).toContain("Unsupported corridor");
  });
});
