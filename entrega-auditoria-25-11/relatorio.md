# Tarefa #54: melhorias da auditoria de 25/11/2026

Branch local: `agentes/engenheiro-chefe/auditoria-2026-11-25`, criada a partir de `feat/pousadas-parceiro-qr` (8932138).

**Nada foi publicado, enviado ao GitHub ou alterado no Cloudflare ou no D1 de produção.** Tudo fica parado esperando o OK do Lucas.

## Commits (um por assunto, na ordem pedida)

| Commit | Assunto |
|---|---|
| abb6e00 | Admin Origem: cherry-pick do PR #8. O @ do Instagram já estava certo: nenhum `trindadeadventurerj` no código. |
| ec63b17 | P0.1: rota `/api/parceiro`, e `?parceiro=` também credita a venda. |
| f0415df | P0.2: voucher com texto único, sem pousadas, sem "passeio de barco" e sem "seguro". |
| ed05250 | P1.1: origem da visita com utm e fbclid. |
| 1fe61e2 | P1.2: Meta Pixel pronto, mas desligado (falta o ID). |
| bb1a892 | P1.3: fotos JPG viram WebP (−67% no peso das variações). |
| 8150f3f | P1.5: `/pousadas` faz 301 para `/parceiros`. |
| 7cbbd36 | P1.6: aviso honesto quando a lista de parceiros está vazia. |
| 4302a9c | P1.7: aviso da assistente virtual no WhatsApp. |
| ac4c471 | P2: faixa de preço do schema e CSS do 404. |
| 9245f67 | Testes: comparação do pagamento desligado com o texto novo do voucher. |

Para ver o diff completo:

```bash
git diff 8932138..agentes/engenheiro-chefe/auditoria-2026-11-25
```

Para desfazer um item, use `git revert <commit>`. Os commits são independentes, com uma exceção: o P0.2 e o último commit (o dos testes) andam juntos.

## O que mudou, item por item

### Cherry-pick do PR #8

Houve um conflito só, no `export` do final do `_worker.js`. Resolvi juntando as duas listas, então nada da vitrine se perdeu (abas Aceites e Parceiros intactas). Testes de API: 258/258.

### P0.1: `/api/parceiro`

- **Causa:** o `app.js` chamava `GET /api/parceiro?codigo=`, mas essa rota não existia no servidor. Por isso dava 404 para qualquer código.
- **Rota nova:** devolve 200 com nome e validade só para parceiro **aprovado**. Não devolve WhatsApp, responsável nem Pix. Para código pendente, inexistente ou inválido, ou se o banco falhar, devolve 404. A página nunca quebra por causa disso.
- **Os dois formatos de QR creditam a venda:** `?parceiro=<código>` agora vale igual a `/p/<código>`. O código vai no campo `indicacao` da reserva.
- **Teste de ponta a ponta:** `testes/testar-parceiro-qr.mjs` (12 verificações), só com códigos de teste. Cobre aprovado → 200, pendente → 404, `/p/` → 302 e a reserva gravada com `indicado_por`.
- **Migração:** nenhuma é necessária. O worker cria sozinho a tabela `parceiros_indicadores` e a coluna `reservas.indicado_por`. O arquivo `migracoes/0006_parceiros_indicadores.sql` é opcional e tem `IF NOT EXISTS`. Não apliquei nada.
- **Como validar em produção depois do deploy:**

  ```bash
  curl -i "https://trindadeadventury.com.br/api/parceiro?codigo=<código de um parceiro aprovado>"
  ```

  A resposta esperada é 200. Um código inventado deve dar 404.

### P0.2: voucher

O texto aprovado está nos cartões, no detalhe do Boat e em /parceiros. A tabela com as 28 trocas está em `voucher-tabela.md` (arquivo:linha, texto antigo, texto novo).

- **Listas longas** (detalhe do Adventure e Termos): saem "passeio de barco" e "pousadas parceiras", e entra "quiosque".
- **Estacionamento:** a condição ficou como está hoje ("comprando antes, até no estacionamento"). **TODO: falta a decisão do Lucas.**
- **Resumo da reserva e mensagem do WhatsApp:** "Voucher parceiros" e "inclui R$ X de voucher nos parceiros".
- **/parceiros:** a etiqueta "Voucher vale aqui" virou "Pousada parceira". A caixa "Como funciona o voucher" agora diz que ele não vale nas pousadas.
- **"Seguro do passeio"** saiu duas vezes. "Colete salva-vidas e seguro" virou "Colete salva-vidas".
- **Não mexi:** no valor de R$ 60, nos preços e no Asaas.
- **Teste novo:** `testes/testar-textos-voucher.mjs` (61 verificações).

