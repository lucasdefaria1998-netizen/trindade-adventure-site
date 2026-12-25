# Correção pós-bateria 30 agentes — 23/12/2026

Cópia de trabalho: `correcao-testes-2026-12-23/` (produção `38cae0ae`).
**Publicação autorizada pelo usuário em 23/12/2026 às 11:17** ("Publica as correções e paga R$ 10 pro restaurante também").
Diff: `correcao.diff` (escopo `site/`, `harness/`, `migracoes/`, `package.json`, `AGENTS.md`
contra `voucher-qr-2026-12-23/`; fora do escopo: `plaquinhas-parceiros/`, `qr-plaquinha/`,
screenshots de publicação — artefatos que só existem na pasta voucher).
Screenshots: `screenshots-correcao-2026-12-23/` (servidor local com API mockada;
o aviso "tempo e mar indisponíveis" é do mock local, não do site).

## Números (antes → depois)

Nova suíte `harness/testes/testar-correcao-30agentes.mjs` (worker em processo, D1 SQLite
em memória, InfinitePay mockada): **12/45 antes → 45/45 depois**.

| Suíte | Antes | Depois |
|---|---|---|
| `harness/check.mjs` | 97/97 | 97/97 |
| testar-correcao-30agentes (nova) | 12/45 | **45/45** |
| testar-dinheiro-correcoes | 32/32 | 32/32 |
| testar-infinitepay-unit | 16/16 | 16/16 |
| testar-pagamento | 149/150, rerun 150/150 | 149/150, rerun 150/150 (×3) — flaky pré-existente, igual nos dois lados |
| testar-vagas-seguranca-unit | 47/47 | 47/47 |
| testar-parceiro-voucher-correcao-unit | 27/27 | 27/27 |
| testar-indicacao-monitoramento-unit | 19/19 | 19/19 |
| testar-passeios-galhetas-sono-unit | 10/10 | 10/10 |
| testar-pixel | 9/9 | 9/9 |
| testar-textos-voucher | 63/63 | 63/63 |
| testar-origem-campanha | 19/19 | 19/19 |
| testar-acabamentos | não rodou (exige `FERRAMENTAS` com puppeteer-core) | idem |

Minificação refeita e em sincronia: `app.min.js` (terser 5.51.4), `estilo.min.css`
(clean-css 5.6.3, cabeçalho com sha256 da fonte atualizado). `?v=` novos:
`estilo.min.css?v=20261223-correcao30`, `app.min.js?v=20261223-correcao30`,
`boot.js?v=20261223-correcao30`. CSS crítico inline (index + `CSS_CRITICO_ROTA` por rota)
patchado junto e hashes CSP regenerados e conferidos (`testar-vagas-seguranca-unit` valida
hash do admin/404; hashes das rotas recalculados do conteúdo — conferido que o método
reproduz os 12 hashes originais antes da mudança). Hash do script inline do admin
atualizado (`CSP_HASH_ADMIN_SCRIPT`).

## Item a item

1. **FEITO — duplicidade via link substituído detectada e alertada** (`_worker.js`,
   `confirmarInfinitePay`). Segundo pagamento distinto com outra cobrança já `paga`
   (exceto `tipo='saldo'`) vira `status='duplicada'`, `estorno='pendente_manual'`, com
   `pago_em`/`invoice_slug`/`transaction_nsu` gravados e claim atômico; alerta
   `pagamento_duplicado` + e-mail reaproveitados. Mesmo `transaction_nsu` na mesma reserva
   retorna `repetido`, não `replay`. Status do cliente com duplicada + reserva paga = `pago`.
2. **FEITO — estorno de duplicidade não cancela reserva válida + botão no painel.**
   `adminEstornoConcluido`: reserva não cancelada e `quitado`/`sinal_pago` fecha só as
   cobranças `duplicada` pendentes e resolve os alertas, mantendo status/pagamento (409
   específico se não houver duplicidade pendente). `SQL_LISTAR_RESERVAS_COM_PAGAMENTO`
   ganhou `estorno_pendente`; `admin.html` mostra "marcar estorno da duplicidade feito"
   em reserva confirmada com `estorno_pendente > 0`, sem duplicar o fluxo antigo.
