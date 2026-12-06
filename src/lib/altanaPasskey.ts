import {
  CELO,
  createClient,
  serializeSession,
  signerFromPasskey,
  type SerializedSession,
  type Signer,
} from "@altananetwork/sdk";
import { bytesToHex, getAddress, isAddress } from "viem";
import {
  CELO_MAINNET_CHAIN_ID,
  parseTokenAmount,
} from "../../shared/corridors.js";
import type { NetworkMode, PreparedPayoutSession } from "../../shared/types.js";

export interface AltanaPasskeyState {
  status: "disconnected" | "connecting" | "connected" | "error";
  address?: `0x${string}`;
  chainId?: number;
  verifiedOwner: boolean;
  signer?: Signer;
  error?: string;
}

export type PasskeyRecoverFn = (opts: {
  chainId: number;
  rpId?: string;
}) => Promise<{ address: `0x${string}`; signer?: Signer }>;

export function formatPasskeyRecoveryError(err: unknown, rpId?: string): string {
  const raw =
    err instanceof Error
      ? err.message
      : "Passkey wallet recovery was cancelled or is unavailable in this browser.";
  const currentHost = rpId ?? (typeof window !== "undefined" ? window.location.hostname : "this origin");

  if (raw.includes("userHandle is") && raw.includes("expected 20")) {
    return (
      `Selected passkey on "${currentHost}" is not an Altana createPasskeyWallet credential ` +
      `(${raw}). WebAuthn passkeys are strictly bound to the RP ID/origin where they were created, ` +
      `so a passkey created on Altana's hosted demo cannot be recovered from "${currentHost}".`
    );
  }
  if (raw.includes("SecurityError") || raw.toLowerCase().includes("relying party")) {
    return (
      `WebAuthn RP ID mismatch on "${currentHost}": browsers only allow passkey recovery for ` +
      `the current origin's RP ID (${raw}).`
    );
  }
  return raw;
}

/**
 * Builds a public-key-only Signer stub for browser-side `grantSession` calls.
 * `grantSession` only reads `publicKey` and `type`; the matching private key
 * remains exclusively on the server in `ALTANA_SESSION_PRIVATE_KEY`.
 */
export function createPublicKeyOnlySessionSigner(params: {
  address: `0x${string}`;
  publicKey: `0x${string}`;
}): Signer {
  return {
    type: "privateKey",
    address: params.address,
    publicKey: params.publicKey,
    signDigest: async () => {
      throw new Error("Public-key-only session signer cannot sign in the browser.");
    },
  };
}

export type PasskeyCreateFn = (opts: {
  name: string;
  chainId: number;
  rpId?: string;
}) => Promise<{ address: `0x${string}`; signer?: Signer }>;

const PENDING_PASSKEY_STORAGE_KEY = "nera.pendingPasskey.v1";

interface PersistedPendingPasskey {
  address: `0x${string}`;
  id: string;
  publicKey: `0x${string}`;
  rpId?: string;
}

function savePendingPasskey(address: `0x${string}`, signer?: Signer) {
  if (typeof window === "undefined" || !signer || typeof signer !== "object") return;
  const wrapped = signer as {
    credential?: { kind?: unknown; id?: unknown; publicKey?: unknown; rpId?: unknown };
    kind?: unknown;
    id?: unknown;
    publicKey?: unknown;
    rpId?: unknown;
  };
  const candidate = wrapped.credential ?? wrapped;
  if (
    candidate.kind === "webauthn" &&
    typeof candidate.id === "string" &&
    typeof candidate.publicKey === "string"
  ) {
    try {
      const existingRaw = window.localStorage.getItem(PENDING_PASSKEY_STORAGE_KEY);
      const existing: PersistedPendingPasskey[] = existingRaw ? JSON.parse(existingRaw) : [];
      const next: PersistedPendingPasskey[] = [
        {
          address,
          id: candidate.id,
          publicKey: candidate.publicKey as `0x${string}`,
          ...(typeof candidate.rpId === "string" ? { rpId: candidate.rpId } : {}),
        },
        ...existing.filter((p) => p.address.toLowerCase() !== address.toLowerCase()),
      ].slice(0, 10);
      window.localStorage.setItem(PENDING_PASSKEY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors in restricted environments.
    }
  }
}

async function recoverUnactivatedPasskeyFromRelay(
  walletAddr: `0x${string}`,
  rpId?: string,
): Promise<Signer | null> {
  if (
    typeof window === "undefined" ||
    typeof navigator === "undefined" ||
    !navigator.credentials ||
    !CELO.relayUrl
  ) {
    return null;
  }
  try {
    const relayRes = await fetch(CELO.relayUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "wallet_getKeys",
        params: [{ address: walletAddr, chainIds: ["0xa4ec"] }],
      }),
    });
    if (!relayRes.ok) return null;
    const relayJson = (await relayRes.json()) as {
      result?: Record<string, Array<{ role?: string; type?: string; publicKey?: string }>>;
    };
    const keys = relayJson.result?.["0xa4ec"] ?? [];
    const adminKey =
      keys.find((k) => k.role === "admin" && typeof k.publicKey === "string") ??
      keys.find((k) => typeof k.publicKey === "string");
    if (!adminKey?.publicKey || !adminKey.publicKey.startsWith("0x")) {
      return null;
    }

    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const cred = (await navigator.credentials.get({
      publicKey: {
        challenge,
        ...(rpId ? { rpId } : {}),
        allowCredentials: [],
        userVerification: "preferred",
      },
    })) as PublicKeyCredential | null;
    if (!cred) return null;

    const assertion = cred.response as AuthenticatorAssertionResponse;
    if (assertion.userHandle) {
      const handleBytes = new Uint8Array(assertion.userHandle);
      if (handleBytes.length === 20) {
        const pickedAddr = bytesToHex(handleBytes);
        if (pickedAddr.toLowerCase() !== walletAddr.toLowerCase()) {
          return null;
        }
      }
    }

    const signer = signerFromPasskey({
      kind: "webauthn",
      id: cred.id,
      publicKey: adminKey.publicKey as `0x${string}`,
      ...(rpId ? { rpId } : {}),
    });
    savePendingPasskey(walletAddr, signer);
    return signer;
  } catch {
    return null;
  }
}

