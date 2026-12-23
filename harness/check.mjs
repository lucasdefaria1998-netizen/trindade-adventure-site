#!/usr/bin/env node
// Harness do Trindade Adventure — checagens estáticas, sem rede e sem dependências.
// Uso: node harness/check.mjs   (a partir da raiz do repositório)
// Sai com código != 0 se qualquer checagem falhar, com mensagem clara do que quebrou.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = join(RAIZ, "site");
let falhas = 0, total = 0;
function checar(nome, ok, detalhe) {
  total++;
  if (!ok) { falhas++; console.log(`FALHA ${nome}${detalhe ? "  →  " + detalhe : ""}`); }
  else console.log(`OK    ${nome}`);
}
const ler = p => readFileSync(join(SITE, p), "utf8");
const appJs = ler("app.js"), workerJs = ler("_worker.js"), indexHtml = ler("index.html"), sitemap = ler("sitemap.xml"), adminHtml = ler("admin.html");

// ---------- 1. Sintaxe dos JS ----------
for (const f of ["app.js", "app.min.js", "_worker.js", "boot.js", "motion.js", "parceiro.js", "painel-parceiro.js", "voucher.js", "admin-entrar.js"]) {
  try { execFileSync(process.execPath, ["--check", join(SITE, f)], { stdio: "pipe" }); checar(`sintaxe site/${f}`, true); }
  catch (e) { checar(`sintaxe site/${f}`, false, String(e.stderr || e.message).slice(0, 200)); }
}

// ---------- 2. PLANOS app.js × _worker.js ----------
function planosDoApp() {
  const bloco = appJs.slice(appJs.indexOf("const PLANOS = ["), appJs.indexOf("\n];", appJs.indexOf("const PLANOS = [")));
  const planos = {};
  for (const m of bloco.matchAll(/\{ id:"([^"]+)"([^}]*)\}/g)) {
    const corpo = m[2];
    const num = k => { const r = new RegExp(k + ":\\s*([0-9.]+)").exec(corpo); return r ? Number(r[1]) : null; };
    const hor = /horarios:\s*(\[[^\]]*\]|null)/.exec(corpo);
    planos[m[1]] = { preco: num("preco"), voucher: num("voucher"), duracaoMin: num("duracaoMin"),
      horarios: hor ? hor[1].replace(/\s/g, "") : null,
      soWhatsApp: /soWhatsApp:true/.test(corpo), encontro: (/encontro:"([^"]+)"/.exec(corpo) || [])[1] || null };
  }
  return planos;
}
function planosDoWorker() {
  const ini = workerJs.indexOf("const PLANOS = {");
  const bloco = workerJs.slice(ini, workerJs.indexOf("\n};", ini));
  const planos = {};
  for (const m of bloco.matchAll(/^\s+(?:"([^"]+)"|(\w+)):\s*\{([^}]*)\}/gm)) {
    const corpo = m[3];
    const num = k => { const r = new RegExp(k + ":\\s*([0-9.]+)").exec(corpo); return r ? Number(r[1]) : null; };
    const hor = /horarios:\s*(\[[^\]]*\]|null)/.exec(corpo);
    planos[m[1] || m[2]] = { preco: num("preco"), voucher: num("voucher"), duracaoMin: num("duracaoMin"),
      horarios: hor ? hor[1].replace(/\s/g, "") : null, somentePainel: /somentePainel:\s*true/.test(corpo) };
  }
  return planos;
}
const PA = planosDoApp(), PW = planosDoWorker();
checar("PLANOS lidos dos dois arquivos", Object.keys(PA).length >= 6 && Object.keys(PW).length >= 6,
  `app=${Object.keys(PA)} worker=${Object.keys(PW)}`);
for (const id of Object.keys(PA)) {
  if (PA[id].soWhatsApp) continue; // City tour: sem agenda, fora do worker de propósito
  if (!PW[id]) { checar(`plano ${id} existe no _worker.js`, false, "está no app.js mas a reserva não fecha (worker não conhece)"); continue; }
  for (const campo of ["preco", "voucher", "duracaoMin", "horarios"])
    checar(`plano ${id} ${campo} app=${PA[id][campo]} worker=${PW[id][campo]}`,
      String(PA[id][campo]) === String(PW[id][campo]), "divergência app.js × _worker.js");
}
for (const id of Object.keys(PW))
  if (!PW[id].somentePainel && !PA[id]) checar(`plano ${id} existe no app.js`, false, "worker conhece mas o front não mostra");

