// Cache do HTML (Cache API), withSession nas leituras de exibição, ADMIN_KEY e Asaas sem sandbox silencioso (02/12/2026).
// Uso:  node testes/testar-cache-html.mjs      (wrangler pages dev em http://127.0.0.1:8788; só localhost)
import { checar, resumo, BASE } from "./lib-testes.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const hash = t => createHash("sha256").update(t).digest("hex").slice(0, 16);
console.log(`\nTestando cache do HTML em ${BASE}\n`);

// ---------- cache do HTML ----------
const ROTAS = ["/", "/passeios", "/passeios/essencial", "/reservar", "/onde-usar-meu-voucher", "/pescaria", "/contato"];
for (const r of ROTAS) {
  const a = await fetch(BASE + r, { redirect: "manual" });
  const ta = await a.text();
  const b = await fetch(BASE + r, { redirect: "manual" });
  const tb = await b.text();
  checar(`cache ${r}: 200 nas duas`, a.status === 200 && b.status === 200, `${a.status}/${b.status}`);
  checar(`cache ${r}: a 2ª resposta vem do cache (HIT)`, b.headers.get("x-html-cache") === "HIT", b.headers.get("x-html-cache"));
  checar(`cache ${r}: corpo do HIT idêntico ao da montagem`, hash(ta) === hash(tb), hash(ta) + " × " + hash(tb));
  checar(`cache ${r}: navegador continua com max-age=0, must-revalidate`, /max-age=0/.test(b.headers.get("cache-control") || "") && /must-revalidate/.test(b.headers.get("cache-control") || ""), b.headers.get("cache-control"));
  checar(`cache ${r}: headers de segurança e CSP preservados no HIT`, !!b.headers.get("strict-transport-security") && !!b.headers.get("content-security-policy") && !b.headers.has("content-security-policy-report-only") && /text\/html/.test(b.headers.get("content-type") || ""));
}
{
  const a = await fetch(BASE + "/?utm_source=teste&fonte=parceiro-abcdefg2");
  checar("cache: query string (campanha/parceiro) não cria outra página e o HTML é o mesmo", a.status === 200 && hash(await a.text()) === hash(await (await fetch(BASE + "/")).text()));
  const h = await fetch(BASE + "/", { method: "HEAD" });
  checar("cache: HEAD não passa pelo cache", h.status === 200 && !h.headers.get("x-html-cache"), h.headers.get("x-html-cache"));
  const nf = await fetch(BASE + "/pagina-que-nao-existe");
  const nf2 = await fetch(BASE + "/pagina-que-nao-existe");
  checar("cache: 404 nunca é guardado", nf.status === 404 && nf2.status === 404 && !nf.headers.get("x-html-cache") && !nf2.headers.get("x-html-cache"));
  const caixa = await fetch(BASE + "/PASSEIOS/ESSENCIAL");
  checar("cache: caminho inventado em outra caixa não vira entrada de cache", !caixa.headers.get("x-html-cache"), caixa.headers.get("x-html-cache"));
  for (const r of ["/admin", "/admin/entrar", "/voucher", "/painel-parceiro", "/parceiro", "/v/abcdefg2", "/p/abcdefg2", "/api/disponibilidade?data=2026-12-20", "/api/parceiros/vitrine", "/api/clima"]) {
    const x = await fetch(BASE + r, { redirect: "manual" });
    await x.arrayBuffer();
    checar(`cache: ${r} fora do cache de HTML`, !x.headers.get("x-html-cache"), x.headers.get("x-html-cache"));
  }
  const dis = await fetch(BASE + "/api/disponibilidade?data=2026-12-20");
  checar("cache: disponibilidade com cache curto de 30 s (19/12/2026)", /max-age=30/.test(dis.headers.get("cache-control") || ""), dis.headers.get("cache-control"));
}

