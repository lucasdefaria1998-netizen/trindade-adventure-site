-- InfinitePay Checkout Integrado (22/12/2026): colunas do provedor em cobrancas.
-- Aplicar no D1 junto do deploy (o worker também cria com CRIAR_ESQUEMA=1 em teste local).
ALTER TABLE cobrancas ADD COLUMN provedor TEXT NOT NULL DEFAULT 'asaas';
ALTER TABLE cobrancas ADD COLUMN order_nsu TEXT;
ALTER TABLE cobrancas ADD COLUMN invoice_slug TEXT;
ALTER TABLE cobrancas ADD COLUMN transaction_nsu TEXT;
CREATE INDEX IF NOT EXISTS idx_cobrancas_order_nsu ON cobrancas (order_nsu);
