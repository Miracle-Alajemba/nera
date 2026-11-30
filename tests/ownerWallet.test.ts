import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePayoutInstruction } from "../shared/payoutAssistant.js";
import { getCorridorConfig, parseTokenAmount } from "../shared/corridors.js";
import type { PayoutActivityItem, PayoutDraft, QuoteResult, SessionPermissionsConfig } from "../shared/types.js";
import { app } from "../server/index.js";
import {
  attachOwnerWalletListeners,
  connectReadOnlyOwnerWallet,
  getExpectedChainForMode,
  isChainSupportedForMode,
  type Eip1193Provider,
} from "../src/lib/ownerWallet.js";

function createMockProvider(options: {
  accounts?: string[];
  chainId?: string | number;
  error?: { code: number; message: string };
} = {}): {
  provider: Eip1193Provider;
  requestSpy: ReturnType<typeof vi.fn>;
  emit: (event: "accountsChanged" | "chainChanged" | "disconnect", payload: unknown) => void;
} {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const requestSpy = vi.fn(async ({ method }: { method: string }) => {
    if (options.error) throw options.error;
    if (method === "eth_requestAccounts") {
      return options.accounts ?? ["0x1111111111111111111111111111111111111111"];
    }
    if (method === "eth_chainId") {
      return options.chainId ?? "0xa4ec"; // 42220 Celo Mainnet
    }
    throw new Error(`Unexpected RPC method called: ${method}`);
  });

  const provider: Eip1193Provider = {
    request: requestSpy,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    removeListener(event, fn) {
      listeners.get(event)?.delete(fn);
    },
  };

  return {
    provider,
    requestSpy,
    emit(event, payload) {
      for (const fn of listeners.get(event) ?? []) {
        fn(payload);
      }
    },
  };
}

describe("read-only owner wallet connection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("connects read-only, returns checksummed address and chainId, and never signs or switches chains", async () => {
    const { provider, requestSpy } = createMockProvider({
      accounts: ["0xab5801a7d398351b8be11c439e05c5b3259aec9b"],
      chainId: "0xa4ec", // 42220
    });

    const res = await connectReadOnlyOwnerWallet(provider);
    expect(res.status).toBe("connected");
    expect(res.address).toBe("0xAb5801a7D398351b8bE11C439e05C5B3259aeC9B");
    expect(res.chainId).toBe(42220);
    expect(isChainSupportedForMode(res.chainId, "celo-mainnet")).toBe(true);
    expect(isChainSupportedForMode(res.chainId, "bsc-testnet")).toBe(false);

    const calledMethods = requestSpy.mock.calls.map((c) => (c[0] as { method: string }).method);
    expect(calledMethods).toEqual(["eth_requestAccounts", "eth_chainId"]);
    expect(calledMethods).not.toContain("personal_sign");
    expect(calledMethods).not.toContain("eth_sendTransaction");
    expect(calledMethods).not.toContain("wallet_switchEthereumChain");
  });

  it("handles user-rejected connections cleanly without throwing", async () => {
    const { provider } = createMockProvider({
      error: { code: 4001, message: "User rejected the request." },
    });

    const res = await connectReadOnlyOwnerWallet(provider);
    expect(res.status).toBe("error");
    expect(res.address).toBeUndefined();
    expect(res.error).toContain("rejected");
  });

  it("handles unavailable browser wallet providers cleanly", async () => {
    const res = await connectReadOnlyOwnerWallet(null);
    expect(res.status).toBe("error");
    expect(res.address).toBeUndefined();
    expect(res.error).toContain("No browser wallet detected");
  });

  it("reacts to accountChanged, chainChanged, and disconnect events without auto-switching networks", () => {
    const { provider, emit, requestSpy } = createMockProvider();
    const onAccountChange = vi.fn();
    const onChainChange = vi.fn();
    const onDisconnect = vi.fn();

    const detach = attachOwnerWalletListeners(provider, {
      onAccountChange,
      onChainChange,
      onDisconnect,
    });

    emit("accountsChanged", ["0x2222222222222222222222222222222222222222"]);
    expect(onAccountChange).toHaveBeenCalledWith("0x2222222222222222222222222222222222222222");

    emit("accountsChanged", []);
    expect(onAccountChange).toHaveBeenCalledWith(null);

    emit("chainChanged", "0x1"); // Ethereum Mainnet (unsupported)
    expect(onChainChange).toHaveBeenCalledWith(1);
    expect(isChainSupportedForMode(1, "celo-mainnet")).toBe(false);
    expect(getExpectedChainForMode("celo-mainnet").chainId).toBe(42220);
    expect(requestSpy).not.toHaveBeenCalled();

    emit("disconnect", { code: 4900 });
    expect(onDisconnect).toHaveBeenCalledTimes(1);

    detach();
    emit("chainChanged", "0x61");
    expect(onChainChange).toHaveBeenCalledTimes(1);
  });

  it("keeps deterministic payout parser and Demo Sandbox payout flow working while wallet is disconnected", async () => {
    const stateFile = path.join(os.tmpdir(), `nera-wallet-demo-${process.pid}.json`);
    process.env.NERA_STATE_FILE = stateFile;
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);

    try {
      const proposal = parsePayoutInstruction(
        "Prepare a 25 USD₮ payout to Ama at 0x1111111111111111111111111111111111111111 in cNGN for November design work.",
      );
      expect(proposal.proposedDraft.recipientWallet).toBe(
        "0x1111111111111111111111111111111111111111",
      );

      const corridor = getCorridorConfig("celo-mainnet", "cNGN");
      const sellAtomic = parseTokenAmount("25", 6).toString();
      const quote: QuoteResult = {
        mode: "live_preview",
        chainId: 42220,
        sellSymbol: "USD₮",
        buySymbol: "cNGN",
        sellDecimals: 6,
        buyDecimals: 6,
        sellAmountAtomic: sellAtomic,
        takerPaysAtomic: sellAtomic,
        buyAmountAtomic: parseTokenAmount("39000", 6).toString(),
        feeAmountAtomic: "5000",
        rateRay: "1560",
        effectiveRateDisplay: "1 USD₮ ≈ 1,560.00 cNGN",
        fetchedAt: new Date().toISOString(),
        note: "mock preview",
      };
      const draft: PayoutDraft = {
        id: "demo_disconnected_wallet_1",
        recipientName: proposal.proposedDraft.recipientName,
        recipientWallet: proposal.proposedDraft.recipientWallet,
        outsideTeamConfirmed: true,
        recipientConsentConfirmed: true,
        amountUsdt: proposal.proposedDraft.amountUsdt,
        destinationCurrency: "cNGN",
        note: proposal.proposedDraft.note,
        createdAt: new Date().toISOString(),
      };
      const permissions: SessionPermissionsConfig = {
        spendCapUsdt: "250",
        spendCapLocal: "400000",
        expiryHours: 24,
        allowedContracts: corridor.settlementContracts,
        allowTokenApproval: true,
        allowSwapExecution: true,
        allowFreelancerTransfer: true,
      };

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        throw new Error("Failed to bind server");
      }

      try {
        const res = await fetch(`http://127.0.0.1:${addr.port}/api/payout/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "demo",
            draft,
            quote,
            permissions,
            ownerApproved: true,
            idempotencyKey: draft.id,
          }),
        });
        const json = (await res.json()) as { ok: boolean; simulated: boolean; item: PayoutActivityItem };
        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.simulated).toBe(true);
        expect(json.item.mode).toBe("simulated");
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    } finally {
      if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
    }
  });
});
