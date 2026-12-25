/* ===========================================================================
   Trindade Adventure — backend (Cloudflare Pages, modo _worker.js)

   Um arquivo só. O deploy por arraste-e-solta não compila a pasta /functions
   do Cloudflare, mas aceita este _worker.js. Ele:

   1. responde /api/*   — reservas, disponibilidade, eventos de funil e painel
   2. entrega as páginas — cada endereço do site (/passeios, /reservar,
      /passeios/adventure…) recebe o index.html com título, descrição,
      canonical e Open Graph próprios, lidos da tabela de páginas que fica
      no próprio index.html (<script id="site-config">). Endereço que não
      está na tabela recebe a página "não encontrada" com status 404.
   3. entrega os arquivos — fotos, CSS e JS saem de env.ASSETS. Arquivo que
      não existe responde 404 de verdade, sem cache longo, e nunca o HTML
      da página inicial.

   Ligações (Settings > Bindings no painel do projeto Pages):
     DB       — banco D1 "trindade-adventure"
     (Cloudflare Access protege /admin e /api/admin/* por login de e-mail)

   Regra de ouro: se qualquer coisa falhar aqui, o site estático ainda tem que
   sair. Erro ao montar uma página cai em env.ASSETS.fetch(request), e erros
   na API viram JSON de erro, nunca página quebrada.
   =========================================================================== */

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

const ok = (dados, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: JSON_HEADERS });
const erro = (mensagem, status = 400, extra) =>
  new Response(JSON.stringify({ ok: false, erro: mensagem }), { status, headers: extra ? { ...JSON_HEADERS, ...extra } : JSON_HEADERS });

const ERRO_GENERICO = "Erro interno. Tente de novo ou fale no WhatsApp.";

/* ------------------------------ headers de segurança ------------------------------

   O _headers só vale para o que sai direto do Pages (env.ASSETS); resposta
   montada aqui (JSON da API, 404 em texto, página reescrita) não passa por ele.
   Por isso TODA resposta sai por esta função, que garante os mesmos headers
   em tudo: HTML, 404, arquivos, redirects e API.

   - mantém o que já vem (cache-control, location, link…) e completa os quatro
     headers-base se faltarem. O X-Frame-Options fica: frame-ancestors não vale
     em CSP Report-Only;
   - Strict-Transport-Security sem "preload" (não submeter ao hstspreload.org);
   - tira todo Access-Control-*: o Pages põe "allow-origin: *" nos arquivos e o
     site não tem consumidor de outra origem (a API recusa Origin de fora);
   - API: JSON em UTF-8, nosniff, no-store e CSP "default-src 'none'". */
const HEADERS_BASE = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "geolocation=(), microphone=(), camera=(), payment=()"
};
const HSTS = "max-age=31536000; includeSubDomains";

/* Política de segurança de conteúdo das páginas do site, ENFORCING desde 22/12/2026 (correção total,
   item 15: XSS armazenado no admin + CSP só Report-Only). Antes era Report-Only; a política já era
   estrita (sem unsafe-inline/eval em script, inline só por hash) e o site foi desenhado para ela
   (CSSOM em vez de style=, teste E16 do testar-http). Violações continuam indo para /api/csp-report.
   Valem os mesmos hosts que o site já usa:
   Leaflet e CSS/JS próprios saem do próprio domínio; mapa (tile.openstreetmap.org — o host sem subdomínio,
   "*.tile…" não cobre), clima (open-meteo), fonte (Google Fonts) e o desafio anti-robô da reserva (Turnstile).
   Nunca 'unsafe-inline', 'unsafe-eval' ou 'unsafe-hashes' em script-src. style-src-attr 'none': o site não usa
   atributo style= (valores dinâmicos vão pelo CSSOM). O /admin tem política própria (CSP_ADMIN):
   script/estilo inline dele entram por hash e style= é liberado só ali (o painel usa muito style=
   nos templates); script injetado (XSS) continua bloqueado porque não há unsafe-inline em script.
   Auditoria 16/11 (P1.2): o index.html tem dois blocos inline — o CSS crítico (<style id="css-critico">) e o
   pedaço do boot que precisa rodar antes do primeiro desenho (<script id="boot-inline">). Entram por hash,
   nunca por 'unsafe-inline'. O CSS crítico é um por seção: o do index.html é o da "inicio" e, nas outras
   rotas, aplicarMetadados troca o conteúdo pelo CSS_CRITICO_ROTA da seção (só as regras que pintam a primeira
   tela dela). CSS_CRITICO_ROTA é gravado por scripts/css-critico.mjs e os hashes por scripts/hashes-csp.mjs
   (não editar à mão); testar-http confere que batem com o HTML servido. */
const CSS_CRITICO_ROTA = {"cameras":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.cams{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}.cam{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden}.cam .feed{position:relative;aspect-ratio:16/9;background:#08150e}.cam .osd{position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;color:#e6efe6;font-family:var(--mono);font-size:11px;letter-spacing:.04em;text-shadow:0 1px 3px rgb(0 0 0 / .8)}.cam .osd .tl{position:absolute;top:10px;left:12px;display:flex;align-items:center;gap:6px}.cam .osd .tr{position:absolute;top:10px;right:12px}.cam .osd .bl{position:absolute;bottom:10px;left:12px}.cam .osd .br{position:absolute;bottom:10px;right:12px}.cam-legenda{padding:14px 16px}.cam-legenda b{font-size:15px}.cam-legenda p{margin-top:2px;font-size:13.5px;color:var(--muted)}.scan{position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:repeating-linear-gradient(180deg,rgb(255 255 255 / .035) 0 1px,transparent 1px 3px)}.rec{width:7px;height:7px;border-radius:50%;background:#ff5a4d}html[data-motion=running] .rec{animation:pisca 1.8s infinite}.cena{display:block;width:100%;height:100%}.rodape{margin-top:clamp(88px,10vw,136px);background:var(--surface);border-top:1px solid var(--line)}.rodape-in{max-width:var(--wrap);margin:0 auto;padding:48px var(--gutter) 40px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:32px}@media(max-width:900px){.rodape-in{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){.rodape-in{grid-template-columns:minmax(0,1fr);gap:28px}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}body{overflow-x:clip}h1{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.cam{border-radius:var(--r-lg);box-shadow:var(--vidro-aresta),var(--vidro-profundo)}.rodape{background:#ffffff08;box-shadow:inset 0 1px #ffffff14}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes pisca{0%,45%{opacity:1}50%,95%{opacity:.15}}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","city-tour-paraty":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul,figure{margin:0}p{text-wrap:pretty}img{display:block;max-width:100%}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn .ico{width:18px;height:18px}.btn-primario{background:var(--accent);color:var(--accent-ink)}.btn-largo{width:100%}.link-seta{display:inline-flex;align-items:center;gap:6px;font-size:15px;font-weight:500;text-decoration:none;color:var(--accent);white-space:nowrap}.link-seta .ico{transition:transform .3s var(--ease)}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.bloco{margin-top:var(--espaco-bloco)}.cabeca{max-width:720px;margin-bottom:clamp(24px,3vw,36px)}.cabeca h2{font-size:clamp(28px,3.4vw,44px);font-weight:500;letter-spacing:-.01em;line-height:1.1}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.pagina-cabeca-linha{display:flex;justify-content:space-between;align-items:flex-end;gap:16px 32px;flex-wrap:wrap;max-width:none}.sprite-oculto{position:absolute}.selos-passeio{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:12px 0 0;padding:0;list-style:none;font-size:14px;color:var(--ink-2)}.selos-passeio li{display:flex;align-items:center;gap:6px;max-width:100%;line-height:1.3}.selos-passeio li+li{padding-left:16px;border-left:1px solid var(--line)}.selos-passeio .ico{width:14px;height:14px;flex:none;color:var(--muted)}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.oferta-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:24px;align-items:start}.oferta-info{display:flex;flex-direction:column;align-items:flex-start;gap:16px;padding:clamp(24px,3vw,36px);border-radius:var(--r-lg);background:var(--accent-soft)}.oferta-info>p{color:var(--ink-2)}.oferta-preco{display:flex;flex-direction:column;gap:2px;width:100%;padding:18px 0;border-block:1px solid var(--line-2)}.oferta-preco span{font-size:14px;color:var(--muted)}.oferta-preco strong{font-size:52px;font-weight:500;letter-spacing:0;line-height:1.1;font-variant-numeric:tabular-nums}.oferta-dica{font-size:14.5px;color:var(--muted)!important}@media(max-width:900px){.oferta-grid{grid-template-columns:minmax(0,1fr)}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}.city-tour-capa{min-width:0;margin:0;border-radius:var(--r-lg);overflow:hidden;background:var(--surface-2)}.city-tour-capa img{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover}.city-tour-galeria{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.city-tour-galeria figure{position:relative;margin:0;overflow:hidden;border-radius:var(--r);background:var(--surface-2)}.city-tour-galeria .h{grid-column:span 2;aspect-ratio:16/9}.city-tour-galeria img{position:absolute;top:0;right:0;bottom:0;left:0;width:100%;height:100%;object-fit:cover}@media(max-width:900px){.city-tour-galeria{grid-template-columns:repeat(2,minmax(0,1fr))}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.cabeca h2{font-size:clamp(32px,4.4vw,56px);font-weight:600;letter-spacing:.01em;line-height:1}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}.selos-passeio{justify-content:center}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-primario,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.oferta-info{background:linear-gradient(180deg,#5fb89429,#5fb89412);border:1px solid rgb(95 184 148 / .28);box-shadow:var(--vidro-aresta)}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.btn-primario{-webkit-backdrop-filter:none;backdrop-filter:none}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-primario:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","contato":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,dl,dd{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn .ico{width:18px;height:18px}.btn-primario{background:var(--accent);color:var(--accent-ink)}.btn-secundario{border-color:var(--line-2);color:var(--ink)}.btn-largo{width:100%}.link-seta{display:inline-flex;align-items:center;gap:6px;font-size:15px;font-weight:500;text-decoration:none;color:var(--accent);white-space:nowrap}.link-seta .ico{transition:transform .3s var(--ease)}.caixa{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);padding:24px}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav a[aria-current=page]{color:var(--ink);background:var(--accent-soft)}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav a[aria-current=page]{background:none;color:var(--accent)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}@media(max-width:720px){.tabbar a[aria-current=page]{color:var(--accent);background:var(--accent-soft)}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.contato{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);gap:clamp(24px,4vw,56px);align-items:start}.contato-canais{display:flex;flex-direction:column;gap:12px}.dados{margin:8px 0}.dados div{display:flex;justify-content:space-between;gap:16px;padding:13px 0;border-top:1px solid var(--line);font-size:14.5px}.dados dt{color:var(--muted)}.dados dd{font-weight:500;text-align:right}.faq h2{font-size:24px;font-weight:500;letter-spacing:-.01em;margin-bottom:12px}.faq details{border-top:1px solid var(--line)}.faq summary{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:56px;padding:12px 0;font-size:16.5px;font-weight:500;cursor:pointer;list-style:none}.faq summary::-webkit-details-marker{display:none}.faq summary:after{content:\"\";width:9px;height:9px;flex:none;margin-right:6px;border-right:1.6px solid var(--ink-2);border-bottom:1.6px solid var(--ink-2);transform:translateY(-3px) rotate(45deg);transition:transform .3s var(--ease)}.faq details p{padding:0 0 18px;color:var(--ink-2);max-width:62ch}@media(max-width:900px){.contato{grid-template-columns:minmax(0,1fr)}}.rodape{margin-top:clamp(88px,10vw,136px);background:var(--surface);border-top:1px solid var(--line)}.rodape-in{max-width:var(--wrap);margin:0 auto;padding:48px var(--gutter) 40px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:32px}@media(max-width:900px){.rodape-in{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){.rodape-in{grid-template-columns:minmax(0,1fr);gap:28px}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav a[aria-current=page]{background:none;box-shadow:inset 0 -2px 0 var(--barro);border-radius:0}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-secundario{background:var(--vidro-fundo);border-color:var(--vidro-borda);color:var(--ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),var(--vidro-sombra)}.btn-primario,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}@media(max-width:720px){.tabbar a[aria-current=page]{background:#ffffff24;box-shadow:var(--vidro-brilho)}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.caixa{border-radius:var(--r-lg);box-shadow:var(--vidro-aresta),var(--vidro-profundo)}.rodape{background:#ffffff08;box-shadow:inset 0 1px #ffffff14}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.faq details{margin-bottom:10px;padding-inline:18px;border:1px solid var(--line);border-radius:var(--r);background:#ffffff0b;box-shadow:inset 0 1px #ffffff17}.faq details:last-child{border-bottom:1px solid var(--line)}.btn-secundario,.btn-primario{-webkit-backdrop-filter:none;backdrop-filter:none}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-primario:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","creditos":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.texto-legal{max-width:72ch;font-size:16.5px;line-height:1.75;color:var(--ink-2)}.texto-legal h2{margin:36px 0 10px;font-size:clamp(19px,1.8vw,22px);letter-spacing:-.01em;line-height:1.25;color:var(--ink)}.texto-legal h2:first-child{margin-top:0}.tabela-wrap{overflow-x:auto;margin-top:10px}.tabela-creditos{width:100%;border-collapse:collapse;font-size:15px;min-width:460px}.tabela-creditos th,.tabela-creditos td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}.tabela-creditos th{font-weight:600;color:var(--ink);white-space:nowrap}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","historia":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,figure{margin:0}p{text-wrap:pretty}img{display:block;max-width:100%}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav a[aria-current=page]{color:var(--ink);background:var(--accent-soft)}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav a[aria-current=page]{background:none;color:var(--accent)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.historia-capa{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden}.historia-capa{max-width:880px}.historia-capa img{width:100%;height:auto;object-fit:contain;background:var(--surface-2)}.historia-capa img{max-height:560px;aspect-ratio:380/250}.historia-capa figcaption{padding:16px 20px;font-size:14px;color:var(--ink-2)}.credito{display:inline-block;margin-top:6px;font-size:13.5px}.historia-texto{max-width:68ch;margin:clamp(40px,6vw,64px) 0;font-size:18px;line-height:1.85;color:var(--ink-2)}.historia-texto p:first-child:first-letter{float:left;font-size:3.6em;line-height:.9;padding:8px 10px 0 0;color:var(--accent);font-weight:600}@media(max-width:720px){.historia-texto{font-size:16.5px;line-height:1.8}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}body{overflow-x:clip}h1{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav a[aria-current=page]{background:none;box-shadow:inset 0 -2px 0 var(--barro);border-radius:0}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.historia-capa{border-radius:var(--r-lg);box-shadow:var(--vidro-aresta),var(--vidro-profundo)}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","inicio":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul{margin:0}p{text-wrap:pretty}img{display:block;max-width:100%}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn .ico{width:18px;height:18px}.btn-claro{background:var(--accent);color:var(--accent-ink)}.btn-contorno-claro{border-color:var(--line-2);color:var(--ink)}.link-seta{display:inline-flex;align-items:center;gap:6px;font-size:15px;font-weight:500;text-decoration:none;color:var(--accent);white-space:nowrap}.link-seta .ico{transition:transform .3s var(--ease)}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}.clima-skeleton{max-width:var(--wrap);margin:0 auto;padding:13px var(--gutter);display:flex;gap:14px;min-height:40px;box-sizing:border-box}.clima-skeleton span:not(.sr){display:block;height:14px;width:120px;border-radius:7px;background:var(--line)}.clima-skeleton span:nth-child(3){width:220px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}@media(max-width:720px){.clima-skeleton span:nth-child(3){display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav a[aria-current=page]{color:var(--ink);background:var(--accent-soft)}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav a[aria-current=page]{background:none;color:var(--accent)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}@media(max-width:720px){.tabbar a[aria-current=page]{color:var(--accent);background:var(--accent-soft)}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.hero{display:grid;grid-template-columns:1fr;gap:28px}.hero-foto{border-radius:0;overflow:hidden;background:var(--placeholder)}.hero-foto img{width:100%;height:100%;object-fit:cover;object-position:center 85%;aspect-ratio:4/5}.hero-texto{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;max-width:620px}.hero-titulo{font-family:var(--serifa);font-size:clamp(40px,6vw,64px);font-weight:500;letter-spacing:-.01em;line-height:1.05;color:var(--ink)}.hero-lede{margin-top:18px;max-width:46ch;font-size:clamp(16px,1.35vw,18px);line-height:1.65;color:var(--ink-2)}.hero-acoes{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}@media(min-width:900px){.hero{grid-template-columns:5fr 7fr;align-items:center;gap:40px}}@media(min-width:900px){.hero-foto{order:2;border-radius:var(--r);height:560px}}@media(min-width:900px){.hero-foto img{aspect-ratio:auto;object-position:center 82%}}@media(min-width:900px){.hero-texto{order:1}}@media(max-width:899px){.hero-acoes .btn{flex:1 1 auto}}.sprite-oculto{position:absolute}.galeria-seta{position:absolute;top:50%;translate:0 -50%;width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;background:#ffffffeb;color:#1b1a17;border:1px solid #DDD5C3}.galeria-ant{left:8px}.galeria-seta:disabled{display:none}@media(hover:hover)and (pointer:fine){.galeria-seta{opacity:0;transition:opacity .15s}}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}html[data-motion=running] .hero-foto img{animation:assentar 1.6s var(--ease) both}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}body{overflow-x:clip}h1{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav a[aria-current=page]{background:none;box-shadow:inset 0 -2px 0 var(--barro);border-radius:0}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}html[data-rota-atual=inicio] .topbar:not(.is-scrolled){background:transparent;border-bottom-color:#f2eee52e}html[data-rota-atual=inicio] .topbar:not(.is-scrolled) .nav a:not(.nav-cta){color:#f2eee5}#inicio>.hero{position:relative;isolation:isolate;display:flex;flex-direction:column;gap:0;width:100vw;margin-left:calc(50% - 50vw);margin-top:calc(-1 * var(--topo) - clamp(12px,2vw,24px));min-height:calc(100svh - 40px);padding-top:calc(var(--topo) + clamp(40px,8vh,96px));overflow:hidden;color:#f2eee5}#inicio>.hero .hero-foto{position:absolute;top:0;right:0;bottom:0;left:0;z-index:-2;height:auto;margin:0;border-radius:0;background:#1c2822;order:0}#inicio>.hero .hero-foto img{width:100%;height:100%;aspect-ratio:auto;object-fit:cover;object-position:center 55%}#inicio>.hero:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:linear-gradient(180deg,#080c0a9e,#080c0a26 30%,#080c0a40 58%,#0f1613f0),linear-gradient(90deg,rgb(8 12 10 / .72) 0%,rgb(8 12 10 / .66) 40%,rgb(8 12 10 / .42) 55%,rgb(8 12 10 / .08) 75%,transparent 100%)}#inicio>.hero .hero-texto{order:0;width:100%;max-width:var(--wrap);margin:auto auto 0;padding:0 var(--gutter);display:block}#inicio>.hero .hero-titulo{font:600 clamp(60px,10vw,140px)/.9 var(--serifa);text-transform:uppercase;letter-spacing:.005em;color:#f7f4ec;text-shadow:0 2px 24px rgb(0 0 0 / .35)}.hero-pre{display:block;margin-bottom:14px;font:600 14px/1.3 var(--font);letter-spacing:.18em;color:#e8e3d6;text-shadow:0 1px 8px rgb(0 0 0 / .5)}.hero-grande{display:block}#inicio>.hero .hero-lede{margin-top:22px;max-width:52ch;font-size:14px;line-height:1.7;letter-spacing:.08em;text-transform:uppercase;color:#e8e3d6;text-shadow:0 1px 8px rgb(0 0 0 / .5)}#inicio>.hero .hero-acoes{margin-top:28px}.hero-colunas{list-style:none;width:100%;max-width:var(--wrap);margin:clamp(40px,7vh,80px) auto 0;padding:0 var(--gutter) clamp(24px,4vh,40px);display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.hero-colunas li{display:flex;flex-direction:column;gap:6px;padding:16px 18px;border:1px solid rgb(242 238 229 / .32);background:#0f161359}.hero-colunas li:first-child{box-shadow:inset 0 -2px 0 var(--barro)}.hero-coluna-titulo{font:600 16px/1.2 var(--serifa);letter-spacing:.06em;text-transform:uppercase;color:#f7f4ec}.hero-colunas p:not(.hero-coluna-titulo){font-size:15px;line-height:1.5;color:#ddd8cb}.hero-colunas .link-seta{margin-top:auto;padding-top:4px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#f2eee5}@media(max-width:860px){.hero-colunas{grid-template-columns:1fr;gap:8px}}@media(max-width:860px){.hero-colunas li{display:grid;grid-template-columns:1fr auto;align-items:center;gap:2px 12px;padding:12px 14px}}@media(max-width:860px){.hero-colunas p:not(.hero-coluna-titulo){grid-column:1}}@media(max-width:860px){.hero-colunas .link-seta{grid-column:2;grid-row:1 / span 2;margin:0;padding:0;min-height:44px}}@media(max-width:640px){#inicio>.hero{min-height:calc(100svh - 40px);padding-top:calc(var(--topo) + 28svh)}}@media(max-width:640px){#inicio>.hero .hero-foto{bottom:auto;height:66svh;-webkit-mask-image:linear-gradient(180deg,#000 72%,transparent 100%);mask-image:linear-gradient(180deg,#000 72%,transparent 100%)}}@media(max-width:640px){#inicio>.hero .hero-foto img{object-position:left center}}@media(max-width:640px){#inicio>.hero:before{background:linear-gradient(180deg,rgb(8 12 10 / .72) 0,rgb(8 12 10 / .3) 120px,rgb(8 12 10 / .2) 22%,rgb(8 12 10 / .66) 34%,rgb(8 12 10 / .78) 48%,var(--bg) 60%)}}@media(max-width:640px){#inicio>.hero .hero-titulo{font-size:clamp(56px,17vw,84px)}}@media(max-width:640px){.hero-pre{font-size:13px}}@media(max-width:640px){#inicio>.hero .hero-lede{font-size:13px}}@media(max-width:640px){#inicio>.hero .hero-acoes .btn{flex:1 1 100%}}.fileira-indicador{display:none;position:relative;height:2px;max-width:280px;margin:24px auto 0;background:var(--line);overflow:hidden}@media(prefers-reduced-motion:reduce){html[data-motion] .hero-foto img{animation:none}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-contorno-claro{background:var(--vidro-fundo);border-color:var(--vidro-borda);color:var(--ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),var(--vidro-sombra)}.btn-claro,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}html[data-rota-atual=inicio] .topbar:not(.is-scrolled):before{background:#ffffff0d;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff29}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.hero-colunas li{border-radius:18px;border-color:var(--vidro-borda);background:var(--vidro-fundo);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),var(--vidro-sombra)}.hero-colunas li:first-child{box-shadow:var(--vidro-brilho),var(--vidro-sombra),inset 0 -2px 0 var(--barro)}#inicio>.hero .hero-grande:last-child{padding-bottom:.08em}#inicio>.hero .hero-lede{max-width:none;margin-top:26px;font-size:clamp(15px,1.5vw,20px);letter-spacing:.16em}@media(max-width:640px){#inicio>.hero .hero-titulo{font-size:clamp(44px,13.4vw,70px)}}@media(max-width:640px){#inicio>.hero .hero-lede{margin-top:22px;font-size:14px;letter-spacing:.14em}}.galeria-seta{border-radius:50%;background:var(--vidro-fundo-escuro);border:1px solid rgb(255 255 255 / .34);color:#fff;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 6px 16px -8px #000000b3}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}@media(max-width:720px){.tabbar a[aria-current=page]{background:#ffffff24;box-shadow:var(--vidro-brilho)}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.btn-contorno-claro,.btn-claro{-webkit-backdrop-filter:none;backdrop-filter:none}#inicio>.hero .btn,.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-claro:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}.fileira-controles .fileira-indicador{margin:0;flex:0 1 280px}.fileira-seta{width:44px;height:44px;flex:none;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:var(--vidro-fundo-escuro);border:1px solid rgb(255 255 255 / .34);color:#fff;cursor:pointer;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);transition:background-color .2s,opacity .2s}.fileira-seta:disabled{opacity:.35;cursor:default}.fileira-seta[hidden]{display:none}@keyframes assentar{0%{transform:scale(1.06)}to{transform:none}}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}.hero-pular{display:none}html.abertura-tocando .hero-pular{display:block}.hero-colunas li.hero-coluna-encontro .link-seta{margin-top:0}.hero-colunas li.hero-coluna-encontro a+p{margin-top:10px}@media(max-width:860px){.hero-colunas li.hero-coluna-encontro{display:flex;flex-direction:column;align-items:stretch;gap:2px}.hero-colunas li.hero-coluna-encontro .link-seta{grid-column:auto;grid-row:auto;align-self:flex-start;white-space:normal;padding:10px 0;min-height:44px}}","nao-encontrada":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn-primario{background:var(--accent);color:var(--accent-ink)}.btn-secundario{border-color:var(--line-2);color:var(--ink)}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.pagina-cabeca .selo-404{margin:0 0 8px;font-size:15px;font-weight:600;letter-spacing:.14em;color:var(--accent)}.acoes-404{display:flex;flex-wrap:wrap;gap:10px;max-width:780px}@media(max-width:520px){.acoes-404 .btn{flex:1 1 100%}}.rodape{margin-top:clamp(88px,10vw,136px);background:var(--surface);border-top:1px solid var(--line)}.rodape-in{max-width:var(--wrap);margin:0 auto;padding:48px var(--gutter) 40px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:32px}.rodape h2{font-size:17px;letter-spacing:-.01em;margin-bottom:14px}.rodape ul{display:grid;gap:8px;list-style:none;padding:0;font-size:14.5px;color:var(--ink-2)}.rodape a{color:var(--ink-2);text-decoration:none;overflow-wrap:anywhere}.rodape li{min-width:0}@media(max-width:900px){.rodape-in{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){.rodape-in{grid-template-columns:minmax(0,1fr);gap:28px}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-secundario{background:var(--vidro-fundo);border-color:var(--vidro-borda);color:var(--ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),var(--vidro-sombra)}.btn-primario,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.rodape{background:#ffffff08;box-shadow:inset 0 1px #ffffff14}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.btn-secundario,.btn-primario{-webkit-backdrop-filter:none;backdrop-filter:none}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-primario:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","passeios":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2,h3,h4,:where(div[data-titulo]){margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul,ol,figure{margin:0}p{text-wrap:pretty}img{display:block;max-width:100%}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn .ico{width:18px;height:18px}.btn-primario{background:var(--accent);color:var(--accent-ink)}.btn-secundario{border-color:var(--line-2);color:var(--ink)}.btn-largo{width:100%}.pill{display:inline-flex;align-items:center;padding:3px 10px;border-radius:var(--r);background:var(--surface-2);color:var(--ink-2);font-size:13px;font-weight:500;line-height:1.5;white-space:nowrap}.nota{padding:14px 16px;border-radius:var(--r-sm);background:var(--surface-2);color:var(--ink-2);font-size:14.5px}.nota-ouro{background:var(--gold-soft);color:var(--ink)}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}.clima-skeleton{max-width:var(--wrap);margin:0 auto;padding:13px var(--gutter);display:flex;gap:14px;min-height:40px;box-sizing:border-box}.clima-skeleton span:not(.sr){display:block;height:14px;width:120px;border-radius:7px;background:var(--line)}.clima-skeleton span:nth-child(3){width:220px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}@media(max-width:720px){.clima-skeleton span:nth-child(3){display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar.is-scrolled{border-bottom-color:var(--line)}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav a[aria-current=page]{color:var(--ink);background:var(--accent-soft)}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav a[aria-current=page]{background:none;color:var(--accent)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}@media(max-width:720px){.tabbar a[aria-current=page]{color:var(--accent);background:var(--accent-soft)}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.bloco{margin-top:var(--espaco-bloco)}.cabeca{max-width:720px;margin-bottom:clamp(24px,3vw,36px)}.cabeca h2{font-size:clamp(28px,3.4vw,44px);font-weight:500;letter-spacing:-.01em;line-height:1.1}.cabeca p{margin-top:12px;font-size:17px;color:var(--ink-2);max-width:62ch}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}.galeria{position:relative;aspect-ratio:4/3;background:var(--placeholder);min-height:0}.galeria-trilho{display:flex;height:100%;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scrollbar-width:none;scroll-behavior:smooth;margin:0;padding:0;list-style:none}.galeria-trilho::-webkit-scrollbar{display:none}.galeria-slide{flex:0 0 100%;margin:0;scroll-snap-align:start;scroll-snap-stop:always}.galeria-slide img{width:100%;height:100%;object-fit:cover}.galeria-seta{position:absolute;top:50%;translate:0 -50%;width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;background:#ffffffeb;color:#1b1a17;border:1px solid #DDD5C3}.galeria-ant{left:8px}.galeria-prox{right:8px}.galeria-seta:disabled{display:none}@media(hover:hover)and (pointer:fine){.galeria-seta{opacity:0;transition:opacity .15s}}.galeria-indicador{display:flex;justify-content:space-between;align-items:center;padding:4px 20px 0;min-height:14px}@media(min-width:1024px){.galeria-indicador{padding-inline:24px}}.galeria-pontos{display:flex;gap:6px;margin:0;padding:0;list-style:none}.galeria-pontos i{width:6px;height:6px;border-radius:999px;background:var(--ponto)}.galeria-pontos i.ativo{background:var(--ink);width:18px}.galeria-contador{font-size:13px;color:var(--muted)}@media(prefers-reduced-motion:reduce){.galeria-trilho{scroll-behavior:auto}}.media{position:relative;overflow:hidden;background:var(--surface-2)}.abas{display:flex;gap:24px;width:100%;max-width:100%;overflow-x:auto;padding:0;margin-bottom:24px;border-bottom:1px solid var(--line);scrollbar-width:none}.abas::-webkit-scrollbar{display:none}.aba{display:inline-flex;align-items:center;padding:0 2px;min-height:48px;margin-bottom:-1px;border-bottom:2px solid transparent;border-radius:0;font-size:16px;font-weight:500;color:var(--ink-2);white-space:nowrap;transition:color .2s,border-color .2s}.aba-preco{margin-left:6px;font-size:13.5px;color:var(--muted);font-variant-numeric:tabular-nums}.aba[aria-selected=true]{color:var(--ink);border-bottom-color:var(--ink)}.roteiro{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:20px;align-items:start}.roteiro-resumo{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden}.roteiro-resumo .galeria{aspect-ratio:4/3}@media(min-width:641px){.roteiro-resumo .galeria{aspect-ratio:16/9}}.roteiro-info{display:flex;flex-direction:column;gap:14px;padding:26px 28px 28px}.roteiro-info>p:not(.nota):not(.roteiro-meta){color:var(--ink-2)}.roteiro-titulo{display:flex;justify-content:space-between;align-items:baseline;gap:8px 16px;flex-wrap:wrap}.roteiro-titulo :is(h1,h2){font-size:28px;font-weight:500;letter-spacing:-.01em}.tour-preco{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px}.tour-preco b{font-size:28px;font-weight:600;letter-spacing:0;font-variant-numeric:tabular-nums;color:var(--ink)}.tour-preco span{font-size:14px;color:var(--muted)}.tour-preco-consulta b{font-size:19px}.tour-acoes{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}.tour-acoes .btn{flex:1 1 140px;min-width:0;padding-inline:14px}.roteiro-titulo .tour-preco,.consulta-topo .tour-preco{margin:0;padding:0;border:0}.roteiro-meta{font-size:14px;color:var(--muted)}.incluso{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:20px;padding-top:16px;border-top:1px solid var(--line)}.incluso :is(h2,h3){font-size:14.5px;margin-bottom:10px}.lista-check{display:grid;gap:8px;list-style:none;padding:0}.lista-check li{display:flex;gap:10px;font-size:15px;line-height:1.45;color:var(--ink-2);padding-left:14px;position:relative}.lista-check li:before{content:\"\\2013\";position:absolute;left:0;color:var(--muted)}.lista-check:not(.lista-nao) .ico{display:none}.lista-nao li{color:var(--muted);padding-left:0}.lista-nao li:before{content:none}.lista-nao .ico{color:var(--muted);margin-top:4px}.roteiro-dia{padding:26px 28px;border:1px solid var(--line);border-radius:var(--r-lg)}.roteiro-dia>:is(h2,h3){font-size:16px;margin-bottom:22px}.rota{list-style:none;padding:0}.rota li{position:relative;display:grid;grid-template-columns:40px minmax(0,1fr);gap:14px;padding-bottom:22px}.rota li:not(:last-child):before{content:\"\";position:absolute;left:19.5px;top:42px;bottom:2px;width:1px;background:var(--line-2)}.ponto{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;border:1px solid var(--line-2);background:var(--surface);color:var(--accent)}.ico-parada{width:21px;height:21px}.ponto-ouro{border-color:var(--gold);color:var(--gold)}.rota h4,.rota h3{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:16px;letter-spacing:-.01em;padding-top:8px}.rota p{margin-top:4px;font-size:14.5px;color:var(--muted)}.roteiro-dia .nota{margin-top:4px}@media(max-width:900px){.roteiro{grid-template-columns:minmax(0,1fr)}}@media(max-width:560px){.abas{width:auto;margin-inline:calc(-1 * var(--gutter));padding:0 var(--gutter);gap:0}}@media(max-width:560px){.abas{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:560px){.aba-pre,.aba-preco{display:none}}@media(max-width:560px){.aba{justify-content:center;padding-inline:8px;font-size:16px}}@media(max-width:560px){.roteiro-info,.roteiro-dia{padding:22px 20px}}@media(max-width:560px){.incluso{grid-template-columns:minmax(0,1fr)}}.consultas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.consulta{display:flex;flex-direction:column;gap:14px;min-width:0;padding:24px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden;scroll-margin-top:calc(var(--topo) + 24px)}.consulta>p{color:var(--ink-2);font-size:15px}.consulta>.btn{align-self:flex-start}.consulta .galeria{margin:-24px -24px 0}.consulta .galeria-indicador{padding-inline:0}.galeria-32{aspect-ratio:3/2}.consulta-topo{display:flex;justify-content:space-between;align-items:flex-start;gap:8px 16px;flex-wrap:wrap}.consulta-topo :is(h1,h2,h3){font-size:22px}.consulta-sub{margin-top:4px;font-size:14px;color:var(--muted)}@media(max-width:900px){.consultas{grid-template-columns:minmax(0,1fr)}}@media(max-width:560px){.consulta{padding:20px}}@media(max-width:560px){.consulta .galeria{margin:-20px -20px 0}}.restaurante{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);overflow:hidden}.restaurante .thumb{aspect-ratio:4/3}.restaurante-texto{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:14px;padding:clamp(24px,4vw,48px)}@media(max-width:800px){.restaurante{grid-template-columns:minmax(0,1fr)}}.selos-passeio{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:12px 0 0;padding:0;list-style:none;font-size:14px;color:var(--ink-2)}.selos-passeio li{display:flex;align-items:center;gap:6px;max-width:100%;line-height:1.3}.selos-passeio li+li{padding-left:16px;border-left:1px solid var(--line)}.selos-passeio .ico{width:14px;height:14px;flex:none;color:var(--muted)}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.oferta-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:24px;align-items:start}.city-tour-galeria-col{min-width:0}.oferta-grid .galeria{aspect-ratio:16/9;border-radius:var(--r);overflow:hidden}.oferta-info{display:flex;flex-direction:column;align-items:flex-start;gap:16px;padding:clamp(24px,3vw,36px);border-radius:var(--r-lg);background:var(--accent-soft)}.oferta-info>p{color:var(--ink-2)}.oferta-preco{display:flex;flex-direction:column;gap:2px;width:100%;padding:18px 0;border-block:1px solid var(--line-2)}.oferta-preco span{font-size:14px;color:var(--muted)}.oferta-preco strong{font-size:52px;font-weight:500;letter-spacing:0;line-height:1.1;font-variant-numeric:tabular-nums}.oferta-dica{font-size:14.5px;color:var(--muted)!important}@media(max-width:900px){.oferta-grid{grid-template-columns:minmax(0,1fr)}}.media-vazia{display:grid;place-items:center;color:var(--muted);font-size:14px;background:repeating-linear-gradient(135deg,var(--surface-2) 0 14px,transparent 14px 28px)}.link-texto{font-weight:500;text-decoration:underline}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}body{overflow-x:clip}h1,h2,h3,h4,:where(div[data-titulo]){font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.cabeca h2{font-size:clamp(32px,4.4vw,56px);font-weight:600;letter-spacing:.01em;line-height:1}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav a[aria-current=page]{background:none;box-shadow:inset 0 -2px 0 var(--barro);border-radius:0}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}.selos-passeio{justify-content:center}.aba .aba-pre{margin-right:.25em}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-secundario{background:var(--vidro-fundo);border-color:var(--vidro-borda);color:var(--ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),var(--vidro-sombra)}.btn-primario,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.galeria-seta{border-radius:50%;background:var(--vidro-fundo-escuro);border:1px solid rgb(255 255 255 / .34);color:#fff;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 6px 16px -8px #000000b3}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}@media(max-width:720px){.tabbar a[aria-current=page]{background:#ffffff24;box-shadow:var(--vidro-brilho)}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.consulta,.roteiro-resumo,.roteiro-dia,.restaurante{border-radius:var(--r-lg);box-shadow:var(--vidro-aresta),var(--vidro-profundo)}.consulta,.roteiro-resumo,.restaurante{background:linear-gradient(180deg,#ffffff13,#ffffff09)}.oferta-info{background:linear-gradient(180deg,#5fb89429,#5fb89412);border:1px solid rgb(95 184 148 / .28);box-shadow:var(--vidro-aresta)}.nota{background:#ffffff0d;border:1px solid var(--line)}.pill{border-radius:999px;background:#ffffff17;border:1px solid rgb(255 255 255 / .1)}.ponto{background:#18231e}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.btn-secundario,.btn-primario{-webkit-backdrop-filter:none;backdrop-filter:none}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-primario:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","pousadas":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn .ico{width:18px;height:18px}.btn-primario{background:var(--accent);color:var(--accent-ink)}.link-seta{display:inline-flex;align-items:center;gap:6px;font-size:15px;font-weight:500;text-decoration:none;color:var(--accent);white-space:nowrap}.link-seta .ico{transition:transform .3s var(--ease)}.caixa{background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);padding:24px}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav a[aria-current=page]{color:var(--ink);background:var(--accent-soft)}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav a[aria-current=page]{background:none;color:var(--accent)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.pagina-cabeca-linha{display:flex;justify-content:space-between;align-items:flex-end;gap:16px 32px;flex-wrap:wrap;max-width:none}.sprite-oculto{position:absolute}.lista-check{display:grid;gap:8px;list-style:none;padding:0}.lista-check li{display:flex;gap:10px;font-size:15px;line-height:1.45;color:var(--ink-2);padding-left:14px;position:relative}.lista-check li:before{content:\"\\2013\";position:absolute;left:0;color:var(--muted)}.lista-check:not(.lista-nao) .ico{display:none}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.voucher-regra{display:grid;gap:14px;margin-bottom:clamp(24px,3vw,36px)}.voucher-regra h2{font-size:clamp(20px,2vw,24px);font-weight:500}.pousadas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}[data-pousadas-vazio]{display:flex;flex-direction:column;align-items:flex-start;gap:16px}[data-pousadas-vazio] p{color:var(--ink-2)}@media(max-width:800px){.pousadas{grid-template-columns:minmax(0,1fr)}}.rodape{margin-top:clamp(88px,10vw,136px);background:var(--surface);border-top:1px solid var(--line)}.rodape-in{max-width:var(--wrap);margin:0 auto;padding:48px var(--gutter) 40px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:32px}.rodape h2{font-size:17px;letter-spacing:-.01em;margin-bottom:14px}.rodape ul{display:grid;gap:8px;list-style:none;padding:0;font-size:14.5px;color:var(--ink-2)}.rodape a{color:var(--ink-2);text-decoration:none;overflow-wrap:anywhere}.rodape li{min-width:0}@media(max-width:900px){.rodape-in{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:520px){.rodape-in{grid-template-columns:minmax(0,1fr);gap:28px}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav a[aria-current=page]{background:none;box-shadow:inset 0 -2px 0 var(--barro);border-radius:0}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-primario,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.caixa{border-radius:var(--r-lg);box-shadow:var(--vidro-aresta),var(--vidro-profundo)}.rodape{background:#ffffff08;box-shadow:inset 0 1px #ffffff14}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.btn-primario{-webkit-backdrop-filter:none;backdrop-filter:none}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-primario:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","privacidade":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.texto-legal{max-width:72ch;font-size:16.5px;line-height:1.75;color:var(--ink-2)}.texto-legal h2{margin:36px 0 10px;font-size:clamp(19px,1.8vw,22px);letter-spacing:-.01em;line-height:1.25;color:var(--ink)}.texto-legal h2:first-child{margin-top:0}.texto-legal ul{display:grid;gap:10px;margin:10px 0 0;padding-left:22px}.texto-legal b{color:var(--ink);font-weight:600}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}","reservar":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p,ul{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}input{font:inherit;color:inherit}fieldset{min-width:0;border:0;padding:0;margin:0}::selection{background:var(--accent);color:var(--accent-ink)}.sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:11px 20px;border-radius:var(--r);border:1px solid transparent;font-size:15px;font-weight:600;line-height:1.2;text-align:center;text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,border-color .2s,color .2s}.btn .ico{width:18px;height:18px}.btn-primario{background:var(--accent);color:var(--accent-ink)}.btn-largo{width:100%}.nota{padding:14px 16px;border-radius:var(--r-sm);background:var(--surface-2);color:var(--ink-2);font-size:14.5px}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav a[aria-current=page]{color:var(--ink);background:var(--accent-soft)}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .nav-cta[aria-current=page]{background:var(--accent-hover);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav a[aria-current=page]{background:none;color:var(--accent)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.turnstile-box{display:flex;justify-content:center}.turnstile-box:empty{display:none}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}@media(max-width:720px){.tabbar a[aria-current=page]{color:var(--accent);background:var(--accent-soft)}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#escolhaPlano{min-height:112px}.datas-rolagem{min-height:84px}.reserva{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:24px;align-items:start}.reserva-passos{display:flex;flex-direction:column;gap:16px;min-width:0}.passo{padding:24px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg);scroll-margin-top:calc(var(--topo) + 16px)}.passo-titulo{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:18px;font-size:19px;letter-spacing:-.01em}.passo-titulo>span:first-child{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--accent);color:var(--accent-ink);font-size:14px;font-variant-numeric:tabular-nums}.passo-linha{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 16px;margin-bottom:16px}.passo-linha .passo-titulo{margin-bottom:0}.passo-dica{font-size:14px;color:var(--muted)}.passo-extra{margin-top:16px;font-size:14px;color:var(--muted)}.planos-opcoes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.plano-opcao{position:relative;display:flex;flex-direction:column;gap:4px;padding:16px 18px;min-height:112px;text-align:left;border:1px solid var(--line-2);border-radius:var(--r);background:var(--bg);transition:border-color .2s,background-color .2s,box-shadow .2s}.plano-opcao[aria-pressed=true]{border-color:var(--accent);background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent)}.plano-opcao[aria-pressed=true]:after{content:\"\";position:absolute;top:14px;right:14px;width:20px;height:20px;border-radius:50%;background:var(--accent) url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 8.5l2.6 2.6L12 5.6' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") center/14px no-repeat}.plano-nome{font-size:16px;font-weight:600;padding-right:26px}.plano-preco b{font-size:21px;font-weight:600;letter-spacing:0;font-variant-numeric:tabular-nums}.plano-preco span,.plano-info{font-size:13.5px;color:var(--muted)}@media(max-width:700px){.passo-compacto .plano-opcao{padding:12px 14px;gap:2px}}@media(max-width:700px){.passo-compacto .plano-nome{font-size:14.5px}}@media(max-width:700px){.passo-compacto .plano-preco b{font-size:18px}}@media(max-width:700px){.passo-compacto .plano-info{display:block;font-size:13px;line-height:1.4}}.outra-data{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)}.outra-data input{min-height:44px;padding:8px 10px;border:1px solid var(--line-2);border-radius:var(--r-sm);background:var(--bg);color:var(--ink);font-size:16px}.datas-rolagem{overflow-x:auto;margin:0 -24px;padding:2px 24px 8px;scroll-padding-inline:24px;scroll-snap-type:x proximity;scrollbar-width:thin}.datas{display:flex;gap:8px;width:max-content}.data-btn{display:grid;gap:1px;min-width:66px;padding:10px 8px;text-align:center;border:1px solid var(--line-2);border-radius:var(--r);background:var(--bg);scroll-snap-align:start;transition:border-color .2s,background-color .2s}.data-btn .dsem,.data-btn .mes{font-size:13px;color:var(--muted)}.data-btn .dia{font-size:20px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.2}.data-btn[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}.data-btn[aria-pressed=true] .dsem,.data-btn[aria-pressed=true] .mes{color:inherit;opacity:.85}.selos-passeio{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin:12px 0 0;padding:0;list-style:none;font-size:14px;color:var(--ink-2)}.selos-passeio li{display:flex;align-items:center;gap:6px;max-width:100%;line-height:1.3}.selos-passeio li+li{padding-left:16px;border-left:1px solid var(--line)}.selos-passeio .ico{width:14px;height:14px;flex:none;color:var(--muted)}.btn:disabled{opacity:.45;cursor:not-allowed}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.err{margin-top:8px;color:var(--bad);font-size:14px;font-weight:500}.resumo{position:sticky;top:calc(var(--topo) + 16px);display:flex;flex-direction:column;gap:12px;padding:24px;background:var(--surface);border:1px solid var(--line);border-radius:var(--r-lg)}.resumo-titulo{font-size:17px}.linha{display:flex;justify-content:space-between;gap:12px;font-size:14.5px}.linha span{color:var(--muted)}.linha b{font-weight:500;text-align:right}.linha-sep{padding-top:12px;border-top:1px solid var(--line)}.linha-ouro span,.linha-ouro b{color:var(--gold)}.linha-total{align-items:baseline}.linha-total span{font-size:16px;font-weight:600;color:var(--ink)}.linha-total b{font-size:28px;font-weight:600;letter-spacing:0}.resumo-nota{font-size:13px;color:var(--muted);text-align:center}.resumo-garantia{text-align:center;padding:10px 12px;border-radius:var(--r-sm);background:var(--surface-2)}@media(max-width:960px){.reserva{grid-template-columns:minmax(0,1fr)}}@media(max-width:960px){.resumo{position:static}}@media(max-width:700px){.planos-opcoes{grid-template-columns:minmax(0,1fr)}}@media(max-width:700px){.plano-opcao{min-height:0}}@media(max-width:560px){.passo{padding:20px}}@media(max-width:560px){.datas-rolagem{margin:0 -20px;padding-inline:20px;scroll-padding-inline:20px}}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){html[data-rota-atual=reservar] .wa-flutuante{display:none}}.barra-fixa-reserva{display:none}@media(max-width:760px){#reservar .barra-fixa-reserva{display:flex;align-items:center;justify-content:space-between;gap:12px;position:fixed;left:0;right:0;bottom:var(--tabbar-h,0px);z-index:29;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:var(--bg);border-top:1px solid var(--line);box-shadow:0 -6px 20px -16px #062a1659}}@media(max-width:760px){#reservar .barra-fixa-reserva span{font-size:13px;color:var(--muted)}}@media(max-width:760px){#reservar .barra-fixa-reserva b{display:block;font-size:19px;font-weight:600;letter-spacing:0;color:var(--ink)}}@media(max-width:760px){#reservar .barra-fixa-reserva .btn{min-height:44px;padding-inline:20px}}@media(max-width:760px){#reservar{padding-bottom:78px}}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}@media(hover:hover){.btn{transition:background-color .25s,border-color .25s,color .25s}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav a[aria-current=page]{background:none;box-shadow:inset 0 -2px 0 var(--barro);border-radius:0}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}.selos-passeio{justify-content:center}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.btn{border-radius:999px}.btn-primario,.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.nav .nav-cta[aria-current=page]{background:linear-gradient(180deg,#ffffff5c,#fff0 55%),var(--vidro-verde-hover)}.btn:disabled{box-shadow:none}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}@media(max-width:720px){.tabbar a[aria-current=page]{background:#ffffff24;box-shadow:var(--vidro-brilho)}}@media(max-width:720px){#reservar .barra-fixa-reserva{background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-top-color:var(--vidro-borda)}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}.passo,.resumo{border-radius:var(--r-lg);box-shadow:var(--vidro-aresta),var(--vidro-profundo)}.nota{background:#ffffff0d;border:1px solid var(--line)}.plano-opcao,.data-btn{background:#ffffff0d;border-color:var(--line-2);box-shadow:inset 0 1px #ffffff1a}.plano-opcao[aria-pressed=true]{background:linear-gradient(180deg,#5fb89442,#5fb8941f);box-shadow:inset 0 0 0 1px var(--accent),inset 0 1px #fff3,0 14px 30px -18px #5fb89499}.data-btn[aria-pressed=true]{background:linear-gradient(180deg,#ffffff4d,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;box-shadow:var(--vidro-brilho),0 12px 26px -14px #5fb894b3}.outra-data input{background:#0000003d;border-color:var(--line-2);box-shadow:inset 0 1px 2px #00000059}.field select option{background:#17211c;color:var(--ink)}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.nav .nav-cta[aria-current=page]{border-radius:999px;box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.btn-primario{-webkit-backdrop-filter:none;backdrop-filter:none}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.btn{position:relative;overflow:hidden}.btn-primario:after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;pointer-events:none;background:linear-gradient(115deg,transparent 32%,rgb(255 255 255 / .38) 48%,transparent 64%);transform:translate(-130%)}html[data-motion=running] .btn{transition:transform .28s cubic-bezier(.3,1.5,.5,1),background-color .25s,border-color .25s,box-shadow .3s}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}html[data-rota-atual=\"reservar\"]{scroll-padding-bottom:calc(var(--tabbar-h,65px) + 84px + env(safe-area-inset-bottom))}","termos":":root{--green-900:#062a16;--green-800:#0a4526;--green-700:#0d6b38;--green-400:#35b06a;--green-200:#a9d6ba;--lima:#d5efad;--areia:#F5F1E8;--areia-2:#EFE9DC;--papel:#FFFFFF;--tinta:#1B1A17;--tinta-2:#3D3A33;--apagado:#5C574C;--linha:#DDD5C3;--ponto:#8A8170;--placeholder:#E7E0D0;--mata:#0B4F3A;--mata-escura:#083B2B;--mar:#1F6F8B;--barro:#8A5A00;--barro-soft:#F3E3D3;--wa-icone:#0E7A4A;--wa-fundo:#25D366;--wa-icone-fundo:#0B2E1A;--bg:var(--areia);--surface:var(--papel);--surface-2:var(--areia-2);--ink:var(--tinta);--ink-2:var(--tinta-2);--muted:var(--apagado);--line:var(--linha);--line-2:#B9AE8E;--accent:var(--mata);--accent-hover:var(--mata-escura);--accent-ink:#FFFFFF;--accent-soft:#E3ECE6;--gold:var(--barro);--gold-soft:var(--barro-soft);--agua:var(--mar);--ok:#0d6b38;--warn:#7d6019;--bad:#8f3524;--sombra:0 4px 12px rgb(0 0 0 / .2);--logo-green:var(--mata);--logo-sand:#6f6449;--font:\"Work Sans\",ui-sans-serif,-apple-system,BlinkMacSystemFont,\"Segoe UI\",Helvetica,Arial,sans-serif;--serifa:\"Big Shoulders Display\",\"Arial Narrow\",\"Roboto Condensed\",Impact,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--wrap:1240px;--gutter:clamp(16px,4vw,32px);--r-lg:6px;--r:6px;--r-sm:6px;--espaco-bloco:clamp(72px,9vw,120px);--ease:cubic-bezier(.16,1,.3,1);--topo:72px}:root:root,:root[data-theme]{--bg:#0F1613;--surface:#17211C;--surface-2:#131C18;--areia:#0F1613;--areia-2:#131C18;--papel:#17211C;--tinta:#F2EEE5;--tinta-2:#DDD8CB;--apagado:#BDB6A6;--linha:#2A3A32;--ponto:#8A9A8E;--placeholder:#1C2822;--mata:#5FB894;--mata-escura:#7CC9A8;--mar:#8FC3D6;--barro:#F2B544;--barro-soft:#2A2018;--wa-icone:#5FB894;--ink:#F2EEE5;--ink-2:#DDD8CB;--muted:#BDB6A6;--line:#2A3A32;--line-2:#3F5A4C;--accent:#5FB894;--accent-hover:#7CC9A8;--accent-ink:#0F1613;--accent-soft:#1D3329;--gold:#F2B544;--gold-soft:#2A2018;--agua:#8FC3D6;--ok:#6FCB95;--warn:#D9B46E;--bad:#E7A08C;--sombra:0 4px 12px rgb(0 0 0 / .45);--logo-green:#5FB894;--logo-sand:#C9B98F;color-scheme:dark}#btnTema{display:none}*,*:before,*:after{box-sizing:border-box}[hidden]{display:none!important}html{-webkit-text-size-adjust:100%;scroll-padding-top:calc(var(--topo) + 16px);scrollbar-color:var(--line-2) transparent}body{margin:0;background:var(--bg);color:var(--ink);font:400 16px/1.6 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}h1,h2{margin:0;font-family:var(--serifa);font-weight:500;line-height:1.15;letter-spacing:-.01em;text-wrap:balance}p{margin:0}p{text-wrap:pretty}a{color:var(--accent);text-underline-offset:3px;text-decoration-thickness:1px}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0}::selection{background:var(--accent);color:var(--accent-ink)}.num{font-variant-numeric:tabular-nums}.ico{width:16px;height:16px;flex:none}.pular{position:absolute;left:-9999px;top:0;z-index:100;background:var(--accent);color:var(--accent-ink);padding:12px 18px;border-radius:0 0 var(--r-sm) 0;font-weight:600}#climaBar{background:var(--bg);border-bottom:1px solid var(--line);min-height:40px}.clima-faixa{max-width:var(--wrap);margin:0 auto;padding:8px var(--gutter);display:flex;align-items:center;gap:6px 18px;font-size:13px;line-height:1.3;color:var(--ink-2);overflow:hidden;white-space:nowrap}.clima-agora{display:inline-flex;align-items:center;gap:6px;color:var(--accent)}.clima-agora b{font-size:14.5px;font-weight:600;color:var(--ink)}.clima-agora span{color:var(--ink-2)}.clima-local{color:var(--muted)!important}.clima-onda{display:inline-flex;align-items:center;gap:5px;color:var(--muted)}.clima-onda b{font-weight:600;color:var(--ink)}.clima-meta{margin-left:auto;display:inline-flex;align-items:center;gap:10px;color:var(--muted);font-size:13px}.clima-acao{color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-size:13px;min-height:24px}@media(max-width:720px){.clima-faixa{gap:5px 12px;font-size:13px}}@media(max-width:720px){.clima-onda,.clima-local{display:none}}.topbar{position:sticky;top:0;z-index:40;background:var(--bg);border-bottom:1px solid transparent;transition:border-color .3s}.topbar-in{max-width:var(--wrap);margin:0 auto;padding:12px var(--gutter);display:flex;align-items:center;gap:12px;min-height:var(--topo)}.brand{display:flex;align-items:center;flex:none;margin-right:auto;text-decoration:none;border-radius:8px}.wordmark{display:block;width:164px;height:auto}.nav{display:flex;align-items:center;gap:2px}.nav a{padding:9px 14px;border-radius:var(--r);font-size:14.5px;font-weight:500;color:var(--ink-2);text-decoration:none;white-space:normal;overflow-wrap:anywhere;transition:background-color .2s,color .2s}.nav .nav-cta{margin-left:8px;background:var(--accent);color:var(--accent-ink)}.nav .so-menu{display:none}.icon-btn{width:44px;height:44px;border-radius:var(--r);display:grid;place-items:center;color:var(--ink-2);flex:none}.menu-toggle{display:none;align-items:center;gap:10px;min-height:44px;padding:0 16px;border-radius:var(--r);border:1px solid var(--line-2);font-size:14.5px;font-weight:500}.menu-toggle-icone{position:relative;width:16px;height:10px}.menu-toggle-icone i{position:absolute;left:0;right:0;height:1.6px;border-radius:2px;background:currentColor;transition:transform .35s var(--ease),top .35s var(--ease)}.menu-toggle-icone i:first-child{top:0}.menu-toggle-icone i:last-child{top:8.4px}.menu-fundo{position:fixed;top:0;right:0;bottom:0;left:0;z-index:35;background:#03120b6b}@media(max-width:1040px){.js .menu-toggle{display:inline-flex}}@media(max-width:1040px){.js .nav{display:none;position:absolute;top:100%;left:0;right:0;flex-direction:column;align-items:stretch;gap:0;max-height:calc(100dvh - var(--topo));overflow-y:auto;overscroll-behavior:contain;padding:8px var(--gutter) 24px;background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sombra)}}@media(max-width:1040px){.js .nav a,.js .nav .so-menu{display:flex;align-items:center;min-height:54px;padding:0 4px;border-radius:0;border-bottom:1px solid var(--line);font-size:18px;color:var(--ink)}}@media(max-width:1040px){.js .nav .nav-cta{order:10;justify-content:center;margin:20px 0 0;border:0;border-radius:var(--r);min-height:52px;background:var(--accent);color:var(--accent-ink)}}@media(max-width:720px){:root{--topo:64px}}@media(max-width:720px){.wordmark{width:136px}}@media(max-width:720px){.topbar-in{gap:6px}}.tabbar{display:none}@media(max-width:720px){:root{--tabbar-h:65px}}@media(max-width:720px){body{padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}}@media(max-width:720px){html{scroll-padding-bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 12px)}}@media(max-width:720px){.tabbar{display:grid;grid-template-columns:repeat(4,1fr);position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--bg);border-top:1px solid var(--line);padding:6px 6px calc(6px + env(safe-area-inset-bottom))}}@media(max-width:720px){.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:52px;justify-content:center;border-radius:14px;font-size:13px;font-weight:500;color:var(--ink-2);text-decoration:none}}@media(max-width:720px){.tabbar svg{width:22px;height:22px}}main{max-width:var(--wrap);margin:0 auto;padding:clamp(12px,2vw,24px) var(--gutter) 0;min-height:60vh}.pagina-cabeca{padding-top:clamp(20px,4vw,48px);margin-bottom:clamp(28px,4vw,48px);max-width:780px}.pagina-cabeca [data-titulo]{font-size:clamp(36px,5.4vw,56px);font-weight:500;letter-spacing:-.01em;line-height:1.05}.pagina-cabeca p{margin-top:16px;font-size:clamp(16.5px,1.4vw,18px);color:var(--ink-2);max-width:62ch}.sprite-oculto{position:absolute}#modalTermos{width:min(720px,calc(100vw - 24px));max-height:min(88dvh,860px);margin:auto;padding:0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);color:var(--ink)}#modalTermos::backdrop{background:#0617109e}.wa-flutuante{display:none}@media(max-width:760px){.wa-flutuante{display:flex;align-items:center;justify-content:center;position:fixed;right:16px;bottom:calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 16px);z-index:28;width:52px;height:52px;border-radius:50%;background:var(--wa-fundo);color:var(--wa-icone-fundo);box-shadow:var(--sombra)}}@media(max-width:760px){.wa-flutuante .ico{width:26px;height:26px}}@media(max-width:760px){#reservar{padding-bottom:78px}}.texto-legal{max-width:72ch;font-size:16.5px;line-height:1.75;color:var(--ink-2)}.texto-legal h2{margin:36px 0 10px;font-size:clamp(19px,1.8vw,22px);letter-spacing:-.01em;line-height:1.25;color:var(--ink)}.texto-legal h2:first-child{margin-top:0}.texto-legal b{color:var(--ink);font-weight:600}html[data-motion=running] .secao:not([hidden]){animation:chegar .45s var(--ease)}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}body{overflow-x:clip}h1,h2{font-family:var(--serifa);font-weight:600;text-transform:uppercase;letter-spacing:.01em;line-height:1.05}.pagina-cabeca [data-titulo]{font-size:clamp(40px,6vw,72px);font-weight:600;letter-spacing:.01em;line-height:.98}@media(min-width:1041px){.nav a{font-size:13px;letter-spacing:.1em;text-transform:uppercase;padding:9px 12px}}@media(min-width:1041px){.nav .nav-cta{letter-spacing:.1em}}:root{--vidro-blur:blur(22px) saturate(180%);--vidro-blur-leve:blur(12px) saturate(150%);--vidro-fundo:rgb(255 255 255 / .1);--vidro-fundo-hover:rgb(255 255 255 / .18);--vidro-fundo-forte:rgb(18 27 22 / .55);--vidro-fundo-escuro:rgb(10 16 13 / .42);--vidro-verde:rgb(242 181 68 / .94);--vidro-verde-hover:rgb(247 199 108 / .96);--vidro-borda:rgb(255 255 255 / .24);--vidro-brilho:inset 0 1px 0 rgb(255 255 255 / .36),inset 0 -1px 0 rgb(255 255 255 / .06);--vidro-sombra:0 10px 28px -14px rgb(0 0 0 / .6)}@media(prefers-reduced-transparency:reduce){:root{--vidro-blur:none;--vidro-blur-leve:none;--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){:root{--vidro-fundo:#1F2B25;--vidro-fundo-hover:#27362E;--vidro-fundo-forte:#131C18;--vidro-fundo-escuro:#101814;--vidro-verde:#5FB894;--vidro-verde-hover:#7CC9A8}}.nav .nav-cta{background:linear-gradient(180deg,#ffffff52,#fff0 55%),var(--vidro-verde);border-color:#ffffff61;color:var(--accent-ink);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 10px 26px -12px #5fb894a6}.topbar{background:transparent;border-bottom-color:transparent}.topbar:before{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:var(--vidro-fundo-forte);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border-bottom:1px solid rgb(255 255 255 / .12);box-shadow:inset 0 1px #ffffff14,0 12px 30px -22px #000c}@media(min-width:1041px){.nav a{border-radius:999px}}.menu-toggle{border-radius:999px;background:var(--vidro-fundo);border-color:var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho)}@media(max-width:1040px){.js .nav{background:#121b16b3;-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);border:1px solid var(--vidro-borda);border-top:0;border-radius:0 0 24px 24px;box-shadow:var(--vidro-brilho),0 24px 40px -24px #000000b3}}@media(max-width:1040px){.js .nav .nav-cta{border-radius:999px}}#climaBar{background:#0f1613c7;-webkit-backdrop-filter:var(--vidro-blur-leve);backdrop-filter:var(--vidro-blur-leve);border-bottom-color:#ffffff14}.wa-flutuante{box-shadow:var(--vidro-brilho),var(--sombra);border:1px solid rgb(255 255 255 / .35)}@media(max-width:720px){:root{--tabbar-h:78px}}@media(max-width:720px){.tabbar{left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));padding:6px;border-radius:30px;background:var(--vidro-fundo-forte);border:1px solid var(--vidro-borda);-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur);box-shadow:var(--vidro-brilho),0 18px 40px -16px #000000bf}}@media(max-width:720px){.tabbar a{border-radius:24px}}:root:root,:root[data-theme]{--r-lg:24px;--r:16px;--r-sm:12px;--surface:rgb(255 255 255 / .055);--surface-2:rgb(255 255 255 / .035);--line:rgb(255 255 255 / .11);--line-2:rgb(255 255 255 / .22);--vidro-aresta:inset 0 1px 0 rgb(255 255 255 / .12),inset 0 0 0 1px rgb(255 255 255 / .02);--vidro-profundo:0 28px 50px -34px rgb(0 0 0 / .75)}@media(prefers-reduced-transparency:reduce){:root:root,:root[data-theme]{--surface:#17211C;--surface-2:#131C18;--line:#2A3A32;--line-2:#3F5A4C}}body:before{content:\"\";position:fixed;top:0;right:0;bottom:0;left:0;z-index:-1;pointer-events:none;background:radial-gradient(62vw 54vh at 8% 6%,rgb(70 170 132 / .17),transparent 70%),radial-gradient(54vw 52vh at 96% 34%,rgb(48 124 160 / .15),transparent 70%),radial-gradient(70vw 60vh at 46% 108%,rgb(196 148 96 / .11),transparent 70%)}@media(prefers-reduced-transparency:reduce){body:before{display:none}}#modalTermos{background:#141e19d6;border-color:var(--vidro-borda);border-radius:var(--r-lg);-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:var(--vidro-brilho),0 40px 80px -30px #000c}#modalTermos::backdrop{background:#040a088c;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}.nav .nav-cta{-webkit-backdrop-filter:var(--vidro-blur);backdrop-filter:var(--vidro-blur)}.tabbar a{transition:background-color .25s,color .2s,transform .28s cubic-bezier(.3,1.5,.5,1)}@keyframes chegar{0%{opacity:.4;transform:translateY(8px)}to{opacity:1;transform:none}}.tela-carregando{display:none}html.carregando .tela-carregando{display:flex;position:fixed;inset:0;z-index:9999;align-items:center;justify-content:center;background:#062a16;animation:carregando-sai .45s ease 3s forwards}html.carregando.carregou .tela-carregando{animation:carregando-sai .45s ease forwards}@keyframes carregando-sai{to{opacity:0;visibility:hidden}}.logo-carregando{width:min(380px,86vw);height:auto}.logo-carregando .onda-1,.logo-carregando .onda-2{animation:onda-correr 1.3s linear infinite}.logo-carregando .onda-2{animation-duration:1.8s;animation-direction:reverse}@keyframes onda-correr{to{transform:translateX(28px)}}html[data-motion=\"paused\"] .logo-carregando path{animation:none}html:not(.wa-liberado) .wa-flutuante{opacity:0;visibility:hidden;pointer-events:none;transform:translateY(12px)}.hero .hero-video{position:absolute;inset:0;z-index:-2;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none;transition:opacity .7s ease}html.abertura-tocando .hero .hero-video{opacity:1}html.abertura-tocando .hero .hero-foto{opacity:0}.hero .hero-texto,.hero .hero-colunas{transition:opacity .9s ease,transform .9s ease}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas{opacity:1;transform:none;pointer-events:auto}html.abertura-tocando .hero .hero-texto,html.abertura-tocando .hero .hero-colunas,html.abertura-tocando .hero .hero-foto{animation:abertura-volta .6s ease 34s forwards}@keyframes abertura-volta{to{opacity:1;transform:none;pointer-events:auto}}#inicio>.hero::before{background:linear-gradient(180deg,rgb(8 12 10 / .55) 0,rgb(8 12 10 / .12) 120px,rgb(8 12 10 / 0) 28%,rgb(8 12 10 / .12) 56%,rgb(8 12 10 / .72) 80%,var(--bg) 100%)}#inicio>.hero .hero-texto{padding-bottom:max(clamp(32px,7vh,72px),calc(var(--tabbar-h,0px) + env(safe-area-inset-bottom) + 28px))}#inicio>.hero>.hero-foto{inset:0!important;height:auto!important;max-height:none!important}#inicio>.hero>.hero-foto img{height:100%!important;object-position:50% 50%!important}"};
const CSP_HASH_ESTILO = "'sha256-/lcmeFqa7/QnvEjNVDRVdGE8GD3TkrVM74G6h9hYCFE=' 'sha256-Q/VmFA1mqOUtTxuAjE2Cf1CrKe6a6oRj/yowwtyKXOo=' 'sha256-pAdiv98d49rCVBTb4DMfAP1wprje0TCVVguy3L4n0pc=' 'sha256-GuGkO+QzxmFQ4+VrS67kG9Ln61h5LCHpSIUpahO2z64=' 'sha256-qBaO9vu8ilOFM7JvJPvnNAzB5Hhp6LWqlTd8Hy0zqM8=' 'sha256-QO6VaG5ETYAh2kIBLLlrrndqciLgppabnS8hKj6q3TY=' 'sha256-1BTqunujxiojMnyDIdsNwm/y8tT162YQUvgRPj7+Z8o=' 'sha256-QvDRiWclMJN9gz+QSO3ennMQ8C/h2mcaDf4cf/ihLyQ=' 'sha256-fxOHXEnHq0lFwcS6wqBnyhvoFropqnbDkUo89diCCaA=' 'sha256-RC7MMor55M+sD14vh6aY48Tor3YvnZdnIC5PZc+pSZg=' 'sha256-nn3rxYZHKFczKoL+L5pahznDLaFtTd8p4ghG5KW7dkU=' 'sha256-LPl0QA1jOBx24ds2ayjN0M8cUvGMsoL0A2S9RTuvJJo='";
const CSP_HASH_SCRIPT = "'sha256-1x1fjawVGBExpGwPFXai/Ollp9tT6YRBhDG1u54JORU='";
const CSP_SITE = [
  "default-src 'self'",
  // Enforcing desde 22/12/2026 (item 15). Pixel da Meta (connect.facebook.net) e Cloudflare Web Analytics (static.cloudflareinsights.com,
  // violação já registrada em 25/11) entram na lista; o Pixel só carrega com metaPixelId preenchido.
  "script-src 'self' https://challenges.cloudflare.com https://connect.facebook.net https://static.cloudflareinsights.com " + CSP_HASH_SCRIPT,
  "style-src 'self' https://fonts.googleapis.com " + CSP_HASH_ESTILO,
  "style-src-attr 'none'",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https://tile.openstreetmap.org https://www.facebook.com",
  "connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://www.facebook.com https://connect.facebook.net https://cloudflareinsights.com",
  "frame-src https://challenges.cloudflare.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "report-uri /api/csp-report",
  "report-to csp"
].join("; ");
// Hash do script inline do 404.html (tema salvo): sem ele a CSP enforcing bloquearia esse script.
// Se editar o script do 404.html, recalcule: sha256 em base64 do conteúdo exato entre <script> e </script>.
// O teste testar-vagas-seguranca-unit confere que o hash bate com o arquivo.
const CSP_HASH_404 = "'sha256-3hZNff8Z0nmu1GU3QJsIIyNQ+o0AYbsGghqHIPceq9E='";
const CSP_SITE_ENFORCING = CSP_SITE.replace(CSP_HASH_SCRIPT, CSP_HASH_SCRIPT + " " + CSP_HASH_404);
/* CSP do painel (/admin e /admin/entrar). O admin.html tem UM <script> e UM <style> inline grandes:
   entram por hash (recalcular se editar qualquer um dos dois — o teste unitário confere).
   style-src-attr 'unsafe-inline' é a única concessão: os templates do painel usam style= em tudo;
   isso libera estilo inline, NÃO script: onerror/<script> injetado via nome de parceiro é bloqueado.
   frame-ancestors 'none': painel nunca é embutido em iframe. */
const CSP_HASH_ADMIN_SCRIPT = "'sha256-EGpMkmWnFEs87uX0UhbtdqRMqn1B85nGgtZSvTTJKs0='";
const CSP_HASH_ADMIN_ESTILO = "'sha256-rY2wwnMBbZDCaAyx2XqeK6piXsVnHHevqwIIa9IpP+g='";
const CSP_ADMIN = [
  "default-src 'self'",
  "script-src 'self' " + CSP_HASH_ADMIN_SCRIPT,
  "style-src 'self' https://fonts.googleapis.com " + CSP_HASH_ADMIN_ESTILO,
  "style-src-attr 'unsafe-inline'",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "report-uri /api/csp-report",
  "report-to csp"
].join("; ");

/* Correção dos 504 (21/12/2026): o esquema do D1 já existe em produção (migracoes/ +
   o que o worker criou desde novembro). Rodar DDL de escrita na primeira requisição de
   cada isolate frio enfileirava no D1 e derrubava rotas de leitura (504 até de madrugada,
   com pouco volume). Por isso garantirEsquema* e os CREATE TABLE avulsos viraram no-op:
   só rodam com CRIAR_ESQUEMA="1" (banco novo/teste local). Atenção: variável de
   ambiente no Pages só vale após um novo deploy, então religar em produção exige deploy. */
const esquemaAutomatico = env => !!(env && env.CRIAR_ESQUEMA === "1");

function comHeadersSeguranca(resp, { api = false, caminho = "" } = {}) {
  const r = new Response(resp.body, resp); // cópia com headers mutáveis (redirects e respostas do ASSETS são imutáveis)
  for (const [nome, valor] of Object.entries(HEADERS_BASE)) if (!r.headers.has(nome)) r.headers.set(nome, valor);
  r.headers.set("strict-transport-security", HSTS);
  for (const nome of [...r.headers.keys()]) if (nome.startsWith("access-control-")) r.headers.delete(nome);
  if (api) {
    // Única exceção ao JSON: a foto de parceiro, que só o painel pede (adminFotoParceiro).
    if (!/^image\/(jpeg|webp)$/.test(r.headers.get("content-type") || "")) r.headers.set("content-type", "application/json; charset=utf-8");
    r.headers.set("x-content-type-options", "nosniff");
    // Performance (19/12/2026): disponibilidade e clima são leitura pública e toleram
    // 30 s de cache; todo o resto da API continua no-store.
    // Correção 504 (21/12/2026): vitrine e foto pública de parceiro já pediam cache
    // público (max-age=300/600) e este wrapper anulava para no-store — cada abertura
    // da página do voucher batia no D1. Agora o max-age delas é respeitado (só em 200).
    const cachePublico = { "/api/parceiros/vitrine": "public, max-age=300", "/api/parceiros/publico/foto": "public, max-age=600" }[caminho];
    // 304 de foto/vitrine/disponibilidade/clima mantém o cache público: sem isso a revalidação
    // (If-None-Match) anulava o benefício do ETag (agente 20, item 8). Erro (4xx/5xx) nunca cacheia.
    const statusCacheavel = r.status === 200 || r.status === 304;
    r.headers.set("cache-control", statusCacheavel && cachePublico ? cachePublico
      : (statusCacheavel && (caminho === "/api/disponibilidade" || caminho === "/api/clima"))
      ? "public, max-age=30, stale-while-revalidate=120" : "no-store");
    r.headers.set("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  } else if (/^text\/html\b/i.test(r.headers.get("content-type") || "")) {
    // CSP enforcing em toda página HTML (22/12/2026): site público e páginas avulsas com a
    // política do site; painel/login com a política do admin (hashes + style= liberado).
    const ehAdmin = /^\/admin(\/|$|\.html$)/.test(caminho);
    r.headers.set("content-security-policy", ehAdmin ? CSP_ADMIN : CSP_SITE_ENFORCING);
    r.headers.delete("content-security-policy-report-only");
    r.headers.set("reporting-endpoints", 'csp="/api/csp-report"');
    if (ehAdmin) r.headers.set("x-frame-options", "DENY");
  }
  // 02/12/2026: busca por voz nos painéis — o microfone fica liberado só para o próprio site e só nessas páginas.
  if (/^\/(admin(\/|$|\.html$)|painel-parceiro\/?$)/.test(caminho))
    r.headers.set("permissions-policy", "geolocation=(), microphone=(self), camera=(), payment=()");
  // Painel (página e API): nunca indexado nem guardado em cache compartilhado.
  if (ehCaminhoDoPainel(caminho)) {
    r.headers.set("x-robots-tag", "noindex, nofollow");
    // Foto de parceiro no painel: cache privado do navegador (continua atrás de login);
    // sem isso cada abertura do painel rebaixava todas as fotos pelo banco.
    r.headers.set("cache-control", /^\/api\/admin\/parceiros\/\d+\/foto\/[12]$/.test(caminho)
      ? "private, max-age=86400" : "private, no-store");
  }
  return r;
}

const ehCaminhoDoPainel = caminho => /^\/(api\/)?admin(\/|$|\.html$)/.test(caminho);

/* Domínio oficial. Os endereços antigos viram 301 para ele — mas SÓ em produção e SÓ depois de o
   Lucas ligar a variável REDIRECIONAR_PARA_DOMINIO="1" (isto é, depois de o domínio responder com HTTPS;
   com a variável desligada, nada redireciona e o site segue acessível pelos dois endereços).
   Lista de hosts FIXA e exata: previews por hash/branch (abc123.trindade-adventure.pages.dev), localhost e
   o próprio domínio oficial nunca redirecionam (nem loop, nem preview quebrado). Só GET e HEAD: um POST
   da reserva viraria GET num redirect. Função pura, para testar sem deploy. */
const DOMINIO_OFICIAL = "https://trindadeadventury.com.br";
const HOSTS_REDIRECIONADOS = ["trindade-adventure.pages.dev", "www.trindadeadventury.com.br"];

function destinoRedirect(url, metodo, env) {
  if (!env || env.REDIRECIONAR_PARA_DOMINIO !== "1") return null;
  if (metodo !== "GET" && metodo !== "HEAD") return null;
  let u;
  try { u = typeof url === "string" ? new URL(url) : url; } catch { return null; }
  if (!u || !HOSTS_REDIRECIONADOS.includes(u.hostname)) return null;
  return DOMINIO_OFICIAL + u.pathname + u.search;
}

export default {
  async fetch(request, env, ctx) {
    const aqui = new URL(request.url);
    const destino = destinoRedirect(aqui, request.method, env);
    if (destino) {
      return comHeadersSeguranca(new Response(null, { status: 301, headers: { location: destino, "cache-control": "public, max-age=3600" } }), { caminho: aqui.pathname });
    }
    const resposta = await tratar(request, env, ctx);
    const caminho = aqui.pathname;
    return comHeadersSeguranca(resposta, { api: caminho.startsWith("/api/"), caminho });
  },
  // Só tem efeito se este worker um dia rodar como Worker com Cron Trigger: Cloudflare Pages não chama
  // scheduled. No Pages, a mesma tarefa roda por POST /api/tarefas/pagamento (ver executarTarefasPagamento).
  async scheduled(controller, env, ctx) {
    const tarefa = executarTarefasPagamento(env).catch(e => console.error("[tarefas]", mascarar(e && e.message ? e.message : String(e))));
    if (ctx && ctx.waitUntil) ctx.waitUntil(tarefa); else await tarefa;
  }
};

async function tratar(request, env, ctx) {
  const url = new URL(request.url);

  if (url.pathname === "/api" || url.pathname === "/api/") {
    return erro("Rota não encontrada.", 404);
  }
  if (!url.pathname.startsWith("/api/")) {
    try {
      return await servirSite(request, env, url, ctx);
    } catch (e) {
      // Falha ao montar a página: o site estático ainda sai — mas nunca o painel sem a checagem do Access.
      if (ehCaminhoDoPainel(url.pathname)) return new Response("403 — acesso restrito.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
      return env.ASSETS.fetch(request);
    }
  }

  if (!env.DB) {
    // Binding ainda não configurado: a API responde "indisponível" e o
    // front-end volta sozinho para o fluxo de WhatsApp.
    return erro("Banco de dados não configurado.", 503);
  }

  try {
    return await rotearAPI(request, env, url, ctx);
  } catch (e) {
    // Nada de stack, mensagem de D1 ou SQL na resposta: o detalhe vai só
    // para os logs do Worker, sem telefone nem e-mail inteiros.
    console.error("[erro-api]", request.method, url.pathname, mascarar(e && e.message ? e.message : String(e)));
    return erro(ERRO_GENERICO, 500);
  }
}

/* Tira e-mail e sequências de dígitos (telefone) de um texto antes de ele ir
   para o log. */
function mascarar(texto) {
  return String(texto)
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[e-mail]")
    .replace(/\d[\d\s().-]{6,}\d/g, "[número]")
    .slice(0, 300);
}

/* ------------------------------ portão dos POST públicos ------------------------------

   Todo POST público (reserva, evento de funil) passa por aqui, nesta ordem,
   antes de qualquer leitura do banco:

     1. método    só POST (senão 405 com "Allow: POST");
     2. Origin    tem que estar na lista de origens do site (403);
     3. conteúdo  Content-Type application/json (415);
     4. tamanho   Content-Length e corpo lido com limite de verdade (413);
     5. taxa      limite por IP em janela fixa, contado no D1 (429).

   Sem isso, qualquer página de fora conseguia mandar reservas com um
   formulário "text/plain" (que o navegador envia sem pedir permissão) e
   esgotar as vagas.

   Origens: env.ORIGENS_PERMITIDAS, separadas por vírgula. Aceita
   "https://*.exemplo.com" para os endereços de preview do Pages. Sem a
   variável, vale a lista de produção abaixo — assim um deploy sem a variável
   configurada não derruba a reserva. */
const ORIGENS_PADRAO = ["https://trindadeadventury.com.br", "https://trindade-adventure.pages.dev"];

const ROTAS_PUBLICAS = {
  "/api/reservas": { tipos: ["application/json"], maxBytes: 8 * 1024, limite: { max: 5, janelaS: 600 }, turnstile: true },
  "/api/reservas/cancelar": { tipos: ["application/json"], maxBytes: 4 * 1024, limite: { max: 5, janelaS: 600 }, turnstile: true },
  "/api/parceiros/cadastro": { tipos: ["application/json"], maxBytes: 780 * 1024, limite: { max: 3, janelaS: 600 } },
  "/api/painel/entrar": { tipos: ["application/json"], maxBytes: 1024, limite: { max: 6, janelaS: 900 } },
  "/api/painel/sair": { tipos: ["application/json"], maxBytes: 256, limite: { max: 30, janelaS: 600 } },
  "/api/parceiro/comodidades": { tipos: ["application/json"], maxBytes: 1024, limite: { max: 20, janelaS: 600 } },
  "/api/vouchers": { tipos: ["application/json"], maxBytes: 1024, limite: { max: 12, janelaS: 600 } },
  // Novo link de pagamento (22/12/2026, correção dinheiro): mesmo portão dos POST públicos
  // (Origin do site + JSON + tamanho + limite por IP). Sem Turnstile: quem pede já tem a ref
  // de 128 bits e está no meio do pagamento; o limite por IP segura a amplificação.
  "/api/pagamento/novo-link": { tipos: ["application/json"], maxBytes: 4096, limite: { max: 10, janelaS: 600 } },
  "/api/eventos": { tipos: ["application/json"], maxBytes: 2 * 1024, limite: { max: 30, janelaS: 60 }, limiteMemoria: true }, // 23/12: métrica não grava rate_limit no D1 (2 escritas/visita)
  // Relatórios de violação da CSP. O navegador manda sem cookie e, conforme a versão, sem Origin; o corpo do
  // formato "reports+json" é uma lista. Por isso aceitaLista/origemOpcional — o resto do portão vale igual.
  "/api/csp-report": { tipos: ["application/csp-report", "application/reports+json"], maxBytes: 8 * 1024, limite: { max: 10, janelaS: 60 }, aceitaLista: true, origemOpcional: true, limiteMemoria: true }
};

function origensPermitidas(env) {
  const lista = String(env.ORIGENS_PERMITIDAS || "").split(",").map(s => s.trim().replace(/\/+$/, "")).filter(Boolean);
  return lista.length ? lista : ORIGENS_PADRAO;
}

function origemPermitida(origem, lista) {
  let o;
  try { o = new URL(origem); } catch { return false; }
  if (o.origin !== origem.replace(/\/+$/, "")) return false; // com caminho, usuário ou "null"
  for (const permitida of lista) {
    if (permitida === o.origin) return true;
    const curinga = /^(https?):\/\/\*\.(.+)$/.exec(permitida);
    if (curinga && o.protocol === curinga[1] + ":" && o.hostname.endsWith("." + curinga[2]) && o.hostname.length > curinga[2].length + 1) return true;
  }
  return false;
}

async function lerCorpoLimitado(request, maxBytes) {
  const declarado = Number(request.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > maxBytes) return { status: 413 };
  if (!request.body) return { texto: "" };
  const leitor = request.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { try { await leitor.cancel(); } catch {} return { status: 413 }; }
    partes.push(value);
  }
  const buf = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { buf.set(p, pos); pos += p.byteLength; }
  return { texto: new TextDecoder().decode(buf) };
}

/* Contador por IP em janela fixa, no D1 (um contador em memória do isolate não
   serve: cada isolate teria o seu). A tabela se cria sozinha na primeira vez;
   o mesmo SQL está em migracoes/0001_rate_limit.sql. Se o banco falhar aqui, a
   reserva segue (melhor atender do que travar) e o erro vai para o log. */
/* Freio em memória do isolate (22/12/2026, correção 504): para rotas onde gravar o contador no D1
   custaria mais que o abuso (QR de parceiro, novo-link, webhook) e como pré-freio do limite D1
   (quem já estourou neste isolate não grava outra linha no D1 só para ouvir 429 de novo).
   Não substitui o limite D1 dos POST públicos (cada isolate tem o seu contador); é teto anti-flood
   barato, sem nenhuma escrita. Janela fixa; mapa podado quando cresce. */
const freiosMemoria = new Map();
function excedeuLimiteMemoria(chave, max, janelaS, agoraMs = Date.now()) {
  const janela = Math.floor(agoraMs / 1000 / janelaS);
  const k = chave + "|" + janela;
  const n = (freiosMemoria.get(k) || 0) + 1;
  freiosMemoria.set(k, n);
  if (freiosMemoria.size > 5000) {
    for (const chaveAntiga of freiosMemoria.keys())
      if (!chaveAntiga.endsWith("|" + janela)) freiosMemoria.delete(chaveAntiga);
    if (freiosMemoria.size > 5000) freiosMemoria.clear();
  }
  return n > max ? Math.max(1, (janela + 1) * janelaS - Math.floor(agoraMs / 1000)) : 0;
}
const ipDaRequisicao = request => String((request && request.headers.get("cf-connecting-ip")) || "sem-ip").slice(0, 80);

let tabelaRateLimitPronta = false;
async function excedeuLimite(env, rota, ip, { max, janelaS }, ctx) {
  // Pré-freio em memória: flood já barrado aqui não vira escrita no D1 (fila única, item 20).
  const esperaMemoria = excedeuLimiteMemoria(rota + "|" + ip, max, janelaS);
  if (esperaMemoria) return esperaMemoria;
  try {
    if (!tabelaRateLimitPronta && esquemaAutomatico(env)) {
      await env.DB.prepare(
        "CREATE TABLE IF NOT EXISTS rate_limit (chave TEXT NOT NULL, janela INTEGER NOT NULL, n INTEGER NOT NULL, " +
        "expira INTEGER NOT NULL, PRIMARY KEY (chave, janela))"
      ).run();
      tabelaRateLimitPronta = true;
    }
    const agora = Math.floor(Date.now() / 1000);
    const janela = Math.floor(agora / janelaS);
    const expira = (janela + 1) * janelaS;
    const r = await env.DB
      .prepare(
        "INSERT INTO rate_limit (chave, janela, n, expira) VALUES (?1, ?2, 1, ?3) " +
        "ON CONFLICT (chave, janela) DO UPDATE SET n = n + 1 RETURNING n"
      )
      .bind(rota + "|" + ip, janela, expira)
      .first();
    // Correção 504 (21/12/2026, 2ª parte): a limpeza dos contadores vencidos é um
    // DELETE com varredura (sem índice em expira) e era aguardada no caminho da
    // resposta em ~2% dos POSTs públicos, segurando a fila do D1. Agora vai em
    // waitUntil (sem ctx, aguarda como antes); o índice está em migracoes/0009.
    if (Math.random() < 0.02) {
      const limpar = env.DB.prepare("DELETE FROM rate_limit WHERE expira < ?1").bind(agora).run()
        .catch(e => console.error("[rate-limit] limpeza", mascarar(e && e.message ? e.message : String(e))));
      if (ctx && ctx.waitUntil) ctx.waitUntil(limpar); else await limpar;
    }
    return r && Number(r.n) > max ? Math.max(1, expira - agora) : 0;
  } catch (e) {
    console.error("[rate-limit]", mascarar(e && e.message ? e.message : String(e)));
    return 0;
  }
}

async function receberPostPublico(request, env, rota, ctx) {
  const cfg = ROTAS_PUBLICAS[rota];

  if (request.method !== "POST") return { resposta: erro("Método não permitido.", 405, { Allow: "POST" }) };

  const origem = request.headers.get("origin");
  const permitida = origem
    ? origemPermitida(origem, origensPermitidas(env))
    : cfg.origemOpcional || request.headers.get("sec-fetch-site") === "same-origin";
  if (!permitida) return { resposta: erro("Origem não permitida.", 403) };

  const tipo = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!cfg.tipos.includes(tipo)) return { resposta: erro("Tipo de conteúdo não aceito.", 415) };

  const lido = await lerCorpoLimitado(request, cfg.maxBytes);
  if (lido.status) return { resposta: erro("Pedido grande demais.", lido.status) };

  const ip = request.headers.get("cf-connecting-ip") || "sem-ip";
  // 23/12/2026 (504): rota de métrica/relatório usa só o freio em memória — gravar o
  // contador no D1 custava 1 escrita por visita disputando a fila com reserva/pagamento.
  const espera = cfg.limiteMemoria
    ? excedeuLimiteMemoria(rota + "|" + ip, cfg.limite.max, cfg.limite.janelaS)
    : await excedeuLimite(env, rota, ip, cfg.limite, ctx);
  if (espera) return { resposta: erro("Muitos pedidos. Tente de novo em instantes.", 429, { "Retry-After": String(espera) }) };

  let corpo;
  try { corpo = JSON.parse(lido.texto); } catch { return { resposta: erro("Corpo inválido.", 400) }; }
  if (!corpo || typeof corpo !== "object" || (Array.isArray(corpo) && !cfg.aceitaLista)) return { resposta: erro("Corpo inválido.", 400) };

  // Desafio anti-robô (Turnstile). Depois do limite por IP: robô que insiste cai no 429 antes de gastar a consulta à Cloudflare.
  if (cfg.turnstile) {
    if (!env.TURNSTILE_SECRET) {
      // Sem o segredo configurado a reserva online fica fechada (o site cai no fluxo de WhatsApp); aberta, ela ficaria sem proteção nenhuma.
      console.error("[turnstile] TURNSTILE_SECRET não configurado");
      return { resposta: erro("Reservas online indisponíveis no momento. Fale pelo WhatsApp.", 503) };
    }
    const v = await verificarTurnstile(corpo["cf-turnstile-response"], ip, env);
    if (v.motivo === "indisponivel") return { resposta: erro("Verificação indisponível no momento. Fale pelo WhatsApp.", 503) };
    if (!v.ok) return { resposta: erro("Não foi possível confirmar que você não é um robô. Tente de novo ou fale no WhatsApp.", 403) };
  }
  delete corpo["cf-turnstile-response"];
  return { corpo };
}

/* ------------------------------ Turnstile ------------------------------

   O site manda o token do widget no campo "cf-turnstile-response". Aqui ele é
   conferido na Cloudflare com o segredo (env.TURNSTILE_SECRET, nunca no JS do
   site): precisa ter dado certo (success), ter sido gerado numa página do nosso
   domínio (hostname) e para a ação da reserva (action).

   Hosts aceitos: env.TURNSTILE_HOSTNAMES (vírgula) ou a lista de produção
   abaixo — mais qualquer subdomínio de trindade-adventure.pages.dev (previews).
   As chaves de teste da Cloudflare respondem com hostname "example.com" e sem
   action, marcando metadata.result_with_testing_key; só nesse caso (impossível
   com um segredo real) hostname e action não são exigidos. */
const TURNSTILE_ACAO = "reserva";
const TURNSTILE_HOSTS_PADRAO = ["trindadeadventury.com.br", "www.trindadeadventury.com.br", "trindade-adventure.pages.dev"];

function hostTurnstileOk(host, env) {
  const lista = String(env.TURNSTILE_HOSTNAMES || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  const h = String(host || "").toLowerCase();
  if (!h) return false;
  if (lista.length) return lista.includes(h);
  return TURNSTILE_HOSTS_PADRAO.includes(h) || h.endsWith(".trindade-adventure.pages.dev");
}

async function verificarTurnstile(token, ip, env, buscar = fetch) {
  if (!env.TURNSTILE_SECRET) return { ok: false, motivo: "sem-segredo" };
  if (typeof token !== "string" || token.length < 10 || token.length > 2048) return { ok: false, motivo: "sem-token" };
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  if (ip && ip !== "sem-ip") form.set("remoteip", ip);
  let r;
  try {
    const resp = await buscar("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: form, signal: AbortSignal.timeout(5000)
    });
    if (!resp.ok) return { ok: false, motivo: "indisponivel" };
    r = await resp.json();
  } catch (e) {
    console.error("[turnstile] verificação fora do ar:", mascarar(e && e.message ? e.message : String(e)));
    return { ok: false, motivo: "indisponivel" };
  }
  if (!r || r.success !== true) return { ok: false, motivo: "recusado" };
  if (r.metadata && r.metadata.result_with_testing_key === true) return { ok: true, teste: true };
  if (!hostTurnstileOk(r.hostname, env)) return { ok: false, motivo: "host" };
  if (r.action !== TURNSTILE_ACAO) return { ok: false, motivo: "acao" };
  return { ok: true };
}

/* ------------------------------ páginas e arquivos ------------------------------

   O Cloudflare Pages, sem um 404.html na raiz, trata o projeto como SPA e
   devolve o index.html com status 200 para QUALQUER caminho — inclusive
   /assets/foto-que-nao-existe.webp, que ainda herdava do _headers o cache de
   um ano (immutable). O navegador guardava o HTML da página inicial no lugar
   da foto. Daqui para baixo, três regras:

   - Caminho com extensão, ou dentro de /assets e /vendor, é ARQUIVO: sai do
     env.ASSETS como está; se não existir, 404 em texto, com "no-cache".
   - Caminho que está na tabela de páginas é PÁGINA: index.html com os
     metadados daquela página, status 200.
   - Qualquer outro caminho é página inexistente: index.html mostrando a seção
     "não encontrada", status 404, "noindex" e "no-cache".
   ----------------------------------------------------------------------------- */

// Endereços que saíram do site respondem 301 para a página que ficou no lugar (a pescaria saiu em 17/11, #24;
// /pousadas voltou como página própria). O app.js tem a mesma tabela (REDIRECIONAMENTOS) para a navegação sem
// recarregar e para os links antigos com "#/".
const REDIRECIONAMENTOS = Object.assign(Object.create(null), {
  "/passeios/fishing": "/passeios",
  "/voo-de-parapente": "/passeios",
  "/passeios/juatinga": "/passeios", // Costa da Juatinga saiu do site em 25/11/2026
  "/pousadas": "/onde-usar-meu-voucher",
  "/parceiros": "/onde-usar-meu-voucher", // 26/11/2026: a página de parceiros virou "Onde usar meu voucher" // auditoria 25/11 (P1.5): mesmo conteúdo e mesmo H1 de /parceiros
  "/banana-sofa-stand-up": "/passeios/diversao", // 26/11/2026: banana, sofá e stand-up viraram o Trindade Diversão
});

const EXTENSAO = /\.[a-z0-9]{1,8}$/i;
// Caminhos que só robô/scanner pede e que nunca existem aqui (site é Pages+Worker, sem PHP/WordPress).
const CAMINHO_DE_BOT = /^\/(wp[-/]|xmlrpc|\.git(\/|$)|\.aws(\/|$)|\.svn(\/|$)|\.env|\.dev\.vars|vendor\/phpunit|phpmyadmin|\.well-known\/.*\.(php|asp|aspx|jsp|cgi)$|backup\.(zip|sql|tar|gz)$|db\.sqlite|.*\.(php|asp|aspx|jsp|cgi|sql|bak|old|swp)$)/i;
const SEM_CACHE = "no-cache";

async function servirSite(request, env, url, ctx) {
  const p = url.pathname;
  const metodo = request.method;
  // Correção 504 (21/12/2026) + ampliação 22/12/2026 (item 20): scan de robô (WordPress/PHP,
  // .git/.aws/.env, backup, phpunit…) caía em servirPagina e montava o HTML inteiro de 249 KB
  // sem cache, centenas de vezes de madrugada, derrubando as rotas legítimas junto.
  // Caminho de bot/sensível conhecido: 404 leve em texto, direto, cacheável por 5 min na borda
  // (são caminhos que nunca vão existir neste site; o cache absorve o flood sem tocar o worker).
  if (CAMINHO_DE_BOT.test(p))
    return new Response("404 — página não encontrada.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
  // O painel tem página e login próprios (Cloudflare Access) — e, além dele, o JWT do Access é conferido aqui.
  // Tela de login do painel (24/11/2026). Pública, noindex, sem cache.
  if (p === "/admin/entrar" || p === "/admin/entrar/") {
    const r = await env.ASSETS.fetch(new Request(url.origin + "/admin-entrar", request));
    const h = comHeadersSeguranca(r, { caminho: p });
    h.headers.set("cache-control", "no-store");
    return h;
  }
  if (p === "/admin" || p.startsWith("/admin/") || p === "/admin.html") {
    const auth = await checarAdmin(request, env);
    if (!auth.ok) {
      if (request.method === "GET" || request.method === "HEAD") return Response.redirect(url.origin + "/admin/entrar", 302);
      return new Response("403 — acesso restrito.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return env.ASSETS.fetch(request);
  }

  if (metodo !== "GET" && metodo !== "HEAD") return env.ASSETS.fetch(request);

  // QR do parceiro (/p/<código>): conta a leitura e manda para a home com a fonte do parceiro.
  const qr = /^\/p\/([a-z2-7]{8})\/?$/.exec(p);
  if (qr) return irParaParceiro(env, url, qr[1], ctx, request);

  // QR do voucher no balcão do parceiro (/v/<código>) e painel do parceiro: páginas avulsas, noindex, sem cache.
  const pv = /^\/v\/([a-z2-7]{8})\/?$/.exec(p);
  if (pv || p === "/painel-parceiro" || p === "/painel-parceiro/") {
    const alvo = pv ? "/voucher" : "/painel-parceiro";
    const r = await env.ASSETS.fetch(new Request(url.origin + alvo, request));
    const h = comHeadersSeguranca(r, { caminho: p });
    h.headers.set("x-robots-tag", "noindex, nofollow");
    h.headers.set("cache-control", "no-store");
    h.headers.set("referrer-policy", "no-referrer");
    return h;
  }

  // Cadastro de parceiro (página avulsa, fora do menu e do sitemap, noindex): é o destino do QR do convite.
  if (p === "/parceiro" || p === "/parceiro/") {
    const r = await env.ASSETS.fetch(request);
    const h = comHeadersSeguranca(r, { caminho: p });
    h.headers.set("x-robots-tag", "noindex, nofollow");
    h.headers.set("cache-control", "no-store");
    return h;
  }

  // Endereços que mudaram de lugar: 301 permanente, mantendo a query string. Vale com ou sem
  // barra no fim (um salto só, sem passar pelo endereço sem barra).
  const destino = REDIRECIONAMENTOS[p.length > 1 ? p.replace(/\/+$/, "") : p];
  if (destino) return Response.redirect(url.origin + destino + url.search, 301);

  if (EXTENSAO.test(p) || p.startsWith("/assets/") || p.startsWith("/vendor/")) {
    return servirArquivo(request, env, p, url);
  }

  // /passeios/ e /passeios são o mesmo endereço: fica um só, sem barra no fim.
  if (p.length > 1 && p.endsWith("/")) {
    return Response.redirect(url.origin + p.replace(/\/+$/, "") + url.search, 301);
  }

  return servirPagina(request, env, url, ctx);
}

/* JS e CSS próprios do site, referenciados no index.html com ?v=. O _headers não enxerga query string,
   então a regra "com ?v= guarda por um ano" mora aqui. Sem ?v= (ou com ?v= fora do formato), o
   cache-control do _headers (1 dia) continua valendo. Quem muda um desses arquivos tem de mudar o ?v=
   no index.html — testes/check-versao.mjs confere isso. */
// app.min.js e estilo.min.css são as cópias minificadas que o index.html carrega (scripts/minificar.mjs); as fontes
// continuam publicadas (o 404.html antigo ainda aponta o estilo.css).
const VERSIONADOS = new Set(["/boot.js", "/app.js", "/app.min.js", "/motion.js", "/estilo.css", "/estilo.min.css"]);
const VERSAO_VALIDA = /^[A-Za-z0-9._-]{1,40}$/;
const CACHE_VERSIONADO = "public, max-age=31536000, immutable";

async function servirArquivo(request, env, p, url) {
  // O código do worker não é um arquivo público. No wrangler local, pedir /_worker.js ainda
  // tenta servir o asset e estoura (não é diretório). 404, sem cache.
  if (p === "/_worker.js" || p === "/_headers") return new Response("404", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "cdn-cache-control": "no-store" } });
  const r = await env.ASSETS.fetch(request);
  const tipo = r.headers.get("content-type") || "";
  const pediuHTML = /\.html?$/i.test(p);
  // Segunda trava: mesmo que um deploy saia sem o 404.html e o Pages volte a
  // responder o index.html no lugar de um arquivo, isso não chega ao visitante.
  const ehFallbackDaSPA = r.status === 200 && !pediuHTML && tipo.includes("text/html");
  if (r.status === 404 || ehFallbackDaSPA) return arquivoNaoEncontrado(r);
  if ((r.status === 200 || r.status === 304) && VERSIONADOS.has(p) && VERSAO_VALIDA.test((url && url.searchParams.get("v")) || "")) {
    const versionado = new Response(r.body, r);
    versionado.headers.set("cache-control", CACHE_VERSIONADO);
    return versionado;
  }
  // Vídeo (19/11/2026): o Safari do iPhone só toca <video> se o servidor responder a pedidos por pedaço
  // (Range → 206). O ASSETS devolve o arquivo inteiro (200); aqui o pedaço é cortado e devolvido como 206.
  if (r.status === 200 && /\.mp4$/i.test(p)) return pedacoDoVideo(request, r);
  return r;
}

async function pedacoDoVideo(request, r) {
  const h = new Headers(r.headers);
  h.set("accept-ranges", "bytes");
  const faixa = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get("range") || "").trim());
  if (!faixa || request.method === "HEAD") return new Response(request.method === "HEAD" ? null : r.body, { status: 200, headers: h });
  // Correção 504 (21/12/2026, 2ª parte): antes, cada pedido Range carregava o MP4
  // inteiro na memória do isolate (arrayBuffer de 1,6–2,7 MB + cópia do pedaço) —
  // e o navegador faz vários Range por visita ao vídeo de abertura. Agora o pedaço
  // sai em fluxo: lê do ASSETS, descarta o que vem antes, entrega só [ini, fim] e
  // cancela o resto. Sem content-length confiável, cai no caminho antigo.
  const total = Number(r.headers.get("content-length"));
  if (!r.body || !Number.isFinite(total) || total <= 0) {
    const corpo = new Uint8Array(await r.arrayBuffer());
    return pedacoDeBytes(request, h, faixa, corpo);
  }
  let ini, fim;
  if (faixa[1] === "") { const n = Number(faixa[2]); ini = Math.max(0, total - n); fim = total - 1; }
  else { ini = Number(faixa[1]); fim = faixa[2] === "" ? total - 1 : Math.min(Number(faixa[2]), total - 1); }
  if (!(ini <= fim) || ini >= total) {
    if (r.body) r.body.cancel().catch(() => {});
    h.set("content-range", "bytes */" + total);
    h.set("content-length", "0");
    return new Response(null, { status: 416, headers: h });
  }
  h.set("content-range", "bytes " + ini + "-" + fim + "/" + total);
  h.set("content-length", String(fim - ini + 1));
  const leitor = r.body.getReader();
  let pos = 0, acabou = false;
  const fluxo = new ReadableStream({
    async pull(controle) {
      try {
        while (!acabou) {
          const { done, value } = await leitor.read();
          if (done) { acabou = true; controle.close(); return; }
          const comeco = pos; pos += value.byteLength;
          if (pos <= ini) continue; // pedaço inteiro antes do início pedido
          const de = Math.max(0, ini - comeco), ate = Math.min(value.byteLength, fim - comeco + 1);
          if (ate > de) controle.enqueue(value.subarray(de, ate));
          if (pos > fim) { acabou = true; controle.close(); leitor.cancel().catch(() => {}); }
          return;
        }
      } catch (e) { controle.error(e); }
    },
    cancel() { leitor.cancel().catch(() => {}); }
  });
  return new Response(fluxo, { status: 206, headers: h });
}

function pedacoDeBytes(request, h, faixa, corpo) {
  const total = corpo.byteLength;
  let ini, fim;
  if (faixa[1] === "") { const n = Number(faixa[2]); ini = Math.max(0, total - n); fim = total - 1; }
  else { ini = Number(faixa[1]); fim = faixa[2] === "" ? total - 1 : Math.min(Number(faixa[2]), total - 1); }
  if (!(ini <= fim) || ini >= total) {
    h.set("content-range", "bytes */" + total);
    return new Response(null, { status: 416, headers: h });
  }
  h.set("content-range", "bytes " + ini + "-" + fim + "/" + total);
  h.set("content-length", String(fim - ini + 1));
  return new Response(corpo.slice(ini, fim + 1), { status: 206, headers: h });
}

function arquivoNaoEncontrado(base) {
  const h = new Headers();
  for (const nome of ["x-content-type-options", "referrer-policy", "permissions-policy"]) {
    const v = base.headers.get(nome);
    if (v) h.set(nome, v);
  }
  h.set("content-type", "text/plain; charset=utf-8");
  // 22/12/2026 (item 21): 404 de asset saía cacheável por 4h na borda (max-age=14400 medido),
  // mascarando asset recém-publicado no mesmo caminho. no-store + CDN-Cache-Control: no-store
  // é o máximo que o código pode pedir; se a borda ainda sobrescrever, é o Browser Cache TTL
  // do painel Cloudflare que precisa estar em "respect existing headers".
  h.set("cache-control", "no-store");
  h.set("cdn-cache-control", "no-store");
  h.set("cloudflare-cdn-cache-control", "no-store");
  return new Response("404 — arquivo não encontrado.\n", { status: 404, headers: h });
}

/* A tabela de páginas mora no index.html, num bloco JSON. O app.js lê o mesmo
   bloco para trocar título e metadados quando o visitante navega sem recarregar
   — assim o texto de cada página existe em um lugar só. */
function lerConfigDoSite(html) {
  const m = html.match(/<script type="application\/json" id="site-config">([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]) : null;
}

async function servirPagina(request, env, url, ctx) {
  // Pede o index.html sem os cabeçalhos condicionais do navegador: um 304
  // viria sem corpo, e o corpo é o que precisa ser reescrito.
  const base = await env.ASSETS.fetch(new Request(url.origin + "/", { method: "GET" }));
  if (base.status !== 200) return env.ASSETS.fetch(request);

  // Cache do HTML (02/12/2026): só página pública que já foi montada uma vez; a chave leva o etag do index.html (muda a
  // cada deploy) e o que de env muda o HTML. Falha de cache nunca derruba a página.
  const chaveCache = chaveCacheHtml(request, env, url, base);
  if (chaveCache) {
    try {
      const guardada = await caches.default.match(chaveCache);
      if (guardada) {
        if (base.body) base.body.cancel().catch(() => {});
        const hh = new Headers(guardada.headers);
        hh.set("cache-control", base.headers.get("cache-control") || "public, max-age=0, must-revalidate");
        hh.set("x-html-cache", "HIT");
        return new Response(guardada.body, { status: 200, headers: hh });
      }
    } catch (e) { /* segue sem cache */ }
  }

  const html = await base.text();
  const site = lerConfigDoSite(html);
  if (!site) return env.ASSETS.fetch(request);

  const pagina = site.paginas[url.pathname];
  if (!pagina) {
    // 404 genérico leve (22/12/2026, item 20): antes montava o index.html inteiro (~248 KB,
    // regex + HTMLRewriter + avaliações) sem cache para qualquer caminho inventado — flood de
    // random-path virava CPU/banda por hit. Agora sai o 404.html avulso (pequeno, com links),
    // cacheável por 5 min: é página pública estática, sem dado dinâmico nem de cliente.
    // Rota dinâmica/API nunca passa por aqui (sai antes em rotearAPI/servirSite).
    if (base.body) base.body.cancel().catch(() => {});
    const naoAchada = await env.ASSETS.fetch(new Request(url.origin + "/404.html", { method: "GET" }));
    if (naoAchada.status === 200) {
      const h404 = new Headers(naoAchada.headers);
      h404.set("content-type", "text/html; charset=utf-8");
      h404.set("cache-control", "public, max-age=300");
      h404.delete("etag"); h404.delete("content-length");
      return new Response(request.method === "HEAD" ? null : naoAchada.body, { status: 404, headers: h404 });
    }
    return new Response("404 — página não encontrada.\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
  }
  const meta = metadadosDaPagina(site, url.pathname, pagina);

  const h = new Headers(base.headers);
  h.delete("etag"); h.delete("content-length"); h.delete("last-modified");
  h.set("content-type", "text/html; charset=utf-8");
  if (!pagina) h.set("cache-control", SEM_CACHE);

  const resposta = new Response(html, { status: pagina ? 200 : 404, headers: h });
  const secao = (pagina || site.naoEncontrada).secao, foco = (pagina && pagina.foco) || null;
  const jsonld = jsonLdDaPagina(site, url.pathname, pagina, meta);
  if (pagina && secao === "contato") {
    const faq = faqPageDe(html, pagamentoNovoAtivo(env));
    if (faq) jsonld.push(faq);
  }
  const avaliacoes = await lerAvaliacoes(env, url);
  if (pagina && avaliacoes.length && (secao === "inicio" || secao === "passeios")) jsonld.push(jsonLdAvaliacoes(site.origem, avaliacoes));
  const final = aplicarMetadados(resposta, meta, !pagina, env, { secao, foco, hero: heroDaRota(html, secao, foco), empresa: textoDaEmpresa(site.negocio), ldEmpresa: jsonLdDaEmpresa(html, site), jsonld, avaliacoes: htmlDasAvaliacoes(avaliacoes), parceiros: site.parceiros });
  if (chaveCache && pagina && final.status === 200) {
    try {
      const hc = new Headers(final.headers);
      hc.set("cache-control", "public, max-age=" + CACHE_HTML_S);
      hc.delete("set-cookie");
      // Correção 504 (21/12/2026): guardar no cache fora do caminho da resposta.
      const guardar = caches.default.put(chaveCache, new Response(final.clone().body, { status: 200, headers: hc }));
      if (ctx && ctx.waitUntil) ctx.waitUntil(guardar.catch(e => console.error("[cache-html] put falhou", mascarar(e && e.message ? e.message : String(e))))); else await guardar;
      final.headers.set("x-html-cache", "MISS");
    } catch (e) { console.error("[cache-html] put falhou", mascarar(e && e.message ? e.message : String(e))); /* segue sem cache */ }
  }
  return final;
}

/* ------------------------------ cache do HTML (02/12/2026) ------------------------------
   O HTML das páginas públicas sai do mesmo index.html estático + site-config + avaliacoes.json: não muda entre
   dois pedidos. Montá-lo (regex de 230 KB + HTMLRewriter) a cada visita é custo à toa; aqui a página pronta
   fica na Cache API do Cloudflare por 5 minutos, em cada datacenter.
   - Só GET de página que existe em site-config (404 e HEAD nunca entram). Nada de /api/*, /admin, /v/, /p/,
     /parceiro nem /painel-parceiro: essas rotas saem antes de servirPagina e continuam sem cache.
   - Invalida sozinho a cada deploy: a chave leva o etag do index.html. Também leva o que de env muda o HTML
     (pagamento ligado/pausado, sitekey do Turnstile). Mudar só site/dados/avaliacoes.json já é deploy, mas o
     etag do index.html não muda: nesse caso a lista nova aparece em até 5 minutos.
   - Navegador e Cloudflare continuam recebendo o cache-control do index ("max-age=0, must-revalidate"); o
     max-age de 5 min vale só para a cópia guardada. Resposta traz x-html-cache: HIT | MISS (para medir).
   - Desligar sem deploy: variável CACHE_HTML="0". */
const CACHE_HTML_S = 300;
function chaveCacheHtml(request, env, url, base) {
  if (request.method !== "GET" || (env && env.CACHE_HTML === "0")) return null;
  if (typeof caches === "undefined" || !caches.default) return null;
  const etag = base.headers.get("etag");
  if (!etag) return null;
  const impressao = [etag, pagamentoNovoAtivo(env) ? "1" : "0", (env && env.TURNSTILE_SITEKEY) || ""].join("|");
  return new Request(url.origin + url.pathname + "?__html=" + encodeURIComponent(impressao), { method: "GET" });
}

/* Avaliações de clientes (auditoria 16/11, P1.5). Fonte única: site/dados/avaliacoes.json, uma lista de
   { autor, origem: "Google" | "Instagram", nota: 1–5, texto, data: "AAAA-MM-DD", link: "https://…" } copiada de
   avaliações reais. Lista vazia (o estado commitado) = nenhum componente na página e nenhum AggregateRating:
   nada de exemplo nem de placeholder. O componente entra no lugar de cada <div data-avaliacoes></div> do
   index.html (início e roteiros, perto do "Reservar"); a média e a contagem saem da própria lista. */
async function lerAvaliacoes(env, url) {
  try {
    const r = await env.ASSETS.fetch(new Request(url.origin + "/dados/avaliacoes.json", { method: "GET" }));
    if (r.status !== 200) return [];
    return avaliacoesValidas(await r.json());
  } catch (e) {
    return [];
  }
}

function avaliacoesValidas(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.filter(a => a && typeof a === "object"
    && typeof a.autor === "string" && a.autor.trim()
    && (a.origem === "Google" || a.origem === "Instagram")
    && Number.isInteger(a.nota) && a.nota >= 1 && a.nota <= 5
    && typeof a.texto === "string" && a.texto.trim()
    && typeof a.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.data)
    && typeof a.link === "string" && /^https:\/\/[^\s"<>]+$/.test(a.link))
    .sort((x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : 0));
}

function resumoDasAvaliacoes(lista) {
  const media = lista.reduce((s, a) => s + a.nota, 0) / lista.length;
  return { media: Math.round(media * 10) / 10, total: lista.length };
}

function htmlDasAvaliacoes(lista) {
  if (!lista || !lista.length) return "";
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const { media, total } = resumoDasAvaliacoes(lista);
  const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const origens = [...new Set(lista.map(a => a.origem))].join(" e no ");
  const itens = lista.slice(0, 3).map(a => {
    const [ano, mes] = a.data.split("-");
    return '<li class="avaliacao"><p class="avaliacao-nota" aria-label="Nota ' + a.nota + ' de 5"><span aria-hidden="true">' +
      "★".repeat(a.nota) + "☆".repeat(5 - a.nota) + '</span></p><blockquote><p>' + esc(a.texto.trim()) + '</p></blockquote>' +
      '<p class="avaliacao-autor">' + esc(a.autor.trim()) + ' · <a href="' + esc(a.link) + '" target="_blank" rel="noopener">' + esc(a.origem) +
      '</a> · <time datetime="' + esc(a.data) + '">' + meses[Number(mes) - 1] + "/" + ano + "</time></p></li>";
  }).join("");
  return '<div class="avaliacoes"><p class="avaliacoes-resumo"><strong>' + String(media).replace(".", ",") + "</strong> de 5 · " +
    total + (total === 1 ? " avaliação" : " avaliações") + " no " + esc(origens) + '</p><ul class="avaliacoes-lista">' + itens + "</ul></div>";
}

function jsonLdAvaliacoes(origem, lista) {
  const { media, total } = resumoDasAvaliacoes(lista);
  return {
    "@context": "https://schema.org", "@type": "TravelAgency", "@id": origem + "/#empresa", name: "Trindade Adventure",
    aggregateRating: { "@type": "AggregateRating", ratingValue: String(media), reviewCount: String(total), bestRating: "5", worstRating: "1" },
    review: lista.slice(0, 3).map(a => ({
      "@type": "Review", author: { "@type": "Person", name: a.autor.trim() }, datePublished: a.data, reviewBody: a.texto.trim(),
      reviewRating: { "@type": "Rating", ratingValue: String(a.nota), bestRating: "5", worstRating: "1" }
    }))
  };
}

/* FAQPage de /contato (auditoria 16/11, P1.6): sai das mesmas perguntas e respostas que a página mostra
   (<div class="faq"> da seção contato), na mesma variante de pagamento que textosDoPagamento deixa
   visível — uma fonte só, o schema não tem frase que a página não tenha. Sem perguntas, nada. */
function faqPageDe(html, online) {
  const ini = String(html || "").indexOf('data-secao="contato"');
  if (ini < 0) return null;
  const fim = html.indexOf("</section>", ini);
  const m = html.slice(ini, fim < 0 ? undefined : fim).match(/<div class="faq">([\s\S]*?)<\/div>/);
  if (!m) return null;
  let bloco = m[1];
  if (online) {
    bloco = bloco.replace(/<([a-z0-9]+)\b[^>]*\bdata-pagamento="whatsapp"[^>]*>[\s\S]*?<\/\1>/gi, "");
    bloco = bloco.replace(/<template\b[^>]*data-pagamento="online"[^>]*>([\s\S]*?)<\/template>/gi, "$1");
  } else {
    bloco = bloco.replace(/<template\b[^>]*data-pagamento="online"[^>]*>[\s\S]*?<\/template>/gi, "");
  }
  const texto = s => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const itens = [...bloco.matchAll(/<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
    .map(([, p, r]) => ({ "@type": "Question", name: texto(p), acceptedAnswer: { "@type": "Answer", text: texto(r) } }))
    .filter(q => q.name && q.acceptedAnswer.text);
  if (!itens.length) return null;
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: itens };
}

/* Foto de capa da rota (auditoria 16/11, P0). No index.html a capa de cada página leva <img data-hero> (início,
   os três roteiros, city tour). A da rota aberta é a primeira <img data-hero> da seção — em
   /passeios/<plano>, a do painel do plano. Devolve a ordem dela entre todas as data-hero (o HTMLRewriter conta
   na mesma ordem) e src/srcset/sizes para o preload. Dentro de <picture> (a abertura, com recorte vertical no
   celular) o preload fica o do próprio index.html, um por media. Rota sem capa (reservar, contato…): null. */
function heroDaRota(html, secao, foco) {
  const marca = "<img data-hero ";
  const ini = html.indexOf('data-secao="' + secao + '"');
  if (ini < 0) return null;
  const prox = html.indexOf(" data-secao=", ini + 1);
  const fim = prox < 0 ? html.length : prox;
  const desde = foco && foco.plano ? html.indexOf('id="roteiro-' + foco.plano + '"', ini) : ini;
  const k = desde < 0 ? -1 : html.indexOf(marca, desde);
  if (k < 0 || k > fim) return null;
  const tag = html.slice(k, html.indexOf(">", k) + 1);
  const at = n => (tag.match(new RegExp(" " + n + '="([^"]*)"')) || [])[1] || "";
  const antes = html.slice(ini, k);
  return {
    ordem: html.slice(0, k).split(marca).length - 1,
    emPicture: antes.lastIndexOf("<picture") > antes.lastIndexOf("</picture>"),
    src: at("src"), srcset: at("srcset"), sizes: at("sizes")
  };
}

function linkPreloadDaCapa(hero) {
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  return '<link rel="preload" as="image" href="' + esc(hero.src) + '"' +
    (hero.srcset ? ' imagesrcset="' + esc(hero.srcset) + '"' : "") +
    (hero.sizes ? ' imagesizes="' + esc(hero.sizes) + '"' : "") + ' fetchpriority="high">';
}

/* JSON-LD próprio de cada rota, além do TravelAgency que já vem no index.html: BreadcrumbList nas rotas internas
   e TouristTrip + Offer só nos passeios com agenda e preço publicado (Essencial, Adventure, Boat). O preço sai da
   mesma tabela PLANOS que calcula a reserva — um só lugar. Passeio sob consulta fica sem Offer. Só rotas que existem: o 404 não leva nada. */
function jsonLdDaPagina(site, caminho, pagina, meta) {
  if (!pagina || caminho === "/") return [];
  const origem = site.origem;
  const nome = p => String((site.paginas[p] || {}).titulo || "").split(" | ")[0];
  const trilha = [["Início", "/"]];
  if (caminho.startsWith("/passeios/")) trilha.push(["Passeios", "/passeios"]);
  trilha.push([nome(caminho), caminho]);
  const blocos = [{
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: trilha.map(([n, c], i) => ({ "@type": "ListItem", position: i + 1, name: n, item: origem + c }))
  }];
  const id = caminho.startsWith("/passeios/") ? caminho.slice("/passeios/".length) : "";
  const plano = Object.prototype.hasOwnProperty.call(PLANOS, id) ? PLANOS[id] : null;
  const soWhatsApp = Object.prototype.hasOwnProperty.call(OFERTAS_SO_WHATSAPP, caminho) ? OFERTAS_SO_WHATSAPP[caminho] : null;
  const oferta = plano || soWhatsApp;
  if (oferta) {
    blocos.push({
      "@context": "https://schema.org", "@type": "TouristTrip", name: oferta.nome, description: pagina.descricao,
      url: origem + caminho, image: meta.imagem, provider: { "@id": origem + "/#empresa" },
      offers: oferta.precoMin != null
        ? { "@type": "AggregateOffer", lowPrice: String(oferta.precoMin), highPrice: String(oferta.precoMax), priceCurrency: "BRL", availability: "https://schema.org/InStock", url: origem + caminho }
        : { "@type": "Offer", price: String(oferta.preco), priceCurrency: "BRL", availability: "https://schema.org/InStock", url: origem + caminho }
    });
  }
  return blocos;
}

/* TravelAgency do index.html (auditoria 16/11, P2). O bloco <script id="ld-empresa"> traz o que não muda;
   logo, sameAs e Cadastur saem de "negocio" no site-config, o mesmo lugar do rodapé. Logo em URL absoluta
   (apple-touch-icon.png, PNG 180×180, acima dos 112 px que o Google pede). sameAs só com perfis preenchidos
   e https: o Instagram e, quando existir o link, o Google Meu Negócio. Cadastur vazio = nenhuma propriedade.
   Devolve o JSON pronto para o <script> ("<" escapado) ou null se o bloco não existir ou não for JSON. */
function jsonLdDaEmpresa(html, site) {
  const m = String(html || "").match(/<script type="application\/ld\+json" id="ld-empresa">([\s\S]*?)<\/script>/);
  if (!m || !site) return null;
  let j;
  try { j = JSON.parse(m[1]); } catch (e) { return null; }
  const n = site.negocio || {};
  const url = v => {
    const s = typeof v === "string" ? v.trim() : "";
    const abs = s.startsWith("/") && !s.startsWith("//") ? site.origem + s : s;
    return /^https:\/\/[^\s"<>]+$/.test(abs) ? abs : "";
  };
  delete j.sameAs; delete j.logo; delete j.identifier;
  if (url(n.logo)) j.logo = url(n.logo);
  const perfis = [n.instagram, n.googleMeuNegocio].map(url).filter(Boolean);
  if (perfis.length) j.sameAs = perfis;
  const cadastur = typeof n.cadastur === "string" ? n.cadastur.trim() : "";
  if (cadastur) j.identifier = { "@type": "PropertyValue", propertyID: "Cadastur", value: cadastur };
  return JSON.stringify(j).replace(/</g, "\\u003c");
}

/* Dados legais do rodapé (razão social, CNPJ, Cadastur), a partir de "negocio" no site-config. Campo vazio
   não entra: sem rótulo solto. Mesma regra e mesmo texto do app.js (mostrarDadosDaEmpresa). */
function textoDaEmpresa(n) {
  n = n || {};
  return [
    n.razaoSocial && n.razaoSocial !== n.nome ? n.razaoSocial : "",
    n.cnpj ? "CNPJ " + n.cnpj : "",
    n.cadastur ? "Cadastur " + n.cadastur : ""
  ].filter(Boolean).join(" · ");
}

/* Mesma regra do app.js (função metadadosDaPagina lá): imagem e canonical
   absolutos, "noindex" para páginas marcadas com indexar:false e para o 404. */
function metadadosDaPagina(site, caminho, pagina) {
  const p = pagina || site.naoEncontrada;
  const indexar = !!pagina && p.indexar !== false;
  const imagem = site.origem + (p.imagem || site.imagemPadrao);
  return {
    titulo: p.titulo,
    descricao: p.descricao,
    canonical: pagina ? site.origem + caminho : null,
    robots: indexar ? "index,follow" : "noindex,follow",
    imagem,
    largura: ((site.imagensDim || {})[p.imagem || site.imagemPadrao] || [])[0],
    altura: ((site.imagensDim || {})[p.imagem || site.imagemPadrao] || [])[1],
    imagemAlt: p.imagemAlt || site.imagemAltPadrao,
    tipo: p.tipoOg || "website"
  };
}

function aplicarMetadados(resposta, m, naoEncontrada, env, rota) {
  const attr = (nome, valor) => ({ element(el) { el.setAttribute(nome, valor); } });
  let rw = new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(m.titulo); } })
    .on('meta[name="description"]', attr("content", m.descricao))
    .on('meta[name="robots"]', attr("content", m.robots))
    .on('meta[property="og:type"]', attr("content", m.tipo))
    .on('meta[property="og:title"]', attr("content", m.titulo))
    .on('meta[property="og:description"]', attr("content", m.descricao))
    .on('meta[property="og:image"]', attr("content", m.imagem))
    .on('meta[property="og:image:alt"]', attr("content", m.imagemAlt))
    .on('meta[property="og:image:width"]', m.largura ? attr("content", String(m.largura)) : { element(el) { el.remove(); } })
    .on('meta[property="og:image:height"]', m.altura ? attr("content", String(m.altura)) : { element(el) { el.remove(); } })
    .on('meta[name="twitter:title"]', attr("content", m.titulo))
    .on('meta[name="twitter:description"]', attr("content", m.descricao))
    .on('meta[name="twitter:image"]', attr("content", m.imagem));

  // Sitekey pública do Turnstile: a do projeto (env.TURNSTILE_SITEKEY) vence a de teste que vem no index.html.
  if (env && /^[0-9A-Za-z_-]{10,64}$/.test(String(env.TURNSTILE_SITEKEY || ""))) {
    rw = rw.on('meta[name="turnstile-sitekey"]', attr("content", env.TURNSTILE_SITEKEY));
  }
  if (pagamentoNovoAtivo(env)) {
    rw = rw.on("html", { element(el) { el.setAttribute("data-pagamento-online", "1"); } });
  }

  if (m.canonical) {
    rw = rw
      .on('link[rel="canonical"]', attr("href", m.canonical))
      .on('meta[property="og:url"]', attr("content", m.canonical));
  } else {
    // Página inexistente não tem endereço canônico.
    rw = rw
      .on('link[rel="canonical"]', { element(el) { el.remove(); } })
      .on('meta[property="og:url"]', { element(el) { el.remove(); } });
  }

  // A foto da abertura só existe na seção "inicio": nas outras rotas o preload gastaria banda (e
  // disputaria o LCP) com uma imagem que fica escondida. No lugar do primeiro preload entra o da
  // capa da rota, quando ela tem uma (P0 da auditoria de 16/11).
  if (rota.secao !== "inicio") {
    const novo = rota.hero && !rota.hero.emPicture && rota.hero.src ? linkPreloadDaCapa(rota.hero) : "";
    let primeiro = true;
    rw = rw.on('link[rel="preload"][as="image"]', { element(el) {
      if (primeiro && novo) el.replace(novo, { html: true }); else el.remove();
      primeiro = false;
    } });
  }
  rw = prioridadeDasFotos(rw, rota);

  // CSS crítico da seção da rota (P1.2). html: true porque é texto cru de <style> (não escapar ">").
  const critico = Object.prototype.hasOwnProperty.call(CSS_CRITICO_ROTA, rota.secao) ? CSS_CRITICO_ROTA[rota.secao] : null;
  if (critico !== null && rota.secao !== "inicio") {
    rw = rw.on("style#css-critico", { element(el) { el.setInnerContent(critico, { html: true }); } });
  }

  // Comentários HTML (notas de arquitetura: banco, rotas de API, worker…) ficam só no código-fonte, não vão para o visitante.
  rw = rw.onDocument({ comments(c) { c.remove(); } });

  // TravelAgency com logo, sameAs e Cadastur do site-config (jsonLdDaEmpresa); o id só serve para achar o bloco.
  rw = rw.on("#ld-empresa", { element(el) {
    el.removeAttribute("id");
    if (rota.ldEmpresa) el.setInnerContent(rota.ldEmpresa, { html: true });
  } });

  // JSON-LD da rota (BreadcrumbList, TouristTrip). "<" escapado: nada de fechar o <script> por dentro.
  if (rota.jsonld && rota.jsonld.length) {
    rw = rw.on("head", { element(el) {
      for (const b of rota.jsonld) el.append('<script type="application/ld+json">' + JSON.stringify(b).replace(/</g, "\\u003c") + "</script>", { html: true });
    } });
  }

  // Avaliações (P1.5): com a lista vazia o marcador sai e não fica nada; com avaliações, o componente entra
  // dentro dele (o marcador da home guarda a classe "bloco" do espaçamento).
  rw = rw.on("[data-avaliacoes]", { element(el) {
    if (rota.avaliacoes) el.setInnerContent(rota.avaliacoes, { html: true }); else el.remove();
  } });

  // Dados da empresa no rodapé já no HTML (sem depender de JavaScript); sem dados, o parágrafo fica escondido.
  if (rota.empresa) {
    rw = rw.on("#dadosEmpresa", { element(el) { el.setInnerContent(rota.empresa); el.removeAttribute("hidden"); } });
  }

  rw = reescreverTitulos(rw, rota);
  rw = reescreverParceiros(rw, rota.parceiros);

  rw = reescreverSecoes(rw, rota);
  rw = textosDoPagamento(rw, env);
  return rw.transform(resposta);
}

/* Pousadas do voucher (#24), lidas de site-config → parceiros:
   - [data-pousada="slug"]: só fica se o slug estiver em pousadasAtivas — quem não autorizou por escrito
     não vai nem escondido no HTML. [data-pousadas-vazio] (aviso "em breve") sai quando há alguma ativa.
   (O restaurante do almoço saiu do site em 17/11/2026.) */
const MAX_POUSADAS = 10;
function reescreverParceiros(rw, parceiros) {
  const p = parceiros && typeof parceiros === "object" ? parceiros : {};
  const ativas = new Set(Array.isArray(p.pousadasAtivas) ? p.pousadasAtivas.filter(s => typeof s === "string") : []);
  let algumaAtiva = false;
  let mostradas = 0;
  rw = rw.on("[data-pousada]", { element(el) {
    // No máximo MAX_POUSADAS cartões; os que passarem do limite saem do HTML.
    if (ativas.has(el.getAttribute("data-pousada")) && mostradas < MAX_POUSADAS) { algumaAtiva = true; mostradas++; } else el.remove();
  } });
  // O aviso vem depois dos cartões no index.html: quando o HTMLRewriter chega nele, algumaAtiva já está certo.
  return rw.on("[data-pousadas-vazio]", { element(el) { if (algumaAtiva) el.remove(); } });
}

/* Termos, FAQ e "como funciona" falam do pagamento de dois jeitos. No index.html, o texto de hoje
   (pedido pelo WhatsApp, sinal combinado depois) fica no elemento com data-pagamento="whatsapp" e, logo
   ao lado, o texto do pagamento pelo site num <template data-pagamento="online"> (inerte: o navegador
   não mostra, mesmo sem JavaScript). Aqui o servidor deixa só um dos dois:
   - pagamento DESLIGADO (padrão): tira os <template> e o atributo — sai exatamente o HTML de antes;
   - LIGADO (PAGAMENTO_ONLINE=1 + chaves do Asaas): tira o texto antigo e desembrulha o <template>.
   Se a reescrita falhar e o Pages servir o index.html cru, o visitante vê o texto de hoje. */
function textosDoPagamento(rw, env) {
  const online = pagamentoNovoAtivo(env);
  return rw.on("[data-pagamento]", { element(el) {
    const versao = el.getAttribute("data-pagamento");
    const ehOnline = versao === "online";
    if (ehOnline !== online) { el.remove(); return; }
    if (ehOnline) el.removeAndKeepContent();
    else el.removeAttribute("data-pagamento");
  } });
}

/* A página já sai do servidor com o estado final: só a seção da rota visível (as outras com hidden) e,
   em /passeios/<plano>, a aba e o painel do plano abertos. Antes, o HTML vinha com todas as seções
   visíveis e o app.js escondia depois — a tela encolhia de repente (CLS 0,7 a 0,9 em /passeios).
   Sem JavaScript a página também fica certa: /contato mostra só o contato; a seção "não encontrada"
   só aparece na resposta 404. O app.js, na primeira carga, encontra tudo no lugar e não mexe em nada. */
function reescreverSecoes(rw, rota) {
  const plano = rota && rota.foco && rota.foco.plano;
  rw = rw.on("[data-secao]", { element(el) {
    if (el.getAttribute("data-secao") === rota.secao) el.removeAttribute("hidden"); else el.setAttribute("hidden", "");
  } });
  if (plano) {
    rw = rw
      .on("[data-aba]", { element(el) {
        const aberta = el.getAttribute("data-aba") === plano;
        el.setAttribute("aria-selected", aberta ? "true" : "false");
        if (aberta) el.removeAttribute("tabindex"); else el.setAttribute("tabindex", "-1");
      } })
      .on(".painel-roteiro", { element(el) {
        if (el.getAttribute("id") === "roteiro-" + plano) el.removeAttribute("hidden"); else el.setAttribute("hidden", "");
      } });
  }
  return rw;
}

/* Só a capa da rota aberta baixa na hora e com prioridade alta (eager + fetchpriority=high); as outras
   capas (o index.html serve todas as páginas) ficam loading=lazy e sem prioridade. Antes, em
   /passeios/essencial a foto do topo vinha lazy e era o LCP (7,9 s), e a capa do início — escondida —
   ainda disputava a banda com fetchpriority=high. */
function prioridadeDasFotos(rw, rota) {
  const ordem = rota.hero ? rota.hero.ordem : -1;
  let n = 0, secao = null;
  const segundoPlano = el => { el.removeAttribute("fetchpriority"); el.setAttribute("loading", "lazy"); };
  return rw
    .on("[data-secao]", { element(el) { secao = el.getAttribute("data-secao"); } })
    .on("img[data-hero]", { element(el) {
      if (n++ === ordem) { el.removeAttribute("loading"); el.setAttribute("fetchpriority", "high"); }
      else segundoPlano(el);
    } })
    .on("img[fetchpriority]:not([data-hero])", { element(el) { if (secao !== rota.secao) segundoPlano(el); } });
}

/* Um <h1> por página. O HTML traz o título de cada seção como <h1 data-titulo> (todas as seções vêm
   no mesmo arquivo; o app.js esconde as outras) e, nos passeios com endereço próprio, o nome do
   passeio como <h2|h3 data-titulo-foco>. Aqui, por rota: o título da seção ativa sai como h1 e os
   demais viram h2; em /passeios/<passeio> o h1 é o nome do passeio (do mesmo site-config: foco.plano
   ou foco.passeio). Mesmas classes, ids e atributos — só a tag muda.
   Hierarquia sem pular nível (auditoria 16/11, P2): com foco, o título da seção ativa ("Roteiros e
   preços") vira <div> com o mesmo visual — um h2 antes do h1 deixava a ordem invertida; no roteiro em
   foco, h3 → h2 e h4 → h3 (o painel ganha data-nivel-foco, que o app.js usa para desfazer); em
   /passeios/<passeio> sob consulta, os outros cartões viram h2, pares do h1.
   O app.js faz o mesmo ao navegar sem recarregar (ajustarH1). */
function reescreverTitulos(rw, rota) {
  const foco = rota && rota.foco;
  const idFoco = foco && foco.plano ? "roteiro-" + foco.plano : foco && foco.passeio ? "consulta-" + foco.passeio : null;
  const naConsulta = !!(foco && !foco.plano && foco.passeio);
  let secao = null, recipiente = null;
  const subir = tag => ({ element(el) { if (idFoco && recipiente === idFoco) el.tagName = tag; } });
  return rw
    .on("[data-secao]", { element(el) { secao = el.getAttribute("data-secao"); recipiente = null; } })
    .on(".painel-roteiro, .consulta", { element(el) {
      recipiente = el.getAttribute("id");
      if (idFoco && recipiente === idFoco && !naConsulta) el.setAttribute("data-nivel-foco", "");
    } })
    .on("[data-titulo]", { element(el) { el.tagName = secao !== rota.secao ? "h2" : idFoco ? "div" : "h1"; } })
    .on(".painel-roteiro h3", subir("h2"))
    .on(".painel-roteiro h4", subir("h3"))
    .on(".consulta-topo h3", { element(el) { if (naConsulta) el.tagName = recipiente === idFoco ? "h1" : "h2"; } })
    .on("[data-titulo-foco]", subir("h1"));
}

/* ------------------------------ roteador ------------------------------ */

const ROTAS_GET_API = new Set(["/api/disponibilidade", "/api/parceiros/publico", "/api/parceiro",
  "/api/parceiros/vitrine", "/api/barqueiros", "/api/clima", "/api/parceiros/termo",
  "/api/parceiros/publico/foto", "/api/parceiro/painel", "/api/pagamento"]);

async function rotearAPI(request, env, url, ctx) {
  const p = url.pathname;
  const metodo = request.method;
  // HEAD numa rota GET responde como GET sem corpo (monitor/uptime usa HEAD; antes era 404).
  const ehGet = metodo === "GET" || metodo === "HEAD";

  if (p === "/api/disponibilidade" && ehGet) return disponibilidade(env, url, ctx);
  if (p === "/api/parceiros/publico" && ehGet) return parceiroPublico(env, url, request);
  if (p === "/api/parceiro" && ehGet) return parceiroPorCodigo(env, url);
  if (p === "/api/parceiros/vitrine" && ehGet) return vitrineParceiros(env, request);
  if (p === "/api/barqueiros" && ehGet) return barqueirosDaSaida(env, url);
  if (p === "/api/clima" && ehGet) return climaDeTrindade(request, ctx);
  if (p === "/api/parceiros/termo" && ehGet) return termoDoParceiro();
  if (p === "/api/parceiros/publico/foto" && ehGet) return fotoPublicaParceiro(env, url, request);
  if (p === "/api/parceiro/painel" && ehGet) return painelDoParceiro(request, env);
  if (p === "/api/pagamento" && ehGet) return statusDoPagamento(request, env, url);
  if (p === "/api/asaas/webhook") return webhookAsaas(request, env);
  if (p === "/api/infinitepay/webhook") return webhookInfinitePay(request, env, ctx);
  if (p === "/api/tarefas/pagamento") return rotaTarefasPagamento(request, env);

  if (ROTAS_PUBLICAS[p]) {
    const entrada = await receberPostPublico(request, env, p, ctx);
    if (entrada.resposta) return entrada.resposta;
    if (p === "/api/csp-report") return registrarRelatorioCsp(entrada.corpo, env, ctx);
    if (p === "/api/reservas") return criarReserva(entrada.corpo, env, request, ctx);
    if (p === "/api/reservas/cancelar") return cancelarReservaCliente(entrada.corpo, env);
    if (p === "/api/parceiros/cadastro") return cadastrarParceiro(entrada.corpo, env, request);
    if (p === "/api/vouchers") return usarVoucher(entrada.corpo, env);
    if (p === "/api/pagamento/novo-link") return novoLinkInfinitePay(request, env, entrada.corpo);
    if (p === "/api/painel/entrar") return entrarNoPainel(entrada.corpo, env);
    if (p === "/api/painel/sair") return sairDoPainel();
    if (p === "/api/parceiro/comodidades") return comodidadesDoParceiro(request, entrada.corpo, env);
    return registrarEvento(entrada.corpo, env, ctx);
  }

  if (p.startsWith("/api/admin/")) {
    const auth = await checarAdmin(request, env);
    if (!auth.ok) return erro("Acesso restrito.", 403);
    const recusada = mutacaoAdminRecusada(request, env);
    if (recusada) return recusada;

    if (p === "/api/admin/resumo" && metodo === "GET") return adminResumo(env);
    if (p === "/api/admin/dashboard" && metodo === "GET") return adminDashboard(env, url);
    if (p === "/api/admin/clientes" && metodo === "GET") return adminClientes(env);
    if (p === "/api/admin/custos" && metodo === "GET") return adminListarCustos(env, url);
    if (p === "/api/admin/custos" && metodo === "POST") return adminCriarCusto(request, env, auth);
    if (p.match(/^\/api\/admin\/custos\/\d+$/) && metodo === "DELETE") return adminRemoverCusto(env, p.split("/").pop());
    if (p === "/api/admin/relatorio" && metodo === "GET") return adminRelatorio(env, url);
    if (p.match(/^\/api\/admin\/clientes\/[a-z0-9@._+-]{3,120}$/) && metodo === "PATCH") return adminAnotarCliente(request, env, decodeURIComponent(p.split("/").pop()));
    if (p === "/api/admin/reservas" && metodo === "GET") return adminListarReservas(env, url);
    if (p === "/api/admin/reservas" && metodo === "POST") return adminCriarReserva(request, env);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+\/saldo$/) && metodo === "POST")
      return adminLinkSaldo(request, env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+\/saldo-presencial$/) && metodo === "POST")
      return adminQuitarPresencial(env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+\/cancelar$/) && metodo === "POST")
      return adminCancelarReserva(env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+\/reagendar$/) && metodo === "POST")
      return adminReagendar(request, env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+\/devolver$/) && metodo === "POST")
      return adminDevolver(request, env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+\/estorno-concluido$/) && metodo === "POST")
      return adminEstornoConcluido(request, env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+$/) && metodo === "DELETE")
      return adminExcluirReservaTeste(env, p.split("/").pop());
    if (p.match(/^\/api\/admin\/reservas\/[\w-]+$/) && metodo === "PATCH")
      return adminAtualizarReserva(request, env, p.split("/").pop());
    if (p === "/api/admin/bloqueios" && metodo === "GET") return adminListarBloqueios(env);
    if (p === "/api/admin/bloqueios" && metodo === "POST") return adminCriarBloqueio(request, env);
    if (p.match(/^\/api\/admin\/bloqueios\/[\w-]+$/) && metodo === "DELETE")
      return adminRemoverBloqueio(env, p.split("/").pop());
    if (p === "/api/admin/origem" && metodo === "GET") return adminOrigem(env, url);
    if (p === "/api/admin/csp" && metodo === "GET") return adminRelatoriosCsp(env);
    if (p === "/api/admin/aceites" && metodo === "GET") return adminListarAceites(env, url);
    if (p === "/api/admin/parceiros" && metodo === "GET") return adminListarParceiros(env);
    if (p === "/api/admin/indicacoes-dia" && metodo === "GET") return adminIndicacoesDia(env, url);
    if (p === "/api/admin/parceiros/vagas" && metodo === "GET") return adminListarVagas(env);
    if (p === "/api/admin/parceiros/vagas" && metodo === "POST") return adminGerarVagas(request, env, url);
    if (p === "/api/admin/vouchers" && metodo === "GET") return adminListarVouchers(env);
    if (p.match(/^\/api\/admin\/parceiros\/\d+\/comissoes\/pagar$/) && metodo === "POST") return adminPagarComissoes(env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/parceiros\/\d+\/novo-link$/) && metodo === "POST") return adminNovoLinkParceiro(env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/parceiros\/\d+$/) && metodo === "DELETE") return adminExcluirParceiroTeste(env, p.split("/").pop());
    if (p.match(/^\/api\/admin\/parceiros\/\d+$/) && metodo === "PATCH") return adminAtualizarParceiro(request, env, p.split("/").pop());
    if (p.match(/^\/api\/admin\/parceiros\/\d+\/barco$/) && metodo === "PATCH") return adminBarcoDoBarqueiro(request, env, p.split("/")[4]);
    if (p.match(/^\/api\/admin\/parceiros\/\d+\/foto\/[12]$/) && metodo === "GET") return adminFotoParceiro(env, p.split("/")[4], p.split("/")[6], request);
    if (p === "/api/admin/config" && metodo === "GET") return adminLerConfig(env);
    if (p === "/api/admin/config" && metodo === "POST") return adminGravarConfig(request, env);

    return erro("Rota de painel não encontrada.", 404);
  }

  // Método errado em rota GET conhecida: 405 com Allow (antes virava 404 sem pista).
  if (ROTAS_GET_API.has(p)) return erro("Método não permitido. Use GET.", 405, { Allow: "GET, HEAD" });
  return erro("Rota não encontrada.", 404);
}

/* ------------------------------ login do painel com usuário e senha (24/11/2026) ------------------------------
   Pedido do Lucas: entrar no /admin com usuário e senha, no lugar do código por e-mail (Cloudflare Access).
   - Usuário: env.ADMIN_USUARIO (padrão "igortrindade"). Senha: NUNCA fica no código nem no repositório; o segredo
     env.ADMIN_SENHA_HASH guarda só "pbkdf2-sha256$<iterações>$<sal base64>$<hash base64>" (gerado por
     scripts/definir-senha-painel.mjs, que pede a senha no Terminal e grava o segredo no Cloudflare).
   - Sessão: cookie ta_painel (HttpOnly, Secure, SameSite=Strict, 12 h) assinado com HMAC-SHA256 (env.SESSAO_SEGREDO).
   - Tentativas: 6 a cada 15 min por IP (portão dos POST públicos). Erro sempre genérico.
   - O JWT do Access continua aceito, para não trancar ninguém enquanto o Access não for desligado. */
const SESSAO_COOKIE = "ta_painel", SESSAO_HORAS = 12, ADMIN_USUARIO_PADRAO = "igortrindade";
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function assinar(segredo, texto) {
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(texto)));
}
async function senhaConfere(senha, guardado) {
  const m = /^pbkdf2-sha256\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/.exec(String(guardado || "").trim());
  if (!m || typeof senha !== "string" || !senha || senha.length > 200) return false;
  const iter = Math.min(Number(m[1]), 100000);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: deB64(m[2]), iterations: iter }, base, 256);
  const a = new Uint8Array(bits), b = deB64(m[3]);
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a[i] || 0) ^ (b[i] || 0);
  return dif === 0;
}
function lerCookie(request, nome) {
  for (const parte of (request.headers.get("cookie") || "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nome) return parte.slice(i + 1).trim();
  }
  return "";
}
async function sessaoDoPainel(request, env) {
  if (!env.SESSAO_SEGREDO) return { ok: false };
  const c = lerCookie(request, SESSAO_COOKIE), partes = c.split(".");
  if (partes.length !== 3) return { ok: false };
  const [u, exp, sig] = partes;
  if (!/^\d{10}$/.test(exp) || Number(exp) < Math.floor(Date.now() / 1000)) return { ok: false };
  if (!mesmoSegredo(sig, await assinar(env.SESSAO_SEGREDO, u + "." + exp))) return { ok: false };
  let usuario = "";
  try { usuario = new TextDecoder().decode(deB64(u.replace(/-/g, "+").replace(/_/g, "/"))); } catch { return { ok: false }; }
  return usuario === (env.ADMIN_USUARIO || ADMIN_USUARIO_PADRAO) ? { ok: true, email: "login:" + usuario } : { ok: false };
}
async function entrarNoPainel(b, env) {
  if (!env.ADMIN_SENHA_HASH || !env.SESSAO_SEGREDO) return erro("Login do painel ainda não configurado.", 503);
  const usuario = typeof b.usuario === "string" ? b.usuario.trim().toLowerCase() : "";
  const certoUsuario = usuario === (env.ADMIN_USUARIO || ADMIN_USUARIO_PADRAO);
  const certaSenha = await senhaConfere(b.senha, env.ADMIN_SENHA_HASH); // calcula sempre (mesmo tempo com usuário errado)
  if (!certoUsuario || !certaSenha) return erro("Usuário ou senha incorretos.", 401);
  const exp = String(Math.floor(Date.now() / 1000) + SESSAO_HORAS * 3600);
  const u = b64url(new TextEncoder().encode(usuario));
  const valor = u + "." + exp + "." + await assinar(env.SESSAO_SEGREDO, u + "." + exp);
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...JSON_HEADERS,
    "set-cookie": SESSAO_COOKIE + "=" + valor + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + SESSAO_HORAS * 3600 } });
}
function sairDoPainel() {
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...JSON_HEADERS,
    "set-cookie": SESSAO_COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" } });
}

/* ------------------------------ autenticação ------------------------------

   Cloudflare Access fica na frente das rotas /admin e /api/admin/*. Quando o
   pedido chega aqui, o Access já validou o login e injetou o e-mail no header.
   Sem esse header, o pedido não passou pelo Access — recusa.

   env.ADMIN_KEY existe só para o desenvolvedor testar antes do Access estar no
   ar. Em produção a variável fica sem valor e esse caminho morre sozinho.
   ------------------------------------------------------------------------ */

/* Defesa em profundidade (além do Access): o worker confere o JWT que o Access injeta no header
   Cf-Access-Jwt-Assertion — assinatura (RS256, certificados do time em /cdn-cgi/access/certs), audiência
   (env.ACCESS_AUD, o "AUD" do aplicativo no Zero Trust), emissor e validade. O header de e-mail sozinho NÃO
   vale mais (qualquer um consegue mandá-lo se o pedido não passar pelo Access, ex.: um preview não coberto).
   Sem ACCESS_AUD configurado, tudo em /admin e /api/admin responde 403 — configure a variável antes de publicar.
   Os certificados ficam em cache (1 h) e só são buscados de novo se o kid do token não estiver no cache
   (rotação), no máximo 1 vez por minuto; se a busca falhar, vale o cache anterior; sem cache, 403. */
const ACCESS_ISSUER = "https://cold-smoke-c7c6.cloudflareaccess.com";
const ACCESS_CERTS_PADRAO = ACCESS_ISSUER + "/cdn-cgi/access/certs";
const CERTS_TTL_MS = 3600 * 1000, CERTS_REFETCH_MIN_MS = 60 * 1000, SKEW_S = 30;
let certsCache = { url: "", chaves: new Map(), buscadoEm: 0, tentouEm: 0 };

function b64urlBytes(s) {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const b = atob(t.padEnd(Math.ceil(t.length / 4) * 4, "="));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
const b64urlJson = s => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function chaveDoAccess(kid, env, agora = Date.now()) {
  const url = String(env.ACCESS_CERTS_URL || ACCESS_CERTS_PADRAO);
  if (certsCache.url !== url) certsCache = { url, chaves: new Map(), buscadoEm: 0, tentouEm: 0 };
  const velho = agora - certsCache.buscadoEm > CERTS_TTL_MS;
  const naoTem = !certsCache.chaves.has(kid);
  if ((velho || naoTem) && agora - certsCache.tentouEm > CERTS_REFETCH_MIN_MS) {
    certsCache.tentouEm = agora;
    try {
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(3000) });
      if (r.ok) {
        const j = await r.json();
        const novas = new Map();
        for (const k of (j && j.keys) || []) {
          if (k && k.kty === "RSA" && k.kid && k.n && k.e) {
            novas.set(k.kid, await crypto.subtle.importKey("jwk", { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
          }
        }
        if (novas.size) certsCache = { url, chaves: novas, buscadoEm: agora, tentouEm: agora };
      }
    } catch (e) {
      console.error("[access] falha ao buscar certificados", mascarar(e && e.message ? e.message : String(e)));
    }
  }
  return certsCache.chaves.get(kid) || null;
}

async function validarJwtAccess(jwt, env, agora = Date.now()) {
  try {
    if (!env.ACCESS_AUD || typeof jwt !== "string" || jwt.length > 8192) return { ok: false };
    const partes = jwt.split(".");
    if (partes.length !== 3) return { ok: false };
    const cab = b64urlJson(partes[0]);
    if (cab.alg !== "RS256" || typeof cab.kid !== "string") return { ok: false };
    const chave = await chaveDoAccess(cab.kid, env, agora);
    if (!chave) return { ok: false };
    const assinaturaOk = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", chave, b64urlBytes(partes[2]), new TextEncoder().encode(partes[0] + "." + partes[1]));
    if (!assinaturaOk) return { ok: false };
    const c = b64urlJson(partes[1]);
    const s = Math.floor(agora / 1000);
    const audiencias = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!audiencias.includes(env.ACCESS_AUD)) return { ok: false };
    if (c.iss !== ACCESS_ISSUER) return { ok: false };
    if (typeof c.exp !== "number" || c.exp < s - SKEW_S) return { ok: false };
    if (typeof c.nbf === "number" && c.nbf > s + SKEW_S) return { ok: false };
    return { ok: true, email: typeof c.email === "string" ? c.email : "" };
  } catch (e) {
    return { ok: false };
  }
}

async function checarAdmin(request, env) {
  const sessao = await sessaoDoPainel(request, env);
  if (sessao.ok) return sessao;
  const v = await validarJwtAccess(request.headers.get("Cf-Access-Jwt-Assertion"), env);
  if (v.ok) return v;

  // Só para o desenvolvedor testar sem o Access; em produção a variável fica sem valor e este caminho morre sozinho.
  if (env.ADMIN_KEY) {
    const chave = request.headers.get("X-Admin-Key");
    if (chave && mesmoSegredo(chave, env.ADMIN_KEY)) return { ok: true, email: "chave-dev" };
  }
  return { ok: false };
}

/* Mutações do painel (POST, PATCH, PUT, DELETE): Origin do próprio site (ou same-origin) e, quando há corpo, JSON. */
function mutacaoAdminRecusada(request, env) {
  const m = request.method;
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return null;
  const origem = request.headers.get("origin");
  const permitida = origem ? origemPermitida(origem, origensPermitidas(env)) : request.headers.get("sec-fetch-site") === "same-origin";
  if (!permitida) return erro("Origem não permitida.", 403);
  if (m !== "DELETE") {
    const tipo = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (tipo !== "application/json") return erro("Tipo de conteúdo não aceito.", 415);
  }
  return null;
}

/* ------------------------------ config ------------------------------ */

async function lerConfig(env) {
  const { results } = await env.DB.prepare("SELECT chave, valor FROM config").all();
  const c = {};
  for (const r of results) c[r.chave] = r.valor;
  // 23/12/2026: valor inválido já gravado (digitação antiga) volta ao padrão em vez de
  // virar NaN/10000 e parar a venda ou anunciar vaga infinita. A gravação valida (adminGravarConfig).
  const numOk = (v, padrao, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : padrao; };
  return {
    capacidade: Math.round(numOk(c.capacidade, 10, 1, 200)),
    slotInicio: numOk(c.slot_inicio, 8, 0, 23),
    slotFim: numOk(c.slot_fim, 15, 0, 23.5),
    saidaApos: numOk(c.saida_apos, 20, 0, 120),
    cancelamentoH: numOk(c.cancelamento_h, 12, 0, 168),
    retornoLimiteMin: minutosDe(c.retorno_limite || RETORNO_LIMITE_PADRAO),
    whatsapp: c.whatsapp || "5524992073621",
    instagram: c.instagram || "trindadeadventure",
    beneficioInstagram: c.beneficio_instagram || "Siga e receba as fotos do seu dia de passeio."
  };
}

/* Preço, duração e horário de cada roteiro. Fonte única do backend — o front
   tem a sua cópia (PLANOS em app.js) para desenhar os cartões, mas o valor que
   vale é este. Os preços acompanham o que o site anuncia (cartões e JSON-LD).

   Campos de horário de cada plano:
     duracaoMin   duração aproximada do passeio, em minutos, contada da saída;
     horarios     lista fixa de concentrações (8.5 = 08:30). null = usa a grade
                  geral, de hora em hora, de slot_inicio a slot_fim;
     ultimaSaida  opcional: corta a grade num horário menor que slot_fim.

   E a regra que vale para todos: o passeio precisa terminar até o horário-
   limite de retorno (config "retorno_limite", padrão abaixo). Ou seja, a
   última concentração possível é

       retorno_limite − duração − saida_apos

   Não é o pôr do sol do dia — que muda o ano todo —, é um horário fixo de
   encerramento da operação, ajustável sem publicar o site:
     INSERT OR REPLACE INTO config (chave, valor) VALUES ('retorno_limite', '18:00');

   O padrão 18:20 não é inventado: é o retorno da saída mais tarde que o site
   já oferecia (Essencial, ≈ 3h, concentração 15:00, saída 15:20). Com ele, a
   grade do Essencial fica como sempre foi e a do Adventure (≈ 6h na época; ≈ 3h desde 17/11/2026, mesma grade do Essencial) passa a ir
   até 12:00 — antes ia até 15:00, com retorno perto das 21h20. */
const RETORNO_LIMITE_PADRAO = "18:20";

// Todo plano daqui tem preço fixo e horário fixo: todos seguem a regra de pagamento online 30%/100%
// (ver PAGAMENTO, mais abaixo). O voucher já está DENTRO do preço (Adventure R$ 130 inclui R$ 60).
const PLANOS = {
  essencial: { nome: "Trindade Essencial", preco: 80, voucher: 0, duracaoMin: 180, horarios: null, bananaBoat: true },
  adventure: { nome: "Trindade Adventure", preco: 130, voucher: 60, duracaoMin: 180, horarios: null, bananaBoat: true },
  // Horários fixos definidos pela operação em 24/10/2026: encontro às 8h30 OU às 11h (saída 20 min
  // depois), sem grade de hora em hora. semCorteRetorno porque a concentração das 11h + duração do
  // Boat (8h) passaria do horário-limite de retorno padrão (18:20) — o Lucas pediu o horário mesmo
  // assim, então essa lista fixa não é filtrada pela regra de retorno (ver horariosDoPlano abaixo).
  boat: { nome: "Trindade Boat", preco: 400, voucher: 60, duracaoMin: 480, horarios: [8.5, 11], semCorteRetorno: true },
  // 22/12/2026: passeios de barco com guia e snorkel, SEM voucher, mesmos horários e
  // duração do Boat (encontro 8h30 ou 11h na Praia do Rancho, ≈ 8h). Entram no fluxo
  // de barqueiro (PLANOS_COM_BARQUEIRO), compartilhando a lotação do barco por saída.
  galhetas: { nome: "Praia das Galhetas", preco: 200, voucher: 0, duracaoMin: 480, horarios: [8.5, 11], semCorteRetorno: true },
  "praia-do-sono": { nome: "Praia do Sono", preco: 250, voucher: 0, duracaoMin: 480, horarios: [8.5, 11], semCorteRetorno: true },
  // 26/11/2026: trilha igual à do Essencial/Adventure e, no lugar do voucher, uma atividade na água à escolha.
  diversao: { nome: "Trindade Diversão", preco: 150, voucher: 0, duracaoMin: 180, horarios: null, brinquedo: true },
  // 19/12/2026: pescaria embarcada, 5h, R$ 900/pessoa. somentePainel: entra só na reserva
  // manual do painel (venda fechada pelo WhatsApp); fora da reserva pública, da grade de
  // disponibilidade e do pagamento online — ver validarReserva, disponibilidade e planoPagaOnline.
  pescaria: { nome: "Pescaria embarcada", preco: 900, voucher: 0, duracaoMin: 300, horarios: [6], semCorteRetorno: true, somentePainel: true }
};
const BRINQUEDOS = ["Banana boat", "Sofá", "Stand-up"];

// Adicional banana boat (24/11/2026): só nos planos com bananaBoat: true, R$ 50 por pessoa que vai no banana
// (o cliente escolhe quantas, de 0 até o total do grupo, crianças inclusive). Soma no total do pedido.
const BANANA_BOAT_PRECO = 50;
const totalDoPedido = (plano, adultos, banana) => plano.preco * adultos + BANANA_BOAT_PRECO * (banana || 0);

// Produtos sem agenda no site (reserva só pelo WhatsApp): usados só para o JSON-LD TouristTrip/Offer
// de cada página. O City tour Paraty não entra em PLANOS porque ainda não tem duração nem horário
// definidos (PENDENTE Lucas) — ver comentário em app.js (PLANOS, plano "city-tour-paraty") e no LEIA-ME.
const OFERTAS_SO_WHATSAPP = {
  "/city-tour-paraty": { nome: "City Tour Paraty", preco: 300 }, // 22/12/2026: R$ 300, transporte Trindade–Paraty não incluso
  // 24/11/2026: passeios sob consulta com valor por pessoa conforme o grupo (2 pessoas R$ 750 … 8+ R$ 460).
  "/passeios/mamangua": { nome: "Mamanguá Adventure", precoMin: 460, precoMax: 750 },
  "/passeios/saco-bravo": { nome: "Saco Bravo Adventure", precoMin: 460, precoMax: 750 },
};

const doisDig = n => String(n).padStart(2, "0");
const horaLabel = h => doisDig(Math.floor(h)) + ":" + doisDig(Math.round((h % 1) * 60));
const ehISO = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
function minutosDe(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : minutosDe(RETORNO_LIMITE_PADRAO);
}

function horariosDoPlano(planoId, cfg) {
  const pl = PLANOS[planoId];
  let base;
  if (pl && pl.horarios) base = pl.horarios.slice();
  else {
    base = [];
    for (let h = cfg.slotInicio; h <= cfg.slotFim; h++) base.push(h);
  }
  if (!pl) return base;
  // Lista fixa marcada semCorteRetorno: horários decididos pela operação, não pela regra de duração.
  if (pl.semCorteRetorno) return base.sort((a, b) => a - b);
  return base.filter(h =>
    (pl.ultimaSaida == null || h <= pl.ultimaSaida) &&
    Math.round(h * 60) + cfg.saidaApos + pl.duracaoMin <= cfg.retornoLimiteMin
  );
}

// Data e minuto de agora no fuso da operação, não no do servidor (UTC).
function agoraEmTrindade() {
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return {
    data: `${partes.year}-${partes.month}-${partes.day}`,
    minuto: Number(partes.hour) * 60 + Number(partes.minute)
  };
}

function saidaLabel(h, cfg) {
  const t = Math.round(h * 60) + cfg.saidaApos;
  return doisDig(Math.floor(t / 60) % 24) + ":" + doisDig(t % 60);
}

/* ------------------------------ validação dos pedidos ------------------------------

   Só entra no banco o que passou por aqui. Campos desconhecidos são ignorados
   (a gravação lê só o que está nesta lista), tipos são exatos (pax é número, não
   texto) e as mensagens de erro são fixas por campo — nunca ecoam o valor
   recebido. Os campos de rastreio (origem, como conheceu, sessão) não barram a
   reserva: um valor fora da lista vira "outro"/vazio, porque perder uma reserva
   por causa de um parâmetro de campanha estranho custaria mais que o rastreio. */

const LIMITE_PAX_PEDIDO = 15;     // pessoas por reserva, pagantes e crianças juntos (decisão do Lucas, 19/10/2026)
const IDADE_GRATIS_ATE = 12;      // idade <= 12 não paga; a partir de 13 paga o valor cheio (decisão do Lucas, 31/10/2026)
const JANELA_RESERVA_DIAS = 90;   // de hoje até hoje+90 dias, no fuso de Trindade
const WHATSAPP_PADRAO = "5524992073621";

const CARACTERE_DE_CONTROLE = /[\u0000-\u001F\u007F]/;
const DDDS_BR = new Set(
  ("11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 " +
   "51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99").split(" ")
);
const COMO_CONHECEU = ["Instagram", "Busca no Google", "Indicação de amigo", "Já conhecia / morador", "Outro"];

function dataReal(s) {
  if (!ehISO(s)) return false;
  const t = new Date(s + "T12:00:00Z");
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
}

// "pass" = dentro da janela [hoje, hoje + 90 dias] no fuso de Trindade.
function conferirData(s, hoje) {
  if (typeof s !== "string" || !dataReal(s)) return "Data inválida.";
  if (s < hoje) return "A data já passou.";
  if (s > somaDiasISO(hoje, JANELA_RESERVA_DIAS)) return "Data fora do período de reservas.";
  return "";
}

/* Telefone: só dígitos depois de normalizar. Brasil com DDD (10 ou 11 dígitos,
   celular começa com 9), com ou sem o 55 na frente, ou número internacional no
   formato E.164 (começa com "+", 8 a 15 dígitos). Devolve os dígitos ou null. */
function normalizarTelefone(bruto) {
  if (typeof bruto !== "string") return null;
  const s = bruto.trim();
  const d = s.replace(/\D/g, "");
  const nacional = n => (n.length === 10 || n.length === 11) && DDDS_BR.has(n.slice(0, 2)) && (n.length === 10 || n[2] === "9");
  if (nacional(d)) return d;
  if (d.startsWith("55")) return (d.length === 12 || d.length === 13) && nacional(d.slice(2)) ? d : null;
  if (s.startsWith("+") && d.length >= 8 && d.length <= 15 && !d.startsWith("0")) return d;
  return null;
}

// Quebras de linha: \r\n vira \n, no máximo uma linha em branco seguida; outros caracteres de controle viram espaço.
const limparTextoLivre = s => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const limparLinha = s => s.replace(CARACTERE_DE_CONTROLE, " ").trim();

function normalizarSessao(v) {
  return typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : null;
}
function normalizarDetalhe(v) {
  return typeof v === "string" ? limparLinha(v).slice(0, 100) || null : null;
}

/* Grupo da reserva. Sem adultos/crianças no pedido, pax continua "todo mundo paga" (pedidos antigos
   e o fluxo de antes). Com o detalhe: crianças de 0 a 12 anos não pagam, 13+ é pagante, e a soma
   (pagantes + crianças) é o pax que ocupa vaga — no máximo LIMITE_PAX_PEDIDO, junto com a capacidade. */
function comporGrupo(b, limite) {
  const e = {};
  const inteiro = (v, min, max) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
  const temSplit = b.adultos != null || b.criancas != null || (b.idadesCriancas != null && b.idadesCriancas !== "");
  if (!temSplit) {
    if (inteiro(b.pax, 1, limite)) return { erros: e, pax: b.pax, adultos: b.pax, criancas: 0, idades: [] };
    e.pax = "Número de pessoas inválido.";
    return { erros: e };
  }
  if (!inteiro(b.adultos, 0, limite)) e.adultos = "Número de pagantes inválido.";
  if (!inteiro(b.criancas, 0, limite)) e.criancas = "Número de crianças inválido.";
  if (e.adultos || e.criancas) return { erros: e };
  const adultos = b.adultos, criancas = b.criancas, pax = adultos + criancas;
  if (adultos < 1) e.adultos = "Inclua pelo menos um pagante (13 anos ou mais).";
  if (pax < 1 || pax > limite) e.pax = "Número de pessoas inválido.";
  if (b.pax != null && b.pax !== pax) e.pax = "O total de pessoas não confere com pagantes e crianças.";
  let idades = [];
  if (criancas === 0) {
    if (b.idadesCriancas != null && !(Array.isArray(b.idadesCriancas) && b.idadesCriancas.length === 0))
      e.idadesCriancas = "Não informe idades se não há crianças.";
  } else if (!Array.isArray(b.idadesCriancas) || b.idadesCriancas.length !== criancas) {
    e.idadesCriancas = "Informe a idade de cada criança.";
  } else if (b.idadesCriancas.some(i => !inteiro(i, 0, IDADE_GRATIS_ATE))) {
    e.idadesCriancas = "Criança grátis tem até 12 anos. Quem tem 13 ou mais paga o valor cheio.";
  } else idades = b.idadesCriancas.slice();
  if (Object.keys(e).length) return { erros: e };
  return { erros: e, pax, adultos, criancas, idades };
}

function idadesGravadas(r) {
  if (!r || r.idades_criancas == null || r.idades_criancas === "") return [];
  try {
    const j = JSON.parse(r.idades_criancas);
    return Array.isArray(j) ? j.filter(n => typeof n === "number") : [];
  } catch { return []; }
}

function validarReserva(b, cfg, agora) {
  const e = {};
  const d = {};

  // Plano somentePainel (pescaria) não é reservável pelo site: só lançamento manual no painel.
  if (typeof b.plano === "string" && Object.hasOwn(PLANOS, b.plano) && !PLANOS[b.plano].somentePainel) d.plano = b.plano;
  else e.plano = "Escolha um passeio.";

  const erroData = conferirData(b.data, agora.data);
  if (erroData) e.data = erroData; else d.data = b.data;

  const horasOk = d.plano ? horariosDoPlano(d.plano, cfg) : [];
  if (typeof b.hora !== "number" || !horasOk.includes(b.hora)) e.hora = "Horário indisponível para este passeio.";
  else if (d.data === agora.data && Math.round(b.hora * 60) <= agora.minuto) e.hora = "Esse horário já passou.";
  else d.hora = b.hora;

  const grupo = comporGrupo(b, Math.min(cfg.capacidade, LIMITE_PAX_PEDIDO));
  if (grupo.erros.pax) e.pax = grupo.erros.pax;
  if (grupo.erros.adultos) e.adultos = grupo.erros.adultos;
  if (grupo.erros.criancas) e.criancas = grupo.erros.criancas;
  if (grupo.erros.idadesCriancas) e.idadesCriancas = grupo.erros.idadesCriancas;
  if (!e.pax && !e.adultos && !e.criancas && !e.idadesCriancas) {
    d.pax = grupo.pax;
    d.adultos = grupo.adultos;
    d.criancas = grupo.criancas;
    d.idades = grupo.idades;
  }

  // Banana boat: número de pessoas (0 = não quer). Só nos planos que oferecem e nunca mais que o grupo.
  if (b.bananaBoat == null || b.bananaBoat === 0 || b.bananaBoat === false) d.banana = 0;
  else if (!Number.isInteger(b.bananaBoat) || b.bananaBoat < 0) e.bananaBoat = "Quantidade do banana boat inválida.";
  else if (d.plano && !PLANOS[d.plano].bananaBoat) e.bananaBoat = "Este passeio não tem banana boat.";
  else if (d.pax && b.bananaBoat > d.pax) e.bananaBoat = "O banana boat não pode ter mais pessoas que o grupo.";
  else d.banana = b.bananaBoat;

  const nome = typeof b.nome === "string" ? b.nome.trim() : "";
  if (nome.length >= 3 && nome.length <= 80 && !CARACTERE_DE_CONTROLE.test(nome) && !/[<>]/.test(nome)) d.nome = nome;
  else e.nome = "Informe o nome completo.";

  const telefone = normalizarTelefone(b.telefone);
  if (telefone) d.telefone = telefone; else e.telefone = "Telefone com DDD inválido.";

  if (b.email == null || b.email === "") d.email = null;
  else {
    const email = typeof b.email === "string" ? b.email.trim() : "";
    if (email && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) d.email = email;
    else e.email = "E-mail inválido.";
  }

  if (d.plano === "diversao") {
    if (!BRINQUEDOS.includes(b.brinquedo)) e.brinquedo = "Escolha a atividade: banana boat, sofá ou stand-up.";
    else d.brinquedo = b.brinquedo;
  }
  if (b.obs == null || b.obs === "") d.obs = null;
  else if (typeof b.obs !== "string") e.obs = "Observações inválidas.";
  else {
    const obs = limparTextoLivre(b.obs);
    if (obs.length > 500) e.obs = "Observações muito longas (máximo 500 caracteres).";
    else d.obs = obs || null;
  }
  // Trindade Diversão: a atividade escolhida vai na frente das observações (aparece no painel e na mensagem).
  if (d.brinquedo) d.obs = "Atividade: " + d.brinquedo + (d.obs ? " · " + d.obs : "");
  // Barqueiro (29/11/2026): só nos passeios de barco; vazio = sem preferência. A vaga dele é conferida em criarReserva.
  if (PLANOS_COM_BARQUEIRO.includes(d.plano) && b.barqueiro != null && b.barqueiro !== "") {
    if (typeof b.barqueiro === "string" && CODIGO_PARCEIRO.test(b.barqueiro)) d.barqueiro = b.barqueiro;
    else e.barqueiro = "Barqueiro inválido.";
  }

  if (b.instagramCliente == null || b.instagramCliente === "") d.igCliente = null;
  else {
    const ig = typeof b.instagramCliente === "string" ? b.instagramCliente.trim().replace(/^@+/, "") : "";
    if (/^[A-Za-z0-9._]{1,30}$/.test(ig)) d.igCliente = ig;
    else if (ig === "" && typeof b.instagramCliente === "string") d.igCliente = null;
    else e.instagramCliente = "Instagram inválido.";
  }

  if (b.seguiuInstagram == null) d.seguiu = 0;
  else if (typeof b.seguiuInstagram === "boolean") d.seguiu = b.seguiuInstagram ? 1 : 0;
  else e.seguiuInstagram = "Valor inválido.";

  d.origem = normalizarOrigem(b.origem);
  d.origemDetalhe = normalizarDetalhe(b.origemDetalhe);
  d.comoConheceu = typeof b.comoConheceu === "string" && COMO_CONHECEU.includes(b.comoConheceu) ? b.comoConheceu : null;
  d.sessao = normalizarSessao(b.sessao);

  return { erros: e, dados: d };
}

// Código do pedido: aleatório (base32, 8 caracteres), não sequencial — ninguém adivinha o do vizinho.
const ALFABETO_CODIGO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function gerarCodigo() {
  let s = "";
  for (const x of crypto.getRandomValues(new Uint8Array(8))) s += ALFABETO_CODIGO[x & 31];
  return "TA-" + s.slice(0, 4) + "-" + s.slice(4);
}

/* ------------------------------ disponibilidade ------------------------------ */

async function disponibilidade(env, url, ctx) {
  const data = url.searchParams.get("data");
  // Mensagem específica (22/12/2026, item 22): passada × fora da janela × formato — conferirData
  // já distinguia, o handler descartava e devolvia "Data inválida." genérico para tudo.
  if (!data) return erro("Informe a data no formato AAAA-MM-DD.", 400);
  const erroData = conferirData(data, agoraEmTrindade().data);
  if (erroData) return erro(erroData === "Data inválida." ? "Data inválida. Use o formato AAAA-MM-DD com uma data real." : erroData, 400);

  // Performance (19/12/2026): grade de vagas tolera 30 s de cache por data — sem isso
  // cada visitante que abre a reserva batia 3 vezes no D1. A reserva em si continua
  // conferindo vaga no banco na hora de gravar; o cache é só da grade exibida.
  const chaveCache = new Request("https://cache.trindade.interno/api/disponibilidade?data=" + encodeURIComponent(data));
  const cacheDisp = typeof caches !== "undefined" ? caches.default : null;
  if (cacheDisp) { const c = await cacheDisp.match(chaveCache); if (c) return c; }

  await garantirEsquemaReservas(env);

  // 02/12/2026: as três leituras não dependem uma da outra — saem juntas (antes eram três idas ao D1 em fila).
  // Continuam no primário (env.DB): vaga é dado que precisa estar fresco.
  const [cfg, usados, bloqueios] = await Promise.all([
    lerConfig(env),
    env.DB
      .prepare(
        "SELECT hora, COALESCE(SUM(pax),0) AS usado FROM reservas " +
        "WHERE data = ?1 AND " + contaNaVaga(2) + " GROUP BY hora"
      )
      .bind(data, new Date().toISOString())
      .all(),
    env.DB
      .prepare("SELECT hora FROM bloqueios WHERE data = ?")
      .bind(data)
      .all()
  ]);

  const usadoPor = {};
  for (const r of usados.results) usadoPor[String(r.hora)] = Number(r.usado);

  const diaTodoBloqueado = bloqueios.results.some(r => r.hora === null);
  const horasBloqueadas = new Set(
    bloqueios.results.filter(r => r.hora !== null).map(r => String(r.hora))
  );

  const grade = {};
  const todasHoras = new Set();
  for (const planoId of Object.keys(PLANOS)) {
    if (PLANOS[planoId].somentePainel) continue; // pescaria não entra na grade pública
    for (const h of horariosDoPlano(planoId, cfg)) todasHoras.add(h);
  }

  for (const h of [...todasHoras].sort((a, b) => a - b)) {
    const usado = usadoPor[String(h)] || 0;
    const bloqueado = diaTodoBloqueado || horasBloqueadas.has(String(h));
    grade[String(h)] = {
      restam: bloqueado ? 0 : Math.max(0, cfg.capacidade - usado),
      bloqueado
    };
  }

  // Quais horários cada passeio aceita, já com a regra de duração aplicada.
  // O site desenha a grade a partir daqui quando a API responde.
  const horariosPorPlano = {};
  for (const planoId of Object.keys(PLANOS))
    if (!PLANOS[planoId].somentePainel) horariosPorPlano[planoId] = horariosDoPlano(planoId, cfg);

  // Com o pagamento online ligado, o site fica sabendo quais passeios pagam pelo site e o "hoje" de Trindade
  // (para mostrar 30%/100% ou só 100%). Desligado, a resposta é a mesma de antes.
  const extra = pagamentoNovoAtivo(env) ? {
    pagamentoOnline: {
      planos: Object.keys(PLANOS).filter(planoPagaOnline), somenteIntegral: true, percentual: 100, hoje: agoraEmTrindade().data
    }
  } : {};
  const respDisp = ok({ ok: true, data, capacidade: cfg.capacidade, grade, horariosPorPlano, ...extra });
  respDisp.headers.set("cache-control", "public, max-age=30, stale-while-revalidate=120");
  if (cacheDisp) {
    const gravar = cacheDisp.put(chaveCache, respDisp.clone());
    if (ctx && ctx.waitUntil) ctx.waitUntil(gravar); else await gravar;
  }
  return respDisp;
}

/* ------------------------------ criar reserva ------------------------------

   O que a reserva do site é, de ponta a ponta: o cliente envia o pedido, o
   servidor grava como "pendente" e segura a vaga; a operação confirma pelo
   WhatsApp (depois do sinal de 30% via Pix) e marca "confirmada" no painel.
   Exceção: trilha guiada com o pagamento online ligado (ver "pagamento online",
   mais abaixo) — aí quem confirma é o pagamento no Asaas, não a operação.
   Pendente que ninguém confirma no prazo deixa de segurar a vaga — senão um
   robô, ou um cliente que sumiu, trava horários para sempre.

   Prazo da pendente (decisão do Lucas): 6 h depois de criada, ou 12 h antes do
   passeio — o que vier primeiro. Reserva feita com menos de 12 h de
   antecedência já não tem esse "12 h antes" pela frente: ela segura a vaga por
   6 h ou até a hora do passeio, se for antes.

   Nada é apagado nem muda de status por causa do prazo: a pendente vencida só
   deixa de contar na vaga (e o painel a mostra como "expirada"). Linhas
   antigas, de antes desta regra, não têm prazo (expira_em vazio) e continuam
   contando sempre — não dá para uma reserva real de ontem liberar a vaga
   quando este código entrar no ar. Confirmada, faltou e cancelada não têm prazo. */

const PENDENTE_VALIDADE_H = 6;
const PENDENTE_ANTES_DO_PASSEIO_H = 12;
const DUPLICADA_JANELA_MIN = 30;

// Condição "conta na vaga"; n = número do parâmetro que traz o instante de agora (ISO).
const contaNaVaga = n => "status != 'cancelada' AND (status != 'pendente' OR expira_em IS NULL OR expira_em > ?" + n + ")";
const SQL_USADO_NO_HORARIO = "SELECT COALESCE(SUM(pax),0) AS usado FROM reservas WHERE data = ?1 AND hora = ?2 AND " + contaNaVaga(3);
const SQL_RESERVA_POR_CHAVE = "SELECT * FROM reservas WHERE chave_idempotencia = ?1";

function expiraEm(data, hora, criadoMs) {
  const h = 3600e3;
  const inicioMs = Date.parse(data + "T00:00:00Z") + Math.round(hora * h) + 3 * h; // Trindade = UTC−3, sem horário de verão
  let limite = criadoMs + PENDENTE_VALIDADE_H * h;
  const antes = inicioMs - PENDENTE_ANTES_DO_PASSEIO_H * h;
  limite = antes > criadoMs ? Math.min(limite, antes) : Math.min(limite, inicioMs);
  return new Date(limite).toISOString();
}

/* Duas colunas novas na tabela de reservas: expira_em (prazo da pendente) e
   chave_idempotencia (anti-duplicata, com índice único). O mesmo SQL está em
   migracoes/0002_pendente_e_idempotencia.sql. O worker aplica sozinho, uma vez,
   e sem estragar nada se já estiverem lá — assim publicar o site antes de rodar
   a migração não derruba a reserva. */
let esquemaReservasPronto = false;
async function garantirEsquemaReservas(env) {
  if (!esquemaAutomatico(env)) return; // 21/12/2026: esquema já existe; DDL só com CRIAR_ESQUEMA=1
  if (esquemaReservasPronto) return;
  const { results } = await env.DB.prepare("PRAGMA table_info(reservas)").all();
  const tem = new Set(results.map(c => c.name));
  const novas = [
    ["expira_em", "ALTER TABLE reservas ADD COLUMN expira_em TEXT"],
    ["chave_idempotencia", "ALTER TABLE reservas ADD COLUMN chave_idempotencia TEXT"],
    ["adultos", "ALTER TABLE reservas ADD COLUMN adultos INTEGER"],
    ["criancas", "ALTER TABLE reservas ADD COLUMN criancas INTEGER"],
    ["idades_criancas", "ALTER TABLE reservas ADD COLUMN idades_criancas TEXT"],
    ["consentiu_whatsapp", "ALTER TABLE reservas ADD COLUMN consentiu_whatsapp INTEGER NOT NULL DEFAULT 0"],
    ["banana_boat", "ALTER TABLE reservas ADD COLUMN banana_boat INTEGER NOT NULL DEFAULT 0"],
    ["indicado_por", "ALTER TABLE reservas ADD COLUMN indicado_por TEXT"],
    ["comissao_valor", "ALTER TABLE reservas ADD COLUMN comissao_valor INTEGER NOT NULL DEFAULT 0"],
    ["barqueiro", "ALTER TABLE reservas ADD COLUMN barqueiro TEXT"] // 29/11/2026: código do barqueiro escolhido (Trindade Boat)
  ];
  for (const [nome, ddl] of novas) {
    if (tem.has(nome)) continue;
    try { await env.DB.prepare(ddl).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  await env.DB.prepare(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_reservas_chave_idem ON reservas (chave_idempotencia) WHERE chave_idempotencia IS NOT NULL"
  ).run();
  esquemaReservasPronto = true;
}

const CHAVE_IDEMPOTENCIA = /^[A-Za-z0-9_-]{16,64}$/;

/* Vaga, duplicata e gravação numa operação só: o INSERT … SELECT só insere se,
   no mesmo instante, o horário não está bloqueado, a soma de pessoas + este
   pedido cabe na capacidade e não existe pedido igual (mesmo telefone, data,
   horário e passeio) criado nos últimos 30 min. Dois pedidos simultâneos para o
   último lugar não passam os dois — o segundo não insere nada (0 linhas).
   Barqueiro (22/12/2026, item 14): a vaga do barco entra na MESMA condição atômica
   (?28 = código do barqueiro ou NULL, ?29 = limite dele por saída) e o código já
   grava na linha. Antes o check era fora (listarBarqueiros) e o UPDATE depois:
   5 pedidos simultâneos num barco de capacidade 2 gravavam 5. A regra comercial
   não muda: continua valendo o limite definido no painel, só não vende acima. */
const SQL_INSERIR_RESERVA =
  "INSERT INTO reservas " +
  "(id, codigo, criado_em, plano, data, hora, pax, nome, telefone, email, obs, " +
  "total, voucher, origem, origem_detalhe, como_conheceu, instagram_cliente, " +
  "seguiu_instagram, status, canal, atualizado_em, expira_em, chave_idempotencia, " +
  "adultos, criancas, idades_criancas, consentiu_whatsapp, banana_boat, barqueiro) " +
  "SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,'pendente','site',?3,?20,?21,?23,?24,?25,?26,?27,?28 " +
  "WHERE NOT EXISTS (SELECT 1 FROM bloqueios WHERE data = ?5 AND (hora = ?6 OR hora IS NULL)) " +
  "AND (SELECT COALESCE(SUM(pax),0) FROM reservas WHERE data = ?5 AND hora = ?6 AND " + contaNaVaga(3) + ") + ?7 <= ?19 " +
  "AND (?28 IS NULL OR (SELECT COALESCE(SUM(pax),0) FROM reservas WHERE barqueiro = ?28 AND data = ?5 AND hora = ?6 AND " + contaNaVaga(3) + ") + ?7 <= ?29) " +
  "AND NOT EXISTS (SELECT 1 FROM reservas WHERE telefone = ?9 AND data = ?5 AND hora = ?6 AND plano = ?4 " +
  "AND status != 'cancelada' AND criado_em > ?22)";

const TERMO_VERSAO_ATUAL = "v0-provisorio";
let cacheTermo = { chave: "", hash: "" };

/* Texto visível de /termos-do-passeio, já com a variante de pagamento (online ou WhatsApp).
   Não inventa frase: só tira as tags do artigo que já está no HTML. */
function textoTermosDe(html, online) {
  const m = String(html || "").match(/<section[^>]*\bid="termos"[\s\S]*?<article class="texto-legal">([\s\S]*?)<\/article>/);
  if (!m) return "";
  let bloco = m[1];
  if (online) {
    bloco = bloco.replace(/<([a-z0-9]+)\b[^>]*\bdata-pagamento="whatsapp"[^>]*>[\s\S]*?<\/\1>/gi, "");
    bloco = bloco.replace(/<template\b[^>]*data-pagamento="online"[^>]*>([\s\S]*?)<\/template>/gi, "$1");
  } else {
    bloco = bloco.replace(/<template\b[^>]*data-pagamento="online"[^>]*>[\s\S]*?<\/template>/gi, "");
  }
  return bloco
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function hashTexto(texto) {
  const dig = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(texto)));
  return [...new Uint8Array(dig)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function validarAceiteTermos(b) {
  if (!b || b.aceiteTermos !== true) return "É preciso aceitar os Termos do Passeio.";
  if (b.termoVersao !== TERMO_VERSAO_ATUAL) return "Os termos mudaram. Abra os Termos do Passeio e aceite de novo.";
  return "";
}

async function termoAtual(env) {
  const online = pagamentoNovoAtivo(env);
  const chave = online ? "on" : "off";
  if (cacheTermo.chave === chave && cacheTermo.hash) return cacheTermo;
  const r = await env.ASSETS.fetch(new Request("https://trindadeadventury.com.br/"));
  const html = await r.text();
  const texto = textoTermosDe(html, online);
  if (texto.length < 200) throw new Error("texto dos termos indisponível");
  const hash = await hashTexto(texto);
  cacheTermo = { chave, hash, versao: TERMO_VERSAO_ATUAL };
  return cacheTermo;
}

let esquemaAceitePronto = false;
async function garantirEsquemaAceite(env) {
  if (!esquemaAutomatico(env)) return; // 21/12/2026: esquema já existe; DDL só com CRIAR_ESQUEMA=1
  if (esquemaAceitePronto) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS aceite_termos (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, reserva_id TEXT NOT NULL, termo_versao TEXT NOT NULL, " +
    "termo_hash TEXT NOT NULL, aceito_em TEXT NOT NULL, ip TEXT NOT NULL, user_agent TEXT NOT NULL, " +
    "UNIQUE (reserva_id, termo_versao))"
  ).run();
  await env.DB.prepare(
    "CREATE TRIGGER IF NOT EXISTS aceite_termos_bloqueia_update BEFORE UPDATE ON aceite_termos " +
    "BEGIN SELECT RAISE(ABORT, 'aceite_termos é somente inclusão'); END"
  ).run();
  await env.DB.prepare(
    "CREATE TRIGGER IF NOT EXISTS aceite_termos_bloqueia_delete BEFORE DELETE ON aceite_termos " +
    "BEGIN SELECT RAISE(ABORT, 'aceite_termos é somente inclusão'); END"
  ).run();
  esquemaAceitePronto = true;
}

const SQL_INSERIR_ACEITE =
  "INSERT INTO aceite_termos (reserva_id, termo_versao, termo_hash, aceito_em, ip, user_agent) " +
  "SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM reservas WHERE id = ?1)";

async function aceiteDaVersaoAtual(env, reservaId) {
  await garantirEsquemaAceite(env);
  const row = await env.DB.prepare(
    "SELECT termo_hash FROM aceite_termos WHERE reserva_id = ?1 AND termo_versao = ?2"
  ).bind(reservaId, TERMO_VERSAO_ATUAL).first();
  if (!row) return false;
  const termo = await termoAtual(env);
  return row.termo_hash === termo.hash;
}

async function adminListarAceites(env, url) {
  await garantirEsquemaReservas(env);
  await garantirEsquemaAceite(env);
  const limite = Math.min(200, Math.max(1, Number(url.searchParams.get("limite")) || 50));
  const { results } = await env.DB.prepare(
    "SELECT a.termo_versao, a.termo_hash, a.aceito_em, r.codigo, r.data, r.plano, r.consentiu_whatsapp " +
    "FROM aceite_termos a LEFT JOIN reservas r ON r.id = a.reserva_id ORDER BY a.aceito_em DESC LIMIT ?1"
  ).bind(limite).all();
  return ok({ ok: true, retencaoAnos: 5, aceites: results });
}

async function criarReserva(b, env, request, ctx) {
  await garantirEsquemaReservas(env);
  await garantirEsquemaAceite(env);
  const cfg = await lerConfig(env);
  const agora = agoraEmTrindade();
  const { erros, dados: d } = validarReserva(b, cfg, agora);

  // Chave de idempotência: cabeçalho Idempotency-Key (ou campo idempotencyKey no JSON).
  const bruta = request.headers.get("idempotency-key") ?? b.idempotencyKey;
  let chave = null;
  if (bruta != null && bruta !== "") {
    if (typeof bruta === "string" && CHAVE_IDEMPOTENCIA.test(bruta)) chave = bruta;
    else erros.idempotencyKey = "Chave inválida.";
  }
  if (Object.keys(erros).length) return ok({ ok: false, erros }, 422);

  const erroAceite = validarAceiteTermos(b);
  if (erroAceite) return ok({ ok: false, erros: { aceiteTermos: erroAceite } }, 422);
  let termo;
  try { termo = await termoAtual(env); }
  catch (e) {
    console.error("[termos]", mascarar(e && e.message ? e.message : String(e)));
    return erro("Não foi possível registrar o aceite dos termos. Tente de novo.", 503);
  }
  const consentiuWhatsapp = b.consentiuWhatsapp === true ? 1 : 0;

  // Forma de pagamento (correção dinheiro 22/12/2026): passeio com preço/horário fixos SÓ
  // fecha pagando no site. Forma fora da lista, ou pix/cartao do fluxo Asaas pausado, é
  // REJEITADA (422) — nunca cai no fluxo antigo de WhatsApp segurando vaga por 6 h sem pagar.
  // Front antigo em cache recebe erro claro pedindo recarregar, em vez de fechar por fora.
  const formaBruta = b.formaPagamento == null ? "" : String(b.formaPagamento);
  const asaasNovoAtivo = !pagamentoPausado(env) && pagamentoOnlineAtivo(env);
  if (planoPagaOnline(d.plano)) {
    const formaAceita = formaBruta === "" || formaBruta === "infinitepay" ||
      (asaasNovoAtivo && ["pix", "cartao"].includes(formaBruta));
    if (!formaAceita)
      return ok({ ok: false, erros: { formaPagamento: "O pagamento é feito aqui no site, por Pix ou cartão na página segura. Recarregue a página e tente de novo." } }, 422);
    if (!infinitepayAtivo(env) && !asaasNovoAtivo)
      return ok({ ok: false, motivo: "pagamento_indisponivel",
        erro: "O pagamento pelo site está indisponível agora. Tente de novo em alguns minutos." }, 503);
    if ((formaBruta === "pix" || formaBruta === "cartao") && !asaasNovoAtivo)
      return ok({ ok: false, erros: { formaPagamento: "O pagamento é feito aqui no site, por Pix ou cartão na página segura. Recarregue a página e tente de novo." } }, 422);
  }
  let pg = null;
  if (planoPagaOnline(d.plano) &&
      (((formaBruta === "" || formaBruta === "infinitepay") && infinitepayAtivo(env)) ||
       (asaasNovoAtivo && (["pix","cartao"].includes(formaBruta) || formaBruta === "")))) {
    // Total só de quem paga (crianças até 12 anos ficam de fora). O saldo desse total é no dia do passeio.
    pg = calcularCobranca({ totalReais: totalDoPedido(PLANOS[d.plano], d.adultos, d.banana), data: d.data, hoje: agora.data, escolha: b.pagamento });
    if (pg.erro) {
      if (pg.motivo) return ok({ ok: false, motivo: pg.motivo, erro: pg.erro }, 409);
      return ok({ ok: false, erros: { pagamento: pg.erro } }, 422);
    }
    // O link do Pix precisa caber antes da saída. Não há mais prazo online para o saldo.
    pg.provedor = (["pix","cartao"].includes(formaBruta) || (formaBruta === "" && !infinitepayAtivo(env))) ? "asaas" : "infinitepay";
    pg.minutos = pg.provedor === "infinitepay"
      ? (() => { const m = Math.min(PAGAMENTO.prazoPagarMin, Math.floor((saidaMs(d.data, d.hora, cfg) - Date.now()) / 60000)); return m >= 5 ? m : null; })()
      : minutosDoLink(Date.now(), saidaMs(d.data, d.hora, cfg), PAGAMENTO.prazoPagarMin);
    // 24/11: forma escolhida no site. "pix" = QR code na própria página (cobrança direta, exige CPF);
    // "cartao" = página segura do Asaas só com cartão; sem forma (site antigo) = checkout com as duas.
    pg.forma = ["pix", "cartao", "infinitepay"].includes(formaBruta) ? formaBruta : (pg.provedor === "infinitepay" ? "infinitepay" : null);
    if (pg.forma === "pix") {
      pg.cpf = normalizarCpf(b.cpf);
      if (!pg.cpf) return ok({ ok: false, erros: { cpf: "CPF inválido." } }, 422);
    }
    if (pg.minutos === null)
      return ok({ ok: false, motivo: "sem_tempo_pagamento", erro: "Não dá mais tempo de pagar online para este horário. Fale com a equipe pelo WhatsApp." }, 409);
    await garantirEsquemaPagamento(env);
  }

  if (planoPagaOnline(d.plano) && !pg)
    return ok({ ok: false, motivo: "pagamento_indisponivel",
      erro: "O pagamento pelo site está indisponível agora. Tente de novo em alguns minutos." }, 503);

  // Barqueiro escolhido: precisa estar ativo, com limite definido e com lugar para o grupo nesta saída.
  let barqueiro = null;
  if (d.barqueiro) {
    const lista = await listarBarqueiros(env, d.data, d.hora, new Date().toISOString());
    barqueiro = lista.find(x => x.codigo === d.barqueiro) || null;
    if (!barqueiro) return ok({ ok: false, erros: { barqueiro: "Esse barqueiro não está disponível. Escolha outro ou \"Sem preferência\"." } }, 422);
    if (barqueiro.vagas < d.pax) return ok({ ok: false, motivo: "barqueiro_lotado", erro: "O barco de " + barqueiro.nome + " não tem lugar para " + d.pax + " pessoas neste horário. Escolha outro barqueiro ou \"Sem preferência\"." }, 409);
    barqueiro.capacidade = barqueiro.vagas + barqueiro.usado; // limite por saída, para a condição atômica do INSERT
    d.obs = ("Barqueiro: " + barqueiro.nome + (d.obs ? " · " + d.obs : "")).slice(0, 560);
  }

  const plano = PLANOS[d.plano];
  const criadoMs = Date.now();
  const criadoEm = new Date(criadoMs).toISOString();

  // Mesmo envio repetido (clique duplo, rede ruim): devolve o pedido que já existe, sem gravar outro.
  if (chave) {
    const antiga = await env.DB.prepare(SQL_RESERVA_POR_CHAVE).bind(chave).first();
    if (antiga) return await repetirReserva(env, antiga, d, cfg, criadoEm, b.indicacao);
  }

  // Guarda simples contra spam: no máximo 5 pedidos por telefone em 24 h.
  const recentes = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM reservas WHERE telefone = ? AND criado_em > ?")
    .bind(d.telefone, new Date(criadoMs - 86400000).toISOString())
    .first();
  if (recentes && Number(recentes.n) >= 5)
    return erro("Muitos pedidos deste telefone hoje. Aguarde um pouco e tente de novo.", 429);

  const id = crypto.randomUUID();
  const total = totalDoPedido(plano, d.adultos, d.banana);
  const voucher = plano.voucher * d.adultos;
  const limiteDuplicata = new Date(criadoMs - DUPLICADA_JANELA_MIN * 60000).toISOString();
  // Com pagamento online, a vaga fica segura só enquanto o link do Asaas vale (+ folga), não as 6 h do pedido.
  const prazo = pg
    ? new Date(criadoMs + (pg.minutos + PAGAMENTO.folgaVagaMin) * 60000).toISOString()
    : expiraEm(d.data, d.hora, criadoMs);

  const ipAceite = String(request.headers.get("cf-connecting-ip") || "sem-ip").slice(0, 80);
  const uaAceite = String(request.headers.get("user-agent") || "").slice(0, 1024);
  const aceitoEm = new Date().toISOString();
  let codigo = null;
  for (let tentativa = 0; tentativa < 3 && !codigo; tentativa++) {
    const candidato = gerarCodigo();
    try {
      // Um batch do D1 é uma transação: se o aceite falha, a reserva não fica gravada.
      // O aceite só insere se a reserva com este id existir (o INSERT acima não inseriu = 0 linhas).
      const resultados = await env.DB.batch([
        env.DB.prepare(SQL_INSERIR_RESERVA).bind(
          id, candidato, criadoEm, d.plano, d.data, d.hora, d.pax, d.nome, d.telefone, d.email, d.obs,
          total, voucher, d.origem, d.origemDetalhe, d.comoConheceu, d.igCliente, d.seguiu, cfg.capacidade,
          prazo, chave, limiteDuplicata, d.adultos, d.criancas, d.idades.length ? JSON.stringify(d.idades) : null,
          consentiuWhatsapp, d.banana, barqueiro ? barqueiro.codigo : null, barqueiro ? barqueiro.capacidade : null
        ),
        env.DB.prepare(SQL_INSERIR_ACEITE).bind(id, termo.versao, termo.hash, aceitoEm, ipAceite, uaAceite)
      ]);
      if (resultados[0].meta.changes !== 1) {
        if (chave) {
          const antiga = await env.DB.prepare(SQL_RESERVA_POR_CHAVE).bind(chave).first();
          if (antiga) return await repetirReserva(env, antiga, d, cfg, criadoEm, b.indicacao);
        }
        return await explicarRecusa(env, d, cfg, criadoEm, limiteDuplicata, barqueiro, b.indicacao);
      }
      if (resultados[1].meta.changes !== 1) throw new Error("aceite não gravado junto com a reserva");
      codigo = candidato;
    } catch (err) {
      const msg = String(err && err.message);
      if (chave && /chave_idempotencia/i.test(msg)) {
        const antiga = await env.DB.prepare(SQL_RESERVA_POR_CHAVE).bind(chave).first();
        if (antiga) return await repetirReserva(env, antiga, d, cfg, criadoEm, b.indicacao);
      }
      // Código repetido (chance mínima): sorteia outro. Qualquer outro erro sobe.
      if (!/UNIQUE/i.test(msg) || tentativa === 2) throw err;
    }
  }

  await registrarIndicacao(env, id, b.indicacao, d.adultos); // comissão R$10 por pessoa PAGANTE (criança não conta)
  // (barqueiro já gravou na própria linha do INSERT atômico — sem UPDATE separado)

  // Evento de funil fora do caminho da resposta (22/12/2026, item 20): métrica não segura
  // a reserva nem enfileira escrita síncrona atrás dela. Indicação/comissão seguem síncronas.
  const gravarEvento = env.DB
    .prepare("INSERT INTO eventos (ts, tipo, origem, origem_detalhe, sessao, reserva_codigo) VALUES (?,?,?,?,?,?)")
    .bind(criadoEm, "reserva_criada", d.origem, d.origemDetalhe, d.sessao, codigo)
    .run()
    .catch(e => console.error("[evento]", mascarar(e && e.message ? e.message : String(e))));
  if (ctx && ctx.waitUntil) ctx.waitUntil(gravarEvento); else await gravarEvento;

  const uso = await env.DB.prepare(SQL_USADO_NO_HORARIO).bind(d.data, d.hora, criadoEm).first();

  // Pagamento online: a resposta traz o link do Asaas, e NÃO o código (ele só sai depois de pago).
  if (pg) {
    return iniciarPagamento(env, request, {
      id, codigo, plano: d.plano, data: d.data, hora: d.hora, pax: d.pax, adultos: d.adultos, criancas: d.criancas,
      idades: d.idades, banana: d.banana, nome: d.nome, telefone: d.telefone, email: d.email, obs: d.obs,
      total, voucher, origem: d.origem, origemDetalhe: d.origemDetalhe, comoConheceu: d.comoConheceu,
      igCliente: d.igCliente, seguiu: d.seguiu
    }, pg, Math.max(0, cfg.capacidade - Number(uso.usado || 0)), cfg);
  }

  return respostaDaReserva({
    codigo, plano, data: d.data, hora: d.hora, pax: d.pax, adultos: d.adultos, criancas: d.criancas, idades: d.idades,
    banana: d.banana, nome: d.nome, telefone: d.telefone, email: d.email, obs: d.obs,
    total, voucher, origem: d.origem, origemDetalhe: d.origemDetalhe, comoConheceu: d.comoConheceu,
    igCliente: d.igCliente, seguiu: d.seguiu
  }, cfg, Math.max(0, cfg.capacidade - Number(uso.usado || 0)));
}

function respostaDaReserva(m, cfg, restam, extra) {
  // O número do WhatsApp é o do servidor (config), nunca algo vindo do pedido.
  const numeroWA = /^\d{12,13}$/.test(cfg.whatsapp) ? cfg.whatsapp : WHATSAPP_PADRAO;
  const mensagem = montarMensagem({ ...m, cfg });
  return ok({
    ok: true,
    codigo: m.codigo,
    restam,
    whatsapp: "https://wa.me/" + numeroWA + "?text=" + encodeURIComponent(mensagem),
    mensagem,
    ...extra
  });
}

// A mesma chave com outro pedido não é um reenvio: é conflito (409). Com o mesmo pedido, devolve a mesma resposta.
async function repetirReserva(env, r, d, cfg, agoraISO, indicacao) {
  const adultosGravados = r.adultos == null ? Number(r.pax) : Number(r.adultos);
  const criancasGravadas = r.criancas == null ? 0 : Number(r.criancas);
  const igual = r.plano === d.plano && r.data === d.data && Number(r.hora) === d.hora && Number(r.pax) === d.pax
    && adultosGravados === d.adultos && criancasGravadas === d.criancas && r.telefone === d.telefone
    && Number(r.banana_boat || 0) === d.banana;
  if (!igual) return ok({ ok: false, motivo: "chave_em_uso", erro: "Esta chave já foi usada em outro pedido." }, 409);
  // 23/12/2026 (ag09): reenvio com QR lido depois registra a indicação que faltava.
  if (indicacao && !r.indicado_por) await registrarIndicacao(env, r.id, indicacao, d.adultos);
  if (!(await aceiteDaVersaoAtual(env, r.id))) {
    return ok({
      ok: false, motivo: "aceite_ausente",
      erro: "Esta reserva não tem o aceite da versão atual dos termos."
    }, 409);
  }
  const uso = await env.DB.prepare(SQL_USADO_NO_HORARIO).bind(r.data, Number(r.hora), agoraISO).first();
  if (r.pagamento_modalidade) return repetirPagamento(env, r, Math.max(0, cfg.capacidade - Number(uso.usado || 0)));
  return respostaDaReserva({
    codigo: r.codigo, plano: PLANOS[r.plano], data: r.data, hora: Number(r.hora), pax: Number(r.pax),
    adultos: adultosGravados, criancas: criancasGravadas, idades: idadesGravadas(r), banana: Number(r.banana_boat || 0),
    nome: r.nome, telefone: r.telefone,
    email: r.email, obs: r.obs, total: Number(r.total), voucher: Number(r.voucher), origem: r.origem, origemDetalhe: r.origem_detalhe,
    comoConheceu: r.como_conheceu, igCliente: r.instagram_cliente, seguiu: Number(r.seguiu_instagram)
  }, cfg, Math.max(0, cfg.capacidade - Number(uso.usado || 0)), { repetido: true });
}

// O INSERT não inseriu nada: descobre por quê (pedido igual há pouco, horário bloqueado ou lotado).
async function explicarRecusa(env, d, cfg, agoraISO, limiteDuplicata, barqueiro, indicacao) {
  const igual = await env.DB
    .prepare(
      "SELECT id, indicado_por FROM reservas WHERE telefone = ?1 AND data = ?2 AND hora = ?3 AND plano = ?4 " +
      "AND status != 'cancelada' AND criado_em > ?5 LIMIT 1"
    )
    .bind(d.telefone, d.data, d.hora, d.plano, limiteDuplicata)
    .first();
  if (igual) {
    // 23/12/2026 (ag09): reservou sem QR, leu o QR e reenviou igual: a comissão entra na original.
    if (indicacao && !igual.indicado_por) await registrarIndicacao(env, igual.id, indicacao, d.adultos);
    return ok({
      ok: false, motivo: "duplicado",
      erro: "Já recebemos um pedido igual há poucos minutos. Se for outro grupo, aguarde alguns minutos e tente de novo."
    }, 409);
  }
  const bloq = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM bloqueios WHERE data = ? AND (hora = ? OR hora IS NULL)")
    .bind(d.data, d.hora)
    .first();
  if (Number(bloq.n) > 0) return ok({ ok: false, motivo: "bloqueado", restam: 0 }, 409);
  if (barqueiro) {
    const lista = await listarBarqueiros(env, d.data, d.hora, agoraISO);
    const atual = lista.find(x => x.codigo === barqueiro.codigo);
    if (!atual || atual.vagas < d.pax)
      return ok({ ok: false, motivo: "barqueiro_lotado", erro: "O barco de " + barqueiro.nome + " não tem lugar para " + d.pax + " pessoas neste horário. Escolha outro barqueiro ou \"Sem preferência\"." }, 409);
  }
  const uso = await env.DB.prepare(SQL_USADO_NO_HORARIO).bind(d.data, d.hora, agoraISO).first();
  return ok({ ok: false, motivo: "cheio", restam: Math.max(0, cfg.capacidade - Number(uso.usado || 0)) }, 409);
}

/* ------------------------------ pagamento online (Asaas) ------------------------------

   Regra (decisões do Lucas, out/2026, ajustada em 31/10/2026), para TODOS os passeios com preço e
   horário fixos (os de PLANOS: Essencial, Adventure e Boat). Produtos de OFERTAS_SO_WHATSAPP (hoje:
   City tour Paraty) não estão aqui: não têm horário fixo nem vaga — seguem só pelo WhatsApp (ver LEIA-ME).
     - crianças com até 12 anos não pagam; a partir de 13 anos pagam o valor cheio. O total é
       preço × pagantes (no Adventure e no Boat o preço já inclui o voucher de almoço). Pagantes e
       crianças ocupam vaga. O sinal de 30% incide só sobre esse total;
     - passeio em OUTRO dia: o cliente escolhe pagar 30% agora (sinal) ou 100% agora;
     - passeio no MESMO dia (data do passeio = hoje no fuso de Paraty/Trindade, America/Sao_Paulo):
       100% obrigatório;
     - a reserva vira "confirmada" — e o código aparece para o cliente — logo que o Asaas avisa pelo
       webhook que o sinal (ou o integral) entrou;
     - o saldo (70%, o que falta do total) é pago NO DIA DO PASSEIO, presencial. Não há cobrança
       automática nem cancelamento se o saldo online não entrar. O botão do painel ainda pode gerar
       um link do saldo, como opção, sem prazo de 15 min e sem cancelar a reserva. Outro botão marca
       o saldo como recebido no dia (sem chamar o Asaas);
     - cancelamento até 12 h antes da SAÍDA (config cancelamento_h): o que foi pago no site é estornado
       (POST /v3/payments/{id}/refund). Depois disso, a reserva pode ser cancelada e o valor fica com
       a empresa. Idempotente. Vale para o cliente (código + WhatsApp) e para o painel;
     - pagou e ficou sem vaga ("pago_sem_vaga"): o cliente escolhe entre reagendar e devolução; o
       painel tem as duas ações (adminReagendar / adminDevolver). Essa devolução não depende das 12 h.
   Exemplo (Essencial R$ 80, 2 pagantes e 1 criança): total R$ 160, sinal R$ 48, saldo R$ 112 no dia.
   Mesmo dia → 100% agora, sem escolha. Só Pix online; cartão só na maquininha, no local.

   Liga só com PAGAMENTO_ONLINE="1" + ASAAS_API_KEY + ASAAS_WEBHOOK_TOKEN. Desligado, o pedido segue
   pelo WhatsApp (com a mesma conta de crianças e a mesma frase do saldo no dia). ASAAS_API_URL tem o
   obrigatório (02/12/2026: sem ele o pagamento não liga): sandbox = https://api-sandbox.asaas.com, produção = https://api.asaas.com.

   Usa o Checkout do Asaas (POST /v3/checkouts): nome e CPF o cliente informa na própria página do
   Asaas, então o formulário do site continua sem pedir CPF. Quem confirma o pagamento, na API de
   Checkout, é o evento CHECKOUT_PAID (docs: Events for Checkout). O webhook também aceita
   PAYMENT_RECEIVED e PAYMENT_CONFIRMED quando o painel do Asaas está inscrito nos eventos de cobrança:
   o Pix do checkout gera uma cobrança, e esses eventos chegam junto. Eles localizam a mesma linha por
   payment.checkoutSession (id do checkout) ou, na falta dele, por externalReference + valor.
   Header asaas-access-token = ASAAS_WEBHOOK_TOKEN. O redirect de volta (callback) não confirma nada.

   Estorno do pago_sem_vaga: a equipe clica "Devolver". Estorno do cancelamento dentro das 12 h: a rota
   de cancelamento. Os dois usam POST /v3/payments/{id}/refund. Nada é estornado sozinho. */
const PAGAMENTO = {
  somenteIntegral: true,      // 24/11/2026: sempre 100% (o cliente não escolhe mais 30%)
  percentualSinal: 30,        // (sem uso com somenteIntegral) sinal no "outro dia", sobre o total de quem paga
  formas: ["PIX", "CREDIT_CARD"], // 24/11/2026: Pix ou cartão de crédito na página do Asaas (sem boleto: a vaga não pode ficar presa dias)
  prazoPagarMin: 30,          // validade do link do 1º pagamento (a vaga fica segura enquanto isso)
  folgaVagaMin: 5,            // a vaga fica segura mais estes minutos além do link (webhook atrasado)
  minimoAsaasMin: 10,         // menor minutesToExpire que o Asaas aceita
  maximoAsaasMin: 1440        // maior minutesToExpire que o Asaas aceita (24 h); o link opcional do saldo usa este teto
};
const ASAAS_API_PADRAO = "https://api-sandbox.asaas.com";
const REF_PAGAMENTO = /^[a-f0-9]{32}$/;

/* 02/12/2026 (auditoria, P1): o pagamento só liga com o endereço da API do Asaas escrito de propósito
   (ASAAS_BASE_URL ou ASAAS_API_URL). Antes, sem a variável, a cobrança ia para o SANDBOX em silêncio. */
function asaasUrlConfigurada(env) {
  return !!(env && (String(env.ASAAS_BASE_URL || "").trim() || String(env.ASAAS_API_URL || "").trim()));
}
function pagamentoOnlineAtivo(env) {
  return !!(env && env.PAGAMENTO_ONLINE === "1" && env.ASAAS_API_KEY && env.ASAAS_WEBHOOK_TOKEN && asaasUrlConfigurada(env));
}

/* 29/11/2026: PAUSA do pagamento online para reservas NOVAS. O Asaas recusou o checkout ("A criação do checkout
   está desabilitada. Regularize a situação cadastral."). Com true, o site volta ao fluxo do WhatsApp (o mesmo de
   PAGAMENTO_ONLINE desligado), mas webhook, consulta e estorno de cobranças que já existem continuam funcionando.
   Quando o Asaas liberar a conta: voltar para false e publicar. */
const PAGAMENTO_PAUSADO = true;
// A pausa pode ser desligada por env (PAGAMENTO_PAUSADO=0) só de propósito — os testes do
// fluxo Asaas legado usam isso; em produção a constante manda.
function pagamentoPausado(env) {
  if (env && env.PAGAMENTO_PAUSADO === "0") return false;
  if (env && env.PAGAMENTO_PAUSADO === "1") return true;
  return PAGAMENTO_PAUSADO;
}
function pagamentoNovoAtivo(env) {
  return infinitepayAtivo(env) || (!pagamentoPausado(env) && pagamentoOnlineAtivo(env));
}
/* InfinitePay Checkout Integrado (22/12/2026). FAIL-CLOSED (correção dinheiro): sem
   configuração explícita NÃO cria link real — um preview/branch sem as variáveis de
   produção não pode cobrar no handle de produção. Liga só com a chave
   (env.INFINITEPAY_API_KEY, secret no Cloudflare) OU INFINITEPAY_ATIVO=1 escrito de
   propósito; INFINITEPAY_DESLIGADO=1 é o kill switch e vence tudo. A chave também é o
   que permite mandar options (valid_until + single_payment) no link. */
const INFINITEPAY_HANDLE_PADRAO = "trindade-adventure";
function infinitepayHandle(env) { return String((env && env.INFINITEPAY_HANDLE) || INFINITEPAY_HANDLE_PADRAO).trim(); }
function infinitepayBase(env) { return String((env && env.INFINITEPAY_API_URL) || "https://api.checkout.infinitepay.io").replace(/\/+$/, ""); }
function infinitepayBaseOk(env) {
  try {
    const u = new URL(infinitepayBase(env));
    if (u.protocol === "https:") return true;
    // http só para teste local (mock), nunca para um host de verdade.
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname.endsWith(".teste"));
  } catch { return false; }
}
function infinitepayAtivo(env) {
  if (!env || env.INFINITEPAY_DESLIGADO === "1") return false;
  if (!infinitepayBaseOk(env) || !infinitepayHandle(env)) return false;
  return env.INFINITEPAY_ATIVO === "1" || !!String(env.INFINITEPAY_API_KEY || "").trim();
}
async function chamarInfinitePay(env, caminho, corpo) {
  const headers = { "content-type": "application/json", "user-agent": "trindade-adventure-site" };
  if (env && env.INFINITEPAY_API_KEY) headers["X-Api-Key"] = env.INFINITEPAY_API_KEY;
  const r = await fetch(infinitepayBase(env) + caminho, { method: "POST", headers, body: JSON.stringify(corpo), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error("infinitepay " + caminho + " HTTP " + r.status);
  return j || {};
}

// Todo plano de PLANOS (preço fixo e horário fixo) paga online quando o pagamento está ligado.
function planoPagaOnline(planoId) {
  const p = Object.prototype.hasOwnProperty.call(PLANOS, planoId) ? PLANOS[planoId] : null;
  return !!p && !p.somentePainel && Number(p.preco) > 0;
}

/* SALDO_ANTECEDENCIA_H não gera mais link nem cancela reserva (decisão de 31/10/2026: o saldo é no dia
   do passeio). A função continua só para não quebrar quem ainda tem a variável configurada. */
const SALDO_ANTECEDENCIA_H_PADRAO = 12;
function saldoAntecedenciaH(env) {
  const bruto = env && env.SALDO_ANTECEDENCIA_H;
  if (bruto == null || String(bruto).trim() === "") return SALDO_ANTECEDENCIA_H_PADRAO;
  const h = Number(bruto);
  if (h === 0) return null;
  return Number.isFinite(h) && h > 0 && h <= 24 * 90 ? h : SALDO_ANTECEDENCIA_H_PADRAO;
}

/* Quanto cobrar agora. Valores em centavos: o sinal é arredondado para o centavo mais próximo e o
   saldo é sempre o que falta, então sinal + saldo fecham exatamente no total. totalReais já é só
   de quem paga (crianças até 12 anos ficam de fora).
   escolha: "sinal" (30%) ou "integral" (100%). No mesmo dia só vale "integral"; quem manda "sinal"
   para hoje (ex.: a página ficou aberta e virou o dia) recebe recusa, para não ser cobrado de um
   valor diferente do que viu. O saldo não é cobrado sozinho antes da saída. */
function calcularCobranca({ totalReais, data, hoje, escolha }) {
  const totalCentavos = Math.round(Number(totalReais) * 100);
  const mesmoDia = data === hoje;
  // 24/11/2026 (pedido do cliente): todo pagamento pelo site é de 100% do valor. Não há mais sinal de 30%.
  if (PAGAMENTO.somenteIntegral)
    return { mesmoDia, modalidade: "integral", totalCentavos, agoraCentavos: totalCentavos, saldoCentavos: 0 };
  if (mesmoDia && escolha === "sinal")
    return { erro: "Para passeio hoje o pagamento é integral (100%).", motivo: "mesmo_dia_integral", mesmoDia };
  let modalidade;
  if (mesmoDia) modalidade = "integral";
  else if (escolha === "sinal" || escolha === "integral") modalidade = escolha;
  else return { erro: "Escolha como pagar: 30% agora ou 100% agora.", mesmoDia };
  const agoraCentavos = modalidade === "integral"
    ? totalCentavos
    : Math.round(totalCentavos * PAGAMENTO.percentualSinal / 100);
  return { mesmoDia, modalidade, totalCentavos, agoraCentavos, saldoCentavos: totalCentavos - agoraCentavos };
}

// Instante (ms) da saída — concentração + saida_apos —, em Trindade (UTC−3, sem horário de verão, como expiraEm).
function saidaMs(data, hora, cfg) {
  return Date.parse(data + "T00:00:00Z") + (Math.round(hora * 60) + cfg.saidaApos + 180) * 60000;
}
// true quando ainda falta pelo menos cancelamento_h (padrão 12) até a SAÍDA: o estorno do sinal cabe.
function dentroDoPrazoDeEstorno(data, hora, cfg, agoraMs) {
  const horas = Number(cfg && cfg.cancelamentoH) > 0 ? Number(cfg.cancelamentoH) : 12;
  return agoraMs <= saidaMs(data, hora, cfg) - horas * 3600e3;
}
// Validade de um link: até `teto` minutos, sem passar de limiteMs. null = não dá mais tempo.
function minutosDoLink(agoraMs, limiteMs, teto) {
  const m = Math.min(teto, PAGAMENTO.maximoAsaasMin, Math.floor((limiteMs - agoraMs) / 60000));
  return m >= PAGAMENTO.minimoAsaasMin ? m : null;
}

function tokenAleatorio() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

// Comparação de segredo sem atalho (tempo não depende de onde a diferença está).
function mesmoSegredo(recebido, esperado) {
  const a = new TextEncoder().encode(String(recebido || "")), b = new TextEncoder().encode(String(esperado || ""));
  let dif = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) dif |= (a[i] || 0) ^ (b[i] || 0);
  return dif === 0 && b.length > 0;
}

/* Tabela cobrancas (um link do Asaas por linha: sinal, integral ou saldo), tabela asaas_eventos
   (ids de evento já processados — o Asaas pode mandar o mesmo evento mais de uma vez) e duas colunas
   em reservas. Mesmo SQL de migracoes/0003_pagamento_asaas.sql. Só roda com o pagamento ligado. */
let esquemaPagamentoPronto = false;
async function garantirEsquemaPagamento(env) {
  if (!esquemaAutomatico(env)) return; // 21/12/2026: esquema já existe; DDL só com CRIAR_ESQUEMA=1
  if (esquemaPagamentoPronto) return;
  await garantirEsquemaReservas(env);
  const { results } = await env.DB.prepare("PRAGMA table_info(reservas)").all();
  const tem = new Set(results.map(c => c.name));
  const novas = [
    ["pagamento_modalidade", "ALTER TABLE reservas ADD COLUMN pagamento_modalidade TEXT"],
    ["pagamento_status", "ALTER TABLE reservas ADD COLUMN pagamento_status TEXT"]
  ];
  for (const [nome, ddl] of novas) {
    if (tem.has(nome)) continue;
    try { await env.DB.prepare(ddl).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  await env.DB.prepare(SQL_CRIAR_COBRANCAS).run();
  const colsCob = new Set((await env.DB.prepare("PRAGMA table_info(cobrancas)").all()).results.map(c => c.name));
  for (const [nome, ddl] of [["provedor", "ALTER TABLE cobrancas ADD COLUMN provedor TEXT NOT NULL DEFAULT 'asaas'"],
    ["order_nsu", "ALTER TABLE cobrancas ADD COLUMN order_nsu TEXT"],
    ["invoice_slug", "ALTER TABLE cobrancas ADD COLUMN invoice_slug TEXT"],
    ["transaction_nsu", "ALTER TABLE cobrancas ADD COLUMN transaction_nsu TEXT"]]) {
    if (colsCob.has(nome)) continue;
    try { await env.DB.prepare(ddl).run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  if (!colsCob.has("estorno")) {
    try { await env.DB.prepare("ALTER TABLE cobrancas ADD COLUMN estorno TEXT").run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_cobrancas_reserva ON cobrancas (reserva_id)").run();
  await env.DB.prepare(SQL_CRIAR_ASAAS_EVENTOS).run();
  // Correção dinheiro 22/12/2026 (migração 0012 em produção): alertas de dinheiro,
  // reconciliação de webhook e UNIQUE parcial de transaction_nsu (replay barrado).
  await env.DB.prepare(SQL_CRIAR_PAGAMENTO_ALERTAS).run();
  await env.DB.prepare(SQL_CRIAR_PAGAMENTO_RECONCILIACAO).run();
  await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_cobrancas_transaction_nsu_unico ON cobrancas (transaction_nsu) WHERE transaction_nsu IS NOT NULL AND transaction_nsu != ''").run();
  esquemaPagamentoPronto = true;
}
const SQL_CRIAR_COBRANCAS =
  "CREATE TABLE IF NOT EXISTS cobrancas (id TEXT PRIMARY KEY, reserva_id TEXT NOT NULL, tipo TEXT NOT NULL, " +
  "valor_centavos INTEGER NOT NULL, asaas_id TEXT UNIQUE, ref_publica TEXT NOT NULL UNIQUE, link TEXT, " +
  "status TEXT NOT NULL DEFAULT 'aguardando', criado_em TEXT NOT NULL, expira_em TEXT, pago_em TEXT, estorno TEXT)";
const SQL_CRIAR_ASAAS_EVENTOS =
  "CREATE TABLE IF NOT EXISTS asaas_eventos (id TEXT PRIMARY KEY, evento TEXT, recebido_em TEXT NOT NULL)";
const SQL_INSERIR_COBRANCA =
  "INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, asaas_id, ref_publica, link, status, criado_em, expira_em) " +
  "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'aguardando', ?8, ?9)";
const SQL_CRIAR_PAGAMENTO_ALERTAS =
  "CREATE TABLE IF NOT EXISTS pagamento_alertas (id TEXT PRIMARY KEY, reserva_id TEXT, cobranca_id TEXT, " +
  "tipo TEXT NOT NULL, detalhe TEXT, valor_centavos INTEGER, transaction_nsu TEXT, criado_em TEXT NOT NULL, resolvido_em TEXT)";
const SQL_CRIAR_PAGAMENTO_RECONCILIACAO =
  "CREATE TABLE IF NOT EXISTS pagamento_reconciliacao (id TEXT PRIMARY KEY, reserva_id TEXT, cobranca_id TEXT, " +
  "order_nsu TEXT, invoice_slug TEXT, transaction_nsu TEXT, tentativas INTEGER NOT NULL DEFAULT 0, ultimo_erro TEXT, " +
  "proxima_tentativa_em TEXT, criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL, resolvido_em TEXT, " +
  "UNIQUE (cobranca_id, transaction_nsu))";

/* Alerta de dinheiro gravado (painel) — nunca derruba o fluxo: se a tabela ainda não
   existe (migração 0012 pendente), o e-mail à equipe continua sendo o aviso. */
async function registrarAlertaPagamento(env, { reservaId, cobrancaId, tipo, detalhe, valorCentavos, transactionNsu }) {
  try {
    await env.DB.prepare(
      "INSERT INTO pagamento_alertas (id, reserva_id, cobranca_id, tipo, detalhe, valor_centavos, transaction_nsu, criado_em) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8)")
      .bind(crypto.randomUUID(), reservaId || null, cobrancaId || null, tipo,
        detalhe ? String(detalhe).slice(0, 500) : null,
        valorCentavos == null ? null : Math.round(Number(valorCentavos)),
        transactionNsu ? String(transactionNsu).slice(0, 200) : null,
        new Date().toISOString()).run();
    return true;
  } catch (e) {
    console.error("[pagamento-alerta]", tipo, mascarar(String(e && e.message || e)));
    return false;
  }
}
async function resolverAlertasPagamento(env, reservaId, tipos) {
  try {
    const marcas = tipos.map((_, i) => "?" + (i + 3)).join(",");
    await env.DB.prepare(
      "UPDATE pagamento_alertas SET resolvido_em = ?1 WHERE reserva_id = ?2 AND resolvido_em IS NULL AND tipo IN (" + marcas + ")")
      .bind(new Date().toISOString(), reservaId, ...tipos).run();
  } catch (e) { console.error("[pagamento-alerta] resolver", mascarar(String(e && e.message || e))); }
}
/* Reconciliação: webhook/retorno avisou pagamento mas o payment_check falhou (rede/5xx).
   Fica tarefa gravada com retry e backoff; a rota de tarefas tenta de novo. */
async function registrarReconciliacao(env, cob, slug, transactionNsu, erroMsg) {
  const agora = new Date();
  const proxima = new Date(agora.getTime() + 60000).toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO pagamento_reconciliacao (id, reserva_id, cobranca_id, order_nsu, invoice_slug, transaction_nsu, tentativas, ultimo_erro, proxima_tentativa_em, criado_em, atualizado_em) " +
      "VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8,?9,?9) " +
      "ON CONFLICT (cobranca_id, transaction_nsu) DO UPDATE SET tentativas = tentativas + 1, ultimo_erro = ?7, " +
      "proxima_tentativa_em = ?8, atualizado_em = ?9, resolvido_em = NULL")
      .bind(crypto.randomUUID(), cob.reserva_id || null, cob.id, cob.order_nsu || null,
        slug ? String(slug).slice(0, 200) : null, String(transactionNsu).slice(0, 200),
        erroMsg ? String(erroMsg).slice(0, 300) : null, proxima, agora.toISOString()).run();
    return true;
  } catch (e) {
    console.error("[reconciliacao]", mascarar(String(e && e.message || e)));
    return false;
  }
}
const SQL_PAGO_CENTAVOS = "SELECT COALESCE(SUM(valor_centavos),0) AS pago FROM cobrancas WHERE reserva_id = ?1 AND status = 'paga'";

/* Confirma a reserva paga. Se ela ainda segurava a vaga (pendente no prazo), confirma direto. Se o
   prazo venceu antes do pagamento chegar, só confirma se o horário ainda comportar e não estiver
   bloqueado — senão ficaria overbooking. Pagou e não coube: pagamento_status "pago_sem_vaga", para
   a equipe resolver (devolver ou remarcar — decisão de negócio, nada automático). */
// Teto do barqueiro (23/12/2026, ag10): pagamento tardio/reativação/reagendamento também
// conferem a lotação do barco da reserva — antes só o teto global, e barco de 2 confirmava 4.
// Sem barqueiro (NULL) ou sem limite definido (>0), a cláusula não barra (regra atual).
// A capacidade vem como parâmetro (capacidadeDoBarco, com try/catch): o SQL de confirmação
// NÃO pode referenciar parceiros_indicadores — banco sem a tabela derrubaria toda confirmação.
async function capacidadeDoBarco(env, barqueiro) {
  if (!barqueiro) return 0;
  try {
    const p = await env.DB.prepare("SELECT barco_capacidade FROM parceiros_indicadores WHERE codigo = ?1").bind(barqueiro).first();
    const n = p ? Number(p.barco_capacidade) : 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch { return 0; }
}
const cabeNoBarco = (A, CAP, D, H) =>
  "(reservas.barqueiro IS NULL OR " + CAP + " <= 0 OR " +
  "(SELECT COALESCE(SUM(r3.pax),0) FROM reservas r3 WHERE r3.barqueiro = reservas.barqueiro " +
  "AND r3.data = " + (D || "reservas.data") + " AND r3.hora = " + (H || "reservas.hora") + " AND r3.id != reservas.id " +
  "AND r3.status != 'cancelada' AND (r3.status != 'pendente' OR r3.expira_em IS NULL OR r3.expira_em > " + A + ")) + reservas.pax <= " + CAP + ")";
const SQL_CONFIRMAR_PAGA =
  "UPDATE reservas SET status = 'confirmada', pagamento_status = ?2, atualizado_em = ?3 " +
  "WHERE id = ?1 AND (status = 'confirmada' OR (status = 'pendente' AND (expira_em IS NULL OR expira_em > ?3 OR (" +
  "NOT EXISTS (SELECT 1 FROM bloqueios b WHERE b.data = reservas.data AND (b.hora = reservas.hora OR b.hora IS NULL)) " +
  "AND (SELECT COALESCE(SUM(r2.pax),0) FROM reservas r2 WHERE r2.data = reservas.data AND r2.hora = reservas.hora " +
  "AND r2.id != reservas.id AND r2.status != 'cancelada' " +
  "AND (r2.status != 'pendente' OR r2.expira_em IS NULL OR r2.expira_em > ?3)) + reservas.pax <= ?4 " +
  "AND " + cabeNoBarco("?3", "?5") + "))))";

// Cabe no horário (sem bloqueio e com lugar), sem contar a própria reserva. ?D = data, ?H = hora,
// ?A = agora (ISO), ?C = capacidade; "reservas" é a linha que está sendo alterada.
const cabeNoHorario = (D, H, A, C) =>
  "NOT EXISTS (SELECT 1 FROM bloqueios b WHERE b.data = " + D + " AND (b.hora = " + H + " OR b.hora IS NULL)) " +
  "AND (SELECT COALESCE(SUM(r2.pax),0) FROM reservas r2 WHERE r2.data = " + D + " AND r2.hora = " + H + " " +
  "AND r2.id != reservas.id AND r2.status != 'cancelada' " +
  "AND (r2.status != 'pendente' OR r2.expira_em IS NULL OR r2.expira_em > " + A + ")) + reservas.pax <= " + C +
  " AND " + cabeNoBarco(A, "?7", D, H);

// Volta a reserva cancelada por falta de saldo quando o saldo chegou (webhook atrasado) e ainda há vaga.
const SQL_REATIVAR_QUITADA =
  "UPDATE reservas SET status = 'confirmada', pagamento_status = 'quitado', atualizado_em = ?2 " +
  "WHERE id = ?1 AND status = 'cancelada' AND pagamento_status = 'sinal_retido' AND " +
  cabeNoHorario("reservas.data", "reservas.hora", "?2", "?3"); // ?7 = capacidade do barco

// ASAAS_BASE_URL (com ou sem /v3, ex.: https://api.asaas.com/v3) ou ASAAS_API_URL (sem /v3). Sem nenhuma das duas o
// pagamento nem liga (pagamentoOnlineAtivo); o sandbox só entra se for escrito: https://api-sandbox.asaas.com.
function asaasBase(env) {
  return String(env.ASAAS_BASE_URL || env.ASAAS_API_URL || ASAAS_API_PADRAO).replace(/\/+$/, "").replace(/\/v3$/, "");
}

// O item do Checkout do Asaas exige uma imagem (base64): usa o ícone do próprio site.
let imagemItemCache = null;
async function imagemDoItem(env) {
  if (imagemItemCache) return imagemItemCache;
  const r = await env.ASSETS.fetch(new Request("https://trindadeadventury.com.br/apple-touch-icon.png"));
  if (!r.ok) throw new Error("ícone do item indisponível (" + r.status + ")");
  const bytes = new Uint8Array(await r.arrayBuffer());
  let bin = "";
  for (const x of bytes) bin += String.fromCharCode(x);
  imagemItemCache = btoa(bin);
  return imagemItemCache;
}

const TIPO_COBRANCA = { sinal: "sinal " + PAGAMENTO.percentualSinal + "%", integral: "pagamento integral", saldo: "saldo" };

async function criarCheckoutAsaas(env, c) {
  const voltar = c.origemSite + "/reservar?pagamento=" + c.ref;
  const corpo = {
    billingTypes: c.formas || PAGAMENTO.formas,
    chargeTypes: ["DETACHED"],
    minutesToExpire: c.minutos,
    externalReference: c.reservaId,
    callback: { successUrl: voltar, cancelUrl: voltar, expiredUrl: voltar },
    items: [{
      // O Asaas aceita no máximo 30 caracteres no nome do item (erro invalid_object em 24/11/2026).
      name: String(c.nome).slice(0, 30), description: String(c.descricao).slice(0, 150), quantity: 1, value: c.valorCentavos / 100,
      imageBase64: await imagemDoItem(env)
    }]
  };
  const r = await fetch(asaasBase(env) + "/v3/checkouts", {
    method: "POST",
    headers: { "content-type": "application/json", "access_token": env.ASAAS_API_KEY, "user-agent": "trindade-adventure-site" },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(10000)
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || typeof j.id !== "string" || !j.id)
    throw new Error("asaas checkout HTTP " + r.status + " " + JSON.stringify((j && j.errors) || "").slice(0, 300));
  const link = typeof j.link === "string" && /^https:\/\//.test(j.link)
    ? j.link
    : (/sandbox/.test(asaasBase(env)) ? "https://sandbox.asaas.com" : "https://www.asaas.com") +
      "/checkoutSession/show?id=" + encodeURIComponent(j.id);
  return { id: j.id, link };
}

/* CPF (só números, com dígitos verificadores). Vai só para o Asaas (o cadastro do pagador do Pix):
   o site não grava o CPF no banco. */
function normalizarCpf(bruto) {
  if (typeof bruto !== "string" || bruto.length > 20) return null;
  const c = bruto.replace(/\D/g, "");
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return null;
  const dv = n => { let soma = 0; for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i); const r = (soma * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]) ? c : null;
}

// Cobrança Pix direta (sem página do Asaas): cliente (pelo CPF) → cobrança PIX → QR code e copia-e-cola.
async function clienteAsaas(env, c) {
  const busca = await chamarAsaas(env, "GET", "/v3/customers?cpfCnpj=" + c.cpf + "&limit=1");
  const achado = (Array.isArray(busca.data) ? busca.data : []).find(x => x && typeof x.id === "string" && !x.deleted);
  if (achado) return achado.id;
  const corpo = { name: String(c.nome || "Cliente").slice(0, 100), cpfCnpj: c.cpf, notificationDisabled: true };
  if (c.email) corpo.email = c.email;
  const novo = await chamarAsaas(env, "POST", "/v3/customers", corpo);
  if (typeof novo.id !== "string" || !novo.id) throw new Error("asaas cliente sem id");
  return novo.id;
}
async function qrCodePix(env, pagamentoId) {
  const q = await chamarAsaas(env, "GET", "/v3/payments/" + encodeURIComponent(pagamentoId) + "/pixQrCode");
  if (typeof q.encodedImage !== "string" || typeof q.payload !== "string" || !q.payload)
    throw new Error("asaas pix sem QR code");
  return { qr: q.encodedImage, copiaCola: q.payload };
}
async function criarPixAsaas(env, c) {
  const cliente = await clienteAsaas(env, c);
  const pay = await chamarAsaas(env, "POST", "/v3/payments", {
    customer: cliente, billingType: "PIX", value: c.valorCentavos / 100, dueDate: agoraEmTrindade().data,
    description: c.descricaoItem.slice(0, 480), externalReference: c.reservaId
  });
  if (typeof pay.id !== "string" || !pay.id) throw new Error("asaas pagamento sem id");
  const pix = await qrCodePix(env, pay.id);
  const link = typeof pay.invoiceUrl === "string" && /^https:\/\//.test(pay.invoiceUrl) ? pay.invoiceUrl : null;
  return { id: pay.id, link, pix };
}
const ehPagamentoDireto = asaasId => typeof asaasId === "string" && /^pay_/.test(asaasId);

// Cria o link no Asaas e grava a cobrança. Erro do Asaas sobe (quem chama decide o que fazer).
async function novaCobranca(env, request, r, tipo, valorCentavos, minutos) {
  const plano = PLANOS[r.plano];
  const agoraMs = Date.now();
  const ref = tokenAleatorio();
  const descricaoItem = plano.nome + " — " + r.data.split("-").reverse().join("/") + " · concentração " + horaLabel(Number(r.hora)) +
    " · " + r.pax + (Number(r.pax) === 1 ? " pessoa" : " pessoas");
  const ck = r.forma === "pix"
    ? await criarPixAsaas(env, { cpf: r.cpf, nome: r.nome, email: r.email, valorCentavos, reservaId: r.id, descricaoItem })
    : await criarCheckoutAsaas(env, {
    formas: r.forma === "cartao" ? ["CREDIT_CARD"] : null,
    // Sem request (tarefa agendada): volta para o domínio oficial.
    origemSite: request ? new URL(request.url).origin : DOMINIO_OFICIAL, ref, reservaId: r.id, minutos, valorCentavos,
    nome: plano.nome,
    descricao: TIPO_COBRANCA[tipo] + " · " + r.data.split("-").reverse().join("/") + " · concentração " + horaLabel(Number(r.hora)) +
      " · " + r.pax + (Number(r.pax) === 1 ? " pessoa" : " pessoas") +
      (Number(r.criancas) > 0 ? " (" + r.adultos + " pagantes; crianças até 12 anos não pagam)" : "")
  });
  const cob = {
    id: crypto.randomUUID(), tipo, valorCentavos, asaasId: ck.id, ref, link: ck.link, pix: ck.pix || null,
    criadoEm: new Date(agoraMs).toISOString(), expiraEm: new Date(agoraMs + minutos * 60000).toISOString()
  };
  await env.DB.prepare(SQL_INSERIR_COBRANCA)
    .bind(cob.id, r.id, tipo, valorCentavos, cob.asaasId, ref, cob.link, cob.criadoEm, cob.expiraEm)
    .run();
  return cob;
}

/* Depois de gravar a pendente (vaga segura), abre o 1º pagamento. Sem link do Asaas a reserva não
   pode ser paga: ela é cancelada (libera a vaga na hora) e o site cai no fluxo de WhatsApp. */
async function iniciarPagamentoInfinitePay(env, request, r, pg, restam, cfg) {
  await env.DB.prepare("UPDATE reservas SET pagamento_modalidade = ?1, pagamento_status = 'aguardando' WHERE id = ?2")
    .bind(pg.modalidade, r.id).run();
  const plano = PLANOS[r.plano];
  const ref = tokenAleatorio();
  const origemSite = request ? new URL(request.url).origin : DOMINIO_OFICIAL;
  const descricao = plano.nome + " — " + r.data.split("-").reverse().join("/") + " · concentração " + horaLabel(Number(r.hora)) +
    " · " + r.pax + (Number(r.pax) === 1 ? " pessoa" : " pessoas");
  const agoraMs = Date.now();
  const expira = pg.expiraLimite && Date.parse(pg.expiraLimite) < agoraMs + pg.minutos * 60000
    ? pg.expiraLimite : new Date(agoraMs + pg.minutos * 60000).toISOString();
  // Um link vivo por reserva (correção dinheiro): o novo substitui os anteriores no nosso
  // registro (status 'substituida'). Com chave de API, o link também nasce com validade e
  // pagamento único no provedor (options); sem chave o provedor não aceita options, e a
  // validade vale no nosso registro + detecção de duplicidade.
  const corpoLink = {
    handle: infinitepayHandle(env),
    items: [{ description: descricao, price: pg.agoraCentavos, quantity: 1 }],
    order_nsu: r.codigo,
    redirect_url: origemSite + "/reservar?pagamento=" + ref,
    webhook_url: origemSite + "/api/infinitepay/webhook",
    customer: { name: r.nome, ...(r.email ? { email: r.email } : {}), ...(r.telefone ? { phone_number: r.telefone } : {}) }
  };
  if (String(env.INFINITEPAY_API_KEY || "").trim())
    corpoLink.options = { single_payment: true, valid_until: expira };
  let link;
  try {
    let j;
    try { j = await chamarInfinitePay(env, "/links", corpoLink); }
    catch (e) {
      if (!corpoLink.options) throw e;
      // Se o provedor recusar as options, não trava a venda: tenta sem elas (a validade
      // continua valendo no nosso registro) e deixa o fato no log para conferência.
      console.error("[infinitepay] /links com options recusado, tentando sem options:", mascarar(String(e && e.message || e)));
      const semOptions = { ...corpoLink }; delete semOptions.options;
      j = await chamarInfinitePay(env, "/links", semOptions);
    }
    if (!j || typeof j.url !== "string" || !/^https:\/\//.test(j.url)) throw new Error("infinitepay sem url");
    link = j.url;
  } catch (e) {
    // Falha no link: reserva e indicação ficam; a ref permite tentar de novo no site.
    console.error("[infinitepay]", mascarar(e && e.message ? e.message : String(e)));
    await env.DB.batch([
      env.DB.prepare("UPDATE cobrancas SET status = 'substituida' WHERE reserva_id = ?1 AND provedor = 'infinitepay' AND status = 'aguardando'").bind(r.id),
      env.DB.prepare(
        "INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, asaas_id, ref_publica, link, status, criado_em, expira_em, provedor, order_nsu) " +
        "VALUES (?1,?2,?3,?4,NULL,?5,NULL,'aguardando',?6,?7,'infinitepay',?8)")
        .bind(crypto.randomUUID(), r.id, pg.modalidade, pg.agoraCentavos, ref, new Date(agoraMs).toISOString(), expira, r.codigo)
    ]);
    return ok({ ok: false, motivo: "pagamento_indisponivel",
      erro: "Não foi possível abrir o pagamento agora. Sua reserva ficou guardada por alguns minutos — tente pagar de novo.",
      pagamento: { provedor: "infinitepay", ref, valor: pg.agoraCentavos / 100 } }, 503);
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE cobrancas SET status = 'substituida' WHERE reserva_id = ?1 AND provedor = 'infinitepay' AND status = 'aguardando'").bind(r.id),
    env.DB.prepare(
      "INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, asaas_id, ref_publica, link, status, criado_em, expira_em, provedor, order_nsu) " +
      "VALUES (?1,?2,?3,?4,NULL,?5,?6,'aguardando',?7,?8,'infinitepay',?9)")
      .bind(crypto.randomUUID(), r.id, pg.modalidade, pg.agoraCentavos, ref, link, new Date(agoraMs).toISOString(), expira, r.codigo)
  ]);
  return respostaPagamento({ valorCentavos: pg.agoraCentavos, link, ref, expiraEm: expira }, pg, restam);
}

async function iniciarPagamento(env, request, r, pg, restam, cfg) {
  if (pg.provedor === "infinitepay") return iniciarPagamentoInfinitePay(env, request, r, pg, restam, cfg);
  await env.DB.prepare("UPDATE reservas SET pagamento_modalidade = ?1, pagamento_status = 'aguardando' WHERE id = ?2")
    .bind(pg.modalidade, r.id).run();
  let cob;
  try {
    cob = await novaCobranca(env, request, Object.assign({}, r, { forma: pg.forma, cpf: pg.cpf }), pg.modalidade, pg.agoraCentavos, pg.minutos);
  } catch (e) {
    console.error("[asaas]", mascarar(e && e.message ? e.message : String(e)));
    await env.DB.prepare("UPDATE reservas SET status = 'cancelada', pagamento_status = 'falha_asaas', atualizado_em = ?1 WHERE id = ?2")
      .bind(new Date().toISOString(), r.id).run();
    return ok({ ok: false, motivo: "pagamento_indisponivel", erro: "Pagamento online indisponível agora. Fale com a equipe pelo WhatsApp." }, 503);
  }
  return respostaPagamento(cob, pg, restam);
}

function respostaPagamento(cob, pg, restam, extra) {
  return ok({
    ok: true,
    restam,
    pagamento: {
      modalidade: pg.modalidade, mesmoDia: pg.mesmoDia,
      valor: cob.valorCentavos / 100, total: pg.totalCentavos / 100, saldo: pg.saldoCentavos / 100,
      link: cob.link, ref: cob.ref, expiraEm: cob.expiraEm,
      forma: cob.pix ? "pix" : "link", provedor: pg.provedor || "asaas", pix: cob.pix || undefined
    },
    ...extra
  });
}

// Reenvio (mesma Idempotency-Key) de um pedido com pagamento online: devolve o link vivo.
// Pós-pago ou expirado NUNCA devolve link pagável (correção dinheiro): devolve só a situação.
async function repetirPagamento(env, r, restam) {
  await garantirEsquemaPagamento(env);
  const c = await env.DB
    .prepare("SELECT * FROM cobrancas WHERE reserva_id = ?1 AND tipo != 'saldo' AND status != 'substituida' ORDER BY criado_em DESC LIMIT 1")
    .bind(r.id).first();
  if (!c || r.status === "cancelada")
    return ok({ ok: false, motivo: "pagamento_indisponivel", erro: "Pagamento online indisponível agora. Fale com a equipe pelo WhatsApp." }, 503);
  const totalCentavos = Math.round(Number(r.total) * 100);
  const pg = { modalidade: c.tipo, mesmoDia: null, totalCentavos,
    saldoCentavos: Math.max(0, totalCentavos - Number(c.valor_centavos)), provedor: c.provedor || "asaas" };
  const jaPago = c.status === "paga" || ["quitado", "sinal_pago", "pago_sem_vaga", "devolucao_solicitada", "devolucao_manual"].includes(r.pagamento_status);
  if (jaPago)
    return ok({ ok: true, repetido: true, status: "pago", restam,
      pagamento: { modalidade: c.tipo, valor: Number(c.valor_centavos) / 100, total: totalCentavos / 100,
        saldo: pg.saldoCentavos / 100, ref: c.ref_publica, forma: "link", provedor: pg.provedor } });
  if (r.status === "pendente" && r.expira_em && r.expira_em <= new Date().toISOString())
    return ok({ ok: false, repetido: true, motivo: "expirado",
      erro: "O prazo para pagar terminou e a vaga foi liberada. Faça o pedido de novo." }, 409);
  let pix = null;
  if (ehPagamentoDireto(c.asaas_id) && c.status === "aguardando") {
    try { pix = await qrCodePix(env, c.asaas_id); } catch (e) { console.error("[asaas]", mascarar(e && e.message ? e.message : String(e))); }
  }
  return respostaPagamento({ valorCentavos: Number(c.valor_centavos), link: c.link, ref: c.ref_publica, expiraEm: c.expira_em, pix }, pg, restam, { repetido: true });
}

/* GET /api/pagamento?ref=… — a página de volta do Asaas pergunta se já pagou. O código da reserva
   só sai aqui depois do pagamento confirmado (e da reserva confirmada). A ref é um sorteio de 128
   bits, entregue só a quem fez o pedido. */
async function statusDoPagamento(request, env, url) {
  if (!pagamentoOnlineAtivo(env) && !infinitepayAtivo(env)) return erro("Rota não encontrada.", 404);
  const ref = url.searchParams.get("ref") || "";
  if (!REF_PAGAMENTO.test(ref)) return erro("Referência inválida.");
  const ip = request.headers.get("cf-connecting-ip") || "sem-ip";
  // 23/12/2026 (504, ag08): polling a cada 3s não grava contador no D1 — freio em memória
  // (60/min por IP neste isolate; a ref de 128 bits já é a credencial da consulta).
  const espera = excedeuLimiteMemoria("/api/pagamento|" + ip, 60, 60);
  if (espera) return erro("Muitos pedidos. Tente de novo em instantes.", 429, { "Retry-After": String(espera) });
  await garantirEsquemaPagamento(env);
  const c = await env.DB
    .prepare(
      "SELECT c.tipo, c.status, c.valor_centavos, c.expira_em, c.reserva_id, r.codigo, r.status AS reserva_status, " +
      "r.pagamento_status, r.plano, r.data, r.hora, r.pax, r.adultos, r.criancas, r.voucher AS voucher_total, r.total, r.expira_em AS reserva_expira_em FROM cobrancas c JOIN reservas r ON r.id = c.reserva_id " +
      "WHERE c.ref_publica = ?1"
    )
    .bind(ref).first();
  if (!c) return erro("Pagamento não encontrado.", 404);
  // Volta do checkout InfinitePay traz slug/transaction_nsu: confirma no servidor (webhook pode atrasar).
  const slugVolta = url.searchParams.get("slug") || "", txnVolta = url.searchParams.get("transaction_nsu") || "";
  if (["aguardando", "substituida", "expirada"].includes(c.status) && slugVolta && txnVolta) {
    const cobFull = await env.DB.prepare("SELECT * FROM cobrancas WHERE ref_publica = ?1").bind(ref).first();
    if (cobFull && cobFull.provedor === "infinitepay")
      await confirmarInfinitePay(env, cobFull, slugVolta, txnVolta).catch(async e => {
        console.error("[infinitepay] retorno: payment_check falhou; reconciliação gravada", mascarar(String(e && e.message || e)));
        await registrarReconciliacao(env, cobFull, slugVolta, txnVolta, String(e && e.message || e));
      });
    const c2 = await env.DB.prepare(
      "SELECT c.tipo, c.status, c.valor_centavos, c.expira_em, c.reserva_id, r.codigo, r.status AS reserva_status, " +
      "r.pagamento_status, r.plano, r.data, r.hora, r.pax, r.total, r.expira_em AS reserva_expira_em FROM cobrancas c JOIN reservas r ON r.id = c.reserva_id WHERE c.ref_publica = ?1"
    ).bind(ref).first();
    if (c2) Object.assign(c, c2);
  }
  const agoraISO = new Date().toISOString();
  // Janela coerente (22/12/2026): a tela só diz "expirado/vaga liberada" quando o prazo da
  // RESERVA acabou. Link vencido com vaga ainda segurada = aguardando, com retry no site.
  const vagaExpirada = c.reserva_status === "pendente" && c.reserva_expira_em && c.reserva_expira_em <= agoraISO;
  const reservaPaga = ["quitado", "sinal_pago", "pago_sem_vaga", "devolucao_solicitada", "devolucao_manual"].includes(c.pagamento_status);
  const status = c.status === "paga" || (["substituida", "expirada", "duplicada"].includes(c.status) && reservaPaga) ? "pago"
    : c.status === "substituida" ? (vagaExpirada ? "expirado" : "aguardando")
    : c.status === "aguardando" && (vagaExpirada || (c.expira_em && c.expira_em <= agoraISO && c.reserva_status !== "pendente")) ? "expirado"
    : c.status === "aguardando" ? "aguardando" : c.status;
  if (status === "expirado" && ["aguardando", "substituida"].includes(c.status)) {
    // Só tenta expirar quem ainda está aguardando/substituida no banco (23/12: sem UPDATE a cada poll).
    await env.DB.prepare("UPDATE cobrancas SET status = 'expirada' WHERE ref_publica = ?1 AND status IN ('aguardando','substituida') AND provedor = 'infinitepay'").bind(ref).run()
      .catch(e => console.error("[infinitepay] expirar cobrança", mascarar(String(e && e.message || e))));
    const cobId = await env.DB.prepare("SELECT id, asaas_id FROM cobrancas WHERE ref_publica = ?1 AND status = 'aguardando'").bind(ref).first();
    if (cobId && ehPagamentoDireto(cobId.asaas_id)) {
      try {
        await chamarAsaas(env, "DELETE", "/v3/payments/" + encodeURIComponent(cobId.asaas_id));
        await env.DB.prepare("UPDATE cobrancas SET status = 'expirada' WHERE id = ?1 AND status = 'aguardando'").bind(cobId.id).run();
      } catch (e) { /* já paga ou Asaas fora: o webhook decide */ }
    }
  }
  const resp = {
    ok: true, status, tipo: c.tipo, valor: Number(c.valor_centavos) / 100,
    passeio: PLANOS[c.plano] ? PLANOS[c.plano].nome : c.plano, data: c.data, hora: horaLabel(Number(c.hora)), pax: Number(c.pax),
    // Barco (Boat/Galhetas/Sono) encontra na Praia do Rancho; trilha, na Praia do Meio.
    encontro: PLANOS_COM_BARQUEIRO.includes(c.plano) ? "Praia do Rancho" : "Praia do Meio, placa das trilhas",
    pagantes: c.adultos == null ? Number(c.pax) : Number(c.adultos),
    criancas: c.criancas == null ? 0 : Number(c.criancas),
    // Voucher é por pessoa PAGANTE: o total já vem calculado do servidor (R$60 × pagantes).
    voucher: PLANOS[c.plano] ? Number(PLANOS[c.plano].voucher || 0) : 0,
    voucherTotal: Number(c.voucher_total || 0)
  };
  if (status === "aguardando") {
    resp.expiraEm = c.reserva_expira_em || c.expira_em;
    // Página recarregada no meio do Pix: devolve o QR de novo (só quando pedido, não a cada consulta).
    if (url.searchParams.get("qr") === "1") {
      const cobPix = await env.DB.prepare("SELECT asaas_id FROM cobrancas WHERE ref_publica = ?1").bind(ref).first();
      if (cobPix && ehPagamentoDireto(cobPix.asaas_id)) {
        try { resp.pix = await qrCodePix(env, cobPix.asaas_id); }
        catch (e) { console.error("[asaas]", mascarar(e && e.message ? e.message : String(e))); }
      }
    }
  }
  if (status === "pago") {
    const pago = await env.DB.prepare(SQL_PAGO_CENTAVOS).bind(c.reserva_id).first();
    resp.saldo = Math.max(0, Math.round(Number(c.total) * 100) - Number(pago.pago)) / 100;
    resp.confirmada = c.reserva_status === "confirmada";
    if (resp.confirmada) resp.codigo = c.codigo;
    // Situação da reserva depois do pagamento (sem prazo nem dado interno): o site mostra a mensagem certa.
    resp.situacao = resp.confirmada ? "confirmada"
      : c.pagamento_status === "sem_devolucao" ? "cancelada_sem_estorno"
      : c.pagamento_status === "estorno_solicitado" ? "estorno_solicitado"
      : c.pagamento_status === "estorno_manual" ? "estorno_manual"
      : c.pagamento_status === "estorno_concluido" ? "estorno_concluido"
      : SITUACAO_SEM_VAGA.includes(c.pagamento_status) ? "sem_vaga"
      : c.pagamento_status === "sinal_retido" ? "cancelada_sem_saldo"
      : "processando";
    if (c.pagamento_status === "sinal_pago") resp.saldoNoDia = true;
  }
  return ok(resp);
}

/* Acha a cobrança local de um evento do Asaas. Checkout: pelo id da sessão. Cobrança (PAYMENT_*):
   primeiro payment.checkoutSession (é o id que gravamos em cobrancas.asaas_id); se não vier,
   externalReference (id da reserva) junto com o valor em centavos. Valor diferente não confirma. */
async function cobrancaDoEventoAsaas(env, ev) {
  const checkoutId = ev.checkout && typeof ev.checkout.id === "string" ? ev.checkout.id : "";
  if (checkoutId) {
    const cob = await env.DB.prepare("SELECT * FROM cobrancas WHERE asaas_id = ?1").bind(checkoutId).first();
    return { cob };
  }
  if (ev.event !== "PAYMENT_RECEIVED" && ev.event !== "PAYMENT_CONFIRMED") return { cob: null };
  const pay = ev.payment;
  if (!pay || typeof pay !== "object") return { cob: null };
  if (!["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(String(pay.status || ""))) return { cob: null };
  const cent = Math.round(Number(pay.value) * 100);
  if (!Number.isInteger(cent) || cent <= 0) return { cob: null };
  if (typeof pay.id === "string" && /^pay_/.test(pay.id)) {
    const direta = await env.DB.prepare("SELECT * FROM cobrancas WHERE asaas_id = ?1").bind(pay.id).first();
    if (direta) return Number(direta.valor_centavos) === cent ? { cob: direta } : { cob: null, valorDiverge: true };
  }
  const sessao = typeof pay.checkoutSession === "string" ? pay.checkoutSession : "";
  if (sessao) {
    const cob = await env.DB.prepare("SELECT * FROM cobrancas WHERE asaas_id = ?1").bind(sessao).first();
    if (!cob) return { cob: null };
    if (Number(cob.valor_centavos) !== cent) return { cob: null, valorDiverge: true };
    return { cob };
  }
  const refExt = typeof pay.externalReference === "string" ? pay.externalReference : "";
  if (!refExt) return { cob: null };
  const cob = await env.DB.prepare(
    "SELECT * FROM cobrancas WHERE reserva_id = ?1 AND valor_centavos = ?2 AND status IN ('aguardando', 'paga') " +
    "ORDER BY CASE status WHEN 'aguardando' THEN 0 ELSE 1 END, criado_em DESC LIMIT 1"
  ).bind(refExt, cent).first();
  return { cob };
}

/* POST /api/asaas/webhook — fora do portão de Origin (quem chama é o Asaas), autenticado pelo token
   que se cadastra no webhook do Asaas (header asaas-access-token). Responde 200 rápido para tudo que
   for reconhecido ou ignorado, senão o Asaas pausa a fila. Idempotente: evento repetido não faz nada;
   e o pagamento em si também é idempotente (cobrança já paga não confirma de novo). */
/* Confirma pagamento InfinitePay no servidor via /payment_check (webhook não tem assinatura).
   Só confirma com paid=true e amount igual ao valor da cobrança. Idempotente.
   Correção dinheiro 22/12/2026:
   - 2º pagamento DISTINTO (outro transaction_nsu) numa reserva já paga NÃO some como
     "repetido": vira cobrança 'duplicada' + alerta gravado + e-mail, pendente de estorno.
   - transaction_nsu já usado em OUTRA cobrança = replay: recusado e alertado (o UNIQUE
     parcial da migração 0012 é a trava no banco).
   - falha do payment_check sobe como exceção: quem chama grava reconciliação e responde
     503 (retry seguro), em vez de 400 sem rastro.
   Retorna { resultado: "confirmado"|"nao_pago"|"repetido"|"duplicado"|"replay"|"valor_diverge" }. */
async function confirmarInfinitePay(env, cob, slug, transactionNsu) {
  const txn = String(transactionNsu || "").slice(0, 200);
  // Replay entre reservas: esta transação já confirmou outra cobrança.
  const outra = await env.DB.prepare(
    "SELECT id, reserva_id, order_nsu FROM cobrancas WHERE transaction_nsu = ?1 AND id != ?2 LIMIT 1")
    .bind(txn, cob.id).first();
  if (outra && outra.reserva_id === cob.reserva_id) {
    // Mesma reserva: a transação já foi registrada (paga/duplicada) — webhook tardio do
    // link antigo não é replay nem gera segunda duplicidade (23/12/2026, ag06).
    return { resultado: "repetido" };
  }
  if (outra) {
    await registrarAlertaPagamento(env, { reservaId: cob.reserva_id, cobrancaId: cob.id, tipo: "replay_transacao",
      detalhe: "transaction_nsu já usado na cobrança " + outra.id + " (order " + (outra.order_nsu || "?") + "); confirmação recusada.",
      valorCentavos: cob.valor_centavos, transactionNsu: txn });
    const d = await linhasDaReserva(env, cob.reserva_id);
    await avisarEquipe(env, "ATENÇÃO: replay de transação InfinitePay recusado — " + (d.r ? d.r.codigo : "reserva"), [
      "Chegou uma confirmação com uma transação que já tinha confirmado outra reserva. Nada foi confirmado de novo.",
      "", ...d.linhas, "Valor: " + BRL_AVISO(cob.valor_centavos) ]);
    return { resultado: "replay" };
  }
  if (cob.status === "paga" && cob.transaction_nsu && cob.transaction_nsu === txn)
    return { resultado: "repetido" };
  if (cob.status === "duplicada") return { resultado: "repetido" };
  const j = await chamarInfinitePay(env, "/payment_check", {
    handle: infinitepayHandle(env), order_nsu: cob.order_nsu, transaction_nsu: txn, slug
  });
  if (!j || j.success !== true || j.paid !== true) return { resultado: "nao_pago" };
  if (Number(j.amount) !== Number(cob.valor_centavos)) {
    console.warn("[infinitepay] amount diverge da cobrança", cob.order_nsu);
    await registrarAlertaPagamento(env, { reservaId: cob.reserva_id, cobrancaId: cob.id, tipo: "valor_diverge",
      detalhe: "payment_check amount=" + Number(j.amount) + " centavos; cobrança=" + Number(cob.valor_centavos) + " centavos. Nada confirmado.",
      valorCentavos: Number(j.amount) || null, transactionNsu: txn });
    const d = await linhasDaReserva(env, cob.reserva_id);
    await avisarEquipe(env, "ATENÇÃO: pagamento InfinitePay com valor diferente — " + (d.r ? d.r.codigo : "reserva"), [
      "O provedor confirmou um pagamento com valor diferente do da cobrança. A reserva NÃO foi confirmada por ele.",
      "", ...d.linhas, "Valor da cobrança: " + BRL_AVISO(cob.valor_centavos) ]);
    return { resultado: "valor_diverge" };
  }
  // 23/12/2026 (ag06): duplicidade não é só "esta cobrança já paga" — é qualquer 2º
  // pagamento distinto numa reserva que já tem outra cobrança paga (ex.: pagou o link
  // vivo e depois o link antigo substituído/expirado). Antes esse 2º sumia sem alerta.
  const outraPaga = cob.status === "paga" ? null : await env.DB.prepare(
    "SELECT id FROM cobrancas WHERE reserva_id = ?1 AND id != ?2 AND status = 'paga' AND tipo != 'saldo' LIMIT 1")
    .bind(cob.reserva_id, cob.id).first();
  if (cob.status === "paga" || outraPaga) {
    // Pagamento distinto numa reserva já paga: registra a duplicidade pendente de
    // estorno manual — nunca invisível. Se a cobrança da vez é o link antigo, ela mesma
    // vira a 'duplicada' (mantém ref/txn); se é a viva já paga, nasce linha própria.
    let dupId = cob.id;
    try {
      if (cob.status === "paga") {
        dupId = crypto.randomUUID();
        await env.DB.prepare(
          "INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, asaas_id, ref_publica, link, status, criado_em, pago_em, estorno, provedor, order_nsu, invoice_slug, transaction_nsu) " +
          "VALUES (?1,?2,?3,?4,NULL,?5,NULL,'duplicada',?6,?6,'pendente_manual','infinitepay',?7,?8,?9)")
          .bind(dupId, cob.reserva_id, cob.tipo, cob.valor_centavos, tokenAleatorio(),
            new Date().toISOString(), cob.order_nsu, String(slug).slice(0, 200), txn).run();
      } else {
        const claim = await env.DB.prepare(
          "UPDATE cobrancas SET status = 'duplicada', estorno = 'pendente_manual', pago_em = ?2, invoice_slug = ?3, transaction_nsu = ?4 " +
          "WHERE id = ?1 AND status IN ('aguardando','substituida','expirada')")
          .bind(cob.id, new Date().toISOString(), String(slug).slice(0, 200), txn).run();
        if (!claim.meta.changes) return { resultado: "repetido" };
      }
    } catch (e) {
      if (/unique/i.test(String(e && e.message))) return { resultado: "repetido" };
      throw e;
    }
    await registrarAlertaPagamento(env, { reservaId: cob.reserva_id, cobrancaId: dupId, tipo: "pagamento_duplicado",
      detalhe: "Segundo pagamento confirmado pelo provedor numa reserva já paga. Estorno manual pendente.",
      valorCentavos: cob.valor_centavos, transactionNsu: txn });
    const d = await linhasDaReserva(env, cob.reserva_id);
    await avisarEquipe(env, "ATENÇÃO: pagamento DUPLICADO InfinitePay — " + (d.r ? d.r.codigo : "reserva"), [
      "A reserva já estava paga e entrou um segundo pagamento do mesmo valor. É preciso estornar um deles no app da InfinitePay e marcar o estorno no painel.",
      "", ...d.linhas, "Valor duplicado: " + BRL_AVISO(cob.valor_centavos) ]);
    return { resultado: "duplicado" };
  }
  // Grava slug/txn antes de registrar: o UNIQUE parcial barra replay concorrente.
  try {
    await env.DB.prepare("UPDATE cobrancas SET invoice_slug = ?1, transaction_nsu = ?2 WHERE id = ?3")
      .bind(String(slug).slice(0, 200), txn, cob.id).run();
  } catch (e) {
    if (/unique/i.test(String(e && e.message))) return { resultado: "replay" };
    throw e;
  }
  await registrarPagamento(env, cob);
  return { resultado: "confirmado" };
}

/* POST /api/pagamento/novo-link {ref} — novo link pra mesma reserva dentro do prazo.
   Passa pelo portão dos POST públicos (Origin + rate-limit D1) e pelo freio em memória
   abaixo. Fora do prazo (vaga liberada) recusa: cliente faz pedido novo. O link novo
   substitui o anterior. */
async function novoLinkInfinitePay(request, env, b) {
  if (!infinitepayAtivo(env)) return erro("Rota não encontrada.", 404);
  // Freio anti-flood em memória (22/12/2026, item 20): gerar link chama o provedor e grava
  // cobrança; 20/min por IP é muito acima do uso legítimo (tentar pagar de novo).
  const esperaNovoLink = excedeuLimiteMemoria("novo-link|" + ipDaRequisicao(request), 20, 60);
  if (esperaNovoLink) return erro("Muitos pedidos. Tente de novo em instantes.", 429, { "Retry-After": String(esperaNovoLink) });
  const ref = b && typeof b.ref === "string" ? b.ref : "";
  if (!REF_PAGAMENTO.test(ref)) return erro("Referência inválida.", 400);
  await garantirEsquemaPagamento(env);
  const cob = await env.DB.prepare("SELECT * FROM cobrancas WHERE ref_publica = ?1 AND provedor = 'infinitepay'").bind(ref).first();
  if (!cob) return erro("Pagamento não encontrado.", 404);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(cob.reserva_id).first();
  if (cob.status === "paga" || (r && ["quitado", "sinal_pago", "pago_sem_vaga"].includes(r.pagamento_status)))
    return ok({ ok: true, status: "pago" });
  if (!r || r.status !== "pendente" || (r.expira_em && r.expira_em <= new Date().toISOString()))
    return ok({ ok: false, motivo: "expirado", erro: "O prazo para pagar terminou e a vaga foi liberada. Faça o pedido de novo." }, 409);
  const restamMin = r.expira_em ? Math.floor((Date.parse(r.expira_em) - Date.now()) / 60000) : 30;
  if (restamMin < 2)
    return ok({ ok: false, motivo: "expirado", erro: "O prazo para pagar terminou e a vaga foi liberada. Faça o pedido de novo." }, 409);
  const pg = { modalidade: cob.tipo, provedor: "infinitepay", agoraCentavos: Number(cob.valor_centavos),
    totalCentavos: Number(cob.valor_centavos), saldoCentavos: 0,
    minutos: restamMin, expiraLimite: r.expira_em || null };
  const cfg = await lerConfig(env);
  return iniciarPagamentoInfinitePay(env, request, {
    id: r.id, codigo: r.codigo, plano: r.plano, data: r.data, hora: Number(r.hora), pax: Number(r.pax),
    adultos: r.adultos, criancas: r.criancas, nome: r.nome, telefone: r.telefone, email: r.email
  }, pg, 0, cfg);
}

/* POST /api/infinitepay/webhook — aviso simples da InfinitePay (sem assinatura): nunca confirma
   pelo corpo; sempre valida no /payment_check. Malformado = 400 (docs). Falha transitória
   do payment_check = reconciliação gravada + 503 (o provedor pode reenviar; a tarefa de
   reconciliação também tenta de novo). Freio em memória sem escrita no D1 (item 20):
   60/min por IP cobre o volume real de vendas com folga; acima disso 429 e o provedor
   tenta de novo depois (flood não vira amplificação de SELECT + payment_check). */
async function webhookInfinitePay(request, env, ctx) {
  if (!infinitepayAtivo(env)) return erro("Rota não encontrada.", 404);
  if (request.method !== "POST") return erro("Método não permitido.", 405, { Allow: "POST" });
  const esperaWebhook = excedeuLimiteMemoria("webhook-infinitepay|" + ipDaRequisicao(request), 60, 60);
  if (esperaWebhook) return erro("Muitos pedidos. Tente de novo em instantes.", 429, { "Retry-After": String(esperaWebhook) });
  const lido = await lerCorpoLimitado(request, 65536);
  if (lido.status) return erro("Pedido grande demais.", lido.status);
  let ev;
  try { ev = JSON.parse(lido.texto); } catch { return erro("Corpo inválido.", 400); }
  if (!ev || typeof ev !== "object") return erro("Corpo inválido.", 400);
  const orderNsu = typeof ev.order_nsu === "string" ? ev.order_nsu : "";
  const slug = typeof ev.invoice_slug === "string" ? ev.invoice_slug : (typeof ev.slug === "string" ? ev.slug : "");
  const txn = typeof ev.transaction_nsu === "string" ? ev.transaction_nsu : "";
  if (!orderNsu || !slug || !txn) return erro("Corpo inválido.", 400);
  await garantirEsquemaPagamento(env);
  // A cobrança viva é a mais recente que não foi substituída; se só há substituída/expirada,
  // o pagamento nela ainda conta (dinheiro entrou) e confirma por ela.
  const cob = await env.DB.prepare(
    "SELECT * FROM cobrancas WHERE provedor = 'infinitepay' AND order_nsu = ?1 " +
    "ORDER BY CASE WHEN status = 'substituida' THEN 1 ELSE 0 END, criado_em DESC LIMIT 1"
  ).bind(orderNsu).first();
  if (!cob) { console.warn("[infinitepay] webhook sem cobrança conhecida", orderNsu.slice(0, 40)); return ok({ ok: true }); }
  try {
    const r = await confirmarInfinitePay(env, cob, slug, txn);
    if (r.resultado === "repetido") return ok({ ok: true, repetido: true });
    if (r.resultado === "duplicado") return ok({ ok: true, duplicado: true });
    if (r.resultado === "replay") return ok({ ok: true, replay: true });
    return ok({ ok: true });
  } catch (e) {
    console.error("[infinitepay] payment_check falhou; reconciliação gravada", mascarar(String(e && e.message || e)));
    await registrarReconciliacao(env, cob, slug, txn, String(e && e.message || e));
    return erro("Falha temporária ao confirmar. Tente de novo.", 503, { "Retry-After": "60" });
  }
}

async function webhookAsaas(request, env) {
  if (!pagamentoOnlineAtivo(env)) return erro("Rota não encontrada.", 404);
  if (request.method !== "POST") return erro("Método não permitido.", 405, { Allow: "POST" });
  if (!mesmoSegredo(request.headers.get("asaas-access-token"), env.ASAAS_WEBHOOK_TOKEN)) return erro("Acesso restrito.", 401);
  const lido = await lerCorpoLimitado(request, 65536);
  if (lido.status) return erro("Pedido grande demais.", lido.status);
  let ev;
  try { ev = JSON.parse(lido.texto); } catch { return erro("Corpo inválido.", 400); }
  if (!ev || typeof ev !== "object" || typeof ev.id !== "string" || !ev.id || ev.id.length > 120 || typeof ev.event !== "string")
    return erro("Corpo inválido.", 400);

  await garantirEsquemaPagamento(env);
  const ja = await env.DB.prepare("SELECT 1 AS x FROM asaas_eventos WHERE id = ?1").bind(ev.id).first();
  if (ja) return ok({ ok: true, repetido: true });

  // CHECKOUT_PAID é o evento da API de Checkout. PAYMENT_RECEIVED (Pix) e PAYMENT_CONFIRMED
  // (cartão, ou redundância) chegam se o webhook do painel também escuta cobranças: a mesma
  // sessão de checkout vira uma cobrança com checkoutSession e externalReference.
  const achado = await cobrancaDoEventoAsaas(env, ev);
  if (achado.valorDiverge) {
    console.warn("[asaas] valor do pagamento não confere com a cobrança", ev.event);
    await avisarEquipe(env, "ATENÇÃO: pagamento com valor diferente da reserva", [
      "O Asaas avisou um pagamento cujo valor não confere com a cobrança da reserva. Nada foi confirmado.",
      "Confira no painel do Asaas. Evento: " + ev.event + (ev.payment && ev.payment.id ? " · pagamento " + String(ev.payment.id).slice(0, 40) : "")
    ]);
  }
  else if (!achado.cob && (ev.checkout || ev.event === "PAYMENT_RECEIVED" || ev.event === "PAYMENT_CONFIRMED"))
    console.warn("[asaas] evento sem cobrança conhecida", ev.event);
  else if (achado.cob && (ev.event === "CHECKOUT_EXPIRED" || ev.event === "CHECKOUT_CANCELED"))
    await env.DB.prepare("UPDATE cobrancas SET status = ?1 WHERE id = ?2 AND status = 'aguardando'")
      .bind(ev.event === "CHECKOUT_EXPIRED" ? "expirada" : "cancelada", achado.cob.id).run();
  else if (achado.cob && (ev.event === "CHECKOUT_PAID" || ev.event === "PAYMENT_RECEIVED" || ev.event === "PAYMENT_CONFIRMED"))
    await registrarPagamento(env, achado.cob);
  // Grava o evento só depois de processar: se algo falhar no meio, o Asaas reenvia e o processamento roda de novo.
  await env.DB.prepare("INSERT OR IGNORE INTO asaas_eventos (id, evento, recebido_em) VALUES (?1, ?2, ?3)")
    .bind(ev.id, ev.event.slice(0, 60), new Date().toISOString()).run();
  return ok({ ok: true });
}

// pagamento_status de quem pagou e ficou sem vaga (antes e durante a devolução).
const SITUACAO_SEM_VAGA = ["pago_sem_vaga", "devolucao_solicitada", "devolucao_manual"];

/* Aviso por e-mail para a equipe (25/11/2026), pelo Worker "trindade-avisos" (ligação de serviço AVISOS).
   Nunca derruba o fluxo: sem a ligação, ou se o e-mail falhar, só fica no registro do servidor. */
async function avisarEquipe(env, assunto, linhas) {
  if (!env || !env.AVISOS || typeof env.AVISOS.fetch !== "function") return false;
  try {
    const texto = linhas.filter(l => l != null).join("\n") +
      "\n\n— Aviso automático do site trindadeadventury.com.br. Detalhes no painel: https://trindadeadventury.com.br/admin";
    const r = await env.AVISOS.fetch("https://avisos/aviso", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ assunto, texto }), signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) console.error("[avisos] o Worker de avisos respondeu", r.status);
    return r.ok;
  } catch (e) {
    console.error("[avisos] falhou", mascarar(e && e.message ? e.message : String(e)));
    return false;
  }
}
const BRL_AVISO = centavos => "R$ " + (Number(centavos) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
async function linhasDaReserva(env, reservaId) {
  const r = await env.DB.prepare("SELECT codigo, plano, data, hora, pax, nome, telefone, banana_boat FROM reservas WHERE id = ?1").bind(reservaId).first();
  if (!r) return { r: null, linhas: ["Reserva " + reservaId] };
  return { r, linhas: [
    "Código: " + r.codigo,
    "Passeio: " + (PLANOS[r.plano] ? PLANOS[r.plano].nome : r.plano),
    "Data: " + String(r.data).split("-").reverse().join("/") + " · " + horaLabel(Number(r.hora)),
    "Pessoas: " + r.pax + (Number(r.banana_boat) > 0 ? " (banana boat: " + r.banana_boat + ")" : ""),
    "Cliente: " + r.nome + " · WhatsApp " + r.telefone
  ] };
}

async function registrarPagamento(env, cob) {
  const agoraISO = new Date().toISOString();
  await env.DB.prepare("UPDATE cobrancas SET status = 'paga', pago_em = COALESCE(pago_em, ?2) WHERE id = ?1")
    .bind(cob.id, agoraISO).run();
  const r = await env.DB.prepare("SELECT id, status, pagamento_status, barqueiro FROM reservas WHERE id = ?1").bind(cob.reserva_id).first();
  if (!r) return;
  if (cob.tipo === "saldo") {
    // Saldo de um link opcional. Reserva já cancelada não volta a "quitado" sozinha, salvo o caso
    // antigo de sinal_retido (cancelamento que este código não faz mais) com vaga ainda livre.
    if (r.status === "cancelada" && r.pagamento_status === "sinal_retido") {
      const cfg = await lerConfig(env);
      const volta = await env.DB.prepare(SQL_REATIVAR_QUITADA).bind(r.id, agoraISO, cfg.capacidade, null, null, null, await capacidadeDoBarco(env, r.barqueiro)).run();
      if (!volta.meta.changes) {
        await env.DB.prepare("UPDATE reservas SET pagamento_status = 'pago_sem_vaga', atualizado_em = ?1 WHERE id = ?2").bind(agoraISO, r.id).run();
        console.error("[asaas] saldo recebido depois do cancelamento, sem vaga — a equipe precisa resolver", r.id);
      }
      return;
    }
    if (r.status === "cancelada") {
      if (!["pago_sem_vaga", "devolucao_solicitada", "devolucao_manual", "estorno_solicitado", "estorno_manual"].includes(r.pagamento_status))
        await env.DB.prepare("UPDATE reservas SET pagamento_status = 'pago_sem_vaga', atualizado_em = ?1 WHERE id = ?2").bind(agoraISO, r.id).run();
      return;
    }
    if (r.pagamento_status !== "quitado")
      await env.DB.prepare("UPDATE reservas SET pagamento_status = 'quitado', atualizado_em = ?1 WHERE id = ?2").bind(agoraISO, r.id).run();
    return;
  }
  if (["sinal_pago", "quitado", "sinal_retido", "sem_devolucao", "estorno_solicitado", "estorno_manual", "estorno_concluido", ...SITUACAO_SEM_VAGA].includes(r.pagamento_status)) return;
  const novo = cob.tipo === "integral" ? "quitado" : "sinal_pago";
  const cfg = await lerConfig(env);
  const conf = await env.DB.prepare(SQL_CONFIRMAR_PAGA).bind(r.id, novo, agoraISO, cfg.capacidade, await capacidadeDoBarco(env, r.barqueiro)).run();
  const forma = cob.provedor === "infinitepay" ? "InfinitePay (Pix ou cartão)" : ehPagamentoDireto(cob.asaas_id) ? "Pix no site" : "página do Asaas (Pix ou cartão)";
  if (!conf.meta.changes) {
    await env.DB.prepare("UPDATE reservas SET pagamento_status = 'pago_sem_vaga', atualizado_em = ?1 WHERE id = ?2").bind(agoraISO, r.id).run();
    console.error("[asaas] pagamento recebido sem vaga — a equipe precisa resolver", r.id);
    const d = await linhasDaReserva(env, r.id);
    await avisarEquipe(env, "ATENÇÃO: pagamento recebido SEM VAGA — " + (d.r ? d.r.codigo : "reserva"), [
      "Entrou um pagamento, mas o horário já estava cheio ou bloqueado. A reserva NÃO foi confirmada.",
      "Fale com o cliente e, pelo painel, remarque para outro horário ou devolva o valor.", "",
      ...d.linhas, "Valor pago: " + BRL_AVISO(cob.valor_centavos) + " (" + forma + ")"
    ]);
    return;
  }
  const d = await linhasDaReserva(env, r.id);
  await avisarEquipe(env, "Reserva paga: " + (d.r ? d.r.codigo + " · " + (PLANOS[d.r.plano] ? PLANOS[d.r.plano].nome : d.r.plano) : "nova reserva"), [
    "Pagamento confirmado online. A reserva está CONFIRMADA.", "",
    ...d.linhas, "Valor pago: " + BRL_AVISO(cob.valor_centavos) + " (" + forma + ")"
  ]);
}

/* POST /api/admin/reservas/:id/saldo — link OPCIONAL do saldo, para quem quiser pagar o resto online.
   Não cancela a reserva se ninguém pagar. Vale 24 h (teto do Asaas); o padrão é receber no dia do passeio. */
async function adminLinkSaldo(request, env, id) {
  if (!pagamentoOnlineAtivo(env)) return erro("Pagamento online desligado.", 409);
  await garantirEsquemaPagamento(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  if (r.status !== "confirmada" || r.pagamento_status !== "sinal_pago")
    return erro("Só reserva confirmada com sinal pago tem saldo a cobrar.", 409);
  let res;
  try { res = await linkDoSaldo(env, request, r); }
  catch (e) {
    console.error("[asaas]", mascarar(e && e.message ? e.message : String(e)));
    return erro("O Asaas não respondeu. Tente de novo em instantes.", 502);
  }
  if (res.erro) return erro(res.erro, 409);
  return ok({ ok: true, ...(res.repetido ? { repetido: true } : {}), link: res.link, valor: res.valor, expiraEm: res.expiraEm });
}

/* Link opcional do saldo. Idempotente enquanto o link vigente não vence. Não depende da hora da saída. */
async function linkDoSaldo(env, request, r) {
  const pago = await env.DB.prepare(SQL_PAGO_CENTAVOS).bind(r.id).first();
  const saldo = Math.round(Number(r.total) * 100) - Number(pago.pago);
  if (saldo <= 0) return { erro: "Não há saldo a cobrar." };
  const agoraISO = new Date().toISOString();
  const vigente = await env.DB
    .prepare(
      "SELECT * FROM cobrancas WHERE reserva_id = ?1 AND tipo = 'saldo' AND status = 'aguardando' AND expira_em > ?2 " +
      "ORDER BY criado_em DESC LIMIT 1"
    )
    .bind(r.id, agoraISO).first();
  if (vigente) return { repetido: true, link: vigente.link, valor: Number(vigente.valor_centavos) / 100, expiraEm: vigente.expira_em };
  const cob = await novaCobranca(env, request, r, "saldo", saldo, PAGAMENTO.maximoAsaasMin);
  return { link: cob.link, valor: saldo / 100, expiraEm: cob.expiraEm };
}

/* POST /api/admin/reservas/:id/saldo-presencial — a equipe marca o saldo recebido no dia do passeio.
   Não chama o Asaas. Idempotente: se já está quitado, devolve repetido e não grava outra linha. */
async function adminQuitarPresencial(env, id) {
  if (!pagamentoOnlineAtivo(env)) return erro("Pagamento online desligado.", 409);
  await garantirEsquemaPagamento(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  if (r.pagamento_status === "quitado") return ok({ ok: true, repetido: true, pagamentoStatus: "quitado", forma: "presencial" });
  if (r.status !== "confirmada" || r.pagamento_status !== "sinal_pago")
    return erro("Só reserva confirmada com sinal pago tem saldo a receber no dia.", 409);
  const pago = await env.DB.prepare(SQL_PAGO_CENTAVOS).bind(r.id).first();
  const saldo = Math.round(Number(r.total) * 100) - Number(pago.pago);
  const agoraISO = new Date().toISOString();
  const feito = await env.DB.prepare(
    "UPDATE reservas SET pagamento_status = 'quitado', atualizado_em = ?2 WHERE id = ?1 AND status = 'confirmada' AND pagamento_status = 'sinal_pago'"
  ).bind(r.id, agoraISO).run();
  if (!feito.meta.changes) {
    const deNovo = await env.DB.prepare("SELECT pagamento_status FROM reservas WHERE id = ?1").bind(r.id).first();
    if (deNovo && deNovo.pagamento_status === "quitado") return ok({ ok: true, repetido: true, pagamentoStatus: "quitado", forma: "presencial" });
    return erro("Não foi possível marcar o saldo.", 409);
  }
  if (saldo > 0) {
    await env.DB.prepare(
      "INSERT INTO cobrancas (id, reserva_id, tipo, valor_centavos, asaas_id, ref_publica, link, status, criado_em, pago_em) " +
      "VALUES (?1, ?2, 'saldo_presencial', ?3, NULL, ?4, NULL, 'paga', ?5, ?5)"
    ).bind(crypto.randomUUID(), r.id, saldo, tokenAleatorio(), agoraISO).run();
  }
  return ok({ ok: true, pagamentoStatus: "quitado", valor: Math.max(0, saldo) / 100, forma: "presencial" });
}

/* A tarefa POST /api/tarefas/pagamento (e o scheduled, se um dia existir) não cobra saldo nem cancela
   reserva. Correção dinheiro 22/12/2026: ela RECONCILIA pagamentos InfinitePay cujo
   payment_check falhou no webhook/retorno (retry com backoff, até desistir com alerta)
   e marca cobranças InfinitePay vencidas como expiradas. Sem gate Asaas. */
async function executarTarefasPagamento(env) {
  if (!env || !env.DB) return { ok: true, ligado: false };
  const resultado = { ok: true, ligado: true, reconciliadas: 0, reconciliacaoPendentes: 0, cobrancasExpiradas: 0 };
  if (infinitepayAtivo(env)) {
    await garantirEsquemaPagamento(env);
    const agoraISO = new Date().toISOString();
    // Cobrança vencida vira 'expirada' no banco (link substituído também). Pagamento
    // tardio nela ainda é processado pelo webhook (pago_sem_vaga se lotou).
    try {
      const exp = await env.DB.prepare(
        "UPDATE cobrancas SET status = 'expirada' WHERE provedor = 'infinitepay' AND status IN ('aguardando','substituida') " +
        "AND expira_em IS NOT NULL AND expira_em <= ?1 AND reserva_id IN " +
        "(SELECT id FROM reservas WHERE status = 'cancelada' OR (status = 'pendente' AND expira_em IS NOT NULL AND expira_em <= ?1))")
        .bind(agoraISO).run();
      resultado.cobrancasExpiradas = Number(exp.meta.changes || 0);
    } catch (e) { console.error("[tarefas] expirar cobranças", mascarar(String(e && e.message || e))); }
    let pendentes = [];
    try {
      const q = await env.DB.prepare(
        "SELECT * FROM pagamento_reconciliacao WHERE resolvido_em IS NULL AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em <= ?1) " +
        "ORDER BY proxima_tentativa_em LIMIT 20").bind(agoraISO).all();
      pendentes = q.results || [];
    } catch (e) { console.error("[tarefas] reconciliação indisponível", mascarar(String(e && e.message || e))); }
    for (const item of pendentes) {
      const cob = await env.DB.prepare("SELECT * FROM cobrancas WHERE id = ?1").bind(item.cobranca_id).first();
      if (!cob) {
        await env.DB.prepare("UPDATE pagamento_reconciliacao SET resolvido_em = ?1, atualizado_em = ?1, ultimo_erro = 'cobrança não encontrada' WHERE id = ?2")
          .bind(new Date().toISOString(), item.id).run();
        continue;
      }
      try {
        const r = await confirmarInfinitePay(env, cob, item.invoice_slug, item.transaction_nsu);
        if (r.resultado === "nao_pago" && Number(item.tentativas) < 3) throw new Error("payment_check ainda não confirma pagamento");
        await env.DB.prepare("UPDATE pagamento_reconciliacao SET resolvido_em = ?1, atualizado_em = ?1, ultimo_erro = ?2 WHERE id = ?3")
          .bind(new Date().toISOString(), "resolvido: " + r.resultado, item.id).run();
        resultado.reconciliadas++;
      } catch (e) {
        const tentativas = Number(item.tentativas || 0) + 1;
        const esperaMin = Math.min(60, [1, 5, 15, 30, 60][Math.min(tentativas - 1, 4)]);
        const desistiu = tentativas >= 10;
        await env.DB.prepare(
          "UPDATE pagamento_reconciliacao SET tentativas = ?1, ultimo_erro = ?2, proxima_tentativa_em = ?3, atualizado_em = ?4, resolvido_em = ?5 WHERE id = ?6")
          .bind(tentativas, String(e && e.message || e).slice(0, 300),
            new Date(Date.now() + esperaMin * 60000).toISOString(), new Date().toISOString(),
            desistiu ? new Date().toISOString() : null, item.id).run();
        if (desistiu) {
          await registrarAlertaPagamento(env, { reservaId: cob.reserva_id, cobrancaId: cob.id, tipo: "reconciliacao_esgotada",
            detalhe: "payment_check falhou " + tentativas + " vezes; conferir manualmente no provedor.",
            valorCentavos: cob.valor_centavos, transactionNsu: item.transaction_nsu });
          const d = await linhasDaReserva(env, cob.reserva_id);
          await avisarEquipe(env, "ATENÇÃO: reconciliação de pagamento esgotada — " + (d.r ? d.r.codigo : "reserva"), [
            "Não foi possível confirmar este pagamento no provedor depois de várias tentativas. Confira no app da InfinitePay se o valor entrou.",
            "", ...d.linhas, "Valor: " + BRL_AVISO(cob.valor_centavos) ]);
        } else resultado.reconciliacaoPendentes++;
      }
    }
  }
  return resultado;
}

// POST /api/tarefas/pagamento — para um agendador externo. Sem TAREFAS_TOKEN configurado, a rota não existe.
async function rotaTarefasPagamento(request, env) {
  if (!env.TAREFAS_TOKEN) return erro("Rota não encontrada.", 404);
  if (request.method !== "POST") return erro("Método não permitido.", 405, { Allow: "POST" });
  if (!mesmoSegredo(request.headers.get("x-tarefas-token"), env.TAREFAS_TOKEN)) return erro("Acesso restrito.", 401);
  return ok(await executarTarefasPagamento(env));
}

/* ------------------------------ pago sem vaga: reagendar ou devolver ------------------------------
   O cliente escolhe (decisão do Lucas); a equipe executa pelo painel. */

// POST /api/admin/reservas/:id/reagendar {data, hora} — move para outro horário COM vaga, mantendo o pagamento.
async function adminReagendar(request, env, id) {
  let b;
  try { b = await request.json(); } catch { return erro("Corpo inválido."); }
  if (!b || typeof b !== "object") return erro("Corpo inválido.");
  await garantirEsquemaPagamento(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  if (r.pagamento_status !== "pago_sem_vaga") return erro("Só reserva paga e sem vaga pode ser reagendada por aqui.", 409);
  const cfg = await lerConfig(env);
  const agora = agoraEmTrindade();
  const erroData = conferirData(b.data, agora.data);
  if (erroData) return ok({ ok: false, erros: { data: erroData } }, 422);
  if (typeof b.hora !== "number" || !horariosDoPlano(r.plano, cfg).includes(b.hora))
    return ok({ ok: false, erros: { hora: "Horário indisponível para este passeio." } }, 422);
  if (Date.now() >= saidaMs(b.data, b.hora, cfg))
    return ok({ ok: false, erros: { hora: "Esse horário já passou." } }, 422);
  const pago = await env.DB.prepare(SQL_PAGO_CENTAVOS).bind(r.id).first();
  const novo = Number(pago.pago) >= Math.round(Number(r.total) * 100) ? "quitado" : "sinal_pago";
  const agoraISO = new Date().toISOString();
  const feito = await env.DB.prepare(
    "UPDATE reservas SET data = ?2, hora = ?3, status = 'confirmada', pagamento_status = ?4, expira_em = NULL, atualizado_em = ?5 " +
    "WHERE id = ?1 AND pagamento_status = 'pago_sem_vaga' AND " + cabeNoHorario("?2", "?3", "?5", "?6")
  ).bind(r.id, b.data, b.hora, novo, agoraISO, cfg.capacidade, await capacidadeDoBarco(env, r.barqueiro)).run();
  if (!feito.meta.changes) return ok({ ok: false, motivo: "cheio", erro: "Esse horário não tem vaga (ou está bloqueado). Escolha outro." }, 409);
  return ok({ ok: true, data: b.data, hora: b.hora, pagamentoStatus: novo });
}

/* Estorno de UMA cobrança paga, por provedor (correção dinheiro 22/12/2026):
   - Asaas: refund pela API (estorno = 'solicitado'; falha = 'falhou', dá para tentar de novo).
   - InfinitePay: a API de checkout NÃO tem endpoint de estorno documentado. A cobrança
     fica 'pendente_manual' + alerta gravado + e-mail: a equipe estorna no app da
     InfinitePay e marca "estorno feito" no painel (adminEstornoConcluido). Nunca finge
     que devolveu, nunca responde "nada_pago" com cobrança paga.
   Retorna "solicitado" | "pendente_manual" | "falhou" | "ja_solicitado" | "ja_pendente". */
async function processarEstornoCobranca(env, r, c, motivo) {
  if (c.estorno === "solicitado" || c.estorno === "concluido_manual") return "ja_solicitado";
  if (c.estorno === "pendente_manual") return "ja_pendente";
  if (c.provedor === "infinitepay" || !c.asaas_id) {
    const claim = await env.DB.prepare(
      "UPDATE cobrancas SET estorno = 'pendente_manual' WHERE id = ?1 AND status IN ('paga','duplicada') AND (estorno IS NULL OR estorno = 'falhou')")
      .bind(c.id).run();
    if (!claim.meta.changes) {
      const atual = await env.DB.prepare("SELECT estorno FROM cobrancas WHERE id = ?1").bind(c.id).first();
      return atual && atual.estorno === "pendente_manual" ? "ja_pendente" : "ja_solicitado";
    }
    await registrarAlertaPagamento(env, { reservaId: r.id, cobrancaId: c.id, tipo: "estorno_pendente",
      detalhe: motivo + " Estornar no app da InfinitePay e marcar no painel.",
      valorCentavos: c.valor_centavos, transactionNsu: c.transaction_nsu });
    await avisarEquipe(env, "ATENÇÃO: estorno PENDENTE (InfinitePay) — " + r.codigo, [
      motivo,
      "A API da InfinitePay não faz estorno automático: devolva " + BRL_AVISO(c.valor_centavos) +
        " no app da InfinitePay e depois clique em marcar estorno feito no painel.",
      "Código: " + r.codigo, "Valor: " + BRL_AVISO(c.valor_centavos) ]);
    return "pendente_manual";
  }
  const claim = await env.DB.prepare(
    "UPDATE cobrancas SET estorno = 'em_andamento' WHERE id = ?1 AND status = 'paga' AND (estorno IS NULL OR estorno = 'falhou')")
    .bind(c.id).run();
  if (!claim.meta.changes) {
    const atual = await env.DB.prepare("SELECT estorno FROM cobrancas WHERE id = ?1").bind(c.id).first();
    return atual && atual.estorno === "solicitado" ? "ja_solicitado" : "falhou";
  }
  try {
    await estornarCheckout(env, c.asaas_id, motivo);
    await env.DB.prepare("UPDATE cobrancas SET estorno = 'solicitado' WHERE id = ?1 AND estorno = 'em_andamento'").bind(c.id).run();
    return "solicitado";
  } catch (e) {
    await env.DB.prepare("UPDATE cobrancas SET estorno = 'falhou' WHERE id = ?1 AND estorno = 'em_andamento'").bind(c.id).run();
    console.error("[asaas] estorno falhou", mascarar(e && e.message ? e.message : String(e)));
    await registrarAlertaPagamento(env, { reservaId: r.id, cobrancaId: c.id, tipo: "estorno_falhou",
      detalhe: motivo + " O Asaas recusou o estorno; devolver por fora ou tentar de novo.",
      valorCentavos: c.valor_centavos, transactionNsu: c.transaction_nsu });
    await avisarEquipe(env, "ATENÇÃO: estorno não saiu — " + r.codigo, [
      motivo + " O Asaas não fez o estorno. É preciso devolver o valor à mão.",
      "Código: " + r.codigo, "Valor: " + BRL_AVISO(c.valor_centavos) ]);
    return "falhou";
  }
}

/* Comissão já paga ao parceiro numa reserva que vai ser estornada/devolvida: não some
   em silêncio — alerta para a equipe decidir o acerto com o parceiro. */
async function alertarComissaoJaPaga(env, r, motivo) {
  try {
    const paga = await env.DB.prepare("SELECT valor FROM comissoes_pagas WHERE reserva_id = ?1").bind(r.id).first();
    if (!paga) return false;
    await registrarAlertaPagamento(env, { reservaId: r.id, tipo: "comissao_ja_paga_estorno",
      detalhe: motivo + " Comissão de R$ " + Number(paga.valor) + " já foi paga ao parceiro indicador; acertar com ele.",
      valorCentavos: Math.round(Number(paga.valor) * 100) });
    await avisarEquipe(env, "ATENÇÃO: comissão já paga em reserva estornada — " + r.codigo, [
      motivo,
      "A comissão de R$ " + Number(paga.valor) + " desta reserva já foi paga ao parceiro indicador. Acerte com ele (desconto no próximo repasse ou devolução).",
      "Código: " + r.codigo ]);
    return true;
  } catch (e) {
    console.error("[comissao-alerta]", mascarar(String(e && e.message || e)));
    return false;
  }
}

/* POST /api/admin/reservas/:id/devolver — devolve tudo que a reserva pagou (pago_sem_vaga).
   Asaas estorna pela API; InfinitePay fica pendente manual com alerta (sem gate Asaas).
   Sem cobrança paga, recusa — nunca fecha como devolvido com valor 0. */
async function adminDevolver(request, env, id) {
  await garantirEsquemaPagamento(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  if (!["pago_sem_vaga", "devolucao_manual"].includes(r.pagamento_status))
    return erro("Só reserva paga e sem vaga pode ser devolvida por aqui.", 409);
  const { results: pagas } = await env.DB
    .prepare("SELECT * FROM cobrancas WHERE reserva_id = ?1 AND status IN ('paga','duplicada')")
    .bind(r.id).all();
  if (!pagas.length)
    return erro("Esta reserva não tem cobrança paga registrada. Nada foi devolvido; confira o pagamento antes de fechar.", 409);
  let falhas = 0, pendentes = 0, valorSolicitado = 0, valorPendente = 0;
  for (const c of pagas) {
    const res = await processarEstornoCobranca(env, r, c, "Reserva " + r.codigo + " paga e sem vaga: devolução.");
    if (res === "falhou") falhas++;
    else if (res === "pendente_manual" || res === "ja_pendente") { pendentes++; valorPendente += Number(c.valor_centavos); }
    else valorSolicitado += Number(c.valor_centavos);
  }
  await alertarComissaoJaPaga(env, r, "Reserva paga sem vaga devolvida.");
  const status = (falhas || pendentes) ? "devolucao_manual" : "devolucao_solicitada";
  await env.DB.prepare("UPDATE reservas SET status = 'cancelada', pagamento_status = ?2, atualizado_em = ?3 WHERE id = ?1")
    .bind(r.id, status, new Date().toISOString()).run();
  return ok({ ok: !falhas, pagamentoStatus: status,
    valorSolicitado: valorSolicitado / 100, valorPendenteEstorno: valorPendente / 100,
    ...(pendentes ? { estorno: "pendente_manual",
      mensagem: "Devolução registrada como PENDENTE: estorne " + BRL_AVISO(valorPendente) + " no app da InfinitePay e marque o estorno como feito no painel." } : {}),
    ...(falhas ? { erro: "O estorno automático falhou. Devolva por fora (Pix manual) ou tente de novo." } : {}) });
}

/* POST /api/admin/reservas/:id/estorno-concluido — a equipe confirma que o estorno manual
   (InfinitePay/duplicidade) foi feito no app do provedor. Fecha os alertas da reserva. */
async function adminEstornoConcluido(request, env, id) {
  await garantirEsquemaPagamento(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  // 23/12/2026 (ag06): estorno de DUPLICIDADE em reserva válida não cancela nada —
  // só fecha a cobrança duplicada e os alertas; a reserva segue confirmada/quitado.
  if (r.status !== "cancelada" && ["quitado", "sinal_pago"].includes(r.pagamento_status)) {
    const dup = await env.DB.prepare(
      "UPDATE cobrancas SET estorno = 'concluido_manual' WHERE reserva_id = ?1 AND status = 'duplicada' AND estorno = 'pendente_manual'")
      .bind(r.id).run();
    if (!dup.meta.changes) return erro("Esta reserva não tem estorno de duplicidade pendente.", 409);
    await resolverAlertasPagamento(env, r.id, ["pagamento_duplicado"]);
    return ok({ ok: true, pagamentoStatus: r.pagamento_status, status: r.status,
      cobrancasConcluidas: Number(dup.meta.changes || 0),
      mensagem: "Estorno da duplicidade marcado como feito. A reserva continua confirmada." });
  }
  const feito = await env.DB.prepare(
    "UPDATE cobrancas SET estorno = 'concluido_manual' WHERE reserva_id = ?1 AND estorno = 'pendente_manual'")
    .bind(r.id).run();
  if (!feito.meta.changes && !["estorno_manual", "devolucao_manual"].includes(r.pagamento_status))
    return erro("Esta reserva não tem estorno manual pendente.", 409);
  const restantes = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM cobrancas WHERE reserva_id = ?1 AND status IN ('paga','duplicada') AND (estorno IS NULL OR estorno IN ('pendente_manual','falhou','em_andamento'))")
    .bind(r.id).first();
  const novoStatus = Number(restantes.n) > 0 ? r.pagamento_status
    : r.pagamento_status === "devolucao_manual" ? "devolucao_solicitada" : "estorno_concluido";
  await env.DB.prepare("UPDATE reservas SET status = 'cancelada', pagamento_status = ?2, atualizado_em = ?3 WHERE id = ?1")
    .bind(r.id, novoStatus, new Date().toISOString()).run();
  await resolverAlertasPagamento(env, r.id, ["estorno_pendente", "pagamento_duplicado", "estorno_falhou"]);
  return ok({ ok: true, pagamentoStatus: novoStatus, cobrancasConcluidas: Number(feito.meta.changes || 0),
    mensagem: "Estorno manual marcado como feito." });
}

async function chamarAsaas(env, metodo, caminho, corpo) {
  const r = await fetch(asaasBase(env) + caminho, {
    method: metodo,
    headers: { "content-type": "application/json", "access_token": env.ASAAS_API_KEY, "user-agent": "trindade-adventure-site" },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(10000)
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error("asaas " + metodo + " " + caminho.split("?")[0] + " HTTP " + r.status + " " + JSON.stringify((j && j.errors) || "").slice(0, 300));
  return j;
}

async function estornarCheckout(env, checkoutId, descricao) {
  if (!checkoutId) throw new Error("cobrança sem id do checkout");
  if (ehPagamentoDireto(checkoutId)) {
    await chamarAsaas(env, "POST", "/v3/payments/" + encodeURIComponent(checkoutId) + "/refund", { description: descricao.slice(0, 200) });
    return;
  }
  const lista = await chamarAsaas(env, "GET", "/v3/payments?checkoutSession=" + encodeURIComponent(checkoutId) + "&limit=10");
  const pag = (Array.isArray(lista.data) ? lista.data : []).find(p => p && ["RECEIVED", "CONFIRMED"].includes(p.status) && typeof p.id === "string");
  if (!pag) throw new Error("pagamento do checkout não encontrado ou não está recebido");
  await chamarAsaas(env, "POST", "/v3/payments/" + encodeURIComponent(pag.id) + "/refund", { description: descricao.slice(0, 200) });
}

function telefonesIguais(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const nacional = n => (n.length === 12 || n.length === 13) && n.startsWith("55") ? n.slice(2) : n;
  return nacional(a) === nacional(b);
}

/* Cancela a reserva. Com pagamento já recebido (qualquer provedor) e pelo menos
   cancelamento_h até a saída, devolve o que foi pago no site: Asaas estorna pela API;
   InfinitePay fica estorno PENDENTE manual com alerta (a API não tem estorno) — nunca
   "nada_pago" com cobrança paga. Depois do prazo, cancela e não devolve. Sem pagamento,
   só libera a vaga. Idempotente: segunda chamada não duplica estorno nem alerta; se o
   estorno automático falhou, uma nova chamada tenta de novo. Reserva já cancelada com
   pagamento ainda sem tratamento (estado legado) entra no mesmo caminho. */
async function cancelarReserva(env, r) {
  const cfg = await lerConfig(env);
  const agoraMs = Date.now();
  const agoraISO = new Date(agoraMs).toISOString();
  const horas = Number(cfg.cancelamentoH) > 0 ? Number(cfg.cancelamentoH) : 12;

  await garantirEsquemaPagamento(env);
  let pagas = [];
  try {
    const q = await env.DB.prepare(
      "SELECT * FROM cobrancas WHERE reserva_id = ?1 AND status IN ('paga','duplicada')").bind(r.id).all();
    pagas = q.results || [];
  } catch (e) { console.error("[cancelar] cobranças", mascarar(String(e && e.message || e))); }
  // Só reprocessa o que ainda não foi tratado (sem estorno ou falhou); pendente_manual
  // já está registrado/alertado — repetir o cancelamento não duplica nada.
  const pendentesEstorno = pagas.filter(c => !c.estorno || c.estorno === "falhou");
  const noPrazo = dentroDoPrazoDeEstorno(r.data, Number(r.hora), cfg, agoraMs);
  const deveEstornar = pendentesEstorno.length > 0 &&
    (noPrazo || ["estorno_manual", "devolucao_manual"].includes(r.pagamento_status));

  if (r.status === "cancelada" && !deveEstornar) {
    const pendenteManual = pagas.some(c => c.estorno === "pendente_manual");
    return ok({
      ok: true, repetido: true, cancelada: true, pagamentoStatus: r.pagamento_status,
      estorno: pendenteManual ? "pendente_manual"
        : r.pagamento_status === "estorno_solicitado" || r.pagamento_status === "devolucao_solicitada" || r.pagamento_status === "estorno_concluido" ? "solicitado"
        : r.pagamento_status === "sem_devolucao" || r.pagamento_status === "sinal_retido" ? "nao_coube"
        : pagas.length ? "nao_coube" : "nada_pago",
      mensagem: pendenteManual
        ? "Esta reserva já estava cancelada, com a devolução pendente de estorno manual pela equipe."
        : "Esta reserva já estava cancelada."
    });
  }

  if (!deveEstornar) {
    const novo = pagas.length ? "sem_devolucao" : r.pagamento_status;
    await env.DB.prepare(
      "UPDATE reservas SET status = 'cancelada', pagamento_status = COALESCE(?2, pagamento_status), atualizado_em = ?3 WHERE id = ?1 AND status != 'cancelada'"
    ).bind(r.id, pagas.length ? "sem_devolucao" : r.pagamento_status, agoraISO).run();
    // Links vivos morrem junto com o cancelamento (registro), para não pagar depois.
    await env.DB.prepare(
      "UPDATE cobrancas SET status = 'expirada' WHERE reserva_id = ?1 AND provedor = 'infinitepay' AND status IN ('aguardando','substituida')")
      .bind(r.id).run().catch(() => {});
    return ok({
      ok: true, cancelada: true, pagamentoStatus: novo || r.pagamento_status,
      estorno: pagas.length ? "nao_coube" : "nada_pago",
      mensagem: pagas.length
        ? "Reserva cancelada. Faltam menos de " + horas + " h para a saída: o valor já pago não é devolvido."
        : "Reserva cancelada."
    });
  }

  // Uma só chamada fica com o estorno. A outra, simultânea, vê 0 linhas e não repete.
  // Já cancelada (estorno manual/legado): a trava é por cobrança, para tentar o que falta.
  if (r.status !== "cancelada") {
    const trava = await env.DB.prepare(
      "UPDATE reservas SET pagamento_status = 'estorno_em_andamento', atualizado_em = ?2 " +
      "WHERE id = ?1 AND status != 'cancelada' AND COALESCE(pagamento_status, '') != 'estorno_em_andamento'"
    ).bind(r.id, agoraISO).run();
    if (!trava.meta.changes) {
      const agoraRow = await env.DB.prepare("SELECT status, pagamento_status FROM reservas WHERE id = ?1").bind(r.id).first();
      return ok({
        ok: true, repetido: true, cancelada: !!(agoraRow && agoraRow.status === "cancelada"),
        pagamentoStatus: agoraRow && agoraRow.pagamento_status, estorno: "em_andamento",
        mensagem: "O cancelamento desta reserva já está em andamento."
      });
    }
  }

  let falhas = 0, pendentes = 0, valorSolicitado = 0, valorPendente = 0;
  for (const c of pagas) {
    const res = await processarEstornoCobranca(env, r, c,
      "Cancelamento da reserva " + r.codigo + " até " + horas + " h antes da saída.");
    if (res === "falhou") falhas++;
    else if (res === "pendente_manual" || res === "ja_pendente") { pendentes++; valorPendente += Number(c.valor_centavos); }
    else valorSolicitado += Number(c.valor_centavos);
  }
  await alertarComissaoJaPaga(env, r, "Reserva cancelada com devolução.");
  const status = (falhas || pendentes) ? "estorno_manual" : "estorno_solicitado";
  await env.DB.prepare("UPDATE reservas SET status = 'cancelada', pagamento_status = ?2, atualizado_em = ?3 WHERE id = ?1")
    .bind(r.id, status, agoraISO).run();
  await env.DB.prepare(
    "UPDATE cobrancas SET status = 'expirada' WHERE reserva_id = ?1 AND provedor = 'infinitepay' AND status IN ('aguardando','substituida')")
    .bind(r.id).run().catch(() => {});
  return ok({
    ok: true, cancelada: true,
    estorno: pendentes ? "pendente_manual" : falhas ? "manual" : "solicitado",
    pagamentoStatus: status,
    valorSolicitado: valorSolicitado / 100, valorPendenteEstorno: valorPendente / 100,
    mensagem: pendentes
      ? "Reserva cancelada. A devolução de " + BRL_AVISO(valorPendente) + " será feita pela equipe no provedor de pagamento; você não precisa fazer nada."
      : falhas
        ? "Reserva cancelada, mas o estorno automático não saiu. A equipe foi avisada e vai devolver o valor."
        : "Reserva cancelada. O estorno do valor pago no site foi pedido ao provedor de pagamento."
  });
}

async function cancelarReservaCliente(b, env) {
  const codigo = typeof b.codigo === "string" ? b.codigo.trim().toUpperCase() : "";
  if (!/^TA-[A-Z0-9-]{4,32}$/.test(codigo)) return ok({ ok: false, erros: { codigo: "Informe o código da reserva." } }, 422);
  const telefone = normalizarTelefone(typeof b.telefone === "string" ? b.telefone : "");
  if (!telefone) return ok({ ok: false, erros: { telefone: "Telefone com DDD inválido." } }, 422);
  await garantirEsquemaReservas(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE codigo = ?1").bind(codigo).first();
  if (!r || !telefonesIguais(r.telefone, telefone)) return erro("Não encontramos essa reserva com esse WhatsApp.", 404);
  // 24/11/2026: depois que o voucher foi usado num parceiro, o passeio não pode mais ser cancelado — só remarcado.
  if (r.status !== "cancelada") {
    await garantirEsquemaParceiros(env);
    const usado = await env.DB.prepare("SELECT 1 AS x FROM vouchers_parceiro WHERE reserva_id = ?1 LIMIT 1").bind(r.id).first();
    if (usado) return ok({ ok: false, motivo: "voucher_usado", erro: "O voucher desta reserva já foi usado, então ela não pode ser cancelada. Fale com a equipe no WhatsApp para remarcar." }, 409);
  }
  return cancelarReserva(env, r);
}

/* ---------------- exclusão de cadastros de TESTE (02/12/2026) ----------------
   Para limpar o painel. Só apaga o que nunca envolveu dinheiro: reserva com cobrança paga no Asaas ou
   comissão já paga é recusada (409) e fica como histórico. O aceite dos termos (aceite_termos) é registro
   jurídico imutável e não é apagado. Parceiro só sai se nenhuma reserva ou voucher aponta para ele. */
async function adminExcluirReservaTeste(env, id) {
  await garantirEsquemaReservas(env);
  await garantirEsquemaPagamento(env);
  await garantirEsquemaParceiros(env);
  const r = await env.DB.prepare("SELECT id, codigo FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  const paga = await env.DB.prepare("SELECT 1 FROM cobrancas WHERE reserva_id = ?1 AND status = 'paga' LIMIT 1").bind(id).first();
  if (paga) return erro("Esta reserva tem pagamento online. Não dá para excluir; use cancelar/devolver.", 409);
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_COMISSOES_PAGAS).run();
  const comissao = await env.DB.prepare("SELECT 1 FROM comissoes_pagas WHERE reserva_id = ?1").bind(id).first();
  if (comissao) return erro("A comissão desta reserva já foi paga ao vendedor. Não dá para excluir.", 409);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM cobrancas WHERE reserva_id = ?1").bind(id),
    env.DB.prepare("DELETE FROM vouchers_parceiro WHERE reserva_id = ?1").bind(id),
    env.DB.prepare("DELETE FROM reservas WHERE id = ?1").bind(id)
  ]);
  return ok({ ok: true, codigo: r.codigo });
}

async function adminExcluirParceiroTeste(env, id) {
  await garantirEsquemaReservas(env);
  await garantirEsquemaParceiros(env);
  const p = await env.DB.prepare("SELECT id, codigo, nome, vaga FROM parceiros_indicadores WHERE id = ?1").bind(Number(id)).first();
  if (!p) return erro("Parceiro não encontrado.", 404);
  if (p.vaga) return erro("Cadastro preso à vaga " + p.vaga + " (QR impresso): não se apaga.", 409);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM reservas WHERE indicado_por = ?1 OR barqueiro = ?1").bind(p.codigo).first();
  const v = await env.DB.prepare("SELECT COUNT(*) AS n FROM vouchers_parceiro WHERE parceiro_id = ?1").bind(p.id).first();
  if (Number(n && n.n) || Number(v && v.n))
    return erro("Este parceiro tem " + Number((n && n.n) || 0) + " reserva(s) e " + Number((v && v.n) || 0) + " voucher(s). Exclua as reservas de teste primeiro.", 409);
  await env.DB.prepare("DELETE FROM parceiros_indicadores WHERE id = ?1").bind(p.id).run();
  return ok({ ok: true, nome: p.nome });
}

async function adminCancelarReserva(env, id) {
  await garantirEsquemaReservas(env);
  const r = await env.DB.prepare("SELECT * FROM reservas WHERE id = ?1").bind(id).first();
  if (!r) return erro("Reserva não encontrada.", 404);
  return cancelarReserva(env, r);
}

// Origem de rastreio: lista fixa; "link:<fonte>" só com letras, números, ponto, hífen e sublinhado.
function normalizarOrigem(raw) {
  const s = String(raw || "").toLowerCase();
  if (s.startsWith("instagram")) return "instagram";
  if (s.startsWith("google")) return "google";
  if (s.startsWith("facebook")) return "facebook";
  if (s.startsWith("link:")) {
    const fonte = s.slice(5).replace(/[^a-z0-9._-]/g, "").slice(0, 40);
    return fonte ? "link:" + fonte : "outro";
  }
  if (s === "direto") return "direto";
  return "outro";
}

function montarMensagem(d) {
  const { cfg } = d;
  const linhas = [
    "*Pedido de reserva — Trindade Adventure*",
    "",
    "Código: " + d.codigo,
    "Passeio: " + d.plano.nome,
    "Data: " + d.data.split("-").reverse().join("/"),
    "Horário: " + horaLabel(d.hora) + " — saída " + saidaLabel(d.hora, cfg),
    "Pessoas: " + d.pax + (Number(d.criancas) > 0
      ? " (" + d.adultos + (Number(d.adultos) === 1 ? " pagante" : " pagantes") + ", " +
        d.criancas + (Number(d.criancas) === 1 ? " criança" : " crianças") + " até 12 anos não paga" +
        (Number(d.criancas) === 1 ? "" : "m") +
        (Array.isArray(d.idades) && d.idades.length ? ": " + d.idades.join(", ") + " anos" : "") + ")"
      : ""),
    ...(Number(d.banana) > 0 ? ["Adicional banana boat: " + d.banana + (Number(d.banana) === 1 ? " pessoa" : " pessoas") +
      " × R$ " + BANANA_BOAT_PRECO + " = R$ " + d.banana * BANANA_BOAT_PRECO] : []),
    "Total: R$ " + d.total + (d.voucher ? " (inclui R$ " + d.voucher + " de voucher nos parceiros)" : ""),
    "Pagamento para confirmar (100%): R$ " + d.total + " via Pix",
    "",
    "Nome: " + d.nome,
    "WhatsApp: " + d.telefone
  ];
  if (d.email) linhas.push("E-mail: " + d.email);
  if (d.obs) linhas.push("Observações: " + d.obs);
  linhas.push("", "— controle interno —");
  const orig = d.origem === "outro" && d.comoConheceu ? d.comoConheceu : d.origem;
  linhas.push("Origem: " + orig + (d.origemDetalhe ? " (" + d.origemDetalhe + ")" : ""));
  if (d.igCliente) linhas.push("Instagram do cliente: @" + d.igCliente + (d.seguiu ? " — marcou que segue" : ""));
  linhas.push("", "Aguardo a confirmação da vaga. Obrigado!");
  return linhas.join("\n");
}

/* ------------------------------ eventos de funil ------------------------------ */

async function registrarEvento(b, env, ctx) {
  const tipos = ["visita", "inicio_reserva", "envio_whatsapp"];
  if (typeof b.tipo !== "string" || !tipos.includes(b.tipo)) return erro("Tipo de evento inválido.");

  const codigo = typeof b.reservaCodigo === "string" && /^TA-[A-Z0-9-]{4,32}$/.test(b.reservaCodigo) ? b.reservaCodigo : null;

  // Correção 504 (21/12/2026): métrica de funil não segura a resposta; grava em
  // waitUntil (sem ctx, aguarda como antes). Falha de gravação vai para o log.
  const gravar = env.DB
    .prepare("INSERT INTO eventos (ts, tipo, origem, origem_detalhe, sessao, reserva_codigo) VALUES (?,?,?,?,?,?)")
    .bind(new Date().toISOString(), b.tipo, normalizarOrigem(b.origem), normalizarDetalhe(b.origemDetalhe), normalizarSessao(b.sessao), codigo)
    .run()
    .catch(e => console.error("[evento]", mascarar(e && e.message ? e.message : String(e))));
  if (ctx && ctx.waitUntil) ctx.waitUntil(gravar); else await gravar;

  return ok({ ok: true });
}

/* ------------------------------ parceiros indicadores (cadastro por QR) ------------------------------

   Fluxo: a empresa parceira lê o QR do convite (/parceiro), preenche o cadastro e manda 2 fotos
   (POST /api/parceiros/cadastro). O cadastro cai no painel (aba Parceiros) como "pendente", já com o código
   e o QR próprio dela (/p/<código>) para imprimir em cartões e adesivos. Quando alguém lê esse QR, o
   servidor conta o escaneamento e manda o visitante para /?fonte=parceiro-<código>: o rastreio de origem que
   já existe (reserva + painel "Origem") registra a indicação sem nenhuma mudança na reserva.

   - Convite: se env.CONVITE_PARCEIRO existir, o cadastro só vale com esse valor (vai na URL do QR do convite,
     ?c=…). Sem a variável, o cadastro fica aberto — o limite por IP e a aprovação no painel seguem valendo.
   - Fotos: JPEG ou WebP em data URL, até 330 mil caracteres cada (o navegador reduz a foto antes de enviar).
     Ficam no D1 e só saem pelo painel (/api/admin/parceiros/<id>/foto/<1|2>); nada é público antes de você aprovar.
   - A tabela se cria sozinha; o mesmo SQL está em migracoes/0006_parceiros_indicadores.sql. */
// 25/11/2026: o cadastro oferece só Restaurante, Pousada e Estacionamento (mais Vendedor e Barqueiro, em abas próprias).
// Os tipos antigos continuam aceitos aqui para não quebrar cadastro já feito com eles; no painel caem em "Outros".
const PARCEIRO_TIPOS = ["Pousada", "Restaurante", "Estacionamento", "Banana boat, sofá e stand-up", "Comércio", "Guia / agência", "Outro", "Vendedor", "Barqueiro", "Guia"];
// "Vendedor" (24/11/2026, aba própria no /parceiro): pessoa física que vende os passeios. Uma foto só (foto2 fica
// vazia), responsável = o próprio nome, só QR de indicação (não aceita voucher: o voucher é do balcão de um negócio).
const PARCEIRO_VENDEDOR = "Vendedor";
// Barqueiro (25/11/2026): mesmo formato do Vendedor — pessoa física, uma foto, só QR de indicação e comissão por pessoa.
// Guia (26/11/2026): pessoa física como o Barqueiro, com código de credenciamento obrigatório (gravado no início da descrição).
const PARCEIRO_PESSOAS = ["Vendedor", "Barqueiro", "Guia"];
const ehPessoa = tipo => PARCEIRO_PESSOAS.includes(tipo);
// Comissão de indicação: pessoas e pousada ativa (22/12/2026) e, por decisão do dono em
// 23/12/2026, restaurante parceiro ativo também ganha R$ 10/pessoa pagante indicada que fechar
// passeio (inclusive pela plaquinha /voucher60?parceiro=<código>). Voucher continua outra coisa:
// pousada NÃO aceita voucher; restaurante aceita voucher E ganha comissão de indicação.
const ehComissionado = tipo => ehPessoa(tipo) || tipo === "Pousada" || tipo === "Restaurante";
// Voucher R$ 60 (22/12/2026, achado dos 30 agentes): só parceiro de balcão do voucher resgata.
// Pousada ganha comissão de indicação, mas NÃO aceita voucher; pessoa física também não.
const PARCEIRO_VOUCHER_TIPOS = ["Restaurante", "Estacionamento", "Banana boat, sofá e stand-up", "Comércio"];
const ehParceiroVoucher = tipo => PARCEIRO_VOUCHER_TIPOS.includes(tipo);
// Comissão do vendedor (24/11/2026): R$ 10 por pessoa da reserva que chegou pelo QR/link dele (/p/<código>).
// Vale para vendedor APROVADO; o valor fica gravado na reserva (comissao_valor) no momento do pedido e passa a
// contar quando a reserva fica confirmada (com o pagamento online, logo que o Asaas avisa que o Pix entrou).
// Pago ao vendedor por Pix pela equipe; o painel marca como paga (tabela comissoes_pagas).
const COMISSAO_VENDEDOR_POR_PESSOA = 10;
const SQL_CRIAR_COMISSOES_PAGAS =
  "CREATE TABLE IF NOT EXISTS comissoes_pagas (reserva_id TEXT PRIMARY KEY, parceiro_id INTEGER NOT NULL, " +
  "valor INTEGER NOT NULL, pago_em TEXT NOT NULL)";
// Reserva que gera comissão (pago ou confirmada pela equipe); no-show também, porque o passeio foi pago.
const STATUS_COM_COMISSAO = "('confirmada','nao_compareceu')";
const PARCEIRO_STATUS = ["pendente", "ativo", "recusado"];
const FOTO_PARCEIRO_MAX = 330000;
const SQL_CRIAR_PARCEIROS =
  "CREATE TABLE IF NOT EXISTS parceiros_indicadores (id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT NOT NULL UNIQUE, " +
  "nome TEXT NOT NULL, tipo TEXT NOT NULL, responsavel TEXT NOT NULL, whatsapp TEXT NOT NULL, instagram TEXT NOT NULL DEFAULT '', " +
  "descricao TEXT NOT NULL DEFAULT '', foto1 TEXT NOT NULL, foto2 TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente', " +
  "escaneamentos INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL)";
let tabelaParceirosPronta = false;
// Scans do QR com data/hora (22/12/2026): além do contador agregado, cada leitura vira uma linha
// para o painel mostrar "escaneou hoje e (não) fechou". Migração: migracoes/0010_parceiro_scans.sql.
const SQL_CRIAR_PARCEIRO_SCANS =
  "CREATE TABLE IF NOT EXISTS parceiro_scans (id INTEGER PRIMARY KEY AUTOINCREMENT, codigo TEXT NOT NULL, criado_em TEXT NOT NULL)";
const SQL_CRIAR_IDX_PARCEIRO_SCANS =
  "CREATE INDEX IF NOT EXISTS idx_parceiro_scans_criado ON parceiro_scans (criado_em, codigo)";
const SQL_CRIAR_VOUCHERS =
  "CREATE TABLE IF NOT EXISTS vouchers_parceiro (id INTEGER PRIMARY KEY AUTOINCREMENT, numero TEXT NOT NULL UNIQUE, " +
  "parceiro_id INTEGER NOT NULL, reserva_id TEXT NOT NULL UNIQUE, reserva_codigo TEXT NOT NULL, data_passeio TEXT NOT NULL, " +
  "plano TEXT NOT NULL, pessoas INTEGER NOT NULL, valor INTEGER NOT NULL, criado_em TEXT NOT NULL)";
async function garantirEsquemaParceiros(env) {
  if (!esquemaAutomatico(env)) return; // 21/12/2026: esquema já existe; DDL só com CRIAR_ESQUEMA=1
  if (tabelaParceirosPronta) return;
  await env.DB.prepare(SQL_CRIAR_PARCEIROS).run();
  // Link secreto do painel do parceiro (17/11/2026): só o hash SHA-256 do token fica no banco.
  try { await env.DB.prepare("ALTER TABLE parceiros_indicadores ADD COLUMN token_hash TEXT").run(); }
  catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  await env.DB.prepare(SQL_CRIAR_VOUCHERS).run();
  // Termo de compromisso e chave Pix do repasse (24/11/2026).
  for (const alter of [
    "ALTER TABLE parceiros_indicadores ADD COLUMN pix_chave TEXT",
    "ALTER TABLE parceiros_indicadores ADD COLUMN termo_versao TEXT",
    "ALTER TABLE parceiros_indicadores ADD COLUMN termo_hash TEXT",
    "ALTER TABLE parceiros_indicadores ADD COLUMN termo_aceito_em TEXT",
    "ALTER TABLE parceiros_indicadores ADD COLUMN termo_ip TEXT",
    // Barqueiro (29/11/2026): limite de pessoas por saída e repasse em reais por pessoa, definidos pela equipe.
    "ALTER TABLE parceiros_indicadores ADD COLUMN barco_capacidade INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE parceiros_indicadores ADD COLUMN barco_repasse INTEGER NOT NULL DEFAULT 0",
    // Restaurante (02/12/2026): o que o lugar oferece, marcado com checks (lista de chaves separadas por vírgula).
    "ALTER TABLE parceiros_indicadores ADD COLUMN comodidades TEXT NOT NULL DEFAULT ''",
    // QRs em branco (07/12/2026): número impresso da vaga (V01, P01…). Vazio (NULL) nos cadastros comuns.
    "ALTER TABLE parceiros_indicadores ADD COLUMN vaga TEXT"
  ]) {
    try { await env.DB.prepare(alter).run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_parceiros_vaga ON parceiros_indicadores (vaga) WHERE vaga IS NOT NULL").run();
  await env.DB.prepare(SQL_CRIAR_COMISSOES_PAGAS).run();
  await env.DB.prepare(SQL_CRIAR_PARCEIRO_SCANS).run();
  await env.DB.prepare(SQL_CRIAR_IDX_PARCEIRO_SCANS).run();
  tabelaParceirosPronta = true;
}

// Token do painel do parceiro: 32 bytes aleatórios em hex; no banco vai só o SHA-256.
function tokenDoParceiro() {
  return [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function hashDoToken(t) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(t)));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
const TOKEN_PARCEIRO = /^[0-9a-f]{48}$/;

function codigoDeParceiro() {
  let s = "";
  for (const x of crypto.getRandomValues(new Uint8Array(8))) s += ALFABETO_CODIGO[x & 31];
  return s.toLowerCase();
}
const CODIGO_PARCEIRO = /^[a-z2-7]{8}$/;

function fotoParceiroValida(v) {
  if (typeof v !== "string" || v.length > FOTO_PARCEIRO_MAX) return false;
  // Só JPEG ou WebP (o navegador reencoda por canvas); o começo do conteúdo tem de bater com o tipo declarado.
  return /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+\/]+={0,2}$/.test(v) || /^data:image\/webp;base64,UklGR[A-Za-z0-9+\/]+={0,2}$/.test(v);
}

function validarCadastroParceiro(b) {
  const texto = (v, max) => (typeof v === "string" ? limparLinha(v).slice(0, max) : "");
  const nome = texto(b.nome, 80), responsavel = texto(b.responsavel, 80);
  const tipo = PARCEIRO_TIPOS.includes(b.tipo) ? b.tipo : "";
  const whatsapp = normalizarTelefone(typeof b.whatsapp === "string" ? b.whatsapp : "");
  const insta = typeof b.instagram === "string" ? b.instagram.trim().replace(/^@/, "") : "";
  const vendedor = ehPessoa(tipo);
  // Sem < > em nome/responsável (22/12/2026, item 15): defesa em profundidade contra XSS
  // armazenado — o painel também escapa, mas nome de negócio/pessoa não tem < > legítimo.
  if (/[<>]/.test(nome) || /[<>]/.test(responsavel)) return { erro: "Nome sem os sinais < e >, por favor." };
  if (nome.length < 2) return { erro: vendedor ? "Informe o seu nome completo." : "Informe o nome do seu negócio." };
  if (!vendedor && responsavel.length < 2) return { erro: "Informe o nome do responsável." };
  if (!tipo) return { erro: "Escolha o tipo de negócio." };
  if (!whatsapp) return { erro: "Informe um WhatsApp válido, com DDD." };
  if (insta && !/^[A-Za-z0-9._]{1,30}$/.test(insta)) return { erro: "Instagram: só o usuário, sem espaços (ex.: minhapousada)." };
  let descricao = typeof b.descricao === "string" ? limparTextoLivre(b.descricao).slice(0, 400) : "";
  if (tipo === "Guia") {
    const cred = typeof b.credenciamento === "string" ? b.credenciamento.trim().toUpperCase() : "";
    if (!/^[A-Z0-9][A-Z0-9.\/-]{3,29}$/.test(cred)) return { erro: "Informe o seu código de credenciamento de guia (Cadastur), só letras, números, ponto, barra ou hífen." };
    descricao = ("Credenciamento: " + cred + (descricao ? " · " + descricao : "")).slice(0, 440);
  }
  if (vendedor) {
    if (!fotoParceiroValida(b.foto1)) return { erro: "Envie uma foto sua (JPEG ou WebP, até 240 KB)." };
  } else if (!fotoParceiroValida(b.foto1) || !fotoParceiroValida(b.foto2)) return { erro: "Envie as duas fotos (JPEG ou WebP, até 240 KB cada)." };
  const pix = chavePixValida(b.pix);
  if (!pix) return { erro: ehComissionado(tipo)
    ? "Informe a chave Pix para receber suas comissões (CPF, CNPJ, e-mail, telefone ou chave aleatória)."
    : "Informe a chave Pix para o repasse dos vouchers (CPF, CNPJ, e-mail, telefone ou chave aleatória)." };
  if (b.aceiteTermo !== true || b.termoVersao !== TERMO_PARCEIRO_VERSAO) return { erro: "Para se cadastrar, leia e aceite o Termo de Compromisso do Parceiro." };
  return { v: { nome, responsavel: vendedor ? nome : responsavel, tipo, whatsapp, instagram: insta, descricao, foto1: b.foto1, foto2: vendedor ? "" : b.foto2, pix } };
}

async function cadastrarParceiro(b, env, request) {
  const codigoVaga = typeof b.vaga === "string" && CODIGO_PARCEIRO.test(b.vaga) ? b.vaga : "";
  // O QR da vaga vale como convite (foi a equipe que imprimiu e entregou).
  if (env.CONVITE_PARCEIRO && !codigoVaga && !mesmoSegredo(b.convite, env.CONVITE_PARCEIRO)) return erro("Convite inválido. Peça o QR do convite à equipe.", 403);
  if (typeof b.vaga === "string" && b.vaga && !codigoVaga) return erro("Este QR não é de uma vaga válida.", 422);
  const r = validarCadastroParceiro(b);
  if (r.erro) return erro(r.erro, 422);
  await garantirEsquemaParceiros(env);
  const v = r.v, agora = new Date().toISOString();
  if (codigoVaga) return ocuparVaga(env, request, b, v, codigoVaga, agora);
  // Mesmo WhatsApp + mesmo nome em 24 h = reenvio: devolve o cadastro que já existe, sem criar outro código.
  // 22/12/2026: o reenvio também devolve o link do painel (quem perdeu o link recadastra para recuperar).
  // Como no banco só fica o hash do token, gera um token novo e troca o hash — o link anterior deixa de
  // valer. Só com a MESMA chave Pix do cadastro original: nome+WhatsApp sozinhos não recuperam o painel.
  const igual = await env.DB.prepare(
    "SELECT codigo, tipo, pix_chave FROM parceiros_indicadores WHERE whatsapp = ?1 AND nome = ?2 AND criado_em > ?3 LIMIT 1"
  ).bind(v.whatsapp, v.nome, new Date(Date.now() - 86400000).toISOString()).first();
  if (igual) {
    if (!igual.pix_chave || igual.pix_chave !== v.pix)
      return ok({ ok: true, repetido: true, codigo: igual.codigo, tipo: igual.tipo, nome: v.nome });
    const tokenNovo = tokenDoParceiro();
    await env.DB.prepare("UPDATE parceiros_indicadores SET token_hash = ?1, atualizado_em = ?2 WHERE codigo = ?3")
      .bind(await hashDoToken(tokenNovo), agora, igual.codigo).run();
    return ok({ ok: true, repetido: true, codigo: igual.codigo, token: tokenNovo, tipo: igual.tipo, nome: v.nome });
  }
  const token = tokenDoParceiro(), th = await hashDoToken(token);
  for (let i = 0; i < 5; i++) {
    const codigo = codigoDeParceiro();
    try {
      await env.DB.prepare(
        "INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, instagram, descricao, foto1, foto2, status, escaneamentos, criado_em, atualizado_em, token_hash, " +
        "pix_chave, termo_versao, termo_hash, termo_aceito_em, termo_ip) " +
        "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'pendente', 0, ?10, ?10, ?11, ?12, ?13, ?14, ?10, ?15)"
      ).bind(codigo, v.nome, v.tipo, v.responsavel, v.whatsapp, v.instagram, v.descricao, v.foto1, v.foto2, agora, th,
        v.pix, TERMO_PARCEIRO_VERSAO, await hashTermoParceiro(), (request && request.headers.get("cf-connecting-ip")) || "").run();
      const com = v.tipo === "Restaurante" ? limparComodidades(b.comodidades) : "";
      if (com) await env.DB.prepare("UPDATE parceiros_indicadores SET comodidades = ?1 WHERE codigo = ?2").bind(com, codigo).run();
      // O token sai só nesta resposta (a página mostra o link do painel e os QR codes); no banco fica o hash.
      return ok({ ok: true, codigo, token, tipo: v.tipo, nome: v.nome }, 201);
    } catch (e) {
      if (!/UNIQUE/i.test(String(e && e.message))) throw e; // colisão de código: tenta outro
    }
  }
  return erro(ERRO_GENERICO, 500);
}

/* ------------------------------ QRs em branco (07/12/2026) ------------------------------
   A equipe gera vagas pré-numeradas (V01, V02… para vendedores; P01… para parceiros) com código real, manda os
   QRs para a gráfica e entrega o crachá antes de o vendedor existir. A vaga é uma linha de parceiros_indicadores
   com status 'vaga', nome "Vaga V01" e campos pessoais vazios. /p/<código> de vaga livre leva ao cadastro
   (/parceiro?vaga=<código>); o cadastro por esse link ocupa a MESMA linha (mesmo código, o QR impresso continua
   valendo) e fica pendente. Vaga livre ou com dono ainda não aprovado nunca grava indicação nem comissão. */
const VAGA_PREFIXOS = ["V", "P"];
const VAGAS_POR_CHAMADA = 50;

async function adminGerarVagas(request, env, url) {
  let b; try { b = await request.json(); } catch { return erro("Corpo inválido.", 400); }
  const qtd = Number(b && b.quantidade), prefixo = b && b.prefixo;
  if (!VAGA_PREFIXOS.includes(prefixo)) return erro("Tipo de vaga inválido (use V ou P).", 422);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > VAGAS_POR_CHAMADA) return erro("Quantidade de 1 a " + VAGAS_POR_CHAMADA + " por vez.", 422);
  await garantirEsquemaParceiros(env);
  const { results } = await env.DB.prepare("SELECT vaga FROM parceiros_indicadores WHERE substr(vaga, 1, 1) = ?1").bind(prefixo).all();
  let ultimo = 0;
  for (const x of results || []) { const n = Number(String(x.vaga).slice(1)); if (Number.isInteger(n) && n > ultimo) ultimo = n; }
  const agora = new Date().toISOString(), origem = url.origin, criadas = [];
  for (let i = 1; i <= qtd; i++) {
    const vaga = prefixo + String(ultimo + i).padStart(2, "0");
    let feito = false;
    for (let t = 0; t < 5 && !feito; t++) {
      const codigo = codigoDeParceiro();
      try {
        await env.DB.prepare(
          "INSERT INTO parceiros_indicadores (codigo, nome, tipo, responsavel, whatsapp, instagram, descricao, foto1, foto2, status, escaneamentos, criado_em, atualizado_em, vaga) " +
          "VALUES (?1, ?2, ?3, '', '', '', '', '', '', 'vaga', 0, ?4, ?4, ?5)"
        ).bind(codigo, "Vaga " + vaga, prefixo === "V" ? "Vendedor" : "", agora, vaga).run();
        criadas.push({ vaga, codigo, url: origem + "/p/" + codigo });
        feito = true;
      } catch (e) {
        const m = String(e && e.message);
        if (/vaga/i.test(m) && /UNIQUE/i.test(m)) return erro("Outra geração de vagas aconteceu ao mesmo tempo. Tente de novo.", 409);
        if (!/UNIQUE/i.test(m)) throw e; // colisão de código: sorteia outro
      }
    }
    if (!feito) return erro(ERRO_GENERICO, 500);
  }
  return ok({ ok: true, vagas: criadas }, 201);
}

async function adminListarVagas(env) {
  await garantirEsquemaParceiros(env);
  const { results } = await env.DB.prepare(
    "SELECT id, vaga, codigo, status, CASE WHEN status = 'vaga' THEN '' ELSE nome END AS dono, escaneamentos, criado_em " +
    "FROM parceiros_indicadores WHERE vaga IS NOT NULL ORDER BY substr(vaga, 1, 1), CAST(substr(vaga, 2) AS INTEGER) LIMIT 2000"
  ).all();
  return ok({ ok: true, vagas: (results || []).map(x => ({ ...x, situacao: x.status === "vaga" ? "livre" : x.status === "ativo" ? "ativa" : x.status })) });
}

async function ocuparVaga(env, request, b, v, codigo, agora) {
  const token = tokenDoParceiro(), th = await hashDoToken(token);
  const com = v.tipo === "Restaurante" ? limparComodidades(b.comodidades) : "";
  // Só ocupa se a vaga ainda estiver livre (atômico: dois cadastros no mesmo QR → só o primeiro entra).
  const r = await env.DB.prepare(
    "UPDATE parceiros_indicadores SET nome = ?2, tipo = ?3, responsavel = ?4, whatsapp = ?5, instagram = ?6, descricao = ?7, foto1 = ?8, foto2 = ?9, " +
    "status = 'pendente', atualizado_em = ?10, token_hash = ?11, pix_chave = ?12, termo_versao = ?13, termo_hash = ?14, termo_aceito_em = ?10, termo_ip = ?15, comodidades = ?16 " +
    "WHERE codigo = ?1 AND status = 'vaga' RETURNING codigo, vaga"
  ).bind(codigo, v.nome, v.tipo, v.responsavel, v.whatsapp, v.instagram, v.descricao, v.foto1, v.foto2, agora, th,
    v.pix, TERMO_PARCEIRO_VERSAO, await hashTermoParceiro(), (request && request.headers.get("cf-connecting-ip")) || "", com).first();
  if (!r) return erro("Este QR já foi usado por outro cadastro. Fale com a equipe da Trindade Adventure.", 409);
  return ok({ ok: true, codigo: r.codigo, token, tipo: v.tipo, nome: v.nome, vaga: r.vaga }, 201);
}

/* Leitura do QR: conta e manda para a home com a fonte do parceiro. Código inexistente ou recusado vai para a
   home sem fonte (nunca um erro na cara de um turista). Se o banco falhar, o turista ainda chega ao site. */
async function irParaParceiro(env, url, codigo, ctx, request) {
  let fonte = "";
  try {
    if (env.DB && CODIGO_PARCEIRO.test(codigo)) {
      await garantirEsquemaParceiros(env);
      // Performance (19/12/2026): o destino depende do status (vaga/ativo/recusado), então
      // a LEITURA continua no caminho; a ESCRITA do escaneamento sai dele (waitUntil) para
      // o turista não esperar a fila do banco. O registro não se perde: waitUntil mantém o
      // worker vivo até a escrita terminar, e sem ctx ela é aguardada como antes.
      const r = await env.DB.prepare(
        "SELECT codigo, status, vaga FROM parceiros_indicadores WHERE codigo = ?1"
      ).bind(codigo).first();
      // Freio anti-flood (22/12/2026, itens 20/504): código do QR é público (impresso) e cada
      // hit gravava 2 escritas no D1 sem teto, inclusive em HEAD. Agora: HEAD nunca grava;
      // mesmo IP+código repetido em 5s conta uma vez (toque duplo/prefetch); teto de
      // 30 scans/min por IP+código e 120/min por IP neste isolate — acima disso o turista
      // continua chegando ao site com a fonte (atribuição da reserva não se perde), só o
      // contador/scan daquele excesso não grava. Freio em memória: nenhuma escrita extra.
      const ip = ipDaRequisicao(request);
      const metodo = request ? request.method : "GET";
      const podeGravar = metodo === "GET"
        && !excedeuLimiteMemoria("qr-scan|" + ip + "|" + codigo, 1, 5)
        && !excedeuLimiteMemoria("qr-min|" + ip + "|" + codigo, 30, 60)
        && !excedeuLimiteMemoria("qr-ip|" + ip, 120, 60);
      if (r && r.status !== "recusado" && podeGravar) {
        const contar = (async () => {
          const quando = new Date().toISOString(); // timestamp do scan, como antes
          try {
            // Contador + linha do scan num batch só (uma ida ao D1, transação única).
            await env.DB.batch([
              env.DB.prepare("UPDATE parceiros_indicadores SET escaneamentos = escaneamentos + 1 WHERE codigo = ?1 AND status <> 'recusado'").bind(codigo),
              env.DB.prepare("INSERT INTO parceiro_scans (codigo, criado_em) VALUES (?1, ?2)").bind(codigo, quando)
            ]);
          } catch (e) {
            // Migração 0010 ausente (ou falha do batch): contador sozinho, como antes —
            // atribuição/comissão nunca dependem da linha do scan.
            console.error("[parceiro-scan]", mascarar(e && e.message ? e.message : String(e)));
            await env.DB.prepare(
              "UPDATE parceiros_indicadores SET escaneamentos = escaneamentos + 1 WHERE codigo = ?1 AND status <> 'recusado'"
            ).bind(codigo).run();
          }
        })().catch(e => console.error("[parceiro-qr]", mascarar(e && e.message ? e.message : String(e))));
        if (ctx && ctx.waitUntil) ctx.waitUntil(contar); else await contar;
      }
      if (r && r.status === "vaga")
        return comHeadersSeguranca(Response.redirect(url.origin + "/parceiro?vaga=" + codigo, 302), { caminho: url.pathname });
      if (r && r.status !== "recusado" && !(r.vaga && r.status !== "ativo")) fonte = "?fonte=parceiro-" + codigo;
    }
  } catch (e) { console.error("[parceiro-qr]", mascarar(e && e.message ? e.message : String(e))); }
  const resp = Response.redirect(url.origin + "/" + fonte, 302);
  return comHeadersSeguranca(resp, { caminho: url.pathname });
}

/* Reserva que chegou pelo QR/link de um parceiro (o site manda o código guardado na visita, "último clique vale").
   Grava quem indicou e, se for vendedor aprovado, a comissão (R$ 10 × pessoas). Código inválido, inexistente ou
   recusado: ignora em silêncio (a reserva nunca falha por causa da indicação). */
async function registrarIndicacao(env, reservaId, codigo, pessoas) {
  if (typeof codigo !== "string" || !CODIGO_PARCEIRO.test(codigo)) return false;
  try {
    await garantirEsquemaParceiros(env);
    // Uma escrita só (22/12/2026, item 20): antes SELECT + UPDATE em fila por reserva.
    // A regra é a mesma de ehComissionado (Vendedor/Barqueiro/Guia/Pousada/Restaurante ativos comissionam
    // R$ 10/pessoa; pendente grava a indicação com comissão 0; recusado/vaga não grava nada).
    const valor = COMISSAO_VENDEDOR_POR_PESSOA * Number(pessoas || 0);
    // 23/12/2026 (ag09): só grava se a reserva ainda NÃO tem indicação (reenvio/duplicado
    // repara a que faltava, nunca troca a já gravada) e devolve se gravou.
    const feito = await env.DB.prepare(
      "UPDATE reservas SET indicado_por = ?1, comissao_valor = CASE WHEN EXISTS (" +
      "SELECT 1 FROM parceiros_indicadores p WHERE p.codigo = ?1 AND p.status = 'ativo' " +
      "AND p.tipo IN ('Vendedor','Barqueiro','Guia','Pousada','Restaurante')) THEN ?2 ELSE 0 END " +
      "WHERE id = ?3 AND (indicado_por IS NULL OR indicado_por = '') AND EXISTS (" +
      "SELECT 1 FROM parceiros_indicadores p WHERE p.codigo = ?1 AND p.status <> 'recusado' " +
      "AND p.status <> 'vaga' AND NOT (p.vaga IS NOT NULL AND p.status <> 'ativo'))"
    ).bind(codigo, valor, reservaId).run();
    return Number(feito.meta.changes || 0) > 0;
  } catch (e) {
    // Erro não some em silêncio: log + alerta gravado para a equipe lançar a indicação à mão.
    console.error("[indicacao]", mascarar(e && e.message ? e.message : String(e)));
    await registrarAlertaPagamento(env, { reservaId, tipo: "indicacao_falhou",
      detalhe: "Falha ao gravar indicação " + codigo + ": " + String(e && e.message || e).slice(0, 200) }).catch(() => {});
    return false;
  }
}

// Comissões de um vendedor: cada reserva indicada com valor, e a situação (aguardando, a receber, paga, cancelada).
async function comissoesDoVendedor(env, codigo) {
  await garantirEsquemaReservas(env);
  const { results } = await env.DB.prepare(
    "SELECT r.id, r.codigo, r.data, r.plano, r.pax, r.status, r.expira_em, r.comissao_valor AS valor, cp.pago_em " +
    "FROM reservas r LEFT JOIN comissoes_pagas cp ON cp.reserva_id = r.id " +
    "WHERE r.indicado_por = ?1 AND r.comissao_valor > 0 ORDER BY r.data DESC, r.criado_em DESC LIMIT 500"
  ).bind(codigo).all();
  const agora = new Date().toISOString();
  const lista = (results || []).map(r => {
    const conta = r.status === "confirmada" || r.status === "nao_compareceu";
    const situacao = r.pago_em ? "paga" : conta ? "a_receber"
      : r.status === "pendente" && !(r.expira_em && r.expira_em <= agora) ? "aguardando" : "cancelada";
    return { reserva: r.codigo, data: r.data, plano: r.plano, pessoas: Number(r.pax), valor: Number(r.valor), situacao, pagoEm: r.pago_em || "" };
  });
  const soma = s => lista.filter(c => c.situacao === s).reduce((a, c) => a + c.valor, 0);
  return { lista, totais: {
    aReceber: soma("a_receber"), pago: soma("paga"), aguardando: soma("aguardando"),
    pessoas: lista.filter(c => c.situacao === "a_receber" || c.situacao === "paga").reduce((a, c) => a + c.pessoas, 0),
    porPessoa: COMISSAO_VENDEDOR_POR_PESSOA
  } };
}

// Painel da equipe: marca como pagas todas as comissões a receber de um vendedor (depois de fazer o Pix).
async function adminPagarComissoes(env, id) {
  await garantirEsquemaParceiros(env);
  await garantirEsquemaReservas(env);
  const p = await env.DB.prepare("SELECT id, codigo, tipo FROM parceiros_indicadores WHERE id = ?1").bind(Number(id)).first();
  if (!p || !ehComissionado(p.tipo)) return erro("Parceiro comissionado não encontrado.", 404);
  const r = await env.DB.prepare(
    "INSERT INTO comissoes_pagas (reserva_id, parceiro_id, valor, pago_em) " +
    "SELECT r.id, ?2, r.comissao_valor, ?3 FROM reservas r WHERE r.indicado_por = ?1 AND r.comissao_valor > 0 " +
    "AND r.status IN " + STATUS_COM_COMISSAO + " AND NOT EXISTS (SELECT 1 FROM comissoes_pagas c WHERE c.reserva_id = r.id)"
  ).bind(p.codigo, p.id, new Date().toISOString()).run();
  return ok({ ok: true, marcadas: Number((r.meta && r.meta.changes) || 0) });
}

async function adminListarParceiros(env) {
  await garantirEsquemaParceiros(env);
  await garantirEsquemaReservas(env);
  const { results } = await env.DB.prepare(
    "SELECT p.id, p.codigo, p.nome, p.tipo, p.responsavel, p.whatsapp, p.instagram, p.descricao, p.status, p.escaneamentos, p.criado_em, p.pix_chave, p.termo_versao, p.termo_aceito_em, p.vaga, " +
    "(SELECT COALESCE(SUM(r.comissao_valor),0) FROM reservas r WHERE r.indicado_por = p.codigo AND r.status IN " + STATUS_COM_COMISSAO + " " +
    "AND NOT EXISTS (SELECT 1 FROM comissoes_pagas c WHERE c.reserva_id = r.id)) AS comissao_a_pagar, " +
    "(SELECT COALESCE(SUM(c.valor),0) FROM comissoes_pagas c WHERE c.parceiro_id = p.id) AS comissao_paga, " +
    "(SELECT COUNT(*) FROM reservas r WHERE r.indicado_por = p.codigo AND r.status IN " + STATUS_COM_COMISSAO + ") AS reservas_indicadas, " +
    "(SELECT COUNT(*) FROM vouchers_parceiro v WHERE v.parceiro_id = p.id) AS vouchers, " +
    "(SELECT COALESCE(SUM(valor),0) FROM vouchers_parceiro v WHERE v.parceiro_id = p.id) AS vouchers_valor, " +
    "p.barco_capacidade, p.barco_repasse, " +
    "(SELECT COALESCE(SUM(r.pax),0) FROM reservas r WHERE r.barqueiro = p.codigo AND r.status IN " + STATUS_COM_COMISSAO + ") AS barco_pessoas, " +
    "(SELECT COALESCE(SUM(r.pax),0) FROM reservas r WHERE r.barqueiro = p.codigo AND r.status = 'confirmada' AND r.data >= ?1) AS barco_proximas " +
    "FROM parceiros_indicadores p WHERE p.status <> 'vaga' ORDER BY CASE p.status WHEN 'pendente' THEN 0 WHEN 'ativo' THEN 1 ELSE 2 END, p.id DESC LIMIT 500"
  ).bind(hojeSP()).all();
  return ok({ ok: true, parceiros: results || [] });
}


/* Visão diária de indicações (22/12/2026): para bater em 2 minutos quem escaneou,
   quem fechou indicado, quanto deve de comissão e quais reservas manuais do dia
   ficaram sem indicação (conferir no mesmo dia). Dia = fuso America/Sao_Paulo;
   criado_em é ISO em UTC, então a janela do dia começa às 03:00 UTC. */
async function adminIndicacoesDia(env, url) {
  await garantirEsquemaParceiros(env);
  await garantirEsquemaReservas(env);
  const pedida = String(url.searchParams.get("data") || "");
  if (pedida && !dataReal(pedida)) return erro("Data inválida. Use uma data real no formato AAAA-MM-DD.", 400);
  const dia = pedida || hojeSP();
  const ini = dia + "T03:00:00.000Z";
  const fim = new Date(Date.parse(ini) + 86400000).toISOString();
  let scans = [], scansDisponivel = true;
  try {
    const r = await env.DB.prepare(
      "SELECT s.codigo, s.criado_em, p.nome, p.tipo, p.status FROM parceiro_scans s " +
      "LEFT JOIN parceiros_indicadores p ON p.codigo = s.codigo " +
      "WHERE s.criado_em >= ?1 AND s.criado_em < ?2 ORDER BY s.criado_em DESC LIMIT 500"
    ).bind(ini, fim).all();
    scans = r.results || [];
  } catch (e) { scansDisponivel = false; } // migração 0010 ainda não aplicada: painel avisa, não quebra
  const indicadas = await env.DB.prepare(
    "SELECT r.codigo, r.criado_em, r.data, r.hora, r.plano, r.pax, r.nome, r.total, r.status, r.canal, " +
    "r.indicado_por, r.comissao_valor, p.nome AS parceiro_nome, p.tipo AS parceiro_tipo, cp.pago_em AS comissao_paga_em " +
    "FROM reservas r LEFT JOIN parceiros_indicadores p ON p.codigo = r.indicado_por " +
    "LEFT JOIN comissoes_pagas cp ON cp.reserva_id = r.id " +
    "WHERE r.indicado_por IS NOT NULL AND r.indicado_por <> '' AND r.criado_em >= ?1 AND r.criado_em < ?2 " +
    "ORDER BY r.criado_em DESC LIMIT 500"
  ).bind(ini, fim).all();
  const manuaisSem = await env.DB.prepare(
    "SELECT codigo, criado_em, data, hora, plano, pax, nome, total, status FROM reservas " +
    "WHERE canal = 'manual' AND (indicado_por IS NULL OR indicado_por = '') " +
    "AND criado_em >= ?1 AND criado_em < ?2 ORDER BY criado_em DESC LIMIT 500"
  ).bind(ini, fim).all();
  const aPagar = await env.DB.prepare(
    "SELECT p.id, p.codigo, p.nome, p.tipo, p.status, COALESCE(SUM(r.comissao_valor),0) AS valor, COUNT(r.id) AS reservas " +
    "FROM reservas r JOIN parceiros_indicadores p ON p.codigo = r.indicado_por " +
    "WHERE r.comissao_valor > 0 AND r.status IN " + STATUS_COM_COMISSAO + " " +
    "AND NOT EXISTS (SELECT 1 FROM comissoes_pagas c WHERE c.reserva_id = r.id) " +
    "GROUP BY p.id ORDER BY valor DESC LIMIT 200"
  ).all();
  const porParceiro = {};
  for (const s of scans) {
    const k = s.codigo;
    porParceiro[k] = porParceiro[k] || { codigo: k, nome: s.nome || k, tipo: s.tipo || "", status: s.status || "", scans: 0, ultimo: s.criado_em };
    porParceiro[k].scans++;
  }
  return ok({ ok: true, data: dia, scansDisponivel, scansTotal: scans.length,
    scansPorParceiro: Object.values(porParceiro).sort((a, b) => b.scans - a.scans),
    reservasIndicadas: indicadas.results || [], manuaisSemIndicacao: manuaisSem.results || [],
    comissaoAPagar: aPagar.results || [] });
}

async function adminAtualizarParceiro(request, env, id) {
  let b; try { b = await request.json(); } catch { return erro("Corpo inválido.", 400); }
  if (!b || !PARCEIRO_STATUS.includes(b.status)) return erro("Status inválido.", 422);
  await garantirEsquemaParceiros(env);
  const atual = await env.DB.prepare("SELECT status FROM parceiros_indicadores WHERE id = ?1").bind(Number(id)).first();
  if (!atual) return erro("Parceiro não encontrado.", 404);
  if (atual.status === "vaga") return erro("Vaga ainda sem dono: só muda quando o vendedor se cadastrar pelo QR dela.", 409);
  const r = await env.DB.prepare("UPDATE parceiros_indicadores SET status = ?1, atualizado_em = ?2 WHERE id = ?3 RETURNING id")
    .bind(b.status, new Date().toISOString(), Number(id)).first();
  return r ? ok({ ok: true }) : erro("Parceiro não encontrado.", 404);
}

/* ------------------------------ barqueiros (29/11/2026) ------------------------------
   Nos passeios de barco o cliente pode escolher o barqueiro (ou "Sem preferência"). Entram na lista os parceiros do
   tipo Barqueiro ATIVOS com limite por saída > 0 (a equipe define no painel). Vagas = limite − pessoas das reservas
   que ocupam vaga naquela data e hora com ele. Repasse = pessoas × barco_repasse, só das reservas confirmadas.
   Para o público sai só código, nome e vagas (WhatsApp e Pix ficam no painel). */
// 22/12/2026: Galhetas e Praia do Sono também são de barco e entram na escolha de
// barqueiro; a lotação é por data+hora, então os três dividem o mesmo barco na saída.
const PLANOS_COM_BARQUEIRO = ["boat", "galhetas", "praia-do-sono"];
async function listarBarqueiros(env, data, hora, agoraISO) {
  await garantirEsquemaParceiros(env);
  await garantirEsquemaReservas(env);
  const { results } = await env.DB.prepare(
    "SELECT p.codigo, p.nome, p.barco_capacidade AS capacidade, " +
    "(SELECT COALESCE(SUM(r.pax),0) FROM reservas r WHERE r.barqueiro = p.codigo AND r.data = ?1 AND r.hora = ?2 AND " + contaNaVaga(3) + ") AS usado " +
    "FROM parceiros_indicadores p WHERE p.tipo = 'Barqueiro' AND p.status = 'ativo' AND p.barco_capacidade > 0 ORDER BY p.nome"
  ).bind(data, hora, agoraISO).all();
  return (results || []).map(x => ({ codigo: x.codigo, nome: x.nome, usado: Number(x.usado || 0),
    vagas: Math.max(0, Number(x.capacidade) - Number(x.usado || 0)) }));
}

// GET /api/barqueiros?data=AAAA-MM-DD&hora=8.5 — público, para a escolha na reserva.
// Validação (22/12/2026, item 22): data real dentro da janela de reservas e hora de saída de
// barco (8.5 ou 11, vindas de PLANOS_COM_BARQUEIRO). Antes aceitava 2026-99-99, data passada,
// hora fracionária 8.37 e até sem hora (Number(null)=0) respondendo 200 com vagas.
async function barqueirosDaSaida(env, url) {
  const data = url.searchParams.get("data"), horaBruta = url.searchParams.get("hora");
  if (!data) return erro("Informe a data no formato AAAA-MM-DD.", 400);
  const erroData = conferirData(data, agoraEmTrindade().data);
  if (erroData) return erro(erroData === "Data inválida." ? "Data inválida. Use o formato AAAA-MM-DD com uma data real." : erroData, 400);
  const horasBarco = [...new Set(PLANOS_COM_BARQUEIRO.flatMap(id => PLANOS[id].horarios || []))].sort((a, b) => a - b);
  const hora = horaBruta != null && /^\d+(\.\d+)?$/.test(horaBruta.trim()) ? Number(horaBruta) : NaN;
  if (!horasBarco.includes(hora))
    return erro("Hora inválida. As saídas de barco são às " + horasBarco.map(h => horaLabel(h)).join(" e às ") + " (hora=" + horasBarco.join(" ou hora=") + ").", 400);
  const lista = await listarBarqueiros(env, data, hora, new Date().toISOString());
  // Público sai só código, nome e vagas (usado é interno, para o teto atômico da reserva).
  return ok({ ok: true, barqueiros: lista.map(({ codigo, nome, vagas }) => ({ codigo, nome, vagas })) });
}

// PATCH /api/admin/parceiros/:id/barco {capacidade, repasse} — limite por saída e repasse por pessoa (reais inteiros).
async function adminBarcoDoBarqueiro(request, env, id) {
  let b; try { b = await request.json(); } catch { return erro("Corpo inválido.", 400); }
  const cap = Number(b && b.capacidade), rep = Number(b && b.repasse);
  if (!Number.isInteger(cap) || cap < 0 || cap > 100) return erro("Limite de pessoas: de 0 a 100.", 422);
  if (!Number.isInteger(rep) || rep < 0 || rep > 2000) return erro("Repasse por pessoa: de R$ 0 a R$ 2.000, sem centavos.", 422);
  await garantirEsquemaParceiros(env);
  const r = await env.DB.prepare("UPDATE parceiros_indicadores SET barco_capacidade = ?1, barco_repasse = ?2, atualizado_em = ?3 WHERE id = ?4 AND tipo = 'Barqueiro' RETURNING id")
    .bind(cap, rep, new Date().toISOString(), Number(id)).first();
  return r ? ok({ ok: true }) : erro("Barqueiro não encontrado.", 404);
}

/* ------------------------------ previsão do tempo (01/12/2026) ------------------------------
   A Open-Meteo passou a responder "The service is overloaded" (503). O navegador agora pede a previsão aqui:
   tenta a Open-Meteo e, se falhar, a MET Norway (api.met.no, gratuita), convertida para o MESMO formato da
   Open-Meteo (current + daily), que é o que o app.js já entende. Fica 15 min no cache da Cloudflare, então
   cada visita não vira uma chamada aos serviços. Coordenadas fixas (Praia do Meio): nada vem do visitante. */
const CLIMA_LAT = -23.35356, CLIMA_LNG = -44.72641, CLIMA_CACHE_S = 900;
const SIMBOLO_WMO = { clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45, lightrain: 61, rain: 63, heavyrain: 65,
  lightrainshowers: 80, rainshowers: 81, heavyrainshowers: 82, lightrainandthunder: 95, rainandthunder: 95, heavyrainandthunder: 95,
  lightrainshowersandthunder: 95, rainshowersandthunder: 95, heavyrainshowersandthunder: 95, drizzle: 51, lightsleet: 66, sleet: 66, snow: 71 };

async function climaOpenMeteo() {
  const u = "https://api.open-meteo.com/v1/forecast?latitude=" + CLIMA_LAT + "&longitude=" + CLIMA_LNG + "&timezone=America%2FSao_Paulo" +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,precipitation,weather_code,wind_speed_10m" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset&forecast_days=2";
  const r = await fetch(u, { signal: AbortSignal.timeout(3000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.current || typeof j.current.temperature_2m !== "number") throw new Error("open-meteo " + r.status);
  return j;
}

async function climaMetNorway() {
  const r = await fetch("https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=" + CLIMA_LAT.toFixed(4) + "&lon=" + CLIMA_LNG.toFixed(4),
    { headers: { "user-agent": "site-clima/1.0" }, signal: AbortSignal.timeout(3000) });
  const j = await r.json().catch(() => null);
  const serie = j && j.properties && Array.isArray(j.properties.timeseries) ? j.properties.timeseries : [];
  if (!r.ok || !serie.length) throw new Error("met.no " + r.status);
  // Hora local de Trindade (UTC−3, sem horário de verão).
  const local = iso => new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 16);
  const agora = serie[0], inst = agora.data.instant.details;
  const prox = (agora.data.next_1_hours || agora.data.next_6_hours || agora.data.next_12_hours || {}).summary || {};
  const sim = String(prox.symbol_code || "");
  const base = sim.replace(/_(day|night|polartwilight)$/, "");
  const horaLocal = Number(local(agora.time).slice(11, 13));
  const hoje = local(agora.time).slice(0, 10);
  const doDia = serie.filter(x => local(x.time).slice(0, 10) === hoje).map(x => x.data);
  const temps = doDia.map(x => x.instant.details.air_temperature).filter(n => typeof n === "number");
  const uvs = doDia.map(x => x.instant.details.ultraviolet_index_clear_sky).filter(n => typeof n === "number");
  const probs = doDia.map(x => ((x.next_1_hours || x.next_6_hours || {}).details || {}).probability_of_precipitation).filter(n => typeof n === "number");
  const num = n => (typeof n === "number" ? Math.round(n * 10) / 10 : null);
  return {
    fonte: "met.no",
    current: {
      time: local(agora.time),
      temperature_2m: num(inst.air_temperature),
      apparent_temperature: num(inst.apparent_air_temperature ?? inst.air_temperature),
      relative_humidity_2m: num(inst.relative_humidity),
      is_day: /_night$/.test(sim) ? 0 : /_day$/.test(sim) ? 1 : (horaLocal >= 6 && horaLocal < 19 ? 1 : 0),
      precipitation: num(((agora.data.next_1_hours || {}).details || {}).precipitation_amount),
      weather_code: SIMBOLO_WMO[base] ?? 3,
      wind_speed_10m: typeof inst.wind_speed === "number" ? Math.round(inst.wind_speed * 3.6) : null // m/s → km/h
    },
    daily: {
      time: [hoje],
      temperature_2m_max: [temps.length ? num(Math.max(...temps)) : null],
      temperature_2m_min: [temps.length ? num(Math.min(...temps)) : null],
      precipitation_probability_max: [probs.length ? Math.round(Math.max(...probs)) : null],
      uv_index_max: [uvs.length ? num(Math.max(...uvs)) : null],
      sunset: [null]
    }
  };
}

async function climaDeTrindade(request, ctx) {
  const chave = new Request("https://cache.trindade.interno/api/clima-v1");
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) { const c = await cache.match(chave); if (c) return c; }
  let dados = null;
  for (const fonte of [climaOpenMeteo, climaMetNorway]) {
    try { dados = await fonte(); break; } catch (e) { console.log("[clima]", String(e && e.message || e).slice(0, 120)); }
  }
  if (!dados) return erro("Previsão indisponível agora.", 503);
  const resp = new Response(JSON.stringify(dados), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=" + CLIMA_CACHE_S } });
  if (cache) { const p = cache.put(chave, resp.clone()); if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p; }
  return resp;
}

async function adminFotoParceiro(env, id, n, request) {
  await garantirEsquemaParceiros(env);
  // Performance (19/12/2026): busca só a foto pedida (antes vinham as duas, até 240 KB
  // cada em base64) e devolve ETag + cache privado para o navegador reusar a foto.
  const coluna = n === "1" ? "foto1" : n === "2" ? "foto2" : null;
  if (!coluna) return erro("Foto não encontrada.", 404);
  const r = await env.DB.prepare("SELECT " + coluna + " AS foto FROM parceiros_indicadores WHERE id = ?1").bind(Number(id)).first();
  return respostaDaFoto(r && r.foto, request);
}

async function respostaDaFoto(f, request) {
  const m = typeof f === "string" && /^data:(image\/(?:jpeg|webp));base64,(.+)$/.exec(f);
  if (!m) return erro("Foto não encontrada.", 404);
  const etag = '"' + (await hashTexto(f)).slice(0, 32) + '"';
  const headersFoto = { "content-type": m[1], "cache-control": "private, max-age=86400", etag, "x-content-type-options": "nosniff" };
  if (request && request.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers: headersFoto });
  const bin = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  return new Response(bin, { headers: headersFoto });
}


/* ------------------------------ termo de compromisso do parceiro (24/11/2026) ------------------------------
   Fonte única do texto: a página /parceiro mostra o que vem de GET /api/parceiros/termo e o cadastro só vale com
   aceiteTermo === true e termoVersao igual à versão atual. No banco ficam a versão, o SHA-256 do texto aceito, a hora
   e o IP. Mudou o texto? Troque TERMO_PARCEIRO_VERSAO (o aceite antigo continua registrado com o hash antigo).
   PROVISÓRIO: texto escrito a partir das regras combinadas com o Lucas; revisar com advogado antes de valer de vez. */
const TERMO_PARCEIRO_VERSAO = "parceiro-v4"; // v4 (23/12/2026): restaurante também ganha comissão de indicação de R$ 10/pessoa, além do repasse do voucher
const TERMO_PARCEIRO = {
  titulo: "Termo de Compromisso do Parceiro — Trindade Adventure",
  secoes: [
    ["1. O que é esta parceria", "Ao se cadastrar, sem custo, o parceiro passa a indicar clientes pelo seu QR Code de indicação. Restaurante, quiosque, banca, estacionamento, comércio e banana boat também aceitam o voucher dos passeios Trindade Adventure e Trindade Boat. Pousada parceira só indica: o voucher não vale em pousadas e a pousada não recebe QR Code de voucher. Vendedor, barqueiro e guia também só indicam. A parceria só começa a valer depois que a Trindade Adventure aprovar o cadastro."],
    ["2. Como o voucher funciona", "Vale só para os parceiros do voucher (restaurante, quiosque, banca, estacionamento, comércio e banana boat) e só nos passeios Trindade Adventure e Trindade Boat. O voucher vale R$ 60 por pessoa pagante da reserva e é usado no dia do passeio. O cliente lê o QR Code do voucher no balcão, digita o código da reserva e recebe um número de voucher (ex.: V-ABC123), que deve ser conferido pelo parceiro antes de aceitar. O voucher é usado uma única vez, só no parceiro em que foi confirmado, e não é trocado por dinheiro nem dá troco. Se o consumo passar do valor do voucher, a diferença é paga pelo cliente diretamente ao parceiro."],
    ["3. Repasse ao parceiro", "A Trindade Adventure repassa ao parceiro do voucher o valor dos vouchers confirmados no seu QR Code. O repasse é feito todos os dias, a partir das 19h, referente aos vouchers do dia, por Pix na chave informada no cadastro. O painel do parceiro mostra cada voucher (número, data, reserva, pessoas e valor) e é a base do repasse."],
    ["4. Conferência e contestação", "O parceiro confere os vouchers no seu painel. Qualquer divergência deve ser informada à Trindade Adventure pelo WhatsApp em até 7 dias da data do voucher; depois desse prazo, os valores repassados são considerados conferidos. Voucher sem número válido no painel não é repassado."],
    ["5. Compromissos do parceiro", "Atender os clientes da Trindade Adventure com a mesma qualidade dos demais; manter corretos os dados do cadastro, inclusive a chave Pix; avisar a equipe se parar de aceitar o voucher (parceiro do voucher), mudar de endereço ou fechar; e não cobrar taxa extra de quem usa o voucher."],
    ["6. Indicação pelo QR Code e comissão", "O QR Code de indicação leva o cliente ao site da Trindade Adventure com a marca do parceiro. As leituras aparecem no painel do parceiro. Restaurante, pousada, vendedor, barqueiro e guia aprovados ganham comissão de R$ 10 por pessoa indicada que fechar um passeio pelo seu QR Code, paga por Pix na chave do cadastro depois que o passeio é pago. O painel mostra as indicações, o valor a receber e o já recebido. Restaurante também ganha pelo repasse dos vouchers (seção 3); os demais parceiros do voucher ganham só pelo repasse dos vouchers, sem comissão de indicação."],
    ["7. Fotos e informações", "O parceiro declara que as fotos e informações enviadas são dele ou que tem autorização para usá-las, e autoriza a Trindade Adventure a mostrá-las nas páginas de parceiros da Trindade Adventure e nos canais da empresa enquanto durar a parceria."],
    ["8. Dados pessoais", "Os dados do cadastro (nome, responsável, WhatsApp, Instagram, chave Pix e fotos) são usados só para a parceria, o repasse e o contato, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018). O parceiro pode pedir correção ou exclusão pelo WhatsApp."],
    ["9. Encerramento", "Qualquer das partes pode encerrar a parceria a qualquer momento, avisando a outra pelo WhatsApp. Os vouchers já confirmados e as comissões já geradas até o encerramento continuam sendo pagos."],
    ["10. Foro", "Fica eleito o foro da Comarca de Paraty/RJ para resolver qualquer questão deste termo."]
  ]
};
let termoParceiroHash = null;
async function hashTermoParceiro() {
  if (!termoParceiroHash) termoParceiroHash = await hashTexto(TERMO_PARCEIRO_VERSAO + "\n" + TERMO_PARCEIRO.titulo + "\n" + TERMO_PARCEIRO.secoes.map(x => x.join("\n")).join("\n"));
  return termoParceiroHash;
}
async function termoDoParceiro() {
  return ok({ ok: true, versao: TERMO_PARCEIRO_VERSAO, hash: await hashTermoParceiro(), titulo: TERMO_PARCEIRO.titulo, secoes: TERMO_PARCEIRO.secoes });
}
// Chave Pix: CPF/CNPJ (só dígitos), e-mail, telefone (+55…) ou chave aleatória (UUID).
function chavePixValida(v) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > 77) return null;
  const d = s.replace(/\D/g, "");
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return s.toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return s.toLowerCase();
  if (/^[\d.\-\/\s]+$/.test(s) && (d.length === 11 || d.length === 14)) return d;
  if (/^\+?[\d\s()\-]+$/.test(s) && d.length >= 10 && d.length <= 13) return "+" + (d.startsWith("55") ? d : "55" + d);
  return null;
}

/* ------------------------------ voucher no parceiro (17/11/2026) ------------------------------

   Parceiro do voucher tem dois QR Codes: o de indicação (/p/<código>, leva ao site) e o de VOUCHER
   (/v/<código>), que fica no balcão do restaurante ou do parceiro do voucher (nunca em pousada: pousada
   só indica e ganha comissão). No dia do passeio, o turista lê o QR do voucher, vê as
   fotos e os dados do parceiro, digita o código da reserva e confirma: sai um número de voucher (V-XXXXXX),
   que ele mostra no caixa. Regras (decisão do Lucas, 17/11/2026):
   - o parceiro precisa estar APROVADO (ativo) no painel; pendente mostra a página mas não aceita voucher;
   - a reserva precisa existir, estar CONFIRMADA, ser de passeio com voucher (Adventure ou Boat) e ser de HOJE
     (fuso de Trindade);
   - um voucher por reserva (todos os pagantes juntos: valor = voucher gravado na reserva). Repetir o pedido
     devolve o mesmo número; a reserva não pode usar o voucher em outro parceiro.
   O parceiro acompanha os números no painel dele (/painel-parceiro#t=<token>), e a equipe, na aba Parceiros. */
function codigoReservaNormalizado(v) {
  const s = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  // Reserva do site: TA-XXXX-XXXX (8 caracteres base32; aceita sem o TA e sem os hífens, como antes).
  const m = /^(?:TA)?([A-Z2-7]{4})([A-Z2-7]{4})$/.exec(s);
  if (m) return "TA-" + m[1] + "-" + m[2];
  // Reserva manual do painel: código sequencial TA-1001 (22/12/2026). Exige o TA e 4 a 6 dígitos
  // sem zero à esquerda — número solto não vira código, para não afrouxar a conferência.
  const manual = /^TA([1-9][0-9]{3,5})$/.exec(s);
  return manual ? "TA-" + manual[1] : null;
}
function numeroDeVoucher() {
  let s = "";
  for (const x of crypto.getRandomValues(new Uint8Array(6))) s += ALFABETO_CODIGO[x & 31];
  return "V-" + s;
}

/* D1 Sessions API (02/12/2026): leitura de EXIBIÇÃO (vitrine e ficha pública do parceiro) pode ir para uma réplica
   de leitura quando o Lucas ligar a réplica no D1; o bookmark da sessão viaja em x-d1-bookmark (o navegador pode
   devolvê-lo e a sessão continua de onde parou). Sem réplica ligada, ou sem withSession, o comportamento é o de
   sempre (tudo no primário). NUNCA usar para vaga/disponibilidade, reserva, pagamento, painel, QR de indicação
   nem voucher: essas leituras e todas as escritas ficam em env.DB (primário). */
function dbDeExibicao(env, request) {
  const db = env.DB;
  if (!db || typeof db.withSession !== "function") return { db, sessao: null };
  const marca = request && request.headers.get("x-d1-bookmark");
  try {
    const sessao = db.withSession(marca && /^[A-Za-z0-9._-]{8,200}$/.test(marca) ? marca : "first-unconstrained");
    return { db: sessao, sessao };
  } catch (e) {
    return { db, sessao: null };
  }
}
function comBookmark(resp, sessao) {
  try { const b = sessao && sessao.getBookmark(); if (b) resp.headers.set("x-d1-bookmark", b); } catch (e) { /* sem bookmark */ }
  return resp;
}

/* Grafia de exibição do parceiro (22/12/2026): corrige só na tela textos já cadastrados com
   erro conhecido; o dado gravado no banco não muda (a correção definitiva é no cadastro). */
function nomeParceiroExibicao(nome) {
  return String(nome || "")
    .replace(/Hambúrgueria/gi, "Hamburgueria")
    .replace(/\bNa chapa\b/g, "Na Chapa")
    .trim();
}
function descricaoParceiroExibicao(descricao) {
  let d = String(descricao || "").trim();
  d = d.replace(/^O Teimoso \| Trindade – RJ\s*/i, ""); // cabeçalho duplicado: o cartão já traz o nome
  d = d.replace(/Praia dos Ranchos/g, "Praia do Rancho")
       .replace(/\ba beira mar\b/gi, "à beira-mar")
       .replace(/\bdrinks\b/gi, "drinques")
       .replace(/grupos, familiar e casais/gi, "grupos, famílias e casais")
       .replace(/Hambúrgueres artesanais Qualidade de excelência/gi, "Hambúrgueres artesanais. Qualidade de excelência")
       .replace(/para maior agrado do cliente proporciona maior comodidade/gi, "proporciona maior comodidade ao cliente");
  if (d && !/[.!?…]$/.test(d)) d += ".";
  return d;
}

async function parceiroPublico(env, url, request) {
  const codigo = url.searchParams.get("c") || "";
  if (!CODIGO_PARCEIRO.test(codigo)) return erro("Parceiro não encontrado.", 404);
  await garantirEsquemaParceiros(env);
  const { db, sessao } = dbDeExibicao(env, request);
  const p = await db.prepare("SELECT nome, tipo, instagram, descricao, status FROM parceiros_indicadores WHERE codigo = ?1").bind(codigo).first();
  // Só parceiro ATIVO aparece para o público (22/12/2026, item 22): pendente expunha
  // nome/tipo/instagram/descrição antes da aprovação, contra vitrine e foto pública.
  if (!p || p.status !== "ativo" || !ehParceiroVoucher(p.tipo)) return erro("Parceiro não encontrado.", 404);
  return comBookmark(ok({ ok: true, nome: nomeParceiroExibicao(p.nome), tipo: p.tipo, instagram: p.instagram, descricao: descricaoParceiroExibicao(p.descricao), ativo: true }), sessao);
}

/* GET /api/parceiro?codigo=<código> (auditoria 25/11, P0.1): o app.js confere ?parceiro=<código> aqui antes
   de guardar a indicação. Antes esta rota não existia (404 para todo código). Aceita só parceiro APROVADO
   (estabelecimento ou pessoa) e devolve o mínimo: nome e validade. Falha de banco = 404 (nunca derruba a página). */
async function parceiroPorCodigo(env, url) {
  const codigo = String(url.searchParams.get("codigo") || url.searchParams.get("c") || "").trim().toLowerCase();
  if (!CODIGO_PARCEIRO.test(codigo)) return erro("Parceiro não encontrado.", 404);
  try {
    await garantirEsquemaParceiros(env);
    const p = await env.DB.prepare("SELECT nome, status FROM parceiros_indicadores WHERE codigo = ?1").bind(codigo).first();
    if (!p || p.status === "recusado" || p.status === "vaga") return erro("Parceiro não encontrado.", 404);
    // 23/12/2026 (ag09): validar=1 confirma existência de parceiro PENDENTE (sem nome)
    // para o front não apagar atribuição válida com ?parceiro= forjado, sem perder a
    // indicação de quem ainda aguarda aprovação (registrarIndicacao grava pendente, comissão 0).
    if (p.status !== "ativo") {
      if (url.searchParams.get("validar") === "1") return ok({ ok: true, codigo, pendente: true, validadeDias: 30 });
      return erro("Parceiro não encontrado.", 404);
    }
    return ok({ ok: true, codigo, nome: p.nome, validadeDias: 30 });
  } catch (e) {
    console.error("[parceiro]", mascarar(e && e.message ? e.message : String(e)));
    return erro("Parceiro não encontrado.", 404);
  }
}

// Fotos do parceiro na página do voucher: só de parceiro aprovado (pendente ainda não aparece para o público).
/* GET /api/parceiros/vitrine (25/11/2026): parceiros APROVADOS para as páginas públicas /parceiros e
   /banana-sofa-stand-up. Só nome, categoria, descrição, Instagram e as fotos (termo do parceiro, seção 7).
   WhatsApp, responsável e chave Pix NÃO saem (seção 8: só para a parceria). Pessoas (vendedor, barqueiro) ficam de fora. */
const VITRINE_TIPOS = ["Pousada", "Restaurante", "Estacionamento", "Banana boat, sofá e stand-up", "Comércio"]; // 26/11: Comércio entra (bancas, quiosques)
async function vitrineParceiros(env, request) {
  await garantirEsquemaParceiros(env);
  const { db, sessao } = dbDeExibicao(env, request);
  const { results } = await db.prepare(
    "SELECT codigo, nome, tipo, descricao, instagram, comodidades, (foto2 != '') AS tem2 FROM parceiros_indicadores " +
    "WHERE status = 'ativo' AND tipo IN (?1, ?2, ?3, ?4, ?5) ORDER BY nome COLLATE NOCASE"
  ).bind(...VITRINE_TIPOS).all();
  const parceiros = (results || []).map(r => ({
    codigo: r.codigo, nome: nomeParceiroExibicao(r.nome), tipo: r.tipo, descricao: descricaoParceiroExibicao(r.descricao), instagram: r.instagram || "",
    comodidades: r.tipo === "Restaurante" ? listaComodidades(r.comodidades) : [],
    fotos: ["/api/parceiros/publico/foto?c=" + r.codigo + "&n=1"].concat(r.tem2 ? ["/api/parceiros/publico/foto?c=" + r.codigo + "&n=2"] : [])
  }));
  const resp = ok({ ok: true, parceiros });
  resp.headers.set("cache-control", "public, max-age=300");
  return comBookmark(resp, sessao);
}

async function fotoPublicaParceiro(env, url, request) {
  const codigo = url.searchParams.get("c") || "", n = url.searchParams.get("n");
  if (!CODIGO_PARCEIRO.test(codigo) || (n !== "1" && n !== "2")) return erro("Foto não encontrada.", 404);
  await garantirEsquemaParceiros(env);
  // Correção 504 (21/12/2026, 2ª parte): uma consulta só (antes eram duas em fila:
  // id pelo código, depois a foto pelo id), e o If-None-Match do navegador passa a
  // valer aqui também (304 sem baixar a foto de novo). Só parceiro ativo, como antes.
  const coluna = n === "1" ? "foto1" : "foto2";
  const r = await env.DB.prepare("SELECT " + coluna + " AS foto FROM parceiros_indicadores WHERE codigo = ?1 AND status = 'ativo'").bind(codigo).first();
  if (!r) return erro("Foto não encontrada.", 404);
  const resp = await respostaDaFoto(r.foto, request);
  if (resp.status === 200 || resp.status === 304) resp.headers.set("cache-control", "public, max-age=600");
  return resp;
}

async function usarVoucher(b, env) {
  const codigoParceiro = typeof b.parceiro === "string" ? b.parceiro : "";
  const codReserva = codigoReservaNormalizado(b.reserva);
  if (!CODIGO_PARCEIRO.test(codigoParceiro)) return erro("Parceiro não encontrado.", 404);
  if (!codReserva) return erro("Digite o código da reserva como está na confirmação (ex.: TA-ABCD-EFGH ou TA-1001).", 422);
  await garantirEsquemaParceiros(env);
  const p = await env.DB.prepare("SELECT id, nome, tipo, status FROM parceiros_indicadores WHERE codigo = ?1").bind(codigoParceiro).first();
  if (!p || p.status === "recusado" || p.status === "vaga") return erro("Parceiro não encontrado.", 404);
  if (!ehParceiroVoucher(p.tipo)) return erro("Este parceiro não aceita o voucher. O voucher vale nos restaurantes e demais parceiros do voucher.", 422);
  if (p.status !== "ativo") return erro("Este parceiro ainda está em aprovação pela Trindade Adventure.", 409);
  const r = await env.DB.prepare("SELECT id, codigo, plano, data, status, pax, adultos, voucher FROM reservas WHERE codigo = ?1").bind(codReserva).first();
  if (!r) return erro("Não encontramos essa reserva. Confira o código da confirmação.", 404);
  const ja = await env.DB.prepare(
    "SELECT v.numero, v.pessoas, v.valor, v.criado_em, p.nome AS parceiro, v.parceiro_id FROM vouchers_parceiro v JOIN parceiros_indicadores p ON p.id = v.parceiro_id WHERE v.reserva_id = ?1"
  ).bind(r.id).first();
  if (ja) {
    if (ja.parceiro_id !== p.id) return erro("O voucher desta reserva já foi usado em " + nomeParceiroExibicao(ja.parceiro) + ".", 409);
    return ok({ ok: true, repetido: true, numero: ja.numero, pessoas: ja.pessoas, valor: ja.valor, parceiro: nomeParceiroExibicao(p.nome), criadoEm: ja.criado_em });
  }
  if (!(Number(r.voucher) > 0)) return erro("Esta reserva não tem voucher (o voucher vem com o Trindade Adventure e o Trindade Boat).", 422);
  if (r.status !== "confirmada") return erro("A reserva ainda não está confirmada (pagamento não concluído).", 409);
  const hoje = agoraEmTrindade().data;
  if (r.data !== hoje) return erro("O voucher vale no dia do passeio (" + r.data.split("-").reverse().join("/") + ").", 409);
  const pessoas = Number(r.adultos != null ? r.adultos : r.pax), valor = Number(r.voucher), agora = new Date().toISOString();
  for (let i = 0; i < 5; i++) {
    const numero = numeroDeVoucher();
    try {
      await env.DB.prepare(
        "INSERT INTO vouchers_parceiro (numero, parceiro_id, reserva_id, reserva_codigo, data_passeio, plano, pessoas, valor, criado_em) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)"
      ).bind(numero, p.id, r.id, r.codigo, r.data, r.plano, pessoas, valor, agora).run();
      return ok({ ok: true, numero, pessoas, valor, parceiro: nomeParceiroExibicao(p.nome), criadoEm: agora }, 201);
    } catch (e) {
      const m = String(e && e.message);
      if (/reserva_id/i.test(m)) return usarVoucher(b, env);   // duas confirmações ao mesmo tempo: devolve a que ficou
      if (!/UNIQUE/i.test(m)) throw e;                          // colisão do número: tenta outro
    }
  }
  return erro(ERRO_GENERICO, 500);
}

/* ---------------- comodidades do restaurante (02/12/2026) ----------------
   O restaurante marca com checks o que oferece. Só chaves desta lista entram no banco. */
const COMODIDADES = { pe_na_areia: "Pé na areia", cadeira_guarda_sol: "Cadeira e guarda-sol", musica_ao_vivo: "Música ao vivo", banheiro: "Banheiro", estacionamento: "Estacionamento" };
function limparComodidades(lista) {
  if (!Array.isArray(lista)) return "";
  return Object.keys(COMODIDADES).filter(k => lista.includes(k)).join(",");
}
const listaComodidades = txt => String(txt || "").split(",").filter(k => COMODIDADES[k]);

// POST /api/parceiro/comodidades {comodidades: [...]} — o próprio restaurante atualiza pelo painel dele (token no header).
async function comodidadesDoParceiro(request, b, env) {
  const t = (request.headers.get("x-parceiro-token") || "").trim().toLowerCase();
  if (!TOKEN_PARCEIRO.test(t)) return erro("Link do painel inválido.", 403);
  await garantirEsquemaParceiros(env);
  const p = await env.DB.prepare("SELECT id, tipo FROM parceiros_indicadores WHERE token_hash = ?1").bind(await hashDoToken(t)).first();
  if (!p) return erro("Link do painel inválido ou trocado. Peça um novo à Trindade Adventure.", 403);
  if (p.tipo !== "Restaurante") return erro("Só restaurantes marcam estes itens.", 422);
  const com = limparComodidades(b && b.comodidades);
  await env.DB.prepare("UPDATE parceiros_indicadores SET comodidades = ?1, atualizado_em = ?2 WHERE id = ?3").bind(com, new Date().toISOString(), p.id).run();
  return ok({ ok: true, comodidades: listaComodidades(com) });
}

/* ---------------- custos da operação e relatório (02/12/2026) ----------------
   Custos lançados pela equipe (tabela custos_operacao) + custos que saem sozinhos das reservas:
   comissão dos vendedores (reservas.comissao_valor) e repasse dos barqueiros (pessoas × repasse por pessoa).
   Tudo pela DATA DO PASSEIO, para o relatório bater receita e custo do mesmo dia. Valores em centavos no banco. */
const CATEGORIAS_CUSTO = {
  "Equipe": ["Guias", "Diárias", "Salários", "Alimentação", "Outros da equipe"],
  "Fixos e marketing": ["Equipamentos", "Anúncios", "Site e sistemas", "Taxas", "Impostos", "Outros fixos"],
  "Repasses e comissões": ["Repasse avulso", "Comissão avulsa"]
};
const SQL_CRIAR_CUSTOS = "CREATE TABLE IF NOT EXISTS custos_operacao (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL, grupo TEXT NOT NULL, " +
  "categoria TEXT NOT NULL, descricao TEXT NOT NULL DEFAULT '', valor_centavos INTEGER NOT NULL, criado_em TEXT NOT NULL, criado_por TEXT NOT NULL DEFAULT '')";
function periodoDoPedido(url) {
  const hoje = hojeSP();
  const de = ehISO(url.searchParams.get("de")) ? url.searchParams.get("de") : hoje.slice(0, 8) + "01";
  const ate = ehISO(url.searchParams.get("ate")) ? url.searchParams.get("ate") : hoje;
  return de <= ate ? { de, ate } : { de: ate, ate: de };
}
async function custosAutomaticos(env, de, ate) {
  await garantirEsquemaReservas(env);
  await garantirEsquemaParceiros(env);
  const [com, rep] = await Promise.all([
    env.DB.prepare("SELECT r.data, r.codigo, r.comissao_valor AS valor, p.nome FROM reservas r LEFT JOIN parceiros_indicadores p ON p.codigo = r.indicado_por  WHERE r.comissao_valor > 0 AND r.status IN ('confirmada','nao_compareceu') AND r.data >= ?1 AND r.data <= ?2").bind(de, ate).all(),
    env.DB.prepare("SELECT r.data, r.codigo, r.pax * p.barco_repasse AS valor, p.nome FROM reservas r JOIN parceiros_indicadores p ON p.codigo = r.barqueiro  WHERE p.barco_repasse > 0 AND r.status IN ('confirmada','nao_compareceu') AND r.data >= ?1 AND r.data <= ?2").bind(de, ate).all()
  ]);
  return [
    ...(com.results || []).map(x => ({ auto: true, data: x.data, grupo: "Repasses e comissões", categoria: "Comissão de vendedor", descricao: (x.nome || "vendedor") + " · " + x.codigo, valor: Number(x.valor) })),
    ...(rep.results || []).map(x => ({ auto: true, data: x.data, grupo: "Repasses e comissões", categoria: "Repasse de barqueiro", descricao: (x.nome || "barqueiro") + " · " + x.codigo, valor: Number(x.valor) }))
  ];
}
async function adminListarCustos(env, url) {
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_CUSTOS).run();
  const { de, ate } = periodoDoPedido(url);
  const { results } = await env.DB.prepare("SELECT id, data, grupo, categoria, descricao, valor_centavos, criado_por FROM custos_operacao WHERE data >= ?1 AND data <= ?2 ORDER BY data DESC, id DESC").bind(de, ate).all();
  const manuais = (results || []).map(x => ({ id: x.id, auto: false, data: x.data, grupo: x.grupo, categoria: x.categoria, descricao: x.descricao, valor: x.valor_centavos / 100, criado_por: x.criado_por }));
  const autos = await custosAutomaticos(env, de, ate);
  return ok({ ok: true, de, ate, categorias: CATEGORIAS_CUSTO, custos: [...manuais, ...autos].sort((a, b) => b.data.localeCompare(a.data)) });
}
async function adminCriarCusto(request, env, auth) {
  let b; try { b = await request.json(); } catch { return erro("Corpo inválido."); }
  const grupo = String((b && b.grupo) || ""), categoria = String((b && b.categoria) || "");
  if (!CATEGORIAS_CUSTO[grupo] || !CATEGORIAS_CUSTO[grupo].includes(categoria)) return erro("Escolha a categoria do custo.", 422);
  if (!dataReal(b.data)) return erro("Data inválida. Use uma data real no formato AAAA-MM-DD.", 422);
  const valor = Math.round(Number(String(b.valor).replace(",", ".")) * 100);
  if (!Number.isFinite(valor) || valor <= 0 || valor > 100000000) return erro("Valor inválido.", 422);
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_CUSTOS).run();
  const r = await env.DB.prepare("INSERT INTO custos_operacao (data, grupo, categoria, descricao, valor_centavos, criado_em, criado_por) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id")
    .bind(b.data, grupo, categoria, String(b.descricao || "").slice(0, 200), valor, new Date().toISOString(), String((auth && auth.email) || "").slice(0, 80)).first();
  return ok({ ok: true, id: r.id }, 201);
}
async function adminRemoverCusto(env, id) {
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_CUSTOS).run();
  const r = await env.DB.prepare("DELETE FROM custos_operacao WHERE id = ?1 RETURNING id").bind(Number(id)).first();
  return r ? ok({ ok: true }) : erro("Custo não encontrado.", 404);
}
// GET /api/admin/relatorio?de=&ate= — receita (passeios realizados/confirmados no período), custos e resultado.
async function adminRelatorio(env, url) {
  await garantirEsquemaReservas(env);
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_CUSTOS).run();
  const { de, ate } = periodoDoPedido(url);
  const [porPlano, porDia, status, manuais] = await Promise.all([
    env.DB.prepare("SELECT plano, COUNT(*) AS reservas, COALESCE(SUM(pax),0) AS pessoas, COALESCE(SUM(total),0) AS receita FROM reservas WHERE status IN ('confirmada','nao_compareceu') AND data >= ?1 AND data <= ?2 GROUP BY plano ORDER BY receita DESC").bind(de, ate).all(),
    env.DB.prepare("SELECT data, COALESCE(SUM(total),0) AS receita, COALESCE(SUM(pax),0) AS pessoas FROM reservas WHERE status IN ('confirmada','nao_compareceu') AND data >= ?1 AND data <= ?2 GROUP BY data ORDER BY data").bind(de, ate).all(),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM reservas WHERE data >= ?1 AND data <= ?2 GROUP BY status").bind(de, ate).all(),
    env.DB.prepare("SELECT grupo, categoria, COALESCE(SUM(valor_centavos),0) AS centavos FROM custos_operacao WHERE data >= ?1 AND data <= ?2 GROUP BY grupo, categoria").bind(de, ate).all()
  ]);
  const autos = await custosAutomaticos(env, de, ate);
  const custos = {};
  for (const m of manuais.results || []) custos[m.grupo + "|" + m.categoria] = { grupo: m.grupo, categoria: m.categoria, valor: m.centavos / 100 };
  for (const a of autos) { const k = a.grupo + "|" + a.categoria; custos[k] = custos[k] || { grupo: a.grupo, categoria: a.categoria, valor: 0 }; custos[k].valor += a.valor; }
  const nomes = Object.fromEntries(Object.entries(PLANOS).map(([id, pl]) => [id, pl.nome || id]));
  const receita = (porPlano.results || []).reduce((s, x) => s + Number(x.receita), 0);
  const totalCustos = Object.values(custos).reduce((s, x) => s + x.valor, 0);
  return ok({ ok: true, de, ate, receita, custos: totalCustos, resultado: receita - totalCustos,
    pessoas: (porPlano.results || []).reduce((s, x) => s + Number(x.pessoas), 0), reservas: (porPlano.results || []).reduce((s, x) => s + Number(x.reservas), 0),
    porPlano: (porPlano.results || []).map(x => ({ ...x, nome: nomes[x.plano] || x.plano })), porDia: porDia.results || [],
    status: status.results || [], custosPorCategoria: Object.values(custos).sort((a, b) => b.valor - a.valor) });
}

/* ---------------- CRM: clientes (02/12/2026) ----------------
   Cada cliente = as reservas com o mesmo telefone (só os dígitos; sem telefone, o e-mail). Nada novo é pedido
   ao cliente: é a mesma informação das reservas, agrupada. A equipe guarda a etapa do atendimento e uma nota
   na tabela clientes_crm (só o painel lê e escreve). */
const ETAPAS_CRM = ["novo", "em_conversa", "fechou", "pos_venda", "voltar_a_chamar", "perdido"];
const SQL_CRIAR_CRM = "CREATE TABLE IF NOT EXISTS clientes_crm (chave TEXT PRIMARY KEY, etapa TEXT NOT NULL DEFAULT '', nota TEXT NOT NULL DEFAULT '', atualizado_em TEXT NOT NULL)";
const chaveCliente = r => {
  const d = String(r.telefone || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length >= 8) return d;
  const e = String(r.email || "").trim().toLowerCase();
  return e && e.length <= 120 ? e : "";
};
async function adminClientes(env) {
  await garantirEsquemaReservas(env);
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_CRM).run();
  const agoraISO = new Date().toISOString(), hoje = hojeSP();
  const [{ results }, crm] = await Promise.all([
    env.DB.prepare("SELECT codigo, criado_em, plano, data, hora, pax, nome, telefone, email, total, origem, instagram_cliente, status, expira_em, indicado_por FROM reservas ORDER BY criado_em DESC LIMIT 5000").all(),
    env.DB.prepare("SELECT chave, etapa, nota, atualizado_em FROM clientes_crm").all()
  ]);
  const notas = Object.fromEntries((crm.results || []).map(c => [c.chave, c]));
  const mapa = {};
  for (const r of results || []) {
    const k = chaveCliente(r); if (!k) continue;
    if (r.status === "pendente" && r.expira_em && r.expira_em <= agoraISO) r.status = "expirada";
    const c = mapa[k] || (mapa[k] = { chave: k, nome: r.nome, telefone: r.telefone || "", email: r.email || "", instagram: r.instagram_cliente || "",
      origem: r.origem || "", reservas: [], gasto: 0, pessoas: 0, passeios: 0, ultima: "", proximo: "" });
    if (!c.email && r.email) c.email = r.email;
    if (!c.instagram && r.instagram_cliente) c.instagram = r.instagram_cliente;
    c.origem = r.indicado_por ? "parceiro (QR)" : (r.origem || c.origem); // a lista vem da mais nova para a mais antiga: fica a da 1ª reserva
    const pago = r.status === "confirmada" || r.status === "nao_compareceu";
    if (pago) { c.gasto += Number(r.total || 0); c.pessoas += Number(r.pax || 0); c.passeios++; }
    if (pago && r.data < hoje && r.data > c.ultima) c.ultima = r.data;
    if (r.status === "confirmada" && r.data >= hoje && (!c.proximo || r.data < c.proximo)) c.proximo = r.data;
    if (c.reservas.length < 30) c.reservas.push({ codigo: r.codigo, data: r.data, hora: r.hora, plano: r.plano, pax: r.pax, total: r.total, status: r.status, criado_em: r.criado_em });
  }
  const clientes = Object.values(mapa).map(c => {
    const n = notas[c.chave];
    const automatica = c.proximo ? "fechou" : c.passeios ? "pos_venda" : c.reservas.some(r => r.status === "pendente") ? "em_conversa" : "novo";
    return { ...c, etapa: (n && n.etapa) || automatica, etapaManual: !!(n && n.etapa), nota: (n && n.nota) || "", notaEm: (n && n.atualizado_em) || "",
      recorrente: c.passeios >= 2, ultimaReserva: c.reservas[0] ? c.reservas[0].criado_em : "" };
  }).sort((a, b) => (b.ultimaReserva || "").localeCompare(a.ultimaReserva || ""));
  return ok({ ok: true, etapas: ETAPAS_CRM, clientes });
}
async function adminAnotarCliente(request, env, chave) {
  let b; try { b = await request.json(); } catch { return erro("Corpo inválido."); }
  const etapa = b && b.etapa != null ? String(b.etapa) : null, nota = b && b.nota != null ? String(b.nota).slice(0, 2000) : null;
  if (etapa !== null && etapa !== "" && !ETAPAS_CRM.includes(etapa)) return erro("Etapa inválida.", 422);
  if (esquemaAutomatico(env)) await env.DB.prepare(SQL_CRIAR_CRM).run();
  const agora = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO clientes_crm (chave, etapa, nota, atualizado_em) VALUES (?1, COALESCE(?2, ''), COALESCE(?3, ''), ?4) " +
    "ON CONFLICT(chave) DO UPDATE SET etapa = COALESCE(?2, etapa), nota = COALESCE(?3, nota), atualizado_em = ?4"
  ).bind(chave, etapa, nota, agora).run();
  return ok({ ok: true, atualizado_em: agora });
}

/* ---------------- dashboard do painel (02/12/2026) ----------------
   GET /api/admin/dashboard?dias=30 — vendas por dia (pela data em que a reserva foi feita, horário de Brasília),
   passeios, origem e ranking de parceiros. "Venda" = reserva confirmada ou no-show (o passeio foi pago). */
async function adminDashboard(env, url) {
  await garantirEsquemaReservas(env);
  await garantirEsquemaParceiros(env);
  const diasBruto = Number(url.searchParams.get("dias"));
  const dias = Number.isFinite(diasBruto) && diasBruto >= 1 ? Math.min(365, Math.floor(diasBruto)) : 30;
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const [porDia, porPlano, porOrigem, indicados, vouchers, pendentes] = await Promise.all([
    env.DB.prepare("SELECT substr(datetime(criado_em, '-3 hours'), 1, 10) AS dia, COUNT(*) AS reservas, COALESCE(SUM(pax),0) AS pessoas, COALESCE(SUM(total),0) AS receita FROM reservas WHERE status IN ('confirmada','nao_compareceu') AND criado_em > ?1 GROUP BY dia ORDER BY dia").bind(desde).all(),
    env.DB.prepare("SELECT plano, COUNT(*) AS reservas, COALESCE(SUM(pax),0) AS pessoas, COALESCE(SUM(total),0) AS receita FROM reservas WHERE status IN ('confirmada','nao_compareceu') AND criado_em > ?1 GROUP BY plano ORDER BY receita DESC").bind(desde).all(),
    env.DB.prepare("SELECT CASE WHEN indicado_por IS NOT NULL AND indicado_por != '' THEN 'parceiro (QR)' ELSE COALESCE(NULLIF(origem,''),'outro') END AS origem, COUNT(*) AS reservas, COALESCE(SUM(pax),0) AS pessoas, COALESCE(SUM(total),0) AS receita FROM reservas WHERE status IN ('confirmada','nao_compareceu') AND criado_em > ?1 GROUP BY 1 ORDER BY reservas DESC").bind(desde).all(),
    env.DB.prepare("SELECT p.id, p.nome, p.tipo, COUNT(r.id) AS reservas, COALESCE(SUM(r.pax),0) AS pessoas, COALESCE(SUM(r.total),0) AS receita, COALESCE(SUM(r.comissao_valor),0) AS comissao FROM reservas r JOIN parceiros_indicadores p ON p.codigo = r.indicado_por WHERE r.status IN ('confirmada','nao_compareceu') AND r.criado_em > ?1 GROUP BY p.id").bind(desde).all(),
    env.DB.prepare("SELECT p.id, p.nome, p.tipo, COUNT(v.id) AS vouchers, COALESCE(SUM(v.valor),0) AS vouchers_valor FROM vouchers_parceiro v JOIN parceiros_indicadores p ON p.id = v.parceiro_id WHERE v.criado_em > ?1 GROUP BY p.id").bind(desde).all(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM reservas WHERE status = 'pendente' AND (expira_em IS NULL OR expira_em > ?1)").bind(new Date().toISOString()).first()
  ]);
  const rank = {};
  for (const r of indicados.results || []) rank[r.id] = { nome: r.nome, tipo: r.tipo, reservas: r.reservas, pessoas: r.pessoas, receita: r.receita, comissao: r.comissao, vouchers: 0, vouchers_valor: 0 };
  for (const v of vouchers.results || []) {
    rank[v.id] = rank[v.id] || { nome: v.nome, tipo: v.tipo, reservas: 0, pessoas: 0, receita: 0, comissao: 0 };
    rank[v.id].vouchers = v.vouchers; rank[v.id].vouchers_valor = v.vouchers_valor;
  }
  const parceiros = Object.values(rank).sort((a, b) => (b.pessoas + b.vouchers) - (a.pessoas + a.vouchers)).slice(0, 15);
  const nomes = Object.fromEntries(Object.entries(PLANOS).map(([id, pl]) => [id, pl.nome || id]));
  return ok({ ok: true, dias, porDia: porDia.results || [], porPlano: (porPlano.results || []).map(x => ({ ...x, nome: nomes[x.plano] || x.plano })),
    porOrigem: porOrigem.results || [], parceiros, pendentes: Number((pendentes && pendentes.n) || 0) });
}

// Painel do parceiro: o token vem no header (a página lê do #t=… da URL, que não vai para o servidor nem para logs).
async function painelDoParceiro(request, env) {
  const t = (request.headers.get("x-parceiro-token") || "").trim().toLowerCase();
  if (!TOKEN_PARCEIRO.test(t)) return erro("Link do painel inválido.", 403);
  await garantirEsquemaParceiros(env);
  const p = await env.DB.prepare("SELECT id, codigo, nome, tipo, status, escaneamentos, criado_em, pix_chave, termo_versao, termo_aceito_em, comodidades FROM parceiros_indicadores WHERE token_hash = ?1").bind(await hashDoToken(t)).first();
  if (!p) return erro("Link do painel inválido ou trocado. Peça um novo à Trindade Adventure.", 403);
  const { results } = await env.DB.prepare(
    "SELECT numero, reserva_codigo, data_passeio, plano, pessoas, valor, criado_em FROM vouchers_parceiro WHERE parceiro_id = ?1 ORDER BY id DESC LIMIT 500"
  ).bind(p.id).all();
  const vouchers = results || [];
  const comissoes = ehComissionado(p.tipo) ? await comissoesDoVendedor(env, p.codigo) : null;
  return ok({ ok: true, comissoes, parceiro: { codigo: p.codigo, nome: nomeParceiroExibicao(p.nome), tipo: p.tipo, status: p.status, escaneamentos: p.escaneamentos, criadoEm: p.criado_em,
      pix: p.pix_chave || "", termoVersao: p.termo_versao || "", termoAceitoEm: p.termo_aceito_em || "",
      comodidades: listaComodidades(p.comodidades) },
    vouchers, totais: { quantidade: vouchers.length, pessoas: vouchers.reduce((a, v) => a + Number(v.pessoas), 0), valor: vouchers.reduce((a, v) => a + Number(v.valor), 0) } });
}

async function adminNovoLinkParceiro(env, id) {
  await garantirEsquemaParceiros(env);
  const token = tokenDoParceiro();
  // Vaga livre não tem dono: não ganha link de painel.
  const r = await env.DB.prepare("UPDATE parceiros_indicadores SET token_hash = ?1, atualizado_em = ?2 WHERE id = ?3 AND status <> 'vaga' RETURNING codigo")
    .bind(await hashDoToken(token), new Date().toISOString(), Number(id)).first();
  return r ? ok({ ok: true, token, codigo: r.codigo }) : erro("Parceiro não encontrado.", 404);
}

async function adminListarVouchers(env) {
  await garantirEsquemaParceiros(env);
  const { results } = await env.DB.prepare(
    "SELECT v.numero, v.reserva_codigo, v.data_passeio, v.plano, v.pessoas, v.valor, v.criado_em, p.nome AS parceiro FROM vouchers_parceiro v JOIN parceiros_indicadores p ON p.id = v.parceiro_id ORDER BY v.id DESC LIMIT 500"
  ).all();
  return ok({ ok: true, vouchers: results || [] });
}

/* ------------------------------ relatórios de violação da CSP ------------------------------

   O navegador manda aqui o que a política (CSP_SITE) bloquearia. Aceita os dois formatos:
   "application/csp-report" ({"csp-report": {...}}) e "application/reports+json" (lista de {type, url, body}).
   Só quatro dados saem do relatório — diretiva, recurso bloqueado SEM query string, caminho da página (sem
   host nem query) e a hora do servidor — e vão para o log do Worker, não para o banco: nenhum dado pessoal
   e nenhuma tabela que possa crescer por spam. Sempre 204. */
function pedacoCsp(valor, max) {
  return typeof valor === "string" ? valor.replace(/[^A-Za-z0-9:/._%@+~=-]/g, "").slice(0, max) : "";
}

function recursoCsp(valor) {
  if (typeof valor !== "string" || !valor) return "";
  if (/^data:/i.test(valor)) return "data";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(valor)) {
    try { const u = new URL(valor); return pedacoCsp(u.origin + u.pathname, 200); } catch { return ""; }
  }
  return pedacoCsp(valor.toLowerCase(), 20); // inline, eval, self, about…
}

function caminhoCsp(valor) {
  if (typeof valor !== "string" || !/^https?:\/\//i.test(valor)) return "";
  try { return pedacoCsp(new URL(valor).pathname, 120); } catch { return ""; }
}

function resumirRelatorioCsp(corpo) {
  const itens = Array.isArray(corpo) ? corpo : [corpo];
  const saida = [];
  for (const item of itens.slice(0, 5)) {
    if (!item || typeof item !== "object") continue;
    const b = item["csp-report"] && typeof item["csp-report"] === "object" ? item["csp-report"] : item.body && typeof item.body === "object" ? item.body : item;
    saida.push({
      diretiva: pedacoCsp(b["effective-directive"] ?? b.effectiveDirective ?? b["violated-directive"] ?? b.violatedDirective, 60).replace(/[^a-z0-9-]/gi, ""),
      bloqueado: recursoCsp(b["blocked-uri"] ?? b.blockedURL ?? b.blockedURI),
      pagina: caminhoCsp(b["document-uri"] ?? b.documentURL ?? b.documentURI ?? item.url)
    });
  }
  return saida;
}

/* 27/11/2026: além do log, os relatórios são CONTADOS no D1 para a revisão de 1–2 semanas antes de ligar o
   enforce. Uma linha por dia + diretiva + recurso + página (só contagem; nada pessoal). Contra spam: no máximo
   CSP_MAX_LINHAS_DIA linhas novas por dia (depois disso só soma nas que já existem) e o painel apaga o que tem
   mais de 30 dias. Se o banco falhar, o relatório continua só no log e a resposta segue 204. */
const CSP_MAX_LINHAS_DIA = 300;
let tabelaCspPronta = false;
async function garantirTabelaCsp(env) {
  if (!esquemaAutomatico(env)) return; // 21/12/2026: esquema já existe; DDL só com CRIAR_ESQUEMA=1
  if (tabelaCspPronta) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS csp_relatorios (dia TEXT NOT NULL, diretiva TEXT NOT NULL, bloqueado TEXT NOT NULL, pagina TEXT NOT NULL, " +
    "vezes INTEGER NOT NULL DEFAULT 1, ultimo_em TEXT NOT NULL, PRIMARY KEY (dia, diretiva, bloqueado, pagina))"
  ).run();
  tabelaCspPronta = true;
}

async function registrarRelatorioCsp(corpo, env, ctx) {
  const itens = resumirRelatorioCsp(corpo);
  for (const r of itens) console.log("[csp]", JSON.stringify({ ts: new Date().toISOString(), ...r }));
  if (env && env.DB && itens.length) {
    // Correção 504 (21/12/2026): contagem no D1 fora do caminho da resposta (204 já).
    // 22/12/2026 (item 20): batch de upserts — antes eram até 3 operações sequenciais
    // por item (UPDATE→COUNT→INSERT), até 15 por relatório. Contagem continua exata.
    const novos = itens;
    if (novos.length) {
      const gravar = (async () => {
        try {
          await garantirTabelaCsp(env);
          const dia = hojeSP(), agora = new Date().toISOString();
          await env.DB.batch(novos.map(r => env.DB.prepare(
            "INSERT INTO csp_relatorios (dia, diretiva, bloqueado, pagina, vezes, ultimo_em) " +
            "SELECT ?1, ?2, ?3, ?4, 1, ?5 WHERE EXISTS (SELECT 1 FROM csp_relatorios " +
            "WHERE dia = ?1 AND diretiva = ?2 AND bloqueado = ?3 AND pagina = ?4) " +
            "OR (SELECT COUNT(*) FROM csp_relatorios WHERE dia = ?1) < ?6 " +
            "ON CONFLICT (dia, diretiva, bloqueado, pagina) DO UPDATE SET vezes = vezes + 1, ultimo_em = ?5"
          ).bind(dia, r.diretiva || "?", r.bloqueado || "?", r.pagina || "?", agora, CSP_MAX_LINHAS_DIA)));
        } catch (e) { console.log("[csp] erro ao gravar no D1:", String(e && e.message || e).slice(0, 120)); }
      })();
      if (ctx && ctx.waitUntil) ctx.waitUntil(gravar); else await gravar;
    }
  }
  return new Response(null, { status: 204 });
}

// GET /api/admin/csp — violações dos últimos 30 dias, somadas por diretiva + recurso + página.
async function adminRelatoriosCsp(env) {
  await garantirTabelaCsp(env);
  const limite = somaDiasISO(hojeSP(), -30);
  await env.DB.prepare("DELETE FROM csp_relatorios WHERE dia < ?1").bind(limite).run();
  const { results } = await env.DB.prepare(
    "SELECT diretiva, bloqueado, pagina, SUM(vezes) AS vezes, MIN(dia) AS primeiro, MAX(ultimo_em) AS ultimo " +
    "FROM csp_relatorios GROUP BY diretiva, bloqueado, pagina ORDER BY vezes DESC LIMIT 200"
  ).all();
  const total = (results || []).reduce((s, r) => s + Number(r.vezes || 0), 0);
  return ok({ ok: true, total, desde: limite, itens: results || [] });
}

/* ------------------------------ painel ------------------------------ */

const hojeSP = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
function somaDiasISO(iso, n) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function adminResumo(env) {
  await garantirEsquemaReservas(env);
  const cfg = await lerConfig(env);
  const hoje = hojeSP();
  const fim = somaDiasISO(hoje, 7);
  const agoraISO = new Date().toISOString();

  // A lista do dia mostra todas as não canceladas (a operação precisa ver até a pendente vencida);
  // a agenda de vagas conta só quem segura vaga (pendente vencida não conta).
  const doDia = await env.DB
    .prepare(
      "SELECT hora, plano, pax, status, codigo, nome, telefone, total FROM reservas " +
      "WHERE data = ? AND status != 'cancelada' ORDER BY hora"
    )
    .bind(hoje)
    .all();

  const proximos = await env.DB
    .prepare(
      "SELECT data, hora, pax, status FROM reservas " +
      "WHERE data >= ?1 AND data <= ?2 AND " + contaNaVaga(3)
    )
    .bind(hoje, fim, agoraISO)
    .all();

  const pendentes = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM reservas WHERE status = 'pendente' AND (expira_em IS NULL OR expira_em > ?1)")
    .bind(agoraISO)
    .first();

  const bloqueios = await env.DB
    .prepare("SELECT id, data, hora, motivo FROM bloqueios WHERE data >= ? ORDER BY data, hora")
    .bind(hoje)
    .all();

  const paxHoje = doDia.results.reduce((s, r) => s + Number(r.pax), 0);
  const receitaHoje = doDia.results.reduce((s, r) => s + Number(r.total || 0), 0);

  const agenda = {};
  for (let i = 0; i < 8; i++) {
    const dia = somaDiasISO(hoje, i);
    agenda[dia] = {};
    for (const planoId of Object.keys(PLANOS))
      for (const h of horariosDoPlano(planoId, cfg))
        agenda[dia][String(h)] = { usado: 0, capacidade: cfg.capacidade, bloqueado: false };
  }
  for (const r of proximos.results) {
    if (agenda[r.data] && agenda[r.data][String(r.hora)])
      agenda[r.data][String(r.hora)].usado += Number(r.pax);
  }
  for (const bl of bloqueios.results) {
    if (!agenda[bl.data]) continue;
    if (bl.hora === null) for (const h in agenda[bl.data]) agenda[bl.data][h].bloqueado = true;
    else if (agenda[bl.data][String(bl.hora)]) agenda[bl.data][String(bl.hora)].bloqueado = true;
  }

  let alertasPagamento = [];
  try {
    await garantirEsquemaPagamento(env);
    const q = await env.DB.prepare(
      "SELECT a.id, a.tipo, a.detalhe, a.valor_centavos, a.criado_em, r.codigo AS reserva_codigo " +
      "FROM pagamento_alertas a LEFT JOIN reservas r ON r.id = a.reserva_id " +
      "WHERE a.resolvido_em IS NULL ORDER BY a.criado_em DESC LIMIT 50").all();
    alertasPagamento = q.results || [];
  } catch (e) { console.error("[admin] alertas de pagamento", mascarar(String(e && e.message || e))); }
  let acaoPagamento = [];
  try {
    const q = await env.DB.prepare(
      "SELECT id, codigo, plano, data, hora, pagamento_status FROM reservas " +
      "WHERE pagamento_status IN ('estorno_manual','devolucao_manual','pago_sem_vaga') ORDER BY data LIMIT 50").all();
    acaoPagamento = q.results || [];
  } catch (e) { /* coluna pode não existir em banco antigo */ }

  return ok({
    ok: true,
    hoje,
    alertasPagamento,
    acaoPagamento,
    capacidade: cfg.capacidade,
    kpis: {
      reservasHoje: doDia.results.length,
      paxHoje,
      receitaHoje,
      pendentes: Number(pendentes.n)
    },
    reservasHoje: doDia.results,
    agenda,
    bloqueios: bloqueios.results
  });
}

const SQL_LISTAR_RESERVAS =
  "SELECT id, codigo, criado_em, plano, data, hora, pax, nome, telefone, email, obs, " +
  "total, voucher, origem, origem_detalhe, como_conheceu, instagram_cliente, " +
  "seguiu_instagram, status, canal, expira_em, adultos, criancas, idades_criancas, banana_boat FROM reservas WHERE data >= ? AND data <= ?";
// Com o pagamento online ligado: + modalidade, situação do pagamento e quanto já entrou (centavos).
const SQL_LISTAR_RESERVAS_COM_PAGAMENTO =
  "SELECT id, codigo, criado_em, plano, data, hora, pax, nome, telefone, email, obs, " +
  "total, voucher, origem, origem_detalhe, como_conheceu, instagram_cliente, " +
  "seguiu_instagram, status, canal, expira_em, adultos, criancas, idades_criancas, banana_boat, pagamento_modalidade, pagamento_status, " +
  "(SELECT COALESCE(SUM(c.valor_centavos),0) FROM cobrancas c WHERE c.reserva_id = reservas.id AND c.status = 'paga') AS pago_centavos, " +
  "(SELECT c.link FROM cobrancas c WHERE c.reserva_id = reservas.id AND c.tipo = 'saldo' AND c.status = 'aguardando' AND c.expira_em > ?3 ORDER BY c.criado_em DESC LIMIT 1) AS saldo_link, " +
  "(SELECT c.expira_em FROM cobrancas c WHERE c.reserva_id = reservas.id AND c.tipo = 'saldo' AND c.status = 'aguardando' AND c.expira_em > ?3 ORDER BY c.criado_em DESC LIMIT 1) AS saldo_link_expira_em, " +
  // 23/12/2026: painel precisa do botão "marcar estorno feito" também na duplicidade de reserva confirmada.
  "(SELECT COUNT(*) FROM cobrancas c WHERE c.reserva_id = reservas.id AND c.estorno = 'pendente_manual') AS estorno_pendente " +
  "FROM reservas WHERE data >= ?1 AND data <= ?2";

async function adminListarReservas(env, url) {
  await garantirEsquemaReservas(env);
  const status = url.searchParams.get("status");
  const de = url.searchParams.get("de") || "2000-01-01";
  const ate = url.searchParams.get("ate") || "2999-12-31";
  if (!dataReal(de) || !dataReal(ate)) return erro("Data inválida. Use datas reais no formato AAAA-MM-DD.", 400);
  const limite = Math.min(500, Number(url.searchParams.get("limite") || 200));

  const online = pagamentoOnlineAtivo(env) || infinitepayAtivo(env);
  const agoraISO = new Date().toISOString();
  if (online) await garantirEsquemaPagamento(env);
  let sql = online ? SQL_LISTAR_RESERVAS_COM_PAGAMENTO : SQL_LISTAR_RESERVAS;
  // Com pagamento, os parâmetros são numerados (?1 de, ?2 até, ?3 agora); sem, posicionais como sempre.
  const bind = online ? [de, ate, agoraISO] : [de, ate];
  if (status && status !== "todas") { sql += online ? " AND status = ?4" : " AND status = ?"; bind.push(status); }
  sql += online ? " ORDER BY data DESC, hora DESC LIMIT ?" + (bind.length + 1) : " ORDER BY data DESC, hora DESC LIMIT ?";
  bind.push(limite);

  const { results } = await env.DB.prepare(sql).bind(...bind).all();
  // Pendente que passou do prazo aparece como "expirada" (só na exibição: o banco continua "pendente").
  for (const r of results) {
    if (r.status === "pendente" && r.expira_em && r.expira_em <= agoraISO) r.status = "expirada";
    if (r.pagamento_status === "sinal_pago") {
      r.saldo_centavos = Math.max(0, Math.round(Number(r.total) * 100) - Number(r.pago_centavos || 0));
      r.saldo_forma = "presencial";
    }
  }
  return ok({ ok: true, reservas: results });
}

// Código sequencial só das reservas lançadas à mão no painel (as do site usam código aleatório).
const SQL_PROXIMO_CODIGO_MANUAL = "UPDATE config SET valor = CAST(valor AS INTEGER) + 1 WHERE chave = 'proximo_codigo' RETURNING valor";

async function adminCriarReserva(request, env) {
  let b;
  try { b = await request.json(); } catch { return erro("Corpo inválido.", 400); }
  if (!b || typeof b !== "object") return erro("Corpo inválido.", 400);
  // Validação (22/12/2026, item 14): antes só plano existente + formato de data + pax>=1 —
  // aceitava data inexistente (2026-02-30), hora qualquer, status qualquer e lotava o horário
  // sem teto. Data passada continua aceita (lançamento retroativo de venda/comissão, ex.:
  // venda de ontem lançada hoje), dentro de 1 ano para trás/frente; o teto de capacidade e o
  // bloqueio valem para data de hoje em diante, que é onde vaga existe.
  const plano = typeof b.plano === "string" && Object.hasOwn(PLANOS, b.plano) ? PLANOS[b.plano] : null;
  if (!plano) return erro("Escolha um passeio válido.", 422);
  if (!dataReal(b.data)) return erro("Data inválida. Use uma data real no formato AAAA-MM-DD.", 422);
  const hoje = hojeSP();
  if (b.data < somaDiasISO(hoje, -366) || b.data > somaDiasISO(hoje, 366))
    return erro("Data fora do período de lançamento (até 1 ano para trás ou para frente).", 422);
  const hora = typeof b.hora === "number" ? b.hora : Number(b.hora);
  if (!Number.isFinite(hora) || hora < 0 || hora >= 24 || !Number.isInteger(Math.round(hora * 60)) || Math.abs(hora * 60 - Math.round(hora * 60)) > 1e-9)
    return erro("Hora inválida. Use a hora da saída, por exemplo 8, 8.5 ou 11.", 422);
  const pax = Number(b.pax);
  if (!Number.isInteger(pax) || pax < 1 || pax > 100) return erro("Número de pessoas inválido (de 1 a 100).", 422);
  const status = b.status == null || b.status === "" ? "confirmada" : b.status;
  if (!["pendente", "confirmada", "cancelada", "nao_compareceu"].includes(status))
    return erro("Status inválido. Use pendente, confirmada, cancelada ou nao_compareceu.", 422);
  const nome = String(b.nome || "Reserva manual").trim().slice(0, 80) || "Reserva manual";
  if (/[<>]/.test(nome)) return erro("Nome sem os sinais < e >, por favor.", 422);
  await garantirEsquemaReservas(env);
  const cfg = await lerConfig(env);

  // Quem indicou (22/12/2026): fechamento pelo WhatsApp/balcão registra a indicação na mão.
  // Código precisa existir e não estar recusado/vaga — nunca aceita código inventado em silêncio.
  // Pendente grava a indicação com comissão 0 (só ativo comissiona), igual ao fluxo do QR.
  let indicadoPor = null, comissaoValor = 0, parceiroIndicador = null;
  const codIndicacao = typeof b.indicado_por === "string" ? b.indicado_por.trim().toLowerCase() : "";
  if (codIndicacao) {
    if (!CODIGO_PARCEIRO.test(codIndicacao)) return erro("Código de indicação inválido.", 422);
    await garantirEsquemaParceiros(env);
    parceiroIndicador = await env.DB.prepare(
      "SELECT id, codigo, nome, tipo, status FROM parceiros_indicadores WHERE codigo = ?1"
    ).bind(codIndicacao).first();
    if (!parceiroIndicador || parceiroIndicador.status === "recusado" || parceiroIndicador.status === "vaga")
      return erro("Parceiro indicador não encontrado (ou recusado). Confira quem indicou.", 422);
    indicadoPor = parceiroIndicador.codigo;
    comissaoValor = ehComissionado(parceiroIndicador.tipo) && parceiroIndicador.status === "ativo"
      ? COMISSAO_VENDEDOR_POR_PESSOA * pax : 0;
  }

  // Total/voucher/comissão da reserva manual são por pessoa PAGANTE (criança não conta),
  // igual ao fluxo do site; sem adultos informado, todo o pax paga.
  const pagantesManual = Number.isInteger(Number(b.adultos)) && Number(b.adultos) >= 1 && Number(b.adultos) <= pax
    ? Number(b.adultos) : pax;
  const criancasManual = pagantesManual < pax ? pax - pagantesManual : 0;
  if (comissaoValor > 0) comissaoValor = COMISSAO_VENDEDOR_POR_PESSOA * pagantesManual;
  const inc = await env.DB
    .prepare(SQL_PROXIMO_CODIGO_MANUAL)
    .first();
  const codigo = "TA-" + (Number(inc.valor) - 1);
  const agora = new Date().toISOString();
  const reservaId = crypto.randomUUID();
  const valeTeto = b.data >= hoje && status !== "cancelada" ? 1 : 0;
  // 23/12/2026 (ag10): manual "pendente" ganha o mesmo prazo da pendente do site
  // (6h ou 12h antes do passeio) — antes expira_em NULL segurava a vaga para sempre.
  const expiraManual = status === "pendente" ? expiraEm(b.data, hora, Date.now()) : null;

  // Insert atômico com teto: horário futuro não passa da capacidade nem entra bloqueado,
  // mesmo com dois lançamentos simultâneos no painel.
  const gravada = await env.DB
    .prepare(
      "INSERT INTO reservas " +
      "(id, codigo, criado_em, plano, data, hora, pax, nome, telefone, email, obs, " +
      "total, voucher, origem, status, canal, atualizado_em, indicado_por, comissao_valor, adultos, criancas, expira_em) " +
      "SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,'balcao',?14,'manual',?3,?15,?16,?17,?18,?21 " +
      "WHERE ?19 = 0 OR (" +
      "NOT EXISTS (SELECT 1 FROM bloqueios WHERE data = ?5 AND (hora = ?6 OR hora IS NULL)) " +
      "AND (SELECT COALESCE(SUM(pax),0) FROM reservas WHERE data = ?5 AND hora = ?6 AND " + contaNaVaga(3) + ") + ?7 <= ?20)"
    )
    .bind(
      reservaId, codigo, agora, b.plano, b.data, hora, pax,
      nome, String(b.telefone || "").replace(/\D/g, "").slice(0, 15),
      typeof b.email === "string" && b.email.trim() ? b.email.trim().slice(0, 254) : null,
      String(b.obs || "").slice(0, 500) || null,
      plano.preco * pagantesManual, plano.voucher * pagantesManual,
      status, indicadoPor, comissaoValor, pagantesManual, criancasManual, valeTeto, cfg.capacidade, expiraManual
    )
    .run();
  if (!gravada.meta || gravada.meta.changes !== 1) {
    const bloq = await env.DB.prepare("SELECT COUNT(*) AS n FROM bloqueios WHERE data = ? AND (hora = ? OR hora IS NULL)")
      .bind(b.data, hora).first();
    if (Number(bloq.n) > 0) return erro("Esse horário está bloqueado. Reabra o horário ou escolha outro.", 409);
    return erro("Esse horário já está lotado (capacidade de " + cfg.capacidade + " pessoas). Ajuste a capacidade no painel ou escolha outro horário.", 409);
  }

  // Comissão já paga na criação (ex.: venda de ontem já acertada com a parceira).
  let comissaoPaga = false;
  if (b.comissao_paga === true && parceiroIndicador && comissaoValor > 0) {
    await garantirEsquemaParceiros(env);
    await env.DB.prepare(
      "INSERT OR IGNORE INTO comissoes_pagas (reserva_id, parceiro_id, valor, pago_em) VALUES (?1, ?2, ?3, ?4)"
    ).bind(reservaId, parceiroIndicador.id, comissaoValor, agora).run();
    comissaoPaga = true;
  }

  return ok({ ok: true, codigo, indicado_por: indicadoPor, comissao_valor: comissaoValor, comissao_paga: comissaoPaga });
}

async function adminAtualizarReserva(request, env, id) {
  let b;
  try { b = await request.json(); } catch { return erro("Corpo inválido.", 400); }
  const status = ["pendente", "confirmada", "cancelada", "nao_compareceu"];
  if (!b || !status.includes(b.status)) return erro("Status inválido.", 422);
  await garantirEsquemaReservas(env);
  const agoraISO = new Date().toISOString();
  const atual = await env.DB
    .prepare("SELECT data, hora, pax, status, expira_em FROM reservas WHERE id = ?1")
    .bind(id)
    .first();
  if (!atual) return erro("Reserva não encontrada.", 404);

  // Confirmar (ou reativar) uma reserva que não segurava mais a vaga — cancelada ou pendente
  // vencida — só pode se o horário ainda comportar: senão seria overbooking silencioso.
  // A condição vai no próprio UPDATE (atômico): check separado + update deixava dois cliques
  // simultâneos passarem os dois pelo mesmo último lugar (22/12/2026, item 14).
  const seguravaVaga = atual.status !== "cancelada" && (atual.status !== "pendente" || !atual.expira_em || atual.expira_em > agoraISO);
  const precisaCaber = (b.status === "confirmada" || b.status === "pendente") && !seguravaVaga;
  // 23/12/2026 (ag10): voltar a "pendente" ganha prazo novo (antes NULL/vencido segurava
  // para sempre ou nascia expirada); sair de pendente limpa o prazo.
  const novoExpira = b.status === "pendente" ? expiraEm(atual.data, Number(atual.hora), Date.now()) : null;
  let r;
  if (precisaCaber) {
    const cfg = await lerConfig(env);
    r = await env.DB
      .prepare(
        "UPDATE reservas SET status = ?2, atualizado_em = ?3, expira_em = ?5 WHERE id = ?1 AND " +
        "NOT EXISTS (SELECT 1 FROM bloqueios WHERE data = reservas.data AND (hora = reservas.hora OR hora IS NULL)) " +
        "AND (SELECT COALESCE(SUM(r2.pax),0) FROM reservas r2 WHERE r2.data = reservas.data AND r2.hora = reservas.hora " +
        "AND r2.id != reservas.id AND " + contaNaVaga(3).replaceAll("status", "r2.status").replaceAll("expira_em", "r2.expira_em") + ") + reservas.pax <= ?4"
      )
      .bind(id, b.status, agoraISO, cfg.capacidade, novoExpira)
      .run();
    if (!r.meta.changes)
      return erro("Esse horário já está lotado (ou bloqueado): a vaga desta reserva foi liberada. Abra espaço no horário (ou ajuste a capacidade) antes de confirmar.", 409);
  } else {
    r = await env.DB
      .prepare("UPDATE reservas SET status = ?, atualizado_em = ?, expira_em = ? WHERE id = ?")
      .bind(b.status, agoraISO, novoExpira, id)
      .run();
    if (!r.meta.changes) return erro("Reserva não encontrada.", 404);
  }
  return ok({ ok: true });
}

async function adminListarBloqueios(env) {
  const { results } = await env.DB
    .prepare("SELECT id, data, hora, motivo, criado_em FROM bloqueios WHERE data >= ? ORDER BY data, hora")
    .bind(hojeSP())
    .all();
  return ok({ ok: true, bloqueios: results });
}

async function adminCriarBloqueio(request, env) {
  let b;
  try { b = await request.json(); } catch { return erro("Corpo inválido.", 400); }
  if (!b || !dataReal(b.data)) return erro("Data inválida. Use uma data real no formato AAAA-MM-DD.", 422);
  const hora = b.hora === null || b.hora === undefined || b.hora === "" ? null : Number(b.hora);
  if (hora !== null && (!Number.isFinite(hora) || hora < 0 || hora >= 24 || Math.abs(hora * 60 - Math.round(hora * 60)) > 1e-9))
    return erro("Hora inválida. Use a hora da saída, por exemplo 8, 8.5 ou 11.", 422);

  await env.DB
    .prepare("INSERT INTO bloqueios (id, data, hora, motivo, criado_em) VALUES (?,?,?,?,?)")
    .bind(crypto.randomUUID(), b.data, hora, String(b.motivo || "").slice(0, 120) || null, new Date().toISOString())
    .run();

  return ok({ ok: true });
}

async function adminRemoverBloqueio(env, id) {
  await env.DB.prepare("DELETE FROM bloqueios WHERE id = ?").bind(id).run();
  return ok({ ok: true });
}

function montarSerieDiaria(linhas, hoje, dias) {
  const mapa = new Map();
  let inicio = somaDiasISO(hoje, -(dias - 1));
  let fim = hoje;
  for (const r of linhas || []) {
    if (!r || !ehISO(r.dia)) continue;
    mapa.set(r.dia, {
      sessoes: Number(r.sessoes || 0),
      eventos: Number(r.eventos || 0)
    });
    if (r.dia < inicio) inicio = r.dia;
    if (r.dia > fim) fim = r.dia;
  }
  const serie = [];
  let cursor = inicio;
  for (let i = 0; i < 400 && cursor <= fim; i++) {
    const v = mapa.get(cursor);
    serie.push({ dia: cursor, sessoes: v ? v.sessoes : 0, eventos: v ? v.eventos : 0 });
    cursor = somaDiasISO(cursor, 1);
  }
  return serie;
}

function montarSerieHoraria(linhas) {
  const serie = Array.from({ length: 24 }, (_, hora) => ({ hora, sessoes: 0, eventos: 0 }));
  for (const r of linhas || []) {
    const h = Number(r && r.hora);
    if (!Number.isInteger(h) || h < 0 || h > 23) continue;
    serie[h] = {
      hora: h,
      sessoes: Number(r.sessoes || 0),
      eventos: Number(r.eventos || 0)
    };
  }
  return serie;
}

async function adminOrigem(env, url) {
  const diasBruto = Number(url.searchParams.get("dias"));
  const dias = Number.isFinite(diasBruto) && diasBruto >= 1 ? Math.min(365, Math.floor(diasBruto)) : 30;
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const hoje = hojeSP();

  const porOrigem = await env.DB
    .prepare(
      "SELECT origem, COUNT(*) AS n, COALESCE(SUM(pax),0) AS pax, COALESCE(SUM(total),0) AS receita " +
      "FROM reservas WHERE criado_em > ? GROUP BY origem ORDER BY n DESC"
    )
    .bind(desde)
    .all();

  const funil = await env.DB
    .prepare(
      "SELECT tipo, COUNT(DISTINCT sessao) AS sessoes, COUNT(*) AS eventos " +
      "FROM eventos WHERE ts > ? GROUP BY tipo"
    )
    .bind(desde)
    .all();

  const visitasPorOrigem = await env.DB
    .prepare(
      "SELECT COALESCE(NULLIF(origem, ''), 'desconhecida') AS origem, " +
      "COUNT(DISTINCT sessao) AS sessoes, COUNT(*) AS eventos " +
      "FROM eventos WHERE tipo = 'visita' AND ts > ? " +
      "GROUP BY COALESCE(NULLIF(origem, ''), 'desconhecida') " +
      "ORDER BY sessoes DESC, eventos DESC"
    )
    .bind(desde)
    .all();

  const visitasPorOrigemDetalhe = await env.DB
    .prepare(
      "SELECT COALESCE(NULLIF(origem, ''), 'desconhecida') AS origem, " +
      "COALESCE(origem_detalhe, '') AS origem_detalhe, " +
      "COUNT(DISTINCT sessao) AS sessoes, COUNT(*) AS eventos " +
      "FROM eventos WHERE tipo = 'visita' AND ts > ? " +
      "GROUP BY COALESCE(NULLIF(origem, ''), 'desconhecida'), COALESCE(origem_detalhe, '') " +
      "ORDER BY sessoes DESC, eventos DESC LIMIT 50"
    )
    .bind(desde)
    .all();

  // Fuso de Trindade (America/Sao_Paulo = UTC−3, sem horário de verão).
  const visitasPorDiaBruto = await env.DB
    .prepare(
      "SELECT strftime('%Y-%m-%d', ts, '-3 hours') AS dia, " +
      "COUNT(DISTINCT sessao) AS sessoes, COUNT(*) AS eventos " +
      "FROM eventos WHERE tipo = 'visita' AND ts > ? " +
      "GROUP BY dia ORDER BY dia ASC"
    )
    .bind(desde)
    .all();

  const visitasPorHoraBruto = await env.DB
    .prepare(
      "SELECT CAST(strftime('%H', ts, '-3 hours') AS INTEGER) AS hora, " +
      "COUNT(DISTINCT sessao) AS sessoes, COUNT(*) AS eventos " +
      "FROM eventos WHERE tipo = 'visita' AND ts > ? " +
      "GROUP BY hora ORDER BY hora ASC"
    )
    .bind(desde)
    .all();

  const instagram = await env.DB
    .prepare(
      "SELECT codigo, data, nome, instagram_cliente, seguiu_instagram, status FROM reservas " +
      "WHERE criado_em > ? AND instagram_cliente IS NOT NULL ORDER BY criado_em DESC LIMIT 100"
    )
    .bind(desde)
    .all();

  const confirmadas = await env.DB
    .prepare("SELECT COUNT(*) AS n FROM reservas WHERE criado_em > ? AND status = 'confirmada'")
    .bind(desde)
    .first();

  return ok({
    ok: true,
    dias,
    fuso: "America/Sao_Paulo",
    porOrigem: porOrigem.results,
    funil: funil.results,
    confirmadas: Number(confirmadas.n),
    instagram: instagram.results,
    visitasPorOrigem: visitasPorOrigem.results.map(r => ({
      origem: r.origem,
      sessoes: Number(r.sessoes || 0),
      eventos: Number(r.eventos || 0)
    })),
    visitasPorOrigemDetalhe: visitasPorOrigemDetalhe.results.map(r => ({
      origem: r.origem,
      origem_detalhe: r.origem_detalhe || "",
      sessoes: Number(r.sessoes || 0),
      eventos: Number(r.eventos || 0)
    })),
    visitasPorDia: montarSerieDiaria(visitasPorDiaBruto.results, hoje, dias),
    visitasPorHora: montarSerieHoraria(visitasPorHoraBruto.results)
  });
}

async function adminLerConfig(env) {
  const { results } = await env.DB.prepare("SELECT chave, valor FROM config").all();
  const c = {};
  for (const r of results) c[r.chave] = r.valor;
  return ok({ ok: true, config: c });
}

async function adminGravarConfig(request, env) {
  let b;
  try { b = await request.json(); } catch { return erro("Corpo inválido."); }
  const permitidas = new Set([
    "capacidade", "slot_inicio", "slot_fim", "saida_apos", "cancelamento_h", "retorno_limite",
    "whatsapp", "instagram", "beneficio_instagram"
  ]);
  // 23/12/2026 (ag10): capacidade/horários validados no servidor — "abc" parava a venda
  // (NaN) e "10000" anunciava vaga infinita. Vazio continua permitido (volta ao padrão).
  const NUMERICAS = {
    capacidade: [1, 200, true, "Vagas por horário: número inteiro de 1 a 200."],
    slot_inicio: [0, 23, false, "Primeira saída: hora de 0 a 23 (ex.: 8 ou 8.5)."],
    slot_fim: [0, 23.5, false, "Última saída: hora de 0 a 23.5 (ex.: 15)."],
    saida_apos: [0, 120, true, "Sai X min depois: inteiro de 0 a 120."],
    cancelamento_h: [0, 168, false, "Cancela grátis até: de 0 a 168 horas."]
  };
  const stmts = [];
  for (const [k, v] of Object.entries(b || {})) {
    if (!permitidas.has(k)) continue;
    // Vazio é permitido: lerConfig() volta ao padrão (RETORNO_LIMITE_PADRAO).
    if (k === "retorno_limite" && String(v).trim() && !/^\d{1,2}:\d{2}$/.test(String(v).trim())) {
      return erro("Retorno até: use o formato HH:MM, por exemplo 18:20.", 422);
    }
    if (NUMERICAS[k] && String(v).trim() !== "") {
      const [min, max, inteiro, msg] = NUMERICAS[k];
      const n = Number(String(v).trim().replace(",", "."));
      if (!Number.isFinite(n) || n < min || n > max || (inteiro && !Number.isInteger(n)))
        return erro(msg, 422);
    }
    if (k === "whatsapp" && String(v).trim() !== "" && !/^\d{12,13}$/.test(String(v).replace(/\D/g, "")))
      return erro("WhatsApp: 55 + DDD + número (12 ou 13 dígitos).", 422);
    stmts.push(
      env.DB.prepare("INSERT INTO config (chave, valor) VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor = ?")
        .bind(k, String(v), String(v))
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  return ok({ ok: true });
}

// Exportadas só para os testes de testes/ (o Pages usa apenas o export default).
export {
  expiraEm, normalizarTelefone, conferirData, validarReserva, verificarTurnstile, resumirRelatorioCsp, destinoRedirect,
  calcularCobranca, dentroDoPrazoDeEstorno, minutosDoLink, planoPagaOnline, pagamentoOnlineAtivo, PAGAMENTO,
  saldoAntecedenciaH, executarTarefasPagamento, comporGrupo,
  textoTermosDe, hashTexto, validarAceiteTermos, faqPageDe,
  avaliacoesValidas, htmlDasAvaliacoes, jsonLdAvaliacoes, jsonLdDaEmpresa, textoDaEmpresa,
  montarSerieDiaria, montarSerieHoraria, adminOrigem, asaasUrlConfigurada, pedacoDoVideo, fotoPublicaParceiro
};
