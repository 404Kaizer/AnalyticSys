-- Quem pode usar o Assistente (07/12/2026). O Supervisor (admin) sempre pode;
-- os demais perfis só com uma linha liberado = true. Sem linha = bloqueado.
-- Só o admin grava; cada um lê só a própria linha (o admin lê todas).
create table if not exists public.assistente_acesso (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  liberado       boolean not null default false,
  atualizado_por uuid default auth.uid(),
  atualizado_em  timestamptz not null default now()
);

alter table public.assistente_acesso enable row level security;

drop policy if exists assistente_acesso_select on public.assistente_acesso;
create policy assistente_acesso_select on public.assistente_acesso
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists assistente_acesso_admin on public.assistente_acesso;
create policy assistente_acesso_admin on public.assistente_acesso
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Liberar/bloquear vale na hora para quem está com o sistema aberto.
alter publication supabase_realtime add table public.assistente_acesso;
