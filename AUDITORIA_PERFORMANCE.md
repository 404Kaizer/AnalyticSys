# Auditoria de Performance — AnalyticSys

**Ciclo 2 · 01/12/2026.** Este ciclo segue o roteiro `fluxo_auditoria_e_otimizacao_saas.md`: Mapear → Medir → Diagnosticar
→ Priorizar → Aprovar → Implementar em etapas → Testar → Comparar.

Estado: Etapas 1 a 4 concluídas. **Nenhuma linha do sistema foi alterada**, nem o banco ou o Supabase de produção: as
medições rodaram num Chrome separado, com base sintética. O plano (§4) aguarda aprovação.

Os ciclos anteriores (21/09 e 08/10/2026) estão na íntegra em `git show adb7809:AUDITORIA_PERFORMANCE.md`. A Onda 1 do
plano de outubro já está no código (ver §1.9).

## 0. Resumo

Escala real do ADM (~2,3 mi de registros), 5 execuções. Medianas com a máquina em uso normal; entre parênteses, a
execução com a máquina mais livre:

| O que o analista faz | Tempo até a tela voltar a responder |
|---|---|
| **Analisar o mês** | **87 s**, tudo com a tela presa (32 s) |
| **Inventário do mês** | **106 s**, tudo com a tela presa (30 s) |
| Importar 100 mil linhas de SAP | 102 s, dos quais 91 s com a tela presa (64 s) |
| Abrir o sistema | 50 s até pronto (29 s); maior travada de 7,5 s |
| Qualquer ação pequena que grave (notificação, ocorrência, atividade de outro analista…) | 19 s, com uma travada de 7,7 s |
| Ordenar, paginar ou trocar de tela | 0,1–3,4 s (bem melhor desde a Onda 1 de outubro) |

**Três causas explicam quase tudo:**
1. **Cálculo por par sem índice (D1, Confirmado por perfil de CPU).** Para cada central × material, o Analítico e o
   Inventário varrem todas as Saídas da central: metade do tempo dos dois.
2. **Gravação que regrava tudo (D2–D4).** Toda ação regrava a base inteira, e no boot isso acontece **duas vezes ao mesmo
   tempo**. O teste de concorrência mostrou que gravações sobrepostas podem deixar o disco inconsistente.
3. **Tudo na memória e na thread principal (D5, D8).** Pico de 2,4–2,9 GB, com teto de ~4 GB.

**Recomendação:** aprovar P1, P2 e P3 (§4.1). São de baixo risco, não mudam o formato dos dados e atacam as duas ações
mais pesadas e a inconsistência de gravação. Depois, E1 (gravação em camadas), que precisa de aprovação própria.

---

## 1. Etapa 1: mapa da arquitetura e dos fluxos

### 1.1 Tecnologias e estrutura

| Camada | O que é | Números |
|---|---|---|
| Front-end | HTML + JavaScript puro, sem framework nem bundler. Um único `index.html` carrega todos os scripts com `defer` | 43 scripts locais (~81 mil linhas, **5,6 MB**) e 7 de CDN; `index.html` com 0,44 MB; CSS com 0,6 MB |
| Bibliotecas (CDN) | SheetJS 0.18.5, JSZip, jsPDF + AutoTable, supabase-js 2, Turnstile, Chart.js 4.4.1 | todas baixadas em todo boot, usadas ou não |
| Estado | Objeto global `state` (`js/state.js`), com ~25 coleções e tudo em memória | |
| Armazenamento local | IndexedDB `central_analise_db_v1`, store `kv` (`js/persist.js`) e localStorage para a cópia de emergência | ver §1.2 |
| Back-end | Supabase: Auth, Postgres com RLS, Realtime e Storage. 23 migrations e 1 edge function (`solicitacao-dai`) | `supabase/` |
| Hospedagem | Vercel, estático (`vercel.json` só tem headers e 1 redirect) | |
| Processamento | Tudo na thread principal: **0** Web Workers e 0 carregamento sob demanda de scripts | |

Os maiores arquivos são `ui.js` (9,4 mil linhas), `dashboard.js` (9,8 mil), `relatorio.js` (7,7 mil) e `analitico.js`
(4,9 mil). `relatorio.js` tem **1,6 MB**, e 1,17 MB disso são duas fontes em base64
([relatorio.js:1651](js/relatorio.js:1651) e [:1658](js/relatorio.js:1658)) que só servem ao relatório "offline completo".

### 1.2 Onde os dados vivem

| Dado | Onde fica | Volume (conta ADM, out/2026) |
|---|---|---|
| SAP (MB51) | Só no IndexedDB de cada navegador, em chunks `sap_chunk_N` de 10 mil + `sap_meta`. Backup gzip no Storage (`backups-condensados`) | ~1,07 mi |
| Saídas / Entradas | IndexedDB (dentro da chave única `appState`). Desde 18/11 também são **base compartilhada**: um pacote gzip por importação no Storage (`base-compartilhada`) mais o índice `base_pacotes` | ~1,03 mi / ~100 mil |
| Lançamentos | IndexedDB (`appState`), backup gzip no Storage; os manuais também ficam no Postgres | ~100 mil |
| Cadastros, ocorrências, overrides, justificativas, DAI, capacidades, custos SAP, fechamentos | Postgres (fonte da verdade) com cópia no `appState` | pequenos |
| Notificações | Só no `appState` (≤ ~250) | pequeno |
| Cópia de emergência | localStorage (`central_analise_state_v4`), sem SAP e sem os módulos de volume quando eles passam de 5 mil | pequeno |

O volume grande não está no Postgres, então a lentidão vem quase toda de **CPU e memória do navegador**, não da rede.

### 1.3 Sequência do boot

`DOMContentLoaded` → `init()` ([analitico.js:4787](js/analitico.js:4787)) → `AuthGate.ensureSession()` →
`restoreAndRender()` ([dashboard.js:9263](js/dashboard.js:9263)), com o overlay "Inicializando o sistema" na frente:

| Passo | O que faz | Tipo de custo |
|---|---|---|
| 1 `idb` | `loadState`: lê `appState` (Saídas/Entradas/Lançamentos num objeto só) e os ~108 chunks do SAP, aplica o estado e faz o backfill de id. Depois `checarWipePendente` e os **23 syncs** do Supabase em paralelo (`SUPABASE_BOOT_SYNCS`) | leitura e desserialização do IDB; rede |
| 2 `state` | Corrige o status das importações | desprezível |
| 2.5 `cloudbkp` | `restaurarBackupCondensadoSeNecessario` (só age se um módulo estiver vazio) e `baseSync({boot:true})`: 3 consultas em sequência (`base_pacotes`, `analistas_categoria`, RPC `acordo_maes_ocultas` paginada) e varreduras de Entradas/Saídas | rede, CPU O(N) |
| 3 `norm` | `reaplicarPadronizacaoMateriais`: recria os objetos das 4 coleções. **Invariante**: tem de rodar em todo boot (ver comentário no código) | CPU O(N), alocação |
| 4 `index` | `getLancIndex`, `getSapIndex` | CPU O(N) |
| 5 `notif` | `notifSync` (pode chamar `persist()`), mais ~15 canais Realtime e o timer do backup | pouco CPU; pode agendar uma gravação completa |
| 6.5 `dash` | Pré-carga do Analítico, período "Última terça" (`_rodarAnaliticoCore` síncrono) | CPU, um bloco só |
| 7 `ui` | `updateDashboard`, `renderFiliais`, `renderMateriais`, `navigate('analitico')` | DOM |
| 8 `save` | **`persistStateNow()` incondicional**: regrava a base inteira antes de liberar a tela | CPU + IDB, travadas de segundos |

### 1.4 Fluxo de importação

`handleImport` ([dashboard.js:8734](js/dashboard.js:8734)) → `FileReader` → `XLSX.read(..., dense:false)` → `sanitizeWorksheet`
→ `sheet_to_json` → `processImportedRows` ([dashboard.js:7783](js/dashboard.js:7783)):

