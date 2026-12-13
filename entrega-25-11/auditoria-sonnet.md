# Auditoria do site Trindade Adventure — 25/11/2026 (somente leitura)

Escopo: acessibilidade (WCAG 2.1 AA), SEO e operação. Código em `site/` (branch `feat/pousadas-parceiro-qr`, commit 914c469) e site no ar em https://trindadeadventury.com.br. Conferi que os arquivos estáticos do ar (`app.min.js`, `estilo.min.css`, `boot.js`, `motion.js`, `sitemap.xml`, `robots.txt`) são idênticos aos do repositório (hash SHA-256), então o que está no código é o que está no ar. Nada foi publicado, alterado, enviado ou cobrado. Só GET no site oficial e leitura de código. Na página de reserva apenas cliquei em data e horário para testar o teclado (isso só consulta disponibilidade, não cria reserva).

## Resumo (em linguagem simples)

O site está sólido na base: páginas com título e descrição próprios, 404 de verdade, sitemap correto (todos os 182 links e imagens internas da home respondem), cabeçalhos de segurança bons, cache bem pensado e painel de admin protegido pelo Cloudflare Access. Os problemas mais sérios estão no **fim do caminho de compra** e na **acessibilidade do formulário**:

1. Quem usa teclado ou leitor de tela **perde o foco toda vez que escolhe data ou horário** (testei no ar), e a tela de "pagamento confirmado" não é anunciada.
2. Quem paga o **Pix pelo celular** e volta do app do banco com a aba recarregada **não vê mais o código da reserva**: nada guarda ou retoma o pagamento, e o site não manda e-mail.
3. **Ninguém é avisado** quando um pagamento entra, ou quando entra sem vaga/sem casar com a reserva; só aparece em logs que ninguém lê.
4. A **política de privacidade não fala de CPF, Asaas nem pagamento** (o CPF agora é coletado).
5. O **vídeo de abertura** toca ~25 s sem botão de pausa à mão e esconde o título nesse tempo.
6. O endereço **www não existe** e o `pages.dev` não redireciona para o domínio oficial.

Tudo isso é corrigível sem mexer na arquitetura. Total: 32 achados (1 Crítico, 6 Altos, 13 Médios, 12 Baixos). Números de linha com "~" são aproximados.

## Tabela de achados

| ID | Gravidade | Área | Título curto |
|---|---|---|---|
| F01 | Crítico | Acessibilidade | Foco some ao escolher data/horário/plano na reserva (teclado e leitor de tela) |
| F02 | Alto | Pagamento / Operação | Pix no celular: voltar do banco com a aba recarregada perde a confirmação e o código |
| F03 | Alto | Acessibilidade | Tela do Pix e "Reserva paga" não recebem foco nem são anunciadas |
| F04 | Alto | Operação | Ninguém é avisado de pagamento novo, "pago sem vaga" ou webhook que não casa |
| F05 | Alto | Legal / Privacidade | Política de Privacidade e Termos não citam CPF, Asaas, Turnstile |
| F06 | Alto | Acessibilidade | Vídeo de abertura: 25 s sem pausa próxima e título invisível durante o vídeo |
| F07 | Alto | Operação / SEO | `www` sem DNS e `pages.dev` não redireciona |
| F08 | Médio | Acessibilidade | Erros de data/horário e de pagamento: sem foco, sem anúncio, aviso some em 3 s |
| F09 | Médio | Acessibilidade | Troca de página (SPA) sem anúncio nem foco |
| F10 | Médio | Acessibilidade | Botão de envio desativado sem explicar o motivo |
| F11 | Médio | Acessibilidade | Borda dos campos com contraste ~1,9:1 (mínimo 3:1) |
| F12 | Médio | Performance / SEO | Duas imagens pré-carregadas que a página nunca usa |
| F13 | Médio | Performance | Galeria dos cartões baixa foto de 800 KB em tablet/notebook pequeno |
| F14 | Médio | Segurança | CSP ainda só "observando" e relatórios só vão para o console |
| F15 | Médio | Operação / Cache | Cloudflare guarda por 4 h o 404 de arquivo que falta |
| F16 | Médio | SEO | Cada URL entrega ~200 KB com o texto de todas as páginas escondido |
| F17 | Médio | SEO | Título/descrição de `/reservar` e da home desatualizados |
| F18 | Médio | Operação | Worker intercepta todos os arquivos (cota, memória do vídeo); plano não verificado |
| F19 | Médio | Operação | Cadastro por senha do painel fica atrás do Access; só 1 e-mail autorizado |
| F20 | Médio | Operação | Backup do banco D1 não documentado/não verificado |
| F21 | Baixo | Acessibilidade | Botão "Atualizar" do clima perde o foco; faixa do clima é `aria-live` inteira |
| F22 | Baixo | Acessibilidade | QR code do Pix e botão "Copiar" com nomes pouco úteis |
| F23 | Baixo | Acessibilidade | 62 links abrem em nova aba sem aviso; vários "WhatsApp" iguais; alvos pequenos |
| F24 | Baixo | Acessibilidade | Medição de contraste antiga é do tema claro, que não existe mais |
| F25 | Baixo | Acessibilidade | Abas de `/parceiro` sem painel/setas (não verificado a fundo) |
| F26 | Baixo | SEO | Imagem de compartilhamento do Essencial é 495×484 e outras páginas usam a capa genérica |
| F27 | Baixo | SEO | JSON-LD: faixa de preço incoerente, FAQ sem efeito, sempre "em estoque" |
| F28 | Baixo | SEO | Sitemap com datas velhas; sem versão em inglês |
| F29 | Baixo | SEO | E-mails escondidos pelo Cloudflare (ofuscação) |
| F30 | Baixo | Privacidade/Perf. | Fonte Archivo vem do Google e cookies/RUM do Cloudflare não são citados |
| F31 | Baixo | Operação | `manifest.json` e `404.html` de reserva com cores/CSS velhos |
| F32 | Baixo | Operação | Dependências externas: o que acontece se cair (Turnstile, Asaas, clima, mapa) |

