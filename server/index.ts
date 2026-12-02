import dotenv from "dotenv";
import cors from "cors";
import express from "express";

if (!process.env.VITEST) {
  dotenv.config();
  dotenv.config({ path: ".env.local", override: false });
}
import { getCorridorConfig, formatTokenAmount } from "../shared/corridors.js";
import { parsePayoutInstruction } from "../shared/payoutAssistant.js";
import { evaluatePayoutPolicy } from "../shared/policy.js";
import type {
  CorridorCurrencyCode,
  NetworkMode,
  PayoutActivityItem,
  PayoutDraft,
  QuoteResult,
  SessionPermissionsConfig,
} from "../shared/types.js";
import {
  deriveAuthorizedSessionPermissions,
  executeOnchainPayout,
  getPublicReadinessStatus,
  getWalletAndIdentityStatus,
  grantOnchainSession,
  prepareNeraPayoutSession,
  registerOnchainErc8004Identity,
  revokeOnchainSession,
  verifyAndPersistTenantPasskeySessionGrant,
} from "./altana.js";
import {
  attachOwnerAuth,
  clearSessionCookie,
  issueAuthChallenge,
  requireCsrf,
  requireOwnerAuth,
  revokeOwnerSessionFromRequest,
  setSessionCookie,
  verifyOwnerSignatureAndCreateSession,
  type AuthenticatedRequest,
} from "./auth.js";
import { hasDurableDatabase } from "./db.js";
import {
  acquirePayoutLock,
  appendTenantActivity,
  DEMO_SANDBOX_OWNER,
  findTenantDuplicateActivity,
  getTenantSession,
  listTenantActivities,
  releasePayoutLock,
} from "./state.js";
import {
  fetchTextilePreview,
  requestTextileFirmQuote,
  resolveAndValidateTenantFirmQuote,
} from "./textile.js";

const app = express();
app.use(
  cors({
    origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/],
    credentials: true,
  }),
);
app.use(express.json({ limit: "256kb" }));
app.use(attachOwnerAuth);

function requireDurableStorageForLiveMode(mode: NetworkMode, res: express.Response): boolean {
  if (process.env.VERCEL && mode !== "demo" && !hasDurableDatabase()) {
    res.status(503).json({
      ok: false,
      code: "durable_db_required",
      error: "Durable Postgres storage (DATABASE_URL) is required on Vercel for live operations.",
    });
    return false;
  }
  return true;
}

function parseMode(raw: unknown): NetworkMode {
  if (raw === "bsc-testnet" || raw === "celo-mainnet") return raw;
  return "demo";
}

function parseCurrency(raw: unknown): CorridorCurrencyCode {
  if (
    raw === "cNGN" ||
    raw === "IDRX" ||
    raw === "wBRL" ||
    raw === "wARS" ||
    raw === "wMXN" ||
    raw === "wCOP"
  ) {
    return raw;
  }
  return "cNGN";
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    defaultMode: parseMode(process.env.NERA_NETWORK_MODE),
    durableDatabaseConfigured: hasDurableDatabase(),
    timestamp: new Date().toISOString(),
  });
});

app.get("/api/auth/session", (req: AuthenticatedRequest, res) => {
  if (!req.ownerAuth) {
    res.json({
      authenticated: false,
      ownerAddress: null,
      csrfToken: null,
      expiresAtMs: null,
    });
    return;
  }
  res.json({
    authenticated: true,
    ownerAddress: req.ownerAuth.ownerAddress,
    csrfToken: req.ownerAuth.csrfToken,
    expiresAtMs: req.ownerAuth.expiresAtMs,
  });
});

app.post("/api/auth/challenge", async (req, res) => {
  const ownerAddress = String(req.body?.ownerAddress ?? "").trim();
  try {
    const challenge = await issueAuthChallenge({
      ownerAddress,
      host: req.headers.host,
    });
    res.json({ ok: true, ...challenge });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : "Failed to issue authentication challenge.",
    });
  }
});

