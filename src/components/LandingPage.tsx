import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Globe2,
  Lock,
  Menu,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { BrandMark } from "./BrandMark.js";
import type { ThemeMode } from "../lib/theme.js";
import type { NavSection } from "./Sidebar.js";
import freelancerStudioImg from "../assets/freelancer-studio.jpg";
import ownerReviewImg from "../assets/owner-review.jpg";
import {
  CORRIDOR_BOUNDARY_NOTE,
  HERO_SAMPLE_PREVIEWS,
  SUPPORTED_CORRIDOR_GROUPS,
} from "../lib/corridorCatalog.js";

gsap.registerPlugin(ScrollTrigger);

interface LandingPageProps {
  onOpenDesk: (section?: NavSection) => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

const FLOW_STEPS = [
  {
    step: "Step 1",
    icon: SlidersHorizontal,
    title: "Enter recipient and amount",
    description:
      "Add the contractor’s wallet address, USD₮ amount, and target local stablecoin, with outside-team and consent checkboxes.",
    meta: "Direct contractor payouts, no milestones",
  },
  {
    step: "Step 2",
    icon: Clock,
    title: "Review quote and limits",
    description:
      "Check the Textile FX rate, bps fee, expected local payout, and expiry beside your spend cap, allowed contracts, and session timer.",
    meta: "Previews are labeled separately from firm quotes",
  },
  {
    step: "Step 3",
    icon: CheckCircle2,
    title: "Approve before sending",
    description:
      "Inspect recipient, assets, spend cap, and attribution tags in one confirmation modal. Nothing moves without your approval.",
    meta: "Demo Sandbox simulates locally with no funds sent",
  },
];

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function LandingPage({
  onOpenDesk,
  theme = "light",
  onToggleTheme,
}: LandingPageProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const previewBodyRef = useRef<HTMLDivElement | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);

  const activePreview = HERO_SAMPLE_PREVIEWS[previewIndex] ?? HERO_SAMPLE_PREVIEWS[0];

  useEffect(() => {
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".hero-stagger", {
          y: 12,
          duration: 0.44,
          stagger: 0.06,
          ease: "power2.out",
          clearProps: "transform",
        });

        gsap.from(".hero-preview-animate", {
          y: 14,
          duration: 0.5,
          delay: 0.08,
          ease: "power2.out",
          clearProps: "transform",
        });

        gsap.utils.toArray<HTMLElement>("[data-reveal-group]").forEach((group) => {
          const items = group.querySelectorAll<HTMLElement>("[data-reveal-item]");
          if (!items.length) return;
          gsap.from(items, {
            y: 12,
            duration: 0.42,
            stagger: 0.05,
            ease: "power2.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: group,
              start: "top 92%",
              once: true,
            },
          });
        });

