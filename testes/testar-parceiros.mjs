// Parceiros por QR (17/11/2026): cadastro público com 2 fotos, painel (listar, foto, aprovar/recusar) e QR /p/<código>.
// Uso:  node testes/testar-parceiros.mjs      (wrangler pages dev em http://127.0.0.1:8788, como o testar-api.mjs)
import { checar, resumo, BASE, iniciarServidorDeCertificados, criarJwtAccess } from "./lib-testes.mjs";
await iniciarServidorDeCertificados();

const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(2000);
const nome = "Pousada Teste " + Math.random().toString(36).slice(2, 7);
const corpo = { nome, tipo: "Pousada", responsavel: "Ana", whatsapp: "(24) 99207-3621", instagram: "@pousadateste", descricao: "Teste", foto1: FOTO, foto2: FOTO };
let ip = 40;
const post = (caminho, c, extra = {}) => fetch(BASE + caminho, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": "10.77.0." + (ip++), ...extra }, body: JSON.stringify(c) });
const adm = { "Cf-Access-Jwt-Assertion": criarJwtAccess(), origin: BASE, "content-type": "application/json" };

console.log(`\nTestando parceiros por QR em ${BASE}\n`);

const r1 = await post("/api/parceiros/cadastro", corpo);
checar("PQ cadastro válido → 201", r1.status === 201, r1.status);
const r2 = await post("/api/parceiros/cadastro", corpo, { "cf-connecting-ip": "10.77.0.200" });
const j2 = await r2.json();
checar("PQ mesmo nome + WhatsApp em 24 h → devolve o existente (sem outro código)", r2.status === 200 && j2.repetido === true, r2.status);
checar("PQ Origin de fora → 403", (await post("/api/parceiros/cadastro", corpo, { origin: "https://evil.example" })).status === 403);
checar("PQ sem a segunda foto → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "b", foto2: "" })).status === 422);
checar("PQ foto SVG (não é JPEG/WebP) → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "c", foto1: "data:image/svg+xml;base64,PHN2Zz4=" })).status === 422);
checar("PQ WhatsApp inválido → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "d", whatsapp: "123" })).status === 422);
checar("PQ tipo fora da lista → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "e", tipo: "Hacker" })).status === 422);
checar("PQ foto acima de 330 mil caracteres → 413/422", [413, 422].includes((await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "f", foto1: FOTO + "A".repeat(340000) })).status));

checar("PQ /api/admin/parceiros sem JWT → 403", (await fetch(BASE + "/api/admin/parceiros")).status === 403);
const lista = await (await fetch(BASE + "/api/admin/parceiros", { headers: adm })).json();
const p = (lista.parceiros || []).find(x => x.nome === nome);
checar("PQ painel lista o parceiro como pendente, com código de 8 letras/números", !!p && p.status === "pendente" && /^[a-z2-7]{8}$/.test(p.codigo), JSON.stringify(p));
checar("PQ lista do painel não traz o conteúdo das fotos", !!p && !("foto1" in p) && !("foto2" in p));
const f1 = await fetch(BASE + `/api/admin/parceiros/${p.id}/foto/1`, { headers: adm });
checar("PQ foto 1 só pelo painel (200, image/jpeg)", f1.status === 200 && f1.headers.get("content-type") === "image/jpeg", f1.status); await f1.arrayBuffer();
checar("PQ foto sem JWT → 403", (await fetch(BASE + `/api/admin/parceiros/${p.id}/foto/1`)).status === 403);
checar("PQ foto 3 não existe → 404", (await fetch(BASE + `/api/admin/parceiros/${p.id}/foto/3`, { headers: adm })).status === 404);

const q1 = await fetch(BASE + "/p/" + p.codigo, { redirect: "manual" }); await q1.arrayBuffer();
checar("PQ QR do parceiro → 302 para /?fonte=parceiro-<código>", q1.status === 302 && new URL(q1.headers.get("location"), BASE).search === "?fonte=parceiro-" + p.codigo, q1.headers.get("location"));
const apos = await (await fetch(BASE + "/api/admin/parceiros", { headers: adm })).json();
checar("PQ escaneamento contado", apos.parceiros.find(x => x.id === p.id).escaneamentos === 1);

const a = await fetch(BASE + "/api/admin/parceiros/" + p.id, { method: "PATCH", headers: adm, body: JSON.stringify({ status: "ativo" }) });
checar("PQ aprovar → 200", a.status === 200, a.status);
checar("PQ status inválido → 422", (await fetch(BASE + "/api/admin/parceiros/" + p.id, { method: "PATCH", headers: adm, body: JSON.stringify({ status: "x" }) })).status === 422);
checar("PQ PATCH sem Origin do site → 403", (await fetch(BASE + "/api/admin/parceiros/" + p.id, { method: "PATCH", headers: { ...adm, origin: "https://evil.example" }, body: JSON.stringify({ status: "ativo" }) })).status === 403);
await fetch(BASE + "/api/admin/parceiros/" + p.id, { method: "PATCH", headers: adm, body: JSON.stringify({ status: "recusado" }) });
const q2 = await fetch(BASE + "/p/" + p.codigo, { redirect: "manual" }); await q2.arrayBuffer();
checar("PQ parceiro recusado → QR vai para a home sem fonte", q2.status === 302 && !(q2.headers.get("location") || "").includes("fonte"), q2.headers.get("location"));

const pg = await fetch(BASE + "/parceiro"); const doc = await pg.text();
checar("PQ /parceiro: noindex, 2 campos de foto, sem inline script", pg.status === 200 && /noindex/.test(pg.headers.get("x-robots-tag") || "") && doc.includes('name="foto1"') && doc.includes('name="foto2"') && !/<script(?![^>]*\bsrc=)/i.test(doc));
const painel = await (await fetch(BASE + "/admin", { headers: adm })).text();
checar("PQ painel tem a aba Parceiros e a biblioteca de QR", painel.includes('data-aba="parceiros"') && painel.includes("/vendor/qrcode-generator-0.14.0.js"));

resumo();
