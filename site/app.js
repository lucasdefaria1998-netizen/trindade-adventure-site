/* ===========================================================================
   Trindade Adventure — comportamento do site

   O conteúdo do site está escrito em HTML, não aqui. Este arquivo só acrescenta
   o que exige JavaScript: navegação por rota, tempo e mar ao vivo, o montador
   de reserva que abre o WhatsApp, o mapa e as ilustrações das câmeras.

   Consequência de projeto: com o JavaScript desligado o site continua completo
   e legível — todas as seções aparecem empilhadas e o contato é direto.
   =========================================================================== */
"use strict";

document.documentElement.classList.add("js");

/* --------------------------------------------------------------------------
   Configuração da operação.
   Estes são os únicos valores que mudam com frequência. Para alterar preço,
   telefone ou horário de saída, mexa aqui e nos trechos correspondentes do
   index.html (os preços aparecem nos dois lugares de propósito: o HTML é o que
   o Google e o WhatsApp leem).
   -------------------------------------------------------------------------- */
const CFG = {
  whatsapp: "5524992073621",
  instagram: "trindadeadventure",
  pontoEncontro: "Praia do Meio — placa das trilhas, Trindade/Paraty",
  slotInicio: 8,      // primeira saída da grade
  slotFim: 14,        // última saída da grade (reserva: vale a que o servidor devolve, ajustada no painel)
  saidaApos: 20,      // minutos entre a concentração e a saída efetiva
  // Horário-limite de retorno: um passeio só aparece num horário se terminar
  // até aqui (concentração + saidaApos + duração do plano). É a mesma regra do
  // _worker.js (RETORNO_LIMITE_PADRAO), que é quem vale; quando a API responde,
  // a grade usa os horários que ela devolve. Ver a explicação completa lá.
  retornoLimite: "18:20",
  fuso: "America/Sao_Paulo",
  capacidade: 20,     // tamanho máximo do grupo por horário
  limitePaxPedido: 15, // máximo de pessoas por reserva (o servidor recusa mais: LIMITE_PAX_PEDIDO no _worker.js)
  janelaReservaDias: 90, // reservas de hoje até hoje + 90 dias (JANELA_RESERVA_DIAS no _worker.js)
  cancelamentoH: 12,
  /* Dois pontos de propósito: a previsão de terra é lida na própria vila, e a
     de mar num ponto ao largo. O modelo marinho não responde para coordenada
     em terra firme — se pedíssemos a onda no endereço da vila, voltaria vazio. */
  clima: {
    local: "Trindade",
    lat: -23.35356, lng: -44.72641,   // Praia do Meio, vila de Trindade
    latMar: -23.369, lngMar: -44.702  // ao largo da Ponta da Trindade
  }
};

/* duracaoMin: duração aproximada, contada da saída — entra na regra do
   horário-limite de retorno e no fim do evento do calendário (.ics).
   horarios: saídas fixas (8.5 = 08:30); null = grade geral de hora em hora.
   ultimaSaida (opcional): corta a grade num horário anterior a slotFim.
   semCorteRetorno (opcional): a lista fixa de "horarios" não passa pela regra
   do horário-limite de retorno (ver horariosDoPlano) — horários decididos
   pela operação, não calculados pela duração. Mesmo campo do _worker.js.
   soWhatsApp / horarioCombinado (City Tour Paraty): sem agenda nem vaga
   compartilhada com os passeios — a reserva não chama a API, só abre o
   WhatsApp. Ver o passo "Horário" em pintarHorarios() e o envio em
   ligarReserva(). dur/duracaoMin ficam de fora: sem eles não há cálculo de
   horário-limite de retorno nem exibição de duração — PENDENTE (Lucas)
   definir duração, horários e ponto de encontro do City Tour. */
const PLANOS = [
  { id:"essencial", nome:"Trindade Essencial", preco:80,  voucher:0,  dur:"≈3h", duracaoMin:180, horarios:null, bananaBoat:true, voltaBarco:false,
    resumo:"Trilha guiada até a Praia do Cachadaço, snorkel na piscina natural e a Pedra que Engole." },
  { id:"adventure", nome:"Trindade Adventure", preco:130, voucher:60, dur:"≈3h", duracaoMin:180, horarios:null, bananaBoat:true, voltaBarco:false,
    resumo:"Mergulho de snorkel na piscina natural, Pedra que Engole e almoço." },
  // Horários fixos definidos pela operação em 24/10/2026: 08:30 ou 11:00 (saída 20 min depois). A
  // concentração das 11h não passa pelo horário-limite de retorno padrão (semCorteRetorno) — mesmo
  // comentário do _worker.js, que é quem vale de verdade.
  { id:"boat", barqueiro:true,      nome:"Trindade Boat",      preco:400, voucher:60, dur:"≈8h", duracaoMin:480, horarios:[8.5, 11], semCorteRetorno:true,
    encontro:"Praia do Rancho, Trindade/Paraty",
    resumo:"Barco por cinco paradas na costa da Trindade, snorkel na piscina natural e almoço. Encontro na Praia do Rancho." },
  // 22/12/2026 (correção total): alinhado ao _worker.js — R$ 150, sem voucher, com atividade na água.
  { id:"diversao", nome:"Trindade Diversão", preco:150, voucher:0, dur:"≈3h", duracaoMin:180, horarios:null, voltaBarco:false, brinquedo:true,
    resumo:"Trilha pela Praia do Meio, Cachadaço, piscina natural e Pedra que Engole, com uma atividade na água à escolha: banana boat, sofá aquático ou stand-up paddle." },
  // 22/12/2026: passeios de barco com guia e snorkel, sem voucher, mesmos horários e
  // duração do Trindade Boat (encontro 8h30 ou 11h na Praia do Rancho, ≈ 8h).
  { id:"galhetas", barqueiro:true, nome:"Praia das Galhetas", preco:200, voucher:0, dur:"≈8h", duracaoMin:480, horarios:[8.5, 11], semCorteRetorno:true,
    encontro:"Praia do Rancho, Trindade/Paraty",
    resumo:"Barco até a Praia das Galhetas e a Piscina Natural das Galhetas, com guia e snorkel. Encontro na Praia do Rancho." },
  { id:"praia-do-sono", barqueiro:true, nome:"Praia do Sono", preco:250, voucher:0, dur:"≈8h", duracaoMin:480, horarios:[8.5, 11], semCorteRetorno:true,
    encontro:"Praia do Rancho, Trindade/Paraty",
    resumo:"Barco até a Praia do Sono, com guia, snorkel e tempo livre na praia. Encontro na Praia do Rancho." },
  // City Tour Paraty: sem duração, horário nem ponto de encontro definidos ainda (PENDENTE Lucas) —
  // por isso fica fora de PLANOS no _worker.js, como os demais passeios sob consulta. Aqui ele entra só
  // para aparecer como opção selecionável no passo 1 do /reservar; o envio não passa pela API, vai
  // direto para o WhatsApp. sinalFixo não é definido (PENDENTE Lucas): sem ele, o site não cobra
  // sinal nenhum e o pedido mostra "combinado pelo WhatsApp".
  { id:"city-tour-paraty", nome:"City Tour Paraty", preco:300, voucher:0, // 22/12/2026: R$ 300, transporte Trindade–Paraty não incluso
    soWhatsApp:true, horarioCombinado:true,
    resumo:"Caminhada guiada pelo Centro Histórico de Paraty ao anoitecer, das 19h às 21h. Transporte Trindade–Paraty não incluso, contratado à parte." }
];

const planoPor = id => PLANOS.find(p => p.id === id) || PLANOS[1];
// Ponto de encontro do plano: trilhas na Praia do Meio (CFG.pontoEncontro);
// passeios de barco (Boat, Galhetas, Praia do Sono) na Praia do Rancho (22/12/2026).
const pontoDoPlano = p => (p && p.encontro) || CFG.pontoEncontro;

// Adicional banana boat (24/11/2026): R$ 50 por pessoa que vai no banana, só nos planos com bananaBoat
// (Essencial e Adventure). O mesmo valor está no _worker.js (BANANA_BOAT_PRECO), que é quem vale.
const BANANA_BOAT_PRECO = 50;
// Adesão volta de barco (08/12/2026): R$ 25 por pessoa, nos planos com voltaBarco (igual ao _worker.js).
const VOLTA_BARCO_PRECO = 25;

/* Selos do passeio. O texto visível fica no HTML; o ícone é só apoio (aria-hidden).
   O selo de snorkel não entra aqui até o dono dizer em qual passeio o equipamento é incluso.
   "pagamento" só aparece com o pagamento online ligado. "reserva" aparece sempre. */
const SELOS = {
  guia: { titulo: "Guia local", icone: "i-selo-guia" },
  seguranca: { titulo: "Orientações de segurança", icone: "i-selo-seguranca" },
  pagamento: { titulo: "Pagamento protegido", icone: "i-selo-pagamento", soOnline: true },
  reserva: { titulo: "Reserva digital", icone: "i-selo-reserva" }
};
const SELOS_POR_PLANO = {
  essencial: ["guia", "seguranca", "reserva"],
  adventure: ["guia", "seguranca", "reserva"],
  boat: ["guia", "seguranca", "reserva"],
  diversao: ["guia", "seguranca", "reserva"],
  "praia-do-sono": ["guia", "seguranca", "reserva"],
  galhetas: ["guia", "seguranca", "reserva"],
  "city-tour-paraty": ["guia", "seguranca"]
};
const TERMO_VERSAO_ATUAL = "v0-provisorio";
const pagamentoOnlineNoHtml = () => document.documentElement.dataset.pagamentoOnline === "1";

function selosDoPlano(id) {
  const plano = PLANOS.find(p => p.id === id);
  const online = pagamentoOnlineNoHtml() && plano && !plano.soWhatsApp && !plano.horarioCombinado;
  const chaves = SELOS_POR_PLANO[id] || [];
  return chaves
    .concat(online ? ["pagamento"] : [])
    .map(k => SELOS[k])
    .filter(Boolean);
}

function htmlSelos(id) {
  return selosDoPlano(id).map(s =>
    `<li><svg class="ico" aria-hidden="true"><use href="#${s.icone}"/></svg><span>${esc(s.titulo)}</span></li>`
  ).join("");
}

/* ------------------------------ utilidades ------------------------------ */

const $  = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

const BRL = n => "R$ " + Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 0 });
const doisDig = n => String(n).padStart(2, "0");
/* Data e hora de agora em Trindade, não no relógio do aparelho: um visitante
   em Manaus, em Lisboa ou com o celular em outro fuso veria a grade de
   "já saiu" e o "hoje" errados. Nem UTC: em Paraty (UTC−3) o toISOString()
   vira o dia seguinte depois das 21h. */
function agoraEmTrindade() {
  try {
    const p = {};
    new Intl.DateTimeFormat("en-CA", {
      timeZone: CFG.fuso, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
    return { data: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) + Number(p.minute) / 60 };
  } catch (e) {
    const d = new Date();
    return { data: `${d.getFullYear()}-${doisDig(d.getMonth() + 1)}-${doisDig(d.getDate())}`,
      hora: d.getHours() + d.getMinutes() / 60 };
  }
}
const hojeISO = () => agoraEmTrindade().data;
const somaDias = (iso, n) => {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${doisDig(d.getMonth() + 1)}-${doisDig(d.getDate())}`;
};
const dataBR = iso => { const [a, m, d] = iso.split("-"); return `${d}/${m}/${a}`; };
const diaSemana = iso => ["dom","seg","ter","qua","qui","sex","sáb"][new Date(iso + "T12:00:00").getDay()];
const MESES = ["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];

const horaLabel = h => doisDig(Math.floor(h)) + ":" + doisDig(Math.round((h % 1) * 60));
const saidaLabel = h => {
  const t = Math.round(h * 60) + CFG.saidaApos;
  return doisDig(Math.floor(t / 60) % 24) + ":" + doisDig(t % 60);
};
const minutosDe = hhmm => { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + (m || 0); };

// Horários que cada plano aceita, como o servidor devolveu na última consulta
// de vagas (fonte que vale). Fica null enquanto a API não respondeu.
let horariosDoServidor = null;

/* Saídas possíveis de um plano: a lista fixa dele (ou a grade geral) menos as
   que terminariam depois do horário-limite de retorno. Mesma regra do
   _worker.js; nada é escrito à mão por passeio. */
function horariosDoPlano(p) {
  if (horariosDoServidor && Array.isArray(horariosDoServidor[p.id])) {
    return horariosDoServidor[p.id].slice().sort((a, b) => a - b);
  }
  const base = p.horarios
    ? p.horarios.slice()
    : Array.from({ length: CFG.slotFim - CFG.slotInicio + 1 }, (_, i) => CFG.slotInicio + i);
  // Lista fixa marcada semCorteRetorno: horários decididos pela operação, não pela regra de duração.
  if (p.semCorteRetorno) return base.sort((a, b) => a - b);
  const limite = minutosDe(CFG.retornoLimite);
  return base
    .filter(h => (p.ultimaSaida == null || h <= p.ultimaSaida) &&
      Math.round(h * 60) + CFG.saidaApos + p.duracaoMin <= limite)
    .sort((a, b) => a - b);
}

/* Faixa de saídas escrita por extenso, nos formatos que o site já usa:
   "h" → "das 8h às 12h", "hhmm" → "de 08:00 às 12:00", "ultima" → "às 12:00". */
function faixaDeHorarios(p, formato) {
  const horas = horariosDoPlano(p);
  if (!horas.length) return "sem saída disponível";
  const curto = h => Math.floor(h) + "h" + (h % 1 ? doisDig(Math.round((h % 1) * 60)) : "");
  const ini = horas[0], fim = horas[horas.length - 1];
  if (formato === "ultima") return "às " + horaLabel(fim);
  if (horas.length === 1) return formato === "h" ? "às " + curto(ini) : "às " + horaLabel(ini);
  return formato === "h"
    ? `das ${curto(ini)} às ${curto(fim)}`
    : `de ${horaLabel(ini)} às ${horaLabel(fim)}`;
}

/* As páginas de passeio e de contato mostram a mesma última saída que a agenda vende: a do painel
   (slot_fim), e não a escrita no HTML. Uma consulta por visita; sem resposta, fica o texto do HTML. */
let faixasPedidas = false;
async function carregarFaixasDeHorarios() {
  if (faixasPedidas || horariosDoServidor) return;
  faixasPedidas = true;
  const r = await chamarAPI("/api/disponibilidade?data=" + encodeURIComponent(somaDias(hojeISO(), 1)));
  const hp = r.status === 200 && r.corpo && r.corpo.ok && r.corpo.horariosPorPlano;
  if (!hp || typeof hp !== "object" || horariosDoServidor) return;
  const porPlano = {};
  for (const [id, lista] of Object.entries(hp))
    if (Array.isArray(lista)) porPlano[id] = lista.map(Number).filter(Number.isFinite);
  horariosDoServidor = porPlano;
  pintarFaixasDeHorarios();
}

function pintarFaixasDeHorarios() {
  $$("[data-faixa-horarios]").forEach(el => {
    const p = PLANOS.find(x => x.id === el.dataset.faixaHorarios);
    if (p) el.textContent = faixaDeHorarios(p, el.dataset.formato);
  });
}

const linkWA = texto => `https://wa.me/${CFG.whatsapp}?text=${encodeURIComponent(texto)}`;

/* Aviso curto. A região viva é criada uma vez (vazia) e só depois recebe o texto: assim o leitor de tela
   anuncia. Fica na tela tempo de ler (mínimo 6 s, mais para frases longas). */
let torradaTimer = null;
function torrada(msg) {
  let d = document.getElementById("torrada");
  if (!d) {
    d = document.createElement("div");
    d.id = "torrada";
    d.className = "torrada";
    d.setAttribute("role", "status");
    d.setAttribute("aria-live", "polite");
    d.hidden = true;
    document.body.appendChild(d);
  }
  d.textContent = "";
  d.hidden = false;
  requestAnimationFrame(() => { d.textContent = msg; });
  clearTimeout(torradaTimer);
  torradaTimer = setTimeout(() => { d.hidden = true; d.textContent = ""; }, Math.max(6000, String(msg).length * 90));
}

/* Tela nova no lugar do formulário (Pix, pagamento, reserva paga): o foco vai para o título dela,
   para o teclado continuar dali e o leitor de tela ler o que mudou. */
function focarTitulo(alvo) {
  const h = alvo && alvo.querySelector("h2");
  if (!h) return;
  h.setAttribute("tabindex", "-1");
  h.focus({ preventScroll: true });
}

/* Todo link com data-wa recebe a URL do WhatsApp já com a mensagem pronta.
   Por padrão vai para o WhatsApp da operação (CFG.whatsapp) — é o número que
   deve tocar quando o assunto é a Trindade Adventure. Um parceiro (pousada,
   restaurante) tem o próprio WhatsApp: nesse caso o elemento leva também
   data-wa-numero, e a mensagem vai direto para ele, não para a operação. */
function ligarLinksWhatsApp(raiz) {
  $$("[data-wa]", raiz || document).forEach(a => {
    const numero = a.dataset.waNumero || CFG.whatsapp;
    let msg = a.dataset.wa;
    // 23/12/2026 (ag09): quem veio do QR da pousada e clica num WhatsApp genérico
    // (inclusive passeio sob consulta, que fecha manual) leva a linha de indicação —
    // sem ela a comissão se perde na conversa. Link do próprio parceiro não leva.
    if (!a.dataset.waNumero && typeof Indicacao !== "undefined") {
      const linha = Indicacao.linhaWhatsApp();
      if (linha && !msg.includes("Indicação:")) msg = msg.replace(/\s+$/, "") + "\n" + linha;
    }
    a.href = `https://wa.me/${numero}?text=${encodeURIComponent(msg)}`;
  });
}

/* ==========================================================================
   Origem do visitante e ponte com o backend (_worker.js + D1).

   O site inteiro funciona sem isto no ar: toda chamada passa por chamarAPI(),
   que nunca lança erro — se a rede falhar ou o backend ainda não estiver
   ligado, ela devolve status 0 e quem chamou decide o que fazer. Em todos os
   pontos de uso, "a API não respondeu" cai de volta no comportamento antigo
   (sem disponibilidade real, reserva só por WhatsApp). Nunca é o caminho que
   quebra a página.
   ========================================================================== */

const Origem = {
  CHAVE_SESSAO: "trindade.sessao",
  CHAVE_ORIGEM: "trindade.origem",

  // Um id por navegador, não por pessoa. Serve só para juntar os eventos de
  // uma mesma visita no funil (visitou → abriu reserva → enviou pedido).
  sessao() {
    try {
      let s = localStorage.getItem(this.CHAVE_SESSAO);
      if (!s) { s = crypto.randomUUID().slice(0, 20); localStorage.setItem(this.CHAVE_SESSAO, s); }
      return s;
    } catch (e) { return "sem-sessao"; }
  },

  // Detecta na primeira visita e guarda — assim um clique que veio do Instagram continua contando como
  // Instagram mesmo se a pessoa voltar ao site direto pela barra de endereço dias depois.
  // Auditoria 25/11 (P1.1): um clique NOVO com ?fonte=, utm_* ou fbclid passa por cima de "direto" (só dele).
  detectar() {
    let salvo = null;
    try { salvo = JSON.parse(localStorage.getItem(this.CHAVE_ORIGEM) || "null"); } catch (e) {}
    const agora = this.daUrl(location.search, document.referrer, navigator.userAgent);
    if (salvo && salvo.origem && !(salvo.origem === "direto" && agora.campanha)) return salvo;
    const dado = { origem: agora.origem, detalhe: agora.detalhe };
    try { localStorage.setItem(this.CHAVE_ORIGEM, JSON.stringify(dado)); } catch (e) {}
    return dado;
  },

  // Função pura (testável): de onde veio esta visita. campanha = veio de um link marcado (fonte/utm/fbclid).
  daUrl(busca, referrer, ua) {
    const params = new URLSearchParams(busca || "");
    const limpa = v => String(v || "").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40);
    const fonte = params.get("fonte");
    const utm = limpa(params.get("utm_source"));
    const fbclid = params.get("fbclid");
    if (fonte) return { origem: "link:" + limpa(fonte), detalhe: String(fonte).slice(0, 80), campanha: true };
    if (utm) {
      const detalhe = [utm, limpa(params.get("utm_medium")), limpa(params.get("utm_campaign"))].filter(Boolean).join("/");
      const origem = /^(ig|instagram)/.test(utm) ? "instagram" : /^(fb|facebook|meta)/.test(utm) ? "facebook" : /^google/.test(utm) ? "google" : "link:utm-" + utm;
      return { origem, detalhe, campanha: true };
    }
    // fbclid sem utm: anúncio/post do Meta. O navegador do Instagram nem sempre manda referrer, então o user agent decide.
    if (fbclid) return { origem: /Instagram/i.test(ua || "") ? "instagram" : "facebook", detalhe: "fbclid", campanha: true };
    if (referrer) {
      try {
        const host = new URL(referrer).host;
        let origem = "outro";
        if (/instagram\.com/.test(host)) origem = "instagram";
        else if (/google\./.test(host)) origem = "google";
        else if (/facebook\.com|fb\.com|fb\.me/.test(host)) origem = "facebook";
        else if (/whatsapp\.com/.test(host)) origem = "whatsapp";
        return { origem, detalhe: host, campanha: false };
      } catch (e) { return { origem: "outro", detalhe: "", campanha: false }; }
    }
    if (/Instagram/i.test(ua || "")) return { origem: "instagram", detalhe: "app do Instagram (sem referrer)", campanha: false };
    return { origem: "direto", detalhe: "", campanha: false };
  }
};

/* Rede de parceiros indicadores (QR/link — E5/F2): captura ?parceiro= (e ?parceiroVia=) na chegada e
   guarda no navegador até a validade. [Bloco 8a] A validade não é mais um número fixo aqui: o código só
   é guardado depois que o servidor confirma que existe e está ativo (GET /api/parceiro), e a validade
   gravada junto (validadeDias) é a de config.parceiro_validade_dias — quem decide é o servidor, não o
   cliente. Consequência também desejada: com a rede desligada (/api/parceiro sempre 404), nada é
   gravado no navegador do turista. Último clique vence (sobrescreve o anterior), como recomendado em
   D1 (TODO(DECISAO-D1): cupom como segunda forma de atribuição, ver mostrarFaixaParceiro). Um código
   forjado ou de parceiro inativo também não gera atribuição nenhuma, só é ignorado silenciosamente. */
const Parceiro = {
  CHAVE: "trindade.parceiro",
  VALIDADE_DIAS_PADRAO: 7, // só para localStorage escrito antes deste código existir; o servidor manda o valor de agora em diante.

  async capturar() {
    try {
      const params = new URLSearchParams(location.search);
      const codigo = (params.get("parceiro") || "").trim().toLowerCase();
      if (!codigo || !/^[a-z0-9]{6,32}$/.test(codigo)) return;
      const r = await chamarAPI("/api/parceiro?codigo=" + encodeURIComponent(codigo));
      if (r.status !== 200 || !r.corpo || !r.corpo.nome) return; // inexistente, inativo ou rede desligada
      const via = params.get("parceiroVia") === "qr" ? "qr" : "link";
      const validadeDias = Number(r.corpo.validadeDias) > 0 ? Number(r.corpo.validadeDias) : this.VALIDADE_DIAS_PADRAO;
      localStorage.setItem(this.CHAVE, JSON.stringify({ codigo, via, ts: Date.now(), validadeDias, nome: r.corpo.nome }));
    } catch (e) {}
  },

  ativo() {
    try {
      const salvo = JSON.parse(localStorage.getItem(this.CHAVE) || "null");
      if (!salvo || !salvo.codigo || !salvo.ts) return null;
      const validadeDias = Number(salvo.validadeDias) > 0 ? Number(salvo.validadeDias) : this.VALIDADE_DIAS_PADRAO;
      if (Date.now() - salvo.ts > validadeDias * 86400000) { localStorage.removeItem(this.CHAVE); return null; }
      return salvo;
    } catch (e) { return null; }
  }
};

/* Indicação de vendedor/parceiro pelo QR (24/11/2026): /p/<código> chega como ?fonte=parceiro-<código>.
   Diferente da Origem (primeira visita vale), aqui o ÚLTIMO QR lido vale, por 30 dias, e o código vai junto
   no pedido (campo "indicacao"). Quem decide se gera comissão é o servidor (vendedor aprovado, reserva confirmada). */
const Indicacao = {
  CHAVE: "trindade.indicacao",
  VALIDADE_DIAS: 30,
  capturar() {
    try {
      const q = new URLSearchParams(location.search);
      const fonte = (q.get("fonte") || "").toLowerCase();
      // ?parceiro=<código> (link antigo/QR com parceiroVia=qr) vale igual a /p/<código>.
      const mFonte = /^parceiro-([a-z2-7]{8})$/.exec(fonte);
      const mParceiro = /^([a-z2-7]{8})$/.exec((q.get("parceiro") || "").trim().toLowerCase());
      const gravar = (codigo, nome) => {
        const anterior = JSON.parse(localStorage.getItem(this.CHAVE) || "null");
        const nomeFinal = nome || (anterior && anterior.codigo === codigo ? (anterior.nome || "") : "");
        localStorage.setItem(this.CHAVE, JSON.stringify({ codigo, ts: Date.now(), nome: nomeFinal }));
        if (typeof ligarLinksWhatsApp === "function") ligarLinksWhatsApp();
      };
      if (mFonte) {
        // /p/<código> já foi validado no servidor antes do redirect: grava direto.
        gravar(mFonte[1], "");
      } else if (mParceiro) {
        // 23/12/2026 (ag09): ?parceiro= NÃO validado não apaga atribuição válida anterior.
        // Validar no servidor (ativo ou pendente) antes de sobrescrever; código forjado/
        // recusado/inexistente preserva o anterior. Sem anterior, grava provisório para
        // não perder a indicação num envio rápido — e remove se o servidor recusar.
        const codigo = mParceiro[1];
        const anteriorCodigo = this.codigo();
        if (codigo !== anteriorCodigo) {
          if (!anteriorCodigo) gravar(codigo, "");
          chamarAPI("/api/parceiro?codigo=" + encodeURIComponent(codigo) + "&validar=1").then(r => {
            if (r.status === 200 && r.corpo && r.corpo.ok) gravar(codigo, r.corpo.nome ? String(r.corpo.nome).slice(0, 80) : "");
            else if (r.status === 404 && !anteriorCodigo) {
              try {
                const atual = JSON.parse(localStorage.getItem(this.CHAVE) || "null");
                if (atual && atual.codigo === codigo) localStorage.removeItem(this.CHAVE);
              } catch (e) {}
              if (typeof ligarLinksWhatsApp === "function") ligarLinksWhatsApp();
            }
            // rede fora (status 0): mantém o que estava (anterior ou provisório)
          }).catch(() => {});
        }
      }
      // Nome de quem indicou (22/12/2026): para a mensagem do WhatsApp levar "Indicação: nome (código)"
      // e o fechamento fora do site não perder a comissão. Só busca se ainda não sabemos o nome.
      const salvo = JSON.parse(localStorage.getItem(this.CHAVE) || "null");
      if (salvo && /^[a-z2-7]{8}$/.test(salvo.codigo || "") && !salvo.nome) {
        chamarAPI("/api/parceiro?codigo=" + encodeURIComponent(salvo.codigo)).then(r => {
          if (r.status !== 200 || !r.corpo || !r.corpo.nome) return;
          try {
            const atual = JSON.parse(localStorage.getItem(this.CHAVE) || "null");
            if (atual && atual.codigo === salvo.codigo)
              localStorage.setItem(this.CHAVE, JSON.stringify({ codigo: atual.codigo, ts: atual.ts, nome: String(r.corpo.nome).slice(0, 80) }));
          } catch (e) {}
        }).catch(() => {});
      }
    } catch (e) {}
  },
  // Linha para a mensagem do WhatsApp; vazia sem código válido guardado.
  linhaWhatsApp() {
    const codigo = this.codigo();
    if (!codigo) return "";
    let nome = "";
    try { nome = String((JSON.parse(localStorage.getItem(this.CHAVE) || "null") || {}).nome || "").trim(); } catch (e) {}
    if (!nome) { const ativo = Parceiro.ativo(); if (ativo && ativo.codigo === codigo) nome = String(ativo.nome || "").trim(); }
    return nome ? `Indicação: ${nome} (${codigo})` : `Indicação: (${codigo})`;
  },
  codigo() {
    try {
      const salvo = JSON.parse(localStorage.getItem(this.CHAVE) || "null");
      if (!salvo || !/^[a-z2-7]{8}$/.test(salvo.codigo || "")) return "";
      if (Date.now() - Number(salvo.ts || 0) > this.VALIDADE_DIAS * 86400000) { localStorage.removeItem(this.CHAVE); return ""; }
      return salvo.codigo;
    } catch (e) { return ""; }
  }
};

// Faixa discreta "Indicado por …" na página de reserva (F2). Usa o nome já confirmado na captura
// (Parceiro.ativo().nome) — nunca lista parceiros, nunca pede de novo um código que já foi validado.
function mostrarFaixaParceiro() {
  const faixa = document.getElementById("faixaParceiro");
  const ativo = Parceiro.ativo();
  if (!faixa || !ativo || !ativo.nome) return;
  faixa.textContent = "Indicado por " + ativo.nome;
  faixa.hidden = false;
}

/* Um relato do próprio cliente ("como conheceu") só deve sobrepor a detecção
   automática quando ela veio fraca (visita direta ou não reconhecida) — nunca
   apaga um clique de fato rastreado vindo do Instagram ou do Google. */
function origemEfetiva(detectada, comoConheceuValor) {
  const mapa = { instagram: "instagram", google: "google" };
  if ((detectada.origem === "direto" || detectada.origem === "outro") && mapa[comoConheceuValor]) {
    return mapa[comoConheceuValor];
  }
  return detectada.origem;
}
function rotuloComoConheceu(v) {
  return {
    instagram: "Instagram", google: "Busca no Google", indicacao: "Indicação de amigo",
    ja_conhecia: "Já conhecia / morador", outro: "Outro"
  }[v] || "";
}

async function chamarAPI(caminho, opts) {
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 7000);
    const r = await fetch(caminho, Object.assign(
      { signal: ac.signal, headers: { "content-type": "application/json" } }, opts || {}
    ));
    clearTimeout(t);
    const corpo = await r.json().catch(() => null);
    return { status: r.status, corpo };
  } catch (e) {
    return { status: 0, corpo: null };
  }
}

