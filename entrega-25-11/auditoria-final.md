# Auditoria do site Trindade Adventure: versão revisada (25/11/2026)

A auditoria foi feita pelo **Sonnet 5.5** (relatório completo em `auditoria-sonnet.md`, 32 achados) e revisada pelo **Opus 5.5**. Na revisão, conferi os achados principais no código e no site no ar, ajustei a gravidade de alguns e acrescentei o que tinha ficado de fora. Nada foi alterado no site.

## Resumo

A base do site está boa:
- cada página tem título e descrição próprios, e a página de erro (404) é de verdade;
- o sitemap está certo;
- os cabeçalhos de segurança são bons e o painel de admin está protegido.

Os problemas que mais pesam estão em dois lugares: **o fim do caminho de compra** (Pix no celular e quem é avisado de um pagamento) e **o formulário de reserva para quem usa teclado ou leitor de tela**.

## O que conferi e como ficou cada ponto

| Achado | O Sonnet disse | Conferido | Gravidade final |
|---|---|---|---|
| F01 Foco some ao escolher data e horário | Crítico | **Confirmado no site no ar**: depois de clicar na data e no horário, o foco vai para o começo da página | **Alto**. A pessoa ainda consegue reservar, mas com teclado ou leitor de tela volta ao topo a cada escolha. É o primeiro a corrigir. |
| F02 Pix no celular: se a aba recarrega ao voltar do banco, some a tela | Alto | **Confirmado no código**: a tela do Pix não guarda a referência no endereço da página | **Alto**. O pagamento é confirmado no servidor, mas a pessoa não vê o código nem o botão do WhatsApp. A correção é pequena. |
| F03 Tela do Pix e "Reserva paga" sem anúncio para leitor de tela | Alto | Confirmado no código | Alto |
| F04 Ninguém é avisado de pagamento novo ou "pago sem vaga" | Alto | **Confirmado**: esses casos só vão para o registro interno do servidor | **Alto**. Hoje a equipe só sabe se abrir o painel ou se o cliente mandar o WhatsApp. |
| F05 Política de privacidade não cita CPF, Asaas e Turnstile | Alto | **Confirmado**: na primeira revisão anotei que a política citava o Asaas, mas essa menção é dos Termos do Passeio. A política não citava nem o Asaas, nem o CPF, nem a verificação anti-robô. O Sonnet estava certo. | Alto (LGPD), **corrigido em 25/11** |
| F06 Vídeo de abertura de 25 s sem botão de pausa perto | Alto | Confirmado. O site respeita "reduzir movimento" do celular, mas o botão "Pausar animações" fica no rodapé e não pausa o vídeo | Médio |
| F07 `www` sem DNS e `pages.dev` sem redirecionar | Alto | **Confirmado**, mas o `pages.dev` já indica ao Google o endereço oficial (canonical), então o risco para o SEO é baixo | **Médio** |
| F12 Duas fotos pré-carregadas que a página não usa | Médio | **Confirmado**: a abertura usa outra imagem e o carregamento antecipado gasta internet à toa no celular | Médio (correção rápida) |
| F15 Arquivo que falta fica 4 h guardado como "não existe" | Médio | Confirmado (`cache-control: max-age=14400` no 404) | Médio |
| F16 Cada página leva cerca de 200 KB com o texto de todas as outras | Médio | Confirmado (203 KB em `/contato`) | Médio |
| F17 A descrição de `/reservar` ainda fala "envie pelo WhatsApp" | Médio | **Confirmado** no site no ar | Médio (correção rápida) |
| F18 Sem `_routes.json`, o servidor atende também as fotos e os vídeos | Médio | Confirmado | Médio |

Os outros achados (F08 a F11, F13, F14, F19 a F32) fazem sentido pelo código e ficam como o Sonnet classificou. Não conferi cada um no site no ar.

## O que acrescentei

| Novo | Gravidade | O que é |
|---|---|---|
| R1 | **Alto** | **O código só existe neste computador.** Os últimos commits (pagamento, Pix, correções) não foram enviados ao GitHub. Se o computador quebrar, perde-se o trabalho. Falta rodar o `git push`. |
| R2 | **Alto** | **Pix ainda não testado com o Asaas de verdade.** Os testes automáticos usam um Asaas simulado. A conta oficial precisa de uma **chave Pix cadastrada**, senão o site mostra "pagamento indisponível". Faça um Pix real de valor baixo. |
| R3 | Alto | **Chaves do Asaas expostas no chat em 24/11.** Confirme no Asaas que essas chaves foram apagadas e que só a chave nova está ativa. |
| R4 | Médio | **Os testes do site têm 36 falhas antigas.** Elas escondem falhas novas, porque é preciso comparar com uma lista à mão. Vale atualizar os testes ao comportamento atual. |
| R5 | Médio | **Fotos novas ainda pendentes** para a Costa da Juatinga e o Saco Bravo, e falta confirmar com o Patrick os lugares nas fotos de drone (pendente desde 24/11). |

## Ordem sugerida para corrigir

**Rápido, 1 rodada de trabalho:**
1. F02: guardar a referência do Pix no endereço da página, para a tela voltar se a aba recarregar.
2. F01, F03 e F08: devolver o foco depois de escolher data e horário, e anunciar a tela do Pix, a "Reserva paga" e os erros.
3. F12 e F17: tirar as fotos que não são usadas e atualizar a descrição de `/reservar`.
4. F05: acrescentar à política de privacidade o CPF (usado só para o Pix, enviado ao Asaas, não guardado no site) e a verificação anti-robô.

**Depois:**
5. F04: aviso automático para a equipe a cada pagamento ou problema (e-mail ou WhatsApp).
6. F06: botão de pausar no próprio vídeo.
7. F07, F15, F16 e F18: ajustes de domínio, cache e tamanho das páginas.

**Com você (não é código):**
- R1: rodar o `git push`.
- R2: cadastrar a chave Pix no Asaas e fazer um Pix real pequeno.
- R3: conferir no Asaas que as chaves antigas foram apagadas.
- F19: decidir se o acesso ao painel continua pelo e-mail da Cloudflare.
- F20: ligar o backup do banco.

## Corrigido em 25/11 (rodada rápida)

| Achado | O que mudou |
|---|---|
| F01 | Depois de escolher a data ou o horário, o foco continua no botão escolhido. Testado no endereço de teste. |
| F02 | A tela do Pix guarda a referência no endereço da página. Se o celular recarregar a aba, ela volta com o mesmo QR code e o mesmo copia e cola, e continua esperando o pagamento. |
| F03 | A tela do Pix, a do cartão e a de "Reserva paga" levam o foco para o título, e o leitor de tela lê o que mudou. |
| F08 | Os avisos ficam na tela pelo menos 6 s e são anunciados pelo leitor de tela. |
| F12 | O carregamento antecipado agora é da foto certa da abertura (a do vídeo). |
| F17 | A descrição de `/reservar` fala de reserva e pagamento pelo site, e a da home não cita mais "hospedagens". |
| F05 | A política de privacidade (atualizada em 25/11) explica: CPF só no Pix, enviado ao Asaas e não guardado no site; dados do cartão só na página do Asaas; verificação anti-robô da Cloudflare; nome e WhatsApp guardados no navegador durante o pagamento, apagados em até 2 dias. |
| F22 | O QR code e o botão Copiar têm nomes que o leitor de tela entende. |

Testes: pagamento 147/147 (2 novos para a volta do Pix), pagamento desligado 126/126, API 250/250. Nos testes do site, só as 36 falhas antigas de sempre.
