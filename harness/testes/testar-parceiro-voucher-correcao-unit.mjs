// Correção parceiro/voucher (22/12/2026): pousada sem QR de voucher e com R$ 10/pessoa,
// cadastro repetido com link do painel e resgate de reserva manual TA-XXXX.
// Worker em processo, D1 falso em memória — sem rede, sem produção, sem scan real.
//   node harness/testes/testar-parceiro-voucher-correcao-unit.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

let falhas = 0, total = 0;
const checar = (nome, ok, detalhe) => { total++; if (!ok) falhas++; console.log(`${ok ? "OK   " : "FALHA"} ${nome}${!ok && detalhe !== undefined ? "  →  " + detalhe : ""}`); };
const ler = f => readFileSync(new URL("../../site/" + f, import.meta.url), "utf8");

// ---------- textos/telas (estático) ----------
{
  const html = ler("parceiro.html"), js = ler("parceiro.js"), painel = ler("painel-parceiro.html"),
    painelJs = ler("painel-parceiro.js"), voucher = ler("voucher.html"), estilo = ler("estilo.css");
  checar("folheto da pousada: R$ 10/pessoa, sem custo, voucher não vale em pousadas",
    /data-folheto-pousada/.test(html) && /R\$&nbsp;10 por pessoa/.test(html) && /Cadastro sem custo/.test(html) &&
    /o voucher de R\$&nbsp;60 não vale em pousadas/.test(html));
  checar("folheto do voucher: turista lê QR do balcão, digita código da reserva, equipe confere",
    /lê o QR Code do voucher no seu balcão/.test(html) && /digita o código da reserva/.test(html) &&
    /mostra o número à sua equipe, que confere/.test(html) && !/garçom valida no painel/.test(html));
  checar("folheto: Adventure ~3h e Boat ~8h", /Trindade Adventure dura cerca de 3 horas/.test(html) && /Trindade Boat dura cerca de 8 horas/.test(html));
  checar("categoria Pousada troca intro/Pix/aceite para comissão (sem repasse de voucher)",
    /ehPousada\(\)/.test(js) && /Chave Pix para receber suas comissões/.test(js) && /só o seu QR Code de indicação/.test(js));
  checar("fim do cadastro: QR do voucher só para parceiro do voucher",
    /okCaixaVoucher"\)\.hidden = !comVoucher/.test(js) && /TIPOS_VOUCHER/.test(js));
  checar("upload em pt-BR: botão Escolher foto, sem Choose File",
    (html.match(/Escolher foto/g) || []).length === 2 && !/Choose File/.test(html + js));
  checar("comodidades: 'Marque o que tem.' com maiúscula", /Marque o que tem\./.test(html) && !/oferece\? <span class="opcional">marque/.test(html));
  checar("painel pendente sem espaço antes do ponto e texto por tipo",
    !/em aprovação \./.test(painel + painelJs) && /comissão de R\$ 10 por pessoa indicada passa a valer/.test(painelJs));
  checar("voucher: código está na confirmação do site (não WhatsApp) e aceita TA-1001 no exemplo",
    /confirmação da sua reserva no site/.test(voucher) && /TA-1001/.test(voucher) && !/confirmação da Trindade Adventure no WhatsApp/.test(voucher));
  checar("dialog do parceiro opaco (sem fundo translúcido ilegível)",
    /\.parceiro-detalhe\{[^}]*background:#17211C/.test(estilo));
}

// ---------- worker em processo ----------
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
const DB = { prepare: sql => new Stmt(sql),
  async batch(stmts) { db.exec("BEGIN"); try { const out = stmts.map(s => ({ meta: { changes: Number(db.prepare(s.sql).run(...s.args).changes) } })); db.exec("COMMIT"); return out; } catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; } } };
globalThis.fetch = async url => { throw new Error("fetch inesperado: " + url); };
const w = await import("data:text/javascript;base64," + Buffer.from(ler("_worker.js")).toString("base64"));
const ORIGEM = "https://trindadeadventury.com.br";
const ENV = { DB, ASSETS: { fetch: async () => new Response(ler("index.html"), { headers: { "content-type": "text/html; charset=utf-8" } }) },
  ADMIN_KEY: "chave-de-teste-local", CRIAR_ESQUEMA: "1", INFINITEPAY_DESLIGADO: "1" };
const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
let ip = 1;
const post = (caminho, corpo, extra = {}) => w.default.fetch(new Request(ORIGEM + caminho, {
  method: "POST", headers: { origin: ORIGEM, "content-type": "application/json", "cf-connecting-ip": "10.9.0." + (ip++), ...extra },
  body: JSON.stringify(corpo) }), ENV);
const get = caminho => w.default.fetch(new Request(ORIGEM + caminho), ENV);
const painel = token => w.default.fetch(new Request(ORIGEM + "/api/parceiro/painel", { headers: { "x-parceiro-token": token } }), ENV);

const termo = await (await get("/api/parceiros/termo")).json();
checar("termo v4: seção 6 com R$ 10/pessoa (restaurante incluso), sem 'combinada à parte'",
  termo.versao === "parceiro-v4" && JSON.stringify(termo.secoes).includes("Restaurante, pousada, vendedor") && JSON.stringify(termo.secoes).includes("R$ 10 por pessoa indicada que fechar um passeio") &&
  !JSON.stringify(termo.secoes).includes("combinada à parte"), termo.versao);
checar("termo v4: pousada só indica, sem QR de voucher",
  JSON.stringify(termo.secoes).includes("Pousada parceira só indica") && JSON.stringify(termo.secoes).includes("não recebe QR Code de voucher"));

const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(200);
const cadastroPousada = { nome: "Pousada Correcao Teste", tipo: "Pousada", responsavel: "Ana Teste",
  whatsapp: "(24) 99999-0001", instagram: "", descricao: "Pousada a beira mar", foto1: FOTO, foto2: FOTO,
  pix: "pousada@exemplo.com", aceiteTermo: true, termoVersao: termo.versao };
const rPousada = await post("/api/parceiros/cadastro", cadastroPousada);
const jPousada = await rPousada.json();
checar("cadastro pousada → 201 com tipo Pousada, código e token do painel",
  rPousada.status === 201 && jPousada.tipo === "Pousada" && /^[a-z2-7]{8}$/.test(jPousada.codigo || "") && /^[0-9a-f]{48}$/.test(jPousada.token || ""),
  rPousada.status + " " + JSON.stringify(jPousada));
db.prepare("UPDATE parceiros_indicadores SET status='ativo' WHERE codigo=?").run(jPousada.codigo);
checar("página pública de voucher da pousada → 404 (sem QR de voucher)",
  (await get("/api/parceiros/publico?c=" + jPousada.codigo)).status === 404);
const painelPousada = await (await painel(jPousada.token)).json();
checar("painel da pousada: comissões (sem voucher) e descrição exibida corrigida",
  !!painelPousada.comissoes && painelPousada.parceiro.tipo === "Pousada", JSON.stringify(painelPousada.parceiro));

// Cadastro repetido com a mesma chave Pix: novo link do painel, antigo cai.
const rRep = await post("/api/parceiros/cadastro", cadastroPousada);
const jRep = await rRep.json();
checar("cadastro repetido → mesmo código, tipo e NOVO token do painel",
  rRep.status === 200 && jRep.repetido === true && jRep.codigo === jPousada.codigo && jRep.tipo === "Pousada" &&
  /^[0-9a-f]{48}$/.test(jRep.token || "") && jRep.token !== jPousada.token, JSON.stringify(jRep));
checar("link novo do painel abre; link antigo não abre mais",
  (await painel(jRep.token)).status === 200 && (await painel(jPousada.token)).status === 403);
// Repetido com Pix diferente: não libera painel.
const rRep2 = await post("/api/parceiros/cadastro", { ...cadastroPousada, pix: "outra@exemplo.com" });
const jRep2 = await rRep2.json();
checar("cadastro repetido com Pix diferente → repetido sem token",
  jRep2.repetido === true && !jRep2.token, JSON.stringify(jRep2));

// Restaurante (parceiro do voucher) + reserva manual TA-XXXX resgatando voucher.
const cadastroRest = { ...cadastroPousada, nome: "Hambúrgueria Na chapa", tipo: "Restaurante",
  whatsapp: "(24) 99999-0002", descricao: "Hambúrgueres artesanais Qualidade de excelência", pix: "rest@exemplo.com" };
const jRest = await (await post("/api/parceiros/cadastro", cadastroRest)).json();
checar("cadastro restaurante → tipo Restaurante (fluxo de voucher mantido)", jRest.tipo === "Restaurante" && !!jRest.codigo, JSON.stringify(jRest));
db.prepare("UPDATE parceiros_indicadores SET status='ativo' WHERE codigo=?").run(jRest.codigo);
const vitrine = await (await get("/api/parceiros/vitrine")).json();
const cartao = (vitrine.parceiros || []).find(p => p.codigo === jRest.codigo);
checar("vitrine exibe grafia corrigida sem mudar o banco",
  cartao && cartao.nome === "Hamburgueria Na Chapa" && cartao.descricao === "Hambúrgueres artesanais. Qualidade de excelência." &&
  db.prepare("SELECT nome FROM parceiros_indicadores WHERE codigo=?").get(jRest.codigo).nome === "Hambúrgueria Na chapa",
  JSON.stringify(cartao));

const rManual = await post("/api/admin/reservas",
  { plano: "adventure", data: hoje, hora: 8, pax: 2, nome: "Cliente Manual", telefone: "24999990003", indicado_por: jPousada.codigo },
  { "x-admin-key": "chave-de-teste-local" });
const jManual = await rManual.json();
checar("reserva manual gera código TA-XXXX e comissão da pousada R$ 20",
  rManual.status === 200 && /^TA-\d{4,6}$/.test(jManual.codigo || "") && jManual.comissao_valor === 20,
  rManual.status + " " + JSON.stringify(jManual));

const usar = (parceiro, reserva) => post("/api/vouchers", { parceiro, reserva });
checar("voucher na pousada → 422 (nunca pousada)", (await usar(jPousada.codigo, jManual.codigo)).status === 422);
const rUso = await usar(jRest.codigo, String(jManual.codigo).toLowerCase());
const jUso = await rUso.json();
checar("reserva manual TA-XXXX resgata voucher no restaurante (R$ 120, 2 pessoas)",
  rUso.status === 201 && /^V-[A-Z2-7]{6}$/.test(jUso.numero || "") && jUso.valor === 120 && jUso.pessoas === 2,
  rUso.status + " " + JSON.stringify(jUso));
const jUso2 = await (await usar(jRest.codigo, jManual.codigo.replace("-", " "))).json();
checar("resgate repetido da manual devolve o mesmo número", jUso2.repetido === true && jUso2.numero === jUso.numero, JSON.stringify(jUso2));
checar("número solto sem TA não vira código → 422", (await usar(jRest.codigo, jManual.codigo.replace("TA-", ""))).status === 422);
checar("TA com zero à esquerda → 422", (await usar(jRest.codigo, "TA-0123")).status === 422);
checar("código do site incompleto → 422", (await usar(jRest.codigo, "TA-ABCD-EFG")).status === 422);

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.\n`);
process.exit(falhas ? 1 : 0);
