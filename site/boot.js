/* Folhas de estilo que não bloqueiam o primeiro desenho (auditoria 16/11, P1.2). O CSS crítico vem
   inline no <head>; a fonte do Google e o estilo.css inteiro chegam com media="print" (o navegador
   baixa sem segurar a pintura) e passam a valer aqui. Vem com defer: roda depois do HTML lido e antes
   do app.js. Sem JavaScript, o <noscript> do index.html carrega as duas do jeito normal.
   O que precisa rodar ANTES do primeiro desenho (classe .js, tema, preferência de movimento) saiu
   daqui para o <script id="boot-inline"> do index.html, liberado na CSP por hash. */
(function () {
  var ls = document.querySelectorAll('link[rel="stylesheet"][data-async]');
  for (var i = 0; i < ls.length; i++) ls[i].media = 'all';
})();

/* Tela de carregamento (17/11/2026): sai quando a página termina de carregar, com um respiro para as ondas
   aparecerem. Se algo travar, o CSS tira a tela sozinho em 3 s. */
(function () {
  var r = document.documentElement;
  if (!r.classList.contains('carregando')) return;
  var sair = function () {
    r.classList.add('carregou');
    setTimeout(function () { r.classList.remove('carregando', 'carregou'); }, 500);
  };
  if (document.readyState === 'complete') setTimeout(sair, 400);
  else window.addEventListener('load', function () { setTimeout(sair, 300); }, { once: true });
})();

/* Abertura com vídeo (19/11/2026; revisto em 20/11 por causa da travada no começo).
   A decisão de tocar é do boot-inline (antes do 1º desenho): ele põe html.abertura-tocando só na home, com movimento
   normal e sem economia de dados — assim o título não aparece e some. Aqui: o vídeo começa a BAIXAR na hora (inclusive
   por trás da tela de carregamento) e só começa a TOCAR quando o navegador avisa que dá para ir até o fim sem parar
   (canplaythrough) ou, no máximo, em 4 s com algum trecho já baixado. Se em 7 s nem o começo chegou (internet muito
   lenta), desiste: fica a foto do último quadro com o título. No fim, o vídeo para no último quadro e o título aparece. */
(function () {
  var r = document.documentElement, v = document.querySelector('video[data-abertura]');
  if (!v || !r.classList.contains('abertura-tocando')) return;
  var retrato = window.matchMedia && matchMedia('(max-width: 640px)').matches;
  var acabou = false, tocando = false, pronto = false, inicio = Date.now();
  var pular = document.querySelector('[data-pular-abertura]');
  if (pular) pular.hidden = false; // visível de imediato (23/12): não espera o vídeo tocar
  var fim = function () {
    if (acabou) return; acabou = true;
    if (pular) pular.hidden = true;
    r.classList.remove('abertura-tocando');
    if (tocando && !v.error) r.classList.add('abertura-fim'); else { try { v.pause(); } catch (e) {} v.removeAttribute('src'); }
  };
  var tentar = function () {
    if (acabou || tocando || r.classList.contains('carregando')) return;
    var esperou = Date.now() - inicio;
    if (!pronto && !(esperou > 4000 && v.readyState >= 3)) {
      if (esperou > 7000 && v.readyState < 3) fim();
      return;
    }
    tocando = true;
    var p = v.play();
    if (p && p.catch) p.catch(fim);
    if (pular) pular.hidden = false;
  };
  if (pular) pular.addEventListener('click', function () {
    tocando = false; // sem "abertura-fim": tira o vídeo e fica a foto do último quadro com o título
    fim();
    var t = document.querySelector('.hero [data-titulo]');
    if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
  });
  if (typeof v.play !== 'function') return fim();
  v.muted = true;
  v.poster = v.getAttribute(retrato ? 'data-poster-retrato' : 'data-poster-paisagem');
  v.preload = 'auto';
  v.src = v.getAttribute(retrato ? 'data-src-retrato' : 'data-src-paisagem');
  try { v.load(); } catch (e) {}
  v.addEventListener('canplaythrough', function () { pronto = true; tentar(); });
  v.addEventListener('ended', fim);
  v.addEventListener('error', fim);
  var relogio = setInterval(function () { if (acabou || tocando) clearInterval(relogio); else tentar(); }, 200);
  setTimeout(fim, 40000);
})();
