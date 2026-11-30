import { ExternalLink, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import type {
  ActiveSessionInfo,
  CorridorConfig,
  NetworkMode,
  SessionPermissionsConfig,
} from "../../shared/types.js";

interface PermissionsPanelProps {
  mode: NetworkMode;
  corridor: CorridorConfig;
  permissions: SessionPermissionsConfig;
  onChangePermissions: (next: SessionPermissionsConfig) => void;
  session: ActiveSessionInfo;
  granting: boolean;
  revoking: boolean;
  actionError: string | null;
  onGrantSession: () => void;
  onRevokeSession: () => void;
}

function shortAddr(addr: string): string {
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
}

export function PermissionsPanel({
  mode,
  corridor,
  permissions,
  onChangePermissions,
  session,
  granting,
  revoking,
  actionError,
  onGrantSession,
  onRevokeSession,
}: PermissionsPanelProps) {
  const isEnforced = session.status === "enforced_onchain";
  const isRevoked = session.status === "revoked";
  const canTransact = mode !== "demo" && Boolean(session.walletAddress);

  return (
    <section className="card" aria-labelledby="permissions-heading">
      <div className="card-header">
        <div>
          <h2 id="permissions-heading" className="card-title">
            Agent permissions
          </h2>
          <p className="card-desc">
            Owner-set caps and contract scope for Altana session keys.
          </p>
        </div>
        {isEnforced ? (
          <span className="pill pill-mint">
            <ShieldCheck size={13} />
            Enforced Onchain
          </span>
        ) : isRevoked ? (
          <span className="pill pill-rose">
            <ShieldOff size={13} />
            Revoked Onchain
          </span>
        ) : (
          <span className="pill pill-amber">
            <ShieldAlert size={13} />
            UI Draft Only
          </span>
        )}
      </div>

      <div className="perm-summary-grid" aria-label="Permission summary">
        <div className="perm-stat">
          <span className="perm-stat-label">USD₮ Cap / Day</span>
          <span className="perm-stat-value">{permissions.spendCapUsdt || "0"} USD₮</span>
        </div>
        <div className="perm-stat">
          <span className="perm-stat-label">{corridor.buyToken.symbol} Cap / Day</span>
          <span className="perm-stat-value">{permissions.spendCapLocal || "0"}</span>
        </div>
        <div className="perm-stat">
          <span className="perm-stat-label">Session Expiry</span>
          <span className="perm-stat-value">{permissions.expiryHours}h</span>
        </div>
      </div>

      <div
        style={{
          padding: "10px 12px",
          borderRadius: 10,
          background: isEnforced ? "var(--bg-mint-soft)" : "var(--bg-subtle)",
          color: isEnforced ? "var(--accent-evergreen)" : "var(--text-secondary)",
          fontSize: "0.8rem",
          marginBottom: 14,
          lineHeight: 1.45,
        }}
      >
        {isEnforced
          ? "Enforced onchain: spend caps, allowlisted contracts, and expiry are registered in the Altana Keystore."
          : "UI setting only: these limits are not enforced onchain until you grant an Altana session on Testnet or Celo Mainnet."}
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="spend-cap-usdt">Daily USD₮ spend cap</label>
          <input
            id="spend-cap-usdt"
            className="input"
            type="number"
            min="1"
            step="1"
            value={permissions.spendCapUsdt}
            onChange={(e) =>
              onChangePermissions({ ...permissions, spendCapUsdt: e.target.value })
            }
          />
        </div>

        <div className="field">
          <label htmlFor="spend-cap-local">Daily {corridor.buyToken.symbol} cap</label>
          <input
            id="spend-cap-local"
            className="input"
            type="number"
            min="1"
            step="100"
            value={permissions.spendCapLocal}
            onChange={(e) =>
              onChangePermissions({ ...permissions, spendCapLocal: e.target.value })
            }
          />
        </div>

        <div className="field field-full">
          <label htmlFor="session-expiry">Session expiry window</label>
          <select
            id="session-expiry"
            className="select"
            value={permissions.expiryHours}
            onChange={(e) =>
              onChangePermissions({ ...permissions, expiryHours: Number(e.target.value) })
            }
          >
            <option value={1}>1 hour (single-payout window)</option>
            <option value={24}>24 hours (daily payroll desk)</option>
            <option value={168}>7 days (weekly contractor cap)</option>
          </select>
        </div>
      </div>

      <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
        <div className="form-section-label" style={{ marginBottom: 2 }}>
          Permitted actions
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={permissions.allowTokenApproval}
            onChange={(e) =>
              onChangePermissions({ ...permissions, allowTokenApproval: e.target.checked })
            }
          />
          <span>
            Approve <span className="mono">{corridor.sellToken.symbol}</span> to Textile spender
          </span>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={permissions.allowSwapExecution}
            onChange={(e) =>
              onChangePermissions({ ...permissions, allowSwapExecution: e.target.checked })
            }
          />
          <span>Call Textile FX LimitOrderReactor / VaultOrderExecutor</span>
        </label>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={permissions.allowFreelancerTransfer}
            onChange={(e) =>
              onChangePermissions({ ...permissions, allowFreelancerTransfer: e.target.checked })
            }
          />
          <span>
            Transfer converted <span className="mono">{corridor.buyToken.symbol}</span> to recipient
          </span>
        </label>
      </div>

      <details className="contract-details-toggle">
        <summary>
          Allowlisted contracts ({permissions.allowedContracts.length + 2} addresses on {corridor.chainName})
        </summary>
        <div className="kv-list" style={{ marginTop: 10 }}>
          <div className="kv-row">
            <span className="kv-key">Sell token ({corridor.sellToken.symbol})</span>
            <span className="kv-val mono" style={{ fontSize: "0.74rem" }} title={corridor.sellToken.address}>
              {shortAddr(corridor.sellToken.address)}
            </span>
          </div>
          {permissions.allowedContracts.map((addr, idx) => (
            <div key={addr} className="kv-row">
              <span className="kv-key">Settlement #{idx + 1}</span>
              <span className="kv-val mono" style={{ fontSize: "0.74rem" }} title={addr}>
                {shortAddr(addr)}
              </span>
            </div>
          ))}
          <div className="kv-row">
            <span className="kv-key">Buy token ({corridor.buyToken.symbol})</span>
            <span className="kv-val mono" style={{ fontSize: "0.74rem" }} title={corridor.buyToken.address}>
              {shortAddr(corridor.buyToken.address)}
            </span>
          </div>
        </div>
      </details>

      {session.keystoreExplorerUrl && (
        <div style={{ marginTop: 10, fontSize: "0.8rem" }}>
          <a
            className="activity-link"
            href={session.keystoreExplorerUrl}
            target="_blank"
            rel="noreferrer"
          >
            <span>Inspect wallet in Altana Keystore Explorer</span>
            <ExternalLink size={13} />
          </a>
        </div>
      )}

      {actionError && <div className="error-box">{actionError}</div>}

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canTransact || granting}
          onClick={onGrantSession}
          title={
            !canTransact
              ? "Requires Testnet or Celo Mainnet mode with ALTANA_ADMIN_PRIVATE_KEY configured"
              : "Register scoped session onchain in Altana Keystore"
          }
        >
          {granting ? "Granting Session..." : "Grant Onchain Session"}
        </button>

        <button
          type="button"
          className="btn btn-danger"
          disabled={!canTransact || !isEnforced || revoking}
          onClick={onRevokeSession}
        >
          {revoking ? "Revoking..." : "Revoke Session"}
        </button>
      </div>
    </section>
  );
}