/* Dispara um evento de funil sem bloquear nada — o chamador não espera a
   resposta. Perder um evento de analytics não pode atrasar a experiência. */
function evento(tipo, extra) {
  const o = Origem.detectar();
  chamarAPI("/api/eventos", { method: "POST", body: JSON.stringify(Object.assign({
    tipo, origem: o.origem, origemDetalhe: o.detalhe, sessao: Origem.sessao()
  }, extra || {})) });
  Pixel.doFunil(tipo);
}

/* Meta Pixel (auditoria 25/11, P1.2). DESLIGADO até existir o ID: o único lugar é "metaPixelId" no
   site-config do index.html (vazio = nada carrega, nenhuma chamada à Meta). Não carrega com Do Not Track
   ou Global Privacy Control. Eventos: PageView (ao abrir), InitiateCheckout (inicio_reserva), Lead
   (envio_whatsapp) e Purchase (tela "reserva paga", depois que o servidor confirmou o pagamento —
   nenhuma mudança no fluxo do Asaas). Sem inline script: a CSP continua só com hashes. */
const Pixel = {
  ligado: false,
  iniciar() {
    try {
      const id = String((SITE && SITE.metaPixelId) || "").trim();
      if (!/^\d{10,20}$/.test(id)) return;
      if (navigator.doNotTrack === "1" || navigator.globalPrivacyControl === true) return;
      const f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
      if (!window._fbq) window._fbq = f;
      f.push = f; f.loaded = true; f.version = "2.0"; f.queue = [];
      const s = document.createElement("script");
      s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(s);
      window.fbq("init", id);
      window.fbq("track", "PageView");
      this.ligado = true;
      const aviso = document.querySelector("[data-meta-pixel]"); if (aviso) aviso.hidden = false;
      const semPixel = document.querySelector("[data-sem-pixel]"); if (semPixel) semPixel.hidden = true;
    } catch (e) { /* o Pixel nunca quebra a página */ }
  },
  track(nome, dados) {
    if (!this.ligado || typeof window.fbq !== "function") return;
    try { window.fbq("track", nome, dados || {}); } catch (e) {}
  },
  doFunil(tipo) {
    if (tipo === "inicio_reserva") this.track("InitiateCheckout");
    else if (tipo === "envio_whatsapp") this.track("Lead");
  },
  compra(codigo, valor) {
    try {
      const chave = "trindade.pixel.compra." + codigo;
      if (sessionStorage.getItem(chave)) return; // uma vez por reserva, mesmo recarregando a tela
      sessionStorage.setItem(chave, "1");
    } catch (e) {}
    this.track("Purchase", { currency: "BRL", value: Number(valor) > 0 ? Number(valor) : 0 });
  }
};

/* ------------------------------ tema ------------------------------ */

const CHAVE_TEMA = "trindade.tema";
(function iniciarTema() {
  let salvo = null;
  try { salvo = localStorage.getItem(CHAVE_TEMA); } catch (e) { /* modo privado */ }
  if (salvo === "dark" || salvo === "light") document.documentElement.setAttribute("data-theme", salvo);

  const btn = $("#btnTema");
  if (!btn) return;
  btn.addEventListener("click", () => {
    const atual = document.documentElement.getAttribute("data-theme");
    const sistemaEscuro = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const proximo = atual ? (atual === "dark" ? "light" : "dark") : (sistemaEscuro ? "light" : "dark");
    document.documentElement.setAttribute("data-theme", proximo);
    try { localStorage.setItem(CHAVE_TEMA, proximo); } catch (e) {}
  });
})();

/* ------------------------------ rotas ------------------------------ */
/* Cada seção é um endereço próprio (/passeios, /passeios/adventure,
   /reservar?plano=boat). O visitante pode mandar o link exato de um roteiro
   pelo WhatsApp, o Google enxerga cada página separada, e o botão "voltar" do
   celular funciona como ele espera.

   Quais endereços existem, e o título, a descrição e a imagem de cada um, vêm
   da tabela "site-config" no <head> do index.html — a mesma que o _worker.js
   usa para entregar a página já com os metadados certos. Aqui só se troca de
   seção sem recarregar e se atualizam as mesmas tags.

   Endereços antigos com "#/" (até setembro de 2026 o site navegava por hash)
   continuam funcionando: são convertidos para o endereço novo na hora,
   sem recarregar. */

const SITE = (() => {
  try { return JSON.parse($("#site-config").textContent); }
  catch (e) { return { origem: location.origin, paginas: { "/": { secao: "inicio" } }, naoEncontrada: { secao: "nao-encontrada" } }; }
})();

const normalizarCaminho = c => (c.length > 1 ? c.replace(/\/+$/, "") : c) || "/";

// Endereços que mudaram de lugar (o servidor responde 301; aqui vale para a navegação sem recarregar
// e para links antigos com "#/"). Mesma tabela do _worker.js (REDIRECIONAMENTOS).
const REDIRECIONAMENTOS = {
  "/passeios/fishing": "/passeios",
  "/voo-de-parapente": "/passeios",
  "/passeios/juatinga": "/passeios", // Costa da Juatinga saiu do site em 25/11/2026
  "/parceiros": "/onde-usar-meu-voucher", // 26/11/2026: a página de parceiros virou "Onde usar meu voucher" // auditoria 25/11 (P1.5): mesmo conteúdo e mesmo H1 de /parceiros
  "/banana-sofa-stand-up": "/passeios/diversao", // 26/11/2026: banana, sofá e stand-up viraram o Trindade Diversão
};
const ehPaginaDoSite = c => {
  const n = normalizarCaminho(c);
  return Object.prototype.hasOwnProperty.call(SITE.paginas, n) || Object.prototype.hasOwnProperty.call(REDIRECIONAMENTOS, n);
};

/* "#/passeios?plano=boat" → "/passeios/boat". Devolve true se trocou o endereço. */
function migrarEnderecoAntigo() {
  const h = location.hash;
  if (!h.startsWith("#/")) return false;
  const [nome, q] = h.slice(2).split("?");
  const params = new URLSearchParams(location.search);
  new URLSearchParams(q || "").forEach((v, k) => params.set(k, v));

  let destino;
  if (!nome || nome === "inicio") destino = "/";
  else if (nome === "passeios" && (params.get("plano") || params.get("passeio"))) {
    destino = "/passeios/" + (params.get("plano") || params.get("passeio"));
    params.delete("plano"); params.delete("passeio");
  } else destino = "/" + nome;

  const resto = params.toString().replace(/=(&|$)/g, "$1");
  history.replaceState(null, "", destino + (resto ? "?" + resto : ""));
  return true;
}

function lerRota() {
  let caminho = normalizarCaminho(location.pathname);
  if (Object.prototype.hasOwnProperty.call(REDIRECIONAMENTOS, caminho)) {
    caminho = REDIRECIONAMENTOS[caminho];
    history.replaceState(null, "", caminho + location.search + location.hash);
  }
  const params = new URLSearchParams(location.search);
  const pagina = SITE.paginas[caminho];
  if (!pagina) return { nome: SITE.naoEncontrada.secao, params, pagina: SITE.naoEncontrada, caminho, existe: false };
  const foco = pagina.foco || {};
  if (foco.plano) params.set("plano", foco.plano);
  if (foco.passeio) params.set("passeio", foco.passeio);
  return { nome: pagina.secao, params, pagina, caminho, existe: true };
}

/* Mesma regra do _worker.js (metadadosDaPagina): canonical e imagem
   absolutos; "noindex" para indexar:false e para página inexistente. */
function aplicarMetadados(rota) {
  const p = rota.pagina;
  const indexar = rota.existe && p.indexar !== false;
  const imagem = SITE.origem + (p.imagem || SITE.imagemPadrao);
  const canonical = rota.existe ? SITE.origem + rota.caminho : null;
  const meta = (seletor, valor) => { const el = $(seletor); if (el && valor != null) el.setAttribute("content", valor); };

  if (p.titulo) document.title = p.titulo;
  meta('meta[name="description"]', p.descricao);
  meta('meta[name="robots"]', indexar ? "index,follow" : "noindex,follow");
  meta('meta[property="og:type"]', p.tipoOg || "website");
  meta('meta[property="og:title"]', p.titulo);
  meta('meta[property="og:description"]', p.descricao);
  meta('meta[property="og:image"]', imagem);
  meta('meta[property="og:image:alt"]', p.imagemAlt || SITE.imagemAltPadrao);
  const dim = (SITE.imagensDim || {})[p.imagem || SITE.imagemPadrao] || [];
  meta('meta[property="og:image:width"]', dim[0] != null ? String(dim[0]) : null);
  meta('meta[property="og:image:height"]', dim[1] != null ? String(dim[1]) : null);
  meta('meta[name="twitter:title"]', p.titulo);
  meta('meta[name="twitter:description"]', p.descricao);
  meta('meta[name="twitter:image"]', imagem);

  // Página inexistente não tem canonical nem og:url (o servidor também os tira).
  let link = $('link[rel="canonical"]');
  let ogUrl = $('meta[property="og:url"]');
  if (canonical) {
    if (!link) { link = document.createElement("link"); link.rel = "canonical"; document.head.appendChild(link); }
    if (!ogUrl) { ogUrl = document.createElement("meta"); ogUrl.setAttribute("property", "og:url"); document.head.appendChild(ogUrl); }
    link.href = canonical;
    ogUrl.setAttribute("content", canonical);
  } else {
    link?.remove();
    ogUrl?.remove();
  }
}

/* Um <h1> por página, também ao navegar sem recarregar. O servidor já entrega a página certa
   (ver reescreverTitulos no _worker.js); aqui se repete a regra a cada troca de rota: o título
   da seção ativa — ou o nome do passeio, em /passeios/<passeio> — vira h1 e os demais h2/h3.
   Só a tag muda; classes, ids e atributos (aria-labelledby) seguem os mesmos. */
function trocarTag(el, tag) {
  if (!el || el.tagName.toLowerCase() === tag) return el;
  const novo = document.createElement(tag);
  for (const a of el.attributes) novo.setAttribute(a.name, a.value);
  while (el.firstChild) novo.appendChild(el.firstChild);
  el.replaceWith(novo);
  return novo;
}
function ajustarH1(rota) {
  const foco = (rota.pagina && rota.pagina.foco) || {};
  const idFoco = foco.plano ? "roteiro-" + foco.plano : foco.passeio ? "consulta-" + foco.passeio : null;
  const naConsulta = !foco.plano && !!foco.passeio;
  // com foco, o título da seção ativa vira <div> (mesmo visual): o h1 do passeio não fica depois de um h2
  document.querySelectorAll("[data-titulo]").forEach(h =>
    trocarTag(h, !h.closest('[data-secao="' + rota.nome + '"]') ? "h2" : idFoco ? "div" : "h1"));
  // roteiro em foco: h3 → h2 e h4 → h3; data-nivel-foco marca o painel para desfazer ao sair (a ordem importa)
  document.querySelectorAll(".painel-roteiro").forEach(p => {
    const emFoco = p.id === idFoco;
    if (emFoco !== p.hasAttribute("data-nivel-foco")) {
      if (emFoco) { p.querySelectorAll("h3").forEach(h => trocarTag(h, "h2")); p.querySelectorAll("h4").forEach(h => trocarTag(h, "h3")); }
      else { p.querySelectorAll("h3").forEach(h => trocarTag(h, "h4")); p.querySelectorAll("h2:not([data-titulo-foco])").forEach(h => trocarTag(h, "h3")); }
      p.toggleAttribute("data-nivel-foco", emFoco);
    }
    trocarTag(p.querySelector("[data-titulo-foco]"), emFoco ? "h1" : "h2");
  });
  // passeio sob consulta em foco: ele é o h1 e os outros cartões, h2; sem isso, todos h3
  document.querySelectorAll(".consulta-topo :is(h1,h2,h3)").forEach(h =>
    trocarTag(h, !naConsulta ? "h3" : h.closest(".consulta").id === idFoco ? "h1" : "h2"));
}

/* O que só serve a uma página (mapa dos roteiros, formulário de reserva, câmeras) é montado quando
   a rota é aberta; o resto é montado em tempo ocioso, para quem navegar já encontrar pronto. Cada
   montagem roda uma vez. Antes, tudo isso rodava na carga de qualquer página (tarefa longa na home). */
const MONTAGENS = {
  passeios: [prepararMapa],
  reservar: [ligarReserva]
};
const montadas = new Set();
function montar(nome) {
  if (montadas.has(nome) || !MONTAGENS[nome]) return;
  montadas.add(nome);
  MONTAGENS[nome].forEach(fn => fn());
}
function montarOsDemais() {
  const fila = Object.keys(MONTAGENS);
  const proxima = () => {
    const nome = fila.shift();
    if (!nome) return;
    montar(nome);
    agendarOcioso(proxima);
  };
  agendarOcioso(proxima);
}
function agendarOcioso(fn) {
  if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout: 2500 });
  else setTimeout(fn, 300);
}

/* Vitrine dos parceiros aprovados (25/11/2026): /parceiros (abas Pousadas, Restaurantes, Estacionamentos)
   e /banana-sofa-stand-up. Os cartões saem de /api/parceiros/vitrine; as pousadas escritas à mão continuam. */
