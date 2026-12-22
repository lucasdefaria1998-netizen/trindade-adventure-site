// 02/12/2026: botões "excluir (teste)" do painel — reserva sem pagamento e parceiro sem reservas.
// Uso: rodar com o servidor local (wrangler pages dev em http://127.0.0.1:8788), como testar-api.
import { checar, resumo, BASE, post, reservaValida, exec, sql, hojeSP, somaDias, iniciarServidorDeCertificados, criarJwtAccess } from "./lib-testes.mjs";

const srv = await iniciarServidorDeCertificados();
const admin = (caminho, opts = {}) => fetch(BASE + "/api/admin" + caminho, { ...opts, headers: { "content-type": "application/json", "cf-access-jwt-assertion": criarJwtAccess(), origin: BASE, ...(opts.headers || {}) } });
const FOTO = "data:image/jpeg;base64,/9j/" + "A".repeat(2000);
const termo = await (await fetch(BASE + "/api/parceiros/termo")).json();
const data = somaDias(hojeSP(), 4);

const nova = async () => { const r = await post("/api/reservas", { corpo: reservaValida({ data, pax: 1 }) }); const j = await r.json(); return { codigo: j.codigo, id: sql("SELECT id FROM reservas WHERE codigo = ?", j.codigo)[0].id }; };

const r1 = await nova();
const semLogin = await fetch(BASE + "/api/admin/reservas/" + r1.id, { method: "DELETE" });
checar("EX excluir sem login → 401/403", semLogin.status === 401 || semLogin.status === 403, semLogin.status);
const d1 = await admin("/reservas/" + r1.id, { method: "DELETE" });
checar("EX reserva de teste sem pagamento é excluída", d1.status === 200 && !sql("SELECT 1 FROM reservas WHERE id = ?", r1.id).length, d1.status);
checar("EX reserva inexistente → 404", (await admin("/reservas/nao-existe", { method: "DELETE" })).status === 404);

const r2 = await nova();
exec(`INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, asaas_id, ref_publica, link, status, criado_em, expira_em) VALUES ('cob-ex-${r2.id}', '${r2.id}', 'sinal', 1000, NULL, 'ref-ex-${r2.id}', NULL, 'paga', '2026-12-02', '2026-12-03')`);
const d2 = await admin("/reservas/" + r2.id, { method: "DELETE" });
checar("EX reserva com cobrança paga → 409 e continua no banco", d2.status === 409 && sql("SELECT 1 FROM reservas WHERE id = ?", r2.id).length === 1, d2.status);

const cad = await (await post("/api/parceiros/cadastro", { corpo: { nome: "Teste Exclusão " + Date.now(), tipo: "Vendedor", responsavel: "", whatsapp: "(24) 99207-3621", instagram: "", descricao: "", foto1: FOTO, foto2: "", pix: "teste@exemplo.com", aceiteTermo: true, termoVersao: termo.versao } })).json();
const pid = Number(sql("SELECT id FROM parceiros_indicadores WHERE codigo = ?", cad.codigo)[0].id);
const r3 = await nova();
exec(`UPDATE reservas SET indicado_por = '${cad.codigo}' WHERE id = '${r3.id}'`);
const d3 = await admin("/parceiros/" + pid, { method: "DELETE" });
checar("EX parceiro com reserva → 409", d3.status === 409, d3.status);
await admin("/reservas/" + r3.id, { method: "DELETE" });
const d4 = await admin("/parceiros/" + pid, { method: "DELETE" });
checar("EX parceiro sem reservas é excluído", d4.status === 200 && !sql("SELECT 1 FROM parceiros_indicadores WHERE id = ?", pid).length, d4.status);
checar("EX parceiro inexistente → 404", (await admin("/parceiros/999999", { method: "DELETE" })).status === 404);

srv.close();
resumo();
