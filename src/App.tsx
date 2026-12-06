import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Info } from "lucide-react";
import { isAddress } from "viem";
import { CELO_MAINNET_CHAIN_ID, getCorridorConfig } from "../shared/corridors.js";
import type { PayoutProposal } from "../shared/payoutAssistant.js";
import { evaluatePayoutPolicy } from "../shared/policy.js";
import type {
  ActiveSessionInfo,
  IdentityAttributionStatus,
  NetworkMode,
  PayoutActivityItem,
  PayoutDraft,
  PreparedPayoutSession,
  QuoteResult,
  SessionPermissionsConfig,
} from "../shared/types.js";
import { ActivityList } from "./components/ActivityList.js";
import { AltanaPasskeyCard } from "./components/AltanaPasskeyCard.js";
import { BatchPayoutPanel } from "./components/BatchPayoutPanel.js";
import { DeskSummaryCard } from "./components/DeskSummaryCard.js";
import { DocsPanel } from "./components/DocsPanel.js";
import { IdentityPanel } from "./components/IdentityPanel.js";
import { KpiStrip } from "./components/KpiStrip.js";
import { LandingPage } from "./components/LandingPage.js";
import { OwnerWalletCard } from "./components/OwnerWalletCard.js";
import { PayoutAssistantCard } from "./components/PayoutAssistantCard.js";
import { PayoutForm } from "./components/PayoutForm.js";
import { PermissionsPanel } from "./components/PermissionsPanel.js";
import { ReviewModal } from "./components/ReviewModal.js";
import { SetupSafetyPanel } from "./components/SetupSafetyPanel.js";
import { Sidebar, type NavSection } from "./components/Sidebar.js";
import { TopBar } from "./components/TopBar.js";
import {
  executePayout,
  fetchAuthSession,
  fetchFxPreview,
  fetchStatus,
  grantSession,
  logoutOwnerSession,
  persistPasskeySessionGrant,
  preparePayoutProposal,
  preparePayoutSession,
  registerAgentIdentity,
  requestAuthChallenge,
  requestFirmFxQuote,
  revokeSession,
  verifyAuthSignature,
} from "./lib/api.js";
import {
  connectAltanaPasskeyWallet,
  createAltanaPasskeyWallet,
  grantPreparedPasskeySession,
  type AltanaPasskeyState,
} from "./lib/altanaPasskey.js";
import {
  attachOwnerWalletListeners,
  connectReadOnlyOwnerWallet,
  ensureCeloMainnetNetwork,
  getInjectedProvider,
  type OwnerWalletState,
} from "./lib/ownerWallet.js";
import { parseRoute, routeToPath, type AppRoute } from "./lib/routes.js";
import {
  applyTheme,
  getInitialTheme,
  persistTheme,
  runThemeTransition,
  type ThemeMode,
} from "./lib/theme.js";

