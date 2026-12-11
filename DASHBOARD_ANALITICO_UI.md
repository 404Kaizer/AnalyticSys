# Dashboard Analítico — descrição completa da interface atual

> Descrito a partir do código-fonte, sem captura de tela. Objetivo: servir de base para um redesenho da interface.

---

## 1. Contexto do sistema

Sistema web interno de **controle de estoque de matéria-prima** em centrais (usinas de concreto). Cruza dois mundos:

- **Lançamentos (PUZL):** o operador da central mede e lança o estoque físico.
- **SAP:** movimentos contábeis (entradas, saídas/consumo, ajustes) com códigos de movimento.

O Dashboard Analítico é a tela de trabalho diário do **analista**. Ele usa a tela para achar onde o estoque físico não bate com o teórico, priorizar, tratar e fechar o mês.

**Tecnologia:** HTML + JavaScript puro (sem framework), CSS com variáveis. Ícones Tabler Icons. Uso em desktop, alta densidade de dados.

### 1.1 Glossário (necessário para entender a tela)

| Termo | Significado |
|---|---|
| **Regional** | Agrupamento de centrais (região). |
| **Central / Filial** | Uma usina. Os dois nomes aparecem na tela para a mesma coisa. |
| **Material** | Insumo (cimento, areia, brita, aditivo…). |
| **Categoria** | Família do material. Três grandes: **Aglomerantes**, **Agregados**, **Aditivos + Adições**. Cada categoria tem limites próprios de tolerância. |
| **Par** | Combinação central × material. É a unidade básica de análise. |
| **Cód SAP** | Código do material no SAP. Sem ele não há custo. |
| **Est. Inicial** | Saldo no início do período (saldo SAP / 1º lançamento). |
| **Entradas** | Compras, recebimentos e transferências entre centros (líquido de estornos). |
| **Saídas** | Consumo (e seu estorno). |
| **Outros / Ajustes** | Fechamento mensal, sucateamento, transferências entre materiais e códigos não classificados. |
| **Est. Final** | Último lançamento físico do período. |
| **Est. Teórico** | Ini + Entradas + Saídas + Ajustes. |
| **Variação** | Real − Teórico. Negativa = **desfalque** (falta). Positiva = **sobra**. |
| **Custo da variação** | Variação × custo médio do SAP. |
| **Saúde** | Nota 0–100% de uma central (ou material) com base nas variações. |
| **Níveis de criticidade** | **Crítico** > **Urgente** > **Atenção** > **Bom/Saudável**, mais **Sem lançamento** e **Sem saúde** (dados insuficientes). |
| **NF / OS pendente** | Nota fiscal (entrada) ou ordem de saída que existe na operação mas não foi integrada no SAP. O analista pode "considerar" essas pendências no cálculo. |
| **Divergência PUZL × SAP** | Diferença entre o que foi lançado e o que o SAP tem (duplicidade, peso, estorno, pendência…). Explica parte da variação. |
| **AUSENTE** | Selo usado quando falta um dado (estoque inicial, final ou custo). |
| **Capacidade / Est. Segurança** | Limites físicos do silo/baia cadastrados em Configurações. |
| **Fechamento / Inventário** | Fechamento mensal de estoque. Cada variação precisa ser **justificada** ou **ajustada**. |
| **Tratativa** | Acompanhamento de um caso (comentário com causa, status: em andamento, escalonado, concluída, inconclusiva, encerrada no fechamento). |

---

## 2. Onde fica e como se chega

- Menu lateral esquerdo, grupo **"Analítico"**, item **"Dashboard Analítico"** (ícone de gráfico de área, cor teal), subtítulo "por período e filial".
- Logo acima dele fica o **Dashboard Gerencial** (visão executiva, outra tela).
- O menu lateral fica recolhido por padrão e expande ao passar o mouse.

---

## 3. Estrutura geral da página (de cima para baixo)