// ---------- 3. Todo plano público tem card + página + meta + sitemap ----------
const cfg = JSON.parse(/id="site-config">([\s\S]*?)<\/script>/.exec(indexHtml)[1]);
for (const id of Object.keys(PW)) {
  if (PW[id].somentePainel) continue;
  checar(`card do plano ${id}`, indexHtml.includes(`id="card-${id}"`));
  checar(`página /passeios/${id} no site-config`, !!cfg.paginas[`/passeios/${id}`]);
  checar(`painel roteiro-${id}`, indexHtml.includes(`id="roteiro-${id}"`));
  checar(`sitemap /passeios/${id}`, sitemap.includes(`/passeios/${id}</loc>`));
}

// ---------- 4. Voucher: só Adventure e Boat, nunca pousada ----------
for (const [fonte, planos] of [["app.js", PA], ["_worker.js", PW]])
  for (const [id, p] of Object.entries(planos))
    if (p.voucher > 0) checar(`voucher em ${fonte} só adventure/boat (${id})`, ["adventure", "boat"].includes(id));
for (const linha of indexHtml.split("\n")) {
  if (/voucher/i.test(linha) && /pousada/i.test(linha) && !/não|nunca|sem voucher|data-rota|id=|<!--/i.test(linha))
    checar("voucher nunca associado a pousada", false, linha.trim().slice(0, 160));
}
checar("voucher nunca associado a pousada (varredura)", true);
for (const id of ["galhetas", "praia-do-sono"]) {
  const ini = indexHtml.indexOf(`id="roteiro-${id}"`);
  const painel = ini >= 0 ? indexHtml.slice(ini, ini + 9000) : "";
  checar(`painel ${id} sem menção a voucher`, ini >= 0 && !/voucher/i.test(painel));
}

// ---------- 5. Pontos de encontro ----------
for (const id of ["boat", "galhetas", "praia-do-sono"]) {
  checar(`encontro ${id} = Praia do Rancho (app.js)`, /Praia do Rancho/.test(PA[id]?.encontro || ""), PA[id]?.encontro);
  const ini = indexHtml.indexOf(`id="roteiro-${id}"`);
  const painel = ini >= 0 ? indexHtml.slice(ini, ini + 14000) : "";
  checar(`painel ${id} encontro na Praia do Rancho`, painel.includes("Praia do Rancho"));
}
for (const id of ["essencial", "adventure", "diversao"]) {
  const ini = indexHtml.indexOf(`id="roteiro-${id}"`);
  const painel = ini >= 0 ? indexHtml.slice(ini, ini + 14000) : "";
  checar(`painel ${id} (trilha) encontro na Praia do Meio`, painel.includes("Praia do Meio"));
}

