-- Aba Acordos: nota mãe com vários materiais, cada um com o seu saldo (30/11/2026).
-- acordo_vinculos.material: o material (nome do item no SEFAZ) do qual a filha
-- retira, escolhido à mão quando o nome do material da filha não casa com nenhum
-- item da nota mãe. Vazio = o sistema reparte pelo nome. Seguro rodar mais de uma vez.
alter table public.acordo_vinculos add column if not exists material text;
