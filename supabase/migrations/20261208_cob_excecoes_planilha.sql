-- Regras de exceção da Cobrança vindas da fórmula da planilha antiga (08/12/2026).
-- Rodar no SQL Editor do Supabase (projeto kgbmswykhqhmcajxlvri).
-- Pode rodar de novo: regra igual já existente não é duplicada.
--
--   MANUAL  : CIMENTO TUPI (CARANDAÍ) só nas centrais CAX e CRP (por enquanto).
--   CONSUMO : 15 materiais da lista (qualquer fornecedor). O SEFAZ é importado com trim,
--             por isso o " BRAS-LIMP SHAMPOO..." com espaço no início vira o mesmo
--             texto sem espaço; a versão com espaço duplo continua separada.
--   CLIENTE : APOLO na PAD; OUTEIRO na ITV, VIV e MAC.
--
-- Fornecedor: CNPJ achado pelo NOME no cadastro da Cobrança (cob_fornecedores);
-- todas as filiais com o mesmo nome entram. Central: alias das filiais igual à
-- sigla ou sigla + número (ex.: CAX ou CAX1). O SELECT do fim mostra o que não
-- foi achado — esse caso precisa ser criado à mão na tela de Exceções.

with
consumo(material) as (values
  ('BRAS-LIMP BAU B20 - BB60'),
  ('BRAS-LIMP BAU B20 - BB50'),
  ('ADI-CRIL S28 - BB5'),
  ('BRAS-MOLD B630 - BB50'),
  ('ADI-CRIL S28 - BB20'),
  ('BRAS-MOLD B30 - BB50'),
  ('DURO-BRAS - BB20'),
  ('DURO-BRAS - BB5'),
  ('AMOSTRA DE ADITIVOS PARA CONCRETO'),
  ('DIVERSOS PARA ADITIVO'),
  ('PEDRA BRITADA BC'),
  ('BICA CORRIDA GROSSA'),
  ('BICA CORRIDA'),
  ('BRAS-LIMP SHAMPOO S20  - BB50'),
  ('BRAS-LIMP SHAMPOO S20 - BB50')
),
forn_central(nome, sigla, descricao) as (values
  ('CIMENTO TUPI S/A - EM RECUPERACAO JUDICIAL (CARANDAÍ)', 'CAX', 'MANUAL (planilha) — cobrança tratada direto'),
  ('CIMENTO TUPI S/A - EM RECUPERACAO JUDICIAL (CARANDAÍ)', 'CRP', 'MANUAL (planilha) — cobrança tratada direto'),
  ('INDUSTRIA E COMERCIO APOLO LTDA',                        'PAD', 'CLIENTE (planilha)'),
  ('PEDREIRA OUTEIRO INDUSTRIA E COMERCIO DE PEDRAS LTDA',   'ITV', 'CLIENTE (planilha)'),
  ('PEDREIRA OUTEIRO INDUSTRIA E COMERCIO DE PEDRAS LTDA',   'VIV', 'CLIENTE (planilha)'),
  ('PEDREIRA OUTEIRO INDUSTRIA E COMERCIO DE PEDRAS LTDA',   'MAC', 'CLIENTE (planilha)')
),
centrais as (select distinct alias from public.filiais where alias is not null),
novas as (
  select null::text as cnpj, null::text as central, c.material, 'CONSUMO (planilha)' as descricao
  from consumo c
  union all
  select distinct f.cnpj, ce.alias, null::text, fc.descricao
  from forn_central fc
  join public.cob_fornecedores f on upper(trim(f.nome)) = upper(fc.nome)
  join centrais ce on upper(trim(ce.alias)) = fc.sigla or upper(trim(ce.alias)) ~ ('^' || fc.sigla || '[0-9]+$')
)
insert into public.cob_excecoes (cnpj_fornecedor, central, material, descricao)
select n.cnpj, n.central, n.material, n.descricao
from novas n
where not exists (
  select 1 from public.cob_excecoes x
  where x.regional is null and x.emissao_de is null and x.emissao_ate is null
    and x.cnpj_fornecedor is not distinct from n.cnpj
    and x.central is not distinct from n.central
    and x.material is not distinct from n.material
);

-- Conferência: linha com "false" = não achou o fornecedor (nome diferente no
-- cadastro) ou a central (sigla diferente nas filiais) → criar à mão na tela.
select fc.nome, fc.sigla,
  exists (select 1 from public.cob_fornecedores f where upper(trim(f.nome)) = upper(fc.nome)) as fornecedor_achado,
  exists (select 1 from public.filiais ce where upper(trim(ce.alias)) = fc.sigla or upper(trim(ce.alias)) ~ ('^' || fc.sigla || '[0-9]+$')) as central_achada
from (values
  ('CIMENTO TUPI S/A - EM RECUPERACAO JUDICIAL (CARANDAÍ)', 'CAX'),
  ('CIMENTO TUPI S/A - EM RECUPERACAO JUDICIAL (CARANDAÍ)', 'CRP'),
  ('INDUSTRIA E COMERCIO APOLO LTDA', 'PAD'),
  ('PEDREIRA OUTEIRO INDUSTRIA E COMERCIO DE PEDRAS LTDA', 'ITV'),
  ('PEDREIRA OUTEIRO INDUSTRIA E COMERCIO DE PEDRAS LTDA', 'VIV'),
  ('PEDREIRA OUTEIRO INDUSTRIA E COMERCIO DE PEDRAS LTDA', 'MAC')
) as fc(nome, sigla);