1. Converte as linhas em lotes de 200 a 700, cedendo um frame (`nextFrame`) a cada lote, com padronização de central e de
   material por linha.
2. `_semFechados` tira os registros de mês fechado.
3. `_mergeWithConflictCheck` → `_detectConflicts` (só contra os manuais). Para SAP, faz uma cópia compactada de toda a base
   (`compactSapRecords`) e depois `_mergeDedup`.
4. `state[x] = resultado` e `basePublicar` (Entradas/Saídas).
5. Invalida os índices e roda `renderImports`, `renderModule` e `updateDashboard`.
6. Fecha o overlay e chama **`persistStateNow()` direto** (base inteira), depois o backup condensado.

### 1.5 Gravação

- `persist()` ([persist.js:673](js/persist.js:673)) espera 1,5 s de silêncio e chama `flushPersistQueue`, que tem a trava
  `persistInFlight` e depois chama `persistStateNow()`. Há **~59 pontos de chamada** de `persist()`: notificações (14
  linhas), ocorrências (13), `import.js` (12), base compartilhada, DAI, capacidades, configurações…
- **15 chamadas diretas** a `persistStateNow()` passam por fora dessa trava: edição de lançamento, importação, cadastros,
  boot…
- `persistStateNow()` ([persist.js:579](js/persist.js:579)) monta o snapshot (compacta 1 mi de SAP), faz **um `put` com
  Saídas + Entradas + Lançamentos inteiros** (o structured clone roda na thread principal) e regrava os ~108 chunks do SAP de
  2 em 2. `semSap` (5 pontos) pula só os chunks.
- `_emergencySave` (pagehide/beforeunload) grava as coleções pequenas no localStorage.
- Backup condensado (`cloud-backup.js`): Lançamentos e SAP vão para o Storage depois de importar e a cada 30 min. Ele pula
  o envio se a contagem bate e o último envio tem menos de 3 h.

### 1.6 Rede e tempo real

- Boot: 23 syncs em paralelo, mais `checarWipePendente`, `restaurarBackupCondensadoSeNecessario` (download de manifest só se
  o módulo estiver vazio) e `baseSync` (3+ round-trips em sequência).
- **21 canais Realtime** no código, dos quais ~15 abrem no boot do ADM: atividade, wipe, presença, mensagens, ocorrências,
  DAI, comentários de variação, Custos SAP, fechamento ×3, capacidades, base compartilhada, alertas, solicitações…
- Os efeitos de um evento remoto no navegador de quem recebe, segundo a leitura do código:
  - **atividade de outro analista** → `_activityEmitNotification` → `persist()`, ou seja, uma regravação completa;
  - **publicação na base compartilhada** → `baseSync` → baixa o pacote, `reaplicarPadronizacaoMateriais`, `renderAll()` e
    `persist()`;
  - Custos SAP → render agrupado (corrigido na Onda 1).

### 1.7 Navegação e renderização

`navigate(page)` ([ui.js:29](js/ui.js:29)) → `renderPage`. As tabelas de módulo paginam 50 linhas (`pageSlice`) e usam os
caches de ordenação, filtro e resumo validados por `_dadosVersao` ([lookup.js:42](js/lookup.js:42)). Os painéis
analíticos (Visão Micro, Inventário, Gerencial) recalculam tudo num bloco síncrono: `analitico.js` e `inventario.js` não
têm nenhum ponto que ceda a tela.

### 1.8 Testes, logs e monitoramento

- `tests/` tem 22 arquivos (`node --test`). **Node.js não está instalado nesta máquina**, então não foram executados.
- Logs só no console do navegador (`console.info/warn`). **Não há telemetria de desempenho nem de erros em produção**: nada
  é enviado a um servidor. A sonda `js/perf-probe.js` existe, mas é manual e fica fora do `index.html`.
- O harness desta auditoria (Chrome headless, ver §6) é hoje a única medição reproduzível.

### 1.9 Estado do plano de outubro

| Item (Onda 1) | No código? | Onde |
|---|---|---|
| Cache de datas (`parseDate`/`parseDateTs`) | ✅ | [dashboard.js:9577](js/dashboard.js:9577) |
| Ordenação com chave pré-calculada, `Intl.Collator` único e cache para paginar | ✅ | [ui.js:632](js/ui.js:632) |
| Cache do resumo SAP | ✅ | [ui.js:6556](js/ui.js:6556) |
| `getSapDuplicateKeys` com chave-base | ✅ | [ui.js:342](js/ui.js:342) |
| Compactação do SAP 1× por gravação | ✅ | [persist.js:178](js/persist.js:178) |
| Chunks gravados de 2 em 2 | ✅ | [persist.js:188](js/persist.js:188) |
| Realtime de Custos SAP agrupado | ✅ | [import.js:1219](js/import.js:1219) |
| `_emergencySave` limitado | ✅ | [persist.js:820](js/persist.js:820) |
| Backup pula envio sem mudança | ✅ parcial: por contagem + 3 h, não por chunk | [cloud-backup.js:157](js/cloud-backup.js:157) |
| 1.10 Analítico/Inventário/Gerencial cedendo a tela | ❌ | — |
| Onda 2 (gravação em camadas), Onda 3 (importação), Onda 4 (formato/Worker) | ❌ | — |

---

## 2. Etapa 2: baseline (01/12/2026)

### 2.1 Cenário

| Item | Valor |
|---|---|
| Código | `main` em `8a17fd2`, sem alterações |
| Máquina | Windows 11 Pro, 12 threads lógicas, 15,7 GB de RAM |
| Navegador | Chrome 158 headless (`--headless=new`), perfil próprio, processo em prioridade **BelowNormal** |
| Carga concorrente | O Edge do usuário aberto, com o sistema em produção (~5,8 GB), e o trabalho normal dele. RAM livre no início de cada execução: 3,3 / 4,5 / 3,8 / 2,9 / 3,7 GB |
| Base (sintética, semente fixa) | SAP 1.073.210 (inclui 0,3% de duplicatas e estornos), Saídas 1.030.000, Entradas 100.000, Lançamentos 100.000 e Custos SAP 4.440. 74 centrais × 180 materiais (todo par tem movimento), datas de 01/01/2025 a 30/11/2026 |
| Execuções | 5, das 11:14 às 12:15. Cada uma regenera a base, roda o boot real e depois 33 ações |
| Estatística | Mediana e máximo. Com n = 5, o p95 empírico é o próprio máximo. A **execução 1** sai em separado como melhor caso |
| O que fica de fora | Supabase: syncs, Realtime, backup e base compartilhada não são exercitados. Download dos scripts (roda via `file://`) |

Como ler as colunas:
- **Até livre:** do clique até a tela voltar a responder. Inclui as gravações que a ação dispara e exige 1,5 s seguidos sem
  travada.
- **Maior travada:** o maior intervalo em que a página não respondeu, medido por um batimento de 50 ms.
- **Tela presa:** a soma de todas as travadas acima de 50 ms.

> **Variação:** a execução 1 foi de 2 a 3× mais rápida que as outras em tudo que é CPU. Até a geração da base, que é CPU
> pura, ficou ~40% mais lenta da 2ª execução em diante (1,1 s contra 1,4–1,6 s). Isso aponta para a máquina disputada pelo
> uso normal dela durante a série, com o harness em prioridade baixa. Não é diferença de código nem de base, que são
> idênticos nas 5. Por isso as medianas mostram o PC **sob uso real**, e a execução 1 mostra o PC quase ocioso. Para o
> próximo ciclo, convém repetir a série fora do expediente.

### 2.2 Boot

