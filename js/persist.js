const STATE_VERSION = 5;
const IDB_DB_NAME = 'central_analise_db_v1';
const IDB_STORE = 'kv';
const IDB_STATE_KEY = 'appState';
const legacyStateKey = STORAGE_KEY;
// 'sap' é excluído do snapshot unificado — salvo em chunks separados
const saveSnapshotKeys = ['configs', 'filiais', 'materiais', 'gruposMateriais', 'regionaisCentrais', 'entradas', 'saidas', 'lancamentos', 'sap', 'custosSap', 'imports', 'ocorrencias', 'acoesRelatorio', 'notifications', 'invJustificativas', 'sapFechamentoOverrides', 'sapFechInvUnlockOverrides', 'ajustesSistemicos', 'ajustesExcluidos', 'notasAjuste', 'capacidades', 'capacidadesParams', 'fatoresConversao'];
const SAP_CHUNK_SIZE  = 10000;  // registros por chunk
const SAP_CHUNK_KEY   = 'sap_chunk_'; // prefixo das chaves: sap_chunk_0, sap_chunk_1...
const SAP_META_KEY    = 'sap_meta';   // { totalChunks, totalRecords, savedAt }

let idbOpenPromise = null;
let persistTimer = null;
// Fila única de gravação — ver persistStateNow/_pedirGravacao.
let _gravacaoAtual = null;   // Promise da gravação completa em curso
let _proximaGravacao = null; // { semSap, promise, resolve, reject }: pedidos à espera
// persist() agendado segurado durante o boot — ver segurarGravacoesAgendadas.
let _segurarAgendadas = false;
let _agendadaSegurada = false;
// true se ALGUMA chamada de persist() desde a última gravação pediu a base
// SAP (o padrão). Só quando todas pediram semSap a gravação pula os chunks
// — uma gravação leve nunca "rebaixa" uma completa já pendente.
let persistPrecisaSap = false;
// Algum desses pedidos veio depois de o usuário interagir com a página —
// edição dele, nunca é ignorada pelo sapDecidido do boot (persistStateNow).
let persistSapUsuario = false;
// Mesmo esquema para os blocos por mês (Saídas/Entradas/Lançamentos):
// true se algum persist() desde a última gravação NÃO veio com semMeses.
let persistPrecisaMeses = false;
let stateHydrated = false;

// ── Tombstone de exclusões pendentes ──────────────────────────────────────
// Problema: excluirImportacao() atualiza o state em memória e agenda persist()
// (debounce de 1500ms, seguido de uma gravação que pode levar segundos com
// muitos registros SAP). Se a aba fechar/recarregar antes disso completar, a
// exclusão nunca chega a ser gravada no IndexedDB — no próximo boot, os dados
// "excluídos" reaparecem (chunks SAP antigos intactos, entre outros).
// beforeunload/pagehide não resolvem: não disparam em fechamento abrupto
// (crash, encerrar processo) e mesmo quando disparam, o emergency save
// existente exclui o SAP de propósito (ver _emergencySave).
// Solução: grava uma marca SÍNCRONA no localStorage no exato momento da
// exclusão — sobrevive a fechamentos abruptos porque não depende de nenhum
// evento de saída. No próximo boot, reconcilePendingDeletes() confere se os
// dados marcados como excluídos ainda estão presentes no que foi carregado;
// se estiverem, refaz a exclusão em memória e força uma gravação corretiva.
const PENDING_DELETES_KEY = 'central_analise_pending_deletes_v1';

function markImportPendingDelete(importId) {
  if (!importId) return;
  try {
    const raw = localStorage.getItem(PENDING_DELETES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list) && !list.includes(importId)) {
      list.push(importId);
      localStorage.setItem(PENDING_DELETES_KEY, JSON.stringify(list));
    }
  } catch (err) {
    console.warn('[Persist] Falha ao gravar tombstone de exclusão:', err);
  }
}

function unmarkImportPendingDelete(importId) {
  if (!importId) return;
  try {
    const raw = localStorage.getItem(PENDING_DELETES_KEY);
    if (!raw) return;
    const list = JSON.parse(raw).filter(id => id !== importId);
    if (list.length) localStorage.setItem(PENDING_DELETES_KEY, JSON.stringify(list));
    else localStorage.removeItem(PENDING_DELETES_KEY);
  } catch (err) {
    console.warn('[Persist] Falha ao limpar tombstone de exclusão:', err);
  }
}

// Chamado no boot, depois que o estado salvo foi aplicado. Se algum importId
// marcado como "excluído" ainda aparece nos dados carregados, é sinal de que
// a exclusão não chegou a ser persistida antes do fechamento anterior — refaz
// o filtro em memória (mesma lógica de excluirImportacao) e grava de novo.
async function reconcilePendingDeletes() {
  let list;
  try {
    const raw = localStorage.getItem(PENDING_DELETES_KEY);
    list = raw ? JSON.parse(raw) : [];
  } catch (err) {
    return;
  }
  if (!Array.isArray(list) || !list.length) return;

  const removeByImport = arr => (arr || []).filter(r => r.fonte === 'manual' || !list.includes(r.importId));
  let touched = false;
  ['entradas', 'saidas', 'lancamentos', 'sap', 'custosSap', 'filiais', 'materiais'].forEach(key => {
    const before = (state[key] || []).length;
    state[key] = removeByImport(state[key]);
    if (state[key].length !== before) touched = true;
  });
  if (Array.isArray(state.imports)) {
    const beforeImports = state.imports.length;
    state.imports = state.imports.filter(r => !list.includes(r.id));
    if (state.imports.length !== beforeImports) {
      touched = true;
      // A exclusão não tinha sido persistida localmente a tempo — também não
      // deve ter sido sincronizada com a nuvem. Reconcilia lá também,
      // incluindo a cascata nas demais tabelas (Fase 4 — Etapa 7).
      if (typeof _importsSyncDelete === 'function') list.forEach(_importsSyncDelete);
      if (typeof _cascadeDeleteCloudByImportId === 'function') list.forEach(_cascadeDeleteCloudByImportId);
    }
  }

  if (!touched) {
    // Nada para corrigir — a exclusão já tinha sido persistida corretamente.
    try { localStorage.removeItem(PENDING_DELETES_KEY); } catch (_) {}
    return;
  }

  console.warn('[Persist] Reconciliando exclusão(ões) que não haviam sido persistidas antes do fechamento anterior:', list);
  if (typeof invalidateMaterialLookup === 'function') invalidateMaterialLookup();
  if (typeof invalidateFilialLookup === 'function') invalidateFilialLookup();
  if (typeof invalidateLancIndex === 'function') invalidateLancIndex();
  if (typeof invalidateSapIndex === 'function') invalidateSapIndex();
  if (typeof invalidateSaidasIndex === 'function') invalidateSaidasIndex();
  if (typeof invalidateAllSearchIndexes === 'function') invalidateAllSearchIndexes();

  const ok = await persistStateNow().catch(() => false);
  if (ok) {
    try { localStorage.removeItem(PENDING_DELETES_KEY); } catch (_) {}
  }
  // Se não conseguiu gravar agora (ex.: aba ainda não promovida a ativa), a
  // marca permanece — o estado em memória desta sessão já está corrigido, e
  // o próximo boot tenta reconciliar (e gravar) de novo.
}

