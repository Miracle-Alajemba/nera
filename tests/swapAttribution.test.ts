import { ERC_8021_MARKER, fromDataSuffix, toDataSuffix } from "@celo/attribution-tags";
import { afterEach, describe, expect, it } from "vitest";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import type { QuoteResult } from "../shared/types.js";
import {
  LOOPS_ASSIGNED_ATTRIBUTION_CODE,
  REPO_DERIVED_ATTRIBUTION_CODE,
  buildTextilePayoutCalls,
  getAttributionConfig,
  tagTextileSwapCalldata,
} from "../server/altana.js";

function countMarkerOccurrences(hexData: string): number {
  const markerNoPrefix = ERC_8021_MARKER.slice(2).toLowerCase();
  const hay = hexData.toLowerCase();
  let count = 0;
  let idx = 0;
  while ((idx = hay.indexOf(markerNoPrefix, idx)) !== -1) {
    count += 1;
    idx += markerNoPrefix.length;
  }
  return count;
}

describe("Textile FX swap calldata ERC-8021 attribution", () => {
  const prevEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("appends Loops code celo_d9e3c2fd94e6 directly to swap.data and decodes it", () => {
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    delete process.env.GITHUB_REPO_SLUG;

    const attr = getAttributionConfig();
    expect(attr.status).toBe("configured");
    expect(attr.combinedCodes).toEqual(["altana", "celo_d9e3c2fd94e6"]);

    const corridor = getCorridorConfig("celo-mainnet", "cNGN");
    const quote: QuoteResult = {
      mode: "firm_quote",
      chainId: 42220,
      sellSymbol: "USD₮",
      buySymbol: "cNGN",
      sellDecimals: 6,
      buyDecimals: 6,
      sellAmountAtomic: parseTokenAmount("25", 6).toString(),
      takerPaysAtomic: parseTokenAmount("25", 6).toString(),
      buyAmountAtomic: parseTokenAmount("40000", 6).toString(),
      feeAmountAtomic: "100000",
      rateRay: "1600",
      effectiveRateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
      rfqId: "rfq_attr_1",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      spender: corridor.settlementContracts[0],
      transactions: {
        swap: {
          to: corridor.settlementContracts[0],
          data: "0xdeadbeef00000000000000000000000000000000000000000000000000000001",
          value: "0",
          chainId: 42220,
        },
      },
      fetchedAt: new Date().toISOString(),
      note: "Firm quote",
    };

    const calls = buildTextilePayoutCalls({
      corridor,
      quote,
      recipientWallet: "0x1111111111111111111111111111111111111111",
      spender: corridor.settlementContracts[0],
      currentAllowance: BigInt(quote.takerPaysAtomic),
      attributionCodes: attr.combinedCodes,
    });

    expect(calls).toHaveLength(2);
    const swapCall = calls[0];
    const transferCall = calls[1];

    // Swap call carries the ERC-8021 suffix with celo_d9e3c2fd94e6
    const decodedSwap = fromDataSuffix(swapCall.data);
    expect(decodedSwap).not.toBeNull();
    expect(decodedSwap?.codes).toContain("celo_d9e3c2fd94e6");
    expect(decodedSwap?.codes).toContain("altana");
    expect(countMarkerOccurrences(swapCall.data)).toBe(1);

    // Transfer call is not given a duplicate/competing suffix
    expect(fromDataSuffix(transferCall.data)).toBeNull();
  });

  it("includes both celo_d9e3c2fd94e6 and repo-derived celo_6a9ac2fb8a96 in one suffix without duplicates", () => {
    process.env.CELO_ATTRIBUTION_CODE = LOOPS_ASSIGNED_ATTRIBUTION_CODE;
    process.env.GITHUB_REPO_SLUG = "Miracle-Alajemba/nera";

    const attr = getAttributionConfig();
    expect(attr.status).toBe("configured");
    expect(attr.combinedCodes).toEqual([
      "altana",
      LOOPS_ASSIGNED_ATTRIBUTION_CODE,
      REPO_DERIVED_ATTRIBUTION_CODE,
    ]);

    const rawSwapData = "0x1234567800000000000000000000000000000000000000000000000000000000" as const;
    const taggedOnce = tagTextileSwapCalldata(rawSwapData, attr.combinedCodes!);
    const decoded = fromDataSuffix(taggedOnce);
    expect(decoded?.codes).toEqual([
      "altana",
      "celo_d9e3c2fd94e6",
      "celo_6a9ac2fb8a96",
    ]);
    expect(countMarkerOccurrences(taggedOnce)).toBe(1);

    // If swap data already ended with a Schema 0 suffix, merge without creating a second marker
    const preTagged = `${rawSwapData}${toDataSuffix(["celo_d9e3c2fd94e6"]).slice(2)}` as const;
    const merged = tagTextileSwapCalldata(preTagged, attr.combinedCodes!);
    const decodedMerged = fromDataSuffix(merged);
    expect(decodedMerged?.codes).toEqual([
      "celo_d9e3c2fd94e6",
      "altana",
      "celo_6a9ac2fb8a96",
    ]);
    expect(countMarkerOccurrences(merged)).toBe(1);
  });
});