app.post("/api/auth/verify", async (req, res) => {
  const ownerAddress = String(req.body?.ownerAddress ?? "").trim();
  const nonce = String(req.body?.nonce ?? "").trim();
  const signature = String(req.body?.signature ?? "").trim();
  try {
    const session = await verifyOwnerSignatureAndCreateSession({
      ownerAddress,
      nonce,
      signature,
    });
    setSessionCookie(req, res, session);
    res.json({
      ok: true,
      authenticated: true,
      ownerAddress: session.ownerAddress,
      csrfToken: session.csrfToken,
      expiresAtMs: session.expiresAtMs,
    });
  } catch (err) {
    res.status(401).json({
      ok: false,
      error: err instanceof Error ? err.message : "Owner signature verification failed.",
    });
  }
});

app.post("/api/auth/logout", requireOwnerAuth, requireCsrf, async (req, res) => {
  await revokeOwnerSessionFromRequest(req);
  clearSessionCookie(req, res);
  res.json({ ok: true, authenticated: false });
});

app.get("/api/status", async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.query.mode ?? process.env.NERA_NETWORK_MODE);
  if (mode !== "demo" && !req.ownerAuth) {
    res.status(401).json({
      ok: false,
      code: "OWNER_AUTH_REQUIRED",
      error: "Owner authentication is required to inspect live business wallet, session, and payout state.",
    });
    return;
  }

  // Unauthenticated callers in Demo mode receive only non-sensitive app readiness
  // and an empty activities list; never expose stored recipient, wallet, or tx data.
  if (!req.ownerAuth) {
    const publicStatus = getPublicReadinessStatus("demo");
    res.json({
      mode: "demo",
      ownerAddress: null,
      ...publicStatus,
      activities: [],
    });
    return;
  }

  const ownerScope = req.ownerAuth.ownerAddress;
  const [status, activities] = await Promise.all([
    getWalletAndIdentityStatus(mode, ownerScope),
    listTenantActivities(ownerScope),
  ]);
  res.json({
    mode,
    ownerAddress: ownerScope,
    ...status,
    activities,
  });
});

app.post("/api/fx/preview", async (req, res) => {
  const mode = parseMode(req.body?.mode);
  const currency = parseCurrency(req.body?.destinationCurrency);
  const amountUsdt = String(req.body?.amountUsdt ?? "0");
  // In demo mode, still query real Celo Mainnet Textile FX indicative rates (read-only, no tx)
  const previewMode: NetworkMode = mode === "demo" ? "celo-mainnet" : mode;
  const corridor = getCorridorConfig(previewMode, currency);
  const quote = await fetchTextilePreview({ corridor, amountUsdt });
  res.json({ corridor, quote });
});

app.post("/api/fx/quote", requireOwnerAuth, requireCsrf, async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.body?.mode);
  if (mode === "demo") {
    res.status(400).json({
      ok: false,
      code: "demo_mode",
      message: "Switch to BSC Testnet or Celo Mainnet to lock a firm Textile FX quote.",
    });
    return;
  }
  if (!requireDurableStorageForLiveMode(mode, res)) {
    return;
  }
  if (mode === "celo-mainnet" && process.env.ENABLE_MAINNET_EXECUTION !== "true") {
    res.status(403).json({
      ok: false,
      code: "mainnet_disabled",
      message: "Mainnet firm quoting is disabled until ENABLE_MAINNET_EXECUTION=true in .env.",
    });
    return;
  }

  const ownerAddress = req.ownerAuth!.ownerAddress;
  const currency = parseCurrency(req.body?.destinationCurrency);
  const amountUsdt = String(req.body?.amountUsdt ?? "0");
  const corridor = getCorridorConfig(mode, currency);
  const status = await getWalletAndIdentityStatus(mode, ownerAddress);
  const taker = status.session.walletAddress;

  if (!taker) {
    res.status(400).json({
      ok: false,
      code: "wallet_not_configured",
      message: "ALTANA_ADMIN_PRIVATE_KEY must be configured on the server to bind a firm Textile quote to your Altana wallet.",
    });
    return;
  }

  const firm = await requestTextileFirmQuote({ corridor, amountUsdt, taker, ownerAddress });
  if (!firm.ok) {
    res.status(firm.code === "missing_api_key" ? 412 : 400).json(firm);
    return;
  }
  res.json({ ok: true, corridor, quote: firm.quote });
});

