import { useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Lock, ShieldCheck, Unplug } from "lucide-react";
import { CELO_MAINNET_CHAIN_ID } from "../../shared/corridors.js";
import type { NetworkMode, PreparedPayoutSession } from "../../shared/types.js";
import type { AltanaPasskeyState } from "../lib/altanaPasskey.js";

interface AltanaPasskeyCardProps {
  mode?: NetworkMode;
  mainnetExecutionEnabled?: boolean;
  passkey: AltanaPasskeyState;
  prepared: PreparedPayoutSession | null;
  preparing: boolean;
  prepareError: string | null;
  grantingPasskey?: boolean;
  onConnectPasskey: () => void;
  onCreatePasskey?: () => void;
  onDisconnectPasskey: () => void;
  onPrepareSession: () => void;
  onGrantPasskeySession?: () => void;
}

export function AltanaPasskeyCard({
  mode = "demo",
  mainnetExecutionEnabled = false,
  passkey,
  prepared,
  preparing,
  prepareError,
  grantingPasskey = false,
  onConnectPasskey,
  onCreatePasskey,
  onDisconnectPasskey,
  onPrepareSession,
  onGrantPasskeySession,
}: AltanaPasskeyCardProps) {
  const [ownerReviewedGrant, setOwnerReviewedGrant] = useState(false);
  const isConnected = passkey.status === "connected" && passkey.verifiedOwner;
  const canGrant =
    Boolean(onGrantPasskeySession) &&
    mode === "celo-mainnet" &&
    mainnetExecutionEnabled &&
    isConnected &&
    Boolean(prepared?.sessionKeyConfigured) &&
    ownerReviewedGrant &&
    !grantingPasskey;

  return (
    <section className="card" aria-labelledby="altana-passkey-heading">
      <div className="card-header">
        <div>
          <h2 id="altana-passkey-heading" className="card-title">
            Altana passkey owner &amp; payout session prep
          </h2>
          <p className="card-desc">
            Connect your Celo Mainnet passkey wallet as owner/admin and prepare a Nera-scoped
            payout session without granting or broadcasting anything onchain.
          </p>
        </div>
        <span className={`pill ${isConnected ? "pill-mint" : "pill-muted"}`}>
          {isConnected ? "Owner Verified (42220)" : "Passkey Disconnected"}
        </span>
      </div>

      <div className="kv-list" style={{ marginBottom: 14 }}>
        <div className="kv-row">
          <span className="kv-key">Business passkey wallet</span>
          <span className="kv-val mono" style={{ fontSize: "0.75rem" }}>
            {isConnected && passkey.address
              ? passkey.address
              : "Not connected (each business uses its own Celo passkey wallet)"}
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Connected passkey status</span>
          <span className="kv-val">
            {isConnected && passkey.address
              ? `Verified ${passkey.address} on Celo Mainnet (${passkey.chainId ?? CELO_MAINNET_CHAIN_ID})`
              : passkey.status === "connecting"
                ? "Waiting for WebAuthn passkey prompt..."
                : "Disconnected"}
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Session policy rule</span>
          <span className="kv-val">
            Generic 1-hour wallet-only sessions are not used; Nera prepares a corridor-scoped
            session.
          </span>
        </div>
      </div>

      <div className="notice-banner" style={{ marginBottom: 14 }}>
        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        <span style={{ fontSize: "0.8rem" }}>
          <strong>Origin / RP-ID notice:</strong> Passkeys are bound to the domain that created
          them. Create a new passkey wallet directly on this domain, or connect one previously
          created here.
        </span>
      </div>

      {passkey.error && (
        <div className="error-box" role="alert" style={{ marginBottom: 12 }}>
          {passkey.error}
        </div>
      )}

      {prepareError && (
        <div className="error-box" role="alert" style={{ marginBottom: 12 }}>
          {prepareError}
        </div>
      )}

      <div className="btn-row" style={{ marginBottom: prepared ? 14 : 0 }}>
        {isConnected ? (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={preparing}
              onClick={onPrepareSession}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{preparing ? "Preparing Session..." : "Prepare Nera Payout Session"}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onDisconnectPasskey}
            >
              <Unplug size={15} aria-hidden="true" />
              <span>Disconnect Passkey</span>
            </button>
          </>
        ) : (
          <>
            {onCreatePasskey && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={passkey.status === "connecting"}
                onClick={onCreatePasskey}
              >
                <KeyRound size={15} aria-hidden="true" />
                <span>
                  {passkey.status === "connecting"
                    ? "Waiting for Passkey..."
                    : "Create Passkey Wallet"}
                </span>
              </button>
            )}
            <button
              type="button"
              className={`btn ${onCreatePasskey ? "btn-secondary" : "btn-primary"}`}
              disabled={passkey.status === "connecting"}
              onClick={onConnectPasskey}
            >
              <KeyRound size={15} aria-hidden="true" />
              <span>
                {passkey.status === "connecting"
                  ? "Waiting for Passkey..."
                  : onCreatePasskey
                    ? "Connect Existing Passkey"
                    : "Connect Passkey Wallet"}
              </span>
            </button>
          </>
        )}
      </div>

      {prepared && (
        <div
          style={{
            padding: 14,
            borderRadius: 12,
            background: "var(--bg-subtle)",
            border: "1px solid var(--border-card)",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
              marginBottom: 10,
            }}
          >
            <strong style={{ fontSize: "0.86rem", display: "inline-flex", alignItems: "center", gap: 6 }}>
              <CheckCircle2 size={15} color="var(--accent-evergreen)" aria-hidden="true" />
              Prepared Nera Celo Mainnet Session
            </strong>
            <span className="pill pill-amber">Prepared · Not Granted Onchain</span>
          </div>

          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">Target network</span>
              <span className="kv-val">
                {prepared.chainName} ({prepared.chainId})
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Allowlisted settlement</span>
              <span className="kv-val mono" style={{ fontSize: "0.74rem" }}>
                {prepared.allowedContracts.join(", ")}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Scoped calls ({prepared.calls.length})</span>
              <span className="kv-val mono" style={{ fontSize: "0.73rem" }}>
                {prepared.calls.map((c) => c.signature ?? c.to).join(" · ")}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Daily spend caps</span>
              <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
                {prepared.spendCapUsdt} USD₮ / {prepared.spendCapLocal} {prepared.buySymbol}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Expiry</span>
              <span className="kv-val mono" style={{ fontSize: "0.75rem" }}>
                {prepared.expiryHours}h ({new Date(prepared.expiryUnix * 1000).toLocaleString()})
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Server session key</span>
              <span className="kv-val mono" style={{ fontSize: "0.73rem" }}>
                {prepared.sessionKeyConfigured && prepared.sessionPublicKey
                  ? `Public key ${prepared.sessionPublicKey.slice(0, 14)}… (private key stays on server)`
                  : "ALTANA_SESSION_PRIVATE_KEY not configured on server"}
              </span>
            </div>
          </div>

          <p style={{ margin: "10px 0 12px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {prepared.note}
          </p>

          <div
            style={{
              padding: 12,
              borderRadius: 10,
              background: "var(--bg-card)",
              border: "1px solid var(--border-card)",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={ownerReviewedGrant}
                onChange={(e) => setOwnerReviewedGrant(e.target.checked)}
              />
              <span>
                I have verified the Celo Mainnet passkey wallet ({prepared.ownerWalletAddress}),
                allowlisted settlement contract, spend caps, and expiry above.
              </span>
            </label>

            <div className="btn-row" style={{ alignItems: "center" }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canGrant}
                onClick={onGrantPasskeySession}
              >
                <Lock size={14} aria-hidden="true" />
                <span>
                  {grantingPasskey
                    ? "Signing Passkey Grant..."
                    : "Authorize & Grant Celo Mainnet Session"}
                </span>
              </button>
              <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {mode === "demo"
                  ? "Disabled in Demo Sandbox."
                  : !mainnetExecutionEnabled
                    ? "Disabled until ENABLE_MAINNET_EXECUTION=true on server."
                    : !prepared.sessionKeyConfigured
                      ? "Requires ALTANA_SESSION_PRIVATE_KEY on server."
                      : "Signs via WebAuthn passkey only when you click."}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
