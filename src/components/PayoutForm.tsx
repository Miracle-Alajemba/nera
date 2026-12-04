import { RefreshCw, Lock, ArrowRight } from "lucide-react";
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
    <section className="card" aria-labelledby="payout-form-heading">
      <div className="card-header">
        <div>
          <h2 id="payout-form-heading" className="card-title">
            Plan freelancer payout
          </h2>
          <p className="card-desc">
            Convert USD₮ via Textile FX and send local stablecoin directly to an external freelancer.
          </p>
        </div>
        <span className="pill pill-muted mono">Direct Payout</span>
      </div>

      <div className="form-section-label">1. External freelancer &amp; consent</div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="recipient-name">Freelancer name</label>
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
          <label htmlFor="recipient-wallet">Freelancer wallet address (Celo / EVM)</label>
          <input
            id="recipient-wallet"
            className="input mono"
            type="text"
            placeholder="0x..."
            value={draft.recipientWallet}
            onChange={(e) => onChangeDraft({ ...draft, recipientWallet: e.target.value.trim() })}
          />
        </div>

        <div className="field field-full" style={{ gap: 8, marginTop: 2 }}>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={draft.outsideTeamConfirmed}
              onChange={(e) =>
                onChangeDraft({ ...draft, outsideTeamConfirmed: e.target.checked })
              }
            />
            <span>Recipient is an independent freelancer outside our team / treasury.</span>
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
              Freelancer verified their wallet address and consented to receive {draft.destinationCurrency}.
            </span>
          </label>
        </div>
      </div>

      <div className="form-section-label" style={{ marginTop: 16 }}>
        2. Amount &amp; Textile FX corridor
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="amount-usdt">Amount to send (USD₮)</label>
          <input
            id="amount-usdt"
            className="input"
            type="number"
            min="0.01"
            step="0.01"
            value={draft.amountUsdt}
            onChange={(e) => onChangeDraft({ ...draft, amountUsdt: e.target.value })}
          />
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
          <label htmlFor="payout-note">Invoice / payout memo (optional)</label>
          <input
            id="payout-note"
            className="input"
            type="text"
            placeholder="e.g. November product design sprint"
            value={draft.note ?? ""}
            onChange={(e) => onChangeDraft({ ...draft, note: e.target.value })}
          />
        </div>
      </div>

      {/* Live Textile FX Estimate / Firm Quote */}
      <div className="quote-box" aria-live="polite">
        <div className="quote-main">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              aria-hidden="true"
              style={{
                width: 34,
                height: 34,
                borderRadius: "999px",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-subtle)",
                fontSize: "1.1rem",
                flexShrink: 0,
              }}
            >
              {CURRENCY_BADGES[draft.destinationCurrency].flag}
            </span>
            <div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: 2 }}>
                Expected local payout ({corridor.chainName})
              </div>
              <div className="quote-payout">{expectedLocal}</div>
            </div>
          </div>
          <span className={`pill ${quoteBadge.cls}`}>{quoteBadge.label}</span>
        </div>

        <div className="quote-meta-grid">
          <div>
            <span className="quote-meta-label">Send Amount</span>
            <span className="mono">{sendAmountFormatted}</span>
          </div>
          <div>
            <span className="quote-meta-label">Effective FX Rate</span>
            <span className="mono">{hasValidQuoteAmounts ? quote.effectiveRateDisplay : "—"}</span>
          </div>
          <div>
            <span className="quote-meta-label">Textile Fee ({corridor.feeBps} bps)</span>
            <span className="mono">{feeFormatted}</span>
          </div>
          <div>
            <span className="quote-meta-label">Destination Corridor</span>
            <span className="mono">
              {corridor.chainName} · {corridor.sellToken.symbol} → {corridor.buyToken.symbol}
            </span>
          </div>
          <div>
            <span className="quote-meta-label">
              {quote?.mode === "firm_quote" ? "Quote ID (RFQ)" : "Maker Liquidity Depth"}
            </span>
            <span className="mono">
              {quote?.mode === "firm_quote" ? quote.rfqId ?? "—" : availableDepth}
            </span>
          </div>
          <div>
            <span className="quote-meta-label">
              {quote?.mode === "firm_quote" ? "Firm Quote Expiry" : "Quote Status"}
            </span>
            <span className="mono">
              {quote?.mode === "firm_quote" && quote.expiresAt
                ? new Date(quote.expiresAt).toLocaleTimeString()
                : quote?.mode === "live_preview"
                  ? "Indicative only"
                  : "Not quoted"}
            </span>
          </div>
        </div>

        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
          {loadingPreview
            ? "Fetching live Textile FX preview..."
            : quote?.note ?? "Enter a valid amount to fetch a live preview."}
        </div>

        {hasValidQuoteAmounts && Number(draft.amountUsdt) > 0 && (
          <div
            data-testid="fx-savings-benchmark"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              padding: "8px 10px",
              borderRadius: 8,
              background: "var(--bg-subtle)",
              fontSize: "0.76rem",
              color: "var(--text-secondary)",
            }}
          >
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
            <span className="pill pill-mint">
              Est. ~${Math.max(0, Number(draft.amountUsdt) * 0.04 + 15 - (Number(draft.amountUsdt) * corridor.feeBps) / 10_000).toFixed(2)} saved
            </span>
          </div>
        )}

        {mode !== "demo" && quote?.mode !== "firm_quote" && (
          <div style={{ fontSize: "0.78rem", color: "var(--accent-amber)", fontWeight: 600 }}>
            Indicative previews cannot be executed onchain. Click “Lock Firm Quote” when ready to
            reserve a binding Textile FX quote.
          </div>
        )}
      </div>

      {firmQuoteError && (
        <div className="error-box" role="alert">
          <strong>Firm quote unavailable:</strong> {firmQuoteError} Adjust the amount or click
          “Lock Firm Quote” to retry.
        </div>
      )}

      <div className="btn-row">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onRefreshPreview}
          disabled={loadingPreview}
        >
          <RefreshCw size={15} />
          <span>{loadingPreview ? "Refreshing..." : "Refresh Live Preview"}</span>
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

        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenReview}
          style={{ marginLeft: "auto" }}
        >
          <span>Review Payout</span>
          <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}
