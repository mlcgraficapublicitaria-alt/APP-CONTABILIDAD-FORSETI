import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PDF_TIMEOUT_MS = 45_000;

/**
 * Imprime exactamente el documento canónico que usa la acción manual.
 * Chromium se ejecuta como proceso hijo aislado: no hay sesión ni navegador humano.
 */
export async function renderInvoicePdf(html: string): Promise<Buffer> {
  if (!html.trim().startsWith("<!doctype html>")) throw new Error("El documento canónico de factura no es HTML completo.");
  const directory = await mkdtemp(path.join(tmpdir(), "forseti-invoice-pdf-"));
  const id = randomUUID();
  const htmlPath = path.join(directory, `${id}.html`);
  const pdfPath = path.join(directory, `${id}.pdf`);
  const scriptPath = path.join(process.cwd(), "scripts", "render-invoice-pdf.mjs");
  try {
    await writeFile(htmlPath, html, { mode: 0o600 });
    await execFileAsync(process.execPath, [scriptPath, htmlPath, pdfPath], {
      timeout: PDF_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
    const pdf = await readFile(pdfPath);
    if (pdf.length < 512 || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw new Error("El proceso de impresión canónica no generó un PDF válido.");
    }
    return pdf;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * Imprime la página autenticada que comparte el componente visual con la UI.
 * Chromium corre fuera del bundle de Next para evitar las restricciones del
 * runtime Node de Hostinger.
 */
export async function renderInvoiceUrlPdf(url: string, authorization: string): Promise<Buffer> {
  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error("La URL canónica de impresión no es HTTP(S).");
  if (!/^Bearer\s+\S+$/i.test(authorization)) throw new Error("Falta la autorización del operador FORSETI.");
  const directory = await mkdtemp(path.join(tmpdir(), "forseti-invoice-url-pdf-"));
  const pdfPath = path.join(directory, `${randomUUID()}.pdf`);
  const scriptPath = path.join(process.cwd(), "scripts", "render-invoice-url-pdf.mjs");
  try {
    await execFileAsync(process.execPath, [scriptPath, parsed.toString(), pdfPath], {
      timeout: PDF_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, FORSETI_RENDER_AUTHORIZATION: authorization },
    });
    const pdf = await readFile(pdfPath);
    if (pdf.length < 512 || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
      throw new Error("La página canónica no generó un PDF válido.");
    }
    return pdf;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
