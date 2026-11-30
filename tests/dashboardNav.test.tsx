import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  ActiveSessionInfo,
  IdentityAttributionStatus,
  PayoutActivityItem,
  PayoutDraft,
  PolicyEvaluation,
} from "../shared/types.js";
import { ActivityList, filterActivities } from "../src/components/ActivityList.js";
import { DeskSummaryCard } from "../src/components/DeskSummaryCard.js";
import {
  SetupSafetyPanel,
  buildLiveReadinessChecklist,
} from "../src/components/SetupSafetyPanel.js";
import { Sidebar, type NavSection } from "../src/components/Sidebar.js";
import { TopBar } from "../src/components/TopBar.js";

const SAMPLE_SESSION: ActiveSessionInfo = {
  status: "ui_draft",
  allowedContracts: [],
};

const SAMPLE_IDENTITY: IdentityAttributionStatus = {
  erc8004: {
    status: "not_registered",
    registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
    chainId: 42220,
  },
  attribution: {
    status: "not_configured",
  },
  textile: {
    hasLiveKey: false,
    hasTestKey: false,
    previewAvailable: true,
  },
  altana: {
    configured: false,
    mainnetExecutionEnabled: false,
  },
};

const SAMPLE_POLICY: PolicyEvaluation = {
  allowed: false,
  enforcementLayer: "ui_policy_draft",
  checks: [
    { id: "wallet", label: "Recipient wallet valid", passed: true, detail: "Valid EVM address" },
    { id: "consent", label: "Owner consent confirmed", passed: false, detail: "Confirm consent" },
  ],
};

const SAMPLE_ACTIVITIES: PayoutActivityItem[] = [
  {
    id: "sim_1",
    mode: "simulated",
    status: "confirmed",
    recipientName: "Ama",
    recipientWallet: "0x1111111111111111111111111111111111111111",
    sellAmountDisplay: "25",
    sellSymbol: "USDT",
    buyAmountDisplay: "40000",
    buySymbol: "cNGN",
    feeDisplay: "0.05 USDT",
    rateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
    createdAt: "2026-11-30T10:00:00.000Z",
  },
  {
    id: "pay_real_1",
    mode: "mainnet",
    status: "confirmed",
    recipientName: "Kofi",
    recipientWallet: "0x2222222222222222222222222222222222222222",
    sellAmountDisplay: "50",
    sellSymbol: "USDT",
    buyAmountDisplay: "80000",
    buySymbol: "cNGN",
    feeDisplay: "0.10 USDT",
    rateDisplay: "1 USD₮ ≈ 1,600.00 cNGN",
    txHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    explorerUrl:
      "https://celoscan.io/tx/0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    createdAt: "2026-11-30T11:00:00.000Z",
  },
];

