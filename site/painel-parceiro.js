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
    if (!w) return alert("Permita pop-ups para imprimir.");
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
        var vend = p.tipo === "Vendedor" || p.tipo === "Barqueiro" || p.tipo === "Guia";
        $("pSub").textContent = (vend ? p.tipo : p.tipo + " · parceiro") + " Trindade Adventure";
        $("pPendente").hidden = p.status !== "pendente";
        var st = $("pStatus");
        st.className = "pp-status pp-status-" + (p.status === "ativo" ? "ok" : p.status === "pendente" ? "espera" : "off");
        st.textContent = p.status === "ativo" ? (vend ? "Aprovado — o seu QR já conta as indicações" : "Aprovado — o voucher já vale aqui")
          : p.status === "pendente" ? "Em aprovação pela equipe" : "Desativado — fale com a equipe";
        st.hidden = false;
        var rep = $("pRepasse");
        rep.textContent = (vend ? "Você ganha R$ 10 por pessoa de cada passeio fechado por quem leu o seu QR. A comissão conta quando o passeio é pago e vai por Pix" + (p.pix ? " na chave " + p.pix : "") + "."
          : "Repasse dos vouchers: todo dia a partir das 19h, por Pix" + (p.pix ? " na chave " + p.pix : "") + ".") +
          (p.termoVersao ? " Termo de compromisso " + p.termoVersao + " aceito em " + dataBR(p.termoAceitoEm) + "." : " Termo de compromisso ainda não aceito — fale com a equipe.");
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
        ["pResumo", "pQrs", "pLista", "tResumo", "tQrs"].forEach(function (id) { $(id).hidden = false; });
        $("pAtalhoLista").textContent = vend ? "Vendas" : "Vouchers";
        Array.prototype.forEach.call(document.querySelectorAll("#pAtalhos [data-alvo]"), function (a) { a.hidden = $(a.dataset.alvo).hidden; });
        $("pAtalhos").hidden = false;
        // Vendedor: só o QR de indicação (o voucher é usado no balcão de um negócio parceiro) e as comissões.
        if (vend) {
          $("caixaVoucher").hidden = true;
          var c = j.comissoes || { lista: [], totais: { aReceber: 0, pago: 0, pessoas: 0, porPessoa: 10 } };
          var SIT = { a_receber: "a receber", paga: "paga", aguardando: "aguardando pagamento do cliente", cancelada: "cancelada" };
          $("pQtd").textContent = c.totais.pessoas; $("rQtd").textContent = "pessoas indicadas";
          $("pPessoas").textContent = real(c.totais.aReceber); $("rPessoas").textContent = "a receber";
          $("pValor").textContent = real(c.totais.pago); $("rValor").textContent = "já recebido";
          $("pListaTitulo").textContent = "Suas vendas (" + real(c.totais.porPessoa) + " por pessoa)";
          $("pCabecalho").innerHTML = "<tr><th>Reserva</th><th>Data</th><th>Pessoas</th><th>Comissão</th><th>Situação</th></tr>";
          $("pVouchers").innerHTML = c.lista.map(function (v) {
            return "<tr><td><b>" + esc(v.reserva) + "</b></td><td>" + esc(dataBR(v.data)) + "</td><td>" + Number(v.pessoas) + "</td><td>" + real(v.valor) + "</td><td>" + esc(SIT[v.situacao] || v.situacao) + "</td></tr>";
          }).join("");
          $("pVazio").textContent = "Nenhuma venda ainda. Quando alguém ler o seu QR e fechar um passeio, a venda aparece aqui.";
          $("pVazio").hidden = c.lista.length > 0;
        }
      })
      .catch(function () { erro("Sem conexão. Tente de novo."); });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-imprimir]");
    if (!b || !dados) return;
    var p = dados.parceiro;
    if (b.dataset.imprimir === "voucher") imprimir(p.nome + " aceita o voucher da Trindade Adventure", "Leia o QR no dia do passeio para usar o seu voucher", location.origin + "/v/" + p.codigo);
    else imprimir("Conheça os passeios da Trindade Adventure", "Indicação de " + p.nome, location.origin + "/p/" + p.codigo);
  });

  /* ---------- 13/12/2026: dashboard do parceiro (período, comparação, dia mais forte, repasse de hoje) ----------
     Tudo calculado aqui, só com os vouchers (restaurante etc.) ou as comissões (vendedor) que o painel já recebe. */
  var periodo = 30, medida = "n";
  var MES_NOME = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  var SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  var diaSP = function (iso) { var d = new Date(iso); return isNaN(d) ? String(iso || "").slice(0, 10) : new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10); };
  var hojeSP = function () { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); };
  var maisDias = function (iso, n) { return new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10); };
  function ehVendedor(j) { return !!(j.comissoes && (j.parceiro.tipo === "Vendedor" || j.parceiro.tipo === "Barqueiro" || j.parceiro.tipo === "Guia")); }
  function itensDo(j) {
    if (ehVendedor(j)) return j.comissoes.lista.filter(function (c) { return c.situacao === "a_receber" || c.situacao === "paga"; })
      .map(function (c) { return { dia: String(c.data).slice(0, 10), n: Number(c.pessoas) || 0, v: Number(c.valor) || 0, q: 1, paga: c.situacao === "paga" }; });
    return j.vouchers.map(function (v) { return { dia: v.criado_em ? diaSP(v.criado_em) : String(v.data_passeio).slice(0, 10), n: Number(v.pessoas) || 0, v: Number(v.valor) || 0, q: 1 }; });
  }
  function soma(lista, de, ate) {
    return lista.reduce(function (a, x) { if (x.dia >= de && x.dia <= ate) { a.n += x.n; a.v += x.v; a.q += x.q; } return a; }, { n: 0, v: 0, q: 0 });
  }
  function desenharGrafico(j) {
    var vend = ehVendedor(j), itens = itensDo(j), hoje = hojeSP();
    var inicio = periodo === "mes" ? hoje.slice(0, 8) + "01" : maisDias(hoje, -(periodo - 1));
    var por = {}; itens.forEach(function (x) { var d = por[x.dia] = por[x.dia] || { n: 0, v: 0 }; d.n += x.n; d.v += x.v; });
    var dias = []; for (var d = inicio; d <= hoje; d = maisDias(d, 1)) dias.push({ dia: d, n: (por[d] || {}).n || 0, v: (por[d] || {}).v || 0 });
    var t = soma(itens, inicio, hoje);

    // Números do período.
    var kpis = vend
      ? [["Pessoas indicadas", t.n], ["Vendas", t.q], ["Comissão", real(t.v)], ["Média por venda", t.q ? (t.n / t.q).toFixed(1).replace(".", ",") + " pessoas" : "—"]]
      : [["Vouchers", t.q], ["Pessoas", t.n], ["Em vouchers", real(t.v)], ["Pessoas por voucher", t.q ? (t.n / t.q).toFixed(1).replace(".", ",") : "—"]];
    $("pDashKpis").innerHTML = kpis.map(function (k) { return '<div><span>' + esc(k[0]) + "</span><b>" + esc(String(k[1])) + "</b></div>"; }).join("");

    // Gráfico.
    var max = Math.max.apply(null, [1].concat(dias.map(function (x) { return x[medida]; }))), W = 600, H = 150, base = H - 20, lw = W / dias.length, cada = Math.ceil(dias.length / 7);
    var svg = dias.map(function (x, i) {
      var h = x[medida] / max * (base - 6), bx = i * lw + lw * 0.15, bw = Math.max(1.5, lw * 0.7);
      return '<g class="g-dia" data-dia="' + x.dia + '" data-txt="' + esc(dataBR(x.dia) + ": " + x.n + " pessoas · " + real(x.v)) + '"><rect x="' + (i * lw) + '" y="0" width="' + lw + '" height="' + base + '" fill="transparent"/>' +
        (h > 0 ? '<rect class="g-barra" x="' + bx + '" y="' + (base - h) + '" width="' + bw + '" height="' + h + '" rx="' + Math.min(3, bw / 2) + '"/>' : "") +
        (i % cada === 0 ? '<text x="' + (i * lw + lw / 2) + '" y="' + (H - 5) + '" text-anchor="middle">' + x.dia.slice(8, 10) + "/" + x.dia.slice(5, 7) + "</text>" : "") + "</g>";
    }).join("");
    $("pGraficoTitulo").textContent = (periodo === "mes" ? "Este mês" : "Últimos " + periodo + " dias") + (medida === "n" ? " · pessoas por dia" : " · reais por dia");
    $("pGraficoDica").textContent = t.n + (vend ? " pessoas fecharam pelo seu QR no período." : " pessoas usaram o voucher aqui no período.") + " Toque numa barra para ver o dia.";
    $("pGraficoSvg").innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc($("pGraficoTitulo").textContent) + '"><line x1="0" x2="' + W + '" y1="' + base + '" y2="' + base + '" class="g-base"/>' + svg + "</svg>";

    // Destaques: mês x mês passado, dia da semana mais forte, hoje / a receber.
    var ins = [], ini = hoje.slice(0, 8) + "01", fimAnt = maisDias(ini, -1), iniAnt = fimAnt.slice(0, 8) + "01";
    var diaHoje = Number(hoje.slice(8, 10)), corte = maisDias(iniAnt, diaHoje - 1); if (corte > fimAnt) corte = fimAnt;
    var esteMes = soma(itens, ini, hoje).n, mesPassado = soma(itens, iniAnt, corte).n, mes = Number(hoje.slice(5, 7)) - 1, ateDia = " até o dia " + Number(corte.slice(8, 10));
    if (esteMes || mesPassado) {
      var dif = esteMes - mesPassado, cls = dif > 0 ? "sobe" : dif < 0 ? "desce" : "igual";
      ins.push('<li class="pp-ins-' + cls + '"><b>' + (dif > 0 ? "▲ " : dif < 0 ? "▼ " : "= ") + esc(MES_NOME[mes]) + ": " + esteMes + " pessoas</b><span>" +
        (mesPassado ? (dif === 0 ? "igual a " : Math.abs(dif) + (dif > 0 ? " a mais que " : " a menos que ")) + esc(MES_NOME[(mes + 11) % 12]) + ateDia + " (" + mesPassado + ")" : "sem movimento em " + esc(MES_NOME[(mes + 11) % 12]) + ateDia) + ".</span></li>");
    }
    var semana = [0, 0, 0, 0, 0, 0, 0]; itens.forEach(function (x) { if (x.dia >= inicio && x.dia <= hoje) semana[new Date(x.dia + "T12:00:00Z").getUTCDay()] += x.n; });
    var forte = semana.indexOf(Math.max.apply(null, semana));
    if (semana[forte] > 0) ins.push("<li><b>" + esc(SEMANA[forte].charAt(0).toUpperCase() + SEMANA[forte].slice(1)) + " é o dia mais forte</b><span>" + semana[forte] + " pessoas nesse dia da semana, no período.</span></li>");
    if (vend) {
      var c = j.comissoes.totais || {};
      ins.push("<li class=\"pp-ins-sol\"><b>A receber: " + esc(real(c.aReceber)) + "</b><span>Já recebido: " + esc(real(c.pago)) + ". A comissão vai por Pix quando o passeio é pago.</span></li>");
    } else {
      var h0 = soma(itens, hoje, hoje);
      ins.push("<li class=\"pp-ins-sol\"><b>Hoje: " + h0.q + (h0.q === 1 ? " voucher" : " vouchers") + " · " + esc(real(h0.v)) + "</b><span>" + (h0.q ? "Repasse por Pix a partir das 19h." : "Nenhum voucher usado aqui hoje até agora.") + "</span></li>");
    }
    $("pInsights").innerHTML = ins.join("");
    $("pGrafico").hidden = false; $("tDash").hidden = false;
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-periodo],[data-medida]");
    if (b && dados) {
      var grupo = b.dataset.periodo ? "[data-periodo]" : "[data-medida]";
      if (b.dataset.periodo) periodo = b.dataset.periodo === "mes" ? "mes" : Number(b.dataset.periodo); else medida = b.dataset.medida;
      document.querySelectorAll(grupo).forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      desenharGrafico(dados);
      return;
    }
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
    if (/venda|voucher|comiss|receb|dinheiro|ganh/.test(t)) return irPara("pLista");
    $("pMicDica").textContent = "Não entendi “" + frase + "”. Tente: “minhas vendas”, “imprimir QR”, “atualizar”.";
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
