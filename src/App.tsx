import { useCallback, useEffect, useMemo, useState } from "react";
import { Info, ShieldCheck } from "lucide-react";
import { isAddress } from "viem";
import { getCorridorConfig } from "../shared/corridors.js";
import { evaluatePayoutPolicy } from "../shared/policy.js";
import type {
  ActiveSessionInfo,
  IdentityAttributionStatus,
  NetworkMode,
  PayoutActivityItem,
  PayoutDraft,
  QuoteResult,
  SessionPermissionsConfig,
} from "../shared/types.js";
import { ActivityList } from "./components/ActivityList.js";
import { IdentityPanel } from "./components/IdentityPanel.js";
import { KpiStrip } from "./components/KpiStrip.js";
import { LandingPage } from "./components/LandingPage.js";
import { PayoutForm } from "./components/PayoutForm.js";
import { PermissionsPanel } from "./components/PermissionsPanel.js";
import { ReviewModal } from "./components/ReviewModal.js";
import { Sidebar, type NavSection } from "./components/Sidebar.js";
import { TopBar } from "./components/TopBar.js";
import { WorkflowSteps } from "./components/WorkflowSteps.js";
import {
  executePayout,
  fetchFxPreview,
  fetchStatus,
  grantSession,
  registerAgentIdentity,
  requestFirmFxQuote,
  revokeSession,
} from "./lib/api.js";
import { parseRoute, routeToPath, type AppRoute } from "./lib/routes.js";

const DEFAULT_IDENTITY: IdentityAttributionStatus = {
  erc8004: {
    status: "not_registered",
    registryAddress: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
    chainId: 42220,
  },
  attribution: {
    status: "not_configured",
  },
  textile: {
    hasLiveKey: false,
    hasTestKey: false,
    previewAvailable: true,
  },
  altana: {
    configured: false,
    mainnetExecutionEnabled: false,
  },
};

