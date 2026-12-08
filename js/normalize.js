// Gera um id estável e único para registros dos módulos grandes (Entradas,
// Saídas, Lançamentos, SAP, Custos SAP) — necessário para sincronização com o
// Supabase (upsert/delete exigem uma chave primária inequívoca; o fingerprint
// de deduplicação usado internamente NÃO serve pra isso, porque duplicatas
// legítimas — mesma central/material/data/peso — são um caso suportado e
// esperado pelo sistema, não um erro a ser colapsado).
function gerarIdRegistro() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return 'reg_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

function stamp(obj) {
  const id = obj.id || gerarIdRegistro();
  return { ...obj, id, createdAt: Date.now() };
}

// ═══════════════════════════════════════════════════════════════════════
// PAGINAÇÃO DE LEITURA DO SUPABASE (Fase 4)
// ═══════════════════════════════════════════════════════════════════════
// BUG REAL Nº1 (encontrado antes): o Supabase (PostgREST) tem um limite
// padrão de 1000 linhas por requisição (db-max-rows) — um select('*') sem
// paginação NUNCA retorna mais que isso, não importa quantas linhas
// existam na tabela. Entradas (90k+) e Lançamentos (800k+) estavam
// perdendo dados silenciosamente no boot por causa disso.
//
// BUG REAL Nº2 (encontrado em seguida): a correção do Nº1 buscava as
// páginas uma de cada vez, em sequência — 813 requisições sequenciais
// pra Lançamentos, cada uma esperando a anterior. Boot travando por
// minutos.
//
// BUG REAL Nº3 (este): a correção do Nº2 passou a buscar em paralelo por
// OFFSET (".range(from, to)") — mas paginação por OFFSET fica
// progressivamente mais lenta quanto mais fundo se pagina, porque o
// Postgres precisa varrer e descartar todas as linhas anteriores a cada
// página. Por volta da linha 300.000 de Lançamentos, as consultas
// passaram a estourar o timeout de 8s do banco (statement_timeout) e
// voltar erro 500 — e como uma única página falhando derrubava a busca
// inteira, Lançamentos simplesmente não voltava.
//
// Correção definitiva: paginação por CURSOR (keyset) usando o id (chave
// primária, já indexada por natureza) — cada página busca "id > último id
// visto ORDER BY id LIMIT N", que sempre usa o índice diretamente e tem o
// MESMO custo não importa a profundidade. É sequencial (cada página
// depende de saber o último id da anterior — não dá pra paralelizar sem
// conhecer os limites de antemão), mas nunca trava nem falha por
// profundidade, ao contrário do OFFSET.
const SUPABASE_PAGE_SIZE = 5000;

function _ensureIdSelected(columns) {
  if (columns === '*') return '*';
  const parts = columns.split(',').map(s => s.trim());
  return parts.includes('id') ? columns : `${columns}, id`;
}

async function fetchAllRows(table, columns = '*') {
  if (!window.supabaseClient) return [];
  const cols = _ensureIdSelected(columns);
  const pageSize = SUPABASE_PAGE_SIZE;
  let all = [];
  let lastId = null;

  while (true) {
    let query = window.supabaseClient
      .from(table)
      .select(cols)
      .order('id', { ascending: true })
      .limit(pageSize);
    if (lastId !== null) query = query.gt('id', lastId);

    const { data, error } = await query;
    if (error) throw error;
    if (!data || !data.length) break;

    all = all.concat(data);
    lastId = data[data.length - 1].id;
    if (data.length < pageSize) break; // última página
  }

  return all;
}

// ═══════════════════════════════════════════════════════════════════════
// EXCLUSÃO SEMPRE ESCOPADA AO DONO DA SESSÃO
// ═══════════════════════════════════════════════════════════════════════
// BUG REAL (achado em auditoria): vários pontos de exclusão do sistema
// apagavam por chave lógica (id, origem+alias, k, chave, import_id) sem
// filtrar por user_id. Pra usuário comum a RLS já barra (DELETE exige
// user_id = auth.uid()); pro ADM, cuja RLS de DELETE também libera
// is_admin(), a ausência desse filtro fazia a exclusão do PRÓPRIO registro
// do ADM varrer a tabela inteira sempre que a chave lógica se repetia entre
// contas — confirmado no activity_log: milhares de exclusões cross-usuário
// (sap_fechamento_overrides, inv_justificativas, ocorrencias, materiais,
// filiais) na mesma sessão em que o ADM só tinha apagado o próprio registro.
// Esta função centraliza a exclusão "apagar UM registro com dono conhecido"
// — sempre injeta user_id, então nenhum chamador pode esquecer.
// NÃO usar isto no painel "Dados por módulo" (admin.js) — ali a exclusão
// cross-usuário é a funcionalidade pretendida (ADM apagando dado de
// terceiro de propósito, com consentimento explícito nomeando o dono).
//
// matchEq  — { coluna: valor, ... } aplica .eq() em cada par.
// matchIn  — { coluna: [valores] } aplica .in() numa única coluna (opcional).
// ownerId  — dono real da linha (default: usuário logado). Só precisa ser
// explícito em tabelas onde OUTRO usuário além do dono pode legitimamente
// apagar o registro (ex.: ocorrências com co_owners) — nesses casos o dono
// da linha não é necessariamente quem está clicando em excluir.
async function _supaDeleteOwned(table, matchEq, matchIn, ownerId) {
  const uid = ownerId || window.currentUser?.id;
  if (!window.supabaseClient || !uid) return { error: null };
  const montar = () => {
    let query = window.supabaseClient.from(table).delete().eq('user_id', uid);
    for (const [col, val] of Object.entries(matchEq || {})) query = query.eq(col, val);
    return query;
  };
  if (!matchIn) return montar();
  const [col, vals] = Object.entries(matchIn)[0];
  return _supaDeleteInLotes(montar, col, vals);
}

// DELETE com .in() vai inteiro na URL — lista grande estoura o limite do
// servidor e a requisição falha (BUG REAL 07/10: "Bloquear (Inventário)"
// com 69 kB de chaves → ERR_FAILED; a tela mostrava bloqueado e o banco
// não). Divide em lotes; para no 1º erro e o devolve. montarQuery() deve
// devolver um builder novo de .delete() a cada chamada.
const SUPA_IN_LOTE = 50;
async function _supaDeleteInLotes(montarQuery, col, vals) {
  for (let i = 0; i < vals.length; i += SUPA_IN_LOTE) {
    const { error } = await montarQuery().in(col, vals.slice(i, i + SUPA_IN_LOTE));
    if (error) return { error };
  }
  return { error: null };
}

// ═══════════════════════════════════════════════════════════════════════
// INTEGRAÇÃO DE REGISTROS DE OUTROS USUÁRIOS (fluxo de aceite do ADM)
// ═══════════════════════════════════════════════════════════════════════
// RLS dá ao ADM (is_admin()) acesso a todo registro de todo usuário — mas
// isso não deve poluir as telas normais de trabalho, só o painel de
// Supervisão (que é a tela dedicada a ver tudo). Nas tabelas transacionais,
// o ADM só deve ver: (1) os próprios registros, (2) registros de outros que
// ele explicitamente aceitou integrar (tabela record_integrations). Usuário
// comum não muda nada — a RLS dele já é só `user_id = auth.uid()`.
// `ocorrencias` entrou em 31/07: até então era exceção deliberada (28/07),
// com o ADM puxando as ocorrências de todo mundo pro próprio estado. A RLS
// já restringe o usuário comum às dele (user_id OR co_owners OR is_admin),
// então esta lista muda o comportamento apenas do ADM.
const RECORD_INTEGRATION_TABLES = [
  'lancamentos', 'entradas', 'saidas', 'sap', 'custos_sap',
  'ajustes_sistemicos', 'notas_ajuste', 'ajustes_excluidos',
  'inv_justificativas', 'sap_fechamento_overrides', 'imports',
  'ocorrencias',
];

