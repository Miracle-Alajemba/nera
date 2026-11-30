import { useMemo, useRef, useState } from "react";
import { ChevronRight, ExternalLink, Search } from "lucide-react";
import type { PayoutActivityItem } from "../../shared/types.js";
import { PayoutDetailDialog } from "./PayoutDetailDialog.js";

export type ActivityFilterMode = "all" | "real" | "simulated";

export function filterActivities(
  activities: PayoutActivityItem[],
  query: string,
  filterMode: ActivityFilterMode,
): PayoutActivityItem[] {
  const q = query.trim().toLowerCase();
  return activities.filter((item) => {
    if (filterMode === "simulated" && item.mode !== "simulated") return false;
    if (filterMode === "real" && item.mode === "simulated") return false;
    if (!q) return true;
    return (
      item.recipientName.toLowerCase().includes(q) ||
      item.recipientWallet.toLowerCase().includes(q) ||
      item.buySymbol.toLowerCase().includes(q) ||
      item.sellSymbol.toLowerCase().includes(q) ||
      item.status.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      (item.txHash ? item.txHash.toLowerCase().includes(q) : false)
    );
  });
}

interface ActivityListProps {
  activities: PayoutActivityItem[];
}

export function ActivityList({ activities }: ActivityListProps) {
  const [selectedItem, setSelectedItem] = useState<PayoutActivityItem | null>(null);
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<ActivityFilterMode>("all");
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const filtered = useMemo(
    () => filterActivities(activities, query, filterMode),
    [activities, query, filterMode],
  );

  const handleClose = () => {
    setSelectedItem(null);
    const btn = triggerRef.current;
    if (btn) {
      queueMicrotask(() => btn.focus());
    }
  };

  return (
    <section className="card" aria-labelledby="activity-heading">
      <div className="card-header">
        <div>
          <h2 id="activity-heading" className="card-title">
            Payout activity &amp; settlement ledger
          </h2>
          <p className="card-desc">
            Select any payout to inspect its full record. Simulated sandbox entries are kept
            distinct from onchain settlements.
          </p>
        </div>
        <span className="pill pill-muted mono">
          {filtered.length === activities.length
            ? `${activities.length} total`
            : `${filtered.length} of ${activities.length}`}
        </span>
      </div>

      {activities.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <div style={{ position: "relative", flex: "1 1 220px" }}>
            <Search
              size={15}
              aria-hidden="true"
              style={{
                position: "absolute",
                left: 11,
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              className="input"
              aria-label="Search payouts"
              placeholder="Search recipient, wallet, currency, status, or ID..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ paddingLeft: 32, width: "100%" }}
            />
          </div>
          <div role="group" aria-label="Filter payouts by mode" style={{ display: "flex", gap: 6 }}>
            {(
              [
                { id: "all", label: "All" },
                { id: "real", label: "Real Onchain" },
                { id: "simulated", label: "Simulated Demo" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`btn ${filterMode === opt.id ? "btn-primary" : "btn-secondary"}`}
                style={{ padding: "6px 11px", fontSize: "0.78rem" }}
                aria-pressed={filterMode === opt.id}
                onClick={() => setFilterMode(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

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
          No payouts executed yet. Stage a payout on the Payout Desk and review it to record either
          a simulated demo run or an onchain settlement.
        </div>
      ) : filtered.length === 0 ? (
        <div
          style={{
            padding: "20px 16px",
            borderRadius: 12,
            background: "var(--bg-subtle)",
            color: "var(--text-secondary)",
            fontSize: "0.86rem",
            textAlign: "center",
          }}
        >
          No payout records match your current search or filter.
        </div>
      ) : (
        <div className="activity-list">
          {filtered.map((item) => {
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
              <button
                key={item.id}
                type="button"
                className="activity-item activity-item-btn"
                aria-label={`Inspect payout to ${item.recipientName || item.recipientWallet}`}
                onClick={(e) => {
                  triggerRef.current = e.currentTarget;
                  setSelectedItem(item);
                }}
              >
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
                    width: "100%",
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

                <div className="activity-bottom-row">
                  <span className="activity-view-cue">
                    <span>View details</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </span>

                  {item.txHash && item.explorerUrl && (
                    <span className="activity-tx-inline mono">
                      <span>
                        {item.txHash.slice(0, 10)}...{item.txHash.slice(-6)}
                      </span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </span>
                  )}
                </div>

                {item.errorMessage && (
                  <div className="error-box" style={{ marginTop: 2, width: "100%" }}>
                    {item.errorMessage}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      <PayoutDetailDialog item={selectedItem} onClose={handleClose} />
    </section>
  );
}