app.post("/api/wallet/prepare-session", requireOwnerAuth, requireCsrf, (req: AuthenticatedRequest, res) => {
  const destinationCurrency = parseCurrency(req.body?.destinationCurrency);
  const ownerWalletAddress = String(req.body?.ownerWalletAddress ?? "");
  const chainId = Number(req.body?.chainId);
  const spendCapUsdt = String(req.body?.spendCapUsdt ?? "0");
  const spendCapLocal = String(req.body?.spendCapLocal ?? "0");
  const expiryHours = Number(req.body?.expiryHours ?? 0);
  const spoofedPermissions =
    req.body?.permissions ?? req.body?.calls ?? req.body?.allowedContracts;

  const result = prepareNeraPayoutSession({
    ownerWalletAddress,
    chainId,
    destinationCurrency,
    spendCapUsdt,
    spendCapLocal,
    expiryHours,
    spoofedPermissions,
  });

  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post("/api/wallet/persist-passkey-session", requireOwnerAuth, requireCsrf, async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.body?.mode);
  if (!requireDurableStorageForLiveMode(mode, res)) {
    return;
  }
  const destinationCurrency = parseCurrency(req.body?.destinationCurrency);
  const serialized = req.body?.serialized;
  if (!serialized || typeof serialized !== "object") {
    res.status(400).json({ ok: false, error: "serialized session payload is required." });
    return;
  }
  const result = await verifyAndPersistTenantPasskeySessionGrant({
    mode,
    destinationCurrency,
    serialized,
    grantTxHash: req.body?.grantTxHash,
    keyId: req.body?.keyId,
    spendCapUsdt: String(req.body?.spendCapUsdt ?? "0"),
    spendCapLocal: String(req.body?.spendCapLocal ?? "0"),
    ownerAddress: req.ownerAuth!.ownerAddress,
  });
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post("/api/wallet/grant-session", requireOwnerAuth, requireCsrf, async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.body?.mode);
  if (!requireDurableStorageForLiveMode(mode, res)) {
    return;
  }
  const destinationCurrency = parseCurrency(req.body?.destinationCurrency);
  const permissions = req.body?.permissions as SessionPermissionsConfig | undefined;
  if (!permissions) {
    res.status(400).json({ ok: false, error: "permissions payload is required." });
    return;
  }
  const result = await grantOnchainSession({
    mode,
    destinationCurrency,
    permissions,
    ownerAddress: req.ownerAuth!.ownerAddress,
  });
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post("/api/wallet/revoke-session", requireOwnerAuth, requireCsrf, async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.body?.mode);
  if (!requireDurableStorageForLiveMode(mode, res)) {
    return;
  }
  const result = await revokeOnchainSession(mode, req.ownerAuth!.ownerAddress);
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

app.post("/api/identity/register", requireOwnerAuth, requireCsrf, async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.body?.mode);
  if (!requireDurableStorageForLiveMode(mode, res)) {
    return;
  }
  const name = String(req.body?.name || "Nera Payout Agent");
  const description = String(
    req.body?.description ||
      "Non-custodial small-business cross-border freelancer payout agent on Celo using Textile FX and Altana session keys.",
  );
  const endpoint = String(req.body?.endpoint || "");
  const result = await registerOnchainErc8004Identity({
    mode,
    name,
    description,
    endpoint,
    ownerAddress: req.ownerAuth!.ownerAddress,
  });
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

export { app };

app.post("/api/payout/assist", (req, res) => {
  const mode = parseMode(req.body?.mode);
  if (mode !== "demo") {
    res.status(400).json({
      ok: false,
      error: "Assisted payout preparation is restricted to Demo Sandbox mode.",
    });
    return;
  }

  const instruction = typeof req.body?.instruction === "string" ? req.body.instruction : "";
  if (!instruction.trim()) {
    res.status(400).json({
      ok: false,
      error: "Describe the payout you want to prepare (recipient, wallet, amount, and currency).",
    });
    return;
  }

  const proposal = parsePayoutInstruction(instruction);
  res.json({ ok: true, proposal });
});

app.post("/api/payout/execute", async (req: AuthenticatedRequest, res) => {
  const mode = parseMode(req.body?.mode);
  if (mode !== "demo" || req.ownerAuth) {
    let passedAuthAndCsrf = true;
    await requireOwnerAuth(req, res, (err) => {
      if (err) passedAuthAndCsrf = false;
    });
    if (res.headersSent || !passedAuthAndCsrf || !req.ownerAuth) {
      return;
    }
    requireCsrf(req, res, () => undefined);
    if (res.headersSent) {
      return;
    }
  }
  if (!requireDurableStorageForLiveMode(mode, res)) {
    return;
  }

  const ownerScope = req.ownerAuth?.ownerAddress ?? DEMO_SANDBOX_OWNER;
  const draft = req.body?.draft as PayoutDraft | undefined;
  const quote = req.body?.quote as QuoteResult | null | undefined;
  const clientPermissions = req.body?.permissions as SessionPermissionsConfig | undefined;
  const ownerApproved = Boolean(req.body?.ownerApproved);

  if (!draft || (mode === "demo" && !clientPermissions)) {
    res.status(400).json({ ok: false, error: "draft and permissions are required." });
    return;
  }
  if (!ownerApproved) {
    res.status(400).json({ ok: false, error: "Explicit owner approval is required before payout execution." });
    return;
  }
  if (mode === "celo-mainnet" && process.env.ENABLE_MAINNET_EXECUTION !== "true") {
    res.status(403).json({
      ok: false,
      error: "Mainnet execution is disabled on the server (ENABLE_MAINNET_EXECUTION !== \"true\").",
    });
    return;
  }

  const idempotencyKey = String(req.body?.idempotencyKey || quote?.rfqId || draft.id || "").trim();
  if (!idempotencyKey) {
    res.status(400).json({ ok: false, error: "idempotencyKey or draft.id is required." });
    return;
  }

  const inFlightLockKeys = [idempotencyKey];
  if (draft.id && `draft:${draft.id}` !== idempotencyKey) {
    inFlightLockKeys.push(`draft:${draft.id}`);
  }

  const duplicate = await findTenantDuplicateActivity({
    ownerAddress: ownerScope,
    idempotencyKey,
    rfqId: quote?.rfqId,
    draftId: draft.id,
  });
  if (duplicate) {
    res.status(409).json({
      ok: false,
      error: req.ownerAuth
        ? `Duplicate payout prevented: already recorded with status "${duplicate.status}" (${duplicate.id}).`
        : "Duplicate payout prevented for this idempotency key.",
      ...(req.ownerAuth ? { item: duplicate } : {}),
    });
    return;
  }

  const lockAcquired = await acquirePayoutLock(ownerScope, inFlightLockKeys);
  if (!lockAcquired) {
    res.status(409).json({
      ok: false,
      error: "This payout is already being processed. Wait for completion instead of retrying.",
    });
    return;
  }

  try {
    const duplicateAfterLock = await findTenantDuplicateActivity({
      ownerAddress: ownerScope,
      idempotencyKey,
      rfqId: quote?.rfqId,
      draftId: draft.id,
    });
    if (duplicateAfterLock) {
      res.status(409).json({
        ok: false,
        error: req.ownerAuth
          ? `Duplicate payout prevented: already recorded with status "${duplicateAfterLock.status}" (${duplicateAfterLock.id}).`
          : "Duplicate payout prevented for this idempotency key.",
        ...(req.ownerAuth ? { item: duplicateAfterLock } : {}),
      });
      return;
    }

    const corridor = getCorridorConfig(mode, draft.destinationCurrency);
    const [walletStatus, scopedSession] = req.ownerAuth
      ? await Promise.all([
          getWalletAndIdentityStatus(mode, ownerScope),
          getTenantSession(ownerScope),
        ])
      : [getPublicReadinessStatus("demo"), null];

    // Never trust browser-supplied permission booleans, caps, or allowlists on live networks.
    // Derive every execution permission strictly from the server's persisted Altana session grant.
    const liveAuth =
      mode === "demo"
        ? null
        : deriveAuthorizedSessionPermissions({
            session: scopedSession,
            corridor,
          });

    const effectivePermissions: SessionPermissionsConfig =
      mode === "demo" ? clientPermissions! : liveAuth!.permissions;

    const serverFirmQuote =
      mode === "demo"
        ? null
        : await resolveAndValidateTenantFirmQuote({
            rfqId: quote?.rfqId,
            ownerAddress: ownerScope,
            corridor,
            amountUsdt: draft.amountUsdt,
            taker: walletStatus.session.walletAddress,
          });

    // In live modes, never trust quote details echoed back by the browser.
    // Use only the authoritative firm quote bound server-side to corridor, amount, wallet, and expiry.
    const effectiveQuote: QuoteResult | null =
      mode === "demo" ? (quote ?? null) : serverFirmQuote?.ok ? serverFirmQuote.quote : null;

    const policy = evaluatePayoutPolicy({
      mode,
      draft,
      corridor,
      quote: effectiveQuote,
      permissions: effectivePermissions,
      session: walletStatus.session,
      identity: walletStatus.identity,
    });

    if (liveAuth && !liveAuth.ok) {
      res.status(400).json({
        ok: false,
        error: liveAuth.error,
        policy,
      });
      return;
    }

    if (serverFirmQuote && !serverFirmQuote.ok) {
      res.status(400).json({
        ok: false,
        error: serverFirmQuote.message,
        policy,
      });
      return;
    }

    if (!policy.allowed) {
      res.status(400).json({
        ok: false,
        error: "Deterministic policy check failed.",
        policy,
      });
      return;
    }

    const activityMetadata = {
      quoteType:
        effectiveQuote?.mode === "firm_quote"
          ? ("firm_quote" as const)
          : effectiveQuote?.mode === "live_preview"
            ? ("indicative_preview" as const)
            : ("none" as const),
      quoteExpiresAt: effectiveQuote?.expiresAt,
      chainId: corridor.chainId,
      networkName: mode === "demo" ? "Demo Sandbox (Celo Mainnet preview)" : corridor.chainName,
      settlementContract:
        effectiveQuote?.spender ??
        effectiveQuote?.transactions?.swap?.to ??
        corridor.settlementContracts[0],
      sessionStatusAtExecution: walletStatus.session.status,
      note: draft.note?.trim() || undefined,
    };

    if (mode === "demo") {
      const buyDisplay = quote
        ? formatTokenAmount(quote.buyAmountAtomic, quote.buyDecimals, 2)
        : "—";
      const feeDisplay = quote
        ? `${formatTokenAmount(quote.feeAmountAtomic, quote.sellDecimals, 4)} ${corridor.sellToken.symbol}`
        : "—";

      const simulatedItem: PayoutActivityItem = {
        id: `sim_${Date.now()}`,
        idempotencyKey,
        draftId: draft.id,
        mode: "simulated",
        status: "confirmed",
        recipientName: draft.recipientName,
        recipientWallet: draft.recipientWallet,
        sellAmountDisplay: draft.amountUsdt,
        sellSymbol: corridor.sellToken.symbol,
        buyAmountDisplay: buyDisplay,
        buySymbol: corridor.buyToken.symbol,
        feeDisplay,
        rateDisplay: quote?.effectiveRateDisplay ?? "Simulated preview",
        rfqId: quote?.rfqId,
        ...activityMetadata,
        createdAt: new Date().toISOString(),
      };
      const activities = await appendTenantActivity(ownerScope, simulatedItem);
      res.json({
        ok: true,
        simulated: true,
        item: simulatedItem,
        activities: req.ownerAuth ? activities : [simulatedItem],
      });
      return;
    }

    if (!effectiveQuote) {
      res.status(400).json({ ok: false, error: "Firm quote is required for live execution." });
      return;
    }

    const execution = await executeOnchainPayout({
      mode,
      corridor,
      quote: effectiveQuote,
      recipientWallet: draft.recipientWallet as `0x${string}`,
      ownerAddress: ownerScope,
    });

    if (!execution.ok) {
      const failedItem: PayoutActivityItem = {
        id: `pay_${Date.now()}`,
        idempotencyKey,
        draftId: draft.id,
        mode: mode === "bsc-testnet" ? "testnet" : "mainnet",
        status: "failed",
        recipientName: draft.recipientName,
        recipientWallet: draft.recipientWallet,
        sellAmountDisplay: draft.amountUsdt,
        sellSymbol: corridor.sellToken.symbol,
        buyAmountDisplay: formatTokenAmount(effectiveQuote.buyAmountAtomic, effectiveQuote.buyDecimals, 2),
        buySymbol: corridor.buyToken.symbol,
        feeDisplay: `${formatTokenAmount(effectiveQuote.feeAmountAtomic, effectiveQuote.sellDecimals, 4)} ${corridor.sellToken.symbol}`,
        rateDisplay: effectiveQuote.effectiveRateDisplay,
        rfqId: effectiveQuote.rfqId,
        ...activityMetadata,
        errorMessage: execution.error,
        createdAt: new Date().toISOString(),
      };
      await appendTenantActivity(ownerScope, failedItem);
      res.status(400).json({ ok: false, error: execution.error, item: failedItem });
      return;
    }

    if (execution.pending) {
      const pendingItem: PayoutActivityItem = {
        id: `pay_${Date.now()}`,
        idempotencyKey,
        draftId: draft.id,
        mode: mode === "bsc-testnet" ? "testnet" : "mainnet",
        status: "pending",
        recipientName: draft.recipientName,
        recipientWallet: draft.recipientWallet,
        sellAmountDisplay: draft.amountUsdt,
        sellSymbol: corridor.sellToken.symbol,
        buyAmountDisplay: formatTokenAmount(effectiveQuote.buyAmountAtomic, effectiveQuote.buyDecimals, 2),
        buySymbol: corridor.buyToken.symbol,
        feeDisplay: `${formatTokenAmount(effectiveQuote.feeAmountAtomic, effectiveQuote.sellDecimals, 4)} ${corridor.sellToken.symbol}`,
        rateDisplay: effectiveQuote.effectiveRateDisplay,
        callsId: execution.callsId,
        txHash: execution.txHash,
        explorerUrl: execution.explorerUrl,
        rfqId: effectiveQuote.rfqId,
        ...activityMetadata,
        createdAt: new Date().toISOString(),
      };
      const activities = await appendTenantActivity(ownerScope, pendingItem);
      res.status(202).json({
        ok: true,
        simulated: false,
        pending: true,
        item: pendingItem,
        activities,
      });
      return;
    }

    const confirmedItem: PayoutActivityItem = {
      id: `pay_${Date.now()}`,
      idempotencyKey,
      draftId: draft.id,
      mode: mode === "bsc-testnet" ? "testnet" : "mainnet",
      status: "confirmed",
      recipientName: draft.recipientName,
      recipientWallet: draft.recipientWallet,
      sellAmountDisplay: draft.amountUsdt,
      sellSymbol: corridor.sellToken.symbol,
      buyAmountDisplay: formatTokenAmount(effectiveQuote.buyAmountAtomic, effectiveQuote.buyDecimals, 2),
      buySymbol: corridor.buyToken.symbol,
      feeDisplay: `${formatTokenAmount(effectiveQuote.feeAmountAtomic, effectiveQuote.sellDecimals, 4)} ${corridor.sellToken.symbol}`,
      rateDisplay: effectiveQuote.effectiveRateDisplay,
      callsId: execution.callsId,
      txHash: execution.txHash,
      explorerUrl: execution.explorerUrl,
      attributionVerified: execution.attributionVerified,
      attributionCodes: execution.attributionCodes,
      rfqId: effectiveQuote.rfqId,
      ...activityMetadata,
      createdAt: new Date().toISOString(),
    };
    const activities = await appendTenantActivity(ownerScope, confirmedItem);
    res.json({ ok: true, simulated: false, item: confirmedItem, activities });
  } finally {
    await releasePayoutLock(ownerScope, inFlightLockKeys);
  }
});

const port = Number(process.env.PORT || 8787);
if (!process.env.VITEST && !process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Nera API server listening on http://localhost:${port}`);
  });
}
