import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, Clock, Download, ExternalLink, Info, X, XCircle } from "lucide-react";
import type { PayoutActivityItem } from "../../shared/types.js";
import { buildPayoutReceiptPdf } from "../lib/pdfReceipt.js";

export function buildPayoutReceiptPayload(item: PayoutActivityItem) {
  return {
    receiptVersion: "1.0",
    generatedAt: new Date().toISOString(),
    simulated: item.mode === "simulated",
    payoutId: item.id,
    idempotencyKey: item.idempotencyKey ?? null,
    mode: item.mode,
    status: item.status,
    recipientName: item.recipientName,
    recipientWallet: item.recipientWallet,
    sellAmount: `${item.sellAmountDisplay} ${item.sellSymbol}`,
    buyAmount: `${item.buyAmountDisplay} ${item.buySymbol}`,
    fee: item.feeDisplay,
    exchangeRate: item.rateDisplay,
    memo: item.note ?? null,
    quoteType: item.quoteType ?? null,
    rfqId: item.rfqId ?? null,
    networkName: item.networkName ?? null,
    chainId: item.chainId ?? null,
    settlementContract: item.settlementContract ?? null,
    sessionStatusAtExecution: item.sessionStatusAtExecution ?? null,
    txHash: item.txHash ?? null,
    explorerUrl: item.explorerUrl ?? null,
    callsId: item.callsId ?? null,
    attributionVerified: item.attributionVerified ?? false,
    attributionCodes: item.attributionCodes ?? [],
    createdAt: item.createdAt,
    timeline: buildPayoutTimeline(item),
  };
}

interface PayoutDetailDialogProps {
  item: PayoutActivityItem | null;
  onClose: () => void;
}

export interface PayoutTimelineEvent {
  label: string;
  detail: string;
  tone: "done" | "pending" | "failed" | "simulated";
}

export function buildPayoutTimeline(item: PayoutActivityItem): PayoutTimelineEvent[] {
  const events: PayoutTimelineEvent[] = [
    {
      label: "Explicit owner approval recorded",
      detail: `Confirmed in desk review modal at ${new Date(item.createdAt).toLocaleString()}`,
      tone: "done",
    },
  ];

  if (item.mode === "simulated") {
    events.push({
      label: "Simulated demo payout recorded",
      detail: "Stored locally in Demo Sandbox ledger. No funds moved and no transaction was broadcast.",
      tone: "simulated",
    });
    return events;
  }

  if (item.status === "pending") {
    events.push({
      label: "Submitted to Altana relay",
      detail: item.callsId
        ? `Awaiting onchain confirmation (callsId: ${item.callsId}).`
        : "Awaiting onchain confirmation.",
      tone: "pending",
    });
  } else if (item.status === "confirmed") {
    events.push({
      label: "Confirmed onchain",
      detail: item.txHash
        ? `Transaction ${item.txHash.slice(0, 12)}...${item.txHash.slice(-8)} settled.`
        : "Confirmed onchain.",
      tone: "done",
    });
  } else if (item.status === "failed") {
    events.push({
      label: "Execution failed",
      detail: item.errorMessage ?? "Onchain payout failed before confirmation.",
      tone: "failed",
    });
  } else {
    events.push({
      label: `Status: ${item.status}`,
      detail: "Recorded in payout ledger.",
      tone: "pending",
    });
  }

  return events;
}

function formatQuoteType(item: PayoutActivityItem): string {
  if (item.quoteType === "firm_quote") return "Firm Quote (Reserved)";
  if (item.quoteType === "indicative_preview") return "Indicative Preview";
  if (item.mode === "simulated") return "Indicative Preview";
  if (item.rfqId) return "Firm Quote (Reserved)";
  return "Not available";
}

function formatSessionStatus(status: PayoutActivityItem["sessionStatusAtExecution"]): string {
  if (!status) return "Not available";
  if (status === "enforced_onchain") return "Enforced Onchain (Altana)";
  if (status === "ui_draft") return "UI Draft Only (Demo)";
  if (status === "revoked") return "Revoked";
  if (status === "expired") return "Expired";
  return "Unconfigured";
}

