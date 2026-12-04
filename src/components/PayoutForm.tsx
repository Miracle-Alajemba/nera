import { useState } from "react";
import { BookmarkPlus, RefreshCw, Lock, ArrowRight, ShieldCheck, Trash2, TrendingDown } from "lucide-react";
import { formatTokenAmount, CELO_LOCAL_STABLES } from "../../shared/corridors.js";
import type {
  CorridorConfig,
  CorridorCurrencyCode,
  NetworkMode,
  PayoutDraft,
  QuoteResult,
} from "../../shared/types.js";

interface PayoutFormProps {
  mode: NetworkMode;
  draft: PayoutDraft;
  onChangeDraft: (next: PayoutDraft) => void;
  corridor: CorridorConfig;
  quote: QuoteResult | null;
  loadingPreview: boolean;
  loadingFirmQuote: boolean;
  firmQuoteError: string | null;
  hasFirmKey: boolean;
  hasWallet: boolean;
  onRefreshPreview: () => void;
  onRequestFirmQuote: () => void;
  onOpenReview: () => void;
}

const ALL_CURRENCIES: CorridorCurrencyCode[] = [
  "cNGN",
  "IDRX",
  "wBRL",
  "wARS",
  "wMXN",
  "wCOP",
];

const CURRENCY_BADGES: Record<CorridorCurrencyCode, { flag: string; short: string }> = {
  cNGN: { flag: "🇳🇬", short: "NGN" },
  IDRX: { flag: "🇮🇩", short: "IDR" },
  wBRL: { flag: "🇧🇷", short: "BRL" },
  wARS: { flag: "🇦🇷", short: "ARS" },
  wMXN: { flag: "🇲🇽", short: "MXN" },
  wCOP: { flag: "🇨🇴", short: "COP" },
};

interface SavedBeneficiary {
  id: string;
  name: string;
  wallet: string;
  currency: CorridorCurrencyCode;
}

const BENEFICIARY_STORAGE_KEY = "nera.savedBeneficiaries.v1";

function loadSavedBeneficiaries(): SavedBeneficiary[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BENEFICIARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedBeneficiary =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as SavedBeneficiary).id === "string" &&
        typeof (item as SavedBeneficiary).name === "string" &&
        typeof (item as SavedBeneficiary).wallet === "string" &&
        typeof (item as SavedBeneficiary).currency === "string",
    );
  } catch {
    return [];
  }
}

function persistSavedBeneficiaries(items: SavedBeneficiary[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BENEFICIARY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in restricted environments.
  }
}

