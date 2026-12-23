// Correção pós-bateria 30 agentes (23/12/2026): worker em processo, D1 em memória,
// InfinitePay mockada. Nada toca produção. Rodar: node harness/testes/testar-correcao-30agentes.mjs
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
let seqLink = 0;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith("https://challenges.cloudflare.com/"))
    return Response.json({ success: true, hostname: "example.com", metadata: { result_with_testing_key: true } });
  if (u === "http://infinitepay.teste/links") return Response.json({ url: "https://link.infinitepay.io/trindade-adventure/c30-" + (++seqLink) });
  if (u === "http://infinitepay.teste/payment_check") {
    const corpo = JSON.parse(opts.body);
    const cob = db.prepare("SELECT valor_centavos FROM cobrancas WHERE order_nsu = ? ORDER BY criado_em DESC").get(corpo.order_nsu);
    const amount = cob ? Number(cob.valor_centavos) : 0;
    return Response.json({ success: true, paid: true, amount, paid_amount: amount, installments: 1, capture_method: "pix" });
  }
  throw new Error("fetch inesperado: " + u);
};
const ler = f => readFileSync(new URL("../../site/" + f, import.meta.url), "utf8");
const w = await import("data:text/javascript;base64," + Buffer.from(ler("_worker.js")).toString("base64"));
const ORIGEM = "https://trindadeadventury.com.br";
let avisos = [];
const ENV = { DB, ASSETS: { fetch: async () => new Response(ler("index.html"), { headers: { "content-type": "text/html; charset=utf-8" } }) },
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA", CRIAR_ESQUEMA: "1",
  INFINITEPAY_ATIVO: "1", INFINITEPAY_API_URL: "http://infinitepay.teste", ADMIN_KEY: "admin-teste",
  AVISOS: { fetch: async (url, opts) => { avisos.push(JSON.parse(opts.body)); return Response.json({ ok: true }); } } };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const daqui = n => { const d = new Date(hoje + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
await w.default.fetch(new Request(ORIGEM + "/api/parceiros/vitrine"), ENV);
const agora = new Date().toISOString();
db.prepare("INSERT INTO parceiros_indicadores (codigo,nome,tipo,responsavel,whatsapp,foto1,foto2,status,criado_em,atualizado_em) VALUES ('pou23456','Pousada Teste','Pousada','Dona','24999990000','x','x','ativo',?,?)").run(agora, agora);
db.prepare("INSERT INTO parceiros_indicadores (codigo,nome,tipo,responsavel,whatsapp,foto1,foto2,status,criado_em,atualizado_em,barco_capacidade) VALUES ('bar23456','Barqueiro Teste','Barqueiro','Barco','24999990001','x','','ativo',?,?,2)").run(agora, agora);
let seqTel = 0, seqIp = 0;
const reservar = (extra = {}, cab = {}) => w.default.fetch(new Request(ORIGEM + "/api/reservas", { method: "POST",
  headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.9.0." + (++seqIp), ...cab },
  body: JSON.stringify({ plano: "essencial", data: daqui(3), hora: 8, pax: 2, nome: "Cliente Correcao",
    telefone: "2499999" + String(2000 + (++seqTel)), origem: "direto", aceiteTermos: true,
    termoVersao: "v0-provisorio", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
    formaPagamento: "infinitepay", ...extra }) }), ENV);
const webhook = (order, txn) => w.default.fetch(new Request(ORIGEM + "/api/infinitepay/webhook", { method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "10.9.9." + (++seqIp) },
  body: JSON.stringify({ order_nsu: order, invoice_slug: "slug-" + txn, transaction_nsu: txn }) }), ENV);
const novoLink = ref => w.default.fetch(new Request(ORIGEM + "/api/pagamento/novo-link", { method: "POST",
  headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.9.8." + (++seqIp) },
  body: JSON.stringify({ ref }) }), ENV);
const admin = (caminho, corpo = {}, metodo = "POST") => w.default.fetch(new Request(ORIGEM + caminho, { method: metodo,
  headers: { "X-Admin-Key": "admin-teste", origin: ORIGEM, "content-type": "application/json" },
  body: metodo === "GET" ? undefined : JSON.stringify(corpo) }), ENV);
const reserva = codigo => db.prepare("SELECT * FROM reservas WHERE codigo = ?").get(codigo);
const cobsDe = codigo => db.prepare("SELECT c.* FROM cobrancas c JOIN reservas r ON r.id=c.reserva_id WHERE r.codigo=? ORDER BY c.criado_em, c.rowid").all(codigo);
const alertasDe = (codigo, tipo) => db.prepare("SELECT a.* FROM pagamento_alertas a JOIN reservas r ON r.id=a.reserva_id WHERE r.codigo=? AND a.tipo=?").all(codigo, tipo);
const codigoDaRef = ref => db.prepare("SELECT order_nsu FROM cobrancas WHERE ref_publica=?").get(ref)?.order_nsu;

// (1)+(2) Duplicidade via link substituído: detecta, alerta, estorno pendente; concluir NÃO cancela.
{
  const r = await reservar({ hora: 8 }); const j = await r.json();
  const ref1 = j.pagamento.ref, codigo = codigoDaRef(ref1);
  const r2 = await novoLink(ref1); const j2 = await r2.json();
  await webhook(codigo, "txn-c30-vivo"); // paga o link vivo
  checar("(1) 1º pagamento (link vivo) confirma", reserva(codigo).status === "confirmada", reserva(codigo).status);
  // cliente paga também o link antigo substituído: retorno do checkout com slug/txn na ref antiga
  const volta = await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + ref1 + "&slug=slug-antigo&transaction_nsu=txn-c30-antigo"), ENV);
  const jv = await volta.json().catch(() => ({}));
  const cobs = cobsDe(codigo);
  checar("(1) 2º pagamento pelo link substituído vira duplicada + estorno pendente + alerta",
    cobs.some(c => c.status === "duplicada" && c.estorno === "pendente_manual" && c.transaction_nsu === "txn-c30-antigo") &&
    alertasDe(codigo, "pagamento_duplicado").length === 1 && avisos.some(a => /DUPLICADO/.test(a.assunto) && a.texto.includes(codigo)),
    JSON.stringify(cobs.map(c => c.status + "/" + c.estorno + "/" + c.transaction_nsu)) + " alertas=" + alertasDe(codigo, "pagamento_duplicado").length);
  checar("(1) reserva segue confirmada/quitado após duplicidade",
    reserva(codigo).status === "confirmada" && reserva(codigo).pagamento_status === "quitado",
    reserva(codigo).status + "/" + reserva(codigo).pagamento_status);
  const wh = await webhook(codigo, "txn-c30-antigo"); const jwh = await wh.json().catch(() => ({}));
  checar("(1) webhook tardio da duplicidade não vira replay nem 2ª duplicidade",
    jwh.replay !== true && cobsDe(codigo).filter(c => c.status === "duplicada").length === 1 &&
    alertasDe(codigo, "replay_transacao").length === 0, JSON.stringify(jwh));
  // painel lista expõe o estorno pendente (botão) mesmo com reserva confirmada
  const lista = await (await admin("/api/admin/reservas?de=" + daqui(0) + "&ate=" + daqui(30), {}, "GET")).json();
  const linha = (lista.reservas || []).find(x => x.codigo === codigo);
  checar("(2) lista do painel sinaliza estorno_pendente na reserva confirmada",
    !!linha && Number(linha.estorno_pendente) >= 1, JSON.stringify(linha && linha.estorno_pendente));
  const feito = await admin("/api/admin/reservas/" + reserva(codigo).id + "/estorno-concluido");
  const jf = await feito.json().catch(() => ({}));
  checar("(2) marcar estorno da duplicidade NÃO cancela a reserva válida",
    feito.status === 200 && reserva(codigo).status === "confirmada" && reserva(codigo).pagamento_status === "quitado" &&
    cobsDe(codigo).find(c => c.status === "duplicada").estorno === "concluido_manual" &&
    alertasDe(codigo, "pagamento_duplicado")[0].resolvido_em != null,
    feito.status + " " + reserva(codigo).status + "/" + reserva(codigo).pagamento_status + " " + JSON.stringify(jf));
}

