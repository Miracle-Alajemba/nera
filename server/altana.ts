import {
  BNB_TESTNET,
  CELO,
  CELO_SEPOLIA,
  agentPageUrl,
  attributionCodes,
  attributionTag,
  buildErc8004RegisterCall,
  buildErc8004SetAgentUriCall,
  createClient,
  decodeErc8004AgentUri,
  deserializeSession,
  encodeErc8004AgentUri,
  erc8004AgentCount,
  erc8004Registry,
  getErc8004Agent,
  registerErc8004Agent,
  serializeSession,
  setErc8004AgentUri,
  signerFromPrivateKey,
  tagCalls,
  withErc8004Registration,
  type NetworkConfig,
} from "@altananetwork/sdk";
import {
  ERC_8021_MARKER,
  codeFromRepo,
  fromDataSuffix,
  toDataSuffix,
  verifyTx,
} from "@celo/attribution-tags";
import { createPublicClient, encodeFunctionData, erc20Abi, http, isAddress, type Hex } from "viem";
import {
  BSC_TESTNET_CHAIN_ID,
  CELO_MAINNET_CHAIN_ID,
  ERC8004_REGISTRIES,
  EXPECTED_OWNER_PASSKEY_WALLET,
  MAX_PREPARED_SPEND_CAP_USDT,
  MAX_SESSION_EXPIRY_HOURS,
  getAltanaExplorerWalletUrl,
  getCorridorConfig,
  getExplorerTxUrl,
  parseTokenAmount,
} from "../shared/corridors.js";
import type {
  ActiveSessionInfo,
  CorridorConfig,
  CorridorCurrencyCode,
  IdentityAttributionStatus,
  NetworkMode,
  PreparedPayoutSession,
  QuoteResult,
  SessionPermissionsConfig,
} from "../shared/types.js";
import {
  getTenantIdentity,
  getTenantSession,
  listTenantActivities,
  loadState,
  saveState,
  saveTenantIdentity,
  saveTenantSession,
  type PersistedIdentityState,
  type PersistedSessionState,
} from "./state.js";
import { getTextileApiKeyForChain, submitTextileSwapHash } from "./textile.js";

export const LOOPS_ASSIGNED_ATTRIBUTION_CODE = "celo_d9e3c2fd94e6";
export const REPO_DERIVED_ATTRIBUTION_CODE = "celo_6a9ac2fb8a96";

const VALID_ATTRIBUTION_CODE = /^[a-z0-9_]{1,32}$/;
const ERC_8021_MARKER_BYTES = (ERC_8021_MARKER.length - 2) / 2;
const NATIVE_GAS_DAILY_CAP = 500_000_000_000_000_000n; // 0.5 native token/day for relay gas
export const MIN_ERC8004_GAS_BALANCE_WEI = 10_000_000_000_000_000n; // 0.01 CELO / native token minimum preflight

function isValidPrivateKey(value: string | undefined): value is Hex {
  return Boolean(value && /^0x[0-9a-fA-F]{64}$/.test(value.trim()));
}

function getNetworkConfigForMode(mode: NetworkMode): NetworkConfig {
  if (mode === "bsc-testnet") return BNB_TESTNET;
  return CELO;
}

function getRpcUrl(chainId: number): string {
  if (chainId === CELO_MAINNET_CHAIN_ID) {
    return process.env.CELO_RPC_URL?.trim() || CELO.publicRpcUrl;
  }
  if (chainId === BSC_TESTNET_CHAIN_ID) {
    return process.env.BSC_TESTNET_RPC_URL?.trim() || BNB_TESTNET.publicRpcUrl;
  }
  return process.env.CELO_SEPOLIA_RPC_URL?.trim() || CELO_SEPOLIA.publicRpcUrl;
}

export function getAttributionConfig(): {
  status: "not_configured" | "configured" | "invalid";
  code?: string;
  combinedCodes?: string[];
  repoSlug?: string;
  repoMatchesCode?: boolean;
  error?: string;
} {
  const code = process.env.CELO_ATTRIBUTION_CODE?.trim() || undefined;
  const repoSlug = process.env.GITHUB_REPO_SLUG?.trim() || undefined;
  if (!code) {
    return { status: "not_configured", repoSlug };
  }
  if (!VALID_ATTRIBUTION_CODE.test(code)) {
    return {
      status: "invalid",
      code,
      repoSlug,
      error: "CELO_ATTRIBUTION_CODE must match /^[a-z0-9_]{1,32}$/.",
    };
  }
  const repoCode = repoSlug ? codeFromRepo(repoSlug) : undefined;
  const repoMatchesCode = repoCode ? repoCode === code : undefined;
  const combinedCodes = ["altana", code];
  if (repoCode && !combinedCodes.includes(repoCode)) {
    combinedCodes.push(repoCode);
  }
  return {
    status: "configured",
    code,
    combinedCodes,
    repoSlug,
    repoMatchesCode,
  };
}

/**
 * Appends ERC-8021 attribution codes directly to Textile swap calldata without
 * creating duplicate or competing ERC-8021 suffixes.
 */
export function tagTextileSwapCalldata(swapData: Hex, codes: readonly string[]): Hex {
  const deduped: string[] = [];
  for (const c of codes) {
    const trimmed = c.trim();
    if (trimmed && VALID_ATTRIBUTION_CODE.test(trimmed) && !deduped.includes(trimmed)) {
      deduped.push(trimmed);
    }
  }
  if (deduped.length === 0) return swapData;

  const existing = fromDataSuffix(swapData);
  if (!existing) {
    return `${swapData}${toDataSuffix(deduped).slice(2)}` as Hex;
  }
  if (existing.schemaId !== 0) {
    return swapData;
  }

  const merged = [...existing.codes];
  for (const c of deduped) {
    if (!merged.includes(c)) merged.push(c);
  }
  const existingBytes = existing.codes.join(",").length + 1 + 1 + ERC_8021_MARKER_BYTES;
  const stripped = swapData.slice(0, swapData.length - existingBytes * 2);
  return `${stripped}${toDataSuffix(merged).slice(2)}` as Hex;
}

export function buildTextilePayoutCalls(params: {
  corridor: CorridorConfig;
  quote: QuoteResult;
  recipientWallet: `0x${string}`;
  spender: `0x${string}`;
  currentAllowance: bigint;
  attributionCodes?: readonly string[];
}): Array<{ to: `0x${string}`; data: Hex; value: bigint }> {
  const { corridor, quote, recipientWallet, spender, currentAllowance, attributionCodes = [] } =
    params;

  if (!quote.transactions?.swap) {
    throw new Error("Firm quote is missing swap transaction calldata.");
  }

  const calls: Array<{ to: `0x${string}`; data: Hex; value: bigint }> = [];
  const required = BigInt(quote.takerPaysAtomic);

  if (currentAllowance < required) {
    if (currentAllowance > 0n) {
      calls.push({
        to: corridor.sellToken.address,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: "approve",
          args: [spender, 0n],
        }),
        value: 0n,
      });
    }
    calls.push({
      to: corridor.sellToken.address,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: "approve",
        args: [spender, required],
      }),
      value: 0n,
    });
  }

  const taggedSwapData = tagTextileSwapCalldata(quote.transactions.swap.data, attributionCodes);
  calls.push({
    to: quote.transactions.swap.to,
    data: taggedSwapData,
    value: BigInt(quote.transactions.swap.value || "0"),
  });

  calls.push({
    to: corridor.buyToken.address,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "transfer",
      args: [recipientWallet, BigInt(quote.buyAmountAtomic)],
    }),
    value: 0n,
  });

  return calls;
}