function findPendingPasskeySigner(address: string): Signer | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PENDING_PASSKEY_STORAGE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw) as PersistedPendingPasskey[];
    const match = list.find((p) => p.address.toLowerCase() === address.toLowerCase());
    if (!match) return null;
    return signerFromPasskey({
      kind: "webauthn",
      id: match.id,
      publicKey: match.publicKey,
      ...(match.rpId ? { rpId: match.rpId } : {}),
    });
  } catch {
    return null;
  }
}

export async function createAltanaPasskeyWallet(params?: {
  name?: string;
  chainId?: number;
  rpId?: string;
  createFn?: PasskeyCreateFn;
}): Promise<AltanaPasskeyState> {
  const name = params?.name ?? "Nera";
  const chainId = params?.chainId ?? CELO_MAINNET_CHAIN_ID;
  const rpId =
    params?.rpId ?? (typeof window !== "undefined" ? window.location.hostname : undefined);

  if (chainId !== CELO_MAINNET_CHAIN_ID) {
    return {
      status: "error",
      chainId,
      verifiedOwner: false,
      error: `Network mismatch: expected Celo Mainnet (${CELO_MAINNET_CHAIN_ID}), got chain ${chainId}.`,
    };
  }

  try {
    const create =
      params?.createFn ??
      (async (opts: { name: string; chainId: number; rpId?: string }) => {
        const client = createClient({
          chains: [CELO],
          defaultChainId: CELO.chainId,
        });
        const created = await client.createPasskeyWallet({
          name: opts.name,
          ...(opts.rpId ? { rpId: opts.rpId } : {}),
        });
        return { address: created.address, signer: created.signer };
      });

    const { address, signer } = await create({ name, chainId, rpId });
    if (!isAddress(address)) {
      return {
        status: "error",
        chainId,
        verifiedOwner: false,
        error: "Created passkey wallet returned an invalid EVM address.",
      };
    }

    savePendingPasskey(address, signer);

    return {
      status: "connected",
      address,
      chainId,
      verifiedOwner: true,
      signer,
    };
  } catch (err) {
    return {
      status: "error",
      chainId,
      verifiedOwner: false,
      error: err instanceof Error ? err.message : "Failed to create Celo passkey wallet.",
    };
  }
}