let _integracoesCache = null; // Map<table_name, Set<row_id>> — um fetch por boot, invalidado ao aceitar
let _integracoesPromise = null; // Promise do fetch em andamento — evita que as demais sincronizações
// paralelas do boot (Promise.all, dashboard.js) vejam o Map "pronto" (mas vazio) antes do fetch
// terminar e sigam sem nenhuma integração aplicada. Toda chamada concorrente aguarda a MESMA Promise.

async function _integracoesDoAdmin(table) {
  if (!_integracoesCache) {
    if (!_integracoesPromise) {
      _integracoesPromise = (async () => {
        const map = new Map();
        if (window.currentUser?.role === 'admin' && window.supabaseClient) {
          const { data, error } = await window.supabaseClient
            .from('record_integrations').select('table_name, row_id');
          if (!error) {
            for (const r of data || []) {
              if (!map.has(r.table_name)) map.set(r.table_name, new Set());
              map.get(r.table_name).add(r.row_id);
            }
          }
        }
        return map;
      })();
    }
    _integracoesCache = await _integracoesPromise;
  }
  return _integracoesCache.get(table) || new Set();
}

function _integracoesCacheInvalidar() {
  _integracoesCache = null;
  _integracoesPromise = null;
}

// Dono (user_id) por id, montado a partir do MESMO fetch que o
// fetchMineOrIntegrated já fez — a RLS entrega ao ADM as linhas de todo
// mundo, então esse mapa sai de graça, sem nenhuma requisição extra. É o
// que permite a poda abaixo custar zero rede (ver o BUG REAL ali).
// Exige `user_id` na projeção; todos os chamadores usam select '*'.
const _donosPorTabela = {};

// Filtra `rows` (já vindas do banco, sem restrição — RLS deixou passar tudo
// pro ADM) para "meus ou já integrados". Não-admin recebe `rows` sem
// alteração (RLS já restringiu no banco).
async function _filtrarMineOuIntegrado(table, rows) {
  if (window.currentUser?.role !== 'admin') return rows;
  const meuId = window.currentUser.id;
  const integrados = await _integracoesDoAdmin(table);
  return rows.filter(r => r.user_id === meuId || integrados.has(String(r.id)));
}

async function fetchMineOrIntegrated(table, columns = '*') {
  const rows = await fetchAllRows(table, columns);
  const donos = new Map();
  for (const r of rows) if (r.id != null) donos.set(String(r.id), r.user_id);
  _donosPorTabela[table] = donos;
  return _filtrarMineOuIntegrado(table, rows);
}

// Poda o cache local (IndexedDB, via state.*) de registros de outros
// usuários que ficaram presos de sessões anteriores ao filtro acima existir.
// O merge por id de cada syncXFromSupabase preserva de propósito qualquer
// entrada local ausente no fetch remoto — é assim que uma edição feita
// offline sobrevive até conseguir sincronizar. Isso significa que o filtro
// sozinho não limpa o que já estava no cache: precisa distinguir "meu,
// ainda não sincronizado" de "de outro dono, só ficou perdido no cache".
//
// BUG REAL (30/07), duas vezes seguidas, e a lição das duas:
//   1ª versão — mandava todos os candidatos num único `.in('id', ...)`:
//      URL com milhares de UUIDs, estourou limite de requisição
//      (ERR_FAILED/ERR_CONNECTION_RESET), derrubando até chamadas vizinhas.
//   2ª versão — quebrou em lotes de 200: parou de falhar, mas com os caches
//      reais do ADM (Saídas ~560k, SAP ~600k) virou +6.000 requisições
//      SEQUENCIAIS no boot. O app ficava minutos travado no primeiro passo
//      da tela de carregamento. Trocar "falha rápido" por "trava" é pior.
//   3ª e atual — ZERO requisição: o dono de cada id já veio no fetch que o
//      fetchMineOrIntegrated fez logo acima. Perguntar de novo ao servidor
//      o que já está na memória era o erro de fundo das duas primeiras.
//
// Regra: só remove o que está CONFIRMADO no banco como de outro dono. Id que
// não aparece no fetch não existe no banco (registro local ainda não
// sincronizado, ou volume importado que nunca vai pro Postgres) — nunca é
// tocado.
function _podarPoluicaoLocal(table, localRows, idsRemotos, meuId) {
  if (window.currentUser?.role !== 'admin' || !Array.isArray(localRows) || !localRows.length) return localRows;
  const donos = _donosPorTabela[table];
  if (!donos || !donos.size) return localRows; // sem fetch recente — não dá pra afirmar nada, então mantém
  const integrados = _integracoesCache?.get(table) || new Set();
  return localRows.filter(r => {
    if (!r.id) return true;
    const id = String(r.id);
    if (idsRemotos?.has(r.id)) return true;   // já passou pelo filtro de "meu ou integrado"
    const dono = donos.get(id);
    if (dono === undefined) return true;      // não existe no banco — pode ser local ainda não sincronizado
    return dono === meuId || integrados.has(id);
  });
}

// tabela → função de resync (SUPABASE_BOOT_SYNCS em dashboard.js) — usada
// pra atualizar só o módulo afetado depois de um aceite, sem re-sincronizar
// tudo de novo.
const RECORD_INTEGRATION_RESYNC = {
  lancamentos: 'syncLancamentosFromSupabase',
  entradas: 'syncEntradasFromSupabase',
  saidas: 'syncSaidasFromSupabase',
  sap: 'syncSAPFromSupabase',
  custos_sap: 'syncCustosSapFromSupabase',
  ajustes_sistemicos: 'syncAjustesSistemicosFromSupabase',
  notas_ajuste: 'syncNotasAjusteFromSupabase',
  ajustes_excluidos: 'syncAjustesExcluidosFromSupabase',
  inv_justificativas: 'syncInvJustificativasFromSupabase',
  sap_fechamento_overrides: 'syncSapFechamentoOverridesFromSupabase',
  imports: 'syncImportsFromSupabase',
  ocorrencias: 'syncOcorrenciasFromSupabase',
};

async function integrarRegistro(tableName, rowId) {
  const { error } = await window.supabaseClient.from('record_integrations')
    .upsert({ table_name: tableName, row_id: String(rowId), integrated_by: window.currentUser.id });
  if (error) { console.warn('[Integração] Falha ao aceitar registro:', error); return false; }
  _integracoesCacheInvalidar();
  const fn = window[RECORD_INTEGRATION_RESYNC[tableName]];
  if (typeof fn === 'function') await fn();
  return true;
}

// Versão em lote de integrarRegistro — usada por "aceitar todos os
// pendentes" (admin.js). A versão registro-a-registro fazia um upsert +
// um resync completo da tabela POR REGISTRO aceito (300 pendentes de
// `sap`/`lancamentos` = 300 downloads da tabela inteira, travando o
// painel por minutos). Aqui é um upsert único + um resync único no final.
async function integrarRegistrosEmLote(tableName, rowIds) {
  if (!rowIds || !rowIds.length) return true;
  const rows = rowIds.map(id => ({ table_name: tableName, row_id: String(id), integrated_by: window.currentUser.id }));
  const { error } = await window.supabaseClient.from('record_integrations').upsert(rows);
  if (error) { console.warn('[Integração] Falha ao aceitar lote de registros:', error); return false; }
  _integracoesCacheInvalidar();
  const fn = window[RECORD_INTEGRATION_RESYNC[tableName]];
  if (typeof fn === 'function') await fn();
  return true;
}

