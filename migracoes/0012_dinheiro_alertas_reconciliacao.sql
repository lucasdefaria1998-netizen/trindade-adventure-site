-- Correção dinheiro (22/12/2026, pós-InfinitePay): alertas de dinheiro gravados,
-- reconciliação de webhook e replay de transação barrado no banco.
--
-- ADITIVA e compatível com rollback para o deployment 31d40a2e: só cria tabelas e um
-- índice novos; o worker antigo ignora as tabelas. O único efeito sobre o código antigo
-- é o UNIQUE parcial abaixo recusar gravar o mesmo transaction_nsu em duas cobranças —
-- que é exatamente a proteção contra replay.
--
-- PRÉ-CHECAGEM antes de aplicar (se voltar linha, resolver a duplicidade na mão antes,
-- senão a criação do índice falha e nada é aplicado):
--   SELECT transaction_nsu, COUNT(*) AS n FROM cobrancas
--   WHERE transaction_nsu IS NOT NULL AND transaction_nsu != ''
--   GROUP BY transaction_nsu HAVING n > 1;

CREATE TABLE IF NOT EXISTS pagamento_alertas (
  id TEXT PRIMARY KEY,
  reserva_id TEXT,
  cobranca_id TEXT,
  tipo TEXT NOT NULL,
  detalhe TEXT,
  valor_centavos INTEGER,
  transaction_nsu TEXT,
  criado_em TEXT NOT NULL,
  resolvido_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_pagamento_alertas_abertos
  ON pagamento_alertas (resolvido_em, criado_em);

CREATE TABLE IF NOT EXISTS pagamento_reconciliacao (
  id TEXT PRIMARY KEY,
  reserva_id TEXT,
  cobranca_id TEXT,
  order_nsu TEXT,
  invoice_slug TEXT,
  transaction_nsu TEXT,
  tentativas INTEGER NOT NULL DEFAULT 0,
  ultimo_erro TEXT,
  proxima_tentativa_em TEXT,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,
  resolvido_em TEXT,
  UNIQUE (cobranca_id, transaction_nsu)
);
CREATE INDEX IF NOT EXISTS idx_pagamento_reconciliacao_pendentes
  ON pagamento_reconciliacao (resolvido_em, proxima_tentativa_em);

-- Replay barrado: uma transação do provedor confirma no máximo uma cobrança.
-- Parcial: cobranças aguardando (transaction_nsu NULL) não colidem entre si.
CREATE UNIQUE INDEX IF NOT EXISTS idx_cobrancas_transaction_nsu_unico
  ON cobrancas (transaction_nsu)
  WHERE transaction_nsu IS NOT NULL AND transaction_nsu != '';
