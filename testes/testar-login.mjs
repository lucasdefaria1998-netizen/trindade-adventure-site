// Login do painel com usuário e senha (24/11/2026).
// Uso: node testes/testar-login.mjs  (wrangler pages dev com ADMIN_SENHA_HASH da senha de teste e SESSAO_SEGREDO)
import { checar, resumo, BASE } from "./lib-testes.mjs";
const SENHA = process.env.SENHA_TESTE || "senha-de-teste-local-123";
let ip = 80;
const entrar = (usuario, senha, extra = {}) => fetch(BASE + "/api/painel/entrar", { method: "POST", redirect: "manual",
  headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": "10.66.0." + (extra.ip || ip++) }, body: JSON.stringify({ usuario, senha }) });
console.log(`\nTestando o login do painel em ${BASE}\n`);

const semLogin = await fetch(BASE + "/admin", { redirect: "manual" }); await semLogin.arrayBuffer();
checar("PL /admin sem login → 302 para /admin/entrar", semLogin.status === 302 && (semLogin.headers.get("location") || "").endsWith("/admin/entrar"), semLogin.status);
const tela = await fetch(BASE + "/admin/entrar"); const doc = await tela.text();
checar("PL /admin/entrar → tela de login, noindex, sem cache", tela.status === 200 && doc.includes('id="formEntrar"') && /noindex/.test(tela.headers.get("x-robots-tag") || "") && /no-store/.test(tela.headers.get("cache-control") || ""));
checar("PL API do painel sem login → 403", (await fetch(BASE + "/api/admin/resumo")).status === 403);
checar("PL senha errada → 401", (await entrar("igortrindade", "errada-123")).status === 401);
checar("PL usuário errado → 401", (await entrar("outro", SENHA)).status === 401);
const bom = await entrar("IgorTrindade", SENHA); await bom.json();
const cookie = (bom.headers.get("set-cookie") || "").split(";")[0];
checar("PL usuário e senha certos → 200 com cookie HttpOnly, Secure, SameSite=Strict", bom.status === 200 && /^ta_painel=/.test(cookie) && /HttpOnly/i.test(bom.headers.get("set-cookie")) && /Secure/i.test(bom.headers.get("set-cookie")) && /SameSite=Strict/i.test(bom.headers.get("set-cookie")), bom.status);
const comCookie = { cookie };
checar("PL /admin com a sessão → 200 (painel)", (await fetch(BASE + "/admin", { headers: comCookie, redirect: "manual" })).status === 200);
checar("PL API do painel com a sessão → 200", (await fetch(BASE + "/api/admin/resumo", { headers: comCookie })).status === 200);
const adulterado = cookie.replace(/.$/, c => c === "A" ? "B" : "A");
checar("PL cookie adulterado → 403", (await fetch(BASE + "/api/admin/resumo", { headers: { cookie: adulterado } })).status === 403);
checar("PL login vindo de outro site → 403", (await fetch(BASE + "/api/painel/entrar", { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example", "cf-connecting-ip": "10.66.1.1" }, body: JSON.stringify({ usuario: "igortrindade", senha: SENHA }) })).status === 403);
let ultimo = 0;
for (let i = 0; i < 8; i++) ultimo = (await entrar("igortrindade", "chute-" + i, { ip: 250 })).status;
checar("PL muitas tentativas do mesmo IP → 429", ultimo === 429, ultimo);
const sair = await fetch(BASE + "/api/painel/sair", { method: "POST", headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": "10.66.2.1", cookie }, body: "{}" }); await sair.json();
checar("PL sair apaga o cookie (Max-Age=0)", /ta_painel=;.*Max-Age=0/i.test(sair.headers.get("set-cookie") || ""));
resumo();
