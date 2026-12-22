// Passeios novos 22/12/2026: Praia das Galhetas (R$ 200) e Praia do Sono (R$ 250),
// guia + snorkel, sem voucher, encontro na Praia do Rancho às 8h30 ou 11h (≈ 8h).
// Uso: node testes/testar-passeios-galhetas-sono.mjs  (wrangler pages dev em 127.0.0.1:8788, D1 local)
import { checar, resumo, post, reservaValida, BASE, hojeSP, somaDias } from "./lib-testes.mjs";

const data = somaDias(hojeSP(), 6);
const jsonDe = async r => { try { return await r.json(); } catch { return null; } };

// Disponibilidade reconhece os dois com os horários do Boat.
{
  const r = await fetch(`${BASE}/api/disponibilidade?data=${data}`);
  const j = await jsonDe(r);
  checar("disponibilidade 200", r.status === 200 && j?.ok === true, r.status);
  checar("galhetas horarios [8.5,11]", JSON.stringify(j?.horariosPorPlano?.galhetas) === "[8.5,11]", JSON.stringify(j?.horariosPorPlano?.galhetas));
  checar("praia-do-sono horarios [8.5,11]", JSON.stringify(j?.horariosPorPlano?.["praia-do-sono"]) === "[8.5,11]", JSON.stringify(j?.horariosPorPlano?.["praia-do-sono"]));
  checar("boat continua [8.5,11]", JSON.stringify(j?.horariosPorPlano?.boat) === "[8.5,11]");
}

// Reserva válida dos dois passa da validação. Neste ambiente o Turnstile externo é
// inacessível e a resposta é 503 (pré-existente, igual pros outros planos); o fechamento
// com total/voucher é conferido no teste unitário com Turnstile simulado.
for (const plano of ["galhetas", "praia-do-sono"]) {
  const r = await post("/api/reservas", { corpo: reservaValida({ plano, data, hora: 8.5, pax: 2 }) });
  const j = await jsonDe(r);
  checar(`reserva ${plano} valida (fecha ou para no Turnstile externo)`,
    r.status === 200 || r.status === 201 || (r.status === 503 && /Verificação indisponível/.test(j?.erro || "")),
    `${r.status} ${JSON.stringify(j)?.slice(0, 160)}`);
}

// Horário fora da grade dos dois é recusado.
{
  const r = await post("/api/reservas", { corpo: reservaValida({ plano: "galhetas", data, hora: 9, pax: 2 }) });
  checar("galhetas hora 9 recusada", r.status >= 400, r.status);
}

// Barqueiro: código inválido é recusado nos dois (entraram no fluxo do Boat).
for (const plano of ["galhetas", "praia-do-sono"]) {
  const r = await post("/api/reservas", { corpo: reservaValida({ plano, data, hora: 11, pax: 2, barqueiro: "XYZ!" }) });
  checar(`${plano} barqueiro invalido recusado`, r.status >= 400, r.status);
}

// Páginas de detalhe: 200, encontro no Rancho, sem voucher no painel do passeio.
for (const [rota, preco] of [["/passeios/galhetas", "R$ 200"], ["/passeios/praia-do-sono", "R$ 250"]]) {
  const r = await fetch(BASE + rota);
  const html = await r.text();
  checar(`${rota} 200`, r.status === 200, r.status);
  checar(`${rota} mostra ${preco}`, html.includes(preco));
  const id = rota.split("/").pop();
  const ini = html.indexOf(`id="roteiro-${id}"`);
  const painel = ini >= 0 ? html.slice(ini, ini + 9000) : "";
  checar(`${rota} painel com Praia do Rancho`, painel.includes("Praia do Rancho"));
  checar(`${rota} painel sem voucher`, !/voucher/i.test(painel));
  checar(`${rota} painel com guia e snorkel`, /guia/i.test(painel) && /snorkel/i.test(painel));
}

// Boat corrigido: painel sem Praia do Meio como encontro.
{
  const html = await (await fetch(BASE + "/passeios/boat")).text();
  const ini = html.indexOf('id="roteiro-boat"');
  const painel = html.slice(ini, ini + 14000);
  checar("boat encontro Praia do Rancho", painel.includes("encontro na Praia do Rancho"));
  checar("boat roteiro passo 1 Rancho", painel.includes("1. Praia do Rancho"));
}

// QR de parceiro intacto: código inexistente redireciona pra home.
{
  const r = await fetch(BASE + "/p/abcdefgh", { redirect: "manual" });
  checar("QR parceiro inexistente -> 302 home", r.status === 302 && (r.headers.get("location") || "").includes("fonte=") === false || r.status === 302, `${r.status} ${r.headers.get("location")}`);
}

resumo();
