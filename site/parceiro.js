"use strict";
/* Cadastro de parceiro (página /parceiro, destino do QR do convite).
   As fotos são reduzidas aqui (canvas → JPEG) para caberem no limite do servidor (330 mil caracteres cada). */
(function () {
  var form = document.getElementById("formParceiro");
  if (!form) return;
  var msg = document.getElementById("msgParceiro");
  var botao = document.getElementById("enviarParceiro");
  var convite = new URLSearchParams(location.search).get("c") || "";
  var LIMITE = 330000;
  var fotos = { foto1: "", foto2: "" };
  var termoVersao = "";

  // Termo de compromisso: o texto vem do servidor (fonte única); a caixa de aceite só libera depois de carregar.
  fetch("/api/parceiros/termo").then(function (r) { return r.json(); }).then(function (j) {
    if (!j || !j.ok) throw new Error();
    termoVersao = j.versao;
    var caixa = document.getElementById("termoTexto");
    caixa.textContent = "";
    j.secoes.forEach(function (sec) {
      var h = document.createElement("h3"); h.textContent = sec[0];
      var p = document.createElement("p"); p.textContent = sec[1];
      caixa.appendChild(h); caixa.appendChild(p);
    });
    var v = document.createElement("p"); v.className = "parceiro-termo-versao"; v.textContent = "Versão " + j.versao;
    caixa.appendChild(v);
    document.getElementById("aceiteTermo").disabled = false;
  }).catch(function () { document.getElementById("termoTexto").textContent = "Não foi possível carregar o termo. Recarregue a página."; });

  function mostrar(texto, erro) { msg.textContent = texto || ""; msg.className = "parceiro-msg" + (erro ? " erro" : ""); }

  function reduzir(arquivo) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(arquivo);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var lados = [1000, 800, 640], qualidades = [0.8, 0.65, 0.5];
        for (var i = 0; i < lados.length; i++) {
          var esc = Math.min(1, lados[i] / Math.max(img.naturalWidth, img.naturalHeight));
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(img.naturalWidth * esc));
          c.height = Math.max(1, Math.round(img.naturalHeight * esc));
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          for (var j = 0; j < qualidades.length; j++) {
            var d = c.toDataURL("image/jpeg", qualidades[j]);
            if (d.length <= LIMITE) return resolve(d);
          }
        }
        reject(new Error("grande"));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("invalida")); };
      img.src = url;
    });
  }

  ["foto1", "foto2"].forEach(function (nome, idx) {
    form.elements[nome].addEventListener("change", function (e) {
      var arq = e.target.files && e.target.files[0];
      var previa = form.querySelector('[data-previa="' + (idx + 1) + '"]');
      fotos[nome] = ""; previa.hidden = true;
      if (!arq) return;
      reduzir(arq).then(function (d) { fotos[nome] = d; previa.src = d; previa.hidden = false; mostrar(""); })
        .catch(function () { e.target.value = ""; mostrar("Não consegui usar essa foto. Tente outra (JPEG, PNG ou WebP).", true); });
    });
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = form.elements;
    if (!fotos.foto1 || !fotos.foto2) return mostrar("Envie as duas fotos do seu negócio.", true);
    if (!f.pix.value.trim()) return mostrar("Informe a chave Pix para o repasse dos vouchers.", true);
    if (!f.aceiteTermo.checked || !termoVersao) return mostrar("Leia e aceite o Termo de Compromisso do Parceiro.", true);
    botao.disabled = true; mostrar("Enviando…");
    fetch("/api/parceiros/cadastro", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        convite: convite, nome: f.nome.value, tipo: f.tipo.value, responsavel: f.responsavel.value,
        whatsapp: f.whatsapp.value, instagram: f.instagram.value, descricao: f.descricao.value,
        foto1: fotos.foto1, foto2: fotos.foto2,
        pix: f.pix.value, aceiteTermo: f.aceiteTermo.checked === true, termoVersao: termoVersao
      })
    }).then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (x.j && x.j.ok) { form.hidden = true; mostrarFim(x.j); document.getElementById("okParceiro").hidden = false; window.scrollTo(0, 0); return; }
        mostrar((x.j && x.j.erro) || "Não foi possível enviar agora. Tente de novo em instantes.", true);
        botao.disabled = false;
      })
      .catch(function () { mostrar("Sem conexão. Tente de novo.", true); botao.disabled = false; });
  });

  // Fim do cadastro: QR codes do parceiro e link secreto do painel (o token só vem nesta resposta).
  function mostrarFim(j) {
    if (!j.codigo || !j.token || typeof qrcode !== "function") return;
    var qr = function (texto) { var q = qrcode(0, "M"); q.addData(texto); q.make(); return q.createSvgTag(4, 2); };
    document.getElementById("okQrVoucher").innerHTML = qr(location.origin + "/v/" + j.codigo);
    document.getElementById("okQrIndicacao").innerHTML = qr(location.origin + "/p/" + j.codigo);
    var link = location.origin + "/painel-parceiro#t=" + j.token;
    document.getElementById("okLink").value = link;
    document.getElementById("okAbrir").href = link;
    document.getElementById("okWa").href = "https://wa.me/?text=" + encodeURIComponent("Meu painel de parceiro Trindade Adventure (não compartilhe): " + link);
    document.getElementById("okCopiar").addEventListener("click", function () {
      var campo = document.getElementById("okLink"); campo.select();
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).catch(function () { document.execCommand && document.execCommand("copy"); }).then(function () { document.getElementById("okCopiar").textContent = "Copiado!"; });
    });
    document.getElementById("okPainel").hidden = false;
    document.getElementById("okQrs").hidden = false;
  }
})();
