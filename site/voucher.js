"use strict";
/* Página do QR de voucher (/v/<código>), no balcão do restaurante ou do parceiro do voucher (nunca em pousada). */
(function () {
  var m = /^\/v\/([a-z2-7]{8})\/?$/.exec(location.pathname);
  var $ = function (id) { return document.getElementById(id); };
  var erro = function (t) { $("vErro").textContent = t; $("vErro").hidden = false; $("vSub").textContent = ""; };
  if (!m) return erro("QR Code inválido.");
  var codigo = m[1];
  var real = function (n) { return "R$ " + Number(n || 0).toLocaleString("pt-BR"); };

  fetch("/api/parceiros/publico?c=" + codigo).then(function (r) { return r.json(); }).then(function (j) {
    if (!j || !j.ok) return erro((j && j.erro) || "Parceiro não encontrado.");
    $("vSub").textContent = "Você está em:";
    $("vNome").textContent = j.nome;
    $("vTipo").textContent = j.tipo;
    $("vDescricao").textContent = j.descricao || "";
    if (j.instagram) { var a = $("vInsta"); a.href = "https://instagram.com/" + encodeURIComponent(j.instagram); a.textContent = "@" + j.instagram; a.hidden = false; }
    if (j.ativo) {
      [1, 2].forEach(function (n) {
        var img = document.createElement("img");
        img.src = "/api/parceiros/publico/foto?c=" + codigo + "&n=" + n;
        img.alt = "Foto " + n + " de " + j.nome; img.loading = "lazy"; img.decoding = "async";
        img.onerror = function () { img.remove(); };
        $("vFotos").appendChild(img);
      });
      $("vForm").hidden = false;
    } else {
      $("vErro").textContent = "Este parceiro ainda está em aprovação pela Trindade Adventure. O voucher ainda não pode ser usado aqui.";
      $("vErro").hidden = false;
    }
    $("vParceiro").hidden = false;
  }).catch(function () { erro("Sem conexão. Tente de novo."); });

  $("vForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var botao = $("vEnviar"), msg = $("vMsg");
    botao.disabled = true; msg.className = "parceiro-msg"; msg.textContent = "Conferindo a reserva…";
    fetch("/api/vouchers", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ parceiro: codigo, reserva: $("vForm").elements.reserva.value }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (j) {
        if (j && j.ok) {
          $("vForm").hidden = true;
          $("vNumero").textContent = j.numero;
          $("vResumo").textContent = j.parceiro + " · " + j.pessoas + (j.pessoas === 1 ? " pessoa" : " pessoas") + " · " + real(j.valor) + (j.repetido ? " (já confirmado antes)" : "");
          $("vOk").hidden = false;
          window.scrollTo(0, 0);
          return;
        }
        msg.className = "parceiro-msg erro"; msg.textContent = (j && j.erro) || "Não foi possível confirmar agora."; botao.disabled = false;
      })
      .catch(function () { msg.className = "parceiro-msg erro"; msg.textContent = "Sem conexão. Tente de novo."; botao.disabled = false; });
  });
})();