1. **Barra de período** (sempre visível).
2. **Estado da página**, um de três:
   - **Vazio:** ícone grande + texto "Selecione um período e clique em **Analisar** para gerar o relatório".
   - **Carregando:** esqueleto (skeleton) da página.
   - **Conteúdo:** abas + conteúdo.
3. **Seletor de abas (visões):** Operações · Visão Micro · Visão Inventário · Visão Pendências. À direita das abas, uma legenda curta que muda conforme a aba.
4. **Conteúdo da aba ativa.**
5. **Modais** abertos a partir do conteúdo.

---

## 4. Barra de período

Linha horizontal no topo da página.

**À esquerda:**
- **Botão de calendário** (ícone + texto "Selecionar período" ou o intervalo escolhido + seta). Abre um calendário suspenso para escolher data inicial e final.
- **Chips de atalho:** "Até hoje", "Até ontem", "Última terça", "Mês atual", "Mês anterior".

**À direita:**
- Botão primário **"Atualizar"** (ícone de recarregar). Roda a análise do período.
- Botão só com ícone **"×"** (Limpar).

O período vale para Operações, Visão Micro e Visão Pendências. A Visão Inventário tem o próprio seletor de mês.

---

## 5. Aba "Operações" (aba padrão)

É a **fila de ação** do analista. Layout em **duas colunas**: lista à esquerda, painel à direita. O painel muda conforme o que está selecionado na lista.

Legenda ao lado das abas: "Fila de ação dos últimos 30 dias".

### 5.1 Coluna esquerda — Lista

**Cabeçalho da lista (uma linha):**
- Botão **Início** (casa): volta ao painel geral, sem filtros e sem busca.
- **Agrupamento** (3 botões só com ícone): Por Regional (regional → central → itens), Por Central (central → itens), Por Material (material → centrais).
- **Campo de busca** (aceita vários termos separados por vírgula). Com busca, os resultados aparecem separados em seções "Regionais", "Centrais", "Materiais", e o agrupamento fica esmaecido.
- Botão **Filtros** (com contador). Abre um menu com:
  - **Aba da lista:** Todos, Fila, Na faixa, Sem lançamento, Erro de saldo, Integrar, Sem uso.
  - **Tratativa** (estado).
  - **Dimensões:** Regional, Central, Categoria, Material, Nível, Tipo (desfalque/sobra).
  - Botões Limpar / Aplicar.
- Botão **Recolher lista** (a lista vira uma faixa fina na lateral, com o texto "Lista · N na fila"; o painel ganha a largura toda; a escolha fica salva no navegador; tem animação).

**Segunda linha do cabeçalho:**
- Botões **E-mails** e **Exportar HTML** do painel.
- Chips **NF** e **OS**: mostram as pendências no escopo selecionado. O chip abre a lista de pendências. Um quadradinho dentro do chip liga/desliga "considerar essas pendências no cálculo" (estado marcado, desmarcado ou parcial).

**Corpo da lista (rolável), em árvore:**
- **Linha de grupo** (regional, central ou material):
  - seta expandir/recolher
  - ícone colorido do nível de saúde
  - nome em negrito + subtítulo (ex.: "3 centrais · 12 itens")
  - pílulas: contagem por nível (crítico/urgente/atenção/bom), contagem por estado de tratativa, NF/OS pendentes
  - à direita: variação total (kg, colorida) e custo (R$)
  - tooltip com a saúde em %
- **Linha de item** (par central × material):
  - ícone do nível
  - nome do material (ou da central, no agrupamento por material)
  - pílulas: tratativas, pendências, ocupação do silo
  - à direita: botão **Comentar / ocorrência**, variação e custo
- Ordenação: maior variação absoluta primeiro.
- Item selecionado fica destacado. Os outros ramos esmaecem.
- Estados vazios: "Nada com esses filtros", "Nada encontrado", "Nada nesta aba — o número de cada aba mostra onde está".

### 5.2 Coluna direita — Painel

O painel tem 5 modos, conforme a seleção.

#### a) Geral (nada selecionado)

De cima para baixo:

