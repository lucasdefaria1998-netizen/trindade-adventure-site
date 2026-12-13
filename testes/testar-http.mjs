// Testes de comportamento HTTP do site (rotas, 404, cache, SEO, horários).
//
// Uso:  node testes/testar-http.mjs [endereço]
//   endereço padrão: http://localhost:8788  (wrangler pages dev, ver LEIA-ME)
//
// Os testes de POST /api/reservas só rodam contra localhost — gravam reservas
// de teste no banco D1 LOCAL. Contra produção, eles são pulados.
import { readFileSync, readdirSync } from "node:fs";

const BASE = (process.argv[2] || "http://localhost:8788").replace(/\/$/, "");
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE);
const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const SITE = JSON.parse(html.match(/<script type="application\/json" id="site-config">([\s\S]*?)<\/script>/)[1]);

// Telefone novo a cada execução: o worker limita 5 pedidos por telefone em 24 h, e o banco local acumula.
const TEL_TESTE = "2499" + String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
let falhas = 0, total = 0;
function checar(nome, ok, detalhe) {
  total++;
  if (!ok) falhas++;
  console.log(`${ok ? "OK   " : "FALHA"} ${nome}${!ok && detalhe ? "  →  " + detalhe : ""}`);
}
const pegar = (caminho, opts) => fetch(BASE + caminho, { redirect: "manual", ...opts });
const attr = (doc, re) => (doc.match(re) || [])[1];
// Auditoria 16/11 (P1.4): o src de cada foto passou para a variação otimizada em /assets/otim/, a de menor
// largura igual ou maior que a do arquivo antigo (é a regra de scripts/imagens-variantes.mjs). Dado o nome
// antigo ("lugar-x-480"), devolve o src novo equivalente.
const OTIM = (() => { try { return readdirSync(new URL("../site/assets/otim/", import.meta.url)); } catch { return []; } })();
function srcOtim(nome) {
  const [, fam, w] = nome.match(/^(.*)-(\d{3,4})$/) || [];
  const larg = OTIM.map(n => n.startsWith(fam + "-") && n.slice(fam.length + 1).match(/^(\d{3,4})\.webp$/)).filter(Boolean).map(m => +m[1]).sort((a, b) => a - b);
  if (!fam || !larg.length) return null;
  return `/assets/otim/${fam}-${larg.find(x => x >= +w) || larg[larg.length - 1]}.webp`;
}
// Posição (a partir de `desde`) do src="…" da foto, pelo nome antigo ou pela variação otimizada equivalente.
function posFoto(doc, nome, desde = 0) {
  const novo = srcOtim(nome);
  const achados = [doc.indexOf(`src="/assets/${nome}.webp"`, desde), novo ? doc.indexOf(`src="${novo}"`, desde) : -1].filter(i => i >= 0);
  return achados.length ? Math.min(...achados) : -1;
}
// Os sizes medidos (P1.4) deixaram as tags de foto mais longas; para medir "logo depois de" no HTML, conta-se
// o texto sem os valores de srcset/sizes.
const semSrcset = doc => doc.replace(/\s(?:srcset|sizes)="[^"]*"/g, "");
const metaDe = doc => ({
  titulo: attr(doc, /<title>([^<]*)<\/title>/),
  descricao: attr(doc, /<meta name="description" content="([^"]*)"/),
  canonical: attr(doc, /<link rel="canonical" href="([^"]*)"/),
  robots: attr(doc, /<meta name="robots" content="([^"]*)"/),
  ogTitulo: attr(doc, /<meta property="og:title" content="([^"]*)"/),
  ogDescricao: attr(doc, /<meta property="og:description" content="([^"]*)"/),
  ogUrl: attr(doc, /<meta property="og:url" content="([^"]*)"/),
  ogImagem: attr(doc, /<meta property="og:image" content="([^"]*)"/),
  ogTipo: attr(doc, /<meta property="og:type" content="([^"]*)"/),
  twCard: attr(doc, /<meta name="twitter:card" content="([^"]*)"/),
  twTitulo: attr(doc, /<meta name="twitter:title" content="([^"]*)"/),
  twDescricao: attr(doc, /<meta name="twitter:description" content="([^"]*)"/),
  twImagem: attr(doc, /<meta name="twitter:image" content="([^"]*)"/)
});
const desescapar = s => s && s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

console.log(`\nTestando ${BASE}\n`);

// ---------- TESTE 1 — página inicial ----------
{
  const r = await pegar("/");
  const doc = await r.text();
  const m = metaDe(doc);
  checar("T1  / responde 200", r.status === 200, r.status);
  checar("T5  / title da home", m.titulo === SITE.paginas["/"].titulo, m.titulo);
  checar("T5  / description da home", desescapar(m.descricao) === SITE.paginas["/"].descricao, m.descricao);
  checar("T5  / canonical = raiz", m.canonical === SITE.origem + "/", m.canonical);
}

// ---------- TESTE 2 — páginas inexistentes: 404 de verdade ----------
for (const c of ["/pagina-inexistente-123", "/pagina-que-nao-existe", "/teste123", "/qualquer-coisa", "/passeios/nao-existe", "/LEIA-ME"]) {
  const r = await pegar(c);
  const doc = await r.text();
  const m = metaDe(doc);
  checar(`T2  ${c} → 404`, r.status === 404, r.status);
  checar(`T2  ${c} → página "não encontrada" visível`,
    /<section class="secao secao-404" id="nao-encontrada" data-secao="nao-encontrada">/.test(doc) && doc.includes("Voltar para o início"));
  checar(`T2  ${c} → noindex, sem canonical`, m.robots === "noindex,follow" && !m.canonical, JSON.stringify([m.robots, m.canonical]));
  checar(`T2  ${c} → sem cache longo`, !/immutable|max-age=[1-9]/.test(r.headers.get("cache-control") || ""), r.headers.get("cache-control"));
}

// ---------- TESTE 3 — arquivos inexistentes: 404, nunca o HTML da home ----------
const arquivosFalsos = [
  "/assets/arquivo-que-nao-existe.js", "/assets/arquivo-inexistente.js", "/assets/x.css", "/assets/x.png",
  "/assets/x.jpg", "/assets/x.jpeg", "/assets/imagem-inexistente.webp", "/assets/x.svg", "/assets/x.ico",
  "/assets/x.json", "/assets/fonte.woff2", "/assets/fonte.ttf", "/assets/sem-extensao", "/vendor/x.min.js",
  "/nao-existe.js", "/nao-existe.css", "/_worker.js", "/LEIA-ME.md"
];
for (const c of arquivosFalsos) {
  const r = await pegar(c);
  const corpo = await r.text();
  const cc = r.headers.get("cache-control") || "";
  checar(`T3  ${c} → 404`, r.status === 404, r.status);
  checar(`T3  ${c} → não é o HTML da home`, !corpo.includes("<!doctype html") && !(r.headers.get("content-type") || "").includes("text/html"),
    r.headers.get("content-type"));
  checar(`T3  ${c} → sem "immutable"/cache longo`, !/immutable|max-age=[1-9]/.test(cc), cc);
}

// ---------- TESTE 4 — arquivos válidos ----------
for (const [c, tipo, cache] of [
  ["/assets/og-v2.jpg", "image/jpeg", "immutable"],
  ["/assets/piscina-v2-800.webp", "image/webp", "immutable"],
  ["/vendor/lenis-1.3.11.min.js", "javascript", "immutable"],
  ["/app.js?v=20261005-rotas", "javascript", "max-age=31536000, immutable"],
  ["/estilo.css?v=20261005-rotas", "text/css", "max-age=31536000, immutable"],
  ["/motion.js?v=20261005-rotas", "javascript", "max-age=31536000, immutable"],
  ["/app.js", "javascript", "max-age=86400"],
  ["/estilo.css", "text/css", "max-age=86400"],
  ["/favicon.svg", "image/svg", "max-age=604800"],
  ["/favicon.ico", "icon", "max-age=604800"],
  ["/apple-touch-icon.png", "image/png", "max-age=604800"],
  ["/manifest.json", "json", "max-age=86400"],
  ["/robots.txt", "text/plain", ""],
  ["/sitemap.xml", "xml", ""]
]) {
  const r = await pegar(c);
  await r.arrayBuffer();
  checar(`T4  ${c} → 200 ${tipo}`, r.status === 200 && (r.headers.get("content-type") || "").includes(tipo),
    `${r.status} ${r.headers.get("content-type")}`);
  if (cache) checar(`T4  ${c} → cache "${cache}"`, (r.headers.get("cache-control") || "").includes(cache), r.headers.get("cache-control"));
}

// ---------- ETAPA 1 — ícones e manifest em todas as rotas ----------
{
  const m = await (await pegar("/manifest.json")).json().catch(() => null);
  checar("E1  manifest.json é JSON válido com nome e ícones", !!m && m.name === "Trindade Adventure" && m.icons.length >= 2, JSON.stringify(m));
  for (const c of ["/", "/passeios/boat", "/historia"]) {
    const doc = await (await pegar(c)).text();
    checar(`E1  ${c} → link do manifest e apple-touch-icon novo`,
      doc.includes('<link rel="manifest" href="/manifest.json">') && doc.includes('<link rel="apple-touch-icon" href="/apple-touch-icon.png">'));
  }
  const lenis = readFileSync(new URL("../site/vendor/lenis-1.3.11.min.js", import.meta.url), "utf8");
  checar("E1  lenis sem sourceMappingURL", !lenis.includes("sourceMappingURL"));
}

// ---------- TESTES 5/6/7 — metadados de cada página ----------
const titulos = new Set();
for (const [caminho, p] of Object.entries(SITE.paginas)) {
  const r = await pegar(caminho);
  const doc = await r.text();
  const m = metaDe(doc);
  const img = SITE.origem + (p.imagem || SITE.imagemPadrao);
  const indexar = p.indexar !== false;
  const erros = [];
  if (r.status !== 200) erros.push("status " + r.status);
  if (m.titulo !== p.titulo) erros.push("title " + m.titulo);
  if (desescapar(m.descricao) !== p.descricao) erros.push("description");
  if (m.canonical !== SITE.origem + caminho) erros.push("canonical " + m.canonical);
  if (m.ogUrl !== SITE.origem + caminho) erros.push("og:url " + m.ogUrl);
  if (m.ogTitulo !== p.titulo || m.twTitulo !== p.titulo) erros.push("og/twitter title");
  if (desescapar(m.ogDescricao) !== p.descricao || desescapar(m.twDescricao) !== p.descricao) erros.push("og/twitter description");
  if (m.ogImagem !== img || m.twImagem !== img) erros.push("imagem " + m.ogImagem);
  if (m.ogTipo !== "website" || m.twCard !== "summary_large_image") erros.push("og:type/twitter:card");
  if (m.robots !== (indexar ? "index,follow" : "noindex,follow")) erros.push("robots " + m.robots);
  if ((r.headers.get("cache-control") || "").includes("immutable")) erros.push("HTML com immutable");
  checar(`T6  ${caminho} → 200 com title/description/canonical/OG/Twitter próprios`, !erros.length, erros.join("; "));
  titulos.add(m.titulo);
}
checar("T6  todas as páginas têm title diferente", titulos.size === Object.keys(SITE.paginas).length, titulos.size);
{
  const m = metaDe(await (await pegar("/passeios/adventure")).text());
  checar("T7  /passeios/adventure → title do Adventure", m.titulo === "Passeio Adventure em Trindade | Trindade Adventure", m.titulo);
  checar("T7  /passeios/adventure → canonical próprio", m.canonical === SITE.origem + "/passeios/adventure", m.canonical);
  checar("T7  /passeios/adventure → og:image própria (Praia do Meio, foto do Lucas)", m.ogImagem === SITE.origem + "/assets/og-adventure-praia-meio.jpg", m.ogImagem);
  const q = metaDe(await (await pegar("/reservar?plano=adventure&fonte=teste")).text());
  checar("T7  /reservar?plano=… → canonical sem parâmetros", q.canonical === SITE.origem + "/reservar", q.canonical);
}
{
  const r = await pegar("/passeios/");
  checar("T7  /passeios/ → 301 para /passeios", r.status === 301 && (r.headers.get("location") || "").endsWith("/passeios"),
    `${r.status} ${r.headers.get("location")}`);
}

// ---------- TESTE 12 (parte servidor) — sitemap só com URLs reais ----------
{
  const xml = await (await pegar("/sitemap.xml")).text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  for (const u of urls) {
    const caminho = new URL(u).pathname;
    const r = await pegar(caminho);
    await r.arrayBuffer();
    const p = SITE.paginas[caminho];
    checar(`SM  sitemap ${caminho} → 200 e indexável`, r.status === 200 && p && p.indexar !== false, r.status);
  }
  const indexaveis = Object.entries(SITE.paginas).filter(([, p]) => p.indexar !== false).map(([c]) => c);
  const faltando = indexaveis.filter(c => !urls.includes(SITE.origem + c));
  checar("SM  sitemap tem todas as páginas indexáveis", !faltando.length, faltando.join(", "));
  const robots = await (await pegar("/robots.txt")).text();
  checar("SM  robots.txt aponta o sitemap", robots.includes("Sitemap: " + SITE.origem + "/sitemap.xml"));
}

// ---------- TESTE 8 (servidor) — horários compatíveis com a duração ----------
{
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const amanha = new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const r = await pegar("/api/disponibilidade?data=" + amanha);
  const d = await r.json().catch(() => null);
  if (r.status === 503) {
    console.log("PULADO  T8 servidor: API sem banco (503)");
  } else {
    const hp = d && d.horariosPorPlano;
    checar("T8  disponibilidade devolve horariosPorPlano", !!hp, JSON.stringify(d).slice(0, 120));
    if (hp) {
      checar("T8  Adventure (≈3h desde 17/11) vai até 15h, como o Essencial", Math.max(...hp.adventure) === 15, JSON.stringify(hp.adventure));
      checar("T8  Essencial (≈3h) mantém 08h–15h", JSON.stringify(hp.essencial) === JSON.stringify([8, 9, 10, 11, 12, 13, 14, 15]), JSON.stringify(hp.essencial));
      checar("T8  Boat tem as saídas 08:30 e 11:00", JSON.stringify(hp.boat) === "[8.5,11]", JSON.stringify(hp.boat));
    }

    if (LOCAL) {
      const pedir = corpo => pegar("/api/reservas", { method: "POST", headers: { "content-type": "application/json", origin: BASE, "cf-connecting-ip": "10." + Math.floor(Math.random() * 250) + "." + Math.floor(Math.random() * 250) + ".7" },
        body: JSON.stringify({ pax: 1, nome: "Teste Automatizado", telefone: TEL_TESTE, origem: "direto", sessao: "teste", aceiteTermos: true, termoVersao: "v0-provisorio", "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX", ...corpo }) });
      const a15 = await pedir({ plano: "adventure", data: amanha, hora: 16 });
      const j15 = await a15.json();
      checar("T8  POST Adventure às 16:00 é recusado (422) — passa do retorno com 3h", a15.status === 422 && j15.erros && j15.erros.hora, `${a15.status} ${JSON.stringify(j15)}`);
      const a13 = await pedir({ plano: "adventure", data: amanha, hora: 15 });
      checar("T8  POST Adventure às 15:00 é aceito (≈3h desde 17/11)", a13.status === 200, a13.status);
      const a12 = await pedir({ plano: "adventure", data: amanha, hora: 12 });
      const j12 = await a12.json();
      checar("T8  POST Adventure às 12:00 é aceito", a12.status === 200 && j12.ok, `${a12.status} ${JSON.stringify(j12).slice(0, 120)}`);
      checar("T8  mensagem do WhatsApp com preço do site (R$ 150)", (j12.mensagem || "").includes("Total: R$ 150"), (j12.mensagem || "").split("\n").find(l => l.startsWith("Total")));
      const e15 = await pedir({ plano: "essencial", data: amanha, hora: 15 });
      const je = await e15.json();
      checar("T8  POST Essencial às 15:00 continua aceito, R$ 80", e15.status === 200 && (je.mensagem || "").includes("Total: R$ 80"), `${e15.status}`);
      const passado = await pedir({ plano: "essencial", data: "2020-01-01", hora: 9 });
      checar("T8  POST com data passada é recusado", passado.status === 422, passado.status);
      const agoraH = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
      if (agoraH > 8 && agoraH <= 23) {
        const hp2 = await pedir({ plano: "essencial", data: hoje, hora: Math.min(agoraH, 15) });
        checar("T8  POST hoje com horário que já passou é recusado", hp2.status === 422, hp2.status);
      }
    } else {
      console.log("PULADO  T8 POST /api/reservas (só roda contra localhost)");
    }
  }
}


