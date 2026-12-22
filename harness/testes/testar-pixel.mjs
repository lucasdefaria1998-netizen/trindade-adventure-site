// P1.2 da auditoria de 25/11: Meta Pixel pronto mas DESLIGADO (sem ID), CSP enforcing com as origens novas (22/12/2026).
// Estático (lê os arquivos). Uso: node testes/testar-pixel.mjs
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "site");
const ler = f => readFileSync(join(SITE, f), "utf8");
const home = ler("index.html"), app = ler("app.js"), worker = ler("_worker.js");
let falhas = 0, total = 0;
const checar = (nome, ok) => { total++; if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + nome); };

const cfg = JSON.parse(home.match(/<script type="application\/json" id="site-config">([\s\S]*?)<\/script>/)[1]);
checar("PX metaPixelId existe no site-config e está vazio (desligado)", cfg.metaPixelId === "");
checar("PX index.html não carrega fbevents.js direto (só o app.js, com ID)", !home.includes("fbevents.js"));
checar("PX app.js só liga com ID numérico e respeita DNT/GPC", /\^\\\\d\{10,20\}\$/.test(app) || app.includes("/^\\d{10,20}$/") && app.includes("globalPrivacyControl") && app.includes("doNotTrack"));
checar("PX eventos: InitiateCheckout, Lead e Purchase", ["InitiateCheckout", "Lead", "Purchase"].every(e => app.includes('"' + e + '"')));
checar("PX Purchase só na tela de reserva paga confirmada", /situacao === "confirmada"[^\n]*\n\s*Pixel\.compra\(/.test(app));
checar("PX CSP enforcing (sem report-only)", worker.includes('headers.set("content-security-policy", ehAdmin ? CSP_ADMIN : CSP_SITE_ENFORCING)') && !worker.includes('"content-security-policy-report-only", CSP_SITE'));
checar("PX CSP: connect.facebook.net e static.cloudflareinsights.com no script-src", /script-src[^"]*connect\.facebook\.net[^"]*static\.cloudflareinsights\.com/.test(worker));
checar("PX CSP: facebook.com no img-src e no connect-src", /img-src[^"]*www\.facebook\.com/.test(worker) && /connect-src[^"]*www\.facebook\.com/.test(worker));
checar("PX Política de Privacidade cita o Pixel (aparece só quando ligado)", /data-meta-pixel hidden>[^<]*<b>Pixel da Meta<\/b>/.test(home));

console.log(`\n${total - falhas}/${total} verificações passaram.` + (falhas ? ` — ${falhas} FALHA(S).` : ""));
process.exit(falhas ? 1 : 0);
