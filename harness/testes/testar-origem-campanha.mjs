// P1.1 da auditoria de 25/11: origem da visita com ?fonte=, utm_* e fbclid, com e sem referrer.
// Lê Origem.daUrl direto do site/app.js (função pura) — não precisa do servidor. Uso: node testes/testar-origem-campanha.mjs
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "site", "app.js"), "utf8");
const ini = app.indexOf("const Origem = {");
const fim = app.indexOf("\n};\n", ini) + 3;
const Origem = new Function(app.slice(ini, fim) + "\nreturn Origem;")();

let falhas = 0, total = 0;
const checar = (nome, ok, detalhe = "") => { total++; if (!ok) falhas++; console.log((ok ? "OK    " : "FALHA ") + nome + (ok ? "" : "  →  " + detalhe)); };
const ver = (nome, busca, ref, ua, origem, campanha) => {
  const r = Origem.daUrl(busca, ref, ua);
  checar(nome, r.origem === origem && r.campanha === campanha, JSON.stringify(r));
  return r;
};
const IG_UA = "Mozilla/5.0 (iPhone) Instagram 300.0.0";
ver("OC ?fonte=ig-reel-nov → link:ig-reel-nov", "?fonte=ig-reel-nov", "", "", "link:ig-reel-nov", true);
ver("OC ?fonte= vale mais que o referrer", "?fonte=ig-bio", "https://www.google.com/", "", "link:ig-bio", true);
const u = ver("OC utm_source=instagram → instagram", "?utm_source=instagram&utm_medium=social&utm_campaign=verao", "", "", "instagram", true);
checar("OC utm: detalhe = fonte/meio/campanha", u.detalhe === "instagram/social/verao", u.detalhe);
ver("OC utm_source=ig → instagram", "?utm_source=ig", "", "", "instagram", true);
ver("OC utm_source=facebook → facebook", "?utm_source=facebook", "", "", "facebook", true);
ver("OC utm_source=google → google", "?utm_source=google&utm_medium=cpc", "", "", "google", true);
ver("OC utm_source desconhecido → link:utm-<fonte>", "?utm_source=newsletter", "", "", "link:utm-newsletter", true);
ver("OC utm com caracteres estranhos é limpo", "?utm_source=<script>", "", "", "link:utm-script", true);
ver("OC fbclid sem referrer, app do Instagram → instagram", "?fbclid=abc", "", IG_UA, "instagram", true);
ver("OC fbclid sem referrer, outro navegador → facebook", "?fbclid=abc", "", "Mozilla/5.0 Chrome", "facebook", true);
ver("OC sem nada, app do Instagram (sem referrer) → instagram", "", "", IG_UA, "instagram", false);
ver("OC referrer do Instagram → instagram", "", "https://l.instagram.com/", "", "instagram", false);
ver("OC referrer do Google → google", "", "https://www.google.com.br/", "", "google", false);
ver("OC sem nada → direto", "", "", "Mozilla/5.0 Chrome", "direto", false);

// Regra de prevalência (detectar): a primeira origem fica, menos quando era "direto" e chega um clique marcado.
const loja = {};
globalThis.localStorage = { getItem: k => loja[k] ?? null, setItem: (k, v) => { loja[k] = String(v); } };
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 Chrome" }, configurable: true });
const visita = (busca, ref = "") => { globalThis.location = { search: busca }; globalThis.document = { referrer: ref }; return Origem.detectar().origem; };
checar("OC 1ª visita direta grava direto", visita("") === "direto");
checar("OC depois, clique com ?fonte= passa por cima de direto", visita("?fonte=ig-reel-nov") === "link:ig-reel-nov");
checar("OC depois, outro clique marcado NÃO troca a origem (primeira vale)", visita("?utm_source=google") === "link:ig-reel-nov");
checar("OC volta direto: continua a origem gravada", visita("") === "link:ig-reel-nov");

console.log(`\n${total - falhas}/${total} verificações passaram.` + (falhas ? ` — ${falhas} FALHA(S).` : ""));
process.exit(falhas ? 1 : 0);
