"use strict";
/* Login do painel (24/11/2026): POST /api/painel/entrar; o servidor devolve o cookie da sessão (HttpOnly). */
(function () {
  var f = document.getElementById("formEntrar"), msg = document.getElementById("msgEntrar"), b = document.getElementById("botaoEntrar");
  if (!f) return;
  f.elements.usuario.focus();
  f.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!f.elements.usuario.value.trim() || !f.elements.senha.value) { msg.className = "parceiro-msg erro"; msg.textContent = "Preencha usuário e senha."; return; }
    b.disabled = true; msg.className = "parceiro-msg"; msg.textContent = "Entrando…";
    fetch("/api/painel/entrar", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ usuario: f.elements.usuario.value, senha: f.elements.senha.value }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (x.j && x.j.ok) { location.replace("/admin"); return; }
        f.elements.senha.value = "";
        msg.className = "parceiro-msg erro";
        msg.textContent = x.r.status === 429 ? "Muitas tentativas. Espere alguns minutos e tente de novo." : (x.j && x.j.erro) || "Não foi possível entrar.";
        b.disabled = false; f.elements.senha.focus();
      })
      .catch(function () { msg.className = "parceiro-msg erro"; msg.textContent = "Sem conexão. Tente de novo."; b.disabled = false; });
  });
})();