function openDb() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  if (idbOpenPromise) return idbOpenPromise;

  idbOpenPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_DB_NAME, 1);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => console.warn('IndexedDB bloqueado por outra aba.');
  });

  return idbOpenPromise;
}

function idbGet(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result?.value ?? null);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);

    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Falha na transação do IndexedDB.'));
    tx.onabort = () => reject(tx.error || new Error('Transação do IndexedDB abortada.'));

    store.put({
      key,
      value,
      updatedAt: Date.now(),
      version: STATE_VERSION
    });
  });
}

// ── Persistência SAP em chunks ────────────────────────────────────────────────
// O SAP pode ter milhões de registros — gravar tudo num único objeto IndexedDB
// causa falha silenciosa. Salvamos em chunks de SAP_CHUNK_SIZE registros cada.

// `registros` é a cópia rasa de state.sap tirada em buildStateSnapshot.
// Compacta bloco a bloco: compactar o array inteiro antes criava uma 2ª cópia
// de TODO o SAP viva durante a gravação (centenas de MB a mais no pico).
async function saveSapChunks(db, registros) {
  if (!db || !Array.isArray(registros)) return;
  const totalChunks = Math.ceil(registros.length / SAP_CHUNK_SIZE) || 1;

  const oldMeta = await idbGet(db, SAP_META_KEY).catch(() => null);
  const oldChunks = oldMeta?.totalChunks || 0;

  // Grava chunks novos em lotes pequenos: o put clona o chunk de forma
  // síncrona (~60 ms por 10 mil registros), então um lote de 10 travava a
  // tela ~0,6 s por vez; com 2, a travada fica em ~0,1 s entre respiros.
  const BATCH = 2;
  for (let b = 0; b < totalChunks; b += BATCH) {
    const writes = [];
    for (let i = b; i < Math.min(b + BATCH, totalChunks); i++) {
      const chunk = compactSapRecords(registros.slice(i * SAP_CHUNK_SIZE, (i + 1) * SAP_CHUNK_SIZE));
      writes.push(idbPut(db, SAP_CHUNK_KEY + i, chunk));
    }
    await Promise.all(writes);
  }

  // Grava metadata — SÓ DEPOIS dos chunks novos estarem gravados.
  await idbPut(db, SAP_META_KEY, {
    totalChunks,
    totalRecords: registros.length,
    savedAt: Date.now(),
    version: STATE_VERSION
  });

  // Apaga chunks antigos que possam ter sobrado de uma importação/exclusão que
  // reduziu o total de registros. Reordenado (jul/2026) para rodar por ÚLTIMO,
  // como limpeza best-effort: antes, isso rodava ANTES da escrita dos chunks
  // novos — uma interrupção nesse meio (fechamento da aba, crash) deixava o
  // meta.totalChunks antigo apontando para chunks já apagados, corrompendo o
  // próximo load ("chunks ausentes"). Agora, na pior hipótese de interrupção
  // (durante esta limpeza), os chunks excedentes antigos ficam apenas órfãos
  // — inofensivos, e limpos automaticamente na próxima gravação bem-sucedida —
  // o dado nunca fica inconsistente.
  if (oldChunks > totalChunks) {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      for (let i = totalChunks; i < oldChunks; i++) {
        store.delete(SAP_CHUNK_KEY + i);
      }
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    } catch (err) {
      // Best-effort: se falhar, os chunks órfãos são limpos na próxima gravação.
      console.warn('[Persist] Falha ao limpar chunks SAP excedentes (não crítico):', err);
    }
  }

  console.info(`[Persist] SAP: ${registros.length} registros salvos em ${totalChunks} chunk${totalChunks!==1?'s':''}`);
}

// Retorna array de registros quando já existe meta de chunks (mesmo que
// vazio — 0 registros é uma resposta válida, ex.: SAP zerado por um wipe do
// ADM). Retorna null só quando este dispositivo NUNCA gravou chunks SAP —
// diferença crítica pro fallback da chave legada em loadState() (ver bug
// real 04/08 lá).
async function loadSapChunks(db, pool) {
  if (!db) return null;
  try {
    const meta = await idbGet(db, SAP_META_KEY);
    if (!meta) return null;
    if (!meta.totalChunks) return [];

    // Lê em lotes pequenos e compartilha os textos de cada lote antes do
    // próximo: ler os ~300 blocos de uma vez (escala 1) passava de 5 GB e
    // derrubava a aba com "Out of Memory".
    const chunks = [];
    for (let i = 0; i < meta.totalChunks; i += 4) {
      const lote = await Promise.all(
        Array.from({ length: Math.min(4, meta.totalChunks - i) }, (_, j) => idbGet(db, SAP_CHUNK_KEY + (i + j)))
      );
      for (const c of lote) { if (pool && Array.isArray(c)) _compartilhar(c, pool); chunks.push(c); }
    }
    // Detecta chunks ausentes ou corrompidos (null = falha na leitura ou chave inexistente)
    const missingCount = chunks.filter(c => !Array.isArray(c)).length;
    if (missingCount > 0) {
      console.warn(`[Persist] SAP: ${missingCount} de ${meta.totalChunks} chunk(s) ausentes ou corrompidos. Dados SAP podem estar incompletos.`);
      toast(`⚠ ${missingCount} bloco(s) de dados SAP não puderam ser lidos. Os dados exibidos podem estar incompletos.`, 'error');
    }
    const records = chunks.filter(Array.isArray).flat();
    console.info(`[Persist] SAP carregado: ${records.length} registros de ${meta.totalChunks} chunk${meta.totalChunks!==1?'s':''}`);
    return records;
  } catch (err) {
    console.warn('[Persist] Erro ao carregar chunks SAP:', err);
    return [];
  }
}

// ── Saídas/Entradas/Lançamentos em blocos por mês (06/12/2026) ──────────
// Gravar 1,5 mi de Saídas num valor só fazia o navegador copiar tudo de uma
// vez: +3 GB por alguns segundos, 6 GB no boot da escala 1. Agora cada mês é
// um valor próprio, com a posição original de cada registro (idx), para a
// leitura remontar o array na mesma ordem. Duas gerações (a/b): os blocos
// novos vão para a geração livre e só o mes_meta gravado no fim aponta para
// ela — interrupção no meio deixa o meta na geração anterior, inteira.
// ponytail: grava TODOS os meses a cada gravação; gravar só o mês alterado é
// a próxima versão (exige marcar o mês sujo em cada escrita).
const MES_MODULOS = { saidas: 'dtEmissao', entradas: 'dtEmissao', lancamentos: 'dtLanc' };
const MES_META_KEY = 'mes_meta'; // { gen, savedAt, modulos: { saidas: { meses, total } } }
const _mesChave = (gen, mod, mes) => `mes_${gen}_${mod}_${mes}`;
function _mesDoRegistro(r, campo) {
  const m = /^\d{2}\/(\d{2})\/(\d{4})$/.exec(r?.[campo] || '');
  return m ? `${m[2]}-${m[1]}` : 'semdata';
}

