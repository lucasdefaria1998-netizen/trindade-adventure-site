-- Parceiros indicadores cadastrados pelo QR do convite (/parceiro). O worker cria esta tabela sozinho
-- (garantirEsquemaParceiros); este arquivo existe para quem prefere aplicar a migração antes de publicar.
-- Fotos: data URL JPEG/WebP (até 330 mil caracteres cada), só saem pelo painel.
CREATE TABLE IF NOT EXISTS parceiros_indicadores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,
  responsavel TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  instagram TEXT NOT NULL DEFAULT '',
  descricao TEXT NOT NULL DEFAULT '',
  foto1 TEXT NOT NULL,
  foto2 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente',
  escaneamentos INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
