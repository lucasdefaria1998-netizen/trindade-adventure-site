// 02/12/2026: dashboard, CRM de clientes, comodidades do restaurante e microfone liberado só nos painéis.
// Uso: rodar com o servidor local (wrangler pages dev em http://127.0.0.1:8788), como testar-api.
import { checar, resumo, BASE, post, reservaValida, exec, sql, hojeSP, somaDias, iniciarServidorDeCertificados, criarJwtAccess } from "./lib-testes.mjs";

const srv = await iniciarServidorDeCertificados();
const admin = (caminho, opts = {}) => fetch(BASE + "/api/admin" + caminho, { ...opts, headers: { "content-type": "application/json", "cf-access-jwt-assertion": criarJwtAccess(), origin: BASE, ...(opts.headers || {}) } });
const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(2000);
const termo = await (await fetch(BASE + "/api/parceiros/termo")).json();
const data = somaDias(hojeSP(), 5), fone = "(24) 9" + String(Date.now()).slice(-8);

// Duas reservas do mesmo telefone = um cliente.
const r1 = await (await post("/api/reservas", { corpo: reservaValida({ data, pax: 2, telefone: fone, nome: "Cliente CRM Teste" }) })).json();
const r2 = await (await post("/api/reservas", { corpo: reservaValida({ data: somaDias(hojeSP(), 6), pax: 1, telefone: fone, nome: "Cliente CRM Teste" }) })).json();
checar("CR duas reservas criadas", r1.ok && r2.ok, JSON.stringify(r1).slice(0, 120));
exec(`UPDATE reservas SET status = 'confirmada' WHERE codigo IN ('${r1.codigo}', '${r2.codigo}')`);

const semLogin = await fetch(BASE + "/api/admin/clientes");
checar("CR clientes sem login → 401/403", semLogin.status === 401 || semLogin.status === 403, semLogin.status);
let cl = await (await admin("/clientes")).json();
const c = (cl.clientes || []).find(x => x.nome === "Cliente CRM Teste" && x.passeios === 2);
checar("CR reservas do mesmo telefone viram um cliente com 2 passeios e 3 pessoas", c && c.pessoas === 3 && c.reservas.length >= 2, JSON.stringify(c || {}).slice(0, 200));
checar("CR etapa automática: passeio marcado → fechou; recorrente", c && c.etapa === "fechou" && c.recorrente === true, c && c.etapa);
const pa = await admin("/clientes/" + encodeURIComponent(c.chave), { method: "PATCH", body: JSON.stringify({ etapa: "voltar_a_chamar", nota: "Prefere o Boat" }) });
checar("CR salvar etapa e nota → 200", pa.status === 200, pa.status);
cl = await (await admin("/clientes")).json();
const c2 = cl.clientes.find(x => x.chave === c.chave);
checar("CR etapa e nota gravadas", c2.etapa === "voltar_a_chamar" && c2.nota === "Prefere o Boat" && c2.etapaManual, JSON.stringify(c2).slice(0, 160));
checar("CR etapa inválida → 422", (await admin("/clientes/" + encodeURIComponent(c.chave), { method: "PATCH", body: JSON.stringify({ etapa: "xyz" }) })).status === 422);

const d = await (await admin("/dashboard?dias=30")).json();
checar("DB dashboard traz vendas por dia, passeios, origem e ranking", d.ok && Array.isArray(d.porDia) && d.porDia.length >= 1 && d.porPlano.length >= 1 && Array.isArray(d.porOrigem) && Array.isArray(d.parceiros), JSON.stringify(d).slice(0, 200));
checar("DB dashboard sem login → 401/403", [401, 403].includes((await fetch(BASE + "/api/admin/dashboard")).status));

