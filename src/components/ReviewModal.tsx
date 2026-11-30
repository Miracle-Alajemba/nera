import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, X, XCircle } from "lucide-react";
import { formatTokenAmount } from "../../shared/corridors.js";
import type {
  ActiveSessionInfo,
  CorridorConfig,
  NetworkMode,
  PayoutDraft,
  PolicyEvaluation,
  QuoteResult,
  SessionPermissionsConfig,
} from "../../shared/types.js";

interface ReviewModalProps {
  open: boolean;
  mode: NetworkMode;
  draft: PayoutDraft;
  corridor: CorridorConfig;
  quote: QuoteResult | null;
  permissions: SessionPermissionsConfig;
  session: ActiveSessionInfo;
  policy: PolicyEvaluation;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirmExecute: () => void;
}

export function ReviewModal({
  open,
  mode,
  draft,
  corridor,
  quote,
  permissions,
  session,
  policy,
  submitting,
  error,
  onClose,
  onConfirmExecute,
}: ReviewModalProps) {
  const [ownerChecked, setOwnerChecked] = useState(false);

  useEffect(() => {
    if (!open) {
      setOwnerChecked(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const expectedOut =
    quote && quote.buyAmountAtomic !== "0"
      ? `${formatTokenAmount(quote.buyAmountAtomic, quote.buyDecimals, 2)} ${quote.buySymbol}`
      : "Unavailable";

  const feeDisplay =
    quote && quote.feeAmountAtomic !== "0"
      ? `${formatTokenAmount(quote.feeAmountAtomic, quote.sellDecimals, 4)} ${quote.sellSymbol}`
      : `${corridor.feeBps} bps`;

  const actionButtonLabel =
    mode === "demo"
      ? "Approve & Execute Demo Payout (Simulated)"
      : mode === "bsc-testnet"
        ? "Approve & Execute BSC Testnet Payout"
        : "Approve & Sign Celo Mainnet Payout";

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="card-header">
          <div>
            <h2 id="review-modal-title" className="card-title">
              Review & approve payout
            </h2>
            <p className="card-desc">
              Verify exact recipient, Textile FX quote, contracts, and Altana session bounds before approving.
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close review modal"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="notice-banner" style={{ marginBottom: 16 }}>
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            {mode === "demo" ? (
              <span>
                <strong>Demo approval flow:</strong> Confirming records a simulated payout entry locally. No real funds move and no blockchain transaction is broadcast.
              </span>
            ) : mode === "bsc-testnet" ? (
              <span>
                <strong>Testnet execution:</strong> This submits a real transaction on BNB Smart Chain Testnet (97) via Altana and Textile FX. Testnet transactions do not satisfy Celo mainnet judging.
              </span>
            ) : (
              <span>
                <strong>Mainnet funds warning:</strong> Confirming broadcasts a real Celo Mainnet (42220) transaction moving real USD₮ → {corridor.buyToken.symbol} to the named recipient.
              </span>
            )}
          </div>
        </div>

        <div className="kv-list" style={{ marginBottom: 16 }}>
          <div className="kv-row">
            <span className="kv-key">Recipient</span>
            <span className="kv-val">{draft.recipientName || "Unnamed"}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Recipient wallet</span>
            <span className="kv-val mono" style={{ fontSize: "0.78rem" }}>
              {draft.recipientWallet}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Source asset & debit</span>
            <span className="kv-val">
              {draft.amountUsdt} {corridor.sellToken.symbol} ({corridor.chainName})
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Destination payout</span>
            <span className="kv-val" style={{ color: "var(--accent-evergreen)" }}>
              {expectedOut}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Exchange rate & fee</span>
            <span className="kv-val mono" style={{ fontSize: "0.78rem" }}>
              {quote?.effectiveRateDisplay ?? "—"} · fee {feeDisplay}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Quote ID / Expiry</span>
            <span className="kv-val mono" style={{ fontSize: "0.78rem" }}>
              {quote?.rfqId
                ? `${quote.rfqId} (expires ${quote.expiresAt ? new Date(quote.expiresAt).toLocaleTimeString() : "60s"})`
                : "Live preview (lock firm quote before live execution)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Target settlement contract</span>
            <span className="kv-val mono" style={{ fontSize: "0.74rem" }}>
              {quote?.spender ?? corridor.settlementContracts[0]}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Session spend cap & enforcement</span>
            <span className="kv-val">
              {permissions.spendCapUsdt} USD₮ / day ·{" "}
              {session.status === "enforced_onchain" ? "Enforced Onchain" : "UI Draft Only"}
            </span>
          </div>
        </div>

        <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: 8 }}>
          DETERMINISTIC POLICY CHECKS
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 16 }}>
          {policy.checks.map((c) => (
            <div key={c.id} className={`check-item ${c.passed ? "" : "fail"}`}>
              {c.passed ? (
                <CheckCircle2 size={16} color="var(--accent-evergreen)" style={{ flexShrink: 0, marginTop: 1 }} />
              ) : (
                <XCircle size={16} color="var(--accent-rose)" style={{ flexShrink: 0, marginTop: 1 }} />
              )}
              <div>
                <div style={{ fontWeight: 600 }}>{c.label}</div>
                <div style={{ fontSize: "0.78rem", opacity: 0.9 }}>{c.detail}</div>
              </div>
            </div>
          ))}
        </div>

        <label className="checkbox-row" style={{ marginBottom: 14 }}>
          <input
            type="checkbox"
            checked={ownerChecked}
            onChange={(e) => setOwnerChecked(e.target.checked)}
          />
          <span>
            I have reviewed the recipient, quote, fees, contracts, and spend cap, and explicitly approve executing this payout.
          </span>
        </label>

        {error && <div className="error-box">{error}</div>}

        <div className="btn-row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!policy.allowed || !ownerChecked || submitting}
            onClick={onConfirmExecute}
          >
            {submitting ? "Executing..." : actionButtonLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
