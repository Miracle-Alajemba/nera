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
  session: ActiveSessionInfo;
  identity: IdentityAttributionStatus;
  activities: PayoutActivityItem[];
}

export async function fetchStatus(mode: NetworkMode): Promise<StatusResponse> {
  const res = await fetch(`/api/status?mode=${encodeURIComponent(mode)}`);
  if (!res.ok) throw new Error(`Status check failed (HTTP ${res.status})`);
  return (await res.json()) as StatusResponse;
}

export async function fetchFxPreview(params: {
  mode: NetworkMode;
  destinationCurrency: CorridorCurrencyCode;
  amountUsdt: string;
}): Promise<{ corridor: CorridorConfig; quote: QuoteResult }> {
  const res = await fetch("/api/fx/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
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
  const res = await fetch("/api/fx/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    corridor?: CorridorConfig;
    quote?: QuoteResult;
    code?: string;
    message?: string;
  };
  if (!res.ok || !data.ok || !data.corridor || !data.quote) {
    return {
      ok: false,
      code: data.code,
      message: data.message ?? `Firm quote request failed (HTTP ${res.status}).`,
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
  const res = await fetch("/api/wallet/prepare-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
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
  const res = await fetch("/api/wallet/persist-passkey-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return (await res.json()) as
    | { ok: true; session: ActiveSessionInfo }
    | { ok: false; error: string };
}

export async function grantSession(params: {
  mode: NetworkMode;
  destinationCurrency: CorridorCurrencyCode;
  permissions: SessionPermissionsConfig;
}): Promise<{ ok: true; session: ActiveSessionInfo } | { ok: false; error: string }> {
  const res = await fetch("/api/wallet/grant-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return (await res.json()) as
    | { ok: true; session: ActiveSessionInfo }
    | { ok: false; error: string };
}

export async function revokeSession(
  mode: NetworkMode,
): Promise<{ ok: true; txHash?: string } | { ok: false; error: string }> {
  const res = await fetch("/api/wallet/revoke-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  return (await res.json()) as { ok: true; txHash?: string } | { ok: false; error: string };
}

export async function registerAgentIdentity(params: {
  mode: NetworkMode;
  name: string;
  description: string;
  endpoint: string;
}): Promise<{ ok: true; agentId: string; txHash: string } | { ok: false; error: string }> {
  const res = await fetch("/api/identity/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return (await res.json()) as
    | { ok: true; agentId: string; txHash: string }
    | { ok: false; error: string };
}

export async function preparePayoutProposal(params: {
  mode: NetworkMode;
  instruction: string;
}): Promise<{ ok: true; proposal: PayoutProposal } | { ok: false; error: string }> {
  const res = await fetch("/api/payout/assist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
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
  const res = await fetch("/api/payout/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return (await res.json()) as
    | { ok: true; simulated: boolean; item: PayoutActivityItem; activities: PayoutActivityItem[] }
    | { ok: false; error: string; item?: PayoutActivityItem };
}