3. **FEITO — teto do barqueiro em pagamento tardio/reativação/reagendamento.**
   `cabeNoBarco` + `cabeNoHorario` conferem lotação do barco além do teto global.
   A capacidade vai como parâmetro (`capacidadeDoBarco`, try/catch → 0): o SQL de
   confirmação **não** referencia `parceiros_indicadores` (a primeira versão referenciava
   e derrubou `testar-pagamento` em banco sem a tabela — corrigido e retestado 150/150).
   Sem barqueiro ou sem `barco_capacidade > 0`, não barra (regra atual preservada).
4. **FEITO — manual pendente expira + config validada.** `adminCriarReserva` pendente grava
   `expira_em` pela mesma regra do site (6h ou 12h antes); `adminAtualizarReserva` voltar
   a pendente define prazo novo, sair de pendente limpa. `lerConfig` saneia valor inválido
   já gravado (padrões/ranges); `adminGravarConfig` valida no servidor com 422 (capacidade
   1–200 inteira, slots, saida_apos, cancelamento_h, WhatsApp 12/13 dígitos,
   `retorno_limite`); vazio volta ao padrão. Inputs do painel viraram `type=number` com
   min/max/step. Observação: clicar de novo em "pendente" renova o prazo (comportamento
   do painel, mantido).
5. **FEITO — WhatsApp genérico leva indicação** (`app.js`, `ligarLinksWhatsApp`): anexa
   `Indicacao.linhaWhatsApp()` aos links `[data-wa]` da operação, exceto link com
   `data-wa-numero` (WhatsApp do próprio parceiro) e sem duplicar se já contém
   "Indicação:". Mensagem "Reserva PAGA" também ganhou a linha.
6. **FEITO — `?parceiro=` inválido não apaga atribuição válida.** `Indicacao.capturar`
   valida em `/api/parceiro?codigo=…&validar=1` antes de sobrescrever; 404 preserva a
   anterior; sem anterior grava provisório e remove se o servidor recusar; rede fora
   mantém. `?fonte=parceiro-<código>` de `/p/` grava direto (servidor já validou).
   Servidor: com `validar=1`, parceiro `pendente` responde `{ok,pendente:true}` sem nome
   (indicação de pendente continua gravável com comissão 0); recusado/vaga seguem 404.
   Tradeoff: código inválido provisório pode aparecer na linha do WhatsApp até a validação
   voltar, só quando não havia atribuição válida anterior; o servidor ignora indicação
   inválida na reserva.
7. **FEITO — indicação não some e repara no reenvio.** `registrarIndicacao` retorna boolean,
   só grava se `indicado_por` está vazio (repara falta, nunca troca), e erro gera alerta
   `indicacao_falhou` em vez de só log. Reenvio idempotente (`repetirReserva`) e 409
   `duplicado` (`explicarRecusa`) registram a indicação se faltava. **Regra de comissão de
   restaurante não foi tocada** (decisão do dono).
8. **FEITO — retomada do checkout.** `mostrarPagamento` e `tentarPagarDeNovo` gravam
   `?pagamento=<ref>` (replaceState) antes de sair para o checkout e guardam a ref no
   localStorage; ao voltar a `/reservar` sem `?pagamento=`, `RetornoPagamento` varre
   `trindade.pg.*` (até 40 min), consulta `/api/pagamento` e oferece "Retomar pagamento" /
   "Você já pagou uma reserva" com passeio/data/valor, botão para
   `/reservar?pagamento=<ref>` e descarte. 409 `duplicado` no submit também oferece a
   retomada antes do toast genérico.
9. **FEITO — `?plano=` inválido neutro.** Nenhum card marcado, resumo "Nenhum passeio
   selecionado", hora/encontro/cálculo/total/sinal `—`, voucher oculto, botões "Escolha
   um passeio" (screenshot `reservar-plano-invalido-mobile390.png`). Ressalva: a grade de
   horários ainda usa o fallback interno `PLANOS[1]` para montar horários; não marca
   Adventure nem mostra total, e o submit já era barrado pela validação.