// Uma aba por vez nos blocos: duas gravando juntas trocam a geração uma da
// outra e a limpeza de uma apaga os blocos que a outra acabou de gravar.
// Sem a API (navegador antigo, testes), segue sem trava, como antes.
function _comTravaBlocos(fn) {
  return (typeof navigator !== 'undefined' && navigator.locks?.request)
    ? navigator.locks.request('blocos-mes', fn)
    : fn();
}
const saveBlocosMes = (db, snapshot) => _comTravaBlocos(() => _saveBlocosMes(db, snapshot));
const loadBlocosMes = (db, pool) => _comTravaBlocos(() => _loadBlocosMes(db, pool));

async function _saveBlocosMes(db, snapshot) {
  const anterior = await idbGet(db, MES_META_KEY).catch(() => null);
  const gen = anterior?.gen === 'a' ? 'b' : 'a';
  // Agrupa tudo de uma vez (síncrono): os awaits abaixo não podem ver o
  // array mudando no meio — o retrato fica consistente.
  const grupos = {};
  for (const mod of Object.keys(MES_MODULOS)) {
    const recs = snapshot[mod] || [], campo = MES_MODULOS[mod], g = new Map();
    for (let i = 0; i < recs.length; i++) {
      const mes = _mesDoRegistro(recs[i], campo);
      let b = g.get(mes);
      if (!b) g.set(mes, b = { idx: [], recs: [] });
      b.idx.push(i); b.recs.push(recs[i]);
    }
    grupos[mod] = { g, total: recs.length };
  }
  const meta = { gen, savedAt: snapshot.savedAt, modulos: {} };
  for (const [mod, { g, total }] of Object.entries(grupos)) {
    for (const [mes, b] of g) {
      await idbPut(db, _mesChave(gen, mod, mes), { idx: Int32Array.from(b.idx), recs: b.recs });
      g.set(mes, null); // libera as referências do bloco já gravado
    }
    meta.modulos[mod] = { meses: [...g.keys()], total };
  }
  await idbPut(db, MES_META_KEY, meta);
  // Limpeza da geração anterior — best-effort, como a dos chunks SAP.
  if (anterior?.modulos) {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      for (const [mod, m] of Object.entries(anterior.modulos)) for (const mes of m.meses) tx.objectStore(IDB_STORE).delete(_mesChave(anterior.gen, mod, mes));
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
    } catch (err) { console.warn('[Persist] Falha ao limpar blocos por mês antigos (não crítico):', err); }
  }
}

// null = este dispositivo nunca gravou por mês (usa o formato antigo).
async function _loadBlocosMes(db, pool) {
  const meta = await idbGet(db, MES_META_KEY).catch(() => null);
  if (!meta?.modulos) return null;
  const mods = {};
  for (const [mod, { meses, total }] of Object.entries(meta.modulos)) {
    const arr = new Array(total);
    let lidos = 0;
    for (const mes of meses) {
      const b = await idbGet(db, _mesChave(meta.gen, mod, mes)).catch(() => null);
      if (!b?.recs) continue;
      if (pool) _compartilhar(b.recs, pool);
      for (let j = 0; j < b.recs.length; j++) arr[b.idx[j]] = b.recs[j];
      lidos += b.recs.length;
    }
    if (lidos !== total) {
      console.warn(`[Persist] ${mod}: ${lidos} de ${total} registros lidos dos blocos por mês.`);
      toast(`⚠ Parte dos dados de ${mod} não pôde ser lida do navegador. Os dados exibidos podem estar incompletos.`, 'error');
    }
    mods[mod] = lidos === total ? arr : arr.filter(Boolean);
  }
  console.info(`[Persist] Por mês: ${Object.entries(mods).map(([m, a]) => `${m} ${a.length}`).join(' · ')}`);
  return { savedAt: meta.savedAt || 0, mods };
}

// Compacta os registros SAP para persistência — mantém apenas os campos
// usados em cálculos e na UI, descartando campos redundantes ou vazios.
// Com 600k+ registros, cada campo extra pode custar 10-30MB de espaço.
const SAP_PERSIST_FIELDS = [
  'id',
  // BUG REAL (achado em 27/07): 'id' não estava nesta lista. Todo registro
  // SAP perdia o id a cada gravação/reload — o backfill de id (persist.js/
  // ui.js) então gerava um id NOVO e aleatório a cada boot, porque nenhum
  // registro chegava com id do disco. Como syncSAPFromSupabase() decide "já
  // sincronizei isso?" comparando pelo id, o id mudando a cada boot fazia
  // registros manuais já sincronizados serem reenviados como "novos" pra
  // nuvem toda vez que a página recarregava — 4 registros reais viraram
  // 295.200 linhas duplicadas na nuvem (e inflaram activity_log junto, via
  // trigger). Limpo em 27/07 (ver "Bugs corrigidos" no resumo do projeto).
  'movimento','peso','material','central','dtLanc','dtDoc','ref',
  'pedido','documento','usuario','deposito','dtReg','valorTotal','custoUnit',
  'categoria','um','importId','fonte',
  // Adicionados: sem esses campos, todo reload perdia materialOriginal/
  // centralOriginal (quebrando lookups de cadastro e reversão) e createdAt/
  // txtMov dos registros SAP persistidos.
  'materialOriginal','centralOriginal','createdAt','txtMov'
];
// Textos repetidos (central, material, datas, movimento…) passam a apontar
// para UMA string compartilhada: −45% de memória nos 4 módulos grandes
// (medido: 647 → 354 bytes por registro SAP). Custa ~0,75 µs por registro,
// Roda conforme os dados chegam — leitura do IDB (loadState), backup
// condensado e base compartilhada, bloco a bloco — para o pico caber na
// memória; e de novo em fatias depois do boot (restoreAndRender) para o que
// veio por outros caminhos. Um pool só (_poolTextos) para tudo.
// ponytail: registros importados depois do boot só são compartilhados no
// próximo F5 — chamar também no fim da importação se a memória apertar.
const _CAMPOS_UNICOS = new Set(['id', 'documento', 'ref', 'pedido', 'os', 'nf', 'chave']);
// ponytail: nunca esvazia — guarda só os textos repetíveis (~2,5 mil na escala 1).
const _poolTextos = new Map();
function _compartilhar(recs, pool = _poolTextos, ini = 0, fim = recs.length) {
  for (let i = ini; i < fim; i++) {
    const r = recs[i];
    for (const k in r) {
      const v = r[k];
      if (typeof v !== 'string' || _CAMPOS_UNICOS.has(k)) continue;
      const p = pool.get(v);
      if (p === undefined) pool.set(v, v);
      else r[k] = p; // sem "p !== v": JS compara texto por valor, nunca trocaria
    }
  }
}
async function compartilharTextos(listas, fatia = 20000) {
  const pool = _poolTextos;
  for (const recs of listas) {
    if (!Array.isArray(recs)) continue;
    for (let i = 0; i < recs.length; i += fatia) {
      _compartilhar(recs, pool, i, Math.min(i + fatia, recs.length));
      await yieldToUI();
    }
  }
  return pool.size;
}

