import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";

const [url, pdfPath] = process.argv.slice(2);
const authorization = process.env.FORSETI_RENDER_AUTHORIZATION || "";
if (!url || !pdfPath || !/^Bearer\s+\S+$/i.test(authorization)) {
  throw new Error("Uso: render-invoice-url-pdf.mjs <url> <pdf> con autorización privada.");
}

const executableTmp = process.env.FORSETI_CHROMIUM_TMPDIR || path.join(process.cwd(), ".forseti-pdf-runtime");
await mkdir(executableTmp, { recursive: true, mode: 0o700 });
process.env.TMPDIR = executableTmp;
process.env.TEMP = executableTmp;
process.env.TMP = executableTmp;
const executablePath = process.env.FORSETI_CHROMIUM_PATH || await chromium.executablePath();
await chmod(executablePath, 0o700);

const browser = await puppeteer.launch({
  executablePath,
  userDataDir: path.join(executableTmp, "profile-url"),
  headless: true,
  pipe: true,
  args: [...chromium.args, "--disable-background-networking"],
  timeout: 45_000,
});

try {
  const page = await browser.newPage();
  await page.setExtraHTTPHeaders({ authorization });
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  if (!response?.ok()) throw new Error(`La vista canónica respondió HTTP ${response?.status() ?? "desconocido"}.`);
  await page.waitForNetworkIdle({ idleTime: 500, timeout: 30_000 });
  const regularFont = await readFile(path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts", "LiberationSans-Regular.ttf"));
  const boldFont = await readFile(path.join(process.cwd(), "node_modules", "pdfjs-dist", "standard_fonts", "LiberationSans-Bold.ttf"));
  await page.addStyleTag({ content: `
    @font-face { font-family: "ForsetiSans"; src: url("data:font/ttf;base64,${regularFont.toString("base64")}") format("truetype"); font-weight: 100 500; }
    @font-face { font-family: "ForsetiSans"; src: url("data:font/ttf;base64,${boldFont.toString("base64")}") format("truetype"); font-weight: 600 900; }
    html, body { margin: 0 !important; background: white !important; font-family: "ForsetiSans", Arial, sans-serif !important; }
    .forseti-print-root { width: 210mm; height: 297mm; margin: 0; padding: 10mm; box-sizing: border-box; overflow: hidden; }
    .forseti-print-root > article { width: 100%; box-sizing: border-box; border-radius: 0 !important; box-shadow: none !important; }
    @page { size: A4; margin: 0; }
  ` });
  // La página vive bajo el layout autenticado de la app. Para imprimir no se
  // permite que widgets, lanzadores o portales hermanos contaminen la factura.
  await page.evaluate(() => {
    let current = document.querySelector(".forseti-print-root");
    if (!(current instanceof HTMLElement)) throw new Error("No se encontró la vista canónica de factura.");
    while (current.parentElement) {
      const parent = current.parentElement;
      for (const sibling of [...parent.children]) if (sibling !== current) sibling.remove();
      current = parent;
      if (parent === document.body) break;
    }
  });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    const root = document.querySelector(".forseti-print-root");
    const article = root?.querySelector(":scope > article");
    if (!(root instanceof HTMLElement) || !(article instanceof HTMLElement)) return;
    article.style.zoom = "1";
    const rootStyle = getComputedStyle(root);
    const availableHeight = root.clientHeight
      - Number.parseFloat(rootStyle.paddingTop)
      - Number.parseFloat(rootStyle.paddingBottom);
    const scale = Math.min(1, availableHeight / article.scrollHeight);
    article.style.zoom = String(scale);
  });
  const pdf = Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, margin: { top: "0mm", right: "0mm", bottom: "0mm", left: "0mm" } }));
  if (pdf.length < 512 || !pdf.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw new Error("Chromium no generó un PDF válido.");
  await writeFile(pdfPath, pdf, { mode: 0o600 });
} finally {
  await browser.close();
}
