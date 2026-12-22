// Correções de dinheiro pós-InfinitePay (22/12/2026): worker em processo, D1 falso,
// InfinitePay mockada. Nenhuma reserva/pagamento/link real, nenhum scan de QR.
//   node harness/testes/testar-dinheiro-correcoes.mjs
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

// Mock InfinitePay: /links gera URL única por chamada; /payment_check por transaction_nsu.
let seqLink = 0, pedidos = [], checkPorTxn = new Map(), falharOptions = false;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://challenges.cloudflare.com/"))
    return Response.json({ success: true, hostname: "example.com", metadata: { result_with_testing_key: true } });
  if (u === "http://infinitepay.teste/links") {
    const corpo = JSON.parse(opts.body); pedidos.push({ caminho: "/links", corpo, headers: opts.headers });
    if (falharOptions && corpo.options) return Response.json({ error: "options recusadas" }, { status: 422 });
    return Response.json({ url: "https://link.infinitepay.io/trindade-adventure/teste-" + (++seqLink) });
  }
  if (u === "http://infinitepay.teste/payment_check") {
    const corpo = JSON.parse(opts.body); pedidos.push({ caminho: "/payment_check", corpo });
    const cfg = checkPorTxn.get(corpo.transaction_nsu) || {};
    if (cfg.falha) return Response.json({ error: "fora" }, { status: 500 });
    const cob = db.prepare("SELECT valor_centavos FROM cobrancas WHERE order_nsu = ? ORDER BY criado_em DESC").get(corpo.order_nsu);
    const amount = cfg.amount != null ? cfg.amount : (cob ? Number(cob.valor_centavos) : 0);
    return Response.json({ success: true, paid: cfg.paid !== false, amount, paid_amount: amount, installments: 1, capture_method: "pix" });
  }
  throw new Error("fetch inesperado: " + u);
};
const src = readFileSync(new URL("../../site/_worker.js", import.meta.url), "utf8");
const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
const ORIGEM = "https://trindadeadventury.com.br";
let avisos = [];
const ENV = { DB, ASSETS: { fetch: async () => new Response(readFileSync(new URL("../../site/index.html", import.meta.url), "utf8"), { headers: { "content-type": "text/html; charset=utf-8" } }) },
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA", CRIAR_ESQUEMA: "1",
  INFINITEPAY_ATIVO: "1", INFINITEPAY_API_URL: "http://infinitepay.teste",
  ADMIN_KEY: "admin-teste", TAREFAS_TOKEN: "tarefas-teste",
  AVISOS: { fetch: async (url, opts) => { avisos.push(JSON.parse(opts.body)); return Response.json({ ok: true }); } } };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const daqui = n => { const d = new Date(hoje + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
await w.default.fetch(new Request(ORIGEM + "/api/parceiros/vitrine"), ENV);
const agora = new Date().toISOString();
db.prepare("INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, criado_em, atualizado_em) VALUES ('pou23456','Pousada Teste','Pousada','Dona','24999990000','x','x','ativo',?,?)").run(agora, agora);
let seqTel = 0, seqIp = 0;
const reservar = (extra = {}, env = ENV, cab = {}) => w.default.fetch(new Request(ORIGEM + "/api/reservas", { method: "POST",
  headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.8.0." + (++seqIp), ...cab },
  body: JSON.stringify({ plano: "essencial", data: daqui(3), hora: 8, pax: 2, nome: "Cliente Dinheiro",
    telefone: "2499999" + String(1000 + (++seqTel)), origem: "direto", aceiteTermos: true,
    termoVersao: "v0-provisorio", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
    formaPagamento: "infinitepay", ...extra }) }), env);
const webhook = (order, txn, ip) => w.default.fetch(new Request(ORIGEM + "/api/infinitepay/webhook", { method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": ip || ("10.8.9." + (++seqIp)) },
  body: JSON.stringify({ order_nsu: order, invoice_slug: "slug-" + txn, transaction_nsu: txn }) }), ENV);
const novoLink = (ref, ip, origin = ORIGEM) => w.default.fetch(new Request(ORIGEM + "/api/pagamento/novo-link", { method: "POST",
  headers: { origin, "content-type": "application/json", "cf-connecting-ip": ip || ("10.8.8." + (++seqIp)) },
  body: JSON.stringify({ ref }) }), ENV);
const admin = (caminho, corpo = {}) => w.default.fetch(new Request(ORIGEM + caminho, { method: "POST",
  headers: { "X-Admin-Key": "admin-teste", origin: ORIGEM, "content-type": "application/json" },
  body: JSON.stringify(corpo) }), ENV);
const reserva = codigo => db.prepare("SELECT * FROM reservas WHERE codigo = ?").get(codigo);
const cobrancasDe = codigo => db.prepare("SELECT c.* FROM cobrancas c JOIN reservas r ON r.id = c.reserva_id WHERE r.codigo = ? ORDER BY c.criado_em").all(codigo);
const alertasDe = (codigo, tipo) => db.prepare(
  "SELECT a.* FROM pagamento_alertas a JOIN reservas r ON r.id = a.reserva_id WHERE r.codigo = ? AND a.tipo = ?").all(codigo, tipo);

// 1) Fail-closed: sem chave e sem INFINITEPAY_ATIVO=1, preview não cria link real nem reserva.
{
  const envPreview = { ...ENV, INFINITEPAY_ATIVO: undefined, INFINITEPAY_API_KEY: undefined, INFINITEPAY_API_URL: undefined };
  const antesLinks = pedidos.filter(p => p.caminho === "/links").length;
  const antesReservas = db.prepare("SELECT COUNT(*) n FROM reservas").get().n;
  const r = await reservar({}, envPreview); const j = await r.json().catch(() => ({}));
  checar("sem chave/ativo: 503 fail-closed, nenhum link, nenhuma reserva",
    r.status === 503 && j.motivo === "pagamento_indisponivel" &&
    pedidos.filter(p => p.caminho === "/links").length === antesLinks &&
    db.prepare("SELECT COUNT(*) n FROM reservas").get().n === antesReservas, r.status + " " + JSON.stringify(j).slice(0, 160));
  const disp = await (await w.default.fetch(new Request(ORIGEM + "/api/disponibilidade?data=" + daqui(3)), ENV)).json();
  checar("disponibilidade: 100% integral, sem percentualSinal residual",
    disp.pagamentoOnline?.somenteIntegral === true && disp.pagamentoOnline?.percentual === 100 &&
    !("percentualSinal" in (disp.pagamentoOnline || {})), JSON.stringify(disp.pagamentoOnline));
}

// 2) Contorno formaPagamento fechado: pix/cartao/bitcoin rejeitados, sem hold/WhatsApp.
for (const forma of ["pix", "cartao", "bitcoin"]) {
  const antes = db.prepare("SELECT COUNT(*) n FROM reservas").get().n;
  const r = await reservar({ formaPagamento: forma }); const j = await r.json().catch(() => ({}));
  checar(`formaPagamento=${forma}: 422, sem reserva, sem WhatsApp`,
    r.status === 422 && !!j.erros?.formaPagamento && !j.whatsapp &&
    db.prepare("SELECT COUNT(*) n FROM reservas").get().n === antes, r.status + " " + JSON.stringify(j).slice(0, 160));
}

// 3) Voucher e comissão por pessoa PAGANTE (2 pagantes + 1 criança: R$120, não R$180; comissão R$20).
let codigoAdv, refAdv;
{
  const r = await reservar({ plano: "adventure", pax: 3, adultos: 2, criancas: 1, idadesCriancas: [10], indicacao: "pou23456" });
  const j = await r.json().catch(() => ({})); refAdv = j.pagamento?.ref;
  codigoAdv = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(refAdv)?.order_nsu;
  const res = reserva(codigoAdv);
  checar("Adventure 2 pagantes + criança: total R$260, voucher R$120, comissão R$20",
    r.status === 200 && Number(res.total) === 260 && Number(res.voucher) === 120 && Number(res.comissao_valor) === 20,
    JSON.stringify({ total: res?.total, voucher: res?.voucher, comissao: res?.comissao_valor }));
  await webhook(codigoAdv, "txn-adv-1");
  const st = await (await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + refAdv), ENV)).json();
  checar("retorno pago trilha: encontro Praia do Meio, voucherTotal R$120, pagantes 2",
    st.status === "pago" && st.encontro === "Praia do Meio, placa das trilhas" &&
    st.voucherTotal === 120 && st.pagantes === 2 && st.criancas === 1, JSON.stringify(st));
}

