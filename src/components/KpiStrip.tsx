import type { ActiveSessionInfo, NetworkMode, SessionPermissionsConfig } from "../../shared/types.js";

interface KpiStripProps {
  mode: NetworkMode;
  permissions: SessionPermissionsConfig;
  session: ActiveSessionInfo;
  awaitingReviewCount: number;
  stagedUsdt: string;
}

export function KpiStrip({
  mode,
  permissions,
  session,
  awaitingReviewCount,
  stagedUsdt,
}: KpiStripProps) {
  const capEnforced = session.status === "enforced_onchain";
  const capLabel = capEnforced ? "Enforced Onchain" : "UI Draft Only";
  const capPillClass = capEnforced ? "pill-mint" : "pill-amber";

  const agentStatusText =
    mode === "demo"
      ? "Simulated"
      : !session.walletAddress
        ? "Disconnected"
        : session.status === "enforced_onchain"
          ? "Session Active"
          : session.status === "revoked"
            ? "Revoked"
            : session.status === "expired"
              ? "Expired"
              : "No Session";

  const agentPillClass =
    session.status === "enforced_onchain"
      ? "pill-mint"
      : session.status === "revoked" || session.status === "expired"
        ? "pill-rose"
        : "pill-muted";

  const formattedLocalCap = Number.isFinite(Number(permissions.spendCapLocal))
    ? Number(permissions.spendCapLocal).toLocaleString("en-US")
    : permissions.spendCapLocal;

  return (
    <section className="kpi-grid" aria-label="Key payout metrics">
      <div className="card kpi-card">
        <div className="kpi-label">
          <span>Agent Spend Cap</span>
          <span className={`pill ${capPillClass}`}>{capLabel}</span>
        </div>
        <div className="kpi-value">{permissions.spendCapUsdt || "0"} USD₮ / day</div>
        <div className="kpi-foot">
          Local payout cap: {formattedLocalCap} · {permissions.expiryHours}h window
        </div>
      </div>

      <div className="card kpi-card">
        <div className="kpi-label">
          <span>Payouts Awaiting Review</span>
          <span className="pill pill-muted">Owner Gate</span>
        </div>
        <div className="kpi-value">{awaitingReviewCount}</div>
        <div className="kpi-foot">
          {awaitingReviewCount > 0
            ? `${stagedUsdt || "0"} USD₮ staged for explicit approval`
            : "Enter recipient and amount to stage a payout"}
        </div>
      </div>

      <div className="card kpi-card">
        <div className="kpi-label">
          <span>Agent Status</span>
          <span className={`pill ${agentPillClass}`}>{agentStatusText}</span>
        </div>
        <div className="kpi-value">
          {session.walletAddress ? "Altana 7702" : mode === "demo" ? "Demo Desk" : "Not Connected"}
        </div>
        <div className="kpi-foot">
          {session.walletAddress
            ? `${session.walletAddress.slice(0, 8)}...${session.walletAddress.slice(-6)}`
            : mode === "demo"
              ? "Simulated policy caps · no onchain transaction"
              : "Authorize an Altana session in Agent Permissions"}
        </div>
      </div>
    </section>
  );
}