---

## Achados em detalhe

### F01 — Crítico — Foco some ao escolher data, horário ou passeio (reserva)
- **O que é:** na página `/reservar`, cada clique em data ou horário refaz a lista inteira (`innerHTML`) e o botão que estava com foco deixa de existir. O foco cai no `<body>`.
- **Evidência (teste no site no ar):** foquei o 3º botão de data e cliquei: `document.activeElement` virou `BODY` e o botão não estava mais na página (`isConnected:false`). Igual com o botão de horário. Código: `app.js` linhas 2037 e 2041-2045 chamam `desenharDatas()`/`desenharHorarios()`, que fazem `alvo.innerHTML = ...` (linhas 1084, 1102, ~1168). Só a escolha do passeio devolve o foco (linha 2032).
- **Por que importa:** quem navega por Tab ou leitor de tela volta ao topo da página a cada data e a cada horário (duas vezes por reserva), tendo que atravessar menu e cabeçalho de novo. Na prática, quase impede reservar sem mouse. Falha WCAG 2.4.3 (ordem do foco) e 3.2.2.
- **Como corrigir:** depois de redesenhar, devolver o foco ao botão equivalente (ex.: `alvo.querySelector('[data-data="..."]').focus({preventScroll:true})`) ou, melhor, atualizar `aria-pressed` e classes nos botões existentes em vez de recriá-los.

### F02 — Alto — Pix no celular: aba recarregada perde a confirmação e o código
- **O que é:** a tela do Pix só existe na memória da página. Nada coloca `?pagamento=<ref>` no endereço (`mostrarPix`, `app.js` ~1810-1860 não chama `history.replaceState`), e `RetornoPagamento.aoVoltar()` (linha 1784, chamada na 2775) só retoma quando esse parâmetro existe. O Asaas é criado com `notificationDisabled: true` (`_worker.js` 2208), então o cliente também não recebe e-mail. A mensagem "Reserva paga" e o código só aparecem se a mesma aba continuar viva.
- **Por que importa:** o fluxo típico é copiar o código, abrir o app do banco, pagar e voltar. Navegadores de celular costumam descartar/recarregar a aba nesse intervalo. O cliente pagou, a reserva fica confirmada no banco, mas ele vê o formulário vazio, sem código, e pode pagar de novo ou ligar reclamando. O código é prometido "logo depois do pagamento" (FAQ e termos).
- **Como corrigir:** (1) assim que o Pix for criado, gravar `ref` na URL (`/reservar?pagamento=<ref>`) e no `localStorage`; ao abrir `/reservar` com ref guardada, retomar o acompanhamento. (2) Mandar um comprovante por e-mail (se houver e-mail) ou WhatsApp pelo servidor. (3) Opcional: botão "Já paguei, ver minha reserva" que pede código/telefone.

### F03 — Alto — Tela do Pix e "Reserva paga" sem foco nem anúncio
- **O que é:** ao enviar, o formulário é escondido (`$("#formReserva").hidden = true`) e o conteúdo novo entra em `#reservaFeita`, que não tem `aria-live` nem recebe foco (só rola até ele). O único `role="status"` (`#pixEstado`, linha 1822) nasce já com texto e some quando a tela é trocada por "Reserva paga e confirmada" (`RetornoPagamento.desenhar`, `alvo.innerHTML = ...`, ~1766). Já a confirmação via WhatsApp foca o botão (linha 1908), mostrando que o padrão é conhecido.
- **Por que importa:** usuário de leitor de tela clica em "Concluir reserva e pagar", o foco some, nada é lido; depois de pagar, a mudança para "Reserva paga e confirmada" também fica muda. Ele não sabe se deu certo nem tem acesso ao código. Falha 4.1.3 (mensagens de status) e 2.4.3.
- **Como corrigir:** dar `tabindex="-1"` ao título (`h2`) de cada estado e chamar `.focus()` nele; envolver `#reservaFeita` em `aria-live="polite"` fixo (a região precisa existir antes do texto mudar); manter `pixEstado` como região fixa e só trocar o texto.