const Vitrine = {
  carregada: false,
  async carregar() {
    if (this.carregada) return;
    this.carregada = true;
    // 23/12/2026 (ag04): estado vazio não pisca antes da API — skeleton enquanto carrega.
    for (const caixa of $$("[data-vitrine]")) {
      if (!caixa.querySelector(".vitrine-carregando"))
        caixa.insertAdjacentHTML("beforeend", '<p class="vitrine-carregando" role="status">Carregando parceiros…</p>');
    }
    for (const vazio of $$("[data-vitrine-vazia]")) vazio.hidden = true;
    let lista = [];
    try {
      const r = await fetch("/api/parceiros/vitrine", { headers: { accept: "application/json" } });
      const j = await r.json();
      if (j && j.ok && Array.isArray(j.parceiros)) lista = j.parceiros;
    } catch (e) { /* sem rede: ficam só as pousadas fixas e os avisos */ }
    this.lista = lista;
    for (const sk of $$(".vitrine-carregando")) sk.remove();
    for (const caixa of $$("[data-vitrine]")) {
      const tipo = caixa.dataset.vitrine;
      // "todos" (página Onde usar meu voucher, 26/11/2026): todo parceiro aprovado, menos pousada (o voucher não vale lá).
      const meus = tipo === "todos" ? lista.filter(p => p.tipo !== "Pousada") : lista.filter(p => p.tipo === tipo);
      // 11/12/2026: quem já tem destaque grande na página não ganha um segundo cartão (pedido do cliente).
      const norm = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      const secao = caixa.closest("section");
      const comDestaque = new Set([...(secao ? secao.querySelectorAll("[data-destaque-nome]") : [])].map(d => norm(d.dataset.destaqueNome)));
      for (let i = meus.length - 1; i >= 0; i--) if (comDestaque.has(norm(meus[i].nome))) meus.splice(i, 1);
      caixa.insertAdjacentHTML("beforeend", meus.map(p => this.cartao(p)).join(""));
      const vazio = document.querySelector(`[data-vitrine-vazia="${CSS.escape(tipo)}"]`);
      if (vazio) vazio.hidden = meus.length > 0 || comDestaque.size > 0;
      if (tipo === "Estacionamento") { const aba = $("#abaV-estacionamentos"); if (aba) aba.hidden = !meus.length; }
    }
  },
  // Cartão com mais informações do parceiro escolhido (nome, categoria, fotos, descrição, Instagram e como usar).
  detalhe(codigo) {
    const p = (this.lista || []).find(x => x.codigo === codigo);
    const dlg = $("#parceiroDetalhe");
    if (!p || !dlg || typeof dlg.showModal !== "function") return;
    const insta = /^[A-Za-z0-9._]{1,30}$/.test(p.instagram || "") ? p.instagram : "";
    const fotos = (Array.isArray(p.fotos) ? p.fotos : []).filter(f => /^\/api\/parceiros\/publico\/foto\?c=[a-z2-7]{8}&n=[12]$/.test(f));
    dlg.querySelector(".parceiro-detalhe-corpo").innerHTML = `
      ${fotos.length ? `<div class="parceiro-detalhe-fotos">${fotos.map((f, i) => `<img src="${esc(f)}" width="720" height="540" alt="Foto ${i + 1} de ${esc(p.nome)}" decoding="async">`).join("")}</div>` : ""}
      <p class="pill">${esc(p.tipo)}</p>
      <h2 id="parceiroDetalheNome">${esc(p.nome)}</h2>
      <p class="parceira-local">Trindade · Paraty · RJ</p>
      ${this.comodidades(p)}
      ${p.descricao ? `<p>${esc(p.descricao)}</p>` : ""}
      ${insta ? `<p><a class="link-texto" href="https://www.instagram.com/${esc(insta)}/" target="_blank" rel="noopener">@${esc(insta)} no Instagram</a></p>` : ""}
      ${p.tipo === "Pousada" ? "" : `<div class="caixa"><b>Como usar o voucher aqui</b><p>No balcão, leia o QR Code do parceiro e digite o código da sua reserva (TA-…). O voucher da reserva é usado inteiro neste lugar.</p></div>`}`;
    dlg.showModal();
  },
  ligarDetalhe() {
    const abrir = ev => {
      const card = ev.target.closest && ev.target.closest("[data-parceiro]");
      if (!card || ev.target.closest("a")) return;
      if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
      if (ev.type === "keydown") ev.preventDefault();
      this.detalhe(card.dataset.parceiro);
    };
    document.addEventListener("click", abrir);
    document.addEventListener("keydown", abrir);
  },
  // 02/12/2026: o que o restaurante marcou no cadastro/painel (pé na areia, música ao vivo…).
  comodidades(p) {
    const NOMES = { pe_na_areia: "Pé na areia", cadeira_guarda_sol: "Cadeira e guarda-sol", musica_ao_vivo: "Música ao vivo", banheiro: "Banheiro", estacionamento: "Estacionamento" };
    const l = (Array.isArray(p.comodidades) ? p.comodidades : []).filter(k => NOMES[k]);
    return l.length ? `<ul class="parceira-comodidades" aria-label="O que oferece">${l.map(k => `<li>✓ ${NOMES[k]}</li>`).join("")}</ul>` : "";
  },
  cartao(p) {
    const insta = /^[A-Za-z0-9._]{1,30}$/.test(p.instagram || "") ? p.instagram : "";
    const foto = Array.isArray(p.fotos) && /^\/api\/parceiros\/publico\/foto\?c=[a-z2-7]{8}&n=[12]$/.test(p.fotos[0] || "") ? p.fotos[0] : "";
    return `<article class="parceira parceira-clicavel" data-parceiro="${esc(p.codigo)}" tabindex="0" role="button" aria-label="Ver detalhes de ${esc(p.nome)}">
      ${foto ? `<div class="thumb media"><img src="${esc(foto)}" width="720" height="540" alt="Foto de ${esc(p.nome)}" loading="lazy" decoding="async"></div>` : ""}
      <div class="parceira-corpo">
        <div class="parceira-tags"><span class="pill">${p.tipo === "Pousada" ? "Pousada parceira" : p.tipo === "Restaurante" || p.tipo === "Estacionamento" || p.tipo === "Banana boat, sofá e stand-up" ? "Voucher vale aqui" : esc(p.tipo)}</span></div>
        <h3>${esc(p.nome)}</h3>
        <p class="parceira-local">Trindade · Paraty · RJ</p>
        ${this.comodidades(p)}
        ${p.descricao ? `<p>${esc(p.descricao)}</p>` : ""}
        ${insta ? `<div class="parceira-rodape"><a class="link-texto" href="https://www.instagram.com/${esc(insta)}/" target="_blank" rel="noopener">@${esc(insta)} no Instagram</a></div>` : ""}
      </div>
    </article>`;
  },
  ligarAbas() {
    const abas = $$("[data-aba-vitrine]");
    const escolher = b => {
      abas.forEach(x => {
        const sel = x === b;
        x.setAttribute("aria-selected", String(sel)); x.tabIndex = sel ? 0 : -1;
        const painel = document.getElementById(x.getAttribute("aria-controls"));
        if (painel) painel.hidden = !sel;
      });
    };
    abas.forEach(b => {
      b.addEventListener("click", () => escolher(b));
      b.addEventListener("keydown", e => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const vis = abas.filter(x => !x.hidden);
        const i = vis.indexOf(b) + (e.key === "ArrowRight" ? 1 : -1);
        const alvo = vis[(i + vis.length) % vis.length];
        escolher(alvo); alvo.focus();
      });
    });
  }
};

function aplicarRota(rolarTopo) {
  const rota = lerRota();
  const { nome, params } = rota;
  montar(nome);
  window.dispatchEvent(new Event("trindade:before-route"));

  $$("[data-secao]").forEach(s => { s.hidden = s.dataset.secao !== nome; });
  document.documentElement.dataset.rotaAtual = nome;
  ajustarH1(rota);
  $$("[data-rota]").forEach(a => {
    if (a.dataset.rota === nome) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  aplicarMetadados(rota);
  fecharMenu();

  const plano = params.get("plano");
  const planoValido = plano && PLANOS.some(p => p.id === plano && !p.soWhatsApp);
  if (plano && planoValido) {
    reserva.planoInvalido = "";
    if (nome === "passeios") mostrarRoteiro(plano);
    if (nome === "reservar") { reserva.plano = plano; desenharReserva(); }
  } else if (plano && nome === "reservar") {
    // Deep-link de passeio sob consulta ou inexistente: nunca cai num passeio pagável
    // em silêncio — nenhum plano marcado, resumo neutro, sem total (23/12/2026, ag21/ag03).
    reserva.planoInvalido = plano;
    reserva.plano = null;
    reserva.hora = null;
    desenharReserva();
  } else if (!plano && nome === "reservar" && reserva.planoInvalido) {
    // /reservar limpo depois do deep link inválido: a flag não gruda.
    reserva.planoInvalido = "";
    if (!reserva.plano) reserva.plano = "adventure";
    desenharReserva();
  }
  const avisoPlano = $("#avisoPlanoInvalido");
  if (avisoPlano) {
    const sobConsulta = { "mamangua": "Mamanguá Adventure", "saco-bravo": "Saco Bravo Adventure", "pescaria": "Pescaria embarcada", "city-tour-paraty": "City Tour Paraty" };
    avisoPlano.hidden = !(nome === "reservar" && reserva.planoInvalido);
    if (!avisoPlano.hidden) avisoPlano.textContent = sobConsulta[reserva.planoInvalido]
      ? `O passeio ${sobConsulta[reserva.planoInvalido]} é combinado pelo WhatsApp e não fecha nesta página. Nenhum passeio foi selecionado por você: escolha um dos passeios abaixo para reservar pelo site, ou fale com a equipe no WhatsApp.`
      : "Esse passeio não está disponível para reserva no site. Nenhum passeio foi selecionado por você: escolha um dos passeios abaixo.";
  }
  priorizarCapa(nome);

  // Um evento só por sessão: entrar e sair da aba de reserva várias vezes não
  // deveria inflar o "abriram reserva" do funil no painel.
  // O script do desafio anti-robô só é baixado na página de reserva.
  if (nome === "reservar") Turnstile.carregar();
  if (nome === "passeios" || nome === "contato") carregarFaixasDeHorarios();
  if (nome === "pousadas" || nome === "hospedagem") Vitrine.carregar();

  if (nome === "reservar" && !aplicarRota.jaAbriuReserva) {
    aplicarRota.jaAbriuReserva = true;
    evento("inicio_reserva");
  }

  if (rolarTopo !== false) window.scrollTo({ top: 0, behavior: "instant" });
  window.dispatchEvent(new Event("trindade:route"));

  // Links que apontam para um ponto da página: o passo de data da reserva,
  // a aba do roteiro ou um passeio sob consulta.
  let alvo = null;
  if (plano && planoValido) {
    if (nome === "reservar") alvo = "passoData";
    if (nome === "passeios") alvo = "roteiro-" + plano;
  }
  if (nome === "passeios" && params.get("passeio")) alvo = "consulta-" + params.get("passeio");
  // Âncora no endereço (ex.: /passeios#sob-consulta): só id simples, e só se existir na seção aberta.
  const ancora = location.hash.slice(1);
  if (!alvo && /^[A-Za-z][\w-]*$/.test(ancora) && document.querySelector('[data-secao="' + nome + '"] #' + ancora)) alvo = ancora;
  if (alvo) requestAnimationFrame(() => {
    const el = document.getElementById(alvo);
    if (!el) return;
    el.scrollIntoView({ block: "start", behavior: "instant" });
    if (nome === "reservar") $('#listaDatas [aria-pressed="true"]')?.focus({ preventScroll: true });
  });
}

/* Troca de página sem recarregar. Mesmo endereço = reaplica a rota (volta ao
   topo), como antes acontecia ao clicar no link da página em que já se está. */
function navegar(destino, substituir) {
  if (destino !== location.pathname + location.search + location.hash) {
    history[substituir ? "replaceState" : "pushState"](null, "", destino);
  }
  aplicarRota(true);
}

/* Rolagem pedida pelo site. Usa o motion.js quando ele estiver ligado (rolagem
   suave coordenada); sem ele, a rolagem nativa do navegador. */
function rolarAte(el) {
  if (!el) return;
  if (window.trindadeRolar) window.trindadeRolar(el);
  else el.scrollIntoView({ block: "start", behavior: document.documentElement.dataset.motion === "paused" ? "instant" : "smooth" });
}

/* Acabamentos fora do caminho crítico (auditoria 16/11, P1.3). O motion.js (revelação ao rolar, botão
   de pausa) só chega na primeira interação ou quando o navegador fica ocioso depois da carga, e nem
   chega com movimento reduzido pelo sistema. O endereço com ?v= fica no <body> do index.html. O que
   precisa valer desde o primeiro instante — o topo que muda ao rolar e o rótulo do botão — fica aqui. */
function carregarScript(src) {
  if (!src || document.querySelector(`script[src="${src}"]`)) return;
  const s = document.createElement("script");
  s.src = src;
  s.async = true;
  document.body.appendChild(s);
}

function ligarAcabamentos() {
  const root = document.documentElement;
  const topbar = $(".topbar");
  let agendado = 0;
  const topo = () => topbar?.classList.toggle("is-scrolled", scrollY > 8);
  window.addEventListener("scroll", () => {
    if (!agendado) agendado = requestAnimationFrame(() => { agendado = 0; topo(); });
  }, { passive: true });
  topo();

  // motion.js. Enquanto ele não chega, o botão já mostra e grava a escolha; ao chegar, ele assume
  // (window.trindadeRolar é o sinal de que já rodou).
  const reduzido = matchMedia("(prefers-reduced-motion: reduce)");
  const botao = $("#btnMovimento");
  const motionPronto = () => !!window.trindadeRolar;
  const pausado = () => { try { return localStorage.getItem("trindade.motion") === "paused"; } catch (e) { return false; } };
  const rotular = () => {
    if (motionPronto()) return;
    const ativo = !pausado() && !reduzido.matches;
    root.dataset.motion = ativo ? "running" : "paused";
    if (!botao) return;
    botao.textContent = reduzido.matches ? "Movimento reduzido pelo sistema" : ativo ? "Pausar animações" : "Ativar animações";
    botao.disabled = reduzido.matches;
    botao.setAttribute("aria-pressed", String(!ativo));
  };
  const gatilhos = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"];
  const pedirMotion = () => {
    if (reduzido.matches) return;
    gatilhos.forEach(t => window.removeEventListener(t, pedirMotion));
    carregarScript(document.body.dataset.jsMotion);
  };
  botao?.addEventListener("click", () => {
    if (motionPronto()) return;
    try { localStorage.setItem("trindade.motion", pausado() ? "running" : "paused"); } catch (e) {}
    rotular();
  });
  reduzido.addEventListener("change", () => { rotular(); pedirMotion(); });
  rotular();
  if (!reduzido.matches) {
    gatilhos.forEach(t => window.addEventListener(t, pedirMotion, { passive: true }));
    window.addEventListener("trindade:before-route", pedirMotion, { once: true });
    const ocioso = () => ("requestIdleCallback" in window ? requestIdleCallback(pedirMotion, { timeout: 4000 }) : setTimeout(pedirMotion, 2000));
    if (document.readyState === "complete") ocioso();
    else window.addEventListener("load", ocioso, { once: true });
  }
}

window.addEventListener("popstate", () => aplicarRota(true));
window.addEventListener("hashchange", () => { if (migrarEnderecoAntigo()) aplicarRota(true); });
document.addEventListener("click", e => {
  // Botão que leva a um ponto da mesma página (ex.: "Ver os 7 passeios").
  const atalho = e.target.closest("[data-rolar]");
  if (atalho && lerRota().nome === "inicio") {
    e.preventDefault();
    rolarAte(document.getElementById(atalho.dataset.rolar));
    return;
  }

  // Link para outra página do site: troca de seção sem recarregar. Clique com
  // Ctrl/Cmd/Shift ou botão do meio continua abrindo nova aba, como o
  // visitante espera; links externos e de âncora (#conteudo) seguem normais.
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = e.target.closest("a[href]");
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || !ehPaginaDoSite(url.pathname)) return;
  if (url.hash && url.pathname === location.pathname && url.search === location.search) return;
  e.preventDefault();
  navegar(normalizarCaminho(url.pathname) + url.search + url.hash);
});

/* Menu no celular e no tablet: painel sob o topo, com fundo que fecha ao
   toque, Esc para sair e foco devolvido ao botão. */
function fecharMenu() {
  const botao = $("#btnMenu");
  if (!botao || botao.getAttribute("aria-expanded") !== "true") return;
  botao.setAttribute("aria-expanded", "false");
  $(".topbar-in")?.removeAttribute("data-menu-open");
  $("#menuFundo").hidden = true;
  document.documentElement.classList.remove("menu-aberto");
  window.dispatchEvent(new CustomEvent("trindade:menu", { detail: { aberto: false } }));
}
function abrirMenu() {
  const botao = $("#btnMenu");
  botao.setAttribute("aria-expanded", "true");
  $(".topbar-in").setAttribute("data-menu-open", "");
  $("#menuFundo").hidden = false;
  document.documentElement.classList.add("menu-aberto");
  window.dispatchEvent(new CustomEvent("trindade:menu", { detail: { aberto: true } }));
  ($('#menuPrincipal a[aria-current="page"]') || $("#menuPrincipal a"))?.focus();
}
function ligarMenu() {
  const botao = $("#btnMenu");
  const menu = $("#menuPrincipal");
  if (!botao || !menu) return;
  botao.addEventListener("click", () => {
    if (botao.getAttribute("aria-expanded") === "true") fecharMenu(); else abrirMenu();
  });
  $("#menuFundo")?.addEventListener("click", fecharMenu);
  menu.addEventListener("click", e => { if (e.target.closest("a[data-rota]")) fecharMenu(); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && botao.getAttribute("aria-expanded") === "true") { fecharMenu(); botao.focus(); }
  });
  // Ao voltar para a largura de desktop, o painel não pode ficar preso aberto.
  matchMedia("(min-width: 1041px)").addEventListener("change", ev => { if (ev.matches) fecharMenu(); });
}

/* ------------------------------ abas de roteiro ------------------------------ */

function mostrarRoteiro(id) {
  $$("[data-aba]").forEach(b => {
    const ativo = b.dataset.aba === id;
    b.setAttribute("aria-selected", ativo ? "true" : "false");
    b.tabIndex = ativo ? 0 : -1;
  });
  $$(".painel-roteiro").forEach(p => { p.hidden = p.id !== "roteiro-" + id; });
  priorizarCapa("passeios");
  window.dispatchEvent(new Event("trindade:panel"));
}

/* A capa da página aberta (<img data-hero> fora de painel escondido) baixa já, com prioridade alta — o
   mesmo que o _worker.js faz na primeira carga. As outras capas continuam lazy. */
function priorizarCapa(nome) {
  const capa = $$('[data-secao="' + nome + '"] img[data-hero]').find(i => !i.closest("[hidden]"));
  if (capa) { capa.loading = "eager"; capa.fetchPriority = "high"; }
}

$$("[data-aba]").forEach(b => {
  b.addEventListener("click", () => {
    mostrarRoteiro(b.dataset.aba);
    // Endereço e metadados do roteiro escolhido, sem empilhar no histórico.
    const destino = "/passeios/" + b.dataset.aba;
    if (location.pathname !== destino) {
      history.replaceState(null, "", destino);
      const rota = lerRota();
      aplicarMetadados(rota);
      ajustarH1(rota); // o título da página acompanha a aba (S12)
    }
  });
  // Setas do teclado trocam de aba, como o padrão de abas do WAI-ARIA.
  b.addEventListener("keydown", e => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const abas = $$("[data-aba]");
    const prox = abas[(abas.indexOf(b) + (e.key === "ArrowRight" ? 1 : -1) + abas.length) % abas.length];
    prox.focus(); prox.click();
  });
});

/* ==========================================================================
   Tempo e mar da Ponta da Trindade, ao vivo.

   Fonte: Open-Meteo (open-meteo.com) — sem chave, CORS liberado, gratuito para
   uso não comercial até 10 mil chamadas por dia, dados em CC BY 4.0. A menção
   no rodapé é exigida pela licença: não remova.

   Duas chamadas em paralelo: previsão (temperatura, vento, chuva, UV) e marinha
   (altura e período de onda). A marinha pode não cobrir o ponto — nesse caso a
   barra mostra o resto e omite a onda, sem quebrar. A leitura é defensiva de
   propósito: campo ausente derruba só aquele indicador, nunca a página.
   ========================================================================== */

const WMO = {
  0:["Céu limpo","sol"], 1:["Predomínio de sol","sol"], 2:["Parcialmente nublado","nuvem"],
  3:["Nublado","nuvem"], 45:["Névoa","nevoa"], 48:["Névoa com geada","nevoa"],
  51:["Garoa fraca","chuva"], 53:["Garoa","chuva"], 55:["Garoa forte","chuva"],
  56:["Garoa congelante","chuva"], 57:["Garoa congelante forte","chuva"],
  61:["Chuva fraca","chuva"], 63:["Chuva","chuva"], 65:["Chuva forte","chuva"],
  66:["Chuva congelante","chuva"], 67:["Chuva congelante forte","chuva"],
  71:["Neve fraca","neve"], 73:["Neve","neve"], 75:["Neve forte","neve"], 77:["Grãos de neve","neve"],
  80:["Pancadas fracas","chuva"], 81:["Pancadas de chuva","chuva"], 82:["Pancadas fortes","chuva"],
  85:["Pancadas de neve","neve"], 86:["Pancadas de neve fortes","neve"],
  95:["Trovoada","tempestade"], 96:["Trovoada com granizo","tempestade"], 99:["Trovoada com granizo","tempestade"]
};

const ICO = {
  sol:'<circle cx="12" cy="12" r="4.6"/><path d="M12 2.6v2.2M12 19.2v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.6 12h2.2M19.2 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/>',
  nuvem:'<path d="M7.5 18.5h9.2a3.8 3.8 0 0 0 .4-7.57 5.6 5.6 0 0 0-10.85-1.2A4.2 4.2 0 0 0 7.5 18.5z"/>',
  chuva:'<path d="M7.6 15.4h8.8a3.6 3.6 0 0 0 .4-7.18 5.4 5.4 0 0 0-10.4-1.1A4 4 0 0 0 7.6 15.4z"/><path d="M9 18.4l-1 2.4M13 18.4l-1 2.4M17 18.4l-1 2.4"/>',
  tempestade:'<path d="M7.6 15.4h8.8a3.6 3.6 0 0 0 .4-7.18 5.4 5.4 0 0 0-10.4-1.1A4 4 0 0 0 7.6 15.4z"/><path d="M13 17l-3 3.4h3l-1.4 3"/>',
  nevoa:'<path d="M4 9.5h16M6 13h12M4 16.5h16"/>',
  neve:'<path d="M7.6 14.4h8.8a3.6 3.6 0 0 0 .4-7.18 5.4 5.4 0 0 0-10.4-1.1A4 4 0 0 0 7.6 14.4z"/><path d="M9.5 18h.01M13 20h.01M16.5 18h.01"/>',
  onda:'<path d="M2.5 15q3.2-3 6.4 0t6.4 0 6.2-1"/><path d="M2.5 19.5q3.2-3 6.4 0t6.4 0 6.2-1"/>',
  vento:'<path d="M3 8.5h10.5a2.8 2.8 0 1 0-2.8-2.8"/><path d="M3 13h14a2.8 2.8 0 1 1-2.8 2.8"/><path d="M3 17.5h7"/>',
  uv:'<circle cx="12" cy="13" r="3.4"/><path d="M12 5.4v1.8M5.6 13h1.8M16.6 13h1.8M7.2 8.2l1.3 1.3M15.5 9.5l1.3-1.3M4 20h16"/>',
  termo:'<path d="M14 14.2V5.6a2 2 0 1 0-4 0v8.6a3.6 3.6 0 1 0 4 0z"/><path d="M12 8.6v6"/>',
  porsol:'<circle cx="12" cy="12.4" r="3.6"/><path d="M12 5.6v1.6M6.4 12.4H4.8M19.2 12.4h-1.6M7.6 8l1.2 1.2M15.2 9.2L16.4 8"/><path d="M3.5 18.4h17"/>'
};
const ico = (k, s) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" `
  + `stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k] || ICO.nuvem}</svg>`;

const numero = v => (typeof v === "number" && isFinite(v)) ? v : null;

/* Saída segura no DOM: todo texto que NÃO é constante deste arquivo (resposta de
   API, localStorage, parâmetro da URL) passa por esc() antes de ir para um
   innerHTML, e número vindo de fora passa por numero()/inteiroSeguro(). */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inteiroSeguro = (v, padrao = 0) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? n : padrao; };
const HHMM = /^\d{2}:\d{2}$/;
const CODIGO_PEDIDO = /^TA-[A-Z0-9-]{4,32}$/;