function compactSapRecords(records) {
  if (!Array.isArray(records) || records.length === 0) return records;
  return records.map(r => {
    const out = {};
    for (const f of SAP_PERSIST_FIELDS) {
      // Só inclui o campo se tiver valor (null/undefined/''/0 são omitidos para peso exceto peso)
      const v = r[f];
      if (f === 'peso') { out[f] = v ?? 0; continue; }
      if (v !== undefined && v !== null && v !== '') out[f] = v;
    }
    return out;
  });
}

// ── Anexos de DAI (Documento de Ajuste de Inventário) ─────────────────────
// Cópia local de CONVENIÊNCIA dos arquivos anexados a um DAI (imagens,
// docx, pdf de comprovação) — guardada em chaves separadas do snapshot
// principal (mesmo padrão dos chunks SAP: ver saveSapChunks acima), para
// não pesar toda gravação normal do sistema por causa de anexos binários
// grandes/antigos. A FONTE DA VERDADE é o ZIP baixado no momento da
// geração do documento (ver dai.js) — esta cópia serve só para reabrir/
// reimprimir o DAI depois, sem depender do ZIP ainda estar disponível na
// máquina do analista. idbPut já usa structured clone (não JSON.stringify),
// então aceita Blob/File nativamente, sem precisar converter para base64.
const DAI_ANEXO_KEY_PREFIX = 'dai_anexo_';

function daiAnexoKey(daiId, idx) {
  return `${DAI_ANEXO_KEY_PREFIX}${daiId}_${idx}`;
}

async function idbPutAnexoDai(daiId, idx, blob) {
  try {
    const db = await openDb();
    if (!db) return false;
    await idbPut(db, daiAnexoKey(daiId, idx), blob);
    return true;
  } catch (err) {
    console.warn('[Persist] Falha ao salvar cópia local do anexo DAI (não crítico — o ZIP baixado continua sendo a fonte oficial):', err);
    return false;
  }
}

async function idbGetAnexoDai(daiId, idx) {
  try {
    const db = await openDb();
    if (!db) return null;
    return await idbGet(db, daiAnexoKey(daiId, idx));
  } catch (err) {
    console.warn('[Persist] Falha ao ler cópia local do anexo DAI:', err);
    return null;
  }
}

// Remove todas as cópias locais de anexos de um DAI (chamado quando a
// ocorrência de Ajuste Sistêmico vinculada é excluída pelo analista — ver
// confirmarExcluirAjusteSistemico em ocorrencias.js). Best-effort: se
// falhar, os Blobs órfãos apenas ocupam espaço, sem causar inconsistência.
async function idbDeleteAnexosDai(daiId, count) {
  if (!daiId || !count) return;
  try {
    const db = await openDb();
    if (!db) return;
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    for (let i = 0; i < count; i++) store.delete(daiAnexoKey(daiId, i));
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  } catch (err) {
    console.warn('[Persist] Falha ao remover cópia(s) local(is) de anexo(s) DAI (não crítico):', err);
  }
}

// Limpeza de órfãos: cópias locais de anexos cujo DAI não existe mais em
// state.ajustesSistemicos (excluído por qualquer caminho — o próprio
// analista, outro admin, ou admin_reset_user). `ajustes_sistemicos` já
// sincroniza por completo com o Postgres (não é módulo híbrido), então a
// ausência do id ali já é o sinal de verdade — sem precisar de tombstone
// nenhum aqui, diferente do reset dos módulos híbridos (ver
// checarWipePendente, normalize.js). Chamada depois que
// syncAjustesSistemicosFromSupabase já rodou (boot e
// sincronizarDadosLocaisAgora, dashboard.js).
async function limparAnexosDaiOrfaos() {
  try {
    const db = await openDb();
    if (!db) return;
    const chaves = await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAllKeys();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error);
    });

    const idsVivos = new Set((state.ajustesSistemicos || []).map(d => d.id));
    // Chave: `dai_anexo_<daiId>_<idx>` — daiId pode ter underscore (formato
    // "dai_<timestamp>_<random>"), então o daiId é tudo antes do ÚLTIMO
    // underscore (idx é sempre o segmento final, puramente numérico).
    const orfas = chaves.filter(k => {
      if (typeof k !== 'string' || !k.startsWith(DAI_ANEXO_KEY_PREFIX)) return false;
      const resto = k.slice(DAI_ANEXO_KEY_PREFIX.length);
      const daiId = resto.slice(0, resto.lastIndexOf('_'));
      return daiId && !idsVivos.has(daiId);
    });
    if (!orfas.length) return;

    await new Promise((res, rej) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      orfas.forEach(k => tx.objectStore(IDB_STORE).delete(k));
      tx.oncomplete = res;
      tx.onerror = rej;
    });
    console.info(`[Persist] ${orfas.length} cópia(s) local(is) de anexo(s) DAI órfã(s) removida(s).`);
  } catch (err) {
    console.warn('[Persist] Falha ao limpar anexos DAI órfãos (não crítico):', err);
  }
}

function buildStateSnapshot(semSap = false) {
  return {
    version: STATE_VERSION,
    savedAt: Date.now(),
    configs: state.configs,
    filiais: state.filiais,
    materiais: state.materiais,
    gruposMateriais: state.gruposMateriais || [],
    regionaisCentrais: state.regionaisCentrais || [],
    entradas: state.entradas,
    saidas: state.saidas,
    lancamentos: state.lancamentos,
    sap: semSap ? [] : (state.sap || []).slice(), // compactado bloco a bloco em saveSapChunks
    custosSap: state.custosSap,
    imports: state.imports,
    ocorrencias: state.ocorrencias || [],
    acoesRelatorio: state.acoesRelatorio || [],
    notifications: state.notifications || [],
    invJustificativas: state.invJustificativas || [],
    sapFechamentoOverrides: state.sapFechamentoOverrides || [],
    sapFechInvUnlockOverrides: state.sapFechInvUnlockOverrides || [],
    ajustesSistemicos: state.ajustesSistemicos || [],
    ajustesExcluidos: state.ajustesExcluidos || [],
    notasAjuste: state.notasAjuste || [],
    fatoresConversao: state.fatoresConversao || []
  };
}

