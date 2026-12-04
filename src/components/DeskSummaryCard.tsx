import {
  Activity,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  KeyRound,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  ActiveSessionInfo,
  IdentityAttributionStatus,
  NetworkMode,
  PolicyEvaluation,
} from "../../shared/types.js";
import type { OwnerWalletState } from "../lib/ownerWallet.js";
import { buildLiveReadinessChecklist } from "./SetupSafetyPanel.js";
import type { NavSection } from "./Sidebar.js";

interface DeskSummaryCardProps {
  mode: NetworkMode;
  policy: PolicyEvaluation;
  session: ActiveSessionInfo;
  identity: IdentityAttributionStatus;
  ownerWallet: OwnerWalletState;
  activityCount: number;
  onSelectSection: (section: NavSection) => void;
}

export function DeskSummaryCard({
  mode,
  policy,
  session,
  identity,
  ownerWallet,
  activityCount,
  onSelectSection,
}: DeskSummaryCardProps) {
  const blockedChecks = policy.checks.filter((c) => !c.passed);
  const missingLiveCount = buildLiveReadinessChecklist({ mode, identity, session }).filter(
    (c) => !c.ready,
  ).length;

  return (
    <section className="card desk-summary-card" aria-labelledby="desk-summary-heading">
      <div className="card-header payout-desk-header">
        <div>
          <div className="payout-kicker">Settlement Guardrails</div>
          <h2 id="desk-summary-heading" className="card-title">
            Desk summary &amp; safety
          </h2>
          <p className="card-desc">
            Live policy checks, wallet posture, and workspace shortcuts.
          </p>
        </div>
        <span className={`pill ${policy.allowed ? "pill-mint" : "pill-amber"}`}>
          {policy.allowed ? (
            <>
              <CheckCircle2 size={13} aria-hidden="true" />
              Ready for review
            </>
          ) : (
            <>
              <ShieldAlert size={13} aria-hidden="true" />
              {blockedChecks.length} check{blockedChecks.length === 1 ? "" : "s"} pending
            </>
          )}
        </span>
      </div>

      {blockedChecks.length > 0 && (
        <div className="notice-banner" style={{ margin: 0 }}>
          <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <div style={{ fontSize: "0.8rem" }}>
            <strong>Required before approval:</strong>{" "}
            {blockedChecks.map((c) => c.label).join(" · ")}
          </div>
        </div>
      )}

      <div className="payout-step-block">
        <div className="desk-summary-section-label">Environment &amp; Trust Posture</div>
        <div className="kv-list desk-summary-kv">
          <div className="kv-row">
            <span className="kv-key">Execution mode</span>
            <span className="kv-val">
              {mode === "demo"
                ? "Demo Sandbox (Simulated)"
                : mode === "bsc-testnet"
                  ? "BSC Testnet (97 · Rehearsal)"
                  : "Celo Mainnet (42220 · Live)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Owner wallet</span>
            <span className="kv-val mono" style={{ fontSize: "0.75rem" }}>
              {ownerWallet.status === "connected" && ownerWallet.address
                ? `${ownerWallet.address.slice(0, 6)}…${ownerWallet.address.slice(-4)} (read-only)`
                : "Not connected (optional)"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Agent session</span>
            <span className="kv-val">
              {session.status === "enforced_onchain"
                ? "Enforced Onchain"
                : session.status === "revoked"
                  ? "Revoked"
                  : "UI Draft Only"}
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Identity &amp; tags</span>
            <span className="kv-val">
              {identity.erc8004.status === "registered" ? "ERC-8004 Registered" : "Not Registered"} ·{" "}
              {identity.attribution.verifiedOnTx
                ? "Tag Verified"
                : identity.attribution.status === "configured"
                  ? "Tag Configured"
                  : "Tag Missing"}
            </span>
          </div>
        </div>
      </div>

      <div className="desk-nav-group">
        <div className="desk-summary-section-label">Quick Navigation</div>
        <button
          type="button"
          className="btn btn-secondary desk-nav-btn"
          onClick={() => onSelectSection("activity")}
        >
          <span className="desk-nav-btn-left">
            <Activity size={15} aria-hidden="true" />
            <span>Activity &amp; Ledger ({activityCount})</span>
          </span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-secondary desk-nav-btn"
          onClick={() => onSelectSection("permissions")}
        >
          <span className="desk-nav-btn-left">
            <KeyRound size={15} aria-hidden="true" />
            <span>Agent Permissions &amp; Owner Wallet</span>
          </span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-secondary desk-nav-btn"
          onClick={() => onSelectSection("identity")}
        >
          <span className="desk-nav-btn-left">
            <BadgeCheck size={15} aria-hidden="true" />
            <span>Identity &amp; Tags (ERC-8004 / ERC-8021)</span>
          </span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-secondary desk-nav-btn"
          onClick={() => onSelectSection("setup")}
        >
          <span className="desk-nav-btn-left">
            <Settings2 size={15} aria-hidden="true" />
            <span>
              Setup &amp; Safety ({missingLiveCount === 0 ? "Ready" : `${missingLiveCount} missing`})
            </span>
          </span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
