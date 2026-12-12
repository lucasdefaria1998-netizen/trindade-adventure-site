# Site × catálogo do WhatsApp — relatório (24/11/2026)

Nada foi publicado nem enviado ao GitHub: as mudanças estão no commit local da branch `feat/pousadas-parceiro-qr`. Preços não mudaram. O Asaas continua desligado.

## O que mudou

| Passeio | Mudança |
|---|---|
| Trindade Essencial | Descrição com Praia do Cachadaço, snorkel na piscina natural e Pedra que Engole. Incluso: "Guia acompanhando o grupo" e "Equipamento de snorkel". Roteiro com uma parada nova, a Pedra que Engole (agora 6 paradas). Cartão da home com "Snorkel e Pedra que Engole". Novas descrições no Google (meta e JSON-LD). |
| Trindade Adventure | Incluso: "Guia credenciado" e "Equipamento de snorkel". Divergências marcadas (abaixo). |
| Mamanguá | Texto, inclusos, roteiro (Paraty-Mirim → Praia do Cruzeiro → Pico do Pão de Açúcar → mirante → volta), horário a confirmar, vagas, avisos e pagamento 50/50. |
| Saco Bravo | Ponta Negra + Cachoeira do Saco Bravo: roteiro, encontro 7h40 e saída 8h na Praia dos Ranchos, 8 a 9 h no total, volta entre 16h30 e 17h, avisos de trilha difícil e pagamento só depois de confirmar barqueiro e condutor. |
| Costa da Juatinga | Roteiro (Ranchos → Brava → Galheta → piscina da Galheta → Antigos → Sono → volta), inclusos, almoço não incluso, avisos e pagamento 50/50. A página abre normalmente (testado). |
| City tour Paraty | Caminhada guiada ao anoitecer: encontro na Praça do Chafariz às 18h45, das 19h às 21h. Roteiro, incluso, não incluso e transporte opcional. |
| Pescaria | Informações (Praia dos Ranchos a confirmar, 3 h, de 3 a 4 pessoas, barco motorizado), avisos e pagamento 50/50 por Pix ou cartão. |
| Fotos | Quatro quadros dos vídeos de drone do Drive nas galerias do Essencial (2 novas, sendo que uma substitui a "FOTO PROVISÓRIA") e do Adventure (2 novas, sendo que uma substitui o cardume de baixa resolução). |

## PENDENTE_LUCAS (13 marcações no `site/index.html`)

| Onde | Site hoje | Catálogo |
|---|---|---|
| Essencial, incluso | Sem água (retirada de todos os passeios a pedido do cliente em 20/11) | Água mineral inclusa |
| Adventure, duração | ≈ 3 h | ≈ 4 h |
| Adventure, almoço | Voucher de R$ 60 por pessoa | Almoço em restaurante parceiro incluso |
| Adventure, roteiro | "Cachoeira da Pedra que Engole" no retorno | Pedra que Engole antes do Cachadaço, sem citar cachoeira |
| Adventure, água | Sem água (20/11) | 1 água mineral por participante |
| Adventure, pagamento | Sinal de 30% por Pix | 30% na confirmação, 70% até 15 min antes; mesmo dia 100% na hora |
| Trindade Boat | R$ 400, ≈ 8 h | Não existe no catálogo |
| Mamanguá | Traslado Trindade → Paraty-Mirim, e "translado" na tabela de preço (24/11) | Não fala de traslado; o embarque é em Paraty-Mirim |
| Saco Bravo | Tabela de preço: "snorkel, translado e guia turístico" | Barco, condutor local, acompanhamento; sem snorkel nem translado |
| Costa da Juatinga | Tabela de preço: "snorkel, translado e guia turístico" | Snorkel mediante confirmação; operador parceiro; sem translado nem guia |
| City tour | R$ 200 por pessoa | Valor sob consulta |
| Pescaria | Valor fixo de R$ 500 | Valor informado pelo WhatsApp |
| Home, "Como funciona" e FAQ | Sinal de 30% para tudo | 30/70 nas trilhas e 50/50 nos passeios de barco |

Fora do site:
- **Voo de parapente:** está no catálogo, mas o site não tem página. Não foi criada.
- **Nomes dos lugares nas fotos novas:** os vídeos não têm GPS. O texto alternativo descreve a cena sem nomear a praia. Confirmar com o Patrick.

## Testes

| Teste | Resultado |
|---|---|
| testar-api | 250/250 |
| testar-parceiros | 49/49 |
| testar-login | 12/12 |
| testar-pagamento | 127/127 |
| testar-pagamento-desligado | 126/126 |
| testar-http | 40 falhas, as mesmas 40 da base de antes; nenhuma nova |
| check-versao | OK |

Também testei a comissão do vendedor do começo ao fim:
1. Cadastro do vendedor e aprovação.
2. QR `/p/<código>` → redireciona para o site, que guarda o código.
3. Reserva de 3 pessoas → aparece no painel do vendedor como R$ 30 "aguardando".
4. A equipe confirma a reserva → passa a R$ 30 "a receber".
5. "Marcar comissão como paga" → R$ 30 "já recebido".

## Prints (celular, 390 px)
`entrega-24-11/prints/`: 1-essencial, 2-adventure, 3-saco-bravo, 4-city-tour, 5-pescaria.