| Métrica | Mediana | Máx | Execução 1 |
|---|---|---|---|
| Scripts carregados e executados (`domInteractive`, sem rede) | 0,4 s | 0,8 s | 0,3 s |
| Até "Sistema pronto" | **49,7 s** | 56,4 s | 28,6 s |
| Maior travada | **7,5 s** | 9,4 s | 5,9 s |
| Tempo total de tela presa | 41,8 s | 48,7 s | 20,1 s |
| Travadas acima de 200 ms | 14 | 15 | 11 |
| Pico de heap | **2,43 GB** | 2,48 GB | 1,9 GB |

| Passo | Mediana | Máx | O que pesa |
|---|---|---|---|
| 1 `idb` (ler o banco local) | 8,3 s | 9,6 s | `loadSapChunks` 4,5 s; ler e desserializar o `appState` ~3,5 s; `applySavedState` 0,2 s |
| 3 `norm` (padronizar) | 0,67 s | 0,73 s | `reaplicarPadronizacaoMateriais` |
| 4 `index` | 0,83 s | 0,91 s | `_buildSapIndex` 0,56 s, `_buildLancIndex` 0,27 s |
| 6.5 `dash` (pré-carga do Analítico) | 2,6 s | 2,7 s | Hoje rodou sobre um período **invertido** (bug B1, §5). Num dia comum custa o mesmo que "Analisar" sobre o mês até a terça (ver §2.4) |
| 7 `ui` | 3,4 s | 3,7 s | `renderFiliais` 0,8 s, `renderMateriais` 0,5 s, `navigate('analitico')` e outros |
| 8 `save` | **31,5 s** | 39,3 s | **Duas gravações completas ao mesmo tempo** em todas as 5 execuções (ver D2) |

### 2.3 Navegação (troca de tela)

| Tela | Até livre (mediana / máx) | Maior travada (mediana) |
|---|---|---|
| SAP, 1ª abertura (cache de duplicatas frio) | **3,2 s** / 4,7 s | 3,2 s |
| SAP, 2ª abertura | 0,58 s / 21,4 s* | 0,56 s |
| Saídas | 0,51 s / 0,61 s | 0,50 s |
| Configurações | 0,44 s / 0,54 s | 0,41 s |
| Lançamentos | 0,20 s / 0,43 s | 0,15 s |
| Entradas | 0,10 s / 0,17 s | 0,07 s |
| Ocorrências | **3,8 s** / 16,0 s | 3,7 s |
| Custos | **11,2 s** / 25,6 s | 1,9 s (são várias travadas) |
| Acordos, Reposições, Solicitações, Importar, Cobranças | 0,4–0,8 s / até 17,8 s* | 0,4–0,8 s |

\* Os máximos altos das telas leves coincidem com uma gravação disparada pela ação anterior.

### 2.4 Interações e cálculos

| Ação | Até livre (mediana / máx) | Maior travada (mediana) | Execução 1 |
|---|---|---|---|
| **Analisar (novembro inteiro)** | **87,7 s** / 102,0 s | **87,4 s**, um bloco só | 31,9 s |
| Analisar de novo, mesmo período | 88,6 s / 100,0 s | 88,2 s | 33,4 s |
| **Inventário (novembro)** | **106,3 s** / 121,8 s | **105,2 s** | 29,7 s |
| Gerencial: Atualizar (novembro) | 9,9 s / 12,5 s | 9,7 s | 4,1 s |
| SAP: ordenar por Peso | 3,4 s / 3,5 s | 3,4 s | 2,2 s |
| SAP: ordenar por Data | 3,7 s / 5,6 s | 3,7 s | 2,0 s |
| SAP: próxima página com ordenação ativa | 0,11 s / 0,76 s | 0,11 s | 0,07 s |
| SAP: 1ª busca de texto | **4,3 s** / 7,3 s | 4,3 s, **+849 MB** de heap | 3,3 s |
| SAP: 2ª busca / limpar busca | 0,82 s / 0,68 s | — | 0,37 / 0,33 s |

### 2.5 Gravação

| Ação | Até livre (mediana / máx) | Maior travada (mediana / máx) | Tela presa (mediana) | Δ heap |
|---|---|---|---|---|
| `persist()` completo: marcar notificação, atividade de outro analista, salvar ocorrência, editar lançamento… | **19,3 s** / 35,2 s | **7,7 s** / 9,7 s | 14,2 s | +694 MB |
| `persist({semSap})`: considerar ajuste, desbloquear, cadastro de grupo/regional | 9,2 s / 30,1 s | **7,6 s** / 25,2 s | 8,0 s | +510 MB |
| 1ª gravação da base (populate) | 18,0 s / 21,2 s | 6,3 s / 7,0 s | 16,7 s | pico de 1,5 GB |
| `_emergencySave` (fechar ou recarregar a aba) | 3 ms / 1,6 s | 0 / 0,4 s | 0 | 0 |

### 2.6 Importação: 100 mil linhas sobre a base cheia

| Etapa | SAP: mediana (execução 1) | Saídas: mediana | Observação |
|---|---|---|---|
| Leitura do XLSX (`XLSX.read`, `dense:false`), arquivo de 11 MB | 5,5 s (5,1 s) | — | um bloco só, sem progresso |
| `sanitizeWorksheet` | 0,87 s | — | |
| `sheet_to_json` | 0,74 s | — | |
| `processImportedRows` (converter, merge, telas) | **80 s** (37 s) | 60 s (61 s) | merge de 17,9 s (7,5 s). Num boot recém-feito, o perfil mediu 15 s no total (ver D5) |
| Gravação ao fim (`persistStateNow`) | 20 s (25 s) | 21 s | base inteira |
| **Total até a tela ficar livre** | **101,6 s** / 116,6 s (63,9 s) | **82,9 s** / 94,2 s | tela presa 91 s (SAP) e 72 s (Saídas) |
| Δ heap | +1,0 GB | +0,7 GB | |

### 2.7 Memória

- Pico de heap no boot: **2,43 GB** de mediana; ao fim do roteiro chegou a **2,87 GB** (3 de 5 execuções). O teto do V8
  por aba é de ~4 GB, então sobra pouco mais de 1 GB de folga.
- Os maiores acréscimos de uma vez só: 1ª busca de texto **+849 MB** (o índice fica vivo), importação SAP +1 GB e cada
  gravação completa +0,5 a 0,7 GB de pico transitório.
- Heap logo após o boot: de 1,3 a 2,5 GB, conforme o momento do coletor de lixo. Não foi medida uma sessão longa (ver
  §2.9).

### 2.8 Comparação com 08/10/2026

As duas medições usaram a mesma escala e o mesmo tipo de harness, mas a base sintética não é a mesma (o gerador de outubro
não foi guardado) e a carga da máquina é outra. Compare a ordem de grandeza, não os segundos exatos.

| Ação | 08/10 | 01/12 (mediana; execução 1) | Leitura |
|---|---|---|---|
| Boot até pronto | 70–92 s | 49,7 s; 28,6 s | Melhorou, mas a pré-carga de hoje foi quase vazia (B1) e o passo 8 ficou dobrado (D2) |
| Gravação completa | ~13,5 s, travada de 4,3 s | 19,3 s, travada de 7,7 s; 11,5 s | **Sem melhora**: a Onda 2 não foi feita |
| `semSap` | ~6 s, travada de 5,4 s | 9,2 s, travada de 7,6 s | **Sem melhora**: continua clonando as Saídas |
| Ordenar SAP por Peso | 11,6 s | 3,4 s; 2,2 s | ✅ Onda 1 |
| Próxima página ordenada | 23,5 s | 0,11 s | ✅ Onda 1 |
| Abrir SAP | 0,6–0,8 s | 3,2 s na 1ª abertura; 0,58 s na 2ª | a 1ª abertura monta o cache de duplicatas |
| 1ª busca de texto | 2,6–2,7 s | 4,3 s, +849 MB | sem mudança no código |
| **Analisar o mês** | travada de 12,6 s, livre aos 26 s | **travada de 87 s**; 31,9 s | Maior hoje, mas **não é piora do código**: a causa (D1) existe desde 06/08 e já estava lá em outubro. Na base de hoje, toda Saída casa com uma central e um material do SAP, o que exercita D1 por inteiro; a base de outubro provavelmente não fazia isso |
| **Inventário** | 10–12 s | **106 s**; 29,7 s | Idem (D1) |
| Gerencial | 6,2 s | 9,9 s; 4,1 s | estável |
| Fechar ou recarregar a aba | a aba morria (OOM) | 3 ms | ✅ Onda 1 |

