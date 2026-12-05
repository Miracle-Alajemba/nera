import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ActiveSessionInfo, PayoutActivityItem } from "../shared/types.js";
import { ActivityList } from "../src/components/ActivityList.js";
import { PayoutDetailDialog, buildPayoutTimeline } from "../src/components/PayoutDetailDialog.js";
import { SIDEBAR_NAV_GROUPS, Sidebar } from "../src/components/Sidebar.js";

function makeItem(overrides: Partial<PayoutActivityItem> = {}): PayoutActivityItem {
  return {
    id: "sim_1700000000000",
    mode: "simulated",
    status: "confirmed",
    recipientName: "Ama",
    recipientWallet: "0x1111111111111111111111111111111111111111",
    sellAmountDisplay: "25",
    sellSymbol: "USD₮",
    buyAmountDisplay: "39,000",
    buySymbol: "cNGN",
    feeDisplay: "0.005 USD₮",
    rateDisplay: "1 USD₮ ≈ 1,560.00 cNGN",
    createdAt: "2026-11-30T10:00:00.000Z",
    ...overrides,
  };
}

describe("Payment history detail view & dashboard navigation", () => {
  it("renders closed state when item is null and open accessible dialog when selected", () => {
    const closedHtml = renderToStaticMarkup(
      <PayoutDetailDialog item={null} onClose={vi.fn()} />,
    );
    expect(closedHtml).toBe("");

    const openHtml = renderToStaticMarkup(
      <PayoutDetailDialog item={makeItem()} onClose={vi.fn()} />,
    );
    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain('aria-modal="true"');
    expect(openHtml).toContain('aria-label="Close payout details"');
    expect(openHtml).toContain("Close details");
  });

  it("renders simulated, pending, confirmed, and failed records accurately without fabricating tx links", () => {
    // 1. Simulated record
    const simHtml = renderToStaticMarkup(
      <PayoutDetailDialog item={makeItem()} onClose={vi.fn()} />,
    );
    expect(simHtml).toContain("SIMULATED DEMO");
    expect(simHtml).toContain("No funds moved and no blockchain transaction was sent.");
    expect(simHtml).toContain("Not available");
    expect(simHtml).not.toContain("celoscan.io/tx/");

    // 2. Pending record (no txHash yet)
    const pendingItem = makeItem({
      id: "pay_pending_1",
      mode: "testnet",
      status: "pending",
      callsId: "calls_abc123",
      quoteType: "firm_quote",
      rfqId: "rfq_pending_1",
    });
    const pendingHtml = renderToStaticMarkup(
      <PayoutDetailDialog item={pendingItem} onClose={vi.fn()} />,
    );
    expect(pendingHtml).toContain("PENDING");
    expect(pendingHtml).toContain("calls_abc123");
    expect(pendingHtml).toContain("Awaiting onchain confirmation");
    expect(pendingHtml).not.toContain("bscscan.com/tx/");

    // 3. Confirmed onchain record with real txHash & explorerUrl
    const confirmedItem = makeItem({
      id: "pay_conf_1",
      mode: "mainnet",
      status: "confirmed",
      quoteType: "firm_quote",
      rfqId: "rfq_conf_1",
      chainId: 42220,
      networkName: "Celo Mainnet",
      settlementContract: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
      sessionStatusAtExecution: "enforced_onchain",
      callsId: "calls_conf_1",
      txHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      explorerUrl:
        "https://celoscan.io/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      attributionVerified: true,
      attributionCodes: ["altana", "celo_test1234"],
    });
    const confirmedHtml = renderToStaticMarkup(
      <PayoutDetailDialog item={confirmedItem} onClose={vi.fn()} />,
    );
    expect(confirmedHtml).toContain("CONFIRMED");
    expect(confirmedHtml).toContain("https://celoscan.io/tx/0xaaaa");
    expect(confirmedHtml).toContain("Verified (altana, celo_test1234)");
    expect(confirmedHtml).toContain("Enforced Onchain (Altana)");

    // 4. Failed record
    const failedItem = makeItem({
      id: "pay_fail_1",
      mode: "testnet",
      status: "failed",
      errorMessage: "Firm quote expired before execution.",
    });
    const failedHtml = renderToStaticMarkup(
      <PayoutDetailDialog item={failedItem} onClose={vi.fn()} />,
    );
    expect(failedHtml).toContain("FAILED");
    expect(failedHtml).toContain("Firm quote expired before execution.");
    expect(buildPayoutTimeline(failedItem).some((e) => e.tone === "failed")).toBe(true);
  });

  it("renders ActivityList rows as inspectable buttons with View details cue", () => {
    const html = renderToStaticMarkup(<ActivityList activities={[makeItem()]} />);
    expect(html).toContain("activity-item-btn");
    expect(html).toContain("View details");
    expect(html).toContain("SIMULATED DEMO");
  });

  it("organizes Sidebar into clear groups, marks active page, and handles mobile drawer state", () => {
    expect(SIDEBAR_NAV_GROUPS.map((g) => g.heading)).toEqual([
      "Payouts",
      "Activity",
      "Agent Setup",
      "Resources",
    ]);

    const session: ActiveSessionInfo = {
      status: "ui_draft",
      allowedContracts: [],
    };

    const closedSidebarHtml = renderToStaticMarkup(
      <Sidebar
        activeSection="permissions"
        onSelectSection={vi.fn()}
        onNavigateLanding={vi.fn()}
        mode="demo"
        onChangeMode={vi.fn()}
        session={session}
        activityCount={3}
        mobileOpen={false}
        onCloseMobile={vi.fn()}
      />,
    );
    expect(closedSidebarHtml).toContain("Payouts");
    expect(closedSidebarHtml).toContain("Activity");
    expect(closedSidebarHtml).toContain("Agent Setup");
    expect(closedSidebarHtml).toContain('aria-current="page"');
    expect(closedSidebarHtml).toContain("Demo Sandbox (Simulated)");
    expect(closedSidebarHtml).not.toContain("sidebar-scrim");

    const openMobileHtml = renderToStaticMarkup(
      <Sidebar
        activeSection="desk"
        onSelectSection={vi.fn()}
        onNavigateLanding={vi.fn()}
        mode="celo-mainnet"
        onChangeMode={vi.fn()}
        session={{ status: "unconfigured", allowedContracts: [] }}
        mobileOpen={true}
        onCloseMobile={vi.fn()}
      />,
    );
    expect(openMobileHtml).toContain("sidebar open");
    expect(openMobileHtml).toContain("sidebar-scrim");
    expect(openMobileHtml).toContain('aria-label="Close navigation menu"');
    expect(openMobileHtml).toContain("Altana Wallet Unconfigured");
  });
});
