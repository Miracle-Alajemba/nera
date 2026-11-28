import { useEffect, useRef, useState } from "react";
import { Bell, ChevronRight, Menu } from "lucide-react";
import type { NetworkMode } from "../../shared/types.js";
import type { NavSection } from "./Sidebar.js";

interface TopBarProps {
  activeSection: NavSection;
  mode: NetworkMode;
  onNavigateLanding: () => void;
  onOpenMobileMenu: () => void;
  notifications: string[];
}

const SECTION_LABELS: Record<NavSection, string> = {
  desk: "Payout Desk",
  activity: "Activity & Ledger",
  permissions: "Agent Permissions",
  identity: "Identity & Tags",
  setup: "Setup & Safety",
};

export function TopBar({
  activeSection,
  mode,
  onNavigateLanding,
  onOpenMobileMenu,
  notifications,
}: TopBarProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotifOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [notifOpen]);

  const envPill =
    mode === "demo"
      ? { label: "Demo Sandbox", cls: "pill-amber" }
      : mode === "bsc-testnet"
        ? { label: "BSC Testnet (97)", cls: "pill-mint" }
        : { label: "Celo Mainnet (42220)", cls: "pill-mint" };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <button
            type="button"
            className="breadcrumb-link"
            onClick={onNavigateLanding}
          >
            Nera
          </button>
          <ChevronRight size={14} aria-hidden="true" />
          <strong>{SECTION_LABELS[activeSection]}</strong>
        </nav>
      </div>

      <div className="topbar-right" ref={notifContainerRef}>
        <span className={`pill ${envPill.cls}`}>{envPill.label}</span>

        <button
          type="button"
          className="icon-btn"
          aria-label="Notifications"
          aria-expanded={notifOpen}
          onClick={() => setNotifOpen((v) => !v)}
        >
          <Bell size={16} />
        </button>

        {notifOpen && (
          <div className="notif-popover" role="region" aria-label="System notifications">
            <div style={{ fontWeight: 700, fontSize: "0.86rem", marginBottom: 8 }}>
              Payout Desk Status
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: "0.8rem" }}>
              {notifications.map((note, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: "8px 10px",
                    borderRadius: 8,
                    background: "var(--bg-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {note}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="profile-chip">
          <span className="profile-avatar" aria-hidden="true">SB</span>
          <span>Small Business Owner</span>
        </div>
      </div>
    </header>
  );
}