// ═══════════════════════════════════════════════════════════════════════
// REGISTRO DE NOMES ORIGINAIS DE MATERIAIS (diagnóstico de padronização)
// ═══════════════════════════════════════════════════════════════════════
// Objetivo: capturar TODO nome original de material visto em Entradas,
// Saídas e Lançamentos — os 3 módulos com campo "categoria" próprio
// (CATEGORIA_MODULOS) — ANTES/no momento da conversão via
// normalizarMaterial()/getCategoriaPorGrupo(), para permitir investigar
// depois quais nomes estão passando despercebidos sem categoria, mesmo
// já havendo cadastro em Configurações → Materiais.
//
// Puramente informativo: nunca influencia a padronização em si, nunca
// bloqueia nem atrasa o fluxo principal (falhas de leitura/escrita no
// localStorage são silenciosamente ignoradas).
//
// Guardado em localStorage (não IndexedDB) porque é um índice pequeno
// (1 entrada por NOME DISTINTO de material, não por lançamento/registro),
// então não esbarra no limite de tamanho do localStorage mesmo em bases
// com milhares de notas — e leitura/escrita síncrona é mais simples de
// encaixar nos 3 pontos de captura sem reestruturar o fluxo de persist().
//
// Pontos de captura (ver registrarNomeOriginalMaterial):
//   1. Importação em lote (dashboard.js, processImportBatch)
//   2. Cadastro manual pelos modais (import.js, _criarRegistroEntrada/Saida/Lancamento)
//   3. Reprocessamento ao editar o cadastro de Materiais (reaplicarPadronizacaoMateriais)
const NOMES_ORIGINAIS_KEY = 'central_analise_nomes_originais_v1';
// Proteção contra crescimento descontrolado em bases muito grandes/sujas —
// número de NOMES DISTINTOS guardados, não de ocorrências.
const NOMES_ORIGINAIS_LIMITE = 5000;

let _nomesOriginaisCache = null;
let _nomesOriginaisDirty = false;

function _carregarNomesOriginais() {
  if (_nomesOriginaisCache) return _nomesOriginaisCache;
  try {
    const raw = localStorage.getItem(NOMES_ORIGINAIS_KEY);
    _nomesOriginaisCache = raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.warn('[NomesOriginais] Falha ao carregar registro salvo, reiniciando:', err);
    _nomesOriginaisCache = {};
  }
  return _nomesOriginaisCache;
}

function _persistirNomesOriginais() {
  if (!_nomesOriginaisDirty || !_nomesOriginaisCache) return;
  try {
    localStorage.setItem(NOMES_ORIGINAIS_KEY, JSON.stringify(_nomesOriginaisCache));
    _nomesOriginaisDirty = false;
  } catch (err) {
    // Provável quota do localStorage excedida — não deve interromper
    // importação/cadastro por causa de um índice de diagnóstico.
    console.warn('[NomesOriginais] Falha ao salvar registro (quota do localStorage?):', err);
  }
}

// Flush com debounce — evita serializar o objeto inteiro a cada linha
// durante importações em lote de milhares de registros. `debounce` vem
// de state.js (carregado antes deste arquivo).
const _persistirNomesOriginaisDebounced = (typeof debounce === 'function')
  ? debounce(_persistirNomesOriginais, 400)
  : _persistirNomesOriginais;

// Registra a ocorrência de um nome original de material visto em um dos
// módulos com categoria (entradas/saidas/lancamentos), ANTES/no momento
// da conversão. Agregado por nome distinto (normalizado) — cada chamada
// soma 1 ocorrência e atualiza o resultado mais recente da padronização,
// em vez de gravar uma linha por lançamento.
//   modulo: 'entradas' | 'saidas' | 'lancamentos'
//   nomeOriginal: valor bruto (materialOriginal) como veio do arquivo/formulário
//   qtd: ocorrências de uma vez — reaplicarPadronizacaoMateriais agrega por
//        nome em vez de chamar 1× por registro (mesmo resultado gravado)
function registrarNomeOriginalMaterial(modulo, nomeOriginal, qtd = 1) {
  const raw = String(nomeOriginal ?? '').trim();
  if (!raw) return;

  try {
    const registro = _carregarNomesOriginais();
    const key = normalizeLooseText(raw);

    let entry = registro[key];
    if (!entry) {
      if (Object.keys(registro).length >= NOMES_ORIGINAIS_LIMITE) {
        // Índice cheio — ainda assim tenta persistir o que já foi coletado.
        _persistirNomesOriginaisDebounced();
        return;
      }
      entry = registro[key] = {
        nomeOriginal: raw,
        modulos: {},
        ocorrencias: 0,
        materialCadastrado: false,
        categoriaCadastrada: false,
        categoriaResolvida: '',
        materialPadronizado: '',
        primeiraOcorrencia: '',
        ultimaOcorrencia: ''
      };
    }

    const found = (typeof findMaterialMatch === 'function') ? findMaterialMatch(raw) : null;
    const agora = new Date().toISOString();

    entry.modulos[modulo] = (entry.modulos[modulo] || 0) + qtd;
    entry.ocorrencias += qtd;
    entry.materialCadastrado = !!found;
    entry.categoriaCadastrada = !!(found && found.categoria);
    entry.categoriaResolvida = (found && found.categoria) || '';
    entry.materialPadronizado = found ? found.alias : raw;
    entry.primeiraOcorrencia = entry.primeiraOcorrencia || agora;
    entry.ultimaOcorrencia = agora;

    _nomesOriginaisDirty = true;
    _persistirNomesOriginaisDebounced();
  } catch (err) {
    // Nunca deixa o registro de diagnóstico quebrar o fluxo principal.
    console.warn('[NomesOriginais] Falha ao registrar nome original:', err);
  }
}

// Helpers de leitura — usados pelo indicador de pendências de padronização
// em Configurações (a implementar em etapa posterior). Já disponíveis aqui
// para não precisar duplicar a leitura da chave depois.
function listarNomesOriginaisMateriais() {
  return Object.values(_carregarNomesOriginais());
}

// "Sem categoria" = material não cadastrado OU cadastrado sem categoria
// preenchida — os dois jeitos de um material passar despercebido.
function listarNomesOriginaisSemCategoria() {
  return listarNomesOriginaisMateriais().filter(e => !e.categoriaCadastrada);
}

function limparNomesOriginaisMateriais() {
  _nomesOriginaisCache = {};
  _nomesOriginaisDirty = true;
  _persistirNomesOriginais();
}

function normalizarCentral(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return '';
  const key = normalizeText(raw);
  const index = getFilialLookupIndex();

  const cached = index.cache.get(key);
  if (cached !== undefined) return cached;

  // Primary lookup: by normalised text (covers origem, alias and formatted CNPJ)
  let found = index.exact.get(key);

  // Secondary lookup: if value looks like a CNPJ (≥11 digits), try digits-only key
  if (!found) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 11) {
      found = index.exact.get(digits);
    }
  }

  const resolved = found ? found.alias : raw;
  index.cache.set(key, resolved);
  return resolved;
}

function normalizarCentraisRecord(rec, keys) {
  const out = { ...rec };
  keys.forEach(k => {
    if (out[k] !== undefined) {
      const raw = String(out[k] ?? '').trim();
      out[`${k}Original`] = out[`${k}Original`] ?? raw;
      out[k] = normalizarCentral(raw);
    }
  });
  return out;
}

// Campos de central por módulo — usado para reaplicar a padronização de
// centrais (Filiais) sobre os registros já importados, do mesmo jeito que
// reaplicarPadronizacaoMateriais() já faz para materiais.
const CENTRAL_FIELDS_BY_MODULO = {
  entradas: ['centralCompra', 'centralDestino'],
  saidas: ['central'],
  lancamentos: ['central'],
  sap: ['central'],
  custosSap: ['central']
};

