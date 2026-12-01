-- Migração das ocorrências comuns para tratativas (01/12/2026). Rodar no SQL
-- Editor DEPOIS de 20261201_tratativas.sql e do deploy do front. Seguro rodar
-- mais de uma vez: só pega ocorrência ainda sem tratativa_id.
--
-- Entram: ocorrências de estoque, não-DAI, COM material. Ficam de fora (e
-- continuam na lista antiga "DAI e histórico"): DAI/Ajuste Sistêmico, Insumos
-- e as sem material (decisão do Hugo, 01/12/2026).
--
-- Cada ocorrência vira, na tratativa de central × material × mês da abertura:
--   comentário  "Causa: Migrado de ocorrência. [número] motivo — descrição"
--   eventos     cada escalonamento, a conclusão / inconclusiva
-- Várias ocorrências do mesmo item no mesmo mês caem na MESMA tratativa.
-- Faixa (não existia na ocorrência) sai do nível de escalonamento:
--   Central → Atenção · Regional/Supervisor → Urgente · Gerência → Crítico.
-- Central: a SIGLA do cadastro (alias, o nome da Micro); sem cadastro, o texto gravado.
-- Os vínculos antigos (variacao_comentarios.oc_id) passam a apontar para a tratativa.

alter table public.ocorrencias add column if not exists tratativa_id uuid references public.tratativas(id) on delete set null;

do $$
declare
  o        record;
  h        jsonb;
  v_id     uuid;
  v_central text;
  v_abert  date;
  v_comp   text;
  v_nivel  int;
  v_faixa  text;
  v_prazo  date;
  v_aberta boolean;
  v_n      int := 0;
