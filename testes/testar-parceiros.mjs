// Parceiros por QR (17/11/2026): cadastro público com 2 fotos, painel (listar, foto, aprovar/recusar) e QR /p/<código>.
// Uso:  node testes/testar-parceiros.mjs      (wrangler pages dev em http://127.0.0.1:8788, como o testar-api.mjs)
import { checar, resumo, BASE, iniciarServidorDeCertificados, criarJwtAccess, exec, sql, hojeSP, somaDias } from "./lib-testes.mjs";
await iniciarServidorDeCertificados();

const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(2000);
const nome = "Pousada Teste " + Math.random().toString(36).slice(2, 7);
const termo = await (await fetch(BASE + "/api/parceiros/termo")).json();
const corpo = { nome, tipo: "Pousada", responsavel: "Ana", whatsapp: "(24) 99207-3621", instagram: "@pousadateste", descricao: "Teste", foto1: FOTO, foto2: FOTO,
  pix: "ana@exemplo.com", aceiteTermo: true, termoVersao: termo.versao };
let ip = 40;
const post = (caminho, c, extra = {}) => fetch(BASE + caminho, { method: "POST", redirect: "manual", headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": "10.77.0." + (ip++), ...extra }, body: JSON.stringify(c) });
const adm = { "Cf-Access-Jwt-Assertion": criarJwtAccess(), origin: BASE, "content-type": "application/json" };

console.log(`\nTestando parceiros por QR em ${BASE}\n`);

checar("PT termo do parceiro: versão, hash e 10 seções (inclui o repasse diário às 19h)", termo.ok && /^parceiro-v\d+$/.test(termo.versao) && /^[0-9a-f]{64}$/.test(termo.hash) && termo.secoes.length === 10 && JSON.stringify(termo.secoes).includes("19h"));
checar("PT cadastro sem aceitar o termo → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "t1", aceiteTermo: false })).status === 422);
checar("PT cadastro com versão antiga do termo → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "t2", termoVersao: "parceiro-v0" })).status === 422);
checar("PT cadastro sem chave Pix → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "t3", pix: "" })).status === 422);
checar("PT chave Pix inválida → 422", (await post("/api/parceiros/cadastro", { ...corpo, nome: nome + "t4", pix: "abc" })).status === 422);
// 25/11/2026: Barqueiro — mesmo formato do Vendedor (uma foto, sem responsável, só QR de indicação).
{
  const rb = await post("/api/parceiros/cadastro", { ...corpo, nome: nome + " barqueiro", tipo: "Barqueiro", responsavel: "", foto2: "" });
  const jb = await rb.json();
  checar("PB cadastro de Barqueiro com uma foto só → 201 e código", rb.status === 201 && /^[a-z2-7]{8}$/.test(jb.codigo || ""), rb.status + " " + JSON.stringify(jb));
  const pubB = await fetch(BASE + "/api/parceiros/publico?c=" + (jb.codigo || ""));
  checar("PB Barqueiro não tem página de voucher de balcão (público → 404)", pubB.status === 404, pubB.status);
  const rn = await post("/api/parceiros/cadastro", { ...corpo, nome: nome + " sem foto2", foto2: "" });
  checar("PB negócio (Pousada) continua exigindo as duas fotos → 422", rn.status === 422, rn.status);
}
const r1 = await post("/api/parceiros/cadastro", corpo);
const j1 = await r1.json();
checar("PQ cadastro válido → 201", r1.status === 201, r1.status);
checar("PQ cadastro devolve o código e o link secreto do painel (token de 48 hex)", /^[a-z2-7]{8}$/.test(j1.codigo || "") && /^[0-9a-f]{48}$/.test(j1.token || ""), JSON.stringify(j1));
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


// ---------- voucher no parceiro e painel do parceiro (18/11/2026) ----------
const painelP = t => fetch(BASE + "/api/parceiro/painel", { headers: t ? { "x-parceiro-token": t } : {} });
checar("PV painel sem token → 403", (await painelP("")).status === 403);
checar("PV painel com token inventado → 403", (await painelP("0".repeat(48))).status === 403);
const hash = sql("SELECT token_hash FROM parceiros_indicadores WHERE codigo = ?", j1.codigo)[0]?.token_hash || "";
const reg = sql("SELECT pix_chave, termo_versao, termo_hash, termo_aceito_em FROM parceiros_indicadores WHERE codigo = ?", j1.codigo)[0] || {};
checar("PT aceite gravado: Pix, versão, hash do texto e hora", reg.pix_chave === "ana@exemplo.com" && reg.termo_versao === termo.versao && reg.termo_hash === termo.hash && !!reg.termo_aceito_em, JSON.stringify(reg));
checar("PV no banco fica só o hash do token (não o token)", hash.length === 64 && hash !== j1.token);
// novo parceiro (o primeiro foi recusado acima) para o fluxo do voucher
const nome2 = "Restaurante Teste " + Math.random().toString(36).slice(2, 7);
const rc = await post("/api/parceiros/cadastro", { ...corpo, nome: nome2, tipo: "Restaurante", whatsapp: "(24) 99207-36" + String(10 + Math.floor(Math.random() * 89)) });
const jc = await rc.json();
const pn = await painelP(jc.token); const jp = await pn.json();
checar("PV painel abre com o link do cadastro, mostra pendente e 0 vouchers", pn.status === 200 && jp.parceiro.nome === nome2 && jp.parceiro.status === "pendente" && jp.totais.quantidade === 0, pn.status);
const pub = await (await fetch(BASE + "/api/parceiros/publico?c=" + jc.codigo)).json();
checar("PV página pública do voucher: nome do parceiro e ainda não ativo", pub.ok && pub.nome === nome2 && pub.ativo === false);
checar("PV foto pública de parceiro pendente → 404", (await fetch(BASE + "/api/parceiros/publico/foto?c=" + jc.codigo + "&n=1")).status === 404);
// reserva de hoje, confirmada, do Adventure (2 pagantes → voucher R$ 120)
const hoje = hojeSP(), cod = "TA-VCHR-" + ["A", "B", "C", "D"].map(() => "ABCDEFGHJKLMNPQRSTUVWXYZ234567"[Math.floor(Math.random() * 30)]).join("");
const idr = "teste-voucher-" + Math.random().toString(36).slice(2, 10);
exec(`INSERT INTO reservas (id, codigo, criado_em, plano, data, hora, pax, nome, telefone, total, voucher, status, canal, adultos, criancas) VALUES ('${idr}', '${cod}', '${new Date().toISOString()}', 'adventure', '${hoje}', 9, 3, 'Teste Voucher', '24999990000', 300, 120, 'confirmada', 'teste', 2, 1)`);
const usar = (parceiro, reserva) => post("/api/vouchers", { parceiro, reserva });
const v0 = await usar(jc.codigo, cod);
checar("PV voucher em parceiro pendente → 409", v0.status === 409, v0.status);
await fetch(BASE + "/api/admin/parceiros/" + sql("SELECT id FROM parceiros_indicadores WHERE codigo = ?", jc.codigo)[0].id, { method: "PATCH", headers: adm, body: JSON.stringify({ status: "ativo" }) });
checar("PV foto pública depois de aprovado → 200", (await fetch(BASE + "/api/parceiros/publico/foto?c=" + jc.codigo + "&n=1")).status === 200);
checar("PV código de reserva malformado → 422", (await usar(jc.codigo, "abc")).status === 422);
checar("PV reserva inexistente → 404", (await usar(jc.codigo, "TA-ZZZZ-ZZZZ")).status === 404);
const v1 = await usar(jc.codigo, cod.toLowerCase().replace(/-/g, " ")); const jv1 = await v1.json();
checar("PV voucher confirmado: número V-XXXXXX, 2 pessoas, R$ 120 (aceita o código em minúsculas e sem traço)", v1.status === 201 && /^V-[A-Z2-7]{6}$/.test(jv1.numero) && jv1.pessoas === 2 && jv1.valor === 120, JSON.stringify(jv1));
const v2 = await usar(jc.codigo, cod); const jv2 = await v2.json();
checar("PV repetir no mesmo parceiro devolve o mesmo número", v2.status === 200 && jv2.repetido && jv2.numero === jv1.numero);
const v3 = await usar(p.codigo, cod);
checar("PV mesma reserva em outro parceiro → recusado (409 ou 404 se o outro não está ativo)", [404, 409].includes(v3.status), v3.status);
const jp2 = await (await painelP(jc.token)).json();
checar("PV painel do parceiro mostra o voucher e os totais", jp2.totais.quantidade === 1 && jp2.totais.valor === 120 && jp2.vouchers[0].numero === jv1.numero);
const lv = await (await fetch(BASE + "/api/admin/vouchers", { headers: adm })).json();
checar("PV painel da equipe lista o voucher com o parceiro", lv.vouchers.some(v => v.numero === jv1.numero && v.parceiro === nome2));
// reserva de outro dia e reserva sem voucher
const cod2 = cod.replace("TA-VCHR", "TA-VCHS"), cod3 = cod.replace("TA-VCHR", "TA-VCHT");
exec(`INSERT INTO reservas (id, codigo, criado_em, plano, data, hora, pax, nome, telefone, total, voucher, status, canal, adultos, criancas) VALUES ('${idr}-2', '${cod2}', '${new Date().toISOString()}', 'adventure', '${somaDias(hoje, 1)}', 9, 1, 'Teste', '24999990000', 150, 60, 'confirmada', 'teste', 1, 0)`);
exec(`INSERT INTO reservas (id, codigo, criado_em, plano, data, hora, pax, nome, telefone, total, voucher, status, canal, adultos, criancas) VALUES ('${idr}-3', '${cod3}', '${new Date().toISOString()}', 'essencial', '${hoje}', 9, 1, 'Teste', '24999990000', 80, 0, 'confirmada', 'teste', 1, 0)`);
checar("PV reserva de outro dia → 409 (vale no dia do passeio)", (await usar(jc.codigo, cod2)).status === 409);
checar("PV reserva do Essencial (sem voucher) → 422", (await usar(jc.codigo, cod3)).status === 422);
const nl = await (await fetch(BASE + "/api/admin/parceiros/" + sql("SELECT id FROM parceiros_indicadores WHERE codigo = ?", jc.codigo)[0].id + "/novo-link", { method: "POST", headers: adm, body: "{}" })).json();
checar("PV novo link: o antigo para de funcionar e o novo abre o painel", (await painelP(jc.token)).status === 403 && (await painelP(nl.token)).status === 200);
const pgv = await fetch(BASE + "/v/" + jc.codigo); const docv = await pgv.text();
checar("PV /v/<código> → página do voucher, noindex", pgv.status === 200 && /noindex/.test(pgv.headers.get("x-robots-tag") || "") && docv.includes('id="vForm"'));
const pgp = await fetch(BASE + "/painel-parceiro"); const docp = await pgp.text();
checar("PV /painel-parceiro → página do painel, noindex, sem cache", pgp.status === 200 && /noindex/.test(pgp.headers.get("x-robots-tag") || "") && /no-store/.test(pgp.headers.get("cache-control") || "") && docp.includes('id="pQrs"'));
exec(`DELETE FROM vouchers_parceiro WHERE reserva_codigo IN ('${cod}','${cod2}','${cod3}')`);
exec(`DELETE FROM reservas WHERE id LIKE 'teste-voucher-%'`);

resumo();
