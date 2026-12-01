import type { CorridorConfig, CorridorCurrencyCode, NetworkMode } from "./types.js";

export const CELO_MAINNET_CHAIN_ID = 42220;
export const CELO_SEPOLIA_CHAIN_ID = 11142220;
export const BSC_TESTNET_CHAIN_ID = 97;
export const EXPECTED_OWNER_PASSKEY_WALLET =
  "0x214028084498361C6Bb495891da86C80088F6c50" as `0x${string}`;
export const MAX_SESSION_EXPIRY_HOURS = 168;
export const MAX_PREPARED_SPEND_CAP_USDT = 10_000;

export const ERC8004_REGISTRIES: Record<number, `0x${string}`> = {
  [CELO_MAINNET_CHAIN_ID]: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  [CELO_SEPOLIA_CHAIN_ID]: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  [BSC_TESTNET_CHAIN_ID]: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
};

export const TEXTILE_CELO_CONTRACTS = {
  limitOrderReactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3" as `0x${string}`,
  vaultOrderExecutor: "0x01b006d5c687bde182aa36F542f1f014144742e2" as `0x${string}`,
  feeController: "0x356f4FBe18893997D2F893AE8860eD6060b4521d" as `0x${string}`,
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as `0x${string}`,
};

export const TEXTILE_BSC_TESTNET_CONTRACTS = {
  limitOrderReactor: "0x65B2f3847b391783e15554D5f2826FBaF318a7Df" as `0x${string}`,
  feeController: "0x65DED1F0270Dd86e9A920dd79caDDB50B67CbdC5" as `0x${string}`,
};

export const CELO_USDT = {
  symbol: "USD₮",
  name: "Tether USD",
  address: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e" as `0x${string}`,
  decimals: 6,
};

export const CELO_LOCAL_STABLES: Record<
  CorridorCurrencyCode,
  { symbol: CorridorCurrencyCode; name: string; address: `0x${string}`; decimals: number }
> = {
  cNGN: {
    symbol: "cNGN",
    name: "Compliant Naira",
    address: "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f",
    decimals: 6,
  },
  IDRX: {
    symbol: "IDRX",
    name: "Indonesian Rupiah Stablecoin",
    address: "0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22",
    decimals: 2,
  },
  wBRL: {
    symbol: "wBRL",
    name: "Wrapped Brazilian Real",
    address: "0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0",
    decimals: 18,
  },
  wARS: {
    symbol: "wARS",
    name: "Ripio Argentine Peso",
    address: "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D",
    decimals: 18,
  },
  wMXN: {
    symbol: "wMXN",
    name: "Ripio Mexican Peso",
    address: "0x337E7456B420bD3481e7FA61fA9850343d610d34",
    decimals: 18,
  },
  wCOP: {
    symbol: "wCOP",
    name: "Ripio Colombian Peso",
    address: "0x8a1D45e102e886510e891d2Ec656a708991e2D76",
    decimals: 18,
  },
};

export const BSC_TESTNET_USDT = {
  symbol: "USD₮",
  name: "Testnet USDT",
  address: "0x337610d27c682E347C9cD60BD4b3b107C9d34dDd" as `0x${string}`,
  decimals: 18,
};

export const BSC_TESTNET_CNGN = {
  symbol: "cNGN",
  name: "Testnet cNGN",
  address: "0x8a078b182bA9649c03982c2a80CDcc81cdc99dA8" as `0x${string}`,
  decimals: 6,
};

export function getCorridorConfig(
  mode: NetworkMode,
  currency: CorridorCurrencyCode = "cNGN",
): CorridorConfig {
  if (mode === "bsc-testnet") {
    return {
      id: "bsc-testnet-usdt-cngn",
      chainId: BSC_TESTNET_CHAIN_ID,
      chainName: "BNB Smart Chain Testnet",
      sellToken: BSC_TESTNET_USDT,
      buyToken: BSC_TESTNET_CNGN,
      feeBps: 5,
      textileSupported: true,
      settlementContracts: [TEXTILE_BSC_TESTNET_CONTRACTS.limitOrderReactor],
      explorerBaseUrl: "https://testnet.bscscan.com",
    };
  }

  const buyToken = CELO_LOCAL_STABLES[currency] ?? CELO_LOCAL_STABLES.cNGN;
  return {
    id: `celo-usdt-${buyToken.symbol.toLowerCase()}`,
    chainId: CELO_MAINNET_CHAIN_ID,
    chainName: "Celo Mainnet",
    sellToken: CELO_USDT,
    buyToken,
    feeBps: 2,
    textileSupported: true,
    settlementContracts: [
      TEXTILE_CELO_CONTRACTS.limitOrderReactor,
      TEXTILE_CELO_CONTRACTS.vaultOrderExecutor,
    ],
    explorerBaseUrl: "https://celoscan.io",
  };
}

export function getExplorerTxUrl(chainId: number, txHash: string): string {
  if (chainId === BSC_TESTNET_CHAIN_ID) {
    return `https://testnet.bscscan.com/tx/${txHash}`;
  }
  if (chainId === CELO_SEPOLIA_CHAIN_ID) {
    return `https://sepolia.celoscan.io/tx/${txHash}`;
  }
  return `https://celoscan.io/tx/${txHash}`;
}

export function getAltanaExplorerWalletUrl(chainId: number, address: string): string {
  const isTestnet = chainId === BSC_TESTNET_CHAIN_ID || chainId === CELO_SEPOLIA_CHAIN_ID;
  const host = isTestnet ? "https://testnet.altana.network" : "https://explorer.altana.network";
  return `${host}/wallet/${address}`;
}

export function parseTokenAmount(human: string, decimals: number): bigint {
  const cleaned = human.trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid token amount: ${human}`);
  }
  const [whole, frac = ""] = cleaned.split(".");
  if (frac.length > decimals) {
    return BigInt(whole + frac.slice(0, decimals));
  }
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

export function formatTokenAmount(atomic: string | bigint, decimals: number, maxFrac = 4): string {
  const val = typeof atomic === "bigint" ? atomic : BigInt(atomic || "0");
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0");
  const trimmedFrac = frac.slice(0, maxFrac).replace(/0+$/, "");
  const formattedWhole = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${formattedWhole}${trimmedFrac ? `.${trimmedFrac}` : ""}`;
}