// (3) Pagamento tardio não confirma acima do teto do barqueiro.
{
  const data = daqui(4);
  const rA = await reservar({ plano: "galhetas", data, hora: 8.5, pax: 2, barqueiro: "bar23456" });
  const jA = await rA.json(); const codA = codigoDaRef(jA.pagamento.ref);
  checar("(3) reserva A no barco (cap.2) criada", rA.status === 200 && reserva(codA).barqueiro === "bar23456", rA.status + " " + JSON.stringify(jA).slice(0, 160));
  db.prepare("UPDATE reservas SET expira_em=? WHERE codigo=?").run(new Date(Date.now() - 60000).toISOString(), codA);
  const rB = await reservar({ plano: "galhetas", data, hora: 8.5, pax: 2, barqueiro: "bar23456" });
  const jB = await rB.json(); const codB = codigoDaRef(jB.pagamento.ref);
  checar("(3) reserva B ocupa o barco após A expirar", rB.status === 200 && !!codB, rB.status);
  await webhook(codA, "txn-c30-tardio");
  checar("(3) pagamento tardio de A não confirma acima do teto do barco (pago_sem_vaga)",
    reserva(codA).status !== "confirmada" && reserva(codA).pagamento_status === "pago_sem_vaga",
    reserva(codA).status + "/" + reserva(codA).pagamento_status);
  // reagendar A para saída com lugar no mesmo barco funciona; para a mesma lotada, não
  const reagRuim = await admin("/api/admin/reservas/" + reserva(codA).id + "/reagendar", { data, hora: 8.5 });
  checar("(3) reagendar pago_sem_vaga para saída lotada do barco é recusado", reagRuim.status === 409, reagRuim.status);
  const reagBom = await admin("/api/admin/reservas/" + reserva(codA).id + "/reagendar", { data: daqui(5), hora: 8.5 });
  checar("(3) reagendar para dia com lugar no barco confirma", reagBom.status === 200 && reserva(codA).status === "confirmada", reagBom.status);
}