// ---------- withSession só na exibição ----------
{
  const v = await fetch(BASE + "/api/parceiros/vitrine");
  const j = await v.json().catch(() => null);
  checar("withSession: /api/parceiros/vitrine responde 200 com a lista", v.status === 200 && j && Array.isArray(j.parceiros), v.status);
  checar("withSession: vitrine devolve x-d1-bookmark válido", /^[A-Za-z0-9._-]{8,200}$/.test(v.headers.get("x-d1-bookmark") || ""), v.headers.get("x-d1-bookmark"));
  const v2 = await fetch(BASE + "/api/parceiros/vitrine", { headers: { "x-d1-bookmark": v.headers.get("x-d1-bookmark") || "" } });
  checar("withSession: devolver o bookmark continua dando 200", v2.status === 200, v2.status);
  const v3 = await fetch(BASE + "/api/parceiros/vitrine", { headers: { "x-d1-bookmark": "'; DROP TABLE x;--" } });
  checar("withSession: bookmark inválido é ignorado (200, sem erro)", v3.status === 200, v3.status);
  const p = await fetch(BASE + "/api/parceiros/publico?c=abcdefg2");
  checar("withSession: ficha pública de parceiro inexistente continua 404", p.status === 404, p.status);
  const d = await fetch(BASE + "/api/disponibilidade?data=2026-12-20");
  checar("withSession: disponibilidade NÃO usa sessão/réplica (sem x-d1-bookmark)", d.status === 200 && !d.headers.get("x-d1-bookmark"), d.headers.get("x-d1-bookmark"));
  const dj = await d.json();
  checar("disponibilidade em paralelo: mesma forma de resposta (grade, horariosPorPlano, capacidade)", dj.ok && dj.grade && dj.horariosPorPlano && Number.isInteger(dj.capacidade));
}

// ---------- worker em Node (sem rede): ADMIN_KEY e Asaas ----------
{
  const src = readFileSync(new URL("../../site/_worker.js", import.meta.url), "utf8");
  const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const env = { DB: {}, ASSETS: { fetch: async () => new Response("painel") }, ACCESS_AUD: "aud-x", ACCESS_CERTS_URL: "http://127.0.0.1:8791/certs", ADMIN_KEY: "chave-de-teste-123" };
  const st = async (cab, e = env) => (await w.default.fetch(new Request("http://127.0.0.1:8788/api/admin/resumo", { headers: cab }), e)).status;
  checar("ADMIN_KEY: chave errada → 403", (await st({ "X-Admin-Key": "chave-de-teste-124" })) === 403);
  checar("ADMIN_KEY: prefixo da chave → 403", (await st({ "X-Admin-Key": "chave-de-teste-12" })) === 403);
  checar("ADMIN_KEY: chave maior que a certa → 403", (await st({ "X-Admin-Key": "chave-de-teste-1234" })) === 403);
  checar("ADMIN_KEY: sem header → 403", (await st({})) === 403);
  checar("ADMIN_KEY: sem env.ADMIN_KEY, header vazio ou qualquer → 403", (await st({ "X-Admin-Key": "" }, { ...env, ADMIN_KEY: undefined })) === 403 && (await st({ "X-Admin-Key": "x" }, { ...env, ADMIN_KEY: "" })) === 403);
  checar("ADMIN_KEY: chave certa ainda passa (modo desenvolvedor) — a resposta deixa de ser 403", (await st({ "X-Admin-Key": "chave-de-teste-123" })) !== 403);
  const base = { PAGAMENTO_ONLINE: "1", ASAAS_API_KEY: "k", ASAAS_WEBHOOK_TOKEN: "t" };
  checar("Asaas: sem URL da API o pagamento NÃO liga (antes caía no sandbox)", w.pagamentoOnlineAtivo(base) === false);
  checar("Asaas: URL só com espaços não conta", w.pagamentoOnlineAtivo({ ...base, ASAAS_API_URL: "  " }) === false);
  checar("Asaas: com ASAAS_API_URL escrita liga", w.pagamentoOnlineAtivo({ ...base, ASAAS_API_URL: "https://api-sandbox.asaas.com" }) === true);
  checar("Asaas: com ASAAS_BASE_URL escrita liga", w.pagamentoOnlineAtivo({ ...base, ASAAS_BASE_URL: "https://api.asaas.com/v3" }) === true);
  checar("Asaas: PAGAMENTO_ONLINE desligado continua desligado", w.pagamentoOnlineAtivo({ ...base, PAGAMENTO_ONLINE: "0", ASAAS_API_URL: "https://x" }) === false);
}
resumo();
