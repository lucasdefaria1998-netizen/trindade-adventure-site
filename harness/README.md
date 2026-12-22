# Harness — Trindade Adventure

Checagens e testes do site, sem tocar produção. Regras do projeto: `../AGENTS.md`.

## Comando único (checagens estáticas)

```bash
node harness/check.mjs
# ou: npm run check
```

Sem rede e sem dependências. Confere: sintaxe dos JS, consistência de PLANOS
entre `site/app.js` e `site/_worker.js` (preço, voucher, duração, horários),
card + página + meta + sitemap de todo plano público, voucher só em
Adventure/Boat e nunca associado a pousada, pontos de encontro (barco =
Praia do Rancho, trilha = Praia do Meio), links internos/assets existentes e
varredura básica de segredos. Falha sai com código != 0 e mensagem do que quebrou.

## Testes de integração (D1 local, só localhost)

Precisam do servidor local com banco D1 local. A partir da raiz:

```bash
cd harness/testes
# variáveis de teste (valores fictícios, iguais aos do wrangler.toml; .dev.vars é gitignored)
printf 'CRIAR_ESQUEMA=1\nORIGENS_PERMITIDAS=http://127.0.0.1:8788,http://localhost:8788\nACCESS_AUD=aud-de-teste-local-0123456789abcdef\nACCESS_CERTS_URL=http://127.0.0.1:8791/certs\n' > .dev.vars
# + TURNSTILE_SECRET com a chave pública de teste que está no wrangler.toml desta pasta
npx wrangler pages dev --port 8788 --ip 127.0.0.1 --d1 DB=trindade-local --persist-to .wrangler/state
```

O `--d1` é necessário: sem ele o `pages dev` não liga o binding `DB` do
`wrangler.toml` e a API responde 503 "Banco de dados não configurado".

Com o servidor de pé, em outro terminal (da raiz):

```bash
node harness/testes/testar-passeios-galhetas-sono.mjs        # passeios novos (HTTP)
node harness/testes/testar-passeios-galhetas-sono-unit.mjs   # idem, worker em processo (sem servidor)
node harness/testes/testar-cache-html.mjs
node harness/testes/testar-parceiro-qr.mjs                   # QR de indicação — nunca quebrar
node harness/testes/testar-barqueiros.mjs
node harness/testes/testar-textos-voucher.mjs
node harness/testes/testar-api.mjs
```

Banco local novo: aplique `harness/testes/schema-local.sql` no D1 local antes da
primeira rodada (o worker cria o restante com `CRIAR_ESQUEMA=1`, já no
`wrangler.toml` de testes). Nenhum teste grava em produção, cria reserva real ou
registra indicação de parceiro real; as chaves do `wrangler.toml` são as chaves
públicas de teste do Turnstile/Access.

## Limitações conhecidas deste ambiente

- **Turnstile externo inacessível** daqui: reserva válida via HTTP para em 503
  ("Verificação indisponível"), igual para todos os planos. O fechamento da
  reserva é conferido nos testes unitários com Turnstile simulado
  (`testar-passeios-galhetas-sono-unit.mjs`, `testar-pagamento.mjs`).
- `testar-pagamento-desligado.mjs` compara com um commit antigo (`git show
  d1ad1fc:...`) e só roda dentro do repositório com esse histórico.
- Falhas pré-existentes conhecidas (iguais antes/depois das mudanças de
  22/12/2026): `testar-cache-html` 65/68 e `testar-parceiro-qr` 10/12
  (disponibilidade com data passada e o 503 do Turnstile acima);
  `testar-barqueiros` passa 8 checagens e para na reserva do Boat com o mesmo
  503 do Turnstile; `testar-pagamento` (unitário) 33 OK e 5 falhas de
  aceite/L1, idênticas rodando contra a base anterior aos passeios novos.

## Achados abertos (22/12/2026, pegos pela harness, não mascarados)

1. **Trindade Diversão divergente:** `app.js` diz R$ 250 com voucher de R$ 60
   (comentário de 13/12/2026); `_worker.js`, card e meta dizem R$ 150 sem
   voucher, com atividade na água. O cliente vê um preço na reserva e o sistema
   cobra outro. Precisa decisão do dono sobre qual vale — a harness continua
   falhando nisso até sincronizar.
2. **Cabeça do Índio só no front:** está em PLANOS do `app.js` (R$ 100) mas não
   no `_worker.js` — igual ao estado anterior de Galhetas/Sono, a reserva dele
   não fecha. Sem card/página também.
