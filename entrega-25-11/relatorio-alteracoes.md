# Alterações de 25/11/2026: fotos, Costa da Juatinga, banana boat e cadastro de parceiros

Tudo testado no endereço de teste (https://preview-parceiros-qr.trindade-adventure.pages.dev). O site oficial ainda não recebeu.

## O que mudou, arquivo por arquivo

| Arquivo | Mudança |
|---|---|
| `site/assets/otim/*.webp` e `site/assets/*.webp` | 8 fotos novas em WebP (versões 480/640/960/1080 e o original), com os metadados limpos. |
| `site/index.html` | **Trindade Boat:** as 3 fotos antigas saíram e entraram 5 novas, na home e na página do passeio. A primeira é a enseada (1.080 px, nítida), que virou a capa da página. Seguem as duas da Praia do Sono, a praia com o barco e o balanço da Galheta. O texto alternativo credita "FotosIncriveis.com.br (uso autorizado)". **Essencial:** os peixes debaixo d'água entram como última foto. **Adventure:** o cardume na areia entra como última foto. **Mamanguá:** a Praia do Cruzeiro entra como última foto. As fotos pequenas (cerca de 500 px) ficam só no fim das galerias, nunca como capa. **Costa da Juatinga:** saíram o cartão da home, a página do passeio, a rota e as menções no formulário de reserva e nos termos (a frase do Saco Bravo "barco pela Costa da Juatinga" ficou, porque é o nome do lugar). **Banana boat:** bloco "Adicional do passeio · Banana Boat" nas páginas do Essencial e do Adventure, com texto, R$ 50 por pessoa e o botão "Reservar com banana boat". |
| `site/estilo.css` | Estilo do bloco do banana boat, com o espaço do vídeo escondido até ele chegar. |
| `site/_worker.js` | Juatinga fora da lista de passeios sob consulta. O endereço `/passeios/juatinga` redireciona (301) para `/passeios`. Novo tipo **Barqueiro**, tratado como o Vendedor: pessoa física, uma foto, só QR de indicação, sem voucher de balcão e com a mesma comissão de R$ 10 por pessoa. |
| `site/app.js` | Mesmo redirecionamento da Juatinga para quem navega dentro do site. |
| `site/sitemap.xml` | Juatinga fora do sitemap (16 endereços). |
| `site/parceiro.html` e `site/parceiro.js` | Três abas: **Negócio parceiro**, **Vendedor** e **Barqueiro**. No negócio, a categoria agora é só Restaurante, Pousada ou Estacionamento. A aba Barqueiro tem os mesmos campos e validações do Vendedor, mudando os textos. O link `/parceiro#barqueiro` abre direto na aba. |
| `site/painel-parceiro.js` | O painel do barqueiro mostra "Barqueiro" e as comissões, igual ao do vendedor. |
| `site/admin.html` | Os parceiros cadastrados aparecem em abas com a contagem de cada uma: Restaurante, Pousada, Estacionamento, Vendedor e Barqueiro. A aba "Outros", para tipos antigos, só aparece se houver algum. |
| `testes/testar-parceiros.mjs` | 3 testes novos do Barqueiro. |
| `testes/testar-http.mjs` | Contagens atualizadas: sitemap 16, páginas 17, sem Juatinga, e a capa nova do Boat. |

## Testes

- Pagamento 150/150, pagamento desligado 126/126, API 250/250 e parceiros 52/52.
- Site: 36 falhas, as mesmas antigas; nenhuma nova.
- No endereço de teste, conferi:
  - as 5 fotos do Boat;
  - as fotos novas no Essencial e no Mamanguá;
  - `/passeios/juatinga` levando para `/passeios`;
  - o bloco do banana boat;
  - as 3 abas do cadastro, com a categoria limitada às 3 opções e o Barqueiro pedindo uma foto só;
  - a aba Vendedor, igual à de antes.
- As abas do painel `/admin` não foram vistas na tela, porque o painel exige login. O script passou na checagem de sintaxe.

## Pendente

- **Vídeo do banana boat.** O espaço já está no HTML (`data-video-banana`, escondido). Quando o vídeo chegar, eu gero as versões leves, coloco o `<video>` e tiro o `hidden`. Não há nada a refazer.
- **Sofá aquático.** O texto pedia o banana boat "no mesmo formato do sofá aquático", mas o site não tem essa seção. O banana boat ganhou um formato próprio, confirmado com você.

## Análise da estrutura e riscos

1. **Links antigos da Juatinga** (Google, Instagram, QR impresso): levam para `/passeios` com redirecionamento permanente. O Google tira a página do índice com o tempo. Não havia nenhuma reserva da Juatinga no banco.
2. **Comissão do Barqueiro:** apliquei a mesma regra do Vendedor (R$ 10 por pessoa indicada que paga), porque o pedido era "mesmo fluxo". Se o barqueiro deve ganhar outro valor, é uma linha no servidor.
3. **Categorias antigas de parceiro** (Comércio, Guia / agência, Outro): o servidor continua aceitando, para não quebrar cadastros antigos (hoje não há nenhum). No painel, elas caem na aba "Outros".
4. **Fotos pequenas:** as fotos dos peixes, do Mamanguá e do balanço têm cerca de 500 px. No fim das galerias ficam boas no celular, mas um pouco moles no computador. Vale trocar pelas originais em alta quando tiver.
5. **Direitos das fotos do Boat:** usadas com a autorização informada por você, com crédito no texto alternativo. Guarde a autorização por escrito do FotosIncriveis.
6. **Arquivo que falta guardado como 404 por 4 h** (achado F15 da auditoria): logo depois de publicar, uma foto respondeu 404 por alguns segundos. No site oficial, eu confiro todas as fotos novas depois de publicar.
7. **Nada foi refatorado.** As mudanças reaproveitam os componentes que já existiam: galeria, cartão de consulta, abas do cadastro e tipo pessoa do Vendedor.
