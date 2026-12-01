-- Tratativas (01/12/2026): substituem as ocorrências comuns (não-DAI). Ver
-- js/tratativas.js. Rodar ANTES do deploy do front. Seguro rodar mais de uma vez.
--
--   tratativas               : uma por central × material × competência (mês da
--                              variação). Prazo, faixa e escalonamento automáticos
--                              pela criticidade; status manual opcional.
--   variacao_comentarios     : ganha tratativa_id (andamentos), tipo ('comentario'
--                              ou 'evento' automático, com evento_chave única por
--                              tratativa) e nf_chave (comentário de NF da Cobranças).
--   contatos_escalonamento   : contato por central, por regional e da Gerência.
--
-- Todos os autenticados leem tudo (decisão de 01/12/2026). Mês fechado
-- (periodo_fechamentos) deixa a tratativa somente leitura — exceto para o
-- SQL Editor/migração (auth.uid() nulo).

create table if not exists public.tratativas (
  id              uuid primary key default gen_random_uuid(),
  central         text not null,
  material        text not null,
  competencia     text not null check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  faixa           text not null check (faixa in ('bom', 'atencao', 'urgente', 'critico')),
  faixa_abertura  text not null check (faixa_abertura in ('bom', 'atencao', 'urgente', 'critico')),
  faixa_desde     date not null,
  prazo           date not null,
  kg_ref          numeric,
  kg_atual        numeric,
  status_manual   text check (status_manual in ('em_apuracao', 'aguardando', 'resolvido', 'inconclusivo')),
  concluida_em    date,
  vencida_em      date,
  contato_nome    text,
  contato_tel     text,
  contato_email   text,
  origem          text not null default 'variacao' check (origem in ('variacao', 'migrada')),
  oc_origem       text,
  user_id         uuid default auth.uid(),
  autor_nome      text,
  created_at      timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  unique (central, material, competencia)
);

-- Mês fechado = somente leitura (o SQL Editor passa: auth.uid() nulo).
create or replace function public.tratativa_mes_fechado(comp text)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from public.periodo_fechamentos
                  where fechado and ano::int = split_part(comp, '-', 1)::int and mes::int = split_part(comp, '-', 2)::int)
$$;

create or replace function public.tratativas_trava()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and public.tratativa_mes_fechado(coalesce(new.competencia, old.competencia)) then
    raise exception 'Mes fechado: a tratativa esta somente leitura.';
  end if;
  if tg_op = 'UPDATE' then new.atualizado_em := now(); end if;
  return new;
end $$;
drop trigger if exists tratativas_trava on public.tratativas;
create trigger tratativas_trava before insert or update on public.tratativas
  for each row execute function public.tratativas_trava();

alter table public.tratativas enable row level security;
drop policy if exists tratativas_ler on public.tratativas;
create policy tratativas_ler on public.tratativas for select to authenticated using (true);
drop policy if exists tratativas_inserir on public.tratativas;
create policy tratativas_inserir on public.tratativas for insert to authenticated with check (true);
drop policy if exists tratativas_alterar on public.tratativas;
create policy tratativas_alterar on public.tratativas for update to authenticated using (true) with check (true);
drop policy if exists tratativas_apagar on public.tratativas;
create policy tratativas_apagar on public.tratativas for delete to authenticated using ((select public.is_admin()));

-- ── Comentários ────────────────────────────────────────────────────────────
alter table public.variacao_comentarios add column if not exists tratativa_id uuid references public.tratativas(id) on delete set null;
alter table public.variacao_comentarios add column if not exists tipo text not null default 'comentario';
alter table public.variacao_comentarios add column if not exists evento_chave text;
alter table public.variacao_comentarios add column if not exists nf_chave text;
-- Comentário de NF não tem material (e pode não ter central).
alter table public.variacao_comentarios alter column central drop not null;
alter table public.variacao_comentarios alter column material drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'variacao_comentarios_tipo_chk') then
    alter table public.variacao_comentarios add constraint variacao_comentarios_tipo_chk check (tipo in ('comentario', 'evento'));
  end if;
  -- Evento automático gravado uma vez só, mesmo com dois navegadores
  -- calculando ao mesmo tempo (NULLs não colidem: comentário comum passa).
  if not exists (select 1 from pg_constraint where conname = 'variacao_comentarios_evento_uk') then
    alter table public.variacao_comentarios add constraint variacao_comentarios_evento_uk unique (tratativa_id, evento_chave);
  end if;
end $$;
create index if not exists variacao_comentarios_tratativa_idx on public.variacao_comentarios (tratativa_id);
create index if not exists variacao_comentarios_nf_idx on public.variacao_comentarios (nf_chave) where nf_chave is not null;

create or replace function public.variacao_comentarios_trava_tratativa()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.tratativa_id is not null and auth.uid() is not null and exists (
    select 1 from public.tratativas t where t.id = new.tratativa_id and public.tratativa_mes_fechado(t.competencia)
  ) then
    raise exception 'Mes fechado: a tratativa esta somente leitura.';
  end if;
  return new;
end $$;
drop trigger if exists variacao_comentarios_trava_tratativa on public.variacao_comentarios;
create trigger variacao_comentarios_trava_tratativa before insert on public.variacao_comentarios
  for each row execute function public.variacao_comentarios_trava_tratativa();

-- ── Contatos de escalonamento ──────────────────────────────────────────────
create table if not exists public.contatos_escalonamento (
  id            uuid primary key default gen_random_uuid(),
  nivel         text not null check (nivel in ('central', 'regional', 'gerencia')),
  chave         text not null,   -- nome da central / da regional; 'GERENCIA'
  nome          text,
  telefone      text,
  email         text,
  atualizado_em timestamptz not null default now(),
  unique (nivel, chave)
);
alter table public.contatos_escalonamento enable row level security;
drop policy if exists contatos_esc_ler on public.contatos_escalonamento;
create policy contatos_esc_ler on public.contatos_escalonamento for select to authenticated using (true);
drop policy if exists contatos_esc_gravar on public.contatos_escalonamento;
create policy contatos_esc_gravar on public.contatos_escalonamento for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ── Realtime ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tratativas') then
    alter publication supabase_realtime add table public.tratativas;
  end if;
end $$;