### F04 — Alto — Ninguém é avisado de pagamento novo nem de falha silenciosa
- **O que é:** não há envio de e-mail/WhatsApp/aviso para a equipe quando uma reserva é paga (nenhum `fetch` de saída além do Asaas e do Turnstile: `_worker.js` linhas 1135, 2177, 2626 e 363). Os casos de problema só vão para o console do Worker: `pago_sem_vaga` ("a equipe precisa resolver", linha ~2467), webhook "sem cobrança conhecida" e "valor não confere" (linhas 2421-2422, só `console.warn`). A tarefa agendada hoje não faz nada (`executarTarefasPagamento` devolve zeros, linha 2544).
- **Por que importa:** se o Asaas confirmar um Pix cujo valor ou referência não casa, o dinheiro entra, a reserva não é confirmada, o cliente vê "aguardando" por 40 min e depois "pagamento não concluído", e a equipe só descobriria olhando o Asaas. Logs de Worker não ficam guardados a menos que "Workers Logs/Observability" esteja ligado (não verificado).
- **Como corrigir:** (a) ligar Workers Logs e criar alerta; (b) gravar essas ocorrências numa tabela do D1 e mostrá-las no painel (aba "Pagamentos a resolver"); (c) enviar aviso de nova reserva paga para a equipe (e-mail pelo Cloudflare Email Service ou mensagem); (d) conferir diariamente no Asaas os recebimentos sem reserva.

### F05 — Alto — Privacidade e Termos não citam CPF, Asaas, Turnstile
- **O que é:** a seção Política de Privacidade (atualizada em 31/out/2026, `index.html` ~1680-1730) lista os dados coletados e os terceiros (Google Fonts, Open-Meteo, OpenStreetMap), mas **não menciona CPF, pagamento, Asaas nem o desafio Cloudflare Turnstile**. Conferi na página no ar: a seção não contém "CPF", "Asaas", "cartão" nem "Turnstile". O texto ainda diz "Compartilhamos o mínimo necessário" sem nomear o processador de pagamento. O CPF é enviado ao Asaas para criar o cliente (`_worker.js` 2203-2212); o código não o grava no D1 (não vi coluna de CPF), o que é bom, mas precisa constar.
- **Por que importa:** a LGPD exige informar finalidade, compartilhamento e base legal; CPF é dado pessoal. Risco jurídico e de confiança; também é o que o cliente lê antes de digitar o CPF.
- **Como corrigir:** acrescentar na política: coleta do CPF só para emitir o Pix; compartilhado com o Asaas (instituição de pagamento); não armazenado pelo site (se confirmado); dados de cartão tratados só pelo Asaas; Turnstile (Cloudflare) para barrar robôs; reembolso e prazos. Atualizar a data. Texto jurídico deve ser revisado por quem responde pela empresa.

### F06 — Alto — Vídeo de abertura sem pausa e com título invisível
- **O que é:** na home, para quem não pediu movimento reduzido e não está em economia de dados, `boot-inline` (index.html linha 233) liga `abertura-tocando`; o vídeo (trecho de ~25 s, comentário em `index.html` ~461) toca sozinho e o CSS deixa título e texto da abertura com `opacity:0` durante o vídeo (`estilo.css` 1244-1246, com trava de 34 s). O `<video>` é `aria-hidden` e sem controles. O botão "Pausar animações" fica no **rodapé** (`index.html` 1901) e só mexe no `data-motion` (nem `boot.js` nem o `btnMovimento` de `motion.js` pausam o vídeo). O vídeo também começa a baixar 3,5 MB (desktop) ou 2,2 MB (retrato) com `preload="auto"` (`boot.js`).
- **Por que importa:** WCAG 2.2.2 (A): movimento que começa sozinho e dura mais de 5 s precisa de mecanismo de pausa. Visitante com vestibular/atenção sensível, quem lê devagar, e quem usa só teclado não têm como parar. O título (`h1`) fica invisível por ~25 s para quem vê, e o dado móvel de quem está em 4G é gasto antes de qualquer interação. O respeito ao `prefers-reduced-motion` e `saveData/2g` está correto e merece ser mantido.
- **Como corrigir:** botão visível "Pular/Pausar vídeo" no canto da abertura (funciona com teclado e foco); mostrar o título desde o início, sobre o vídeo (a legibilidade já tem gradiente); fazer o botão do rodapé e a pausa do sistema também pausarem o `<video>`; considerar `preload="metadata"` no celular ou encurtar a abertura para ≤ 5 s.