// 4) Encontro de barco no retorno pago: Boat/Galhetas/Sono = Praia do Rancho.
for (const [plano, hora, dia] of [["boat", 8.5, 4], ["galhetas", 11, 5], ["praia-do-sono", 8.5, 6]]) {
  const r = await reservar({ plano, hora, data: daqui(dia), pax: 1 });
  const j = await r.json().catch(() => ({}));
  const codigo = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(j.pagamento?.ref)?.order_nsu;
  await webhook(codigo, "txn-" + plano);
  const st = await (await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + j.pagamento.ref), ENV)).json();
  checar(`retorno pago ${plano}: encontro Praia do Rancho`,
    st.status === "pago" && st.encontro === "Praia do Rancho", JSON.stringify(st).slice(0, 200));
}

// 5) Um link vivo por reserva + novo-link com Origin e rate-limit.
let codigoLink, refLink2;
{
  const r = await reservar({ hora: 9, telefone: "24999997777" }, ENV, { "idempotency-key": "chave-dinheiro-link-01" });
  const j = await r.json().catch(() => ({}));
  codigoLink = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(j.pagamento?.ref)?.order_nsu;
  const semOrigin = await novoLink(j.pagamento.ref, null, "https://site-estranho.example");
  checar("novo-link com Origin estranha: 403", semOrigin.status === 403, semOrigin.status);
  const r2 = await novoLink(j.pagamento.ref); const j2 = await r2.json().catch(() => ({}));
  refLink2 = j2.pagamento?.ref;
  const cobs = cobrancasDe(codigoLink);
  checar("retry substitui o anterior: 1 link vivo, anterior 'substituida'",
    r2.status === 200 && cobs.filter(c => c.status === "aguardando").length === 1 &&
    cobs.filter(c => c.status === "substituida").length === 1 && j2.pagamento.link !== j.pagamento.link,
    JSON.stringify(cobs.map(c => c.status)));
  // Rate-limit do novo-link: 10/min por IP (janela de 10 min no portão).
  let ultimoStatus = 0;
  for (let i = 0; i < 11; i++) ultimoStatus = (await novoLink(refLink2, "10.8.7.7")).status;
  checar("novo-link em rajada do mesmo IP: 429", ultimoStatus === 429, ultimoStatus);
}