export function PayoutDetailDialog({ item, onClose }: PayoutDetailDialogProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!item) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  if (!item) return null;

  const isSimulated = item.mode === "simulated";
  const statusLabel = isSimulated ? "SIMULATED DEMO" : item.status.toUpperCase();
  const statusClass =
    item.status === "confirmed"
      ? isSimulated
        ? "pill-amber"
        : "pill-mint"
      : item.status === "failed"
        ? "pill-rose"
        : "pill-muted";

  const timeline = buildPayoutTimeline(item);

  return (
    <div
      className="detail-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payout-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="detail-drawer-panel">
        <div className="card-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
              <span className={`pill ${statusClass}`}>{statusLabel}</span>
              <span className="mono" style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                {item.id}
              </span>
            </div>
            <h2 id="payout-detail-title" className="card-title">
              Payout record details
            </h2>
            <p className="card-desc">
              {new Date(item.createdAt).toLocaleString()} · Mode: {item.mode}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn"
            aria-label="Close payout details"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        {isSimulated && (
          <div className="notice-banner" style={{ marginBottom: 16 }}>
            <Info size={17} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span>
              <strong>SIMULATED DEMO:</strong> No funds moved and no blockchain transaction was sent.
            </span>
          </div>
        )}

        {item.errorMessage && (
          <div className="error-box" style={{ marginTop: 0, marginBottom: 16, display: "flex", gap: 8 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <div>
              <strong>Failure reason:</strong> {item.errorMessage}
            </div>
          </div>
        )}

        <div className="detail-section-label">Recipient &amp; amounts</div>
        <div className="kv-list" style={{ marginBottom: 16 }}>
          <div className="kv-row">
            <span className="kv-key">Freelancer</span>
            <span className="kv-val">{item.recipientName || "Not available"}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Recipient wallet</span>
            <span className="kv-val mono" style={{ fontSize: "0.76rem", wordBreak: "break-all" }}>
              {item.recipientWallet}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Source debit</span>
            <span className="kv-val">
              {item.sellAmountDisplay} {item.sellSymbol}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Destination payout</span>
            <span className="kv-val" style={{ color: "var(--accent-evergreen)" }}>
              {item.buyAmountDisplay} {item.buySymbol}
            </span>
          </div>
          {item.note && (
            <div className="kv-row">
              <span className="kv-key">Memo</span>
              <span className="kv-val">{item.note}</span>
            </div>
          )}
        </div>

        <div className="detail-section-label">Quote, network &amp; permissions</div>
        <div className="kv-list" style={{ marginBottom: 16 }}>
          <div className="kv-row">
            <span className="kv-key">Quote type</span>
            <span className="kv-val">{formatQuoteType(item)}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Exchange rate</span>
            <span className="kv-val mono" style={{ fontSize: "0.77rem" }}>
              {item.rateDisplay || "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Fee</span>
            <span className="kv-val mono" style={{ fontSize: "0.77rem" }}>
              {item.feeDisplay || "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Quote ID</span>
            <span className="kv-val mono" style={{ fontSize: "0.77rem" }}>
              {item.rfqId ?? "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Quote expiry</span>
            <span className="kv-val mono" style={{ fontSize: "0.77rem" }}>
              {item.quoteExpiresAt ? new Date(item.quoteExpiresAt).toLocaleString() : "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Network</span>
            <span className="kv-val">
              {item.networkName
                ? item.chainId
                  ? `${item.networkName} (${item.chainId})`
                  : item.networkName
                : "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Settlement contract</span>
            <span className="kv-val mono" style={{ fontSize: "0.74rem", wordBreak: "break-all" }}>
              {item.settlementContract ?? "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Session / permission status</span>
            <span className="kv-val">{formatSessionStatus(item.sessionStatusAtExecution)}</span>
          </div>
        </div>

        <div className="detail-section-label">Onchain settlement &amp; attribution</div>
        <div className="kv-list" style={{ marginBottom: 16 }}>
          <div className="kv-row">
            <span className="kv-key">Transaction hash</span>
            {item.txHash && item.explorerUrl ? (
              <a
                className="activity-link mono"
                style={{ fontSize: "0.76rem" }}
                href={item.explorerUrl}
                target="_blank"
                rel="noreferrer"
              >
                <span>
                  {item.txHash.slice(0, 12)}...{item.txHash.slice(-8)}
                </span>
                <ExternalLink size={12} aria-hidden="true" />
              </a>
            ) : (
              <span className="kv-val" style={{ color: "var(--text-muted)" }}>
                Not available
              </span>
            )}
          </div>
          <div className="kv-row">
            <span className="kv-key">Altana calls ID</span>
            <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
              {item.callsId ?? "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">ERC-8021 attribution</span>
            <span className="kv-val">
              {item.attributionVerified !== undefined
                ? item.attributionVerified
                  ? `Verified (${item.attributionCodes?.join(", ") || "tagged"})`
                  : "Unverified"
                : "Not available"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Hackathon qualification</span>
            <span className="kv-val">
              {item.mode === "simulated"
                ? "Simulated Demo (does not count)"
                : item.mode === "testnet"
                  ? "Testnet Rehearsal Only (does not count)"
                  : item.attributionVerified
                    ? "Celo Mainnet (attribution verified)"
                    : "Celo Mainnet (attribution unverified)"}
            </span>
          </div>
        </div>

        <div className="detail-section-label">Approval &amp; processing timeline</div>
        <div className="timeline-list" style={{ marginBottom: 18 }}>
          {timeline.map((ev) => (
            <div key={ev.label} className="timeline-item">
              {ev.tone === "done" ? (
                <CheckCircle2 size={15} color="var(--accent-evergreen)" style={{ flexShrink: 0, marginTop: 2 }} />
              ) : ev.tone === "failed" ? (
                <XCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0, marginTop: 2 }} />
              ) : (
                <Clock size={15} color="var(--accent-amber)" style={{ flexShrink: 0, marginTop: 2 }} />
              )}
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.84rem" }}>{ev.label}</div>
                <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                  {ev.detail}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="btn-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              const payload = buildPayoutReceiptPayload(item);
              const pdfBytes = buildPayoutReceiptPdf(payload);
              const blob = new Blob([pdfBytes], {
                type: "application/pdf",
              });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `nera-receipt-${item.id}.pdf`;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              URL.revokeObjectURL(url);
            }}
          >
            <Download size={15} aria-hidden="true" />
            <span>Download Receipt (PDF)</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close details
          </button>
        </div>
      </div>
    </div>
  );
}
