import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LandingPage } from "../src/components/LandingPage.js";

describe("Landing page hero redesign", () => {
  it("renders Celo Mainnet hero copy, CTAs, and clean non-demo messaging in Light and Dark themes", () => {
    for (const theme of ["light", "dark"] as const) {
      const html = renderToStaticMarkup(
        <LandingPage onOpenDesk={vi.fn()} theme={theme} onToggleTheme={vi.fn()} />,
      );

      expect(html).toContain("CELO MAINNET CROSS-BORDER PAYOUTS");
      expect(html).toContain("Pay your global team.");
      expect(html).toContain("Stay in control.");
      expect(html).toContain(
        "Send USD₮ on Celo Mainnet and settle directly into local stablecoins. Review the recipient, live FX quote, and spend limits before anything executes.",
      );
      expect(html).toContain("Open payout desk");
      expect(html).toContain("See how it works");
      expect(html).toContain('href="#how-it-works"');
      expect(html).toContain(
        "Settlement executes on Celo Mainnet only after owner approval.",
      );
      expect(html).toContain("Daily spend cap");
      expect(html).not.toContain("Demo");
      expect(html).not.toContain("BNB");
      expect(html).not.toContain("freelancer-studio");
    }
  });
});
