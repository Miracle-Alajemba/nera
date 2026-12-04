import { useState } from "react";
import { ChevronDown, ChevronUp, FileSpreadsheet, Play, Upload } from "lucide-react";
import type { CorridorCurrencyCode, NetworkMode, PayoutDraft } from "../../shared/types.js";

interface BatchPayoutPanelProps {
  mode: NetworkMode;
  onLoadDraft: (draft: PayoutDraft, openReview?: boolean) => void;
  alwaysOpen?: boolean;
}

export interface BatchCsvRow {
  rowId: string;
  recipientName: string;
  recipientWallet: string;
  amountUsdt: string;
  destinationCurrency: CorridorCurrencyCode;
  note: string;
  error: string | null;
}

const VALID_CURRENCIES: Set<string> = new Set([
  "cNGN",
  "IDRX",
  "wBRL",
  "wARS",
  "wMXN",
  "wCOP",
]);

const SAMPLE_CSV = `name,wallet,amountUsdt,currency,note
Amara Okafor,0x1111111111111111111111111111111111111111,25,cNGN,November design sprint
Budi Santoso,0x2222222222222222222222222222222222222222,18,IDRX,Frontend QA batch
Camila Silva,0x3333333333333333333333333333333333333333,30,wBRL,API integration milestone`;

export function parseBatchCsv(raw: string, mode: NetworkMode): BatchCsvRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: BatchCsvRow[] = [];
  lines.forEach((line, idx) => {
    const parts = line.split(",").map((p) => p.trim());
    if (
      idx === 0 &&
      parts[0]?.toLowerCase().includes("name") &&
      parts[1]?.toLowerCase().includes("wallet")
    ) {
      return;
    }

    const [name = "", wallet = "", amountStr = "", rawCurrency = "cNGN", ...noteParts] = parts;
    const note = noteParts.join(", ");
    const currencyUpper = rawCurrency.trim();
    const matchedCurrency = Array.from(VALID_CURRENCIES).find(
      (c) => c.toLowerCase() === currencyUpper.toLowerCase(),
    ) as CorridorCurrencyCode | undefined;

    let error: string | null = null;
    if (!name) {
      error = "Missing recipient name";
    } else if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
      error = "Invalid 0x wallet address";
    } else if (!Number.isFinite(Number(amountStr)) || Number(amountStr) <= 0) {
      error = "Invalid USD₮ amount";
    } else if (!matchedCurrency) {
      error = `Unsupported currency (${rawCurrency || "empty"})`;
    }

    rows.push({
      rowId: `batch_${idx}_${wallet.slice(0, 8)}`,
      recipientName: name,
      recipientWallet: wallet,
      amountUsdt: amountStr,
      destinationCurrency:
        mode === "bsc-testnet" ? "cNGN" : (matchedCurrency ?? "cNGN"),
      note,
      error,
    });
  });

  return rows;
}

export function BatchPayoutPanel({ mode, onLoadDraft, alwaysOpen = false }: BatchPayoutPanelProps) {
  const [expanded, setExpanded] = useState(alwaysOpen);
  const [csvText, setCsvText] = useState("");
  const [loadedRowIds, setLoadedRowIds] = useState<Record<string, boolean>>({});

  const parsedRows = csvText.trim() ? parseBatchCsv(csvText, mode) : [];
  const validRows = parsedRows.filter((r) => !r.error);

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCsvText(reader.result);
        setExpanded(true);
      }
    };
    reader.readAsText(file);
  };

  const loadRowIntoDesk = (row: BatchCsvRow, openReview: boolean) => {
    if (row.error) return;
    setLoadedRowIds((prev) => ({ ...prev, [row.rowId]: true }));
    onLoadDraft(
      {
        id: `draft_batch_${Date.now()}`,
        recipientName: row.recipientName,
        recipientWallet: row.recipientWallet,
        outsideTeamConfirmed: true,
        recipientConsentConfirmed: true,
        amountUsdt: row.amountUsdt,
        destinationCurrency: row.destinationCurrency,
        note: row.note || undefined,
        createdAt: new Date().toISOString(),
      },
      openReview,
    );
  };

  return (
    <section className="card batch-card" aria-labelledby="batch-payout-heading">
      <div className="batch-header">
        <div className="batch-title-wrap">
          <FileSpreadsheet size={16} aria-hidden="true" style={{ color: "var(--accent-evergreen)" }} />
          <div>
            <h3 id="batch-payout-heading" className="batch-title">
              Batch / CSV Payout Queue
            </h3>
            <p className="batch-sub">
              Upload or paste a CSV (`name,wallet,amountUsdt,currency,note`) to queue multi-recipient payouts.
            </p>
          </div>
        </div>

        <div className="batch-header-actions">
          {parsedRows.length > 0 && (
            <span className="pill pill-mint">
              {validRows.length}/{parsedRows.length} ready
            </span>
          )}
          {!alwaysOpen && (
            <button
              type="button"
              className="btn btn-secondary batch-toggle-btn"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
            >
              <span>{expanded ? "Hide Queue" : "Open Batch CSV"}</span>
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="batch-body">
          <div className="batch-toolbar">
            <label className="btn btn-secondary batch-tool-btn" style={{ cursor: "pointer" }}>
              <Upload size={14} aria-hidden="true" />
              <span>Upload CSV</span>
              <input
                type="file"
                accept=".csv,.txt,text/csv"
                className="sr-only"
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              className="btn btn-secondary batch-tool-btn"
              onClick={() => setCsvText(SAMPLE_CSV)}
            >
              Load sample CSV (3 recipients)
            </button>
            {csvText && (
              <button
                type="button"
                className="btn btn-secondary batch-tool-btn"
                onClick={() => {
                  setCsvText("");
                  setLoadedRowIds({});
                }}
              >
                Clear
              </button>
            )}
          </div>

          <textarea
            aria-label="Batch CSV input"
            className="input mono batch-textarea"
            rows={3}
            placeholder={SAMPLE_CSV}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
          />

          {parsedRows.length > 0 && (
            <div className="batch-list">
              {parsedRows.map((row) => (
                <div key={row.rowId} className="batch-row">
                  <div className="batch-row-info">
                    <div className="batch-row-top">
                      <strong>{row.recipientName || "Unnamed"}</strong>
                      <span className="mono batch-row-amt">
                        {row.amountUsdt || "?"} USD₮ → {row.destinationCurrency}
                      </span>
                      {loadedRowIds[row.rowId] && (
                        <span className="pill pill-muted">Loaded</span>
                      )}
                    </div>
                    <div className="batch-row-meta mono">
                      {row.recipientWallet || "No wallet"}
                      {row.note ? ` · ${row.note}` : ""}
                    </div>
                    {row.error && <div className="batch-row-err">{row.error}</div>}
                  </div>

                  <div className="batch-row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary batch-tool-btn"
                      disabled={Boolean(row.error)}
                      onClick={() => loadRowIntoDesk(row, false)}
                    >
                      Load in Desk
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary batch-tool-btn"
                      disabled={Boolean(row.error)}
                      onClick={() => loadRowIntoDesk(row, true)}
                    >
                      <Play size={12} aria-hidden="true" />
                      <span>Review</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
