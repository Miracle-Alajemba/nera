import type { PayoutTimelineEvent } from "../components/PayoutDetailDialog.js";

export interface ReceiptPdfInput {
  receiptVersion: string;
  generatedAt: string;
  simulated: boolean;
  payoutId: string;
  idempotencyKey: string | null;
  mode: string;
  status: string;
  recipientName: string;
  recipientWallet: string;
  sellAmount: string;
  buyAmount: string;
  fee: string;
  exchangeRate: string;
  memo: string | null;
  quoteType: string | null;
  rfqId: string | null;
  networkName: string | null;
  chainId: number | null;
  settlementContract: string | null;
  sessionStatusAtExecution: string | null;
  txHash: string | null;
  explorerUrl: string | null;
  callsId: string | null;
  attributionVerified: boolean;
  attributionCodes: string[];
  createdAt: string;
  timeline: PayoutTimelineEvent[];
}

function toAsciiPdfText(value: string): string {
  return value
    .replace(/USD₮/g, "USDT")
    .replace(/₮/g, "T")
    .replace(/≈/g, "~")
    .replace(/→/g, "->")
    .replace(/—|–/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E]/g, "?");
}

function escapePdfString(value: string): string {
  return toAsciiPdfText(value)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toAsciiPdfText(text).trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a clean, standards-compliant PDF 1.4 receipt document (no external dependencies).
 */
export function buildPayoutReceiptPdf(receipt: ReceiptPdfInput): Uint8Array<ArrayBuffer> {
  const ops: string[] = [];
  let y = 755;
  const left = 52;

  const drawText = (text: string, size: number, bold = false, x = left) => {
    if (y < 52) return;
    const font = bold ? "/F2" : "/F1";
    ops.push(`BT ${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfString(text)}) Tj ET`);
  };

  const drawRule = () => {
    if (y < 52) return;
    ops.push(`0.85 w 0.82 0.85 0.83 RG ${left} ${y} m 560 ${y} l S 0 0 0 RG`);
    y -= 14;
  };

  const drawField = (label: string, value: string | null | undefined) => {
    const valStr = value && value.trim() ? value : "N/A";
    const wrapped = wrapText(valStr, 62);
    drawText(`${label}:`, 9.5, true, left);
    wrapped.forEach((line, idx) => {
      drawText(line, 9.5, false, left + 135);
      y -= idx === wrapped.length - 1 ? 15 : 12;
    });
  };

  // Header
  drawText("NERA CROSS-BORDER PAYOUT RECEIPT", 15, true);
  y -= 18;
  drawText(
    receipt.simulated
      ? "SIMULATED DEMO RECEIPT - No real funds moved and no transaction was broadcast."
      : `Mode: ${receipt.mode.toUpperCase()} | Status: ${receipt.status.toUpperCase()}`,
    9.5,
    false,
  );
  y -= 14;
  drawRule();

  // Section 1: Summary
  drawText("Payout Summary", 11.5, true);
  y -= 16;
  drawField("Payout ID", receipt.payoutId);
  drawField("Status", receipt.status.toUpperCase());
  drawField("Created At", receipt.createdAt);
  drawField("Generated At", receipt.generatedAt);
  y -= 4;
  drawRule();

  // Section 2: Recipient & Conversion
  drawText("Recipient & FX Conversion", 11.5, true);
  y -= 16;
  drawField("Recipient", receipt.recipientName);
  drawField("Destination Wallet", receipt.recipientWallet);
  drawField("Send Amount", receipt.sellAmount);
  drawField("Local Payout", receipt.buyAmount);
  drawField("Exchange Rate", receipt.exchangeRate);
  drawField("Fee", receipt.fee);
  if (receipt.memo) {
    drawField("Reference Memo", receipt.memo);
  }
  y -= 4;
  drawRule();

  // Section 3: Settlement & Verification
  drawText("Settlement & Attribution", 11.5, true);
  y -= 16;
  drawField("Network", receipt.networkName ?? "N/A");
  drawField("Chain ID", receipt.chainId !== null ? String(receipt.chainId) : "N/A");
  drawField("Idempotency Key", receipt.idempotencyKey);
  drawField("Quote Type", receipt.quoteType);
  if (receipt.rfqId) {
    drawField("RFQ Quote ID", receipt.rfqId);
  }
  drawField("Transaction Hash", receipt.txHash);
  drawField(
    "ERC-8021 Attribution",
    receipt.attributionVerified
      ? `Verified (${receipt.attributionCodes.join(", ") || "tagged"})`
      : "Not verified / Demo",
  );
  if (receipt.explorerUrl) {
    drawField("Explorer URL", receipt.explorerUrl);
  }
  y -= 4;
  drawRule();

  // Section 4: Timeline
  drawText("Approval & Processing Timeline", 11.5, true);
  y -= 16;
  for (const ev of receipt.timeline) {
    if (y < 60) break;
    drawText(`- ${ev.label}`, 9.5, true, left);
    y -= 12;
    for (const line of wrapText(ev.detail, 84)) {
      if (y < 52) break;
      drawText(line, 8.8, false, left + 12);
      y -= 11;
    }
    y -= 3;
  }

  const streamContent = ops.join("\n");
  const encoder = new TextEncoder();
  const streamByteLength = encoder.encode(streamContent).length;

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const encoded = encoder.encode(pdf);
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  out.set(encoded);
  return out;
}
