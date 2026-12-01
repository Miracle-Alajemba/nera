import {
  CELO,
  createClient,
  serializeSession,
  type SerializedSession,
  type Signer,
} from "@altananetwork/sdk";
import { isAddress } from "viem";
import {
  CELO_MAINNET_CHAIN_ID,
  EXPECTED_OWNER_PASSKEY_WALLET,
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
}) => Promise<{ address: `0x${string}`; signer?: Signer }>;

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

export async function connectAltanaPasskeyWallet(params?: {
  expectedOwnerAddress?: `0x${string}`;
  chainId?: number;
  recoverFn?: PasskeyRecoverFn;
}): Promise<AltanaPasskeyState> {
  const expected = params?.expectedOwnerAddress ?? EXPECTED_OWNER_PASSKEY_WALLET;
  const chainId = params?.chainId ?? CELO_MAINNET_CHAIN_ID;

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
      (async (opts: { chainId: number }) => {
        const client = createClient({
          chains: [CELO],
          defaultChainId: CELO.chainId,
        });
        const recovered = await client.recoverFromPasskey({
          chainId: opts.chainId,
        });
        return { address: recovered.address, signer: recovered.signer };
      });

    const { address, signer } = await recover({ chainId });
    if (!isAddress(address)) {
      return {
        status: "error",
        chainId,
        verifiedOwner: false,
        error: "Recovered passkey wallet returned an invalid EVM address.",
      };
    }

    if (address.toLowerCase() !== expected.toLowerCase()) {
      return {
        status: "error",
        address,
        chainId,
        verifiedOwner: false,
        error: `Address mismatch: connected passkey wallet ${address} does not match expected owner ${expected}.`,
      };
    }

    return {
      status: "connected",
      address: expected,
      chainId,
      verifiedOwner: true,
      signer,
    };
  } catch (err) {
    return {
      status: "error",
      chainId,
      verifiedOwner: false,
      error:
        err instanceof Error
          ? err.message
          : "Passkey wallet recovery was cancelled or is unavailable in this browser.",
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
