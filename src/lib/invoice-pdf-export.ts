import { createHash } from "node:crypto";

/**
 * Increment only when the canonical HTML renderer changes in a way that is not
 * captured by the invoice data itself. The source fingerprint additionally
 * invalidates a stored PDF whenever the printable document changes.
 */
export const CANONICAL_INVOICE_PDF_RENDERER_KEY = "invoice-manual-print-chromium-v2";

export function invoicePdfSourceFingerprint(printableHtml: string): string {
  return createHash("sha256").update(printableHtml, "utf8").digest("hex");
}

export function isCurrentInvoicePdfExport(
  exportRecord: { rendererKey: string; sourceFingerprint: string | null; pdfBytes: Uint8Array },
  sourceFingerprint: string,
): boolean {
  return exportRecord.rendererKey === CANONICAL_INVOICE_PDF_RENDERER_KEY
    && exportRecord.sourceFingerprint === sourceFingerprint
    && exportRecord.pdfBytes.length >= 512;
}
