/** Shared contract for the invoice print surface used by the UI and agent route. */
export type InvoicePrintData = {
  invoiceId: string;
  series: string;
  numberLabel: string;
  documentName: string;
  clientName: string;
  issueDate: string;
  totalAmount: number;
};

/** Print CSS shared by browser preview and controlled Chromium print jobs. */
export const INVOICE_PRINT_CSS = `
@page { size: A4; margin: 0; }
html, body { margin: 0; min-height: 100%; background: #f7f7f5; }
.forseti-print-root { width: 760px; margin: 0 auto; background: #f7f7f5; }
@media print {
  html, body { width: 210mm; min-height: 297mm; background: #f7f7f5 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .forseti-print-root { width: 760px; margin: 0 auto; zoom: 0.98; break-inside: avoid; page-break-inside: avoid; }
}
`;

export function invoicePrintFilename(data: Pick<InvoicePrintData, "series" | "numberLabel">) {
  return `Factura-${data.series || "A"}-${data.numberLabel}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "-");
}
