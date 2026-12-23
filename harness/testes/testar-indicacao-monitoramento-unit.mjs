// Unitário do monitoramento de indicação (22/12/2026): worker em processo, D1 falso
// em memória e Turnstile simulado — sem rede, sem produção.
//   node harness/testes/testar-indicacao-monitoramento-unit.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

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
const src = readFileSync(new URL("../../site/_worker.js", import.meta.url), "utf8");
const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
const ORIGEM = "https://trindadeadventury.com.br";
const ENV = { DB, ASSETS: { fetch: async () => new Response(readFileSync(new URL("../../site/index.html", import.meta.url), "utf8"), { headers: { "content-type": "text/html; charset=utf-8" } }) },
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA", ADMIN_KEY: "chave-de-teste-local", CRIAR_ESQUEMA: "1", INFINITEPAY_ATIVO: "1", INFINITEPAY_API_URL: "http://infinitepay.teste" };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const ontem = new Date(hoje + "T12:00:00Z"); ontem.setUTCDate(ontem.getUTCDate() - 1);
const DATA_ONTEM = ontem.toISOString().slice(0, 10);
const admin = (caminho, corpo) => w.default.fetch(new Request(ORIGEM + caminho, {
  method: corpo ? "POST" : "GET",
  headers: { origin: ORIGEM, "content-type": "application/json", "x-admin-key": "chave-de-teste-local" },
  body: corpo ? JSON.stringify(corpo) : undefined
}), ENV);

// Esquema de parceiros + parceiros de teste: Ana Luiza (vendedora ativa), pousada ativa, pendente.
await w.default.fetch(new Request(ORIGEM + "/api/parceiros/vitrine"), ENV);
const agora = new Date().toISOString();
const inserir = (codigo, nome, tipo, status) => db.prepare(
  "INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, criado_em, atualizado_em) VALUES (?,?,?,?,?,'x','x',?,?,?)"
).run(codigo, nome, tipo, nome, "24999990000", status, agora, agora);
inserir("ana23456", "Ana Luiza Teste", "Vendedor", "ativo");
inserir("pous2345", "Pousada Teste", "Pousada", "ativo");
inserir("pend2345", "Pendente Teste", "Vendedor", "pendente");
inserir("rest2345", "Restaurante Teste", "Restaurante", "ativo");

// 1) Scan do QR grava linha com data/hora e mantém o contador.
{
  const esperas = [];
  const ctx = { waitUntil: p => esperas.push(p) };
  const r = await w.default.fetch(new Request(ORIGEM + "/p/pous2345"), ENV, ctx);
  await Promise.all(esperas);
  checar("scan /p/<código> → 302 com fonte", r.status === 302 && (r.headers.get("location") || "").includes("fonte=parceiro-pous2345"), r.status);
  const scan = db.prepare("SELECT codigo, criado_em FROM parceiro_scans WHERE codigo='pous2345'").get();
  checar("scan gravou linha em parceiro_scans com data/hora", !!scan && !!scan.criado_em, JSON.stringify(scan));
  const p = db.prepare("SELECT escaneamentos FROM parceiros_indicadores WHERE codigo='pous2345'").get();
  checar("contador de escaneamentos continua somando", Number(p.escaneamentos) === 1, JSON.stringify(p));
}

// 2) Reserva manual com indicação + comissão já paga (caso Ana Luiza: 2× Essencial ontem).
{
  const r = await admin("/api/admin/reservas", { plano: "essencial", data: DATA_ONTEM, hora: 8, pax: 2,
    nome: "Cliente Teste", telefone: "24999990001", indicado_por: "ana23456", comissao_paga: true });
  const j = await r.json().catch(() => ({}));
  checar("reserva manual com indicado_por fecha", r.status === 200 && j.indicado_por === "ana23456", r.status + " " + JSON.stringify(j));
  checar("comissão R$ 20 (2 pessoas) e marcada paga", j.comissao_valor === 20 && j.comissao_paga === true, JSON.stringify(j));
  const linha = db.prepare("SELECT total, indicado_por, comissao_valor FROM reservas WHERE codigo = ?").get(j.codigo);
  checar("reserva gravada total R$ 160 com indicado_por", Number(linha?.total) === 160 && linha?.indicado_por === "ana23456", JSON.stringify(linha));
  const paga = db.prepare("SELECT valor FROM comissoes_pagas cp JOIN reservas r ON r.id = cp.reserva_id WHERE r.codigo = ?").get(j.codigo);
  checar("comissoes_pagas registrou R$ 20", Number(paga?.valor) === 20, JSON.stringify(paga));
}

// 3) Código inventado é recusado, não entra em silêncio.
{
  const r = await admin("/api/admin/reservas", { plano: "essencial", data: DATA_ONTEM, hora: 9, pax: 2,
    nome: "Cliente Teste", indicado_por: "zzzz2345" });
  checar("indicado_por inexistente → 422", r.status === 422, r.status);
}

// 4) Pendente grava indicação sem comissão; pousada ativa gera comissão.
{
  const rp = await admin("/api/admin/reservas", { plano: "essencial", data: DATA_ONTEM, hora: 10, pax: 2,
    nome: "Cliente Teste", indicado_por: "pend2345" });
  const jp = await rp.json().catch(() => ({}));
  checar("pendente: indicação gravada, comissão 0", rp.status === 200 && jp.indicado_por === "pend2345" && jp.comissao_valor === 0, JSON.stringify(jp));
  const rpo = await admin("/api/admin/reservas", { plano: "essencial", data: DATA_ONTEM, hora: 11, pax: 3,
    nome: "Cliente Teste", indicado_por: "pous2345" });
  const jpo = await rpo.json().catch(() => ({}));
  checar("pousada ativa: comissão R$ 30 (3 pessoas)", rpo.status === 200 && jpo.comissao_valor === 30, JSON.stringify(jpo));
}

// 5) Reserva pelo site indicada por pousada também gera comissão.
{
  const amanha = new Date(hoje + "T12:00:00Z"); amanha.setUTCDate(amanha.getUTCDate() + 3);
  const corpo = { plano: "essencial", data: amanha.toISOString().slice(0, 10), hora: 12, pax: 2, nome: "Cliente Site", telefone: "24999990002",
    origem: "direto", aceiteTermos: true, termoVersao: "v0-provisorio",
    "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX", indicacao: "pous2345" };
  const r = await w.default.fetch(new Request(ORIGEM + "/api/reservas", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.8.8.8" },
    body: JSON.stringify(corpo) }), ENV);
  const j = await r.json().catch(() => ({}));
  // Código só sai após pagar; a reserva pendente é localizada pelo telefone do teste.
  const linha = db.prepare("SELECT indicado_por, comissao_valor FROM reservas WHERE telefone = '24999990002' ORDER BY criado_em DESC LIMIT 1").get();
  checar("reserva do site via QR de pousada gera comissão R$ 20",
    [200, 201].includes(r.status) && linha?.indicado_por === "pous2345" && Number(linha?.comissao_valor) === 20,
    r.status + " " + JSON.stringify(linha));
}