// 6) Duplicidade: 2º pagamento distinto gera registro/alerta; reenvio pós-pago sem link.
{
  const vivo = cobrancasDe(codigoLink).find(c => c.status === "aguardando");
  await webhook(codigoLink, "txn-link-1");
  checar("1º pagamento confirma", reserva(codigoLink).status === "confirmada");
  const dup = await webhook(codigoLink, "txn-link-2"); const jdup = await dup.json().catch(() => ({}));
  const cobs = cobrancasDe(codigoLink);
  checar("2º pagamento distinto: duplicado registrado + alerta + e-mail (não some como repetido)",
    jdup.duplicado === true && cobs.some(c => c.status === "duplicada" && c.estorno === "pendente_manual") &&
    alertasDe(codigoLink, "pagamento_duplicado").length === 1 &&
    avisos.some(a => /DUPLICADO/.test(a.assunto)), JSON.stringify(jdup));
  const rep = await webhook(codigoLink, "txn-link-2"); const jrep = await rep.json().catch(() => ({}));
  checar("mesma transação de novo: repetido, sem nova duplicidade",
    jrep.repetido === true && cobrancasDe(codigoLink).filter(c => c.status === "duplicada").length === 1, JSON.stringify(jrep));
  const nl = await novoLink(vivo.ref_publica); const jnl = await nl.json().catch(() => ({}));
  checar("novo-link pós-pago: status pago, sem link pagável", jnl.status === "pago" && !jnl.pagamento?.link, JSON.stringify(jnl));
  const reenvio = await reservar({ hora: 9, telefone: "24999997777" }, ENV, { "idempotency-key": "chave-dinheiro-link-01" });
  const jre = await reenvio.json().catch(() => ({}));
  checar("reenvio idempotente pós-pago: sem link pagável, provedor infinitepay",
    jre.repetido === true && jre.status === "pago" && !jre.pagamento?.link &&
    jre.pagamento?.provedor === "infinitepay", JSON.stringify(jre));
}

