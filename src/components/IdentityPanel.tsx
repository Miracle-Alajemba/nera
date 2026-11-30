import { AlertTriangle, ExternalLink, Fingerprint, Globe2, Tag } from "lucide-react";
import type { IdentityAttributionStatus, NetworkMode } from "../../shared/types.js";

interface IdentityPanelProps {
  mode: NetworkMode;
  identity: IdentityAttributionStatus;
  registering: boolean;
  registerError: string | null;
  onRegisterIdentity: () => void;
}

export function IdentityPanel({
  mode,
  identity,
  registering,
  registerError,
  onRegisterIdentity,
}: IdentityPanelProps) {
  const ercRegistered = identity.erc8004.status === "registered";
  const attrStatus = identity.attribution.status;
  const attrVerifiedOnTx = Boolean(identity.attribution.verifiedOnTx);

  const networkBadge =
    mode === "celo-mainnet"
      ? { label: "Celo Mainnet (42220) · Qualifying", cls: "pill-mint" }
      : mode === "bsc-testnet"
        ? { label: "BSC Testnet (97) · Rehearsal Only", cls: "pill-amber" }
        : { label: "Demo Sandbox · Simulated Only", cls: "pill-muted" };

  const attributionLabel =
    attrStatus === "configured"
      ? attrVerifiedOnTx
        ? `Verified on transaction (${identity.attribution.combinedCodes?.join(", ")})`
        : `Configured (${identity.attribution.combinedCodes?.join(", ")})`
      : attrStatus === "invalid"
        ? "Invalid Code"
        : "Not Configured";

  const attributionClass =
    attrStatus === "configured"
      ? "pill-mint"
      : attrStatus === "invalid"
        ? "pill-rose"
        : "pill-amber";

  return (
    <section className="card" aria-labelledby="identity-heading">
      <div className="card-header">
        <div>
          <h2 id="identity-heading" className="card-title">
            Hackathon identity &amp; attribution readiness
          </h2>
          <p className="card-desc">
            ERC-8004 agent identity, Celo ERC-8021 transaction tagging, and active network status.
          </p>
        </div>
      </div>

      {mode === "bsc-testnet" && (
        <div className="notice-banner" style={{ marginBottom: 12 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
          <span>
            <strong>Rehearsal network only:</strong> BNB Smart Chain Testnet (97) activity verifies
            integration mechanics and does <strong>not</strong> count toward the hackathon’s Celo
            Mainnet (42220) requirement.
          </span>
        </div>
      )}

      <div className="kv-list">
        <div className="kv-row">
          <span className="kv-key" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Globe2 size={14} aria-hidden="true" />
            <span>Active Transaction Network</span>
          </span>
          <span className={`pill ${networkBadge.cls}`}>{networkBadge.label}</span>
        </div>

        <div className="kv-row">
          <span className="kv-key" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Tag size={14} aria-hidden="true" />
            <span>Hackathon Attribution (ERC-8021)</span>
          </span>
          <span className={`pill ${attributionClass}`} title={identity.attribution.error}>
            {attributionLabel}
          </span>
        </div>

        {identity.attribution.verifiedTxHash && (
          <div className="kv-row">
            <span className="kv-key">Verified Celo Tx</span>
            <a
              className="activity-link mono"
              style={{ fontSize: "0.75rem" }}
              href={`https://celoscan.io/tx/${identity.attribution.verifiedTxHash}`}
              target="_blank"
              rel="noreferrer"
            >
              <span>
                {identity.attribution.verifiedTxHash.slice(0, 10)}...
                {identity.attribution.verifiedTxHash.slice(-6)}
              </span>
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          </div>
        )}

        {identity.attribution.repoSlug && (
          <div className="kv-row">
            <span className="kv-key">Repo derivation check</span>
            <span
              className={`pill ${
                identity.attribution.repoMatchesCode ? "pill-mint" : "pill-rose"
              }`}
            >
              {identity.attribution.repoMatchesCode
                ? `Matches ${identity.attribution.repoSlug}`
                : "Mismatch with GITHUB_REPO_SLUG"}
            </span>
          </div>
        )}

        <div className="kv-row">
          <span className="kv-key" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Fingerprint size={14} aria-hidden="true" />
            <span>ERC-8004 Agent Identity</span>
          </span>
          <span className={`pill ${ercRegistered ? "pill-mint" : "pill-amber"}`}>
            {ercRegistered
              ? identity.erc8004.agentId
                ? `Registered (#${identity.erc8004.agentId})`
                : "Registered"
              : "Not Registered"}
          </span>
        </div>

        <div className="kv-row">
          <span className="kv-key">Registry ({identity.erc8004.chainId})</span>
          <span className="kv-val mono" style={{ fontSize: "0.74rem" }}>
            {identity.erc8004.registryAddress}
          </span>
        </div>

        {ercRegistered && identity.erc8004.agentPageUrl && (
          <div className="kv-row">
            <span className="kv-key">Verified Registry Profile</span>
            <a
              className="activity-link"
              href={identity.erc8004.agentPageUrl}
              target="_blank"
              rel="noreferrer"
            >
              <span>View Agent #{identity.erc8004.agentId}</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        )}

        <div className="kv-row">
          <span className="kv-key">Textile FX Credentials</span>
          <span
            className={`pill ${
              mode === "bsc-testnet"
                ? identity.textile.hasTestKey
                  ? "pill-mint"
                  : "pill-amber"
                : identity.textile.hasLiveKey
                  ? "pill-mint"
                  : "pill-muted"
            }`}
          >
            {mode === "bsc-testnet"
              ? identity.textile.hasTestKey
                ? "Test Key Configured"
                : "Test Key Missing"
              : identity.textile.hasLiveKey
                ? "Live Key Configured"
                : "Public Preview Only"}
          </span>
        </div>

        <div className="kv-row">
          <span className="kv-key">Altana Wallet Balance</span>
          <span className="kv-val mono" style={{ fontSize: "0.78rem" }}>
            {identity.altana.configured
              ? `${identity.altana.usdtBalanceDisplay ?? "0"} USD₮ · ${identity.altana.nativeBalanceDisplay ?? "0"} native`
              : "Wallet not configured"}
          </span>
        </div>
      </div>

      <div
        style={{
          marginTop: 12,
          padding: "10px 12px",
          borderRadius: 10,
          background: "var(--bg-subtle)",
          color: "var(--text-secondary)",
          fontSize: "0.78rem",
          lineHeight: 1.48,
        }}
      >
        <div>
          <strong>Before your first qualifying transaction:</strong> The hackathon-issued
          attribution code must be configured and appended to Celo Mainnet calldata before sending; it
          cannot be added afterward.
        </div>
        <div style={{ marginTop: 4 }}>
          <strong>Self Agent ID:</strong> Optional for this Stablecoin Corridors + Altana track and
          not a readiness blocker.
        </div>
      </div>

      {registerError && <div className="error-box">{registerError}</div>}

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={
            mode === "demo" ||
            !identity.altana.configured ||
            ercRegistered ||
            registering
          }
          onClick={onRegisterIdentity}
        >
          {registering
            ? "Registering ERC-8004..."
            : ercRegistered
              ? "ERC-8004 Registered"
              : "Register Agent on ERC-8004"}
        </button>
      </div>
    </section>
  );
}
