import { getAddress, isAddress } from "viem";
import { BSC_TESTNET_CHAIN_ID, CELO_MAINNET_CHAIN_ID, CELO_SEPOLIA_CHAIN_ID } from "../../shared/corridors.js";
import type { NetworkMode } from "../../shared/types.js";

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(
    event: "accountsChanged" | "chainChanged" | "disconnect",
    listener: (...args: unknown[]) => void,
  ): void;
  removeListener?(
    event: "accountsChanged" | "chainChanged" | "disconnect",
    listener: (...args: unknown[]) => void,
  ): void;
}

export interface OwnerWalletState {
  status: "disconnected" | "connecting" | "connected" | "error";
  address?: `0x${string}`;
  chainId?: number;
  error?: string;
}

const KNOWN_CHAINS: Record<number, string> = {
  1: "Ethereum Mainnet",
  56: "BNB Smart Chain",
  [BSC_TESTNET_CHAIN_ID]: "BNB Smart Chain Testnet",
  [CELO_MAINNET_CHAIN_ID]: "Celo Mainnet",
  [CELO_SEPOLIA_CHAIN_ID]: "Celo Sepolia",
};

export function getInjectedProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  const eth = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
  if (!eth || typeof eth.request !== "function") return null;
  return eth;
}

export function parseChainId(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    const parsed = trimmed.startsWith("0x") ? Number.parseInt(trimmed, 16) : Number(trimmed);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

export function getChainLabel(chainId: number | undefined): string {
  if (!chainId) return "Unknown chain";
  return KNOWN_CHAINS[chainId] ?? `Chain ${chainId}`;
}

export function getExpectedChainForMode(mode: NetworkMode): {
  chainId: number;
  chainName: string;
} {
  if (mode === "bsc-testnet") {
    return { chainId: BSC_TESTNET_CHAIN_ID, chainName: "BNB Smart Chain Testnet" };
  }
  return { chainId: CELO_MAINNET_CHAIN_ID, chainName: "Celo Mainnet" };
}

export function isChainSupportedForMode(
  chainId: number | undefined,
  mode: NetworkMode,
): boolean {
  if (!chainId) return false;
  return chainId === getExpectedChainForMode(mode).chainId;
}

/**
 * Connects to an EIP-1193 browser wallet strictly read-only.
 * Never requests signatures, transactions, or automatic network switches.
 */
export async function connectReadOnlyOwnerWallet(
  provider: Eip1193Provider | null,
): Promise<OwnerWalletState> {
  if (!provider) {
    return {
      status: "error",
      error:
        "No browser wallet detected. Install or unlock an EIP-1193 wallet, or continue in Demo Sandbox without connecting.",
    };
  }

  try {
    const accountsRaw = await provider.request({ method: "eth_requestAccounts" });
    const accounts = Array.isArray(accountsRaw) ? accountsRaw : [];
    const first = typeof accounts[0] === "string" ? accounts[0] : "";
    if (!first || !isAddress(first)) {
      return {
        status: "error",
        error: "Wallet did not return a valid public address.",
      };
    }

    const chainRaw = await provider.request({ method: "eth_chainId" });
    const chainId = parseChainId(chainRaw);

    return {
      status: "connected",
      address: getAddress(first),
      chainId,
    };
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
    if (code === 4001) {
      return {
        status: "error",
        error: "Connection request was rejected in your browser wallet.",
      };
    }
    if (code === -32002) {
      return {
        status: "error",
        error: "A wallet connection prompt is already open in your browser extension.",
      };
    }
    return {
      status: "error",
      error: err instanceof Error ? err.message : "Failed to connect browser wallet.",
    };
  }
}

const CELO_MAINNET_CHAIN_HEX = "0xa4ec"; // 42220

export async function ensureCeloMainnetNetwork(
  provider: Eip1193Provider | null,
): Promise<number | undefined> {
  if (!provider) return undefined;
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: CELO_MAINNET_CHAIN_HEX }],
    });
    return CELO_MAINNET_CHAIN_ID;
  } catch (err) {
    const code =
      typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
    if (code === 4902) {
      try {
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: CELO_MAINNET_CHAIN_HEX,
              chainName: "Celo Mainnet",
              nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
              rpcUrls: ["https://forno.celo.org"],
              blockExplorerUrls: ["https://celoscan.io"],
            },
          ],
        });
        return CELO_MAINNET_CHAIN_ID;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

export function attachOwnerWalletListeners(
  provider: Eip1193Provider,
  handlers: {
    onAccountChange: (address: `0x${string}` | null) => void;
    onChainChange: (chainId: number | undefined) => void;
    onDisconnect: () => void;
  },
): () => void {
  if (!provider.on || !provider.removeListener) {
    return () => {};
  }

  const handleAccounts = (accountsRaw: unknown) => {
    const accounts = Array.isArray(accountsRaw) ? accountsRaw : [];
    const first = typeof accounts[0] === "string" ? accounts[0] : "";
    if (!first || !isAddress(first)) {
      handlers.onAccountChange(null);
      return;
    }
    handlers.onAccountChange(getAddress(first));
  };

  const handleChain = (chainRaw: unknown) => {
    handlers.onChainChange(parseChainId(chainRaw));
  };

  const handleDisconnect = () => {
    handlers.onDisconnect();
  };

  provider.on("accountsChanged", handleAccounts);
  provider.on("chainChanged", handleChain);
  provider.on("disconnect", handleDisconnect);

  return () => {
    provider.removeListener?.("accountsChanged", handleAccounts);
    provider.removeListener?.("chainChanged", handleChain);
    provider.removeListener?.("disconnect", handleDisconnect);
  };
}