export function PayoutForm({
  mode,
  draft,
  onChangeDraft,
  corridor,
  quote,
  loadingPreview,
  loadingFirmQuote,
  firmQuoteError,
  hasFirmKey,
  hasWallet,
  onRefreshPreview,
  onRequestFirmQuote,
  onOpenReview,
}: PayoutFormProps) {
  const [beneficiaries, setBeneficiaries] = useState<SavedBeneficiary[]>(() =>
    loadSavedBeneficiaries(),
  );
  const [amountMode, setAmountMode] = useState<"send" | "receive">("send");
  const [targetLocalAmount, setTargetLocalAmount] = useState("");

  const normalizedWallet = draft.recipientWallet.trim().toLowerCase();
  const matchedBeneficiary = beneficiaries.find(
    (b) => b.wallet.toLowerCase() === normalizedWallet && normalizedWallet.length > 0,
  );
  const canSaveBeneficiary =
    draft.recipientName.trim().length > 0 && /^0x[a-fA-F0-9]{40}$/.test(draft.recipientWallet.trim());

  const handleSaveBeneficiary = () => {
    if (!canSaveBeneficiary) return;
    const trimmedName = draft.recipientName.trim();
    const trimmedWallet = draft.recipientWallet.trim();
    const nextEntry: SavedBeneficiary = {
      id: matchedBeneficiary?.id ?? `ben_${Date.now()}`,
      name: trimmedName,
      wallet: trimmedWallet,
      currency: draft.destinationCurrency,
    };
    const nextList = [
      nextEntry,
      ...beneficiaries.filter((b) => b.wallet.toLowerCase() !== trimmedWallet.toLowerCase()),
    ];
    setBeneficiaries(nextList);
    persistSavedBeneficiaries(nextList);
  };

  const handleSelectBeneficiary = (id: string) => {
    const selected = beneficiaries.find((b) => b.id === id);
    if (!selected) return;
    onChangeDraft({
      ...draft,
      recipientName: selected.name,
      recipientWallet: selected.wallet,
      destinationCurrency: mode === "bsc-testnet" ? "cNGN" : selected.currency,
    });
  };

  const handleRemoveBeneficiary = (id: string) => {
    const nextList = beneficiaries.filter((b) => b.id !== id);
    setBeneficiaries(nextList);
    persistSavedBeneficiaries(nextList);
  };

  const quoteBadge =
    quote?.mode === "firm_quote"
      ? { label: "Firm Quote (Reserved)", cls: "pill-mint" }
      : quote?.mode === "live_preview"
        ? {
            label:
              mode === "demo"
                ? "Indicative Preview · Demo Simulated"
                : "Indicative Preview (Not Firm)",
            cls: "pill-amber",
          }
        : !corridor.textileSupported || quote?.unavailableReason === "unsupported_corridor"
          ? { label: "Unsupported Corridor", cls: "pill-rose" }
          : quote?.unavailableReason === "no_quote"
            ? { label: "Supported · No Active Quote", cls: "pill-amber" }
            : quote === null
              ? { label: loadingPreview ? "Fetching Preview" : "Awaiting Preview", cls: "pill-muted" }
              : { label: "Quote Unavailable", cls: "pill-rose" };

  const hasValidQuoteAmounts =
    quote?.mode === "live_preview" || quote?.mode === "firm_quote";

  const rateLocalPerUsdt = (() => {
    if (!hasValidQuoteAmounts || quote.sellAmountAtomic === "0" || quote.buyAmountAtomic === "0") {
      return null;
    }
    const sellFloat = Number(quote.sellAmountAtomic) / 10 ** quote.sellDecimals;
    const buyFloat = Number(quote.buyAmountAtomic) / 10 ** quote.buyDecimals;
    if (!Number.isFinite(sellFloat) || !Number.isFinite(buyFloat) || sellFloat <= 0 || buyFloat <= 0) {
      return null;
    }
    return buyFloat / sellFloat;
  })();

  const handleToggleAmountMode = (nextMode: "send" | "receive") => {
    setAmountMode(nextMode);
    if (nextMode === "receive") {
      const currentUsdt = Number(draft.amountUsdt);
      if (rateLocalPerUsdt && Number.isFinite(currentUsdt) && currentUsdt > 0) {
        setTargetLocalAmount((currentUsdt * rateLocalPerUsdt).toFixed(2));
      } else {
        setTargetLocalAmount("");
      }
    }
  };

  const handleLocalAmountChange = (rawVal: string) => {
    setTargetLocalAmount(rawVal);
    const parsed = Number(rawVal);
    if (rateLocalPerUsdt && Number.isFinite(parsed) && parsed > 0) {
      const neededUsdt = (parsed / rateLocalPerUsdt).toFixed(4);
      onChangeDraft({ ...draft, amountUsdt: neededUsdt });
    }
  };

  const sendAmountFormatted =
    hasValidQuoteAmounts && quote.sellAmountAtomic !== "0"
      ? `${formatTokenAmount(quote.sellAmountAtomic, quote.sellDecimals, 4)} ${quote.sellSymbol}`
      : draft.amountUsdt && Number(draft.amountUsdt) > 0
        ? `${draft.amountUsdt} ${corridor.sellToken.symbol}`
        : "—";

  const expectedLocal =
    hasValidQuoteAmounts && quote.buyAmountAtomic !== "0"
      ? `${formatTokenAmount(quote.buyAmountAtomic, quote.buyDecimals, 2)} ${quote.buySymbol}`
      : "—";

  const feeFormatted =
    hasValidQuoteAmounts && quote.feeAmountAtomic !== "0"
      ? `${formatTokenAmount(quote.feeAmountAtomic, quote.sellDecimals, 4)} ${quote.sellSymbol}`
      : `${corridor.feeBps} bps`;

  const availableDepth =
    quote?.availableSellAmountAtomic && quote.availableSellAmountAtomic !== "0"
      ? `${formatTokenAmount(quote.availableSellAmountAtomic, quote.sellDecimals, 2)} ${quote.sellSymbol}`
      : "—";

  return (
    <section className="card payout-desk-card" aria-labelledby="payout-form-heading">
      <div className="card-header payout-desk-header">
        <div>
          <div className="payout-kicker">Direct Settlement Desk</div>
          <h2 id="payout-form-heading" className="card-title">
            Configure &amp; Review Payout
          </h2>
          <p className="card-desc">
            Route USD₮ through Textile FX into local stablecoins with policy checks and receipt tracking.
          </p>
        </div>
        <span className="pill pill-muted mono">
          {corridor.sellToken.symbol} → {corridor.buyToken.symbol}
        </span>
      </div>

      {/* Step 1: Recipient & Compliance */}
      <div className="payout-step-block">
        <div className="payout-step-header">
          <span className="payout-step-num" aria-hidden="true">1</span>
          <div>
            <div className="payout-step-title">Recipient &amp; Compliance</div>
            <div className="payout-step-sub">Verify external contractor identity and destination wallet</div>
          </div>
        </div>

        <div className="beneficiary-bar">
          <select
            aria-label="Saved beneficiaries"
            className="select beneficiary-select"
            value={matchedBeneficiary?.id ?? ""}
            onChange={(e) => handleSelectBeneficiary(e.target.value)}
          >
            <option value="">
              {beneficiaries.length > 0
                ? `Saved beneficiaries (${beneficiaries.length}) — select to auto-fill`
                : "No saved beneficiaries yet (optional)"}
            </option>
            {beneficiaries.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} · {b.wallet.slice(0, 6)}…{b.wallet.slice(-4)} ({b.currency})
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-secondary beneficiary-btn"
            disabled={!canSaveBeneficiary}
            onClick={handleSaveBeneficiary}
            title={
              canSaveBeneficiary
                ? "Save recipient name, wallet, and currency to browser address book"
                : "Enter a recipient name and valid 0x wallet address first"
            }
          >
            <BookmarkPlus size={14} aria-hidden="true" />
            <span>{matchedBeneficiary ? "Update saved" : "Save beneficiary"}</span>
          </button>

          {matchedBeneficiary && (
            <button
              type="button"
              className="btn btn-secondary beneficiary-btn"
              onClick={() => handleRemoveBeneficiary(matchedBeneficiary.id)}
              title="Remove saved beneficiary"
              aria-label={`Remove ${matchedBeneficiary.name} from saved beneficiaries`}
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="form-grid">
          <div className="field">
            <label htmlFor="recipient-name">Recipient name</label>
            <input
              id="recipient-name"
              className="input"
              type="text"
              placeholder="e.g. Amara Okafor"
              value={draft.recipientName}
              onChange={(e) => onChangeDraft({ ...draft, recipientName: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="recipient-wallet">Destination wallet (Celo / EVM)</label>
            <input
              id="recipient-wallet"
              className="input mono"
              type="text"
              placeholder="0x..."
              value={draft.recipientWallet}
              onChange={(e) => onChangeDraft({ ...draft, recipientWallet: e.target.value.trim() })}
            />
          </div>
        </div>

        <div className="payout-attestation-box">
          <div className="payout-attestation-label">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Required Payout Attestations</span>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={draft.outsideTeamConfirmed}
              onChange={(e) =>
                onChangeDraft({ ...draft, outsideTeamConfirmed: e.target.checked })
              }
            />
            <span>Recipient is an independent contractor external to our team treasury.</span>
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={draft.recipientConsentConfirmed}
              onChange={(e) =>
                onChangeDraft({ ...draft, recipientConsentConfirmed: e.target.checked })
              }
            />
            <span>
              Recipient verified their wallet address and consented to receive {draft.destinationCurrency}.
            </span>
          </label>
        </div>
      </div>

      {/* Step 2: Amount & FX Corridor */}
      <div className="payout-step-block">
        <div className="payout-step-header">
          <span className="payout-step-num" aria-hidden="true">2</span>
          <div>
            <div className="payout-step-title">Amount &amp; FX Corridor</div>
            <div className="payout-step-sub">Set disbursement amount, local currency, and invoice reference</div>
          </div>
        </div>

        <div className="form-grid">
          <div className="field">
            <div className="amount-mode-header">
              <label htmlFor={amountMode === "send" ? "amount-usdt" : "amount-local"}>
                {amountMode === "send"
                  ? "Send amount"
                  : `Recipient gets (${draft.destinationCurrency})`}
              </label>
              <div className="amount-mode-toggle" role="group" aria-label="Amount input mode">
                <button
                  type="button"
                  className={`amount-mode-btn ${amountMode === "send" ? "active" : ""}`}
                  onClick={() => handleToggleAmountMode("send")}
                >
                  Send USD₮
                </button>
                <button
                  type="button"
                  className={`amount-mode-btn ${amountMode === "receive" ? "active" : ""}`}
                  onClick={() => handleToggleAmountMode("receive")}
                >
                  Recipient Gets
                </button>
              </div>
            </div>
            {amountMode === "send" ? (
              <div className="input-with-unit">
                <input
                  id="amount-usdt"
                  className="input mono"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={draft.amountUsdt}
                  onChange={(e) => onChangeDraft({ ...draft, amountUsdt: e.target.value })}
                />
                <span className="input-unit mono">USD₮</span>
              </div>
            ) : (
              <>
                <div className="input-with-unit">
                  <input
                    id="amount-local"
                    className="input mono"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="e.g. 50000"
                    value={targetLocalAmount}
                    onChange={(e) => handleLocalAmountChange(e.target.value)}
                  />
                  <span className="input-unit mono">{draft.destinationCurrency}</span>
                </div>
                <div className="amount-mode-hint mono">
                  {rateLocalPerUsdt
                    ? `≈ ${draft.amountUsdt || "0"} USD₮ needed at live FX rate`
                    : "Enter a USD₮ amount first to fetch live FX rate"}
                </div>
              </>
            )}
          </div>

          <div className="field">
            <label htmlFor="destination-currency">Destination stablecoin</label>
            <select
              id="destination-currency"
              className="select"
              value={draft.destinationCurrency}
              disabled={mode === "bsc-testnet"}
              onChange={(e) =>
                onChangeDraft({
                  ...draft,
                  destinationCurrency: e.target.value as CorridorCurrencyCode,
                })
              }
            >
              {ALL_CURRENCIES.map((code) => {
                const meta = CELO_LOCAL_STABLES[code];
                const badge = CURRENCY_BADGES[code];
                return (
                  <option key={code} value={code}>
                    {badge.flag} {code} — {meta.name}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="field field-full">
            <label htmlFor="payout-note">Payout reference / invoice memo (optional)</label>
            <input
              id="payout-note"
              className="input"
              type="text"
              placeholder="e.g. November product design sprint · INV-1042"
              value={draft.note ?? ""}
              onChange={(e) => onChangeDraft({ ...draft, note: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* Step 3: Live Textile FX Quote & Savings */}
      <div className="payout-step-block">
        <div className="payout-step-header">
          <span className="payout-step-num" aria-hidden="true">3</span>
          <div>
            <div className="payout-step-title">Settlement Quote &amp; FX Benchmark</div>
            <div className="payout-step-sub">Review conversion rate, network corridor, and fee savings</div>
          </div>
        </div>

        <div className="quote-box payout-quote-card" aria-live="polite">
          <div className="quote-main">
            <div className="payout-quote-hero">
              <span className="payout-currency-avatar" aria-hidden="true">
                {CURRENCY_BADGES[draft.destinationCurrency].flag}
              </span>
              <div>
                <div className="payout-quote-caption">
                  Estimated recipient payout ({corridor.chainName})
                </div>
                <div className="quote-payout">{expectedLocal}</div>
              </div>
            </div>
            <span className={`pill ${quoteBadge.cls}`}>{quoteBadge.label}</span>
          </div>

          <div className="quote-meta-grid payout-meta-cards">
            <div className="payout-meta-cell">
              <span className="quote-meta-label">Send Amount</span>
              <span className="mono payout-meta-val">{sendAmountFormatted}</span>
            </div>
            <div className="payout-meta-cell">
              <span className="quote-meta-label">Effective FX Rate</span>
              <span className="mono payout-meta-val">
                {hasValidQuoteAmounts ? quote.effectiveRateDisplay : "—"}
              </span>
            </div>
            <div className="payout-meta-cell">
              <span className="quote-meta-label">Textile Fee ({corridor.feeBps} bps)</span>
              <span className="mono payout-meta-val">{feeFormatted}</span>
            </div>
            <div className="payout-meta-cell">
              <span className="quote-meta-label">Settlement Corridor</span>
              <span className="mono payout-meta-val">
                {corridor.chainName} · {corridor.sellToken.symbol} → {corridor.buyToken.symbol}
              </span>
            </div>
            <div className="payout-meta-cell">
              <span className="quote-meta-label">
                {quote?.mode === "firm_quote" ? "Quote ID (RFQ)" : "Maker Liquidity Depth"}
              </span>
              <span className="mono payout-meta-val">
                {quote?.mode === "firm_quote" ? quote.rfqId ?? "—" : availableDepth}
              </span>
            </div>
            <div className="payout-meta-cell">
              <span className="quote-meta-label">
                {quote?.mode === "firm_quote" ? "Firm Quote Expiry" : "Quote Status"}
              </span>
              <span className="mono payout-meta-val">
                {quote?.mode === "firm_quote" && quote.expiresAt
                  ? new Date(quote.expiresAt).toLocaleTimeString()
                  : quote?.mode === "live_preview"
                    ? "Indicative only"
                    : "Not quoted"}
              </span>
            </div>
          </div>

          <div className="payout-quote-footnote">
            {loadingPreview
              ? "Fetching live Textile FX preview..."
              : quote?.note ?? "Enter a valid amount to fetch a live preview."}
          </div>

          {hasValidQuoteAmounts && Number(draft.amountUsdt) > 0 && (
            <div data-testid="fx-savings-benchmark" className="payout-benchmark-bar">
              <div className="payout-benchmark-copy">
                <TrendingDown size={15} aria-hidden="true" className="payout-benchmark-icon" />
                <span>
                  <strong>Textile FX vs. Bank Wire benchmark:</strong>{" "}
                  <span className="mono">
                    {((Number(draft.amountUsdt) * corridor.feeBps) / 10_000).toFixed(4)} USD₮
                  </span>{" "}
                  ({corridor.feeBps} bps, ~seconds) vs. ~
                  <span className="mono">
                    ${(Number(draft.amountUsdt) * 0.04 + 15).toFixed(2)}
                  </span>{" "}
                  (est. 4% spread + $15 wire, 2–5 days)
                </span>
              </div>
              <span className="pill pill-mint">
                Est. ~${Math.max(0, Number(draft.amountUsdt) * 0.04 + 15 - (Number(draft.amountUsdt) * corridor.feeBps) / 10_000).toFixed(2)} saved
              </span>
            </div>
          )}

          {mode !== "demo" && quote?.mode !== "firm_quote" && (
            <div className="payout-firm-callout">
              Indicative previews cannot be executed onchain. Click “Lock Firm Quote” when ready to
              reserve a binding Textile FX quote.
            </div>
          )}
        </div>
      </div>

      {firmQuoteError && (
        <div className="error-box" role="alert">
          <strong>Firm quote unavailable:</strong> {firmQuoteError} Adjust the amount or click
          “Lock Firm Quote” to retry.
        </div>
      )}

      <div className="btn-row payout-action-bar">
        <div className="payout-action-secondary">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onRefreshPreview}
            disabled={loadingPreview}
          >
            <RefreshCw size={15} />
            <span>{loadingPreview ? "Refreshing..." : "Refresh Rate"}</span>
          </button>

          {mode !== "demo" && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onRequestFirmQuote}
              disabled={loadingFirmQuote || !hasFirmKey || !hasWallet}
              title={
                !hasWallet || !hasFirmKey
                  ? "Requires configured Altana wallet + Textile API key on server"
                  : "Request a signed 60s Textile FX firm quote"
              }
            >
              <Lock size={15} />
              <span>{loadingFirmQuote ? "Requesting Quote..." : "Lock Firm Quote (60s)"}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary payout-primary-cta"
          onClick={onOpenReview}
        >
          <span>Review Payout</span>
          <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}