function buildAltanaClient(network: NetworkConfig, opts?: { disableSdkTagging?: boolean }) {
  const attr = getAttributionConfig();
  return createClient({
    chains: [network],
    defaultChainId: network.chainId,
    agentIdentity: false,
    ...(opts?.disableSdkTagging
      ? { attribution: false as const }
      : attr.status === "configured" && attr.code
        ? { appCode: attr.code }
        : {}),
  });
}

function getAdminSigner() {
  const key = process.env.ALTANA_ADMIN_PRIVATE_KEY?.trim();
  if (!isValidPrivateKey(key)) return null;
  return signerFromPrivateKey(key);
}

function getSessionPrivateKey(): Hex | null {
  const envKey = process.env.ALTANA_SESSION_PRIVATE_KEY?.trim();
  if (!isValidPrivateKey(envKey)) return null;
  return envKey;
}

async function readScopedSession(ownerAddress?: string): Promise<PersistedSessionState | null> {
  if (ownerAddress) {
    return getTenantSession(ownerAddress);
  }
  return loadState().session;
}

async function writeScopedSession(
  ownerAddress: string | undefined,
  session: PersistedSessionState | null,
): Promise<void> {
  if (ownerAddress) {
    await saveTenantSession(ownerAddress, session);
    return;
  }
  const disk = loadState();
  disk.session = session;
  saveState(disk);
}

async function readScopedIdentity(ownerAddress?: string): Promise<PersistedIdentityState | null> {
  if (ownerAddress) {
    return getTenantIdentity(ownerAddress);
  }
  return loadState().identity;
}

async function writeScopedIdentity(
  ownerAddress: string | undefined,
  identity: PersistedIdentityState | null,
): Promise<void> {
  if (ownerAddress) {
    await saveTenantIdentity(ownerAddress, identity);
    return;
  }
  const disk = loadState();
  disk.identity = identity;
  saveState(disk);
}

export async function getWalletAndIdentityStatus(
  mode: NetworkMode,
  ownerAddress?: string,
): Promise<{
  session: ActiveSessionInfo;
  identity: IdentityAttributionStatus;
}> {
  const network = getNetworkConfigForMode(mode);
  const corridor = getCorridorConfig(mode, "cNGN");
  const [scopedSession, scopedIdentity] = await Promise.all([
    readScopedSession(ownerAddress),
    readScopedIdentity(ownerAddress),
  ]);
  const adminSigner = getAdminSigner();
  const attr = getAttributionConfig();

  let walletAddress: `0x${string}` | undefined;
  let nativeBalanceDisplay: string | undefined;
  let usdtBalanceDisplay: string | undefined;
  let cngnBalanceDisplay: string | undefined;

  if (adminSigner) {
    const client = buildAltanaClient(network);
    const wallet = await client.createWallet({ signer: adminSigner });
    walletAddress = wallet.address;

    try {
      const bal = await client.balances({
        wallet: wallet.address,
        tokens: [corridor.sellToken.address, corridor.buyToken.address],
        chainId: network.chainId,
      });
      nativeBalanceDisplay = (Number(bal.native) / 1e18).toFixed(4);
      const sellEntry = bal.tokens?.[0];
      const buyEntry = bal.tokens?.[1];
      if (sellEntry?.ok) usdtBalanceDisplay = sellEntry.display;
      if (buyEntry?.ok) cngnBalanceDisplay = buyEntry.display;
    } catch {
      // Leave balances undefined if RPC is temporarily unreachable
    }
  }

  let sessionInfo: ActiveSessionInfo = {
    status: adminSigner ? "unconfigured" : "ui_draft",
    walletAddress,
    allowedContracts: corridor.settlementContracts,
  };

  if (
    scopedSession &&
    scopedSession.chainId === network.chainId &&
    (!walletAddress || scopedSession.walletAddress.toLowerCase() === walletAddress.toLowerCase())
  ) {
    const nowSec = Math.floor(Date.now() / 1000);
    const isExpired = scopedSession.status === "enforced_onchain" && scopedSession.expiry <= nowSec;
    sessionInfo = {
      status: isExpired ? "expired" : scopedSession.status,
      walletAddress: scopedSession.walletAddress,
      sessionPublicKey: scopedSession.publicKey,
      keyId: scopedSession.keyId,
      chainId: scopedSession.chainId,
      expiryUnix: scopedSession.expiry,
      spendCapUsdt: scopedSession.spendCapUsdt,
      spendCapLocal: scopedSession.spendCapLocal,
      buyTokenAddress: scopedSession.buyTokenAddress,
      buySymbol: scopedSession.buySymbol,
      allowedContracts: scopedSession.allowedContracts,
      grantTxHash: scopedSession.grantTxHash,
      revokeTxHash: scopedSession.revokeTxHash,
      keystoreExplorerUrl: getAltanaExplorerWalletUrl(network.chainId, scopedSession.walletAddress),
    };
  }

  const registryAddress =
    ERC8004_REGISTRIES[network.chainId] ?? erc8004Registry(network.chainId);

  let erc8004Status: IdentityAttributionStatus["erc8004"] = {
    status: "not_registered",
    registryAddress,
    chainId: network.chainId,
  };

  if (scopedIdentity && scopedIdentity.chainId === network.chainId) {
    erc8004Status = {
      status: "registered",
      registryAddress,
      chainId: network.chainId,
      agentId: scopedIdentity.agentId,
      txHash: scopedIdentity.txHash,
      agentPageUrl: agentPageUrl(network.chainId, BigInt(scopedIdentity.agentId)),
    };
  } else if (walletAddress) {
    try {
      const count = await erc8004AgentCount(network, walletAddress);
      if (count > 0n) {
        erc8004Status = {
          status: "registered",
          registryAddress,
          chainId: network.chainId,
        };
      }
    } catch {
      // Keep not_registered if lookup fails
    }
  }

  const scopedActivities = ownerAddress
    ? await listTenantActivities(ownerAddress)
    : loadState().activities;
  const verifiedMainnetTx = scopedActivities.find(
    (a) =>
      a.mode === "mainnet" &&
      a.status === "confirmed" &&
      a.attributionVerified === true &&
      Boolean(a.txHash) &&
      (!attr.code || Boolean(a.attributionCodes?.includes(attr.code))),
  );

  return {
    session: sessionInfo,
    identity: {
      erc8004: erc8004Status,
      attribution: {
        ...attr,
        verifiedOnTx: Boolean(verifiedMainnetTx),
        verifiedTxHash: verifiedMainnetTx?.txHash as `0x${string}` | undefined,
        verifiedCodes: verifiedMainnetTx?.attributionCodes,
      },
      textile: {
        hasLiveKey: Boolean(getTextileApiKeyForChain(CELO_MAINNET_CHAIN_ID)),
        hasTestKey: Boolean(getTextileApiKeyForChain(BSC_TESTNET_CHAIN_ID)),
        previewAvailable: true,
      },
      altana: {
        configured: Boolean(adminSigner),
        walletAddress,
        nativeBalanceDisplay,
        usdtBalanceDisplay,
        cngnBalanceDisplay,
        mainnetExecutionEnabled: process.env.ENABLE_MAINNET_EXECUTION === "true",
      },
    },
  };
}

/**
 * Non-sensitive app/readiness status for unauthenticated Demo visitors.
 * Never returns customer-specific wallet addresses, session hashes, or activity data.
 */