// 5b) Restaurante ativo também comissiona R$ 10/pessoa (decisão do dono 23/12/2026):
// manual confirmada e reserva do site (plaquinha /voucher60?parceiro=<código>).
{
  const rm = await admin("/api/admin/reservas", { plano: "essencial", data: DATA_ONTEM, hora: 14, pax: 2,
    nome: "Cliente Restaurante", indicado_por: "rest2345" });
  const jm = await rm.json().catch(() => ({}));
  checar("restaurante ativo (manual): comissão R$ 20 (2 pessoas)", rm.status === 200 && jm.comissao_valor === 20, JSON.stringify(jm));
  const amanha = new Date(hoje + "T12:00:00Z"); amanha.setUTCDate(amanha.getUTCDate() + 4);
  const corpo = { plano: "adventure", data: amanha.toISOString().slice(0, 10), hora: 8, pax: 3, adultos: 2, criancas: 1, idadesCriancas: [10],
    nome: "Cliente Plaquinha", telefone: "24999990003", origem: "direto", aceiteTermos: true, termoVersao: "v0-provisorio",
    "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX", indicacao: "rest2345" };
  const r = await w.default.fetch(new Request(ORIGEM + "/api/reservas", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.8.8.9" },
    body: JSON.stringify(corpo) }), ENV);
  const linha = db.prepare("SELECT indicado_por, comissao_valor, voucher FROM reservas WHERE telefone = '24999990003' ORDER BY criado_em DESC LIMIT 1").get();
  checar("reserva do site via plaquinha de restaurante: comissão R$ 20 (2 pagantes, criança fora) e voucher R$ 120",
    [200, 201].includes(r.status) && linha?.indicado_por === "rest2345" && Number(linha?.comissao_valor) === 20 && Number(linha?.voucher) === 120,
    r.status + " " + JSON.stringify(linha));
}