// Incremental (06/10/2026): registro cujo resultado não muda é reaproveitado
// (mesmo objeto) — só quem muda vira objeto novo, como antes. Centrais
// repetem muito (500k registros, dezenas de nomes), então normalizarCentral
// roda 1× por nome distinto. Devolve { alterados: Set<modulo> } para quem
// chama decidir o que invalidar/gravar (ver aplicarMudancaCadastro, config.js).
function reaplicarPadronizacaoCentrais(modulos = Object.keys(CENTRAL_FIELDS_BY_MODULO)) {
  const porNome = new Map();
  const centralDe = raw => {
    let v = porNome.get(raw);
    if (v === undefined) { v = normalizarCentral(raw); porNome.set(raw, v); }
    return v;
  };

  const aplicar = (rec, keys) => {
    let out = rec;
    for (const [k, kOrig] of keys) {
      if (rec[k] === undefined) continue;
      // Usa o valor original salvo (${k}Original) como fonte da reconversão.
      // Registros antigos (gravados antes desta função existir) não têm esse
      // campo — nesses casos, cai no valor atual como fallback (comportamento
      // anterior, sem reversão possível para eles).
      const raw = String(rec[kOrig] ?? rec[k] ?? '').trim();
      if (!raw) continue;
      const original = rec[kOrig] ?? raw;
      const central = centralDe(raw);
      if (rec[kOrig] === original && rec[k] === central) continue;
      if (out === rec) out = { ...rec };
      out[kOrig] = original;
      out[k] = central;
    }
    return out;
  };

  const alterados = new Set();
  for (const modulo of modulos) {
    if (!Array.isArray(state[modulo])) continue;
    if (!CENTRAL_FIELDS_BY_MODULO[modulo]) continue;
    const keys = CENTRAL_FIELDS_BY_MODULO[modulo].map(k => [k, `${k}Original`]);
    let mudou = false;
    state[modulo] = state[modulo].map(rec => {
      const out = aplicar(rec, keys);
      if (out !== rec) mudou = true;
      return out;
    });
    if (mudou) alterados.add(modulo);
  }
  return { alterados };
}

// ── Categoria de Material — lista fixa usada em todo o sistema ──────────
// Mantida em sincronia com os padrões já reconhecidos por detectCatKey/
// detectCatSubKey (ui.js): AGLOMERANTE, AGREGADO (Graúdo/Miúdo), ADITIVO,
// ADIÇÃO. É a lista oficial exibida/aceita no cadastro de Materiais.
const CATEGORIAS_MATERIAL = ['Aglomerante', 'Agregado Graúdo', 'Agregado Miúdo', 'Aditivo', 'Adição'];

// Reconhece variações de digitação/acentuação/caixa e mapeia para o rótulo
// canônico da lista fixa acima. Retorna '' quando não reconhece — a
// categoria não é inventada, fica em branco para cadastro manual posterior.
function normalizeCategoriaMaterial(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return '';
  const c = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  if (/AGREGA/.test(c)) {
    if (/GRAUD/.test(c)) return 'Agregado Graúdo';
    if (/MIUD/.test(c))  return 'Agregado Miúdo';
    return ''; // "Agregado" sem indicação de Graúdo/Miúdo não é aceito
  }
  if (/AGLOMERANTE/.test(c)) return 'Aglomerante';
  if (/ADITIV/.test(c)) return 'Aditivo';
  if (/ADIC[AÃ]O|ADICAO|ADIC/.test(c)) return 'Adição';
  return '';
}

// Retorna a categoria cadastrada para o material (Padronização de Materiais),
// usando o mesmo índice de match de normalizarMaterial. Só devolve algo se o
// material estiver cadastrado E tiver categoria preenchida — sem heurística.
function getCategoriaPorGrupo(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return '';
  const found = findMaterialMatch(raw);
  return (found && found.categoria) ? found.categoria : '';
}

// Idem, mas devolve o Cód SAP cadastrado pro grupo (mesmo índice de match).
function getCodSapPorGrupo(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return '';
  const found = findMaterialMatch(raw);
  return (found && found.codSap) ? found.codSap : '';
}

// Cód SAP cadastrado em Materiais e o "Material" do export Custos SAP (MB52
// — a coluna se chama "Material" mas é o código, ver comentário em
// dashboard.js/_custosSapResolveMaterial) vêm de arquivos diferentes lidos
// pelo XLSX de formas diferentes: um pode preservar zeros à esquerda como
// texto ("0012345"), o outro cair como célula numérica ("12345" ou até
// "12345.0"). Comparação por igualdade de string pura (sem isso) faz o
// mesmo código nunca bater entre os dois cadastros — AUSENTE mesmo com o
// custo realmente cadastrado. Não mexe em código não-numérico (raro, mas
// existe) — só remove zeros à esquerda/".0" de sobra do Excel.
function normalizarCodSap(valor) {
  const raw = String(valor ?? '').trim().replace(/\.0+$/, '');
  if (!raw) return '';
  return /^\d+$/.test(raw) ? raw.replace(/^0+(?=\d)/, '') : raw;
}

// ═══════════════════════════════════════════════════════════════════════
// CUSTO MÉDIO — fonte única: Custos SAP (central + Cód SAP + ano + mês)
// ═══════════════════════════════════════════════════════════════════════
// Decisão do Hugo (05/08): custo médio do sistema inteiro vem só daqui,
// sem cascata Saídas/Lançamentos/SAP. Usado pela Visão Micro (mês final do
// período), pelo Inventário (mês calendário fechado do módulo) e pelo
// Dashboard Gerencial (mês fechado selecionado).
// Índice central|||cód SAP|||ano|||mês → registro. Ano/mês comparados como
// número (evita "7" vs "07"), Cód SAP via normalizarCodSap (evita "0012345"
// vs "12345"). Duplicata (mesmo central/código/mês): fica o primeiro do
// array — registros novos entram no início (unshift, ver
// _criarRegistroCustosSap em import.js), o que já favorece o mais recente.
function buildCustosSapIndex() {
  const idx = new Map();
  (state.custosSap || []).forEach(rec => {
    const key = String(rec.central || '').trim() + '|||' + normalizarCodSap(rec.material) + '|||' + (Number(rec.ano) || 0) + '|||' + (Number(rec.mes) || 0);
    if (!idx.has(key)) idx.set(key, rec);
  });
  return idx;
}

// Lookup pontual — aceita o índice já construído (evita reconstruir a cada
// chamada em loops) ou constrói na hora se omitido. Cascateia pra meses
// anteriores quando o mês pedido não tem registro (decisão do Hugo,
// 06/08): a ausência de registro num mês normalmente só significa que não
// houve movimentação de estoque naquele mês pro central/material — o
// último custo cadastrado continua valendo até aparecer um novo. Retorna
// null só se não achar NENHUM registro em até `maxMesesAtras` (60 = trava
// de segurança contra loop indevido em dado corrompido, não é regra de
// negócio — não deve ser atingida em uso normal). `mesesAtras` no retorno
// diz de quantos meses atrás veio o valor (0 = mês exato pedido) — quem
// chama usa isso pra decidir se avisa o usuário (ver badges no Inventário
// e na Visão Micro do Analítico).
function getCustoMedioCustosSap(central, codSap, ano, mes, idx, maxMesesAtras = 60) {
  if (!codSap) return null;
  const _idx = idx || buildCustosSapIndex();
  const centralNorm = String(central || '').trim();
  const codNorm = normalizarCodSap(codSap);
  let a = Number(ano) || 0, m = Number(mes) || 0;
  for (let mesesAtras = 0; mesesAtras <= maxMesesAtras; mesesAtras++) {
    const key = centralNorm + '|||' + codNorm + '|||' + a + '|||' + m;
    const rec = _idx.get(key);
    if (rec && num(rec.custo) > 0) return { valor: num(rec.custo), ano: a, mes: m, mesesAtras };
    m--; if (m < 1) { m = 12; a--; }
  }
  return null;
}

// Trava de auditoria (Hugo, 08/12/2026): material com variação fora da
// tolerância (±0,01 kg, a mesma do Inventário/NCD) EXIGE custo > 0 no Custos
// SAP do PRÓPRIO mês — nada de cascata pro mês anterior nem sobrescrita da
// justificativa. Sem variação, a cascata normal continua valendo. Devolve o
// motivo da pendência ('' = ok). Fonte única do Inventário (trava de
// Justificativa/NCD/CSV), do fechamento do mês e dos avisos do Gerencial,
// Visão Micro e Mural.
// A trava vale a partir de dez/2026 (Hugo, 08/12/2026): nov/2026 fecha com os
// preços do relatório enviado à diretoria (js/precos-sobrescritos.js).
const PRECO_TRAVA_DESDE = 2026 * 12 + 12;
const precoTravaAtiva = (ano, mes) => (Number(ano) || 0) * 12 + (Number(mes) || 0) >= PRECO_TRAVA_DESDE;