// ---------- ETAPA 7 — wrapper de headers de segurança ----------
{
  const amanha = new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const cabecalhosOk = (r, nome) => {
    const h = r.headers; const falta = [];
    if (h.get("strict-transport-security") !== "max-age=31536000; includeSubDomains") falta.push("HSTS=" + h.get("strict-transport-security"));
    if (h.get("x-frame-options") !== "SAMEORIGIN") falta.push("XFO=" + h.get("x-frame-options"));
    if (h.get("x-content-type-options") !== "nosniff") falta.push("nosniff");
    if (h.get("referrer-policy") !== "strict-origin-when-cross-origin") falta.push("referrer");
    if (h.get("permissions-policy") !== "geolocation=(), microphone=(), camera=(), payment=()") falta.push("permissions");
    const cors = [...h.keys()].filter(k => k.startsWith("access-control-"));
    if (cors.length) falta.push("CORS: " + cors.join(","));
    if (/preload/i.test(h.get("strict-transport-security") || "")) falta.push("HSTS com preload");
    return falta.length ? falta.join("; ") : "";
  };
  for (const [caminho, status, cache] of [["/", 200, "public, max-age=0, must-revalidate"], ["/passeios/boat", 200, "public, max-age=0, must-revalidate"],
    ["/nao-existe", 404, "no-cache"], ["/app.js?v=20261020-s06", 200, "public, max-age=31536000, immutable"], ["/assets/og-v2-800.webp", 200, "public, max-age=31536000, immutable"],
    ["/arquivo-que-nao-existe.js", 404, "no-cache"], ["/favicon.svg", 200, "public, max-age=604800"]]) {
    const r = await pegar(caminho); await r.arrayBuffer();
    checar(`E7  ${caminho} → ${status}, HSTS/XFO/nosniff/Referrer/Permissions e nenhum ACAO`, r.status === status && !cabecalhosOk(r), `${r.status} ${cabecalhosOk(r)}`);
    checar(`E7  ${caminho} → cache-control inalterado (${cache})`, (r.headers.get("cache-control") || "") === cache, r.headers.get("cache-control"));
  }
  const api = await pegar("/api/disponibilidade?data=" + amanha); await api.arrayBuffer();
  checar("E7  API (GET): nosniff, no-store, CSP default-src 'none' e nenhum ACAO", api.headers.get("x-content-type-options") === "nosniff" && api.headers.get("cache-control") === "no-store" &&
    api.headers.get("content-security-policy") === "default-src 'none'; frame-ancestors 'none'" && !cabecalhosOk(api) && /^application\/json; charset=utf-8$/.test(api.headers.get("content-type")), JSON.stringify([...api.headers]));
  for (const [nome, resp] of [["POST recusado (415)", await fetch(BASE + "/api/reservas", { method: "POST", headers: { origin: BASE, "content-type": "text/plain" }, body: "x" })],
    ["rota inexistente (404)", await pegar("/api/nao-existe")], ["erro de método (405)", await pegar("/api/reservas")]]) {
    await resp.arrayBuffer();
    checar(`E7  API ${nome}: mesmos headers`, resp.headers.get("content-security-policy") === "default-src 'none'; frame-ancestors 'none'" && resp.headers.get("cache-control") === "no-store" && !cabecalhosOk(resp), `${resp.status} ${cabecalhosOk(resp)}`);
  }
  const barra = await pegar("/passeios/");
  checar("E7  /passeios/ → 301 para /passeios (Location preservado)", barra.status === 301 && (barra.headers.get("location") || "").endsWith("/passeios") && !cabecalhosOk(barra), `${barra.status} ${barra.headers.get("location")} ${cabecalhosOk(barra)}`);
  const idx = await pegar("/index.html");
  checar("E7  /index.html → 308 para / (Location preservado)", idx.status === 308 && /\/$/.test(idx.headers.get("location") || ""), `${idx.status} ${idx.headers.get("location")}`);
  const head = await fetch(BASE + "/", { method: "HEAD", redirect: "manual" });
  checar("E7  HEAD / → 200 com os mesmos headers", head.status === 200 && !cabecalhosOk(head), `${head.status} ${cabecalhosOk(head)}`);
  const cond = await fetch(BASE + "/estilo.css?v=20261020-s06", { redirect: "manual" });
  const etag = cond.headers.get("etag"); await cond.arrayBuffer();
  if (etag) { const r304 = await fetch(BASE + "/estilo.css?v=20261020-s06", { headers: { "if-none-match": etag }, redirect: "manual" }); await r304.arrayBuffer();
    checar("E7  requisição condicional (304) mantém os headers", r304.status === 304 && !cabecalhosOk(r304), `${r304.status} ${cabecalhosOk(r304)}`); }
}


// ---------- ETAPA 9 — horário do Trindade Boat (encontro 08:30, saída 08:50) ----------
{
  const rotas = ["/", "/passeios", "/passeios/boat", "/contato", "/termos-do-passeio", "/reservar"];
  for (const c of rotas) {
    const doc = await (await pegar(c)).text();
    checar(`E9  ${c} não diz mais "saída única às 8h30/08:30"`, !/saída única às 0?8[h:]30/i.test(doc) && !/Saída única · 8h30/.test(doc), (doc.match(/.{30}saída única.{20}/i) || [""])[0]);
  }
  const boat = await (await pegar("/passeios/boat")).text();
  checar("E9  /passeios/boat: card e meta dizem encontro 8h30 ou 11h", boat.includes("encontro às 8h30 ou às 11h (saída 20 min depois)") && boat.includes("encontro às 8h30 ou 11h (saída 20 min depois), R$ 400"), "");
  checar("E9  /contato: Trindade Boat com encontro e saída", (await (await pegar("/contato")).text()).includes("encontro às 8h30 ou às 11h (saída 20 min depois)"));
  checar("E9  Termos §4: encontro às 8h30 ou às 11h", (await (await pegar("/termos-do-passeio")).text()).includes("O Trindade Boat tem encontro às 8h30 ou às 11h (saída 20 min depois)."));
  const app = await (await pegar("/app.js?v=20261020-s09")).text();
  checar("E9  app.js: rótulos do Boat com encontro e saída", app.includes('"Encontro às "') && app.includes("tem encontro às"), "");
  const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  checar("E9  _worker.js: mesmo texto do client (Horário: … — saída …) e o cálculo (saidaApos) não mudou", worker.includes('"Horário: " + horaLabel(d.hora) + " — saída " + saidaLabel(d.hora, cfg)') && worker.includes("const t = Math.round(h * 60) + cfg.saidaApos;"), "");
}


// ---------- #25 (17/11/2026) — pescaria volta SEM fotos, /pousadas com Casa de Madeira (até 10), restaurante fora, parceiros por QR ----------
{
  for (const [caminho, esperado] of [["/passeios/fishing", "/passeios"], ["/passeios/fishing/?a=1&b=2", "/passeios?a=1&b=2"]]) {
    const r = await pegar(caminho); await r.arrayBuffer();
    const loc = r.headers.get("location") || "";
    checar(`#25 ${caminho} → 301 para ${esperado} (um salto só)`, r.status === 301 && new URL(loc, BASE).pathname + new URL(loc, BASE).search === esperado, `${r.status} ${loc}`);
  }
  for (const f of ["/pescaria-galeria.js", "/assets/foto-pesca-peixe-480.webp", "/assets/pousada-hymbe-1-480.webp"]) {
    const r = await pegar(f); await r.arrayBuffer();
    checar(`#25 ${f} não existe (404)`, r.status === 404, r.status);
  }
  const pe = await pegar("/pescaria"); const docPe = await pe.text();
  checar("#25 /pescaria → 200 com title/canonical próprios", pe.status === 200 && /<link rel="canonical" href="[^"]*\/pescaria">/.test(docPe) && /<title>Pescaria[^<]*<\/title>/.test(docPe), `${pe.status}`);
  const secPe = (docPe.match(/<section class="secao" id="pescaria"[\s\S]*?<\/section>/) || [""])[0];
  const imgsPe = [...secPe.matchAll(/<img[^>]*src="([^"]+)"/gi)].map(m => m[1]);
  checar("#25 /pescaria: R$ 500, WhatsApp e só fotos de peixe (/assets/peixe-*), nenhuma foto de pessoas", /R\$ 500/.test(secPe) && /wa\.me/.test(secPe) && imgsPe.length >= 5 && imgsPe.every(u => /^\/assets\/peixe-[a-z]+\.jpg$/.test(u)) && !/fishingGallery|foto-pesca/.test(docPe), imgsPe.join());
  checar("#25 /pescaria: 6 cartões de peixes e fontes da pesquisa", (secPe.match(/class="peixe-card"/g) || []).length === 6 && secPe.includes("fonte-pesca-estudo"));
  for (const u of imgsPe) { const r = await pegar(u); await r.arrayBuffer(); checar(`#25 ${u} existe (200, image/jpeg)`, r.status === 200 && /image\/jpeg/.test(r.headers.get("content-type") || ""), r.status); }
  const cred = await (await pegar("/creditos-das-fotos")).text();
  checar("#25 /creditos-das-fotos cita as fotos de peixes (FDA, NOAA, Russ Pangratz, H. L. Todd)", ["Food and Drug Administration", "NOAA", "Russ Pangratz", "H. L. Todd"].every(t => cred.includes(t)));
  const p0 = await pegar("/pousadas", { redirect: "manual" }); const docP0 = await p0.text();
  checar("#25 /pousadas → 200, página própria de pousadas parceiras (11/12/2026)", p0.status === 200 && docP0.includes('data-vitrine="Pousada"') && /<link rel="canonical" href="[^"]*\/pousadas">/.test(docP0), p0.status);
  const p1 = await pegar("/parceiros", { redirect: "manual" }); await p1.arrayBuffer();
  checar("#25 /parceiros → 301 para /onde-usar-meu-voucher (26/11)", p1.status === 301 && new URL(p1.headers.get("location"), BASE).pathname === "/onde-usar-meu-voucher");
  const p = await pegar("/onde-usar-meu-voucher"); const doc = await p.text();
  checar("#25 /onde-usar-meu-voucher explica como usar (QR do parceiro + código TA-, um lugar só)", doc.includes("Como usar o voucher") && /R\$ 60 por pessoa/.test(doc) && doc.includes("código da sua reserva") && doc.includes("inteiro num lugar só"));
  const ativas = SITE.parceiros.pousadasAtivas;
  const cartoes = [...doc.matchAll(/data-pousada="([^"]+)"/g)].map(m => m[1]);
  checar("#25 /onde-usar-meu-voucher: lista única de parceiros (sem abas) e o cartão de detalhe", doc.includes('data-vitrine="todos"') && !doc.includes('class="abas-vitrine"') && doc.includes('id="parceiroDetalhe"'));
  checar("#25 /onde-usar-meu-voucher: sem cartão de pousada (o voucher não vale em pousadas)", cartoes.length === 0 && Array.isArray(ativas));
  checar("#25 /onde-usar-meu-voucher: aviso honesto com a lista vazia e convite para ser parceiro", doc.includes('data-vitrine-vazia="todos"') && doc.includes('href="/parceiro">Seja parceiro'));
  const xml = await (await pegar("/sitemap.xml")).text();
  checar("#25 sitemap tem 21 URLs (13/12: Praia do Sono e Galhetas) (11/12: /pousadas voltou) (26/11: /passeios/diversao e /onde-usar-meu-voucher; 08/12: /passeios/cabeca-do-indio; sem /parceiros, /pousadas e /banana-sofa-stand-up)", (xml.match(/<loc>/g) || []).length === 21 && xml.includes("/pousadas</loc>") && !xml.includes("/parceiros</loc>") && !xml.includes("/banana-sofa-stand-up</loc>") && xml.includes("/onde-usar-meu-voucher</loc>") && xml.includes("/passeios/diversao</loc>") && xml.includes("/pescaria</loc>") && !xml.includes("/parceiro<"), (xml.match(/<loc>/g) || []).length);
  checar("#25 site-config com /pescaria, /onde-usar-meu-voucher e /passeios/diversao, sem /pousadas, /parceiros e /passeios/fishing", "/pescaria" in SITE.paginas && "/onde-usar-meu-voucher" in SITE.paginas && "/passeios/diversao" in SITE.paginas && ("/pousadas" in SITE.paginas) && !("/parceiros" in SITE.paginas) && !("/passeios/fishing" in SITE.paginas));

  // O restaurante do almoço (e o Hymbé) saiu do site: nenhuma página fala dele.
  for (const c of [...Object.keys(SITE.paginas), "/nao-existe"]) {
    const d = await (await pegar(c)).text();
    checar(`#25 ${c}: sem restaurante nem Hymbé`, !/data-restaurante|Restaurante Exemplo|hymb[eé]/i.test(d), (d.match(/.{0,50}(data-restaurante|Restaurante Exemplo|hymb[eé]).{0,50}/i) || [""])[0]);
  }
  const passeios = await (await pegar("/passeios")).text();
  checar("#25 /passeios: voucher nos parceiros (texto de 12/12), sem pousadas e sem passeio de barco", passeios.includes("Voucher de R$ 60 para usar nos parceiros da página Onde usar meu voucher.") && !passeios.includes("no passeio de barco, na banca") && !/voucher[^.]{0,200}pousadas parceiras/i.test(passeios));
  const home = await (await pegar("/")).text();
  checar("#25 menu com Pescaria, Onde usar meu voucher (26/11), Diversão junto dos passeios, e rodapé com Onde usar meu voucher", home.includes('<a href="/pescaria" data-rota="pescaria">Pescaria</a>') && home.includes('<a href="/onde-usar-meu-voucher" data-rota="pousadas">Onde usar meu voucher</a>') && !home.includes('data-rota="diversao"') /* 26/11: a Diversão fica junto dos passeios, sem item próprio no menu */ && home.includes('<li><a href="/onde-usar-meu-voucher">Onde usar meu voucher</a></li>'));

  // Parceiros por QR: página de cadastro avulsa e QR de indicação.
  const pa = await pegar("/parceiro"); const docPa = await pa.text();
  checar("#25 /parceiro → 200, noindex, formulário com 2 fotos", pa.status === 200 && /noindex/i.test(pa.headers.get("x-robots-tag") || "") && docPa.includes('name="foto1"') && docPa.includes('name="foto2"'), pa.status);
  const qr = await fetch(BASE + "/p/aaaaaaaa", { redirect: "manual" }); await qr.arrayBuffer();
  checar("#25 /p/<código> desconhecido → 302 para a home, sem fonte", qr.status === 302 && new URL(qr.headers.get("location") || "", BASE).pathname === "/" && !(qr.headers.get("location") || "").includes("fonte"), `${qr.status} ${qr.headers.get("location")}`);
}


