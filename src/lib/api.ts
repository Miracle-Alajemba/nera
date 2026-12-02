import type { PayoutProposal } from "../../shared/payoutAssistant.js";
import type {
  ActiveSessionInfo,
  CorridorConfig,
  CorridorCurrencyCode,
  IdentityAttributionStatus,
  NetworkMode,
  PayoutActivityItem,
  PayoutDraft,
  PreparedPayoutSession,
  QuoteResult,
  SessionPermissionsConfig,
} from "../../shared/types.js";

export interface StatusResponse {
  mode: NetworkMode;
  ownerAddress?: string | null;
  session: ActiveSessionInfo;
  identity: IdentityAttributionStatus;
  activities: PayoutActivityItem[];
}

export interface AuthSessionResponse {
  authenticated: boolean;
  ownerAddress: string | null;
  csrfToken: string | null;
  expiresAtMs: number | null;
}

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

async function apiPost(url: string, body: unknown): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (csrfToken) {
    headers["x-csrf-token"] = csrfToken;
  }
  return fetch(url, {
    method: "POST",
    credentials: "same-origin",
    headers,
    body: JSON.stringify(body),
  });
}

export async function fetchAuthSession(): Promise<AuthSessionResponse> {
  const res = await fetch("/api/auth/session", { credentials: "same-origin" });
  if (!res.ok) {
    return { authenticated: false, ownerAddress: null, csrfToken: null, expiresAtMs: null };
  }
  const data = (await res.json()) as AuthSessionResponse;
  setCsrfToken(data.authenticated ? data.csrfToken : null);
  return data;
}

export async function requestAuthChallenge(ownerAddress: string): Promise<
  | { ok: true; nonce: string; ownerAddress: string; message: string; expiresAtMs: number }
  | { ok: false; error: string }
> {
  const res = await apiPost("/api/auth/challenge", { ownerAddress });
  const data = (await res.json()) as {
    ok?: boolean;
    nonce?: string;
    ownerAddress?: string;
    message?: string;
    expiresAtMs?: number;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.nonce || !data.message || !data.ownerAddress || !data.expiresAtMs) {
    return { ok: false, error: data.error ?? `Challenge request failed (HTTP ${res.status})` };
  }
  return {
    ok: true,
    nonce: data.nonce,
    ownerAddress: data.ownerAddress,
    message: data.message,
    expiresAtMs: data.expiresAtMs,
  };
}

export async function verifyAuthSignature(params: {
  ownerAddress: string;
  nonce: string;
  signature: string;
}): Promise<
  | { ok: true; ownerAddress: string; csrfToken: string; expiresAtMs: number }
  | { ok: false; error: string }
> {
  const res = await apiPost("/api/auth/verify", params);
  const data = (await res.json()) as {
    ok?: boolean;
    ownerAddress?: string;
    csrfToken?: string;
    expiresAtMs?: number;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.ownerAddress || !data.csrfToken || !data.expiresAtMs) {
    return { ok: false, error: data.error ?? `Signature verification failed (HTTP ${res.status})` };
  }
  setCsrfToken(data.csrfToken);
  return {
    ok: true,
    ownerAddress: data.ownerAddress,
    csrfToken: data.csrfToken,
    expiresAtMs: data.expiresAtMs,
  };
}

export async function logoutOwnerSession(): Promise<void> {
  await apiPost("/api/auth/logout", {}).catch(() => undefined);
  setCsrfToken(null);
}