10. **FEITO — mobile passo 1 mostra voucher/horário/encontro.** Removido
    `.passo-compacto .plano-info{display:none}` ≤700px (estilo.css + crítico da rota
    reservar); info compacta 13px (screenshot `reservar-mobile390.png`).
11. **FEITO — polling/eventos sem escrita em `rate_limit` no D1.** `/api/pagamento`,
    `/api/eventos` e `/api/csp-report` usam freio em memória (60/min por IP no polling);
    evento continua gravado, sem as 2 escritas de rate limit por visita. Polling expirado
    só faz UPDATE se o status ainda é `aguardando`/`substituida`. Tradeoff: freio em
    memória é por isolate — teto efetivo maior que o do D1, mas sem custo de escrita;
    flood continua caindo em 429 (testado).
12. **FEITO — hero não segura título/CTA.** Título/lede visíveis de imediato sobre o vídeo
    (fundo), botão "Pular vídeo" visível desde o início (só aparece com
    `html.abertura-tocando`; `boot.js` não espera tocar). A home não tem botões de CTA no
    hero (removidos a pedido do dono em 20/11) — o que aparece de imediato é título/lede.
    Screenshot `home-mobile390.png` / `home-desktop.png`.
13. **FEITO — botões longos quebram em vez de cortar.** `.btn` com `white-space:normal` +
    `overflow-wrap:anywhere` (estilo.css + crítico de todas as rotas);
    `.tour-acoes` com wrap e empilha ≤360px. Cobre "Consultar no WhatsApp" e e-mail do
    contato (screenshots `contato-mobile390.png`, `passeios-320.png`).
14. **FEITO — mapas trilhas × barcos separados.** Os 3 links únicos para a Praia do Meio
    viraram dois links rotulados: "Mapa das trilhas (Praia do Meio)" (coordenada existente
    `-23.35356,-44.72641`) e "Mapa dos barcos (Praia do Rancho)". **Não há coordenada
    confiável da Praia do Rancho no código/dados** (a nota da página dizia que ela não tem
    ponto cadastrado) — o link do Rancho é busca pelo nome no Google Maps
    (`query=Praia+do+Rancho+Trindade+Paraty`), sem coordenada inventada. Card "Praia do
    Rancho" em lugares ganhou "Ver no mapa" e a nota de rodapé foi ajustada.
15. **FEITO, com divergência da premissa registrada — privacidade × Pixel.** A tarefa dizia
    "site usa Pixel, conforme ag15", mas o código da cópia/produção mostra o contrário:
    `metaPixelId: ""` no `index.html`, Pixel só carrega com ID numérico, o parágrafo "O
    site usa o Pixel da Meta" está `hidden` e só aparece se o Pixel ligar, e
    `testar-pixel.mjs` afirma o Pixel desligado (9/9 antes e depois). Alinhei ao fato do
    código: removida a negação absoluta sobre Meta Pixel do parágrafo visível (ficou
    Google Analytics/outras ferramentas além das estatísticas próprias) e "não cria
    cookies" → "não cria cookies próprios" (Turnstile/Meta podem criar os deles).
    Parágrafo condicional do Pixel mantido. Se o Pixel for ligado um dia, o texto já
    comporta; se o dono quiser ligar o Pixel, é decisão dele, não desta correção.
16. **FEITO — admin manual inclui Diversão R$ 150** (`#mPlano`, antes de Galhetas;
    `nomePlano` já conhecia `diversao`).
17. **FEITO — onde-usar-meu-voucher sem piscar vazio.** Estado vazio nasce `hidden` no
    HTML; `Vitrine.carregar` mostra skeleton "Carregando parceiros…" (`role=status`) e
    esconde o vazio durante a carga; vazio só aparece se a API voltar vazia
    (screenshot `onde-usar-voucher-mobile390.png` com parceiros mockados).
18. **FEITO — inputs 16px, scroll-padding, overflow.** `.outra-data input` 15→16px,
    `.pix-copia input` 14→16px, `parceiro.css` (form, link do painel, foto) 16px — cobre
    também `voucher.html`, que usa `parceiro.css`. `scroll-padding-bottom` em
    `/reservar` inclui a barra fixa (tabbar + 84px + safe-area), no estilo e no crítico
    da rota. Rodapé: e-mail com `overflow-wrap:anywhere`, `li{min-width:0}` (1024px).
    320px: `.tour-acoes` empilha, barra fixa com total `nowrap` e botão menor ≤360px.