// (4) Manual pendente expira; voltar a pendente ganha prazo; config inválida recusada.
{
  const data = daqui(6);
  const r = await admin("/api/admin/reservas", { plano: "essencial", data, hora: 11, pax: 20, nome: "Manual Pendente", status: "pendente" });
  const j = await r.json().catch(() => ({}));
  const man = j.codigo ? reserva(j.codigo) : null;
  checar("(4) manual pendente nasce com expira_em (não segura vaga p/ sempre)",
    r.status === 200 && !!man && !!man.expira_em && man.expira_em > new Date().toISOString(),
    r.status + " expira=" + (man && man.expira_em));
  // expirada a manual, a grade libera
  if (man) db.prepare("UPDATE reservas SET expira_em=? WHERE id=?").run(new Date(Date.now() - 60000).toISOString(), man.id);
  const disp = await (await w.default.fetch(new Request(ORIGEM + "/api/disponibilidade?data=" + data), ENV)).json();
  checar("(4) manual pendente expirada libera a grade", Number(disp.grade?.["11"]?.restam) === 20, JSON.stringify(disp.grade?.["11"]));
  // voltar para pendente pelo painel ganha prazo novo
  if (man) {
    await admin("/api/admin/reservas/" + man.id, { status: "cancelada" }, "PATCH");
    const volta = await admin("/api/admin/reservas/" + man.id, { status: "pendente" }, "PATCH");
    const depois = db.prepare("SELECT * FROM reservas WHERE id=?").get(man.id);
    checar("(4) voltar a pendente define expira_em futuro",
      volta.status === 200 && depois.expira_em > new Date().toISOString(), volta.status + " expira=" + depois.expira_em);
  }
  for (const [campo, valorRuim] of [["capacidade", "abc"], ["capacidade", "10000"], ["capacidade", "0"], ["slot_inicio", "99"], ["slot_fim", "x"], ["saida_apos", "-5"], ["cancelamento_h", "9999"]]) {
    const rr = await admin("/api/admin/config", { [campo]: valorRuim });
    checar(`(4) config ${campo}=${valorRuim} recusada (422)`, rr.status === 422, rr.status);
  }
  const okCfg = await admin("/api/admin/config", { capacidade: "20", slot_inicio: "8", slot_fim: "15", saida_apos: "20" });
  checar("(4) config válida continua salvando", okCfg.status === 200, okCfg.status);
  const disp2 = await (await w.default.fetch(new Request(ORIGEM + "/api/disponibilidade?data=" + data), ENV)).json();
  checar("(4) disponibilidade segue íntegra após recusas", Number(disp2.capacidade) === 20, JSON.stringify(disp2.capacidade));
}

