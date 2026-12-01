import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { hasMysqlDatabaseUrl } from "@/lib/database-url";
import { badRequest, ok, readJson, requireUser } from "@/lib/renta-fiscal/api";
import { prisma } from "@/lib/renta-fiscal/prisma";

type RegisterInvoiceBody = {
  id?: string;
  documentName?: string;
  series?: string;
  number?: string | number;
  issueDate?: string;
  clientName?: string;
  clientDetails?: string;
  articleCode?: string;
  serviceDescription?: string;
  issuerBankAccount?: string;
  notes?: string;
  subtotalAmount?: number;
  totalDiscountRate?: number;
  totalDiscountAmount?: number;
  vatRate?: number;
  vatAmount?: number;
  irpfRate?: number;
  irpfAmount?: number;
  totalAmount?: number;
  renderedHtml?: string;
  lines?: InvoiceLineInput[];
};

type InvoiceLineInput = {
  articleCode?: string;
  description?: string;
  quantity?: number;
  unitPrice?: number;
  discountAmount?: number;
  lineTotalAmount?: number;
  notes?: string;
};

type LocalInvoice = {
  id: string;
  documentName: string;
  series: string;
  numberLabel?: string;
  number: number;
  issueDate: string;
  clientName: string;
  clientDetails?: string;
  articleCode?: string;
  serviceDescription?: string;
  issuerBankAccount?: string;
  notes?: string;
  subtotalAmount?: number;
  totalDiscountRate?: number;
  totalDiscountAmount?: number;
  vatRate?: number;
  vatAmount?: number;
  irpfRate?: number;
  irpfAmount?: number;
  totalAmount?: number;
  renderedHtml?: string;
  status?: "DRAFT" | "ISSUED";
  lines?: Array<InvoiceLineInput & { id: string; sortOrder: number }>;
  createdAt: string;
};

const localInvoicesPath = path.join(process.cwd(), ".forseti", "invoices.json");