function applySavedState(saved) {
  if (!saved || typeof saved !== 'object') return false;

  const incomingConfigs = Array.isArray(saved.configs) ? saved.configs : [];
  state.configs = mergePersistentConfigs(state.configs, incomingConfigs);

  for (const key of saveSnapshotKeys) {
    if (key === 'configs') continue;
    // _skipSap: sinaliza que o SAP já foi carregado via chunks IDB e não deve
    // ser sobrescrito pelo snapshot legado do localStorage (que contém sap:[]).
    if (key === 'sap' && saved._skipSap) continue;
    if (!Array.isArray(saved[key])) continue;
    state[key] = saved[key];
  }

  // ── Migração única: semeia os fatores de conversão legados ──────────────
  // 'fatoresConversao' AUSENTE do snapshot (nem `[]`) só acontece num
  // snapshot salvo ANTES desta funcionalidade existir — é o único sinal
  // confiável de "primeira vez que este dispositivo carrega com o recurso
  // habilitado". Um array VAZIO já presente no snapshot é outra coisa: o
  // analista tinha a tabela e apagou tudo de propósito — reencher sozinho
  // a cada boot desfaria a limpeza dele. Por isso o teste é `in`, não
  // `!length`. Roda uma vez por dispositivo: depois que os fatores legados
  // entram aqui e o snapshot é salvo de novo, a chave passa a existir
  // sempre (mesmo que vazia), e este bloco nunca mais dispara.
  if (!('fatoresConversao' in saved) && typeof _seedFatoresConversaoLegado === 'function') {
    state.fatoresConversao = _seedFatoresConversaoLegado();
  }

  state.materiais = (state.materiais || []).map(item => ({
    id: item?.id || makeMaterialId(),
    ...item
  }));

  // Backfill de id nos 5 módulos grandes (Entradas, Saídas, Lançamentos, SAP,
  // Custos SAP) — historicamente esses registros nunca tiveram id (só
  // fingerprint de deduplicação), o que impede sincronizar com o Supabase
  // (upsert/delete exigem chave primária estável). Roda uma vez por registro:
  // só cria objeto novo quando falta o id, preservando a referência original
  // nos demais casos para não pesar em bases grandes (SAP pode ter 600k+
  // registros) em todo boot.
  ['entradas', 'saidas', 'lancamentos', 'sap', 'custosSap'].forEach(key => {
    if (!Array.isArray(state[key])) return;
    state[key] = state[key].map(item => (item && item.id) ? item : { ...item, id: gerarIdRegistro() });
  });

  // LIMPEZA (27/07): remove localmente os registros SAP de teste que o bug
  // de duplicação por id instável (ver "Bugs corrigidos" no resumo do
  // projeto) já tinha baixado da nuvem pro IndexedDB de qualquer
  // dispositivo que sincronizou antes da correção acima existir. Sem isso,
  // mesmo com o id agora estável, esse volume ainda subiria pra nuvem de
  // novo na próxima sincronização — só que sem crescer mais. Critério
  // idêntico ao já confirmado 100% seguro na limpeza da nuvem em 27/07
  // (usuario='pulzsys', fonte manual, sem importId — nenhum dado real bate
  // com essa combinação). Roda uma vez por dispositivo: depois que os
  // registros somem daqui, o filtro não encontra mais nada nos boots
  // seguintes — inofensivo se este dispositivo nunca teve o problema.
  if (Array.isArray(state.sap) && state.sap.length) {
    const antesLimpeza = state.sap.length;
    state.sap = state.sap.filter(r => !(r.usuario === 'pulzsys' && r.fonte === 'manual' && !r.importId));
    const removidosLimpeza = antesLimpeza - state.sap.length;
    if (removidosLimpeza > 0) {
      console.info(`[Persist] Limpeza SAP: ${removidosLimpeza} registro(s) de teste do bug de duplicação removido(s) localmente.`);
    }
  }

  // CORREÇÃO (28/07) — a migração antiga aqui RENOMEAVA o `id` de
  // ocorrências do formato legado "OC-<timestamp>" pra "OC-N" sequencial,
  // reiniciando o contador em 1 a cada boot sem checar se esse número já
  // estava em uso — por OUTRA CONTA. Como `id` é a chave primária da
  // tabela compartilhada `ocorrencias` (sem escopo por usuário), isso
  // criava colisões novas entre contas a cada boot num dispositivo com
  // ids legados: upload pra nuvem falhando (RLS bloqueia sobrescrever
  // registro de outro dono) e sobrescrita silenciosa em memória no merge
  // por id. Ver "Correção do bug de colisão de ids entre contas" (28/07).
  // Substituído por uma versão que NUNCA toca no `id` real — só preenche
  // o campo `numero` (cosmético). Também tokeniza (ex.: "OC-HUGO-5") pra
  // dar pra distinguir contas diferentes quando o número repete — inclusive
  // retroativamente nos registros que já reaproveitavam o próprio id como
  // "OC-N" puro (sem token), que é exatamente o caso que gerava "N OC-5"
  // indistinguíveis pro ADM. Usa o e-mail de quem está logado pros
  // próprios registros; pra registro de OUTRA conta (só o ADM enxerga
  // isso, já que Ocorrências continua mostrando todo mundo — decisão
  // 28/07), cai num token curto derivado do user_id (sem precisar
  // resolver e-mail de terceiros de forma síncrona no boot).
  if (Array.isArray(state.ocorrencias)) {
    const meuId = window.currentUser?.id;
    const precisaNumero = state.ocorrencias.filter(o => !/^OC-[A-Z0-9]+-\d+$/.test(String(o.numero || '')));
    if (precisaNumero.length && typeof _nextOcId === 'function') {
      const ordenados = [...precisaNumero].sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0));
      ordenados.forEach(o => {
        const ehMinha = !o.userId || o.userId === meuId;
        o.numero = ehMinha
          ? _nextOcId()
          : _nextOcId(typeof _ocTokenFromUserId === 'function' ? _ocTokenFromUserId(o.userId) : undefined);
      });
    }
  }

  invalidateMaterialLookup();
  invalidateFilialLookup();
  // Nota: reaplicarPadronizacaoMateriais é executada no restoreAndRender
  // durante o loading (step 3), com feedback visual ao usuário.

  // Invalida todos os índices — serão reconstruídos no step 4 do loading
  if (typeof invalidateLancIndex === 'function') invalidateLancIndex();
  if (typeof invalidateSapIndex === 'function') invalidateSapIndex();
  if (typeof invalidateSaidasIndex === 'function') invalidateSaidasIndex();
  if (typeof invalidateAllSearchIndexes === 'function') invalidateAllSearchIndexes();

  // Importações gravadas com status 'Processando': corrige para 'Salvo'
  if (Array.isArray(state.imports)) {
    state.imports.forEach(rec => {
      if (rec.status === 'Processando') {
        rec.status    = 'Salvo';
        rec.statusTip = 'Registros salvos com sucesso';
      }
    });
  }

  stateHydrated = true;
  return true;
}

