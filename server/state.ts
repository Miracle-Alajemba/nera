import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SerializedSession } from "@altananetwork/sdk";
import type { PayoutActivityItem, QuoteResult } from "../shared/types.js";
import { ensureMigrationsRun, getPool, hasDurableDatabase } from "./db.js";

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
  status?: "pending_uri" | "pending_readback" | "verified";
  setUriTxHash?: `0x${string}`;
  attributionVerified?: boolean;
}

export interface AuthChallengeRecord {
  nonce: string;
  ownerAddress: string;
  message: string;
  expiresAtMs: number;
  usedAtMs: number | null;
}

export interface AuthSessionRecord {
  sessionId: string;
  ownerAddress: string;
  csrfToken: string;
  expiresAtMs: number;
  revokedAtMs: number | null;
}

export interface PersistedFirmQuoteRecord {
  rfqId: string;
  ownerAddress: string;
  quote: QuoteResult;
  corridorId: string;
  chainId: number;
  sellTokenAddress: `0x${string}`;
  buyTokenAddress: `0x${string}`;
  sellAmountAtomic: string;
  taker: `0x${string}`;
  spender: `0x${string}`;
  claimToken?: string;
  expiresAtMs: number;
}

export interface TenantDiskSlice {
  session: PersistedSessionState | null;
  identity: PersistedIdentityState | null;
  activities: PayoutActivityItem[];
}

export interface NeraDiskState {
  session: PersistedSessionState | null;
  identity: PersistedIdentityState | null;
  activities: PayoutActivityItem[];
  tenants?: Record<string, TenantDiskSlice>;
  authChallenges?: Record<string, AuthChallengeRecord>;
  authSessions?: Record<string, AuthSessionRecord>;
  firmQuotes?: Record<string, PersistedFirmQuoteRecord>;
  payoutLocks?: Record<string, string>;
}

export const DEMO_SANDBOX_OWNER = "demo_sandbox";

export function normalizeOwnerKey(ownerAddress: string): string {
  const trimmed = ownerAddress.trim().toLowerCase();
  return trimmed || DEMO_SANDBOX_OWNER;
}

export function isEphemeralServerlessState(): boolean {
  return Boolean(process.env.VERCEL && !process.env.NERA_STATE_FILE && !hasDurableDatabase());
}

export function getStateFilePath(): string {
  if (process.env.NERA_STATE_FILE) {
    return path.resolve(process.env.NERA_STATE_FILE);
  }
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), "nera-state.json");
  }
  return path.resolve(process.cwd(), ".nera-state.json");
}

const DEFAULT_STATE: NeraDiskState = {
  session: null,
  identity: null,
  activities: [],
};

export function loadState(): NeraDiskState {
  const stateFile = getStateFilePath();
  try {
    if (!fs.existsSync(stateFile)) return structuredClone(DEFAULT_STATE);
    const raw = fs.readFileSync(stateFile, "utf8");
    const parsed = JSON.parse(raw) as Partial<NeraDiskState>;
    return {
      session: parsed.session ?? null,
      identity: parsed.identity ?? null,
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      tenants: parsed.tenants,
      authChallenges: parsed.authChallenges,
      authSessions: parsed.authSessions,
      firmQuotes: parsed.firmQuotes,
      payoutLocks: parsed.payoutLocks,
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(next: NeraDiskState): void {
  fs.writeFileSync(getStateFilePath(), JSON.stringify(next, null, 2), "utf8");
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
  draftId?: string;
}): PayoutActivityItem | undefined {
  const state = loadState();
  return state.activities.find((a) => {
    if (a.status !== "pending" && a.status !== "confirmed") return false;
    if (params.rfqId && a.rfqId === params.rfqId) return true;
    if (params.idempotencyKey && a.idempotencyKey === params.idempotencyKey) return true;
    if (params.draftId && a.draftId === params.draftId) return true;
    return false;
  });
}

function getOrCreateTenantSlice(state: NeraDiskState, ownerKey: string): TenantDiskSlice {
  state.tenants ??= {};
  state.tenants[ownerKey] ??= { session: null, identity: null, activities: [] };
  return state.tenants[ownerKey];
}

// ---------------------------------------------------------------------------
// Auth challenges & sessions (Postgres-backed when DATABASE_URL is set)
// ---------------------------------------------------------------------------

export async function createAuthChallenge(record: AuthChallengeRecord): Promise<void> {
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `INSERT INTO auth_challenges (nonce, owner_address, message, expires_at)
       VALUES ($1, $2, $3, to_timestamp($4 / 1000.0))`,
      [record.nonce, normalizeOwnerKey(record.ownerAddress), record.message, record.expiresAtMs],
    );
    return;
  }
  const state = loadState();
  state.authChallenges ??= {};
  state.authChallenges[record.nonce] = {
    ...record,
    ownerAddress: normalizeOwnerKey(record.ownerAddress),
  };
  saveState(state);
}

