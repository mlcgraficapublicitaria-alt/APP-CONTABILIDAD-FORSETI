import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { isForsetiAgentAuthorized } from "@/lib/agent-auth";
import { loadInvoicePrintData } from "@/lib/invoice-print-loader";

export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isForsetiAgentAuthorized(request)) return NextResponse.json({ ok: false, error: "Operador FORSETI no autorizado." }, { status: 401 });
  const { id } = await context.params;
  const data = await loadInvoicePrintData(id);
  if (!data) return NextResponse.json({ ok: false, error: "Factura emitida inexistente." }, { status: 404 });
  const { invoice } = data;
  const { default: chromium } = await import("@sparticuz/chromium");
  const puppeteer = await import("puppeteer-core");
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  try {
    const page = await browser.newPage();
    const authorization = request.headers.get("authorization");
    if (authorization) await page.setExtraHTTPHeaders({ authorization });
    const printUrl = new URL(`/agent/print/${encodeURIComponent(id)}`, request.url);
    const response = await page.goto(printUrl.toString(), { waitUntil: "domcontentloaded" });
    if (!response?.ok()) throw new Error(`La vista canónica de impresión respondió HTTP ${response?.status() ?? "desconocido"}.`);
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 30_000 });
    await page.evaluate(() => document.fonts?.ready);
    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    const sha256 = crypto.createHash("sha256").update(pdf).digest("hex");
    return new NextResponse(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="Factura-${invoice.series || "A"}-${invoice.numberLabel}.pdf"`, "x-forseti-invoice-sha256": sha256, "x-forseti-pdf-source": "historical-print-chromium" } });
  } finally { await browser.close(); }
}