**Cupom das pousadas: a decisão é do Lucas. Nada foi alterado.**

- `site/_worker.js:1223`: `cupom: c.cupom || "TRINDADE10"`
- `site/_worker.js:3770`: campo `cupom` nos Ajustes
- `site/admin.html:800`: rótulo "Cupom (sem uso: página de Pousadas removida em 05/11/2026)"
- `site/app.js:39`: `cupom: "TRINDADE10"`

Hoje o cupom não aparece em nenhuma página pública.

**Atenção, também não mexi:** o termo do parceiro (seção 1, no `_worker.js`) ainda diz que "restaurante, pousada ou comércio" aceita o voucher. É um contrato com versão e hash. Mudar o texto exige versão nova do termo, e os parceiros já cadastrados aceitaram a versão atual. Decisão do Lucas.

### P1

1. **utm e fbclid.** `?fonte=` continua como antes. Entram `utm_source`, `utm_medium` e `utm_campaign`, que viram instagram, facebook, google ou `link:utm-<fonte>`, com detalhe fonte/meio/campanha. O `fbclid` sem utm vira Instagram (pelo user agent) ou Facebook, mesmo sem referrer. A primeira origem continua gravada; só "direto" é trocado por um clique novo marcado. Teste: `testar-origem-campanha.mjs` (19).
2. **Meta Pixel, DESLIGADO.**
   - **Onde ligar:** um lugar só, o campo `"metaPixelId": ""` no `site-config` do `index.html`.
   - **Eventos:** PageView, InitiateCheckout, Lead e Purchase. O Purchase só dispara na tela "reserva paga" já confirmada pelo servidor, sem mexer no Asaas.
   - **Privacidade:** não carrega com Do Not Track ou Global Privacy Control. A Política de Privacidade ganhou um parágrafo sobre o Pixel, que só aparece quando ele estiver ligado.
   - **CSP** (continua só em modo relatório): entram `connect.facebook.net`, `www.facebook.com`, `static.cloudflareinsights.com` e `cloudflareinsights.com`.
   - **Teste:** `testar-pixel.mjs` (9).
3. **Velocidade.**
   - **Feito:** 45 fotos que ainda saíam em JPG ganharam WebP em `/assets/otim/`, com nomes novos. Os JPG originais ficam (o og:image usa). As variações caíram de 10.055 KiB para 3.329 KiB. As fotos dos peixes continuam em JPG.
   - **Já estava certo:** a capa de cada passeio não usa `lazy` e tem `fetchpriority=high`. O preload é só da capa da rota, não da home. O vídeo tem `preload="none"` e o `app.min.js` tem `defer`.
   - **Sem medição antes/depois:** não há Chrome neste Mac para o Lighthouse, e a API do PageSpeed estava sem cota no dia. Os números "antes" são os da auditoria. **Depois do deploy, rodar o PageSpeed em `/` e em `/passeios/essencial`.**
   - **Proposta, não feita:**
     - Atrasar o vídeo de abertura até a primeira interação. Isso muda a abertura que o Lucas pediu para manter.
     - Entregar só a seção da rota em cada URL. Hoje são cerca de 210 KB com 13 seções escondidas. É arriscado para a navegação sem recarregar (SPA); precisa de um teste de navegador antes.
4. **Cache do HTML: proposta, não aplicada.**
   - **Por que não apliquei:** o HTML depende do D1 (Ajustes, parceiros, avaliações), e um cache de borda mostraria dados velhos.
   - **Se o Lucas quiser:** uma Cache Rule no Cloudflare só para `GET` de `/`, `/passeios*`, `/historia`, `/termos-do-passeio`, `/politica-de-privacidade` e `/creditos-das-fotos`, com Edge TTL de 5 minutos.
   - **Ficam de fora:** `/api/*`, `/admin*`, `/reservar`, `/parceiro*`, `/painel-parceiro`, `/v/*`, `/p/*` e qualquer resposta com Set-Cookie.
   - **Purge:** a cada deploy, rodar "Purge Everything".