// ---------- 6. Links internos e assets existentes ----------
const refs = new Set();
for (const m of indexHtml.matchAll(/(?:href|src)="(\/[^"#?]*)[^"]*"/g)) refs.add(m[1]);
for (const m of indexHtml.matchAll(/srcset="([^"]+)"/g))
  for (const parte of m[1].split(",")) { const u = parte.trim().split(/\s+/)[0]; if (u.startsWith("/")) refs.add(u); }
let refsOk = 0;
for (const ref of refs) {
  if (ref.startsWith("/assets/") || /\.(js|css|html|xml|json|svg|ico|png|webp|jpg|mp4)$/.test(ref)) {
    if (existsSync(join(SITE, ref))) refsOk++;
    else checar(`asset existe: ${ref}`, false, "referenciado no index.html mas não está em site/");
  } else if (ref.startsWith("/passeios/") || ref === "/" || ref.startsWith("/reservar") || cfg.paginas[ref]) refsOk++;
  else if (!ref.startsWith("/p/") && !ref.startsWith("/v/") && !ref.startsWith("/api/")
    && !ref.startsWith("/cdn-cgi/") && !["/parceiro", "/painel-parceiro", "/admin", "/admin-entrar"].includes(ref))
    checar(`link interno conhecido: ${ref}`, !!cfg.paginas[ref], "rota fora do site-config");
}
checar(`referências internas conferidas (${refsOk})`, refsOk > 50);

// ---------- 7. Varredura básica de segredos ----------
const padroes = [
  [/ghp_[A-Za-z0-9]{20,}/, "token GitHub"], [/github_pat_[A-Za-z0-9_]{20,}/, "token GitHub"],
  [/AKIA[0-9A-Z]{16}/, "chave AWS"], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "chave privada"],
  [/sk-[A-Za-z0-9]{20,}/, "chave sk-"],
  [/(?:api[_-]?key|secret|token|senha|password)\s*[:=]\s*["'][A-Za-z0-9_\-]{24,}["']/i, "segredo literal"],
];
const permitidos = /teste|dummy|example|exemplo|1x0000000000000000000000000000000AA|XXXX/i;
function varrer(dir) {
  for (const nome of readdirSync(dir)) {
    if (["node_modules", ".wrangler", ".git", "assets", "vendor"].includes(nome)) continue;
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) { varrer(caminho); continue; }
    if (!/\.(js|mjs|html|json|toml|md|xml|txt|sql)$/.test(nome) || nome === "check.mjs") continue;
    const texto = readFileSync(caminho, "utf8");
    for (const [re, rotulo] of padroes)
      for (const m of texto.matchAll(new RegExp(re, "gi")))
        if (!permitidos.test(m[0])) checar(`segredo (${rotulo}) em ${caminho.replace(RAIZ + "/", "")}`, false, m[0].slice(0, 40) + "…");
  }
}
varrer(SITE); varrer(join(RAIZ, "harness"));
checar("varredura de segredos concluída", true);

// ---------- 8. Monitoramento de indicação (22/12/2026) ----------
checar("comissão inclui pousada e restaurante ativos (ehComissionado)", /ehComissionado = tipo => ehPessoa\(tipo\) \|\| tipo === "Pousada" \|\| tipo === "Restaurante"/.test(workerJs));
checar("registrarIndicacao comissiona os mesmos tipos de ehComissionado", workerJs.includes("p.tipo IN ('Vendedor','Barqueiro','Guia','Pousada','Restaurante')") && workerJs.includes("p.status = 'ativo'"));
checar("mensagem WhatsApp leva linha de indicação", appJs.includes("linhaWhatsApp") && appJs.includes("Indicação: ${nome} (${codigo})"));
checar("reserva manual aceita indicado_por validado", workerJs.includes("b.indicado_por") && workerJs.includes("Parceiro indicador não encontrado"));
checar("reserva manual permite comissão já paga", workerJs.includes("b.comissao_paga === true") && workerJs.includes("INSERT OR IGNORE INTO comissoes_pagas"));
checar("painel tem campo Quem indicou?", adminHtml.includes('id="mIndicadoPor"') && adminHtml.includes("Quem indicou?"));
checar("painel tem visão diária de indicações", adminHtml.includes('id="indicacoesDia"') && workerJs.includes("/api/admin/indicacoes-dia"));
checar("scan do QR grava linha com data/hora", workerJs.includes("INSERT INTO parceiro_scans"));
checar("migração 0010 dos scans existe", existsSync(join(RAIZ, "migracoes", "0010_parceiro_scans.sql")));
checar("InfinitePay: opção Pagar agora no formulário", indexHtml.includes('value="infinitepay"') && indexHtml.includes("Pagar agora (Pix ou cartão)"));
checar("InfinitePay: webhook valida via payment_check", workerJs.includes("/api/infinitepay/webhook") && workerJs.includes('"/payment_check"'));
checar("InfinitePay: sem chave no código (só env opcional)", !/inchk_[A-Za-z0-9]/.test(workerJs + appJs) && workerJs.includes("env.INFINITEPAY_API_KEY"));
checar("reserva sem encaminhamento WhatsApp", !indexHtml.includes('value="whatsapp"') && !appJs.includes("Enviar reserva paga no WhatsApp") && !appJs.includes("pagamentoIndisponivel"));
checar("tentar pagar de novo no site", appJs.includes("/api/pagamento/novo-link") && workerJs.includes("novoLinkInfinitePay"));
checar("migração 0011 da InfinitePay existe", existsSync(join(RAIZ, "migracoes", "0011_infinitepay_cobrancas.sql")));
// ---------- 9. Correção dinheiro (22/12/2026) ----------
checar("migração 0012 (alertas/reconciliação/UNIQUE txn) existe", existsSync(join(RAIZ, "migracoes", "0012_dinheiro_alertas_reconciliacao.sql")));
checar("InfinitePay fail-closed (chave ou INFINITEPAY_ATIVO=1)", workerJs.includes('env.INFINITEPAY_ATIVO === "1"'));
checar("novo-link no portão público (Origin + rate-limit)", workerJs.includes('"/api/pagamento/novo-link": { tipos:'));
checar("estorno pendente manual explícito (nunca nada_pago com cobrança paga)", workerJs.includes("pendente_manual") && workerJs.includes("pagamento_alertas"));
checar("encontro de barco no retorno usa PLANOS_COM_BARQUEIRO", workerJs.includes("PLANOS_COM_BARQUEIRO.includes(c.plano)"));
checar("comissão por pagante (registrarIndicacao com adultos)", workerJs.includes("registrarIndicacao(env, id, b.indicacao, d.adultos)"));

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.`);
process.exit(falhas ? 1 : 0);