// Cópias avulsas por coleção (chaves 'entradas', 'materiais'...) — até
// 06/10/2026 toda gravação reescrevia cada coleção 2×: no snapshot
// unificado (IDB_STATE_KEY) e de novo numa chave própria. loadState só lê
// essas chaves quando o snapshot unificado NÃO existe (dispositivo que
// nunca gravou nele), então a 2ª cópia dobrava o custo de todo save sem
// ser usada. Agora não são mais gravadas — e são apagadas 1× por sessão,
// depois de um snapshot unificado gravado com sucesso, para não ficarem
// velhas no disco e "ressuscitarem" dado antigo se esse fallback um dia
// rodar. 'sap' fica de fora: é o fallback legado do SAP (ver loadState).
let _copiasAvulsasApagadas = false;
async function _apagarCopiasAvulsas(db) {
  if (_copiasAvulsasApagadas) return;
  _copiasAvulsasApagadas = true;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    saveSnapshotKeys.filter(k => k !== 'sap').forEach(k => store.delete(k));
    await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
  } catch (err) {
    _copiasAvulsasApagadas = false; // tenta de novo na próxima gravação
    console.warn('[Persist] Falha ao apagar cópias avulsas antigas (não crítico):', err);
  }
}

// semSap: pula a regravação dos chunks SAP — o passo mais caro (segundos em
// 500k+ registros). Só para quem sabe que nada do SAP que vai pro disco
// mudou: ver aplicarMudancaCadastro (config.js). O padrão continua sendo
// gravar tudo.
//
// FILA ÚNICA (P3 da auditoria de performance, 01/12/2026). Antes, as
// chamadas diretas daqui (boot, importação, edição de lançamento, cadastros,
// reset remoto, restaurações) corriam em paralelo com a gravação do
// persist() agendado: duas gravações intercaladas deixavam o sap_meta de uma
// com os chunks da outra (o boot seguinte avisava "blocos SAP não puderam
// ser lidos") e dobravam CPU e memória. Agora:
//  • sem gravação em curso, grava na hora;
//  • com gravação em curso, o pedido entra na PRÓXIMA, que só começa — e
//    monta o retrato — quando a atual termina, então inclui a mudança de
//    quem esperou. Vários pedidos no meio da mesma gravação viram uma só
//    (com o SAP, se algum pedir);
//  • cada chamador recebe o resultado da gravação que incluiu a mudança dele;
//  • um persist() ainda no aguardo (debounce) entra nesta gravação: o
//    retrato dela já contém essas mudanças.
// sapDecidido: quem chama já sabe se o SAP mudou (fim do boot, que rastreia
// as fontes de mudança do SAP) — um persist() segurado no meio do boot não
// força a regravação dos chunks. Ver restoreAndRender (dashboard.js).
function persistStateNow({ semSap = false, sapDecidido = false } = {}) {
  if (persistTimer || _agendadaSegurada) {
    clearTimeout(persistTimer);
    persistTimer = null;
    _agendadaSegurada = false;
    if (persistPrecisaSap && (!sapDecidido || persistSapUsuario)) semSap = false;
    persistPrecisaSap = false;
    persistSapUsuario = false;
    persistPrecisaMeses = false;
  }
  return _pedirGravacao(semSap, false);
}

// Boot (restoreAndRender, dashboard.js): o persist() agendado espera o fim
// do boot, porque o passo 8 grava tudo e absorve o que estiver agendado. Sem
// isso o boot fazia duas gravações completas da base (a agendada pelo
// notifSync no passo 5 e a do passo 8) — em paralelo antes da fila única,
// uma atrás da outra depois dela. Gravações diretas nunca são seguradas.
// Soltar grava o que ficou pendente (ex.: boot que falhou antes do passo 8).
function segurarGravacoesAgendadas(segurar) {
  _segurarAgendadas = !!segurar;
  if (!_segurarAgendadas && _agendadaSegurada) {
    _agendadaSegurada = false;
    flushPersistQueue();
  }
}

function _pedirGravacao(semSap, semMeses = false) {
  if (!_gravacaoAtual) return _iniciarGravacao(semSap, semMeses);
  if (!_proximaGravacao) {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    _proximaGravacao = { semSap, semMeses, promise, resolve, reject };
  } else {
    if (!semSap) _proximaGravacao.semSap = false;
    if (!semMeses) _proximaGravacao.semMeses = false;
  }
  return _proximaGravacao.promise;
}

function _iniciarGravacao(semSap, semMeses = false) {
  const gravacao = _gravarEstadoAgora({ semSap, semMeses });
  _gravacaoAtual = gravacao;
  const aoTerminar = () => {
    _gravacaoAtual = null;
    const prox = _proximaGravacao;
    if (!prox) return;
    _proximaGravacao = null;
    _iniciarGravacao(prox.semSap, prox.semMeses).then(prox.resolve, prox.reject);
  };
  gravacao.then(aoTerminar, aoTerminar);
  return gravacao;
}

// semMeses: grava só o snapshot principal (notificações, configs…) e
// mantém os blocos por mês do disco — regravá-los custa ~5 s na escala 1.
// Só vale com semSap, e só se os blocos já existem: no formato antigo o
// snapshot ainda carrega os registros, e gravá-lo vazio os perderia.
async function _gravarEstadoAgora({ semSap = false, semMeses = false } = {}) {
  const hasData = state.entradas.length  || state.saidas.length     ||
                  state.lancamentos.length || state.sap.length       ||
                  state.custosSap.length  || state.imports.length     ||
                  state.configs.length   || state.filiais.length     ||
                  state.materiais.length || (state.ocorrencias || []).length ||
                  (state.invJustificativas || []).length;
  if (!stateHydrated && !hasData) return;

  // Cede ao browser antes de montar o snapshot.
  await new Promise(r => setTimeout(r, 0));
  const snapshot = buildStateSnapshot(semSap);
  await new Promise(r => setTimeout(r, 0));

  try {
    const db = await openDb();
    if (db) {
      await idbPut(db, 'meta', { version: STATE_VERSION, savedAt: snapshot.savedAt, pendingWrite: true }).catch(() => {});

      // Saídas/Entradas/Lançamentos por mês ANTES do snapshot principal, que
      // vai sem eles — o valor antigo só deixa de ter os registros depois
      // que os blocos e o mes_meta estão gravados.
      const pularMeses = semSap && semMeses && !!(await idbGet(db, MES_META_KEY).catch(() => null))?.modulos;
      if (!pularMeses) await saveBlocosMes(db, snapshot);

      // Grava o snapshot principal ANTES dos chunks SAP — garante que
      // IDB_STATE_KEY já contém o estado atual mesmo que o browser feche
      // durante saveSapChunks (que pode ser lento com 600k+ registros).
      const snapshotSemSap = { ...snapshot, sap: [] };
      await idbPut(db, IDB_STATE_KEY, { ...snapshotSemSap, ...Object.fromEntries(Object.keys(MES_MODULOS).map(k => [k, []])) });
      await new Promise(r => setTimeout(r, 0));

      // SAP em chunks — mais lento, mas snapshot principal já está seguro
      if (!semSap) {
        await saveSapChunks(db, snapshot.sap || []);
        await new Promise(r => setTimeout(r, 0));
      }

      await idbPut(db, 'meta', { version: STATE_VERSION, savedAt: snapshot.savedAt, pendingWrite: false });
      await _apagarCopiasAvulsas(db);

      console.info(semSap
        ? `[Persist] ✓ Salvo no IndexedDB | SAP inalterado (chunks mantidos)${pularMeses ? ' · blocos por mês mantidos' : ''}.`
        : `[Persist] ✓ Salvo no IndexedDB | SAP: ${(snapshot.sap || []).length.toLocaleString('pt-BR')} reg.`);
      return true;
    }
  } catch (err) {
    console.warn('[Persist] Falha ao salvar no IndexedDB:', err);
  }

  // Fallback localStorage — sem SAP (muito grande)
  try {
    const snapshotSemSap = { ...snapshot, sap: [] };
    localStorage.setItem(legacyStateKey, JSON.stringify(snapshotSemSap));
    console.warn('[Persist] Salvo no localStorage SEM dados SAP (IndexedDB indisponível).');
    if ((snapshot.sap || []).length > 0) {
      toast('⚠ Dados SAP não puderam ser salvos permanentemente. Use um navegador que suporte IndexedDB.', 'error');
    }
    return true;
  } catch (err) {
    console.error('[Persist] ✗ FALHA TOTAL:', err);
    toast('⚠ Não foi possível salvar os dados.', 'error');
    return false;
  }
}