const PAGE_HEADERS: Record<NavSection, { title: string; subtitle: string }> = {
  desk: {
    title: "Your payout desk",
    subtitle:
      "Pay international freelancers from USD₮ to local stablecoins with owner-approved Altana session caps.",
  },
  activity: {
    title: "Activity & ledger",
    subtitle:
      "Inspect recorded payouts, transaction hashes, and verified Celo Mainnet settlement details.",
  },
  permissions: {
    title: "Agent permissions",
    subtitle:
      "Manage spend caps, contract allowlists, session expiry, and read-only owner wallet connection.",
  },
  identity: {
    title: "Identity & tags",
    subtitle:
      "Inspect ERC-8004 agent registration, Celo ERC-8021 transaction attribution, and Textile FX credentials.",
  },
  setup: {
    title: "Setup & safety",
    subtitle:
      "Review server-side environment boundaries, mainnet safety locks, and non-custodial key isolation.",
  },
  docs: {
    title: "Docs & user guide",
    subtitle:
      "Learn how Nera works and how to send single, AI-assisted, or batch CSV payouts on Celo.",
  },
};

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

  const [mode, setMode] = useState<NetworkMode>("celo-mainnet");
  const [deskTab, setDeskTab] = useState<"direct" | "copilot" | "batch">("direct");
  const [theme, setTheme] = useState<ThemeMode>(() => getInitialTheme());

  useEffect(() => {
    applyTheme(theme);
    persistTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    const next: ThemeMode = theme === "dark" ? "light" : "dark";
    runThemeTransition(next, () => {
      setTheme(next);
    });
  }, [theme]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  const handleCloseMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
    queueMicrotask(() => {
      mobileMenuBtnRef.current?.focus();
    });
  }, []);

  const [draft, setDraft] = useState<PayoutDraft>(() => ({
    id: `draft_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
    recipientName: "",
    recipientWallet: "",
    outsideTeamConfirmed: false,
    recipientConsentConfirmed: false,
    amountUsdt: "10",
    destinationCurrency: "cNGN",
    note: "",
    createdAt: new Date().toISOString(),
  }));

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
  const [lastPayoutResult, setLastPayoutResult] = useState<PayoutActivityItem | null>(null);
  const executeInFlightRef = useRef(false);

  const [assistBusy, setAssistBusy] = useState(false);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<PayoutProposal | null>(null);
  const [proposalApplied, setProposalApplied] = useState(false);

  const [ownerWallet, setOwnerWallet] = useState<OwnerWalletState>({ status: "disconnected" });
  const [authenticatedOwnerAddress, setAuthenticatedOwnerAddress] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [passkeyWallet, setPasskeyWallet] = useState<AltanaPasskeyState>({
    status: "disconnected",
    verifiedOwner: false,
  });
  const [preparedSession, setPreparedSession] = useState<PreparedPayoutSession | null>(null);
  const [preparingSession, setPreparingSession] = useState(false);
  const [grantingPasskey, setGrantingPasskey] = useState(false);
  const [prepareSessionError, setPrepareSessionError] = useState<string | null>(null);

  useEffect(() => {
    if (ownerWallet.status !== "connected") return;
    const provider = getInjectedProvider();
    if (!provider) return;
    return attachOwnerWalletListeners(provider, {
      onAccountChange: (address) => {
        if (!address) {
          setOwnerWallet({ status: "disconnected" });
        } else {
          setOwnerWallet((prev) => ({ ...prev, status: "connected", address, error: undefined }));
        }
      },
      onChainChange: (chainId) => {
        setOwnerWallet((prev) => ({ ...prev, chainId, error: undefined }));
      },
      onDisconnect: () => {
        setOwnerWallet({ status: "disconnected" });
      },
    });
  }, [ownerWallet.status]);

  const handleConnectWallet = async () => {
    setOwnerWallet((prev) => ({ ...prev, status: "connecting", error: undefined }));
    const provider = getInjectedProvider();
    const next = await connectReadOnlyOwnerWallet(provider);
    if (next.status === "connected" && next.chainId !== CELO_MAINNET_CHAIN_ID) {
      const switchedChainId = await ensureCeloMainnetNetwork(provider);
      if (switchedChainId) {
        setOwnerWallet({ ...next, chainId: switchedChainId });
        return;
      }
    }
    setOwnerWallet(next);
  };

  const handleDisconnectWallet = () => {
    setOwnerWallet({ status: "disconnected" });
  };

  useEffect(() => {
    void fetchAuthSession().then((auth) => {
      setAuthenticatedOwnerAddress(auth.authenticated ? auth.ownerAddress : null);
    });
  }, []);

  const handleSignInOwner = async () => {
    const provider = getInjectedProvider();
    if (!provider || ownerWallet.status !== "connected" || !ownerWallet.address) {
      setAuthError("Connect an EIP-1193 owner wallet before signing in.");
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const challenge = await requestAuthChallenge(ownerWallet.address);
      if (!challenge.ok) {
        setAuthError(challenge.error);
        return;
      }
      const signature = (await provider.request({
        method: "personal_sign",
        params: [challenge.message, ownerWallet.address],
      })) as string;
      const verified = await verifyAuthSignature({
        ownerAddress: challenge.ownerAddress,
        nonce: challenge.nonce,
        signature,
      });
      if (!verified.ok) {
        setAuthError(verified.error);
        return;
      }
      setAuthenticatedOwnerAddress(verified.ownerAddress);
      await refreshStatus();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Owner sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOutOwner = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await logoutOwnerSession();
      setAuthenticatedOwnerAddress(null);
      setActivities([]);
      await refreshStatus();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreatePasskey = async () => {
    setPasskeyWallet({ status: "connecting", verifiedOwner: false });
    setPrepareSessionError(null);
    const next = await createAltanaPasskeyWallet();
    setPasskeyWallet(next);
  };

  const handleConnectPasskey = async () => {
    setPasskeyWallet({ status: "connecting", verifiedOwner: false });
    setPrepareSessionError(null);
    const next = await connectAltanaPasskeyWallet();
    setPasskeyWallet(next);
  };

  const handleDisconnectPasskey = () => {
    setPasskeyWallet({ status: "disconnected", verifiedOwner: false });
    setPreparedSession(null);
    setPrepareSessionError(null);
  };

  const handlePrepareSession = async () => {
    if (passkeyWallet.status !== "connected" || !passkeyWallet.address) {
      setPrepareSessionError("Connect and verify your Altana passkey wallet first.");
      return;
    }
    setPreparingSession(true);
    setPrepareSessionError(null);
    try {
      const res = await preparePayoutSession({
        ownerWalletAddress: passkeyWallet.address,
        chainId: CELO_MAINNET_CHAIN_ID,
        destinationCurrency: draft.destinationCurrency,
        spendCapUsdt: permissions.spendCapUsdt,
        spendCapLocal: permissions.spendCapLocal,
        expiryHours: permissions.expiryHours,
      });
      if (!res.ok) {
        setPrepareSessionError(res.error);
        setPreparedSession(null);
      } else {
        setPreparedSession(res.prepared);
      }
    } catch (err) {
      setPrepareSessionError(
        err instanceof Error ? err.message : "Failed to prepare Nera payout session.",
      );
    } finally {
      setPreparingSession(false);
    }
  };

  const handleGrantPasskeySession = async () => {
    if (!preparedSession) return;
    setGrantingPasskey(true);
    setPrepareSessionError(null);
    try {
      const granted = await grantPreparedPasskeySession({
        mode,
        mainnetExecutionEnabled: identity.altana.mainnetExecutionEnabled,
        passkey: passkeyWallet,
        prepared: preparedSession,
      });
      if (!granted.ok) {
        setPrepareSessionError(granted.error);
        return;
      }
      const persisted = await persistPasskeySessionGrant({
        mode,
        destinationCurrency: draft.destinationCurrency,
        serialized: granted.serialized,
        grantTxHash: granted.grantTxHash,
        keyId: granted.keyId,
        spendCapUsdt: preparedSession.spendCapUsdt,
        spendCapLocal: preparedSession.spendCapLocal,
      });
      if (!persisted.ok) {
        setPrepareSessionError(persisted.error);
      } else {
        setSession(persisted.session);
      }
    } catch (err) {
      setPrepareSessionError(
        err instanceof Error ? err.message : "Failed to grant passkey session.",
      );
    } finally {
      setGrantingPasskey(false);
    }
  };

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
      // Unauthenticated Demo /api/status intentionally returns activities: [] for privacy;
      // preserve in-tab Demo payouts until the user signs in or signs out.
      if (data.ownerAddress) {
        setActivities(data.activities);
      }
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
    const numeric = Number(draft.amountUsdt);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setFirmQuoteError("Enter a USD₮ payout amount greater than 0 before requesting a firm quote.");
      return;
    }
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
          "Cross-border contractor payout agent using Textile FX corridors and Altana scoped sessions on Celo.",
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
        identity,
      }),
    [mode, draft, corridor, quote, permissions, session, identity],
  );

  const handleExecutePayout = async () => {
    if (executeInFlightRef.current) return;
    executeInFlightRef.current = true;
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
        setActivities((prev) =>
          authenticatedOwnerAddress
            ? res.activities
            : [res.item, ...prev.filter((a) => a.id !== res.item.id)],
        );
        setLastPayoutResult(res.item);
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
      executeInFlightRef.current = false;
      setExecutingPayout(false);
    }
  };

  const handlePrepareProposal = async (instruction: string) => {
    setAssistBusy(true);
    setAssistError(null);
    setProposalApplied(false);
    try {
      const res = await preparePayoutProposal({ mode, instruction });
      if (!res.ok) {
        setAssistError(res.error);
      } else {
        setProposal(res.proposal);
      }
    } catch (err) {
      setAssistError(err instanceof Error ? err.message : "Failed to prepare payout proposal.");
    } finally {
      setAssistBusy(false);
    }
  };

  const handleApplyProposal = () => {
    if (!proposal) return;
    const p = proposal.proposedDraft;
    setDraft((prev) => ({
      ...prev,
      id: `draft_${Date.now()}`,
      recipientName: p.recipientName || prev.recipientName,
      recipientWallet: p.recipientWallet || "",
      amountUsdt: p.amountUsdt || prev.amountUsdt,
      destinationCurrency: p.destinationCurrency ?? prev.destinationCurrency,
      note: p.note,
      outsideTeamConfirmed: false,
      recipientConsentConfirmed: false,
      createdAt: new Date().toISOString(),
    }));
    setProposalApplied(true);
    setExecuteError(null);
  };

  const handleDiscardProposal = () => {
    setProposal(null);
    setProposalApplied(false);
    setAssistError(null);
  };

  if (route.view === "landing") {
    return (
      <LandingPage
        onOpenDesk={(section = "desk") => navigate("desk", section)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />
    );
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
        activityCount={activities.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={handleCloseMobileMenu}
      />

      <div className="main-area">
        <TopBar
          activeSection={activeSection}
          mode={mode}
          onNavigateLanding={() => navigate("landing")}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          mobileMenuOpen={mobileMenuOpen}
          mobileMenuBtnRef={mobileMenuBtnRef}
          notifications={notifications}
          ownerWallet={ownerWallet}
          onConnectWallet={() => void handleConnectWallet()}
          onDisconnectWallet={handleDisconnectWallet}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />

        <main className="content-wrap">
          <div className="page-header">
            <div>
              <h1 className="page-title">{PAGE_HEADERS[activeSection].title}</h1>
              <p className="page-subtitle">{PAGE_HEADERS[activeSection].subtitle}</p>
            </div>
          </div>

          {(backendDisconnected || activeSection === "desk") && (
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
                    <strong>Demo Sandbox:</strong> Indicative FX rates are fetched live from Textile FX’s public Celo preview endpoint when online, while wallet permissions and payout execution remain <strong>simulated</strong>.
                  </span>
                ) : mode === "bsc-testnet" ? (
                  <span>
                    <strong>Testnet Rehearsal (BSC Testnet · 97):</strong> Verifies Textile + Altana integration mechanics and does not settle on Celo Mainnet (42220).
                  </span>
                ) : (
                  <span>
                    <strong>Celo Mainnet (42220):</strong> Real funds and real Textile FX settlements require <span className="mono">ENABLE_MAINNET_EXECUTION=true</span>, funded Altana wallet, live Textile API key, ERC-8004 identity, ERC-8021 attribution, and your explicit review modal confirmation.
                  </span>
                )}
              </div>
            </div>
          )}

          {activeSection === "desk" && (
            <KpiStrip
              mode={mode}
              permissions={permissions}
              session={session}
              awaitingReviewCount={awaitingReviewCount}
              stagedUsdt={draft.amountUsdt}
            />
          )}

          {activeSection === "setup" ? (
            <SetupSafetyPanel
              mode={mode}
              backendDisconnected={backendDisconnected}
              identity={identity}
              session={session}
              ownerWallet={ownerWallet}
            />
          ) : activeSection === "activity" ? (
            <ActivityList activities={activities} />
          ) : activeSection === "permissions" ? (
            <div className="col-stack">
              <AltanaPasskeyCard
                mode={mode}
                mainnetExecutionEnabled={identity.altana.mainnetExecutionEnabled}
                passkey={passkeyWallet}
                prepared={preparedSession}
                preparing={preparingSession}
                prepareError={prepareSessionError}
                grantingPasskey={grantingPasskey}
                onConnectPasskey={() => void handleConnectPasskey()}
                onCreatePasskey={() => void handleCreatePasskey()}
                onDisconnectPasskey={handleDisconnectPasskey}
                onPrepareSession={() => void handlePrepareSession()}
                onGrantPasskeySession={() => void handleGrantPasskeySession()}
              />
              <OwnerWalletCard
                mode={mode}
                wallet={ownerWallet}
                altanaWalletAddress={identity.altana.walletAddress}
                authenticatedOwnerAddress={authenticatedOwnerAddress}
                authBusy={authBusy}
                authError={authError}
                onConnect={() => void handleConnectWallet()}
                onDisconnect={handleDisconnectWallet}
                onSignIn={() => void handleSignInOwner()}
                onSignOut={() => void handleSignOutOwner()}
              />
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
            </div>
          ) : activeSection === "identity" ? (
            <IdentityPanel
              mode={mode}
              identity={identity}
              registering={registeringIdentity}
              registerError={identityError}
              onRegisterIdentity={() => void handleRegisterIdentity()}
            />
          ) : activeSection === "docs" ? (
            <DocsPanel onNavigateSection={(sec) => navigate("desk", sec)} />
          ) : (
            <div className="desk-grid">
              <div className="col-stack">
                <div className="desk-tabs" role="tablist" aria-label="Payout desk views">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === "direct"}
                    className={`desk-tab-btn ${deskTab === "direct" ? "active" : ""}`}
                    onClick={() => setDeskTab("direct")}
                  >
                    Direct Payout
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === "copilot"}
                    className={`desk-tab-btn ${deskTab === "copilot" ? "active" : ""}`}
                    onClick={() => setDeskTab("copilot")}
                  >
                    AI Copilot
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={deskTab === "batch"}
                    className={`desk-tab-btn ${deskTab === "batch" ? "active" : ""}`}
                    onClick={() => setDeskTab("batch")}
                  >
                    Batch CSV
                  </button>
                </div>

                {deskTab === "copilot" && (
                  <PayoutAssistantCard
                    mode={mode}
                    busy={assistBusy}
                    error={assistError}
                    proposal={proposal}
                    appliedToForm={proposalApplied}
                    policy={policy}
                    onPrepareProposal={(instruction) => void handlePrepareProposal(instruction)}
                    onApplyProposal={() => {
                      handleApplyProposal();
                      setDeskTab("direct");
                    }}
                    onDiscardProposal={handleDiscardProposal}
                    onOpenReview={() => {
                      setExecuteError(null);
                      setReviewOpen(true);
                    }}
                  />
                )}

                {deskTab === "direct" && (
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
                )}

                {deskTab === "batch" && (
                  <BatchPayoutPanel
                    mode={mode}
                    alwaysOpen
                    onLoadDraft={(nextDraft, openReview) => {
                      setDraft(nextDraft);
                      setProposalApplied(false);
                      setDeskTab("direct");
                      if (openReview) {
                        setExecuteError(null);
                        setReviewOpen(true);
                      }
                    }}
                  />
                )}

                {lastPayoutResult?.mode === "simulated" && (
                  <div
                    className="notice-banner"
                    role="status"
                    style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flex: "1 1 260px" }}>
                      <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                      <div>
                        <strong>Simulated Demo Payout Recorded ({lastPayoutResult.id}):</strong>{" "}
                        {lastPayoutResult.sellAmountDisplay} {lastPayoutResult.sellSymbol} →{" "}
                        {lastPayoutResult.buyAmountDisplay} {lastPayoutResult.buySymbol} for{" "}
                        {lastPayoutResult.recipientName}. No real funds moved and no transaction was
                        broadcast.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ whiteSpace: "nowrap" }}
                      onClick={() => navigate("desk", "activity")}
                    >
                      View in Activity &amp; Ledger
                    </button>
                  </div>
                )}
              </div>

              <div className="col-stack">
                <DeskSummaryCard
                  mode={mode}
                  policy={policy}
                  session={session}
                  identity={identity}
                  ownerWallet={ownerWallet}
                  activityCount={activities.length}
                  onSelectSection={(sec) => navigate("desk", sec)}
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