export async function consumeAuthChallenge(params: {
  nonce: string;
  ownerAddress: string;
  nowMs?: number;
}): Promise<AuthChallengeRecord | null> {
  const ownerKey = normalizeOwnerKey(params.ownerAddress);
  const nowMs = params.nowMs ?? Date.now();

  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const res = await getPool().query<{
      nonce: string;
      owner_address: string;
      message: string;
      expires_at: Date;
      used_at: Date | null;
    }>(
      `UPDATE auth_challenges
       SET used_at = to_timestamp($3 / 1000.0)
       WHERE nonce = $1
         AND owner_address = $2
         AND used_at IS NULL
         AND expires_at > to_timestamp($3 / 1000.0)
       RETURNING nonce, owner_address, message, expires_at, used_at`,
      [params.nonce, ownerKey, nowMs],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      nonce: row.nonce,
      ownerAddress: row.owner_address,
      message: row.message,
      expiresAtMs: row.expires_at.getTime(),
      usedAtMs: row.used_at ? row.used_at.getTime() : nowMs,
    };
  }

  const state = loadState();
  const challenge = state.authChallenges?.[params.nonce];
  if (!challenge) return null;
  if (challenge.ownerAddress !== ownerKey) return null;
  if (challenge.usedAtMs !== null || nowMs >= challenge.expiresAtMs) return null;
  challenge.usedAtMs = nowMs;
  saveState(state);
  return challenge;
}

export async function createAuthSession(record: AuthSessionRecord): Promise<void> {
  const ownerKey = normalizeOwnerKey(record.ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `INSERT INTO auth_sessions (session_id, owner_address, csrf_token, expires_at)
       VALUES ($1, $2, $3, to_timestamp($4 / 1000.0))`,
      [record.sessionId, ownerKey, record.csrfToken, record.expiresAtMs],
    );
    return;
  }
  const state = loadState();
  state.authSessions ??= {};
  state.authSessions[record.sessionId] = { ...record, ownerAddress: ownerKey };
  saveState(state);
}