// Custo médio sobrescrito do mês (js/precos-sobrescritos.js) ou undefined.
function precoSobrescrito(central, mat, ano, mes) {
  const t = window.DG_PRECOS_SOBRESCRITOS && window.DG_PRECOS_SOBRESCRITOS[`${ano}-${mes}`];
  return t ? t.precos[String(central || '').trim() + '|||' + mat] : undefined;
}

function precoMesPendente(central, codSap, ano, mes, varKg, idx) {
  if (!precoTravaAtiva(ano, mes)) return '';
  if (Math.round(Math.abs(Number(varKg) || 0) * 100) / 100 <= 0.01) return '';
  if (!codSap) return 'Material sem Cód SAP cadastrado';
  const c = getCustoMedioCustosSap(central, codSap, ano, mes, idx);
  if (!c) return 'Sem custo no Custos SAP';
  if (c.mesesAtras > 0) return `Sem custo no Custos SAP de ${String(mes).padStart(2, '0')}/${ano} (usaria ${String(c.mes).padStart(2, '0')}/${c.ano})`;
  return '';
}

// Lista as pendências em tabela (modal de trava/aviso). itens: [{central, material, codSap, varKg, motivo}].
function precoMesPendenteHtml(itens, limite = 200) {
  const esc = typeof escapeHtml === 'function' ? escapeHtml : (s => String(s));
  const linhas = itens.slice(0, limite).map(p => `<tr><td>${esc(p.central)}</td><td>${esc(p.material)}</td><td class="td-mono">${esc(p.codSap || '—')}</td><td class="td-mono" style="text-align:right">${(Number(p.varKg) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg</td><td>${esc(p.motivo)}</td></tr>`).join('');
  return `<div style="max-height:45vh;overflow:auto;margin-top:8px"><table class="da-table" style="font-size:11.5px;width:100%">
    <thead><tr><th>Central</th><th>Material</th><th>Cód SAP</th><th style="text-align:right">Variação</th><th>Pendência</th></tr></thead>
    <tbody>${linhas}</tbody></table>${itens.length > limite ? `<div style="font-size:11px;color:var(--text3);margin-top:6px">… e mais ${itens.length - limite}.</div>` : ''}</div>`;
}

