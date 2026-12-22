import { chromium } from "/home/hatch/workspace/trindade/site-codigo/wrangler-tool/node_modules/playwright-core/index.mjs";
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
const RAIZ = new URL("../site", import.meta.url).pathname;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".mp4": "video/mp4", ".ico": "image/x-icon" };
let statusPg = "aguardando";
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/api/disponibilidade") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ ok: true, data: u.searchParams.get("data"), capacidade: 20, grade: {}, horariosPorPlano: {}, pagamentoOnline: { planos: ["essencial"], hoje: "2026-12-22" } })); }
  if (u.pathname === "/api/pagamento") { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify(statusPg === "pago"
    ? { ok: true, status: "pago", tipo: "integral", valor: 160, passeio: "Trindade Essencial", data: "2026-12-25", hora: "8h", pax: 2, saldo: 0, confirmada: true, codigo: "TA-TESTE-IP", situacao: "confirmada", encontro: "Praia do Meio, placa das trilhas", voucher: 0 }
    : { ok: true, status: "aguardando", tipo: "integral", valor: 160, passeio: "Trindade Essencial", data: "2026-12-25", hora: "8h", pax: 2, expiraEm: new Date(Date.now() + 1800e3).toISOString() })); }
  if (u.pathname.startsWith("/api/")) { res.setHeader("content-type", "application/json"); return res.end(JSON.stringify({ ok: true })); }
  let caminho = join(RAIZ, u.pathname === "/" ? "index.html" : u.pathname);
  if (!existsSync(caminho) || extname(caminho) === "") caminho = join(RAIZ, "index.html");
  let corpo = readFileSync(caminho);
  if (caminho.endsWith("index.html")) corpo = Buffer.from(corpo.toString().replace("<html", '<html data-pagamento-online="1"').replace(/<template data-pagamento="online">/g, "").replace(/<\/template>/g, ""));
  res.setHeader("content-type", MIME[extname(caminho)] || "application/octet-stream");
  res.end(corpo);
});
await new Promise(r => srv.listen(8799, "127.0.0.1", r));
const ORIGEM = "https://trindadeadventury.com.br";
const browser = await chromium.launch({ executablePath: "/opt/hatch/bin/hatch-chromium-sandbox", args: ["--no-sandbox"] });
const OUT = new URL("../screenshots/", import.meta.url).pathname;
for (const [nome, vp] of [["mobile", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 900 }]]) {
  const page = await browser.newPage({ viewport: vp });
  await page.route("**/*", async route => {
    const u = new URL(route.request().url());
    try {
      const r = await fetch("http://127.0.0.1:8799" + u.pathname + u.search);
      route.fulfill({ status: r.status, contentType: r.headers.get("content-type") || "text/html", body: Buffer.from(await r.arrayBuffer()) });
    } catch { route.abort(); }
  });
  await page.goto("https://trindadeadventury.com.br/reservar", { waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.locator("#blocoFormaPagamento").scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + `pagamento-opcao-${nome}.png` });
  statusPg = "aguardando";
  await page.goto("https://trindadeadventury.com.br/reservar?pagamento=" + "a".repeat(32), { waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + `retorno-aguardando-${nome}.png` });
  statusPg = "pago";
  await page.goto("https://trindadeadventury.com.br/reservar?pagamento=" + "b".repeat(32), { waitUntil: "networkidle" }).catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + `retorno-pago-${nome}.png` });
  await page.close();
}
await browser.close(); srv.close();
console.log("screenshots ok");