export async function getAuthSession(
  sessionId: string,
  nowMs: number = Date.now(),
): Promise<AuthSessionRecord | null> {
  if (!sessionId) return null;
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const res = await getPool().query<{
      session_id: string;
      owner_address: string;
      csrf_token: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT session_id, owner_address, csrf_token, expires_at, revoked_at
       FROM auth_sessions
       WHERE session_id = $1
         AND revoked_at IS NULL
         AND expires_at > to_timestamp($2 / 1000.0)`,
      [sessionId, nowMs],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      sessionId: row.session_id,
      ownerAddress: row.owner_address,
      csrfToken: row.csrf_token,
      expiresAtMs: row.expires_at.getTime(),
      revokedAtMs: row.revoked_at ? row.revoked_at.getTime() : null,
    };
  }
  const state = loadState();
  const session = state.authSessions?.[sessionId];
  if (!session) return null;
  if (session.revokedAtMs !== null || nowMs >= session.expiresAtMs) return null;
  return session;
}

export async function revokeAuthSession(sessionId: string): Promise<void> {
  if (!sessionId) return;
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `UPDATE auth_sessions SET revoked_at = NOW() WHERE session_id = $1`,
      [sessionId],
    );
    return;
  }
  const state = loadState();
  if (state.authSessions?.[sessionId]) {
    state.authSessions[sessionId].revokedAtMs = Date.now();
    saveState(state);
  }
}

// ---------------------------------------------------------------------------
// Tenant-scoped business state (session, identity, activities, locks, quotes)
// ---------------------------------------------------------------------------

export async function getTenantSession(ownerAddress: string): Promise<PersistedSessionState | null> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const res = await getPool().query<{ session_json: PersistedSessionState | null }>(
      `SELECT session_json FROM business_sessions WHERE owner_address = $1`,
      [ownerKey],
    );
    return res.rows[0]?.session_json ?? null;
  }
  const state = loadState();
  return getOrCreateTenantSlice(state, ownerKey).session;
}

export async function saveTenantSession(
  ownerAddress: string,
  session: PersistedSessionState | null,
): Promise<void> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `INSERT INTO business_sessions (owner_address, session_json, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (owner_address)
       DO UPDATE SET session_json = EXCLUDED.session_json, updated_at = NOW()`,
      [ownerKey, session ? JSON.stringify(session) : null],
    );
    return;
  }
  const state = loadState();
  getOrCreateTenantSlice(state, ownerKey).session = session;
  saveState(state);
}

export async function getTenantIdentity(ownerAddress: string): Promise<PersistedIdentityState | null> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const res = await getPool().query<{ identity_json: PersistedIdentityState | null }>(
      `SELECT identity_json FROM business_identities WHERE owner_address = $1`,
      [ownerKey],
    );
    return res.rows[0]?.identity_json ?? null;
  }
  const state = loadState();
  return getOrCreateTenantSlice(state, ownerKey).identity;
}

export async function saveTenantIdentity(
  ownerAddress: string,
  identity: PersistedIdentityState | null,
): Promise<void> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `INSERT INTO business_identities (owner_address, identity_json, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (owner_address)
       DO UPDATE SET identity_json = EXCLUDED.identity_json, updated_at = NOW()`,
      [ownerKey, identity ? JSON.stringify(identity) : null],
    );
    return;
  }
  const state = loadState();
  getOrCreateTenantSlice(state, ownerKey).identity = identity;
  saveState(state);
}

export async function listTenantActivities(ownerAddress: string): Promise<PayoutActivityItem[]> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const res = await getPool().query<{ activity_json: PayoutActivityItem }>(
      `SELECT activity_json
       FROM payout_activities
       WHERE owner_address = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [ownerKey],
    );
    return res.rows.map((r) => r.activity_json);
  }
  const state = loadState();
  return getOrCreateTenantSlice(state, ownerKey).activities;
}

export async function appendTenantActivity(
  ownerAddress: string,
  item: PayoutActivityItem,
): Promise<PayoutActivityItem[]> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `INSERT INTO payout_activities
        (id, owner_address, idempotency_key, rfq_id, draft_id, status, activity_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        item.id,
        ownerKey,
        item.idempotencyKey ?? null,
        item.rfqId ?? null,
        item.draftId ?? null,
        item.status,
        JSON.stringify(item),
      ],
    );
    return listTenantActivities(ownerKey);
  }
  const state = loadState();
  const slice = getOrCreateTenantSlice(state, ownerKey);
  slice.activities = [item, ...slice.activities].slice(0, 50);
  saveState(state);
  return slice.activities;
}

export async function findTenantDuplicateActivity(params: {
  ownerAddress: string;
  idempotencyKey?: string;
  rfqId?: string;
  draftId?: string;
}): Promise<PayoutActivityItem | undefined> {
  const ownerKey = normalizeOwnerKey(params.ownerAddress);
  const activities = await listTenantActivities(ownerKey);
  return activities.find((a) => {
    if (a.status !== "pending" && a.status !== "confirmed") return false;
    if (params.rfqId && a.rfqId === params.rfqId) return true;
    if (params.idempotencyKey && a.idempotencyKey === params.idempotencyKey) return true;
    if (params.draftId && a.draftId === params.draftId) return true;
    return false;
  });
}

export async function acquirePayoutLock(
  ownerAddress: string,
  lockKeys: string[],
): Promise<boolean> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      for (const k of lockKeys) {
        const res = await client.query(
          `INSERT INTO payout_locks (lock_key, owner_address)
           VALUES ($1, $2)
           ON CONFLICT (lock_key) DO NOTHING
           RETURNING lock_key`,
          [`${ownerKey}:${k}`, ownerKey],
        );
        if (res.rowCount === 0) {
          await client.query("ROLLBACK");
          return false;
        }
      }
      await client.query("COMMIT");
      return true;
    } catch {
      await client.query("ROLLBACK");
      return false;
    } finally {
      client.release();
    }
  }

  const state = loadState();
  state.payoutLocks ??= {};
  for (const k of lockKeys) {
    if (state.payoutLocks[`${ownerKey}:${k}`]) return false;
  }
  const nowIso = new Date().toISOString();
  for (const k of lockKeys) {
    state.payoutLocks[`${ownerKey}:${k}`] = nowIso;
  }
  saveState(state);
  return true;
}

export async function releasePayoutLock(
  ownerAddress: string,
  lockKeys: string[],
): Promise<void> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `DELETE FROM payout_locks WHERE lock_key = ANY($1::text[])`,
      [lockKeys.map((k) => `${ownerKey}:${k}`)],
    );
    return;
  }
  const state = loadState();
  if (!state.payoutLocks) return;
  for (const k of lockKeys) {
    delete state.payoutLocks[`${ownerKey}:${k}`];
  }
  saveState(state);
}

export async function saveTenantFirmQuote(record: PersistedFirmQuoteRecord): Promise<void> {
  const ownerKey = normalizeOwnerKey(record.ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    await getPool().query(
      `INSERT INTO firm_quotes (
         rfq_id, owner_address, corridor_id, chain_id, sell_token_address,
         buy_token_address, sell_amount_atomic, taker, spender, claim_token,
         quote_json, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, to_timestamp($12 / 1000.0))
       ON CONFLICT (rfq_id)
       DO UPDATE SET
         owner_address = EXCLUDED.owner_address,
         quote_json = EXCLUDED.quote_json,
         expires_at = EXCLUDED.expires_at`,
      [
        record.rfqId,
        ownerKey,
        record.corridorId,
        record.chainId,
        record.sellTokenAddress,
        record.buyTokenAddress,
        record.sellAmountAtomic,
        record.taker,
        record.spender,
        record.claimToken ?? null,
        JSON.stringify(record.quote),
        record.expiresAtMs,
      ],
    );
    return;
  }

  const state = loadState();
  state.firmQuotes ??= {};
  state.firmQuotes[record.rfqId] = { ...record, ownerAddress: ownerKey };
  saveState(state);
}

export async function getTenantFirmQuote(
  rfqId: string,
  ownerAddress: string,
): Promise<PersistedFirmQuoteRecord | null> {
  const ownerKey = normalizeOwnerKey(ownerAddress);
  if (hasDurableDatabase()) {
    await ensureMigrationsRun();
    const res = await getPool().query<{
      rfq_id: string;
      owner_address: string;
      corridor_id: string;
      chain_id: number;
      sell_token_address: `0x${string}`;
      buy_token_address: `0x${string}`;
      sell_amount_atomic: string;
      taker: `0x${string}`;
      spender: `0x${string}`;
      claim_token: string | null;
      quote_json: QuoteResult;
      expires_at: Date;
    }>(
      `SELECT rfq_id, owner_address, corridor_id, chain_id, sell_token_address,
              buy_token_address, sell_amount_atomic, taker, spender, claim_token,
              quote_json, expires_at
       FROM firm_quotes
       WHERE rfq_id = $1 AND owner_address = $2`,
      [rfqId, ownerKey],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      rfqId: row.rfq_id,
      ownerAddress: row.owner_address,
      corridorId: row.corridor_id,
      chainId: row.chain_id,
      sellTokenAddress: row.sell_token_address,
      buyTokenAddress: row.buy_token_address,
      sellAmountAtomic: row.sell_amount_atomic,
      taker: row.taker,
      spender: row.spender,
      claimToken: row.claim_token ?? undefined,
      quote: row.quote_json,
      expiresAtMs: row.expires_at.getTime(),
    };
  }

  const state = loadState();
  const rec = state.firmQuotes?.[rfqId];
  if (!rec || rec.ownerAddress !== ownerKey) return null;
  return rec;
}
