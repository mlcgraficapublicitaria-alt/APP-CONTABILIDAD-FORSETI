import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const envFile = process.env.FORSETI_OPERATOR_ENV_FILE || "/data/.openclaw/secrets/forseti/operator.env";
if (!process.env.FORSETI_API_BASE_URL || !process.env.FORSETI_AGENT_TOKEN) {
  try {
    for (const rawLine of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const separator = line.indexOf("=");
      if (separator < 1) continue;
      const key = line.slice(0, separator).trim();
      let value = line.slice(separator + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // The existing validation below reports missing configuration without exposing secrets.
  }
}

const baseUrl = (process.env.FORSETI_API_BASE_URL || "").replace(/\/+$/, "");
const token = process.env.FORSETI_AGENT_TOKEN || "";
const operation = process.argv[2] || "";
const argument = process.argv[3] || "";
let payload = {};
if (argument.trim().startsWith("{")) {
  try { payload = JSON.parse(argument); }
  catch {
    console.error(JSON.stringify({ ok: false, error: "El payload JSON no es válido." }));
    process.exit(1);
  }
} else {
  payload = { limit: Number(argument) || 50 };
}
if (!baseUrl || !token) {
  console.error(JSON.stringify({ ok: false, error: "Faltan FORSETI_API_BASE_URL o FORSETI_AGENT_TOKEN." }));
  process.exit(1);
}
if (operation === "hours-audit-compare" && typeof payload.pdfPath === "string" && payload.pdfPath.trim()) {
  const pdfPath = payload.pdfPath.trim();
  payload = { ...payload, pdfBase64: readFileSync(pdfPath).toString("base64") };
  delete payload.pdfPath;
}
if (operation === "invoice-pdf-reexport") {
  const invoiceId = typeof payload.invoice?.id === "string" ? payload.invoice.id.trim() : "";
  if (!invoiceId) {
    console.error(JSON.stringify({ ok: false, error: "La factura que quieres reexportar no está identificada." }));
    process.exit(1);
  }
  if (payload.invoice?.confirmation !== "REEXPORTAR") {
    console.error(JSON.stringify({ ok: false, error: "La reexportación requiere confirmation: \"REEXPORTAR\"." }));
    process.exit(1);
  }
  const endpoint = `${baseUrl}/api/agent/invoices/${encodeURIComponent(invoiceId)}/pdf`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const previousResponse = await fetch(endpoint, { method: "POST", headers, body: "{}" });
  if (!previousResponse.ok) {
    console.error(JSON.stringify({ ok: false, status: previousResponse.status, error: "No se pudo conservar la exportación anterior." }));
    process.exit(1);
  }
  const previous = Buffer.from(await previousResponse.arrayBuffer());
  if (previous.length < 512 || previous.subarray(0, 5).toString() !== "%PDF-") {
    console.error(JSON.stringify({ ok: false, error: "La exportación anterior no es un PDF válido; se cancela la sobrescritura." }));
    process.exit(1);
  }
  const runtimeDir = path.resolve(".forseti-pdf-runtime");
  const backupDir = path.join(runtimeDir, "backups");
  const exportDir = path.join(runtimeDir, "exports");
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  mkdirSync(exportDir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeId = invoiceId.replace(/[^a-zA-Z0-9_-]/g, "-");
  const backupPath = path.join(backupDir, `${safeId}-${stamp}.pdf`);
  writeFileSync(backupPath, previous, { mode: 0o600 });
  const reexportResponse = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ reexport: true, confirmation: "REEXPORTAR" }),
  });
  if (!reexportResponse.ok) {
    console.error(JSON.stringify({ ok: false, status: reexportResponse.status, backupPath, error: "La reexportación canónica falló; la copia anterior permanece disponible." }));
    process.exit(1);
  }
  const current = Buffer.from(await reexportResponse.arrayBuffer());
  if (current.length < 512 || current.subarray(0, 5).toString() !== "%PDF-") {
    console.error(JSON.stringify({ ok: false, backupPath, error: "La reexportación no devolvió un PDF válido." }));
    process.exit(1);
  }
  const outputPath = path.join(exportDir, `${safeId}.pdf`);
  writeFileSync(outputPath, current, { mode: 0o600 });
  console.log(JSON.stringify({
    ok: true,
    operation,
    invoiceId,
    backupPath,
    outputPath,
    previousSha256: createHash("sha256").update(previous).digest("hex"),
    sha256: createHash("sha256").update(current).digest("hex"),
    disposition: reexportResponse.headers.get("x-forseti-pdf-idempotent"),
  }, null, 2));
  process.exit(0);
}
if (operation === "invoice-pdf-export-remove") {
  const invoiceId = typeof payload.invoice?.id === "string" ? payload.invoice.id.trim() : "";
  if (!invoiceId) { console.error(JSON.stringify({ ok: false, error: "La factura no está identificada." })); process.exit(1); }
  if (payload.invoice?.confirmation !== "RETIRAR_PDF") { console.error(JSON.stringify({ ok: false, error: 'La retirada requiere confirmation: "RETIRAR_PDF".' })); process.exit(1); }
  const endpoint = `${baseUrl}/api/agent/invoices/${encodeURIComponent(invoiceId)}/pdf`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const previousResponse = await fetch(endpoint, { method: "POST", headers, body: "{}" });
  if (!previousResponse.ok) { console.error(JSON.stringify({ ok: false, status: previousResponse.status, error: "No se pudo conservar la exportación anterior; no se retira." })); process.exit(1); }
  const previous = Buffer.from(await previousResponse.arrayBuffer());
  if (previous.length < 512 || previous.subarray(0, 5).toString() !== "%PDF-") { console.error(JSON.stringify({ ok: false, error: "La exportación anterior no es un PDF válido; no se retira." })); process.exit(1); }
  const backupDir = path.resolve(".forseti-pdf-runtime", "backups"); mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const safeId = invoiceId.replace(/[^a-zA-Z0-9_-]/g, "-"); const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(backupDir, `${safeId}-before-remove-${stamp}.pdf`); writeFileSync(backupPath, previous, { mode: 0o600 });
  const response = await fetch(endpoint, { method: "DELETE", headers, body: JSON.stringify({ confirmation: "RETIRAR_PDF" }) });
  const text = await response.text(); let result; try { result = JSON.parse(text); } catch { result = { ok: false, error: "Respuesta no JSON." }; }
  if (!response.ok || !result.ok || !result.invoiceIntact || result.exportPresent) { console.error(JSON.stringify({ ...result, ok: false, backupPath })); process.exit(1); }
  console.log(JSON.stringify({ ...result, operation, backupPath, backupSha256: createHash("sha256").update(previous).digest("hex"), rollback: "Restauración canónica pendiente de endpoint específico; conservar la copia privada." }, null, 2)); process.exit(0);
}
if (operation === "invoice-pdf-download-exact") {
  const invoiceId = typeof payload.invoice?.id === "string" ? payload.invoice.id.trim() : "";
  if (!invoiceId) { console.error(JSON.stringify({ ok: false, error: "La factura no está identificada." })); process.exit(1); }
  const endpoint = `${baseUrl}/api/agent/invoices/${encodeURIComponent(invoiceId)}/pdf`;
  const headers = { authorization: `Bearer ${token}` };
  const response = await fetch(endpoint, { method: "GET", headers });
  if (!response.ok) { console.error(JSON.stringify({ ok: false, status: response.status, error: "No se pudo descargar la exportación persistida exacta." })); process.exit(1); }
  const pdf = Buffer.from(await response.arrayBuffer());
  if (pdf.length < 512 || pdf.subarray(0, 5).toString() !== "%PDF-") { console.error(JSON.stringify({ ok: false, error: "La descarga exacta no devolvió un PDF válido." })); process.exit(1); }
  const hash = createHash("sha256").update(pdf).digest("hex");
  const exportDir = path.resolve(".forseti-pdf-runtime", "exports"); mkdirSync(exportDir, { recursive: true, mode: 0o700 });
  const outputPath = path.join(exportDir, `exact-${invoiceId.replace(/[^a-zA-Z0-9_-]/g, "-")}.pdf`); writeFileSync(outputPath, pdf, { mode: 0o600 });
  const expected = response.headers.get("x-forseti-invoice-sha256");
  if (!expected || expected !== hash) { console.error(JSON.stringify({ ok: false, outputPath, hash, expected, error: "El SHA-256 descargado no coincide con la exportación persistida." })); process.exit(1); }
  console.log(JSON.stringify({ ok: true, operation, invoiceId, outputPath, sha256: hash, exactPersisted: response.headers.get("x-forseti-pdf-exact") === "persisted" }, null, 2)); process.exit(0);
}
const response = await fetch(`${baseUrl}/api/agent`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ ...payload, operation }) });
const text = await response.text();
try { console.log(JSON.stringify(JSON.parse(text), null, 2)); }
catch { console.log(JSON.stringify({ ok: false, status: response.status, error: "Respuesta no JSON." })); }
if (!response.ok) process.exit(1);
