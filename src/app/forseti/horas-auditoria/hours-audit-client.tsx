"use client";

import { useActionState, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { getDefaultMonthLabel, SUPPORTED_MONTHS } from "@/app/navigation";
import { applyHoursAction, type AuditActionState } from "./actions";

const initialState: AuditActionState = {};
const AUDIT_CLIENTS = ["SPANISH-CHEESE", "GRUPO DIM", "MLCDESIGN"] as const;
const AUDIT_INVOICE_CLIENT_STORAGE_KEY = "forseti.audit.invoiceClients";

type SavedInvoiceClient = {
  id: string;
  legalName: string;
  details: string;
};

function formatMinutes(minutes: number) {
  const sign = minutes > 0 ? "+" : minutes < 0 ? "-" : "";
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

function normalizeLookup(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]+/gi, "")
    .toUpperCase();
}

function readStoredInvoiceClientMap() {
  try {
    return JSON.parse(window.localStorage.getItem(AUDIT_INVOICE_CLIENT_STORAGE_KEY) || "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function buildInvoiceHref(result: NonNullable<AuditActionState["result"]>, invoiceClient?: SavedInvoiceClient) {
  const params = new URLSearchParams({
    origen: "auditoria",
    cliente: result.client,
    mes: result.month,
    servicio: `Servicios ${result.month} - ${result.client}`,
  });

  if (invoiceClient) params.set("clienteId", invoiceClient.id);

  if (result.billingInfo?.projectedBaseAmount !== null && result.billingInfo?.projectedBaseAmount !== undefined) {
    params.set("base", result.billingInfo.projectedBaseAmount.toFixed(2));
  }

  return `/facturacion?${params.toString()}`;
}

export function HoursAuditClient() {
  const [compareState, setCompareState] = useState<AuditActionState>(initialState);
  const [applyState, applyFormAction, applying] = useActionState(applyHoursAction, initialState);
  const [comparing, setComparing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [selectedAuditClient, setSelectedAuditClient] = useState<(typeof AUDIT_CLIENTS)[number]>("SPANISH-CHEESE");
  const [savedClients, setSavedClients] = useState<SavedInvoiceClient[]>([]);
  const [selectedInvoiceClientId, setSelectedInvoiceClientId] = useState("");
  const [clientStatus, setClientStatus] = useState("");
  const [selectedPdf, setSelectedPdf] = useState<{ name: string; size: number } | null>(null);
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const defaultMonth = getDefaultMonthLabel();
  const selectedInvoiceClient = useMemo(
    () => savedClients.find((client) => client.id === selectedInvoiceClientId),
    [savedClients, selectedInvoiceClientId],
  );
  const differences = compareState.result?.differences ?? [];
  const payload = compareState.result
    ? JSON.stringify({
        month: compareState.result.month,
        pdfDays: compareState.result.pdfDays,
        differences: compareState.result.differences,
      })
    : "";
  const pdfTotal = compareState.result?.pdfDays.reduce((sum, day) => sum + day.totalMinutes, 0) ?? 0;
  const sheetTotal = compareState.result?.sheetClientTotalMinutes ?? 0;
  const totalDiff = pdfTotal - sheetTotal;
  const invoiceHref = compareState.result ? buildInvoiceHref(compareState.result, selectedInvoiceClient) : "/facturacion";

  useEffect(() => {
    let cancelled = false;

    async function loadClients() {
      try {
        const response = await fetch("/api/facturacion/clientes", { cache: "no-store" });
        if (!response.ok) throw new Error("No se pudieron cargar las fichas.");
        const data = (await response.json()) as { clients?: SavedInvoiceClient[] };
        if (!cancelled) setSavedClients(data.clients ?? []);
      } catch {
        if (!cancelled) setClientStatus("No se pudieron cargar las fichas guardadas.");
      }
    }

    loadClients();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const matchingClient = savedClients.find((client) => normalizeLookup(client.legalName) === normalizeLookup(selectedAuditClient));
    const storedClientId = readStoredInvoiceClientMap()[selectedAuditClient];
    const storedClientExists = savedClients.some((client) => client.id === storedClientId);
    setSelectedInvoiceClientId(storedClientExists ? storedClientId : matchingClient?.id ?? "");
  }, [savedClients, selectedAuditClient]);

  useEffect(() => {
    if (!selectedInvoiceClientId) return;

    const currentMap = readStoredInvoiceClientMap();
    window.localStorage.setItem(
      AUDIT_INVOICE_CLIENT_STORAGE_KEY,
      JSON.stringify({ ...currentMap, [selectedAuditClient]: selectedInvoiceClientId }),
    );
  }, [selectedAuditClient, selectedInvoiceClientId]);

  function handlePdfSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.item(0) ?? null;
    setSelectedPdfFile(file);
    setSelectedPdf(file ? { name: file.name, size: file.size } : null);
  }

  async function handleCompare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedPdfFile) {
      setCompareState({ error: "Selecciona un PDF y comprueba el aviso verde antes de comparar. No se ha consultado Drive." });
      return;
    }

    setComparing(true);
    try {
      // Do not rebuild the upload from the file input at submit time. Some
      // browsers/runtime transitions can replace that element and empty its
      // FileList; the File retained on selection is the source of truth.
      const formData = new FormData();
      formData.set("month", new FormData(event.currentTarget).get("month")?.toString() ?? defaultMonth);
      formData.set("client", selectedAuditClient);
      formData.set("localPdfSelected", "1");
      formData.set("pdf", selectedPdfFile, selectedPdfFile.name);

      const response = await fetch("/api/forseti/horas-auditoria/compare", {
        method: "POST",
        body: formData,
        cache: "no-store",
      });
      const state = (await response.json()) as AuditActionState;
      setCompareState(state.error && !response.ok ? { error: state.error } : state);
    } catch {
      setCompareState({ error: "No se pudo enviar el PDF para su comparación. Inténtalo de nuevo." });
    } finally {
      setComparing(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <form
        encType="multipart/form-data"
        onSubmit={handleCompare}
        className="rounded-2xl border border-white/10 bg-white/5 p-5 shadow-sm backdrop-blur"
      >
        <h2 className="text-xl font-semibold text-white">Fuentes de auditoría</h2>
        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Mes</span>
            <select name="month" defaultValue={defaultMonth} className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-slate-950/70 px-4 text-sm text-white outline-none">
              {SUPPORTED_MONTHS.map((month) => (
                <option key={month} value={month}>
                  {month}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Cliente</span>
            <select
              name="client"
              value={selectedAuditClient}
              onChange={(event) => setSelectedAuditClient(event.target.value as (typeof AUDIT_CLIENTS)[number])}
              className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-slate-950/70 px-4 text-sm text-white outline-none"
            >
              {AUDIT_CLIENTS.map((client) => (
                <option key={client} value={client}>
                  {client}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Ficha de facturación</span>
            <select
              value={selectedInvoiceClientId}
              onChange={(event) => setSelectedInvoiceClientId(event.target.value)}
              className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-slate-950/70 px-4 text-sm text-white outline-none"
            >
              <option value="">Usar solo el nombre del cliente</option>
              {savedClients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.legalName}
                </option>
              ))}
            </select>
            <span className="mt-2 block text-xs leading-5 text-zinc-500">
              La ficha seleccionada se pasara automaticamente a la factura.
            </span>
          </label>
          {clientStatus ? <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">{clientStatus}</p> : null}

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">PDF de HORAS</span>
            <input
              name="pdf"
              type="file"
              accept="application/pdf"
              onChange={handlePdfSelection}
              className="mt-2 w-full rounded-xl border border-dashed border-emerald-300/30 bg-slate-950/50 px-4 py-5 text-sm text-zinc-300 file:mr-4 file:rounded-lg file:border-0 file:bg-[#5ab94e] file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-950"
            />
            <input type="hidden" name="localPdfSelected" value={selectedPdf ? "1" : "0"} />
            {selectedPdf ? (
              <span className="mt-2 block text-xs leading-5 text-emerald-200">
                PDF local listo: {selectedPdf.name} ({Math.ceil(selectedPdf.size / 1024)} KB). Se procesará este archivo; Drive no se consultará.
              </span>
            ) : null}
            <span className="mt-2 block text-xs leading-5 text-zinc-500">
              Si no subes PDF, FORSETI intentara localizarlo en Drive con las credenciales del servidor.
            </span>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Sheet destino</span>
            <input
              readOnly
              value="Hoja de horas del ejercicio seleccionado"
              className="mt-2 h-11 w-full rounded-lg border border-white/10 bg-slate-950/70 px-4 text-sm text-zinc-200 outline-none"
            />
          </label>

          <button
            type="submit"
            disabled={comparing}
            className="w-full rounded-lg bg-[#5ab94e] px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-[#6dcc62] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {comparing ? "Comparando..." : "Comparar horas"}
          </button>

          {compareState.error ? (
            <p className="rounded-xl border border-red-300/30 bg-red-300/10 px-4 py-3 text-sm text-red-100">
              {compareState.error}
            </p>
          ) : null}
          {compareState.result ? (
            <p className="rounded-xl border border-emerald-300/30 bg-emerald-300/10 px-4 py-3 text-sm text-emerald-100">
              {compareState.result.message}{compareState.source === "upload" ? " Fuente: PDF local adjunto." : " Fuente: Drive."}
            </p>
          ) : null}
        </div>
      </form>

      <section className="rounded-2xl border border-white/10 bg-white/5 p-5 shadow-sm backdrop-blur">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">Diferencias detectadas</h2>
            <p className="mt-1 text-sm text-zinc-400">
              Comparación por día, tramos y total diario.
            </p>
          </div>
          <span className="rounded-full border border-emerald-300/30 bg-emerald-300/10 px-3 py-1 text-xs font-semibold text-emerald-100">
            {differences.length} diferencias
          </span>
        </div>

        {compareState.result ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">Total PDF</p>
              <p className="mt-2 text-2xl font-semibold text-white">{formatMinutes(pdfTotal)}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">
                Total {compareState.result.client}
              </p>
              <p className="mt-2 text-2xl font-semibold text-white">{formatMinutes(sheetTotal)}</p>
            </div>
            <div className="rounded-xl border border-emerald-300/20 bg-emerald-300/10 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-200/80">Diferencia total</p>
              <p className="mt-2 text-2xl font-semibold text-emerald-100">{formatMinutes(totalDiff)}</p>
            </div>
          </div>
        ) : null}

        {compareState.result ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-slate-950/50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-zinc-500">Base actual en el mes</p>
              <p className="mt-2 text-2xl font-semibold text-white">
                {compareState.result.billingInfo?.currentBaseLabel ?? "—"}
              </p>
            </div>
            <div className="rounded-xl border border-[#5ab94e]/30 bg-[#5ab94e]/12 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#d7f0a7]">Base al facturar tras aplicar</p>
              <p className="mt-2 text-2xl font-semibold text-white">
                {compareState.result.billingInfo?.projectedBaseLabel ?? "—"}
              </p>
            </div>
          </div>
        ) : null}

        <div className="mt-5 overflow-hidden rounded-xl border border-white/10">
          <div className="grid grid-cols-[0.8fr_1.4fr_1.4fr_0.7fr] gap-3 border-b border-white/10 bg-slate-950/70 px-4 py-3 text-xs font-semibold text-zinc-400">
            <p>Dia</p>
            <p>PDF</p>
            <p>HORAS TRABAJO</p>
            <p>Diferencia</p>
          </div>
          <div className="divide-y divide-white/10 text-sm">
            {differences.length ? (
              differences.map((item) => (
                <div key={`${item.date}-${item.type}`} className="grid grid-cols-[0.8fr_1.4fr_1.4fr_0.7fr] gap-3 px-4 py-3 text-zinc-200">
                  <p className="font-medium text-white">{item.date}</p>
                  <p>{item.pdfLabel}</p>
                  <p>{item.sheetLabel}</p>
                  <p className="font-semibold text-emerald-300">{item.diffLabel}</p>
                </div>
              ))
            ) : (
              <p className="px-4 py-5 text-sm text-zinc-400">
                Sube un PDF y pulsa Comparar para ver diferencias reales.
              </p>
            )}
          </div>
        </div>

        {compareState.result?.pdfDebugRows?.length ? (
          <details className="mt-5 rounded-xl border border-white/10 bg-slate-950/40 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-zinc-200">
              Ver filas leidas del PDF
            </summary>
            <pre className="mt-4 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-xs leading-5 text-zinc-300">
              {compareState.result.pdfDebugRows.join("\n")}
            </pre>
          </details>
        ) : null}

        <form action={applyFormAction} className="mt-5 space-y-3 rounded-xl border border-white/10 bg-slate-950/40 p-4">
          <input type="hidden" name="payload" value={payload} />
          <label className="flex items-center gap-3 text-sm text-zinc-300">
            <input
              name="confirmed"
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="size-4 accent-[#5ab94e]"
            />
            Confirmo que quiero aplicar solo las diferencias detectadas al Sheet.
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={!confirmed || applying || differences.length === 0}
              className="rounded-lg border border-white/10 bg-slate-950/60 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {applying ? "Aplicando..." : "Aplicar cambios"}
            </button>
            <Link
              href={invoiceHref}
              className={`rounded-lg bg-[#5ab94e] px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-[#6dcc62] ${
                compareState.result?.billingInfo?.projectedBaseAmount ? "" : "pointer-events-none opacity-50"
              }`}
              aria-disabled={!compareState.result?.billingInfo?.projectedBaseAmount}
            >
              Hacer factura
            </Link>
          </div>
          {applyState.error ? (
            <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
              {applyState.error}
            </p>
          ) : null}
          {applyState.message ? (
            <p className="rounded-xl border border-emerald-300/30 bg-emerald-300/10 px-4 py-3 text-sm text-emerald-100">
              {applyState.message}
            </p>
          ) : null}
        </form>
      </section>
    </div>
  );
}
