/* 11/12/2026: botão "deslize para reservar" em vidro (inspirado no GlassSlideToConfirm de
   github.com/bilalgursen/liquid-glass, MIT; versão sem React/WebGL). O elemento é um <a> comum:
   sem JS, ou pelo teclado (Enter), funciona como link. Arrastar a bolha até o fim abre o link;
   soltar antes, ela volta. */
(function () {
  document.querySelectorAll("[data-deslizar]").forEach(function (el) {
    var bolha = el.querySelector(".deslizar-bolha"), fill = el.querySelector(".deslizar-preenche");
    var inicioX = 0, x = 0, max = 0, arrastando = false, moveu = false;
    function por(v) { el.style.setProperty("--x", v + "px"); el.style.setProperty("--p", max ? v / max : 0); }
    function soltar() {
      if (!arrastando) return; arrastando = false; el.classList.remove("arrastando");
      if (x >= max * 0.9) { por(max); el.classList.add("feito"); setTimeout(function () { el.click(); setTimeout(function () { el.classList.remove("feito"); por(0); }, 600); }, 220); }
      else por(0);
    }
    bolha.addEventListener("pointerdown", function (e) {
      arrastando = true; moveu = false; x = 0; inicioX = e.clientX; max = el.clientWidth - bolha.offsetWidth - 8;
      el.classList.add("arrastando"); bolha.setPointerCapture(e.pointerId); e.preventDefault();
    });
    bolha.addEventListener("pointermove", function (e) {
      if (!arrastando) return; x = Math.max(0, Math.min(max, e.clientX - inicioX)); if (x > 4) moveu = true; por(x);
    });
    bolha.addEventListener("pointerup", soltar); bolha.addEventListener("pointercancel", soltar);
    // Clique solto na faixa (sem arrastar) não navega: o gesto é deslizar. Teclado (Enter) continua.
    el.addEventListener("click", function (e) {
      if (e.isTrusted && e.detail > 0 && !el.classList.contains("feito")) { e.preventDefault(); e.stopImmediatePropagation(); el.classList.add("dica"); setTimeout(function () { el.classList.remove("dica"); }, 600); }
    }, true);
  });
})();