export async function connectAltanaPasskeyWallet(params?: {
  expectedOwnerAddress?: `0x${string}`;
  chainId?: number;
  rpId?: string;
  recoverFn?: PasskeyRecoverFn;
}): Promise<AltanaPasskeyState> {
  const expected = params?.expectedOwnerAddress;
  const chainId = params?.chainId ?? CELO_MAINNET_CHAIN_ID;
  const rpId =
    params?.rpId ?? (typeof window !== "undefined" ? window.location.hostname : undefined);

  if (chainId !== CELO_MAINNET_CHAIN_ID) {
    return {
      status: "error",
      chainId,
      verifiedOwner: false,
      error: `Network mismatch: expected Celo Mainnet (${CELO_MAINNET_CHAIN_ID}), got chain ${chainId}.`,
    };
  }

  try {
    const recover =
      params?.recoverFn ??
      (async (opts: { chainId: number; rpId?: string }) => {
        const client = createClient({
          chains: [CELO],
          defaultChainId: CELO.chainId,
        });
        const recovered = await client.recoverFromPasskey({
          chainId: opts.chainId,
          ...(opts.rpId ? { rpId: opts.rpId } : {}),
        });
        return { address: recovered.address, signer: recovered.signer };
      });

    const { address, signer } = await recover({ chainId, rpId });
    if (!isAddress(address)) {
      return {
        status: "error",
        chainId,
        verifiedOwner: false,
        error: "Recovered passkey wallet returned an invalid EVM address.",
      };
    }

    if (expected && address.toLowerCase() !== expected.toLowerCase()) {
      return {
        status: "error",
        address,
        chainId,
        verifiedOwner: false,
        error: `Address mismatch: connected passkey wallet ${address} does not match expected owner ${expected}.`,
      };
    }

    savePendingPasskey(address, signer);

    return {
      status: "connected",
      address,
      chainId,
      verifiedOwner: true,
      signer,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const addrMatch = msg.match(/0x[a-fA-F0-9]{40}/);
    if (msg.includes("has no keys registered in KeyStore yet") && addrMatch) {
      const walletAddr = getAddress(addrMatch[0]);
      if (expected && walletAddr.toLowerCase() !== expected.toLowerCase()) {
        return {
          status: "error",
          address: walletAddr,
          chainId,
          verifiedOwner: false,
          error: `Address mismatch: connected passkey wallet ${walletAddr} does not match expected owner ${expected}.`,
        };
      }
      const cachedSigner =
        findPendingPasskeySigner(walletAddr) ??
        (await recoverUnactivatedPasskeyFromRelay(walletAddr, rpId));
      if (cachedSigner) {
        return {
          status: "connected",
          address: walletAddr,
          chainId,
          verifiedOwner: true,
          signer: cachedSigner,
        };
      }
    }
    return {
      status: "error",
      chainId,
      verifiedOwner: false,
      error: formatPasskeyRecoveryError(err, rpId),
    };
  }
}

export async function grantPreparedPasskeySession(params: {
  mode: NetworkMode;
  mainnetExecutionEnabled: boolean;
  passkey: AltanaPasskeyState;
  prepared: PreparedPayoutSession;
}): Promise<
  | { ok: true; serialized: SerializedSession; grantTxHash?: `0x${string}`; keyId: `0x${string}` }
  | { ok: false; error: string }
> {
  const { mode, mainnetExecutionEnabled, passkey, prepared } = params;
  if (mode !== "celo-mainnet") {
    return { ok: false, error: "Switch to Celo Mainnet (42220) before granting a passkey session." };
  }
  if (!mainnetExecutionEnabled) {
    return { ok: false, error: "Mainnet execution is locked on the server." };
  }
  if (!passkey.verifiedOwner || !passkey.signer || !passkey.address) {
    return { ok: false, error: "Connect and verify your Celo passkey owner wallet first." };
  }
  if (
    passkey.address.toLowerCase() !== prepared.ownerWalletAddress.toLowerCase() ||
    prepared.chainId !== CELO_MAINNET_CHAIN_ID
  ) {
    return { ok: false, error: "Connected passkey owner or network does not match prepared session." };
  }
  if (!prepared.sessionKeyConfigured || !prepared.sessionPublicKey || !prepared.sessionAddress) {
    return {
      ok: false,
      error: "Server ALTANA_SESSION_PRIVATE_KEY is missing; cannot bind session public key.",
    };
  }

  const client = createClient({
    chains: [CELO],
    defaultChainId: CELO.chainId,
  });

  const publicOnlySessionSigner = createPublicKeyOnlySessionSigner({
    address: prepared.sessionAddress,
    publicKey: prepared.sessionPublicKey,
  });

  const granted = await client.grantSession({
    wallet: { address: prepared.ownerWalletAddress },
    signer: passkey.signer,
    sessionSigner: publicOnlySessionSigner,
    permissions: {
      calls: prepared.calls,
      spend: [
        { limit: 500_000_000_000_000_000n, period: "day" },
        {
          limit: parseTokenAmount(prepared.spendCapUsdt, 6),
          period: "day",
          token: prepared.sellTokenAddress,
        },
        {
          limit: parseTokenAmount(prepared.spendCapLocal, 6),
          period: "day",
          token: prepared.buyTokenAddress,
        },
      ],
    },
    expiry: prepared.expiryUnix,
    chainId: CELO_MAINNET_CHAIN_ID,
    agentIdentity: false,
  });

  if (granted.status !== "granted") {
    return {
      ok: false,
      error: "Onchain passkey session grant did not confirm on all legs.",
    };
  }

  return {
    ok: true,
    serialized: serializeSession(granted),
    grantTxHash: granted.transactionHash,
    keyId: granted.keyId,
  };
}
