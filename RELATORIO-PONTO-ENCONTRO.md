# Correção "Ponto de encontro" — 25/12/2026 (PUBLICADA)

Base: `correcao-testes-2026-12-23/` (produção, deployment `2988277d`).
Erro reportado pelo usuário em screenshot mobile: texto espremido em coluna
estreita e os dois links de mapa sobrepostos no card "Ponto de encontro".

## Causa
No mobile (≤860px) cada card `.hero-colunas li` vira grid `1fr auto` com o
link fixo na coluna 2 (`grid-row: 1 / span 2`) — padrão feito para cards com
UM link curto ("Ver mais"). O card do ponto de encontro tem DOIS links longos
com `white-space:nowrap`: os dois caíram na mesma célula (sobrepostos) e a
coluna `auto` de ~333px espremeu o texto e estourou a largura (card de 474px
num viewport de 390px, overflow horizontal de 116px medido).

## Mudança (mínima, só essa seção)
- `site/index.html`: o `<li>` ganhou a classe `hero-coluna-encontro` e o texto
  foi dividido em dois blocos — "Trilhas: Praia do Meio, placa das trilhas." +
  link do mapa das trilhas; "Barcos (Boat, Galhetas e Praia do Sono): Praia do
  Rancho, às 8h30 ou 11h." + link do mapa dos barcos. Conteúdo e destinos dos
  links idênticos. `?v=` do estilo trocado para `20261225-ponto-encontro` e
  CSS crítico inline sincronizado.
- `site/estilo.css`: regras novas só para `.hero-coluna-encontro` — no mobile
  o card empilha em coluna (flex), links em largura legível, `white-space`
  normal, alvo de toque ≥44px.
- `site/estilo.min.css`: regenerado de `estilo.css` (clean-css 5.6.3, método
  conferido reproduzindo o minificado de produção byte a byte antes da mudança;
  cabeçalho com sha256 da fonte atualizado).
- `site/_worker.js`: SOMENTE a cópia do CSS crítico da seção `inicio`
  (`CSS_CRITICO_ROTA`) + o hash CSP correspondente
  (`sha256-X3iNbQfqbzCL626Y9u9f2nWdZqSML44W5IcX0Y6w0g4=` →
  `sha256-/lcmeFqa7/QnvEjNVDRVdGE8GD3TkrVM74G6h9hYCFE=`). Nenhuma lógica tocada:
  QR/indicação (`?parceiro=`), checkout e pagamento intactos.

Cards vizinhos ("Guias locais", "Como funciona") estavam ok no mobile (um link
curto cada) e não foram alterados. A seção final "Pontos de encontro"
(`.cta-final`, mesmos dois links) também foi conferida no mobile: ok, sem
sobreposição, não alterada.

## Verificação (renderizado, cópia servida localmente)
Script: `shot-ponto-encontro.mjs` (antes/depois).
- Mobile 390px antes: links de mapa na mesma posição (x158 y7329 333×44 os
  dois), card 474px, overflowX 116px. Depois: card 326px, links empilhados em
  y distintos (7342 e 7463), texto em largura total; overflowX residual de 2px
  (pré-existente, fora desta seção).
- Desktop 1280px: ok antes e depois; depois, texto+link de cada ponto
  empilhados dentro do card, sem overlap, overflowX 0.
- Home carregou sem erros de página; destinos dos links conferidos idênticos
  (trilhas: `query=-23.35356,-44.72641`; barcos:
  `query=Praia+do+Rancho+Trindade+Paraty`).
- `node harness/check.mjs`: 97/97. `node --check site/_worker.js`: ok.
- Screenshots: `screenshots-ponto-encontro/ponto-encontro-{mobile,desktop}-{antes,depois}.png`
  e `cta-final-{mobile,desktop}-{antes,depois}.png`.

## Diff
`ponto-encontro.diff` (estilo.css + index.html legíveis; estilo.min.css e a
linha do CSS crítico no _worker.js são gerados/sincronizados como descrito).

## Publicação — 25/12/2026 10:17 (America/Sao_Paulo)
- Ok explícito do usuário às 10:03 ("Aprovado, publica a correção do ponto de
  encontro"), após screenshots + diff. Canônico confirmado antes: `2988277d`
  (rollback).
- Direct Upload: só os 3 assets novos (`index.html`, `estilo.css`,
  `estilo.min.css`) em texto cru (`base64:false`), SHA-256 dos 5 arquivos
  (assets + `_worker.js` + `_headers`) conferido antes do envio, upsert dos
  551 hashes, check-missing zerado. Payload encenado em tabela temporária no
  D1 e tabela apagada em seguida (conferido: não restou).
- **Deployment `cfd8187d`** (cfd8187d-a835-48bd-92e9-65383c8e830e),
  production, criado 13:17:44 UTC / 10:17 -03. Rollback: `2988277d`.
- Verificação ao vivo: `/`, `/reservar`, `/api/clima` e `/voucher60` todos
  HTTP 200; home servindo `estilo.min.css?v=20261225-ponto-encontro` e a
  classe `hero-coluna-encontro`; CSS ao vivo idêntico byte a byte ao da cópia
  (SHA-256 conferido). QA visual renderizada com HTML+CSS de produção
  (`screenshots-publicacao/ponto-encontro-live-{mobile,desktop}.png`):
  mobile 390px card 326px, links de mapa empilhados em y distintos
  (7347/7467), sem sobreposição; desktop 1280px ok, overflow 0. Nenhuma
  reserva/pagamento real criado; QR/indicação e checkout intocados.
