import { describe, expect, it } from "vitest";
import { formatTokenAmount, getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import { formatEffectiveRate } from "../server/textile.js";

describe("corridors and token math", () => {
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
});