## Pendências de decisão do dono (não decididas aqui)

- Regra almoço × voucher.
- Remarcação (política/regra).
- Idade mínima.
- Duração Galhetas/Sono.
- Prova social / seção de guias.
- Observações dos agentes fora da lista obrigatória, também sem decisão: "sem preferência"
  podendo cair em barco único, pool único trilha/barco às 11h, antecedência mínima,
  grupo 16+.

## Riscos/tradeoffs para revisar antes de publicar

- Freio em memória (item 11) é por isolate: menos preciso que o do D1, em troca de zero
  escrita por poll/visita.
- `?parceiro=` provisório (item 6) pode aparecer na linha do WhatsApp por instantes
  quando não havia atribuição anterior.
- Plano inválido (item 9): grade de horários usa fallback interno; tela não marca plano
  nem total.
- `cabeNoHorario` usa `?7` fixo para a capacidade do barco — chamadores ligam o 7º
  parâmetro; documentado no código.
- Publicação exige o ok do dono e a conferência visual em produção (mobile + desktop)
  logo após subir, com rollback pronto — nada disso foi feito nesta tarefa.

## Comissão de restaurante — decisão do usuário 23/12/2026 11:17

"Publica as correções e paga R$ 10 pro restaurante também." Implementado nesta cópia antes de publicar:
restaurante parceiro ativo ganha R$ 10 por pessoa **pagante** indicada (criança não conta), igual a
pousada/vendedor/barqueiro/guia — inclusive venda vinda da plaquinha `/voucher60?parceiro=<código>`
(Na Chapa, O Teimoso, Neguinho). Onde entrou: `ehComissionado` + SQL de `registrarIndicacao` no
`_worker.js` (reserva do site e manual usam a mesma regra; painel admin lista/marca comissão paga via
`ehComissionadoParceiro` em `admin.html`, hash CSP do admin regenerado); painel do parceiro mostra
repasse do voucher + comissão a receber/recebida sem esconder o QR do voucher (`painel-parceiro.js`);
textos de cadastro/intro/Pix/aceite/fim de cadastro em `parceiro.js`/`parceiro.html`; termo do parceiro
v4 (seção 6: restaurante comissiona além do repasse; demais parceiros do voucher seguem sem comissão).
Pousada continua sem voucher; resgate `/v/<código>` intocado.
Testes: `testar-indicacao-monitoramento-unit` 22/22 (novos: manual de restaurante R$ 20, site via
plaquinha 2 pagantes + criança = comissão R$ 20 e voucher R$ 120, comissão a pagar inclui restaurante),
harness 97/97, correcao-30agentes 45/45, dinheiro 32/32, infinitepay 16/16, pagamento 150/150,
vagas-seguranca 47/47, parceiro-voucher 27/27, textos-voucher 63/63, galhetas-sono 10/10, pixel 9/9,
origem-campanha 19/19. Nenhuma reserva/pagamento real criado.

## Publicação — 23/12/2026 12:03 (America/Sao_Paulo)

Publicado após o usuário confirmar presença às 11:59 ("Estou aqui, tenta publicar de novo";
a tentativa anterior tinha travado num cartão expirado sem tocar produção).
Deployment `2988277d` (2988277d-69e2-4075-a481-c949c03704de), production, branch main,
rollback `38cae0ae`. Assets em texto cru (`base64:false`, SHA-256 conferido), upsert de
551 hashes, check-missing zerado, worker/headers com SHA conferido, tabela temporária de
staging no D1 apagada após o deploy. Verificado ao vivo: `/`, `/voucher60`, `/reservar`
e `/api/clima` em 200; screenshots mobile 390 + desktop de home/voucher60/reservar em
`screenshots-publicacao/`, sem overflow, conferidos visualmente. GitHub: branch
`producao-2026-12-22`, commit `4d29ad80` (38 arquivos de texto, sem segredos/binários/
screenshots). Nenhuma reserva/pagamento real criado.
