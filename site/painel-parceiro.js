"use strict";
/* Painel do parceiro: o acesso é o #t=<token> do endereço (não vai para o servidor como URL; segue no header). */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var token = (new URLSearchParams(location.hash.slice(1))).get("t") || "";
  var real = function (n) { return "R$ " + Number(n || 0).toLocaleString("pt-BR"); };
  var dataBR = function (iso) { return iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : ""; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var erro = function (t) { $("pErro").textContent = t; $("pErro").hidden = false; $("pSub").textContent = ""; };
  var dados = null;

  function qrSvg(texto, celula) { var q = qrcode(0, "M"); q.addData(texto); q.make(); return q.createSvgTag(celula || 4, 2); }
  function imprimir(titulo, sub, url) {
    var w = window.open("", "_blank");
    if (!w) return alert("Permita janelas novas para imprimir.");
    w.document.write('<!doctype html><meta charset="utf-8"><title>' + esc(titulo) + '</title><style>body{font-family:system-ui,sans-serif;text-align:center;margin:40px;color:#0a4526}svg{width:320px;height:320px}h1{font-size:26px;margin:0 0 6px}p{color:#333;margin:4px 0}</style>' +
      "<h1>" + esc(titulo) + "</h1><p>" + esc(sub) + "</p>" + qrSvg(url, 8) + "<p><small>" + esc(url) + "</small></p>");
    w.document.close(); w.focus(); setTimeout(function () { w.print(); }, 300);
  }

  function carregar() {
    if (!/^[0-9a-f]{48}$/.test(token)) return erro("Link do painel inválido. Use o link que apareceu no fim do cadastro ou peça um novo à Trindade Adventure.");
    fetch("/api/parceiro/painel", { headers: { "x-parceiro-token": token } })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (j) {
        if (!j || !j.ok) return erro((j && j.erro) || "Não foi possível abrir o painel.");
        dados = j;
        var p = j.parceiro;
        desenharGrafico(j); mostrarComodidades(p); $("pBusca").hidden = !Rec;
        $("pTitulo").textContent = p.nome;
        var vend = ["Vendedor", "Barqueiro", "Guia", "Pousada"].includes(p.tipo); // só indicação: comissão, sem voucher
        var restaurante = p.tipo === "Restaurante"; // 23/12/2026: aceita voucher E ganha comissão de indicação
        var aprovado = p.tipo === "Pousada" ? "aprovada" : "aprovado";
        $("pSub").textContent = p.tipo + " parceir" + (p.tipo === "Pousada" ? "a" : "o") + " · Trindade Adventure" + (p.status === "ativo" ? " · " + aprovado : p.status === "recusado" ? " · desativado" : "");
        $("pPendente").textContent = vend
          ? "Seu cadastro está em aprovação. O QR Code de indicação já pode ser impresso; a comissão de R$ 10 por pessoa indicada passa a valer assim que a Trindade Adventure aprovar."
          : restaurante
          ? "Seu cadastro está em aprovação. Os QR Codes já podem ser impressos; o voucher e a comissão de R$ 10 por pessoa indicada passam a valer assim que a Trindade Adventure aprovar."
          : "Seu cadastro está em aprovação. Os QR Codes já podem ser impressos; o voucher passa a valer assim que a Trindade Adventure aprovar.";
        $("pPendente").hidden = p.status !== "pendente";
        $("pMicDica").textContent = p.tipo === "Restaurante"
          ? "Toque e fale: “minhas vendas”, “imprimir QR”, “o que tenho no restaurante”, “atualizar”."
          : vend ? "Toque e fale: “minhas indicações”, “imprimir QR”, “atualizar”."
          : "Toque e fale: “minhas vendas”, “imprimir QR”, “atualizar”.";
        var rep = $("pRepasse");
        var comRest = restaurante && j.comissoes ? j.comissoes.totais : null;
        rep.textContent = (vend ? "Você ganha R$ 10 por pessoa de cada passeio fechado por quem leu o seu QR Code. A comissão conta quando o passeio é pago e vai por Pix" + (p.pix ? " na chave " + p.pix : "") + "."
          : "Repasse dos vouchers: todo dia a partir das 19h, por Pix" + (p.pix ? " na chave " + p.pix : "") + "." +
            (restaurante ? " Você também ganha R$ 10 por pessoa de cada passeio fechado por quem leu o seu QR Code de indicação (inclusive a plaquinha do voucher); a comissão conta quando o passeio é pago." +
              (comRest ? " Comissão de indicação: " + real(comRest.aReceber) + " a receber · " + real(comRest.pago) + " já recebido." : "") : "")) +
          (p.termoVersao ? " Termo de compromisso aceito em " + dataBR(p.termoAceitoEm) + "." : " Termo de compromisso ainda não aceito — fale com a equipe.");
        rep.hidden = false;
        $("pQtd").textContent = j.totais.quantidade; $("pPessoas").textContent = j.totais.pessoas;
        $("pValor").textContent = real(j.totais.valor); $("pScans").textContent = p.escaneamentos;
        var uv = location.origin + "/v/" + p.codigo, ui = location.origin + "/p/" + p.codigo;
        $("qrVoucher").innerHTML = qrSvg(uv, 4); $("urlVoucher").textContent = uv;
        $("qrIndicacao").innerHTML = qrSvg(ui, 4); $("urlIndicacao").textContent = ui;
        $("pVouchers").innerHTML = j.vouchers.map(function (v) {
          return "<tr><td><b>" + esc(v.numero) + "</b></td><td>" + esc(dataBR(v.data_passeio)) + "</td><td>" + esc(v.reserva_codigo) + "</td><td>" + Number(v.pessoas) + "</td><td>" + real(v.valor) + "</td></tr>";
        }).join("");
        $("pVazio").hidden = j.vouchers.length > 0;
        ["pResumo", "pQrs", "pLista"].forEach(function (id) { $(id).hidden = false; });
        // Vendedor: só o QR de indicação (o voucher é usado no balcão de um negócio parceiro) e as comissões.
        if (vend) {
          $("caixaVoucher").hidden = true;
          var c = j.comissoes || { lista: [], totais: { aReceber: 0, pago: 0, pessoas: 0, porPessoa: 10 } };
          var SIT = { a_receber: "a receber", paga: "paga", aguardando: "aguardando pagamento do cliente", cancelada: "cancelada" };
          $("pQtd").textContent = c.totais.pessoas; $("rQtd").textContent = "pessoas indicadas";
          $("pPessoas").textContent = real(c.totais.aReceber); $("rPessoas").textContent = "a receber";
          $("pValor").textContent = real(c.totais.pago); $("rValor").textContent = "já recebido";
          $("pListaTitulo").textContent = "Suas indicações (" + real(c.totais.porPessoa) + " por pessoa)";
          $("pCabecalho").innerHTML = "<tr><th>Reserva</th><th>Data</th><th>Pessoas</th><th>Comissão</th><th>Situação</th></tr>";
          $("pVouchers").innerHTML = c.lista.map(function (v) {
            return "<tr><td><b>" + esc(v.reserva) + "</b></td><td>" + esc(dataBR(v.data)) + "</td><td>" + Number(v.pessoas) + "</td><td>" + real(v.valor) + "</td><td>" + esc(SIT[v.situacao] || v.situacao) + "</td></tr>";
          }).join("");
          $("pVazio").textContent = "Nenhuma indicação ainda. Quando alguém ler o seu QR Code e fechar um passeio, a indicação aparece aqui.";
          $("pVazio").hidden = c.lista.length > 0;
        }
      })
      .catch(function () { erro("Sem conexão. Tente de novo."); });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-imprimir]");
    if (!b || !dados) return;
    var p = dados.parceiro;
    if (b.dataset.imprimir === "voucher") imprimir(p.nome + " aceita o voucher da Trindade Adventure", "Leia o QR Code no dia do passeio e digite o código da reserva para usar o seu voucher", location.origin + "/v/" + p.codigo);
    else imprimir("Conheça os passeios da Trindade Adventure", "Indicação de " + p.nome, location.origin + "/p/" + p.codigo);
  });

  /* ---------- 02/12/2026: gráfico dos últimos 30 dias, comodidades e voz ---------- */
  function desenharGrafico(j) {
    var vend = j.comissoes && ["Vendedor", "Barqueiro", "Guia", "Pousada"].includes(j.parceiro.tipo);
    var itens = vend ? j.comissoes.lista.filter(function (c) { return c.situacao === "a_receber" || c.situacao === "paga"; }).map(function (c) { return { dia: c.data, n: c.pessoas, v: c.valor }; })
      : j.vouchers.map(function (v) { return { dia: String(v.criado_em || v.data_passeio).slice(0, 10), n: Number(v.pessoas), v: Number(v.valor) }; });
    var por = {}; itens.forEach(function (x) { por[x.dia] = por[x.dia] || { n: 0, v: 0 }; por[x.dia].n += x.n; por[x.dia].v += x.v; });
    var hoje = new Date(Date.now() - 3 * 3600000), dias = [];
    for (var i = 29; i >= 0; i--) { var d = new Date(hoje - i * 86400000).toISOString().slice(0, 10); dias.push({ dia: d, n: (por[d] || {}).n || 0, v: (por[d] || {}).v || 0 }); }
    var max = Math.max.apply(null, [1].concat(dias.map(function (x) { return x.n; }))), W = 600, H = 150, base = H - 20, lw = W / 30;
    var svg = dias.map(function (x, i) {
      var h = x.n / max * (base - 6), bx = i * lw + lw * 0.15, bw = lw * 0.7;
      return '<g class="g-dia" data-dia="' + x.dia + '" data-txt="' + esc(dataBR(x.dia) + ": " + x.n + (x.n === 1 ? " pessoa" : " pessoas") + " · " + real(x.v)) + '"><rect x="' + (i * lw) + '" y="0" width="' + lw + '" height="' + base + '" fill="transparent"/>' +
        (h > 0 ? '<rect class="g-barra" x="' + bx + '" y="' + (base - h) + '" width="' + bw + '" height="' + h + '" rx="3"/>' : "") +
        (i % 5 === 0 ? '<text x="' + (i * lw + lw / 2) + '" y="' + (H - 5) + '" text-anchor="middle">' + x.dia.slice(8, 10) + "/" + x.dia.slice(5, 7) + "</text>" : "") + "</g>";
    }).join("");
    var total = dias.reduce(function (a, x) { return a + x.n; }, 0);
    $("pGraficoTitulo").textContent = "Últimos 30 dias";
    $("pGraficoDica").textContent = total + (total === 1 ? " pessoa " : " pessoas ") + (vend ? (total === 1 ? "fechou pelo seu QR Code." : "fecharam pelo seu QR Code.") : (total === 1 ? "usou o voucher aqui." : "usaram o voucher aqui.")) + " Toque numa barra para ver o dia.";
    $("pGraficoSvg").innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc($("pGraficoTitulo").textContent) + '"><line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '" class="g-base"/>' + svg + "</svg>";
    $("pGrafico").hidden = false;
  }
  document.addEventListener("click", function (e) {
    var g = e.target.closest && e.target.closest(".g-dia");
    if (!g) return;
    document.querySelectorAll(".g-dia.ativo").forEach(function (x) { x.classList.remove("ativo"); });
    g.classList.add("ativo"); $("pGraficoDica").textContent = g.dataset.txt;
  });
  function mostrarComodidades(p) {
    var ok = p.tipo === "Restaurante";
    $("pComodidades").hidden = !ok;
    if (!ok) return;
    [].forEach.call($("pComForm").querySelectorAll("input"), function (c) { c.checked = (p.comodidades || []).indexOf(c.value) >= 0; });
  }
  $("pComForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var lista = [].map.call($("pComForm").querySelectorAll("input:checked"), function (c) { return c.value; });
    $("pComMsg").textContent = "Salvando…";
    fetch("/api/parceiro/comodidades", { method: "POST", headers: { "content-type": "application/json", "x-parceiro-token": token }, body: JSON.stringify({ comodidades: lista }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { $("pComMsg").textContent = j && j.ok ? "Salvo ✓" : (j && j.erro) || "Não salvou. Tente de novo."; })
      .catch(function () { $("pComMsg").textContent = "Sem conexão. Tente de novo."; });
  });
  var Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  function comandoFalado(frase) {
    var t = frase.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    $("pMicDica").textContent = "Entendi: “" + frase + "”";
    var irPara = function (id) { var el = $(id); if (el && !el.hidden) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
    if (/imprim/.test(t)) { var b = document.querySelector(/voucher|balcao/.test(t) && !$("caixaVoucher").hidden ? '[data-imprimir="voucher"]' : '[data-imprimir="indicacao"]'); if (b) b.click(); return; }
    if (/\bqr\b|qrcode|codigo/.test(t)) return irPara("pQrs");
    if (/atualiz|recarreg/.test(t)) return carregar();
    if (/restaurante|tenho|ofere|areia|musica|banheiro|cadeira|estacion/.test(t)) return irPara("pComodidades");
    if (/grafico|semana|mes|dias/.test(t)) return irPara("pGrafico");
    if (/venda|voucher|comiss|receb|dinheiro|ganh|indicac/.test(t)) return irPara("pLista");
    $("pMicDica").textContent = "Não entendi “" + frase + "”. Tente: “minhas indicações”, “imprimir QR Code”, “atualizar”.";
  }
  if (Rec) {
    var ouvindo = null;
    $("pMic").addEventListener("click", function () {
      if (ouvindo) { ouvindo.stop(); return; }
      ouvindo = new Rec(); ouvindo.lang = "pt-BR"; ouvindo.interimResults = false;
      $("pMic").classList.add("ouvindo"); $("pMicDica").textContent = "Ouvindo… fale agora.";
      ouvindo.onresult = function (e) { comandoFalado(e.results[0][0].transcript); };
      ouvindo.onerror = function (e) { $("pMicDica").textContent = e.error === "not-allowed" ? "O navegador bloqueou o microfone. Libere no cadeado da barra de endereço." : "Não entendi. Tente de novo."; };
      ouvindo.onend = function () { ouvindo = null; $("pMic").classList.remove("ouvindo"); };
      ouvindo.start();
    });
  }
  $("pAtualizar").addEventListener("click", carregar);
  carregar();
})();