1. **Placar do fechamento**
   - Dias até o fechamento (ou "Fechamento hoje", ou "Atrasado há N dias" em vermelho se o mês anterior não fechou), com a data.
   - "X/Y tratados" + link "N sem tratamento" (aplica filtro).
   - Barra de progresso do fechamento com legenda (verde = tratados; vermelho = sem tratamento e prazo vencido; etc.).
   - Dois números grandes: **Variação do período** (kg, colorida) e **Custo** (R$), cada um com "na fila: …" embaixo.
2. **Dois cards lado a lado:**
   - **Saúde das centrais** (donut + total de centrais).
   - **Materiais por nível** (donut + total de pares).
   - Embaixo de cada donut, uma tabela por categoria (Aglomerantes, Agregados, Aditivos + Adições) com Saúde, Meta e:
     - centrais: "Centrais fora";
     - materiais: Participação, Fora e Resolução (% de tratativas encerradas que terminaram numa faixa melhor).
   - Clicar numa categoria abre o detalhe dela (com tendência).
   - Badges "?" de ajuda.
3. **Piores centrais** e **Piores materiais** (um card embaixo do outro): gráfico de colunas "do maior desfalque à maior sobra", com seletor **Top 5 / Top 10**.
4. **Ranking de Criticidade**
   - Botões **Visão Diretoria** e **Relatório Detalhado** (abrem modais de relatório).
   - Três colunas: **Crítico** ("Ação imediata · Escalar à gerência"), **Urgente** ("Atenção redobrada · Repassar aos regionais"), **Atenção** ("Alerta de escalada · Contatar operador").
   - Cada coluna tem contador, botão de copiar a lista e a lista de materiais.

#### b) Regional selecionada

Sub-abas: **Analítico · Giro e cobertura · Tratativas**.

Aba Analítico:
1. **Card resumo em 3 colunas:**
   - Saúde da regional (donut).
   - Tendência: variação do período, custo, **acumulado** (calculado em segundo plano, mostra "calculando…") e minigráfico da tendência da saúde.
   - Piores variações (top 5, central × material, com barra horizontal; clicáveis).
2. **Card de inventários:** gráfico de variação mês a mês, com seletor de meses (atalhos de quantidade de meses, modo).
3. **Centrais da regional:**
   - Alternador de tendência **Único / Separado**.
   - Filtro por criticidade dos materiais (Todos, Crítico, Urgente, Atenção, Bom, com contagem).
   - Cartões de central, ordenados pela pior saúde, cada um com minigráfico de tendência.
4. **Ações por criticidade:** um bloco por nível. Mostra materiais, centrais e variação, e lista as ações cadastradas em Configurações para cada categoria/nível.

Aba Giro e cobertura: compra × consumo por mês, giro e cobertura.
Aba Tratativas: linha do tempo de comentários e tratativas (filtro por tipo, botão "mais").

#### c) Central selecionada

Mesmas sub-abas. Aba Analítico = card resumo (3 colunas) + card de inventários. Sem a seção de centrais e sem ações.

#### d) Material selecionado (agrupamento por material)

Igual à central. O top 5 vira "Piores centrais".

#### e) Item selecionado (par central × material) — "Raio-X"

- **Cabeçalho:**
  - nome do material (título), central · regional · categoria;
  - chips de nível, **formato da variação** (deriva, degrau, herdada, início, serrote, irregular, erro, poucos pontos) e status da tratativa;
  - prazo;
  - botões **Movimentações** e **Enviar ao dono** (envia o caso ao responsável da categoria pelo chat);
  - botão fechar.
- **Sub-abas:** Analítico · Giro e cobertura · Tratativas.
- **Aba Analítico:**
  - Bloco de armazenagem: ocupação, capacidade, autonomia em dias.
  - **Modo Inventários (padrão):** gráfico de barras "Variação mês a mês" com acumulado. Clicar numa barra abre o mês.
  - **Modo mês:**
    - link "← Inventários";
    - alternador **Diário / Semanal**;
    - cards de KPI (os mesmos do modal de detalhe, ver §9);
    - gráfico de linha "Variação acumulada" com faixas de limite e marcas de comentários/ações (botão expandir);
    - tabela "Movimentações do período";
    - lista "Explicado × sem explicação (PUZL × SAP)".