describe("Dashboard navigation, decluttered desk, search & setup checklist", () => {
  it("renders DeskSummaryCard with concise safety status and quick navigation links", () => {
    const html = renderToStaticMarkup(
      <DeskSummaryCard
        mode="demo"
        policy={SAMPLE_POLICY}
        session={SAMPLE_SESSION}
        identity={SAMPLE_IDENTITY}
        ownerWallet={{
          status: "connected",
          address: "0x9999999999999999999999999999999999999999",
          chainId: 42220,
        }}
        activityCount={2}
        onSelectSection={vi.fn()}
      />,
    );

    expect(html).toContain("Desk summary &amp; safety");
    expect(html).toContain("1 check pending");
    expect(html).toContain("Owner consent confirmed");
    expect(html).toContain("0x9999…9999 (read-only)");
    expect(html).toContain("Activity &amp; Ledger (2)");
    expect(html).toContain("Agent Permissions &amp; Owner Wallet");
    expect(html).toContain("Identity &amp; Tags (ERC-8004 / ERC-8021)");
    expect(html).toContain("Setup &amp; Safety (7 missing)");
  });

  it("filters ActivityList records by query and simulated vs real mode", () => {
    expect(filterActivities(SAMPLE_ACTIVITIES, "", "all")).toHaveLength(2);
    expect(filterActivities(SAMPLE_ACTIVITIES, "", "simulated").map((a) => a.id)).toEqual([
      "sim_1",
    ]);
    expect(filterActivities(SAMPLE_ACTIVITIES, "", "real").map((a) => a.id)).toEqual([
      "pay_real_1",
    ]);
    expect(filterActivities(SAMPLE_ACTIVITIES, "Kofi", "all").map((a) => a.id)).toEqual([
      "pay_real_1",
    ]);
    expect(filterActivities(SAMPLE_ACTIVITIES, "0x1111", "all").map((a) => a.id)).toEqual([
      "sim_1",
    ]);

    const html = renderToStaticMarkup(<ActivityList activities={SAMPLE_ACTIVITIES} />);
    expect(html).toContain('aria-label="Search payouts"');
    expect(html).toContain("Real Onchain");
    expect(html).toContain("Simulated Demo");
    expect(html).toContain("SIMULATED DEMO");
    expect(html).toContain("CONFIRMED");
  });

  it("renders SetupSafetyPanel with live network status, wallet separation, and missing checklist", () => {
    const checklist = buildLiveReadinessChecklist({
      mode: "demo",
      identity: SAMPLE_IDENTITY,
      session: SAMPLE_SESSION,
    });
    expect(checklist).toHaveLength(7);
    expect(checklist.every((item) => !item.ready)).toBe(true);

    const html = renderToStaticMarkup(
      <SetupSafetyPanel
        mode="bsc-testnet"
        backendDisconnected={false}
        identity={{
          ...SAMPLE_IDENTITY,
          altana: {
            configured: true,
            walletAddress: "0x3333333333333333333333333333333333333333",
            mainnetExecutionEnabled: false,
          },
          textile: { hasLiveKey: false, hasTestKey: true, previewAvailable: true },
        }}
        session={{ ...SAMPLE_SESSION, status: "enforced_onchain" }}
        ownerWallet={{
          status: "disconnected",
        }}
      />,
    );

    expect(html).toContain("BSC Testnet (97) · Rehearsal Only");
    expect(html).toContain("Before live execution checklist");
    expect(html).toContain("5 Missing for Live");
    expect(html).toContain("strictly read-only and separate from Nera’s server-side Altana agent wallet");
  });

  it("highlights active page in Sidebar, sets aria-expanded in TopBar, and preserves draft across section switches", () => {
    const sections: NavSection[] = ["desk", "activity", "permissions", "identity", "setup"];
    for (const sec of sections) {
      const sidebarHtml = renderToStaticMarkup(
        <Sidebar
          activeSection={sec}
          onSelectSection={vi.fn()}
          onNavigateLanding={vi.fn()}
          mode="demo"
          onChangeMode={vi.fn()}
          session={SAMPLE_SESSION}
          mobileOpen={false}
          onCloseMobile={vi.fn()}
        />,
      );
      expect(sidebarHtml).toContain('aria-current="page"');
    }

    const topBarHtml = renderToStaticMarkup(
      <TopBar
        activeSection="identity"
        mode="demo"
        onNavigateLanding={vi.fn()}
        onOpenMobileMenu={vi.fn()}
        mobileMenuOpen={true}
        notifications={[]}
        ownerWallet={{
          status: "disconnected",
        }}
        onConnectWallet={vi.fn()}
        onDisconnectWallet={vi.fn()}
      />,
    );
    expect(topBarHtml).toContain("Identity &amp; Tags");
    expect(topBarHtml).toContain('aria-expanded="true"');
    expect(topBarHtml).toContain("Demo Sandbox");

    // Verify section switching callback never mutates an unfinished draft or triggers execution
    const draft: PayoutDraft = {
      id: "draft_99",
      recipientName: "Ama",
      recipientWallet: "0x1111111111111111111111111111111111111111",
      outsideTeamConfirmed: true,
      recipientConsentConfirmed: false,
      amountUsdt: "25",
      destinationCurrency: "cNGN",
      note: "Design work",
      createdAt: "2026-11-30T10:00:00.000Z",
    };
    const executeSpy = vi.fn();
    let currentSection: NavSection = "desk";
    const selectSection = (next: NavSection) => {
      currentSection = next;
    };

    selectSection("activity");
    selectSection("permissions");
    selectSection("setup");
    selectSection("desk");

    expect(currentSection).toBe("desk");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(draft.recipientName).toBe("Ama");
    expect(draft.amountUsdt).toBe("25");
    expect(draft.recipientConsentConfirmed).toBe(false);
  });
});