export function getPublicReadinessStatus(mode: NetworkMode): {
  session: ActiveSessionInfo;
  identity: IdentityAttributionStatus;
} {
  const network = getNetworkConfigForMode(mode);
  const corridor = getCorridorConfig(mode, "cNGN");
  const attr = getAttributionConfig();
  const registryAddress =
    ERC8004_REGISTRIES[network.chainId] ?? erc8004Registry(network.chainId);

  return {
    session: {
      status: "ui_draft",
      allowedContracts: corridor.settlementContracts,
    },
    identity: {
      erc8004: {
        status: "not_registered",
        registryAddress,
        chainId: network.chainId,
      },
      attribution: {
        ...attr,
        verifiedOnTx: false,
      },
      textile: {
        hasLiveKey: Boolean(getTextileApiKeyForChain(CELO_MAINNET_CHAIN_ID)),
        hasTestKey: Boolean(getTextileApiKeyForChain(BSC_TESTNET_CHAIN_ID)),
        previewAvailable: true,
      },
      altana: {
        configured: Boolean(getAdminSigner()),
        mainnetExecutionEnabled: process.env.ENABLE_MAINNET_EXECUTION === "true",
      },
    },
  };
}

export async function grantOnchainSession(params: {
  mode: NetworkMode;
  destinationCurrency?: CorridorCurrencyCode;
  permissions: SessionPermissionsConfig;
  ownerAddress?: string;
}): Promise<{ ok: true; session: ActiveSessionInfo } | { ok: false; error: string }> {
  const { mode, destinationCurrency = "cNGN", permissions, ownerAddress } = params;
  if (mode === "demo") {
    return {
      ok: false,
      error: "Switch away from Demo Sandbox to BSC Testnet or Celo Mainnet to grant an onchain Altana session.",
    };
  }
  if (mode === "celo-mainnet" && process.env.ENABLE_MAINNET_EXECUTION !== "true") {
    return {
      ok: false,
      error: "Mainnet transactions are disabled. Set ENABLE_MAINNET_EXECUTION=true in .env after reviewing wallet funding and details.",
    };
  }

  const adminSigner = getAdminSigner();
  if (!adminSigner) {
    return {
      ok: false,
      error: "ALTANA_ADMIN_PRIVATE_KEY is not configured in .env on the server.",
    };
  }

  const sessionKey = getSessionPrivateKey();
  if (!sessionKey) {
    return {
      ok: false,
      error: "ALTANA_SESSION_PRIVATE_KEY is not configured in .env. Generate a dedicated session private key locally and set ALTANA_SESSION_PRIVATE_KEY in .env so session authority survives restarts.",
    };
  }

  const network = getNetworkConfigForMode(mode);
  const corridor = getCorridorConfig(mode, destinationCurrency);

  // Validate allowlisted contracts belong strictly to verified Textile settlement contracts
  const allowedContracts = permissions.allowedContracts.filter(
    (addr) =>
      isAddress(addr) &&
      corridor.settlementContracts.some((c) => c.toLowerCase() === addr.toLowerCase()),
  );
  if (permissions.allowSwapExecution && allowedContracts.length === 0) {
    return {
      ok: false,
      error: "At least one verified Textile FX settlement contract must be allowlisted.",
    };
  }

  let usdtCapAtomic: bigint;
  let localCapAtomic: bigint;
  try {
    usdtCapAtomic = parseTokenAmount(permissions.spendCapUsdt, corridor.sellToken.decimals);
    localCapAtomic = parseTokenAmount(permissions.spendCapLocal, corridor.buyToken.decimals);
    if (usdtCapAtomic <= 0n || localCapAtomic <= 0n) {
      throw new Error("Spend caps must be positive.");
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid spend cap value.",
    };
  }

  const client = buildAltanaClient(network);
  const wallet = await client.createWallet({ signer: adminSigner });
  const sessionSigner = signerFromPrivateKey(sessionKey);

  const calls: Array<
    { to: `0x${string}`; signature: string } | { to: `0x${string}` } | { signature: string }
  > = [];
  if (permissions.allowTokenApproval) {
    calls.push({ to: corridor.sellToken.address, signature: "approve(address,uint256)" });
  }
  if (permissions.allowSwapExecution) {
    for (const addr of allowedContracts) {
      calls.push({ to: addr });
    }
  }
  if (permissions.allowFreelancerTransfer) {
    calls.push({ to: corridor.buyToken.address, signature: "transfer(address,uint256)" });
  }

  const expiry = Math.floor(Date.now() / 1000) + Math.max(1, permissions.expiryHours) * 3600;

  try {
    const granted = await client.grantSession({
      wallet,
      signer: adminSigner,
      sessionSigner,
      permissions: {
        calls,
        spend: [
          { limit: NATIVE_GAS_DAILY_CAP, period: "day" },
          { limit: usdtCapAtomic, period: "day", token: corridor.sellToken.address },
          { limit: localCapAtomic, period: "day", token: corridor.buyToken.address },
        ],
      },
      expiry,
      chainId: network.chainId,
      agentIdentity: false,
    });

    const serialized = serializeSession(granted);
    await writeScopedSession(ownerAddress, {
      walletAddress: serialized.walletAddress,
      publicKey: serialized.publicKey,
      permissions: serialized.permissions,
      expiry: serialized.expiry,
      keyId: granted.keyId,
      chainId: network.chainId,
      grantTxHash: granted.transactionHash,
      status: "enforced_onchain",
      spendCapUsdt: permissions.spendCapUsdt,
      spendCapLocal: permissions.spendCapLocal,
      buyTokenAddress: corridor.buyToken.address,
      buySymbol: corridor.buyToken.symbol,
      allowedContracts,
    });

    return {
      ok: true,
      session: {
        status: "enforced_onchain",
        walletAddress: serialized.walletAddress,
        sessionPublicKey: serialized.publicKey,
        keyId: granted.keyId,
        chainId: network.chainId,
        expiryUnix: serialized.expiry,
        spendCapUsdt: permissions.spendCapUsdt,
        spendCapLocal: permissions.spendCapLocal,
        buyTokenAddress: corridor.buyToken.address,
        buySymbol: corridor.buyToken.symbol,
        allowedContracts,
        grantTxHash: granted.transactionHash,
        keystoreExplorerUrl: getAltanaExplorerWalletUrl(network.chainId, serialized.walletAddress),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to grant Altana session.",
    };
  }
}

export async function revokeOnchainSession(
  mode: NetworkMode,
  ownerAddress?: string,
): Promise<{ ok: true; txHash?: `0x${string}` } | { ok: false; error: string }> {
  if (mode === "demo") {
    return { ok: false, error: "Demo mode has no onchain session to revoke." };
  }
  const adminSigner = getAdminSigner();
  if (!adminSigner) {
    return { ok: false, error: "ALTANA_ADMIN_PRIVATE_KEY is not configured in .env." };
  }
  const network = getNetworkConfigForMode(mode);
  const existingSession = await readScopedSession(ownerAddress);
  if (!existingSession || existingSession.chainId !== network.chainId) {
    return { ok: false, error: "No onchain session recorded for this network." };
  }
  if (existingSession.status === "revoked") {
    return { ok: false, error: "Session is already revoked." };
  }

  const client = buildAltanaClient(network);
  const wallet = await client.createWallet({ signer: adminSigner });

  try {
    const result = await client.revokeSession({
      wallet,
      signer: adminSigner,
      session: existingSession.publicKey,
      chainId: network.chainId,
    });
    await writeScopedSession(ownerAddress, {
      ...existingSession,
      status: "revoked",
      revokeTxHash: result.transactionHash,
    });
    return { ok: true, txHash: result.transactionHash };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to revoke Altana session.",
    };
  }
}

export function isErc8004RegistrationEnabled(): boolean {
  return process.env.ENABLE_ERC8004_REGISTRATION === "true";
}