- **Aba Tratativas:** "O que conferir" (hipóteses conforme o formato da variação) + "Linha do tempo".

#### f) Aba "Sem uso" (escolhida no menu de filtros)

Lista e painel próprios: pares com saldo parado há ≥ 60 dias (Atenção), ≥ 90 dias (Urgente) e ≥ 120 dias (Crítico). Tratativa por causa "Sem uso: sazonal / reserva estratégica / aguardando coleta / obra parada / outro".

---

## 6. Aba "Visão Micro"

Legenda: "Saúde e criticidade por filial e material" (ou "por material e central").

### 6.1 Barra de filtros (uma linha, no molde das Operações — 11/12/2026)

1. **Agrupamento** (3 botões só com ícone): Por Regional / Por Central / Por Material.
2. **Busca** (vários termos separados por vírgula): termo que casa com a regional mostra a regional inteira; com a central, o card inteiro; com o material, só as linhas dele. Soma-se aos filtros.
3. **Filtros** (botão com contador): um menu com seções recolhíveis e um único rodapé **Limpar tudo / Cancelar / Aplicar**:
   - **Regional**, **Central**, **Categoria**, **Material**: busca + checkboxes.
   - **Saúde**: Saudável, Atenção, Urgente, Crítico, Sem lançamento, Sem saúde.
   - **Variação**: tipo (Desfalque, Sobra) + "Aplicar em" (Regionais, Centrais, Materiais; sem "Regionais" quando não há blocos de regional).
   - **Capacidade** (fora do agrupamento por material): Provável erro de lançamento, Acima da capacidade, No limite, Ruptura, Abaixo do mínimo, Na faixa, Sem base.
4. **Recolher/Expandir Regionais** e **Recolher/Expandir Centrais** (botões com texto).
5. **Limpar Filtros** (só aparece com filtro ou busca ativos; limpa os dois).

### 6.2 Conteúdo — cartões em acordeão

**Nível 1 — Grupo da regional** (só no agrupamento por regional):
- Cabeçalho clicável: ícone com contador de centrais, nome da regional.
- Resumo em pílulas:
  - variação total (vermelho = desfalque, âmbar = sobra);
  - custo da variação;
  - chips por nível (crítico/urgente/atenção/bom);
  - selo de saúde média ("Saúde: 72% · Atenção");
  - pílulas NF e OS pendentes.
- Ações: botão **Tendência** (gráfico) e botão **Relatório da regional**; seta de expandir.

**Nível 2 — Cartão da central** (ou do material, no agrupamento por material):
- **Cabeçalho:** ícone + nome.
- Pílulas:
  - variação (desfalque/sobra);
  - custo da variação;
  - selo de produção;
  - chips de contagem por nível (crítico, urgente, sem lançamento, atenção, bom, e "sem cadastro" clicável);
  - selo de saúde;
  - pílulas NF/OS.
- Ações: **Tendência** e **Relatório da central**; seta.
- **Corpo (ao expandir), na ordem:**
  1. **Painel de saúde:**
     - donut grande com a nota (%) e o nível;
     - coluna de contagens (CRÍTICO, URGENTE, SEM LANÇ., ATENÇÃO, BOM, com "N materiais");
     - lista "MAIORES VARIAÇÕES" com barra horizontal por material.
  2. **Seção Capacidade:** tabela Material | Situação | Estoque | Capacidade | Est. Segurança | Ocupação | A mais / a menos. Estados: "Todos os estoques dentro da faixa", "Capacidade não configurada", "Nenhum material com lançamento".
  3. **Divergências PUZL × SAP:** grupos por motivo (pendente, duplicada, peso, estornada…), com kg e contagem.
  4. **Pendências de integração SAP:**
     - chips "NF (n)" e "OS (n)" que abrem a lista;
     - botões olho (+/–) para considerar ou não as pendências no cálculo;
     - chip verde quando não há pendência.
  5. **"Análise por Material"** (ou "por Central") — **tabela de 13 colunas, todas ordenáveis e redimensionáveis**:
     Material · Cód SAP · Dt. Est. Inicial · Est. Inicial (Saldo SAP) · Entradas · Saídas · Outros · Dt. Est. Final · Est. Final (Últ. Lançamento) · Est. Teórico (Ini+Ent+Sai+Aju) · Variação · Var. Mês Ant. · Custo Variação.
     - Cada linha começa com o ícone de criticidade colorido.
     - Selos: AUSENTE, SEM CÓD SAP, SEM CADASTRO.
     - Ícone de relógio quando a data não é o último dia.
     - Botão de comentário na célula de variação.
     - Clicar no valor de Entradas/Saídas abre um **popover de detalhamento** por código de movimento.
     - Clicar na linha abre o **modal de detalhe do material** (§9).
  6. **"Sem movimento no período (saldo zero)":** caixa tracejada listando os materiais parados.

