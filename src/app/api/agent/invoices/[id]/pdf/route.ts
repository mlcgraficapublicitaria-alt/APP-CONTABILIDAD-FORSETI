import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { isForsetiAgentAuthorized } from "@/lib/agent-auth";
import { buildPrintableInvoiceDocument, type InvoiceFormState, type InvoiceLineDraft, type InvoiceSummary } from "@/lib/invoice-printable-document";
import { CANONICAL_INVOICE_PDF_RENDERER_KEY, invoicePdfSourceFingerprint, isCurrentInvoicePdfExport } from "@/lib/invoice-pdf-export";
import { prisma } from "@/lib/renta-fiscal/prisma";

export const runtime = "nodejs";
function asNumber(value: unknown) { return Number(value ?? 0); }

function invoiceMetadata(value: string | null | undefined) {
  if (!value?.trim().startsWith("{")) return {} as Record<string, unknown>;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {} as Record<string, unknown>;
  } catch {
    return {} as Record<string, unknown>;
  }
}

// Excepción deliberadamente cerrada para la validación E2E solicitada. No abre
// la exportación de borradores comerciales ni puede usarse para emitirlos.
function isApprovedPdfTestDraft(invoice: { status: string; series: string | null; numberLabel: string; documentName: string }) {
  return invoice.status === "DRAFT"
    && invoice.series === "TEST"
    && invoice.numberLabel === "000001"
    && invoice.documentName === "PRUEBA EXPORTACIÓN PDF — NO EMITIR";
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isForsetiAgentAuthorized(request)) return NextResponse.json({ ok: false, error: "Operador FORSETI no autorizado." }, { status: 401 });
  const { id } = await context.params;
  const invoice = await prisma.invoice.findUnique({ where: { id }, select: { id: true, series: true, numberLabel: true, status: true } });
  if (!invoice) return NextResponse.json({ ok: false, error: "Factura inexistente." }, { status: 404 });
  const existing = await prisma.invoicePdfExport.findUnique({ where: { invoiceId: id }, select: { sha256: true, pdfBytes: true } });
  if (!existing) return NextResponse.json({ ok: false, error: "La factura no tiene exportación PDF persistida." }, { status: 404 });
  const filename = `Factura-${invoice.series || "A"}-${invoice.numberLabel}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "-");
  return new NextResponse(Uint8Array.from(existing.pdfBytes), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename=\"${filename}\"`, "x-forseti-invoice-sha256": existing.sha256, "x-forseti-pdf-exact": "persisted", "cache-control": "no-store" } });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isForsetiAgentAuthorized(request)) return NextResponse.json({ ok: false, error: "Operador FORSETI no autorizado." }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { reexport?: boolean; confirmation?: string };
  const reexport = body.reexport === true;
  if (reexport && body.confirmation !== "REEXPORTAR") {
    return NextResponse.json({ ok: false, error: "La reexportación requiere confirmation: \"REEXPORTAR\"." }, { status: 400 });
  }
  const { id } = await context.params;
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: { issuerProfile: true, client: true, lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (!invoice) return NextResponse.json({ ok: false, error: "Factura inexistente." }, { status: 404 });
  if (invoice.status !== "ISSUED" && !isApprovedPdfTestDraft(invoice)) {
    return NextResponse.json({ ok: false, error: "Solo se exportan facturas emitidas; el único borrador autorizado es el fixture TEST/000001." }, { status: 409 });
  }
  const existing = await prisma.invoicePdfExport.findUnique({ where: { invoiceId: invoice.id } });
  const metadata = invoiceMetadata(invoice.renderedHtml);
  const lineNotes = Array.isArray(metadata.lineNotes) ? metadata.lineNotes : [];
  const issuerBankAccount = typeof metadata.issuerBankAccount === "string" && metadata.issuerBankAccount.trim()
    ? metadata.issuerBankAccount.trim()
    : invoice.issuerProfile.bankAccount || "";
  // La vista de facturas emitidas usa la ficha textual guardada del cliente
  // (client.notes). El PDF persistido debe consumir exactamente esa misma
  // fuente, no reconstruir otra dirección con campos administrativos.
  const clientDetails = invoice.client.notes?.trim()
    || [invoice.client.addressLine1, invoice.client.postalCode, invoice.client.city, invoice.client.taxId ? `CIF: ${invoice.client.taxId}` : ""].filter(Boolean).join("\n");
  const totalDiscountRate = typeof metadata.totalDiscountRate === "number" && Number.isFinite(metadata.totalDiscountRate)
    ? metadata.totalDiscountRate
    : 0;
  const totalDiscountAmount = typeof metadata.totalDiscountAmount === "number" && Number.isFinite(metadata.totalDiscountAmount)
    ? metadata.totalDiscountAmount
    : 0;
  const form: InvoiceFormState = {
    documentName: invoice.documentName, invoiceDate: invoice.issueDate.toISOString().slice(0, 10), invoiceSeries: invoice.series || "A", invoiceNumber: invoice.numberLabel || String(invoice.number).padStart(6, "0"), articleCode: invoice.articleCode || "H",
    issuerName: invoice.issuerProfile.legalName, issuerTaxId: invoice.issuerProfile.taxId || "", issuerAddress: invoice.issuerProfile.addressLine1 || "", issuerPostalCode: invoice.issuerProfile.postalCode || "", issuerCity: invoice.issuerProfile.city || "", issuerEmail: invoice.issuerProfile.email || "", issuerPhone: invoice.issuerProfile.phone || "", issuerBankAccount,
    clientName: invoice.client.legalName, clientDetails, clientNameFontSize: String(invoice.client.nameFontSize), clientDetailsFontSize: String(invoice.client.detailsFontSize), billedService: invoice.serviceDescription, serviceNotes: invoice.notes || "", baseAmount: String(invoice.subtotalAmount), totalDiscountRate: String(totalDiscountRate), vatRate: String(invoice.vatRate), irpfRate: String(invoice.irpfRate),
  };
  const lines: InvoiceLineDraft[] = invoice.lines.map((line, index) => ({ id: line.id, articleCode: line.articleCode || "H", description: line.description, unitPrice: String(line.unitPrice), discountRate: line.unitPrice.equals(0) ? "0" : String(asNumber(line.discountAmount) / asNumber(line.unitPrice) * 100), noCost: line.lineTotalAmount.equals(0), notes: typeof lineNotes[index] === "string" ? lineNotes[index] : "" }));
  const summary: InvoiceSummary = { grossBaseAmount: asNumber(invoice.subtotalAmount) + totalDiscountAmount, totalDiscountRate, totalDiscountAmount, baseAmount: asNumber(invoice.subtotalAmount), vatRate: asNumber(invoice.vatRate), vatAmount: asNumber(invoice.vatAmount), irpfRate: asNumber(invoice.irpfRate), irpfAmount: asNumber(invoice.irpfAmount), totalAmount: asNumber(invoice.totalAmount) };
  const html = buildPrintableInvoiceDocument(form, summary, lines);
  const sourceFingerprint = invoicePdfSourceFingerprint(html);
  if (!reexport && existing && isCurrentInvoicePdfExport(existing, sourceFingerprint)) {
    const filename = `Factura-${invoice.series || "A"}-${invoice.numberLabel || String(invoice.number).padStart(6, "0")}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "-");
    return new NextResponse(Uint8Array.from(existing.pdfBytes), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename=\"${filename}\"`, "x-forseti-invoice-sha256": existing.sha256, "x-forseti-pdf-idempotent": "reused", "cache-control": "no-store" } });
  }
  const { renderInvoicePdf } = await import("@/lib/invoice-pdf-server");
  const pdf = await renderInvoicePdf(html);
  const sha256 = crypto.createHash("sha256").update(pdf).digest("hex");
  try {
    if (existing) {
      await prisma.invoicePdfExport.update({ where: { invoiceId: invoice.id }, data: { sha256, rendererKey: CANONICAL_INVOICE_PDF_RENDERER_KEY, sourceFingerprint, pdfBytes: Uint8Array.from(pdf) } });
    } else {
      await prisma.invoicePdfExport.create({ data: { invoiceId: invoice.id, sha256, rendererKey: CANONICAL_INVOICE_PDF_RENDERER_KEY, sourceFingerprint, pdfBytes: Uint8Array.from(pdf) } });
    }
  } catch (error) {
    const concurrent = await prisma.invoicePdfExport.findUnique({ where: { invoiceId: invoice.id } });
    if (!concurrent) throw error;
    if (!isCurrentInvoicePdfExport(concurrent, sourceFingerprint)) {
      return NextResponse.json({ ok: false, error: "La exportación concurrente no coincide con la factura actual; vuelve a intentarlo." }, { status: 409 });
    }
    return new NextResponse(Uint8Array.from(concurrent.pdfBytes), { headers: { "content-type": "application/pdf", "x-forseti-invoice-sha256": concurrent.sha256, "x-forseti-pdf-idempotent": "reused", "cache-control": "no-store" } });
  }
  const filename = `Factura-${form.invoiceSeries}-${form.invoiceNumber}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "-");
  return new NextResponse(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename=\"${filename}\"`, "x-forseti-invoice-sha256": sha256, "x-forseti-pdf-idempotent": reexport ? "reexported" : "created", "cache-control": "no-store" } });
}

