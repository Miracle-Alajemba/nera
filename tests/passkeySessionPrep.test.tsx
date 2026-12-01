import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { signerFromPrivateKey } from "@altananetwork/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CELO_MAINNET_CHAIN_ID,
  EXPECTED_OWNER_PASSKEY_WALLET,
  getCorridorConfig,
} from "../shared/corridors.js";
import {
  prepareNeraPayoutSession,
  verifyAndPersistPasskeySessionGrant,
} from "../server/altana.js";
import { app } from "../server/index.js";
import { AltanaPasskeyCard } from "../src/components/AltanaPasskeyCard.js";
import {
  connectAltanaPasskeyWallet,
  createPublicKeyOnlySessionSigner,
} from "../src/lib/altanaPasskey.js";

async function postJsonLocal(
  server: http.Server,
  routePath: string,
  body: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Test HTTP server did not bind.");
  }
  const res = await fetch(`http://127.0.0.1:${addr.port}${routePath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

describe("Altana passkey owner connection & Nera payout session preparation", () => {
  const prevEnv = { ...process.env };

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...prevEnv };
  });

  it("verifies expected Celo passkey wallet and rejects address or network mismatches", async () => {
    const valid = await connectAltanaPasskeyWallet({
      recoverFn: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
    });
    expect(valid.status).toBe("connected");
    expect(valid.verifiedOwner).toBe(true);
    expect(valid.address).toBe(EXPECTED_OWNER_PASSKEY_WALLET);
    expect(valid.chainId).toBe(CELO_MAINNET_CHAIN_ID);

    const wrongAddr = await connectAltanaPasskeyWallet({
      expectedOwnerAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      recoverFn: async () => ({ address: "0x1111111111111111111111111111111111111111" }),
    });
    expect(wrongAddr.status).toBe("error");
    expect(wrongAddr.verifiedOwner).toBe(false);
    expect(wrongAddr.error).toContain("Address mismatch");

    const wrongNet = await connectAltanaPasskeyWallet({
      chainId: 97,
      recoverFn: async () => ({ address: EXPECTED_OWNER_PASSKEY_WALLET }),
    });
    expect(wrongNet.status).toBe("error");
    expect(wrongNet.verifiedOwner).toBe(false);
    expect(wrongNet.error).toContain("Network mismatch");

    // 16-byte UUID userHandle (non-Altana passkey / wrong-origin passkey) returns clear RP ID explanation
    const badUserHandle = await connectAltanaPasskeyWallet({
      rpId: "localhost",
      recoverFn: async (opts) => {
        expect(opts.rpId).toBe("localhost");
        throw new Error(
          "Passkey userHandle is 16 bytes (got 0x11223344556677889900aabbccddeeff), expected 20 (an Ethereum address). This passkey was not created by createPasskeyWallet.",
        );
      },
    });
    expect(badUserHandle.status).toBe("error");
    expect(badUserHandle.verifiedOwner).toBe(false);
    expect(badUserHandle.error).toContain("WebAuthn passkeys are strictly bound to the RP ID/origin");
    expect(badUserHandle.error).toContain("localhost");

    // Wrong RP ID SecurityError returns clear RP ID mismatch explanation
    const wrongRp = await connectAltanaPasskeyWallet({
      rpId: "localhost",
      recoverFn: async () => {
        throw new Error("SecurityError: The relying party ID is not a registrable domain suffix.");
      },
    });
    expect(wrongRp.status).toBe("error");
    expect(wrongRp.verifiedOwner).toBe(false);
    expect(wrongRp.error).toContain("WebAuthn RP ID mismatch");
  });

  it("prepares strictly scoped Celo Mainnet payout sessions and rejects mismatch, expiry, and spoofing", async () => {
    delete process.env.ALTANA_SESSION_PRIVATE_KEY;
    const corridor = getCorridorConfig("celo-mainnet", "cNGN");

    const okRes = prepareNeraPayoutSession({
      ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      chainId: CELO_MAINNET_CHAIN_ID,
      destinationCurrency: "cNGN",
      spendCapUsdt: "150",
      spendCapLocal: "240000",
      expiryHours: 24,
      nowSec: 1_700_000_000,
    });
    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;

    expect(okRes.prepared.status).toBe("prepared_not_granted");
    expect(okRes.prepared.chainId).toBe(42220);
    expect(okRes.prepared.allowedContracts).toEqual([corridor.settlementContracts[0]]);
    expect(okRes.prepared.calls).toEqual([
      { to: corridor.sellToken.address, signature: "approve(address,uint256)" },
      { to: corridor.settlementContracts[0] },
      { to: corridor.buyToken.address, signature: "transfer(address,uint256)" },
    ]);
    expect(okRes.prepared.expiryUnix).toBe(1_700_000_000 + 24 * 3600);
    expect(okRes.prepared.sessionKeyConfigured).toBe(false);
    expect(okRes.prepared.sessionPublicKey).toBeUndefined();

    // Rejects network mismatch
    const badNet = prepareNeraPayoutSession({
      ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      chainId: 97,
      destinationCurrency: "cNGN",
      spendCapUsdt: "150",
      spendCapLocal: "240000",
      expiryHours: 24,
    });
    expect(badNet.ok).toBe(false);
    if (!badNet.ok) expect(badNet.error).toContain("Network mismatch");

    // Rejects owner address mismatch when expectedOwnerAddress is pinned
    const badOwner = prepareNeraPayoutSession({
      ownerWalletAddress: "0x9999999999999999999999999999999999999999",
      expectedOwnerAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      chainId: CELO_MAINNET_CHAIN_ID,
      destinationCurrency: "cNGN",
      spendCapUsdt: "150",
      spendCapLocal: "240000",
      expiryHours: 24,
    });
    expect(badOwner.ok).toBe(false);
    if (!badOwner.ok) expect(badOwner.error).toContain("Owner wallet mismatch");

    // Rejects invalid/expired or overly long expiry
    const zeroExpiry = prepareNeraPayoutSession({
      ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      chainId: CELO_MAINNET_CHAIN_ID,
      destinationCurrency: "cNGN",
      spendCapUsdt: "150",
      spendCapLocal: "240000",
      expiryHours: 0,
    });
    expect(zeroExpiry.ok).toBe(false);
    if (!zeroExpiry.ok) expect(zeroExpiry.error).toContain("expiry");

    const excessiveExpiry = prepareNeraPayoutSession({
      ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      chainId: CELO_MAINNET_CHAIN_ID,
      destinationCurrency: "cNGN",
      spendCapUsdt: "150",
      spendCapLocal: "240000",
      expiryHours: 500,
    });
    expect(excessiveExpiry.ok).toBe(false);
    if (!excessiveExpiry.ok) expect(excessiveExpiry.error).toContain("expiry");

    // Rejects client-side permission spoofing over HTTP route
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const spoofRes = await postJsonLocal(server, "/api/wallet/prepare-session", {
        ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
        chainId: CELO_MAINNET_CHAIN_ID,
        destinationCurrency: "cNGN",
        spendCapUsdt: "150",
        spendCapLocal: "240000",
        expiryHours: 24,
        permissions: { calls: [{ to: "0xdead000000000000000000000000000000000000" }] },
      });
      expect(spoofRes.status).toBe(400);
      expect(spoofRes.json.ok).toBe(false);
      expect(String(spoofRes.json.error)).toContain("Client-supplied permission overrides are rejected");
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("renders AltanaPasskeyCard states clearly without granting onchain", () => {
    const prep = prepareNeraPayoutSession({
      ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
      chainId: CELO_MAINNET_CHAIN_ID,
      destinationCurrency: "cNGN",
      spendCapUsdt: "150",
      spendCapLocal: "240000",
      expiryHours: 24,
    });
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const html = renderToStaticMarkup(
      <AltanaPasskeyCard
        passkey={{
          status: "connected",
          address: EXPECTED_OWNER_PASSKEY_WALLET,
          chainId: CELO_MAINNET_CHAIN_ID,
          verifiedOwner: true,
        }}
        prepared={prep.prepared}
        preparing={false}
        prepareError={null}
        onConnectPasskey={vi.fn()}
        onDisconnectPasskey={vi.fn()}
        onPrepareSession={vi.fn()}
      />,
    );

    expect(html).toContain(EXPECTED_OWNER_PASSKEY_WALLET);
    expect(html).toContain("Owner Verified (42220)");
    expect(html).toContain("Prepared · Not Granted Onchain");
    expect(html).toContain("Generic 1-hour wallet-only sessions are not used");
    expect(html).toContain("Authorize &amp; Grant Celo Mainnet Session");
    expect(html).toContain("Disabled in Demo Sandbox.");
  });

  it("binds public-key-only browser signer to server ALTANA_SESSION_PRIVATE_KEY and rejects key/scope mismatches", async () => {
    const tempState = path.join(os.tmpdir(), `nera-passkey-bind-${process.pid}.json`);
    process.env.NERA_STATE_FILE = tempState;
    process.env.ENABLE_MAINNET_EXECUTION = "true";
    const testSessionPriv =
      "0x1111111111111111111111111111111111111111111111111111111111111111" as const;
    const otherSessionPriv =
      "0x2222222222222222222222222222222222222222222222222222222222222222" as const;
    process.env.ALTANA_SESSION_PRIVATE_KEY = testSessionPriv;

    try {
      const prep = prepareNeraPayoutSession({
        ownerWalletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
        chainId: CELO_MAINNET_CHAIN_ID,
        destinationCurrency: "cNGN",
        spendCapUsdt: "150",
        spendCapLocal: "240000",
        expiryHours: 24,
        nowSec: 1_700_000_000,
      });
      expect(prep.ok).toBe(true);
      if (!prep.ok) return;

      expect(prep.prepared.sessionKeyConfigured).toBe(true);
      expect(prep.prepared.sessionPublicKey).toBe(signerFromPrivateKey(testSessionPriv).publicKey);
      expect(prep.prepared.sessionAddress).toBe(signerFromPrivateKey(testSessionPriv).address);

      // Browser public-key-only stub carries no private key and refuses signDigest
      const publicOnly = createPublicKeyOnlySessionSigner({
        address: prep.prepared.sessionAddress!,
        publicKey: prep.prepared.sessionPublicKey!,
      });
      expect(publicOnly.publicKey).toBe(prep.prepared.sessionPublicKey);
      await expect(
        publicOnly.signDigest(
          "0x0000000000000000000000000000000000000000000000000000000000000000",
        ),
      ).rejects.toThrow("Public-key-only session signer cannot sign");

      // Mismatched publicKey is rejected by deserializeSession key-binding check
      const mismatchKeyRes = verifyAndPersistPasskeySessionGrant({
        mode: "celo-mainnet",
        destinationCurrency: "cNGN",
        serialized: {
          walletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
          publicKey: signerFromPrivateKey(otherSessionPriv).publicKey,
          permissions: { calls: prep.prepared.calls, spend: [] },
          expiry: prep.prepared.expiryUnix,
        },
        spendCapUsdt: "150",
        spendCapLocal: "240000",
        nowSec: 1_700_000_000,
      });
      expect(mismatchKeyRes.ok).toBe(false);
      if (!mismatchKeyRes.ok) {
        expect(mismatchKeyRes.error).toContain("Session public/private key mismatch");
      }

      // Broad/unallowlisted permission scope is rejected even with matching key
      const broadScopeRes = verifyAndPersistPasskeySessionGrant({
        mode: "celo-mainnet",
        destinationCurrency: "cNGN",
        serialized: {
          walletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
          publicKey: prep.prepared.sessionPublicKey!,
          permissions: {
            calls: [
              ...prep.prepared.calls,
              { to: "0xdead000000000000000000000000000000000000" },
            ],
            spend: [],
          },
          expiry: prep.prepared.expiryUnix,
        },
        spendCapUsdt: "150",
        spendCapLocal: "240000",
        nowSec: 1_700_000_000,
      });
      expect(broadScopeRes.ok).toBe(false);
      if (!broadScopeRes.ok) {
        expect(broadScopeRes.error).toContain("strictly scoped");
      }

      // Valid key + owner + scope persists cleanly
      const validRes = verifyAndPersistPasskeySessionGrant({
        mode: "celo-mainnet",
        destinationCurrency: "cNGN",
        serialized: {
          walletAddress: EXPECTED_OWNER_PASSKEY_WALLET,
          publicKey: prep.prepared.sessionPublicKey!,
          permissions: { calls: prep.prepared.calls, spend: [] },
          expiry: prep.prepared.expiryUnix,
        },
        grantTxHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        spendCapUsdt: "150",
        spendCapLocal: "240000",
        nowSec: 1_700_000_000,
      });
      expect(validRes.ok).toBe(true);
      if (validRes.ok) {
        expect(validRes.session.status).toBe("enforced_onchain");
        expect(validRes.session.walletAddress).toBe(EXPECTED_OWNER_PASSKEY_WALLET);
        expect(validRes.session.sessionPublicKey).toBe(prep.prepared.sessionPublicKey);
      }
    } finally {
      if (fs.existsSync(tempState)) fs.unlinkSync(tempState);
    }
  });
});
