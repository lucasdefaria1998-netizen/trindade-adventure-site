-- Scans do QR de indicação com data/hora (22/12/2026).
-- Além do contador agregado parceiros_indicadores.escaneamentos, cada leitura
-- de /p/<código> grava uma linha aqui para a visão diária do painel
-- ("escaneou hoje e (não) fechou"). Só cria tabela/índice; não altera dados.
CREATE TABLE IF NOT EXISTS parceiro_scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL,
  criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_parceiro_scans_criado
  ON parceiro_scans (criado_em, codigo);
