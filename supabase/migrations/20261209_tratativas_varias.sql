-- Várias tratativas por central × material × competência (09/12/2026).
-- Sequenciais: o app só abre uma nova quando a atual já está encerrada
-- (concluída, resolvida ou inconclusiva) — ver tratGarantir em js/tratativas.js.
-- Rodar ANTES do deploy do front. Seguro rodar mais de uma vez.
-- ponytail: sem trava no banco de "uma aberta por vez" (o status aberto é
-- derivado no navegador); dois analistas no mesmo segundo podem abrir duas.
alter table public.tratativas drop constraint if exists tratativas_central_material_competencia_key;
create index if not exists tratativas_cmc_idx on public.tratativas (central, material, competencia);
