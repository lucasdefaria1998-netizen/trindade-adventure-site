"use strict";
/* Cadastro de parceiro (página /parceiro, destino do QR do convite).
   As fotos são reduzidas aqui (canvas → JPEG) para caberem no limite do servidor (330 mil caracteres cada). */
(function () {
  var form = document.getElementById("formParceiro");
  if (!form) return;
  var msg = document.getElementById("msgParceiro");
  var botao = document.getElementById("enviarParceiro");
  var convite = new URLSearchParams(location.search).get("c") || "";
  // QR em branco (07/12/2026): o crachá já impresso traz /p/<código> → /parceiro?vaga=<código>. O cadastro
  // ocupa essa vaga e o QR impresso passa a ser o deste vendedor depois da aprovação.
  var vaga = (new URLSearchParams(location.search).get("vaga") || "").toLowerCase();
  if (!/^[a-z2-7]{8}$/.test(vaga)) vaga = "";
  // 12/12/2026: quem fechou a página e voltou por outro link continua no mesmo QR (guardado 3 dias neste aparelho).
  // O aviso acima do formulário mostra a ligação e deixa desfazer (celular emprestado, QR de outra pessoa).
  var CHAVE_VAGA = "trindade.vaga", tipoGuardado = "";
  function esquecerVaga() { vaga = ""; try { localStorage.removeItem(CHAVE_VAGA); } catch (e) {} var a = document.getElementById("avisoVaga"); if (a) a.remove(); }
  try {
    if (vaga) localStorage.setItem(CHAVE_VAGA, JSON.stringify({ c: vaga, t: Date.now(), tipo: new URLSearchParams(location.search).get("tipo") || "" }));
    else {
      var g = JSON.parse(localStorage.getItem(CHAVE_VAGA) || "null");
      if (g && /^[a-z2-7]{8}$/.test(g.c) && Date.now() - g.t < 3 * 86400000) { vaga = g.c; tipoGuardado = String(g.tipo || ""); }
    }
  } catch (e) { /* sem armazenamento: vale só o endereço */ }
  if (vaga) {
    var aviso = document.createElement("p");
    aviso.id = "avisoVaga"; aviso.className = "parceiro-aviso-vaga";
    aviso.textContent = "Este cadastro será ligado ao QR impresso que você leu. ";
    var desfazer = document.createElement("button");
    desfazer.type = "button"; desfazer.textContent = "Não é o meu QR";
    desfazer.addEventListener("click", esquecerVaga);
    aviso.appendChild(desfazer);
    form.insertBefore(aviso, form.firstChild);
  }
  var LIMITE = 330000;
  var fotos = { foto1: "", foto2: "" };
  var termoVersao = "";
  var modo = "negocio"; // "negocio" (restaurante, pousada, estacionamento), "vendedor" ou "barqueiro" (pessoas físicas que indicam os passeios)
  var ABAS = ["negocio", "vendedor", "barqueiro", "guia"];
  // 02/12/2026: o restaurante marca com checks o que oferece (só aparece com a categoria Restaurante).
  function mostrarComodidades() {
    var f = document.querySelector("form"), bloco = document.querySelector("[data-so-restaurante]");
    if (!f || !bloco || !f.elements.tipo) return;
    var neg = !f.elements.tipo.closest("[hidden]");
    bloco.hidden = !(neg && f.elements.tipo.value === "Restaurante");
  }
  document.addEventListener("change", function (e) { if (e.target && e.target.name === "tipo") mostrarComodidades(); });
  var PESSOA = { vendedor: "Vendedor", barqueiro: "Barqueiro", guia: "Guia" }; // tipo gravado para cada aba de pessoa física

  // Abas do cadastro (24/11/2026). Vendedor: só uma foto (de rosto), sem tipo de negócio nem responsável
  // (é a própria pessoa), e no fim só o QR de indicação — o QR do voucher é do balcão de um negócio.
  var TEXTOS = {
    negocio: {
      intro: "Preencha os dados do seu negócio e envie duas fotos. Ao terminar, você já recebe os seus QR codes (voucher e indicação) e o link do seu painel. O voucher passa a valer quando a Trindade Adventure aprovar.",
      nome: "Nome do negócio", descricao: "Fale um pouco do seu negócio", pix: "Chave Pix para o repasse dos vouchers",
      fotos: "Duas fotos do seu negócio", foto1: "Foto 1"
    },
    vendedor: {
      intro: "Venda os passeios da Trindade Adventure e ganhe R$ 10 por pessoa que fechar o passeio pelo seu QR code. Preencha seus dados e envie uma foto sua. Ao terminar, você recebe o seu QR code de indicação e o link do seu painel. Sua indicação passa a valer quando a Trindade Adventure aprovar.",
      nome: "Seu nome completo", descricao: "Onde você costuma vender? (cidade, praia, hotel…)", pix: "Chave Pix para receber pelas suas vendas",
      fotos: "Uma foto sua (de rosto)", foto1: "Sua foto"
    },
    barqueiro: {
      intro: "Barqueiro: indique os passeios da Trindade Adventure. Preencha seus dados e envie uma foto sua. Ao terminar, você recebe o seu QR code de indicação e o link do seu painel. Sua indicação passa a valer quando a Trindade Adventure aprovar.",
      nome: "Seu nome completo", descricao: "Qual o seu barco e onde você trabalha? (praia, ponto de saída…)", pix: "Chave Pix para receber pelas suas indicações",
      fotos: "Uma foto sua (de rosto)", foto1: "Sua foto"
    },
    guia: {
      intro: "Guia credenciado: indique os passeios da Trindade Adventure. Preencha seus dados, o seu código de credenciamento e envie uma foto sua. Ao terminar, você recebe o seu QR code de indicação e o link do seu painel. Sua indicação passa a valer quando a Trindade Adventure conferir o credenciamento e aprovar.",
      nome: "Seu nome completo", descricao: "Onde você costuma guiar? (trilhas, praias, cidade…)", pix: "Chave Pix para receber pelas suas indicações",
      fotos: "Uma foto sua (de rosto)", foto1: "Sua foto"
    }
  };
  function trocarAba(novo) {
    modo = ABAS.indexOf(novo) >= 0 ? novo : "negocio";
    var t = TEXTOS[modo], vend = !!PESSOA[modo];
    document.querySelectorAll("[data-aba]").forEach(function (b) {
      var sel = b.dataset.aba === modo;
      b.setAttribute("aria-selected", sel ? "true" : "false"); b.tabIndex = sel ? 0 : -1;
    });
    document.getElementById("introParceiro").textContent = t.intro;
    [["[data-rotulo-nome]", "nome"], ["[data-rotulo-descricao]", "descricao"], ["[data-rotulo-pix]", "pix"], ["[data-rotulo-fotos]", "fotos"], ["[data-rotulo-foto1]", "foto1"]]
      .forEach(function (x) { form.querySelector(x[0]).textContent = t[x[1]]; });
    document.querySelectorAll("[data-so-negocio]").forEach(function (el) { el.hidden = vend; });
    document.querySelectorAll("[data-so-pessoa]").forEach(function (el) { el.hidden = !vend; });
    document.querySelectorAll("[data-so-guia]").forEach(function (el) { el.hidden = modo !== "guia"; });
    form.elements.credenciamento.required = modo === "guia";
    mostrarComodidades();
    form.elements.tipo.required = !vend; form.elements.responsavel.required = !vend; form.elements.foto2.required = !vend;
    form.elements.nome.autocomplete = vend ? "name" : "organization";
    mostrar("");
  }
  document.querySelectorAll("[data-aba]").forEach(function (b) {
    b.addEventListener("click", function () { trocarAba(b.dataset.aba); });
    b.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      var i = ABAS.indexOf(b.dataset.aba) + (e.key === "ArrowRight" ? 1 : -1);
      var outro = document.querySelector('[data-aba="' + ABAS[(i + ABAS.length) % ABAS.length] + '"]');
      trocarAba(outro.dataset.aba); outro.focus();
    });
  });
  var abaInicial = (location.hash.replace(/^#/, "") || new URLSearchParams(location.search).get("tipo") || tipoGuardado).toLowerCase();
  if (PESSOA[abaInicial]) trocarAba(abaInicial);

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
    var vend = !!PESSOA[modo];
    if (vend ? !fotos.foto1 : (!fotos.foto1 || !fotos.foto2)) return mostrar(vend ? "Envie uma foto sua." : "Envie as duas fotos do seu negócio.", true);
    if (modo === "guia" && !/^[A-Za-z0-9][A-Za-z0-9.\/-]{3,29}$/.test(f.credenciamento.value.trim())) return mostrar("Informe o seu código de credenciamento de guia.", true);
    if (!f.pix.value.trim()) return mostrar("Informe a chave Pix para o repasse dos vouchers.", true);
    if (!f.aceiteTermo.checked || !termoVersao) return mostrar("Leia e aceite o Termo de Compromisso do Parceiro.", true);
    botao.disabled = true; mostrar("Enviando…");
    fetch("/api/parceiros/cadastro", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        convite: convite, vaga: vaga, nome: f.nome.value, tipo: vend ? PESSOA[modo] : f.tipo.value, responsavel: vend ? f.nome.value : f.responsavel.value,
        whatsapp: f.whatsapp.value, instagram: f.instagram.value, descricao: f.descricao.value, credenciamento: modo === "guia" ? f.credenciamento.value : "",
        foto1: fotos.foto1, foto2: vend ? "" : fotos.foto2,
        comodidades: !vend && f.tipo.value === "Restaurante" ? [].map.call(form.querySelectorAll('input[name="comodidades"]:checked'), function (c) { return c.value; }) : [],
        pix: f.pix.value, aceiteTermo: f.aceiteTermo.checked === true, termoVersao: termoVersao
      })
    }).then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (j) { return { r: r, j: j }; }); })
      .then(function (x) {
        if (x.j && x.j.ok) {
          try { localStorage.removeItem(CHAVE_VAGA); } catch (e) {}
          form.hidden = true; mostrarFim(x.j);
          // Tela de parabéns sozinha: some o topo e o folheto, o foco vai para o título.
          ["parceiro-topo", "parceiro-folheto"].forEach(function (c) { document.querySelectorAll("." + c).forEach(function (el) { el.hidden = true; }); });
          document.getElementById("okParceiro").hidden = false; window.scrollTo(0, 0);
          var t = document.getElementById("okTitulo"); if (t) t.focus();
          return;
        }
        mostrar((x.j && x.j.erro) || "Não foi possível enviar agora. Tente de novo em instantes.", true);
        botao.disabled = false;
      })
      .catch(function () { mostrar("Sem conexão. Tente de novo.", true); botao.disabled = false; });
  });

  // Fim do cadastro: QR codes do parceiro e link secreto do painel (o token só vem nesta resposta).
  function mostrarFim(j) {
    if (!j.codigo || !j.token || typeof qrcode !== "function") return;
    var qr = function (texto) { var q = qrcode(0, "M"); q.addData(texto); q.make(); return q.createSvgTag(4, 2); };
    document.querySelector(".parceiro-abas").hidden = true;
    if (PESSOA[modo]) {
      document.getElementById("okCaixaVoucher").hidden = true;
      document.getElementById("okTexto").textContent = j.vaga
        ? "Cadastro ligado ao QR " + j.vaga + " que você recebeu. Ele passa a valer assim que a Trindade Adventure aprovar o cadastro (a equipe chama você no WhatsApp)."
        : "Seu QR code de indicação já está pronto. Ele passa a valer assim que a Trindade Adventure aprovar o cadastro (a equipe chama você no WhatsApp).";
    }
    else document.getElementById("okQrVoucher").innerHTML = qr(location.origin + "/v/" + j.codigo);
    document.getElementById("okQrIndicacao").innerHTML = qr(location.origin + "/p/" + j.codigo);
    var link = location.origin + "/painel-parceiro#t=" + j.token;
    document.getElementById("okLink").value = link;
    document.getElementById("okAbrir").href = link;
    document.getElementById("okWa").href = "https://wa.me/?text=" + encodeURIComponent((PESSOA[modo] ? "Meu painel de " + PESSOA[modo].toLowerCase() : "Meu painel de parceiro") + " Trindade Adventure (não compartilhe): " + link);
    document.getElementById("okCopiar").addEventListener("click", function () {
      var campo = document.getElementById("okLink"); campo.select();
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).catch(function () { document.execCommand && document.execCommand("copy"); }).then(function () { document.getElementById("okCopiar").textContent = "Copiado!"; });
    });
    document.getElementById("okPainel").hidden = false;
    document.getElementById("okQrs").hidden = false;
  }
})();