### 2.9 O que não foi medido e como instrumentar

| Lacuna | Por quê | Como medir |
|---|---|---|
| Rede: 23 syncs, `baseSync`, download de 5,6 MB de JS mais CDNs, Realtime | o harness roda sem Supabase e via `file://` | Telemetria leve em produção (ver S1): `performance.mark` em cada passo do boot, enviado 1× por sessão |
| Efeito de eventos remotos: atividade de outro analista, publicação na base compartilhada, rajada de Custos SAP | precisa de 2 sessões reais | Mesma telemetria: duração de `persist`/`baseSync` disparados por Realtime |
| PC do analista (a máquina desta medição é mais forte) | sem acesso | Telemetria, ou rodar `js/perf-probe.js` no PC dele |
| Dados reais: distribuição de pares central × material, campos e strings | base sintética | O custo do Analítico depende de Σ (materiais da central × Saídas da central), ver D1. Dá para medir na base real com uma leitura no console do navegador, que não grava nada (ver D1, "Validação") |
| Sessão longa (vazamento, degradação) | roteiro de ~10 min | Rodar o roteiro 3× seguidas na mesma aba e comparar o heap |
| Requisições e volume transferido | sem rede | DevTools → Network num boot real, ou telemetria |

---

## 3. Etapa 3: diagnóstico

Classificação usada: **Confirmado** (medido ou perfilado e com a causa localizada no código), **Provável** (o código mostra
a causa, mas falta medir em produção), **Hipótese** (plausível, sem evidência suficiente).

Os achados se agrupam em **três raízes comuns**. Tratar cada sintoma isolado seria repetir trabalho:

- **R1, cálculo por par sem índice** (D1, D7): Analítico, Inventário e a pré-carga do boot.
- **R2, gravação que não sabe o que mudou** (D2, D3, D4, D6): qualquer ação, inclusive de outro usuário, regrava 2,3 mi
  de registros.
- **R3, tudo vivo na memória e na thread principal** (D5, D8, D9): a importação, os índices e o teto de 4 GB.

### D1. Analítico e Inventário varrem as Saídas da central inteira para cada material · **Confirmado**

- **Sintoma:** Analisar novembro prende a tela por **87 s** (mediana; 32 s no melhor caso), num bloco só. A 2ª vez custa o
  mesmo, porque não há cache. O Inventário de novembro prende por **106 s** (30 s no melhor caso).
- **Local:** dentro de `buildCentralCard`, a cada par central × material:
  - [analitico.js:1651](js/analitico.js:1651): `_saidasDestaCentral.filter(s => s.material === mat && …)`;
  - [analitico.js:1637](js/analitico.js:1637): o mesmo com as Entradas;
  - [inventario.js:1339](js/inventario.js:1339) e [:1334](js/inventario.js:1334): o mesmo padrão no Inventário (commit
    `815eab37`, 06/08/2026).
- **Evidência:** perfil de CPU na escala real.
  - Analisar: **47,7 s de 95 s (50%)** de tempo próprio na função da linha 1651 e 3,5 s na 1637.
  - Inventário: **103 s de 212 s (49%)** na linha 1339 e 7,8 s na 1334.
- **Causa-raiz:** o custo é Σ (materiais da central × Saídas da central). Nesta base, ~14 mil Saídas por central × 180
  materiais × 74 centrais dão **~185 milhões de comparações por análise**. O resultado de cada filtro só alimenta a contagem
  e o total "PUZL" do par (rodapé do modal de Movimentações e o diagnóstico PUZL × SAP).
- **Mais duas varreduras do mesmo tipo no Inventário:**
  - [inventario.js:1238](js/inventario.js:1238) normaliza o material de **todas** as pendências NF/OS da central a cada
    material (`normalizeLooseText` + `findMaterialMatch`: ~20 s no perfil);
  - [inventario.js:1138](js/inventario.js:1138) filtra `state.entradas` inteiro a cada central.
- **Impacto:**
  - Analisar é a ação central do analista;
  - a **pré-carga do boot** roda o mesmo motor sobre o mês até a última terça, então num dia comum esse custo entra no
    boot;
  - as Operações (Mural) leem o resultado (`__anPares`).
- **Magnitude em produção (Provável):** depende de quantos materiais têm movimento em cada central na base real. A base
  sintética tem todos os 180 em todas as centrais, o pior caso. Para medir na base real, sem gravar nada, cole no console do
  sistema:
  `(()=>{const s=new Map();for(const r of state.saidas)s.set(r.central,(s.get(r.central)||0)+1);const m=new Map();for(const r of state.sap){if(!m.has(r.central))m.set(r.central,new Set());m.get(r.central).add(r.material)}let t=0;for(const[c,set]of m)t+=set.size*(s.get(c)||0);return t.toLocaleString()})()`.
  O resultado é o número de comparações; aqui deu ~185 milhões.
- **Solução:** agrupar as Saídas e as Entradas da central por material uma vez por central (`Map material → lista`) e
  filtrar só pela data. Mesmos registros, mesma ordem, mesmo total. No Inventário, normalizar as pendências uma vez por
  registro.
- **Risco de regressão:** baixo. É cálculo puro e a ordem dos registros se preserva (o filtro é estável). O que precisa ser
  preservado: a prioridade `centralDestino → centralCompra` nas Entradas e a conversão de unidade (`_convertNfPesoToKg`).

### D2. Gravações completas sobrepostas · **Confirmado** (o custo e a inconsistência em disco); a perda de dados é **Hipótese**

- **Sintoma:** o passo 8 do boot leva **31,5 s** (mediana). Nas 5 execuções houve **duas `persistStateNow` ao mesmo
  tempo**: o `persist()` agendado pelo `notifSync` no passo 5 e a chamada direta do passo 8.
- **Local:** a trava `persistInFlight` só existe em `flushPersistQueue` ([persist.js:640](js/persist.js:640)). As 15
  chamadas diretas passam por fora:
  - boot (passo 8), fim da importação, edição de lançamento;
  - `checarWipePendente` (reset remoto) e restaurações de módulo e de backup;
  - cadastros (importar de, fatores), configuração de saúde.
- **Evidência:**
  1. Tempos do harness: em r2, uma gravação de 33,8 s começa aos 13 s e outra de 24 s começa aos 22,9 s.
  2. Teste de integridade (`probe_conc.js`): 24 cenários de duas gravações sobrepostas, a 1ª com o retrato antigo do SAP.
     - Os registros lidos de volta bateram nos 24.
     - Mas em **6 dos 12 cenários em que a base encolhe**, o `sap_meta` final ficou com o tamanho antigo (100 mil, 10
       chunks) enquanto só havia 6 chunks no disco. O próximo boot mostraria "⚠ 4 bloco(s) de dados SAP não puderam ser
       lidos", e a gravação seguinte corrige.
     - O caso pior, em que chunks antigos sobrevivem e **excluídos reaparecem**, não apareceu em 24 tentativas.
- **Causa-raiz:** duas gravações intercaladas, cada uma com o seu retrato, sem ordem garantida entre os `put`s.
- **Impacto:**
  - CPU e memória em dobro no boot (+~0,7 GB de pico);
  - inconsistência em disco quando uma exclusão, um reset remoto ou uma restauração coincide com outra gravação;
  - em produção, acontece toda vez que o boot muda algo que chame `persist()`: notificação nova, pacote novo da base
    compartilhada, aviso do Mural do dia (**Provável**).