// 6) Visão diária: scans, indicadas, manual sem indicação e comissão a pagar.
{
  await admin("/api/admin/reservas", { plano: "essencial", data: DATA_ONTEM, hora: 13, pax: 2, nome: "Sem Indicacao" });
  const r = await admin("/api/admin/indicacoes-dia?data=" + hoje);
  const j = await r.json().catch(() => ({}));
  checar("visão diária responde com scans do dia", r.status === 200 && j.scansDisponivel === true && j.scansTotal >= 1, JSON.stringify(j).slice(0, 200));
  checar("visão diária lista reservas indicadas do dia", (j.reservasIndicadas || []).some(x => x.parceiro_nome === "Ana Luiza Teste"));
  checar("visão diária destaca manual sem indicação", (j.manuaisSemIndicacao || []).some(x => x.nome === "Sem Indicacao"));
  // A reserva do site ainda está pendente (sem pagamento), então só os R$ 30 da manual confirmada contam a pagar.
  checar("comissão a pagar inclui pousada (R$ 30 da manual confirmada)", (j.comissaoAPagar || []).some(x => x.codigo === "pous2345" && Number(x.valor) === 30),
    JSON.stringify(j.comissaoAPagar));
  checar("comissão já paga da Ana Luiza não aparece a pagar", !(j.comissaoAPagar || []).some(x => x.codigo === "ana23456"));
  checar("comissão a pagar inclui restaurante (R$ 20 da manual confirmada)", (j.comissaoAPagar || []).some(x => x.codigo === "rest2345" && Number(x.valor) === 20),
    JSON.stringify(j.comissaoAPagar));
}

// 7) Mensagem do WhatsApp: com e sem indicação (app.js em processo, localStorage falso).
{
  const app = readFileSync(new URL("../../site/app.js", import.meta.url), "utf8");
  const trecho = app.slice(app.indexOf("const Indicacao = {"), app.indexOf("function mostrarFaixaParceiro"));
  const mk = salvo => {
    const store = salvo ? { "trindade.indicacao": JSON.stringify(salvo) } : {};
    const localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
    const Parceiro = { ativo: () => null };
    const chamarAPI = async () => ({ status: 404, corpo: null });
    return new Function("localStorage", "Parceiro", "chamarAPI", trecho + "\nreturn Indicacao;")(localStorage, Parceiro, chamarAPI);
  };
  const com = mk({ codigo: "ana23456", ts: Date.now(), nome: "Ana Luiza" });
  checar("mensagem leva 'Indicação: Ana Luiza (ana23456)'", com.linhaWhatsApp() === "Indicação: Ana Luiza (ana23456)", com.linhaWhatsApp());
  const sem = mk(null);
  checar("sem código guardado, linha vazia (mensagem igual à atual)", sem.linhaWhatsApp() === "");
  const vencido = mk({ codigo: "ana23456", ts: Date.now() - 31 * 86400000, nome: "Ana Luiza" });
  checar("código vencido (>30 dias) não entra na mensagem", vencido.linhaWhatsApp() === "");
}

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.\n`);
process.exit(falhas ? 1 : 0);
