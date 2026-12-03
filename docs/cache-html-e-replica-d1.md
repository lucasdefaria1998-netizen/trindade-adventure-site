# Cache do HTML, leituras do D1 e P1 do _worker.js (02/12/2026)

Branch `agentes/engenheiro-chefe/cache-html-withsession`, sobre `producao-2026-12-02` (o estado que está no ar).
Nada aqui foi publicado. Nenhum binding, secret, flag, KV ou configuração do Cloudflare foi alterado.

## O que mudou no `_worker.js`

1. **Cache do HTML (Cache API, 5 min).** Só GET de página pública que existe no `site-config`. Chave = caminho + etag do
   `index.html` (muda a cada deploy: invalida sozinho) + pagamento ligado/pausado + sitekey do Turnstile. Resposta traz
   `x-html-cache: HIT|MISS`. Navegador continua recebendo `max-age=0, must-revalidate`. Desligar sem deploy: variável
   `CACHE_HTML=0`. Fora do cache: `/api/*`, `/admin`, `/v/`, `/p/`, `/parceiro`, `/painel-parceiro`, 404 e HEAD.
   Só trocar `site/dados/avaliacoes.json` (sem mexer no index) aparece em até 5 minutos.
2. **D1 Sessions API (`withSession`) só na exibição:** `/api/parceiros/vitrine` e `/api/parceiros/publico`
   (`dbDeExibicao`). O bookmark da sessão volta em `x-d1-bookmark` e pode ser devolvido pelo navegador. Sem réplica
   ligada tudo continua no primário. Reserva, pagamento, painel, QR de indicação, voucher e vaga NÃO usam sessão.
3. **`/api/disponibilidade`:** as três leituras (config, vagas usadas, bloqueios) saem em paralelo em vez de em fila.
   Continua no primário e `no-store`.
4. **P1 da auditoria — `X-Admin-Key`:** comparação com `mesmoSegredo` (tempo constante).
5. **P1 da auditoria — Asaas:** `pagamentoOnlineAtivo` agora exige `ASAAS_BASE_URL` ou `ASAAS_API_URL` escrita. Antes, sem
   a variável, a cobrança ia para o sandbox em silêncio. **Ao ligar o pagamento (sandbox ou produção) é preciso definir
   a URL:** sandbox `https://api-sandbox.asaas.com`, produção `https://api.asaas.com`. O pagamento segue pausado
   (`PAGAMENTO_PAUSADO = true`); webhook, consulta e estorno de cobranças que já existem dependem da mesma condição.

## O que o Lucas faz (nada disso foi feito)

- **Réplica de leitura do D1:** painel Cloudflare → D1 → banco → Settings → Enable read replication. Só depois disso o
  `withSession` passa a ler de réplica; antes é inócuo. Reversível no mesmo lugar.
- Publicar (arrastar `site/` ou o fluxo de sempre) só depois de ver os resultados e dar o OK.
- Conferir `ADMIN_KEY` vazio em produção (o caminho é só para o desenvolvedor).
- Nenhum KV foi criado: a Cache API cobre o catálogo sem binding novo.

## Medições

Local (wrangler, mediana de 25, TTFB): `/` 19 ms → 12 ms, `/passeios/essencial` 17 → 11 ms, `/reservar` 17 → 11 ms,
`/onde-usar-meu-voucher` 18 → 11 ms (sem cache × HIT). Os 17 caminhos do sitemap + `/voucher` + 404 saem byte a byte
iguais ao base, em MISS e em HIT.
Produção hoje (medida de fora, mediana de 9, 02/12 ~22h45): HTML 0,31–0,35 s até o primeiro byte, `/api/disponibilidade`
0,64 s, `/api/parceiros/vitrine` 0,42 s. O custo de montar a página no worker é só uns 7 ms dos ~310 ms: o ganho do cache
de HTML em produção deve ser pequeno; o de `disponibilidade` em paralelo é o que mais deve aparecer. Medir de novo
depois de publicar.

## Testes

`node testes/testar-cache-html.mjs` (68 verificações, novo). Contra o base `02e2594`: `testar-http` 906/941 nos dois
(mesmas 35 falhas antigas), `testar-pagamento-desligado` 126/126, `testar-pagamento` 5 falhas iguais antes e depois
(pagamento pausado), `check-versao` OK, `testar-api` 258/258 no base e 256–257/258 no novo, com falhas diferentes a cada
rodada, todas por 503 "Verificação indisponível" (o Turnstile de teste depende de rede).