function parseInvoiceNumber(value: string | number | undefined) {
  const normalized = String(value ?? "").replace(/\D/g, "");
  const number = Number.parseInt(normalized, 10);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizeInvoiceNumberLabel(value: string | number | undefined) {
  return String(value ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

function formatInvoiceNumber(value: number) {
  return String(value).padStart(6, "0");
}

function invoiceNumberLabel(invoice: { number: number; numberLabel?: string | null }) {
  return invoice.numberLabel?.trim() || formatInvoiceNumber(invoice.number);
}

function decimalNumber(value: number | undefined) {
  return Number.isFinite(value) ? Number(value) : 0;
}

function normalizeInvoiceLines(body: Partial<RegisterInvoiceBody>) {
  const source = body.lines?.length ? body.lines : [{
    articleCode: body.articleCode,
    description: body.serviceDescription,
    quantity: 1,
    unitPrice: body.subtotalAmount,
    discountAmount: 0,
    lineTotalAmount: body.subtotalAmount,
  }];

  return source.map((line, sortOrder) => {
    const quantity = decimalNumber(line.quantity) || 1;
    const unitPrice = decimalNumber(line.unitPrice);
    const discountAmount = decimalNumber(line.discountAmount);
    return {
      sortOrder,
      articleCode: line.articleCode?.trim() || "H",
      description: line.description?.trim() || "Servicio",
      quantity,
      unitPrice,
      discountAmount,
      lineTotalAmount: Number.isFinite(line.lineTotalAmount) ? Number(line.lineTotalAmount) : quantity * unitPrice - discountAmount,
      notes: line.notes?.trim() || "",
    };
  });
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Error desconocido.";
}

function isMissingNumberLabelColumn(error: unknown) {
  return errorMessage(error).includes("Invoice.numberLabel") || errorMessage(error).includes("column `numberLabel` does not exist");
}

function invoiceBankAccountFromMetadata(value?: string | null) {
  if (!value?.trim().startsWith("{")) return "";
  try {
    const metadata = JSON.parse(value) as { issuerBankAccount?: unknown };
    return typeof metadata.issuerBankAccount === "string" ? metadata.issuerBankAccount : "";
  } catch {
    return "";
  }
}

function invoiceLinesForDatabase(body: Partial<RegisterInvoiceBody>) {
  return normalizeInvoiceLines(body).map((line) => ({
    sortOrder: line.sortOrder,
    articleCode: line.articleCode,
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountAmount: line.discountAmount,
    lineTotalAmount: line.lineTotalAmount,
  }));
}

function invoiceLineNotesFromMetadata(value?: string | null) {
  if (!value?.trim().startsWith("{")) return [];
  try {
    const metadata = JSON.parse(value) as { lineNotes?: unknown };
    return Array.isArray(metadata.lineNotes)
      ? metadata.lineNotes.map((note) => typeof note === "string" ? note : "")
      : [];
  } catch {
    return [];
  }
}

function invoiceDiscountFromMetadata(value?: string | null) {
  if (!value?.trim().startsWith("{")) return { totalDiscountRate: 0, totalDiscountAmount: 0 };
  try {
    const metadata = JSON.parse(value) as { totalDiscountRate?: unknown; totalDiscountAmount?: unknown };
    return {
      totalDiscountRate: typeof metadata.totalDiscountRate === "number" && Number.isFinite(metadata.totalDiscountRate) ? metadata.totalDiscountRate : 0,
      totalDiscountAmount: typeof metadata.totalDiscountAmount === "number" && Number.isFinite(metadata.totalDiscountAmount) ? metadata.totalDiscountAmount : 0,
    };
  } catch {
    return { totalDiscountRate: 0, totalDiscountAmount: 0 };
  }
}

function buildInvoiceMetadata(body: RegisterInvoiceBody) {
  return JSON.stringify({
    issuerBankAccount: body.issuerBankAccount?.trim() || "",
    renderedHtml: body.renderedHtml?.trim() || "",
    lineNotes: body.lines?.map((line) => line.notes?.trim() || "") || [],
    totalDiscountRate: decimalNumber(body.totalDiscountRate),
    totalDiscountAmount: decimalNumber(body.totalDiscountAmount),
  });
}

async function readLocalInvoices() {
  try {
    const content = await readFile(localInvoicesPath, "utf8");
    const invoices = JSON.parse(content) as LocalInvoice[];
    return Array.isArray(invoices) ? invoices : [];
  } catch {
    return [];
  }
}

async function writeLocalInvoices(invoices: LocalInvoice[]) {
  await mkdir(path.dirname(localInvoicesPath), { recursive: true });
  await writeFile(localInvoicesPath, JSON.stringify(invoices, null, 2), "utf8");
}

async function getDefaultIssuerProfile() {
  return prisma.invoiceIssuerProfile.upsert({
    where: { code: "MLC-DEFAULT" },
    update: { isDefault: true },
    create: {
      code: "MLC-DEFAULT",
      legalName: "MARIANO LUJAN CANOVAS",
      taxId: "47078608-T",
      addressLine1: "C/ Dionisio Guardiola, 55",
      postalCode: "02003",
      city: "ALBACETE",
      email: "creativo@mlcdesign.es",
      phone: "639 350 843",
      website: "www.mlcdesign.es",
      bankAccount: "GLOBAL CAJA: ES15 3190 0091 1504 0253 9910",
      invoicePrefix: "A",
      isDefault: true,
    },
  });
}

async function getDefaultTemplate() {
  return prisma.invoiceTemplate.upsert({
    where: { code: "MLC-CLASSIC" },
    update: {
      name: "MLC Clásica",
      description: "Plantilla basada en la factura de ejemplo de Grupo Dim.",
      layoutKey: "mlc-classic",
      isDefault: true,
    },
    create: {
      code: "MLC-CLASSIC",
      name: "MLC Clásica",
      description: "Plantilla basada en la factura de ejemplo de Grupo Dim.",
      layoutKey: "mlc-classic",
      isDefault: true,
    },
  });
}

async function resolveInvoiceClient(clientName: string, clientDetails?: string) {
  const existingClient = await prisma.invoiceClient.findFirst({ where: { legalName: clientName } });
  return existingClient
    ? prisma.invoiceClient.update({
        where: { id: existingClient.id },
        data: { notes: clientDetails?.trim() || undefined },
      })
    : prisma.invoiceClient.create({
        data: {
          legalName: clientName,
          notes: clientDetails?.trim() || null,
        },
      });
}

function buildInvoiceData(body: Partial<RegisterInvoiceBody>, documentName: string, series: string, number: number, numberLabel: string, issueDate: Date, serviceDescription: string) {
  return {
    documentName,
    series,
    numberLabel,
    number,
    issueDate,
    articleCode: body.articleCode?.trim() || null,
    serviceDescription,
    notes: body.notes?.trim() || null,
    subtotalAmount: decimalNumber(body.subtotalAmount),
    vatRate: decimalNumber(body.vatRate),
    vatAmount: decimalNumber(body.vatAmount),
    irpfRate: decimalNumber(body.irpfRate),
    irpfAmount: decimalNumber(body.irpfAmount),
    totalAmount: decimalNumber(body.totalAmount),
    renderedHtml: buildInvoiceMetadata(body),
  };
}

export async function GET(request: Request) {
  const auth = await requireUser();
  if (!auth.user) return auth.response;
  const requestedStatus = new URL(request.url).searchParams.get("status");
  const status = requestedStatus === "DRAFT" || requestedStatus === "ISSUED" ? requestedStatus : "ISSUED";

  if (!hasMysqlDatabaseUrl()) {
    const invoices = await readLocalInvoices();
    return ok({
      invoices: invoices.filter((invoice) => (invoice.status ?? "ISSUED") === status)
        .sort((a, b) => b.issueDate.localeCompare(a.issueDate))
        .map((invoice) => ({
          ...invoice,
          numberLabel: invoiceNumberLabel(invoice),
          issuer: { bankAccount: invoice.issuerBankAccount ?? "" },
        })),
    });
  }

  try {
    const invoices = await prisma.invoice.findMany({
      where: { status },
      include: { issuerProfile: true, client: true, lines: { orderBy: { sortOrder: "asc" } } },
      orderBy: [{ issueDate: "desc" }, { number: "desc" }],
      take: 100,
    });

    return ok({
      invoices: invoices.map((invoice) => {
        const lineNotes = invoiceLineNotesFromMetadata(invoice.renderedHtml);
        const invoiceDiscount = invoiceDiscountFromMetadata(invoice.renderedHtml);
        return ({
        id: invoice.id,
        status: invoice.status,
        documentName: invoice.documentName,
        series: invoice.series ?? "A",
        numberLabel: invoiceNumberLabel(invoice),
        number: invoice.number,
        issueDate: invoice.issueDate.toISOString().slice(0, 10),
        clientName: invoice.client.legalName,
        clientDetails: invoice.client.notes ?? "",
        articleCode: invoice.articleCode ?? "H",
        serviceDescription: invoice.serviceDescription,
        notes: invoice.notes ?? "",
        subtotalAmount: Number(invoice.subtotalAmount),
        ...invoiceDiscount,
        vatRate: Number(invoice.vatRate),
        vatAmount: Number(invoice.vatAmount),
        irpfRate: Number(invoice.irpfRate),
        irpfAmount: Number(invoice.irpfAmount),
        totalAmount: Number(invoice.totalAmount),
        lines: invoice.lines.map((line, index) => ({
          id: line.id,
          articleCode: line.articleCode ?? "H",
          description: line.description,
          unitPrice: Number(line.unitPrice),
          lineTotalAmount: Number(line.lineTotalAmount),
          notes: lineNotes[index] || "",
        })),
        issuer: {
          legalName: invoice.issuerProfile.legalName,
          taxId: invoice.issuerProfile.taxId ?? "",
          addressLine1: invoice.issuerProfile.addressLine1 ?? "",
          postalCode: invoice.issuerProfile.postalCode ?? "",
          city: invoice.issuerProfile.city ?? "",
          email: invoice.issuerProfile.email ?? "",
          phone: invoice.issuerProfile.phone ?? "",
          bankAccount: invoiceBankAccountFromMetadata(invoice.renderedHtml) || invoice.issuerProfile.bankAccount || "",
        },
      });
      }),
    });
  } catch (error) {
    if (isMissingNumberLabelColumn(error)) {
      try {
        const invoices = await prisma.invoice.findMany({
          where: { status },
          select: {
            id: true,
            status: true,
            documentName: true,
            series: true,
            number: true,
            issueDate: true,
            articleCode: true,
            serviceDescription: true,
            notes: true,
            subtotalAmount: true,
            vatRate: true,
            vatAmount: true,
            irpfRate: true,
            irpfAmount: true,
            totalAmount: true,
            renderedHtml: true,
            issuerProfile: true,
            client: true,
            lines: { orderBy: { sortOrder: "asc" } },
          },
          orderBy: [{ issueDate: "desc" }, { number: "desc" }],
          take: 100,
        });

        return ok({
          invoices: invoices.map((invoice) => {
            const lineNotes = invoiceLineNotesFromMetadata(invoice.renderedHtml);
            const invoiceDiscount = invoiceDiscountFromMetadata(invoice.renderedHtml);
            return ({
              id: invoice.id,
              status: invoice.status,
              documentName: invoice.documentName,
              series: invoice.series ?? "A",
              numberLabel: invoiceNumberLabel(invoice),
              number: invoice.number,
              issueDate: invoice.issueDate.toISOString().slice(0, 10),
              clientName: invoice.client.legalName,
              clientDetails: invoice.client.notes ?? "",
              articleCode: invoice.articleCode ?? "H",
              serviceDescription: invoice.serviceDescription,
              notes: invoice.notes ?? "",
              subtotalAmount: Number(invoice.subtotalAmount),
              ...invoiceDiscount,
              vatRate: Number(invoice.vatRate),
              vatAmount: Number(invoice.vatAmount),
              irpfRate: Number(invoice.irpfRate),
              irpfAmount: Number(invoice.irpfAmount),
              totalAmount: Number(invoice.totalAmount),
              lines: invoice.lines.map((line, index) => ({
                id: line.id,
                articleCode: line.articleCode ?? "H",
                description: line.description,
                unitPrice: Number(line.unitPrice),
                lineTotalAmount: Number(line.lineTotalAmount),
                notes: lineNotes[index] || "",
              })),
              issuer: {
                legalName: invoice.issuerProfile.legalName,
                taxId: invoice.issuerProfile.taxId ?? "",
                addressLine1: invoice.issuerProfile.addressLine1 ?? "",
                postalCode: invoice.issuerProfile.postalCode ?? "",
                city: invoice.issuerProfile.city ?? "",
                email: invoice.issuerProfile.email ?? "",
                phone: invoice.issuerProfile.phone ?? "",
                bankAccount: invoiceBankAccountFromMetadata(invoice.renderedHtml) || invoice.issuerProfile.bankAccount || "",
              },
            });
          }),
        });
      } catch (legacyError) {
        return badRequest(`No se pudieron cargar las facturas emitidas: ${errorMessage(legacyError)}`);
      }
    }
    return badRequest(`No se pudieron cargar las facturas emitidas: ${errorMessage(error)}`);
  }
}

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJson<RegisterInvoiceBody>(request);
  if (body.id?.trim()) return updateInvoice(body);

  return createInvoice(body, auth.user.id);
}

async function createInvoice(body: Partial<RegisterInvoiceBody>, userId: string) {
  const series = body.series?.trim() || "A";
  const numberLabel = normalizeInvoiceNumberLabel(body.number);
  const number = parseInvoiceNumber(body.number);
  const clientName = body.clientName?.trim();
  const documentName = body.documentName?.trim();
  const serviceDescription = body.serviceDescription?.trim() || "Servicio";
  const issueDate = body.issueDate ? new Date(body.issueDate) : new Date();

  if (!number) return badRequest("El número de factura es obligatorio.");
  if (!numberLabel) return badRequest("El número de factura es obligatorio.");
  if (!clientName) return badRequest("El cliente de la factura es obligatorio.");
  if (!documentName) return badRequest("El nombre del documento es obligatorio.");
  if (Number.isNaN(issueDate.getTime())) return badRequest("La fecha de factura no es válida.");

  if (!hasMysqlDatabaseUrl()) {
    try {
      const invoices = await readLocalInvoices();
      const existing = invoices.find((invoice) => invoice.series === series && invoiceNumberLabel(invoice) === numberLabel);
      if (existing) return ok({ invoice: existing, existed: true });

      const invoice: LocalInvoice = {
        id: randomUUID(),
        documentName,
        series,
        numberLabel,
        number,
        issueDate: issueDate.toISOString(),
        clientName,
        clientDetails: body.clientDetails?.trim() || "",
        articleCode: body.articleCode?.trim() || "H",
        serviceDescription,
        issuerBankAccount: body.issuerBankAccount?.trim() || "",
        notes: body.notes?.trim() || "",
        subtotalAmount: decimalNumber(body.subtotalAmount),
        vatRate: decimalNumber(body.vatRate),
        vatAmount: decimalNumber(body.vatAmount),
        irpfRate: decimalNumber(body.irpfRate),
        irpfAmount: decimalNumber(body.irpfAmount),
        totalAmount: decimalNumber(body.totalAmount),
        renderedHtml: body.renderedHtml?.trim() || "",
        status: "DRAFT",
        lines: normalizeInvoiceLines(body).map((line) => ({ ...line, id: randomUUID() })),
        createdAt: new Date().toISOString(),
      };
      invoices.push(invoice);
      await writeLocalInvoices(invoices);
      return ok({ invoice, existed: false }, { status: 201 });
    } catch (error) {
      return badRequest(`No se pudo guardar la factura localmente: ${errorMessage(error)}`);
    }
  }

  try {
    const existing = await prisma.invoice.findFirst({
      where: { series, numberLabel },
    });
    if (existing) return ok({ invoice: existing, existed: true });

    const issuerProfile = await getDefaultIssuerProfile();
    const template = await getDefaultTemplate();
    const client = await resolveInvoiceClient(clientName, body.clientDetails);

    const invoice = await prisma.invoice.create({
      data: {
        issuerProfileId: issuerProfile.id,
        clientId: client.id,
        templateId: template.id,
        createdById: userId === "forseti-session-fallback" ? null : userId,
        status: "DRAFT",
        ...buildInvoiceData(body, documentName, series, number, numberLabel, issueDate, serviceDescription),
        lines: { create: invoiceLinesForDatabase(body) },
      },
    });

    return ok({ invoice, existed: false }, { status: 201 });
  } catch (error) {
    return badRequest(`No se pudo guardar la factura en MySQL: ${errorMessage(error)}`);
  }
}

export async function PUT(request: Request) {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const body = await readJson<RegisterInvoiceBody>(request);
  return updateInvoice(body);
}

export async function PATCH(request: Request) {
  const auth = await requireUser();
  if (!auth.user) return auth.response;
  const body = await readJson<{ id?: string; action?: string }>(request);
  const invoiceId = body.id?.trim();
  if (!invoiceId || body.action !== "ISSUE") return badRequest("Acción de emisión inválida.");

  if (!hasMysqlDatabaseUrl()) {
    const invoices = await readLocalInvoices();
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) return badRequest("No se encontró el borrador.");
    if ((invoice.status ?? "ISSUED") !== "DRAFT") return badRequest("Solo se pueden emitir borradores.");
    invoice.status = "ISSUED";
    await writeLocalInvoices(invoices);
    return ok({ invoice, emitted: true });
  }

  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) return badRequest("No se encontró el borrador.");
  if (invoice.status !== "DRAFT") return badRequest("Solo se pueden emitir borradores.");
  const emitted = await prisma.invoice.update({ where: { id: invoiceId }, data: { status: "ISSUED" } });
  return ok({ invoice: emitted, emitted: true });
}

