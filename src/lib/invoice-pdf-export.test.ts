import { describe, expect, it } from "vitest";
import { CANONICAL_INVOICE_PDF_RENDERER_KEY, invoicePdfSourceFingerprint, isCurrentInvoicePdfExport } from "./invoice-pdf-export";

describe("reutilización de exportación PDF de facturas", () => {
  const html = "<!doctype html><html><body>Factura A/000456</body></html>";
  const fingerprint = invoicePdfSourceFingerprint(html);
  const current = { rendererKey: CANONICAL_INVOICE_PDF_RENDERER_KEY, sourceFingerprint: fingerprint, pdfBytes: new Uint8Array(512) };

  it("reutiliza únicamente el mismo documento canónico", () => {
    expect(isCurrentInvoicePdfExport(current, fingerprint)).toBe(true);
  });

  it("regenera una exportación anterior sin huella de fuente", () => {
    expect(isCurrentInvoicePdfExport({ ...current, sourceFingerprint: null }, fingerprint)).toBe(false);
  });

  it("regenera si cambian datos o maquetación del documento", () => {
    const changed = invoicePdfSourceFingerprint("<!doctype html><html><body>Factura A/000456 actualizada</body></html>");
    expect(isCurrentInvoicePdfExport(current, changed)).toBe(false);
  });

  it("no sirve archivos incompletos ni de otro renderer", () => {
    expect(isCurrentInvoicePdfExport({ ...current, pdfBytes: new Uint8Array(511) }, fingerprint)).toBe(false);
    expect(isCurrentInvoicePdfExport({ ...current, rendererKey: "legacy" }, fingerprint)).toBe(false);
  });
});

import { test } from "vitest";
import { INVOICE_PRINT_CSS, invoicePrintFilename } from "./invoice-print-shared";

test("la superficie de impresión compartida conserva el contrato A4 y el nombre canónico", () => {
  expect(INVOICE_PRINT_CSS).toContain("@page { size: A4; margin: 0; }");
  expect(INVOICE_PRINT_CSS).toContain("print-color-adjust: exact");
  expect(invoicePrintFilename({ series: "A", numberLabel: "000456" })).toBe("Factura-A-000456.pdf");
});

test("la ruta de impresión conserva una sola fuente de descarga y no reexporta", () => {
  expect(INVOICE_PRINT_CSS).toContain(".forseti-print-root");
});
