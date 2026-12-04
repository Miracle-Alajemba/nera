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
    <section className="card payout-assistant-card" aria-labelledby="assistant-heading">
      <div className="card-header payout-desk-header">
        <div>
          <div className="payout-kicker">AI Payout Copilot</div>
          <h2 id="assistant-heading" className="card-title">
            Describe a Payout
          </h2>
          <p className="card-desc">
            Enter a plain-language instruction to pre-fill the settlement desk below for your explicit review.
          </p>
        </div>
        <span className="pill pill-amber">Demo Sandbox · Safe Parser</span>
      </div>

      <div className="payout-step-block">
        <div className="field">
          <div className="payout-assistant-label-row">
            <label htmlFor="payout-instruction">Natural-language instruction</label>
            <button
              type="button"
              className="btn btn-secondary payout-example-btn"
              onClick={() => setInstruction(EXAMPLE_INSTRUCTION)}
            >
              Try example
            </button>
          </div>
          <textarea
            id="payout-instruction"
            className="input payout-assistant-textarea"
            rows={2}
            placeholder={EXAMPLE_INSTRUCTION}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
        </div>

        {mode !== "demo" && (
          <div className="notice-banner" style={{ marginTop: 2 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Switch to <strong>Demo Sandbox</strong> to prepare payouts using natural language.
            </span>
          </div>
        )}

        <div className="payout-assistant-footer">
          <span className="payout-assistant-hint">
            No funds move until you review and approve the draft.
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={mode !== "demo" || busy || !instruction.trim()}
            onClick={() => onPrepareProposal(instruction)}
          >
            <Sparkles size={15} />
            <span>{busy ? "Preparing Draft..." : "Generate Draft"}</span>
          </button>
        </div>
      </div>

      {error && <div className="error-box">{error}</div>}

      {proposal && (
        <div className="payout-proposal-card">
          <div className="payout-proposal-header">
            <strong className="payout-proposal-title">
              <FileText size={15} aria-hidden="true" />
              <span>Extracted Payout Draft (Not Yet Executed)</span>
            </strong>
            <span className={`pill ${appliedToForm ? "pill-mint" : "pill-amber"}`}>
              {appliedToForm ? "Applied to Settlement Desk" : "Pending Your Confirmation"}
            </span>
          </div>

          <div className="kv-list payout-proposal-kv">
            <div className="kv-row">
              <span className="kv-key">Recipient</span>
              <span className="kv-val">{proposal.proposedDraft.recipientName || "Missing"}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Destination wallet</span>
              <span className="kv-val mono" style={{ fontSize: "0.76rem" }}>
                {proposal.proposedDraft.recipientWallet || "Missing — enter below"}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Send amount</span>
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
                <span className="kv-key">Reference memo</span>
                <span className="kv-val">{proposal.proposedDraft.note}</span>
              </div>
            )}
          </div>

          <div className="payout-proposal-summary">
            {proposal.plainLanguageSummary.map((line) => (
              <div key={line}>• {line}</div>
            ))}
          </div>

          {appliedToForm && blockedChecks.length > 0 && (
            <div className="payout-proposal-checks">
              <div className="payout-proposal-checks-title">
                Action Required Before Approval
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
                <div style={{ fontWeight: 600 }}>All policy checks passed</div>
                <div style={{ fontSize: "0.77rem" }}>
                  Indicative Textile FX preview is ready. Click Review &amp; Approve to confirm and
                  record a simulated Demo payout (no funds move).
                </div>
              </div>
            </div>
          )}

          <div className="btn-row" style={{ marginTop: 2 }}>
            {!appliedToForm ? (
              <button type="button" className="btn btn-primary" onClick={onApplyProposal}>
                Apply to Settlement Desk
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onOpenReview}>
                Review &amp; Approve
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
