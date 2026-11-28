import {
  BSC_TESTNET_CHAIN_ID,
  BSC_TESTNET_CNGN,
  BSC_TESTNET_USDT,
  CELO_LOCAL_STABLES,
  CELO_MAINNET_CHAIN_ID,
  CELO_SEPOLIA_CHAIN_ID,
  CELO_USDT,
  ERC8004_REGISTRIES,
  TEXTILE_BSC_TESTNET_CONTRACTS,
  TEXTILE_CELO_CONTRACTS,
} from "../../shared/corridors.js";
import type { CorridorCurrencyCode, TokenConfig } from "../../shared/types.js";

export interface LandingCorridorGroup {
  id: string;
  chainId: number;
  chainName: string;
  badge: string;
  sellToken: TokenConfig;
  feeBps: number;
  settlementContracts: Array<{ label: string; address: `0x${string}` }>;
  buyTokens: TokenConfig[];
  summary: string;
}

export interface HeroSamplePreview {
  currency: Extract<CorridorCurrencyCode, "cNGN" | "IDRX" | "wBRL">;
  freelancerName: string;
  freelancerRegion: string;
  walletMasked: string;
  amountUsdt: string;
  sampleOutput: string;
  sampleRate: string;
  dailyCapUsdt: string;
  capPercent: number;
}

export const HERO_SAMPLE_PREVIEWS: HeroSamplePreview[] = [
  {
    currency: "cNGN",
    freelancerName: "Amara Okafor",
    freelancerRegion: "Lagos, Product Design",
    walletMasked: "0x71c9…89e4",
    amountUsdt: "250.00",
    sampleOutput: "391,200 cNGN",
    sampleRate: "1 USD₮ ≈ 1,565.11 cNGN",
    dailyCapUsdt: "500.00",
    capPercent: 50,
  },
  {
    currency: "IDRX",
    freelancerName: "Budi Santoso",
    freelancerRegion: "Jakarta, Frontend Engineering",
    walletMasked: "0x4e8a…12c7",
    amountUsdt: "400.00",
    sampleOutput: "6,348,730 IDRX",
    sampleRate: "1 USD₮ ≈ 15,875.00 IDRX",
    dailyCapUsdt: "500.00",
    capPercent: 80,
  },
  {
    currency: "wBRL",
    freelancerName: "Clara Mendes",
    freelancerRegion: "São Paulo, Technical Writing",
    walletMasked: "0x9b2d…63f1",
    amountUsdt: "300.00",
    sampleOutput: "1,715.66 wBRL",
    sampleRate: "1 USD₮ ≈ 5.72 wBRL",
    dailyCapUsdt: "500.00",
    capPercent: 60,
  },
];

export const SUPPORTED_CORRIDOR_GROUPS: LandingCorridorGroup[] = [
  {
    id: "celo-mainnet",
    chainId: CELO_MAINNET_CHAIN_ID,
    chainName: "Celo Mainnet",
    badge: "Primary production corridors",
    sellToken: CELO_USDT,
    feeBps: 2,
    settlementContracts: [
      { label: "LimitOrderReactor", address: TEXTILE_CELO_CONTRACTS.limitOrderReactor },
      { label: "VaultOrderExecutor", address: TEXTILE_CELO_CONTRACTS.vaultOrderExecutor },
    ],
    buyTokens: Object.values(CELO_LOCAL_STABLES),
    summary:
      "Six local stablecoin destinations settled from Celo USD₮ (6 decimals) through Textile FX reactors.",
  },
  {
    id: "bsc-testnet",
    chainId: BSC_TESTNET_CHAIN_ID,
    chainName: "BNB Smart Chain Testnet",
    badge: "Live testnet corridor",
    sellToken: BSC_TESTNET_USDT,
    feeBps: 5,
    settlementContracts: [
      { label: "LimitOrderReactor", address: TEXTILE_BSC_TESTNET_CONTRACTS.limitOrderReactor },
    ],
    buyTokens: [BSC_TESTNET_CNGN],
    summary:
      "Testnet sandbox route pairing testnet USD₮ (18 decimals) to testnet cNGN (6 decimals).",
  },
];

export const CORRIDOR_BOUNDARY_NOTE = {
  celoSepoliaChainId: CELO_SEPOLIA_CHAIN_ID,
  celoSepoliaRegistry: ERC8004_REGISTRIES[CELO_SEPOLIA_CHAIN_ID],
  message:
    "ERC-8004 agent registration and Altana wallets support Celo Sepolia (Chain ID 11142220), but Textile FX has no Celo Sepolia reactor deployment, so Celo Sepolia is intentionally excluded from FX payout corridors.",
};
