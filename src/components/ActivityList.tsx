import { ExternalLink } from "lucide-react";
import type { PayoutActivityItem } from "../../shared/types.js";

interface ActivityListProps {
  activities: PayoutActivityItem[];
}

export function ActivityList({ activities }: ActivityListProps) {
  return (
    <section className="card" aria-labelledby="activity-heading">
      <div className="card-header">
        <div>
          <h2 id="activity-heading" className="card-title">
            Payout activity & settlement ledger
          </h2>
          <p className="card-desc">
            Every transaction clearly distinguishes simulated sandbox previews from real onchain settlements.
          </p>
        </div>
        <span className="pill pill-muted mono">{activities.length} total</span>
      </div>

      {activities.length === 0 ? (
        <div
          style={{
            padding: "24px 16px",
            borderRadius: 12,
            background: "var(--bg-subtle)",
            color: "var(--text-secondary)",
            fontSize: "0.86rem",
            textAlign: "center",
          }}
        >
          No payouts executed yet. Stage a payout above and review it to record either a simulated
          demo run or an onchain settlement.
        </div>
      ) : (
        <div className="activity-list">
          {activities.map((item) => {
            const statusClass =
              item.status === "confirmed"
                ? item.mode === "simulated"
                  ? "pill-amber"
                  : "pill-mint"
                : item.status === "failed"
                  ? "pill-rose"
                  : "pill-muted";

            const statusLabel =
              item.mode === "simulated"
                ? "SIMULATED DEMO"
                : item.status.toUpperCase();

            return (
              <div key={item.id} className="activity-item">
                <div className="activity-top">
                  <div>
                    <strong>{item.recipientName}</strong>{" "}
                    <span className="mono" style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                      {item.recipientWallet.slice(0, 8)}...{item.recipientWallet.slice(-6)}
                    </span>
                  </div>
                  <span className={`pill ${statusClass}`}>{statusLabel}</span>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                    fontSize: "0.85rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span>
                    <strong style={{ color: "var(--text-primary)" }}>
                      {item.sellAmountDisplay} {item.sellSymbol}
                    </strong>{" "}
                    →{" "}
                    <strong style={{ color: "var(--accent-evergreen)" }}>
                      {item.buyAmountDisplay} {item.buySymbol}
                    </strong>{" "}
                    <span className="mono" style={{ fontSize: "0.75rem" }}>
                      ({item.rateDisplay} · fee {item.feeDisplay})
                    </span>
                  </span>
                  <span className="mono" style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                    {new Date(item.createdAt).toLocaleString()}
                  </span>
                </div>

                {item.txHash && item.explorerUrl && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 8,
                      fontSize: "0.79rem",
                    }}
                  >
                    <a
                      className="activity-link mono"
                      href={item.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span>{item.txHash.slice(0, 12)}...{item.txHash.slice(-8)}</span>
                      <ExternalLink size={12} />
                    </a>
                    {item.attributionVerified !== undefined && (
                      <span
                        className={`pill ${
                          item.attributionVerified ? "pill-mint" : "pill-amber"
                        }`}
                      >
                        {item.attributionVerified
                          ? `ERC-8021: ${item.attributionCodes?.join(", ")}`
                          : "ERC-8021 unverified"}
                      </span>
                    )}
                  </div>
                )}

                {item.errorMessage && (
                  <div className="error-box" style={{ marginTop: 2 }}>
                    {item.errorMessage}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
