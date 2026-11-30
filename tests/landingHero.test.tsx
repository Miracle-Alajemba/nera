import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LandingPage } from "../src/components/LandingPage.js";

describe("Landing page hero redesign", () => {
  it("renders business-focused hero copy, CTAs, and honest prototype notice in Light and Dark themes", () => {
    for (const theme of ["light", "dark"] as const) {
      const html = renderToStaticMarkup(
        <LandingPage onOpenDesk={vi.fn()} theme={theme} onToggleTheme={vi.fn()} />,
      );

      expect(html).toContain("CROSS-BORDER PAYOUTS FOR SMALL BUSINESSES");
      expect(html).toContain("Pay your global team.");
      expect(html).toContain("Stay in control.");
      expect(html).toContain(
        "Plan freelancer payouts from USD₮ to supported local stablecoins. Review the recipient, indicative rate, and agent limits before you decide what happens next.",
      );
      expect(html).toContain("Plan a payout");
      expect(html).toContain("See how it works");
      expect(html).toContain('href="#how-it-works"');
      expect(html).toContain(
        "Prototype: previews are indicative; demo approvals do not move funds.",
      );
      expect(html).toContain("Planned daily cap (UI draft)");
      expect(html).not.toContain("freelancer-studio");
    }
  });
});
