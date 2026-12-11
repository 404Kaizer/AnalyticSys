-- Erros de saldo: data e hora da última conferência do ADM (11/12/2026).
-- Uma linha só (id = 1), gravada pelo navegador do ADM a cada recálculo dos
-- erros, mesmo quando nada mudou. Ver js/erros-saldo.js. Seguro rodar mais de
-- uma vez. Depende de 20261211_erros_saldo.sql.

create table if not exists public.erros_saldo_conferencia (
  id             smallint primary key default 1 check (id = 1),
  conferido_em   timestamptz not null default now(),
  conferido_por  text
);

alter table public.erros_saldo_conferencia enable row level security;
drop policy if exists erros_saldo_conf_ler on public.erros_saldo_conferencia;
create policy erros_saldo_conf_ler on public.erros_saldo_conferencia for select to authenticated using (true);
drop policy if exists erros_saldo_conf_gravar on public.erros_saldo_conferencia;
create policy erros_saldo_conf_gravar on public.erros_saldo_conferencia for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'erros_saldo_conferencia'
  ) then
    alter publication supabase_realtime add table public.erros_saldo_conferencia;
  end if;
end $$;