// Fim do debounce do persist(): pede a gravação pela mesma fila das chamadas
// diretas (ver persistStateNow) — nunca em paralelo com outra.
function flushPersistQueue() {
  persistTimer = null;
  if (_segurarAgendadas) { _agendadaSegurada = true; return; } // boot em curso
  const semSap = !persistPrecisaSap;
  const semMeses = !persistPrecisaMeses;
  persistPrecisaSap = false;
  persistSapUsuario = false;
  persistPrecisaMeses = false;
  const falhou = () => { if (!semSap) persistPrecisaSap = true; if (!semMeses) persistPrecisaMeses = true; };
  _pedirGravacao(semSap, semMeses)
    // Falhou uma gravação completa: a próxima (mesmo que leve) volta a
    // incluir o SAP e os meses, como era antes de existir a gravação leve.
    .then(ok => { if (ok !== true) falhou(); })
    .catch(err => { falhou(); console.warn('Falha na persistência assíncrona.', err); });
}

// semSap: true só para quem sabe que nada do SAP que vai pro disco mudou
// (ex.: Considerar/Desconsiderar e Desbloquear/Bloquear do Fechamento) —
// pula a regravação da base SAP inteira, que custa segundos.
// semMeses: true só para quem não mexeu em Saídas/Entradas/Lançamentos
// (ex.: notificações) — pula a regravação dos blocos por mês.
function persist({ semSap = false, semMeses = false } = {}) {
  if (!semMeses) persistPrecisaMeses = true;
  // Toda edição passa por aqui — sinaliza aos caches de resultado
  // (ordenação, resumo SAP) que os dados mudaram. Ver lookup.js.
  if (typeof marcarDadosAlterados === 'function') marcarDadosAlterados();
  if (!semSap) {
    // Diagnóstico: pedido de SAP no meio do boot — quem chama talvez devesse usar semSap.
    if (_segurarAgendadas) console.info('[Persist] persist() com SAP durante o boot, chamado por:', (new Error().stack || '').split(String.fromCharCode(10))[2]?.trim());
    persistPrecisaSap = true;
    // Sem a API (navegador antigo), trata como edição do usuário: grava tudo.
    const ua = typeof navigator !== 'undefined' ? navigator.userActivation : null;
    if (!ua || ua.hasBeenActive) persistSapUsuario = true;
  }
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    flushPersistQueue();
  }, 1500); // aumentado de 500ms para 1500ms para dar mais espaço à UI
}

