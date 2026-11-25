// P0.1 da auditoria de 25/11: GET /api/parceiro?codigo= e o QR de ponta a ponta (código de teste, banco LOCAL).
// Uso: node testes/testar-parceiro-qr.mjs (com o servidor local no ar, como os outros testes).
import { checar, resumo, BASE, sql, exec, post, reservaValida } from "./lib-testes.mjs";

const agora = new Date().toISOString();
const sufixo = () => Array.from({ length: 8 }, () => "abcdefghijklmnopqrstuvwxyz234567"[Math.floor(Math.random() * 32)]).join("");
const ativo = sufixo(), pendente = sufixo(), vendedor = sufixo();
// Garante a tabela (o worker cria na primeira chamada) e insere parceiros de teste direto no banco local.
await fetch(BASE + "/api/parceiros/vitrine");
const inserir = (codigo, nome, tipo, status) => exec(`INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, foto1, foto2, status, criado_em, atualizado_em)
  VALUES ('${codigo}', '${nome}', '${tipo}', 'Teste', '24999990000', 'x', 'x', '${status}', '${agora}', '${agora}')`);
inserir(ativo, "TESTE QR Restaurante", "Restaurante", "ativo");
inserir(pendente, "TESTE QR Pendente", "Pousada", "pendente");
inserir(vendedor, "TESTE QR Vendedor", "Vendedor", "ativo");

const consulta = c => fetch(BASE + "/api/parceiro?codigo=" + encodeURIComponent(c));
const r1 = await consulta(ativo); const j1 = await r1.json();
checar("QR /api/parceiro com parceiro aprovado → 200, nome e validade", r1.status === 200 && j1.nome === "TESTE QR Restaurante" && j1.validadeDias > 0, r1.status + " " + JSON.stringify(j1));
checar("QR /api/parceiro aceita o código em maiúsculas", (await consulta(ativo.toUpperCase())).status === 200);
checar("QR /api/parceiro com vendedor aprovado → 200", (await consulta(vendedor)).status === 200);
checar("QR /api/parceiro com parceiro pendente → 404", (await consulta(pendente)).status === 404);
checar("QR /api/parceiro com código inexistente → 404", (await consulta(sufixo())).status === 404);
checar("QR /api/parceiro com lixo → 404", (await consulta("<script>")).status === 404);
const r2 = await consulta(ativo);
checar("QR resposta não traz WhatsApp, responsável nem Pix", !/whatsapp|responsavel|pix/i.test(await r2.text()));
checar("QR POST /api/parceiro → não é 200", (await fetch(BASE + "/api/parceiro?codigo=" + ativo, { method: "POST" })).status !== 200);

// /p/<código> → /?fonte=parceiro-<código> (o QR impresso)
const q = await fetch(BASE + "/p/" + ativo, { redirect: "manual" }); await q.arrayBuffer();
checar("QR /p/<código> → 302 para ?fonte=parceiro-<código>", q.status === 302 && (q.headers.get("location") || "").includes("fonte=parceiro-" + ativo), q.headers.get("location"));

// A reserva leva o código (campo indicacao, como o app.js manda) e fica creditada ao parceiro.
const rr = await post("/api/reservas", { corpo: reservaValida({ indicacao: ativo }) });
const jr = await rr.json().catch(() => ({}));
const codReserva = jr.codigo || (jr.reserva && jr.reserva.codigo) || "";
const linha = codReserva ? sql("SELECT indicado_por FROM reservas WHERE codigo = ?", codReserva)[0] : null;
checar("QR reserva com indicacao → gravada com indicado_por = código do parceiro", [200, 201].includes(rr.status) && linha && linha.indicado_por === ativo, rr.status + " " + JSON.stringify(jr).slice(0, 200));
const rp = await post("/api/reservas", { corpo: reservaValida({ indicacao: pendente }) });
const jp = await rp.json().catch(() => ({}));
const lp = jp.codigo ? sql("SELECT indicado_por FROM reservas WHERE codigo = ?", jp.codigo)[0] : null;
checar("QR reserva com parceiro pendente também é aceita (a reserva nunca cai por causa do parceiro)", [200, 201].includes(rp.status) && !!lp, rp.status);

// O app.js lê ?parceiro= e ?fonte=parceiro- (dois formatos do mesmo QR).
const app = await (await fetch(BASE + "/app.js")).text();
checar("QR app.js chama /api/parceiro e aceita ?parceiro= na indicação", app.includes('"/api/parceiro?codigo="') && app.includes('q.get("parceiro")'));

exec(`DELETE FROM reservas WHERE nome = 'Teste Automatizado' AND indicado_por IN ('${ativo}', '${pendente}')`);
exec(`DELETE FROM parceiros_indicadores WHERE codigo IN ('${ativo}', '${pendente}', '${vendedor}')`);
resumo();