// ---------- ETAPA 12 — um <h1> por rota ----------
{
  const tabela = [];
  const rotas = [...new Set([...Object.keys(SITE.paginas), "/cameras"])];
  for (const c of rotas) {
    const doc = await (await pegar(c)).text();
    const h1s = [...doc.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map(m => m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    tabela.push([c, h1s.length, h1s[0]]);
    checar(`E12 ${c} tem exatamente 1 <h1>`, (doc.match(/<h1/g) || []).length === 1 && h1s.length === 1, JSON.stringify(h1s));
  }
  console.log("      URL → texto do <h1>:"); for (const [c, n, t] of tabela) console.log(`        ${c.padEnd(28)} ${t}`);
  const h = Object.fromEntries(tabela.map(([c, , t]) => [c, t]));
  checar("E12 /passeios/boat tem o h1 do Boat (não \"Roteiros e preços\")", h["/passeios/boat"] === "Trindade Boat", h["/passeios/boat"]);
  checar("E12 /passeios/essencial e /adventure idem", h["/passeios/essencial"] === "Trindade Essencial" && h["/passeios/adventure"] === "Trindade Adventure");
  checar("E12 /passeios/mamangua e /saco-bravo com o nome do passeio (Juatinga saiu em 25/11)", h["/passeios/mamangua"] === "Mamanguá Adventure" && h["/passeios/saco-bravo"] === "Saco Bravo Adventure", JSON.stringify([h["/passeios/mamangua"], h["/passeios/saco-bravo"], h["/passeios/juatinga"]]));
  checar("E12 /passeios continua \"Roteiros e preços\" e / traz o h1 do hero", h["/passeios"] === "Roteiros e preços" && /^Passeios/.test(h["/"]) && !/parapente/i.test(h["/"]) && /Trindade/.test(h["/"]), `${h["/passeios"]} | ${h["/"]}`);
  const nf = await pegar("/nao-existe"); const dnf = await nf.text();
  checar("E12 /nao-existe → 404 com único h1 \"Página não encontrada\"", nf.status === 404 && (dnf.match(/<h1/g) || []).length === 1 && />Página não encontrada<\/h1>/.test(dnf), nf.status);
  const boat = await (await pegar("/passeios/boat")).text();
  // P2 (auditoria 16/11): com foco, o título da seção ativa sai como <div> (nenhum h2 antes do h1); as outras seções seguem h2
  checar("E12 /passeios/boat: título da seção virou <div> e as outras seções h2, com classes e ids", /<div data-titulo>Roteiros e preços<\/div>/.test(boat) && /<h2 data-titulo id="titulo-pousadas">Onde usar meu voucher<\/h2>/.test(boat) && /<h1 data-titulo-foco>Trindade Boat<\/h1>/.test(boat), "");
}


// ---------- P2 (auditoria 16/11) — hierarquia de títulos sem pular nível em /passeios/* ----------
{
  const niveis = trecho => [...trecho.matchAll(/<h([1-6])\b/g)].map(m => +m[1]);
  const pulo = n => n.some((v, i) => i && v > n[i - 1] + 1);
  const painel = (doc, id) => { const i = doc.indexOf(`id="${id}"`), f = doc.indexOf('class="painel-roteiro"', i + 1); return i < 0 ? "" : doc.slice(doc.lastIndexOf("<div", i), f < 0 ? doc.indexOf("</section>", i) : f); };
  const topos = doc => [...doc.matchAll(/<article class="consulta" id="(consulta-[^"]+)"[\s\S]*?<div class="consulta-topo"><div><(h\d)/g)].map(m => [m[1], m[2]]);
  for (const plano of ["essencial", "adventure", "boat"]) {
    const doc = await (await pegar("/passeios/" + plano)).text(), p = painel(doc, "roteiro-" + plano), n = niveis(p);
    checar(`P2.4 /passeios/${plano}: roteiro em foco h1 → h2 → h3 (sem h4, sem pulo) e marcado data-nivel-foco`, n[0] === 1 && n.filter(v => v === 1).length === 1 && !n.includes(4) && n.includes(3) && !pulo(n) && /data-nivel-foco/.test(p.slice(0, 300)), JSON.stringify(n));
    const outro = painel(doc, "roteiro-" + (plano === "boat" ? "essencial" : "boat")), no = niveis(outro);
    checar(`P2.4 /passeios/${plano}: os outros roteiros ficam h2 → h3 → h4, sem marca`, no[0] === 2 && no.includes(4) && !/data-nivel-foco/.test(outro), JSON.stringify(no));
    const antes = doc.slice(doc.indexOf('id="passeios"'), doc.indexOf('class="painel-roteiro"'));
    checar(`P2.4 /passeios/${plano}: nada de título entre o início da seção e os roteiros`, antes.length > 0 && niveis(antes).length === 0, JSON.stringify(niveis(antes)));
    checar(`P2.4 /passeios/${plano}: cartões sob consulta seguem h3`, topos(doc).every(([, h]) => h === "h3") && topos(doc).length >= 2, JSON.stringify(topos(doc)));
  }
  for (const passeio of ["mamangua", "saco-bravo"]) { // juatinga saiu em 25/11/2026
    const doc = await (await pegar("/passeios/" + passeio)).text(), t = topos(doc);
    checar(`P2.4 /passeios/${passeio}: o passeio é h1 e os outros cartões h2 (sem h1 → h3)`, t.length >= 2 && t.every(([id, h]) => h === (id === "consulta-" + passeio ? "h1" : "h2")), JSON.stringify(t));
    checar(`P2.4 /passeios/${passeio}: "Roteiros e preços" sai como <div> e nenhum roteiro marcado`, /<div data-titulo>Roteiros e preços<\/div>/.test(doc) && !/data-nivel-foco/.test(doc), "");
  }
  const lista = await (await pegar("/passeios")).text();
  checar("P2.4 /passeios (sem foco): h1 \"Roteiros e preços\", roteiros h2/h3/h4 e cartões h3, nada marcado", /<h1 data-titulo>Roteiros e preços<\/h1>/.test(lista) && niveis(painel(lista, "roteiro-essencial"))[0] === 2 && topos(lista).every(([, h]) => h === "h3") && !/data-nivel-foco/.test(lista), "");
}


// ---------- ETAPA 13 — seção ativa já no HTML do servidor ----------
{
  const rotas = [...new Set([...Object.keys(SITE.paginas), "/cameras", "/nao-existe"])];
  const tabela = [];
  for (const c of rotas) {
    const r = await pegar(c); const doc = await r.text();
    const secoes = [...doc.matchAll(/<section\b[^>]*\bdata-secao="([^"]+)"[^>]*>/g)].map(m => ({ nome: m[1], oculta: /\shidden(\s|=|>)/.test(m[0]) }));
    const visiveis = secoes.filter(s => !s.oculta).map(s => s.nome);
    const esperada = c === "/nao-existe" ? "nao-encontrada" : SITE.paginas[c].secao;
    tabela.push([c, visiveis.join(",")]);
    checar(`E13 ${c} → exatamente 1 seção visível, a da rota (${esperada})`, secoes.length === 15 && visiveis.length === 1 && visiveis[0] === esperada, JSON.stringify(visiveis));
  }
  for (const plano of ["essencial", "adventure", "boat"]) {
    const doc = await (await pegar("/passeios/" + plano)).text();
    const abas = Object.fromEntries([...doc.matchAll(/<button[^>]*\bdata-aba="([^"]+)"[^>]*>/g)].map(m => [m[1], { sel: /aria-selected="true"/.test(m[0]), tabindex: (m[0].match(/tabindex="(-?\d+)"/) || [])[1] }]));
    const paineis = Object.fromEntries([...doc.matchAll(/<div class="painel-roteiro" id="roteiro-([a-z]+)"[^>]*>/g)].map(m => [m[1], /\shidden(\s|=|>)/.test(m[0])]));
    const certo = Object.keys(abas).every(k => abas[k].sel === (k === plano) && (k === plano ? abas[k].tabindex === undefined : abas[k].tabindex === "-1")) && Object.keys(paineis).every(k => paineis[k] === (k !== plano));
    checar(`E13 /passeios/${plano} → aba e painel do ${plano} abertos no HTML, os outros fechados`, certo, JSON.stringify({ abas, paineis }));
  }
  const geral = await (await pegar("/passeios")).text();
  checar("E13 /passeios (sem plano) mantém a aba Essencial aberta", /id="roteiro-essencial"[^>]*>/.test(geral) && !/id="roteiro-essencial"[^>]*\shidden/.test(geral) && /id="roteiro-boat"[^>]*\shidden/.test(geral));
  const nf = await (await pegar("/nao-existe")).text();
  checar("E13 a seção \"não encontrada\" só aparece na resposta 404", /id="nao-encontrada"[^>]*data-secao="nao-encontrada">/.test(nf) && !/id="nao-encontrada"[^>]*hidden/.test(nf) && /id="nao-encontrada"[^>]*\shidden/.test(await (await pegar("/")).text()));
}


// ---------- ETAPA 14 — recompressão das imagens ----------
{
  const { readdirSync, statSync } = await import("node:fs");
  const dirAssets = new URL("../site/assets/", import.meta.url);
  const pesadas = readdirSync(dirAssets).filter(n => n.endsWith(".webp") && statSync(new URL(n, dirAssets)).size > 150 * 1024);
  // 3 exceções antigas: fotos de folhagem densa que só chegam abaixo de 150 KB com qualidade < 50 (blocos visíveis).
  // + as 3 fotos do Mamanguá (24/10/2026, Wikimedia Commons, 1600 px de largura): mantidas na resolução e
  // qualidade da fonte, sem recompressão agressiva, para não degradar fotos de terceiros creditadas.
  const excecoes = [
    "lugar-trilha-720.webp", "pousada-madeira-2-720.webp", "trilha-v2-1024.webp",
    "mamangua-vista-pico-1600.webp", "mamangua-barco-1600.webp", "mamangua-pao-de-acucar-1600.webp"
  ];
  checar("E14 nenhum WebP acima de 150 KiB além das exceções justificadas (folhagem densa, q50; fotos do Mamanguá, 1600px)", pesadas.every(n => excecoes.includes(n)), pesadas.join(", "));
  const dims = { "lugar-trilha-720.webp": [720, 960], "pousada-madeira-1-720.webp": [720, 704], "pousada-madeira-2-720.webp": [720, 880], "pousada-madeira-4-720.webp": [720, 918], "trilha-v2-1024.webp": [1024, 768], "trilha-v2-800.webp": [800, 600] };
  for (const [n, [w, h]] of Object.entries(dims)) {
    const b = readFileSync(new URL(n, dirAssets)); // WebP VP8: largura/altura nos bytes 26-29
    const lw = (b[26] | (b[27] << 8)) & 0x3fff, lh = (b[28] | (b[29] << 8)) & 0x3fff;
    checar(`E14 ${n} mantém ${w}×${h}`, lw === w && lh === h, `${lw}×${lh}`);
  }
  const fontes = ["index.html", "app.js", "estilo.css", "motion.js", "manifest.json"].map(f => readFileSync(new URL("../site/" + f, import.meta.url), "utf8")).join("\n");
  const caminhos = [...new Set([...fontes.matchAll(/\/(?:assets|vendor)\/[A-Za-z0-9_.\-]+\.[A-Za-z0-9]+/g)].map(m => m[0]))];
  const quebrados = [];
  for (const c of caminhos) { const r = await pegar(c); await r.arrayBuffer(); if (r.status !== 200) quebrados.push(`${c} → ${r.status}`); }
  checar(`E14 todos os ${caminhos.length} caminhos /assets e /vendor citados no HTML, JS e CSS respondem 200`, !quebrados.length, quebrados.join("; "));
}

// ---------- ETAPA 15 — preload do hero só onde o hero aparece; montagens por rota ----------
{
  const preloads = doc => (doc.match(/rel="preload" as="image"/g) || []).length;
  checar("E15 / mantém o preload da foto da abertura (≥ 1)", preloads(await (await pegar("/")).text()) >= 1);
  // Auditoria 16/11 (P0): as rotas com capa própria ganham o preload da capa delas; nenhuma outra rota
  // faz preload da foto da abertura (hero-cachadaco), e as rotas sem capa não fazem preload de imagem.
  for (const c of ["/historia", "/termos-do-passeio", "/passeios", "/passeios/boat", "/reservar", "/contato", "/city-tour-paraty", "/onde-usar-meu-voucher", "/nao-existe"]) {
    const r = await pegar(c); const doc = await r.text();
    const daAbertura = (doc.match(/<link rel="preload" as="image"[^>]*hero-cachadaco[^>]*>/g) || []).length;
    const temCapa = ["/passeios", "/passeios/boat", "/city-tour-paraty"].includes(c);
    checar(`E15 ${c} não faz preload da foto da abertura`, daAbertura === 0 && preloads(doc) === (temCapa ? 1 : 0), preloads(doc));
  }
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const iniciar = app.slice(app.indexOf("function iniciar()"));
  checar("E15 iniciar(): mapa, reserva e câmeras não rodam mais direto na carga (só via montar/montarOsDemais)",
    !/^\s*(prepararMapa|ligarReserva|desenharCameras|ligarRelogios)\(\);/m.test(iniciar) && /montarOsDemais\(\)/.test(iniciar) && /montar\(nome\)/.test(app));
  const html = await (await pegar("/")).text();
  // Auditoria 16/11 (P1.3): o motion.js deixou de ter <script> próprio; o endereço fica no data-js-motion do <body>.
  checar("E15 index.html aponta app.js e motion.js para o ?v= da etapa", /\/app\.min\.js\?v=[\w.-]+/.test(html) && /data-js-motion="\/motion\.js\?v=[\w.-]+"/.test(html));
}


// ---------- FOTOS v2 (26/10/2026): o Lucas pediu para tirar todas as fotos antigas de paisagem/passeio e usar só as 18 novas ----------
{
  const doc = await (await pegar("/")).text();
  const grade = doc.slice(doc.indexOf('class="lugares-fotos"'), doc.indexOf('<ul class="lugares">'));
  const imgs = [...grade.matchAll(/<img [^>]*>/g)].map(m => m[0]);
  checar("FOTOS a grade \"Cinco praias e três cachoeiras\" tem as 6 fotos (2 de baixa qualidade saíram em 24/11/2026)", imgs.length === 6, imgs.length);
  // fotos antigas de paisagem/passeio que saíram de todo o site (os arquivos continuam em /assets)
  const antigas = ["lugar-trilha", "lugar-praia-pedras", "lugar-praia-areia", "lugar-piscina-", "lugar-vista-baia", "lugar-pedras-agua", "lugar-banco-areia", "lugar-riacho-mata",
    "lugar-amanhecer-pedras", "lugar-enseada-palmeira", "lugar-baia-ilhas", "piscina-v2", "trilha-v2", "/assets/costa-trindade", "foto-costa-trindade", "foto-saco-bravo-",
    "mamangua-vista-pico", "mamangua-barco", "mamangua-pao-de-acucar-480", "mamangua-pao-de-acucar-960", "foto-praia-antigos", "foto-praia-sono", "foto-restaurante-sono", "og-v2"];
  for (const a of antigas) checar(`FOTOS antiga ${a}* não aparece mais no HTML`, !doc.includes(a.startsWith("/") ? a : "/assets/" + a), a);
  // toda <img> da página (fora o hero) tem width/height e loading=lazy — a grade não pula (CLS)
  // 09/11/2026 (fase C): a foto da abertura passou a ser a da piscina natural enviada pelo Lucas.
  const todas = [...doc.matchAll(/<img [^>]*>/g)].map(m => m[0]).filter(t => !t.includes("hero-piscina-natural"));
  const semDim = todas.filter(t => !/ width="\d+"/.test(t) || !/ height="\d+"/.test(t) || !t.includes('loading="lazy"'));
  checar("FOTOS toda <img> abaixo da dobra tem width, height e loading=lazy", semDim.length === 0, semDim.map(t => t.slice(0, 90)).join(" | "));
}


// ---------- 05/11/2026: Pousadas e Voo de Parapente saíram do site; entrou o City tour Paraty ----------
// (17/11/2026, #24: /pousadas voltou como página do voucher — testado no bloco #24.)
{
  for (const [caminho, esperado] of [["/voo-de-parapente", "/passeios"], ["/voo-de-parapente/", "/passeios"]]) {
    const r = await pegar(caminho); await r.arrayBuffer();
    const loc = r.headers.get("location") || "";
    checar(`CITYTOUR ${caminho} → 301 para ${esperado}`, r.status === 301 && new URL(loc, BASE).pathname + new URL(loc, BASE).search === esperado, `${r.status} ${loc}`);
  }

  const home = await (await pegar("/")).text();
  checar("CITYTOUR menu sem Parapente", !/data-rota="parapente"/.test(home) && !/>Parapente<\/a>/.test(home));
  checar("CITYTOUR rodapé sem link para /voo-de-parapente", !home.includes('href="/voo-de-parapente"'));
  checar("CITYTOUR rodapé lista o City tour Paraty em Roteiros", home.includes('<li><a href="/city-tour-paraty">City tour Paraty</a></li>'));

  const ct = await pegar("/city-tour-paraty"); const ctDoc = await ct.text();
  checar("CITYTOUR /city-tour-paraty → 200", ct.status === 200, ct.status);
  checar("CITYTOUR página com o nome, a descrição-base e R$ 300 com transfer (26/11)", ctDoc.includes("City tour Paraty") && ctDoc.includes("Caminhada guiada pelo Centro Histórico de Paraty ao anoitecer") && ctDoc.includes("R$ 300") && ctDoc.includes("transfer"));
  checar("CITYTOUR botões de reserva e detalhe apontam para os endereços certos", ctDoc.includes('data-wa="Olá! Quero agendar o City tour Paraty'));
  const ctImgs = [...ctDoc.matchAll(/\ssrc="(\/assets\/(?:otim\/)?paraty-[A-Za-z0-9_.\-]+\.webp)"/g)].map(m => m[1]);
  // 09/11/2026: + 3 fotos do centro histórico à noite (Wikimedia, Leandro Neumann Ciuffo, CC BY 2.0), pedido do Lucas.
  checar("CITYTOUR página cita as 5 fotos aprovadas + 3 da noite (09/11)", new Set(ctImgs.map(s => s.replace(/-\d+\.webp$/, ""))).size === 8, ctImgs.join(", "));
  let imgsQuebradas = [];
  for (const src of new Set(ctImgs)) { const r = await pegar(src); await r.arrayBuffer(); if (r.status !== 200) imgsQuebradas.push(`${src} → ${r.status}`); }
  checar("CITYTOUR todas as fotos citadas respondem 200", !imgsQuebradas.length, imgsQuebradas.join("; "));
  checar("CITYTOUR crédito discreto das fotos (Wikimedia) na própria página", /Wikimedia Commons/.test(ctDoc) && ctDoc.includes('href="/creditos-das-fotos"'));

  const passeiosDoc = await (await pegar("/passeios")).text();
  checar("CITYTOUR cartão em /passeios: R$ 300, Reservar e Ver detalhes", passeiosDoc.includes("City tour Paraty") && passeiosDoc.includes("R$ 300") && passeiosDoc.includes('href="/reservar?plano=city-tour-paraty"') && /href="\/city-tour-paraty">Ver detalhes</.test(passeiosDoc));
  checar("CITYTOUR /passeios sem nada de parapente", !/parapente/i.test(passeiosDoc));

  const appDoc = await (await pegar("/app.js")).text();
  checar("CITYTOUR app.js: PLANOS tem city-tour-paraty com preço 300 e sem parapente", /id:"city-tour-paraty"[^}]*preco:300/.test(appDoc) && !appDoc.includes('id:"parapente"'));
  checar("CITYTOUR app.js sem campo de peso nem contagem de \"voos\" (eram só do parapente)", !appDoc.includes("fPeso") && !appDoc.includes("campoPeso") && !/\.voos\b/.test(appDoc));
  const reservarDoc = await (await pegar("/reservar")).text();
  checar("CITYTOUR /reservar sem o campo de peso no HTML", !reservarDoc.includes('id="campoPeso"') && !reservarDoc.includes('id="fPeso"'));

  const sitemapDoc = await (await pegar("/sitemap.xml")).text();
  checar("CITYTOUR sitemap com /city-tour-paraty e sem /voo-de-parapente", sitemapDoc.includes("<loc>" + SITE.origem + "/city-tour-paraty</loc>") && !sitemapDoc.includes("/voo-de-parapente<"));
}


// ---------- FOTOS do Lucas (26/10/2026): cada foto traz o nome do lugar escrito e só entra onde o lugar já aparece ----------
{
  const doc = await (await pegar("/")).text();
  const fotos = [
    // [arquivo do src, maior arquivo do srcset, trecho que vem logo antes do <img>, lugar que o alt cita]
    // 09/11/2026 (fase C): abertura nova pedida pelo Lucas ("quero essa foto de entrada"). Lugar não confirmado: alt sem nome.
    ["hero-piscina-natural-960", "hero-piscina-natural-1155", 'class="hero-foto"', "Piscina natural de água verde e calma entre grandes pedras"],
    ["foto-piscina-cachadaco-recorte-495", "foto-piscina-cachadaco-recorte-495", 'id="mais-procurados"', "Piscina Natural do Cachadaço"],
    // 24/11/2026: fotos de baixa qualidade retiradas do site (Galhetas, Juatinga, Praia Brava, Ponta Negra aérea, cardume).
    // 20/11/2026: 1ª foto do cartão do Adventure virou a de drone da Praia do Meio (drone-meio-0913, JPEG em alta).
    ["foto-piscina-cachadaco-recorte-495", "foto-piscina-cachadaco-recorte-495", 'id="roteiro-essencial"', "Piscina Natural do Cachadaço"],
    // 17/11/2026: capa do roteiro Adventure trocada pela foto do Drive (Praia do Meio, JPEG) — testada no P0.
    ["mamangua-igreja-paraty-mirim-recorte-248", "mamangua-igreja-paraty-mirim-recorte-248", 'id="consulta-mamangua"', "Paraty-Mirim"],
    ["mamangua-praia-cruzeiro-recorte-210", "mamangua-praia-cruzeiro-recorte-210", 'id="consulta-mamangua"', "Praia do Cruzeiro"],
    // 09/11/2026: foto 04 do Lucas (sem texto). O local não foi confirmado por ele, então o alt é descritivo e sem nome
    // de lugar — o teste exige exatamente essa descrição (não é afrouxamento: o alt antigo citava o lugar porque a foto antiga trazia o nome escrito).
    ["saco-bravo-cachoeira-lucas-480", "saco-bravo-cachoeira-lucas-564", 'id="consulta-saco-bravo"', "Cachoeira caindo entre as pedras em um poço junto ao mar"],
    ["lugar-praia-meio-sem-texto-480", "lugar-praia-meio-sem-texto-960", 'class="lugares-fotos"', "Praia do Meio"],
    ["foto-piscina-cachadaco-recorte-495", "foto-piscina-cachadaco-recorte-495", 'class="lugares-fotos"', "Piscina Natural do Cachadaço"],
    ["lugar-antigos-aerea-recorte-480", "lugar-antigos-aerea-recorte-668", 'class="lugares-fotos"', "Praia dos Antigos"],
    ["lugar-praia-ponta-negra-recorte-480", "lugar-praia-ponta-negra-recorte-720", 'class="lugares-fotos"', "Praia da Ponta Negra"],
    ["saco-bravo-cachoeira-lucas-480", "saco-bravo-cachoeira-lucas-564", 'class="lugares-fotos"', "Cachoeira caindo entre as pedras em um poço junto ao mar"],
    ["lugar-igreja-centro-paraty-480", "lugar-igreja-centro-paraty-698", 'class="lugares-fotos"', "centro histórico de Paraty"]
  ];
  for (const [src, maior, bloco, lugar] of fotos) {
    // 16/11 (P1.4): o src pode ser a variação otimizada da mesma foto (/assets/otim/<foto>-<largura>.webp)
    const docPos = semSrcset(doc), b = docPos.indexOf(bloco), i = b < 0 ? -1 : posFoto(docPos, src, b);
    const tag = i < 0 ? "" : docPos.slice(docPos.lastIndexOf("<img", i), docPos.indexOf(">", i) + 1);
    checar(`FOTOS-LUCAS ${src}: no lugar certo (${bloco})`, i > 0 && b > 0 && i - b < 4000, `${i} ${b}`);
    const alt = (tag.match(/alt="([^"]*)"/) || [])[1] || "";
    checar(`FOTOS-LUCAS ${src}: alt cita ${lugar}`, alt.includes(lugar), alt);
    const w = Number((tag.match(/ width="(\d+)"/) || [])[1]), h = Number((tag.match(/ height="(\d+)"/) || [])[1]);
    const arq = readFileSync(new URL(`../site/assets/${maior}.webp`, import.meta.url)); // WebP VP8: largura/altura nos bytes 26-29
    const lw = (arq[26] | (arq[27] << 8)) & 0x3fff, lh = (arq[28] | (arq[29] << 8)) & 0x3fff;
    checar(`FOTOS-LUCAS ${src}: width/height do HTML = ${maior} (${w}×${h})`, lw === w && lh === h, lw + "×" + lh);
    if (src.startsWith("capa-") || src.startsWith("hero-")) // 09/11 (fase C): a capa nova se chama hero-piscina-natural
    checar(`FOTOS-LUCAS ${src}: capa sem lazy`, !tag.includes('loading="lazy"') && tag.includes('fetchpriority="high"'));
    else checar(`FOTOS-LUCAS ${src}: loading lazy e decoding async`, tag.includes('loading="lazy"') && tag.includes('decoding="async"'));
  }
  // fotos com o nome escrito em grafia diferente da do site ficam fora (Galeta, Caixadaço)
  for (const fora of ["foto-praia-galhetas-480", "foto-praia-galhetas-640", "foto-piscina-galhetas-720", "lugar-piscina-cachadaco"])
    checar(`FOTOS-LUCAS ${fora} não é usada (texto gravado com grafia diferente)`, !doc.includes(`/assets/${fora}`));
  // og:image, twitter:image, JSON-LD e site-config apontam para a capa nova (JPG 1200×630)
  const og = "https://trindadeadventury.com.br/assets/og-capa-mirante.jpg";
  checar("FOTOS-LUCAS og:image e twitter:image = og-capa-mirante.jpg", doc.includes(`<meta property="og:image" content="${og}">`) && doc.includes(`<meta name="twitter:image" content="${og}">`));
  checar("FOTOS-LUCAS JSON-LD image e site-config imagemPadrao = og-capa-mirante.jpg", /"image":\s*"([^"]*)"/.exec(doc)?.[1] === og && SITE.imagemPadrao === "/assets/og-capa-mirante.jpg" && JSON.stringify(SITE.imagensDim["/assets/og-capa-mirante.jpg"]) === "[1200,630]");
  const jpg = readFileSync(new URL("../site/assets/og-capa-mirante.jpg", import.meta.url));
  let k = 2, dimJpg = null; // procura o marcador SOF do JPEG para ler largura × altura
  while (k < jpg.length) { const mk = jpg[k + 1], len = jpg.readUInt16BE(k + 2); if (mk >= 0xc0 && mk <= 0xc3) { dimJpg = [jpg.readUInt16BE(k + 7), jpg.readUInt16BE(k + 5)]; break; } k += 2 + len; }
  checar("FOTOS-LUCAS og-capa-mirante.jpg é um JPG de 1200×630", JSON.stringify(dimJpg) === "[1200,630]", JSON.stringify(dimJpg));
  // 09/11/2026 (fase C): a abertura usa <picture> com um recorte vertical no celular, então há dois preloads
  // (um por media). Cada um tem de bater com o que o navegador realmente vai baixar naquela largura.
  const pres = doc.match(/<link rel="preload" as="image"[^>]*>/g) || [];
  const preDesk = pres.find(t => t.includes('media="(min-width: 641px)"')) || "", preMob = pres.find(t => t.includes('media="(max-width: 640px)"')) || "";
  const imgCapa = (doc.match(/<img src="\/assets\/hero-piscina-natural-960\.webp"[^>]*>/) || [""])[0];
  const fonteMob = (doc.match(/<source media="\(max-width: 640px\)" srcset="\/assets\/hero-piscina-natural-retrato[^>]*>/) || [""])[0];
  const at = (t, n) => (t.match(new RegExp(` ${n}="([^"]*)"`)) || [])[1];
  checar("FOTOS-LUCAS preload da capa (desktop) = src/srcset/sizes do <img> do hero", !!imgCapa && at(preDesk, "href") === at(imgCapa, "src") && at(preDesk, "imagesrcset") === at(imgCapa, "srcset") && at(preDesk, "imagesizes") === at(imgCapa, "sizes"));
  checar("FOTOS-LUCAS preload da capa (celular) = srcset/sizes do <source> do recorte vertical", !!fonteMob && at(preMob, "imagesrcset") === at(fonteMob, "srcset") && at(preMob, "imagesizes") === at(fonteMob, "sizes") && pres.length === 2);
}


// ---------- ETAPA 24 — higiene: sem comentários de arquitetura no HTML servido; código do fallback com sufixo aleatório ----------
{
  const rotas = ["/", "/passeios", "/passeios/boat", "/reservar", "/city-tour-paraty", "/onde-usar-meu-voucher", "/contato", "/historia", "/termos-do-passeio", "/politica-de-privacidade", "/cameras", "/nao-existe"];
  for (const c of rotas) {
    const doc = await (await pegar(c)).text();
    checar(`E24 ${c}: nenhum comentário HTML no que o visitante recebe, e nada de D1, /api/eventos, _worker.js ou LEIA-ME`, !doc.includes("<!--") && !["D1", "api/eventos", "_worker.js", "LEIA-ME"].some(x => doc.includes(x)), (doc.match(/<!--/g) || []).length + " comentários");
  }
  const fonte = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  checar("E24 o código-fonte do index.html mantém as notas (a remoção é só na saída do worker)", (fonte.match(/<!--/g) || []).length > 10);
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const trecho = app.slice(app.indexOf("function codigoReserva()"), app.indexOf("function mensagemWhatsApp"));
  checar("E24 codigoReserva (fallback): dia/hora/minuto + 4 caracteres de crypto.getRandomValues", trecho.includes("crypto.getRandomValues") && trecho.includes('"TA-" + base + "-"'));
  // Executa a função de verdade: 200 códigos no mesmo instante, todos no formato e todos diferentes
  const fn = new Function("doisDig", "window", "crypto", trecho + "; return codigoReserva;");
  const gerar = fn(n => String(n).padStart(2, "0"), { crypto: globalThis.crypto }, globalThis.crypto);
  const codigos = Array.from({ length: 200 }, () => gerar());
  checar("E24 200 códigos gerados juntos casam /^TA-[A-Z0-9-]{4,32}$/ e não se repetem", codigos.every(c => /^TA-[A-Z0-9-]{4,32}$/.test(c)) && new Set(codigos).size === 200, codigos.slice(0, 3).join(","));
}


// ---------- ETAPA 23 — nada do Access no cliente; painel fechado sem JWT ----------
{
  const arquivos = ["index.html", "app.js", "boot.js", "motion.js"].map(f => readFileSync(new URL("../site/" + f, import.meta.url), "utf8")).join("\n");
  checar("E23 index.html/app.js e demais JS públicos sem ACCESS_AUD nem cloudflareaccess", !/ACCESS_AUD|cloudflareaccess/i.test(arquivos));
  const servido = await (await pegar("/app.js")).text() + await (await pegar("/")).text();
  checar("E23 o servido ao visitante também não cita ACCESS_AUD/cloudflareaccess", !/ACCESS_AUD|cloudflareaccess/i.test(servido));
  const a = await fetch(BASE + "/admin", { redirect: "manual" }); await a.arrayBuffer();
  const b = await pegar("/api/admin/reservas"); await b.arrayBuffer();
  checar("E23 sem login: /admin → 302 para /admin/entrar e /api/admin/reservas → 403", a.status === 302 && (a.headers.get("location") || "").endsWith("/admin/entrar") && b.status === 403, `${a.status}/${b.status}`);
  const adm = readFileSync(new URL("../site/admin.html", import.meta.url), "utf8");
  checar("E23 admin.html sem AUD, chave ou e-mails embutidos", !/ACCESS_AUD|cloudflareaccess|ADMIN_KEY|X-Admin-Key/i.test(adm));
}


// ---------- ETAPA 22 — domínio oficial, e-mails, SEO do <head>, JSON-LD por rota ----------
{
  const OFICIAL = "https://trindadeadventury.com.br";
  const ANTIGO = "trindade-adventure" + ".pages.dev"; // montado por concatenação para este arquivo não aparecer no rg do domínio antigo
  const locs = [...(await (await pegar("/sitemap.xml")).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]);
  checar("E22 sitemap: 21 <loc>, todos começam com o domínio oficial", locs.length === 21 && locs.every(l => l.startsWith(OFICIAL + "/") || l === OFICIAL + "/"), locs.filter(l => !l.startsWith(OFICIAL)).join(","));
  const robots = await (await pegar("/robots.txt")).text();
  checar("E22 robots.txt: Sitemap oficial e Disallow /admin e /api/", robots.includes(`Sitemap: ${OFICIAL}/sitemap.xml`) && /Disallow: \/admin/.test(robots) && /Disallow: \/api\//.test(robots) && !robots.includes(ANTIGO));
  const dimJpg = rel => { const b = readFileSync(new URL("../site" + rel, import.meta.url)); let i = 2; while (i < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); } return null; };
  const tabela = [];
  for (const loc of locs) {
    const caminho = new URL(loc).pathname;
    const doc = await (await pegar(caminho)).text();
    const get = re => (doc.match(re) || [])[1];
    const titulo = get(/<title>([^<]*)<\/title>/), desc = get(/<meta name="description" content="([^"]*)"/);
    const canon = get(/<link rel="canonical" href="([^"]*)"/), ogUrl = get(/<meta property="og:url" content="([^"]*)"/), ogImg = get(/<meta property="og:image" content="([^"]*)"/);
    const w = Number(get(/<meta property="og:image:width" content="(\d+)"/)), h = Number(get(/<meta property="og:image:height" content="(\d+)"/));
    checar(`E22 ${caminho}: canonical = og:url = ${OFICIAL}${caminho}; og:image no domínio oficial`, canon === OFICIAL + caminho && ogUrl === canon && ogImg.startsWith(OFICIAL + "/assets/"), `${canon} ${ogUrl} ${ogImg}`);
    checar(`E22 ${caminho}: sem o domínio antigo no HTML servido`, !doc.includes(ANTIGO));
    checar(`E22 ${caminho}: title ≤ 60 (${titulo.length}) e description ≤ 160 (${desc.length})`, titulo.length <= 60 && desc.length <= 160, `${titulo.length}/${desc.length}`);
    const dim = ogImg.endsWith(".jpg") ? dimJpg(new URL(ogImg).pathname) : null;
    checar(`E22 ${caminho}: og:image:width/height = dimensões reais do arquivo (${w}×${h})`, !!dim && dim[0] === w && dim[1] === h, JSON.stringify(dim));
    const tipos = [];
    for (const bloco of doc.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      let j; try { j = JSON.parse(bloco[1]); } catch (e) { checar(`E22 ${caminho}: JSON-LD é JSON válido`, false, e.message); continue; }
      tipos.push(j["@type"]);
      if (j["@type"] === "TravelAgency") checar(`E22 ${caminho}: TravelAgency com url, @id, e-mail, sameAs e image no domínio oficial`, j.url === OFICIAL + "/" && j["@id"] === OFICIAL + "/#empresa" && j.email === "contato@trindadeadventury.com.br" && j.image.startsWith(OFICIAL + "/") && JSON.stringify(j.sameAs) === JSON.stringify(["https://www.instagram.com/trindadeadventure/"]) && j.makesOffer.every(o => o.url.startsWith(OFICIAL + "/")), JSON.stringify(j).slice(0, 160));
      if (j["@type"] === "TouristTrip") {
        // Essencial/Adventure/Boat vêm de PLANOS (com agenda); o voo de parapente vem de
        // OFERTAS_SO_WHATSAPP (sem agenda) — por isso não diz "por pessoa" na página.
        const PRECOS = { "/passeios/essencial": ["80", " por pessoa"], "/passeios/adventure": ["150", " por pessoa"], "/passeios/boat": ["400", " por pessoa"], "/city-tour-paraty": ["300", ""], "/passeios/cabeca-do-indio": ["100", " por pessoa"], "/passeios/diversao": ["250", " por pessoa"], "/passeios/praia-do-sono": ["250", " por pessoa"], "/passeios/galhetas": ["200", " por pessoa"] }; // 13/12/2026: preços novos
        const [preco, unidade] = PRECOS[caminho] || [undefined, ""];
        // 24/11/2026: os três passeios sob consulta têm valor por pessoa conforme o grupo (2 pessoas R$ 750 … 8+ R$ 460).
        if (["/passeios/mamangua", "/passeios/saco-bravo"].includes(caminho)) {
          checar(`E22 ${caminho}: TouristTrip com AggregateOffer (R$ 400 por pessoa, BRL; 13/12/2026) igual ao da página`, j.offers && j.offers["@type"] === "AggregateOffer" && j.offers.lowPrice === "400" && j.offers.highPrice === "400" && j.offers.priceCurrency === "BRL" && j.offers.url === OFICIAL + caminho && doc.includes("R$ 400") && doc.includes("sem mínimo de pessoas"), JSON.stringify(j.offers));
          continue;
        }
        checar(`E22 ${caminho}: TouristTrip com Offer (preço ${preco} BRL, InStock) igual ao da página`, j.offers && j.offers.price === preco && j.offers.priceCurrency === "BRL" && j.offers.availability === "https://schema.org/InStock" && j.offers.url === OFICIAL + caminho && j.provider["@id"] === OFICIAL + "/#empresa" && doc.includes("R$ " + preco + unidade), JSON.stringify(j.offers));
      }
      if (j["@type"] === "BreadcrumbList") checar(`E22 ${caminho}: BreadcrumbList começa em Início e termina na própria rota`, j.itemListElement[0].item === OFICIAL + "/" && j.itemListElement.at(-1).item === OFICIAL + caminho && j.itemListElement.every((x, i) => x.position === i + 1), JSON.stringify(j.itemListElement));
    }
    if (caminho === "/onde-usar-meu-voucher") checar(`E22 ${caminho}: sem TouristTrip/Offer próprio (não é passeio / sob consulta)`, !tipos.includes("TouristTrip"), tipos.join());
    checar(`E22 ${caminho}: ${caminho === "/" ? "só o TravelAgency" : "BreadcrumbList presente"}`, caminho === "/" ? tipos.join() === "TravelAgency" : tipos.includes("BreadcrumbList"), tipos.join());
    tabela.push(`${caminho.padEnd(26)} ${String(titulo.length).padStart(2)} ${String(desc.length).padStart(3)} ${w}x${h} ${tipos.join("+")}`);
  }
  console.log("\n  rota                        title desc  og:image  @types\n  " + tabela.join("\n  ") + "\n");
  const nf = await (await pegar("/nao-existe")).text();
  checar("E22 /nao-existe: sem BreadcrumbList nem TouristTrip, sem canonical", !/BreadcrumbList|TouristTrip/.test(nf) && !/rel="canonical"/.test(nf));
  const contato = await (await pegar("/contato")).text(), home = await (await pegar("/")).text(), priv = await (await pegar("/politica-de-privacidade")).text(), termos = await (await pegar("/termos-do-passeio")).text();
  checar("E22 mailto:contato@ no /contato e no rodapé", contato.includes('href="mailto:contato@trindadeadventury.com.br"') && home.includes('<li><a href="mailto:contato@trindadeadventury.com.br">contato@trindadeadventury.com.br</a></li>'));
  checar("E22 mailto:contato@ na Privacidade (12/12: um e-mail só no site)", priv.includes('href="mailto:contato@trindadeadventury.com.br"') && !priv.includes("suporte@") && !termos.includes("suporte@"));
  checar("E22 o placeholder do e-mail do cliente continua voce@email.com", home.includes('placeholder="voce@email.com"'));
  const app = await (await pegar("/app.js?v=20261020-s22")).text();
  checar("E22 app.js sem domínio antigo e com og:image:width/height na navegação", !app.includes(ANTIGO) && app.includes('og:image:width') && app.includes("imagensDim"));
  // Sem política de redirect ativa no ambiente local: localhost nunca redireciona
  const r = await pegar("/passeios?x=1"); await r.arrayBuffer();
  checar("E22 localhost nunca redireciona (200), mesmo com a variável ligada ou não", r.status === 200, r.status);
}


// ---------- ETAPA 21 — Instagram oficial, até 15 pessoas por reserva, sinal Pix de 30% ----------
{
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const raiz = fileURLToPath(new URL("..", import.meta.url));
  const VELHO = "trindadeadventure" + "rj"; // conta que não é do Lucas; montada por concatenação para este arquivo não a citar
  const temVelho = txt => txt.toLowerCase().includes(VELHO);
  // Perfis de parceiros que aparecem no HTML servido: as pousadas ativas (o restaurante do almoço é fictício e sem Instagram desde 17/11, #24).
  const PARCEIROS = [...[], ...(SITE.parceiros.pousadasAtivas.includes("casa-de-madeira") ? ["demadeiratrindade"] : [])];
  let achados = "";
  try { achados = execFileSync("git", ["-C", raiz, "grep", "-n", "-i", VELHO], { encoding: "utf8" }); } catch (e) { achados = e.stdout || ""; }
  checar("E21 nenhum arquivo versionado cita a conta antiga do Instagram (git grep vazio)", achados.trim() === "", achados.trim().slice(0, 200));
  const SOCIAL = "https://www.instagram.com/trindadeadventure/";
  const rotas21 = ["/", "/contato", "/reservar", "/passeios", "/city-tour-paraty", "/onde-usar-meu-voucher", "/historia", "/termos-do-passeio", "/politica-de-privacidade", "/cameras", "/nao-existe"];
  for (const c of rotas21) {
    const doc = await (await pegar(c)).text();
    const hrefs = [...doc.matchAll(/href="([^"]*instagram\.com[^"]*)"/g)].map(m => m[1]);
    const proprios = hrefs.filter(h => !PARCEIROS.some(p => h.endsWith("/" + p)));
    checar(`E21 ${c}: sem a conta antiga e todo link do Instagram da empresa é ${SOCIAL} (parceiros intactos)`, !temVelho(doc) && proprios.length > 0 && proprios.every(h => h === SOCIAL), hrefs.join(" | "));
    for (const bloco of doc.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      const j = JSON.parse(bloco[1]);
      if (j.sameAs) checar(`E21 ${c}: JSON-LD sameAs = [${SOCIAL}]`, JSON.stringify(j.sameAs) === JSON.stringify([SOCIAL]), JSON.stringify(j.sameAs));
      // Só o TravelAgency (descrição da empresa, só em "/") carrega esse texto; a descrição de um
      // TouristTrip é a da própria página (ex.: City tour Paraty, sem limite de pessoas definido ainda).
      if (j["@type"] === "TravelAgency" && j.description) checar(`E21 ${c}: JSON-LD fala de até 15 pessoas por reserva`, /até 15 pessoas por reserva/.test(j.description) && !/20 pessoas/.test(j.description), j.description);
    }
  }
  const app = await (await pegar("/app.js?v=20261020-s21")).text();
  checar("E21 app.js: CFG.instagram = trindadeadventure e sem a conta antiga", /instagram: "trindadeadventure"/.test(app) && !temVelho(app));
  const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  checar("E21 _worker.js: padrão de instagram é trindadeadventure", worker.includes('c.instagram || "trindadeadventure"'));
  const fonteTexto = ["index.html", "app.js", "_worker.js"].map(f => readFileSync(new URL("../site/" + f, import.meta.url), "utf8")).join("\n");
  checar("E21 nenhum '20 pessoas'/'até 20'/'pessoas por horário' nos textos", !/20 pessoas|até 20|máximo · 20|maximo 20|pessoas por horário/i.test(fonteTexto));
  checar("E21 seletor de pessoas: Math.min(limitePaxPedido, capacidade) e limitePaxPedido = 15", /Math\.min\(CFG\.limitePaxPedido, CFG\.capacidade\)/.test(app) && /limitePaxPedido: 15/.test(app) && /const LIMITE_PAX_PEDIDO = 15/.test(worker));
  const home = await (await pegar("/")).text(), reservar = await (await pegar("/reservar")).text(), contato = await (await pegar("/contato")).text(), termos = await (await pegar("/termos-do-passeio")).text();
  // Home nova (24/10/2026): os 4 números do hero (Passeios/Pessoas/Saídas/A partir de) saíram do
  // hero — a informação de "até 15 pessoas" continua em /contato, Termos e no resumo de /reservar.
  checar("E21 /contato: 'Grupo máximo · 15 pessoas por reserva'", contato.includes("<dt>Grupo máximo</dt><dd>15 pessoas por reserva</dd>"));
  checar("E21 /reservar: texto do topo sem cadastro nem pagamento online", reservar.includes("sem cadastro e sem pagamento online"));
  // Pagamento online desligado (o servidor de teste não tem PAGAMENTO_ONLINE=1): sai só o texto de hoje,
  // sem <template data-pagamento> nem o atributo (HTML igual ao de antes, sem depender de JavaScript).
  checar("E21 pagamento desligado: HTML sem data-pagamento e sem os textos do pagamento pelo site", [home, reservar, termos].every(h => !/data-pagamento/.test(h) && !h.includes("Pague por Pix") && !h.includes("Cartão, só na maquininha")) && termos.includes("Não há pagamento pelo site.") && termos.includes("e o envia para a equipe pelo WhatsApp"));
  checar("E21 /reservar: resumo mostra 'Até 15 pessoas por reserva' por padrão", reservar.includes("Até 15 pessoas por reserva."));
  checar("E21 app.js: resumo monta 'pagamento de 100% via Pix' e a garantia de cancelamento", app.includes("pagamento de 100% via Pix") && app.includes("Cancelamento gratuito até 12 h antes da saída"));
  checar("E21 FAQ 'Como pago?' com o valor total (100%)", reservar.includes("Para confirmar a reserva, a equipe pede pelo WhatsApp o valor total via Pix. Não há pagamento pelo site.") /* 24/11/2026: 100% */);
  checar("E21 Termos §2 e §3 com o valor total (100%) e até 15 pessoas", termos.includes("A vaga só fica garantida depois do pagamento do valor total via Pix e da confirmação da equipe pelo WhatsApp. Cada reserva tem até 15 pessoas.") &&
    termos.includes("Para confirmar a reserva, é pago o valor total via Pix, combinado pelo WhatsApp. Não há pagamento pelo site."));
  checar("E21 nenhum texto antigo de pagamento no local/Pix combinado", !/no local, em dinheiro ou cartão, ou por pix|pagamento no local ou por pix/i.test(fonteTexto));
  checar("E21 regras fechadas: 100% via Pix, valor devolvido até 12 h, voucher usado não cancela", /valor total via Pix/.test(termos) && /até 12 anos não pagam/.test(termos + reservar) && /valor pago devolvido/i.test(termos) && /o valor não é devolvido/i.test(termos) && /voucher é usado/.test(termos));
  checar("E21 Boat: ninguém voltou a dizer 'saída única às 8h30'", !/saída única às 0?8[h:]30/i.test(fonteTexto));
  checar("E21 rodapé: 'Passeios sob consulta' aponta para /passeios#sob-consulta", home.includes('<a href="/passeios#sob-consulta">Passeios sob consulta</a>') && !home.includes('<a href="/mamangua"') );
  const pass = await (await pegar("/passeios")).text();
  checar("E21 /passeios tem a seção id=sob-consulta", /<section class="bloco" id="sob-consulta"/.test(pass));
  checar("E21 app.js: navegação SPA mantém o #fragmento e rola até a âncora", app.includes("navegar(normalizarCaminho(url.pathname) + url.search + url.hash)") && app.includes("alvo = ancora"));
  for (const c of ["/", "/contato", "/termos-do-passeio", "/reservar"]) checar(`E21 ${c}: sem marcador TODO/PREENCHER`, !/\bTODO\b|PREENCHER/.test(await (await pegar(c)).text()));
}


// ---------- ETAPA 19 — dados da empresa no rodapé, sem JavaScript ----------
// Cadastur retirado em 24/10/2026 (negocio.cadastur = "" — era igual ao CNPJ, por engano; a busca
// pública mostra uma empresa homônima com outro CNPJ). Campo vazio não aparece: só razão social e CNPJ.
{
  const esperado = "ISF Turismo · CNPJ 64.565.826/0001-80";
  for (const c of ["/", "/passeios/boat", "/onde-usar-meu-voucher", "/nao-existe", "/reservar", "/termos-do-passeio"]) {
    const doc = await (await pegar(c)).text();
    const m = doc.match(/<p class="rodape-legal" id="dadosEmpresa"([^>]*)>([^<]*)<\/p>/);
    checar(`E19 ${c}: #dadosEmpresa com razão social e CNPJ, sem Cadastur, sem hidden`, !!m && !/\bhidden\b/.test(m[1]) && m[2] === esperado, m ? m[1] + "|" + m[2] : "sem parágrafo");
    checar(`E19 ${c}: nenhum "Cadastur" na página`, !/Cadastur/.test(doc), c);
    // Marcadores de pendência (TODO em maiúsculas, PREENCHER): "todo/todos" em português é texto normal e não conta.
    checar(`E19 ${c}: nenhum marcador TODO/PREENCHER no HTML`, !/\bTODO\b|PREENCHER/.test(doc));
  }
  const appjs = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  checar("E19 app.js não duplica nem apaga o parágrafo quando o servidor já o preencheu", appjs.includes("if (!alvo || alvo.textContent.trim()) return;"));
  checar("E19 site-config: razaoSocial e cnpj preenchidos, cadastur vazio", SITE.negocio.razaoSocial === "ISF Turismo" && SITE.negocio.cnpj === "64.565.826/0001-80" && SITE.negocio.cadastur === "");
  const todas = ["/", ...[...(await (await pegar("/sitemap.xml")).text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => new URL(m[1]).pathname)].filter((u, i, a) => a.indexOf(u) === i);
  let sujas = [];
  for (const u of todas) { const d = await (await pegar(u)).text(); if (/\bTODO\b|PREENCHER/.test(d)) sujas.push(u); }
  checar(`E19 as ${todas.length} URLs do sitemap sem marcador TODO/PREENCHER`, todas.length === 21 && !sujas.length, sujas.join(","));
}


// ---------- ETAPA 16 — nada inline incompatível com CSP: /boot.js, fonte sem onload, sem style= ----------
{
  const rotas = ["/", "/passeios", "/passeios/boat", "/reservar", "/contato", "/onde-usar-meu-voucher", "/cameras", "/historia", "/termos-do-passeio", "/politica-de-privacidade", "/nao-existe"];
  for (const c of rotas) {
    const doc = await (await pegar(c)).text();
    const tags = [...doc.matchAll(/<script\b[^>]*>/g)].map(m => m[0]);
    // Auditoria 16/11 (P1.2): o único inline executável é o <script id="boot-inline">, liberado na CSP por hash (bloco P1.2).
    const inline = tags.filter(t => !/\ssrc=/.test(t) && !/type="application\/(json|ld\+json)"/.test(t) && t !== '<script id="boot-inline">');
    checar(`E16 ${c}: nenhum <script> inline executável`, inline.length === 0, inline.join(" "));
    checar(`E16 ${c}: sem onload=/onclick=/onerror= e sem style="`, !/\son(load|click|error)=/i.test(doc) && !/\sstyle="/i.test(doc), (doc.match(/\s(onload|onclick|onerror|style)="[^"]{0,40}/i) || [""])[0]);
  }
  const home = await (await pegar("/")).text();
  // Auditoria 16/11 (P1.2): boot.js virou defer (só ativa as folhas assíncronas); tema, movimento e .js rodam no
  // <script id="boot-inline">, antes do CSS. A fonte do Google não bloqueia (media="print" + data-async, <noscript>).
  checar("E16 / carrega /boot.js?v= com defer", /<script src="\/boot\.js\?v=[^"]+" defer><\/script>/.test(home));
  checar("E16 / boot-inline (tema, movimento, .js) vem antes de qualquer folha de estilo", home.indexOf('<script id="boot-inline">') > 0 && home.indexOf('<script id="boot-inline">') < home.indexOf('<style id="css-critico">') && home.indexOf('<style id="css-critico">') < home.indexOf('rel="stylesheet"'));
  const bootInline = (home.match(/<script id="boot-inline">([\s\S]*?)<\/script>/) || [])[1] || "";
  checar("E16 boot-inline tem tema, movimento e a classe js", ["trindade.tema", "trindade.motion", "data-motion", 'classList.add("js")'].every(s => bootInline.includes(s)));
  checar("E16 / fontes Big Shoulders Display e Work Sans servidas pelo próprio site (11/12): @font-face no css-critico com font-display:swap e preload dos dois .woff2", /<style id="css-critico">@font-face\{font-family:"Big Shoulders Display"[^}]*font-display:swap[^}]*\}@font-face\{font-family:"Work Sans"[^}]*font-display:swap/.test(home) && /<link rel="preload" as="font" type="font\/woff2" href="\/assets\/fontes\/work-sans-latin-v24\.woff2" crossorigin>/.test(home) && /<link rel="preload" as="font" type="font\/woff2" href="\/assets\/fontes\/big-shoulders-display-latin-v24\.woff2" crossorigin>/.test(home) && !home.includes("fonts.googleapis.com"));
  const vBoot = (home.match(/\/boot\.js\?v=([\w.-]+)/) || [])[1];
  const boot = await pegar("/boot.js?v=" + vBoot); const bootJs = await boot.text();
  checar("E16 /boot.js responde 200 como JavaScript e ativa as folhas data-async (media → all)", boot.status === 200 && /javascript/.test(boot.headers.get("content-type") || "") &&
    bootJs.includes("data-async") && bootJs.includes(".media = 'all'"), boot.status);
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  checar("E16 app.js: nenhum style= em template (valores dinâmicos pelo CSSOM)", !/style="/.test(app) && app.includes('style.setProperty("--capacity-ratio"') && app.includes("el.style.background = el.dataset.cor"));
  const css = readFileSync(new URL("../site/estilo.css", import.meta.url), "utf8");
  checar("E16 estilo.css tem as classes que substituíram os style= (sprite-oculto, foco-62, sem-mapa)", css.includes(".sprite-oculto{position:absolute}") && css.includes(".tour-media img.foco-62{object-position:50% 62%}") && css.includes(".mapa-nota.sem-mapa{margin:0 0 14px}"));
}

// ---------- ETAPA 18 — CSP em Report-Only (só HTML) ----------
{
  // Auditoria 16/11 (P1.2): os blocos inline entram por hash (sha256 do texto exato servido). O CSS crítico muda
  // por seção, então a style-src lista um hash por seção; cada página servida tem de bater com um deles.
  const homeCsp = await (await pegar("/")).text();
  const { createHash } = await import("node:crypto");
  const hashTexto = t => "'sha256-" + createHash("sha256").update(t, "utf8").digest("base64") + "'";
  const hashDe = (doc, re) => hashTexto((doc.match(re) || [, "(ausente)"])[1]);
  const hScript = hashDe(homeCsp, /<script id="boot-inline">([\s\S]*?)<\/script>/);
  const politicaHome = (await pegar("/")).headers.get("content-security-policy-report-only") || "";
  const hEstilo = ((politicaHome.match(/style-src 'self' https:\/\/fonts\.googleapis\.com((?: 'sha256-[A-Za-z0-9+\/=]{44}')+)(;|$)/) || [])[1] || "").trim();
  checar("E18 style-src só com 'self', o Google Fonts e hashes (um por seção, sem unsafe-inline)", hEstilo.split(" ").length >= 2, politicaHome);
  for (const c of ["/", "/passeios/essencial", "/reservar", "/contato", "/onde-usar-meu-voucher", "/historia", "/nao-existe"]) {
    const doc = await (await pegar(c)).text();
    const estilos = [...doc.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)];
    checar(`E18 ${c}: o único <style> inline é o css-critico e o hash dele está na style-src`, estilos.length === 1 && /id="css-critico"/.test(estilos[0][0]) && hEstilo.split(" ").includes(hashTexto(estilos[0][1])), estilos.length);
  }
  const esperada = ["default-src 'self'", "script-src 'self' https://challenges.cloudflare.com https://connect.facebook.net https://static.cloudflareinsights.com " + hScript, "style-src 'self' https://fonts.googleapis.com " + hEstilo, "style-src-attr 'none'",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: https://tile.openstreetmap.org https://www.facebook.com", "connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://www.facebook.com https://connect.facebook.net https://cloudflareinsights.com",
    "frame-src https://challenges.cloudflare.com", "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'", "object-src 'none'", "report-uri /api/csp-report", "report-to csp"].join("; ");
  for (const [c, status] of [["/", 200], ["/passeios/boat", 200], ["/nao-existe", 404], ["/reservar", 200], ["/onde-usar-meu-voucher", 200]]) {
    const r = await pegar(c); await r.arrayBuffer(); const h = r.headers;
    checar(`E18 ${c} → ${status} com Content-Security-Policy-Report-Only igual à política definida`, r.status === status && h.get("content-security-policy-report-only") === esperada, h.get("content-security-policy-report-only"));
    checar(`E18 ${c}: Reporting-Endpoints, X-Frame-Options, HSTS sem preload, nenhum ACAO, e nada em enforce`,
      h.get("reporting-endpoints") === 'csp="/api/csp-report"' && h.get("x-frame-options") === "SAMEORIGIN" && h.get("strict-transport-security") === "max-age=31536000; includeSubDomains" &&
      ![...h.keys()].some(k => k.startsWith("access-control-")) && !h.has("content-security-policy"), JSON.stringify([...h]));
  }
  const head = await fetch(BASE + "/passeios/boat", { method: "HEAD", redirect: "manual" });
  checar("E18 HEAD /passeios/boat também leva a CSP Report-Only", head.headers.get("content-security-policy-report-only") === esperada);
  checar("E18 a política tem tile.openstreetmap.org sem curinga e nenhum unsafe-* em lugar nenhum", esperada.includes("https://tile.openstreetmap.org") && !esperada.includes("*.tile") && !/unsafe-/.test(esperada));
  checar("E18 script-src só com 'self', o Turnstile, Pixel da Meta, Cloudflare Insights e o hash do boot-inline (sem inline/eval)", /script-src 'self' https:\/\/challenges\.cloudflare\.com https:\/\/connect\.facebook\.net https:\/\/static\.cloudflareinsights\.com 'sha256-[A-Za-z0-9+\/=]{44}'(;|$)/.test(esperada));
  for (const c of ["/app.js?v=20261020-s16", "/estilo.css?v=20261020-s16", "/assets/og-v2-800.webp", "/manifest.json", "/sitemap.xml", "/api/disponibilidade?data=2030-01-01", "/admin", "/passeios/"]) {
    const r = await pegar(c); await r.arrayBuffer();
    checar(`E18 ${c} (não é página do site) não leva a CSP do site`, !r.headers.has("content-security-policy-report-only") || r.headers.get("content-security-policy-report-only") === "" , r.headers.get("content-security-policy-report-only"));
  }
  const pg = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  checar("E18 _worker.js: CSP_SITE não contém unsafe-inline/unsafe-eval/unsafe-hashes", !/unsafe-(inline|eval|hashes)/.test(pg.slice(pg.indexOf("const CSP_SITE"), pg.indexOf("function comHeadersSeguranca"))));
  checar("E18 o X-Frame-Options não foi removido do wrapper nem do _headers", pg.includes('"x-frame-options": "SAMEORIGIN"') && readFileSync(new URL("../site/_headers", import.meta.url), "utf8").includes("X-Frame-Options: SAMEORIGIN"));
}


// ---------- ETAPA 17 — cache longo só para JS/CSS com ?v= ----------
{
  const { execFileSync, spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const { cpSync, mkdtempSync, rmSync, appendFileSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const amanha = new Date(Date.now() + 864e5).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const home = await (await pegar("/")).text();
  const versoes = Object.fromEntries(["boot.js", "app.min.js", "motion.js", "estilo.min.css"].map(n => [n, (home.match(new RegExp("/" + n.replaceAll(".", "\\.") + "\\?v=([A-Za-z0-9._-]+)")) || [])[1]]));
  for (const [nome, v] of Object.entries(versoes)) {
    const r = await pegar(`/${nome}?v=${v}`); await r.arrayBuffer();
    checar(`E17 /${nome}?v=${v} → 200 com "public, max-age=31536000, immutable"`, r.status === 200 && r.headers.get("cache-control") === "public, max-age=31536000, immutable", `${r.status} ${r.headers.get("cache-control")}`);
    const s = await pegar(`/${nome}`); await s.arrayBuffer();
    checar(`E17 /${nome} (sem ?v=) → não é immutable`, s.status === 200 && !/immutable/.test(s.headers.get("cache-control") || ""), s.headers.get("cache-control"));
    const ruim = await pegar(`/${nome}?v=${encodeURIComponent("x y<z>")}`); await ruim.arrayBuffer();
    checar(`E17 /${nome}?v= inválido → não é immutable`, !/immutable/.test(ruim.headers.get("cache-control") || ""), ruim.headers.get("cache-control"));
  }
  const vazio = await pegar("/app.js?v="); await vazio.arrayBuffer();
  checar("E17 /app.js?v= (vazio) → não é immutable", !/immutable/.test(vazio.headers.get("cache-control") || ""), vazio.headers.get("cache-control"));
  const naoVersionado = await pegar("/manifest.json?v=1"); await naoVersionado.arrayBuffer();
  checar("E17 outros arquivos com ?v= (manifest.json) mantêm o cache do _headers", naoVersionado.headers.get("cache-control") === "public, max-age=86400", naoVersionado.headers.get("cache-control"));
  const falso = await pegar("/arquivo-que-nao-existe.js?v=1"); await falso.arrayBuffer();
  checar("E17 arquivo inexistente com ?v= → 404 no-cache (nunca immutable)", falso.status === 404 && falso.headers.get("cache-control") === "no-cache", `${falso.status} ${falso.headers.get("cache-control")}`);
  const raizHtml = await pegar("/"); await raizHtml.arrayBuffer();
  checar("E17 HTML inalterado: / → max-age=0, must-revalidate", raizHtml.headers.get("cache-control") === "public, max-age=0, must-revalidate", raizHtml.headers.get("cache-control"));
  const dispo = await pegar("/api/disponibilidade?data=" + amanha); await dispo.arrayBuffer();
  checar("E17 API inalterada: no-store", dispo.headers.get("cache-control") === "no-store", dispo.headers.get("cache-control"));
  for (const c of ["/sitemap.xml", "/robots.txt"]) { const r = await pegar(c); await r.arrayBuffer(); checar(`E17 ${c} inalterado (max-age=3600)`, r.headers.get("cache-control") === "public, max-age=3600", r.headers.get("cache-control")); }
  const admin = await pegar("/admin"); await admin.arrayBuffer();
  checar("E17 /admin não ganhou cache longo", !/immutable|max-age=[1-9]/.test(admin.headers.get("cache-control") || ""), admin.headers.get("cache-control"));

  // Toda referência aos arquivos versionados tem ?v= (index.html e app.js). O _worker.js só guarda a LISTA de nomes
  // (VERSIONADOS), que não é uma referência para carregar o arquivo.
  const fontes = ["index.html", "app.js"].map(f => [f, readFileSync(new URL("../site/" + f, import.meta.url), "utf8")]);
  for (const [f, txt] of fontes) {
    const semV = [...txt.matchAll(/["'`(=]\/(app|app\.min|motion|boot)\.js(?!\?v=)|["'`(=]\/estilo(\.min)?\.css(?!\?v=)/g)].map(m => m[0]);
    checar(`E17 ${f}: toda referência a app/motion/boot.js e estilo.css tem ?v=`, semV.length === 0, semV.join(" "));
  }

  // O script de checagem: passa no estado atual e FALHA se um byte do app.js muda sem o ?v= mudar (numa cópia; nada é alterado no repositório)
  const raizRepo = fileURLToPath(new URL("..", import.meta.url));
  const script = fileURLToPath(new URL("./check-versao.mjs", import.meta.url));
  const ok = spawnSync(process.execPath, [script], { encoding: "utf8" });
  checar("E17 check-versao.mjs passa no estado atual", ok.status === 0, ok.stdout + ok.stderr);
  const tmp = mkdtempSync(join(tmpdir(), "versao-"));
  try {
    cpSync(raizRepo + "site", tmp + "/site", { recursive: true, filter: s => !/[\\/]assets[\\/]/.test(s) });
    cpSync(raizRepo + "versoes.json", tmp + "/versoes.json");
    const fonteApp = readFileSync(tmp + "/site/app.js", "utf8");
    appendFileSync(tmp + "/site/app.js", " ");
    const fonteMudou = spawnSync(process.execPath, [script, "--raiz", tmp], { encoding: "utf8" });
    checar("P2.6 check-versao.mjs sai com erro quando o app.js (fonte) muda e o app.min.js não foi gerado de novo", fonteMudou.status === 1 && /app\.min\.js está desatualizado/.test(fonteMudou.stderr), fonteMudou.stdout + fonteMudou.stderr);
    writeFileSync(tmp + "/site/app.js", fonteApp);
    appendFileSync(tmp + "/site/app.min.js", " ");
    const mudou = spawnSync(process.execPath, [script, "--raiz", tmp], { encoding: "utf8" });
    checar("E17 check-versao.mjs sai com erro quando o app.min.js muda 1 byte sem trocar o ?v=", mudou.status === 1 && /app\.min\.js: o conteúdo mudou mas o \?v= continua/.test(mudou.stderr), mudou.stdout + mudou.stderr);
    const idx = readFileSync(tmp + "/site/index.html", "utf8");
    writeFileSync(tmp + "/site/index.html", idx.replace(/\/app\.min\.js\?v=[A-Za-z0-9._-]+/, "/app.min.js?v=teste-novo"));
    const trocou = spawnSync(process.execPath, [script, "--raiz", tmp], { encoding: "utf8" });
    checar("E17 com o ?v= trocado mas sem registrar, ainda pede --atualizar", trocou.status === 1 && /falta registrar/.test(trocou.stderr), trocou.stderr);
    const registrou = spawnSync(process.execPath, [script, "--raiz", tmp, "--atualizar"], { encoding: "utf8" });
    const depois = spawnSync(process.execPath, [script, "--raiz", tmp], { encoding: "utf8" });
    checar("E17 depois de trocar o ?v= e rodar --atualizar, volta a passar", registrou.status === 0 && depois.status === 0, registrou.stderr + depois.stderr);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  const intacto = spawnSync(process.execPath, [script], { encoding: "utf8" });
  checar("E17 o repositório continua intacto depois da demonstração (check-versao passa)", intacto.status === 0, intacto.stderr);
}

// ---------- ETAPA 26 — home nova (24/10/2026): hero, cartões, sob consulta,
//            como funciona, FAQ, quem guia, CTA final, links — no lugar das categorias e do
//            catálogo duplicado "Sete passeios" ----------
{
  const { existsSync } = await import("node:fs");
  const r = await pegar("/");
  const doc = await r.text();
  checar("E26 / responde 200", r.status === 200, r.status);
  checar("E26 / tem exatamente 1 <h1>", (doc.match(/<h1/g) || []).length === 1);

  // Ordem das seções, do topo para baixo. fimHome fecha a fatia em "/inicio": a seção seguinte
  // (passeios) continua inteira no HTML, só com "hidden" — sem isso os testes abaixo (fotos
  // repetidas, style inline, marcador de pendência) pegariam as OUTRAS seções da página também.
  const idx = marcador => doc.indexOf(marcador);
  const pontos = {
    hero: idx('class="hero"'),
    cartoes: idx('id="mais-procurados"'),
    consulta: idx('id="titulo-sob-consulta-home"'),
    como: idx('id="titulo-como-funciona"'),
    faq: idx('id="titulo-faq-home"'),
    guia: idx('id="titulo-quem-guia"'),
    cta: idx('id="titulo-cta-final"'),
    links: idx('class="bloco links-home"'),
    fimHome: idx('<section class="secao" id="passeios"')
  };
  const ordemChecada = ["hero", "cartoes", "consulta", "como", "faq", "guia", "cta", "links", "fimHome"];
  const emOrdem = ordemChecada.every((k, i) => i === 0 || (pontos[ordemChecada[i - 1]] > -1 && pontos[k] > pontos[ordemChecada[i - 1]]));
  checar("E26 a home segue a ordem: hero, 3 cartões, sob consulta, como funciona, FAQ, quem guia, CTA final, links", emOrdem, JSON.stringify(pontos));
  const docHome = doc.slice(pontos.hero, pontos.fimHome);

  // Nada das seções antigas na HOME (categorias, catálogo "Sete passeios", "Um dia", "Cinco praias",
  // "Onde dormir"). "Cinco praias" mudou de página — é validado mais abaixo que ela existe em /historia.
  checar("E26 sem a seção de categorias nem o catálogo antigo na home", !docHome.includes('id="categorias"') && !docHome.includes("Sete passeios saindo de Trindade") && !docHome.includes("Ver os 7 passeios") && !docHome.includes('id="pousadasInicio"') && !docHome.includes('id="catalogoPasseios"') && !docHome.includes("Um dia no Trindade Adventure") && !docHome.includes("Cinco praias e três cachoeiras") && !docHome.includes("Onde dormir"));

  // 05/11/2026: pousadas e voo de parapente saíram do site; o City tour Paraty entrou com cartão
  // em /passeios (checado abaixo), sem cartão nem capa na home.
  // 3 cartões (Essencial, Adventure, Boat), nessa ordem, com Reservar + WhatsApp (Data/Pessoas).
  const fimCartoes = doc.indexOf("</section>", pontos.cartoes);
  const blocoCartoes = doc.slice(pontos.cartoes, fimCartoes);
  const titulosCartoes = [...blocoCartoes.matchAll(/<h3>([^<]+)<\/h3>/g)].map(m => m[1]);
  checar("E26 3 cartões, na ordem Essencial, Adventure, Boat", titulosCartoes.join(",") === "Trindade Essencial,Trindade Adventure,Trindade Boat", titulosCartoes.join(","));
  checar("E26 Adventure com o selo \"Mais completo\"", /Trindade Adventure[\s\S]*?Mais completo|Mais completo[\s\S]{0,400}Trindade Adventure/.test(blocoCartoes));
  for (const [plano, preco] of [["essencial", "80"], ["adventure", "150"], ["boat", "400"]]) {
    checar(`E26 cartão ${plano}: Reservar → /reservar?plano=${plano} e preço R$ ${preco}`, blocoCartoes.includes(`href="/reservar?plano=${plano}"`) && blocoCartoes.includes(`R$ ${preco}`));
  }
  checar("E26 WhatsApp dos 3 cartões pede Data e Pessoas", (blocoCartoes.match(/data-wa="[^"]*Data: ___ · Pessoas: ___/g) || []).length === 3);
  checar("E26 garantia de 12h nos 7 cartões (Diversão 26/11, Cabeça do Índio 08/12, Praia do Sono e Galhetas 13/12)", (blocoCartoes.match(/Cancelamento gratuito até 12 h antes da saída/g) || []).length === 7);
  checar("E26 parapente fora da home (removido do site)", !/parapente/i.test(docHome) && !docHome.includes('id="titulo-prova"'), (docHome.match(/.{0,60}parapente.{0,60}/i) || [""])[0]);
  checar("E26 menu sem o item Parapente (removido) e com Onde usar meu voucher (26/11)", !/<a href="\/voo-de-parapente" data-rota="parapente">Parapente<\/a>/.test(doc) && /<a href="\/onde-usar-meu-voucher" data-rota="pousadas">Onde usar meu voucher<\/a>/.test(doc));

  // Sob consulta: 3 links para as páginas próprias (a pescaria saiu em 17/11, #24).
  const fimConsulta = doc.indexOf("</section>", pontos.consulta);
  const blocoConsulta = doc.slice(pontos.consulta, fimConsulta);
  checar("E26 sob consulta: links para Mamanguá e Saco Bravo, sem Juatinga (saiu em 25/11) nem Pescaria", ["/passeios/mamangua", "/passeios/saco-bravo"].every(h => blocoConsulta.includes(`href="${h}"`)) && !blocoConsulta.includes('href="/passeios/juatinga"') && !blocoConsulta.includes('href="/pescaria"'));

  // Nenhuma foto repetida entre as seções da home (hero e cartões). Só o src= conta —
  // o srcset do mesmo <img> cita de novo o arquivo do próprio src= (outro tamanho), não é repetição.
  const todasFotos = [...docHome.matchAll(/\ssrc="(\/assets\/(?:otim\/)?[A-Za-z0-9_.\-]+\.webp)"/g)].map(m => m[1]);
  const repetidas = todasFotos.filter((s, i) => todasFotos.indexOf(s) !== i);
  checar("E26 nenhuma foto repetida na home", repetidas.length === 0, [...new Set(repetidas)].join(", "));

  // Como funciona: 4 passos.
  const fimComo = doc.indexOf("</section>", pontos.como);
  const blocoComo = doc.slice(pontos.como, fimComo);
  checar("E26 como funciona: 4 passos (escolha, pedido, confirmação com sinal, encontro)", (blocoComo.match(/<li>/g) || []).length === 4 && blocoComo.includes("valor total via Pix") && blocoComo.includes("Praia do Meio"));

  // FAQ: textos iguais aos de /contato e dos Termos (chuva, crianças, cancelamento, o que levar).
  const contatoDoc = await (await pegar("/contato")).text();
  const termosDoc = await (await pegar("/termos-do-passeio")).text();
  const fimFaq = doc.indexOf("</section>", pontos.faq);
  const blocoFaq = doc.slice(pontos.faq, fimFaq);
  checar("E26 FAQ da home: chuva (texto igual ao de /contato)", blocoFaq.includes("Chuva fraca não cancela. Em chuva forte, mar grosso ou risco na trilha, a operação remarca sem custo.") && contatoDoc.includes("Chuva fraca não cancela. Em chuva forte, mar grosso ou risco na trilha, a operação remarca sem custo."));
  checar("E26 FAQ da home: crianças (texto igual ao de /contato)", blocoFaq.includes("Sim, a partir de 6 anos na trilha, sempre acompanhadas de um responsável.") && contatoDoc.includes("Sim, a partir de 6 anos na trilha, sempre acompanhadas de um responsável."));
  checar("E26 FAQ da home: cancelamento (texto igual ao dos Termos §8)", blocoFaq.includes("O cancelamento é gratuito até 12 horas antes da saída, com o valor pago devolvido.") && termosDoc.includes("O cancelamento é gratuito até 12 horas antes da saída, com o valor pago devolvido."));
  checar("E26 FAQ da home: o que levar (texto igual ao de \"Prepare a mochila\")", blocoFaq.includes("Calçado fechado com solado de borracha e protetor solar") && doc.includes("Calçado fechado com solado de borracha e protetor solar"));

  // Quem guia: só o que o site já diz (sem anos nem credencial inventada).
  const fimGuia = doc.indexOf("</section>", pontos.guia);
  const blocoGuia = doc.slice(pontos.guia, fimGuia);
  checar("E26 quem guia: guias locais — sem credencial nem anos inventados", blocoGuia.includes("quem realmente conhece e ama esse lugar") && !/\bABVL\b|\bCBVL\b|anos de experiência|certificad[oa]/i.test(blocoGuia));

  // CTA final: ponto de encontro, mapa, Reservar e WhatsApp.
  const fimCta = doc.indexOf("</section>", pontos.cta);
  const blocoCta = doc.slice(pontos.cta, fimCta);
  checar("E26 CTA final: Praia do Meio, link do mapa, Reservar e WhatsApp", blocoCta.includes("Praia do Meio") && /google\.com\/maps/.test(blocoCta) && blocoCta.includes('href="/reservar"') && /data-wa="[^"]*Data: ___/.test(blocoCta));

  // Links para as páginas próprias, no lugar das seções longas.
  const blocoLinks = doc.slice(pontos.links);
  checar("E26 links: Praias e lugares, História, Pousadas parceiras, Adventure e Pescaria (voltou em 17/11)", ["/historia#titulo-lugares", "/historia", "/onde-usar-meu-voucher", "/passeios/adventure"].every(h => blocoLinks.includes(`href="${h}"`)) && blocoLinks.includes('href="/pescaria"'));

  // "Cinco praias e três cachoeiras" foi para /historia, não apagado.
  const historiaDoc = await (await pegar("/historia")).text();
  checar("E26 \"Cinco praias e três cachoeiras\" mudou para /historia (não foi apagado)", historiaDoc.includes("Cinco praias e três cachoeiras") && historiaDoc.includes("Praia do Cepilho") && historiaDoc.includes('id="titulo-lugares"'));

  checar("E26 site-config: paginas com 22 entradas (praia-do-sono e galhetas em 13/12; cabeca-do-indio em 08/12; com pescaria, parceiros e banana-sofa-stand-up; sem voo-de-parapente, city-tour-paraty, creditos-das-fotos e juatinga)", Object.keys(SITE.paginas).length === 22, Object.keys(SITE.paginas).length);

  checar("E26 sem style= inline na home nova", !docHome.includes("style="));
  checar("E26 sem marcador de pendência na home nova", !/PREENCHER|TODO|\[[A-ZÇÃÕÉ ]{3,}\]/.test(docHome));

  // Hero: 2 CTAs (Reservar e WhatsApp), imagem sem loading=lazy e com fetchpriority=high.
  const blocoHero = doc.slice(pontos.hero, pontos.cartoes);
  checar("E26 hero: sem botões na abertura (saíram em 20/11/2026, pedido do cliente)", !blocoHero.includes(">Reservar meu passeio<") && !blocoHero.includes("Tirar dúvida no WhatsApp"));
  // 26/10/2026: capa nova enviada pelo Lucas (baía de Trindade vista de um mirante). O og:image continua og-v2.jpg.
  // 09/11/2026 (fase C): capa trocada pela foto da piscina natural enviada pelo Lucas (abertura em tela cheia).
  checar("E26 hero: foto da piscina natural (hero-piscina-natural), sem loading=lazy, com fetchpriority=high", /<img[^>]*hero-piscina-natural-960\.webp[^>]*fetchpriority="high"/.test(blocoHero) && !/<img[^>]*hero-piscina-natural[^>]*loading="lazy"/.test(blocoHero) && !/parapente/i.test(blocoHero));
  checar("E26 preload da capa aponta para a mesma foto do hero (hero-piscina-natural)", /<link rel="preload" as="image" href="\/assets\/hero-piscina-natural-960\.webp" imagesrcset="[^"]*hero-piscina-natural-1155\.webp 1155w"/.test(doc));

  // Câmeras: fora do menu e do rodapé (a rota continua existindo).
  checar("E26 \"Câmeras\" saiu do menu e do rodapé (rota /cameras continua existindo)", !doc.includes('data-rota="cameras"') && !/<li><a href="\/cameras">/.test(doc) && SITE.paginas["/cameras"]);

  // Botão fixo de WhatsApp no celular.
  checar("E26 botão fixo de WhatsApp no HTML, com aria-label", /<a class="wa-flutuante"[^>]*aria-label="[^"]+"/.test(doc));
  const cssTxt = readFileSync(new URL("../site/estilo.css", import.meta.url), "utf8");
  checar("E26 CSS: botão de WhatsApp fixo só <= 760px e escondido em /reservar", /@media\(max-width:760px\)\{[\s\S]*?\.wa-flutuante\{/.test(cssTxt) && cssTxt.includes('html[data-rota-atual="reservar"] .wa-flutuante{display:none}'));

  // Barra de clima: altura máx. ~40px, uma linha, sem aviso/recomendação de chuva.
  checar("E26 CSS: #climaBar com min-height 40px (uma linha)", /#climaBar\{[^}]*min-height:40px/.test(cssTxt));
  const appjsTxt = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  checar("E26 app.js: barra de clima sem recomendação/aviso (só temperatura e mar)", !appjsTxt.includes("Mar grosso — barco provavelmente não sai") && !appjsTxt.includes("Chance alta de chuva"));

  // Mamanguá: fotos de terceiros com crédito, em /passeios (consulta-mamangua).
  const passeiosDoc = await (await pegar("/passeios")).text();
  // 26/10/2026: as 3 fotos do Wikimedia saíram (fotos novas do Lucas); o crédito sai do cartão junto com elas.
  const cartaoMamangua = passeiosDoc.slice(passeiosDoc.indexOf('id="consulta-mamangua"'), passeiosDoc.indexOf('id="consulta-', passeiosDoc.indexOf('id="consulta-mamangua"') + 1));
  // 09/11/2026: a foto do Pão de Açúcar (marca d'água fotosincriveis.com.br, de terceiro) saiu do cartão.
  checar("E26 Mamanguá em /passeios: fotos do Lucas sem texto, sem a da marca d'água, sem as do Wikimedia nem o crédito delas no cartão", ["mamangua-igreja-paraty-mirim-recorte", "mamangua-praia-cruzeiro"].every(s => cartaoMamangua.includes(s)) && !cartaoMamangua.includes("mamangua-pao-de-acucar-lucas") && !/mamangua-(vista-pico|barco)/.test(cartaoMamangua) && !cartaoMamangua.includes("Ygaray"));

  // City tour Paraty em /passeios (antes era o cartão do parapente, removido): já checado no bloco CITYTOUR acima.

  checar("E26 /creditos-das-fotos → 200 com a tabela de créditos", (await pegar("/creditos-das-fotos")).status === 200);
}


// ---------- AUDITORIA 16/11 — P0: capa de cada rota eager + fetchpriority=high + preload; as outras lazy ----------
{
  const at = (t, n) => (t.match(new RegExp(` ${n}="([^"]*)"`)) || [])[1];
  const capas = [
    ["/", 'id="inicio"', "abertura-t3-fim-1920"],  // 19/11/2026: capa = último quadro do vídeo de abertura
    ["/passeios", 'id="roteiro-essencial"', "hero-piscina-natural-640"],
    ["/passeios/essencial", 'id="roteiro-essencial"', "hero-piscina-natural-640"],
    ["/passeios/adventure", 'id="roteiro-adventure"', "adv-praia-do-meio-960"],
    ["/passeios/boat", 'id="roteiro-boat"', "boat-enseada-morro-480"], // 25/11/2026: fotos novas do Boat (Galheta, Sono, enseada)
    ["/city-tour-paraty", 'data-secao="city-tour-paraty"', "paraty-centro-historico-praca-960"]
  ];
  for (const [rota, bloco, foto] of capas) {
    const doc = await (await pegar(rota)).text();
    const i = doc.indexOf("<img data-hero", doc.indexOf(bloco));
    const tag = i < 0 ? "" : doc.slice(i, doc.indexOf(">", i) + 1);
    checar(`P0 ${rota}: capa ${foto} sem lazy e com fetchpriority=high`, (posFoto(tag, foto) >= 0 || tag.includes(`src="/assets/${foto}.jpg"`)) && !tag.includes('loading="lazy"') && tag.includes('fetchpriority="high"'), tag.slice(0, 120));
    const altas = (doc.match(/<img [^>]*fetchpriority="high"[^>]*>/g) || []);
    checar(`P0 ${rota}: só uma <img> com fetchpriority=high`, altas.length === 1, altas.map(t => at(t, "src")).join(" "));
    const outras = (doc.match(/<img data-hero[^>]*>/g) || []).filter(t => t !== tag);
    checar(`P0 ${rota}: as outras capas ficam lazy`, outras.length > 0 && outras.every(t => t.includes('loading="lazy"') && !t.includes("fetchpriority")));
    if (rota !== "/") {
      const pre = (doc.match(/<link rel="preload" as="image"[^>]*>/g) || []);
      checar(`P0 ${rota}: um preload, com o src/srcset/sizes da capa`, pre.length === 1 && at(pre[0], "href") === at(tag, "src") && at(pre[0], "imagesrcset") === at(tag, "srcset") && at(pre[0], "imagesizes") === at(tag, "sizes") && pre[0].includes('fetchpriority="high"'), pre.join(" "));
      const head = doc.slice(0, doc.indexOf("</head>"));
      checar(`P0 ${rota}: o preload da capa está no <head>`, pre.length === 1 && head.includes(pre[0]));
    }
  }
  for (const rota of ["/reservar", "/contato", "/historia", "/onde-usar-meu-voucher", "/nao-existe"]) {
    const doc = await (await pegar(rota)).text();
    const capas = (doc.match(/<img data-hero[^>]*>/g) || []);
    checar(`P0 ${rota}: sem capa própria, nenhuma capa com prioridade (todas lazy)`, capas.length === 5 && capas.every(t => t.includes('loading="lazy"') && !t.includes("fetchpriority")));
  }
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  checar("P0 app.js: navegação sem recarregar prioriza a capa da rota (priorizarCapa em aplicarRota e mostrarRoteiro)", /function priorizarCapa\(/.test(app) && (app.match(/priorizarCapa\(/g) || []).length >= 3);
}


// ---------- AUDITORIA 16/11 — P1.2: CSS crítico inline, resto assíncrono, nada bloqueando o primeiro desenho ----------
{
  for (const rota of ["/", "/passeios/essencial", "/reservar", "/contato", "/nao-existe"]) {
    const doc = await (await pegar(rota)).text();
    const head = doc.slice(0, doc.indexOf("</head>")).replace(/<noscript>[\s\S]*?<\/noscript>/g, "");
    const critico = (head.match(/<style id="css-critico">([\s\S]*?)<\/style>/) || [])[1] || "";
    checar(`P1.2 ${rota}: CSS crítico inline (entre 4 e 40 KB)`, critico.length > 4000 && critico.length < 40000, critico.length);
    const folhas = head.match(/<link rel="stylesheet"[^>]*>/g) || [];
    checar(`P1.2 ${rota}: nenhuma folha de estilo bloqueante no <head> (todas media=print + data-async)`, folhas.length === 2 && folhas.every(t => t.includes('media="print"') && t.includes("data-async")), folhas.join(" "));
    const scripts = (head.match(/<script\b[^>]*\ssrc=[^>]*>/g) || []);
    checar(`P1.2 ${rota}: nenhum <script src> bloqueante no <head>`, scripts.every(t => /\s(defer|async)[\s>]/.test(t)), scripts.join(" "));
    const ns = (doc.match(/<noscript>([\s\S]*?)<\/noscript>/g) || []).join("");
    checar(`P1.2 ${rota}: sem JavaScript, o <noscript> carrega o estilo.min.css com o mesmo ?v=`, /<link rel="stylesheet" href="\/estilo\.min\.css\?v=([\w.-]+)">/.test(ns) && ns.match(/estilo\.min\.css\?v=([\w.-]+)/)[1] === head.match(/estilo\.min\.css\?v=([\w.-]+)/)[1]);
  }
  const css = readFileSync(new URL("../site/estilo.css", import.meta.url), "utf8");
  const criticos = {};
  for (const [rota, secao] of [["/", "inicio"], ["/passeios/essencial", "passeios"], ["/reservar", "reservar"], ["/contato", "contato"], ["/onde-usar-meu-voucher", "pousadas"], ["/city-tour-paraty", "city-tour-paraty"], ["/nao-existe", "nao-encontrada"]]) {
    const doc = await (await pegar(rota)).text();
    const critico = criticos[secao] = (doc.match(/<style id="css-critico">([\s\S]*?)<\/style>/) || [])[1] || "";
    checar(`P1.2 ${rota}: CSS crítico traz as regras que escondem/mostram na primeira tela ([hidden], .js, tokens do :root)`, /\[hidden\]/.test(critico) && /\.js /.test(critico) && /--areia:/.test(critico) && /Big Shoulders Display/.test(critico)); /* 26/11: fontes pelo Google Fonts (Expedição), sem @font-face próprio */
    checar(`P1.2 ${rota}: CSS crítico ≤ 45% do estilo.css`, critico.length > 0 && critico.length <= css.length * 0.45, `${critico.length} de ${css.length}`);
    checar(`P1.2 ${rota}: CSS crítico não tem </style nem <!--`, !critico.includes("</style") && !critico.includes("<!--"));
  }
  checar("P1.2 cada seção leva o seu CSS crítico (início ≠ passeios ≠ reservar)", new Set([criticos.inicio, criticos.passeios, criticos.reservar]).size === 3);
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  checar("P1.2 o css-critico do index.html (servido sem o worker) é o da seção inicio", (html.match(/<style id="css-critico">([\s\S]*?)<\/style>/) || [])[1] === criticos.inicio);
}


// ---------- AUDITORIA 16/11 — P1.3: motion.js fora da carga (o comportamento no navegador está em testar-acabamentos.mjs) ----------
// (17/11, #24: a galeria da pescaria saiu junto com a página.)
{
  const versoes = JSON.parse(readFileSync(new URL("../versoes.json", import.meta.url), "utf8"));
  for (const rota of ["/", "/onde-usar-meu-voucher"]) {
    const doc = await (await pegar(rota)).text();
    checar(`P1.3 ${rota}: nenhum <script src> de motion.js na página`, !/<script[^>]*src="\/motion\.js/.test(doc));
    const body = (doc.match(/<body[^>]*>/) || [""])[0];
    checar(`P1.3 ${rota}: <body> leva o endereço do motion.js com o ?v= registrado (e nada da galeria da pescaria)`, body.includes(`data-js-motion="/motion.js?v=${versoes["motion.js"].v}"`) && !body.includes("data-js-galeria"), body);
  }
  for (const n of ["motion.js"]) {
    const r = await pegar(`/${n}?v=${versoes[n].v}`); await r.arrayBuffer();
    checar(`P1.3 /${n}?v=… responde 200 com cache imutável`, r.status === 200 && /immutable/.test(r.headers.get("cache-control") || ""), `${r.status} ${r.headers.get("cache-control")}`);
  }
  const app = readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
  const ac = app.slice(app.indexOf("function ligarAcabamentos()"), app.indexOf("function ligarAcabamentos()") + 4000);
  checar("P1.3 app.js: motion.js só sob pedido, nunca com prefers-reduced-motion", /const pedirMotion = \(\) => \{\s*if \(reduzido\.matches\) return;/.test(ac) && /requestIdleCallback\(pedirMotion/.test(ac) && /dataset\.jsMotion/.test(ac));
  checar("P1.3 app.js: nada da galeria da pescaria", !/jsGaleria|fishingGallery/.test(app));
  checar("P1.3 app.js liga o topo que muda ao rolar (is-scrolled) e é chamado depois da primeira rota", /is-scrolled/.test(ac) && /aplicarRota\(false\);\s*montarOsDemais\(\);\s*ligarAcabamentos\(\);/.test(app));
  const motion = readFileSync(new URL("../site/motion.js", import.meta.url), "utf8");
  checar("P1.3 motion.js não mexe mais no is-scrolled (ficou no app.js)", !/classList\.toggle\('is-scrolled'/.test(motion));
}

// ---------- AUDITORIA 16/11 — P1.6: FAQPage em /contato, igual às perguntas visíveis ----------
{
  const textoVisivel = s => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const faqsDe = doc => [...doc.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])).filter(b => b["@type"] === "FAQPage");
  const doc = await (await pegar("/contato")).text();
  const faqs = faqsDe(doc);
  checar("P1.6 /contato tem exatamente um FAQPage no JSON-LD", faqs.length === 1, faqs.length);
  // O que a pessoa vê: <details> da <div class="faq"> da seção contato, no HTML já servido (sem <template>).
  const ini = doc.indexOf('data-secao="contato"');
  const faqHtml = (doc.slice(ini, doc.indexOf("</section>", ini)).match(/<div class="faq">([\s\S]*?)<\/div>/) || [])[1] || "";
  const visiveis = [...faqHtml.replace(/<template[\s\S]*?<\/template>/g, "").matchAll(/<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(([, p, r]) => [textoVisivel(p), textoVisivel(r)]);
  const doSchema = (faqs[0] && faqs[0].mainEntity || []).map(q => [q.name, q.acceptedAnswer && q.acceptedAnswer.text]);
  checar("P1.6 schema × página: mesmas perguntas e respostas, na mesma ordem", visiveis.length >= 3 && JSON.stringify(visiveis) === JSON.stringify(doSchema), JSON.stringify({ visiveis: visiveis.length, schema: doSchema.length }));
  const q = faqs[0] && faqs[0].mainEntity && faqs[0].mainEntity[0];
  checar("P1.6 FAQPage no formato do Google (Question.name + acceptedAnswer Answer.text, @context schema.org)", !!faqs[0] && faqs[0]["@context"] === "https://schema.org" && faqs[0].mainEntity.every(x => x["@type"] === "Question" && x.acceptedAnswer["@type"] === "Answer" && x.name && x.acceptedAnswer.text));
  checar("P1.6 com o pagamento desligado, a resposta de \"Como pago?\" é a do WhatsApp (a mesma da página)", !!(faqs[0] && faqs[0].mainEntity.find(x => x.name === "Como pago?" && /WhatsApp/.test(x.acceptedAnswer.text))));
  for (const c of ["/", "/reservar", "/passeios/essencial", "/nao-existe"]) {
    checar(`P1.6 ${c} não leva FAQPage`, faqsDe(await (await pegar(c)).text()).length === 0);
  }
  // Variante com o pagamento ligado, direto na função (sem ligar nada no servidor).
  const src = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const ligado = w.faqPageDe(html, true), desligado = w.faqPageDe(html, false);
  const comoPago = f => f.mainEntity.filter(x => x.name === "Como pago?");
  checar("P1.6 faqPageDe: uma resposta de \"Como pago?\" em cada variante, a do site só com o pagamento ligado",
    comoPago(ligado).length === 1 && comoPago(desligado).length === 1 && /Pelo site/.test(comoPago(ligado)[0].acceptedAnswer.text) && !/Pelo site/.test(comoPago(desligado)[0].acceptedAnswer.text) && ligado.mainEntity.length === desligado.mainEntity.length);
}

// ---------- AUDITORIA 16/11 — P1.5: avaliações só de site/dados/avaliacoes.json; lista vazia = nada na página ----------
{
  const arquivo = JSON.parse(readFileSync(new URL("../site/dados/avaliacoes.json", import.meta.url), "utf8"));
  checar("P1.5 site/dados/avaliacoes.json commitado vazio ([])", Array.isArray(arquivo) && arquivo.length === 0, JSON.stringify(arquivo).slice(0, 80));
  const marcadores = (html.match(/<div[^>]*data-avaliacoes[^>]*><\/div>/g) || []).length;
  checar("P1.5 index.html tem os 5 lugares do componente (início + Essencial, Adventure, Boat e Diversão, perto do Reservar)", marcadores === 5, marcadores);
  const ld = doc => [...doc.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1]).join("\n");
  for (const c of ["/", "/passeios", "/passeios/essencial", "/passeios/adventure", "/passeios/boat", "/reservar", "/contato"]) {
    const doc = await (await pegar(c)).text();
    checar(`P1.5 ${c}: com a lista vazia, nenhum componente, marcador, AggregateRating nem Review`,
      !doc.includes('class="avaliacoes"') && !doc.includes("data-avaliacoes") && !/AggregateRating|"Review"/.test(ld(doc)));
  }
  // Com avaliações: 2 exemplos que existem só aqui no teste (nunca no arquivo nem no site).
  const src = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const exemplos = [
    { autor: "Exemplo do Teste A", origem: "Google", nota: 5, texto: "Texto de teste <b>sem</b> valor real.", data: "2026-10-02", link: "https://example.com/avaliacao-a" },
    { autor: "Exemplo do Teste B", origem: "Instagram", nota: 4, texto: "Outro texto de teste.", data: "2026-11-01", link: "https://example.com/avaliacao-b" },
  ];
  const invalidos = [
    { autor: "Sem link", origem: "Google", nota: 5, texto: "x", data: "2026-01-01" },
    { autor: "Nota fora", origem: "Google", nota: 6, texto: "x", data: "2026-01-01", link: "https://example.com/x" },
    { autor: "Origem inventada", origem: "TripAdvisor", nota: 5, texto: "x", data: "2026-01-01", link: "https://example.com/x" },
    { autor: "Link http", origem: "Google", nota: 5, texto: "x", data: "2026-01-01", link: "http://example.com/x" },
    { autor: "", origem: "Google", nota: 5, texto: "x", data: "2026-01-01", link: "https://example.com/x" },
  ];
  const validas = w.avaliacoesValidas([...invalidos, ...exemplos]);
  checar("P1.5 avaliacoesValidas: descarta sem link, nota fora de 1–5, origem que não é Google/Instagram, http e sem autor; mais recente primeiro",
    validas.length === 2 && validas[0].autor === "Exemplo do Teste B", JSON.stringify(validas.map(a => a.autor)));
  checar("P1.5 avaliacoesValidas: arquivo que não é lista vira lista vazia", w.avaliacoesValidas({}).length === 0 && w.avaliacoesValidas(null).length === 0);
  const comp = w.htmlDasAvaliacoes(validas);
  checar("P1.5 componente: média e contagem calculadas da lista (4,5 de 5 · 2 avaliações)", comp.includes("<strong>4,5</strong> de 5 · 2 avaliações no Instagram e no Google"), comp.slice(0, 160));
  checar("P1.5 componente: cada avaliação com nota acessível, texto escapado, link de origem e data", (comp.match(/<li class="avaliacao">/g) || []).length === 2 &&
    comp.includes('aria-label="Nota 5 de 5"') && comp.includes("&lt;b&gt;sem&lt;/b&gt;") && comp.includes('href="https://example.com/avaliacao-a"') && comp.includes('<time datetime="2026-11-01">nov/2026</time>'));
  checar("P1.5 componente: lista vazia não gera nada", w.htmlDasAvaliacoes([]) === "");
  const j = w.jsonLdAvaliacoes(SITE.origem, validas);
  checar("P1.5 JSON-LD: AggregateRating com média e total da lista e Review de cada uma",
    j["@type"] === "TravelAgency" && j["@id"] === SITE.origem + "/#empresa" && j.aggregateRating["@type"] === "AggregateRating" && j.aggregateRating.ratingValue === "4.5" &&
    j.aggregateRating.reviewCount === "2" && j.aggregateRating.bestRating === "5" && j.review.length === 2 &&
    j.review.every(r => r["@type"] === "Review" && r.author.name && r.reviewRating.ratingValue && r.datePublished && r.reviewBody), JSON.stringify(j.aggregateRating));
}

// ---------- AUDITORIA 16/11 — P1.4: fotos em tamanho de exibição (variações em /assets/otim/, originais intactos) ----------
{
  const { readdirSync, statSync, existsSync } = await import("node:fs");
  const dirAssets = new URL("../site/assets/", import.meta.url), dirOtim = new URL("otim/", dirAssets);
  const larguraWebp = b => { // cabeçalho RIFF/WEBP: VP8 (com perdas), VP8L (sem perdas) ou VP8X (estendido)
    const tipo = b.toString("ascii", 12, 16);
    if (tipo === "VP8 ") return (b[26] | (b[27] << 8)) & 0x3fff;
    if (tipo === "VP8L") return 1 + (b[21] | ((b[22] & 0x3f) << 8));
    if (tipo === "VP8X") return 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
    return NaN;
  };
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const tags = html.match(/<(?:img|source|link)\b[^>]*\b(?:srcset|imagesrcset)="[^"]*\/assets\/[^"]*\.webp[^"]*"[^>]*>/g) || [];
  const at = (t, n) => (t.match(new RegExp(`\\s${n}="([^"]*)"`)) || [])[1] || "";
  const forasOtim = [], larguraErrada = [], semArquivo = [], srcFora = [], semSizes = [];
  for (const t of tags) {
    const lista = at(t, "srcset") || at(t, "imagesrcset");
    const cands = lista.split(",").map(c => c.trim().split(/\s+/));
    for (const [url, desc] of cands) {
      if (!url.startsWith("/assets/otim/")) { forasOtim.push(url); continue; }
      const arq = new URL(url.slice("/assets/otim/".length), dirOtim);
      if (!existsSync(arq)) { semArquivo.push(url); continue; }
      if (larguraWebp(readFileSync(arq)) + "w" !== desc) larguraErrada.push(`${url} ${desc} (${larguraWebp(readFileSync(arq))})`);
    }
    const src = at(t, "src") || at(t, "href");
    if (src && !cands.some(([u]) => u === src)) srcFora.push(src);
    if (t.startsWith("<img") && !at(t, "sizes")) semSizes.push(at(t, "src"));
  }
  checar("P1.4 index.html tem fotos com srcset", tags.length > 50, tags.length);
  checar("P1.4 todo srcset/imagesrcset de foto aponta para /assets/otim/", forasOtim.length === 0, [...new Set(forasOtim)].slice(0, 5).join(", "));
  checar("P1.4 cada variação do srcset existe em site/assets/otim/", semArquivo.length === 0, semArquivo.slice(0, 5).join(", "));
  checar("P1.4 o descritor de largura (NNNw) bate com a largura real do arquivo", larguraErrada.length === 0, larguraErrada.slice(0, 5).join(", "));
  checar("P1.4 src/href de cada foto é uma das variações do próprio srcset", srcFora.length === 0, srcFora.slice(0, 5).join(", "));
  checar("P1.4 toda <img> com srcset tem sizes", semSizes.length === 0, semSizes.slice(0, 5).join(", "));
  // originais intactos: cada família otimizada ainda tem os arquivos de origem em site/assets/, e nenhuma
  // variação nova é maior que o maior original da família
  const variacoes = readdirSync(dirOtim).filter(n => n.endsWith(".webp"));
  // Originais em WebP ou, desde 25/11 (fotos JPG da home convertidas), em JPG.
  const originais = readdirSync(dirAssets).filter(n => /\.(webp|jpe?g)$/.test(n));
  const familias = [...new Set(variacoes.map(n => n.replace(/-\d{3,4}\.webp$/, "").replace(/\.webp$/, "")))];
  const semOriginal = familias.filter(f => !originais.some(n => new RegExp(`^${f}(-\\d{3,4})?\\.(webp|jpe?g)$`).test(n)));
  checar("P1.4 os originais continuam em site/assets/ ao lado das variações", familias.length > 30 && semOriginal.length === 0, semOriginal.join(", "));
  const maiores = familias.flatMap(f => {
    const tam = n => statSync(new URL(n, dirAssets)).size;
    const maiorOriginal = Math.max(...originais.filter(n => new RegExp(`^${f}(-\\d{3,4})?\\.(webp|jpe?g)$`).test(n)).map(tam));
    return variacoes.filter(n => n.startsWith(f + "-") && /^\d{3,4}\.webp$/.test(n.slice(f.length + 1)) && statSync(new URL(n, dirOtim)).size > maiorOriginal);
  });
  checar("P1.4 nenhuma variação é maior (em bytes) que o maior original da família", maiores.length === 0, maiores.join(", "));
  // variações usadas no celular (até 640 px de largura) leves: nenhuma acima de 100 KiB
  const pesadas = variacoes.filter(n => /-(\d{3,4})\.webp$/.test(n) && +n.match(/-(\d{3,4})\.webp$/)[1] <= 640 && statSync(new URL(n, dirOtim)).size > 100 * 1024);
  checar("P1.4 variações de até 640 px com no máximo 100 KiB", pesadas.length === 0, pesadas.join(", "));
  // servidas como as outras fotos: image/webp com cache imutável
  const r = await pegar("/assets/otim/" + variacoes[0]);
  checar("P1.4 /assets/otim/* sai como image/webp com cache imutável", r.status === 200 && r.headers.get("content-type") === "image/webp" && (r.headers.get("cache-control") || "").includes("immutable"), `${r.status} ${r.headers.get("content-type")} ${r.headers.get("cache-control")}`);
}

// ---------- AUDITORIA 16/11 — P2: Cadastur só quando existe; logo e sameAs da empresa a partir do site-config ----------
{
  const n = SITE.negocio;
  checar("P2.2 site-config: cadastur commitado vazio (nenhum número inventado)", n.cadastur === "", JSON.stringify(n.cadastur));
  checar("P2.3 site-config: logo, instagram e googleMeuNegocio (vazio até existir o link)", n.logo === "/apple-touch-icon.png" && n.instagram === "https://www.instagram.com/trindadeadventure/" && n.googleMeuNegocio === "", JSON.stringify([n.logo, n.instagram, n.googleMeuNegocio]));
  checar("P2.3 index.html: sameAs não está mais fixo no bloco da empresa", !/"sameAs"/.test(html.slice(html.indexOf('id="ld-empresa"'), html.indexOf("</script>", html.indexOf('id="ld-empresa"')))));
  const png = readFileSync(new URL("../site" + n.logo, import.meta.url));
  const [lw, lh] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  checar(`P2.3 o logo é PNG de pelo menos 112 px (${lw}×${lh})`, png.toString("ascii", 1, 4) === "PNG" && lw >= 112 && lh >= 112, `${lw}x${lh}`);
  const rl = await pegar(n.logo); await rl.arrayBuffer();
  checar("P2.3 o logo é servido (200, image/png)", rl.status === 200 && (rl.headers.get("content-type") || "").startsWith("image/png"), rl.status + " " + rl.headers.get("content-type"));
  for (const c of ["/", "/passeios/essencial", "/reservar", "/contato", "/nao-existe"]) {
    const doc = await (await pegar(c)).text();
    const emp = [...doc.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])).filter(j => j["@type"] === "TravelAgency" && j.makesOffer);
    const j = emp[0] || {};
    checar(`P2.3 ${c}: um TravelAgency com logo em URL absoluta e sameAs só com o Instagram`, emp.length === 1 && j.logo === SITE.origem + "/apple-touch-icon.png" && JSON.stringify(j.sameAs) === JSON.stringify([n.instagram]), JSON.stringify([j.logo, j.sameAs]));
    // (a chave "cadastur" do site-config vai na página; o rótulo "Cadastur" não)
    checar(`P2.2 ${c}: Cadastur vazio = sem identifier no JSON-LD e sem o rótulo na página`, !("identifier" in j) && !/Cadastur/.test(doc), "");
    checar(`P2.3 ${c}: o id interno do bloco não vai para o visitante`, !doc.includes('id="ld-empresa"'));
  }
  // Com dados: valores que existem só aqui no teste (nunca no site-config).
  const src = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  const w = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const com = (extra) => JSON.parse(w.jsonLdDaEmpresa(html, { ...SITE, negocio: { ...n, ...extra } }));
  const cheio = com({ cadastur: " 00.000000.00-0 ", googleMeuNegocio: "https://example.com/perfil-de-teste" });
  checar("P2.2 com número: identifier PropertyValue Cadastur (sem espaços nas pontas)", cheio.identifier && cheio.identifier["@type"] === "PropertyValue" && cheio.identifier.propertyID === "Cadastur" && cheio.identifier.value === "00.000000.00-0", JSON.stringify(cheio.identifier));
  checar("P2.2 com número: aparece no rodapé (mesma função do servidor)", w.textoDaEmpresa({ ...n, cadastur: "00.000000.00-0" }).endsWith(" · Cadastur 00.000000.00-0") && !/Cadastur/.test(w.textoDaEmpresa(n)));
  checar("P2.3 com o link do Google: sameAs = Instagram + Google", JSON.stringify(cheio.sameAs) === JSON.stringify([n.instagram, "https://example.com/perfil-de-teste"]), JSON.stringify(cheio.sameAs));
  const ruim = com({ googleMeuNegocio: "http://example.com/x", instagram: "javascript:alert(1)", logo: "//example.com/x.png", cadastur: "   " });
  checar("P2.2/P2.3 link que não é https (ou //, javascript:) fica de fora; Cadastur só com espaços = nada", !("sameAs" in ruim) && !("logo" in ruim) && !("identifier" in ruim), JSON.stringify([ruim.sameAs, ruim.logo, ruim.identifier]));
  const esc = com({ googleMeuNegocio: "https://example.com/</script><b>" });
  checar("P2.2/P2.3 JSON do bloco escapa \"<\" do Cadastur e não aceita link com \"<\" (nada fecha o <script> por dentro)", !w.jsonLdDaEmpresa(html, { ...SITE, negocio: { ...n, cadastur: "</script>" } }).includes("</script>") && !("sameAs" in esc && esc.sameAs.some(s => s.includes("<"))), "");
  checar("P2.3 o resto do bloco segue o do index.html (makesOffer, geo, taxID)", cheio.makesOffer.length >= 3 && cheio.geo && cheio.taxID === n.cnpj && cheio["@id"] === SITE.origem + "/#empresa");
}

// ---------- AUDITORIA 16/11 — P2.1: endereço oficial sem www (o 301 do www é no Cloudflare, docs/dns-www.md) ----------
{
  const WWW = /www\.trindadeadventury\.com\.br/i;
  checar("P2.1 site-config: origem sem www", SITE.origem === "https://trindadeadventury.com.br", SITE.origem);
  const sitemap = await (await pegar("/sitemap.xml")).text(), robots = await (await pegar("/robots.txt")).text();
  checar("P2.1 sitemap.xml e robots.txt sem www", !WWW.test(sitemap) && !WWW.test(robots) && /<loc>https:\/\/trindadeadventury\.com\.br\//.test(sitemap));
  const rotas = ["/", ...[...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => new URL(m[1]).pathname)].filter((u, i, a) => a.indexOf(u) === i);
  const comWww = [];
  for (const c of rotas) {
    const doc = await (await pegar(c)).text();
    const canon = (doc.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
    if (canon !== "https://trindadeadventury.com.br" + c || WWW.test(doc)) comWww.push(c + " " + canon);
  }
  checar(`P2.1 as ${rotas.length} rotas do sitemap: canonical = endereço sem www e nenhum www no HTML`, rotas.length >= 16 && !comWww.length, comWww.join(" | "));
  const doc = readFileSync(new URL("../docs/dns-www.md", import.meta.url), "utf8");
  checar("P2.1 docs/dns-www.md: CNAME www → apex com proxy e 301 www/* → https://trindadeadventury.com.br/${1}",
    /CNAME/.test(doc) && /Proxied/.test(doc) && doc.includes("https://www.trindadeadventury.com.br/*") && doc.includes("https://trindadeadventury.com.br/${1}") && /\*\*301\*\*/.test(doc));
}

// ---------- AUDITORIA 16/11 — P2.6: a página carrega o app.js e o estilo.css minificados, gerados da fonte atual ----------
{
  const { createHash } = await import("node:crypto");
  const home = await (await pegar("/")).text();
  checar("P2.6 index.html carrega /app.min.js e /estilo.min.css (com ?v=) e não as fontes", /<script src="\/app\.min\.js\?v=[\w.-]+" defer><\/script>/.test(home)
    && /href="\/estilo\.min\.css\?v=[\w.-]+" media="print" data-async/.test(home) && !/["(=]\/app\.js\b/.test(home) && !/["(=]\/estilo\.css\b/.test(home));
  for (const [fonte, gerado, tipo] of [["app.js", "app.min.js", "javascript"], ["estilo.css", "estilo.min.css", "text/css"]]) {
    const v = (home.match(new RegExp("/" + gerado.replaceAll(".", "\\.") + "\\?v=([\\w.-]+)")) || [])[1];
    const r = await pegar(`/${gerado}?v=${v}`); const txt = await r.text();
    const src = readFileSync(new URL("../site/" + fonte, import.meta.url), "utf8");
    const sha = createHash("sha256").update(src.replace(/\r\n/g, "\n")).digest("hex");
    checar(`P2.6 /${gerado}?v=${v}: 200, ${tipo}, immutable e gerado do ${fonte} atual (sha256 no cabeçalho)`, r.status === 200 && (r.headers.get("content-type") || "").includes(tipo)
      && r.headers.get("cache-control") === "public, max-age=31536000, immutable" && txt.startsWith(`/* gerado de ${fonte} por scripts/minificar.mjs`) && txt.includes(`(fonte sha256:${sha})`), `${r.status} ${r.headers.get("content-type")}`);
    checar(`P2.6 ${gerado} ≤ 85% do ${fonte} e sem os comentários da fonte`, txt.length <= src.length * 0.85 && (txt.match(/\/\*/g) || []).length === 1, `${txt.length} de ${src.length}`);
  }
  const app = await (await pegar("/app.min.js")).text();
  checar("P2.6 app.min.js mantém os nomes globais que o HTML e os testes de navegador usam (navegar, ajustarH1)", /function navegar\(/.test(app) && /function ajustarH1\(/.test(app));
  const css = readFileSync(new URL("../site/estilo.css", import.meta.url), "utf8");
  checar("P2.6 estilo.css sem as regras órfãs (nenhum HTML/JS usa mais)", !/\.(pill-ouro|cabeca-linha|hero-linha|links-consulta|parada-num|so-sem-js|hero-fatos)\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")));
}

console.log(`\n${total - falhas}/${total} verificações passaram${falhas ? ` — ${falhas} FALHA(S)` : ""}.\n`);
process.exit(falhas ? 1 : 0);