### F07 — Alto — `www` sem DNS; `pages.dev` sem redirecionamento
- **O que é:** `dig www.trindadeadventury.com.br` não devolve nada e `curl https://www.trindadeadventury.com.br/` não conecta (código 000). `https://trindade-adventure.pages.dev/` responde 200 com o site inteiro (a variável `REDIRECIONAR_PARA_DOMINIO` não está ligada: `_worker.js` linhas ~130-135). O plano está escrito em `docs/dns-www.md`, mas não foi aplicado. `http://` → `https://` já redireciona (301).
- **Por que importa:** quem digita ou recebe link com `www.` vê erro; o site fica acessível por dois endereços (o canonical aponta para o certo, mas a divisão de links/compartilhamentos e de reputação persiste). Os cookies/Pix não são afetados.
- **Como corrigir:** seguir `docs/dns-www.md` (CNAME `www` proxied + Redirect Rule 301 preservando caminho e query) e ligar `REDIRECIONAR_PARA_DOMINIO=1` no Pages. Confirmar que o domínio personalizado está estável antes (a variável redireciona o pages.dev também; previews continuam livres).

### F08 — Médio — Erros de data/horário e de pagamento: sem foco, sem anúncio, somem em 3 s
- **Evidências:** (a) `validar()` aponta o primeiro problema; para data e horário o alvo é `#errData` (um `<p>` sem `tabindex`) ou `#listaHorarios` (`tabindex` inexistente: confirmado no ar, `getAttribute('tabindex')` = null), então `.focus()` não faz nada (`app.js` 1421-1436 e 2105-2106). (b) Os erros de rede/pagamento mais importantes ("Não conseguimos verificar o envio agora…", "Não deu para abrir o pagamento agora…", "Esse horário acabou de lotar") usam `torrada()` (`app.js` 210-218): `role="status"` criado já com o texto e removido após 3 s. (c) Campos com `.err` ficam dentro do `<label>` (entram no nome acessível) e têm `aria-invalid`, o que é razoável, mas não há `aria-describedby` nem `role="alert"`.
- **Por que importa:** mensagem que some em 3 s (WCAG 2.2.1) e que talvez nem seja lida por leitor de tela (região inserida já preenchida costuma não ser anunciada) deixa a pessoa sem saber por que o pagamento não abriu. Falha 3.3.1 e 4.1.3.
- **Como corrigir:** região `aria-live` fixa no HTML para avisos importantes (não remover em 3 s; botão "Fechar"); dar `tabindex="-1"` a `#errData`, `#errHora` e `#listaHorarios` e focar; `aria-describedby` do campo para seu `.err`; mover o texto do erro para fora do `<label>` ou manter, mas padronizar.

### F09 — Médio — Troca de página (SPA) sem anúncio nem foco
- **Evidência:** `aplicarRota` (`app.js` 596-645) troca as seções com `hidden`, atualiza `document.title` (linha 497) e rola ao topo, mas não move o foco para o `h1` nem anuncia a mudança. O foco permanece no link clicado.
- **Por que importa:** quem usa leitor de tela clica em "Reservar" e não ouve nada; não sabe que a página mudou. Falha 4.1.3 / 2.4.3 em todo o site.
- **Como corrigir:** após a troca, focar o `h1` da seção (com `tabindex="-1"`) ou atualizar uma região `aria-live` com o novo título. Evitar fazer isso no carregamento inicial.

### F10 — Médio — Botão de envio desativado sem motivo
- **Evidência:** `atualizarBotaoEnvio()` (`app.js` 1930-1937) deixa `#btnEnviarReserva` e `#btnEnviarBarra` com `disabled` até marcar os termos. Confirmado no ar (`submitDisabled:true`). O botão nada diz sobre o motivo e a mensagem `errAceite` nunca aparece por esse caminho (o envio não dispara). Enter dentro de um campo também não envia.
- **Por que importa:** o leitor de tela anuncia "botão, indisponível", sem causa; quem não percebe a caixinha lá embaixo fica preso. Falha 3.3.2/3.3.1.
- **Como corrigir:** deixar o botão sempre ativo e, no envio sem aceite, mostrar o erro e focar a caixa; ou ligar o botão ao texto "Marque os termos para continuar" via `aria-describedby`.

### F11 — Médio — Contraste das bordas dos campos
- **Evidência (no ar):** borda dos campos `rgba(255,255,255,.22)` sobre fundo `rgba(0,0,0,.24)` em cima de `#0F1613` dá uma cor efetiva próxima de #414543 contra um fundo de ~#0B100E: **cerca de 1,9:1** (meu cálculo). Bordas dos cartões `.11` ≈ 1,35:1. O texto passa bem: rodei uma medição na `/reservar` e **nenhum texto abaixo de 4,5:1** (1.092 trechos, ignorando textos sobre foto/vídeo, que não medi).
- **Por que importa:** WCAG 1.4.11 pede 3:1 para o limite de campos de formulário e controles. Para quem tem baixa visão é difícil achar onde digitar.
- **Como corrigir:** subir a borda dos campos/seletores/opções para algo como `rgb(255 255 255 / .5)` (≥ 3:1) ou usar fundo mais claro; manter o brilho decorativo nos cartões (sem função).

