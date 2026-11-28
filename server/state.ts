import fs from "node:fs";
import path from "node:path";
import type { SerializedSession } from "@altananetwork/sdk";
import type { PayoutActivityItem } from "../shared/types.js";

export interface PersistedSessionState {
  walletAddress: `0x${string}`;
  publicKey: `0x${string}`;
  permissions: SerializedSession["permissions"];
  expiry: number;
  keyId?: `0x${string}`;
  chainId: number;
  grantTxHash?: `0x${string}`;
  revokeTxHash?: `0x${string}`;
  status: "enforced_onchain" | "revoked";
  spendCapUsdt: string;
  spendCapLocal: string;
  buyTokenAddress?: `0x${string}`;
  buySymbol?: string;
  allowedContracts: `0x${string}`[];
}

export interface PersistedIdentityState {
  chainId: number;
  agentId: string;
  txHash: `0x${string}`;
  registeredAt: string;
}

export interface NeraDiskState {
  session: PersistedSessionState | null;
  identity: PersistedIdentityState | null;
  activities: PayoutActivityItem[];
}

const STATE_FILE = path.resolve(process.cwd(), ".nera-state.json");

const DEFAULT_STATE: NeraDiskState = {
  session: null,
  identity: null,
  activities: [],
};

export function loadState(): NeraDiskState {
  try {
    if (!fs.existsSync(STATE_FILE)) return structuredClone(DEFAULT_STATE);
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<NeraDiskState>;
    return {
      session: parsed.session ?? null,
      identity: parsed.identity ?? null,
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(next: NeraDiskState): void {
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2), "utf8");
}

export function appendActivity(item: PayoutActivityItem): NeraDiskState {
  const state = loadState();
  state.activities = [item, ...state.activities].slice(0, 50);
  saveState(state);
  return state;
}

export function findDuplicateActivity(params: {
  idempotencyKey?: string;
  rfqId?: string;
}): PayoutActivityItem | undefined {
  const state = loadState();
  return state.activities.find((a) => {
    if (a.status !== "pending" && a.status !== "confirmed") return false;
    if (params.rfqId && a.rfqId === params.rfqId) return true;
    if (params.idempotencyKey && a.idempotencyKey === params.idempotencyKey) return true;
    return false;
  });
}