// 7) Replay: transação de outra reserva não confirma uma segunda.
{
  const r = await reservar({ hora: 10 });
  const j = await r.json().catch(() => ({}));
  const codigo = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(j.pagamento?.ref)?.order_nsu;
  const wh = await webhook(codigo, "txn-link-1"); const jwh = await wh.json().catch(() => ({}));
  checar("replay de transaction_nsu em outra reserva: recusado + alerta, sem confirmar",
    jwh.replay === true && reserva(codigo).status === "pendente" &&
    alertasDe(codigo, "replay_transacao").length === 1, JSON.stringify(jwh));
  let unicoBarrou = false;
  try {
    db.prepare("INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, ref_publica, status, criado_em, provedor, transaction_nsu) VALUES ('x1',?,'integral',100,'ref-unico-teste','paga',?,'infinitepay','txn-link-1')")
      .run(reserva(codigo).id, agora);
  } catch { unicoBarrou = true; }
  checar("UNIQUE parcial de transaction_nsu barra duplicidade no banco", unicoBarrou);
}

// 8) Cancelar reserva paga InfinitePay: estorno pendente explícito + alerta; concluir no painel.
{
  const r = await reservar({ hora: 11, indicacao: "pou23456" });
  const j = await r.json().catch(() => ({}));
  const codigo = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(j.pagamento?.ref)?.order_nsu;
  const tel = reserva(codigo).telefone;
  await webhook(codigo, "txn-cancel-1");
  const cancelar = () => w.default.fetch(new Request(ORIGEM + "/api/reservas/cancelar", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.8.6." + (++seqIp) },
    body: JSON.stringify({ codigo, telefone: tel, "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX" }) }), ENV);
  const c1 = await cancelar(); const jc1 = await c1.json().catch(() => ({}));
  const res = reserva(codigo);
  checar("cancelar paga (>12h): estorno pendente manual, nunca nada_pago, alerta + e-mail",
    jc1.estorno === "pendente_manual" && jc1.valorPendenteEstorno === 160 &&
    res.status === "cancelada" && res.pagamento_status === "estorno_manual" &&
    alertasDe(codigo, "estorno_pendente").length === 1 &&
    avisos.some(a => /estorno PENDENTE/.test(a.assunto) && a.texto.includes(codigo)),
    JSON.stringify(jc1));
  const c2 = await cancelar(); const jc2 = await c2.json().catch(() => ({}));
  checar("cancelar de novo: repetido pendente, sem duplicar alerta",
    jc2.repetido === true && jc2.estorno === "pendente_manual" &&
    alertasDe(codigo, "estorno_pendente").length === 1, JSON.stringify(jc2));
  const feito = await admin("/api/admin/reservas/" + res.id + "/estorno-concluido");
  const jfeito = await feito.json().catch(() => ({}));
  checar("painel marca estorno feito: fecha estado e alerta",
    jfeito.pagamentoStatus === "estorno_concluido" &&
    alertasDe(codigo, "estorno_pendente")[0].resolvido_em != null, JSON.stringify(jfeito));
}

// 9) pago_sem_vaga: reagendar e devolver funcionais sem gate Asaas.
async function pagoSemVaga(hora, dia) {
  const r = await reservar({ hora, data: daqui(dia) });
  const j = await r.json().catch(() => ({}));
  const codigo = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(j.pagamento?.ref)?.order_nsu;
  db.prepare("UPDATE reservas SET expira_em = ? WHERE codigo = ?").run(new Date(Date.now() - 60000).toISOString(), codigo);
  db.prepare("INSERT INTO bloqueios (id, data, hora, motivo, criado_em) VALUES (?, ?, ?, 'teste', ?)")
    .run(crypto.randomUUID(), daqui(dia), hora, new Date().toISOString());
  await webhook(codigo, "txn-semvaga-" + hora + "-" + dia);
  return codigo;
}
{
  const codigo = await pagoSemVaga(12, 7);
  checar("pagamento tardio sem vaga vira pago_sem_vaga", reserva(codigo).pagamento_status === "pago_sem_vaga",
    reserva(codigo).pagamento_status);
  const reag = await admin("/api/admin/reservas/" + reserva(codigo).id + "/reagendar", { data: daqui(8), hora: 12 });
  const jreag = await reag.json().catch(() => ({}));
  checar("reagendar pago_sem_vaga (sem Asaas): confirmada quitada",
    reag.status === 200 && reserva(codigo).status === "confirmada" && reserva(codigo).pagamento_status === "quitado",
    reag.status + " " + JSON.stringify(jreag));
}
{
  const codigo = await pagoSemVaga(13, 9);
  const dev = await admin("/api/admin/reservas/" + reserva(codigo).id + "/devolver");
  const jdev = await dev.json().catch(() => ({}));
  checar("devolver pago_sem_vaga InfinitePay: pendente manual com valor (nunca 0 ok)",
    jdev.pagamentoStatus === "devolucao_manual" && jdev.valorPendenteEstorno === 160 &&
    alertasDe(codigo, "estorno_pendente").length === 1, JSON.stringify(jdev));
  const feito = await admin("/api/admin/reservas/" + reserva(codigo).id + "/estorno-concluido");
  const jfeito = await feito.json().catch(() => ({}));
  checar("marcar devolução feita fecha como devolucao_solicitada",
    jfeito.pagamentoStatus === "devolucao_solicitada", JSON.stringify(jfeito));
}

