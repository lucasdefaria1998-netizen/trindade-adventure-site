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
        $("pTitulo").textContent = p.nome;
        var vend = p.tipo === "Vendedor" || p.tipo === "Barqueiro";
        $("pSub").textContent = (vend ? p.tipo : p.tipo + " · parceiro") + " Trindade Adventure" + (p.status === "ativo" ? " · aprovado" : p.status === "recusado" ? " · desativado" : "");
        $("pPendente").hidden = p.status !== "pendente";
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
        ["pResumo", "pQrs", "pLista"].forEach(function (id) { $(id).hidden = false; });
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
  $("pAtualizar").addEventListener("click", carregar);
  carregar();
})();