export function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== "undefined" ? parseRoute(window.location.pathname) : { view: "landing", section: "desk" },
  );

  const navigate = useCallback((view: "landing" | "desk", section: NavSection = "desk") => {
    const nextPath = routeToPath(view, section);
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      window.history.pushState(null, "", nextPath);
    }
    setRoute({ view, section });
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const [mode, setMode] = useState<NetworkMode>("demo");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [draft, setDraft] = useState<PayoutDraft>({
    id: "draft_1",
    recipientName: "",
    recipientWallet: "",
    outsideTeamConfirmed: false,
    recipientConsentConfirmed: false,
    amountUsdt: "10",
    destinationCurrency: "cNGN",
    note: "",
    createdAt: new Date().toISOString(),
  });

  const corridor = useMemo(
    () => getCorridorConfig(mode === "demo" ? "celo-mainnet" : mode, draft.destinationCurrency),
    [mode, draft.destinationCurrency],
  );

  const [permissions, setPermissions] = useState<SessionPermissionsConfig>(() => ({
    spendCapUsdt: "250",
    spendCapLocal: "400000",
    expiryHours: 24,
    allowedContracts: getCorridorConfig("celo-mainnet", "cNGN").settlementContracts,
    allowTokenApproval: true,
    allowSwapExecution: true,
    allowFreelancerTransfer: true,
  }));

  const [session, setSession] = useState<ActiveSessionInfo>({
    status: "ui_draft",
    allowedContracts: corridor.settlementContracts,
  });
  const [identity, setIdentity] = useState<IdentityAttributionStatus>(DEFAULT_IDENTITY);
  const [activities, setActivities] = useState<PayoutActivityItem[]>([]);

  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadingFirmQuote, setLoadingFirmQuote] = useState(false);
  const [firmQuoteError, setFirmQuoteError] = useState<string | null>(null);

  const [backendDisconnected, setBackendDisconnected] = useState(false);
  const [sessionBusy, setSessionBusy] = useState<"grant" | "revoke" | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [registeringIdentity, setRegisteringIdentity] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [executingPayout, setExecutingPayout] = useState(false);
  const [executeError, setExecuteError] = useState<string | null>(null);

  // Sync allowed settlement contracts when switching between demo/celo-mainnet and bsc-testnet
  useEffect(() => {
    const nextCorridor = getCorridorConfig(
      mode === "demo" ? "celo-mainnet" : mode,
      mode === "bsc-testnet" ? "cNGN" : draft.destinationCurrency,
    );
    setPermissions((prev) => ({
      ...prev,
      allowedContracts: nextCorridor.settlementContracts,
    }));
    if (mode === "bsc-testnet" && draft.destinationCurrency !== "cNGN") {
      setDraft((prev) => ({ ...prev, destinationCurrency: "cNGN" }));
    }
    setQuote(null);
    setFirmQuoteError(null);
  }, [mode, draft.destinationCurrency]);

  const refreshStatus = useCallback(async () => {
    try {
      const data = await fetchStatus(mode);
      setSession(data.session);
      setIdentity(data.identity);
      setActivities(data.activities);
      setBackendDisconnected(false);
    } catch {
      setBackendDisconnected(true);
    }
  }, [mode]);

  useEffect(() => {
    if (route.view !== "desk") return;
    void refreshStatus();
  }, [route.view, refreshStatus]);

  const refreshPreview = useCallback(async () => {
    if (route.view !== "desk") return;
    const numeric = Number(draft.amountUsdt);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setQuote(null);
      return;
    }
    setLoadingPreview(true);
    setFirmQuoteError(null);
    try {
      const res = await fetchFxPreview({
        mode,
        destinationCurrency: draft.destinationCurrency,
        amountUsdt: draft.amountUsdt,
      });
      setQuote(res.quote);
      setBackendDisconnected(false);
    } catch {
      setBackendDisconnected(true);
      setQuote(null);
    } finally {
      setLoadingPreview(false);
    }
  }, [route.view, mode, draft.destinationCurrency, draft.amountUsdt]);

  useEffect(() => {
    if (route.view !== "desk") return;
    const timer = setTimeout(() => {
      void refreshPreview();
    }, 350);
    return () => clearTimeout(timer);
  }, [route.view, refreshPreview]);

  const handleRequestFirmQuote = async () => {
    setLoadingFirmQuote(true);
    setFirmQuoteError(null);
    try {
      const res = await requestFirmFxQuote({
        mode,
        destinationCurrency: draft.destinationCurrency,
        amountUsdt: draft.amountUsdt,
      });
      if (!res.ok) {
        setFirmQuoteError(res.message);
      } else {
        setQuote(res.quote);
      }
    } catch (err) {
      setFirmQuoteError(err instanceof Error ? err.message : "Failed to request firm quote.");
    } finally {
      setLoadingFirmQuote(false);
    }
  };

  const handleGrantSession = async () => {
    setSessionBusy("grant");
    setSessionError(null);
    try {
      const res = await grantSession({
        mode,
        destinationCurrency: draft.destinationCurrency,
        permissions,
      });
      if (!res.ok) {
        setSessionError(res.error);
      } else {
        setSession(res.session);
        await refreshStatus();
      }
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Grant failed.");
    } finally {
      setSessionBusy(null);
    }
  };

  const handleRevokeSession = async () => {
    setSessionBusy("revoke");
    setSessionError(null);
    try {
      const res = await revokeSession(mode);
      if (!res.ok) {
        setSessionError(res.error);
      } else {
        await refreshStatus();
      }
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Revoke failed.");
    } finally {
      setSessionBusy(null);
    }
  };

  const handleRegisterIdentity = async () => {
    setRegisteringIdentity(true);
    setIdentityError(null);
    try {
      const res = await registerAgentIdentity({
        mode,
        name: "Nera Payout Agent",
        description:
          "Small-business cross-border freelancer payout agent using Textile FX corridors and Altana scoped sessions on Celo.",
        endpoint: window.location.origin,
      });
      if (!res.ok) {
        setIdentityError(res.error);
      } else {
        await refreshStatus();
      }
    } catch (err) {
      setIdentityError(err instanceof Error ? err.message : "ERC-8004 registration failed.");
    } finally {
      setRegisteringIdentity(false);
    }
  };

  const policy = useMemo(
    () =>
      evaluatePayoutPolicy({
        mode,
        draft,
        corridor,
        quote,
        permissions,
        session,
      }),
    [mode, draft, corridor, quote, permissions, session],
  );

  const handleExecutePayout = async () => {
    setExecutingPayout(true);
    setExecuteError(null);
    try {
      const res = await executePayout({
        mode,
        draft,
        quote,
        permissions,
        ownerApproved: true,
        idempotencyKey: quote?.rfqId ?? draft.id,
      });
      if (!res.ok) {
        setExecuteError(res.error);
        await refreshStatus();
      } else {
        setActivities(res.activities);
        setReviewOpen(false);
        setDraft((prev) => ({
          ...prev,
          id: `draft_${Date.now()}`,
          createdAt: new Date().toISOString(),
        }));
        await refreshStatus();
      }
    } catch (err) {
      setExecuteError(err instanceof Error ? err.message : "Payout execution failed.");
    } finally {
      setExecutingPayout(false);
    }
  };

  if (route.view === "landing") {
    return <LandingPage onOpenDesk={(section = "desk") => navigate("desk", section)} />;
  }

  const awaitingReviewCount =
    isAddress(draft.recipientWallet) && Number(draft.amountUsdt) > 0 ? 1 : 0;

  const notifications = [
    backendDisconnected
      ? "Nera API server (/api) is disconnected. Start both web & API with npm run dev."
      : `Connected to Nera API server (${mode} mode).`,
    quote?.mode === "live_preview"
      ? `Live Textile FX preview active for ${corridor.sellToken.symbol} → ${corridor.buyToken.symbol}.`
      : quote?.mode === "firm_quote"
        ? `Firm Textile FX quote ${quote.rfqId} locked.`
        : "No active Textile FX quote.",
    identity.altana.configured
      ? `Altana wallet configured (${identity.altana.walletAddress?.slice(0, 8)}...).`
      : "Altana wallet not configured (ALTANA_ADMIN_PRIVATE_KEY missing in .env).",
  ];

  const activeSection = route.section;

  return (
    <div className="app-shell">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => navigate("desk", sec)}
        onNavigateLanding={() => navigate("landing")}
        mode={mode}
        onChangeMode={setMode}
        session={session}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="main-area">
        <TopBar
          activeSection={activeSection}
          mode={mode}
          onNavigateLanding={() => navigate("landing")}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          notifications={notifications}
        />

        <main className="content-wrap">
          <div className="page-header">
            <div>
              <h1 className="page-title">Your payout desk</h1>
              <p className="page-subtitle">
                Pay international freelancers from USD₮ to local stablecoins with owner-approved Altana session caps.
              </p>
            </div>
          </div>

          <div className={`notice-banner ${mode !== "demo" && identity.altana.configured ? "live" : ""}`}>
            <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <div>
              {backendDisconnected ? (
                <span>
                  <strong>API Disconnected:</strong> Cannot reach <span className="mono">/api</span>. Run{" "}
                  <span className="mono">npm run dev</span> to start both Vite and the local server proxy.
                </span>
              ) : mode === "demo" ? (
                <span>
                  <strong>Prototype &amp; Demo Sandbox:</strong> Indicative FX rates are fetched live from Textile FX’s public Celo preview endpoint when online, while wallet permissions and payout execution remain <strong>simulated</strong> until you switch to BSC Testnet or Celo Mainnet with configured credentials.
                </span>
              ) : mode === "bsc-testnet" ? (
                <span>
                  <strong>Testnet Sandbox (BNB Chain Testnet · 97):</strong> Textile FX does not deploy on Celo Sepolia, so full Textile + Altana testnet execution runs on BSC Testnet (97). Testnet transactions verify integration mechanics and do not count for Celo mainnet judging.
                </span>
              ) : (
                <span>
                  <strong>Celo Mainnet (42220):</strong> Real funds and real Textile FX settlements require <span className="mono">ENABLE_MAINNET_EXECUTION=true</span>, funded Altana wallet, live Textile API key, and your explicit review modal confirmation.
                </span>
              )}
            </div>
          </div>

          <KpiStrip
            mode={mode}
            permissions={permissions}
            session={session}
            awaitingReviewCount={awaitingReviewCount}
            stagedUsdt={draft.amountUsdt}
          />

          {activeSection === "setup" ? (
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Environment &amp; safety boundaries</h2>
                  <p className="card-desc">
                    All credentials remain in server-side <span className="mono">.env</span> variables and are never exposed to the browser bundle.
                  </p>
                </div>
                <span className="pill pill-mint">
                  <ShieldCheck size={13} />
                  Non-Custodial &amp; Deterministic
                </span>
              </div>
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key mono">NERA_NETWORK_MODE</span>
                  <span className="kv-val mono">demo | bsc-testnet | celo-mainnet</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key mono">ENABLE_MAINNET_EXECUTION</span>
                  <span className="kv-val mono">Must be "true" to broadcast Celo mainnet txs</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key mono">TEXTILE_TEST_API_KEY / TEXTILE_API_KEY</span>
                  <span className="kv-val">Server-side Textile FX v2 bearer keys (with includeAttribution=false)</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key mono">ALTANA_ADMIN_PRIVATE_KEY / ALTANA_SESSION_PRIVATE_KEY</span>
                  <span className="kv-val">Owner admin key &amp; scoped session key kept exclusively on server</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key mono">CELO_ATTRIBUTION_CODE / GITHUB_REPO_SLUG</span>
                  <span className="kv-val">Assigned Celo ERC-8021 code verified against repo slug</span>
                </div>
              </div>
            </section>
          ) : activeSection === "activity" ? (
            <ActivityList activities={activities} />
          ) : activeSection === "permissions" ? (
            <PermissionsPanel
              mode={mode}
              corridor={corridor}
              permissions={permissions}
              onChangePermissions={setPermissions}
              session={session}
              granting={sessionBusy === "grant"}
              revoking={sessionBusy === "revoke"}
              actionError={sessionError}
              onGrantSession={() => void handleGrantSession()}
              onRevokeSession={() => void handleRevokeSession()}
            />
          ) : activeSection === "identity" ? (
            <IdentityPanel
              mode={mode}
              identity={identity}
              registering={registeringIdentity}
              registerError={identityError}
              onRegisterIdentity={() => void handleRegisterIdentity()}
            />
          ) : (
            <div className="desk-grid">
              <div className="col-stack">
                <PayoutForm
                  mode={mode}
                  draft={draft}
                  onChangeDraft={setDraft}
                  corridor={corridor}
                  quote={quote}
                  loadingPreview={loadingPreview}
                  loadingFirmQuote={loadingFirmQuote}
                  firmQuoteError={firmQuoteError}
                  hasFirmKey={
                    mode === "bsc-testnet"
                      ? identity.textile.hasTestKey
                      : identity.textile.hasLiveKey
                  }
                  hasWallet={identity.altana.configured}
                  onRefreshPreview={() => void refreshPreview()}
                  onRequestFirmQuote={() => void handleRequestFirmQuote()}
                  onOpenReview={() => {
                    setExecuteError(null);
                    setReviewOpen(true);
                  }}
                />

                <WorkflowSteps
                  mode={mode}
                  quote={quote}
                  session={session}
                  activities={activities}
                />

                <ActivityList activities={activities} />
              </div>

              <div className="col-stack">
                <PermissionsPanel
                  mode={mode}
                  corridor={corridor}
                  permissions={permissions}
                  onChangePermissions={setPermissions}
                  session={session}
                  granting={sessionBusy === "grant"}
                  revoking={sessionBusy === "revoke"}
                  actionError={sessionError}
                  onGrantSession={() => void handleGrantSession()}
                  onRevokeSession={() => void handleRevokeSession()}
                />

                <IdentityPanel
                  mode={mode}
                  identity={identity}
                  registering={registeringIdentity}
                  registerError={identityError}
                  onRegisterIdentity={() => void handleRegisterIdentity()}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      <ReviewModal
        key={`${draft.id}-${quote?.rfqId ?? "preview"}-${mode}-${reviewOpen ? "open" : "closed"}`}
        open={reviewOpen}
        mode={mode}
        draft={draft}
        corridor={corridor}
        quote={quote}
        permissions={permissions}
        session={session}
        policy={policy}
        submitting={executingPayout}
        error={executeError}
        onClose={() => setReviewOpen(false)}
        onConfirmExecute={() => void handleExecutePayout()}
      />
    </div>
  );
}

export default App;