/* Só o link do WhatsApp da operação é aceito vindo do servidor (https://wa.me/<número fixo>);
   qualquer outra coisa — javascript:, outro host, outro número — vira o link montado aqui. */
function linkAsaasSeguro(href) {
  try {
    const u = new URL(href);
    const host = u.hostname;
    if (u.protocol === "https:" && (host === "sandbox.asaas.com" || host === "www.asaas.com" || host === "asaas.com" || host.endsWith(".infinitepay.io")) && !u.username && !u.password)
      return u.href;
  } catch (e) { /* URL inválida */ }
  return null;
}

function waHrefSeguro(href, alternativa) {
  try {
    const u = new URL(href);
    if (u.protocol === "https:" && u.origin === "https://wa.me" && u.pathname === "/" + CFG.whatsapp && !u.username && !u.password) return u.href;
  } catch (e) { /* URL inválida */ }
  return alternativa;
}

/* Dados do clima, venham da API ou do localStorage (que qualquer um edita): reconstrói só com
   número, textos conhecidos e horários HH:MM. O que não passa vira "sem dado". */
function climaSeguro(d) {
  if (!d || typeof d !== "object") return null;
  const temp = numero(d.temp);
  if (temp === null) return null;
  const textosConhecidos = new Set([...Object.values(WMO).map(v => v[0]), "Tempo indefinido"]);
  return {
    temp,
    sensacao: numero(d.sensacao), vento: numero(d.vento), dia: d.dia === true,
    texto: textosConhecidos.has(d.texto) ? d.texto : "Tempo indefinido",
    icone: Object.hasOwn(ICO, d.icone) ? d.icone : "nuvem",
    chuvaProb: numero(d.chuvaProb), uv: numero(d.uv), maxima: numero(d.maxima), minima: numero(d.minima),
    por: typeof d.por === "string" && HHMM.test(d.por) ? d.por : "",
    onda: numero(d.onda),
    hora: typeof d.hora === "string" && HHMM.test(d.hora) ? d.hora : ""
  };
}

const Clima = {
  estado: "idle",
  dados: null,
  erro: "",
  TTL: 15 * 60 * 1000,
  CHAVE: "trindade.clima",

  doCache() {
    try {
      const bruto = localStorage.getItem(this.CHAVE);
      if (!bruto) return null;
      const o = JSON.parse(bruto);
      if (!o || typeof o.ts !== "number" || Date.now() - o.ts > this.TTL) return null;
      const dados = climaSeguro(o.dados);
      return dados ? { ts: o.ts, dados } : null;
    } catch (e) { return null; }
  },

  async json(url, ms) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  },

  async carregar(forcar) {
    if (this.estado === "carregando") return;
    if (!forcar) {
      const c = this.doCache();
      if (c) { this.dados = c.dados; this.estado = "ok"; this.pintar(); return; }
    }
    this.estado = "carregando"; this.erro = ""; this.pintar();

    const fuso = "&timezone=America%2FSao_Paulo";
    // 01/12/2026: a previsão vem do próprio site (/api/clima), que tenta a Open-Meteo e cai para a MET Norway.
    const uPrev = "/api/clima";
    const uMar = "https://marine-api.open-meteo.com/v1/marine?"
      + `latitude=${CFG.clima.latMar}&longitude=${CFG.clima.lngMar}` + fuso
      + "&current=wave_height,wave_period";

    const [prev, mar] = await Promise.allSettled([this.json(uPrev, 9000), this.json(uMar, 9000)]);

    if (prev.status !== "fulfilled") {
      this.estado = "erro";
      this.erro = /abort/i.test(String(prev.reason))
        ? "A previsão demorou demais para responder."
        : "Não consegui falar com o serviço de previsão.";
      this.pintar();
      return;
    }

    const j = prev.value || {};
    const c = j.current || {};
    const d = j.daily || {};
    const temp = numero(c.temperature_2m);
    if (temp === null) {
      this.estado = "erro";
      this.erro = "A previsão respondeu num formato que eu não reconheci.";
      this.pintar();
      return;
    }

    const [txt, icone] = WMO[numero(c.weather_code)] || ["Tempo indefinido", "nuvem"];
    const m = (mar.status === "fulfilled" && mar.value && mar.value.current) ? mar.value.current : {};

    this.dados = climaSeguro({
      temp,
      sensacao: numero(c.apparent_temperature),
      vento: numero(c.wind_speed_10m),
      dia: c.is_day === 1 || c.is_day === true,
      texto: txt, icone,
      chuvaProb: Array.isArray(d.precipitation_probability_max) ? numero(d.precipitation_probability_max[0]) : null,
      uv: Array.isArray(d.uv_index_max) ? numero(d.uv_index_max[0]) : null,
      maxima: Array.isArray(d.temperature_2m_max) ? numero(d.temperature_2m_max[0]) : null,
      minima: Array.isArray(d.temperature_2m_min) ? numero(d.temperature_2m_min[0]) : null,
      por: Array.isArray(d.sunset) ? String(d.sunset[0] || "").slice(11, 16) : "",
      onda: numero(m.wave_height),
      hora: String(c.time || "").slice(11, 16)
    });
    this.estado = "ok";
    try { localStorage.setItem(this.CHAVE, JSON.stringify({ ts: Date.now(), dados: this.dados })); } catch (e) {}
    this.pintar();
  },

  pintar() {
    const el = $("#climaBar");
    if (!el) return;
    el.setAttribute("aria-busy", String(this.estado === "carregando"));
    el.innerHTML = this.markup();
    window.dispatchEvent(new Event("trindade:weather"));
    const b = $("[data-recarregar]", el);
    if (b) b.onclick = () => this.carregar(true);
  },

  /* Faixa global (todas as páginas, não só a home): uma linha só, compacta — só temperatura e mar
     de agora, sem aviso nem recomendação (isso cabe ao guia decidir no dia, não à barra). */
  markup() {
    const local = CFG.clima.local;

    if (this.estado === "carregando" || this.estado === "idle") {
      return `<div class="clima-skeleton" role="status"><span class="sr">Consultando tempo e mar de ${local}…</span><span aria-hidden="true"></span><span aria-hidden="true"></span><span aria-hidden="true"></span></div>`;
    }
    if (this.estado === "erro") {
      return `<div class="clima-faixa">
        <span class="clima-erro">${local}: tempo e mar indisponíveis agora.</span>
        <button class="clima-acao" type="button" data-recarregar>Tentar de novo</button>
      </div>`;
    }

    const d = this.dados;

    return `<div class="clima-faixa">
      <span class="clima-agora">${ico(d.icone, 16)}<b class="num">${Math.round(d.temp)}°</b>
        <span>${esc(d.texto)}</span><span class="clima-local">· ${esc(local)}</span></span>
      ${d.onda !== null ? `<span class="clima-onda">${ico("onda", 14)}<b class="num">${esc(d.onda.toFixed(1).replace(".", ","))} m</b> onda</span>` : ""}
      <span class="clima-meta" title="Fonte: Open-Meteo">${d.hora ? "às " + esc(d.hora) : ""}<button class="clima-acao" type="button" data-recarregar>Atualizar</button></span>
    </div>`;
  }
};

/* ==========================================================================
   Montador de reserva.

   Não existe banco de dados: a reserva é montada aqui e entregue no WhatsApp
   da operação, que é onde ela realmente acontece. Por isso o site não promete
   "restam 3 vagas" — número que só um servidor compartilhado saberia. Ele diz
   a verdade: cada reserva tem até 15 pessoas e a vaga fica garantida quando a
   operação confirmar (depois do pagamento de 100% via Pix).
   ========================================================================== */

const reserva = {
  plano: "adventure",
  data: hojeISO(),
  hora: null,
  pax: 2,          // total de pessoas (pagantes + crianças)
  adultos: 2,      // pagantes, 13 anos ou mais
  criancas: 0,     // até 12 anos, não pagam
  idades: [],
  banana: 0,       // pessoas no banana boat (adicional), 0 = não quer
  volta: 0,        // pessoas que voltam de barco (adesão), 0 = voltam pela trilha
  brinquedo: "",   // Trindade Diversão: "Banana boat", "Sofá" ou "Stand-up"
  comoConheceu: "",
  instagramCliente: "",
  seguiuInstagram: false,
  enviada: false
};

function grupoDaReserva() {
  const max = Math.min(CFG.limitePaxPedido, CFG.capacidade);
  const pagantes = Math.min(max, Math.max(1, reserva.adultos || 1));
  const criancas = Math.min(Math.max(0, max - pagantes), Math.max(0, reserva.criancas || 0));
  const idades = (reserva.idades || []).slice(0, criancas);
  const pessoas = pagantes + criancas;
  const banana = planoPor(reserva.plano).bananaBoat ? Math.min(pessoas, Math.max(0, reserva.banana || 0)) : 0;
  const volta = planoPor(reserva.plano).voltaBarco ? Math.min(pessoas, Math.max(0, reserva.volta || 0)) : 0;
  return { pagantes, criancas, idades, pessoas, banana, volta };
}

// Total do pedido: passeio (só quem paga) + banana boat (quem vai no banana).
const totalDaReserva = (p, g) => p.preco * g.pagantes + BANANA_BOAT_PRECO * g.banana + VOLTA_BARCO_PRECO * (g.volta || 0);

// Última leitura real de vagas vinda do backend, para a data em foco. Fica
// null sempre que a API não respondeu — nesse caso a grade de horários volta
// a mostrar só "sai às Xh", sem prometer número de vaga nenhum.
let dispoCache = null;
let dispoFalhou = false;

function desenharPlanos() {
  const alvo = $("#escolhaPlano");
  if (!alvo) return;
  alvo.innerHTML = PLANOS.filter(p => !p.soWhatsApp).map(p => { // sob consulta (City Tour) não fecha no /reservar
    const sel = p.id === reserva.plano;
    const infoHorario = p.horarioCombinado
      ? "Horário combinado pelo WhatsApp"
      : (p.horarios ? "Encontro às " + horariosDoPlano(p).map(horaLabel).join(" e ") + ", saída às " + horariosDoPlano(p).map(h => saidaLabel(h)).join(" e ") : "Concentração " + faixaDeHorarios(p, "hhmm").replace(/^de /, "das ") + ", saída 20 min depois");
    return `<button type="button" class="plano-opcao" data-plano="${p.id}" aria-pressed="${sel}">
      <span class="plano-nome">${p.nome}</span>
      <span class="plano-preco"><b>${BRL(p.preco)}</b> <span>${p.unidade || "por pessoa"}</span></span>
      <span class="plano-info">${infoHorario}${p.dur ? " · " + p.dur : ""}</span>
      <span class="plano-info">Encontro: ${p.encontro ? "Praia do Rancho" : "Praia do Meio, placa das trilhas"}</span>
      ${p.voucher ? `<span class="plano-info">Inclui voucher de ${BRL(p.voucher)} por pessoa pagante, para restaurantes e parceiros do voucher</span>` : ""}
    </button>`;
  }).join("");
}

/* A lista é redesenhada inteira (innerHTML): se o foco estava num botão dela, ele volta para o botão
   equivalente depois de redesenhar — senão o teclado e o leitor de tela caem no começo da página. */
function guardarFoco(alvo, atributo) {
  const a = document.activeElement;
  return a && alvo.contains(a) && a.hasAttribute(atributo) ? a.getAttribute(atributo) : null;
}
function devolverFoco(alvo, atributo, valor) {
  if (valor == null) return;
  const b = alvo.querySelector(`[${atributo}="${CSS.escape(valor)}"]`);
  if (b && !b.disabled) b.focus({ preventScroll: true });
}

function desenharDatas() {
  const alvo = $("#listaDatas");
  if (!alvo) return;
  const focoData = guardarFoco(alvo, "data-data");
  const dias = Array.from({ length: 14 }, (_, i) => somaDias(hojeISO(), i));
  alvo.innerHTML = dias.map(iso => `
    <button type="button" class="data-btn" data-data="${iso}" aria-pressed="${iso === reserva.data}">
      <div class="dsem">${diaSemana(iso)}</div>
      <div class="dia">${iso.slice(8, 10)}</div>
      <div class="mes">${MESES[+iso.slice(5, 7) - 1]}</div>
    </button>`).join("");
  devolverFoco(alvo, "data-data", focoData);
  const dt = $("#dtPick");
  if (dt) { dt.value = reserva.data; dt.min = hojeISO(); dt.max = somaDias(hojeISO(), CFG.janelaReservaDias); }
}

/* Chamada em todo ponto que hoje já disparava a antiga desenharHorarios():
   pinta imediatamente com o que sabe (nunca deixa a tela em branco esperando
   rede) e manda buscar o número real de vagas em paralelo. */
function desenharHorarios() {
  pintarHorarios();
  // Um plano horarioCombinado não tem vaga por horário (é combinado pelo WhatsApp): não há por
  // que consultar /api/disponibilidade para ele.
  if (!planoPor(reserva.plano).horarioCombinado) atualizarDisponibilidade();
}

// Sem lugar para o grupo: bloqueado, esgotado ou com menos vagas do que pessoas.
const semLugar = info => !!(info && (info.bloqueado || info.restam < grupoDaReserva().pessoas));

/* O grupo mudou de tamanho: o horário escolhido pode não caber mais. Passa para o primeiro que cabe e avisa. */
function conferirGrupoNoHorario() {
  const info = dispoCache && dispoCache.data === reserva.data && reserva.hora !== null ? dispoCache.grade[String(reserva.hora)] : null;
  if (semLugar(info)) {
    const antes = horaLabel(reserva.hora);
    reserva.hora = null;
    const achou = preSelecionarPrimeiroHorario();
    torrada(`Às ${antes} não há lugar para ${grupoDaReserva().pessoas} ${grupoDaReserva().pessoas === 1 ? "pessoa" : "pessoas"}. ` +
      (achou ? `Mudamos para ${horaLabel(reserva.hora)}.` : "Escolha outra data."));
  }
  pintarHorarios();
}

function pintarHorarios() {
  const alvo = $("#listaHorarios");
  if (!alvo) return;
  const p = planoPor(reserva.plano);

  const dicaSaida20 = $("#dicaSaida20");
  if (p.horarioCombinado) {
    reserva.hora = null;
    alvo.innerHTML = "";
    alvo.hidden = true; // sem grade de horários: não deixa o espaço reservado (min-height) em branco
    if (dicaSaida20) dicaSaida20.hidden = true;
    const aviso = $("#avisoHorario");
    if (aviso) aviso.textContent = "Horário combinado pelo WhatsApp, conforme as condições do tempo.";
    mostrarErro(null, "#errHora", "");
    $("#rotuloData").textContent = "— " + dataBR(reserva.data);
    window.dispatchEvent(new Event("trindade:slots"));
    return;
  }
  if (dicaSaida20) dicaSaida20.hidden = false;
  alvo.hidden = false;

  const horas = horariosDoPlano(p);

  // Uma saída que já passou hoje não pode ser escolhida hoje.
  const agora = agoraEmTrindade();
  const ehHoje = reserva.data === agora.data;
  const horaAtual = agora.hora;

  const grade = (dispoCache && dispoCache.data === reserva.data) ? dispoCache.grade : null;

  const focoHora = guardarFoco(alvo, "data-hora");
  alvo.innerHTML = horas.map(h => {
    const passou = ehHoje && h <= horaAtual;
    const info = grade ? grade[String(h)] : null; // já normalizada em atualizarDisponibilidade(): { restam: inteiro, bloqueado: booleano }
    const semVaga = semLugar(info);
    const off = passou || semVaga;

    let legenda = passou ? "já saiu" : "sai " + saidaLabel(h);
    if (!passou && info) {
      legenda = info.bloqueado ? "indisponível"
        : info.restam <= 0 ? "esgotado"
        : info.restam + " vaga" + (info.restam > 1 ? "s" : "");
    }
    const capacidade = inteiroSeguro(dispoCache && dispoCache.capacidade, CFG.capacidade) || CFG.capacidade;
    const proporcao = info && !off ? Math.min(1, Math.max(0, info.restam / capacidade)) : 0;

    return `<button type="button" class="hslot" data-hora="${Number(h)}" ${off ? "disabled" : ""}
      aria-pressed="${reserva.hora === h}">
      <b>${esc(horaLabel(h))}</b>
      <span class="saida">${esc(legenda)}</span>
      ${info ? `<span class="slot-capacity" aria-hidden="true"><span class="slot-capacity-fill" data-ratio="${proporcao}"></span></span>` : ""}
    </button>`;
  }).join("");
  // Valor dinâmico aplicado pelo CSSOM (não por atributo style=), para a CSP poder bloquear style inline.
  $$(".slot-capacity-fill[data-ratio]", alvo).forEach(el => el.style.setProperty("--capacity-ratio", el.dataset.ratio));
  devolverFoco(alvo, "data-hora", focoHora);

  const aviso = $("#avisoHorario");
  if (aviso) {
    // Última saída da grade geral (a do servidor, quando ele respondeu).
    const ultimaGeral = grade ? Math.max(...Object.keys(grade).map(Number)) : CFG.slotFim;
    const cortado = !p.horarios && horas.length && horas[horas.length - 1] < ultimaGeral;
    aviso.textContent = p.horarios
      ? `${p.nome} tem encontro na Praia do Rancho às ${horas.map(horaLabel).join(" e ")} e saída às ${horas.map(h => saidaLabel(h)).join(" e ")}.`
      : `Concentração de hora em hora, ${faixaDeHorarios(p, "hhmm").replace(/^de /, "das ")}, na Praia do Meio, placa das trilhas; saída 20 min depois.` +
        (cortado ? ` O roteiro dura ${p.dur.replace("≈", "cerca de ")}, por isso não há saída mais tarde.` : "") +
        (dispoFalhou ? " Não conseguimos confirmar as vagas agora; a disponibilidade é conferida ao concluir a reserva." : "");
  }
  $("#rotuloData").textContent = "— " + dataBR(reserva.data);
  window.dispatchEvent(new Event("trindade:slots"));
}

/* Busca as vagas reais da data em foco. Se a API não responder (backend
   ainda não ligado, ou fora do ar por qualquer motivo), dispoCache fica nulo
   e pintarHorarios() volta ao comportamento de sempre — sem inventar número. */
async function atualizarDisponibilidade() {
  const dataAlvo = reserva.data;
  const r = await chamarAPI("/api/disponibilidade?data=" + encodeURIComponent(dataAlvo));
  if (reserva.data !== dataAlvo) return; // a pessoa já trocou de data enquanto isso carregava

  // A resposta da API vira dado simples antes de ir para a tela: só inteiros e booleanos.
  const gradeSegura = {};
  if (r.status === 200 && r.corpo && r.corpo.ok && r.corpo.grade && typeof r.corpo.grade === "object") {
    for (const [h, info] of Object.entries(r.corpo.grade)) {
      if (Number.isFinite(Number(h)) && info && typeof info === "object")
        gradeSegura[String(Number(h))] = { restam: Math.max(0, inteiroSeguro(info.restam)), bloqueado: info.bloqueado === true };
    }
  }
  dispoCache = (r.status === 200 && r.corpo && r.corpo.ok)
    ? { data: dataAlvo, grade: gradeSegura, capacidade: Math.max(1, inteiroSeguro(r.corpo.capacidade, CFG.capacidade)) }
    : null;
  dispoFalhou = !dispoCache;
  if (dispoCache && r.corpo.horariosPorPlano && typeof r.corpo.horariosPorPlano === "object") {
    const porPlano = {};
    for (const [id, lista] of Object.entries(r.corpo.horariosPorPlano))
      if (Array.isArray(lista)) porPlano[id] = lista.map(Number).filter(Number.isFinite);
    horariosDoServidor = porPlano;
    // O servidor pode ter um limite de retorno diferente do padrão: um horário
    // escolhido antes pode não valer mais para este passeio.
    if (reserva.hora !== null && !horariosDoPlano(planoPor(reserva.plano)).includes(reserva.hora)) {
      reserva.hora = null;
      desenharResumo();
    }
    desenharPlanos();
    pintarFaixasDeHorarios();
  }
  if (preSelecionarPrimeiroHorario()) desenharResumo(); // o primeiro horário livre já vem selecionado
  pintarHorarios();

  // O horário que a pessoa já tinha escolhido pode ter lotado agora mesmo
  // (outra reserva chegou enquanto ela preenchia o formulário).
  if (reserva.hora !== null && dispoCache) {
    const info = dispoCache.grade[String(reserva.hora)];
    if (semLugar(info)) {
      reserva.hora = null;
      desenharResumo();
      pintarHorarios();
      torrada(info.restam > 0 && !info.bloqueado ? "Esse horário não tem lugar para todo o grupo. Escolha outro, por favor." : "Esse horário acabou de lotar. Escolha outro, por favor.");
    }
  }
}

function desenharPax() {
  const sel = $("#fPax");
  const cri = $("#fCriancas");
  const max = Math.min(CFG.limitePaxPedido, CFG.capacidade);
  const g = grupoDaReserva();
  reserva.adultos = g.pagantes;
  reserva.criancas = g.criancas;
  reserva.pax = g.pessoas;
  if (sel) {
    sel.innerHTML = Array.from({ length: max }, (_, i) => i + 1)
      .map(n => `<option value="${n}">${n} ${n === 1 ? "pagante" : "pagantes"}</option>`).join("");
    sel.value = String(g.pagantes);
  }
  if (cri) {
    const resto = Math.max(0, max - g.pagantes);
    cri.innerHTML = Array.from({ length: resto + 1 }, (_, i) => i)
      .map(n => `<option value="${n}">${n} ${n === 1 ? "criança" : "crianças"}</option>`).join("");
    cri.value = String(g.criancas);
  }
  const campoBanana = $("#campoBanana"), selBanana = $("#fBanana");
  if (campoBanana && selBanana) {
    const tem = !!planoPor(reserva.plano).bananaBoat;
    campoBanana.hidden = !tem;
    selBanana.innerHTML = Array.from({ length: g.pessoas + 1 }, (_, i) => i)
      .map(n => `<option value="${n}">${n === 0 ? "Não, obrigado" : n + (n === 1 ? " pessoa" : " pessoas") + " · +" + BRL(n * BANANA_BOAT_PRECO)}</option>`).join("");
    selBanana.value = String(g.banana);
  }
  const campoVolta = $("#campoVolta"), selVolta = $("#fVolta");
  if (campoVolta && selVolta) {
    campoVolta.hidden = !planoPor(reserva.plano).voltaBarco;
    selVolta.innerHTML = Array.from({ length: g.pessoas + 1 }, (_, i) => i)
      .map(n => `<option value="${n}">${n === 0 ? "Não, volto pela trilha" : n + (n === 1 ? " pessoa" : " pessoas") + " · +" + BRL(n * VOLTA_BARCO_PRECO)}</option>`).join("");
    selVolta.value = String(g.volta);
  }
  const campoBrinquedo = $("#campoBrinquedo");
  if (campoBrinquedo) campoBrinquedo.hidden = !planoPor(reserva.plano).brinquedo;
  atualizarBarqueiros();
  desenharIdades();
}

