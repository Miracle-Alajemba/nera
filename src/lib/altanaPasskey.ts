import { CELO, createClient } from "@altananetwork/sdk";
import { isAddress } from "viem";
import { CELO_MAINNET_CHAIN_ID, EXPECTED_OWNER_PASSKEY_WALLET } from "../../shared/corridors.js";

export interface AltanaPasskeyState {
  status: "disconnected" | "connecting" | "connected" | "error";
  address?: `0x${string}`;
  chainId?: number;
  verifiedOwner: boolean;
  error?: string;
}

export type PasskeyRecoverFn = (opts: {
  chainId: number;
}) => Promise<{ address: `0x${string}` }>;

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
        return { address: recovered.address };
      });

    const { address } = await recover({ chainId });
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
