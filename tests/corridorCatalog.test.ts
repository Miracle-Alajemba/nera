import { describe, expect, it } from "vitest";
import {
  BSC_TESTNET_CHAIN_ID,
  CELO_LOCAL_STABLES,
  CELO_MAINNET_CHAIN_ID,
  CELO_SEPOLIA_CHAIN_ID,
} from "../shared/corridors.js";
import {
  CORRIDOR_BOUNDARY_NOTE,
  HERO_SAMPLE_PREVIEWS,
  SUPPORTED_CORRIDOR_GROUPS,
} from "../src/lib/corridorCatalog.js";

describe("Landing corridor catalog alignment", () => {
  it("exposes only Textile FX supported networks and excludes Celo Sepolia FX", () => {
    const chainIds = SUPPORTED_CORRIDOR_GROUPS.map((group) => group.chainId);
    expect(chainIds).toEqual([CELO_MAINNET_CHAIN_ID, BSC_TESTNET_CHAIN_ID]);
    expect(chainIds).not.toContain(CELO_SEPOLIA_CHAIN_ID);
    expect(CORRIDOR_BOUNDARY_NOTE.celoSepoliaChainId).toBe(CELO_SEPOLIA_CHAIN_ID);
  });

  it("matches Celo local stablecoin tokens and sample hero preview currencies", () => {
    const celoGroup = SUPPORTED_CORRIDOR_GROUPS.find((g) => g.chainId === CELO_MAINNET_CHAIN_ID);
    expect(celoGroup?.buyTokens.map((t) => t.symbol)).toEqual(Object.keys(CELO_LOCAL_STABLES));

    const previewCurrencies = HERO_SAMPLE_PREVIEWS.map((item) => item.currency);
    for (const currency of previewCurrencies) {
      expect(CELO_LOCAL_STABLES[currency]).toBeDefined();
    }
  });
});