// (7) Indicação: reenvio idempotente e duplicado registram indicação que faltava.
{
  const cab = { "idempotency-key": "chave-c30-indicacao-1" };
  const dados = { hora: 9, data: daqui(7), telefone: "24999995555" };
  const r1 = await reservar(dados, cab); const j1 = await r1.json();
  const codigo = codigoDaRef(j1.pagamento.ref);
  checar("(7) reserva sem indicação nasce sem indicado_por", !reserva(codigo).indicado_por, reserva(codigo).indicado_por);
  const r2 = await reservar({ ...dados, indicacao: "pou23456" }, cab); const j2 = await r2.json().catch(() => ({}));
  checar("(7) reenvio idempotente com indicação registra indicado_por + comissão",
    r2.status === 200 && reserva(codigo).indicado_por === "pou23456" && Number(reserva(codigo).comissao_valor) === 20,
    r2.status + " ind=" + reserva(codigo).indicado_por + " com=" + reserva(codigo).comissao_valor);
  // duplicado (chave nova, mesmo pedido) também registra numa reserva ainda sem indicação
  const dados2 = { hora: 10, data: daqui(7), telefone: "24999996666" };
  const r3 = await reservar(dados2); const j3 = await r3.json();
  const codigo2 = codigoDaRef(j3.pagamento.ref);
  const r4 = await reservar({ ...dados2, indicacao: "pou23456" }); const j4 = await r4.json().catch(() => ({}));
  checar("(7) duplicado 409 registra indicação na reserva original",
    r4.status === 409 && j4.motivo === "duplicado" && reserva(codigo2).indicado_por === "pou23456",
    r4.status + " ind=" + reserva(codigo2).indicado_por);
  // indicação já gravada não é sobrescrita por reenvio com outro código
  db.prepare("INSERT INTO parceiros_indicadores (codigo,nome,tipo,responsavel,whatsapp,foto1,foto2,status,criado_em,atualizado_em) VALUES ('pou65432','Outra Pousada','Pousada','Dona','24999990002','x','x','ativo',?,?)").run(agora, agora);
  await reservar({ ...dados, indicacao: "pou65432" }, cab);
  checar("(7) indicação já gravada não é trocada no reenvio", reserva(codigo).indicado_por === "pou23456", reserva(codigo).indicado_por);
}

// (11) Polling /api/pagamento e /api/eventos sem escrita em rate_limit no D1.
{
  const r = await reservar({ hora: 12, data: daqui(8) }); const j = await r.json();
  const ref = j.pagamento.ref;
  const contaRate = () => { try { return Number(db.prepare("SELECT COALESCE(SUM(n),0) n FROM rate_limit").get().n); } catch { return 0; } };
  const antes = contaRate();
  for (let i = 0; i < 5; i++) await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + ref, { headers: { "cf-connecting-ip": "10.9.7.7" } }), ENV);
  checar("(11) polling /api/pagamento não grava rate_limit no D1", contaRate() === antes, antes + "->" + contaRate());
  const antesEv = contaRate();
  const evAntes = Number(db.prepare("SELECT COUNT(*) n FROM eventos").get().n);
  const rev = await w.default.fetch(new Request(ORIGEM + "/api/eventos", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.9.7.8" },
    body: JSON.stringify({ tipo: "visita", origem: "direto", sessao: "sessao-c30" }) }), ENV);
  checar("(11) /api/eventos grava o evento sem escrita em rate_limit",
    rev.status === 200 && Number(db.prepare("SELECT COUNT(*) n FROM eventos").get().n) === evAntes + 1 && contaRate() === antesEv,
    rev.status + " rate " + antesEv + "->" + contaRate());
  // flood de eventos continua barrado (freio em memória)
  let ultimo = 0;
  for (let i = 0; i < 35; i++) ultimo = (await w.default.fetch(new Request(ORIGEM + "/api/eventos", { method: "POST",
    headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.9.7.9" },
    body: JSON.stringify({ tipo: "visita", origem: "direto", sessao: "sessao-flood" }) }), ENV)).status;
  checar("(11) flood de /api/eventos cai no 429 (memória)", ultimo === 429, ultimo);
  // polling expirado não tenta UPDATE repetido: cobrança já expirada continua expirada, sem erro
  db.prepare("UPDATE reservas SET expira_em=? WHERE codigo=?").run(new Date(Date.now() - 60000).toISOString(), codigoDaRef(ref));
  const st1 = await (await w.default.fetch(new Request(ORIGEM + "/api/pagamento?ref=" + ref, { headers: { "cf-connecting-ip": "10.9.7.10" } }), ENV)).json();
  checar("(11) polling de expirado responde expirado", st1.status === "expirado", JSON.stringify(st1.status));
}

