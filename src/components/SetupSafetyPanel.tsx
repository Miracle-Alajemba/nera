import { AlertTriangle, CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import type {
  ActiveSessionInfo,
  IdentityAttributionStatus,
  NetworkMode,
} from "../../shared/types.js";
import type { OwnerWalletState } from "../lib/ownerWallet.js";

interface SetupSafetyPanelProps {
  mode: NetworkMode;
  backendDisconnected: boolean;
  identity: IdentityAttributionStatus;
  session: ActiveSessionInfo;
  ownerWallet: OwnerWalletState;
}

export interface LiveChecklistItem {
  id: string;
  label: string;
  ready: boolean;
  detail: string;
}

export function buildLiveReadinessChecklist({
  mode,
  identity,
  session,
}: {
  mode: NetworkMode;
  identity: IdentityAttributionStatus;
  session: ActiveSessionInfo;
}): LiveChecklistItem[] {
  return [
    {
      id: "network",
      label: "Active network is Celo Mainnet (42220)",
      ready: mode === "celo-mainnet",
      detail:
        mode === "celo-mainnet"
          ? "Celo Mainnet (42220) selected."
          : mode === "bsc-testnet"
            ? "Currently on BSC Testnet (97) rehearsal mode."
            : "Currently in Demo Sandbox (simulated only).",
    },
    {
      id: "mainnet_flag",
      label: "ENABLE_MAINNET_EXECUTION=true on server",
      ready: identity.altana.mainnetExecutionEnabled,
      detail: identity.altana.mainnetExecutionEnabled
        ? "Server mainnet execution flag enabled."
        : "Locked: set ENABLE_MAINNET_EXECUTION=true in server .env to allow broadcasts.",
    },
    {
      id: "altana_wallet",
      label: "Altana agent wallet configured",
      ready: identity.altana.configured,
      detail: identity.altana.configured
        ? `Wallet ${identity.altana.walletAddress ?? "configured"} ready.`
        : "Missing ALTANA_ADMIN_PRIVATE_KEY in server .env.",
    },
    {
      id: "textile_live_key",
      label: "Live Textile FX API key configured",
      ready: identity.textile.hasLiveKey,
      detail: identity.textile.hasLiveKey
        ? "TEXTILE_API_KEY present on server for firm quotes."
        : "Missing TEXTILE_API_KEY in server .env (indicative preview only).",
    },
    {
      id: "altana_session",
      label: "Altana onchain session granted",
      ready: session.status === "enforced_onchain",
      detail:
        session.status === "enforced_onchain"
          ? "Scoped session permissions are enforced onchain."
          : `Current session status: ${session.status}. Grant a session in Agent Permissions.`,
    },
    {
      id: "erc8004",
      label: "ERC-8004 agent identity registered",
      ready: identity.erc8004.status === "registered",
      detail:
        identity.erc8004.status === "registered"
          ? `Registered as Agent #${identity.erc8004.agentId ?? "verified"}.`
          : "Not registered on Celo Mainnet (42220).",
    },
    {
      id: "attribution",
      label: "Hackathon ERC-8021 attribution code configured",
      ready: identity.attribution.status === "configured",
      detail:
        identity.attribution.status === "configured"
          ? `Configured (${identity.attribution.code}).`
          : identity.attribution.status === "invalid"
            ? identity.attribution.error || "Invalid CELO_ATTRIBUTION_CODE format."
            : "Missing CELO_ATTRIBUTION_CODE in server .env.",
    },
  ];
}

export function SetupSafetyPanel({
  mode,
  backendDisconnected,
  identity,
  session,
  ownerWallet,
}: SetupSafetyPanelProps) {
  const checklist = buildLiveReadinessChecklist({ mode, identity, session });
  const missingCount = checklist.filter((item) => !item.ready).length;

  const networkLabel =
    mode === "celo-mainnet"
      ? "Celo Mainnet (42220) · Live Qualifying Network"
      : mode === "bsc-testnet"
        ? "BSC Testnet (97) · Rehearsal Only"
        : "Demo Sandbox · Simulated Only";

  return (
    <div className="col-stack">
      <section className="card" aria-labelledby="setup-status-heading">
        <div className="card-header">
          <div>
            <h2 id="setup-status-heading" className="card-title">
              Network &amp; environment status
            </h2>
            <p className="card-desc">
              Live server configuration, wallet separation, and safety locks.
            </p>
          </div>
          <span className={`pill ${missingCount === 0 ? "pill-mint" : "pill-amber"}`}>
            {missingCount === 0 ? "All Live Checks Ready" : `${missingCount} Missing for Live`}
          </span>
        </div>

        <div className="kv-list" style={{ marginBottom: 14 }}>
          <div className="kv-row">
            <span className="kv-key">Active network mode</span>
            <span className="kv-val">{networkLabel}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Backend API status</span>
            <span className="kv-val">
              {backendDisconnected ? "Disconnected (/api unreachable)" : "Connected (/api)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Mainnet execution lock</span>
            <span className="kv-val">
              {identity.altana.mainnetExecutionEnabled
                ? "Unlocked (ENABLE_MAINNET_EXECUTION=true)"
                : "Locked (mainnet broadcasts disabled)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Connected owner wallet</span>
            <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
              {ownerWallet.status === "connected" && ownerWallet.address
                ? `${ownerWallet.address} (read-only view)`
                : "Not connected (optional, read-only)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Altana agent wallet</span>
            <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
              {identity.altana.walletAddress ?? "Not configured on server"}
            </span>
          </div>
        </div>

        <div className="notice-banner" style={{ marginBottom: 0 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span style={{ fontSize: "0.82rem" }}>
            Your browser-connected owner wallet is strictly read-only and separate from Nera’s
            server-side Altana agent wallet and scoped session key.
          </span>
        </div>
      </section>

      <section className="card" aria-labelledby="wallet-setup-guide-heading">
        <div className="card-header">
          <div>
            <h2 id="wallet-setup-guide-heading" className="card-title">
              Wallet setup &amp; safety guide
            </h2>
            <p className="card-desc">
              Plain-language steps to keep each business’s wallet and agent permissions under
              owner control.
            </p>
          </div>
          <span className="pill pill-muted">Owner Guide</span>
        </div>

        <ol
          style={{
            margin: "0 0 14px",
            paddingLeft: 20,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            fontSize: "0.85rem",
            color: "var(--text-secondary)",
            lineHeight: 1.5,
          }}
        >
          <li>
            <strong style={{ color: "var(--text-primary)" }}>
              Create or connect your business’s own owner-controlled Altana wallet:
            </strong>{" "}
            Each business uses its own separate wallet and session. Nera never stores seed phrases
            or asks you to paste private keys.
          </li>
          <li>
            <strong style={{ color: "var(--text-primary)" }}>
              Check the network and wallet address:
            </strong>{" "}
            Confirm whether you are in Demo Sandbox (simulated), BSC Testnet (97 · rehearsal only),
            or Celo Mainnet (42220 · live), and verify the connected wallet address matches your
            business account.
          </li>
          <li>
            <strong style={{ color: "var(--text-primary)" }}>
              Review Nera’s proposed payout actions, allowed contracts, spending limits, and session
              expiry:
            </strong>{" "}
            Sessions are scoped strictly to USD₮ approval, allowlisted Textile FX settlement
            contracts, and destination stablecoin transfers within your daily caps and time window.
          </li>
          <li>
            <strong style={{ color: "var(--text-primary)" }}>
              Give explicit approval before any onchain session grant:
            </strong>{" "}
            Nera prepares the scoped session first, and nothing is granted onchain or broadcast
            until you explicitly review and approve.
          </li>
          <li>
            <strong style={{ color: "var(--text-primary)" }}>
              Check, expire, or revoke the session anytime:
            </strong>{" "}
            Open <strong>Agent Permissions</strong> to inspect your active session status, let a
            time-bounded session expire automatically, or revoke it immediately onchain.
          </li>
        </ol>

        <div className="notice-banner" style={{ marginBottom: 0 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span style={{ fontSize: "0.81rem" }}>
            <strong>Current passkey limitation:</strong> Nera’s passkey connection to a wallet
            created on Altana’s hosted origin is currently failing because WebAuthn passkeys are
            locked to the origin/RP ID where they were created. Wait for a verified Nera-origin
            passkey flow or use server-configured credentials before attempting live grants.
          </span>
        </div>
      </section>

      <section className="card" aria-labelledby="setup-checklist-heading">
        <div className="card-header">
          <div>
            <h2 id="setup-checklist-heading" className="card-title">
              Before live execution checklist
            </h2>
            <p className="card-desc">
              Every requirement below must be satisfied before broadcasting a qualifying Celo
              Mainnet payout.
            </p>
          </div>
          <span className="pill pill-muted mono">
            {checklist.length - missingCount}/{checklist.length} ready
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {checklist.map((item) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
                padding: "10px 12px",
                borderRadius: 10,
                background: "var(--bg-subtle)",
              }}
            >
              {item.ready ? (
                <CheckCircle2
                  size={16}
                  style={{ color: "var(--accent-evergreen)", flexShrink: 0, marginTop: 2 }}
                  aria-hidden="true"
                />
              ) : (
                <XCircle
                  size={16}
                  style={{ color: "var(--text-muted)", flexShrink: 0, marginTop: 2 }}
                  aria-hidden="true"
                />
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{item.label}</div>
                <div style={{ fontSize: "0.79rem", color: "var(--text-secondary)" }}>
                  {item.detail}
                </div>
              </div>
              <span className={`pill ${item.ready ? "pill-mint" : "pill-muted"}`}>
                {item.ready ? "Ready" : "Missing"}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="card" aria-labelledby="setup-env-heading">
        <div className="card-header">
          <div>
            <h2 id="setup-env-heading" className="card-title">
              Server-side environment boundaries
            </h2>
            <p className="card-desc">
              All credentials remain in server-side <span className="mono">.env</span> variables and
              are never exposed to the browser bundle.
            </p>
          </div>
          <span className="pill pill-mint">
            <ShieldCheck size={13} aria-hidden="true" />
            Non-Custodial &amp; Deterministic
          </span>
        </div>
        <div className="kv-list">
          <div className="kv-row">
            <span className="kv-key mono">NERA_NETWORK_MODE</span>
            <span className="kv-val mono">demo | bsc-testnet | celo-mainnet</span>
          </div>
          <div className="kv-row">
            <span className="kv-key mono">ENABLE_MAINNET_EXECUTION</span>
            <span className="kv-val mono">Must be "true" to broadcast Celo mainnet txs</span>
          </div>
          <div className="kv-row">
            <span className="kv-key mono">TEXTILE_TEST_API_KEY / TEXTILE_API_KEY</span>
            <span className="kv-val">Server-side Textile FX v2 bearer keys</span>
          </div>
          <div className="kv-row">
            <span className="kv-key mono">ALTANA_ADMIN_PRIVATE_KEY / ALTANA_SESSION_PRIVATE_KEY</span>
            <span className="kv-val">Owner admin key &amp; scoped session key kept exclusively on server</span>
          </div>
          <div className="kv-row">
            <span className="kv-key mono">CELO_ATTRIBUTION_CODE / GITHUB_REPO_SLUG</span>
            <span className="kv-val">Assigned Celo ERC-8021 code verified against repo slug</span>
          </div>
        </div>
      </section>
    </div>
  );
}