- **Solução:** uma única fila. `persistStateNow` aguarda a gravação em curso, e quem chega durante ela é atendido por uma
  nova gravação com o retrato atual, nunca em paralelo.
- **Risco:** baixo a médio. Quem usa o retorno (`ok`) da gravação direta, como o status da importação, precisa receber o
  resultado da gravação que de fato incluiu a mudança.

### D3. Toda ação pequena regrava a base inteira · **Confirmado**

- **Sintoma:** marcar notificação, receber a atividade de outro analista, salvar ocorrência ou justificativa, editar um
  lançamento: **19,3 s** até a tela ficar livre, com uma **travada de 7,7 s**. Com `semSap` (considerar ajuste,
  desbloquear): 9,2 s, travada de 7,6 s.
- **Local:** `persistStateNow` ([persist.js:579](js/persist.js:579)): um `put` com Saídas, Entradas e Lançamentos
  inteiros, mais os ~108 chunks do SAP. É chamado de ~59 pontos via `persist()` e de 15 diretos.
- **Evidência:** §2.5. Em 27/11, o protótipo de gravar só as coleções pequenas levou de 15 a 53 ms.
- **Causa-raiz:** não há noção de "o que mudou". O `semSap` pula o SAP mas continua clonando 1 mi de Saídas (é a travada
  de 7,6 s).
- **Impacto:** os "travamentos aleatórios" de que os analistas reclamam. Parte deles vem de **ações de outra pessoa** via
  Realtime (`_activityEmitNotification` → `persist()`).
- **Solução:** a Onda 2 de outubro, gravação em camadas (§4, E1).
- **Risco:** médio, porque mexe em gravação de dado.

### D4. Boot: ler 2,3 mi de registros e regravá-los antes de liberar a tela · **Confirmado**

- **Sintoma:** **49,7 s** até "Sistema pronto" (28,6 s no melhor caso), com 14 travadas acima de 200 ms e a maior de 7,5 s.
- **Evidência (§2.2):**
  - leitura do IDB, 8,3 s: chunks do SAP 4,5 s e `appState` ~3,5 s;
  - passo 8, 31,5 s: gravação dobrada (D2);
  - pré-carga, 2,6 s, mas **só porque hoje o período estava invertido** (bug B1). Num dia comum ela custa o Analisar de D1
    sobre o mês até a terça.
- **Causa-raiz:** o passo 8 é incondicional ([dashboard.js:9523](js/dashboard.js:9523)), a pré-carga é síncrona e
  bloqueia o overlay, e o formato do banco obriga a ler tudo.
- **Solução:** D2 + E1 (passo 8 grava só a camada pequena, e a completa só se o boot mudou uma coleção grande), D1 (deixa
  a pré-carga barata) e, a longo prazo, E4.
- **Risco:** o passo 8 condicional precisa de "marca sujo" explícito em todo ponto do boot que muda dado (lição de 27/07:
  um id não salvo virou 295 mil duplicatas).

### D5. Importação: ~100 s para 100 mil linhas, quase tudo com a tela presa · **Confirmado**

- **Sintoma:** SAP com 100 mil linhas sobre a base cheia: **101,6 s** até a tela ficar livre (64 s no melhor caso), 91 s de
  tela presa e +1 GB de heap. Saídas: 82,9 s.
- **Evidência (§2.6):** na série, `XLSX.read` levou 5,5 s sem progresso, `processImportedRows` de 37 a 85 s e a gravação
  final de 20 a 25 s.
- **Perfil de CPU** da mesma importação, num boot recém-feito: `processImportedRows` levou **15 s**, assim distribuídos:

  | Etapa | Tempo |
  |---|---|
  | `_mergeWithConflictCheck` | **8,3 s** |
  | ↳ `_mergeDedup` | 6,4 s, dos quais `_fpSap` 4,2 s, com `normalizeText` recalculado a cada uso |
  | ↳ cópia compactada de 1 mi de SAP | ~1,9 s |
  | `getSapDuplicateKeys` recalculado no redesenho | 1,9 s |
  | Conversão das linhas | **só 1,2 s** |

- **A diferença de 15 s para 37–85 s é Hipótese:** na série, a importação vem depois de 10 min de roteiro, com o heap em
  2,5–2,9 GB (perto do teto, o coletor de lixo trabalha muito) e a máquina disputada.
- **Causa-raiz (código inalterado desde setembro):**
  - fingerprint calculado ~5× por registro no `_mergeDedup` ([dashboard.js:7708](js/dashboard.js:7708));
  - cópia compactada de 1 mi de SAP antes do merge ([dashboard.js:7615](js/dashboard.js:7615));
  - `dense:false` no parse ([dashboard.js:8796](js/dashboard.js:8796));
  - gravação completa no fim (D3);
  - memória perto do teto (D8).
- **Solução:** Onda 3 (§4, E2).
- **Risco:** médio no `dense:true`, porque `sanitizeWorksheet` precisa iterar o formato denso. Baixo no resto.

### D6. Eventos remotos regravam e redesenham tudo em todos os navegadores · **Provável**

- **Sintoma esperado:** quando o INSUMOS ou o ADM publica Entradas/Saídas, **todo navegador aberto**:
  1. baixa o pacote (gunzip + SHA + `JSON.parse`);
  2. roda `reaplicarPadronizacaoMateriais` (0,7 s em 2,3 mi);
  3. chama `renderAll()` (12 telas);
  4. faz `persist()`, ou seja, uma gravação completa de ~19 s.
- **Local:** [base-compartilhada.js:343-356](js/base-compartilhada.js:343). A atividade de outro analista segue o mesmo
  caminho: [notifications.js:620](js/notifications.js:620) → `persist()`.
- **Evidência:** só leitura de código. O harness roda sem Supabase.
- **Solução:** E3 (sync incremental, sem `renderAll` e com gravação leve), que depende de E1.

### D7. Formatação de número sem formatador reutilizado · **Confirmado**

- `fmtKg`/`fmtKgSigned` ([dashboard.js:9623](js/dashboard.js:9623)) chamam `toLocaleString('pt-BR', {...})` a cada valor.
  No perfil: **9,1 s** de tempo próprio no Analisar e **5,3 s** no Inventário.
- **Solução:** um `Intl.NumberFormat` por número de casas, guardado em cache. A string sai idêntica (mesmo ICU).
- **Risco:** baixo. É só conferir a igualdade da string em ~1 mi de valores, incluindo zero, negativos e `-0`.

### D8. Memória perto do teto · **Confirmado** (medida) · risco de travar a aba **Provável**

- Pico de 2,43 GB no boot e até 2,87 GB no roteiro, contra um teto de ~4 GB por aba.
- Picos de uma vez só: a **1ª busca de texto soma 849 MB** (o índice de busca guarda uma string por registro e fica vivo,
  [lookup.js:17](js/lookup.js:17)), a importação +1 GB e cada gravação completa +0,5 a 0,7 GB.
- **Solução:** E1 e D2 tiram os picos de gravação. Índice de busca sem materializar ou liberado depois do uso (S2). E4 a
  longo prazo.

### D9. Telas e cálculos secundários · **Confirmado** (tempo) / **Hipótese** (causa)

| Tela/ação | Medido | Causa |
|---|---|---|
| SAP, 1ª abertura | 3,2 s | Confirmado: `getSapDuplicateKeys` frio (~1,1 s) + `renderSapSummary` (~1,3 s) |
| Gerencial: Atualizar | 9,9 s | Confirmado (perfil): ~40% vai para desenhar os gráficos (Chart.js + `getPropertyValue` de estilo), e `_dcRenderChartRanking` leva 1,9 s |
| Custos | 11,2 s até livre, com várias travadas | Hipótese: não perfilado (sem Supabase, a tela calcula sobre as Entradas locais) |
| Ocorrências | 3,8 s | Hipótese: não perfilado |
| Ordenar SAP | 3,4 s | Confirmado: o mínimo de um sort de 1 mi na thread principal |

