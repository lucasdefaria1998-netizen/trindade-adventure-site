-- QRs em branco (07/12/2026): vagas pré-numeradas de parceiro (V01… vendedores, P01… parceiros).
-- Aditiva e idempotente: não muda nenhuma linha existente. O worker também cria a coluna e o índice sozinho
-- (garantirEsquemaParceiros); este arquivo é para quem prefere aplicar antes de publicar.
-- Se o ALTER responder "duplicate column name: vaga", a coluna já existe: pode ignorar e rodar só o índice.
-- O status 'vaga' não precisa de DDL: status é TEXT sem CHECK.
ALTER TABLE parceiros_indicadores ADD COLUMN vaga TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_parceiros_vaga ON parceiros_indicadores (vaga) WHERE vaga IS NOT NULL;
