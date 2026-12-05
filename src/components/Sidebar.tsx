import { useEffect, useRef } from "react";
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ActiveSessionInfo, NetworkMode } from "../../shared/types.js";
import { BrandMark } from "./BrandMark.js";

export type NavSection = "desk" | "activity" | "permissions" | "identity" | "setup" | "docs";

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onNavigateLanding: () => void;
  mode: NetworkMode;
  onChangeMode: (mode: NetworkMode) => void;
  session: ActiveSessionInfo;
  activityCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const SIDEBAR_NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    heading: "Payouts",
    items: [{ id: "desk", label: "Payout Desk", icon: LayoutDashboard }],
  },
  {
    heading: "Activity",
    items: [{ id: "activity", label: "Activity & Ledger", icon: Activity }],
  },
  {
    heading: "Agent Setup",
    items: [
      { id: "permissions", label: "Agent Permissions", icon: ShieldCheck },
      { id: "identity", label: "Identity & Tags", icon: BadgeCheck },
      { id: "setup", label: "Setup & Safety", icon: Settings },
    ],
  },
  {
    heading: "Resources",
    items: [{ id: "docs", label: "Docs & Guide", icon: BookOpen }],
  },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  onNavigateLanding,
  mode,
  onChangeMode,
  session,
  activityCount = 0,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, onCloseMobile]);

  const altanaWalletConfigured = Boolean(session.walletAddress);
  const dotClass =
    mode === "demo"
      ? "dot-amber"
      : session.status === "enforced_onchain"
        ? "dot-mint"
        : "dot-muted";

  const statusText =
    mode === "demo"
      ? "Demo Sandbox (Simulated)"
      : !altanaWalletConfigured
        ? "Altana Wallet Unconfigured"
        : session.status === "enforced_onchain"
          ? "Altana Session Active"
          : session.status === "revoked"
            ? "Altana Session Revoked"
            : "Altana Ready (No Session)";

  const renderNavGroup = (
    heading: string,
    items: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }>,
  ) => (
    <div key={heading}>
      <div className="sidebar-group-label">{heading}</div>
      <div className="sidebar-nav">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? "page" : undefined}
              className={`nav-item ${active ? "active" : ""}`}
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
            >
              <Icon size={17} aria-hidden="true" />
              <span style={{ flex: 1 }}>{item.label}</span>
              {item.id === "activity" && activityCount > 0 && (
                <span className="sidebar-count-pill">{activityCount}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-scrim"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside className={`sidebar ${mobileOpen ? "open" : ""}`} aria-label="Primary navigation">
        <div>
          <div className="sidebar-brand">
            <button
              type="button"
              className="sidebar-brand-btn"
              onClick={() => {
                onNavigateLanding();
                onCloseMobile();
              }}
              aria-label="Go to Nera overview landing page"
            >
              <BrandMark size={34} />
              <div>
                <div className="sidebar-wordmark">Nera</div>
                <div className="sidebar-sub">Freelancer Payouts</div>
              </div>
            </button>
            {mobileOpen && (
              <button
                ref={closeBtnRef}
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#ffffff",
                  cursor: "pointer",
                  padding: 4,
                  borderRadius: 6,
                }}
              >
                <X size={18} />
              </button>
            )}
          </div>

          <nav className="sidebar-nav-groups" aria-label="Dashboard sections">
            {SIDEBAR_NAV_GROUPS.map((group) => renderNavGroup(group.heading, group.items))}
          </nav>
        </div>

        <div>
          <button
            type="button"
            className="sidebar-overview-btn"
            onClick={() => {
              onNavigateLanding();
              onCloseMobile();
            }}
          >
            <ArrowLeft size={14} />
            <span>Back to overview</span>
          </button>

          <div className="sidebar-env-card">
            <div className="sidebar-env-label">Workspace Mode</div>
            <label htmlFor="nera-mode-select" className="sr-only">
              Workspace execution mode
            </label>
            <select
              id="nera-mode-select"
              className="sidebar-select"
              value={mode}
              onChange={(e) => onChangeMode(e.target.value as NetworkMode)}
            >
              <option value="demo">Demo Sandbox (Simulated)</option>
              <option value="celo-mainnet">Celo Mainnet (42220 · Production)</option>
            </select>

            <div className="sidebar-env-meta">
              <span className={`dot ${dotClass}`} />
              <span>{statusText}</span>
            </div>
            {session.walletAddress && (
              <div className="mono" style={{ fontSize: "0.71rem", color: "#b6c9c0", marginTop: 6 }}>
                {session.walletAddress.slice(0, 8)}...{session.walletAddress.slice(-6)}
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