async function loadState() {
  let loaded = false;

  if (isLoadingOverlayVisible()) updateLoadingOverlay('Buscando os dados salvos...', 'Carregando informações');

  try {
    const db = await openDb();
    if (db) {
      if (isLoadingOverlayVisible()) updateLoadingOverlay('Lendo o banco local do navegador...', 'Carregando informações');

      // Verifica se a última gravação foi interrompida antes de concluir
      const meta = await idbGet(db, 'meta').catch(() => null);
      if (meta?.pendingWrite === true) {
        console.warn('[Persist] Detectada gravação incompleta na sessão anterior. Os dados podem estar parcialmente desatualizados.');
        // Avisa o usuário de forma não-bloqueante (toast aparece após a UI estar pronta)
        setTimeout(() => toast('⚠ A sessão anterior foi encerrada durante uma gravação. Verifique se os dados estão completos.', 'error'), 3000);
      }

      let saved = await idbGet(db, IDB_STATE_KEY);
      // Rastreia se o snapshot unificado existe — necessário para a comparação
      // com o emergency save (só é significativa quando temos um savedAt confiável).
      const idbSnapshotFound = saved !== null && typeof saved === 'object';
      // Compartilha os textos já na leitura, antes de ler o SAP, para o pico
      // de memória não somar as duas bases cheias de cópias repetidas.
      // Formato antigo (Saídas/Entradas/Lançamentos dentro do snapshot) só
      // até a 1ª gravação desta versão.
      const pool = _poolTextos;
      if (idbSnapshotFound) for (const k of Object.keys(MES_MODULOS)) if (Array.isArray(saved[k])) _compartilhar(saved[k], pool);

      if (!idbSnapshotFound) {
        saved = {};
        for (const key of saveSnapshotKeys) {
          const value = await idbGet(db, key);
          if (Array.isArray(value)) saved[key] = value;
        }
      }

      // Blocos por mês valem quando gravados junto ou depois do snapshot
      // (mesma gravação = mesmo savedAt). Snapshot mais novo com registros
      // dentro = gravado por uma versão anterior do código: fica o snapshot.
      const blocos = await loadBlocosMes(db, pool);
      if (blocos) for (const k of Object.keys(MES_MODULOS)) {
        if (blocos.savedAt >= (saved.savedAt || 0) || !saved[k]?.length) saved[k] = blocos.mods[k];
      }

      // Carrega chunks SAP separadamente e injeta no saved antes de aplicar.
      // BUG REAL (04/08): este dispositivo já tinha migrado pro esquema de
      // chunks (SAP_META_KEY existe), mas um wipe do ADM zerando o SAP
      // (checarWipePendente, normalize.js) sempre resulta em
      // sapFromChunks.length === 0 — e a condição antiga não distinguia
      // "zero de propósito" de "nunca migrou pra chunks", caindo sempre no
      // fallback da chave individual legada 'sap', que o wipe nunca chega a
      // tocar (persistStateNow exclui 'sap' das chaves individuais de
      // propósito — ver keysParaSalvar). Resultado: o SAP "ressuscitava"
      // sozinho a cada reload. Agora loadSapChunks() devolve null só quando
      // não existe meta nenhuma (nunca migrou) — só nesse caso o fallback
      // legado é usado.
      const sapFromChunks = await loadSapChunks(db, pool);
      if (sapFromChunks !== null) {
        saved.sap = sapFromChunks;
      } else if (!Array.isArray(saved.sap) || saved.sap.length === 0) {
        // Fallback: tenta a chave legada 'sap' individual
        const sapLegacy = await idbGet(db, 'sap').catch(() => null);
        if (Array.isArray(sapLegacy) && sapLegacy.length > 0) saved.sap = sapLegacy;
      }

      // ── Verifica emergency save no localStorage ────────────────────────
      // O pagehide/beforeunload grava um snapshot síncrono (sem SAP) que pode
      // ser mais recente que o último persist assíncrono completo no IDB —
      // ex: mudanças feitas durante o debounce de 1500ms ou enquanto os chunks
      // SAP ainda estavam sendo gravados.
      // Só compara quando IDB_STATE_KEY existe: garante que saved.savedAt é
      // o timestamp confiável do último persist completo.
      if (idbSnapshotFound) {
        try {
          const lsRaw = localStorage.getItem(legacyStateKey);
          if (lsRaw) {
            const lsParsed = safeJSONParse(lsRaw, null);
            if (lsParsed && typeof lsParsed === 'object' &&
                (lsParsed.savedAt || 0) > (saved.savedAt || 0)) {
              console.info('[Persist] Emergency save mais recente que IDB — aplicando campos não-SAP do localStorage.');
              // SAP permanece dos chunks IDB — fonte mais completa
              // (emergency save sempre tem sap: []).
              // IMPORTANTE: mescla sobre 'saved' em vez de substituí-lo — o
              // snapshot de emergência não contém TODAS as chaves de
              // saveSnapshotKeys (ex.: notifications, invJustificativas), e
              // um `saved = { ...lsParsed, sap: saved.sap }` descartaria essas
              // chaves do IDB mesmo quando elas não mudaram desde o último save.
              saved = { ...saved, ...lsParsed, sap: saved.sap };
            }
          }
        } catch (_) {}
      }

      if (isLoadingOverlayVisible()) updateLoadingOverlay('Aplicando o estado salvo na interface...', 'Carregando informações');
      console.info(`[Memória] Textos compartilhados na leitura (${pool.size.toLocaleString('pt-BR')} valores distintos).`);
      loaded = applySavedState(saved);
    }
  } catch (err) {
    console.warn('Não foi possível restaurar o estado do IndexedDB.', err);
  }

  if (!loaded) {
    try {
      if (isLoadingOverlayVisible()) updateLoadingOverlay('Restaurando o armazenamento antigo...', 'Carregando informações');
      const raw = localStorage.getItem(legacyStateKey);
      if (raw) {
        const parsed = safeJSONParse(raw, {});
        // Se o SAP já foi carregado via chunks IDB, não deixa o snapshot legado
        // (que tem sap:[]) sobrescrever os dados corretos já em memória.
        // Marca o campo para que applySavedState o ignore na iteração de keys.
        if (Array.isArray(state.sap) && state.sap.length > 0) {
          parsed._skipSap = true;
        }
        loaded = applySavedState(parsed);
      }
    } catch (err) {
      console.warn('Não foi possível restaurar o estado local.', err);
    }
  }

  if (loaded) {
    // Persistência pós-boot é feita pelo restoreAndRender (step 7 do loading).
    // Não agendar nada aqui para evitar travamentos pós-loading.
    stateHydrated = true;
  } else {
    stateHydrated = true;
  }

  // Reconcilia exclusões que ficaram pendentes de um fechamento/crash anterior
  // (ver comentário em reconcilePendingDeletes). Roda sempre, mesmo sem estado
  // carregado, para limpar uma tombstone órfã se for o caso.
  await reconcilePendingDeletes();
}

// ── Emergency save (pagehide / beforeunload) ──────────────────────────────
// Captura mudanças que ainda estão no debounce (1500ms) no momento em que o
// usuário recarrega ou fecha a aba. Usa localStorage síncrono — única opção
// disponível nesses eventos. SAP excluído: os chunks IDB são a fonte
// autoritativa e não cabem no localStorage.
// No próximo boot, loadState() compara o savedAt deste snapshot com o do
// IDB_STATE_KEY e usa o mais recente para os campos não-SAP.
// BUG REAL (08/10/2026): com Saídas/Entradas/Lançamentos grandes, o
// JSON.stringify daqui (1 mi+ de registros, a cada F5 ou fechamento) estourava
// a memória da aba — "Aw, Snap" ao recarregar (3 de 3 crashes "javascript
// OOM" medidos) — e, mesmo quando não estourava, passava dos ~5 MB do
// localStorage: a cópia de emergência nunca chegava a ser gravada. Agora os
// módulos de volume só entram quando cabem (base pequena, comportamento de
// antes). Se não couberem, saem junto `imports` (senão o log listaria uma
// importação sem os registros dela) e `custosSap` (volta do Supabase no
// boot). O loadState mescla por chave: o que não está aqui fica do IndexedDB.
const EMERGENCIA_MODULOS_VOLUME = ['entradas', 'saidas', 'lancamentos', 'custosSap', 'imports'];
const EMERGENCIA_LIMITE_REGISTROS = 5000; // ponytail: limite fixo por módulo; o certo é medir o JSON, mas medir já exige montá-lo
function _emergencySave() {
  clearTimeout(persistTimer); // cancela debounce pendente
  if (!stateHydrated) return;
  try {
    const volumeCabe = ['entradas', 'saidas', 'lancamentos']
      .every(k => (state[k] || []).length <= EMERGENCIA_LIMITE_REGISTROS);
    // Derivado de saveSnapshotKeys (fonte única) em vez de listado à mão —
    // esta lista já esqueceu campos novos duas vezes no passado
    // (notifications/invJustificativas, depois ajustesSistemicos/
    // ajustesExcluidos/notasAjuste), cada esquecimento causando perda de
    // dado com validade fiscal/auditoria num fechamento abrupto da aba.
    const snapshot = { version: STATE_VERSION, savedAt: Date.now() };
    for (const key of saveSnapshotKeys) {
      if (!volumeCabe && EMERGENCIA_MODULOS_VOLUME.includes(key)) continue;
      // SAP excluído — chunks IDB são a fonte autoritativa e não cabem no localStorage.
      snapshot[key] = key === 'sap' ? [] : (state[key] || []);
    }
    localStorage.setItem(legacyStateKey, JSON.stringify(snapshot));
    console.info('[Persist] Emergency save executado.');
  } catch (e) {
    console.warn('[Persist] Emergency save falhou:', e);
  }
}
window.addEventListener('pagehide',     _emergencySave);
window.addEventListener('beforeunload', _emergencySave);