### F12 — Médio — Pré-carregamento de imagens que ninguém usa
- **Evidência:** `index.html` 249-250 pré-carregam `hero-cachadaco-retrato-*.webp` e `hero-cachadaco-*.webp` com `fetchpriority="high"`. Essas imagens não aparecem em nenhum lugar do HTML, CSS ou JS (`grep`: só nas duas linhas). A foto real da abertura é `abertura-t3-fim-1920.webp`. No ar, o `hero-cachadaco-1600.webp` (103 KB) foi baixado como `link` com prioridade alta.
- **Por que importa:** disputa banda com o que realmente pinta o topo e gera aviso no console; custa dado do cliente.
- **Como corrigir:** trocar os dois `preload` para as imagens que o hero usa (ou remover). Hoje o LCP medido no navegador foi o vídeo (1,65 s, com cache); sem cache, não medi.

### F13 — Médio — Galeria dos cartões baixa imagem enorme em 761–1024 px
- **Evidência:** `sizes="… (max-width: 1024px) 93vw, 338px"` nas fotos dos cartões da home (ex.: `index.html` 441, 448, 830). Em 1024 px a imagem aparece com 338 px de largura, mas o navegador calcula 93vw × DPR 2 e escolhe a versão de 1920 px. Medi no ar: `drone-meio-0913-1920.jpg` 809 KB e `video-praia-enseada-1920.jpg` 402 KB carregados para uma imagem de 338 px.
- **Por que importa:** 1,2 MB de fotos a mais na home em tablet e notebooks pequenos; piora o carregamento.
- **Como corrigir:** `sizes` correto para cada faixa (ex.: 3 colunas ≈ `33vw` entre 761 e 1024 px) e conferir o ponto de quebra da grade.

### F14 — Médio — CSP ainda em modo "só observar"
- **Evidência:** o ar envia `content-security-policy-report-only` (não `content-security-policy`) com `report-uri /api/csp-report`; os relatórios vão para `console.log("[csp]")` (`_worker.js` 3275-3278). Conferi: os hashes dos scripts/estilos inline batem com o HTML servido (home, reservar, boat, contato, 404) e não há atributos `style=""` nem `on*=`. A política parece pronta para valer.
- **Por que importa:** sem aplicar, não bloqueia script injetado. Sem alguém lendo os logs, o modo observação não serve para decidir.
- **Como corrigir:** ligar Workers Logs, verificar uns dias sem violação (inclusive nas telas do Pix, Turnstile e mapa), e trocar o cabeçalho para `Content-Security-Policy`. Manter `style-src-attr 'none'` só se nenhum código criar `style=""` por atributo.

### F15 — Médio — 404 de arquivo é guardado 4 horas pelo Cloudflare
- **Evidência:** `curl -D - https://trindadeadventury.com.br/assets/nao-existe.webp` → `404`, `cache-control: max-age=14400`, `cf-cache-status: EXPIRED`. O código manda `no-cache` (`_worker.js` `arquivoNaoEncontrado`, linhas 546-554; `_headers` também). `robots.txt` aparece com 14400 em vez dos 3600 do `_headers`. Ou seja, há uma regra de cache/TTL do navegador no painel do Cloudflare (zona) sobrescrevendo.
- **Por que importa:** o comentário do `_headers` conta que um erro assim já custou um ano de foto errada. Se um deploy sair sem uma foto, o 404 fica preso por 4 h no navegador e na borda mesmo depois de corrigir.
- **Como corrigir:** no Cloudflare → Caching → Configuration: "Browser Cache TTL = Respect Existing Headers"; revisar Cache Rules/Page Rules para `.webp/.txt`. Depois de cada deploy, "Purge Everything" se algo faltou.

### F16 — Médio — Cada URL traz ~200 KB com todas as páginas
- **Evidência:** todas as rotas respondem entre 198 e 212 KB (home 207.826, `/historia` 199.263, 404 199.581 bytes); `h2` contados: 70 em qualquer rota. O texto de todas as seções vem em cada página, com `hidden`. O `audit/LEIA-ME.md` já cita "P1.1 (rotas fora do index.html)" como pendente. Com Brotli o HTML trafega ~40 KB (medido).
- **Por que importa:** o Google costuma dar pouco peso a conteúdo escondido, então o risco é diluir/duplicar sinais (a mesma FAQ e os mesmos textos em 17 URLs) e não ranquear a página certa; também aumenta o trabalho do navegador e do Worker.
- **Como corrigir:** o worker pode remover (no `HTMLRewriter`) as seções que não são da rota atual antes de entregar, mantendo o `index.html` único como fonte. O app.js teria de buscar as demais ao navegar (ou manter, pois já monta pelo cliente).

