import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { isForsetiAgentAuthorized } from "@/lib/agent-auth";
import { renderInvoiceUrlPdf } from "@/lib/invoice-pdf-server";
import { loadInvoicePrintData } from "@/lib/invoice-print-loader";

export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isForsetiAgentAuthorized(request)) return NextResponse.json({ ok: false, error: "Operador FORSETI no autorizado." }, { status: 401 });
  const { id } = await context.params;
  const data = await loadInvoicePrintData(id);
  if (!data) return NextResponse.json({ ok: false, error: "Factura emitida inexistente." }, { status: 404 });
  const { invoice } = data;
  const authorization = request.headers.get("authorization") ?? "";
  // Hostinger entrega a Next una URL interna (https://0.0.0.0:3000). Chromium
  // debe navegar por el origen público HTTPS, no por el listener privado.
  const printUrl = new URL(`/agent/print/${encodeURIComponent(id)}`, "https://forseti.mlcdesign.es");
  const pdf = await renderInvoiceUrlPdf(printUrl.toString(), authorization);
  const sha256 = crypto.createHash("sha256").update(pdf).digest("hex");
  return new NextResponse(Buffer.from(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="Factura-${invoice.series || "A"}-${invoice.numberLabel}.pdf"`, "x-forseti-invoice-sha256": sha256, "x-forseti-pdf-source": "historical-print-chromium" } });
}
