// Liga o pagamento online (Asaas: Pix ou cartão de crédito, 100% do valor) no site publicado — 24/11/2026.
//
// Uso, no Terminal, na pasta do projeto:   node scripts/ligar-asaas.mjs
//
// 1. Pede a chave de API do Asaas (Asaas → Integrações → Chave de API). A digitação não aparece na tela.
// 2. Gera um token aleatório para o aviso de pagamento (webhook) e mostra na tela — ele vai no painel do Asaas.
// 3. Grava no Cloudflare Pages (produção): ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, ASAAS_API_URL e PAGAMENTO_ONLINE=1.
// A chave não é escrita em arquivo nenhum. Depois de rodar, é preciso publicar o site de novo para valer.
//
//   Padrão: SANDBOX (ambiente de testes do Asaas, chave $aact_hmlg_…).
//   --producao  usa o Asaas oficial (https://api.asaas.com), chave $aact_prod_…
//   --desligar  grava PAGAMENTO_ONLINE=0 (o site volta a mandar o pedido pelo WhatsApp).
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import readline from "node:readline";

const PROJETO = "trindade-adventure";
const sandbox = !process.argv.includes("--producao");
const URL_API = sandbox ? "https://api-sandbox.asaas.com" : "https://api.asaas.com";

function gravar(nome, valor) {
  const r = spawnSync("npx", ["wrangler", "pages", "secret", "put", nome, "--project-name", PROJETO], {
    input: valor, stdio: ["pipe", "inherit", "inherit"]
  });
  if (r.status !== 0) { console.error(`\nNão deu para gravar ${nome}. Confira se o wrangler está logado (npx wrangler login).`); process.exit(1); }
}

function perguntarEscondido(texto) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => { if (s.includes(texto)) rl.output.write(s); };
    rl.question(texto, v => { rl.close(); process.stdout.write("\n"); resolve(v.trim()); });
  });
}

if (process.argv.includes("--desligar")) {
  gravar("PAGAMENTO_ONLINE", "0");
  console.log("\nPagamento online desligado. Publique o site de novo para valer.");
  process.exit(0);
}

console.log(`Ligar o pagamento do Asaas (${sandbox ? "SANDBOX, testes" : "OFICIAL"}) no site.\n`);
const chave = await perguntarEscondido("Cole a chave de API do Asaas e aperte Enter: ");
if (!/^\$?aact_/.test(chave) || chave.length < 30) {
  console.error("Isso não parece uma chave de API do Asaas (ela começa com $aact_). Nada foi gravado.");
  process.exit(1);
}
const token = randomBytes(24).toString("hex");

gravar("ASAAS_API_KEY", chave);
gravar("ASAAS_WEBHOOK_TOKEN", token);
gravar("ASAAS_API_URL", URL_API);
gravar("PAGAMENTO_ONLINE", "1");

console.log(`
Pronto. Agora, no painel do Asaas (Integrações → Webhooks → Adicionar):
  URL:            https://trindadeadventury.com.br/api/asaas/webhook
  Token de acesso: ${token}
  Eventos:        Checkout pago (CHECKOUT_PAID) e Cobrança recebida/confirmada (PAYMENT_RECEIVED, PAYMENT_CONFIRMED)
  (no sandbox, cadastre o webhook no painel do sandbox: https://sandbox.asaas.com)
  Versão da API:  v3   ·   Fila de sincronização: ativada

Depois avise o Claude para publicar o site de novo — só aí o pagamento passa a valer.`);