### F17 — Médio — Descrições desatualizadas
- **Evidência (no ar):** `/reservar` → `description`: "envie o pedido de reserva pelo WhatsApp. A vaga é confirmada pela equipe", mas hoje o pagamento é pelo site, e o `<title>` da rota continua certo. A home diz "hospedagens", e o site não vende hospedagem (só voucher em pousadas parceiras). Fonte: tabela `site-config`, `index.html` linhas 58-220.
- **Por que importa:** é o texto que aparece no Google e no WhatsApp; cria expectativa errada.
- **Como corrigir:** reescrever as duas descrições (ex.: "Escolha passeio, data e horário e pague por Pix ou cartão. Reserva confirmada na hora.").

### F18 — Médio — O Worker responde a todos os arquivos
- **Evidência:** não existe `_routes.json` em `site/`; no ar, até `/assets/*.webp` e o `.mp4` passam pelo Worker (`servirArquivo`, `_worker.js` 480-505). O vídeo é lido inteiro em memória a cada pedido com Range (`pedacoDoVideo`, `await r.arrayBuffer()`, ~3,5 MB).
- **Por que importa:** no plano Free do Pages, o limite é 100 mil requisições por dia contando assets quando o Worker os intercepta; uma visita faz 25+ pedidos (medi 26 recursos, 1,2 MB, na home), então ~3 a 4 mil visitas/dia esgotariam a cota. **Plano atual: não verificado.** No plano pago o risco é só custo/memória.
- **Como corrigir:** `_routes.json` incluindo só `/api/*`, as rotas de página e `/admin*`, excluindo `/assets/*`, `/vendor/*`, `*.js`, `*.css`; manter o Worker apenas para `.mp4` se o Range for mesmo necessário (testar se o Pages já responde 206).

### F19 — Médio — Duas "portas" do painel; só uma funciona
- **Evidência:** o código tem login por senha (`/admin/entrar`, `ADMIN_SENHA_HASH`, `SESSAO_SEGREDO`), mas no ar `/admin`, `/admin/entrar`, `/admin-entrar` e `/api/admin/*` respondem `302` para `cold-smoke-c7c6.cloudflareaccess.com`: o Cloudflare Access cobre tudo que começa com `/admin` antes de chegar ao Worker. O LEIA-ME diz que só um e-mail (do Lucas) está autorizado.
- **Por que importa:** se a senha foi configurada para dar acesso a outras pessoas, hoje ela não funciona (o Access barra antes); e o acesso depende de uma única conta. Boa notícia: nenhum caminho do painel ficou aberto (testei só GET, sem tentar entrar).
- **Como corrigir:** decidir uma só: ou excluir `/admin/entrar`, `/admin-entrar*` e `/api/painel/*` da regra do Access (aí a senha vale e precisa de proteção de força bruta, que existe: 6 por 15 min) ou remover o login por senha. Incluir um segundo e-mail de emergência no Access.

### F20 — Médio — Backup do banco
- **Evidência:** nenhum documento do repositório (`LEIA-ME.md`, `docs/`, `entrega-24-11/`) fala de backup/exportação do D1; as reservas e pagamentos moram só lá.
- **Por que importa:** perda ou erro de migração apaga reservas pagas. O D1 tem "Time Travel" automático (restauração para qualquer minuto dos últimos 30 dias em plano pago, menos no Free); isso **não foi verificado** aqui.
- **Como corrigir:** confirmar o plano/Time Travel; e programar exportação semanal (`wrangler d1 export`) para um lugar fora do Cloudflare; anotar o procedimento de restauração.

### F21 — Baixo — Faixa do clima
- `pintar()` (`app.js` 1003-1010) recria o `innerHTML` de `#climaBar` (que tem `aria-live="polite"`), então o botão "Atualizar/Tentar de novo" perde o foco ao ser acionado e a faixa inteira é relida a cada atualização. Corrigir: atualizar só o texto e devolver o foco; `aria-live` só na parte que muda.

### F22 — Baixo — QR code e botão "Copiar"
- O QR tem `alt="QR code do Pix"` (`app.js` 1815), mas a alternativa para quem não enxerga é o código copia e cola logo abaixo; o alt deveria dizer isso ("QR code do Pix. O mesmo pagamento está no código copia e cola abaixo."). O botão `Copiar` anuncia só "Copiar"; usar `aria-label="Copiar código Pix"`. O aviso "Código Pix copiado" é o `torrada` (3 s). Em celular, o QR do próprio aparelho é inútil: considerar esconder o QR em telas estreitas.

### F23 — Baixo — Links e alvos de toque
- 62 links `target="_blank"` (por exemplo os botões "WhatsApp" dos cartões, `index.html` 533, 573, 610) sem aviso de "abre em nova aba" (só 3 trechos mencionam isso); vários links com nome idêntico "WhatsApp" fora de contexto. Alvos: links da lista de rodapé têm 16 px de altura; botão "Atualizar" 51×24; botão "Termos do Passeio" 123×23; caixas de seleção 18–20 px (clicáveis também pelo rótulo). WCAG 2.1 AA não exige 44 px, mas a 2.2 pede 24×24. Corrigir com um texto escondido "(abre em nova aba)" e mais espaço nos links do rodapé.

