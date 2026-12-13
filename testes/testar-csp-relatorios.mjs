// 27/11/2026: relatórios de CSP contados no D1 e lidos pelo admin (/api/admin/csp).
// Uso: rodar logo depois de subir o servidor local (sobe com wrangler pages dev), como testar-api.
import { BASE, checar, resumo, post, sql, exec, iniciarServidorDeCertificados, criarJwtAccess } from "./lib-testes.mjs";

const srv = await iniciarServidorDeCertificados();
try { exec("DELETE FROM csp_relatorios"); } catch {}
const relatorio = { "csp-report": { "document-uri": "https://trindadeadventury.com.br/reservar?nome=Fulano", "effective-directive": "script-src-elem", "blocked-uri": "https://exemplo.invalid/x.js?token=abc" } };
const r1 = await post("/api/csp-report", { corpo: relatorio, tipo: "application/csp-report" });
const r2 = await post("/api/csp-report", { corpo: relatorio, tipo: "application/csp-report" });
checar("CR relatório de CSP → 204", r1.status === 204 && r2.status === 204, `${r1.status} ${r2.status}`);
const linhas = sql("SELECT * FROM csp_relatorios");
checar("CR dois relatórios iguais viram uma linha com vezes = 2", linhas.length === 1 && Number(linhas[0].vezes) === 2, JSON.stringify(linhas));
checar("CR sem query string (nada pessoal) no recurso e na página", linhas[0] && linhas[0].bloqueado === "https://exemplo.invalid/x.js" && linhas[0].pagina === "/reservar", JSON.stringify(linhas[0]));

const sem = await fetch(BASE + "/api/admin/csp");
checar("CR /api/admin/csp sem login → 401/403", sem.status === 401 || sem.status === 403, String(sem.status));
const com = await fetch(BASE + "/api/admin/csp", { headers: { "cf-access-jwt-assertion": criarJwtAccess() } });
const j = await com.json().catch(() => ({}));
checar("CR /api/admin/csp com login → total 2 e o item", com.status === 200 && j.total === 2 && j.itens && j.itens[0] && j.itens[0].diretiva === "script-src-elem", `${com.status} ${JSON.stringify(j).slice(0, 200)}`);
exec("DELETE FROM csp_relatorios");
srv.close();
resumo();
