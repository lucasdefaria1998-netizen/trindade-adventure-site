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
