import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, Sparkles, XCircle } from "lucide-react";
import type { PayoutProposal } from "../../shared/payoutAssistant.js";
import type { NetworkMode, PolicyEvaluation } from "../../shared/types.js";

interface PayoutAssistantCardProps {
  mode: NetworkMode;
  busy: boolean;
  error: string | null;
  proposal: PayoutProposal | null;
  appliedToForm: boolean;
  policy: PolicyEvaluation;
  onPrepareProposal: (instruction: string) => void;
  onApplyProposal: () => void;
  onDiscardProposal: () => void;
  onOpenReview: () => void;
}

const EXAMPLE_INSTRUCTION =
  "Prepare a 25 USD₮ payout to Ama at 0x1111111111111111111111111111111111111111 in cNGN for the November design work.";

export function PayoutAssistantCard({
  mode,
  busy,
  error,
  proposal,
  appliedToForm,
  policy,
  onPrepareProposal,
  onApplyProposal,
  onDiscardProposal,
  onOpenReview,
}: PayoutAssistantCardProps) {
  const [instruction, setInstruction] = useState("");

  const blockedChecks = policy.checks.filter((c) => !c.passed);

  return (
    <section className="card" aria-labelledby="assistant-heading">
      <div className="card-header">
        <div>
          <h2 id="assistant-heading" className="card-title">
            Describe a payout
          </h2>
          <p className="card-desc">
            Describe a freelancer payout in plain language to auto-fill the form below for your
            explicit review. Uses Nera’s deterministic Demo Sandbox parser (no AI key required).
          </p>
        </div>
        <span className="pill pill-amber">Deterministic Demo Parser</span>
      </div>

      <div className="field">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <label htmlFor="payout-instruction">Payout description</label>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: "4px 10px", fontSize: "0.75rem" }}
            onClick={() => setInstruction(EXAMPLE_INSTRUCTION)}
          >
            Fill example
          </button>
        </div>
        <textarea
          id="payout-instruction"
          className="input"
          rows={2}
          style={{ resize: "vertical", minHeight: 62 }}
          placeholder={EXAMPLE_INSTRUCTION}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
        />
      </div>

      {mode !== "demo" && (
        <div className="notice-banner" style={{ marginTop: 10 }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Switch to <strong>Demo Sandbox</strong> to use the assisted payout preparation flow.
          </span>
        </div>
      )}

      <div className="btn-row" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={mode !== "demo" || busy || !instruction.trim()}
          onClick={() => onPrepareProposal(instruction)}
        >
          <Sparkles size={15} />
          <span>{busy ? "Preparing draft..." : "Prepare Proposed Draft"}</span>
        </button>
      </div>

      {error && <div className="error-box">{error}</div>}

      {proposal && (
        <div
          style={{
            marginTop: 14,
            padding: 14,
            borderRadius: 12,
            background: "var(--bg-subtle)",
            border: "1px solid var(--border-card)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <strong style={{ fontSize: "0.86rem", display: "inline-flex", gap: 6, alignItems: "center" }}>
              <FileText size={15} />
              Proposed payout values (not yet executed)
            </strong>
            <span className={`pill ${appliedToForm ? "pill-mint" : "pill-amber"}`}>
              {appliedToForm ? "Applied to Payout Form" : "Awaiting Owner Confirmation"}
            </span>
          </div>

          <div className="kv-list" style={{ background: "var(--bg-card)", borderRadius: 10, padding: "4px 12px" }}>
            <div className="kv-row">
              <span className="kv-key">Freelancer name</span>
              <span className="kv-val">{proposal.proposedDraft.recipientName || "Missing"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Recipient wallet</span>
              <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
                {proposal.proposedDraft.recipientWallet || "Missing — enter in form"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Amount</span>
              <span className="kv-val">
                {proposal.proposedDraft.amountUsdt
                  ? `${proposal.proposedDraft.amountUsdt} USD₮`
                  : "Missing"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Destination currency</span>
              <span className="kv-val">
                {proposal.proposedDraft.destinationCurrency ?? "Missing / Unconfirmed"}
              </span>
            </div>
            {proposal.proposedDraft.note && (
              <div className="kv-row">
                <span className="kv-key">Memo</span>
                <span className="kv-val">{proposal.proposedDraft.note}</span>
              </div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "0.81rem", color: "var(--text-secondary)" }}>
            {proposal.plainLanguageSummary.map((line) => (
              <div key={line}>• {line}</div>
            ))}
          </div>

          {appliedToForm && blockedChecks.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--text-muted)" }}>
                CHECKS REQUIRING YOUR ACTION BEFORE APPROVAL
              </div>
              {blockedChecks.map((check) => (
                <div key={check.id} className="check-item fail">
                  <XCircle size={15} color="var(--accent-rose)" style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <div style={{ fontWeight: 600 }}>{check.label}</div>
                    <div style={{ fontSize: "0.77rem" }}>{check.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {appliedToForm && blockedChecks.length === 0 && (
            <div className="check-item">
              <CheckCircle2 size={15} color="var(--accent-evergreen)" style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <div style={{ fontWeight: 600 }}>All deterministic checks passed</div>
                <div style={{ fontSize: "0.77rem" }}>
                  Indicative Textile FX preview is ready. Open Review &amp; Approval to confirm and
                  record a simulated Demo payout (no funds move).
                </div>
              </div>
            </div>
          )}

          <div className="btn-row" style={{ marginTop: 2 }}>
            {!appliedToForm ? (
              <button type="button" className="btn btn-primary" onClick={onApplyProposal}>
                Apply Proposal to Payout Form
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onOpenReview}>
                Open Review &amp; Approval
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={onDiscardProposal}>
              Discard
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
