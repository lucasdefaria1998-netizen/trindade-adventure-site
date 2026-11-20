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

/* Abertura com vídeo (19/11/2026): só na home, uma vez por carregamento. Enquanto toca, o título fica escondido
   (html.abertura-tocando); no fim o vídeo para no último quadro e o título aparece (html.abertura-fim). Não toca com
   "movimento reduzido", com economia de dados ou se o navegador recusar o autoplay: aí fica a foto do último quadro
   com o título, como sempre. Se travar, em 20 s o título aparece do mesmo jeito. */
(function () {
  var r = document.documentElement, v = document.querySelector('video[data-abertura]');
  if (!v || location.pathname !== '/') return;
  var reduzido = r.getAttribute('data-motion') === 'paused' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var economia = navigator.connection && (navigator.connection.saveData || /(^|-)2g$/.test(navigator.connection.effectiveType || ''));
  if (reduzido || economia || typeof v.play !== 'function') return;
  var retrato = window.matchMedia && matchMedia('(max-width: 640px)').matches;
  var acabou = false;
  var fim = function () {
    if (acabou) return; acabou = true;
    r.classList.remove('abertura-tocando');
    if (v.readyState >= 2 && !v.error) r.classList.add('abertura-fim'); else v.removeAttribute('src');
  };
  v.poster = v.getAttribute(retrato ? 'data-poster-retrato' : 'data-poster-paisagem');
  v.src = v.getAttribute(retrato ? 'data-src-retrato' : 'data-src-paisagem');
  v.muted = true;
  r.classList.add('abertura-tocando');
  v.addEventListener('ended', fim);
  v.addEventListener('error', fim);
  setTimeout(fim, 20000);
  var tocar = function () { var p = v.play(); if (p && p.catch) p.catch(fim); };
  // Com a tela de carregamento, começa quando ela sai (para o visitante ver o vídeo desde o primeiro segundo).
  if (r.classList.contains('carregando')) {
    var espera = setInterval(function () { if (!r.classList.contains('carregando')) { clearInterval(espera); tocar(); } }, 100);
  } else tocar();
})();