---

## 7. Aba "Visão Inventário"

Legenda: "Fechamento de estoque por central e material". **Não usa o período da barra do topo.**

1. **Barra própria:** seletor de **mês** + botão "Atualizar". O cálculo só roda no clique.
2. **Estado vazio:** "Clique em Atualizar acima para calcular o fechamento de estoque do mês selecionado".
3. **Avisos:** caixa de materiais sem cadastro e caixa do período de fechamento.
4. **KPIs:**
   - **Destaque do fechamento** (2 cards grandes): **Variação** (kg bruto, com "Justificado" embaixo) e **Custo Var.** (R$ bruto, com "Justificado").
   - **Secundários** (5 cards menores): Est. Inicial, Compras, Consumo, Outros, Est. Final (em kg, com selos de ausência).
5. **Barra de progresso do fechamento:** Ajustadas · Justificadas · Pendentes (contagens com bolinha colorida) + % + "de N com variação". Barra empilhada.
6. **Filtros:**
   - Regional, Central, Categoria, Material (mesmo padrão da Micro).
   - **Margem:** faixa De/Até em kg.
   - **Ausência:** escolha única — Todos / Só Est. Inicial / Só Est. Final / Só Custo Médio / Sem Ausência.
   - **Justificativa:** escolha única com contador âmbar — Todos / Não Justificados / Pendentes / Justificados / Ajustados.
   - Liga/desliga **"Considerar NFs/OS pendentes"**.
   - **Divergências:** escolha única com contador — Todos / Só / Sem.
   - **Limpar Filtros**.
7. **Tabela "Fechamento por Central e Material":**
   - **Barra de ferramentas:**
     - contador de linhas;
     - barra de lote ("N selecionadas", **Excluir Justificativas**, **Justificar em lote**);
     - **Selecionar** (modo checkbox);
     - **Expandir** (tela cheia);
     - **Importar de** (justificativas de outro usuário);
     - **Importar CSV**;
     - **Exportar CSV**;
     - **Notas Créd./Déb.** (gera PDF).
   - **19 colunas ordenáveis:** ☐ · Regional · Filial · Material · Cód SAP · Cat. · Est. Inicial · Entradas · Saídas · Ajustes · Est. Final · Est. Teórico · Variação · Custo Médio · Custo SAP · Saldo Just. · Var. Just. · Custo · **Justificativa** (botão por linha que abre o modal de justificativa).
   - Estado vazio: "Nenhum dado encontrado".

---

## 8. Aba "Visão Pendências"

Legenda: "OS, NFs e lançamentos pendentes por central e material". Calculada sob demanda, com tela de carregamento.

- **Barra:** período (ícone de calendário + texto) à esquerda. À direita: **Considerar todas as NFs**, **Considerar todas as OS**, **Ver GERAL** (primário).
- **Estado vazio:** "Rode uma análise no período desejado…".
- **Grade de 3 cards lado a lado**, cada um com título, contador e subtítulo:
  1. **OS — Saídas:** saídas com OS que não aparecem no SAP.
  2. **NF — Entradas:** entradas com NF que não aparecem no SAP.
  3. **Estoque — Lançamentos:** dias esperados sem lançamento de estoque.

