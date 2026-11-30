import { CheckCircle2, CircleDot } from "lucide-react";
import type { ActiveSessionInfo, NetworkMode, PayoutActivityItem, QuoteResult } from "../../shared/types.js";

interface WorkflowStepsProps {
  mode: NetworkMode;
  quote: QuoteResult | null;
  session: ActiveSessionInfo;
  activities: PayoutActivityItem[];
}

export function WorkflowSteps({ mode, quote, session, activities }: WorkflowStepsProps) {
  const step1Done = quote?.mode === "live_preview" || quote?.mode === "firm_quote";
  const step2Done =
    mode === "demo"
      ? activities.some((a) => a.mode === "simulated")
      : session.status === "enforced_onchain";
  const step3Done = activities.some(
    (a) => a.status === "confirmed" && (mode === "demo" ? a.mode === "simulated" : a.mode !== "simulated"),
  );

  const steps = [
    {
      num: "STEP 01",
      title: "Textile FX Quote",
      done: step1Done,
      sub:
        quote?.mode === "firm_quote"
          ? `Firm quote ${quote.rfqId} locked for ${quote.buySymbol}.`
          : step1Done
            ? `Live indicative ${quote?.sellSymbol} → ${quote?.buySymbol} rate fetched.`
            : "Fetch real-time rate, 2 bps fee, and corridor depth from Textile FX.",
    },
    {
      num: "STEP 02",
      title: "Altana Policy & Approval",
      done: step2Done,
      sub:
        session.status === "enforced_onchain"
          ? "Session spend cap, allowlist & expiry active onchain."
          : "Owner sets spend cap, allowed contracts, expiry, and confirms review modal.",
    },
    {
      num: "STEP 03",
      title: "Atomic Swap & Payout",
      done: step3Done,
      sub:
        step3Done
          ? "Latest payout recorded with status & explorer/demo reference."
          : "Altana executes swap + local transfer with ERC-8021 attribution.",
    },
  ];

  return (
    <section className="card" aria-labelledby="workflow-heading">
      <div className="card-header" style={{ marginBottom: 12 }}>
        <div>
          <h2 id="workflow-heading" className="card-title">
            Three-step payout pipeline
          </h2>
          <p className="card-desc">
            Deterministic policy check before execution — no milestone escrow, direct settlement only.
          </p>
        </div>
      </div>

      <div className="steps-list">
        {steps.map((s) => (
          <div key={s.num} className={`step-card ${s.done ? "done" : ""}`}>
            <div
              className="step-num mono"
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
            >
              <span>{s.num}</span>
              {s.done ? (
                <CheckCircle2 size={15} color="var(--accent-evergreen)" />
              ) : (
                <CircleDot size={15} color="var(--text-muted)" />
              )}
            </div>
            <div className="step-title">{s.title}</div>
            <div className="step-sub">{s.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
