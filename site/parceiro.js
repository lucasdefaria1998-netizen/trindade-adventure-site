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
    // Pousada é indicação (R$ 10/pessoa), nunca voucher: intro, Pix e aceite dizem isso.
    if (neg && modo === "negocio") {
      var pousada = f.elements.tipo.value === "Pousada";
      document.getElementById("introParceiro").textContent = pousada
        ? "Pousada parceira ganha R$ 10 por pessoa indicada que fechar passeio, com QR Code próprio de indicação. O voucher não vale em pousadas. Preencha os dados e envie duas fotos; ao terminar, você recebe o seu QR Code de indicação e o link do seu painel. Ele passa a valer quando a Trindade Adventure aprovar."
        : TEXTOS.negocio.intro;
      var rotuloPix = form.querySelector("[data-rotulo-pix]");
      if (rotuloPix) rotuloPix.textContent = pousada ? "Chave Pix para receber a comissão das indicações" : TEXTOS.negocio.pix;
      var aceite = document.getElementById("rotuloAceite");
      if (aceite) aceite.textContent = pousada
        ? "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras da indicação e da comissão."
        : "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras do voucher e do repasse.";
    }
  }
  // 22/12/2026: a categoria manda na oferta mostrada. Pousada só indica (R$ 10/pessoa, sem QR de
  // voucher); restaurante e demais parceiros do voucher recebem QR do voucher + indicação.
  var TIPOS_VOUCHER = ["Restaurante", "Estacionamento", "Banana boat, sofá e stand-up", "Comércio"];
  function ehPousada() { return modo === "negocio" && form.elements.tipo.value === "Pousada"; }
  function ehVoucher() { return modo === "negocio" && TIPOS_VOUCHER.indexOf(form.elements.tipo.value) >= 0; }
  function aplicarCategoria() {
    mostrarComodidades();
    if (modo !== "negocio") return;
    var pousada = ehPousada(), voucher = ehVoucher();
    var folhetoVoucher = document.querySelector("[data-folheto-voucher]");
    var folhetoPousada = document.querySelector("[data-folheto-pousada]");
    if (folhetoVoucher) folhetoVoucher.hidden = pousada;
    if (folhetoPousada) folhetoPousada.hidden = !pousada;
    if (pousada) {
      document.getElementById("introParceiro").textContent = "Pousada parceira: cadastro sem custo. Preencha os dados da pousada e envie duas fotos. Ao terminar, você recebe só o seu QR Code de indicação e o link do seu painel, e ganha R$ 10 por pessoa indicada que fechar um passeio. O voucher de R$ 60 não vale em pousadas. A indicação passa a valer quando a Trindade Adventure aprovar.";
      form.querySelector("[data-rotulo-pix]").textContent = "Chave Pix para receber suas comissões";
      document.getElementById("rotuloAceite").textContent = "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras da comissão de indicação (R$ 10 por pessoa indicada que fechar um passeio).";
    } else if (voucher) {
      var restaurante = form.elements.tipo.value === "Restaurante";
      document.getElementById("introParceiro").textContent = restaurante
        ? "Restaurante parceiro: cadastro sem custo. Preencha os dados e envie duas fotos. Ao terminar, você recebe o QR Code do voucher, o QR Code de indicação e o link do seu painel — e ganha R$ 10 por pessoa indicada que fechar um passeio pelo seu QR. O voucher e a comissão passam a valer quando a Trindade Adventure aprovar."
        : "Cadastro sem custo. Preencha os dados do seu negócio e envie duas fotos. Ao terminar, você já recebe o QR Code do voucher, o QR Code de indicação e o link do seu painel. O voucher passa a valer quando a Trindade Adventure aprovar.";
      form.querySelector("[data-rotulo-pix]").textContent = restaurante ? "Chave Pix para o repasse dos vouchers e das comissões" : "Chave Pix para o repasse dos vouchers";
      document.getElementById("rotuloAceite").textContent = restaurante
        ? "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras do voucher, do repasse e da comissão de indicação (R$ 10 por pessoa indicada que fechar um passeio)."
        : "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras do voucher e do repasse.";
    } else {
      document.getElementById("introParceiro").textContent = TEXTOS.negocio.intro;
      form.querySelector("[data-rotulo-pix]").textContent = TEXTOS.negocio.pix;
      document.getElementById("rotuloAceite").textContent = "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras do voucher, do repasse e da comissão de indicação.";
    }
  }
  document.addEventListener("change", function (e) { if (e.target && e.target.name === "tipo") aplicarCategoria(); });
  var PESSOA = { vendedor: "Vendedor", barqueiro: "Barqueiro", guia: "Guia" }; // tipo gravado para cada aba de pessoa física

  // Abas do cadastro (24/11/2026). Vendedor: só uma foto (de rosto), sem tipo de negócio nem responsável
  // (é a própria pessoa), e no fim só o QR de indicação — o QR do voucher é do balcão de um negócio.
  var TEXTOS = {
    negocio: {
      intro: "Cadastro sem custo. Preencha os dados do seu negócio e envie duas fotos. Restaurante recebe o QR Code do voucher e o de indicação e ganha R$ 10 por pessoa indicada que fechar um passeio; pousada recebe só o QR Code de indicação e também ganha R$ 10 por pessoa indicada. Ao terminar, você recebe o link do seu painel. A parceria passa a valer quando a Trindade Adventure aprovar.",
      nome: "Nome do negócio", descricao: "Fale um pouco do seu negócio", pix: "Chave Pix (repasse dos vouchers ou comissões, conforme a categoria)",
      fotos: "Duas fotos do seu negócio", foto1: "Foto 1"
    },
    vendedor: {
      intro: "Venda os passeios da Trindade Adventure e ganhe R$ 10 por pessoa que fechar o passeio pelo seu QR Code. Preencha seus dados e envie uma foto sua. Ao terminar, você recebe o seu QR Code de indicação e o link do seu painel. Sua indicação passa a valer quando a Trindade Adventure aprovar.",
      nome: "Seu nome completo", descricao: "Onde você costuma vender? (cidade, praia, hotel…)", pix: "Chave Pix para receber suas comissões",
      fotos: "Uma foto sua (de rosto)", foto1: "Sua foto"
    },
    barqueiro: {
      intro: "Barqueiro: indique os passeios da Trindade Adventure e ganhe R$ 10 por pessoa que fechar o passeio pelo seu QR Code. Preencha seus dados e envie uma foto sua. Ao terminar, você recebe o seu QR Code de indicação e o link do seu painel. Sua indicação passa a valer quando a Trindade Adventure aprovar.",
      nome: "Seu nome completo", descricao: "Qual o seu barco e onde você trabalha? (praia, ponto de saída…)", pix: "Chave Pix para receber suas comissões",
      fotos: "Uma foto sua (de rosto)", foto1: "Sua foto"
    },
    guia: {
      intro: "Guia credenciado: indique os passeios da Trindade Adventure e ganhe R$ 10 por pessoa que fechar o passeio pelo seu QR Code. Preencha seus dados, o seu código de credenciamento e envie uma foto sua. Ao terminar, você recebe o seu QR Code de indicação e o link do seu painel. Sua indicação passa a valer quando a Trindade Adventure conferir o credenciamento e aprovar.",
      nome: "Seu nome completo", descricao: "Onde você costuma guiar? (trilhas, praias, cidade…)", pix: "Chave Pix para receber suas comissões",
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
    var folhetoVoucher = document.querySelector("[data-folheto-voucher]");
    var folhetoPousada = document.querySelector("[data-folheto-pousada]");
    if (folhetoVoucher) folhetoVoucher.hidden = vend;
    if (folhetoPousada) folhetoPousada.hidden = true;
    if (vend) document.getElementById("rotuloAceite").textContent = "Li e aceito o Termo de Compromisso do Parceiro, inclusive as regras da comissão de indicação (R$ 10 por pessoa indicada que fechar um passeio).";
    document.querySelectorAll("[data-so-guia]").forEach(function (el) { el.hidden = modo !== "guia"; });
    form.elements.credenciamento.required = modo === "guia";
    aplicarCategoria();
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
  var abaInicial = (location.hash.replace(/^#/, "") || new URLSearchParams(location.search).get("tipo") || "").toLowerCase();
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
      var nomeArq = form.querySelector('[data-nome-arquivo="' + (idx + 1) + '"]');
      fotos[nome] = ""; previa.hidden = true;
      if (nomeArq) nomeArq.textContent = arq ? arq.name : "Nenhuma foto escolhida · JPEG, PNG ou WebP";
      if (!arq) return;
      reduzir(arq).then(function (d) { fotos[nome] = d; previa.src = d; previa.hidden = false; mostrar(""); })
        .catch(function () { e.target.value = ""; if (nomeArq) nomeArq.textContent = "Nenhuma foto escolhida · JPEG, PNG ou WebP"; mostrar("Não consegui usar essa foto. Tente outra (JPEG, PNG ou WebP).", true); });
    });
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = form.elements;
    var vend = !!PESSOA[modo];
    if (vend ? !fotos.foto1 : (!fotos.foto1 || !fotos.foto2)) return mostrar(vend ? "Envie uma foto sua." : "Envie as duas fotos do seu negócio.", true);
    if (modo === "guia" && !/^[A-Za-z0-9][A-Za-z0-9.\/-]{3,29}$/.test(f.credenciamento.value.trim())) return mostrar("Informe o seu código de credenciamento de guia.", true);
    if (!f.pix.value.trim()) return mostrar((vend || ehPousada()) ? "Informe a chave Pix para receber suas comissões." : f.tipo.value === "Restaurante" ? "Informe a chave Pix para o repasse dos vouchers e das comissões." : "Informe a chave Pix para o repasse dos vouchers.", true);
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

  // Fim do cadastro: QR Codes do parceiro e link secreto do painel (o token só vem nesta resposta).
  // Pousada e pessoa física só recebem QR de indicação; QR do voucher só para parceiro do voucher.
  function mostrarFim(j) {
    var tipo = j.tipo || (PESSOA[modo] || form.elements.tipo.value);
    var comissionado = !!PESSOA[modo] || tipo === "Pousada" || tipo === "Restaurante";
    var comVoucher = TIPOS_VOUCHER.indexOf(tipo) >= 0; // restaurante: voucher E comissão (23/12/2026)
    document.querySelector(".parceiro-abas").hidden = true;
    if (j.repetido) {
      document.getElementById("okTitulo").textContent = "Você já tinha cadastro";
      document.getElementById("okSub").textContent = "Recuperamos o seu acesso: o link do painel abaixo é novo e substitui o anterior.";
    }
    if (!j.codigo || !j.token || typeof qrcode !== "function") {
      // Cadastro repetido sem a mesma chave Pix: não entrega painel nem promete QR pronto.
      document.getElementById("okTexto").textContent = "Encontramos um cadastro com este nome e WhatsApp, mas a chave Pix informada é diferente da do cadastro original, então não liberamos um novo link do painel por aqui. Fale com a equipe da Trindade Adventure pelo WhatsApp para recuperar o acesso.";
      document.getElementById("okPassoAgora").innerHTML = "<b>Agora:</b> fale com a equipe para recuperar o link do seu painel.";
      document.getElementById("okPassoAprovado").innerHTML = "<b>Aprovado:</b> a sua parceria passa a valer com o QR Code já cadastrado.";
      return;
    }
    var qr = function (texto) { var q = qrcode(0, "M"); q.addData(texto); q.make(); return q.createSvgTag(4, 2); };
    document.getElementById("okCaixaVoucher").hidden = !comVoucher;
    if (comVoucher) document.getElementById("okQrVoucher").innerHTML = qr(location.origin + "/v/" + j.codigo);
    document.getElementById("okQrIndicacao").innerHTML = qr(location.origin + "/p/" + j.codigo);
    document.getElementById("okTextoIndicacao").textContent = comissionado
      ? "Para cartões e adesivos: quem lê e fecha um passeio gera R$ 10 por pessoa para você."
      : "Para cartões e adesivos.";
    document.getElementById("okTexto").textContent = j.vaga
      ? "Cadastro ligado ao QR " + j.vaga + " que você recebeu. Ele passa a valer assim que a Trindade Adventure aprovar o cadastro (a equipe chama você no WhatsApp)."
      : comissionado
        ? "Seu QR Code de indicação já está pronto. Você ganha R$ 10 por pessoa indicada que fechar um passeio por ele. A indicação passa a valer assim que a Trindade Adventure aprovar o cadastro (a equipe chama você no WhatsApp)."
        : "Seus QR Codes já estão prontos. O voucher passa a valer assim que a Trindade Adventure aprovar o cadastro (a equipe chama você no WhatsApp).";
    document.getElementById("okPassoAgora").innerHTML = comissionado
      ? "<b>Agora:</b> guarde o link do seu painel e o seu QR Code de indicação, logo abaixo."
      : "<b>Agora:</b> guarde o link do seu painel e os seus QR Codes, logo abaixo.";
    document.getElementById("okPassoAprovado").innerHTML = comissionado
      ? "<b>Aprovado:</b> a sua indicação passa a valer e você ganha R$ 10 por pessoa indicada que fechar um passeio."
      : "<b>Aprovado:</b> o seu negócio aparece na página Onde usar meu voucher e os QR Codes passam a valer.";
    document.getElementById("okAjudaPainel").innerHTML = comissionado
      ? "<b>Seu painel:</b> guarde este link — é o seu acesso para ver suas indicações e comissões e imprimir o QR Code de indicação. Não compartilhe."
      : "<b>Seu painel:</b> guarde este link — é o seu acesso para ver os vouchers e imprimir os QR Codes. Não compartilhe.";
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