/* Barqueiro (29/11/2026): nos passeios de barco, depois de escolher data e hora, o cliente pode escolher o
   barqueiro (ou "Sem preferência"). A lista vem de /api/barqueiros com as vagas de cada um naquela saída. */
let chaveBarqueiros = "";
async function atualizarBarqueiros() {
  const campo = $("#campoBarqueiro"), sel = $("#fBarqueiro");
  if (!campo || !sel) return;
  const p = planoPor(reserva.plano);
  const chave = p.barqueiro && reserva.data && reserva.hora != null ? reserva.data + "|" + reserva.hora + "|" + grupoDaReserva().pessoas : "";
  if (!chave) { campo.hidden = true; reserva.barqueiro = ""; chaveBarqueiros = ""; return; }
  if (chave === chaveBarqueiros) return;
  chaveBarqueiros = chave;
  let lista = [];
  try {
    const r = await fetch("/api/barqueiros?data=" + encodeURIComponent(reserva.data) + "&hora=" + encodeURIComponent(reserva.hora));
    const j = await r.json();
    if (j && j.ok && Array.isArray(j.barqueiros)) lista = j.barqueiros;
  } catch (e) { lista = []; }
  if (chave !== chaveBarqueiros) return; // o cliente trocou de horário enquanto carregava
  const pessoas = grupoDaReserva().pessoas;
  const anterior = reserva.barqueiro;
  sel.textContent = "";
  const semPref = document.createElement("option");
  semPref.value = ""; semPref.textContent = "Sem preferência (a equipe escolhe)";
  sel.appendChild(semPref);
  lista.forEach(b => {
    const o = document.createElement("option");
    o.value = b.codigo;
    const cabe = b.vagas >= pessoas;
    o.textContent = b.nome + (cabe ? " · " + b.vagas + (b.vagas === 1 ? " lugar" : " lugares") : " · sem lugar para o grupo");
    o.disabled = !cabe;
    sel.appendChild(o);
  });
  const ainda = lista.find(b => b.codigo === anterior && b.vagas >= pessoas);
  reserva.barqueiro = ainda ? anterior : "";
  sel.value = reserva.barqueiro;
  campo.hidden = lista.length === 0;
}

function desenharIdades() {
  const box = $("#idadesCriancas");
  if (!box) return;
  const g = grupoDaReserva();
  const mostrar = g.criancas > 0;
  box.hidden = !mostrar;
  if (!mostrar) { box.innerHTML = ""; box.dataset.n = "0"; return; }
  if (box.dataset.n === String(g.criancas) && box.querySelector("input")) return;
  while (reserva.idades.length < g.criancas) reserva.idades.push("");
  reserva.idades.length = g.criancas;
  box.dataset.n = String(g.criancas);
  box.innerHTML = `<p class="passo-dica">Idade de cada criança (até 12 anos, não pagam)</p>` +
    reserva.idades.map((idade, i) =>
      `<label class="field">Criança ${i + 1}<input data-idade="${i}" type="number" min="0" max="12" inputmode="numeric" value="${idade === "" || idade == null ? "" : String(idade)}"></label>`
    ).join("");
}

function desenharResumo() {
  atualizarBarqueiros();
  if (reserva.planoInvalido || !reserva.plano) {
    // Resumo neutro do deep link inválido: sem passeio, sem total, sem botão de pagar.
    const set = (sel, txt) => { const el = $(sel); if (el) el.textContent = txt; };
    set("#rsPasseio", "Nenhum passeio selecionado");
    set("#rsData", `${dataBR(reserva.data)} (${diaSemana(reserva.data)})`);
    set("#rsHora", "—"); set("#rsEncontro", "—"); set("#rsCalculo", "—");
    set("#rsSubtotal", "—"); set("#rsTotal", "—"); set("#rsSinal", "—"); set("#bfTotal", "—");
    const g0 = grupoDaReserva();
    set("#rsPax", `${g0.pessoas} ${g0.pessoas === 1 ? "pessoa" : "pessoas"}`);
    const v0 = $("#rsVoucherLinha"); if (v0) v0.hidden = true;
    const gar = $("#rsGarantia"); if (gar) gar.textContent = "Escolha um passeio acima para ver o total e concluir a reserva.";
    const nota = $("#resumoNota"); if (nota) nota.textContent = "Nenhum passeio foi selecionado por você ainda.";
    for (const sel of ["#btnEnviarReserva", "#btnEnviarBarra"]) { const b = $(sel); if (b) b.textContent = "Escolha um passeio"; }
    return;
  }
  const p = planoPor(reserva.plano);
  const g = grupoDaReserva();
  const total = totalDaReserva(p, g);
  const voucher = p.voucher * g.pagantes;

  $("#rsPasseio").textContent = p.nome;
  $("#rsData").textContent = `${dataBR(reserva.data)} (${diaSemana(reserva.data)})`;
  $("#rsHora").textContent = p.horarioCombinado ? "combinado pelo WhatsApp"
    : reserva.hora === null ? "—" : `${horaLabel(reserva.hora)} · sai ${saidaLabel(reserva.hora)}`;
  $("#rsPax").textContent = g.criancas
    ? `${g.pagantes} ${g.pagantes === 1 ? "pagante" : "pagantes"} + ${g.criancas} ${g.criancas === 1 ? "criança" : "crianças"}`
    : `${g.pessoas} ${g.pessoas === 1 ? "pessoa" : "pessoas"}`;
  const rsEncontro = $("#rsEncontro");
  if (rsEncontro) rsEncontro.textContent = pontoDoPlano(p);
  $("#rsCalculo").textContent = `${BRL(p.preco)} × ${g.pagantes}`;
  $("#rsSubtotal").textContent = BRL(p.preco * g.pagantes);
  const rsBanana = $("#rsBananaLinha");
  if (rsBanana) {
    rsBanana.hidden = !g.banana;
    if (g.banana) {
      $("#rsBananaCalc").textContent = `Banana boat · ${BRL(BANANA_BOAT_PRECO)} × ${g.banana}`;
      $("#rsBanana").textContent = BRL(BANANA_BOAT_PRECO * g.banana);
    }
  }
  const rsVolta = $("#rsVoltaLinha");
  if (rsVolta) {
    rsVolta.hidden = !g.volta;
    if (g.volta) {
      $("#rsVoltaCalc").textContent = `Volta de barco · ${BRL(VOLTA_BARCO_PRECO)} × ${g.volta}`;
      $("#rsVolta").textContent = BRL(VOLTA_BARCO_PRECO * g.volta);
    }
  }
  $("#rsTotal").textContent = BRL(total);
  // O voucher já está dentro do valor do passeio: aparece como "incluso", nunca como um valor a somar.
  $("#rsVoucherLinha").hidden = !voucher;
  if (voucher) $("#rsVoucher").textContent = `incluso · ${BRL(voucher)}`;

  // Sinal e garantia, bem perto do botão de envio (ver resumo-garantia no HTML).
  const rsSinal = $("#rsSinal"), rsGarantia = $("#rsGarantia"), bfTotal = $("#bfTotal"), resumoNota = $("#resumoNota");
  if (p.horarioCombinado) {
    if (p.sinalFixo != null) {
      if (rsSinal) rsSinal.textContent = BRL(p.sinalFixo) + " " + (p.unidade || "por pessoa");
      if (rsGarantia) rsGarantia.textContent = `Sinal de ${BRL(p.sinalFixo)} ${p.unidade || "por pessoa"} para agendar.`;
    } else {
      if (rsSinal) rsSinal.textContent = "combinado pelo WhatsApp";
      if (rsGarantia) rsGarantia.textContent = "Sinal e condições de pagamento combinados pela equipe no WhatsApp.";
    }
    if (resumoNota) resumoNota.textContent = "A reserva é confirmada pela equipe no WhatsApp.";
  } else {
    // 24/11/2026: pagamento de 100% do valor (não há mais sinal de 30%).
    if (rsSinal) rsSinal.textContent = BRL(total) + " (100%)";
    const formaPg = pagamentoOnlineNoHtml() ? "pelo site (Pix ou cartão de crédito)" : "via Pix";
    if (rsGarantia) rsGarantia.textContent = (pagamentoOnlineNoHtml()
      ? `Cancelamento gratuito até 12h antes da saída · pagamento de 100% ${formaPg}: ${BRL(total)}.`
      : `Cancelamento gratuito até 12h antes da saída · pagamento de 100% via Pix: ${BRL(total)}.`) + " O valor é devolvido nesse prazo; depois, não." +
      (p.voucher ? " Depois que o voucher é usado, o passeio não pode ser cancelado: só remarcado." : "");
    if (resumoNota) resumoNota.textContent = pagamentoOnlineNoHtml()
      ? "Até 15 pessoas por reserva. Crianças até 12 anos não pagam. A reserva é confirmada assim que o pagamento entra; o código da reserva aparece aqui no site."
      : "Até 15 pessoas por reserva. Crianças até 12 anos não pagam. A reserva é confirmada assim que o pagamento é aprovado no site.";
  }
  rotularBotaoEnvio(p);
  // Barra fixa do celular (ver #barraFixaReserva no HTML): mesmo total do resumo.
  if (bfTotal) bfTotal.textContent = BRL(total);
  const listaSelos = $("#selosReserva");
  if (listaSelos) listaSelos.innerHTML = htmlSelos(reserva.plano);
  const notaAceite = $("#notaAceite");
  if (notaAceite) notaAceite.textContent = "Cancelamento gratuito até 12h antes da saída, com o valor devolvido. Depois desse prazo, o valor não é devolvido." +
    (p.voucher ? " Depois que o voucher é usado, o passeio não pode ser cancelado: só remarcado." : "");
}

/* O primeiro horário livre da data escolhida já vem selecionado, em qualquer passeio com agenda —
   a pessoa só precisa trocar se quiser outro. Só vale depois de saber as vagas da data (ou de a API
   não responder); horário que já saiu, bloqueado ou esgotado é pulado. Um plano horarioCombinado
   (sem agenda) nunca pré-seleciona: não tem grade. */
function preSelecionarPrimeiroHorario() {
  if (reserva.hora !== null) return false;
  const p = planoPor(reserva.plano);
  if (p.horarioCombinado) return false;
  const horas = horariosDoPlano(p);
  if (!horas.length) return false;
  const agora = agoraEmTrindade();
  const grade = (dispoCache && dispoCache.data === reserva.data) ? dispoCache.grade : null;
  const livre = horas.find(h => {
    if (reserva.data === agora.data && h <= agora.hora) return false;
    const info = grade ? grade[String(h)] : null;
    return !semLugar(info);
  });
  if (livre === undefined) return false;
  reserva.hora = livre;
  mostrarErro(null, "#errHora", "");
  return true;
}

function desenharReserva() {
  // Trocar de plano pode invalidar o horário escolhido (o Boat só tem encontro às 8h30 e 11h; um
  // plano horarioCombinado não tem grade nenhuma).
  const p = planoPor(reserva.plano);
  if (reserva.hora !== null && (p.horarioCombinado || !horariosDoPlano(p).includes(reserva.hora))) reserva.hora = null;

  desenharPlanos(); desenharDatas(); desenharHorarios(); desenharPax(); desenharResumo();
}

/* ------------------------------ validação ------------------------------ */

function mostrarErro(idCampo, idErro, msg) {
  const campo = $(idCampo), erro = $(idErro);
  if (erro) { erro.textContent = msg || ""; erro.hidden = !msg; }
  if (campo) {
    if (msg) campo.setAttribute("aria-invalid", "true");
    else campo.removeAttribute("aria-invalid");
  }
}

function validar() {
  let primeiro = null;
  const falha = (sel, idCampo, idErro, msg) => {
    mostrarErro(idCampo, idErro, msg);
    if (msg && !primeiro) primeiro = $(sel);
  };

  if (reserva.planoInvalido) { const av = $("#avisoPlanoInvalido"); if (av && !primeiro) primeiro = av; }
  if (planoPor(reserva.plano).brinquedo) falha("#fBrinquedo", "#fBrinquedo", "#errBrinquedo", reserva.brinquedo ? "" : "Escolha a atividade: banana boat, sofá aquático ou stand-up paddle.");
  const nome = $("#fNome").value.trim();
  falha("#fNome", "#fNome", "#errNome", nome.length < 3 ? "Informe o nome completo." : "");

  const tel = $("#fTel").value.replace(/\D/g, "");
  falha("#fTel", "#fTel", "#errTel", tel.length < 10 ? "Informe um telefone com DDD." : "");


  const email = $("#fEmail").value.trim();
  falha("#fEmail", "#fEmail", "#errEmail",
    email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? "E-mail inválido." : "");

  const insta = ($("#fInstagram") ? $("#fInstagram").value.trim() : "").replace(/^@+/, "");
  falha("#fInstagram", "#fInstagram", "#errInstagram", insta && !/^[A-Za-z0-9._]{1,30}$/.test(insta) ? "Use só letras, números, ponto e sublinhado." : "");

  const p = planoPor(reserva.plano);

  const agora = agoraEmTrindade();
  const semData = reserva.data < agora.data;
  const erroData = $("#errData");
  erroData.textContent = semData ? "A data já passou." : "";
  erroData.hidden = !semData;
  if (semData && !primeiro) primeiro = erroData;

  // O horário pode ter sido escolhido há um tempo e já ter passado, ou não
  // valer para o passeio (duração além do horário-limite de retorno). Um
  // plano horarioCombinado não tem horário nenhum para validar.
  const erroHora = $("#errHora");
  if (p.horarioCombinado) {
    erroHora.textContent = ""; erroHora.hidden = true;
  } else {
    const semHora = reserva.hora === null;
    const horaInvalida = !semHora && !horariosDoPlano(p).includes(reserva.hora);
    const horaPassou = !semHora && reserva.data === agora.data && reserva.hora <= agora.hora;
    erroHora.textContent = semHora ? "Escolha o horário da saída."
      : horaInvalida ? "Esse horário não está disponível para este passeio. Escolha outro."
      : horaPassou ? "Esse horário já passou. Escolha outro."
      : "";
    erroHora.hidden = !erroHora.textContent;
    if (erroHora.textContent && !primeiro) primeiro = $("#listaHorarios");
    if (horaPassou || horaInvalida) { reserva.hora = null; pintarHorarios(); desenharResumo(); }
  }

  const g = grupoDaReserva();
  const idadesOk = g.criancas === 0 || (reserva.idades.length === g.criancas && reserva.idades.every(n => Number.isInteger(n) && n >= 0 && n <= 12));
  const msgCrianca = g.pessoas > Math.min(CFG.limitePaxPedido, CFG.capacidade)
    ? "No máximo 15 pessoas por reserva, crianças incluídas."
    : !idadesOk ? "Informe a idade de cada criança (até 12 anos). Quem tem 13 ou mais conta como pagante." : "";
  falha("#fCriancas", "#fCriancas", "#errCriancas", msgCrianca);

  const semAceite = !($("#fAceiteTermos") && $("#fAceiteTermos").checked);
  const erroAceite = $("#errAceite");
  erroAceite.textContent = semAceite ? "Para enviar, é preciso aceitar os Termos do Passeio." : "";
  erroAceite.hidden = !semAceite;
  if (semAceite && !primeiro) primeiro = $("#fAceiteTermos");

  return primeiro;
}

/* ------------------------------ envio ------------------------------ */

function codigoReserva() {
  // Código do pedido quando o servidor não respondeu (o código oficial vem dele, formato TA-XXXX-XXXX). Dia, hora e
  // minuto + 4 caracteres aleatórios: dois pedidos no mesmo minuto não repetem o código. Sempre casa com
  // CODIGO_PEDIDO (/^TA-[A-Z0-9-]{4,32}$/), que o resto do site usa para validar o que mostra.
  const d = new Date();
  const base = doisDig(d.getDate()) + doisDig(d.getHours()) + doisDig(d.getMinutes());
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(4);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return "TA-" + base + "-" + Array.from(bytes, b => letras[b % letras.length]).join("");
}

function mensagemWhatsApp(dados) {
  const p = planoPor(reserva.plano);
  const g = grupoDaReserva();
  const total = totalDaReserva(p, g);
  const voucher = p.voucher * g.pagantes;
  const linhas = [
    "*Pedido de reserva — Trindade Adventure*",
    "",
    `Código: ${dados.codigo}`,
    `Passeio: ${p.nome}`,
    `Data: ${dataBR(reserva.data)} (${diaSemana(reserva.data)})`
  ];
  linhas.push(
    p.horarioCombinado ? "Horário: combinado pelo WhatsApp" : `Horário: ${horaLabel(reserva.hora)} — saída ${saidaLabel(reserva.hora)}`,
    g.criancas
      ? `Pessoas: ${g.pessoas} (${g.pagantes} ${g.pagantes === 1 ? "pagante" : "pagantes"}, ${g.criancas} ${g.criancas === 1 ? "criança" : "crianças"} até 12 anos não pagam: ${g.idades.join(", ")} anos)`
      : `Pessoas: ${g.pessoas}`
  );
  if (p.brinquedo && reserva.brinquedo) linhas.push(`Atividade na água: ${reserva.brinquedo}`);
  if (p.barqueiro && reserva.barqueiro) { const o = $("#fBarqueiro") && $("#fBarqueiro").selectedOptions[0]; if (o) linhas.push(`Barqueiro: ${o.textContent.split(" · ")[0]}`); }
  if (g.banana) linhas.push(`Adicional banana boat: ${g.banana} ${g.banana === 1 ? "pessoa" : "pessoas"} × ${BRL(BANANA_BOAT_PRECO)} = ${BRL(g.banana * BANANA_BOAT_PRECO)}`);
  if (g.volta) linhas.push(`Adesão volta de barco: ${g.volta} ${g.volta === 1 ? "pessoa" : "pessoas"} × ${BRL(VOLTA_BARCO_PRECO)} = ${BRL(g.volta * VOLTA_BARCO_PRECO)}`);
  linhas.push(`Total: ${BRL(total)}` + (voucher ? ` (inclui ${BRL(voucher)} de voucher nos parceiros)` : ""));
  if (p.horarioCombinado) {
    linhas.push(p.sinalFixo != null
      ? `Sinal para agendar: ${BRL(p.sinalFixo)} ${p.unidade || "por pessoa"}`
      : "Pagamento combinado pela equipe no WhatsApp.");
  } else {
    linhas.push(`Pagamento para confirmar (100%): ${BRL(total)} via Pix`);
  }
  linhas.push(
    "",
    `Nome: ${dados.nome}`,
    `WhatsApp: ${dados.tel}`
  );
  if (dados.email) linhas.push(`E-mail: ${dados.email}`);
  const linhaIndicacao = Indicacao.linhaWhatsApp();
  if (linhaIndicacao) linhas.push(linhaIndicacao);
  if (dados.obs) linhas.push(`Observações: ${dados.obs}`);
  linhas.push("", "Aguardo a confirmação da vaga. Obrigado!");
  return linhas.join("\n");
}

/* Arquivo .ics para o visitante salvar o passeio no calendário do celular.
   Um lembrete no dia certo reduz o não comparecimento, que é o custo real
   de uma reserva feita por conversa. */
function baixarICS(dados) {
  const p = planoPor(reserva.plano);
  const horas = Math.floor(reserva.hora);
  const min = Math.round((reserva.hora % 1) * 60);
  const inicio = `${reserva.data.replace(/-/g, "")}T${doisDig(horas)}${doisDig(min)}00`;
  // Fim = concentração + saída + duração do passeio (antes era sempre 4 h).
  const fimMin = Math.min(23 * 60 + 59, Math.round(reserva.hora * 60) + CFG.saidaApos + p.duracaoMin);
  const fim = `${reserva.data.replace(/-/g, "")}T${doisDig(Math.floor(fimMin / 60))}${doisDig(fimMin % 60)}00`;
  const esc = s => String(s).replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");

  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Trindade Adventure//PT-BR",
    "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${dados.codigo}@trindadeadventure`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").split(".")[0]}Z`,
    `DTSTART;TZID=America/Sao_Paulo:${inicio}`,
    `DTEND;TZID=America/Sao_Paulo:${fim}`,
    `SUMMARY:${esc(p.nome)} — Trindade Adventure`,
    `LOCATION:${esc(pontoDoPlano(p))}`,
    `DESCRIPTION:${esc(`Reserva ${dados.codigo} · ${reserva.pax} pessoa(s). Concentração ${horaLabel(reserva.hora)}, saída ${saidaLabel(reserva.hora)}. Leve calçado fechado, protetor solar e água.`)}`,
    "BEGIN:VALARM", "TRIGGER:-PT12H", "ACTION:DISPLAY",
    "DESCRIPTION:Passeio amanhã — Trindade Adventure", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"
  ].join("\r\n");

  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `trindade-adventure-${dados.codigo}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

let ultimoEnvio = null;

/* Desafio anti-robô (Cloudflare Turnstile) da reserva. O script só é baixado quando a
   pessoa entra na rota /reservar. A cada envio pede-se um token novo (ele vale 5 minutos
   e só uma vez), então formulário aberto por muito tempo continua funcionando. Se o
   script não carregar (bloqueador, rede) ou o desafio falhar, token() devolve null e o
   envio segue pelo WhatsApp, sem gravar — nunca fica um botão sem resposta. */
const Turnstile = {
  _script: null, id: null, _resolver: null,
  sitekey() { return (document.querySelector('meta[name="turnstile-sitekey"]') || {}).content || ""; },
  carregar() {
    if (!this._script) {
      this._script = new Promise(resolve => {
        const s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        s.async = true; s.defer = true;
        s.onload = () => resolve(window.turnstile || null);
        s.onerror = () => resolve(null);
        document.head.appendChild(s);
      });
    }
    return this._script;
  },
  async token() {
    const api = await this.carregar();
    const caixa = document.getElementById("turnstileBox");
    if (!api || !caixa || !this.sitekey()) return null;
    return new Promise(resolve => {
      const fim = t => { if (this._resolver === fim) { this._resolver = null; clearTimeout(limite); resolve(t || null); } };
      const limite = setTimeout(() => fim(null), 20000);
      this._resolver = fim;
      try {
        if (this.id === null) {
          this.id = api.render(caixa, {
            sitekey: this.sitekey(), action: "reserva", execution: "execute", appearance: "interaction-only", language: "pt-br",
            callback: t => this._resolver && this._resolver(t),
            "error-callback": () => { this._resolver && this._resolver(null); return true; },
            "timeout-callback": () => { this._resolver && this._resolver(null); }
          });
        } else api.reset(this.id);
        api.execute(this.id);
      } catch (e) { fim(null); }
    });
  }
};

/* Chave de idempotência do envio: o mesmo pedido leva sempre a mesma chave, então um reenvio
   (clique duplo, rede que caiu depois de o servidor gravar) devolve a MESMA reserva em vez de
   criar outra. Se o pedido mudou (outro horário, outro nº de pessoas…), a chave é nova.
   Depois de um envio que deu certo, a chave é descartada. */
