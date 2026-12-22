# AGENTS.md — Trindade Adventure (site)

Regras do projeto para qualquer agente (humano ou IA) que mexer neste repositório.
Repositório: `lucasdefaria1998-netizen/trindade-adventure-site`. O código de produção
vive em `site/` (Cloudflare Pages + Worker em `site/_worker.js`, D1).

## Como trabalhar

1. **Cópia separada sempre.** Nunca edite produção direto. Trabalhe numa cópia/branch,
   rode os testes antes e depois, mostre o diff e só publique com o **ok explícito do
   usuário** para aquela publicação. Aprovação para preparar não é aprovação para publicar.
2. **QA visual obrigatória antes de publicar.** Sirva a cópia localmente e abra as telas
   alteradas renderizadas, em mobile (~390px) e desktop, como o cliente abre. Confira
   layout, foto e texto legível em screenshot. Status HTTP 200 não prova tela boa —
   tela quebrada que cliente possa ver é inaceitável.
3. **Toda mudança vai para o GitHub**, na pasta do projeto, em branch nova quando for
   snapshot de código atual — sem apagar branch antiga sem ordem expressa. Commit com
   mensagem que diga o que mudou e por quê.
4. **Rollback pronto.** Antes de publicar, registre a versão anterior (deploy anterior
   da Cloudflare) para voltar rápido se a tela quebrar.

## Regras que nunca podem quebrar

- **QR de indicação de parceiro:** o registro de indicação (`/p/<código>`,
  `irParaParceiro`, `registrarIndicacao`, campo `indicado_por`) é como se sabe quem
  ganhou comissão. Nenhuma mudança pode quebrar esse registro. Teste com
  `harness/testes/testar-parceiro-qr.mjs`.
- **Voucher de R$ 60 só em restaurantes parceiros** (e demais parceiros do voucher:
  banana boat, bancas, quiosque, estacionamento). **Nunca** apresente pousada como
  aceitando o voucher. Voucher só nos planos Adventure e Trindade Boat.
- **Pontos de encontro:** passeios de barco (Trindade Boat, Praia das Galhetas,
  Praia do Sono) encontram na **Praia do Rancho**; trilhas encontram na **Praia do
  Meio, placa das trilhas**. Não misture.
- **Preços e horários sincronizados:** `site/app.js` (PLANOS) e `site/_worker.js`
  (PLANOS) têm a mesma tabela — o worker é quem vale para reserva/pagamento. Mudou
  preço, voucher, duração ou horário num, mude no outro e no HTML (card, página,
  meta). A harness confere: `node harness/check.mjs`.
- **`site/app.min.js` é gerado de `site/app.js`** (minificação). Mudou o `app.js`,
  regenere o `app.min.js` e troque o `?v=` no `index.html` (cache de 1 ano).
- **Reserva e pagamento fecham 100% no site** (checkout InfinitePay Pix/cartão,
  confirmação só após validação no servidor, vaga segurada 30 min pendente), no ar
  desde 22/12/2026 às 15:12 (deployment `31d40a2e`). WhatsApp é para dúvidas/suporte
  e passeios sob consulta sem preço/data fixos; nunca feche nem cobre pela conversa
  os passeios com preço/data, nem passe chave Pix como caminho padrão.
- **Nunca prometa** desconto, horário ou vaga garantida — garantia só com pagamento
  confirmado. Não invente preço, contato ou serviço que o usuário não passou.
- **Segredos fora do repositório:** nenhuma chave/token/senha em código, commit ou chat.
  Chaves vivem nas variáveis do Cloudflare / cofre seguro.

## Monitoramento

- Site monitorado de **5 em 5 minutos** (domínio, origem `pages.dev` e rotas dinâmicas
  como `/api/clima` e disponibilidade). Alerta de queda é imediato e só com **fato
  medido**: horário, rota, código/erro. Nunca "acho que saiu do ar".
- Home respondendo 200 não prova backend saudável: confira as rotas dinâmicas.

## Harness e testes

```bash
node harness/check.mjs          # checagens estáticas, sem rede, sem dependências
```

Testes de integração (banco D1 local, só localhost) ficam em `harness/testes/` —
veja `harness/README.md` para como subir o servidor local e rodar cada suíte.
Nenhum teste toca produção, cria reserva real ou grava indicação de parceiro real.