### D10. Carregamento de 5,6 MB de JS em todo boot · **Confirmado** (bytes) / impacto **Hipótese**

- 43 scripts locais e 7 de CDN, todos antes da 1ª tela. Inclui 1,17 MB de fontes em base64 que só servem ao relatório
  offline.
- Localmente, executar tudo leva 0,4 s, mas o download no PC do analista não foi medido.

### D11. Sem observabilidade em produção · **Confirmado**

- Nenhuma métrica de desempenho nem de erro sai do navegador. Não dá para saber quanto o boot leva no PC de cada analista,
  nem detectar um travamento ou um "bloco SAP ausente" sem o analista avisar.

### D12. Backup condensado reenvia tudo quando algo muda · **Confirmado** (código) / custo não medido

- O pulo do envio é por contagem + 3 h ([cloud-backup.js:157](js/cloud-backup.js:157)). Com qualquer mudança, ele refaz
  stringify + SHA + gzip + gunzip + comparação de **todos** os chunks, embora o manifest já guarde o hash de cada um.

---

## 4. Etapa 4: plano (aguardando aprovação)

**Regras de execução, todas valendo para cada item:**
- uma mudança por commit, numa branch própria;
- antes de mexer, criar a prova de equivalência no harness: resultado antigo × novo sobre a mesma base;
- depois, repetir a série (§6) e comparar com a §2;
- antes de qualquer item que mexa em gravação: Ferramentas → **Exportar backup**;
- reversão padrão: `git revert` do commit, já que nenhum item de baixo risco muda o formato dos dados.

### 4.1 Correções de baixo risco (cálculo e ordem de gravação; não mudam formato de dados)

**P1. Índice por material nos cards do Analítico e no Inventário** (D1)
- **Problema:** Analisar e Inventário prendem a tela por 30–100 s.
- **Evidência:** o perfil atribui 50% do tempo às linhas [analitico.js:1651](js/analitico.js:1651) e
  [inventario.js:1339](js/inventario.js:1339).
- **Causa:** filtro das Saídas e Entradas da central inteira a cada material.
- **Solução:** agrupar por material uma vez por central. No Inventário, normalizar as pendências NF/OS uma vez por
  registro.
- **Benefício esperado:** pelo perfil, tira ~50% do Analisar e ~60% do Inventário (somando a linha 1238). Mede-se com as
  ações `analisar_nov` e `inventario_nov` da série.
- **Abrangência:** cards da Visão Micro, modal de Movimentações (contagem e total PUZL), diagnóstico PUZL × SAP, Operações
  (`__anPares`), Inventário e pré-carga do boot.
- **Risco:** baixo.
- **Validação:** no harness, o HTML dos cards e o `__anPares` antes × depois têm de ser idênticos, incluindo uma central sem
  Saídas, material com UM em TO/M³ e Entrada sem `centralDestino`. Depois, a série.
- **Reversão:** `git revert`.

**P2. Formatador numérico reutilizado** (D7)
- **Problema:** `fmtKg` custa 9 s no Analisar e 5 s no Inventário.
- **Evidência:** perfil.
- **Causa:** `toLocaleString` com opções a cada chamada.
- **Solução:** `Intl.NumberFormat` em cache por número de casas, em `fmtKg`/`fmtKgSigned` e, se a medição mostrar ganho,
  em `money`.
- **Benefício:** −5 a −9 s por análise.
- **Abrangência:** toda tela que formata kg.
- **Risco:** baixo.
- **Validação:** string idêntica em ~1 mi de valores (zero, negativos, `-0`, inteiros grandes).
- **Reversão:** `git revert`.

**P3. Fila única de gravação** (D2)
- **Problema:** gravações completas sobrepostas.
- **Evidência:** boot com 2 gravações em todas as 5 execuções; `sap_meta` inconsistente em 6 de 12 cenários do teste de
  concorrência.
- **Causa:** as 15 chamadas diretas de `persistStateNow` não respeitam a trava.
- **Solução:** `persistStateNow` entra na mesma fila de `flushPersistQueue`. Uma chamada que chega durante uma gravação
  espera e grava com o retrato atual.
- **Benefício:** o passo 8 cai de ~31 s para o custo de uma gravação só (~19 s, e menos com E1), com −0,7 GB de pico e fim
  da inconsistência.
- **Abrangência:** todas as gravações.
- **Risco:** baixo a médio. O retorno `ok` precisa continuar correto para a importação, e o `_emergencySave` não pode ser
  afetado.
- **Validação:** o teste de concorrência (`probe_conc.js`) com 0 inconsistências de meta, mais a série.
- **Reversão:** `git revert`.

**P4. Analítico, Inventário e Gerencial cedendo a tela entre centrais** (item 1.10 de outubro)
- **Problema:** um bloco único de 30–100 s, em que a tela "congela" sem barra de progresso.
- **Evidência:** a maior travada é igual ao tempo total (§2.4).
- **Causa:** nenhum ponto que ceda a tela em `analitico.js`/`inventario.js`.
- **Solução:** ceder a cada central e atualizar a barra.
- **Benefício:** a tela responde e o progresso aparece. O tempo total não muda, por isso vem **depois** de P1.
- **Abrangência:** as três telas e a pré-carga do boot.
- **Risco:** reentrância (clicar Analisar de novo durante o cálculo). O overlay já bloqueia, e entra uma trava explícita.
- **Validação:** resultado idêntico e "maior travada" abaixo de 1 s.
- **Reversão:** `git revert`.

**P5. Corrigir B1, "Última terça" invertida**
- **Problema:** nos primeiros dias do mês, a home abre sobre um período vazio.
- **Evidência:** leitura do código (§5).
- **Solução:** se a última terça cair antes do dia 1, usar a regra do mês anterior. Fica para você decidir: mês anterior
  inteiro ou do 1º até a terça daquele mês.
- **Benefício:** correção funcional. **Atenção:** nesses dias o boot volta a pagar a pré-carga, então convém vir depois de
  P1.
- **Risco:** baixo.
- **Validação:** `calQuickUltimaTerca` com datas de 1º a 8 de vários meses.
- **Reversão:** `git revert`.

**P6. Fontes base64 fora do boot** (D10)
- **Problema:** 1,17 MB baixados e interpretados em todo boot.
- **Solução:** mover as duas funções para um arquivo carregado só quando `offlineCompleto` for pedido.
- **Benefício:** −1,17 MB por boot (tempo de rede a medir com S1).
- **Risco:** baixo. O único consumidor é o relatório offline.
- **Validação:** gerar o relatório offline e comparar com o atual.
- **Reversão:** `git revert`.

### 4.2 Mudanças estruturais (cada uma precisa de aprovação explícita)

**E1. Gravação em camadas, a Onda 2 de outubro** (D3, D4, D6, D8)
- **Problema:** ações pequenas custam ~19 s com travada de ~8 s.
- **Evidência:** §2.5; o protótipo de 27/11 gravou as coleções pequenas em 15–53 ms.
- **Causa:** a gravação monolítica.
- **Solução:** criar a chave `appStateLite` só com as coleções pequenas; `persist({leve:true})` nos chamadores auditados
  um a um; o passo 8 do boot grava a camada leve, e a completa só com "marca sujo"; o `loadState` combina as duas pelo
  `savedAt`.
- **Benefício:** notificação, ocorrência, justificativa e ajuste caem de ~19 s para ~0,1 s; o boot perde ~19 s; os picos
  de memória somem.
- **Abrangência:** `persist.js`, os ~59 chamadores e o boot.
- **Risco:** médio. Um chamador que mexa numa coleção grande sem declarar perderia dado. Contorno: na dúvida, o chamador
  fica completo, e um teste compara o disco com a memória depois de cada ação migrada.