### F24 — Baixo — Medição de contraste do passado mede o tema errado
- `ta_contraste.json` (raiz) tem `"scheme": "light"` com 0 falhas, mas desde 09/11 o site só tem o tema escuro (`estilo.css` 66-86 e `#btnTema{display:none}`). Também há CSS do tema claro ainda no arquivo. Medições futuras devem usar o escuro; texto sobre foto/vídeo (títulos da abertura) deve ser medido à mão.

### F25 — Baixo — Abas de `/parceiro`
- `parceiro.html` 21-23: `role="tablist"` com duas abas que apontam para o mesmo `aria-controls` e sem `role="tabpanel"`; a segunda tem `tabindex="-1"`. Não conferi se `parceiro.js` trata as setas; **não verificado a fundo**. Página é `noindex` e de uso restrito.

### F26 — Baixo — Imagens de compartilhamento
- `og-essencial-cachadaco.jpg` tem 495×484 (abaixo do mínimo recomendado de 600×315 do Facebook/WhatsApp para cartão grande); `og-boat-galhetas.jpg` 720×494. Mamanguá, Saco Bravo, Juatinga, pescaria, pousadas, história, reservar e contato usam a capa genérica `og-capa-mirante.jpg` (1200×630 OK). Criar 1200×630 por passeio.

### F27 — Baixo — JSON-LD
- Estrutura válida (TravelAgency com `@id`, TouristTrip, BreadcrumbList, FAQPage em `/contato`) e coerente com os preços visíveis (80/150/400/200; Juatinga 460–750). Ajustes: `priceRange: "R$ 80 - R$ 400"` não cobre Mamanguá/Saco Bravo/Juatinga (R$ 460–750) nem a pescaria (R$ 500); `availability: InStock` é sempre fixo; FAQPage não gera mais destaque no Google para este tipo de site (o conteúdo é útil de qualquer forma); falta `openingHoursSpecification`; `Offer` do TravelAgency sem `itemOffered`. Sem `aggregateRating`: correto, pois `dados/avaliacoes.json` está vazio (`[]`).

### F28 — Baixo — Sitemap e idioma
- `sitemap.xml` tem as 17 URLs corretas (todas 200; `/cameras` fica fora e é `noindex`), mas `lastmod` de 05/out em páginas alteradas depois, e `changefreq/priority` são ignorados pelo Google. Não há `hreflang` e nem versão em inglês (turistas estrangeiros em Paraty): oportunidade, não erro.

### F29 — Baixo — Ofuscação de e-mail do Cloudflare
- O HTML no ar troca os e-mails por `/cdn-cgi/l/email-protection#…` e `data-cfemail` (5 ocorrências de `contato@` em `index.html`; `p_contato.html` mostra 4). Sem JavaScript aparece "[email protected]"; robôs e Google não leem o e-mail. Desligar "Email Address Obfuscation" no Cloudflare (Scrape Shield) se quiser o e-mail legível.

### F30 — Baixo — Google Fonts e RUM
- A fonte Archivo vem de `fonts.googleapis.com` (a Oswald dos títulos já é própria): chamada extra de terceiros e dados do visitante indo ao Google; a política cita isso. Hospedar a Archivo no próprio site elimina o caso. Além disso, o ar envia `/cdn-cgi/rum` (medição de desempenho do Cloudflare, sem cookie); a política diz "sem analytics de terceiros", então vale uma frase.

### F31 — Baixo — Arquivos de apoio velhos
- `manifest.json`: `theme_color #0d6b38` e `background_color #f4f0e6` (claro), mas a página usa `#0F1613` (escuro); `display: "browser"`. `404.html` carrega `/estilo.css?v=20261006-vidro` (versão antiga) e Google Fonts; só aparece se o Worker falhar. Ajustar cores e o `?v=`.

### F32 — Baixo — E se algo cair?
| Serviço | O que acontece hoje | Evidência |
|---|---|---|
| Asaas fora | "Não deu para abrir o pagamento agora…" (toast de 3 s); a vaga pendente é cancelada e **não** cai no WhatsApp com código | `app.js` 2237-2247 |
| Turnstile bloqueado/fora (inclusive por bloqueador de anúncio) | pagamento por site fica 503 "Verificação indisponível"; só dá para falar pelo WhatsApp | `_worker.js` 340-377 |
| D1 fora | API responde 503; no front, reserva simples cai para WhatsApp, pagamento não | `_worker.js` 156-160 |
| Open-Meteo fora | faixa mostra "tempo e mar indisponíveis" com botão; reserva não depende | `app.js` 1021-1026 |
| OpenStreetMap fora | mapa sem azulejos; o app mostra a lista de pontos se Leaflet faltar | `app.js` 2388+ |
| Worker com erro ao montar página | cai no arquivo estático (menos o painel, que dá 403) | `_worker.js` 156-165 |

## O que precisa estar configurado para o site rodar (checklist)