let chaveEnvio = null;
function chaveDoEnvio(assinatura) {
  if (!chaveEnvio || chaveEnvio.assinatura !== assinatura) chaveEnvio = { assinatura, chave: crypto.randomUUID() };
  return chaveEnvio.chave;
}

function mostrarPagamento(pg) {
  // 23/12/2026 (ag21): a ref vai para o endereço ANTES de sair para o checkout —
  // voltar do InfinitePay (ou a aba recarregar) cai na tela de acompanhamento/retomada,
  // igual ao Pix na página. Antes voltava para o formulário limpo, travado 30 min.
  if (RetornoPagamento.REF.test(String(pg.ref))) {
    try { history.replaceState(history.state, "", "/reservar?pagamento=" + pg.ref); } catch (e) { /* segue sem */ }
  }
  const p = planoPor(reserva.plano);
  const g = grupoDaReserva();
  const alvo = $("#reservaFeita");
  const link = linkAsaasSeguro(pg.link) || "#";
  alvo.innerHTML = `
    <div class="caixa confirma">
      <div>
        <h2>Pague para garantir a vaga</h2>
        <p>Abrimos a página segura de pagamento da InfinitePay, com Pix ou cartão de crédito. A vaga fica segurada por 30 minutos; a reserva só fica confirmada depois que o pagamento entra. Até 12h antes da saída, o valor é devolvido.</p>
      </div>
      <div class="linhas">
        <div class="linha"><span>Passeio</span><b>${esc(p.nome)}</b></div>
        <div class="linha"><span>Agora (${esc(String(pg.modalidade === "integral" ? "100%" : "sinal 30%"))})</span><b class="num">${esc(BRL(pg.valor))}</b></div>
        <div class="linha"><span>Total de quem paga</span><b class="num">${esc(BRL(pg.total))}</b></div>
        ${Number(pg.saldo) > 0 ? `<div class="linha"><span>No dia do passeio</span><b class="num">${esc(BRL(pg.saldo))}</b></div>` : ""}
        ${g.criancas ? `<div class="linha"><span>Crianças até 12 anos</span><b class="num">${inteiroSeguro(g.criancas)} não pagam</b></div>` : ""}
      </div>
      <a class="btn btn-primario btn-largo" href="${esc(link)}">Abrir o pagamento</a>
      <button class="btn btn-secundario btn-largo" type="button" id="btnNova">Fazer outro pedido</button>
    </div>`;
  alvo.hidden = false;
  $("#formReserva").hidden = true;
  rolarAte(alvo);
  focarTitulo(alvo);
  // Fica de olho no pagamento: quando o Asaas confirmar, esta mesma tela vira "Reserva paga".
  if (RetornoPagamento.REF.test(String(pg.ref))) {
    RetornoPagamento.acompanhar(pg.ref, st => {
      if (st && st.ok && st.status === "aguardando") return false;
      if (!st || (st.ok && st.status === "pago" && st.situacao === "processando")) return false;
      return RetornoPagamento.desenhar(alvo, pg.ref, st);
    });
  }
  $("#btnNova").onclick = () => {
    RetornoPagamento.parar();
    alvo.hidden = true;
    $("#formReserva").hidden = false;
    reserva.hora = null;
    const termos = $("#fAceiteTermos");
    if (termos) termos.checked = false;
    const wa = $("#fAceiteWhatsapp");
    if (wa) wa.checked = false;
    atualizarBotaoEnvio();
    desenharReserva();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
}

/* Pagamento pelo site — acompanhamento e volta do Asaas (24/11/2026).
   Depois de abrir o pagamento, a página fica perguntando ao servidor (/api/pagamento?ref=…) se já
   pagou. Quem confirma é só o webhook do Asaas no servidor; aqui só se mostra o que ele diz.
   Pago e confirmado: tela "Reserva paga" com o código e o botão do WhatsApp com a mensagem
   "Reserva PAGA" pronta. O Asaas também devolve o cliente para /reservar?pagamento=<ref>. */
const RetornoPagamento = {
  REF: /^[a-f0-9]{32}$/,
  timer: null,
  chave: ref => "trindade.pg." + ref,
  guardar(ref, dados) {
    if (!this.REF.test(String(ref))) return;
    try {
      localStorage.setItem(this.chave(ref), JSON.stringify({
        nome: String(dados.nome || "").slice(0, 80), tel: String(dados.tel || "").slice(0, 30),
        banana: Number(dados.banana) || 0, volta: Number(dados.volta) || 0, criancas: Number(dados.criancas) || 0, t: Date.now()
      }));
    } catch (e) { /* sem armazenamento: a mensagem sai sem nome */ }
  },
  lerDados(ref) {
    try {
      const v = JSON.parse(localStorage.getItem(this.chave(ref)) || "null");
      return v && typeof v === "object" ? v : {};
    } catch (e) { return {}; }
  },
  async consultar(ref, comQr) {
    try {
      const volta = new URLSearchParams(location.search);
      const extraVolta = volta.get("slug") && volta.get("transaction_nsu")
        ? "&slug=" + encodeURIComponent(volta.get("slug")) + "&transaction_nsu=" + encodeURIComponent(volta.get("transaction_nsu")) : "";
      const r = await fetch("/api/pagamento?ref=" + encodeURIComponent(ref) + (comQr ? "&qr=1" : "") + extraVolta, { headers: { accept: "application/json" }, cache: "no-store" });
      const corpo = await r.json().catch(() => null);
      if (r.status === 404 && corpo) return { naoEncontrado: true };
      return r.ok ? corpo : null;
    } catch (e) { return null; }
  },
  parar() { clearTimeout(this.timer); this.timer = null; },
  // Pergunta a cada 3 s (8 s com a aba escondida) por até 40 min. aoMudar devolve true para parar.
  acompanhar(ref, aoMudar) {
    this.parar();
    const inicio = Date.now();
    const passo = async () => {
      const d = await this.consultar(ref);
      if (aoMudar(d)) return;
      if (Date.now() - inicio > 40 * 60 * 1000) return;
      this.timer = setTimeout(passo, document.hidden ? 8000 : 3000);
    };
    passo();
  },
  mensagem(st, extra) {
    const linhas = [
      "*Reserva PAGA ✅ — Trindade Adventure*",
      "",
      `Código: ${st.codigo}`,
      `Passeio: ${st.passeio}`
    ];
    if (st.data && /^\d{4}-\d{2}-\d{2}$/.test(st.data)) linhas.push(`Data: ${dataBR(st.data)} (${diaSemana(st.data)})`);
    if (st.hora && st.hora !== "00:00") linhas.push(`Horário: ${st.hora}`);
    if (st.pax) linhas.push(`Pessoas: ${st.pax}`);
    if (extra.banana) linhas.push(`Banana boat: ${extra.banana} ${extra.banana === 1 ? "pessoa" : "pessoas"}`);
    if (extra.volta) linhas.push(`Volta de barco: ${extra.volta} ${extra.volta === 1 ? "pessoa" : "pessoas"}`);
    linhas.push(`Valor pago pelo site: ${BRL(st.valor)}`);
    const linhaInd = Indicacao.linhaWhatsApp();
    if (linhaInd) linhas.push(linhaInd);
    if (Number(st.saldo) > 0) linhas.push(`Saldo no dia: ${BRL(st.saldo)}`);
    if (extra.nome) linhas.push("", `Nome: ${extra.nome}`);
    if (extra.tel) linhas.push(`WhatsApp: ${extra.tel}`);
    linhas.push("", "Pagamento feito e reserva confirmada pelo site. Até o passeio!");
    return linhas.join("\n");
  },
  // Desenha o estado no #reservaFeita. Devolve true quando não há mais o que esperar.
  desenhar(alvo, ref, st) {
    const novoPedido = `<button class="btn btn-secundario btn-largo" type="button" data-novo-pedido>Fazer outro pedido</button>`;
    const falarWA = `<a class="btn btn-secundario btn-largo" href="${esc(linkWA("Olá! Fiz um pagamento pelo site e preciso de ajuda com a reserva."))}" target="_blank" rel="noopener">Falar com a equipe no WhatsApp</a>`;
    let html, fim = false;
    if (st && st.ok && st.status === "pago" && st.situacao === "confirmada" && CODIGO_PEDIDO.test(String(st.codigo))) {
      Pixel.compra(st.codigo, st.valor || st.total);
      const extra = this.lerDados(ref);
      const wa = linkWA(this.mensagem(st, extra));
      html = `
        <div class="selo">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"
            stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>
        </div>
        <div>
          <h2>Reserva paga e confirmada</h2>
          <p>Recebemos o seu pagamento e a sua vaga está garantida. Guarde o código da reserva.</p>
        </div>
        <div class="codigo"><p>Código da reserva</p><p class="num">${esc(st.codigo)}</p></div>
        ${/Adventure|Boat/.test(String(st.passeio || "")) ? '<p class="nota">Guarde este código: no dia do passeio, no parceiro, leia o QR Code e digite este código para usar o voucher. <a class="link-texto" href="/onde-usar-meu-voucher">Onde usar meu voucher</a></p>' : ""}
        <div class="linhas">
          <div class="linha"><span>Passeio</span><b>${esc(st.passeio)}</b></div>
          ${st.data ? `<div class="linha"><span>Data</span><b class="num">${esc(dataBR(st.data))}${st.hora && st.hora !== "00:00" ? " · " + esc(st.hora) : ""}</b></div>` : ""}
          ${st.pax ? `<div class="linha"><span>Pessoas</span><b class="num">${inteiroSeguro(st.pax)}</b></div>` : ""}
          <div class="linha linha-ouro"><span>Total pago</span><b class="num">${esc(BRL(st.valor))}</b></div>
          ${st.encontro ? `<div class="linha"><span>Ponto de encontro</span><b>${esc(st.encontro)}</b></div>` : ""}
          ${Number(st.voucherTotal != null ? st.voucherTotal : st.voucher) > 0 ? `<div class="linha"><span>Voucher de parceiros</span><b class="num">incluso · ${esc(BRL(Number(st.voucherTotal != null ? st.voucherTotal : Number(st.voucher) * (inteiroSeguro(st.pagantes) || inteiroSeguro(st.pax) || 1))))} (${esc(BRL(Number(st.voucher) || 60))} por pessoa pagante)</b></div>` : ""}
        </div>
        ${novoPedido}`;
      fim = true;
      try { localStorage.removeItem(this.chave(ref)); } catch (e) {}
      window.dispatchEvent(new Event("trindade:confirmation"));
    } else if (st && st.ok && st.status === "pago" && st.situacao && st.situacao !== "processando") {
      const textos = {
        sem_vaga: "O pagamento entrou, mas a vaga acabou antes. A equipe vai devolver o valor ou remarcar com você.",
        estorno_solicitado: "Esta reserva foi cancelada e a devolução já foi pedida.",
        estorno_manual: "Esta reserva foi cancelada. A equipe vai fazer a devolução.",
        estorno_concluido: "Esta reserva foi cancelada e a devolução foi feita.",
        cancelada_sem_estorno: "Esta reserva foi cancelada.",
        cancelada_sem_saldo: "Esta reserva foi cancelada."
      };
      html = `<div><h2>Pagamento recebido</h2><p>${esc(textos[st.situacao] || "Fale com a equipe para confirmar a reserva.")}</p></div>${falarWA}${novoPedido}`;
      fim = true;
    } else if (st && (st.naoEncontrado || st.status === "expirado" || st.status === "cancelada" || st.status === "expirada")) {
      html = `<div><h2>Pagamento não concluído</h2><p>O prazo para pagar terminou e a vaga foi liberada. Faça o pedido de novo para escolher outro horário.</p></div>${novoPedido}${falarWA}`;
      fim = true;
    } else {
      const pagoProcessando = st && st.status === "pago";
      html = `
        <div>
          <h2>${pagoProcessando ? "Confirmando sua reserva…" : "Aguardando o pagamento"}</h2>
          <p>${pagoProcessando
            ? "O pagamento entrou. Estamos confirmando a vaga, leva só alguns segundos."
            : "Assim que o pagamento for confirmado, esta tela muda sozinha para <b>reserva paga</b>. Não feche esta página."}</p>
        </div>
        ${st && st.valor ? `<div class="linhas"><div class="linha"><span>Passeio</span><b>${esc(st.passeio)}</b></div><div class="linha"><span>Valor</span><b class="num">${esc(BRL(st.valor))}</b></div></div>` : ""}
        <button class="btn btn-primario btn-largo" type="button" data-novo-link>Gerar novo link de pagamento</button>
        ${falarWA}`;
    }
    const tituloAntes = alvo.querySelector("h2") ? alvo.querySelector("h2").textContent : "";
    alvo.innerHTML = `<div class="caixa confirma">${html}</div>`;
    // Só muda o foco quando a tela mudou de fato (a consulta repete a cada 3 s).
    if (alvo.querySelector("h2") && alvo.querySelector("h2").textContent !== tituloAntes) focarTitulo(alvo);
    const btnLink = alvo.querySelector("[data-novo-link]");
    if (btnLink) btnLink.onclick = () => tentarPagarDeNovo(ref, btnLink);
    const btn = alvo.querySelector("[data-novo-pedido]");
    if (btn) btn.onclick = () => {
      this.parar();
      alvo.hidden = true;
      $("#formReserva").hidden = false;
      if (location.search) history.replaceState(history.state, "", location.pathname + location.hash);
      reserva.hora = null;
      atualizarBotaoEnvio();
      desenharReserva();
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    return fim;
  },
  // Apaga dados de pagamentos antigos (nome e WhatsApp guardados para a mensagem): no máximo 2 dias.
  limparAntigos() {
    try {
      const limite = Date.now() - 2 * 24 * 3600e3;
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith("trindade.pg.")) continue;
        let v = null;
        try { v = JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { v = null; }
        if (!v || !(Number(v.t) > limite)) localStorage.removeItem(k);
      }
    } catch (e) { /* sem armazenamento */ }
  },
  // 23/12/2026 (ag21): pagamento recente guardado neste navegador (volta do checkout
  // sem ?pagamento=, aba descartada, 409 duplicado) vira oferta de retomada.
  recente() {
    try {
      let melhor = null;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith("trindade.pg.")) continue;
        const ref = k.slice("trindade.pg.".length);
        if (!this.REF.test(ref)) continue;
        const v = JSON.parse(localStorage.getItem(k) || "null");
        const t = Number(v && v.t) || 0;
        if (Date.now() - t > 40 * 60 * 1000) continue; // vaga segurada ~35 min
        if (!melhor || t > melhor.t) melhor = { ref, t };
      }
      return melhor;
    } catch (e) { return null; }
  },
  async oferecerRetomada() {
    const rec = this.recente();
    if (!rec) return false;
    if (new URLSearchParams(location.search).get("pagamento") === rec.ref) return false;
    const st = await this.consultar(rec.ref);
    if (!st || !st.ok || st.status === "expirado") {
      if (st && st.status === "expirado") { try { localStorage.removeItem(this.chave(rec.ref)); } catch (e) {} }
      return false;
    }
    const alvo = $("#reservaFeita"), form = $("#formReserva");
    if (!alvo) return false;
    const pago = st.status === "pago";
    alvo.innerHTML = `<div class="caixa confirma">
      <div><h2>${pago ? "Você já pagou uma reserva" : "Retomar pagamento"}</h2>
      <p>${pago ? "Encontramos um pagamento confirmado neste aparelho. Veja o código da reserva."
        : "Você começou uma reserva e a vaga ainda está segurada por alguns minutos. Continue o pagamento de onde parou — não precisa fazer outro pedido."}</p></div>
      ${st.passeio ? `<div class="linhas"><div class="linha"><span>Passeio</span><b>${esc(st.passeio)}</b></div>
      ${st.data ? `<div class="linha"><span>Data</span><b class="num">${esc(dataBR(st.data))}${st.hora ? " · " + esc(st.hora) : ""}</b></div>` : ""}
      ${st.valor ? `<div class="linha linha-ouro"><span>Valor</span><b class="num">${esc(BRL(st.valor))}</b></div>` : ""}</div>` : ""}
      <a class="btn btn-primario btn-largo" href="/reservar?pagamento=${rec.ref}">${pago ? "Ver minha reserva paga" : "Retomar pagamento"}</a>
      <button class="btn btn-secundario btn-largo" type="button" data-descartar-retomada>Descartar e fazer outro pedido</button>
    </div>`;
    alvo.hidden = false;
    if (form) form.hidden = true;
    rolarAte(alvo); focarTitulo(alvo);
    const btn = alvo.querySelector("[data-descartar-retomada]");
    if (btn) btn.onclick = () => {
      try { localStorage.removeItem(this.chave(rec.ref)); } catch (e) {}
      alvo.hidden = true; if (form) form.hidden = false;
      desenharReserva(); window.scrollTo({ top: 0, behavior: "smooth" });
    };
    return true;
  },
  // Página aberta de volta pelo Asaas: /reservar?pagamento=<ref>
  aoVoltar() {
    this.limparAntigos();
    const ref = new URLSearchParams(location.search).get("pagamento");
    if (!ref || !this.REF.test(ref)) {
      // Sem ref na URL: se há pagamento recente guardado, oferece retomar (só no /reservar).
      if (location.pathname === "/reservar") this.oferecerRetomada();
      return;
    }
    const alvo = $("#reservaFeita"), form = $("#formReserva");
    if (!alvo || !form) return;
    form.hidden = true;
    alvo.hidden = false;
    this.desenhar(alvo, ref, null);
    rolarAte(alvo);
    this.consultar(ref, true).then(st => {
      if (st && st.ok && st.status === "aguardando" && st.pix && typeof st.pix.copiaCola === "string") {
        mostrarPix({ ref, valor: st.valor, expiraEm: st.expiraEm, pix: st.pix }, st);
        return;
      }
      this.acompanhar(ref, s2 => this.desenhar(alvo, ref, s2));
    });
  }
};

/* Tela do Pix: QR Code (imagem que vem do Asaas) e o copia e cola. A página fica perguntando ao servidor;
   quando o webhook do Asaas confirmar, ela vira "Reserva paga e confirmada" com o botão do WhatsApp. */
