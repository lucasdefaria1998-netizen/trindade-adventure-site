// 29/11/2026: escolha do barqueiro no Trindade Boat, limite de pessoas por saída e repasse por pessoa no painel.
// Uso: rodar logo depois de subir o servidor local (wrangler pages dev em http://127.0.0.1:8788), como testar-api.
import { checar, resumo, BASE, post, reservaValida, exec, sql, hojeSP, somaDias, iniciarServidorDeCertificados, criarJwtAccess } from "./lib-testes.mjs";

const srv = await iniciarServidorDeCertificados();
const admin = (caminho, opts = {}) => fetch(BASE + "/api/admin" + caminho, { ...opts, headers: { "content-type": "application/json", "cf-access-jwt-assertion": criarJwtAccess(), origin: BASE, ...(opts.headers || {}) } });
const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(2000);
const termo = await (await fetch(BASE + "/api/parceiros/termo")).json();
const sufixo = Math.random().toString(36).slice(2, 7);

async function novoBarqueiro(nome) {
  const r = await post("/api/parceiros/cadastro", { corpo: { nome, tipo: "Barqueiro", responsavel: "", whatsapp: "(24) 99207-3621", instagram: "", descricao: "", foto1: FOTO, foto2: "", pix: "barco@exemplo.com", aceiteTermo: true, termoVersao: termo.versao } });
  const j = await r.json();
  const id = Number(sql("SELECT id FROM parceiros_indicadores WHERE codigo = ?", j.codigo)[0].id);
  return { codigo: j.codigo, id };
}
const data = somaDias(hojeSP(), 3), hora = 8.5;
const lista = async () => (await (await fetch(BASE + "/api/barqueiros?data=" + data + "&hora=" + hora)).json()).barqueiros || [];

const a = await novoBarqueiro("Zé do Barco " + sufixo);
const b = await novoBarqueiro("Maria Barqueira " + sufixo);
checar("BQ pendente ou sem limite não aparece na escolha", !(await lista()).some(x => x.codigo === a.codigo));

await admin("/parceiros/" + a.id, { method: "PATCH", body: JSON.stringify({ status: "ativo" }) });
checar("BQ ativo mas sem limite (0) ainda não aparece", !(await lista()).some(x => x.codigo === a.codigo));
const salvo = await admin("/parceiros/" + a.id + "/barco", { method: "PATCH", body: JSON.stringify({ capacidade: 4, repasse: 25 }) });
checar("BQ painel salva limite 4 e repasse R$ 25", salvo.status === 200, salvo.status);
checar("BQ painel recusa limite inválido", (await admin("/parceiros/" + a.id + "/barco", { method: "PATCH", body: JSON.stringify({ capacidade: -1, repasse: 25 }) })).status === 422);
checar("BQ painel recusa barco para quem não é barqueiro", (await admin("/parceiros/999999/barco", { method: "PATCH", body: JSON.stringify({ capacidade: 4, repasse: 25 }) })).status === 404);
const semLogin = await fetch(BASE + "/api/admin/parceiros/" + a.id + "/barco", { method: "PATCH", body: "{}" });
checar("BQ painel do barco sem login → 401/403", semLogin.status === 401 || semLogin.status === 403, semLogin.status);

let l = await lista();
const la = l.find(x => x.codigo === a.codigo);
checar("BQ aparece com 4 vagas e só código, nome e vagas (sem WhatsApp/Pix)", la && la.vagas === 4 && Object.keys(la).sort().join() === "codigo,nome,vagas", JSON.stringify(la));
checar("BQ barqueiro pendente (b) não aparece", !l.some(x => x.codigo === b.codigo));

const r1 = await post("/api/reservas", { corpo: reservaValida({ plano: "boat", data, hora, pax: 3, barqueiro: a.codigo }) });
const j1 = await r1.json();
checar("BQ reserva do Boat com barqueiro escolhido → 200", r1.status === 200 && j1.ok, r1.status + " " + JSON.stringify(j1).slice(0, 160));
const g1 = sql("SELECT barqueiro, obs FROM reservas WHERE codigo = ?", j1.codigo)[0] || {};
checar("BQ reserva grava o barqueiro e o nome nas observações", g1.barqueiro === a.codigo && /^Barqueiro: Zé do Barco/.test(g1.obs || ""), JSON.stringify(g1));
checar("BQ mensagem do WhatsApp cita o barqueiro", /Barqueiro: Zé do Barco/.test(j1.mensagem || ""), (j1.mensagem || "").slice(0, 200));
checar("BQ vagas do barqueiro caem para 1", (await lista()).find(x => x.codigo === a.codigo).vagas === 1);

const r2 = await post("/api/reservas", { corpo: reservaValida({ plano: "boat", data, hora, pax: 2, barqueiro: a.codigo }) });
const j2 = await r2.json();
checar("BQ grupo maior que as vagas do barqueiro → 409 barqueiro_lotado", r2.status === 409 && j2.motivo === "barqueiro_lotado", r2.status + " " + JSON.stringify(j2));
const r3 = await post("/api/reservas", { corpo: reservaValida({ plano: "boat", data, hora, pax: 2 }) });
checar("BQ sem preferência continua funcionando", r3.status === 200, r3.status);
const r4 = await post("/api/reservas", { corpo: reservaValida({ plano: "boat", data, hora, pax: 1, barqueiro: b.codigo }) });
checar("BQ barqueiro não aprovado → 422", r4.status === 422, r4.status);
const r5 = await post("/api/reservas", { corpo: reservaValida({ plano: "boat", data, hora, pax: 1, barqueiro: "XYZ!" }) });
checar("BQ código inválido → 422", r5.status === 422, r5.status);
const r6 = await post("/api/reservas", { corpo: reservaValida({ data, pax: 1, barqueiro: a.codigo }) });
const g6 = r6.status === 200 ? sql("SELECT barqueiro FROM reservas WHERE codigo = ?", (await r6.json()).codigo)[0] : {};
checar("BQ fora do Boat o barqueiro é ignorado", r6.status === 200 && g6.barqueiro == null, r6.status + " " + JSON.stringify(g6));

// Repasse: só reservas confirmadas contam. Confirma a do Zé (3 pessoas × R$ 25 = R$ 75).
exec(`UPDATE reservas SET status = 'confirmada' WHERE codigo = '${j1.codigo}'`);
const pj = await (await admin("/parceiros")).json();
const pa = (pj.parceiros || []).find(p => p.id === a.id) || {};
checar("BQ painel mostra limite, repasse e 3 pessoas confirmadas (R$ 75)", Number(pa.barco_capacidade) === 4 && Number(pa.barco_repasse) === 25 && Number(pa.barco_pessoas) === 3 && Number(pa.barco_proximas) === 3, JSON.stringify({ c: pa.barco_capacidade, r: pa.barco_repasse, p: pa.barco_pessoas, x: pa.barco_proximas }));

const pag = await (await fetch(BASE + "/reservar")).text();
checar("BQ /reservar tem o campo do barqueiro com \"Sem preferência\"", /id="campoBarqueiro"/.test(pag) && /Sem preferência/.test(pag));
checar("BQ /api/barqueiros com data inválida → 422", (await fetch(BASE + "/api/barqueiros?data=amanha&hora=8")).status === 422);

srv.close();
resumo();
