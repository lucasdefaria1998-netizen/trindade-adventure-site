// Define a senha do painel (/admin) sem ela passar por arquivo, chat ou repositório.
//   node scripts/definir-senha-painel.mjs            → pede a senha (2x, sem mostrar), grava ADMIN_SENHA_HASH e um
//                                                     SESSAO_SEGREDO novo no projeto do Cloudflare Pages (produção)
//   node scripts/definir-senha-painel.mjs --so-hash  → só imprime o hash (para testes locais), não grava nada
// No Cloudflare fica apenas "pbkdf2-sha256$100000$<sal>$<hash>" — a senha em si não é guardada em lugar nenhum.
// Trocar a senha = rodar de novo. Trocar o SESSAO_SEGREDO derruba as sessões abertas (todo mundo entra de novo).
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";

const PROJETO = "trindade-adventure", ITER = 100000;
const soHash = process.argv.includes("--so-hash");

function perguntarOculto(texto) {
  return new Promise(resolve => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const escrever = rl._writeToOutput.bind(rl);
    rl._writeToOutput = s => { if (s.startsWith(texto)) escrever(s); else escrever(""); };
    rl.question(texto, r => { rl.close(); process.stdout.write("\n"); resolve(r); });
  });
}
export function hashDaSenha(senha, sal = randomBytes(16)) {
  return "pbkdf2-sha256$" + ITER + "$" + sal.toString("base64") + "$" + pbkdf2Sync(senha, sal, ITER, 32, "sha256").toString("base64");
}
function gravar(nome, valor) {
  const r = spawnSync("npx", ["wrangler", "pages", "secret", "put", nome, "--project-name", PROJETO], { input: valor + "\n", stdio: ["pipe", "inherit", "inherit"] });
  if (r.status !== 0) { console.error("Falhou ao gravar " + nome + "."); process.exit(1); }
}

if (import.meta.url === "file://" + process.argv[1]) {
  const s1 = await perguntarOculto("Nova senha do painel: ");
  if (s1.length < 10) { console.error("Use pelo menos 10 caracteres."); process.exit(1); }
  const s2 = await perguntarOculto("Repita a senha: ");
  if (s1 !== s2) { console.error("As senhas não conferem. Nada foi gravado."); process.exit(1); }
  const h = hashDaSenha(s1);
  if (soHash) { console.log(h); process.exit(0); }
  gravar("ADMIN_SENHA_HASH", h);
  gravar("SESSAO_SEGREDO", randomBytes(32).toString("base64url"));
  console.log("Pronto: senha do painel gravada no Cloudflare. Publique o site de novo para valer.");
}
