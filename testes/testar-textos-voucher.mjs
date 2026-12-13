// P0.2 da auditoria de 25/11: o voucher vale nos parceiros listados em /onde-usar-meu-voucher, NÃO em pousadas nem em "passeio de barco", e o site não promete "seguro".
// Lê os arquivos do disco (não precisa do servidor). Uso: node testes/testar-textos-voucher.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..", "site");
const TEXTO_APROVADO = "Voucher de R$ 60 para usar nos parceiros da página Onde usar meu voucher.";
// Frases permitidas que citam voucher e pousada juntos (dizem justamente que NÃO vale em pousada).
const EXCECOES = [/voucher não vale nas pousadas/i, /voucher NÃO vale em pousadas/i, /voucher não vale em pousadas/i];

let falhas = 0, total = 0;
const checar = (nome, ok, detalhe = "") => { total++; if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + nome + (ok || !detalhe ? "" : "  →  " + detalhe)); };

const arquivos = readdirSync(SITE).filter(f => /\.(html|js|json|txt|xml)$/.test(f) && !/\.min\./.test(f));
const textos = Object.fromEntries(arquivos.map(f => [f, readFileSync(join(SITE, f), "utf8")]));
const semTags = t => t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const appWorker = textos["app.js"] + textos["_worker.js"];
checar("VS app.js/_worker.js: mensagem e resumo dizem \"voucher nos parceiros\"", /de voucher nos parceiros/.test(textos["app.js"]) && /de voucher nos parceiros/.test(textos["_worker.js"]) && /Voucher parceiros/.test(textos["app.js"]));
checar("VS app.js: cartão de pousada na vitrine não diz \"Voucher vale aqui\"", /p\.tipo === "Pousada" \? "Pousada parceira"/.test(textos["app.js"]));
checar("VS app.js/_worker.js: sem \"voucher no almoço\" nas mensagens", !/voucher no almoço|Voucher almoço/.test(appWorker));
for (const [f, bruto] of Object.entries(textos)) {
  const t = semTags(bruto);
  const seguro = t.match(/seguro (do passeio|passeio|incluso|incluído)|colete salva-vidas e seguro|e seguro\b/i);
  checar(`VS ${f}: sem promessa de seguro`, !seguro, seguro && seguro[0]);
  // Frases com "voucher" (até o próximo ponto final) que citam pousada ou passeio de barco.
  // Frases só nas páginas de cliente (HTML). Nos .js, só os textos fixos abaixo (o código tem muito ruído).
  const frases = !/\.html$/.test(f) || /^(parceiro|painel-parceiro|voucher|admin|admin-entrar)\.html$/.test(f) ? [] : t.split(/(?<=[.!?])\s|\n/).filter(s => /voucher/i.test(s) && !EXCECOES.some(e => e.test(s)));
  const ruins = frases.filter(s => /pousada|passeio de barco/i.test(s) && !/"titulo"|termo do parceiro|O que é esta parceria/i.test(s));
  checar(`VS ${f}: voucher sem pousadas e sem passeio de barco`, ruins.length === 0, ruins.map(s => s.slice(0, 140)).join(" ‖ "));
  checar(`VS ${f}: sem "voucher no almoço"`, !/voucher[^.]{0,30}no almoço|Voucher almoço/i.test(t));
}

const home = textos["index.html"];
checar("VS texto aprovado do voucher aparece nos cartões e no detalhe", home.split(TEXTO_APROVADO).length - 1 >= 4);
checar("VS o site só cita os parceiros da lista: banana boat, bancas, quiosque e estacionamento ainda não aceitam (12/12)", !/oucher[^.<]{0,160}(banca de|bancas de|quiosque|estacionamento)/.test(home) && home.includes("(é só usar na hora de pagar, no dia do passeio)"));
checar("VS valor do voucher continua R$ 60 no app.js (Adventure e Boat)", /id:"adventure"[^\n]*voucher:60/.test(textos["app.js"]) && /id:"boat"[^\n]*voucher:60/.test(textos["app.js"]));
checar("VS cupom das pousadas saiu (decisão do Lucas, 25/11)", !/TRINDADE10|cupom:/.test(textos["app.js"] + textos["_worker.js"]));
checar("VS termo do parceiro sem pousada (parceiro-v2)", textos["_worker.js"].includes('TERMO_PARCEIRO_VERSAO = "parceiro-v2"') && !/restaurante, pousada ou comércio/.test(textos["_worker.js"]));
checar("VS colete salva-vidas continua citado (equipamento)", /Colete salva-vidas/.test(home));

console.log(`\n${total - falhas}/${total} verificações passaram.` + (falhas ? ` — ${falhas} FALHA(S).` : ""));
process.exit(falhas ? 1 : 0);
