# Pagamento Asaas no site da Trindade Adventure: guia

O pagamento usa o checkout hospedado do Asaas. O site cria a cobrança pela API e manda o cliente para a página de pagamento do Asaas, onde ele paga com Pix ou cartão de crédito. Nenhum dado de cartão passa pelo site. Não tem boleto, por decisão de 24/11, porque a vaga não pode ficar presa por dias. O cliente paga sempre 100% do valor.

## 1. Onde está o código

O código já existe no `site/_worker.js` e foi ajustado em 24/11:

| Parte | Onde |
|---|---|
| Recebe o pedido, valida no servidor e calcula o preço pela tabela `PLANOS` do servidor (nunca pelo navegador) | `criarReserva` → `calcularCobranca` (sempre 100%) |
| Cria a cobrança no Asaas | `criarCheckoutAsaas`: `POST /v3/checkouts`, `billingTypes: ["PIX","CREDIT_CARD"]`, `externalReference` = id da reserva, link válido por 30 min. O nome e o CPF o cliente informa na página do Asaas; o formulário do site não pede CPF. |
| Cabeçalhos | `access_token` com a chave (só do Secret) e `user-agent: trindade-adventure-site` |
| Webhook | `POST /api/asaas/webhook` (`webhookAsaas`): confere o cabeçalho `asaas-access-token` contra `ASAAS_WEBHOOK_TOKEN` (401 se não bater). Trata `CHECKOUT_PAID`, `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED`. Responde 200, ignora evento repetido (tabela de eventos processados) e não trava a fila quando o evento é desconhecido. |
| Páginas de sucesso e de pendente/erro | O Asaas volta para `/reservar?pagamento=<ref>`. A página consulta `/api/pagamento` e mostra "confirmada" com o código da reserva, "aguardando pagamento" ou "expirou/cancelado". |
| Logs | Os erros do Asaas passam por `mascarar(...)`: sem chave e sem dados do cliente. |
| Estorno | Cancelamento até 12 h antes da saída devolve o valor pelo Asaas (Pix ou cartão): `POST /v3/payments/{id}/refund`. Reserva com voucher já usado não pode ser cancelada. |

Por que `/v3/checkouts` e não `/v3/payments` com `billingType: UNDEFINED`: o `UNDEFINED` abre também o boleto, que ficou de fora. O checkout aceita só Pix e cartão. O comprador preenche nome e CPF na página do próprio Asaas, e o site continua sem pedir CPF.

## 2. Segredos no painel da Cloudflare (você mesmo cola)

Cloudflare → **Workers & Pages** → **trindade-adventure** → **Settings** → **Variables and Secrets**.

Primeiro configure o ambiente **Preview** para os testes. Use a chave do **sandbox**, que começa com `$aact_hmlg_`:

| Nome | Tipo | Valor |
|---|---|---|
| `ASAAS_API_KEY` | **Secret** | chave do sandbox (Asaas sandbox → Integrações → Chave de API) |
| `ASAAS_WEBHOOK_TOKEN` | **Secret** | uma senha longa e aleatória inventada por você (no Terminal: `openssl rand -hex 24`) |
| `ASAAS_BASE_URL` | Text | `https://api-sandbox.asaas.com/v3` |
| `PAGAMENTO_ONLINE` | Text | `1` |
| `ORIGENS_PERMITIDAS` | Text | `https://*.trindade-adventure.pages.dev` (sem isso, o preview recusa o pedido com 403) |

Depois dos testes, repita no ambiente **Production** com a chave de **produção** (`$aact_prod_`), um token novo e `ASAAS_BASE_URL = https://api.asaas.com/v3`.

Regras para não ter problema:
- A chave nunca vai no código, no chat, num print ou no GitHub. Se vazar, apague a chave no Asaas e gere outra.
- A variável só passa a valer no site depois de publicar de novo. Avise o Claude para publicar.
- Atalho: `node scripts/ligar-asaas.mjs` faz o mesmo pelo Terminal (sandbox por padrão; `--producao` para o oficial). Ele pede a chave escondida e mostra o token do webhook.

## 3. Webhook no painel do Asaas

No sandbox (sandbox.asaas.com) e depois na conta oficial: **Integrações → Webhooks → Adicionar**.

| Campo | Valor |
|---|---|
| Nome | Site Trindade Adventure |
| URL | teste: `https://preview-parceiros-qr.trindade-adventure.pages.dev/api/asaas/webhook` · oficial: `https://trindadeadventury.com.br/api/asaas/webhook` |
| Token de autenticação | o mesmo valor de `ASAAS_WEBHOOK_TOKEN` daquele ambiente |
| Versão da API | v3 |
| Fila de sincronização | ativada |
| Tipo de envio | sequencial |
| Eventos | **Checkout pago** (`CHECKOUT_PAID`) e **Cobrança confirmada / recebida** (`PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`); se aparecer, **Cobrança estornada** (`PAYMENT_REFUNDED`) |

Na conta do Asaas, confira também se o cartão de crédito está habilitado para receber.

## 4. Roteiro de teste no sandbox (antes da produção)

Use o endereço do preview: https://preview-parceiros-qr.trindade-adventure.pages.dev

1. **Pix:**
   - Reserve um Trindade Essencial para amanhã, com 1 pessoa (R$ 80).
   - O site abre a página do Asaas. Escolha Pix.
   - No painel do sandbox, abra a cobrança e use **"Confirmar pagamento"** (o sandbox simula o Pix).
   - Volte ao site: a reserva aparece **confirmada**, com o código `TA-…`.
   - No painel `/admin`, a reserva aparece como confirmada e paga.
2. **Cartão:**
   - Repita com o Adventure e escolha cartão de crédito.
   - Use um cartão de teste da documentação do Asaas (sandbox) e confira se a reserva se confirma sozinha.
   - Repita com um cartão de teste recusado: a reserva **não** confirma, e a vaga volta depois que o link expira (cerca de 35 min).
3. **Abandono:** abra o pagamento e não pague. Depois de cerca de 35 min, a vaga é liberada.
4. **Cancelamento com devolução:**
   - Numa reserva paga para daqui a mais de 12 h, cancele pelo site com o código e o WhatsApp.
   - O Asaas deve mostrar o estorno.
5. **Voucher usado:** com o voucher já usado num parceiro, o cancelamento pelo site é recusado ("só remarcar").
6. **Webhook com token errado:** troque o token no Asaas por um errado. O Asaas mostra erro 401 e a reserva não confirma. Depois volte o token certo.
7. **Comissão do vendedor:**
   - Leia o QR de um vendedor aprovado e pague uma reserva.
   - Em seguida a comissão aparece no painel dele como "a receber".

Se tudo der certo: configure o ambiente Production (item 2), cadastre o webhook oficial (item 3), peça para publicar e faça **uma compra real de valor baixo** para confirmar.
