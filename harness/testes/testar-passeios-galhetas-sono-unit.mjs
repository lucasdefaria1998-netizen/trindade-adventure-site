// Unitário dos passeios novos (22/12/2026): roda o _worker.js neste processo, D1 falso
// em memória e Turnstile simulado — sem rede, sem produção. Complementa o teste HTTP,
// onde a reserva válida para no 503 do Turnstile externo inacessível deste ambiente.
//   node testes/testar-passeios-galhetas-sono-unit.mjs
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
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA", ADMIN_KEY: "admin-teste", CRIAR_ESQUEMA: "1", INFINITEPAY_ATIVO: "1", INFINITEPAY_API_URL: "http://infinitepay.teste" };

const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const data = new Date(hoje + "T12:00:00Z"); data.setUTCDate(data.getUTCDate() + 6);
const DATA = data.toISOString().slice(0, 10);
let seq = 0;
async function reservar(extra) {
  const corpo = { data: DATA, hora: 8.5, pax: 2, nome: "Teste Galhetas", telefone: "2499" + String(2000000 + (++seq)), origem: "direto",
    aceiteTermos: true, termoVersao: "v0-provisorio", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX", ...extra };
  const r = await w.default.fetch(new Request(ORIGEM + "/api/reservas", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.7.7." + seq }, body: JSON.stringify(corpo) }), ENV);
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

for (const [plano, preco] of [["galhetas", 200], ["praia-do-sono", 250]]) {
  const r = await reservar({ plano });
  checar(`reserva ${plano} fecha até o pagamento (200 + link, código só após pagar)`, r.status === 200 && !!r.corpo?.pagamento?.link && !r.corpo?.codigo, JSON.stringify(r).slice(0, 200));
  const linha = db.prepare("SELECT total, voucher, hora FROM reservas WHERE plano = ? ORDER BY criado_em DESC LIMIT 1").get(plano);
  checar(`${plano} total R$ ${preco * 2} p/ 2 pax`, Number(linha?.total) === preco * 2, JSON.stringify(linha));
  checar(`${plano} voucher 0`, Number(linha?.voucher) === 0, JSON.stringify(linha));
  checar(`${plano} paga online como os demais planos fixos`, w.planoPagaOnline(plano) === true);
}
// Barqueiro válido: parceiro ativo com capacidade entra e a reserva grava o código.
await w.default.fetch(new Request(`${ORIGEM}/api/barqueiros?data=${DATA}&hora=11`), ENV); // cria o esquema de parceiros
db.prepare("INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, barco_capacidade, barco_repasse, criado_em, atualizado_em) VALUES ('barco234','Barqueiro Teste','Barqueiro','Teste','24999990000','','','ativo',10,0,'2026-12-22T00:00:00Z','2026-12-22T00:00:00Z')").run();
{
  const r = await reservar({ plano: "galhetas", hora: 11, barqueiro: "barco234" });
  checar("galhetas com barqueiro válido fecha", r.status === 200, JSON.stringify(r).slice(0, 200));
  const linha = db.prepare("SELECT barqueiro FROM reservas WHERE plano='galhetas' ORDER BY criado_em DESC LIMIT 1").get();
  checar("barqueiro gravado na reserva", linha?.barqueiro === "barco234", JSON.stringify(linha));
}
console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.\n`);
process.exit(falhas ? 1 : 0);
