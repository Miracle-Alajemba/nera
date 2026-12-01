import { CheckCircle2, KeyRound, ShieldCheck, Unplug } from "lucide-react";
import { CELO_MAINNET_CHAIN_ID, EXPECTED_OWNER_PASSKEY_WALLET } from "../../shared/corridors.js";
import type { PreparedPayoutSession } from "../../shared/types.js";
import type { AltanaPasskeyState } from "../lib/altanaPasskey.js";

interface AltanaPasskeyCardProps {
  passkey: AltanaPasskeyState;
  prepared: PreparedPayoutSession | null;
  preparing: boolean;
  prepareError: string | null;
  onConnectPasskey: () => void;
  onDisconnectPasskey: () => void;
  onPrepareSession: () => void;
}

export function AltanaPasskeyCard({
  passkey,
  prepared,
  preparing,
  prepareError,
  onConnectPasskey,
  onDisconnectPasskey,
  onPrepareSession,
}: AltanaPasskeyCardProps) {
  const isConnected = passkey.status === "connected" && passkey.verifiedOwner;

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
          <span className="kv-key">Expected Celo passkey owner</span>
          <span className="kv-val mono" style={{ fontSize: "0.75rem" }}>
            {EXPECTED_OWNER_PASSKEY_WALLET}
          </span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Connected passkey status</span>
          <span className="kv-val">
            {isConnected && passkey.address
              ? `Verified ${passkey.address} on Celo Mainnet (${passkey.chainId ?? CELO_MAINNET_CHAIN_ID})`
              : passkey.status === "connecting"
                ? "Waiting for WebAuthn passkey prompt..."
                : "Not connected"}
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
          <button
            type="button"
            className="btn btn-primary"
            disabled={passkey.status === "connecting"}
            onClick={onConnectPasskey}
          >
            <KeyRound size={15} aria-hidden="true" />
            <span>
              {passkey.status === "connecting"
                ? "Verifying Passkey..."
                : "Connect Altana Passkey Wallet"}
            </span>
          </button>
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

          <p style={{ margin: "10px 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            {prepared.note}
          </p>
        </div>
      )}
    </section>
  );
}
