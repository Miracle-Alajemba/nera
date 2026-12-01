import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ActiveSessionInfo, IdentityAttributionStatus } from "../shared/types.js";
import { AltanaPasskeyCard } from "../src/components/AltanaPasskeyCard.js";
import { SetupSafetyPanel } from "../src/components/SetupSafetyPanel.js";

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

describe("Wallet Setup & Safety guide and disconnected/unsupported states", () => {
  it("renders the plain-language Wallet Setup & Safety guide with truthful passkey limitation", () => {
    const html = renderToStaticMarkup(
      <SetupSafetyPanel
        mode="demo"
        backendDisconnected={false}
        identity={SAMPLE_IDENTITY}
        session={SAMPLE_SESSION}
        ownerWallet={{ status: "disconnected" }}
      />,
    );

    expect(html).toContain("Wallet setup &amp; safety guide");
    expect(html).toContain("Create or connect your business’s own owner-controlled Altana wallet");
    expect(html).toContain("Check the network and wallet address");
    expect(html).toContain(
      "Review Nera’s proposed payout actions, allowed contracts, spending limits, and session expiry",
    );
    expect(html).toContain("Give explicit approval before any onchain session grant");
    expect(html).toContain("Check, expire, or revoke the session anytime");
    expect(html).toContain("Current passkey limitation");
    expect(html).toContain("origin/RP ID");
    expect(html).not.toContain("0x214028084498361C6Bb495891da86C80088F6c50");
  });

  it("renders disconnected and unsupported RP-ID error states in AltanaPasskeyCard without hard-coding founder wallet", () => {
    const disconnectedHtml = renderToStaticMarkup(
      <AltanaPasskeyCard
        mode="demo"
        mainnetExecutionEnabled={false}
        passkey={{ status: "disconnected", verifiedOwner: false }}
        prepared={null}
        preparing={false}
        prepareError={null}
        onConnectPasskey={vi.fn()}
        onDisconnectPasskey={vi.fn()}
        onPrepareSession={vi.fn()}
      />,
    );

    expect(disconnectedHtml).toContain("Passkey Disconnected");
    expect(disconnectedHtml).toContain("each business uses its own Celo passkey wallet");
    expect(disconnectedHtml).toContain("Origin / RP-ID notice");
    expect(disconnectedHtml).not.toContain("0x214028084498361C6Bb495891da86C80088F6c50");

    const errorHtml = renderToStaticMarkup(
      <AltanaPasskeyCard
        mode="demo"
        mainnetExecutionEnabled={false}
        passkey={{
          status: "error",
          verifiedOwner: false,
          error: "WebAuthn RP ID mismatch on localhost.",
        }}
        prepared={null}
        preparing={false}
        prepareError={null}
        onConnectPasskey={vi.fn()}
        onDisconnectPasskey={vi.fn()}
        onPrepareSession={vi.fn()}
      />,
    );
    expect(errorHtml).toContain("WebAuthn RP ID mismatch on localhost.");
  });
});
