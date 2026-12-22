# Correção total pós-30-agentes (22/12/2026)

Ordem do usuário 19:13: "Corrige tudo, incluindo o lote de texto".
Fonte: testes-30-agentes-pos-infinitepay-2026-12-22/VEREDITO.md (itens 1–23 + lote de texto).
Base: infinitepay-checkout-2026-12-22 (deployment 31d40a2e, rollback c92c87cd).
Quatro frentes em frentes/ (dinheiro, vagas-seguranca, front-texto, parceiro-voucher),
merge de 3 vias + integração com 45 conflitos resolvidos.

## Testes (baseline → integrado)
- harness/check.mjs: 89/93 → 97/97
- textos-voucher 63/63 · infinitepay-unit 16/16 · indicação 19/19 ·
  galhetas/sono 10/10 · dinheiro-correcoes 32/32 (novo) ·
  vagas-seguranca 47/47 (novo) · parceiro-voucher 27/27 (novo) · pagamento 150/150
- QA visual local mobile 390 + desktop (screenshots-correcao-total/): home, passeios,
  reservar, Boat, parceiro, confirmação simulada Boat Praia do Rancho voucher R$120.

## Escolhas provisórias (dono pode reverter)
Diversão R$150 sem voucher (valor que o worker já cobrava); Cabeça do Índio fora do
/reservar; Pescaria pública R$900/pessoa 5h sem venda online; City Tour transporte não
incluso; voucher/comissão por pessoa pagante; Mamanguá/Saco Bravo R$460 (roteiro
atendimento-whatsapp.md alinhado); oversell fechado sem mudar capacidade; "Quem leva
você" vazia removida; /cameras fora do ar/indexação; links ICMBio corrigidos p/ URL
oficial verificada; estorno InfinitePay manual com alerta (provedor sem API de estorno);
pousadas aprovadas sem vitrine nova (decisão pendente do dono).

## Publicação — BLOQUEADA em 22/12 ~19:55
Cartão de aprovação Cloudflare expirou sem resposta na primeira leitura da API.
Nada alterado em produção. Para publicar: usuário presente aprovar o cartão
(de preferência "sempre permitir"), então: confirmar canônico/rollback → env
INFINITEPAY_ATIVO=1 se não houver secret → pré-checagem + migração 0012 no D1 →
Direct Upload texto cru → verificação visual ao vivo → SECOES.md + GitHub
branch producao-2026-12-22. Teste real R$1 segue do usuário.

## Publicação — 22/12/2026 20:24 -03 (NO AR)

- Ordem do usuário às 19:57 -03 ("Tenta publicar agora, estou aqui pra aprovar").
  Canônico confirmado antes: `31d40a2e` (rollback).
- Pré-checagem D1: nenhum `transaction_nsu` duplicado. Migração 0012 aplicada
  (tabelas `pagamento_alertas`, `pagamento_reconciliacao`, índice UNIQUE parcial
  de replay). Env de produção `INFINITEPAY_ATIVO=1` (plain_text) criado — não havia
  secret `INFINITEPAY_API_KEY`; demais env/bindings intactos.
- Direct Upload: 17 assets novos em texto cru (`base64:false`; gzip só como
  transporte dentro da chamada, descomprimido antes do envio), upsert de 551
  hashes, check-missing zerado. Worker exato encenado em tabela temporária no D1
  para montar o deployment e tabela apagada em seguida (conferido: não restou).
- **Deployment `d8fa2f0a`** (d8fa2f0a-da35-4f6e-9f66-8b9eca364124), production,
  estágio deploy success 23:24:05 UTC / 20:24 -03, canônico confirmado na API.
  Rollback: `31d40a2e`.
- **Verificação ao vivo** (trindadeadventury.com.br, ~20:25 -03): home com
  Adventure R$130, Diversão R$150 sem voucher, Galhetas/Sono Rancho 8h30/11h,
  pousada R$10/pessoa sem voucher; `/reservar` íntegro; `/passeios/boat` Rancho
  8h30/11h e voucher por pagante; `/parceiro` pousada só QR de indicação + R$10;
  `/api/clima` 200; `/api/disponibilidade?data=2026-12-29` 200 com
  `pagamentoOnline` (essencial/adventure/boat/galhetas/praia-do-sono/diversao,
  100%) e horários barco [8.5,11].
- **QA visual renderizada** mobile 390 + desktop (`screenshots-publicacao/`,
  artefato exato + atributo `data-pagamento-online` que o worker injeta ao vivo):
  home, passeios, reservar ("Concluir reserva e pagar", total R$260 Adventure
  2 pax), Boat, parceiro — sem overflow, sem botão de fechamento por WhatsApp.
- Nenhuma reserva, pagamento, link real ou scan de QR criado. **Pendente:** só o
  teste real de R$1 pago pelo usuário.