- **Validação:** ida e volta com hash de todas as coleções, matar a aba no meio da gravação e o código antigo lendo o banco
  novo.
- **Reversão:** o código antigo ignora a `appStateLite` e lê o `appState`. Perde só as mudanças pequenas posteriores à
  última gravação completa, e quase todas voltam do Supabase no boot.

**E2. Importação, a Onda 3 de outubro** (D5)
- **Solução:**
  - fingerprint calculado 1× no `_mergeDedup`;
  - `dense:true` com `sanitizeWorksheet` adaptado;
  - lotes por tempo (~40 ms) em vez de 200–700 linhas;
  - sem a cópia compactada antes do merge.
  - Os lotes de conversão **não** são prioridade: o perfil mostrou só 1,2 s ali.
- **Benefício:** pelo perfil, o fingerprint e a cópia somam ~6 de 15 s. Em setembro, o merge caiu de 50 a 67% e o
  `sheet_to_json` 95%. O novo total sai da série.
- **Risco:** médio no `dense`.
- **Validação:** o mesmo arquivo importado pelo código antigo e pelo novo gera um `state` idêntico (registros, ids
  preservados, duplicatas, editados, meses fechados).
- **Reversão:** `git revert`.

**E3. Base compartilhada incremental** (D6), depende de E1
- **Solução:** aplicar só o pacote que mudou, invalidar só os índices de Entradas e Saídas, redesenhar só a tela aberta e
  gravar a camada certa.
- **Risco:** médio.
- **Validação:** 2 navegadores, publicação e exclusão de pacote.

**E4. Formato por coleção, Worker e carga por período** (D4, D8), a Onda 4 e decisão sua
- É a única forma de levar o boot a poucos segundos e afastar o teto de 4 GB.
- O rollback exige conversão de formato, por isso fica separada.

### 4.3 Melhorias secundárias

| # | Item | Achado | Observação |
|---|---|---|---|
| S1 | **Telemetria leve**: marcas do boot, duração de persist, Analisar e importar, heap e erros; 1 envio por sessão | D11 | Grava no Supabase: precisa da sua decisão (tabela nova + RLS) |
| S2 | Índice de busca sem materializar, ou liberado depois de ~1 min sem uso | D8 | −849 MB após a 1ª busca |
| S3 | 1ª abertura do SAP: montar o resumo e as duplicatas fora do clique | D9 | 3,2 s → ~0,6 s |
| S4 | Gerencial: `animation:false` e cores lidas 1× em vez de `getPropertyValue` por gráfico | D9 | ~40% do Gerencial |
| S5 | Backup condensado por chunk alterado (o hash já existe no manifest) | D12 | |
| S6 | Perfilar Custos (11 s) e Ocorrências (3,8 s) | D9 | |

### 4.4 Ordem sugerida

1. **P1 + P2.** O maior ganho por esforço, sem tocar em dado: Analisar e Inventário são as ações mais pesadas e as mais
   usadas.
2. **P3.** Integridade e −~12 s no boot.
3. **P4 e P5.** Depois de P1, ceder a tela custa pouco e a pré-carga do boot volta a valer a pena.
4. **E1.** O maior ganho percebido ("travamentos aleatórios"), mas exige aprovação própria.
5. **E2**, **P6**, **S1–S6** e **E3**.
6. **E4.** Decisão de arquitetura.

**Ponto de controle:** nada acima foi iniciado. P1–P6 são de baixo risco e podem ser aprovados em bloco ou um a um. E1 a
E4 precisam de aprovação explícita cada.

---

## 5. Bugs de lógica vistos de passagem (não corrigidos, fora do escopo de performance)

| # | Bug | Onde | Classificação |
|---|---|---|---|
| B1 | **"Última terça" gera período invertido nos primeiros dias do mês.** Em 01/12/2026, o início é 01/12 e o fim é 24/11 (a última terça antes de hoje). `setRange` não troca as datas, e o boot chama `_rodarAnaliticoCore` direto, sem a checagem `dtIni > dtFim` que `rodarAnalitico` faz. A tela inicial do Analítico abre sobre um período vazio do 1º dia do mês até a 1ª terça | [calendar.js:494](js/calendar.js:494), [dashboard.js:9468](js/dashboard.js:9468) | Confirmado (leitura); o efeito visível na tela ainda não foi conferido |
| B2 | **Ordenar por data ordena pelo dia.** `"01/02/2024"` vira `parseFloat("01022024")` e cai no ramo numérico, ou seja, ordena por DDMMAAAA. A otimização de outubro preservou o comportamento de propósito | [ui.js:650](js/ui.js:650) | Confirmado (leitura) |
| B3 | Índice de busca e cache de filtro de coluna validados só pelo tamanho do array. Uma edição no lugar que não chame `invalidate*Index` mantém o resultado velho. As edições de Lançamentos e do SAP chamam, então ficam cobertas | [lookup.js:19](js/lookup.js:19), [ui.js:687](js/ui.js:687) | Hipótese (não achei um caminho que dispare) |
| B4 | `updateToolsTheme` declarada duas vezes; só a última vale | [state.js:279](js/state.js:279), [state.js:291](js/state.js:291) | Confirmado, inócuo |

## 6. Como repetir esta medição

O harness desta auditoria roda o `index.html` **real** num Chrome headless separado (perfil próprio, prioridade baixa,
sem Supabase) sobre uma base sintética de semente fixa. Ele está em `tests/perf-harness/`:

| Arquivo | Para quê |
|---|---|
| `build_html.py` | Gera `boot.html` a partir do `index.html`: põe o `<base>`, tira Supabase/Turnstile/auth e injeta as sondas |
| `pre.js` | Sessão falsa (ADM), batimento de 50 ms (travadas) e pico de heap |
| `probe.js` | Cronometra as globais; `#populate` gera e grava a base; `#boot` roda o boot real + 35 ações |
| `run.ps1`, `serie.ps1` | Uma execução / N execuções (cada uma regenera a base) |
| `agrega.py`, `parse.py` | Mediana e máximo por ação |
| `perfil.ps1`, `cdp.py` | Perfil de CPU (DevTools Protocol) das ações pesadas |
| `probe_conc.js`, `run_conc.ps1` | Teste de integridade de gravações sobrepostas |

**Uso:** copie a pasta para um diretório temporário. Lá, rode `python -I build_html.py <pasta do repo> <esta pasta>` e
depois `.\serie.ps1 -N 5`. Os resultados saem com `python -I -X utf8 agrega.py`. O perfil de CPU é `.\perfil.ps1`
(Analisar, Inventário, Gerencial) ou `.\perfil.ps1 -Alvo import`, e a concorrência é `.\run_conc.ps1 -Run c1`.

Antes de rodar na escala real, confira a RAM livre: a série usa de 1,5 a 3 GB e leva ~60 min. Para comparar com esta
baseline, rode fora do expediente, já que as medianas daqui foram tomadas com a máquina em uso (§2.1).

---

## 7. Registro de execução

### 7.1 P1: índice por material no Analítico e no Inventário (01/12/2026, commit `8abe517`, branch `perf/p1-materiais-centrais`)

- **Mudança:**
  - `agruparPorMaterial` ([ui.js](js/ui.js)) agrupa as Saídas e Entradas da central por material uma vez, com cache
    validado por lista, tamanho e `_dadosVersao`;
  - os filtros por par ficaram só com a data ([analitico.js](js/analitico.js), [inventario.js](js/inventario.js));
  - no Inventário, as pendências NF/OS são agrupadas pelo material do cadastro uma vez por central.
- **Equivalência** (harness, 10% da escala, base com bordas):
  - Analítico: HTML dos cards e `__anPares` idênticos em 2 períodos (mês cheio e meio de mês) × 2 agrupamentos (regional e
    material);
  - Inventário: as 8.785 linhas idênticas campo a campo;
  - a única diferença encontrada no caminho foi o `createdAt` da base sintética, que o gerador tira de `Date.now()`.