---

## 9. Modais e pontos de entrada

| Origem | Abre |
|---|---|
| Linha de material na tabela da Micro | **Modal "Detalhamento do material"** (abre em tela cheia) |
| Botão Tendência (regional/central) | Modal de tendência de variação |
| Botão Relatório (regional/central) | Modal de geração de relatório |
| Visão Diretoria / Relatório Detalhado | Modal de categorias para relatório |
| Botão Justificativa (Inventário) | Modal de justificativa |
| Notas Créd./Déb. | Modal de geração de notas em PDF |
| Comentar / ocorrência | Modal de comentários da variação (alimenta a tratativa) |
| Enviar ao dono | Modal com texto editável + Enviar |
| Chips NF/OS | Modal de pendências |

**Modal "Detalhamento do material"** (o mais usado):
- **Cabeçalho:** "Detalhamento do material" (com "?") / nome do material / "central · período". Botões: **Ocultar/mostrar resumo**, **Expandir/Recolher**, **Fechar**.
- **Cards de KPI:**
  - Est. Inicial (com data)
  - Entradas SAP
  - Saídas SAP
  - Outros SAP
  - Est. Final (com data)
  - Est. Teórico ("Ini + Entradas + Saídas + Ajustes")
  - Variação ("Últ. lançamento − Teórico total")
- **Alertas de medição** (só Aglomerantes): "Aumento sem entrada", "Queda sem saída", "Valor repetido". Ícone na linha do dia + legenda com a contagem.
- **Tabela diária:** Data · Est. Inicial · Entradas · Saídas · Outros · Est. Final · Est. Teórico · Variação · Var. Acumulada · Lançamentos.
  - Células de saldo **estimado** (ícone + selo "Est.").
  - Selo **AUSENTE** com tooltip (último lançamento antes / primeiro depois).
  - Aviso de vários lançamentos no mesmo dia (clicável para resolver).
  - Linha "Sem lançamento".

---

## 10. Sistema visual atual

- **Tema padrão escuro** (fundo quase preto azulado `#080c14`, camadas `#0d1220` / `#131929` / `#1a2236`). Há também os temas **graphite**, **light** e **sand**, e um modo **"nítido"** que troca as fontes.
- **Fontes:** Outfit (texto) e DM Mono (números). Os temas alternativos usam Geist Mono e IBM Plex Mono.
- **Cores com significado fixo:**
  - Vermelho `#f43f5e` = desfalque / crítico
  - Laranja `#f97316` = urgente
  - Âmbar `#f59e0b` = sobra / atenção
  - Verde `#10b981` = bom / ok / entradas
  - Azul `#3b82f6` = ação primária / acento
  - Roxo `#8b5cf6` = estoque teórico / final
  - Teal `#06b6d4` = estoque inicial / variação no inventário
  - Cada cor tem uma versão de fundo (10% de opacidade) e de borda (20%).
- **Raio de borda:** 8px.
- **Padrões recorrentes:**
  - pílulas/badges com ícone + número em fonte mono;
  - cards com cabeçalho de tabela;
  - dropdowns de filtro;
  - donuts de saúde;
  - acordeões;
  - tooltips nos títulos de coluna;
  - badges "?" de ajuda contextual.

---

## 11. Inconsistências e pontos de atrito observados no código

1. **Texto × botão:** o estado vazio manda clicar em "Analisar", mas o botão chama "Atualizar". No Inventário, o vazio da tabela diz "Gerar Inventário" e o botão é "Atualizar".
2. **Legenda errada em Operações:** diz "últimos 30 dias", mas os números vêm do período escolhido na barra do topo.
3. **Nome do nível bom:** aparece como "Saudável", "bom", "BOM" e "SAUDÁVEL".
4. **Central × Filial:** a Micro e as Operações dizem "Central". A tabela do Inventário diz "Filial".
5. **Rótulos de movimento:** os KPIs dizem Compras / Consumo / Outros. As colunas dizem Entradas / Saídas / Ajustes / Outros.
6. **Três padrões de filtro diferentes:**
   - Micro: dropdowns com multisseleção e Limpar/Cancelar/Aplicar.
   - Inventário: mistura de multisseleção, escolha única, faixa numérica e botão liga/desliga.
   - Operações: um único menu "Filtros".