begin
  for o in
    select * from public.ocorrencias
     where tratativa_id is null
       and not coalesce(origem_ajuste_sistemico, false)
       and coalesce(tipo, 'estoque') <> 'insumos'
       and nullif(trim(coalesce(material, '')), '') is not null
       and nullif(left(coalesce(data_abertura::text, ''), 10), '') is not null
     order by data_abertura, criado_em
  loop
    -- Registros antigos gravavam "SIGLA: NOME" — vale a sigla.
    v_central := trim(case when position(': ' in coalesce(o.central, '')) > 0 then split_part(o.central, ': ', 1) else coalesce(o.central, '') end);
    v_central := coalesce((
      select nullif(trim(coalesce(f.alias, '')), '') from public.filiais f
       where upper(trim(f.origem)) = upper(v_central) or upper(trim(f.alias)) = upper(v_central)
       order by (nullif(trim(coalesce(f.alias, '')), '') is null) limit 1), v_central);
    v_abert := left(o.data_abertura::text, 10)::date;
    v_comp  := to_char(v_abert, 'YYYY-MM');
    v_nivel := coalesce((
      select max((e->>'nivel')::int) from jsonb_array_elements(coalesce(o.hierarquia, '[]'::jsonb)) e), 0);
    v_faixa := case when v_nivel >= 3 then 'critico' when v_nivel >= 1 then 'urgente' else 'atencao' end;
    v_prazo := coalesce(nullif(left(coalesce(o.data_limite::text, ''), 10), '')::date, v_abert + 6);
    v_aberta := not coalesce(o.concluida, false) and not coalesce(o.inconclusiva, false);

    insert into public.tratativas (central, material, competencia, faixa, faixa_abertura, faixa_desde, prazo,
                                   status_manual, concluida_em, contato_nome, contato_tel, origem, oc_origem,
                                   user_id, autor_nome, created_at)
    values (v_central, trim(o.material), v_comp, v_faixa, v_faixa, v_abert, v_prazo,
            case when coalesce(o.concluida, false) then 'resolvido' when coalesce(o.inconclusiva, false) then 'inconclusivo' end,
            case when coalesce(o.concluida, false) then nullif(left(coalesce(o.data_conclusao::text, ''), 10), '')::date end,
            nullif(o.operador, ''), nullif(o.contato, ''), 'migrada', coalesce(o.numero, o.id),
            o.user_id, o.criado_por_nome, coalesce(to_timestamp(o.criado_em::bigint / 1000.0), v_abert::timestamptz))
    on conflict (central, material, competencia) do nothing
    returning id into v_id;

    if v_id is null then
      select id into v_id from public.tratativas where central = v_central and material = trim(o.material) and competencia = v_comp;
      -- Outra ocorrência do mesmo item/mês ainda aberta reabre a tratativa.
      if v_aberta then
        update public.tratativas set status_manual = null, concluida_em = null where id = v_id;
      end if;
    end if;

    insert into public.variacao_comentarios (central, material, data, data_comentario, texto, tipo, tratativa_id, user_id, autor_nome)
    values (v_central, trim(o.material), v_abert, v_abert,
            'Causa: Migrado de ocorrência. [' || coalesce(o.numero, o.id) || '] ' || coalesce(o.motivo, '')
              || case when nullif(o.descricao, '') is not null then ' — ' || o.descricao else '' end,
            'comentario', v_id, o.user_id, o.criado_por_nome);

    for h in select * from jsonb_array_elements(coalesce(o.hierarquia, '[]'::jsonb)) loop
      insert into public.variacao_comentarios (central, material, data, data_comentario, texto, tipo, tratativa_id, user_id, autor_nome)
      values (v_central, trim(o.material),
              coalesce(nullif(left(coalesce(h->>'data', ''), 10), '')::date, v_abert),
              coalesce(nullif(left(coalesce(h->>'data', ''), 10), '')::date, v_abert),
              '[' || coalesce(o.numero, o.id) || '] Escalonada para '
                || case (h->>'nivel')::int when 0 then 'Central' when 1 then 'Regional' when 2 then 'Supervisor do Setor' else 'Gerência' end
                || coalesce(' por ' || nullif(h->>'acionadoPor', ''), '')
                || coalesce(': ' || nullif(h->>'motivo', ''), '') || '.',
              'evento', v_id, o.user_id, 'Migração');
    end loop;

    if coalesce(o.concluida, false) or coalesce(o.inconclusiva, false) then
      insert into public.variacao_comentarios (central, material, data, data_comentario, texto, tipo, tratativa_id, user_id, autor_nome)
      values (v_central, trim(o.material),
              coalesce(nullif(left(coalesce(case when o.concluida then o.data_conclusao else o.data_inconclusiva end::text, ''), 10), '')::date, v_abert),
              coalesce(nullif(left(coalesce(case when o.concluida then o.data_conclusao else o.data_inconclusiva end::text, ''), 10), '')::date, v_abert),
              '[' || coalesce(o.numero, o.id) || '] '
                || case when o.concluida then 'Concluída' || coalesce(': ' || nullif(o.desc_conclusao, ''), '')
                        else 'Inconclusiva' || coalesce(': ' || nullif(o.motivo_inconclusiva, ''), '') end || '.',
              'evento', v_id, o.user_id, 'Migração');
    end if;

    update public.ocorrencias set tratativa_id = v_id where id = o.id and user_id is not distinct from o.user_id;
    -- Vínculo antigo do modal de comentários → evento da tratativa.
    update public.variacao_comentarios
       set tratativa_id = v_id, tipo = 'evento',
           texto = coalesce(texto, 'Ocorrência ' || coalesce(oc_numero, oc_id) || ' aberta (migrada para esta tratativa).')
     where oc_id = o.id and tratativa_id is null;
    v_n := v_n + 1;
  end loop;
  raise notice 'Ocorrências migradas: %', v_n;
end $$;

-- Conferência: quantas ficaram de fora e por quê.
select case when coalesce(origem_ajuste_sistemico, false) then 'DAI'
            when coalesce(tipo, 'estoque') = 'insumos' then 'Insumos'
            when nullif(trim(coalesce(material, '')), '') is null then 'Sem material'
            when tratativa_id is not null then 'Migrada'
            else 'Outra (sem data de abertura?)' end as situacao,
       count(*)
  from public.ocorrencias group by 1 order by 2 desc;