**Cloudflare Pages (projeto de produção)**
- [ ] Binding D1 chamado `DB` no ambiente **Production** (não só no Preview). Migrações `migracoes/0001`–`0006` aplicadas (o código também cria algumas tabelas sozinho).
- [ ] Segredos: `ADMIN_SENHA_HASH`, `SESSAO_SEGREDO`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`, `TURNSTILE_SECRET` (a chave secreta de produção, não a de teste).
- [ ] Variáveis: `PAGAMENTO_ONLINE=1`; `ASAAS_API_URL=https://api.asaas.com` (sem ela o código cai no **sandbox**: `ASAAS_API_PADRAO`, `_worker.js` 2002); `ACCESS_AUD`; `TURNSTILE_SITEKEY` (no ar a chave pública é a de produção `0x4AAAAAA…`, correta).
- [ ] Opcionais que hoje não estão: `REDIRECIONAR_PARA_DOMINIO=1` (F07), `ORIGENS_PERMITIDAS` (o padrão já cobre o domínio e o `pages.dev`), `TURNSTILE_HOSTNAMES`, `TAREFAS_TOKEN` (não é necessário: a tarefa agendada não faz nada hoje).
- [ ] Sem cron: nenhuma tarefa agendada é necessária; o vencimento de Pix é tratado nas consultas.
- [ ] Workers Logs/Observability ligado e alguém avisado (F04, F14).
- [ ] Confirmar o plano (Free ou pago) por causa da cota de requisições (F18).

**Cloudflare (zona/domínio)**
- [ ] DNS: registro `www` (CNAME, proxied) + Redirect Rule 301 para o domínio oficial (F07). `trindadeadventury.com.br` já aponta (IPs 104.21.44.66 e 172.67.196.114), HTTPS ok, HSTS 1 ano, `http→https` 301.
- [ ] Cache: "Browser Cache TTL = Respect Existing Headers" (F15).
- [ ] Scrape Shield: decidir sobre ofuscação de e-mails (F29).
- [ ] Access: app cobrindo `/admin*` e `/api/admin/*` (já funcionando); definir política de segundo e-mail (F19). DMARC `p=reject` e SPF presentes; e-mail só recebe (Email Routing).
- [ ] D1: Time Travel e exportação periódica (F20).

**Asaas (produção)**
- [ ] Webhook cadastrado em `https://trindadeadventury.com.br/api/asaas/webhook` com o token igual a `ASAAS_WEBHOOK_TOKEN`, fila ativa (o Asaas pausa a fila após falhas seguidas), eventos de cobrança (`PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`) e de checkout (`CHECKOUT_PAID`, `CHECKOUT_EXPIRED`, `CHECKOUT_CANCELED`).
- [ ] Chave Pix cadastrada na conta (necessária para gerar QR de cobrança Pix via API), conta aprovada para cartão e saldo/limite para estornos.
- [ ] Domínio do site no Asaas como domínio autorizado para o retorno do checkout, se a conta exigir (**não verificado**).
- [ ] Rotina diária: conferir recebimentos do Asaas × reservas pagas no painel (F04).

**Cabeçalhos e segurança (resumo do que existe)**
- OK: HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, CSP em observação com hashes certos, rate limit por IP no D1, checagem de Origin, Turnstile no envio, webhook com token, painel sempre `no-store`/`noindex`.
- Pendente: aplicar a CSP (F14).

## O que não consegui verificar
- **Desempenho medido** (Lighthouse/PageSpeed): a API do PageSpeed devolveu 429 (cota). Só tenho a medição de 16/nov (`audit/LEIA-ME.md`, anterior ao vídeo) e uma leitura única no navegador (LCP 1,65 s, 1,2 MB em 26 recursos, com cache quente). CLS e TBT atuais não medidos.
- **Contraste de texto sobre foto/vídeo** (título da abertura, setas das galerias): minha medição só cobre texto sobre fundo liso/semitransparente.
- **Leitor de tela real** (VoiceOver/NVDA/TalkBack) e **zoom 400%/reflow**, **dobrar o tamanho do texto**: não testei; os achados vêm de leitura de código e de testes via script no navegador.
- **Telas após o envio** (Pix, "Reserva paga", cartão): não enviei reserva nem gerei cobrança, conforme combinado; avaliei só pelo código.
- **Painel `/admin`**, `/admin/entrar` e partes protegidas: não entrei; só confirmei o redirecionamento do Access.
- **Plano do Cloudflare** (Free/pago), **Workers Logs ligado**, **valor real de `ASAAS_API_URL`**, **webhook cadastrado no Asaas**, **chave Pix**, **Time Travel do D1**: não há como ver sem acesso ao painel.
- **Turnstile "interaction-only"**: não vi se o desafio visível aparece em lugar acessível quando solicitado.
- **Páginas `/parceiro`, `/painel-parceiro`, `/voucher`**: li o HTML e verifiquei só rótulos básicos; `parceiro.js` não foi auditado.
- **`testar-http`** (36 falhas conhecidas) e demais testes: não rodei, como pedido. Rodei apenas `testes/check-versao.mjs` (leitura): `OK`.
