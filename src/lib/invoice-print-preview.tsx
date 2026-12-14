import Image from "next/image";
import type { InvoiceFormState, InvoiceSummary, InvoiceLineDraft } from "./invoice-printable-document";

function parseDecimal(value: string) {
  const normalized = value.replace(/\s/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function discountRateForLine(line: Pick<InvoiceLineDraft, "unitPrice" | "discountRate" | "noCost">) {
  if (line.noCost) return 0;
  return Math.min(100, Math.max(0, parseDecimal(line.discountRate)));
}

function lineDiscountAmount(line: Pick<InvoiceLineDraft, "unitPrice" | "discountRate" | "noCost">) {
  return parseDecimal(line.unitPrice) * discountRateForLine(line) / 100;
}

function lineTotalAmount(line: Pick<InvoiceLineDraft, "unitPrice" | "discountRate" | "noCost">) {
  return Math.max(0, parseDecimal(line.unitPrice) - lineDiscountAmount(line));
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatPercent(value: number, negative = false) {
  return `${negative ? "-" : ""}${new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value)}%`;
}

function formatDate(value: string) {
  if (!value) return "";

  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).format(date);
}

function sanitizeDocumentName(value: string) {
  return (value || "factura")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
}

function buildInvoiceDocumentName(form: InvoiceFormState) {
  const invoiceCode = buildInvoiceCode(form);
  const clientName = displayClientName(form.clientName.trim() || "CLIENTE");
  const invoiceDate = formatDate(form.invoiceDate) || form.invoiceDate || "Sin fecha";

  return `FACTURA N.º ${invoiceCode} - ${clientName} - ${invoiceDate}`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function multilineToHtml(value: string) {
  return escapeHtml(value).replaceAll("\n", "<br />");
}

function richTextHasContent(value: string) {
  return value.replace(/<[^>]*>/g, "").replaceAll("&nbsp;", " ").trim().length > 0;
}

function safeRichNoteHtml(value: string) {
  if (!value.includes("<")) return multilineToHtml(value);

  const allowedInlineTags = new Set(["b", "strong", "u"]);
  return value
    .split(/(<[^>]*>)/g)
    .map((part) => {
      if (!part.startsWith("<")) return escapeHtml(part);
      const tag = part.match(/^<\s*(\/?)\s*([a-z0-9]+)/i);
      if (!tag) return "";
      const closing = Boolean(tag[1]);
      const name = tag[2].toLowerCase();
      if (allowedInlineTags.has(name)) return `<${closing ? "/" : ""}${name}>`;
      if (name === "br" && !closing) return "<br />";
      if ((name === "div" || name === "p") && closing) return `</${name}>`;
      if (name === "div" || name === "p") {
        const alignment = part.match(/text-align\s*:\s*(left|right|center|justify)/i)?.[1]?.toLowerCase();
        return alignment ? `<${name} style="text-align: ${alignment}">` : `<${name}>`;
      }
      return "";
    })
    .join("");
}

function buildInvoiceCode(form: InvoiceFormState) {
  const series = form.invoiceSeries.trim();
  const number = form.invoiceNumber.trim();

  if (series && number) return `${series}/${number}`;
  if (series) return series;
  if (number) return number;
  return "Sin numeración";
}

function stepFormattedNumber(value: string, step: number) {
  const trimmedValue = value.trim();
  const match = trimmedValue.match(/^(\D*)(\d+)(\D*)$/);
  const prefix = match?.[1] ?? "";
  const digits = match?.[2] ?? trimmedValue.replace(/\D/g, "");
  const suffix = match?.[3] ?? "";
  const width = Math.max(digits.length, 1);
  const current = Number.parseInt(digits, 10);
  const next = Math.max(1, (Number.isFinite(current) ? current : 1) + step);

  return `${prefix}${String(next).padStart(width, "0")}${suffix}`;
}

function displayClientName(value: string) {
  const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]+/gi, "").toUpperCase();
  if (normalized === "SPANISHCHEESE") return "SPANISH CHEESE";
  if (normalized === "GRUPODIM") return "GRUPO DIM";
  return value;
}

function buildIssuerCircleLines(form: InvoiceFormState) {
  return [
    form.issuerName,
    form.issuerAddress,
    form.issuerTaxId ? `N.I.F./D.N.I.: ${form.issuerTaxId}` : "",
    form.issuerPostalCode ? `C.P.: ${form.issuerPostalCode}` : "",
    form.issuerCity,
  ].filter(Boolean);
}

function buildClientCircleLines(form: InvoiceFormState) {
  if (!form.clientDetails.trim()) {
    return [form.clientName || "CLIENTE", "Dirección pendiente", "CIF pendiente"];
  }

  return [form.clientName || "CLIENTE", ...form.clientDetails.split("\n").map((item) => item.trim()).filter(Boolean)];
}

function fontSize(value: string, minimum: number, maximum: number, fallback: number) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

function printableLines(form: InvoiceFormState, lines?: InvoiceLineDraft[]) {
  return lines?.length ? lines : [{
    id: "legacy",
    articleCode: form.articleCode || "H",
    description: form.billedService || "SERVICIO",
    unitPrice: form.baseAmount,
    discountRate: "0",
  }];
}

function circleLinesForPreview(lines: string[]) {
  return lines.map((line) => <p key={line}>{line}</p>);
}


export function InvoicePrintPreview({ className = "", form, summary, lines }: { className?: string; form: InvoiceFormState; summary: InvoiceSummary; lines: InvoiceLineDraft[] }) {
    const invoiceCode = buildInvoiceCode(form);
    const localIssuerCircleLines = buildIssuerCircleLines(form);
    const localClientCircleLines = buildClientCircleLines(form);
    const hasServiceNotes = richTextHasContent(form.serviceNotes);
    const localLines = printableLines(form, lines);

    return (
    <article className={`overflow-hidden rounded-[30px] border border-slate-200 bg-white shadow-[0_18px_55px_rgba(15,23,42,0.12)] ${className}`}> 
          <div className="px-8 pt-8 pb-0">
            <div className="flex items-start justify-between gap-8">
              <div className="flex items-center gap-3">
                <div className="rounded-2xl bg-white px-1 py-1">
                  <Image src="/logo-mlc-design.png" alt="MLC Design" width={240} height={90} className="h-auto w-52" />
                </div>
              </div>
              <div className="pt-2 text-right">
                <p className="text-[18px] font-medium text-sky-400">FECHA: {formatDate(form.invoiceDate) || "Sin fecha"}</p>
                <p className="mt-6 whitespace-nowrap text-right text-[28px] font-light leading-tight tracking-[0.02em] text-slate-400">
                  FACTURA N.º {invoiceCode}
                </p>
              </div>
            </div>

            <div className="mt-5 h-[2px] bg-[linear-gradient(90deg,#1f1f1f_0_38%,#78c8ee_38%_100%)]" />

            <div className={`${hasServiceNotes ? "mt-7" : "mt-10"} flex items-start justify-between gap-6`}>
              <div className="flex h-[210px] w-[210px] items-center justify-center rounded-full bg-sky-300 px-6 text-center text-white">
                <div className="space-y-0.5 text-[14px] leading-[1.12]">
                  <p className="text-[17px] font-bold">{form.issuerName || "EMISOR"}</p>
                  {circleLinesForPreview(localIssuerCircleLines.slice(1))}
                </div>
              </div>
              <div className="flex h-[210px] w-[210px] items-center justify-center rounded-full bg-[#1f1f1f] px-6 text-center text-white">
                <div className="space-y-0.5 text-[14px] leading-[1.12]">
                  <p className="font-bold" style={{ fontSize: `${fontSize(form.clientNameFontSize, 11, 20, 17)}px` }}>{form.clientName || "CLIENTE"}</p>
                  <div style={{ fontSize: `${fontSize(form.clientDetailsFontSize, 9, 18, 14)}px` }}>
                    {circleLinesForPreview(localClientCircleLines.slice(1))}
                  </div>
                </div>
              </div>
            </div>

            <div className={hasServiceNotes ? "mt-12" : "mt-20"}>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 text-[16px] font-normal text-slate-800">
                    <th className="pb-3 text-left font-normal">ARTÍCULO</th>
                    <th className="pb-3 text-left font-normal">DESCRIPCIÓN</th>
                    <th className="pb-3 text-right font-normal">PRECIO</th>
                    <th className="pb-3 text-right font-normal">DTO.</th>
                    <th className="pb-3 text-right font-normal">TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  {localLines.map((line) => {
                    const amount = parseDecimal(line.unitPrice);
                    const discount = lineDiscountAmount(line);
                    const total = lineTotalAmount(line);
                    const displayedAmount = line.noCost ? "S/N" : formatMoney(amount);
                    const displayedDiscount = line.noCost || discount === 0 ? "" : `${formatPercent(discountRateForLine(line))} (${formatMoney(discount)})`;
                    const displayedTotal = line.noCost ? "S/N" : formatMoney(total);
                    return (
                      <tr key={line.id} className="text-[16px] text-slate-800">
                        <td className="pt-5 text-left align-top">{line.articleCode || "H"}</td>
                        <td className="pt-5 whitespace-pre-line text-left align-top">
                          {line.description || "SERVICIO"}
                          {line.notes?.trim() ? <span className="mt-1.5 block text-left text-[12px] leading-4 text-slate-500">{line.notes}</span> : null}
                        </td>
                        <td className="pt-5 text-right align-top">{displayedAmount}</td>
                        <td className="pt-5 text-right align-top">{displayedDiscount}</td>
                        <td className="pt-5 text-right align-top">{displayedTotal}</td>
                      </tr>
                    );
                  })}
                  {hasServiceNotes ? (
                    <tr>
                      <td />
                      <td colSpan={4} className="pt-7 text-left text-[13px] leading-5 text-slate-500" dangerouslySetInnerHTML={{ __html: safeRichNoteHtml(form.serviceNotes) }} />
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className={hasServiceNotes ? "mt-20" : "mt-44"}>
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 text-[16px] font-normal text-slate-800">
                    <th className="pb-3 text-left font-normal">TOTAL</th>
                    <th className="pb-3 text-right font-normal">%IVA</th>
                    <th className="pb-3 text-right font-normal">CUOTA IVA</th>
                    {summary.irpfRate > 0 ? (
                      <>
                        <th className="pb-3 text-right font-normal">% IRPF</th>
                        <th className="pb-3 text-right font-normal">CUOTA IRPF</th>
                      </>
                    ) : null}
                    <th className="pb-3 text-right font-normal">TOTAL FACTURA</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.totalDiscountAmount > 0 ? (
                    <tr className="text-[16px] text-slate-800">
                      <td className="pt-4">DESCUENTO TOTAL ({formatPercent(summary.totalDiscountRate)})</td>
                      <td className="pt-4" colSpan={summary.irpfRate > 0 ? 4 : 2} />
                      <td className="pt-4 text-right">-{formatMoney(summary.totalDiscountAmount)}</td>
                    </tr>
                  ) : null}
                  <tr className="text-[16px] text-slate-800">
                    <td className="pt-4">{formatMoney(summary.baseAmount)}</td>
                    <td className="pt-4 text-right">{formatPercent(summary.vatRate)}</td>
                    <td className="pt-4 text-right">{formatMoney(summary.vatAmount)}</td>
                    {summary.irpfRate > 0 ? (
                      <>
                        <td className="pt-4 text-right">{formatPercent(summary.irpfRate, true)}</td>
                        <td className="pt-4 text-right">-{formatMoney(summary.irpfAmount)}</td>
                      </>
                    ) : null}
                    <td className="pt-4 text-right">{formatMoney(summary.totalAmount)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className={`${hasServiceNotes ? "mt-9" : "mt-14"} text-[16px] text-slate-800`}>{form.issuerBankAccount || "Cuenta bancaria pendiente"}</div>
          </div>

          <div className={`${hasServiceNotes ? "mt-9" : "mt-14"} flex items-end justify-between bg-[#1f1f1f] px-8 py-8 text-white`}>
            <div>
              <p className="text-[34px] font-bold leading-none">{form.issuerPhone || "Teléfono"}</p>
              <p className="mt-3 text-[16px] leading-[1.35]">{form.issuerEmail || "email@dominio.com"}</p>
              <p className="text-[16px] leading-[1.35]">www.mlcdesign.es</p>
            </div>
            <div className="text-[46px] font-semibold tracking-[0.04em]">
              MLC<span className="font-light text-sky-300">DESIGN</span>
            </div>
          </div>
        </article>
    );
}