7. **Repetição no card da central:** as contagens por nível aparecem duas vezes (chips no cabeçalho e coluna no painel de saúde).
8. **Excesso de ações:** a barra da tabela do Inventário tem 7 botões, mais a barra de lote.
9. **Tabelas largas:** 13 colunas na Micro e 19 no Inventário, com rolagem horizontal.
10. **Muitos estilos inline** nos badges. A aparência varia um pouco entre seções.
11. **Mesmo conceito em lugares diferentes:** NF/OS pendentes aparecem como pílula no cabeçalho, chip com olho no corpo, chip com quadradinho nas Operações, botões "Considerar todas" na aba Pendências e botão liga/desliga no Inventário.
12. **Hierarquia longa:** quatro abas no topo, e as Operações têm painel com sub-abas (Analítico / Giro / Tratativas) e, dentro do item, modo Inventários × modo mês com Diário/Semanal.

---

## 12. Restrições para o redesenho

- Manter HTML + JS puro e CSS com variáveis (sem framework novo).
- Não alterar cálculos, regras de saúde, limites nem a semântica das cores (vermelho = desfalque, âmbar = sobra).
- Manter os termos do domínio (variação, desfalque, sobra, Est. Teórico etc.). Pode unificar sinônimos.
- Uso em desktop, por analistas que passam o dia na tela: a densidade de informação é desejada. O objetivo é organizar a densidade, não esconder dados.
- Manter os 4 temas (dark, graphite, light, sand).

---

## 13. Apêndice — contêineres principais (para mapear no código)

| Área | ID |
|---|---|
| Página | `#page-analitico` |
| Estado vazio / skeleton / conteúdo | `#an-empty` / `#an-skeleton` / `#an-content` |
| Painéis das abas | `#an-view-pane-operacoes` / `-micro` / `-inventario` / `-pendencias` |
| Operações (raiz) | `#mural-root` (lista `.mp-lista`, painel `.mp-painel`) |
| Barra de filtros Micro | `#micro-filter-bar` |
| Cartões Micro | `#an-micro-container` |
| KPIs Inventário | `#inv-kpis` |
| Tabela Inventário | `#inv-table` |
| Modal de detalhe | `#analitico-detail-overlay` |
| Estilos | `css/tokens.css`, `css/components.css`, `css/modules.css`, `css/layout.css` |

---

## 14. Prompt sugerido para o GPT

> Você é um designer de produto especialista em dashboards analíticos densos para uso diário em desktop. Abaixo está a descrição completa da tela "Dashboard Analítico" de um sistema interno de controle de estoque (e, se houver, prints anexos).
>
> **Objetivo:** propor uma interface mais clara, consistente e rápida de escanear, sem perder informação.
>
> **Restrições:** HTML + JS puro e CSS com variáveis; não mudar cálculos nem regras; manter a semântica das cores (vermelho = desfalque/crítico, laranja = urgente, âmbar = sobra/atenção, verde = bom); manter os 4 temas.
>
> **Responda com:**
> 1. Diagnóstico: os 10 maiores problemas de UX, em ordem de impacto.
> 2. Nova arquitetura da tela (abas, hierarquia, o que vai para onde).
> 3. Um padrão único de filtros para as quatro abas.
> 4. Um vocabulário único (glossário de rótulos finais).
> 5. Wireframe em texto (ASCII) de cada aba e do modal de detalhe.
> 6. Componentes reutilizáveis (pílula, card de KPI, tabela, cabeçalho de seção) com especificação de CSS (tokens, espaçamentos, tamanhos de fonte).
> 7. Plano de implementação em etapas pequenas e independentes.
