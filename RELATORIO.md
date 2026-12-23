# Página /voucher60 — passeios com voucher de R$ 60 (QR do parceiro)

Preparado em 23/12/2026, **não publicado**. Cópia da produção
`correcao-total-2026-12-22/` (deployment `d8fa2f0a`), sem `frentes/` e sem
screenshots antigos. Publicação só com ok explícito do usuário.

## Pedido

QR Code físico no parceiro (ex.: restaurante Na Chapa: "aqui você tem um
voucher de 60 reais, entenda mais") levando a uma página só com os passeios
que têm voucher.

## Quais passeios têm voucher (evidência nos dados)

Tabela `PLANOS` do worker (`site/_worker.js`, linhas ~1517–1534; mesma tabela
no `app.js`, conferida pela harness):

- `adventure`: R$ 130, **voucher 60** ✅
- `boat`: R$ 400, **voucher 60** ✅
- `essencial` R$ 80, `galhetas` R$ 200, `praia-do-sono` R$ 250,
  `diversao` R$ 150, `pescaria` R$ 900: voucher **0** ❌

Só Adventure e Boat entraram. Voucher por pessoa pagante (criança não gera),
já incluído no preço, usado inteiro num lugar só no dia do passeio, nos
restaurantes e parceiros do voucher — nunca em pousadas (texto igual ao da
página `/onde-usar-meu-voucher`).

## Rota: /voucher60 (não /voucher)

`/voucher` já existe e é a página de **resgate** do voucher no balcão
(`/v/<código>` → `/voucher`, `_worker.js` ~547–557). Usar esse endereço
quebraria o resgate. A página nova é **`/voucher60`**:
`https://trindadeadventury.com.br/voucher60`.

Indicação de parceiro preservada: `?parceiro=<código>` nesta página é
capturado pelo `app.js` (`Parceiro.capturar`) como em qualquer outra, e o
registro `/p/<código>` / comissão de R$ 10 por pessoa não foi tocado.
Se quiserem comissão pro restaurante que exibe a plaquinha, dá pra imprimir
uma versão com `?parceiro=<código dele>` — decisão do usuário, não feita aqui.

## O que mudou (4 arquivos, diff em `voucher60.diff`)

- `site/index.html`: rota `/voucher60` no site-config + seção nova
  `data-secao="voucher60"` (cabeça, "Como funciona", cards Adventure/Boat com
  foto, preço, inclusos, encontro e botões Saiba mais / Reservar
  `?plano=adventure|boat`); `?v=` do CSS trocado para `20261223-voucher60`.
- `site/estilo.css` + `site/estilo.min.css`: grade de 2 colunas no desktop
  (a da home é fileira de 3) e respiro da nota final. Sem JS novo.
- `site/sitemap.xml`: entrada `/voucher60`.

Nenhuma mudança em `_worker.js`, `app.js`, preços ou fluxo de reserva/pagamento.

## Testes

- `node harness/check.mjs`: **97/97** (antes e depois).
- `testar-textos-voucher.mjs`: **63/63**.
- `testar-parceiro-voucher-correcao-unit.mjs`: **27/27**.
- `testar-passeios-galhetas-sono-unit.mjs`: **10/10**.
- Visual (servidor local + Chromium, `screenshots-voucher60/shot.mjs`):
  mobile 390px e desktop 1280px, seção certa visível, título/meta certos,
  só os 2 cards, **sem overflow horizontal** (390/390 e 1280/1280), texto
  legível. Screenshots: `screenshots-voucher60/voucher60-mobile.png` e
  `voucher60-desktop.png`.

## QR e plaquinha (`qr-plaquinha/`)

- `qr-voucher60-2048.png` — QR 2048×2048 pra
  `https://trindadeadventury.com.br/voucher60`, gerado com a mesma biblioteca
  do site (`site/vendor/qrcode-generator-0.14.0.js`, nível M). Sem decodificador
  disponível no ambiente para conferir a leitura de volta — conferir com a
  câmera do celular antes de imprimir em quantidade.
- `plaquinha-voucher60-a5.png` / `.pdf` — A5 300dpi (1748×2480):
  "Aqui você tem voucher de R$ 60 — nos passeios Adventure e Boat" + QR +
  "Aponte a câmera do celular e entenda como funciona" + URL.

## Falta para publicar

1. Ok explícito do usuário (rota `/voucher60`, texto da página e da plaquinha).
2. Publicar esta cópia (assets como texto puro, nunca base64/gzip), registrar
   rollback `d8fa2f0a`, conferir a tela renderizada em produção no mobile,
   atualizar `SECOES.md` e subir o código pro GitHub.
3. Só depois imprimir/colocar a plaquinha — o QR aponta pra uma página que
   ainda não existe em produção (hoje responderia 404).

## Publicação — 23/12/2026 (NO AR)

- Ok explícito do usuário às 10:00 -03 ("Aprovado, publica a página do voucher").
  Canônico confirmado antes: `d8fa2f0a` (rollback).
- Direct Upload: só os 4 assets novos (`index.html`, `estilo.css`,
  `estilo.min.css`, `sitemap.xml`) em texto cru (`base64:false`), hashes
  conferidos por SHA-256 antes do envio, upsert dos 551 hashes, check-missing
  zerado. Payload encenado em tabela temporária no D1 e tabela apagada em
  seguida (conferido: não restou). Worker e `_headers` idênticos aos de
  produção — indicação/comissão e resgate `/v/<código>` intocados.
- **Deployment `38cae0ae`** (38cae0ae-4097-4642-afbb-ed1c07d9da52), production,
  criado 13:16:49 UTC / 10:16 -03. Rollback: `d8fa2f0a`.
- Verificação ao vivo: `/voucher60` oscilou 200/404 nos primeiros minutos de
  propagação e estabilizou em 200 (conferido 3× seguidas às 10:42 -03, título
  "Passeios com voucher de R$ 60 em Trindade"); home 200, `/reservar` 200,
  `/api/clima` 200. `/voucher` direto responde 404 como antes (o resgate é
  `/v/<código>`, que serve a página internamente; worker inalterado).
- QA visual renderizada com os bytes de produção (`screenshots-publicacao/`):
  mobile 390px e desktop 1280px, seção voucher60 visível, só os cards
  Adventure R$ 130 e Boat R$ 400, sem overflow horizontal.
- QR/plaquinha já podem ser impressos: o QR aponta pra página no ar.

- GitHub: branch `producao-2026-12-22`, commit `ffdf5fd3` (35 arquivos de texto).