        ScrollTrigger.refresh();
      });
    }, rootRef);

    return () => {
      ctx.revert();
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !previewBodyRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tween = gsap.fromTo(
      previewBodyRef.current,
      { y: 5 },
      { y: 0, duration: 0.22, ease: "power2.out", clearProps: "transform" },
    );
    return () => {
      tween.kill();
    };
  }, [previewIndex]);

  const handleOpenSection = (section: NavSection) => {
    setMobileMenuOpen(false);
    onOpenDesk(section);
  };

  return (
    <div id="top" ref={rootRef} className="landing-page">
      <header className="landing-header">
        <div className="landing-container landing-nav">
          <a href="#top" className="landing-brand-link" aria-label="Nera home">
            <BrandMark size={30} />
            <span className="landing-wordmark">Nera</span>
          </a>

          <nav className="landing-nav-links" aria-label="Landing sections">
            <a href="#how-it-works">How it works</a>
            <a href="#controls">Controls</a>
            <a href="#corridors">Corridors</a>
            <a href="#status">Status</a>
          </nav>

          <div className="landing-nav-actions">
            {onToggleTheme && (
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
                  {theme === "dark" ? (
                    <Sun size={16} aria-hidden="true" />
                  ) : (
                    <Moon size={16} aria-hidden="true" />
                  )}
                </span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleOpenSection("desk")}
            >
              Open payout desk
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="landing-mobile-toggle"
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-nav"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="landing-mobile-nav"
            className="landing-mobile-drawer"
            aria-label="Mobile navigation"
          >
            <div className="landing-container landing-mobile-drawer-inner">
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>
                How it works
              </a>
              <a href="#controls" onClick={() => setMobileMenuOpen(false)}>
                Owner controls
              </a>
              <a href="#corridors" onClick={() => setMobileMenuOpen(false)}>
                Supported corridors
              </a>
              <a href="#status" onClick={() => setMobileMenuOpen(false)}>
                Current status
              </a>
            </div>
          </nav>
        )}
      </header>

      <main>
        {/* Instant-clarity Hero */}
        <section className="landing-hero">
          <div className="landing-container">
            <div className="landing-hero-intro">
              <h1 className="landing-h1 hero-stagger">
                Pay global freelancers in local stablecoins, <em>with your rules first.</em>
              </h1>

              <p className="landing-lead hero-stagger">
                A small-business payout desk to plan USD₮ transfers into local stablecoins through
                Textile FX, bounded by Altana spend caps and your explicit approval.
              </p>

              <div className="landing-cta-row hero-stagger">
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => handleOpenSection("desk")}
                >
                  Open payout desk
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
                <a href="#how-it-works" className="btn btn-secondary btn-lg">
                  How it works
                </a>
              </div>
            </div>

            {/* Dual showcase: Nera Payout Desk + Lively Freelancer Photography */}
            <div className="hero-preview-animate hero-stage-plinth">
              <div className="hero-stage-split">
                <div className="desk-preview-frame" aria-label="Nera payout desk preview">
                  <div className="desk-preview-chrome">
                    <div className="desk-preview-chrome-left">
                      <span className="mono desk-preview-path">Nera Payout Desk</span>
                      <span className="pill pill-amber">Sample UI Preview</span>
                    </div>

                    <div
                      className="desk-preview-tabs"
                      role="tablist"
                      aria-label="Sample corridor preview"
                    >
                      {HERO_SAMPLE_PREVIEWS.map((item, idx) => (
                        <button
                          key={item.currency}
                          type="button"
                          role="tab"
                          aria-selected={previewIndex === idx}
                          className={`desk-preview-tab ${previewIndex === idx ? "active" : ""}`}
                          onClick={() => setPreviewIndex(idx)}
                        >
                          {item.currency}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div ref={previewBodyRef} className="desk-preview-single">
                    <div className="desk-preview-card-head">
                      <div>
                        <span className="desk-preview-kicker">PLANNED CONTRACTOR PAYOUT</span>
                        <strong className="desk-preview-title">
                          {activePreview.freelancerName}
                        </strong>
                        <span className="desk-preview-sub">{activePreview.freelancerRegion}</span>
                      </div>
                      <span className="mono desk-preview-wallet">{activePreview.walletMasked}</span>
                    </div>

                    <div className="desk-preview-corridor">
                      <div className="desk-preview-leg">
                        <span className="desk-preview-leg-label">Send (Celo)</span>
                        <span className="desk-preview-amount">
                          {activePreview.amountUsdt} USD₮
                        </span>
                      </div>
                      <span className="desk-preview-arrow" aria-hidden="true">
                        <ArrowRight size={14} />
                      </span>
                      <div className="desk-preview-leg desk-preview-leg-right">
                        <span className="desk-preview-leg-label">Illustrative receive</span>
                        <span className="desk-preview-amount">{activePreview.sampleOutput}</span>
                      </div>
                    </div>

                    <div className="desk-preview-rate-note">
                      <span className="mono">{activePreview.sampleRate}</span>
                      <span>Sample figures only; request live quote in desk</span>
                    </div>

                    <div className="desk-preview-cap-block">
                      <div className="desk-preview-cap-top">
                        <span>Daily spend cap</span>
                        <span className="mono">
                          {activePreview.amountUsdt} of {activePreview.dailyCapUsdt} USD₮
                        </span>
                      </div>
                      <div className="desk-preview-meter" aria-hidden="true">
                        <span style={{ width: `${activePreview.capPercent}%` }} />
                      </div>
                    </div>

                    <div className="desk-preview-guards">
                      <div className="desk-preview-guard">
                        <span>Allowlisted contracts</span>
                        <span className="mono">LimitOrderReactor, VaultExecutor</span>
                      </div>
                      <div className="desk-preview-guard">
                        <span>Owner sign-off</span>
                        <span className="pill pill-mint">Approval required before send</span>
                      </div>
                    </div>

                    <div className="desk-preview-actions-row">
                      <span className="desk-preview-status">Demo Sandbox simulated by default</span>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => handleOpenSection("desk")}
                      >
                        Try in desk
                        <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                <figure className="hero-photo-card">
                  <img
                    src={freelancerStudioImg}
                    alt="Remote team and freelancers collaborating with laptops at a wooden table"
                  />
                  <figcaption className="hero-photo-caption">
                    <strong>Paid directly in local stablecoins</strong>
                    <span>
                      Skip multi-day wire spreads without giving automated accounts unrestricted
                      wallet access.
                    </span>
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        {/* How it works & Owner Controls */}
        <section id="how-it-works" className="landing-section landing-section-alt">
          <div className="landing-container" data-reveal-group>
            <div className="landing-section-head" data-reveal-item>
              <span className="landing-eyebrow">HOW IT WORKS</span>
              <h2 className="landing-h2">Three steps before any funds move</h2>
            </div>

            <div className="landing-flow-grid">
              {FLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <article key={item.step} className="card landing-step-card" data-reveal-item>
                    <div className="landing-step-top">
                      <span className="landing-step-number mono">{item.step}</span>
                      <span className="landing-icon-box" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.description}</p>
                    <div className="landing-step-meta">{item.meta}</div>
                  </article>
                );
              })}
            </div>

            <div id="controls" className="card landing-controls-strip" data-reveal-item>
              <div className="landing-controls-strip-copy">
                <div className="landing-controls-strip-head">
                  <ShieldCheck size={18} aria-hidden="true" />
                  <h3>Owner spend caps, allowlists, and revocable sessions</h3>
                </div>
                <p>
                  Set daily USD₮ limits, restrict execution to Textile FX settlement reactors, and
                  expire or revoke agent sessions in one click. Without server credentials, checks
                  run as local desk drafts; when Altana is configured, limits enforce onchain.
                </p>
                <div className="landing-control-tags">
                  <span className="pill pill-amber">UI Draft Only in Demo Sandbox</span>
                  <span className="pill pill-mint">Enforced Onchain via Altana when configured</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => handleOpenSection("permissions")}
              >
                Open permissions
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        {/* Verified Corridors + Owner Status Card */}
        <section id="corridors" className="landing-section">
          <div className="landing-container" data-reveal-group>
            <div className="landing-bottom-grid">
              <div className="landing-corridors-col" data-reveal-item>
                <div className="landing-section-head">
                  <span className="landing-eyebrow">SUPPORTED CORRIDORS</span>
                  <h2 className="landing-h2">Verified Textile FX routes</h2>
                  <p className="landing-section-sub">
                    Only destinations wired to verified settlement contracts in configuration are
                    available.
                  </p>
                </div>

                <div className="landing-corridors-stack">
                  {SUPPORTED_CORRIDOR_GROUPS.map((group) => (
                    <article key={group.id} className="card landing-corridor-card">
                      <div className="landing-corridor-head">
                        <div>
                          <span className="landing-corridor-chain mono">
                            Chain ID {group.chainId}
                          </span>
                          <h3>{group.chainName}</h3>
                        </div>
                        <span className="pill pill-muted">{group.feeBps} bps fee</span>
                      </div>

                      <div
                        className="landing-token-grid"
                        aria-label={`${group.chainName} destination tokens`}
                      >
                        {group.buyTokens.map((token) => (
                          <div key={token.symbol} className="landing-token-chip">
                            <strong>
                              {group.sellToken.symbol} → {token.symbol}
                            </strong>
                            <span>
                              {token.name}, {token.decimals} dec
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="landing-contracts-row">
                        {group.settlementContracts.map((contract) => (
                          <span key={contract.address} className="landing-contract-pill">
                            <span>{contract.label}</span>
                            <code className="mono">{shortAddress(contract.address)}</code>
                          </span>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>

                <div className="landing-corridor-note">
                  <Globe2 size={16} aria-hidden="true" />
                  <p>{CORRIDOR_BOUNDARY_NOTE.message}</p>
                </div>
              </div>

              <div id="status" className="landing-status-col" data-reveal-item>
                <div className="landing-state-panel">
                  <figure className="landing-status-photo">
                    <img
                      src={ownerReviewImg}
                      alt="Business operator holding a laptop in a modern office"
                      loading="lazy"
                    />
                  </figure>

                  <div className="landing-status-body">
                    <span className="landing-eyebrow-dark">PROTOTYPE STATUS</span>
                    <h2 className="landing-h2-dark">What is simulated vs. live today</h2>

                    <div className="landing-status-list">
                      <div className="landing-status-row">
                        <span className="pill pill-amber">Simulated</span>
                        <div>
                          <strong>Demo Sandbox payouts</strong>
                          <p>Runs locally with simulated balances and zero transaction broadcasts.</p>
                        </div>
                      </div>

                      <div className="landing-status-row">
                        <span className="pill pill-mint">Public read-only</span>
                        <div>
                          <strong>Textile FX quote previews</strong>
                          <p>
                            Fetches indicative quotes when the backend runs, separated from firm
                            quotes.
                          </p>
                        </div>
                      </div>

                      <div className="landing-status-row">
                        <span className="pill pill-muted">Unconfigured</span>
                        <div>
                          <strong>Altana, ERC-8004 &amp; mainnet send</strong>
                          <p>
                            Requires server environment credentials, mainnet opt-in, and explicit
                            owner sign-off.
                          </p>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-mint-solid btn-lg landing-status-cta"
                      onClick={() => handleOpenSection("desk")}
                    >
                      Open payout desk
                      <ArrowRight size={17} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container">
          <div className="landing-footer-grid">
            <div className="landing-footer-brand-col">
              <div className="landing-footer-brand">
                <BrandMark size={28} />
                <div className="landing-wordmark">Nera</div>
              </div>
              <p className="landing-footer-desc">
                Small-business cross-border freelancer payout desk for USD₮-to-local stablecoin
                transfers with Textile FX quotes and owner-bounded Altana permissions.
              </p>
            </div>

            <div className="landing-footer-col">
              <h3>Overview</h3>
              <ul>
                <li>
                  <a href="#how-it-works">How it works</a>
                </li>
                <li>
                  <a href="#controls">Owner controls</a>
                </li>
                <li>
                  <a href="#corridors">Supported corridors</a>
                </li>
                <li>
                  <a href="#status">Prototype status</a>
                </li>
              </ul>
            </div>

            <div className="landing-footer-col">
              <h3>Workspace</h3>
              <ul>
                <li>
                  <a
                    href="/desk"
                    onClick={(e) => {
                      e.preventDefault();
                      handleOpenSection("desk");
                    }}
                  >
                    Open payout desk
                  </a>
                </li>
                <li>
                  <a
                    href="/desk/activity"
                    onClick={(e) => {
                      e.preventDefault();
                      handleOpenSection("activity");
                    }}
                  >
                    Payout activity
                  </a>
                </li>
                <li>
                  <a
                    href="/desk/permissions"
                    onClick={(e) => {
                      e.preventDefault();
                      handleOpenSection("permissions");
                    }}
                  >
                    Agent permissions
                  </a>
                </li>
                <li>
                  <a
                    href="/desk/setup"
                    onClick={(e) => {
                      e.preventDefault();
                      handleOpenSection("setup");
                    }}
                  >
                    Setup &amp; safety
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="landing-footer-bottom">
            <p>
              Demo Sandbox simulates payouts locally without moving real funds. Live Altana
              sessions, ERC-8004 registration, and mainnet execution require server configuration.
            </p>
            <span>
              <Lock size={13} aria-hidden="true" /> Demo-safe by default
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