// Operación cerrada: retira únicamente la exportación persistida de A/000456.
// La copia privada previa y el registro de rollback los realiza el operador.
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isForsetiAgentAuthorized(request)) return NextResponse.json({ ok: false, error: "Operador FORSETI no autorizado." }, { status: 401 });
  const body = await request.json().catch(() => ({})) as { confirmation?: string };
  if (body.confirmation !== "RETIRAR_PDF") return NextResponse.json({ ok: false, error: 'La retirada requiere confirmation: "RETIRAR_PDF".' }, { status: 400 });
  const { id } = await context.params;
  const invoice = await prisma.invoice.findUnique({ where: { id }, select: { id: true, series: true, numberLabel: true, status: true } });
  if (!invoice) return NextResponse.json({ ok: false, error: "Factura inexistente." }, { status: 404 });
  if (invoice.series !== "A" || invoice.numberLabel !== "000456") return NextResponse.json({ ok: false, error: "Operación cerrada: solo permite retirar el PDF de A/000456." }, { status: 409 });
  const existing = await prisma.invoicePdfExport.findUnique({ where: { invoiceId: id }, select: { id: true, sha256: true, rendererKey: true } });
  if (!existing) return NextResponse.json({ ok: true, operation: "invoice-pdf-export-remove", invoiceId: id, removed: false, invoiceIntact: true, exportPresent: false });
  await prisma.invoicePdfExport.delete({ where: { invoiceId: id } });
  const remaining = await prisma.invoicePdfExport.findUnique({ where: { invoiceId: id }, select: { id: true } });
  const intact = await prisma.invoice.findUnique({ where: { id }, select: { id: true, status: true, series: true, numberLabel: true } });
  return NextResponse.json({ ok: !remaining && !!intact, operation: "invoice-pdf-export-remove", invoiceId: id, removed: !remaining, invoiceIntact: !!intact && intact.status === invoice.status && intact.series === invoice.series && intact.numberLabel === invoice.numberLabel, exportPresent: !!remaining, previous: existing });
}
