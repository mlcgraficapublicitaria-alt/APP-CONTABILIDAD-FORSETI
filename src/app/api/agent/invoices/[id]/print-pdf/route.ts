import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { isForsetiAgentAuthorized } from "@/lib/agent-auth";
import { prisma } from "@/lib/renta-fiscal/prisma";
import { buildPrintableInvoiceDocument, type InvoiceFormState, type InvoiceLineDraft, type InvoiceSummary } from "@/lib/invoice-printable-document";
import { InvoicePrintPreview } from "@/lib/invoice-print-preview";

export const runtime = "nodejs";
const n = (v: unknown) => Number(v ?? 0);
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isForsetiAgentAuthorized(request)) return NextResponse.json({ ok: false, error: "Operador FORSETI no autorizado." }, { status: 401 });
  const { id } = await context.params;
  const invoice = await prisma.invoice.findUnique({ where: { id }, include: { issuerProfile: true, client: true, lines: { orderBy: { sortOrder: "asc" } } } });
  if (!invoice) return NextResponse.json({ ok: false, error: "Factura inexistente." }, { status: 404 });
  if (invoice.status !== "ISSUED") return NextResponse.json({ ok: false, error: "Solo se imprimen facturas emitidas." }, { status: 409 });
  const form: InvoiceFormState = {
    documentName: invoice.documentName, invoiceDate: invoice.issueDate.toISOString().slice(0, 10), invoiceSeries: invoice.series || "A", invoiceNumber: invoice.numberLabel || String(invoice.number).padStart(6, "0"), articleCode: invoice.articleCode || "H",
    issuerName: invoice.issuerProfile.legalName, issuerTaxId: invoice.issuerProfile.taxId || "", issuerAddress: invoice.issuerProfile.addressLine1 || "", issuerPostalCode: invoice.issuerProfile.postalCode || "", issuerCity: invoice.issuerProfile.city || "", issuerEmail: invoice.issuerProfile.email || "", issuerPhone: invoice.issuerProfile.phone || "", issuerBankAccount: invoice.issuerProfile.bankAccount || "",
    clientName: invoice.client.legalName, clientDetails: invoice.client.notes || [invoice.client.addressLine1, invoice.client.postalCode, invoice.client.city, invoice.client.taxId ? `CIF: ${invoice.client.taxId}` : ""].filter(Boolean).join("\n"), clientNameFontSize: String(invoice.client.nameFontSize), clientDetailsFontSize: String(invoice.client.detailsFontSize), billedService: invoice.serviceDescription, serviceNotes: invoice.notes || "", baseAmount: String(invoice.subtotalAmount), totalDiscountRate: "0", vatRate: String(invoice.vatRate), irpfRate: String(invoice.irpfRate),
  };
  const lines: InvoiceLineDraft[] = invoice.lines.map((line) => ({ id: line.id, articleCode: line.articleCode || "H", description: line.description, unitPrice: String(line.unitPrice), discountRate: line.unitPrice.equals(0) ? "0" : String(n(line.discountAmount) / n(line.unitPrice) * 100), noCost: line.lineTotalAmount.equals(0) }));
  const summary: InvoiceSummary = { grossBaseAmount: n(invoice.subtotalAmount), totalDiscountRate: 0, totalDiscountAmount: 0, baseAmount: n(invoice.subtotalAmount), vatRate: n(invoice.vatRate), vatAmount: n(invoice.vatAmount), irpfRate: n(invoice.irpfRate), irpfAmount: n(invoice.irpfAmount), totalAmount: n(invoice.totalAmount) };
  const html = buildPrintableInvoiceDocument(form, summary, lines);
  const { default: chromium } = await import("@sparticuz/chromium");
  const puppeteer = await import("puppeteer-core");
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    await page.evaluate(() => document.fonts?.ready);
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    const sha256 = crypto.createHash("sha256").update(pdf).digest("hex");
    return new NextResponse(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="Factura-${invoice.series || "A"}-${invoice.numberLabel}.pdf"`, "x-forseti-invoice-sha256": sha256, "x-forseti-pdf-source": "historical-print-chromium" } });
  } finally { await browser.close(); }
}