// Restaurante: checks no cadastro, edição pelo painel, vitrine pública.
const cad = await (await post("/api/parceiros/cadastro", { corpo: { nome: "Restaurante Teste " + Date.now(), tipo: "Restaurante", responsavel: "Fulano", whatsapp: "(24) 99207-3621", instagram: "", descricao: "", foto1: FOTO, foto2: FOTO, pix: "rest@exemplo.com", aceiteTermo: true, termoVersao: termo.versao, comodidades: ["pe_na_areia", "banheiro", "hackeado"] } })).json();
checar("RC cadastro de restaurante com checks → 201", cad.ok && cad.token, JSON.stringify(cad).slice(0, 120));
const g = sql("SELECT id, comodidades FROM parceiros_indicadores WHERE codigo = ?", cad.codigo)[0];
checar("RC só as chaves conhecidas são gravadas", g.comodidades === "pe_na_areia,banheiro", g.comodidades);
const painel = await (await fetch(BASE + "/api/parceiro/painel", { headers: { "x-parceiro-token": cad.token } })).json();
checar("RC painel do parceiro mostra os checks", JSON.stringify(painel.parceiro.comodidades) === '["pe_na_areia","banheiro"]', JSON.stringify(painel.parceiro.comodidades));
const at = await fetch(BASE + "/api/parceiro/comodidades", { method: "POST", headers: { "content-type": "application/json", origin: BASE, "x-parceiro-token": cad.token }, body: JSON.stringify({ comodidades: ["musica_ao_vivo", "estacionamento"] }) });
checar("RC restaurante atualiza pelo painel → 200", at.status === 200, at.status);
const semToken = await fetch(BASE + "/api/parceiro/comodidades", { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ comodidades: [] }) });
checar("RC sem token → 403", semToken.status === 403, semToken.status);
await admin("/parceiros/" + g.id, { method: "PATCH", body: JSON.stringify({ status: "ativo" }) });
const vit = await (await fetch(BASE + "/api/parceiros/vitrine")).json();
const v = vit.parceiros.find(p => p.codigo === cad.codigo);
checar("RC vitrine pública mostra os checks atualizados", v && JSON.stringify(v.comodidades) === '["cadeira_guarda_sol","musica_ao_vivo","estacionamento"]'.replace('"cadeira_guarda_sol",', ""), JSON.stringify(v && v.comodidades));

const pp = (await fetch(BASE + "/painel-parceiro")).headers.get("permissions-policy") || "";
const home = (await fetch(BASE + "/")).headers.get("permissions-policy") || "";
checar("MIC microfone liberado no painel do parceiro e bloqueado no site", /microphone=\(self\)/.test(pp) && /microphone=\(\)/.test(home), pp + " | " + home);

// Custos da operação e relatório (02/12/2026)
const dia = somaDias(hojeSP(), 5);
const cu = await admin("/custos", { method: "POST", body: JSON.stringify({ data: dia, grupo: "Equipe", categoria: "Diárias", descricao: "teste", valor: "123,45" }) });
const cuj = await cu.json();
checar("FI lançar custo → 201", cu.status === 201 && cuj.id, cu.status);
checar("FI categoria inválida → 422", (await admin("/custos", { method: "POST", body: JSON.stringify({ data: dia, grupo: "Equipe", categoria: "Iate", valor: "10" }) })).status === 422);
checar("FI valor inválido → 422", (await admin("/custos", { method: "POST", body: JSON.stringify({ data: dia, grupo: "Equipe", categoria: "Diárias", valor: "-5" }) })).status === 422);
const lc = await (await admin("/custos?de=" + dia + "&ate=" + dia)).json();
checar("FI custo aparece na lista com R$ 123,45", lc.custos.some(c => c.id === cuj.id && c.valor === 123.45), JSON.stringify(lc.custos).slice(0, 160));
const rel = await (await admin("/relatorio?de=" + dia + "&ate=" + dia)).json();
checar("FI relatório soma receita e custos do dia", rel.ok && rel.custos >= 123.45 && Math.abs(rel.resultado - (rel.receita - rel.custos)) < 0.001, JSON.stringify(rel).slice(0, 200));
checar("FI excluir custo → 200", (await admin("/custos/" + cuj.id, { method: "DELETE" })).status === 200);
checar("FI custos sem login → 401/403", [401, 403].includes((await fetch(BASE + "/api/admin/custos")).status));

srv.close();
resumo();
