import { AlertTriangle, Unplug, Wallet } from "lucide-react";
import type { NetworkMode } from "../../shared/types.js";
import {
  getChainLabel,
  getExpectedChainForMode,
  isChainSupportedForMode,
  type OwnerWalletState,
} from "../lib/ownerWallet.js";

interface OwnerWalletCardProps {
  mode: NetworkMode;
  wallet: OwnerWalletState;
  altanaWalletAddress?: `0x${string}`;
  authenticatedOwnerAddress?: string | null;
  authBusy?: boolean;
  authError?: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  onSignIn?: () => void;
  onSignOut?: () => void;
}

export function OwnerWalletCard({
  mode,
  wallet,
  altanaWalletAddress,
  authenticatedOwnerAddress,
  authBusy = false,
  authError,
  onConnect,
  onDisconnect,
  onSignIn,
  onSignOut,
}: OwnerWalletCardProps) {
  const isConnected = wallet.status === "connected" && Boolean(wallet.address);
  const isConnecting = wallet.status === "connecting";
  const expected = getExpectedChainForMode(mode);
  const chainMatches = isChainSupportedForMode(wallet.chainId, mode);
  const isSignedIn =
    Boolean(authenticatedOwnerAddress) &&
    Boolean(wallet.address) &&
    authenticatedOwnerAddress?.toLowerCase() === wallet.address?.toLowerCase();

  return (
    <section className="card" aria-labelledby="owner-wallet-heading">
      <div className="card-header">
        <div>
          <h2 id="owner-wallet-heading" className="card-title">
            Owner wallet (read-only)
          </h2>
          <p className="card-desc">
            Optional browser wallet view. Separate from Nera’s Altana agent wallet.
          </p>
        </div>
        <span
          className={`pill ${
            isConnected ? (chainMatches || mode === "demo" ? "pill-mint" : "pill-amber") : "pill-muted"
          }`}
        >
          {isConnected ? "Connected" : isConnecting ? "Connecting..." : "Disconnected"}
        </span>
      </div>

      {isConnected && wallet.address ? (
        <div className="kv-list" style={{ marginBottom: 12 }}>
          <div className="kv-row">
            <span className="kv-key">Owner public address</span>
            <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
              {wallet.address}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Detected wallet chain</span>
            <span className="kv-val">
              {getChainLabel(wallet.chainId)}
              {wallet.chainId ? ` (${wallet.chainId})` : ""}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Altana agent wallet</span>
            <span className="kv-val mono" style={{ fontSize: "0.75rem" }}>
              {altanaWalletAddress
                ? `${altanaWalletAddress.slice(0, 8)}...${altanaWalletAddress.slice(-6)} (separate)`
                : "Not configured (separate)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">API owner session</span>
            <span className="kv-val">
              {isSignedIn
                ? "Verified (HTTP-only cookie + CSRF)"
                : authenticatedOwnerAddress
                  ? `Signed in as ${authenticatedOwnerAddress.slice(0, 8)}...`
                  : "Not signed in (Demo Sandbox only)"}
            </span>
          </div>
        </div>
      ) : (
        <p style={{ margin: "0 0 12px", fontSize: "0.83rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
          No owner wallet connected. Demo Sandbox and the payout parser work without connecting a
          wallet.
        </p>
      )}

      {isConnected && !chainMatches && (
        <div className="notice-banner" style={{ marginBottom: 12 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
          <span>
            Your wallet is on <strong>{getChainLabel(wallet.chainId)}</strong>
            {wallet.chainId ? ` (${wallet.chainId})` : ""}. Expected network for this desk mode is{" "}
            <strong>
              {expected.chainName} ({expected.chainId})
            </strong>
            . Nera will not switch networks automatically.
          </span>
        </div>
      )}

      <div
        style={{
          padding: "9px 11px",
          borderRadius: 10,
          background: "var(--bg-subtle)",
          color: "var(--text-secondary)",
          fontSize: "0.78rem",
          lineHeight: 1.45,
          marginBottom: 12,
        }}
      >
        Connecting your browser wallet is read-only: it never signs transactions, grants an Altana
        session, or authorizes live payouts.
      </div>

      {wallet.error && <div className="error-box" style={{ marginBottom: 12 }}>{wallet.error}</div>}
      {authError && <div className="error-box" style={{ marginBottom: 12 }}>{authError}</div>}

      <div className="btn-row">
        {!isConnected ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isConnecting}
            onClick={onConnect}
          >
            <Wallet size={15} aria-hidden="true" />
            <span>{isConnecting ? "Connecting..." : "Connect Wallet"}</span>
          </button>
        ) : (
          <>
            {onSignIn && !isSignedIn && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={authBusy}
                onClick={onSignIn}
              >
                <span>{authBusy ? "Signing in..." : "Sign in as Owner"}</span>
              </button>
            )}
            {onSignOut && authenticatedOwnerAddress && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={authBusy}
                onClick={onSignOut}
              >
                <span>Sign out</span>
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onDisconnect}>
              <Unplug size={15} aria-hidden="true" />
              <span>Disconnect</span>
            </button>
          </>
        )}
      </div>
    </section>
  );
}