// Irmã de getCustoMedioCustosSap, mas para o ESTOQUE (LABST da MARDH) em vez
// do custo. Mesma chave, mesmo índice e mesma cascata pra trás — mas com um
// critério de aceite diferente, e é por isso que são duas funções e não uma:
// o custo só é aceito se for > 0 (custo zero é dado inválido), enquanto
// estoque ZERO é um saldo perfeitamente válido. Aqui basta o registro existir.
//
// Por que a cascata é obrigatória e não um paliativo (Hugo, 13/08/2026): a
// MARDH (e a MBEWH, de onde o estoque vinha até 14/08) é tabela de HISTÓRICO —
// o SAP só grava linha de um período quando houve mudança naquele período.
// Material que não movimentou no mês simplesmente não tem linha, e isso não é
// dado faltando: significa
// "saldo continua igual ao do último período que aparece". Nenhuma tabela do
// SAP entrega a matriz completa material × central × mês; quem fecha o buraco
// é a soma das movimentações SAP (ver _anGetSapTheoreticalStock, analitico.js).
function getEstoqueSapCustosSap(central, codSap, ano, mes, idx, maxMesesAtras = 60) {
  if (!codSap) return null;
  const _idx = idx || buildCustosSapIndex();
  const centralNorm = String(central || '').trim();
  const codNorm = normalizarCodSap(codSap);
  let a = Number(ano) || 0, m = Number(mes) || 0;
  for (let mesesAtras = 0; mesesAtras <= maxMesesAtras; mesesAtras++) {
    const rec = _idx.get(centralNorm + '|||' + codNorm + '|||' + a + '|||' + m);
    if (rec) return { valor: num(rec.estoqueTotal), ano: a, mes: m, mesesAtras };
    m--; if (m < 1) { m = 12; a--; }
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════════
// CLASSIFICAÇÃO POR CADASTRO — fonte única de verdade para catKey
// ═══════════════════════════════════════════════════════════════════════
// Substitui o padrão anteriormente espalhado por 6 arquivos:
//   detectCatKey(categoria) || detectCatFromMat(mat)
// que usava (1) a categoria de um registro BRUTO do período (não do
// cadastro atual) e (2) um heurístico de adivinhação pelo nome do material
// como fallback quando a categoria vinha vazia (ex.: SAP nunca tem campo
// categoria, então sempre caía no heurístico).
//
// Princípio (decisão explícita do Hugo): cadastro é a ÚNICA fonte de
// verdade para nome, grupo e categoria de materiais — é para isso que ele
// existe (padronização). Nenhuma adivinhação por nome deve decidir
// classificação ou cálculo de estoque.
//
// getCatKeyDoCadastro(mat) busca SEMPRE no cadastro atual (via
// getCategoriaPorGrupo, que já usa o índice de match vigente) e interpreta
// o texto da categoria cadastrada com detectCatKey (ui.js — só reconhece
// os 4 rótulos fixos, não adivinha nada). Se o material não estiver
// cadastrado, ou estiver cadastrado sem categoria preenchida, retorna null
// — SEM cair em detectCatFromMat. null é o sinal explícito de "sem
// cadastro", que os call sites devem tratar visivelmente (selo "sem
// cadastro"), nunca silenciosamente como uma categoria padrão.
function getCatKeyDoCadastro(mat) {
  const categoria = getCategoriaPorGrupo(mat);
  if (!categoria) return null;
  return (typeof detectCatKey === 'function') ? detectCatKey(categoria) : null;
}

// Idem, mas também resolve a subcategoria de Agregado (Graúdo/Miúdo) —
// substitui detectCatSubKey(rawCat, mat) quando rawCat vinha de registro
// bruto. A categoria cadastrada já distingue "Agregado Graúdo" de
// "Agregado Miúdo" explicitamente (ver CATEGORIAS_MATERIAL) — não há
// necessidade de nenhuma heurística por nome do material aqui.
function getCatSubKeyDoCadastro(mat) {
  const categoria = getCategoriaPorGrupo(mat);
  if (!categoria) return null;
  return (typeof detectCatSubKey === 'function') ? detectCatSubKey(categoria, '') : null;
}

// Módulos cujos registros têm campo "categoria" próprio (digitado ou
// importado) e que devem ser padronizados a partir do cadastro de Materiais.
// SAP não entra aqui: nem o lançamento manual nem a importação em lote do
// SAP possuem esse campo hoje.
const CATEGORIA_MODULOS = ['entradas', 'saidas', 'lancamentos'];

// Migração única: o campo "Descrição" do cadastro de Materiais foi removido
// (era usado informalmente para anotar a categoria, ex.: "ADITIVO",
// "AGLOMERANTE"). Aqui, qualquer material sem categoria cujo desc antigo
// bata com a lista fixa tem a categoria recuperada automaticamente; o campo
// desc é então descartado. Idempotente — roda sem custo se não houver nada
// para migrar.
function migrarCategoriaLegadaMateriais() {
  let mudou = false;
  (state.materiais || []).forEach(m => {
    if (!m.categoria && m.desc) {
      const migrada = normalizeCategoriaMaterial(m.desc);
      if (migrada) { m.categoria = migrada; mudou = true; }
    }
    if (m.desc !== undefined) { delete m.desc; mudou = true; }
  });
  if (mudou) invalidateMaterialLookup();
  return mudou;
}

function normalizeLooseText(v) {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function materialSearchTerms(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return [];
  return [...new Set([
    raw,
    ...raw.split('|').map(s => s.trim()).filter(Boolean)
  ])];
}

function tokenPrefixScore(a, b) {
  const aa = a.split(' ').filter(Boolean);
  const bb = b.split(' ').filter(Boolean);
  const len = Math.min(aa.length, bb.length);
  let i = 0;
  while (i < len && aa[i] === bb[i]) i += 1;
  return i;
}

function scoreMaterialMatch(searchValue, item) {
  const terms = materialSearchTerms(searchValue).map(normalizeLooseText).filter(Boolean);
  const targets = [item.origemNorm, item.aliasNorm].filter(Boolean);
  let best = 0;

  for (const term of terms) {
    for (const target of targets) {
      if (!term || !target) continue;

      if (term === target) {
        best = Math.max(best, 1000 + target.length);
        continue;
      }

      const tScore = tokenPrefixScore(term, target);
      const rScore = tokenPrefixScore(target, term);

      if (tScore > 0) {
        best = Math.max(best, 700 + (tScore * 20) + target.length);
      }
      if (rScore > 0) {
        best = Math.max(best, 650 + (rScore * 20) + term.length);
      }

      const paddedTerm = ` ${term} `;
      const paddedTarget = ` ${target} `;
      if (paddedTerm.includes(` ${target} `)) {
        best = Math.max(best, 600 + target.length);
      }
      if (paddedTarget.includes(` ${term} `)) {
        best = Math.max(best, 550 + term.length);
      }
    }
  }

  return best;
}

function makeMaterialIndexItem(item) {
  const origem = String(item?.origem ?? '').trim();
  const alias = String(item?.alias ?? '').trim();
  const origemNorm = normalizeLooseText(origem);
  const aliasNorm = normalizeLooseText(alias);
  return {
    item,
    origemNorm,
    aliasNorm,
    size: Math.max(origemNorm.length, aliasNorm.length)
  };
}

let _materialLookupVersion = 0;
let _materialLookupIndex = null;
let _filialLookupVersion = 0;
let _filialLookupIndex = null;

function invalidateMaterialLookup() {
  _materialLookupVersion += 1;
  _materialLookupIndex = null;
}

function invalidateFilialLookup() {
  _filialLookupVersion += 1;
  _filialLookupIndex = null;
}

function buildMaterialLookupIndex() {
  const list = Array.isArray(state.materiais) ? state.materiais : [];
  // `ordered` continua do MAIOR pro menor — usado pelo scan fuzzy
  // (scoreMaterialMatch), que já favorece naturalmente o texto mais longo
  // em caso de empate de pontuação (ver scoreMaterialMatch).
  const ordered = list
    .map((item, index) => ({ ...makeMaterialIndexItem(item), index }))
    .sort((a, b) => b.size - a.size || a.index - b.index);

  // O mapa de match EXATO é construído numa ordem PRÓPRIA, separada de
  // `ordered`: do MENOR pro maior texto. Como é um Map.set() (quem entra
  // por último sobrescreve), isso garante que o cadastro com o texto MAIOR
  // vence em caso de dois registros mapeando a mesma chave normalizada —
  // o mesmo critério de desempate do match aproximado (scoreMaterialMatch),
  // eliminando a inconsistência entre os dois caminhos.
  const bySizeAsc = [...ordered].sort((a, b) => a.size - b.size || b.index - a.index);
  const exact = new Map();
  for (const entry of bySizeAsc) {
    if (entry.origemNorm) exact.set(entry.origemNorm, entry.item);
    if (entry.aliasNorm) exact.set(entry.aliasNorm, entry.item);
  }

  _materialLookupIndex = {
    version: _materialLookupVersion,
    ordered,
    exact,
    cache: new Map()
  };
  return _materialLookupIndex;
}

function getMaterialLookupIndex() {
  if (!_materialLookupIndex || _materialLookupIndex.version !== _materialLookupVersion) {
    return buildMaterialLookupIndex();
  }
  return _materialLookupIndex;
}

function buildFilialLookupIndex() {
  const list = Array.isArray(state.filiais) ? state.filiais : [];
  const exact = new Map();
  for (const item of list) {
    const origem = normalizeText(item.origem);
    const alias  = normalizeText(item.alias);
    if (origem) exact.set(origem, item);
    if (alias)  exact.set(alias, item);
    // Also index by CNPJ (stripped of formatting) so centralDestino coming
    // as a CNPJ string is resolved to the registered sigla/alias
    if (item.cnpj) {
      const cnpjFull    = normalizeText(item.cnpj);                          // e.g. "00 000 000 0000 00"
      const cnpjDigits  = item.cnpj.replace(/\D/g, '');                      // "00000000000000"
      if (cnpjFull)   exact.set(cnpjFull,   item);
      if (cnpjDigits) exact.set(cnpjDigits, item);
    }
  }

  _filialLookupIndex = {
    version: _filialLookupVersion,
    exact,
    cache: new Map()
  };
  return _filialLookupIndex;
}

function getFilialLookupIndex() {
  if (!_filialLookupIndex || _filialLookupIndex.version !== _filialLookupVersion) {
    return buildFilialLookupIndex();
  }
  return _filialLookupIndex;
}

// Flag global: durante importações em batch, findMaterialMatch usa apenas
// lookup exato (sem fuzzy scan), evitando Maximum call stack size exceeded.
let _batchImportMode = false;

// Busca EXATA (após normalização leve) contra origem/alias do cadastro —
// sem fallback aproximado. "Está cadastrado?" exige certeza: um texto
// original só é considerado cadastrado se bater exatamente com o que foi
// registrado, nunca por semelhança. Isso vale tanto para a resolução na
// importação (normalizarMaterial) quanto para qualquer checagem de
// pendência/categoria/conflito — a mesma função, usada em todo lugar,
// garante que os dois nunca divirjam entre si.
//
// Antes desta correção, quando não havia match exato, a função caía num
// fallback de pontuação aproximada (scoreMaterialMatch) que aceitava
// QUALQUER pontuação > 0 como válida — sem piso mínimo de confiança. Isso
// permitia que um material, mesmo após seu cadastro correto ser apagado,
// continuasse "encontrando" um cadastro não relacionado só por compartilhar
// a primeira palavra (ex.: duas variantes de "SILI-BRAS..."), mascarando
// a pendência real. Decisão confirmada: eliminar o fuzzy por completo.
function findMaterialMatch(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return null;

  const index = getMaterialLookupIndex();
  const key = normalizeLooseText(raw);

  const cached = index.cache.get(key);
  if (cached) return cached;

  const exact = index.exact.get(key);
  if (exact) {
    index.cache.set(key, exact);
    return exact;
  }

  return null;
}

function normalizarMaterial(valor) {
  const raw = String(valor ?? '').trim();
  if (!raw) return '';
  const found = findMaterialMatch(raw);
  return found ? found.alias : raw;
}

function normalizarMateriaisRecord(rec, keys) {
  const out = { ...rec };
  keys.forEach(k => {
    if (out[k] !== undefined) {
      const raw = String(out[k] ?? '').trim();
      out[`${k}Original`] = out[`${k}Original`] ?? raw;
      out[k] = normalizarMaterial(raw);
    }
  });
  return out;
}

// Incremental (06/10/2026) — mesmo resultado de antes, mas:
// - material/categoria calculados 1× por nome distinto (500k registros
//   costumam ter centenas de nomes; normalizar por registro custava segundos);
// - registro cujo resultado não muda é reaproveitado (mesmo objeto) — só
//   quem muda vira objeto novo, como antes.
// Devolve { alterados: Set<modulo>, sapFonteAlterada } para quem chama
// decidir o que invalidar/gravar (ver aplicarMudancaCadastro, config.js).
// sapFonteAlterada = algum registro SAP ganhou materialOriginal agora: é o
// único campo daqui que o boot NÃO reconstrói, então só nesse caso os chunks
// SAP precisam ser regravados.
function reaplicarPadronizacaoMateriais(modulos = ['entradas', 'saidas', 'lancamentos', 'sap']) {
  const categoriaModulos = new Set(CATEGORIA_MODULOS);
  const memo = fn => {
    const cache = new Map();
    return v => {
      let r = cache.get(v);
      if (r === undefined) { r = fn(v); cache.set(v, r); }
      return r;
    };
  };
  const materialDe = memo(normalizarMaterial);
  const categoriaDe = memo(getCategoriaPorGrupo);
  const alterados = new Set();
  let sapFonteAlterada = false;

  for (const modulo of modulos) {
    if (!Array.isArray(state[modulo])) continue;
    const comCategoria = categoriaModulos.has(modulo);
    // Captura diagnóstica (ponto 3): reprocessamento é o momento em que
    // uma edição no cadastro de Materiais deveria "resolver" a categoria
    // de registros já importados — se continuar sem categoria aqui, é
    // sinal de que o nome ainda não bate com nenhum cadastro. Contado aqui
    // e registrado 1× por nome no fim do módulo.
    const ocorrencias = comCategoria ? new Map() : null; // raw -> { qtd, ultima }
    let mudou = false;

    state[modulo] = state[modulo].map((rec, i) => {
      const raw = String(rec.materialOriginal ?? rec.material ?? '').trim();
      const materialOriginal = rec.materialOriginal ?? raw;
      const material = raw ? materialDe(raw) : (rec.material ?? '');
      let categoriaOriginal, categoria;
      if (comCategoria) {
        if (raw) {
          const o = ocorrencias.get(raw);
          if (o) { o.qtd++; o.ultima = i; } else ocorrencias.set(raw, { qtd: 1, ultima: i });
        }
        // categoriaOriginal preserva o valor digitado/importado originalmente,
        // do mesmo jeito que materialOriginal preserva o nome bruto do material.
        categoriaOriginal = String(
          rec.categoriaOriginal ?? (rec.categoria && rec.categoria !== '—' ? rec.categoria : '')
        ).trim();
        categoria = categoriaDe(raw || material) || categoriaOriginal || '—';
      }

      if (rec.materialOriginal === materialOriginal && rec.material === material &&
          (!comCategoria || (rec.categoriaOriginal === categoriaOriginal && rec.categoria === categoria))) {
        return rec;
      }
      mudou = true;
      // '' não vai pro disco (compactSapRecords omite vazio) — não conta.
      if (modulo === 'sap' && materialOriginal && rec.materialOriginal !== materialOriginal) sapFonteAlterada = true;
      const out = { ...rec, materialOriginal, material };
      if (comCategoria) {
        out.categoriaOriginal = categoriaOriginal;
        out.categoria = categoria;
      }
      return out;
    });

    if (ocorrencias) {
      // Mesmo registro que 1 chamada por registro gerava: na ordem da 1ª
      // aparição (cria cada entrada com o mesmo nome/ordem) e depois, com
      // qtd 0, na ordem da última — grafias diferentes do mesmo nome caem
      // na mesma entrada, e o "resultado mais recente" é o do último registro.
      ocorrencias.forEach((o, raw) => registrarNomeOriginalMaterial(modulo, raw, o.qtd));
      [...ocorrencias].sort((a, b) => a[1].ultima - b[1].ultima)
        .forEach(([raw]) => registrarNomeOriginalMaterial(modulo, raw, 0));
    }
    if (mudou) alterados.add(modulo);
  }
  return { alterados, sapFonteAlterada };
}

// ═══════════════════════════════════════════════════════════════════════
// PENDÊNCIAS DE PADRONIZAÇÃO (Configurações → indicador acima das tabelas)
// ═══════════════════════════════════════════════════════════════════════
// Varre Entradas/Saídas/Lançamentos/SAP/Custos SAP em busca de nomes ORIGINAIS
// de material/central que precisam de atenção no cadastro. Consulta pura
// (nunca muta o state) — mesma regra que o Assistente já usava em
// _asstIntentConfigPendente, centralizada aqui para ter UMA fonte de
// verdade usada tanto pelo indicador visual (dashboard.js) quanto pelo
// Assistente (chat).
//
// Um MATERIAL entra na lista por 2 motivos distintos:
//   'nao_cadastrado' — o nome não bate com nenhum item do cadastro
//                       (findMaterialMatch não encontra nada)
//   'sem_categoria'  — o nome BATE com um item do cadastro (já teria um
//                       alias padronizado), mas esse item está sem a
//                       categoria preenchida — é o caso "cadastrado mas
//                       passando despercebido" que motivou o registro de
//                       nomes originais.
// Uma CENTRAL só tem o motivo 'nao_cadastrado' — Filiais não têm campo de
// categoria.
// Roda a cada renderMateriais/renderFiliais sobre a base inteira: o lookup
// é feito 1× por nome distinto (cache local), não por registro — normalizar
// o texto de 500k+ registros a cada render custava segundos.
function getPendenciasPadronizacao() {
  const materiaisPendentes = new Map();
  const centraisPendentes  = new Map();

  if (typeof findMaterialMatch === 'function') {
    const matchPorNome = new Map(); // rawMat -> cadastro (null = não cadastrado)
    ['entradas', 'saidas', 'lancamentos', 'sap', 'custosSap'].forEach(mod => {
      (state[mod] || []).forEach(r => {
        const rawMat = String(r.materialOriginal ?? '').trim();
        if (!rawMat) return;

        let found = matchPorNome.get(rawMat);
        if (found === undefined) {
          found = findMaterialMatch(rawMat);
          matchPorNome.set(rawMat, found);
        }
        let motivo = null;
        if (!found) motivo = 'nao_cadastrado';
        else if (!found.categoria) motivo = 'sem_categoria';
        if (!motivo) return; // cadastrado e com categoria — nada pendente

        let entry = materiaisPendentes.get(rawMat);
        if (!entry) {
          entry = {
            nome: rawMat,
            count: 0,
            motivo,
            // Só relevante para 'sem_categoria': aponta para o registro do
            // cadastro que precisa ser completado (origem+alias exatos,
            // usados depois para editar em vez de duplicar o cadastro).
            origemCadastro: found ? found.origem : '',
            aliasPadronizado: found ? found.alias : ''
          };
          materiaisPendentes.set(rawMat, entry);
        }
        entry.count += 1;
      });
    });
  }

  if (typeof getFilialLookupIndex === 'function' && typeof CENTRAL_FIELDS_BY_MODULO !== 'undefined') {
    const filIdx = getFilialLookupIndex();
    const cadastradaPorNome = new Map(); // rawCentral -> boolean
    Object.entries(CENTRAL_FIELDS_BY_MODULO).forEach(([mod, fields]) => {
      const camposOriginais = fields.map(f => `${f}Original`);
      (state[mod] || []).forEach(r => {
        camposOriginais.forEach(fo => {
          const rawCentral = String(r[fo] ?? '').trim();
          if (!rawCentral) return;
          let cadastrada = cadastradaPorNome.get(rawCentral);
          if (cadastrada === undefined) {
            cadastrada = !!filIdx.exact.get(normalizeText(rawCentral));
            cadastradaPorNome.set(rawCentral, cadastrada);
          }
          if (cadastrada) return; // central já cadastrada — nada pendente

          let entry = centraisPendentes.get(rawCentral);
          if (!entry) {
            entry = { nome: rawCentral, count: 0, motivo: 'nao_cadastrado' };
            centraisPendentes.set(rawCentral, entry);
          }
          entry.count += 1;
        });
      });
    });
  }

  const toSortedList = map => [...map.values()]
    .sort((a, b) => b.count - a.count || a.nome.localeCompare(b.nome, 'pt-BR'));

  return {
    materiais: toSortedList(materiaisPendentes),
    centrais:  toSortedList(centraisPendentes)
  };
}

// ═══════════════════════════════════════════════════════════════════════
// CADASTROS DUPLICADOS/CONFLITANTES (Configurações → Padronização de Materiais)
// ═══════════════════════════════════════════════════════════════════════
// Detecta registros do cadastro de Materiais com a mesma ORIGEM normalizada
// apontando para ALIASES diferentes — ex.: dois registros com origem="XYPEX",
// um com alias="CRISTALIZANTE/IMPERMIABILIZANTE" e outro com alias
// "CRISTALIZANTE/IMPERMIABILIZANTE - XYPEX". Nenhum dos dois é tecnicamente
// inválido (materialMatchKey usa origem+alias combinados, então os dois são
// salvos como registros distintos), mas na prática apenas um deles "vence"
// no índice de busca (buildMaterialLookupIndex) — o outro fica morto,
// nunca aplicado a nenhum lançamento/entrada/saída/SAP, sem nenhum aviso.
//
// Escopo deliberadamente restrito: só o caso "mesma origem, aliases
// diferentes". O caso inverso (mesmo alias final vindo de origens
// diferentes) é comum e intencional — vários nomes brutos convergindo para
// um único material padronizado é o comportamento normal do sistema, não
// um conflito.
//
// Consulta pura (nunca muta o state), no mesmo espírito de
// getPendenciasPadronizacao().
function getDuplicatasCadastroMateriais() {
  const porOrigem = new Map(); // origemNorm -> [{ item, aliasNorm }]

  (state.materiais || []).forEach(item => {
    const origem = String(item?.origem ?? '').trim();
    const alias  = String(item?.alias ?? '').trim();
    if (!origem || !alias) return;

    const origemNorm = normalizeLooseText(origem);
    if (!origemNorm) return;

    if (!porOrigem.has(origemNorm)) porOrigem.set(origemNorm, []);
    porOrigem.get(origemNorm).push({ item, alias, aliasNorm: normalizeLooseText(alias) });
  });

  const conflitos = [];
  for (const [origemNorm, registros] of porOrigem.entries()) {
    // Só é conflito se houver ALIASES distintos para a mesma origem —
    // registros idênticos (mesma origem, mesmo alias, ids diferentes por
    // algum motivo) não entram aqui.
    const aliasesDistintos = new Set(registros.map(r => r.aliasNorm));
    if (aliasesDistintos.size < 2) continue;

    // Reaproveita o mesmo índice/critério de desempate usado em produção
    // (buildMaterialLookupIndex) para apontar qual registro está "vencendo"
    // hoje e qual está órfão — informação central para o usuário decidir
    // o que fazer, sem precisar reproduzir a lógica manualmente.
    const vencedorAtual = (typeof findMaterialMatch === 'function')
      ? findMaterialMatch(registros[0].item.origem)
      : null;

    conflitos.push({
      origem: registros[0].item.origem, // texto de exibição (não normalizado)
      registros: registros.map(r => ({
        id: r.item.id,
        origem: r.item.origem,
        alias: r.alias,
        categoria: r.item.categoria || '',
        vencendo: !!(vencedorAtual && vencedorAtual.id === r.item.id)
      }))
    });
  }

  return conflitos.sort((a, b) => a.origem.localeCompare(b.origem, 'pt-BR'));
}

// ═══════════════════════════════════════════════════════════════════════
// RESET REMOTO DE DADOS LOCAIS (módulos híbridos) — consumo do tombstone
// ═══════════════════════════════════════════════════════════════════════
// Os 5 módulos híbridos (lancamentos/entradas/saidas/custosSap/sap — Fase 4)
// só sobem pro Postgres o registro manual/editado; o volume importado em
// lote vive só no IndexedDB deste navegador + backup condensado no
// Storage. O ADM (admin.js, "Resetar dados locais deste usuário") não
// consegue alcançar esse IndexedDB remotamente — grava um pedido em
// `local_wipe_pendencias`, e é ESTE navegador que se limpa sozinho, lendo
// o próprio pedido.
//
// Nunca apagamos a linha do servidor — cada dispositivo deste usuário
// guarda seu PRÓPRIO carimbo de "já processei até quando" no IndexedDB
// (chave `_wipeAcked`, fora de saveSnapshotKeys — não é dado de negócio).
// Isso garante que 2+ dispositivos do mesmo usuário apliquem o mesmo
// pedido de forma independente, sem que um "consuma" o sinal pro outro.
//
// Chamada em restoreAndRender (dashboard.js) ANTES dos boot syncs dos 5
// módulos híbridos e ANTES da restauração do backup condensado — ordem
// importa: só depois de `state[modulo] = []` é que a checagem de
// "preciso restaurar o backup?" (cloud-backup.js) vê o módulo
// corretamente vazio E o backup já foi apagado pelo ADM antes do
// tombstone (ver admin.js), então não há o que restaurar.
const WIPE_ACK_KEY = '_wipeAcked';

async function checarWipePendente() {
  if (!window.supabaseClient || !window.currentUser?.id) return;
  try {
    const { data, error } = await window.supabaseClient
      .from('local_wipe_pendencias')
      .select('modulo, solicitado_em')
      .eq('user_id', window.currentUser.id);
    if (error || !data || !data.length) return;

    const db = await openDb();
    const acked = (db && await idbGet(db, WIPE_ACK_KEY)) || {};
    let mudou = false;
    const modulosLimpos = [];

    for (const row of data) {
      const jaProcessado = acked[row.modulo];
      if (jaProcessado && new Date(jaProcessado).getTime() >= new Date(row.solicitado_em).getTime()) continue;
      if (Array.isArray(state[row.modulo])) {
        // Registros de mês fechado sobrevivem à limpeza (trava de período,
        // ver periodoPreservarFechados em ui.js).
        state[row.modulo] = (typeof periodoPreservarFechados === 'function')
          ? periodoPreservarFechados(row.modulo, state[row.modulo], [])
          : [];
        modulosLimpos.push(row.modulo);
        console.info(`[WipeLocal] "${row.modulo}" resetado localmente por pedido do ADM (${row.solicitado_em}).`);
        if (typeof toast === 'function') {
          toast(`Seus dados locais de ${row.modulo} foram resetados por um administrador.`, 'error');
        }
      }
      acked[row.modulo] = row.solicitado_em;
      mudou = true;
    }

    if (mudou) {
      if (db) await idbPut(db, WIPE_ACK_KEY, acked);
      // persistStateNow (não o persist() debounced) — é um pedido raro e
      // crítico do ADM, não uma edição rápida do usuário; queremos ele
      // gravado antes de qualquer outra coisa acontecer no boot.
      if (typeof persistStateNow === 'function') await persistStateNow();
      ['invalidateSapIndex', 'invalidateSaidasIndex', 'invalidateLancIndex', 'invalidateSearchIndex']
        .forEach(fn => { if (typeof window[fn] === 'function') window[fn](); });
      // BUG REAL (04/08): o state e o IndexedDB ficavam corretos (0
      // registros), mas a tabela já renderizada na tela continuava
      // mostrando os dados antigos até o próximo reload — nada aqui
      // mandava a UI se atualizar. Isso é crítico quando o wipe chega via
      // Realtime (wipeRealtimeInit) com a aba já aberta, sem reload
      // nenhum no meio. Redesenha só os módulos que de fato mudaram.
      if (typeof renderModuleByName === 'function') modulosLimpos.forEach(m => renderModuleByName(m));
      if (typeof updateDashboard === 'function') updateDashboard();
    }
  } catch (err) {
    console.warn('[WipeLocal] Falha ao checar pedidos de limpeza local:', err);
  }
}

// Realtime — aplica na hora se o usuário estiver com a sessão aberta quando
// o ADM agir, em vez de esperar o próximo boot. RLS já restringe SELECT ao
// próprio user_id, e Realtime clássico já respeita RLS por assinante (mesmo
// padrão confirmado em activity_log/mensagens) — sem filter explícito.
let _wipeRealtimeChannel = null;
function wipeRealtimeInit() {
  if (!window.supabaseClient || !window.currentUser || _wipeRealtimeChannel) return;
  _wipeRealtimeChannel = window.supabaseClient
    .channel('local_wipe_pendencias_realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'local_wipe_pendencias' },
      () => { checarWipePendente(); })
    .subscribe();
}
function wipeRealtimeStop() {
  if (_wipeRealtimeChannel && window.supabaseClient) window.supabaseClient.removeChannel(_wipeRealtimeChannel);
  _wipeRealtimeChannel = null;
}

Object.assign(window, { checarWipePendente, wipeRealtimeInit, wipeRealtimeStop });