function mostrarPix(pg, info) {
  const p = planoPor(reserva.plano);
  // Vindo da página recarregada, os dados do passeio são os do servidor (o formulário já não existe).
  const nomePasseio = info ? info.passeio : p.nome;
  const quando = info
    ? (info.data && /^\d{4}-\d{2}-\d{2}$/.test(info.data) ? dataBR(info.data) : "") + (info.hora ? " · " + info.hora : "")
    : dataBR(reserva.data) + " · " + horaLabel(reserva.hora);
  const alvo = $("#reservaFeita");
  // A referência do pagamento vai para o endereço: se o celular recarregar a aba (ida ao app do banco),
  // a página volta para esta mesma tela em vez do formulário vazio.
  if (RetornoPagamento.REF.test(String(pg.ref))) {
    try { history.replaceState(history.state, "", "/reservar?pagamento=" + pg.ref); } catch (e) { /* segue sem */ }
  }
  const qrOk = typeof pg.pix.qr === "string" && pg.pix.qr.length < 300000 && /^[A-Za-z0-9+/=]+$/.test(pg.pix.qr);
  const ate = pg.expiraEm && !isNaN(Date.parse(pg.expiraEm))
    ? new Date(pg.expiraEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "";
  alvo.innerHTML = `
    <div class="caixa confirma">
      <div>
        <h2>Pague com Pix</h2>
        <p>No aplicativo do seu banco, escolha Pix e leia o QR Code ou use o código copia e cola. Assim que o pagamento entrar, esta tela confirma a reserva sozinha.</p>
      </div>
      ${qrOk ? `<img class="pix-qr" src="data:image/png;base64,${pg.pix.qr}" width="220" height="220" alt="QR Code do Pix de ${esc(BRL(pg.valor))} para a Trindade Adventure. Quem não puder ler o QR Code usa o código copia e cola logo abaixo.">` : ""}
      <div class="pix-copia">
        <input id="pixCodigo" readonly value="${esc(pg.pix.copiaCola)}" aria-label="Código Pix copia e cola">
        <button class="btn btn-primario" type="button" id="btnCopiarPix" aria-label="Copiar o código Pix copia e cola">Copiar</button>
      </div>
      <div class="linhas">
        <div class="linha"><span>Passeio</span><b>${esc(nomePasseio)}</b></div>
        ${quando ? `<div class="linha"><span>Data e horário</span><b class="num">${esc(quando)}</b></div>` : ""}
        <div class="linha linha-ouro"><span>Valor do Pix</span><b class="num">${esc(BRL(pg.valor))}</b></div>
        ${ate ? `<div class="linha"><span>Pague até</span><b class="num">${esc(ate)}</b></div>` : ""}
      </div>
      <p class="pix-estado" id="pixEstado" role="status">Aguardando o pagamento…</p>
      <button class="btn btn-secundario btn-largo" type="button" id="btnNova">Cancelar e fazer outro pedido</button>
    </div>`;
  alvo.hidden = false;
  $("#formReserva").hidden = true;
  rolarAte(alvo);
  focarTitulo(alvo);
  $("#btnCopiarPix").onclick = async () => {
    const campo = $("#pixCodigo");
    try { await navigator.clipboard.writeText(campo.value); }
    catch (e) { campo.select(); try { document.execCommand("copy"); } catch (e2) { /* a pessoa copia na mão */ } }
    torrada("Código Pix copiado. Cole no app do banco.");
  };
  RetornoPagamento.acompanhar(pg.ref, st => {
    if (st && st.ok && st.status === "aguardando") return false;
    if (!st) return false;
    if (st.ok && st.status === "pago" && st.situacao === "processando") {
      const e = $("#pixEstado"); if (e) e.textContent = "Pagamento recebido. Confirmando a vaga…";
      return false;
    }
    return RetornoPagamento.desenhar(alvo, pg.ref, st);
  });
  $("#btnNova").onclick = () => {
    RetornoPagamento.parar();
    if (location.search) { try { history.replaceState(history.state, "", location.pathname); } catch (e) { /* segue */ } }
    alvo.hidden = true;
    $("#formReserva").hidden = false;
    reserva.hora = null;
    const termos = $("#fAceiteTermos");
    if (termos) termos.checked = false;
    atualizarBotaoEnvio();
    desenharReserva();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
}

async function tentarPagarDeNovo(ref, btn) {
  if (btn) btn.disabled = true;
  try {
    const r = await chamarAPI("/api/pagamento/novo-link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref }) });
    const link = r.corpo && r.corpo.pagamento ? linkAsaasSeguro(r.corpo.pagamento.link) : null;
    if (r.status === 200 && link) {
      const refNova = r.corpo.pagamento.ref;
      if (RetornoPagamento.REF.test(String(refNova))) {
        RetornoPagamento.guardar(refNova, RetornoPagamento.lerDados(ref));
        try { history.replaceState(history.state, "", "/reservar?pagamento=" + refNova); } catch (e) { /* segue */ }
      }
      location.href = link; return;
    }
    torrada((r.corpo && r.corpo.erro) || "Não foi possível gerar o link agora. Tente de novo em instantes.");
  } catch (e) { torrada("Não foi possível gerar o link agora. Confira a internet e tente de novo."); }
  if (btn) btn.disabled = false;
}
function mostrarErroPagamento(ref, msg) {
  const alvo = $("#reservaFeita");
  alvo.innerHTML = `<div class="caixa confirma"><div><h2>Não foi possível abrir o pagamento</h2><p>${esc(msg)}</p></div>
    ${ref ? '<button class="btn btn-primario btn-largo" type="button" id="btnTentarPagar">Tentar pagar de novo</button>' : ""}
    <button class="btn btn-secundario btn-largo" type="button" id="btnNova">Fazer outro pedido</button></div>`;
  alvo.hidden = false; $("#formReserva").hidden = true; rolarAte(alvo); focarTitulo(alvo);
  const b = $("#btnTentarPagar"); if (b) b.onclick = () => tentarPagarDeNovo(ref, b);
  $("#btnNova").onclick = () => { alvo.hidden = true; $("#formReserva").hidden = false; reserva.hora = null; atualizarBotaoEnvio(); desenharReserva(); };
}
function mostrarConfirmacao(dados) {
  const p = planoPor(reserva.plano);
  const g = grupoDaReserva();
  const total = totalDaReserva(p, g);
  const voucher = p.voucher * g.pagantes;
  const alvo = $("#reservaFeita");

  // Código e link vêm do servidor: o código só vale no formato do pedido e o link só se for o wa.me da operação.
  const codigoSeguro = CODIGO_PEDIDO.test(String(dados.codigo)) ? String(dados.codigo) : codigoReserva();
  const hrefSeguro = waHrefSeguro(dados.waHref, linkWA(mensagemWhatsApp(Object.assign({}, dados, { codigo: codigoSeguro }))));

  alvo.innerHTML = `
    <div class="caixa confirma">
      <div class="selo">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>
      </div>
      <div>
        <h2>Pedido enviado</h2>
        <p>Abrimos o WhatsApp com o pedido pronto. A vaga fica garantida assim que a operação responder confirmando.</p>
      </div>
      <div class="codigo">
        <p>Código do pedido</p>
        <p class="num">${esc(codigoSeguro)}</p>
      </div>
      ${p.voucher ? '<p class="nota">Guarde este código: no dia do passeio, no parceiro, leia o QR Code e digite este código para usar o voucher. <a class="link-texto" href="/onde-usar-meu-voucher">Onde usar meu voucher</a></p>' : ""}
      <div class="linhas">
        <div class="linha"><span>Passeio</span><b>${esc(p.nome)}</b></div>
        ${p.horarioCombinado ? `
        <div class="linha"><span>Data preferida</span><b class="num">${esc(dataBR(reserva.data))}</b></div>
        <div class="linha"><span>Horário</span><b>combinado pelo WhatsApp</b></div>
        ` : `
        <div class="linha"><span>Data e horário</span><b class="num">${esc(dataBR(reserva.data))} · ${esc(horaLabel(reserva.hora))}</b></div>
        <div class="linha"><span>Saída efetiva</span><b class="num">${esc(saidaLabel(reserva.hora))}</b></div>
        `}
        <div class="linha"><span>Pessoas</span><b class="num">${g.criancas ? esc(g.pagantes + " pagam + " + g.criancas + (g.criancas === 1 ? " criança" : " crianças")) : inteiroSeguro(g.pessoas)}</b></div>
        ${g.banana ? `<div class="linha"><span>Banana boat</span><b class="num">${inteiroSeguro(g.banana)} × ${esc(BRL(BANANA_BOAT_PRECO))}</b></div>` : ""}
        ${g.volta ? `<div class="linha"><span>Volta de barco</span><b class="num">${inteiroSeguro(g.volta)} × ${esc(BRL(VOLTA_BARCO_PRECO))}</b></div>` : ""}
        <div class="linha"><span>Total</span><b class="num">${esc(BRL(total))}</b></div>
        ${voucher ? `<div class="linha linha-ouro"><span>Voucher de parceiros</span><b class="num">incluso · ${esc(BRL(voucher))}</b></div>` : ""}
      </div>
      <p class="nota">${p.horarioCombinado
        ? `Data, horário e ponto de encontro são combinados pela equipe pelo WhatsApp.`
        : `Ponto de encontro: ${esc(pontoDoPlano(p))}. Chegue 15 minutos antes, com protetor solar, água e calçado fechado.`}</p>
      <a class="btn btn-primario btn-largo" id="btnAbrirWA" href="${esc(hrefSeguro)}" target="_blank" rel="noopener">
        Reabrir o WhatsApp com o pedido
      </a>
      ${p.horarioCombinado ? "" : `<button class="btn btn-secundario btn-largo" type="button" id="btnICS">Salvar no meu calendário</button>`}
      <button class="btn btn-secundario btn-largo" type="button" id="btnNova">Fazer outro pedido</button>
    </div>`;

  alvo.hidden = false;
  $("#formReserva").hidden = true;
  rolarAte(alvo);
  $("#btnAbrirWA").focus();
  window.dispatchEvent(new Event("trindade:confirmation"));

  if (!p.horarioCombinado) $("#btnICS").onclick = () => { baixarICS(dados); torrada("Arquivo do calendário baixado."); };
  $("#btnNova").onclick = () => {
    alvo.hidden = true;
    $("#formReserva").hidden = false;
    reserva.hora = null;
    const termos = $("#fAceiteTermos");
    if (termos) termos.checked = false;
    const wa = $("#fAceiteWhatsapp");
    if (wa) wa.checked = false;
    atualizarBotaoEnvio();
    desenharReserva();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
}

/* ------------------------------ eventos da reserva ------------------------------ */

/* Texto do botão de envio: com o pagamento online ligado, os passeios com horário fixo concluem a reserva
   e vão para o pagamento (o WhatsApp só entra depois de pago). Passeios sob consulta e o City Tour seguem
   pelo WhatsApp. */
const pagaNoSitePlano = p => !!(pagamentoOnlineNoHtml() && p && !p.horarioCombinado && !p.soWhatsApp);
// "pix" | "cartao" quando o bloco de forma de pagamento está na página e vale para o passeio; senão null.
function formaEscolhida() {
  const bloco = $("#blocoFormaPagamento");
  if (!bloco || bloco.hidden) return null;
  const marcado = bloco.querySelector('input[name="formaPagamento"]:checked');
  return marcado && ["pix", "cartao", "infinitepay"].includes(marcado.value) ? marcado.value : "infinitepay";
}
function cpfValido(bruto) {
  const c = String(bruto || "").replace(/\D/g, "");
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const dv = n => { let soma = 0; for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i); const r = (soma * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}
function formatarCpf(v) {
  const d = String(v || "").replace(/\D/g, "").slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}
let formaPagamentoLigada = false;
function ligarFormaPagamento() {
  const bloco = $("#blocoFormaPagamento");
  if (!bloco || formaPagamentoLigada) return;
  formaPagamentoLigada = true;
  bloco.addEventListener("change", () => rotularBotaoEnvio(planoPor(reserva.plano)));
}

function rotularBotaoEnvio(p) {
  if (reserva.planoInvalido || !reserva.plano) return; // resumo neutro já rotulou
  const pagaNoSite = pagaNoSitePlano(p);
  ligarFormaPagamento();
  const bloco = $("#blocoFormaPagamento");
  if (bloco) bloco.hidden = !pagaNoSite;
  const principal = $("#btnEnviarReserva"), barra = $("#btnEnviarBarra");
  if (principal) principal.innerHTML = pagaNoSite
    ? '<svg class="ico" aria-hidden="true"><use href="#i-selo-pagamento"/></svg>Concluir reserva e pagar'
    : '<svg class="ico" aria-hidden="true"><use href="#i-wa"/></svg>Enviar reserva no WhatsApp';
  if (barra) barra.textContent = pagaNoSite ? "Concluir reserva e pagar" : "Enviar reserva no WhatsApp";
}

/* 13/12/2026: o botão de enviar fica sempre clicável. Sem os termos aceitos (ou com algo faltando), o clique
   roda validar(), mostra o erro e leva o cliente direto ao campo — em vez de um botão mudo. */
function atualizarBotaoEnvio() {
  const ok = !!($("#fAceiteTermos") && $("#fAceiteTermos").checked);
  for (const id of ["#btnEnviarReserva", "#btnEnviarBarra"]) {
    const b = $(id);
    if (b) b.disabled = false;
  }
  const erroAceite = $("#errAceite");
  if (ok && erroAceite && !erroAceite.hidden) { erroAceite.textContent = ""; erroAceite.hidden = true; }
}

function abrirModalTermos() {
  const dlg = $("#modalTermos");
  if (!dlg || typeof dlg.showModal !== "function") {
    location.href = "/termos-do-passeio";
    return;
  }
  const corpo = $("#modalTermosCorpo");
  const origem = document.querySelector("#termos .texto-legal");
  if (corpo && origem && corpo.dataset.pronto !== "1") {
    corpo.replaceChildren(origem.cloneNode(true));
    corpo.dataset.pronto = "1";
  }
  const voltar = document.activeElement;
  const focaveis = () => [...dlg.querySelectorAll("button, a[href], [tabindex]:not([tabindex='-1'])")]
    .filter(el => !el.disabled && el.getAttribute("aria-hidden") !== "true");
  function trap(ev) {
    if (ev.key !== "Tab") return;
    const lista = focaveis();
    if (!lista.length) { ev.preventDefault(); return; }
    const primeiro = lista[0];
    const ultimo = lista[lista.length - 1];
    if (ev.shiftKey && document.activeElement === primeiro) { ev.preventDefault(); ultimo.focus(); }
    else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primeiro.focus(); }
  }
  function aoFechar() {
    dlg.removeEventListener("keydown", trap);
    dlg.removeEventListener("close", aoFechar);
    if (voltar && typeof voltar.focus === "function") voltar.focus();
  }
  dlg.addEventListener("keydown", trap);
  dlg.addEventListener("close", aoFechar);
  dlg.showModal();
  const fechar = $("#fecharTermos");
  if (fechar) fechar.focus();
}

function ligarReserva() {
  const form = $("#formReserva");
  if (!form) return;

  // Depois da última saída do dia, a agenda abre no dia seguinte: não faz
  // sentido mostrar primeiro uma grade inteira de horários que já passaram.
  if (agoraEmTrindade().hora >= CFG.slotFim) reserva.data = somaDias(hojeISO(), 1);

  form.addEventListener("click", ev => {
    // Escolhido o passeio, a próxima decisão é a data: leva a pessoa até ela.
    const bp = ev.target.closest("[data-plano]");
    if (bp) {
      reserva.plano = bp.dataset.plano;
      reserva.planoInvalido = "";
      const avisoPlano = $("#avisoPlanoInvalido"); if (avisoPlano) avisoPlano.hidden = true;
      desenharReserva();
      rolarAte($("#passoData"));
      $('#listaDatas [aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }

    const bd = ev.target.closest("[data-data]");
    if (bd) { reserva.data = bd.dataset.data; reserva.hora = null; desenharDatas(); desenharHorarios(); desenharResumo(); return; }

    const bh = ev.target.closest("[data-hora]");
    if (bh && !bh.disabled) {
      reserva.hora = Number(bh.dataset.hora);
      desenharHorarios(); desenharResumo();
      mostrarErro(null, "#errHora", "");
    }
  });

  $("#dtPick").addEventListener("change", ev => {
    if (!ev.target.value) return;
    // Uma data digitada fora da janela não passa pelo min/max do seletor: ajusta aqui.
    if (ev.target.value < "2000") return; // ano ainda sendo digitado (0002, 0020…)
    const hoje = hojeISO(), limite = somaDias(hoje, CFG.janelaReservaDias);
    if (ev.target.value < hoje) { ev.target.value = hoje; torrada("Essa data já passou. Mudamos para hoje."); }
    if (ev.target.value > limite) { ev.target.value = limite; torrada("Ainda não abrimos essa data. Mudamos para a última disponível."); }
    reserva.data = ev.target.value;
    reserva.hora = null;
    desenharDatas(); desenharHorarios(); desenharResumo();
  });
  // Saiu do campo com a data incompleta: volta a mostrar a que está valendo.
  $("#dtPick").addEventListener("blur", ev => { if (ev.target.value !== reserva.data) ev.target.value = reserva.data; });

  $("#fPax").addEventListener("change", ev => {
    const n = Number(ev.target.value) || 1;
    reserva.adultos = n;
    const g = grupoDaReserva();
    reserva.pax = g.pessoas;
    const box = $("#idadesCriancas");
    if (box) box.dataset.n = "";
    desenharPax();
    conferirGrupoNoHorario();
    desenharResumo();
  });
  const selCriancas = $("#fCriancas");
  if (selCriancas) selCriancas.addEventListener("change", ev => {
    reserva.criancas = Number(ev.target.value) || 0;
    const g = grupoDaReserva();
    reserva.pax = g.pessoas;
    const box = $("#idadesCriancas");
    if (box) box.dataset.n = "";
    desenharPax();
    conferirGrupoNoHorario();
    desenharResumo();
  });
  const selBarqueiro = $("#fBarqueiro");
  if (selBarqueiro) selBarqueiro.addEventListener("change", ev => { reserva.barqueiro = ev.target.value; desenharResumo(); });
  const selBrinquedo = $("#fBrinquedo");
  if (selBrinquedo) selBrinquedo.addEventListener("change", ev => {
    reserva.brinquedo = ev.target.value;
    mostrarErro("#fBrinquedo", "#errBrinquedo", "");
  });
  const selBanana = $("#fBanana");
  if (selBanana) selBanana.addEventListener("change", ev => {
    reserva.banana = Number(ev.target.value) || 0;
    desenharResumo();
  });
  const selVolta = $("#fVolta");
  if (selVolta) selVolta.addEventListener("change", ev => {
    reserva.volta = Number(ev.target.value) || 0;
    desenharResumo();
  });
  const boxIdades = $("#idadesCriancas");
  if (boxIdades) boxIdades.addEventListener("input", ev => {
    const i = Number(ev.target.dataset.idade);
    if (!Number.isInteger(i)) return;
    const bruto = ev.target.value.trim();
    reserva.idades[i] = bruto === "" ? "" : Number(bruto);
    desenharResumo();
  });

  // Máscara leve de telefone: formata sem impedir colar ou apagar.
  $("#fTel").addEventListener("input", ev => {
    const d = ev.target.value.replace(/\D/g, "").slice(0, 11);
    if (!d) { ev.target.value = ""; return; }
    if (d.length <= 2) ev.target.value = `(${d}`;
    else if (d.length <= 6) ev.target.value = `(${d.slice(0, 2)}) ${d.slice(2)}`;
    else if (d.length <= 10) ev.target.value = `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    else ev.target.value = `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  });

  form.addEventListener("submit", async ev => {
    ev.preventDefault();
    const problema = validar();
    if (problema) {
      rolarAte(problema.closest(".passo") || problema);
      if (problema.focus) problema.focus({ preventScroll: true });
      torrada("Confira os campos marcados em vermelho.");
      return;
    }

    const dadosForm = {
      nome: $("#fNome").value.trim(),
      tel: $("#fTel").value.trim(),
      email: $("#fEmail").value.trim(),
      obs: $("#fObs").value.trim()
    };
    reserva.comoConheceu = $("#fComoConheceu") ? $("#fComoConheceu").value : "";
    reserva.instagramCliente = $("#fInstagram") ? $("#fInstagram").value.trim().replace(/^@+/, "") : "";
    reserva.seguiuInstagram = $("#fSeguiu") ? $("#fSeguiu").checked : false;

    // A aba do WhatsApp precisa abrir dentro do mesmo gesto de clique, senão
    // o navegador entende como pop-up indesejado e bloqueia. Por isso ela
    // abre em branco agora e só recebe o endereço quando o servidor responder.
    // Pagamento pelo site (Pix na página ou cartão no Asaas, na mesma aba): não abre aba nenhuma antes.
    const planoAtual = planoPor(reserva.plano);
    const forma = pagaNoSitePlano(planoAtual) ? formaEscolhida() : null;
    const abaWA = null; // reserva fecha 100% no site (22/12/2026): sem encaminhamento por WhatsApp
    if (!forma) { torrada("Pagamento pelo site indisponível agora. Tente de novo em instantes."); return; }

    const botao = form.querySelector('button[type="submit"]');
    if (botao) botao.disabled = true;
    const botaoBarra = $("#btnEnviarBarra");
    if (botaoBarra) { botaoBarra.disabled = true; botaoBarra.textContent = "Enviando…"; }
    form.setAttribute("aria-busy", "true");

    const o = Origem.detectar();
    const gEnvio = grupoDaReserva();
    const parceiroAtivo = Parceiro.ativo();
    const chave = chaveDoEnvio([reserva.plano, reserva.data, reserva.hora, gEnvio.pagantes, gEnvio.criancas, gEnvio.idades.join("."), gEnvio.banana, gEnvio.volta, dadosForm.tel, dadosForm.nome].join("|"));
    // Token novo do desafio anti-robô a cada envio. Sem ele (script bloqueado, rede ruim) não
    // adianta chamar o servidor: vai direto para o WhatsApp, abaixo, com a mesma aba já aberta.
    const tokenAnti = await Turnstile.token();
    let resultado;
    if (!tokenAnti) {
      resultado = { status: 0, corpo: null };
      torrada("Não foi possível registrar no site agora. Tente de novo em instantes.");
    } else resultado = await chamarAPI("/api/reservas", {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": chave },
      body: JSON.stringify(Object.assign({
        plano: reserva.plano, data: reserva.data, hora: reserva.hora,
        pax: gEnvio.pessoas, adultos: gEnvio.pagantes, criancas: gEnvio.criancas,
        idadesCriancas: gEnvio.idades.map(n => Number(n)),
        bananaBoat: gEnvio.banana,
        voltaBarco: gEnvio.volta,
        brinquedo: planoPor(reserva.plano).brinquedo ? reserva.brinquedo : undefined,
        barqueiro: planoPor(reserva.plano).barqueiro && reserva.barqueiro ? reserva.barqueiro : undefined,
        indicacao: Indicacao.codigo() || undefined,
        aceiteTermos: true, termoVersao: TERMO_VERSAO_ATUAL,
        consentiuWhatsapp: !!($("#fAceiteWhatsapp") && $("#fAceiteWhatsapp").checked),
        nome: dadosForm.nome, telefone: dadosForm.tel, email: dadosForm.email, obs: dadosForm.obs,
        origem: origemEfetiva(o, reserva.comoConheceu), origemDetalhe: o.detalhe,
        comoConheceu: rotuloComoConheceu(reserva.comoConheceu),
        instagramCliente: reserva.instagramCliente, seguiuInstagram: reserva.seguiuInstagram,
        sessao: Origem.sessao(),
        "cf-turnstile-response": tokenAnti
      }, parceiroAtivo ? { parceiroCodigo: parceiroAtivo.codigo, parceiroVia: parceiroAtivo.via } : {},
      forma ? { formaPagamento: forma } : {},
      {}))
    });

    atualizarBotaoEnvio();
    form.removeAttribute("aria-busy");
    desenharResumo();

    if (resultado.status === 409) {
      if (abaWA) abaWA.close();
      const motivo = resultado.corpo && resultado.corpo.motivo;
      if (motivo === "duplicado") {
        // Pedido igual já existe: se este aparelho guarda o pagamento dele, retoma em vez de travar.
        RetornoPagamento.oferecerRetomada().then(mostrou => {
          if (!mostrou) torrada("Já recebemos um pedido igual há poucos minutos. Se for outro grupo, aguarde alguns minutos e tente de novo.");
        });
        return;
      }
      if (motivo === "chave_em_uso") { chaveEnvio = null; torrada("Não foi possível enviar agora. Tente de novo."); return; }
      if (motivo === "barqueiro_lotado") { chaveBarqueiros = ""; atualizarBarqueiros(); }
      if (motivo === "sem_tempo_pagamento" || motivo === "mesmo_dia_integral" || motivo === "pagamento_indisponivel" || motivo === "barqueiro_lotado") {
        torrada((resultado.corpo && resultado.corpo.erro) || "Não foi possível pagar online agora. Tente de novo em instantes.");
        return;
      }
      const restam = inteiroSeguro(resultado.corpo && resultado.corpo.restam);
      torrada(motivo === "cheio" && restam > 0
        ? `Esse horário só tem ${restam} ${restam === 1 ? "vaga" : "vagas"}. Escolha outro, por favor.`
        : "Esse horário acabou de lotar. Escolha outro, por favor.");
      atualizarDisponibilidade();
      return;
    }
    const pgResp = resultado.status === 200 && resultado.corpo && resultado.corpo.pagamento;
    // Pix na própria página: QR Code e copia e cola, sem sair do site.
    if (pgResp && pgResp.pix && typeof pgResp.pix.copiaCola === "string" && RetornoPagamento.REF.test(String(pgResp.ref))) {
      chaveEnvio = null;
      const gPix = grupoDaReserva();
      RetornoPagamento.guardar(pgResp.ref, { nome: dadosForm.nome, tel: dadosForm.tel, banana: gPix.banana, volta: gPix.volta, criancas: gPix.criancas });
      mostrarPix(pgResp);
      return;
    }
    const linkPix = pgResp ? linkAsaasSeguro(pgResp.link) : null;
    // Cartão: a página segura do Asaas abre nesta mesma aba e volta para /reservar?pagamento=… já como "paga".
    if (linkPix && forma) {
      chaveEnvio = null;
      const gCartao = grupoDaReserva();
      RetornoPagamento.guardar(pgResp.ref, { nome: dadosForm.nome, tel: dadosForm.tel, banana: gCartao.banana, volta: gCartao.volta, criancas: gCartao.criancas });
      mostrarPagamento(pgResp);
      location.href = linkPix;
      return;
    }
    if (linkPix) {
      if (abaWA) abaWA.location = linkPix;
      else window.open(linkPix, "_blank", "noopener");
      chaveEnvio = null;
      const gEnvio = grupoDaReserva();
      RetornoPagamento.guardar(resultado.corpo.pagamento.ref, { nome: dadosForm.nome, tel: dadosForm.tel, banana: gEnvio.banana, volta: gEnvio.volta, criancas: gEnvio.criancas });
      mostrarPagamento(resultado.corpo.pagamento);
      return;
    }
    if (resultado.status === 422) {
      if (abaWA) abaWA.close();
      const erros = resultado.corpo && resultado.corpo.erros && typeof resultado.corpo.erros === "object" ? Object.values(resultado.corpo.erros).filter(Boolean) : [];
      torrada(erros.length ? String(erros[0]) : "Confira os dados marcados e tente de novo.");
      return;
    }
    // Pagamento pelo site que não abriu (Asaas fora, verificação anti-robô, rede): NÃO mostra código nem
    // manda para o WhatsApp como se estivesse reservado — a reserva só existe depois de pago.
    if (forma) {
      const refFalha = resultado.corpo && resultado.corpo.pagamento && RetornoPagamento.REF.test(String(resultado.corpo.pagamento.ref))
        ? resultado.corpo.pagamento.ref : null;
      mostrarErroPagamento(refFalha, resultado.status === 0
        ? "Não conseguimos verificar o envio agora. Confira a internet e tente de novo."
        : (resultado.corpo && resultado.corpo.erro) || "Não foi possível abrir o pagamento agora. Tente de novo em instantes.");
      return;
    }
    // Qualquer falha: erro claro no site com tentar de novo. Reserva nunca fecha pelo WhatsApp.
    const refFalha = resultado.corpo && resultado.corpo.pagamento && RetornoPagamento.REF.test(String(resultado.corpo.pagamento.ref))
      ? resultado.corpo.pagamento.ref : null;
    mostrarErroPagamento(refFalha,
      (resultado.corpo && resultado.corpo.erro) || "Não foi possível concluir agora. Confira a internet e tente de novo — sua vaga fica guardada por alguns minutos.");
  });

  // Erro some assim que a pessoa corrige o campo (não espera o próximo envio).
  [["#fNome", "#errNome"], ["#fTel", "#errTel"], ["#fEmail", "#errEmail"], ["#fInstagram", "#errInstagram"]].forEach(([campo, erro]) => {
    const el = $(campo);
    if (el) el.addEventListener("input", () => mostrarErro(campo, erro, ""));
  });
  const aceite = $("#fAceiteTermos");
  if (aceite) aceite.addEventListener("change", atualizarBotaoEnvio);
  const abrir = $("#abrirTermos");
  if (abrir) abrir.addEventListener("click", abrirModalTermos);
  const fecharTermos = $("#fecharTermos");
  if (fecharTermos) fecharTermos.addEventListener("click", () => { const dlg = $("#modalTermos"); if (dlg && dlg.open) dlg.close(); });
  atualizarBotaoEnvio();

  const btnCancelar = $("#btnCancelarReserva");
  if (btnCancelar) btnCancelar.addEventListener("click", async () => {
    const codigo = ($("#cCodigo").value || "").trim();
    const tel = ($("#cTel").value || "").trim();
    const erro = $("#errCancelar");
    const okMsg = $("#okCancelar");
    if (erro) { erro.hidden = true; erro.textContent = ""; }
    if (okMsg) { okMsg.hidden = true; okMsg.textContent = ""; }
    if (!/^TA-[A-Za-z0-9-]{4,32}$/.test(codigo)) {
      if (erro) { erro.hidden = false; erro.textContent = "Informe o código da reserva (TA-…)."; }
      return;
    }
    if (tel.replace(/\D/g, "").length < 10) {
      if (erro) { erro.hidden = false; erro.textContent = "Informe o WhatsApp com DDD."; }
      return;
    }
    btnCancelar.disabled = true;
    const tokenAnti = await Turnstile.token();
    if (!tokenAnti) {
      btnCancelar.disabled = false;
      if (erro) { erro.hidden = false; erro.textContent = "Não foi possível confirmar que você não é um robô. Tente de novo."; }
      return;
    }
    const r = await chamarAPI("/api/reservas/cancelar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ codigo, telefone: tel, "cf-turnstile-response": tokenAnti })
    });
    btnCancelar.disabled = false;
    const corpo = r.corpo || {};
    if (r.status === 200 && corpo.ok) {
      if (okMsg) { okMsg.hidden = false; okMsg.textContent = corpo.mensagem || "Reserva cancelada."; }
      return;
    }
    const msg = (corpo.erros && (corpo.erros.codigo || corpo.erros.telefone)) || corpo.erro || "Não foi possível cancelar agora.";
    if (erro) { erro.hidden = false; erro.textContent = msg; }
  });

  desenharReserva();
}

/* ==========================================================================
   Mapa dos roteiros — coordenadas reais sobre OpenStreetMap.

   A versão anterior era um croqui desenhado à mão, com os pontos posicionados
   "a olho" sobre um fundo inventado: bonito e errado. Quem confiasse nele para
   se localizar em Trindade se perderia. Agora cada ponto tem latitude e
   longitude conferidas na base do OpenStreetMap, e o mapa é o mapa de verdade.

   Três lugares que a operação cita — Praia do Rancho, Cachoeira dos Codós e
   Poço das Duas Paredes — ainda não têm registro na base aberta. Ficam de fora
   do mapa em vez de ganharem um ponto chutado.
   ========================================================================== */

const TIPOS = {
  encontro:   { c:"#0a6273", l:"Encontro" },
  trilha:     { c:"#2f6b46", l:"Trilha" },
  praia:      { c:"#d09140", l:"Praia" },
  piscina:    { c:"#3fabbe", l:"Piscina natural" },
  cachoeira:  { c:"#7f5bd4", l:"Cachoeira" },
  mirante:    { c:"#a8422b", l:"Mirante" },
  restaurante:{ c:"#c0392b", l:"Restaurante" },
  barco:      { c:"#12849a", l:"Embarque" }
};

const PONTOS = [
  { nome:"Praia do Meio",                 tipo:"encontro",  lat:-23.35356, lng:-44.72641,
    obs:"Ponto de encontro das trilhas, na placa das trilhas. Barcos encontram na Praia do Rancho." },
  { nome:"Trilha do Cachadaço",           tipo:"trilha",    lat:-23.35550, lng:-44.72971,
    obs:"Entrada da trilha, 1,5 km até a praia." },
  { nome:"Praia do Cachadaço",            tipo:"praia",     lat:-23.35685, lng:-44.73092,
    obs:"Mar aberto e correnteza. Banho só onde o guia liberar." },
  { nome:"Piscina Natural do Cachadaço",  tipo:"piscina",   lat:-23.36242, lng:-44.73120,
    obs:"Água protegida pelas pedras de granito. Ponto alto do roteiro." },
  { nome:"Cachoeira da Pedra que Engole", tipo:"cachoeira", lat:-23.35083, lng:-44.73062,
    obs:"15 a 20 min de caminhada do fim da Praia do Meio." },
  { nome:"Praia do Cepilho",              tipo:"praia",     lat:-23.34451, lng:-44.71457,
    obs:"A praia do surf, na chegada da vila." },
  { nome:"Praia de Fora",                 tipo:"praia",     lat:-23.35083, lng:-44.72238,
    obs:"Uma das mais próximas da vila." },
  { nome:"Trilha da Praia Brava",         tipo:"trilha",    lat:-23.33840, lng:-44.70550,
    obs:"Início da trilha para a Praia Brava." },
  { nome:"Praia do Sono",                 tipo:"praia",     lat:-23.33422, lng:-44.63261,
    obs:"Parada mais longa do Trindade Boat." }
];

const linkMaps = p => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

/* Sem Leaflet (CDN fora do ar, extensão bloqueando) o visitante ainda precisa
   das localizações. A lista abaixo entrega a mesma informação sem o mapa. */
function listaDePontos() {
  return `<ul class="pontos-lista">
    ${PONTOS.map(p => `<li>
      <span class="ponto-cor" data-cor="${TIPOS[p.tipo].c}" aria-hidden="true"></span>
      <div>
        <b>${p.nome}</b>
        <p class="tiny muted">${p.obs}</p>
        <a class="tiny" href="${linkMaps(p)}" target="_blank" rel="noopener">Abrir no Google Maps</a>
      </div>
    </li>`).join("")}
  </ul>`;
}

function prepararMapa() {
  const alvo = $("#mapaWrap");
  if (!alvo) return;
  alvo.innerHTML = '<div class="mapa-loading" role="status">Mapa dos roteiros · carregamento ao aproximar</div>';
  let started = false;
  const load = () => {
    if (started) return;
    started = true;
    // O estilo do Leaflet vem junto com o mapa, não no carregamento da página.
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/vendor/leaflet-1.9.4.min.css";
    document.head.append(css);
    const script = document.createElement("script");
    script.src = "/vendor/leaflet-1.9.4.min.js";
    script.onload = desenharMapa;
    script.onerror = desenharMapa;
    document.head.append(script);
  };
  if (!("IntersectionObserver" in window)) { load(); return; }
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); load(); }
  }, { rootMargin: "300px" });
  observer.observe(alvo);
}

/* Cor do ponto/legenda vem de TIPOS (uma fonte só) e é aplicada pelo CSSOM, não por style= no HTML. */
function pintarCores(raiz) {
  $$("[data-cor]", raiz).forEach(el => { el.style.background = el.dataset.cor; });
}

function desenharMapa() {
  const alvo = $("#mapaWrap");
  if (!alvo) return;

  const usados = [...new Set(PONTOS.map(p => p.tipo))];
  const legenda = `<div class="mapa-legenda">
    ${usados.map(t => `<span><i data-cor="${TIPOS[t].c}"></i>${TIPOS[t].l}</span>`).join("")}
  </div>`;

  if (!window.L) {
    alvo.innerHTML = `<div class="caixa">
      <p class="mapa-nota sem-mapa">O mapa não pôde ser carregado. Os pontos do roteiro:</p>
      ${listaDePontos()}
    </div>`;
    pintarCores(alvo);
    return;
  }

  alvo.innerHTML = `<div class="mapa"><div id="mapaLeaflet" aria-label="Mapa com os pontos dos roteiros em Trindade"></div>${legenda}</div>
    <p class="mapa-nota">
      Coordenadas conferidas na base do OpenStreetMap. Toque num ponto para abrir no Google Maps.
      Praia do Rancho (encontro dos barcos), Cachoeira dos Codós e Poço das Duas Paredes ainda não têm registro na base aberta
      e por isso não aparecem aqui.
    </p>`;
  pintarCores(alvo);

  const mapa = L.map("mapaLeaflet", { scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: '&copy; colaboradores do <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
  }).addTo(mapa);

  PONTOS.forEach(p => {
    const t = TIPOS[p.tipo];
    L.circleMarker([p.lat, p.lng], {
      radius: p.tipo === "encontro" ? 11 : 8,
      color: "#fff", weight: 2.5, fillColor: t.c, fillOpacity: 1
    })
      .addTo(mapa)
      .bindTooltip(p.nome, { direction: "top", offset: [0, -8] })
      .bindPopup(`<b>${p.nome}</b><br>${p.obs}<br>
        <a href="${linkMaps(p)}" target="_blank" rel="noopener">Abrir no Google Maps</a>`);
  });

  /* O mapa nasce dentro de uma seção que o roteador mantém escondida. Enquanto
     ela está oculta o container mede zero, e um fitBounds nesse estado colapsa
     para o zoom máximo — o mapa abria na escala de rua, em vez da enseada
     inteira. Então o enquadramento só acontece quando o container ganha
     tamanho de verdade, e só na primeira vez: depois disso o visitante manda
     no zoom, e mexer nele seria desfazer o que ele acabou de fazer. */
  const limites = L.latLngBounds(PONTOS.map(p => [p.lat, p.lng]));
  const caixa = document.getElementById("mapaLeaflet");
  let enquadrado = false;

  const ajustar = () => {
    if (!caixa.clientWidth || !caixa.clientHeight) return;
    mapa.invalidateSize();
    if (!enquadrado) { mapa.fitBounds(limites, { padding: [34, 34] }); enquadrado = true; }
  };

  if (window.ResizeObserver) new ResizeObserver(ajustar).observe(caixa);
  window.addEventListener("trindade:route", () => setTimeout(ajustar, 60));
  setTimeout(ajustar, 300);
}

/* ------------------------------ partida ------------------------------ */

/* Dados legais no rodapé, montados a partir de "negocio" na tabela
   site-config. Só entra o que estiver preenchido: campo vazio não vira
   "CNPJ: " solto na tela. Para acrescentar razão social ou Cadastur, basta
   preencher lá — nunca com dado provisório ou inventado. */
function mostrarDadosDaEmpresa() {
  const alvo = $("#dadosEmpresa");
  const n = SITE.negocio || {};
  // O servidor já entrega o parágrafo preenchido (ver textoDaEmpresa no _worker.js): não duplicar nem apagar.
  if (!alvo || alvo.textContent.trim()) return;
  const partes = [
    n.razaoSocial && n.razaoSocial !== n.nome ? n.razaoSocial : "",
    n.cnpj ? "CNPJ " + n.cnpj : "",
    n.cadastur ? "Cadastur " + n.cadastur : ""
  ].filter(Boolean);
  alvo.textContent = partes.join(" · ");
  alvo.hidden = !partes.length;
}

/* ------------------------------ trilho de passeios (home) ------------------------------
   "Escolha o passeio" rola na horizontal sozinho (scroll-snap nativo); os
   botões aqui só são um atalho de teclado/mouse por cima disso — por isso
   ficam escondidos sem JS (CSS: .js .trilho-nav) e nunca travam o toque. */
function ligarTrilhoPasseios() {
  $$(".trilho-passeios").forEach(caixa => {
    const trilho = $(".tours-agenda", caixa);
    const prev = $("[data-trilho-prev]", caixa);
    const next = $("[data-trilho-next]", caixa);
    if (!trilho || !prev || !next) return;
    // Checagem direta do matchMedia, além do data-motion (que já reflete o
    // mesmo sinal): a rolagem do clique nos botões vira instantânea com
    // "reduce", não só mais rápida.
    const reduzido = matchMedia("(prefers-reduced-motion: reduce)");
    const comportamento = () => (reduzido.matches || document.documentElement.getAttribute("data-motion") === "paused" ? "auto" : "smooth");
    const passo = () => {
      const cartao = $(".tour", trilho);
      return cartao ? cartao.getBoundingClientRect().width + 20 : trilho.clientWidth * 0.9;
    };
    const atualizar = () => {
      const fimDaRolagem = trilho.scrollWidth - trilho.clientWidth;
      prev.disabled = trilho.scrollLeft <= 1;
      next.disabled = fimDaRolagem <= 1 || trilho.scrollLeft >= fimDaRolagem - 1;
    };
    prev.addEventListener("click", () => trilho.scrollBy({ left: -passo(), behavior: comportamento() }));
    next.addEventListener("click", () => trilho.scrollBy({ left: passo(), behavior: comportamento() }));
    trilho.addEventListener("scroll", () => requestAnimationFrame(atualizar), { passive: true });
    window.addEventListener("resize", atualizar);
    window.addEventListener("trindade:route", () => setTimeout(atualizar, 60));
    atualizar();
  });
}

/* ------------------------------ galeria dos cartões de passeio ------------------------------
   Cada .card-passeio/.galeria tem seu próprio trilho de fotos, independente do
   resto da página: scroll-snap nativo (funciona sem JS), setas 44×44 no
   desktop (só aparecem no hover/foco; no toque ficam sempre visíveis pela
   regra `html:not(.js) .galeria-seta` do estilo.css — como há JS, essa regra
   não entra, e as setas seguem o hover/focus-within do CSS), bolinhas +
   contador "1 / N" abaixo da foto e teclado ←/→ com o trilho focado. Sem
   autoplay, sem loop, sem clone. Cartão com 1 foto só não tem setas nem
   indicador no HTML — nada para ligar aqui. */
function ligarGaleriasCards() {
  $$("[data-galeria]").forEach(gal => {
    if (gal.dataset.galeriaLigada) return;
    const trilho = $(".galeria-trilho", gal);
    const slides = trilho ? $$(".galeria-slide", trilho) : [];
    const ant = $("[data-galeria-ant]", gal);
    const prox = $("[data-galeria-prox]", gal);
    if (!trilho || !ant || !prox || slides.length < 2) return;
    gal.dataset.galeriaLigada = "1";

    const ind = gal.nextElementSibling;
    const indicador = ind && ind.classList.contains("galeria-indicador") ? ind : null;
    const pontos = indicador ? $$(".galeria-pontos i", indicador) : [];
    const atualEl = indicador ? $("[data-galeria-atual]", indicador) : null;
    const reduzido = () => matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.getAttribute("data-motion") === "paused";
    let atual = 0;

    const marcar = i => {
      atual = i;
      pontos.forEach((p, k) => p.classList.toggle("ativo", k === i));
      if (atualEl) atualEl.textContent = String(i + 1);
      ant.disabled = i === 0;
      prox.disabled = i === slides.length - 1;
    };
    const ir = i => trilho.scrollTo({ left: slides[i].offsetLeft, behavior: reduzido() ? "auto" : "smooth" });

    const io = new IntersectionObserver(entradas => entradas.forEach(e => {
      if (e.isIntersecting) marcar(slides.indexOf(e.target));
    }), { root: trilho, threshold: 0.6 });
    slides.forEach(s => io.observe(s));

    ant.addEventListener("click", () => atual > 0 && ir(atual - 1));
    prox.addEventListener("click", () => atual < slides.length - 1 && ir(atual + 1));
    trilho.addEventListener("keydown", e => {
      if (e.key === "ArrowRight") { e.preventDefault(); prox.click(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); ant.click(); }
    });
    marcar(0);
  });
}

// Fileira de cartões da home (fase C, 09/11/2026): no desktop os cartões ficam numa fileira com
// rolagem horizontal e um indicador fino embaixo. O indicador só aparece quando a fileira passa
// da largura da tela; no celular os cartões ficam empilhados (o swipe é só das fotos).
function ligarFileiraPasseios() {
  $$("[data-fileira]").forEach(fileira => {
    if (fileira.dataset.fileiraLigada) return;
    const ind = fileira.parentElement && $(".fileira-indicador", fileira.parentElement);
    const barra = ind && $("span", ind);
    if (!ind || !barra) return;
    fileira.dataset.fileiraLigada = "1";
    const ant = $("[data-fileira-ant]", fileira.parentElement), prox = $("[data-fileira-prox]", fileira.parentElement);
    const passo = sentido => {
      const cartao = fileira.firstElementChild;
      const largura = cartao ? cartao.getBoundingClientRect().width + parseFloat(getComputedStyle(fileira).columnGap || 0) : fileira.clientWidth;
      fileira.scrollBy({ left: sentido * largura, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    if (ant) ant.addEventListener("click", () => passo(-1));
    if (prox) prox.addEventListener("click", () => passo(1));
    let agendado = 0;
    const desenhar = () => {
      agendado = 0;
      const total = fileira.scrollWidth, visivel = fileira.clientWidth;
      const rola = total - visivel > 2 && getComputedStyle(fileira).overflowX !== "visible";
      ind.classList.toggle("ativo", rola);
      // Setas da fileira (14/11/2026): só quando há o que rolar; cada uma desativa na ponta.
      if (ant && prox) {
        const mostra = rola && getComputedStyle(ind).display !== "none";
        ant.hidden = prox.hidden = !mostra;
        ant.disabled = fileira.scrollLeft <= 2;
        prox.disabled = fileira.scrollLeft >= total - visivel - 2;
      }
      if (!rola) return;
      const fr = visivel / total;
      barra.style.width = (fr * 100).toFixed(2) + "%";
      barra.style.transform = "translateX(" + ((fileira.scrollLeft / (total - visivel)) * (1 / fr - 1) * 100).toFixed(2) + "%)";
    };
    const pedir = () => { if (!agendado) agendado = requestAnimationFrame(desenhar); };
    fileira.addEventListener("scroll", pedir, { passive: true });
    addEventListener("resize", pedir, { passive: true });
    pedir();
  });
}

function iniciar() {
  // Link antigo (#/passeios?plano=boat) vira o endereço novo antes de tudo.
  migrarEnderecoAntigo();
  Indicacao.capturar();
  Pixel.iniciar();
  Parceiro.capturar().then(mostrarFaixaParceiro); // captura é assíncrona (confirma com o servidor antes de gravar — Bloco 8a)
  mostrarFaixaParceiro(); // mostra de imediato se já havia uma atribuição válida guardada de uma visita anterior
  ligarMenu();
  ligarLinksWhatsApp();
  mostrarDadosDaEmpresa();
  pintarFaixasDeHorarios();
  $("#ano").textContent = String(new Date().getFullYear());

  ligarTrilhoPasseios();
  ligarGaleriasCards();
  ligarFileiraPasseios();
  window.addEventListener("trindade:route", () => setTimeout(() => { ligarGaleriasCards(); ligarFileiraPasseios(); }, 60));

  // Se a detecção automática já sabe que veio do Instagram ou do Google,
  // deixa pré-marcado no formulário — a pessoa só confirma, não escolhe do zero.
  const oInicial = Origem.detectar();
  const selComoConheceu = $("#fComoConheceu");
  if (selComoConheceu && (oInicial.origem === "instagram" || oInicial.origem === "google")) {
    selComoConheceu.value = oInicial.origem;
  }

  aplicarRota(false);
  montarOsDemais();
  ligarAcabamentos();
  Vitrine.ligarAbas();
  Vitrine.ligarDetalhe();
  RetornoPagamento.aoVoltar();

  // Tempo e mar e a métrica de visita esperam a página terminar de carregar:
  // no 4G, a foto da abertura chega primeiro. A faixa já reserva o espaço.
  const depoisDeCarregar = () => { Clima.carregar(false); evento("visita"); };
  if (document.readyState === "complete") depoisDeCarregar();
  else window.addEventListener("load", depoisDeCarregar, { once: true });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
else iniciar();

/* Cartão de passeio (17/11/2026, pedido do cliente): clicar em qualquer parte do cartão abre a página do passeio.
   Botões e links de dentro (Reservar, WhatsApp, setas da galeria) continuam fazendo o que fazem; texto selecionado
   não navega. O cartão também tem um link .sr para quem usa teclado ou leitor de tela. */
document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const card = e.target.closest(".card-passeio[data-href]");
  if (!card || e.target.closest("a, button, input, select, textarea, label, summary")) return;
  if (window.getSelection && String(window.getSelection()) !== "") return;
  navegar(card.dataset.href);
});

/* WhatsApp flutuante na home (17/11/2026, pedido do cliente): escondido no começo da página, para o visitante
   conhecer o site antes; aparece quando os cartões dos passeios chegam à tela. O CSS só esconde na rota "inicio". */
(function () {
  const raiz = document.documentElement;
  const atualizar = () => {
    const cartoes = document.getElementById("mais-procurados");
    const r = cartoes ? cartoes.getBoundingClientRect() : null;
    raiz.classList.toggle("wa-liberado", !r || r.height === 0 || r.top < window.innerHeight * 0.6);
  };
  // Direto no evento (uma medida só, barata): com requestAnimationFrame a conta parava em aba de fundo.
  const agendar = atualizar;
  window.addEventListener("scroll", agendar, { passive: true });
  window.addEventListener("resize", agendar);
  window.addEventListener("popstate", agendar);
  document.addEventListener("click", () => setTimeout(agendar, 60));
  atualizar();
})();