5. **`/pousadas`: 301 para `/parceiros`.** Saiu do sitemap (agora são 17 URLs) e do `site-config`. Os links do Início e do rodapé apontam para `/parceiros`. A Casa de Madeira continua na aba Pousadas.
6. **Vitrine vazia.** Restaurantes e Banana/sofá/stand-up sem parceiro aprovado mostram um texto honesto, levam ao WhatsApp da equipe e convidam para "Seja parceiro" (`/parceiro`). Nenhum parceiro foi inventado.
7. **Aviso da IA.** **Texto para o Lucas aprovar:** "O primeiro atendimento no WhatsApp pode ser feito por uma assistente virtual; um atendente da equipe confirma a sua reserva." Aparece em /contato, logo abaixo do texto, e no rodapé de todas as páginas. O número não mudou.
8. **Prova social.** A estrutura já existia e continua desligada: `data-avaliacoes` no HTML e `avaliacoesValidas` no worker. Ela só aparece com avaliações reais preenchidas. Nada foi inventado.

### P2

- **`www`:** é configuração de DNS no Cloudflare. O passo a passo está em `docs/dns-www.md`: CNAME `www` → apex com proxy e regra de 301 `www/*` → `https://trindadeadventury.com.br/${1}`. Eu não mexi. Registrar `trindadeadventure.com.br` é decisão do Lucas.
- **CSP:** continua em modo relatório, com Turnstile, Open-Meteo, OpenStreetMap, Google Fonts, Pixel e Cloudflare Insights. O Asaas abre numa página dele, então não precisa entrar na lista.
- **`selos-passeio`:** não reproduzi o problema. No HTML de origem e no que o servidor local entrega, todos os filhos são `<li>`. Se a ferramenta da auditoria apontar o trecho exato, eu corrijo.
- **`cadastur`:** continua vazio e oculto.
- **Schema:** `priceRange` passou para "R$ 80 - R$ 750" (o máximo é o Mamanguá/Saco Bravo, por pessoa, e a faixa cobre a pescaria). `sameAs` só com o Instagram `trindadeadventure`.
- **Cache de JS/CSS:** quem é pedido com `?v=` já recebe 1 ano. O `404.html` usava `/estilo.css?v=20261006-vidro` e passou a usar o `estilo.min.css` atual.
- **404 sem referência:** `/og.jpg`, `/llms.txt` e `/manifest.webmanifest` não são citados em lugar nenhum, então o 404 está certo. O site usa `/manifest.json`.

## Testes (servidor local, banco local)

| Suíte | Base (8932138) | Final |
|---|---|---|
| testar-api | 250/250 | **258/258** (entram os testes do PR #8) |
| testar-pagamento | 150/150 | 150/150 |
| testar-pagamento-desligado | 126/126 | 126/126 |
| testar-parceiros | 52/52 | 52/52 |
| testar-http | 916/951 (35 falhas conhecidas) | 904/939: as **mesmas 35** falhas e nenhuma nova |
| check-versao | OK | OK |
| **novos:** testar-parceiro-qr, testar-textos-voucher, testar-origem-campanha, testar-pixel | — | 12/12, 61/61, 19/19, 9/9 |

O testar-http ficou com 12 verificações a menos porque `/pousadas` deixou de ser página: agora há um teste só, o do 301.

**Observação:** o testar-api depende da ordem. Se rodar logo depois de outra suíte que use o painel, o servidor local guarda as chaves de teste da suíte anterior e o painel responde 403. Reiniciar o servidor local resolve. Esse comportamento já existia antes desta tarefa.

## Prints

Estão em `prints/`. Celular (390px): /parceiros, /passeios/adventure, /contato e o rodapé. Computador: /passeios e o resumo do /reservar.

**Faltou o print do admin, aba Origem.** Os 4 campos novos estão cobertos pelo testar-api. Não há prévia no Pages porque publicar no Cloudflare depende do OK do Lucas.

## O que o Lucas precisa decidir ou fazer

1. **Estacionamento:** o voucher vale "só comprando antes"? Hoje o texto ficou como estava.
2. **ID do Meta Pixel:** preencher `metaPixelId` no `site-config`.
3. **Cupom das pousadas:** fica ou sai?
4. **Termo do parceiro:** tirar "pousada" da seção 1? Isso exige versão nova do termo.
5. **Texto do aviso da assistente virtual:** aprova?
6. **Proposta de cache do HTML e DNS do `www`:** são feitos no Cloudflare, pelo Lucas.
7. **OK para `git push` desta branch** (e da base `feat/pousadas-parceiro-qr`).
8. **OK de deploy.** Depois do deploy:
   - conferir `/api/parceiro` com um código real;
   - rodar o PageSpeed;
   - fazer o teste do Asaas (com o Lucas).
