-- Erros de saldo (11/12/2026): OS das Saídas que ainda não deram baixa no SAP
-- (mov 201), por central × material. Ver js/erros-saldo.js. Seguro rodar mais
-- de uma vez. Rodar ANTES do deploy do front (sem a tabela, a aba só avisa).
--
-- Uma linha por EPISÓDIO: abre quando o par passa a ter OS pendente, fica
-- aberta (status aberto/reaberto) enquanto houver OS pendente e vai para o
-- histórico (status baixado) quando todas as OS do par deram baixa no SAP.
-- O analista escreve a conclusão e marca OK; se marcou OK e uma importação do
-- SAP posterior ainda mostra a OS pendente, o erro volta como reaberto.
-- Quem grava os eventos automáticos é o dono da categoria (ou o ADM, quando
-- a categoria não tem dono) — o mesmo critério das tratativas.

create table if not exists public.erros_saldo (
  id            uuid primary key default gen_random_uuid(),
  central       text not null,
  material      text not null,
  cod_material  text,
  peso          numeric not null default 0,
  os            jsonb not null default '[]'::jsonb,  -- [{os, data, peso}]
  status        text not null default 'aberto' check (status in ('aberto', 'reaberto', 'baixado')),
  conclusao     text,
  ok            boolean not null default false,
  ok_por        uuid,
  ok_por_nome   text,
  ok_em         timestamptz,
  aberto_em     timestamptz not null default now(),
  reaberto_em   timestamptz,
  baixado_em    timestamptz,
  atualizado_em timestamptz not null default now()
);

-- Um episódio aberto por par: dois navegadores nunca abrem o mesmo erro duas vezes.
create unique index if not exists erros_saldo_aberto_uk
  on public.erros_saldo (central, material) where status <> 'baixado';

alter table public.erros_saldo enable row level security;
drop policy if exists erros_saldo_ler on public.erros_saldo;
create policy erros_saldo_ler on public.erros_saldo for select to authenticated using (true);
drop policy if exists erros_saldo_inserir on public.erros_saldo;
create policy erros_saldo_inserir on public.erros_saldo for insert to authenticated with check (true);
drop policy if exists erros_saldo_alterar on public.erros_saldo;
create policy erros_saldo_alterar on public.erros_saldo for update to authenticated using (true) with check (true);
drop policy if exists erros_saldo_apagar on public.erros_saldo;
create policy erros_saldo_apagar on public.erros_saldo for delete to authenticated using ((select public.is_admin()));

-- Tempo real: a tabela e o alerta da Micro atualizam em todos os navegadores.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'erros_saldo'
  ) then
    alter publication supabase_realtime add table public.erros_saldo;
  end if;
end $$;
