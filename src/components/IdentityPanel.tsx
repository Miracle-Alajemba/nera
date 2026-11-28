import { ExternalLink, Fingerprint, Tag } from "lucide-react";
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

  return (
    <section className="card" aria-labelledby="identity-heading">
      <div className="card-header">
        <div>
          <h2 id="identity-heading" className="card-title">
            Identity & attribution status
          </h2>
          <p className="card-desc">
            ERC-8004 agent registration and Celo ERC-8021 transaction tagging.
          </p>
        </div>
      </div>

      <div className="kv-list">
        <div className="kv-row">
          <span className="kv-key" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Fingerprint size={14} />
            <span>ERC-8004 Agent ID</span>
          </span>
          <span className={`pill ${ercRegistered ? "pill-mint" : "pill-amber"}`}>
            {ercRegistered
              ? identity.erc8004.agentId
                ? `Registered (#${identity.erc8004.agentId})`
                : "Registered Onchain"
              : "Not Registered"}
          </span>
        </div>

        <div className="kv-row">
          <span className="kv-key">Registry ({identity.erc8004.chainId})</span>
          <span className="kv-val mono" style={{ fontSize: "0.74rem" }}>
            {identity.erc8004.registryAddress}
          </span>
        </div>

        {identity.erc8004.agentPageUrl && (
          <div className="kv-row">
            <span className="kv-key">8004scan Profile</span>
            <a
              className="activity-link"
              href={identity.erc8004.agentPageUrl}
              target="_blank"
              rel="noreferrer"
            >
              <span>View Agent #{identity.erc8004.agentId}</span>
              <ExternalLink size={13} />
            </a>
          </div>
        )}

        <div className="kv-row">
          <span className="kv-key" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Tag size={14} />
            <span>ERC-8021 Attribution</span>
          </span>
          <span
            className={`pill ${
              attrStatus === "configured"
                ? "pill-mint"
                : attrStatus === "invalid"
                  ? "pill-rose"
                  : "pill-amber"
            }`}
            title={identity.attribution.error}
          >
            {attrStatus === "configured"
              ? identity.attribution.combinedCodes?.join(", ")
              : attrStatus === "invalid"
                ? "Invalid Code"
                : "Not Configured"}
          </span>
        </div>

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
