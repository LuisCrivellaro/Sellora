-- Sellora · Fase 2A — sites vendidos
--
-- Aditiva e reversível: só ADICIONA colunas anuláveis e um índice único parcial.
-- Nenhuma linha existente é apagada ou reescrita.
--
-- 1. projects.site (jsonb)          → site no ar: domínio, provedor, status, renovação e custos.
--                                     O servidor valida o conteúdo (projectSiteSchema) antes de gravar.
-- 2. transactions.source_key (text) → origem automática de um lançamento, ex.: "site:<projeto>:<custo>:<período>".
--    Índice único por dono: o mesmo vencimento de custo nunca vira dois lançamentos,
--    nem com duas abas ou dois computadores gravando ao mesmo tempo.
--
-- apply_changes descobre as colunas pelo catálogo (pg_attribute): a função não muda.
--
-- ── Reverter (rodar manualmente, depois de backup) ──────────────────────────
-- drop index if exists public.transactions_owner_source_key_key;
-- alter table public.transactions drop column if exists source_key;
-- alter table public.projects drop column if exists site;
-- (Reverter apaga essas informações; exporte antes em Configurações → Exportar.)

alter table public.projects
  add column if not exists site jsonb
    check (site is null or jsonb_typeof(site) = 'object');

alter table public.transactions
  add column if not exists source_key text
    check (source_key is null or char_length(source_key) between 1 and 200);

create unique index if not exists transactions_owner_source_key_key
  on public.transactions (owner_id, source_key)
  where source_key is not null;