- **Medição na escala real** (antigo × P1 em sequência, mesma máquina, mesmas condições; resultados idênticos):

  | Ação | Antigo | P1 |
  |---|---|---|
  | Analisar novembro | 26,6 s | **17,2 s** |
  | Analisar 05–20/10 | 36,2 s | **15,4 s** |
  | Analisar + troca para "Por Material" | 68–99 s | **18–28 s** |
  | Inventário de novembro | 44,3 s | **10,5 s** |

- **Testes automatizados:** o Node agora está instalado. `node --test tests/` dá 16 de 21 passando antes **e** depois do
  P1. As 5 falhas (`calendar-oc`, `cloud-backup`, `giro-por-central-material`, `relatorio-gerencial-clone`,
  `relatorio-giro-usina`) já existiam no código anterior.
- **Reversão:** `git revert 8abe517`.

### 7.2 Correção: todo material que a central já usou aparece (01/12/2026, commit `3701982`, mesma branch)

Pedido do Hugo, com as regras decididas por ele:
- "já usou" = movimento SAP ou lançamento, em **qualquer data**, com cadastro;
- material **com saldo** teórico no início do período e sem movimento: entra como qualquer outro (sem contagem → AUSENTE,
  conta na Saúde, nos totais e nas Operações);
- material **zerado**: só listado no card, como "Sem movimento no período".

| Tela | Antes | Depois |
|---|---|---|
| Visão Micro (e Macro, Pendências, Operações, que leem dela) | só material com lançamento ou SAP **no período** | + os já usados com saldo (linha normal) e a lista "Sem movimento" (zerados) no card; no agrupamento por material, as centrais nessa situação |
| Inventário | lançamento em qualquer data + SAP no mês | + os usados só no SAP, com saldo no início do mês |
| Gerencial | igual ao Inventário (10/08) | idem |
| Tendência | lançamento em qualquer data | sem mudança: é a série das contagens, e um material nunca contado não tem série |
| Ausências, Sem uso, Reposições | histórico completo | sem mudança |

**Validação** (harness, 10% da escala, base com bordas, contra o commit `8abe517`):
- **Pares do Analítico:** dos 4.137 que já existiam, nenhum sumiu ou mudou; entraram 3.089.
- **Inventário:** das 8.717 linhas, nenhuma sumiu ou mudou; entraram 1.567.
- **Gerencial:** nas 74 centrais, a diferença do Est. Inicial é exatamente a soma dos saldos dos materiais adicionados, e
  nenhum material zerado entrou.
- **Casos de teste:**
  - material com saldo e sem nada desde setembro → AUSENTE nas 74 centrais;
  - material só com SAP, nunca contado → AUSENTE em 73 centrais, e passou a constar no Inventário e no Gerencial;
  - material sem saldo → só na lista "Sem movimento".

**Escala real** (base completa, em que quase todo par tem movimento no mês): Analisar novembro de 13,1 s (só P1) para
14,6 s (P1 + correção), com +101 pares. O custo na base real depende de quantos materiais estão sem movimento.

**Ressalva sobre a baseline (§2):** o gerador sintético gravava o nome do material no campo `material` do Custos SAP, que
na verdade guarda o **Cód SAP** ([normalize.js:602](js/normalize.js:602)). Por isso, o saldo inicial do SAP ficou nulo em
toda a série de baseline: a conta do Est. Inicial saiu mais barata que na base real, e os tempos absolutos da §2 estão um
pouco subestimados. O gerador foi corrigido em `tests/perf-harness/probe.js`. As provas de equivalência do P1 e a
validação acima foram refeitas com o saldo correto.

**Reversão:** `git revert 3701982`. O P1 é independente.

### 7.3 P2: formatador de kg reaproveitado (01/12/2026, commit `4319b32`, branch `perf/p2-formatador`)

- **Mudança:** o `fmtKg` ([dashboard.js](js/dashboard.js)) guarda um `Intl.NumberFormat` por número de casas, em vez de
  chamar `toLocaleString` com opções a cada número. O `fmtKgSigned` passa por ele e herda o ganho.
- **Teste novo:** `tests/fmtkg-formatador.test.mjs` prova que a string sai idêntica à da formatação original em 1.250.204
  casos, incluindo 0, `-0`, `NaN`, `Infinity`, strings, `2^53` e de 0 a 4 casas. A suíte ficou em 17 de 22 testes
  passando, com as mesmas 5 falhas antigas.
- **Equivalência na escala real, contra a `main`:**
  - Analítico: HTML dos cards e `__anPares` idênticos em 2 períodos × 2 agrupamentos;
  - Inventário e Gerencial: idênticos.
- **Tempo** (mesma máquina, à tarde, mais carregada que de manhã):

  | Ação | main | P2 |
  |---|---|---|
  | Analisar novembro | 26,7 s | **20,8 s** |
  | Analisar 05–20/10 | 26,6 s | **22,7 s** |
  | Analisar + troca para "Por Material" | 38–56 s | **33–48 s** |
  | Inventário de novembro | 20,9 s | **15,2 s** |

- **Reversão:** `git revert 4319b32`.

### 7.4 P3: fila única de gravação (01/12/2026, commit `7fd783b`, branch `perf/p3-fila-gravacao`)

- **Mudança** ([persist.js](js/persist.js)):
  - `persistStateNow` e o `persist()` agendado passam pela mesma fila;
  - sem gravação em curso, grava na hora;
  - com uma em curso, os pedidos viram **uma** próxima gravação (com o SAP, se algum pedir), que só monta o retrato
    quando a atual termina;
  - cada chamador recebe o resultado da gravação que incluiu a mudança dele;
  - uma gravação direta absorve o `persist()` ainda no aguardo.
- **No boot** ([dashboard.js](js/dashboard.js), `restoreAndRender`): o `persist()` agendado espera o passo 8
  (`segurarGravacoesAgendadas`), que grava tudo e o absorve. O `finally` solta a espera e grava o que tiver ficado pendente.
- **Correção de rota:** a primeira versão, só com a fila, tirou a sobreposição, mas deixou o boot com 2 gravações **em
  sequência**. O passo 8 passou a esperar a agendada, e o boot ficou mais lento (81,5 s → 100 s numa rodada na escala
  real). Por isso entrou a espera das agendadas durante o boot.
- **Testes:**
  - `tests/fila-gravacao.test.mjs`: 11 regras da fila, sobre o `persist.js` real com a gravação controlada;
  - suíte em 18 de 23 testes passando, com as mesmas 5 falhas antigas.
- **Integridade** (`tests/perf-harness/probe_conc2.js`, 20 cenários: gravações diretas sobrepostas, direta durante
  agendada, direta com agendada pendente e 3 diretas durante uma em curso):

  | | Antes | Depois |
  |---|---|---|
  | Cenários íntegros (disco = memória e `sap_meta` coerente) | 14/20 | **20/20** |
  | Gravações: direta + agendada pendente | 2 | **1** |
  | Gravações: 3 diretas durante 1 em curso | 4, sobrepostas | **2**, em sequência |

- **Boot** (25% da escala, 2 rodadas alternadas):

  | | main | P3 |
  |---|---|---|
  | Gravações completas no boot | 2, sobrepostas | **1** |
  | Pico de heap | 736 / 732 MB | **568 / 568 MB** |

  O tempo total do boot não saiu conclusivo: a carga da máquina fez o mesmo código variar de 31,9 s a 88,0 s entre
  rodadas. A série fora do expediente (§6) é que vai medir o ganho em segundos.
- **Risco residual:** se uma gravação nunca terminar (IndexedDB travado), as seguintes esperam. Antes, isso já valia para
  as agendadas; as diretas passam a esperar também.
- **Reversão:** `git revert 7fd783b`.
