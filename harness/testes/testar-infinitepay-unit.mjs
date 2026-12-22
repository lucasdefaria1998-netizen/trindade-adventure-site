// Unitário InfinitePay (22/12/2026): worker em processo, D1 falso, API InfinitePay mockada.
//   node harness/testes/testar-infinitepay-unit.mjs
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
const DB = { prepare: sql => new Stmt(sql), async batch(stmts) {
  db.exec("BEGIN");
  try { const out = stmts.map(s => ({ meta: { changes: Number(db.prepare(s.sql).run(...s.args).changes) } })); db.exec("COMMIT"); return out; }
  catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
} };
let ipFalha = false, ipPago = true, ipPedidos = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://challenges.cloudflare.com/"))
    return Response.json({ success: true, hostname: "example.com", metadata: { result_with_testing_key: true } });
  if (u === "http://infinitepay.teste/links") {
    const corpo = JSON.parse(opts.body); ipPedidos.push({ caminho: "/links", corpo, headers: opts.headers });
    if (ipFalha) return Response.json({ error: "fora" }, { status: 500 });
    return Response.json({ url: "https://link.infinitepay.io/trindade-adventure/teste-" + corpo.order_nsu });
  }
  if (u === "http://infinitepay.teste/payment_check") {
    const corpo = JSON.parse(opts.body); ipPedidos.push({ caminho: "/payment_check", corpo });
    const cob = db.prepare("SELECT valor_centavos FROM cobrancas WHERE order_nsu = ?").get(corpo.order_nsu);
    return Response.json({ success: true, paid: ipPago, amount: cob ? Number(cob.valor_centavos) : 0,
      paid_amount: cob ? Number(cob.valor_centavos) : 0, installments: 1, capture_method: "pix" });
  }
  throw new Error("fetch inesperado: " + u);
};
const src = readFileSync(new URL("../../site/_worker.js", import.meta.url), "utf8");
const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
const ORIGEM = "https://trindadeadventury.com.br";
const ENV = { DB, ASSETS: { fetch: async () => new Response(readFileSync(new URL("../../site/index.html", import.meta.url), "utf8"), { headers: { "content-type": "text/html; charset=utf-8" } }) },
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA", CRIAR_ESQUEMA: "1", INFINITEPAY_ATIVO: "1", INFINITEPAY_API_URL: "http://infinitepay.teste" };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const daqui = n => { const d = new Date(hoje + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
await w.default.fetch(new Request(ORIGEM + "/api/parceiros/vitrine"), ENV);
const agora = new Date().toISOString();
db.prepare("INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, criado_em, atualizado_em) VALUES ('ana23456','Ana Luiza Teste','Vendedor','Ana','24999990000','x','x','ativo',?,?)").run(agora, agora);
const reservar = (extra, ip) => w.default.fetch(new Request(ORIGEM + "/api/reservas", { method: "POST",
  headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": ip },
  body: JSON.stringify({ plano: "essencial", data: daqui(3), hora: 8, pax: 2, nome: "Cliente IP", telefone: "24999990010",
    origem: "direto", aceiteTermos: true, termoVersao: "v0-provisorio", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
    formaPagamento: "infinitepay", indicacao: "ana23456", ...extra }) }), ENV);

// 1) Cria reserva pendente + link com valor em centavos e order_nsu = código.
let codigo1, ref1;
{
  const r = await reservar({}, "10.9.0.1"); const j = await r.json().catch(() => ({}));
  const pedido = ipPedidos.find(p => p.caminho === "/links");
  const cob = db.prepare("SELECT * FROM cobrancas WHERE provedor='infinitepay' ORDER BY criado_em DESC").get();
  codigo1 = cob?.order_nsu; ref1 = j.pagamento?.ref;
  checar("link criado e devolvido", r.status === 200 && /infinitepay\.io/.test(j.pagamento?.link || ""), r.status + " " + JSON.stringify(j).slice(0, 200));
  checar("valor Essencial 2 pax = 16000 centavos", pedido?.corpo.items[0].price === 16000, JSON.stringify(pedido?.corpo));
  checar("order_nsu = código da reserva, handle certo, sem chave", pedido?.corpo.order_nsu === codigo1 && pedido?.corpo.handle === "trindade-adventure" && !pedido?.headers["X-Api-Key"]);
  const res = db.prepare("SELECT status, indicado_por, comissao_valor, expira_em FROM reservas WHERE codigo=?").get(codigo1);
  checar("reserva pendente com indicação e comissão R$20 (só conta após pagar)", res?.status === "pendente" && res?.indicado_por === "ana23456" && Number(res?.comissao_valor) === 20 && !!res?.expira_em, JSON.stringify(res));
}
// 2) Webhook com payment_check negando não confirma.
{
  ipPago = false;
  const r = await w.default.fetch(new Request(ORIGEM + "/api/infinitepay/webhook", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ order_nsu: codigo1, invoice_slug: "slug1", transaction_nsu: "txn1" }) }), ENV);
  const res = db.prepare("SELECT status FROM reservas WHERE codigo=?").get(codigo1);
  checar("webhook sem pagamento confirmado não confirma", r.status === 200 && res?.status === "pendente", r.status + " " + res?.status);
}
// 3) Webhook pago confirma; repetido é idempotente.
{
  ipPago = true;
  const chamar = () => w.default.fetch(new Request(ORIGEM + "/api/infinitepay/webhook", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ order_nsu: codigo1, invoice_slug: "slug1", transaction_nsu: "txn1" }) }), ENV);
  const r1 = await chamar(); const r2 = await chamar();
  const res = db.prepare("SELECT status, pagamento_status FROM reservas WHERE codigo=?").get(codigo1);
  const pagas = db.prepare("SELECT COUNT(*) n FROM cobrancas WHERE order_nsu=? AND status='paga'").get(codigo1);
  checar("webhook pago confirma reserva", r1.status === 200 && res?.status === "confirmada" && res?.pagamento_status === "quitado", JSON.stringify(res));
  checar("webhook repetido idempotente", r2.status === 200 && Number(pagas.n) === 1);
  const st = await (await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + ref1), ENV)).json();
  checar("status do retorno mostra pago + código", st.status === "pago" && st.codigo === codigo1, JSON.stringify(st));
}
// 4) Falha ao criar link cai pro WhatsApp sem perder reserva/indicação.
{
  ipFalha = true;
  const r = await reservar({ telefone: "24999990011", hora: 9 }, "10.9.0.2"); const j = await r.json().catch(() => ({}));
  checar("falha do link → erro claro 503 sem WhatsApp", r.status === 503 && j.motivo === "pagamento_indisponivel" && !j.whatsapp && !!j.pagamento?.ref, r.status + " " + JSON.stringify(j).slice(0, 200));
  const res2 = db.prepare("SELECT codigo FROM reservas WHERE telefone='24999990011'").get();
  checar("reserva/indicação preservadas na falha", res2 && db.prepare("SELECT status, indicado_por FROM reservas WHERE codigo=?").get(res2.codigo)?.indicado_por === "ana23456");
  // Nova tentativa dentro do prazo gera link pra mesma reserva.
  ipFalha = false;
  const rNovo = await w.default.fetch(new Request(ORIGEM + "/api/pagamento/novo-link", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json" }, body: JSON.stringify({ ref: j.pagamento.ref }) }), ENV);
  const jNovo = await rNovo.json().catch(() => ({}));
  checar("tentar de novo gera novo link pra mesma reserva", rNovo.status === 200 && /infinitepay\.io/.test(jNovo.pagamento?.link || ""), rNovo.status + " " + JSON.stringify(jNovo).slice(0, 200));
  // Expiração libera a vaga: pendente vencida não conta na disponibilidade.
  db.prepare("UPDATE reservas SET expira_em = ? WHERE codigo = ?").run(new Date(Date.now() - 60000).toISOString(), res2.codigo);
  const disp = await (await w.default.fetch(new Request(ORIGEM + "/api/disponibilidade?data=" + daqui(3)), ENV)).json();
  checar("pendente expirada libera vaga na disponibilidade", Number(disp.grade?.["9"]?.restam) === 20, JSON.stringify(disp.grade));
  const rExpirado = await w.default.fetch(new Request(ORIGEM + "/api/pagamento/novo-link", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json" }, body: JSON.stringify({ ref: j.pagamento.ref }) }), ENV);
  checar("novo link após expirar é recusado", rExpirado.status === 409, rExpirado.status);
}

// 5) Correções 22/12 (30 agentes): pousada não resgata voucher; janela coerente.
{
  const agora2 = new Date().toISOString();
  db.prepare("INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, criado_em, atualizado_em) VALUES ('pou23456','Pousada Teste','Pousada','Dona','24999990000','x','x','ativo',?,?)").run(agora2, agora2);
  db.prepare("UPDATE reservas SET voucher=120, data=? WHERE codigo=?").run(hoje, codigo1);
  const rV = await w.default.fetch(new Request(ORIGEM + "/api/vouchers", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.9.0.9" },
    body: JSON.stringify({ parceiro: "pou23456", reserva: codigo1 }) }), ENV);
  const jV = await rV.json().catch(() => ({}));
  const gravados = db.prepare("SELECT COUNT(*) n FROM vouchers_parceiro").get();
  checar("pousada NÃO resgata voucher (422, nada gravado)", rV.status === 422 && /não aceita o voucher/.test(jV.erro || "") && Number(gravados.n) === 0, rV.status + " " + JSON.stringify(jV));
  // Link vencido mas vaga segurada: status aguardando (retry), não expirado.
  const res3 = db.prepare("SELECT codigo FROM reservas WHERE telefone='24999990011'").get();
  db.prepare("UPDATE reservas SET expira_em = ? WHERE codigo = ?").run(new Date(Date.now() + 4 * 60000).toISOString(), res3.codigo);
  const cob3 = db.prepare("SELECT ref_publica FROM cobrancas WHERE order_nsu=? ORDER BY criado_em DESC").get(res3.codigo);
  db.prepare("UPDATE cobrancas SET expira_em = ? WHERE ref_publica = ?").run(new Date(Date.now() - 60000).toISOString(), cob3.ref_publica);
  const st3 = await (await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + cob3.ref_publica), ENV)).json();
  checar("link vencido com vaga segurada = aguardando (retry coerente)", st3.status === "aguardando", JSON.stringify(st3));
  // Retry no fim do prazo não gera link além da vaga; <2 min recusa.
  db.prepare("UPDATE reservas SET expira_em = ? WHERE codigo = ?").run(new Date(Date.now() + 60000).toISOString(), res3.codigo);
  const rFim = await w.default.fetch(new Request(ORIGEM + "/api/pagamento/novo-link", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json" }, body: JSON.stringify({ ref: cob3.ref_publica }) }), ENV);
  checar("retry com <2 min de vaga é recusado (sem pago_sem_vaga)", rFim.status === 409, rFim.status);
}
console.log(`\n${total - falhas}/${total} testes passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.`);
process.exit(falhas ? 1 : 0);
