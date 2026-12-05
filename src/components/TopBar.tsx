import { useEffect, useRef, useState, type RefObject } from "react";
import { Bell, ChevronRight, Menu, Moon, Sun, Wallet } from "lucide-react";
import type { NetworkMode } from "../../shared/types.js";
import { getChainLabel, isChainSupportedForMode, type OwnerWalletState } from "../lib/ownerWallet.js";
import type { ThemeMode } from "../lib/theme.js";
import type { NavSection } from "./Sidebar.js";

interface TopBarProps {
  activeSection: NavSection;
  mode: NetworkMode;
  onNavigateLanding: () => void;
  onOpenMobileMenu: () => void;
  mobileMenuOpen?: boolean;
  mobileMenuBtnRef?: RefObject<HTMLButtonElement | null>;
  notifications: string[];
  ownerWallet: OwnerWalletState;
  onConnectWallet: () => void;
  onDisconnectWallet: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

const SECTION_LABELS: Record<NavSection, string> = {
  desk: "Payout Desk",
  activity: "Activity & Ledger",
  permissions: "Agent Permissions",
  identity: "Identity & Tags",
  setup: "Setup & Safety",
  docs: "Docs & Guide",
};

export function TopBar({
  activeSection,
  mode,
  onNavigateLanding,
  onOpenMobileMenu,
  mobileMenuOpen = false,
  mobileMenuBtnRef,
  notifications,
  ownerWallet,
  onConnectWallet,
  onDisconnectWallet,
  theme = "light",
  onToggleTheme,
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
          ref={mobileMenuBtnRef}
          type="button"
          className="mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          aria-expanded={mobileMenuOpen}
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

        {ownerWallet.status === "connected" && ownerWallet.address ? (
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              className={`pill mono ${
                isChainSupportedForMode(ownerWallet.chainId, mode) || mode === "demo"
                  ? "pill-mint"
                  : "pill-amber"
              }`}
              title={`Connected owner wallet on ${getChainLabel(ownerWallet.chainId)}`}
            >
              {ownerWallet.address.slice(0, 6)}…{ownerWallet.address.slice(-4)}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: "5px 10px", fontSize: "0.76rem" }}
              onClick={onDisconnectWallet}
            >
              Disconnect
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: "6px 11px", fontSize: "0.78rem" }}
            disabled={ownerWallet.status === "connecting"}
            onClick={onConnectWallet}
          >
            <Wallet size={14} aria-hidden="true" />
            <span>{ownerWallet.status === "connecting" ? "Connecting..." : "Connect Wallet"}</span>
          </button>
        )}

        <button
          type="button"
          className="icon-btn theme-toggle-btn"
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          aria-pressed={theme === "dark"}
          data-theme-state={theme}
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          onClick={onToggleTheme}
        >
          <span key={theme} className="theme-toggle-icon">
            {theme === "dark" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          </span>
        </button>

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