// 10) Webhook com payment_check falhando: 503 + reconciliação; tarefa confirma depois.
{
  const r = await reservar({ hora: 14 });
  const j = await r.json().catch(() => ({}));
  const codigo = db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica = ?").get(j.pagamento?.ref)?.order_nsu;
  checkPorTxn.set("txn-reconcilia", { falha: true });
  const wh = await webhook(codigo, "txn-reconcilia");
  const rec = db.prepare("SELECT * FROM pagamento_reconciliacao WHERE order_nsu = ?").get(codigo);
  checar("payment_check falhando: webhook 503 + tarefa de reconciliação gravada",
    wh.status === 503 && !!rec && rec.resolvido_em == null && reserva(codigo).status === "pendente",
    wh.status + " " + JSON.stringify(rec));
  checkPorTxn.set("txn-reconcilia", { falha: false });
  db.prepare("UPDATE pagamento_reconciliacao SET proxima_tentativa_em = ? WHERE order_nsu = ?")
    .run(new Date(Date.now() - 1000).toISOString(), codigo);
  const tarefa = await w.default.fetch(new Request(ORIGEM + "/api/tarefas/pagamento", { method: "POST",
    headers: { "x-tarefas-token": "tarefas-teste" } }), ENV);
  const jt = await tarefa.json().catch(() => ({}));
  checar("tarefa de reconciliação confirma a reserva paga",
    jt.reconciliadas >= 1 && reserva(codigo).status === "confirmada" &&
    db.prepare("SELECT resolvido_em FROM pagamento_reconciliacao WHERE order_nsu = ?").get(codigo).resolvido_em != null,
    JSON.stringify(jt));
}

// 11) Options com chave (validade + pagamento único) e fallback se o provedor recusar.
{
  const envChave = { ...ENV, INFINITEPAY_ATIVO: undefined, INFINITEPAY_API_KEY: "chave-de-teste" };
  const antes = pedidos.length;
  const r = await reservar({ hora: 8, data: daqui(10) }, envChave);
  const pedido = pedidos.slice(antes).find(p => p.caminho === "/links");
  checar("com chave: link nasce com options single_payment + valid_until e header da chave",
    r.status === 200 && pedido?.corpo.options?.single_payment === true &&
    typeof pedido?.corpo.options?.valid_until === "string" && !!pedido?.headers["X-Api-Key"],
    JSON.stringify(pedido?.corpo?.options));
  falharOptions = true;
  const r2 = await reservar({ hora: 9, data: daqui(10) }, envChave);
  falharOptions = false;
  const j2 = await r2.json().catch(() => ({}));
  checar("options recusadas pelo provedor: fallback sem options não trava a venda",
    r2.status === 200 && !!j2.pagamento?.link, r2.status + " " + JSON.stringify(j2).slice(0, 160));
}

// 12) Rate-limit do webhook sem quebrar o provedor (teto alto por IP).
{
  let ultimo = 0;
  for (let i = 0; i < 121; i++) ultimo = (await webhook("TA-INEXISTENTE", "txn-flood-" + i, "10.8.5.5")).status;
  checar("webhook em flood do mesmo IP: 429 depois do teto", ultimo === 429, ultimo);
}

console.log(`\n${total - falhas}/${total} testes passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.`);
process.exit(falhas ? 1 : 0);
