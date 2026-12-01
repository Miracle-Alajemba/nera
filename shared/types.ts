export type NetworkMode = "demo" | "bsc-testnet" | "celo-mainnet";

export type CorridorCurrencyCode = "cNGN" | "IDRX" | "wBRL" | "wARS" | "wMXN" | "wCOP";

export interface TokenConfig {
  symbol: string;
  name: string;
  address: `0x${string}`;
  decimals: number;
}

export interface CorridorConfig {
  id: string;
  chainId: number;
  chainName: string;
  sellToken: TokenConfig;
  buyToken: TokenConfig;
  feeBps: number;
  textileSupported: boolean;
  settlementContracts: `0x${string}`[];
  explorerBaseUrl: string;
}

export interface QuoteResult {
  mode: "live_preview" | "firm_quote" | "simulated_fallback" | "unavailable";
  unavailableReason?: "unsupported_corridor" | "no_quote" | "invalid_amount" | "network_error";
  quoteReason?: string;
  chainId: number;
  sellSymbol: string;
  buySymbol: string;
  sellDecimals: number;
  buyDecimals: number;
  sellAmountAtomic: string;
  takerPaysAtomic: string;
  buyAmountAtomic: string;
  feeAmountAtomic: string;
  rateRay: string;
  effectiveRateDisplay: string;
  availableSellAmountAtomic?: string;
  rfqId?: string;
  claimToken?: string;
  expiresAt?: string;
  orderDeadline?: string;
  reactor?: `0x${string}`;
  spender?: `0x${string}`;
  transactions?: {
    approval?: {
      to: `0x${string}`;
      data: `0x${string}`;
      value: string;
      chainId: number;
    };
    swap?: {
      to: `0x${string}`;
      data: `0x${string}`;
      value: string;
      chainId: number;
    };
  };
  fetchedAt: string;
  note: string;
}

export interface SessionPermissionsConfig {
  spendCapUsdt: string; // human readable, e.g. "250"
  spendCapLocal: string; // human readable, e.g. "400000"
  expiryHours: number;
  allowedContracts: `0x${string}`[];
  allowTokenApproval: boolean;
  allowSwapExecution: boolean;
  allowFreelancerTransfer: boolean;
}

export interface ActiveSessionInfo {
  status: "unconfigured" | "ui_draft" | "enforced_onchain" | "expired" | "revoked";
  walletAddress?: `0x${string}`;
  sessionPublicKey?: `0x${string}`;
  keyId?: `0x${string}`;
  chainId?: number;
  expiryUnix?: number;
  spendCapUsdt?: string;
  spendCapLocal?: string;
  buyTokenAddress?: `0x${string}`;
  buySymbol?: string;
  allowedContracts: `0x${string}`[];
  grantTxHash?: `0x${string}`;
  revokeTxHash?: `0x${string}`;
  keystoreExplorerUrl?: string;
}

export interface PreparedPayoutSession {
  status: "prepared_not_granted";
  ownerWalletAddress: `0x${string}`;
  chainId: number;
  chainName: string;
  corridorId: string;
  sellTokenAddress: `0x${string}`;
  buyTokenAddress: `0x${string}`;
  buySymbol: string;
  allowedContracts: `0x${string}`[];
  calls: Array<{ to: `0x${string}`; signature?: string }>;
  spendCapUsdt: string;
  spendCapLocal: string;
  expiryUnix: number;
  expiryHours: number;
  sessionAddress?: `0x${string}`;
  sessionPublicKey?: `0x${string}`;
  sessionKeyConfigured: boolean;
  note: string;
}

export interface IdentityAttributionStatus {
  erc8004: {
    status: "not_registered" | "registered" | "error";
    registryAddress: `0x${string}`;
    chainId: number;
    agentId?: string;
    txHash?: `0x${string}`;
    agentPageUrl?: string;
  };
  attribution: {
    status: "not_configured" | "configured" | "invalid";
    code?: string;
    combinedCodes?: string[];
    repoSlug?: string;
    repoMatchesCode?: boolean;
    verifiedOnTx?: boolean;
    verifiedTxHash?: `0x${string}`;
    verifiedCodes?: string[];
    error?: string;
  };
  textile: {
    hasLiveKey: boolean;
    hasTestKey: boolean;
    previewAvailable: boolean;
  };
  altana: {
    configured: boolean;
    walletAddress?: `0x${string}`;
    nativeBalanceDisplay?: string;
    usdtBalanceDisplay?: string;
    cngnBalanceDisplay?: string;
    mainnetExecutionEnabled: boolean;
  };
}

export interface PayoutDraft {
  id: string;
  recipientName: string;
  recipientWallet: string;
  outsideTeamConfirmed: boolean;
  recipientConsentConfirmed: boolean;
  amountUsdt: string;
  destinationCurrency: CorridorCurrencyCode;
  note?: string;
  createdAt: string;
}

export interface PolicyEvaluation {
  allowed: boolean;
  enforcementLayer: "ui_policy_draft" | "altana_onchain_session";
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

export interface PayoutActivityItem {
  id: string;
  idempotencyKey?: string;
  draftId?: string;
  mode: "simulated" | "testnet" | "mainnet";
  status: "awaiting_review" | "pending" | "confirmed" | "failed" | "revoked";
  recipientName: string;
  recipientWallet: string;
  sellAmountDisplay: string;
  sellSymbol: string;
  buyAmountDisplay: string;
  buySymbol: string;
  feeDisplay: string;
  rateDisplay: string;
  quoteType?: "indicative_preview" | "firm_quote" | "none";
  quoteExpiresAt?: string;
  chainId?: number;
  networkName?: string;
  settlementContract?: string;
  sessionStatusAtExecution?: ActiveSessionInfo["status"];
  note?: string;
  callsId?: string;
  txHash?: string;
  explorerUrl?: string;
  attributionVerified?: boolean;
  attributionCodes?: string[];
  rfqId?: string;
  errorMessage?: string;
  createdAt: string;
}
