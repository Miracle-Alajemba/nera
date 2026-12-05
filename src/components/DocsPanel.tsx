import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { CELO_LOCAL_STABLES } from "../../shared/corridors.js";
import type { NavSection } from "./Sidebar.js";

interface DocsPanelProps {
  onNavigateSection: (section: NavSection) => void;
}

const QUICK_START_MODES = [
  {
    icon: Wallet,
    title: "1. Direct Payout",
    steps: [
      "Pick a Saved Beneficiary (or enter recipient name and 0x Celo wallet).",
      "Confirm the two compliance checkboxes (external contractor & recipient consent).",
      "Choose Send USD₮ or Recipient Gets to enter either USD₮ or exact local currency.",
      "Review the live FX quote & bank-wire savings, then click Review Payout to approve.",
    ],
    ctaLabel: "Open Direct Payout",
    section: "desk" as NavSection,
  },
  {
    icon: Sparkles,
    title: "2. AI Copilot (Describe a Payout)",
    steps: [
      "Switch to the AI Copilot tab on the Payout Desk.",
      "Type a plain-language instruction (or click Try example) and click Generate Draft.",
      "Inspect the extracted recipient, wallet, amount, and policy checks.",
      "Click Apply to Settlement Desk to pre-fill the form for final review.",
    ],
    ctaLabel: "Try Payout Desk",
    section: "desk" as NavSection,
  },
  {
    icon: FileSpreadsheet,
    title: "3. Batch / CSV Payout Queue",
    steps: [
      "Switch to the Batch CSV tab on the Payout Desk.",
      "Upload a .csv file or paste rows using: name,wallet,amountUsdt,currency,note.",
      "Nera validates every wallet, amount, and currency before queueing.",
      "Click Load in Desk or Review on any row to approve payouts one by one.",
    ],
    ctaLabel: "Open Batch Queue",
    section: "desk" as NavSection,
  },
  {
    icon: FileText,
    title: "4. Activity, Ledger & PDF Receipts",
    steps: [
      "Every approved payout is protected by an idempotency key to prevent duplicates.",
      "Open Activity & Ledger to search payouts, filter by mode, and inspect timelines.",
      "Click any payout row to view transaction proof and ERC-8021 attribution.",
      "Click Download Receipt (PDF) to export a formatted PDF receipt for accounting.",
    ],
    ctaLabel: "View Activity & Ledger",
    section: "activity" as NavSection,
  },
];

export function DocsPanel({ onNavigateSection }: DocsPanelProps) {
  const currencies = Object.entries(CELO_LOCAL_STABLES);

  return (
    <div className="col-stack">
      {/* Architecture Overview */}
      <section className="card payout-desk-card" aria-labelledby="docs-overview-heading">
        <div className="card-header payout-desk-header">
          <div>
            <div className="payout-kicker">Nera Documentation</div>
            <h2 id="docs-overview-heading" className="card-title">
              How Nera Works
            </h2>
            <p className="card-desc">
              A step-by-step guide to preparing, verifying, and settling cross-border contractor payouts on Celo Mainnet.
            </p>
          </div>
          <span className="pill pill-mint">
            <BookOpen size={13} aria-hidden="true" />
            User Guide
          </span>
        </div>

        <div className="docs-flow-grid">
          <div className="payout-step-block">
            <div className="payout-step-header">
              <span className="payout-step-num">1</span>
              <div>
                <div className="payout-step-title">Prepare &amp; Validate</div>
                <div className="payout-step-sub">Single, AI-assisted, or CSV batch</div>
              </div>
            </div>
            <p className="docs-body-copy">
              Enter contractor details manually, save frequent recipients to your address book, or
              generate a draft with the AI Copilot. Every draft checks wallet format and consent
              before quoting.
            </p>
          </div>

          <div className="payout-step-block">
            <div className="payout-step-header">
              <span className="payout-step-num">2</span>
              <div>
                <div className="payout-step-title">Quote &amp; Policy Guardrails</div>
                <div className="payout-step-sub">Textile FX + Altana spend caps</div>
              </div>
            </div>
            <p className="docs-body-copy">
              Nera fetches a live Textile FX conversion rate (2 bps fee) and benchmarks it against
              traditional bank wires. Payouts are checked against daily USD₮ caps and allowlisted
              Celo settlement contracts.
            </p>
          </div>

          <div className="payout-step-block">
            <div className="payout-step-header">
              <span className="payout-step-num">3</span>
              <div>
                <div className="payout-step-title">Approve &amp; Export PDF</div>
                <div className="payout-step-sub">Idempotent execution + audit trail</div>
              </div>
            </div>
            <p className="docs-body-copy">
              Nothing moves until you confirm in the Review modal. Each payout is recorded with
              ERC-8021 attribution, duplicate-prevention idempotency, and a downloadable PDF receipt.
            </p>
          </div>
        </div>
      </section>

      {/* Step-by-Step How to Use */}
      <section className="card payout-desk-card" aria-labelledby="docs-howto-heading">
        <div className="card-header payout-desk-header">
          <div>
            <div className="payout-kicker">Quick-Start Workflows</div>
            <h2 id="docs-howto-heading" className="card-title">
              How to Use Nera
            </h2>
            <p className="card-desc">
              Follow any of the workflows below to send payouts and manage receipts.
            </p>
          </div>
        </div>

        <div className="docs-howto-grid">
          {QUICK_START_MODES.map((guide) => {
            const Icon = guide.icon;
            return (
              <article key={guide.title} className="payout-step-block docs-guide-card">
                <div className="payout-step-header">
                  <span className="landing-icon-box" style={{ width: 32, height: 32 }} aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <div className="payout-step-title">{guide.title}</div>
                </div>
                <ol className="docs-step-list">
                  {guide.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
                <button
                  type="button"
                  className="btn btn-secondary batch-tool-btn"
                  style={{ alignSelf: "flex-start", marginTop: "auto" }}
                  onClick={() => onNavigateSection(guide.section)}
                >
                  <span>{guide.ctaLabel}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Supported Corridors & Safety */}
      <section className="card payout-desk-card" aria-labelledby="docs-corridors-heading">
        <div className="card-header payout-desk-header">
          <div>
            <div className="payout-kicker">Celo Mainnet Reference</div>
            <h2 id="docs-corridors-heading" className="card-title">
              Supported Currencies &amp; Safeguards
            </h2>
            <p className="card-desc">
              All destination stablecoins settle from Celo USD₮ (Chain ID 42220) with a 2 bps Textile FX fee.
            </p>
          </div>
          <span className="pill pill-muted">
            <ShieldCheck size={13} aria-hidden="true" />
            Non-custodial
          </span>
        </div>

        <div className="docs-currency-grid">
          {currencies.map(([code, meta]) => (
            <div key={code} className="payout-meta-cell">
              <div className="payout-meta-val">{code}</div>
              <div className="quote-meta-label" style={{ marginBottom: 0 }}>
                {meta.name} · {meta.decimals} decimals
              </div>
            </div>
          ))}
        </div>

        <div className="docs-safeguards-row">
          <span>
            <CheckCircle2 size={14} aria-hidden="true" />
            Idempotency keys block accidental duplicate submissions
          </span>
          <span>
            <CheckCircle2 size={14} aria-hidden="true" />
            Daily spend caps &amp; allowlisted Celo settlement contracts
          </span>
          <span>
            <CheckCircle2 size={14} aria-hidden="true" />
            Downloadable PDF receipts for every recorded payout
          </span>
        </div>
      </section>
    </div>
  );
}
