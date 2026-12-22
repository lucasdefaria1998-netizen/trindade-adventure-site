// Unitário vagas/segurança/APIs (22/12/2026, correção total itens 14/15/20/21/22):
// worker em processo, D1 falso em memória, Turnstile simulado — sem rede, sem produção.
//   node harness/testes/testar-vagas-seguranca-unit.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

let falhas = 0, total = 0;
const checar = (nome, ok, detalhe) => { total++; if (!ok) falhas++; console.log(`${ok ? "OK   " : "FALHA"} ${nome}${!ok && detalhe !== undefined ? "  →  " + detalhe : ""}`); };

const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("./schema-local.sql", import.meta.url), "utf8"));
const valor = v => v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v;
class Stmt {
  constructor(sql) { this.sql = sql; this.args = []; }
  bind(...a) { this.args = a.map(valor); return this; }
  async first() { return db.prepare(this.sql).get(...this.args) ?? null; }
  async all() { return { results: db.prepare(this.sql).all(...this.args) }; }
  async run() { const r = db.prepare(this.sql).run(...this.args); return { meta: { changes: Number(r.changes) } }; }
}
const DB = {
  prepare: sql => new Stmt(sql),
  async batch(stmts) {
    db.exec("BEGIN");
    try { const out = stmts.map(s => ({ meta: { changes: Number(db.prepare(s.sql).run(...s.args).changes) } })); db.exec("COMMIT"); return out; }
    catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
  }
};
globalThis.fetch = async url => {
  if (String(url).startsWith("https://challenges.cloudflare.com/"))
    return new Response(JSON.stringify({ success: true, hostname: "example.com", metadata: { result_with_testing_key: true } }), { headers: { "content-type": "application/json" } });
  if (String(url) === "http://infinitepay.teste/links")
    return Response.json({ url: "https://link.infinitepay.io/trindade-adventure/teste" });
  throw new Error("fetch inesperado: " + url);
};
const lerSite = nome => readFileSync(new URL("../../site/" + nome, import.meta.url), "utf8");
const ASSETS = { fetch: async req => {
  const caminho = new URL(typeof req === "string" ? req : req.url).pathname;
  if (caminho === "/404.html") return new Response(lerSite("404.html"), { headers: { "content-type": "text/html; charset=utf-8" } });
  if (caminho === "/admin-entrar") return new Response(lerSite("admin-entrar.html"), { headers: { "content-type": "text/html; charset=utf-8" } });
  if (caminho === "/parceiro") return new Response(lerSite("parceiro.html"), { headers: { "content-type": "text/html; charset=utf-8" } });
  if (caminho.startsWith("/assets/")) return new Response("não achei", { status: 404, headers: { "content-type": "text/plain" } });
  return new Response(lerSite("index.html"), { headers: { "content-type": "text/html; charset=utf-8", etag: '"teste"' } });
} };
const src = lerSite("_worker.js");
const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
const ORIGEM = "https://trindadeadventury.com.br";
const ENV = { DB, ASSETS, TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
  ADMIN_KEY: "chave-de-teste-local", CRIAR_ESQUEMA: "1", INFINITEPAY_ATIVO: "1", INFINITEPAY_API_URL: "http://infinitepay.teste" };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const somaDias = n => { const d = new Date(hoje + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DATA = somaDias(6), ONTEM = somaDias(-1);
const chamar = async (caminho, { metodo = "GET", corpo, ip = "10.9.9.9", cab = {}, env = ENV } = {}) => {
  const esperas = [];
  const r = await w.default.fetch(new Request(ORIGEM + caminho, {
    method: metodo,
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": ip, ...cab },
    body: corpo ? JSON.stringify(corpo) : undefined
  }), env, { waitUntil: p => esperas.push(p) });
  await Promise.all(esperas);
  const texto = await r.text();
  let json = null; try { json = JSON.parse(texto); } catch {}
  return { status: r.status, headers: r.headers, texto, json };
};
const admin = (caminho, corpo, ip) => chamar(caminho, { metodo: corpo ? "POST" : "GET", corpo, ip,
  cab: { "x-admin-key": "chave-de-teste-local" } });

// Esquema de parceiros + barqueiro capacidade 2, restaurante pendente e ativo.
await chamar("/api/parceiros/vitrine");
const agora = new Date().toISOString();
const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(200);
const inserirParceiro = (codigo, nome, tipo, status, cap = 0) => db.prepare(
  "INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, barco_capacidade, barco_repasse, criado_em, atualizado_em) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)"
).run(codigo, nome, tipo, nome, "24999990000", FOTO, FOTO, status, cap, agora, agora);
inserirParceiro("barco222", "Barqueiro Dois", "Barqueiro", "ativo", 2);
inserirParceiro("pend2222", "Restaurante Pendente", "Restaurante", "pendente");
inserirParceiro("ativ2222", "Restaurante Ativo", "Restaurante", "ativo");

// ---------- 14: oversell do barqueiro sob concorrência ----------
{
  let seq = 0;
  const reservar = () => chamar("/api/reservas", { metodo: "POST", ip: "10.1.0." + (++seq), corpo: {
    plano: "galhetas", data: DATA, hora: 8.5, pax: 1, nome: "Cliente Concorrente",
    telefone: "2499" + String(3000000 + seq), origem: "direto", barqueiro: "barco222",
    aceiteTermos: true, termoVersao: "v0-provisorio", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX" } });
  const resultados = await Promise.all([reservar(), reservar(), reservar(), reservar(), reservar()]);
  const okN = resultados.filter(r => r.status === 200).length;
  const lotadoN = resultados.filter(r => r.status === 409 && r.json?.motivo === "barqueiro_lotado").length;
  const soma = db.prepare("SELECT COALESCE(SUM(pax),0) AS s, COUNT(*) AS n FROM reservas WHERE barqueiro='barco222' AND data=? AND hora=8.5").get(DATA);
  checar("14 oversell: 5 simultâneos em barco cap.2 → só 2 fecham", okN === 2, JSON.stringify(resultados.map(r => r.status)));
  checar("14 oversell: recusados são 409 barqueiro_lotado", lotadoN === 3, JSON.stringify(resultados.map(r => r.json?.motivo)));
  checar("14 oversell: banco soma 2 no barco (não 5)", Number(soma.s) === 2 && Number(soma.n) === 2, JSON.stringify(soma));
  const sexto = await reservar();
  checar("14 sequencial depois de lotar também recusa 409", sexto.status === 409 && sexto.json?.motivo === "barqueiro_lotado", sexto.status);
}

// ---------- 14: reserva manual com teto e validação ----------
{
  const cheia = await admin("/api/admin/reservas", { plano: "essencial", data: DATA, hora: 9, pax: 20, nome: "Grupo Cheio" }, "10.2.0.1");
  checar("14 manual pax=capacidade (20) fecha", cheia.status === 200, cheia.status + " " + cheia.texto.slice(0, 120));
  const acima = await admin("/api/admin/reservas", { plano: "essencial", data: DATA, hora: 9, pax: 1, nome: "Um A Mais" }, "10.2.0.2");
  checar("14 manual acima do teto → 409 lotado", acima.status === 409 && /lotado/.test(acima.json?.erro || ""), acima.status + " " + acima.texto.slice(0, 160));
  const [a, b] = await Promise.all([
    admin("/api/admin/reservas", { plano: "essencial", data: DATA, hora: 10, pax: 15, nome: "Grupo A" }, "10.2.0.3"),
    admin("/api/admin/reservas", { plano: "essencial", data: DATA, hora: 10, pax: 15, nome: "Grupo B" }, "10.2.0.4")]);
  checar("14 manual simultânea 15+15 cap.20 → só uma fecha", [a, b].filter(r => r.status === 200).length === 1, a.status + "/" + b.status);
  for (const [nome, corpo] of [
    ["data inexistente 2026-02-30", { plano: "essencial", data: "2026-02-30", hora: 9, pax: 2 }],
    ["hora fracionária 8.37", { plano: "essencial", data: DATA, hora: 8.37, pax: 2 }],
    ["status inventado", { plano: "essencial", data: DATA, hora: 9, pax: 2, status: "x" }],
    ["pax fracionário", { plano: "essencial", data: DATA, hora: 9, pax: 1.5 }],
    ["plano inventado", { plano: "nada", data: DATA, hora: 9, pax: 2 }]]) {
    const r = await admin("/api/admin/reservas", corpo, "10.2.1.1");
    checar("14 manual recusa " + nome + " → 422", r.status === 422 && !!r.json?.erro, r.status + " " + r.texto.slice(0, 120));
  }
  const retro = await admin("/api/admin/reservas", { plano: "essencial", data: ONTEM, hora: 9, pax: 2, nome: "Venda De Ontem" }, "10.2.0.5");
  checar("14 manual retroativa (ontem) continua fechando", retro.status === 200, retro.status + " " + retro.texto.slice(0, 120));
}

// ---------- 22: APIs validam data/hora, pendente fora do público, mensagens claras ----------
{
  for (const [nome, caminho, trecho] of [
    ["barqueiros data inexistente", "/api/barqueiros?data=2026-99-99&hora=8.5", /Data inválida/],
    ["barqueiros data passada", "/api/barqueiros?data=" + ONTEM + "&hora=8.5", /já passou/],
    ["barqueiros hora fracionária", "/api/barqueiros?data=" + DATA + "&hora=8.37", /Hora inválida/],
    ["barqueiros sem hora", "/api/barqueiros?data=" + DATA, /Hora inválida/],
    ["barqueiros sem data", "/api/barqueiros?hora=8.5", /Informe a data/],
    ["disponibilidade passada", "/api/disponibilidade?data=" + ONTEM, /já passou/],
    ["disponibilidade fora da janela", "/api/disponibilidade?data=" + somaDias(200), /fora do período/],
    ["disponibilidade formato errado", "/api/disponibilidade?data=22/12/2026", /Data inválida/]]) {
    const r = await chamar(caminho, { ip: "10.3.0.1" });
    checar("22 " + nome + " → 400 claro", r.status === 400 && trecho.test(r.json?.erro || ""), r.status + " " + r.texto.slice(0, 140));
  }
  const barcoOk = await chamar("/api/barqueiros?data=" + DATA + "&hora=11", { ip: "10.3.0.2" });
  checar("22 barqueiros válido 200 só codigo/nome/vagas", barcoOk.status === 200 &&
    (barcoOk.json.barqueiros || []).every(x => Object.keys(x).sort().join() === "codigo,nome,vagas"), barcoOk.texto.slice(0, 160));
  const pend = await chamar("/api/parceiros/publico?c=pend2222", { ip: "10.3.0.3" });
  checar("22 parceiro pendente não expõe no público → 404 sem dados", pend.status === 404 && !pend.texto.includes("Pendente"), pend.status + " " + pend.texto.slice(0, 120));
  const ativ = await chamar("/api/parceiros/publico?c=ativ2222", { ip: "10.3.0.4" });
  checar("22 parceiro ativo continua público 200", ativ.status === 200 && ativ.json?.ativo === true, ativ.status);
  const api = await chamar("/api", { ip: "10.3.0.5" });
  checar("22 /api sem barra → 404 JSON leve", api.status === 404 && api.json?.ok === false && api.texto.length < 200, api.status + " " + api.texto.length);
  const metodo = await chamar("/api/clima", { metodo: "PUT", ip: "10.3.0.6" });
  checar("22 método errado em rota GET → 405 com Allow", metodo.status === 405 && /GET/.test(metodo.headers.get("allow") || ""), metodo.status);
  const head = await chamar("/api/barqueiros?data=" + DATA + "&hora=8.5", { metodo: "HEAD", ip: "10.3.0.7" });
  checar("22 HEAD em rota GET → 200 (não 404)", head.status === 200, head.status);
  const foto = await chamar("/api/parceiros/publico/foto?c=ativ2222&n=1", { ip: "10.3.0.8" });
  const etag = foto.headers.get("etag");
  const foto304 = await chamar("/api/parceiros/publico/foto?c=ativ2222&n=1", { ip: "10.3.0.9", cab: { "if-none-match": etag } });
  checar("22 foto 304 mantém cache público", foto.status === 200 && foto304.status === 304 &&
    /max-age=600/.test(foto304.headers.get("cache-control") || ""), foto.status + "/" + foto304.status + " " + foto304.headers.get("cache-control"));
}

// ---------- 15: XSS admin + CSP enforcing ----------
{
  const adminHtml = lerSite("admin.html");
  checar("15 aviso() usa textContent (sem innerHTML com texto)", /div\.textContent = txt/.test(adminHtml) && !/\$\("#aviso"\)\.innerHTML = txt/.test(adminHtml));
  checar("15 nenhum aviso(esc(...)) (duplo escape)", !/aviso\([^)]*esc\(/.test(adminHtml));
  const hash = txt => "sha256-" + createHash("sha256").update(txt).digest("base64");
  const scriptAdmin = adminHtml.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/)[1];
  const estiloAdmin = adminHtml.match(/<style>([\s\S]*?)<\/style>/)[1];
  checar("15 hash CSP do script inline do admin bate", src.includes("'" + hash(scriptAdmin) + "'"));
  checar("15 hash CSP do estilo inline do admin bate", src.includes("'" + hash(estiloAdmin) + "'"));
  const hash404 = hash(lerSite("404.html").match(/<script>([\s\S]*?)<\/script>/)[1]);
  checar("15 hash CSP do script do 404.html bate", src.includes("'" + hash404 + "'"));
  const login = await chamar("/admin/entrar", { ip: "10.4.0.1" });
  const cspAdmin = login.headers.get("content-security-policy") || "";
  checar("15 /admin/entrar com CSP enforcing (sem report-only)", login.status === 200 && cspAdmin.includes("frame-ancestors 'none'") &&
    !login.headers.has("content-security-policy-report-only"), login.status + " " + cspAdmin.slice(0, 80));
  checar("15 CSP admin sem unsafe-inline em script", !/script-src[^;]*unsafe-inline/.test(cspAdmin), cspAdmin.slice(0, 160));
  const parceiro = await chamar("/parceiro", { ip: "10.4.0.2" });
  const cspSite = parceiro.headers.get("content-security-policy") || "";
  checar("15 página pública com CSP enforcing do site", parceiro.status === 200 && cspSite.includes("object-src 'none'") &&
    !parceiro.headers.has("content-security-policy-report-only"), parceiro.status + " " + cspSite.slice(0, 80));
}

// ---------- 20/21: 404 leve/cacheável, QR com freio, novo-link/webhook com freio ----------
{
  const bot = await chamar("/.git/config", { ip: "10.5.0.1" });
  checar("20 404 de bot leve e cacheável", bot.status === 404 && bot.texto.length < 100 &&
    /max-age=300/.test(bot.headers.get("cache-control") || ""), bot.status + " " + bot.texto.length + " " + bot.headers.get("cache-control"));
  const generico = await chamar("/pagina-inventada-xyz", { ip: "10.5.0.2" });
  checar("20 404 genérico leve (404.html, não index de 248KB) e cacheável", generico.status === 404 &&
    generico.texto.length < 10000 && /max-age=300/.test(generico.headers.get("cache-control") || ""),
    generico.status + " " + generico.texto.length + " " + generico.headers.get("cache-control"));
  const asset = await chamar("/assets/nao-existe-xyz.jpg", { ip: "10.5.0.3" });
  checar("21 404 de asset no-store (não cacheia 4h)", asset.status === 404 &&
    asset.headers.get("cache-control") === "no-store", asset.status + " " + asset.headers.get("cache-control"));

  const scansAntes = db.prepare("SELECT escaneamentos FROM parceiros_indicadores WHERE codigo='ativ2222'").get().escaneamentos;
  await chamar("/p/ativ2222", { metodo: "HEAD", ip: "10.5.1.1" });
  const depoisHead = db.prepare("SELECT escaneamentos FROM parceiros_indicadores WHERE codigo='ativ2222'").get().escaneamentos;
  checar("20 QR em HEAD não grava scan", Number(depoisHead) === Number(scansAntes), scansAntes + "→" + depoisHead);
  const g1 = await chamar("/p/ativ2222", { ip: "10.5.1.2" });
  await chamar("/p/ativ2222", { ip: "10.5.1.2" }); // repetido imediato mesmo IP: dedup
  const depoisGet = db.prepare("SELECT escaneamentos FROM parceiros_indicadores WHERE codigo='ativ2222'").get().escaneamentos;
  const linhas = db.prepare("SELECT COUNT(*) AS n FROM parceiro_scans WHERE codigo='ativ2222'").get().n;
  checar("20 QR GET grava 1 scan com timestamp e dedup no repetido", g1.status === 302 &&
    Number(depoisGet) === Number(scansAntes) + 1 && Number(linhas) === 1, depoisGet + "/" + linhas);
  checar("20 QR mantém fonte de atribuição no redirect", (g1.headers.get("location") || "").includes("fonte=parceiro-ativ2222"), g1.headers.get("location"));

  const envLigado = { ...ENV }; // InfinitePay ligada (fail-closed do dinheiro: sem ATIVO/chave é 404/503)
  let ultimo = null;
  for (let i = 0; i < 21; i++)
    ultimo = await chamar("/api/pagamento/novo-link", { metodo: "POST", ip: "10.5.2.1", env: envLigado, corpo: { ref: "invalida" } });
  checar("20 novo-link flood → 429 após teto", ultimo.status === 429, ultimo.status);
  let ultimoWh = null;
  for (let i = 0; i < 61; i++)
    ultimoWh = await chamar("/api/infinitepay/webhook", { metodo: "POST", ip: "10.5.2.2", env: envLigado, corpo: {} });
  checar("20 webhook flood → 429 após teto", ultimoWh.status === 429, ultimoWh.status);
}

// ---------- 21: links ICMBio oficiais ----------
{
  const index = lerSite("index.html");
  checar("21 sem URL ICMBio antiga (/biodiversidade/)", !index.includes("gov.br/icmbio/pt-br/assuntos/biodiversidade/"));
  checar("21 PDF diagnóstico na URL oficial vigente", index.includes("https://www.gov.br/icmbio/pt-br/assuntos/unidade-de-conservacao/unidades-de-biomas/marinho/lista-de-ucs/esec-de-tamoios/arquivos/IBIO_2009_"));
  checar("21 história linka atrativos culturais APA Cairuçu", index.includes("apa-de-cairucu/visitacao-1/atrativos-culturais"));
}

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.\n`);
process.exit(falhas ? 1 : 0);