export async function DELETE(request: Request) {
  const auth = await requireUser();
  if (!auth.user) return auth.response;

  const invoiceId = new URL(request.url).searchParams.get("id")?.trim();
  if (!invoiceId) return badRequest("La factura que quieres eliminar no está identificada.");

  if (!hasMysqlDatabaseUrl()) {
    try {
      const invoices = await readLocalInvoices();
      const filteredInvoices = invoices.filter((invoice) => invoice.id !== invoiceId);
      if (filteredInvoices.length === invoices.length) return badRequest("No se encontró la factura emitida.");
      await writeLocalInvoices(filteredInvoices);
      return ok({ deleted: true });
    } catch (error) {
      return badRequest(`No se pudo eliminar la factura local: ${errorMessage(error)}`);
    }
  }

  try {
    await prisma.invoice.delete({ where: { id: invoiceId } });
    return ok({ deleted: true });
  } catch (error) {
    return badRequest(`No se pudo eliminar la factura de MySQL: ${errorMessage(error)}`);
  }
}

async function updateInvoice(body: Partial<RegisterInvoiceBody>) {
  const invoiceId = body.id?.trim();
  const series = body.series?.trim() || "A";
  const numberLabel = normalizeInvoiceNumberLabel(body.number);
  const number = parseInvoiceNumber(body.number);
  const clientName = body.clientName?.trim();
  const documentName = body.documentName?.trim();
  const serviceDescription = body.serviceDescription?.trim() || "Servicio";
  const issueDate = body.issueDate ? new Date(body.issueDate) : new Date();

  if (!invoiceId) return badRequest("La factura que quieres editar no está identificada.");
  if (!number) return badRequest("El número de factura es obligatorio.");
  if (!numberLabel) return badRequest("El número de factura es obligatorio.");
  if (!clientName) return badRequest("El cliente de la factura es obligatorio.");
  if (!documentName) return badRequest("El nombre del documento es obligatorio.");
  if (Number.isNaN(issueDate.getTime())) return badRequest("La fecha de factura no es válida.");

  if (!hasMysqlDatabaseUrl()) {
    try {
      const invoices = await readLocalInvoices();
      const invoiceIndex = invoices.findIndex((invoice) => invoice.id === invoiceId);
      if (invoiceIndex < 0) return badRequest("No se encontró la factura emitida para editar.");

      const duplicate = invoices.find((invoice) => invoice.id !== invoiceId && invoice.series === series && invoiceNumberLabel(invoice) === numberLabel);
      if (duplicate) return badRequest(`Ya existe la factura ${series}/${numberLabel}.`);

      const invoice: LocalInvoice = {
        ...invoices[invoiceIndex],
        documentName,
        series,
        numberLabel,
        number,
        issueDate: issueDate.toISOString(),
        clientName,
        clientDetails: body.clientDetails?.trim() || "",
        articleCode: body.articleCode?.trim() || "H",
        serviceDescription,
        issuerBankAccount: body.issuerBankAccount?.trim() || "",
        notes: body.notes?.trim() || "",
        subtotalAmount: decimalNumber(body.subtotalAmount),
        vatRate: decimalNumber(body.vatRate),
        vatAmount: decimalNumber(body.vatAmount),
        irpfRate: decimalNumber(body.irpfRate),
        irpfAmount: decimalNumber(body.irpfAmount),
        totalAmount: decimalNumber(body.totalAmount),
        renderedHtml: body.renderedHtml?.trim() || "",
        lines: normalizeInvoiceLines(body).map((line) => ({ ...line, id: randomUUID() })),
      };

      invoices[invoiceIndex] = invoice;
      await writeLocalInvoices(invoices);
      return ok({ invoice, updated: true });
    } catch (error) {
      return badRequest(`No se pudo actualizar la factura localmente: ${errorMessage(error)}`);
    }
  }

  try {
    const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    if (!invoice) return badRequest("No se encontró la factura emitida para editar.");

    const duplicate = await prisma.invoice.findFirst({
      where: {
        series,
        numberLabel,
        NOT: { id: invoiceId },
      },
    });
    if (duplicate) return badRequest(`Ya existe la factura ${series}/${numberLabel}.`);

    const client = await resolveInvoiceClient(clientName, body.clientDetails);
    const updatedInvoice = await prisma.invoice.update({
      where: { id: invoiceId },
      data: {
        clientId: client.id,
        status: invoice.status,
        ...buildInvoiceData(body, documentName, series, number, numberLabel, issueDate, serviceDescription),
        lines: {
          deleteMany: {},
          create: invoiceLinesForDatabase(body),
        },
      },
    });

    return ok({ invoice: updatedInvoice, updated: true });
  } catch (error) {
    return badRequest(`No se pudo actualizar la factura en MySQL: ${errorMessage(error)}`);
  }
}