// Front estático (5,6,8,9,12,13,14,15,16,17,18)
{
  const app = ler("app.js"), css = ler("estilo.css"), html = ler("index.html"), adminHtml = ler("admin.html"), boot = ler("boot.js"), parceiroCss = ler("parceiro.css");
  checar("(5) links WhatsApp genéricos levam linha de indicação (exceto número do parceiro)",
    /ligarLinksWhatsApp[\s\S]{0,600}linhaWhatsApp/.test(app) && app.includes("waNumero"));
  checar("(6) ?parceiro= inválido não apaga atribuição: captura valida antes de sobrescrever",
    /validar|confirmar/i.test(app.slice(app.indexOf("const Indicacao"), app.indexOf("const Indicacao") + 3500)) &&
    app.includes("/api/parceiro?codigo="));
  checar("(8) checkout grava ?pagamento= antes de sair e varre localStorage ao voltar",
    app.includes('replaceState') && /trindade\.pg\./.test(app) && /retomar|Retomar/.test(app));
  checar("(9) plano inválido não marca Adventure nem mostra total",
    /planoInvalido[\s\S]{0,200}reserva\.plano = null|reserva\.plano = null[\s\S]{0,200}planoInvalido/.test(app) || app.includes("semPlano"));
  checar("(10) mobile passo1 mostra plano-info (sem display:none)",
    !/\.passo-compacto \.plano-info\{display:none\}/.test(css));
  checar("(12) hero: título/CTA visíveis durante o vídeo e botão pular visível de imediato",
    !/abertura-tocando[^{]*\.hero-texto[^{]*\{[^}]*opacity:0/.test(css) && !html.includes("data-pular-abertura hidden"));
  checar("(13) botões longos podem quebrar (sem corte nowrap)",
    /\.btn\{[^}]*white-space:normal/.test(css.replace(/\s+/g, "")) || css.includes("overflow-wrap:anywhere"));
  checar("(14) mapas separam trilhas (Meio) de barcos (Rancho, busca pelo nome)",
    html.includes("Praia+do+Rancho") || html.includes("Praia%20do%20Rancho") || html.includes("query=Praia do Rancho"));
  checar("(15) privacidade sem contradição Pixel/cookies",
    !html.includes("não usa</b> Google Analytics, Meta Pixel") && html.includes("cookies próprios"));
  checar("(16) admin manual inclui Diversão R$ 150",
    adminHtml.includes('value="diversao"') && adminHtml.includes("150"));
  checar("(17) onde-usar: vazio nasce oculto/skeleton até a API responder",
    /data-vitrine-vazia="todos" hidden/.test(html) || html.includes("vitrine-carregando"));
  checar("(18) inputs >=16px (dtPick, pix, parceiro) e scroll-padding com barra fixa",
    !/\.pix-copia input\{[^}]*font-size:14px/.test(css) && css.includes("scroll-padding-bottom") &&
    (css.includes("barra-fixa") && /data-rota-atual=.reservar.\]\{scroll-padding-bottom:calc\(var\(--tabbar-h\) \+ 84px/.test(css)));
  checar("(18) rodapé 1024 e botão 320 sem overflow (overflow-wrap/min-width)",
    css.includes("overflow-wrap:anywhere") && /\.tour-acoes/.test(css));
  checar("(2) painel oferece botão de estorno da duplicidade em reserva confirmada",
    adminHtml.includes("estorno_pendente"));
}

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.`);
process.exit(falhas ? 1 : 0);