export function buildTaggedErc8004Calls(params: {
  chainId: number;
  agentUri: string;
  agentId?: bigint;
  updatedAgentUri?: string;
  attributionCode: string;
}): {
  tag: Hex;
  registerCall: { to: `0x${string}`; data: Hex };
  setUriCall?: { to: `0x${string}`; data: Hex };
} {
  const tag = attributionTag(attributionCodes(params.attributionCode));
  const rawRegister = buildErc8004RegisterCall(params.chainId, params.agentUri, []);
  const [taggedRegister] = tagCalls([rawRegister], tag, { session: false });

  let setUriCall: { to: `0x${string}`; data: Hex } | undefined;
  if (params.agentId !== undefined && params.updatedAgentUri) {
    const rawSetUri = buildErc8004SetAgentUriCall(
      params.chainId,
      params.agentId,
      params.updatedAgentUri,
    );
    const [taggedSetUri] = tagCalls([rawSetUri], tag, { session: false });
    setUriCall = {
      to: taggedSetUri.to as `0x${string}`,
      data: taggedSetUri.data as Hex,
    };
  }

  return {
    tag,
    registerCall: {
      to: taggedRegister.to as `0x${string}`,
      data: taggedRegister.data as Hex,
    },
    setUriCall,
  };
}

export interface Erc8004RegistrationDeps {
  getSigner?: () => ReturnType<typeof getAdminSigner>;
  createWallet?: (
    network: NetworkConfig,
    signer: NonNullable<ReturnType<typeof getAdminSigner>>,
  ) => Promise<{ address: `0x${string}` }>;
  verifyOwnerAuthorization?: (params: {
    ownerAddress: string;
    walletAddress: `0x${string}`;
    network: NetworkConfig;
    registryAddress: `0x${string}`;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  getNativeBalance?: (network: NetworkConfig, walletAddress: `0x${string}`) => Promise<bigint>;
  getAgentCount?: (network: NetworkConfig, walletAddress: `0x${string}`) => Promise<bigint>;
  registerAgent?: (
    wallet: { address: `0x${string}` },
    signer: NonNullable<ReturnType<typeof getAdminSigner>>,
    params: { agentUri: string },
    opts: { network: NetworkConfig; attribution?: Hex },
  ) => Promise<{ agentId: bigint; transactionHash?: `0x${string}` }>;
  setAgentUri?: (
    wallet: { address: `0x${string}` },
    signer: NonNullable<ReturnType<typeof getAdminSigner>>,
    params: { agentId: bigint; agentUri: string },
    opts: { network: NetworkConfig; attribution?: Hex },
  ) => Promise<{ transactionHash?: `0x${string}` }>;
  getAgent?: (
    network: NetworkConfig,
    agentId: bigint,
  ) => Promise<{ owner: `0x${string}`; agentUri: string }>;
  verifyTransactionAttribution?: (
    network: NetworkConfig,
    txHash: `0x${string}`,
  ) => Promise<{ codes: string[] } | null>;
}

async function verifyLoopsWalletAuthorization(params: {
  ownerAddress: string;
  walletAddress: `0x${string}`;
  network: NetworkConfig;
  registryAddress: `0x${string}`;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { ownerAddress, walletAddress, network, registryAddress } = params;
  const scopedSession = await readScopedSession(ownerAddress);
  const nowSec = Math.floor(Date.now() / 1000);

  if (
    !scopedSession ||
    scopedSession.status !== "enforced_onchain" ||
    scopedSession.chainId !== network.chainId ||
    scopedSession.expiry <= nowSec ||
    scopedSession.walletAddress.toLowerCase() !== walletAddress.toLowerCase()
  ) {
    return {
      ok: false,
      error: `Authenticated owner ${ownerAddress} has no active, verified Altana authorization for Loops wallet ${walletAddress} on chain ${network.chainId}. External Altana cross-origin passkey/session approval is required first.`,
    };
  }

  const calls = scopedSession.permissions?.calls ?? [];
  const hasRegisterPerm = calls.some((c) =>
    callMatchesTargetAndSig(c, registryAddress, "register(string,(string,bytes)[])"),
  );
  const hasSetUriPerm = calls.some((c) =>
    callMatchesTargetAndSig(c, registryAddress, "setAgentURI(uint256,string)"),
  );
  if (!hasRegisterPerm || !hasSetUriPerm) {
    return {
      ok: false,
      error: `Verified Altana session for ${walletAddress} lacks required ERC-8004 permissions (register + setAgentURI on ${registryAddress}).`,
    };
  }

  return { ok: true };
}

export async function registerOnchainErc8004Identity(
  params: {
    mode: NetworkMode;
    name: string;
    description: string;
    endpoint: string;
    ownerAddress?: string;
  },
  deps: Erc8004RegistrationDeps = {},
): Promise<
  | {
      ok: true;
      agentId: string;
      txHash: `0x${string}`;
      setUriTxHash?: `0x${string}`;
      registryAddress: `0x${string}`;
      chainId: number;
      ownerWallet: `0x${string}`;
      attributionApplied: boolean;
      attributionVerified: boolean;
      reconciled?: boolean;
    }
  | { ok: false; error: string }
> {
  const { mode, name, description, endpoint, ownerAddress } = params;
  if (mode === "demo") {
    return { ok: false, error: "Switch to BSC Testnet or Celo Mainnet to register ERC-8004 identity." };
  }
  if (mode === "celo-mainnet" && !isErc8004RegistrationEnabled()) {
    return {
      ok: false,
      error:
        "ERC-8004 mainnet registration is disabled. Set ENABLE_ERC8004_REGISTRATION=true on the server (independent of ENABLE_MAINNET_EXECUTION).",
    };
  }
  if (!ownerAddress) {
    return {
      ok: false,
      error: "Authenticated business owner session is required before registering ERC-8004 identity.",
    };
  }

  const attr = getAttributionConfig();
  let tagHex: Hex | undefined;
  if (mode === "celo-mainnet") {
    if (attr.status !== "configured" || attr.code !== LOOPS_ASSIGNED_ATTRIBUTION_CODE) {
      return {
        ok: false,
        error: `CELO_ATTRIBUTION_CODE must be set to ${LOOPS_ASSIGNED_ATTRIBUTION_CODE} before Celo Mainnet ERC-8004 registration.`,
      };
    }
    tagHex = attributionTag(attributionCodes(attr.code));
  } else if (attr.status === "configured" && attr.code) {
    tagHex = attributionTag(attributionCodes(attr.code));
  }

  const adminSigner = (deps.getSigner ?? getAdminSigner)();
  if (!adminSigner) {
    return { ok: false, error: "ALTANA_ADMIN_PRIVATE_KEY is not configured on the server." };
  }

  const network = getNetworkConfigForMode(mode);
  const expectedRegistry = (ERC8004_REGISTRIES[network.chainId] ??
    erc8004Registry(network.chainId)) as `0x${string}`;

  const wallet = deps.createWallet
    ? await deps.createWallet(network, adminSigner)
    : await buildAltanaClient(network).createWallet({ signer: adminSigner });

  if (
    mode === "celo-mainnet" &&
    wallet.address.toLowerCase() !== EXPECTED_OWNER_PASSKEY_WALLET.toLowerCase()
  ) {
    return {
      ok: false,
      error: `Altana wallet/signer mismatch: derived wallet ${wallet.address} does not match Loops agent wallet ${EXPECTED_OWNER_PASSKEY_WALLET}.`,
    };
  }

  // Require verifiable authorization binding the authenticated caller to the target Altana wallet.
  if (mode === "celo-mainnet") {
    const authCheck = await (deps.verifyOwnerAuthorization ?? verifyLoopsWalletAuthorization)({
      ownerAddress,
      walletAddress: wallet.address,
      network,
      registryAddress: expectedRegistry,
    });
    if (!authCheck.ok) {
      return authCheck;
    }
  }

  const registerFn =
    deps.registerAgent ??
    ((w, s, p, o) =>
      registerErc8004Agent(
        w as never,
        s as never,
        p as never,
        o as never,
      ));
  const setUriFn =
    deps.setAgentUri ??
    ((w, s, p, o) =>
      setErc8004AgentUri(
        w as never,
        s as never,
        p as never,
        o as never,
      ));
  const getAgentFn = deps.getAgent ?? getErc8004Agent;
  const getAgentCountFn = deps.getAgentCount ?? erc8004AgentCount;
  const getNativeBalanceFn =
    deps.getNativeBalance ??
    (async (net: NetworkConfig, addr: `0x${string}`) => {
      const bal = await buildAltanaClient(net).balances({
        wallet: addr,
        tokens: [],
        chainId: net.chainId,
      });
      return BigInt(bal.native);
    });
  const verifyTxFn =
    deps.verifyTransactionAttribution ??
    (async (net: NetworkConfig, hash: `0x${string}`) => {
      const publicClient = createPublicClient({
        transport: http(getRpcUrl(net.chainId)),
      });
      return verifyTx({ client: publicClient, hash });
    });

  try {
    const record = {
      type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1" as const,
      name,
      description,
      image: "",
      services: endpoint ? [{ name: "web", endpoint }] : [],
      registrations: [],
    };

    const existing = await readScopedIdentity(ownerAddress);
    const hasExistingForChain = Boolean(
      existing && existing.chainId === network.chainId && existing.agentId,
    );

    // If already verified, reconcile readback and return without minting a duplicate.
    if (hasExistingForChain && (!existing!.status || existing!.status === "verified")) {
      const existingId = BigInt(existing!.agentId);
      const readback = await getAgentFn(network, existingId);
      if (!readback || readback.owner.toLowerCase() !== wallet.address.toLowerCase()) {
        return {
          ok: false,
          error: `Existing ERC-8004 agent #${existing!.agentId} failed owner reconciliation.`,
        };
      }
      return {
        ok: true,
        agentId: existing!.agentId,
        txHash: existing!.txHash,
        setUriTxHash: existing!.setUriTxHash,
        registryAddress: expectedRegistry,
        chainId: network.chainId,
        ownerWallet: wallet.address,
        attributionApplied: Boolean(existing!.attributionVerified),
        attributionVerified: Boolean(existing!.attributionVerified),
        reconciled: true,
      };
    }

    const needsOnchainTx =
      !hasExistingForChain || existing!.status === "pending_uri";

    // Native CELO / gas balance preflight before any onchain write.
    if (needsOnchainTx) {
      let nativeBalance: bigint;
      try {
        nativeBalance = await getNativeBalanceFn(network, wallet.address);
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? `Native gas balance preflight failed: ${err.message}`
              : "Native gas balance preflight failed: unable to verify gas balance.",
        };
      }
      if (nativeBalance < MIN_ERC8004_GAS_BALANCE_WEI) {
        return {
          ok: false,
          error: `Insufficient native gas balance on chain ${network.chainId}: ${nativeBalance.toString()} wei is below minimum ${MIN_ERC8004_GAS_BALANCE_WEI.toString()} wei required for ERC-8004 registration.`,
        };
      }
    }

    let agentIdBigInt: bigint;
    let mintTxHash: `0x${string}`;
    let setUriTxHash: `0x${string}` | undefined = existing?.setUriTxHash;

    if (!hasExistingForChain) {
      // Prevent duplicate mint if wallet already holds an ERC-8004 identity onchain.
      const existingOnchainCount = await getAgentCountFn(network, wallet.address);
      if (existingOnchainCount > 0n) {
        return {
          ok: false,
          error: `Altana wallet ${wallet.address} already holds ${existingOnchainCount.toString()} ERC-8004 identity token(s) on chain ${network.chainId}. Reconcile the existing agentId instead of minting a duplicate.`,
        };
      }

      const minted = await registerFn(
        wallet,
        adminSigner,
        { agentUri: encodeErc8004AgentUri(record) },
        { network, ...(tagHex ? { attribution: tagHex } : {}) },
      );
      agentIdBigInt = minted.agentId;
      mintTxHash = minted.transactionHash ?? ("0x" as `0x${string}`);

      // Persist pending_uri immediately so retries resume setAgentURI instead of re-minting.
      await writeScopedIdentity(ownerAddress, {
        chainId: network.chainId,
        agentId: agentIdBigInt.toString(),
        txHash: mintTxHash,
        registeredAt: new Date().toISOString(),
        status: "pending_uri",
        attributionVerified: false,
      });
    } else {
      agentIdBigInt = BigInt(existing!.agentId);
      mintTxHash = existing!.txHash;
    }

    if (!hasExistingForChain || existing!.status === "pending_uri") {
      const updated = withErc8004Registration(record, agentIdBigInt, network.chainId);
      const setUriRes = await setUriFn(
        wallet,
        adminSigner,
        { agentId: agentIdBigInt, agentUri: encodeErc8004AgentUri(updated) },
        { network, ...(tagHex ? { attribution: tagHex } : {}) },
      );
      setUriTxHash = setUriRes?.transactionHash ?? setUriTxHash;

      await writeScopedIdentity(ownerAddress, {
        chainId: network.chainId,
        agentId: agentIdBigInt.toString(),
        txHash: mintTxHash,
        setUriTxHash,
        registeredAt: existing?.registeredAt ?? new Date().toISOString(),
        status: "pending_readback",
        attributionVerified: false,
      });
    }

    // Mandatory onchain readback verification — never swallow readback failures.
    const readback = await getAgentFn(network, agentIdBigInt);
    if (!readback || readback.owner.toLowerCase() !== wallet.address.toLowerCase()) {
      return {
        ok: false,
        error: `ERC-8004 readback owner mismatch: expected ${wallet.address}, got ${readback?.owner ?? "none"}.`,
      };
    }

    const decoded = decodeErc8004AgentUri(readback.agentUri);
    const expectedAgentRegistry = `eip155:${network.chainId}:${expectedRegistry}`.toLowerCase();
    const hasExpectedRegistration = (decoded.registrations ?? []).some(
      (entry) =>
        entry.agentId === Number(agentIdBigInt) &&
        entry.agentRegistry.toLowerCase() === expectedAgentRegistry,
    );
    if (!hasExpectedRegistration) {
      return {
        ok: false,
        error: `ERC-8004 readback URI missing expected registration entry for ${expectedAgentRegistry} #${agentIdBigInt.toString()}.`,
      };
    }

    // Verify confirmed transaction attribution onchain (guards against SDK untaggedCalls fallback).
    let attributionVerified = false;
    if (mode === "celo-mainnet") {
      const txHashesToVerify: `0x${string}`[] = [];
      if (mintTxHash && mintTxHash !== "0x") txHashesToVerify.push(mintTxHash);
      if (setUriTxHash && setUriTxHash !== "0x") txHashesToVerify.push(setUriTxHash);
      if (txHashesToVerify.length === 0) {
        return {
          ok: false,
          error: "Missing confirmed transaction hash(es) to verify Loops attribution celo_d9e3c2fd94e6.",
        };
      }
      for (const h of txHashesToVerify) {
        const verified = await verifyTxFn(network, h);
        if (!verified || !verified.codes.includes(LOOPS_ASSIGNED_ATTRIBUTION_CODE)) {
          return {
            ok: false,
            error: `Confirmed ERC-8004 transaction ${h} does not carry Loops attribution ${LOOPS_ASSIGNED_ATTRIBUTION_CODE} (SDK untaggedCalls fallback may have stripped the tag).`,
          };
        }
      }
      attributionVerified = true;
    } else if (mintTxHash && mintTxHash !== "0x" && attr.code) {
      const verified = await verifyTxFn(network, mintTxHash).catch(() => null);
      attributionVerified = Boolean(verified?.codes.includes(attr.code));
    }

    await writeScopedIdentity(ownerAddress, {
      chainId: network.chainId,
      agentId: agentIdBigInt.toString(),
      txHash: mintTxHash,
      setUriTxHash,
      registeredAt: existing?.registeredAt ?? new Date().toISOString(),
      status: "verified",
      attributionVerified,
    });

    return {
      ok: true,
      agentId: agentIdBigInt.toString(),
      txHash: mintTxHash,
      setUriTxHash,
      registryAddress: expectedRegistry,
      chainId: network.chainId,
      ownerWallet: wallet.address,
      attributionApplied: attributionVerified,
      attributionVerified,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to register ERC-8004 identity.",
    };
  }
}

function callMatchesTargetAndSig(
  call: { to?: string; signature?: string },
  targetAddress: `0x${string}`,
  requiredSignature?: string,
): boolean {
  if (!call.to || call.to.toLowerCase() !== targetAddress.toLowerCase()) {
    return false;
  }
  if (!requiredSignature) {
    return !call.signature;
  }
  return !call.signature || call.signature === requiredSignature;
}

/**
 * Prepares (without granting onchain) a scoped Celo Mainnet Nera payout session
 * for the owner's passkey wallet. Rejects address/network mismatches, invalid
 * expiry, out-of-bounds caps, and any client-side permission spoofing.
 */
export function prepareNeraPayoutSession(params: {
  ownerWalletAddress: string;
  expectedOwnerAddress?: string;
  chainId: number;
  destinationCurrency?: CorridorCurrencyCode;
  spendCapUsdt: string;
  spendCapLocal: string;
  expiryHours: number;
  spoofedPermissions?: unknown;
  nowSec?: number;
}): { ok: true; prepared: PreparedPayoutSession } | { ok: false; error: string } {
  const {
    ownerWalletAddress,
    expectedOwnerAddress,
    chainId,
    destinationCurrency = "cNGN",
    spendCapUsdt,
    spendCapLocal,
    expiryHours,
    spoofedPermissions,
    nowSec = Math.floor(Date.now() / 1000),
  } = params;

  if (spoofedPermissions !== undefined) {
    return {
      ok: false,
      error:
        "Client-supplied permission overrides are rejected. Nera payout sessions are strictly scoped server-side.",
    };
  }

  if (chainId !== CELO_MAINNET_CHAIN_ID) {
    return {
      ok: false,
      error: `Network mismatch: Nera payout sessions target Celo Mainnet (${CELO_MAINNET_CHAIN_ID}), received chain ${chainId}.`,
    };
  }

  if (!isAddress(ownerWalletAddress)) {
    return {
      ok: false,
      error: "Connected Altana passkey wallet address is invalid.",
    };
  }

  if (
    expectedOwnerAddress &&
    ownerWalletAddress.toLowerCase() !== expectedOwnerAddress.toLowerCase()
  ) {
    return {
      ok: false,
      error: `Owner wallet mismatch: expected Celo passkey wallet ${expectedOwnerAddress}, got ${ownerWalletAddress}.`,
    };
  }

  if (!Number.isFinite(expiryHours) || expiryHours < 1 || expiryHours > MAX_SESSION_EXPIRY_HOURS) {
    return {
      ok: false,
      error: `Session expiry must be between 1 and ${MAX_SESSION_EXPIRY_HOURS} hours.`,
    };
  }

  const corridor = getCorridorConfig("celo-mainnet", destinationCurrency);
  if (!corridor.textileSupported || corridor.settlementContracts.length === 0) {
    return {
      ok: false,
      error: `Corridor ${destinationCurrency} on Celo Mainnet has no allowlisted Textile settlement contract.`,
    };
  }

  let usdtCapAtomic: bigint;
  let localCapAtomic: bigint;
  try {
    usdtCapAtomic = parseTokenAmount(spendCapUsdt, corridor.sellToken.decimals);
    localCapAtomic = parseTokenAmount(spendCapLocal, corridor.buyToken.decimals);
    const maxUsdtAtomic = parseTokenAmount(
      String(MAX_PREPARED_SPEND_CAP_USDT),
      corridor.sellToken.decimals,
    );
    if (usdtCapAtomic <= 0n || localCapAtomic <= 0n) {
      throw new Error("Spend caps must be greater than 0.");
    }
    if (usdtCapAtomic > maxUsdtAtomic) {
      throw new Error(`Daily USD₮ spend cap cannot exceed ${MAX_PREPARED_SPEND_CAP_USDT} USD₮.`);
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid spend cap value.",
    };
  }

  const allowlistedContract = corridor.settlementContracts[0];
  const calls: Array<{ to: `0x${string}`; signature?: string }> = [
    { to: corridor.sellToken.address, signature: "approve(address,uint256)" },
    { to: allowlistedContract },
    { to: corridor.buyToken.address, signature: "transfer(address,uint256)" },
  ];

  const boundedHours = Math.floor(expiryHours);
  const expiryUnix = nowSec + boundedHours * 3600;
  const sessionKey = getSessionPrivateKey();
  const sessionSigner = sessionKey ? signerFromPrivateKey(sessionKey) : undefined;
  const sessionAddress = sessionSigner?.address;
  const sessionPublicKey = sessionSigner?.publicKey;

  return {
    ok: true,
    prepared: {
      status: "prepared_not_granted",
      ownerWalletAddress: ownerWalletAddress as `0x${string}`,
      chainId: CELO_MAINNET_CHAIN_ID,
      chainName: corridor.chainName,
      corridorId: corridor.id,
      sellTokenAddress: corridor.sellToken.address,
      buyTokenAddress: corridor.buyToken.address,
      buySymbol: corridor.buyToken.symbol,
      allowedContracts: [allowlistedContract],
      calls,
      spendCapUsdt,
      spendCapLocal,
      expiryUnix,
      expiryHours: boundedHours,
      sessionAddress,
      sessionPublicKey,
      sessionKeyConfigured: Boolean(sessionPublicKey),
      note: "Prepared server-side only (not granted onchain). Generic 1-hour wallet-only sessions are not used; only Nera payout calls and allowlisted contracts are included.",
    },
  };
}

/**
 * Verifies a browser passkey-signed SerializedSession against the server's
 * ALTANA_SESSION_PRIVATE_KEY (public/private key match via deserializeSession),
 * expected owner passkey wallet, and Nera's scoped Celo Mainnet permissions.
 */
export function verifyAndPersistPasskeySessionGrant(params: {
  mode: NetworkMode;
  destinationCurrency?: CorridorCurrencyCode;
  expectedOwnerAddress?: `0x${string}`;
  serialized: {
    walletAddress: `0x${string}`;
    publicKey: `0x${string}`;
    permissions: {
      calls?: ReadonlyArray<{ to?: `0x${string}`; signature?: string }>;
      spend?: ReadonlyArray<{ limit: string; period: "minute" | "hour" | "day" | "week" | "month" | "year"; token?: `0x${string}` }>;
    };
    expiry: number;
  };
  grantTxHash?: `0x${string}`;
  keyId?: `0x${string}`;
  spendCapUsdt: string;
  spendCapLocal: string;
  nowSec?: number;
  persistToDisk?: boolean;
}): { ok: true; session: ActiveSessionInfo; persisted?: PersistedSessionState } | { ok: false; error: string } {
  const {
    mode,
    destinationCurrency = "cNGN",
    expectedOwnerAddress,
    serialized,
    grantTxHash,
    keyId,
    spendCapUsdt,
    spendCapLocal,
    nowSec = Math.floor(Date.now() / 1000),
  } = params;

  if (mode !== "celo-mainnet") {
    return {
      ok: false,
      error: "Passkey session persistence is restricted to Celo Mainnet (42220).",
    };
  }
  if (process.env.ENABLE_MAINNET_EXECUTION !== "true") {
    return {
      ok: false,
      error: "Mainnet execution is locked (ENABLE_MAINNET_EXECUTION !== 'true').",
    };
  }

  if (!isAddress(serialized.walletAddress)) {
    return {
      ok: false,
      error: "Granted session walletAddress is invalid.",
    };
  }

  if (
    expectedOwnerAddress &&
    serialized.walletAddress.toLowerCase() !== expectedOwnerAddress.toLowerCase()
  ) {
    return {
      ok: false,
      error: `Owner wallet mismatch: expected ${expectedOwnerAddress}, got ${serialized.walletAddress}.`,
    };
  }

  const sessionKey = getSessionPrivateKey();
  if (!sessionKey) {
    return {
      ok: false,
      error: "ALTANA_SESSION_PRIVATE_KEY is missing from server .env.",
    };
  }

  const serverSigner = signerFromPrivateKey(sessionKey);
  try {
    // Cryptographically verifies serialized.publicKey === serverSigner.publicKey
    deserializeSession(
      serialized as Parameters<typeof deserializeSession>[0],
      serverSigner,
    );
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Session public/private key mismatch: ${err.message}`
          : "Session publicKey does not match server ALTANA_SESSION_PRIVATE_KEY.",
    };
  }

  if (
    !Number.isFinite(serialized.expiry) ||
    serialized.expiry <= nowSec ||
    serialized.expiry > nowSec + MAX_SESSION_EXPIRY_HOURS * 3600 + 60
  ) {
    return {
      ok: false,
      error: "Granted session expiry is expired or exceeds Nera's allowed window.",
    };
  }

  const corridor = getCorridorConfig("celo-mainnet", destinationCurrency);
  const calls = serialized.permissions.calls ?? [];
  const hasApprove = calls.some((c) =>
    callMatchesTargetAndSig(c, corridor.sellToken.address, "approve(address,uint256)"),
  );
  const hasSettlement = calls.some((c) =>
    corridor.settlementContracts.some((s) => callMatchesTargetAndSig(c, s)),
  );
  const hasTransfer = calls.some((c) =>
    callMatchesTargetAndSig(c, corridor.buyToken.address, "transfer(address,uint256)"),
  );
  const hasUnexpectedCall = calls.some((c) => {
    if (!c.to) return true;
    const addr = c.to.toLowerCase();
    return (
      addr !== corridor.sellToken.address.toLowerCase() &&
      addr !== corridor.buyToken.address.toLowerCase() &&
      !corridor.settlementContracts.some((s) => s.toLowerCase() === addr)
    );
  });

  if (!hasApprove || !hasSettlement || !hasTransfer || hasUnexpectedCall) {
    return {
      ok: false,
      error:
        "Session permissions must be strictly scoped to USD₮.approve, allowlisted Textile settlement, and destination token transfer.",
    };
  }

  const persistedSession: PersistedSessionState = {
    walletAddress: serialized.walletAddress,
    publicKey: serverSigner.publicKey,
    permissions: serialized.permissions as PersistedSessionState["permissions"],
    expiry: serialized.expiry,
    keyId,
    chainId: CELO_MAINNET_CHAIN_ID,
    grantTxHash,
    status: "enforced_onchain",
    spendCapUsdt,
    spendCapLocal,
    buyTokenAddress: corridor.buyToken.address,
    buySymbol: corridor.buyToken.symbol,
    allowedContracts: [corridor.settlementContracts[0]],
  };

  if (params.persistToDisk !== false) {
    const disk = loadState();
    disk.session = persistedSession;
    saveState(disk);
  }

  return {
    ok: true,
    persisted: persistedSession,
    session: {
      status: "enforced_onchain",
      walletAddress: persistedSession.walletAddress,
      sessionPublicKey: persistedSession.publicKey,
      keyId: persistedSession.keyId,
      chainId: persistedSession.chainId,
      expiryUnix: persistedSession.expiry,
      spendCapUsdt: persistedSession.spendCapUsdt,
      spendCapLocal: persistedSession.spendCapLocal,
      buyTokenAddress: persistedSession.buyTokenAddress,
      buySymbol: persistedSession.buySymbol,
      allowedContracts: persistedSession.allowedContracts,
      grantTxHash: persistedSession.grantTxHash,
      keystoreExplorerUrl: getAltanaExplorerWalletUrl(
        CELO_MAINNET_CHAIN_ID,
        persistedSession.walletAddress,
      ),
    },
  };
}

export async function verifyAndPersistTenantPasskeySessionGrant(
  params: Parameters<typeof verifyAndPersistPasskeySessionGrant>[0] & { ownerAddress: string },
): Promise<{ ok: true; session: ActiveSessionInfo } | { ok: false; error: string }> {
  const verified = verifyAndPersistPasskeySessionGrant({
    ...params,
    persistToDisk: false,
  });
  if (!verified.ok) {
    return verified;
  }
  if (verified.persisted) {
    await writeScopedSession(params.ownerAddress, verified.persisted);
  }
  return { ok: true, session: verified.session };
}

/**
 * Derives execution permissions exclusively from the server's persisted Altana session grant.
 * Browser-supplied permission booleans, caps, and allowlists are never trusted for live execution.
 */
export function deriveAuthorizedSessionPermissions(params: {
  session: PersistedSessionState | null;
  corridor: CorridorConfig;
  nowSec?: number;
}):
  | { ok: true; permissions: SessionPermissionsConfig }
  | { ok: false; error: string; permissions: SessionPermissionsConfig } {
  const { session, corridor, nowSec = Math.floor(Date.now() / 1000) } = params;

  const emptyPermissions: SessionPermissionsConfig = {
    spendCapUsdt: "0",
    spendCapLocal: "0",
    expiryHours: 0,
    allowedContracts: [],
    allowTokenApproval: false,
    allowSwapExecution: false,
    allowFreelancerTransfer: false,
  };

  if (!session) {
    return {
      ok: false,
      error: "No active onchain Altana session for this network.",
      permissions: emptyPermissions,
    };
  }
  if (session.status === "revoked") {
    return {
      ok: false,
      error: "Altana session has been revoked; grant a new session before paying.",
      permissions: emptyPermissions,
    };
  }
  if (session.status !== "enforced_onchain") {
    return {
      ok: false,
      error: "Altana session is not enforced onchain.",
      permissions: emptyPermissions,
    };
  }
  if (session.chainId !== corridor.chainId) {
    return {
      ok: false,
      error: `Altana session is scoped to chain ${session.chainId}, not ${corridor.chainName} (${corridor.chainId}).`,
      permissions: emptyPermissions,
    };
  }
  if (session.expiry <= nowSec) {
    return {
      ok: false,
      error: "Altana session has expired; grant a new session before paying.",
      permissions: emptyPermissions,
    };
  }
  if (
    session.buyTokenAddress &&
    session.buyTokenAddress.toLowerCase() !== corridor.buyToken.address.toLowerCase()
  ) {
    return {
      ok: false,
      error: `Altana session was granted for ${session.buySymbol ?? "another token"}, not ${corridor.buyToken.symbol}.`,
      permissions: emptyPermissions,
    };
  }

  const calls = Array.isArray(session.permissions?.calls) ? session.permissions.calls : [];
  const allowTokenApproval = calls.some((c) =>
    callMatchesTargetAndSig(c, corridor.sellToken.address, "approve(address,uint256)"),
  );
  const allowFreelancerTransfer = calls.some((c) =>
    callMatchesTargetAndSig(c, corridor.buyToken.address, "transfer(address,uint256)"),
  );
  const allowedContracts = session.allowedContracts.filter(
    (addr) =>
      corridor.settlementContracts.some((c) => c.toLowerCase() === addr.toLowerCase()) &&
      calls.some((c) => callMatchesTargetAndSig(c, addr)),
  );
  const allowSwapExecution = allowedContracts.length > 0;

  const remainingHours = Math.max(1, Math.ceil((session.expiry - nowSec) / 3600));
  const derived: SessionPermissionsConfig = {
    spendCapUsdt: session.spendCapUsdt,
    spendCapLocal: session.spendCapLocal,
    expiryHours: remainingHours,
    allowedContracts,
    allowTokenApproval,
    allowSwapExecution,
    allowFreelancerTransfer,
  };

  if (!allowTokenApproval || !allowSwapExecution || !allowFreelancerTransfer) {
    const missing: string[] = [];
    if (!allowTokenApproval) missing.push(`${corridor.sellToken.symbol}.approve`);
    if (!allowSwapExecution) missing.push("Textile settlement contract");
    if (!allowFreelancerTransfer) missing.push(`${corridor.buyToken.symbol}.transfer`);
    return {
      ok: false,
      error: `Persisted Altana session grant is missing required call permissions: ${missing.join(", ")}.`,
      permissions: derived,
    };
  }

  return { ok: true, permissions: derived };
}

export async function executeOnchainPayout(params: {
  mode: NetworkMode;
  corridor: CorridorConfig;
  quote: QuoteResult;
  recipientWallet: `0x${string}`;
  ownerAddress?: string;
}): Promise<
  | {
      ok: true;
      pending?: false;
      callsId: string;
      txHash: `0x${string}`;
      explorerUrl: string;
      attributionVerified: boolean;
      attributionCodes: string[];
    }
  | {
      ok: true;
      pending: true;
      callsId: string;
      txHash?: `0x${string}`;
      explorerUrl?: string;
    }
  | { ok: false; error: string }
> {
  const { mode, corridor, quote, recipientWallet, ownerAddress } = params;
  if (mode === "demo") {
    return { ok: false, error: "Demo mode cannot broadcast onchain transactions." };
  }
  if (mode === "celo-mainnet" && process.env.ENABLE_MAINNET_EXECUTION !== "true") {
    return {
      ok: false,
      error: "Mainnet execution is gated. Set ENABLE_MAINNET_EXECUTION=true in .env after approving exact payout details.",
    };
  }
  if (quote.mode !== "firm_quote" || !quote.transactions?.swap) {
    return { ok: false, error: "A firm Textile FX quote with swap calldata is required." };
  }
  if (quote.chainId !== corridor.chainId || quote.transactions.swap.chainId !== corridor.chainId) {
    return { ok: false, error: "Firm quote chain does not match active corridor chain." };
  }
  if (!quote.expiresAt || Date.now() >= Date.parse(quote.expiresAt)) {
    return { ok: false, error: "Firm quote expired before execution. Request a fresh quote." };
  }

  const scopedSession = await readScopedSession(ownerAddress);
  const sessionKey = getSessionPrivateKey();
  const auth = deriveAuthorizedSessionPermissions({ session: scopedSession, corridor });
  if (!auth.ok) {
    return { ok: false, error: auth.error };
  }
  const activeSession = scopedSession!;
  if (!sessionKey) {
    return { ok: false, error: "ALTANA_SESSION_PRIVATE_KEY is missing from .env." };
  }

  const attr = getAttributionConfig();
  if (mode === "celo-mainnet") {
    if (attr.status !== "configured" || !attr.code) {
      return {
        ok: false,
        error:
          "Hackathon readiness check failed: CELO_ATTRIBUTION_CODE must be configured on the server before any Celo Mainnet payout (it cannot be added after execution).",
      };
    }
    const scopedIdentity = await readScopedIdentity(ownerAddress);
    let hasErc8004 = scopedIdentity?.chainId === CELO_MAINNET_CHAIN_ID;
    if (!hasErc8004) {
      try {
        hasErc8004 = (await erc8004AgentCount(CELO, activeSession.walletAddress)) > 0n;
      } catch {
        hasErc8004 = false;
      }
    }
    if (!hasErc8004) {
      return {
        ok: false,
        error:
          "Hackathon readiness check failed: ERC-8004 agent identity must be registered on Celo Mainnet (42220) before executing a qualifying payout.",
      };
    }
  }

  const spender = quote.spender ?? quote.transactions.swap.to;
  if (
    !corridor.settlementContracts.some((c) => c.toLowerCase() === spender.toLowerCase()) ||
    !auth.permissions.allowedContracts.some((c) => c.toLowerCase() === spender.toLowerCase())
  ) {
    return { ok: false, error: `Settlement target ${spender} is not in the granted session allowlist.` };
  }

  const attributionCodes =
    attr.status === "configured" ? (attr.combinedCodes ?? (attr.code ? [attr.code] : [])) : [];

  const network = getNetworkConfigForMode(mode);
  // Disable SDK's trailing-call tagger when swap calldata is tagged directly so there is no duplicate suffix.
  const client = buildAltanaClient(network, {
    disableSdkTagging: attributionCodes.length > 0,
  });
  const sessionSigner = signerFromPrivateKey(sessionKey);
  const session = deserializeSession(
    {
      walletAddress: activeSession.walletAddress,
      publicKey: activeSession.publicKey,
      permissions: activeSession.permissions,
      expiry: activeSession.expiry,
    },
    sessionSigner,
  );

  const publicClient = createPublicClient({
    chain: network.chain,
    transport: http(getRpcUrl(network.chainId)),
  });

  const currentAllowance = await publicClient.readContract({
    address: corridor.sellToken.address,
    abi: erc20Abi,
    functionName: "allowance",
    args: [session.walletAddress, spender],
  });

  const calls = buildTextilePayoutCalls({
    corridor,
    quote,
    recipientWallet,
    spender,
    currentAllowance,
    attributionCodes,
  });

  try {
    const result = await client.execute({
      session,
      calls,
      chainId: corridor.chainId,
    });

    if (result.status === "PENDING") {
      if (quote.rfqId && result.transactionHash) {
        await submitTextileSwapHash({
          chainId: corridor.chainId,
          rfqId: quote.rfqId,
          txHash: result.transactionHash,
          ownerAddress,
        });
      }
      return {
        ok: true,
        pending: true,
        callsId: result.callsId,
        txHash: result.transactionHash,
        explorerUrl: result.transactionHash
          ? getExplorerTxUrl(corridor.chainId, result.transactionHash)
          : undefined,
      };
    }

    if (result.status !== "CONFIRMED" || !result.transactionHash) {
      return {
        ok: false,
        error: `Altana execution returned status ${result.status}${result.statusCode ? ` (code ${result.statusCode})` : ""}.`,
      };
    }

    if (quote.rfqId) {
      await submitTextileSwapHash({
        chainId: corridor.chainId,
        rfqId: quote.rfqId,
        txHash: result.transactionHash,
        ownerAddress,
      });
    }

    let attributionVerified = false;
    let attributionCodes: string[] = [];
    try {
      const verified = await verifyTx({ client: publicClient, hash: result.transactionHash });
      if (verified) {
        attributionCodes = verified.codes;
        attributionVerified =
          attr.status === "configured" && attr.code
            ? verified.codes.includes(attr.code)
            : verified.codes.length > 0;
      }
    } catch {
      // Non-fatal verification failure
    }

    return {
      ok: true,
      pending: false,
      callsId: result.callsId,
      txHash: result.transactionHash,
      explorerUrl: getExplorerTxUrl(corridor.chainId, result.transactionHash),
      attributionVerified,
      attributionCodes,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Onchain Altana payout execution failed.",
    };
  }
}
