import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";

const [htmlPath, pdfPath] = process.argv.slice(2);
if (!htmlPath || !pdfPath) throw new Error("Uso: render-invoice-pdf.mjs <html> <pdf>");
// Hostinger monta /tmp como noexec. Sparticuz consulta TMPDIR al extraer Chromium,
// por lo que el binario debe vivir en un directorio privado del release, no en /tmp.
const executableTmp = process.env.FORSETI_CHROMIUM_TMPDIR || path.join(process.cwd(), ".forseti-pdf-runtime");
await mkdir(executableTmp, { recursive: true, mode: 0o700 });
process.env.TMPDIR = executableTmp;
process.env.TEMP = executableTmp;
process.env.TMP = executableTmp;
const executablePath = process.env.FORSETI_CHROMIUM_PATH || await chromium.executablePath();
// La extracción de Chromium en el filesystem de Hostinger conserva el binario
// como 0644. No delegamos este permiso en el proceso padre: se garantiza justo
// antes del spawn y el renderer falla cerrado si no se puede aplicar.
await chmod(executablePath, 0o700);
const browser = await puppeteer.launch({
  executablePath,
  // Puppeteer crea este perfil en /tmp por defecto. Hostinger lo monta noexec;
  // mantenemos binario y perfil juntos en el directorio privado ejecutable.
  userDataDir: path.join(executableTmp, "profile"),
  headless: true,
  // Hostinger bloquea TCP loopback para DevTools; el pipe evita red incluso local.
  pipe: true,
  args: [...chromium.args, "--disable-background-networking"],
  timeout: 45_000,
});
try {
  // El Chromium standalone de Hostinger no dispone de las fuentes del sistema.
  // Incrustamos una familia métrica compatible con Arial dentro del documento
  // canónico para que el PDF sea legible y autosuficiente en cualquier release.
  const regularFont = await readFile(path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts", "LiberationSans-Regular.ttf"));
  const boldFont = await readFile(path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts", "LiberationSans-Bold.ttf"));
  const sourceHtml = await readFile(htmlPath, "utf8");
  const embeddedFonts = `<style>
    @font-face { font-family: "ForsetiSans"; src: url("data:font/ttf;base64,${regularFont.toString("base64")}") format("truetype"); font-weight: 100 500; font-style: normal; }
    @font-face { font-family: "ForsetiSans"; src: url("data:font/ttf;base64,${boldFont.toString("base64")}") format("truetype"); font-weight: 600 900; font-style: normal; }
    body { font-family: "ForsetiSans", Arial, Helvetica, sans-serif !important; }
  </style>`;
  await writeFile(htmlPath, sourceHtml.replace("</head>", `${embeddedFonts}</head>`), { mode: 0o600 });
  const page = await browser.newPage();
  await page.goto(`file://${htmlPath}`, { waitUntil: "load", timeout: 45_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const sheet = document.querySelector(".sheet");
    if (!(sheet instanceof HTMLElement)) return;
    sheet.style.zoom = "1";
    // Recalcular después de cargar la fuente incrustada: sus métricas pueden
    // cambiar la altura respecto al fallback usado durante el evento load.
    const a4HeightPx = 1118;
    const scale = Math.min(1, a4HeightPx / sheet.scrollHeight);
    sheet.style.zoom = String(scale);
  });
  const pdf = Buffer.from(await page.pdf({ format: "A4", printBackground: true, margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" } }));
  if (pdf.length < 512 || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("Chromium no generó un PDF válido.");
  await writeFile(pdfPath, pdf, { mode: 0o600 });
} finally { await browser.close(); }
