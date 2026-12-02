import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordedQueries: Array<{ text: string; params: unknown[] | undefined }> = [];
let nextQueryResult: { rows: Record<string, unknown>[]; rowCount: number } = {
  rows: [],
  rowCount: 0,
};

vi.mock("pg", () => {
  class MockPool {
    async query(text: string, params?: unknown[]) {
      recordedQueries.push({ text, params });
      return nextQueryResult;
    }
    async connect() {
      return {
        query: async (text: string, params?: unknown[]) => {
          recordedQueries.push({ text, params });
          return nextQueryResult;
        },
        release: () => undefined,
      };
    }
    async end() {
      return undefined;
    }
  }
  return { Pool: MockPool };
});

import { resetDbPoolForTests } from "../server/db.js";
import {
  acquirePayoutLock,
  consumeAuthChallenge,
  createAuthChallenge,
  createAuthSession,
  getAuthSession,
  getTenantFirmQuote,
  releasePayoutLock,
  saveTenantFirmQuote,
} from "../server/state.js";

describe("Postgres adapter in server/state.ts", () => {
  const prevEnv = { ...process.env };

  beforeEach(async () => {
    recordedQueries.length = 0;
    nextQueryResult = { rows: [], rowCount: 0 };
    process.env.DATABASE_URL = "postgres://nera:test@localhost:5432/nera";
    await resetDbPoolForTests();
  });

  afterEach(async () => {
    process.env = { ...prevEnv };
    await resetDbPoolForTests();
  });

  it("persists and atomically consumes auth challenges and auth sessions in Postgres", async () => {
    await createAuthChallenge({
      nonce: "nonce_123",
      ownerAddress: "0xabc",
      message: "Sign in",
      expiresAtMs: Date.now() + 60_000,
      usedAtMs: null,
    });

    expect(recordedQueries.some((q) => q.text.includes("INSERT INTO auth_challenges"))).toBe(true);

    nextQueryResult = {
      rows: [
        {
          nonce: "nonce_123",
          owner_address: "0xabc",
          message: "Sign in",
          expires_at: new Date(Date.now() + 60_000),
          used_at: new Date(),
        },
      ],
      rowCount: 1,
    };
    const consumed = await consumeAuthChallenge({ nonce: "nonce_123", ownerAddress: "0xabc" });
    expect(consumed?.nonce).toBe("nonce_123");
    expect(
      recordedQueries.some((q) => q.text.includes("UPDATE auth_challenges") && q.text.includes("used_at IS NULL")),
    ).toBe(true);

    await createAuthSession({
      sessionId: "sess_1",
      ownerAddress: "0xabc",
      csrfToken: "csrf_1",
      expiresAtMs: Date.now() + 60_000,
      revokedAtMs: null,
    });
    expect(recordedQueries.some((q) => q.text.includes("INSERT INTO auth_sessions"))).toBe(true);

    nextQueryResult = {
      rows: [
        {
          session_id: "sess_1",
          owner_address: "0xabc",
          csrf_token: "csrf_1",
          expires_at: new Date(Date.now() + 60_000),
          revoked_at: null,
        },
      ],
      rowCount: 1,
    };
    const fetchedSession = await getAuthSession("sess_1");
    expect(fetchedSession?.csrfToken).toBe("csrf_1");
  });

  it("persists tenant-scoped firm quotes and payout locks in Postgres", async () => {
    await saveTenantFirmQuote({
      rfqId: "rfq_pg_1",
      ownerAddress: "0xowner",
      corridorId: "celo-cngn",
      chainId: 42220,
      sellTokenAddress: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
      buyTokenAddress: "0x765DE816845861e75A25fCA122bb6898B8B1282a",
      sellAmountAtomic: "10000000",
      taker: "0x214028084498361C6Bb495891da86C80088F6c50",
      spender: "0x1111111111111111111111111111111111111111",
      expiresAtMs: Date.now() + 60_000,
      quote: {
        mode: "firm_quote",
        chainId: 42220,
        sellSymbol: "USDT",
        buySymbol: "cNGN",
        sellDecimals: 6,
        buyDecimals: 6,
        sellAmountAtomic: "10000000",
        takerPaysAtomic: "10000000",
        buyAmountAtomic: "15000000000",
        feeAmountAtomic: "0",
        rateRay: "1500",
        effectiveRateDisplay: "1 USD₮ ≈ 1,500.00 cNGN",
        rfqId: "rfq_pg_1",
        fetchedAt: new Date().toISOString(),
        note: "pg test",
      },
    });
    expect(recordedQueries.some((q) => q.text.includes("INSERT INTO firm_quotes"))).toBe(true);

    nextQueryResult = { rows: [], rowCount: 0 };
    const crossTenant = await getTenantFirmQuote("rfq_pg_1", "0xother");
    expect(crossTenant).toBeNull();

    nextQueryResult = { rows: [{ lock_key: "key_1" }], rowCount: 1 };
    const locked = await acquirePayoutLock("0xowner", ["key_1"]);
    expect(locked).toBe(true);
    expect(recordedQueries.some((q) => q.text.includes("INSERT INTO payout_locks"))).toBe(true);

    await releasePayoutLock("0xowner", ["key_1"]);
    expect(recordedQueries.some((q) => q.text.includes("DELETE FROM payout_locks"))).toBe(true);
  });
});