export async function fetchStatus(mode: NetworkMode): Promise<StatusResponse> {
  const res = await fetch(`/api/status?mode=${encodeURIComponent(mode)}`, {
    credentials: "same-origin",
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Status check failed (HTTP ${res.status})`);
  }
  return (await res.json()) as StatusResponse;
}

export async function fetchFxPreview(params: {
  mode: NetworkMode;
  destinationCurrency: CorridorCurrencyCode;
  amountUsdt: string;
}): Promise<{ corridor: CorridorConfig; quote: QuoteResult }> {
  const res = await apiPost("/api/fx/preview", params);
  if (!res.ok) throw new Error(`Preview failed (HTTP ${res.status})`);
  return (await res.json()) as { corridor: CorridorConfig; quote: QuoteResult };
}

export async function requestFirmFxQuote(params: {
  mode: NetworkMode;
  destinationCurrency: CorridorCurrencyCode;
  amountUsdt: string;
}): Promise<
  | { ok: true; corridor: CorridorConfig; quote: QuoteResult }
  | { ok: false; code?: string; message: string }
> {
  const res = await apiPost("/api/fx/quote", params);
  const data = (await res.json()) as {
    ok?: boolean;
    corridor?: CorridorConfig;
    quote?: QuoteResult;
    code?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.corridor || !data.quote) {
    return {
      ok: false,
      code: data.code,
      message: data.message ?? data.error ?? `Firm quote request failed (HTTP ${res.status}).`,
    };
  }
  return { ok: true, corridor: data.corridor, quote: data.quote };
}

export async function preparePayoutSession(params: {
  ownerWalletAddress: `0x${string}`;
  chainId: number;
  destinationCurrency: CorridorCurrencyCode;
  spendCapUsdt: string;
  spendCapLocal: string;
  expiryHours: number;
}): Promise<{ ok: true; prepared: PreparedPayoutSession } | { ok: false; error: string }> {
  const res = await apiPost("/api/wallet/prepare-session", params);
  return (await res.json()) as
    | { ok: true; prepared: PreparedPayoutSession }
    | { ok: false; error: string };
}

export async function persistPasskeySessionGrant(params: {
  mode: NetworkMode;
  destinationCurrency: CorridorCurrencyCode;
  serialized: unknown;
  grantTxHash?: `0x${string}`;
  keyId?: `0x${string}`;
  spendCapUsdt: string;
  spendCapLocal: string;
}): Promise<{ ok: true; session: ActiveSessionInfo } | { ok: false; error: string }> {
  const res = await apiPost("/api/wallet/persist-passkey-session", params);
  return (await res.json()) as
    | { ok: true; session: ActiveSessionInfo }
    | { ok: false; error: string };
}

export async function grantSession(params: {
  mode: NetworkMode;
  destinationCurrency: CorridorCurrencyCode;
  permissions: SessionPermissionsConfig;
}): Promise<{ ok: true; session: ActiveSessionInfo } | { ok: false; error: string }> {
  const res = await apiPost("/api/wallet/grant-session", params);
  return (await res.json()) as
    | { ok: true; session: ActiveSessionInfo }
    | { ok: false; error: string };
}

export async function revokeSession(
  mode: NetworkMode,
): Promise<{ ok: true; txHash?: string } | { ok: false; error: string }> {
  const res = await apiPost("/api/wallet/revoke-session", { mode });
  return (await res.json()) as { ok: true; txHash?: string } | { ok: false; error: string };
}

export async function registerAgentIdentity(params: {
  mode: NetworkMode;
  name: string;
  description: string;
  endpoint: string;
}): Promise<{ ok: true; agentId: string; txHash: string } | { ok: false; error: string }> {
  const res = await apiPost("/api/identity/register", params);
  return (await res.json()) as
    | { ok: true; agentId: string; txHash: string }
    | { ok: false; error: string };
}

export async function preparePayoutProposal(params: {
  mode: NetworkMode;
  instruction: string;
}): Promise<{ ok: true; proposal: PayoutProposal } | { ok: false; error: string }> {
  const res = await apiPost("/api/payout/assist", params);
  return (await res.json()) as
    | { ok: true; proposal: PayoutProposal }
    | { ok: false; error: string };
}

export async function executePayout(params: {
  mode: NetworkMode;
  draft: PayoutDraft;
  quote: QuoteResult | null;
  permissions: SessionPermissionsConfig;
  ownerApproved: boolean;
  idempotencyKey: string;
}): Promise<
  | { ok: true; simulated: boolean; item: PayoutActivityItem; activities: PayoutActivityItem[] }
  | { ok: false; error: string; item?: PayoutActivityItem }
> {
  const res = await apiPost("/api/payout/execute", params);
  return (await res.json()) as
    | { ok: true; simulated: boolean; item: PayoutActivityItem; activities: PayoutActivityItem[] }
    | { ok: false; error: string; item?: PayoutActivityItem };
}
