// Saídas/Entradas/Lançamentos gravados em blocos por mês no IndexedDB
// (persist.js: saveBlocosMes/loadBlocosMes). Usa _gravarEstadoAgora e
// loadState REAIS sobre um IndexedDB falso que copia os valores (como o
// navegador) e pode falhar no meio de uma gravação. Rode com:
//
//     node tests/blocos-mes.test.mjs
//
// Por que existe: o erro aqui é silencioso — registro sem mês sumindo,
// ordem trocada, ou uma gravação interrompida deixando o navegador com
// metade dos dados.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fontePersist = readFileSync(join(raiz, 'js', 'persist.js'), 'utf8');

function fakeIndexedDB() {
  const stores = new Map();
  // atraso (ms): resposta assíncrona de verdade, para duas "abas" se cruzarem.
  const ctl = { falharApos: Infinity, puts: 0, atraso: null };
  const depois = fn => ctl.atraso == null ? queueMicrotask(fn) : setTimeout(fn, ctl.atraso);
  const db = {
    objectStoreNames: { contains: n => stores.has(n) },
    createObjectStore(n) { stores.set(n, new Map()); },
    transaction(n) {
      const map = stores.get(n), tx = {};
      let falhou = false;
      tx.objectStore = () => ({
        get(key) { const req = {}; depois(() => { req.result = structuredClone(map.get(key)); req.onsuccess?.(); }); return req; },
        put(v) {
          if (++ctl.puts > ctl.falharApos) { falhou = true; return {}; }
          map.set(v.key, structuredClone(v)); return {};
        },
        delete(key) { map.delete(key); return {}; },
        getAllKeys() { const req = {}; queueMicrotask(() => { req.result = [...map.keys()]; req.onsuccess?.(); }); return req; },
      });
      depois(() => { if (falhou) { tx.error = new Error('disco cheio'); tx.onerror?.(); } else tx.oncomplete?.(); });
      return tx;
    },
  };
  return {
    ctl, chaves: () => [...(stores.get('kv') || new Map()).keys()], map: () => stores.get('kv'),
    open() { const req = {}; queueMicrotask(() => { req.result = db; if (!stores.size) req.onupgradeneeded?.(); req.onsuccess?.(); }); return req; },
  };
}

function montar(idb = fakeIndexedDB(), navigator) {
  const toasts = [];
  const state = { configs: [], filiais: [], materiais: [], entradas: [], saidas: [], lancamentos: [], sap: [], custosSap: [], imports: [], ocorrencias: [], invJustificativas: [] };
  const ctx = {
    console: { info() {}, warn() {}, error() {}, log() {} },
    STORAGE_KEY: 'teste', state, toast: m => toasts.push(m), setTimeout, clearTimeout, Promise, structuredClone,
    Int32Array, indexedDB: idb, navigator,
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    isLoadingOverlayVisible: () => false, updateLoadingOverlay() {},
    mergePersistentConfigs: (_a, b) => b, makeMaterialId: () => 'm', gerarIdRegistro: () => 'g',
    safeJSONParse: (s, d) => { try { return JSON.parse(s); } catch { return d; } },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  vm.runInContext(fontePersist, ctx);
  ctx.reconcilePendingDeletes = async () => {};
  return { ctx, idb, toasts };
}

const saida = (id, dt) => ({ id, dtEmissao: dt, material: 'BRITA 0', central: 'CENTRAL NITEROI' });
const lanc = (id, dt) => ({ id, dtLanc: dt, material: 'AREIA' });
// Ordem misturada de propósito, com datas ruins: o array precisa voltar igual.
const SAIDAS = [saida('s1', '05/02/2026'), saida('s2', '10/01/2026'), saida('s3', ''), saida('s4', '2026-01-03'),
  saida('s5', '28/02/2026'), { id: 's6' }, saida('s7', '01/01/2026')];
const LANCS = [lanc('l1', '20/01/2026'), lanc('l2', null), lanc('l3', '15/03/2026')];
const ids = a => Array.from(a, r => r.id);

const casos = [];
const teste = (nome, fn) => casos.push({ nome, fn });

teste('grava por mês e lê de volta na mesma ordem, inclusive sem data', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS; ctx.state.lancamentos = LANCS; ctx.state.entradas = [];
  assert.equal(await ctx._gravarEstadoAgora({ semSap: true }), true);
  assert.ok(idb.chaves().includes('mes_a_saidas_2026-02'));
  assert.ok(idb.chaves().includes('mes_a_saidas_semdata'));
  assert.equal(idb.map().get('appState').value.saidas.length, 0, 'snapshot principal vai sem as Saídas');

  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ids(SAIDAS));
  assert.deepEqual(ids(c2.state.lancamentos), ids(LANCS));
  assert.equal(c2.state.entradas.length, 0);
});

teste('migra o formato antigo (Saídas dentro do snapshot) sem perder nada', async () => {
  const idb = fakeIndexedDB();
  const { ctx } = montar(idb);
  const db = await ctx.openDb();
  await ctx.idbPut(db, 'appState', { savedAt: 1000, saidas: SAIDAS, entradas: [], lancamentos: LANCS, imports: [{ id: 'i1' }] });
  await ctx.loadState();
  assert.deepEqual(ids(ctx.state.saidas), ids(SAIDAS), 'lê o formato antigo');
  await ctx._gravarEstadoAgora({ semSap: true });
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ids(SAIDAS));
  assert.deepEqual(ids(c2.state.lancamentos), ids(LANCS));
  assert.equal(c2.state.imports.length, 1);
});

teste('gravação interrompida no meio dos blocos mantém a geração anterior inteira', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS; ctx.state.lancamentos = LANCS;
  await ctx._gravarEstadoAgora({ semSap: true });
  ctx.state.saidas = [saida('n1', '01/04/2026'), saida('n2', '02/05/2026'), saida('n3', '03/06/2026')];
  idb.ctl.puts = 0; idb.ctl.falharApos = 2; // meta + 1º bloco gravam; o 2º falha
  await ctx._gravarEstadoAgora({ semSap: true });
  idb.ctl.falharApos = Infinity;
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ids(SAIDAS), 'nada da gravação pela metade');
});

teste('segunda gravação troca de geração e apaga os blocos da anterior', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS;
  await ctx._gravarEstadoAgora({ semSap: true });
  ctx.state.saidas = SAIDAS.slice(0, 2);
  await ctx._gravarEstadoAgora({ semSap: true });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(idb.chaves().filter(k => k.startsWith('mes_a_')).length, 0);
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ['s1', 's2']);
});

teste('módulo esvaziado (wipe) continua vazio depois do F5', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS;
  await ctx._gravarEstadoAgora({ semSap: true });
  ctx.state.saidas = [];
  vm.runInContext('stateHydrated = true', ctx); // no app, loadState já rodou
  await ctx._gravarEstadoAgora({ semSap: true });
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.equal(c2.state.saidas.length, 0);
});

teste('bloco ausente: avisa e devolve o que conseguiu ler', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS;
  await ctx._gravarEstadoAgora({ semSap: true });
  idb.map().delete('mes_a_saidas_2026-02');
  const { ctx: c2, toasts } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ['s2', 's3', 's4', 's6', 's7']);
  assert.ok(toasts.some(t => /saidas/.test(t)));
});

teste('snapshot mais novo gravado por versão anterior do código vence os blocos', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS;
  await ctx._gravarEstadoAgora({ semSap: true });
  const db = await ctx.openDb();
  const velho = idb.map().get('appState').value;
  await ctx.idbPut(db, 'appState', { ...velho, savedAt: velho.savedAt + 1, saidas: [saida('v1', '01/01/2026')] });
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ['v1']);
});

// semMeses (notificações): grava só o snapshot principal. Os blocos por mês
// não podem ser regravados (custo) nem perdidos.
teste('semMeses mantém os blocos por mês e grava o resto', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS; ctx.state.lancamentos = LANCS;
  await ctx._gravarEstadoAgora({ semSap: true });
  const metaAntes = idb.map().get('mes_meta').value;
  ctx.state.notifications = [{ id: 'n1' }];
  await ctx._gravarEstadoAgora({ semSap: true, semMeses: true });
  assert.deepEqual(idb.map().get('mes_meta').value, metaAntes, 'blocos não regravados');
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ids(SAIDAS));
  assert.deepEqual(ids(c2.state.lancamentos), ids(LANCS));
  assert.deepEqual(ids(idb.map().get('appState').value.notifications), ['n1']);
});

teste('semMeses sem blocos gravados (formato antigo) grava completo', async () => {
  const idb = fakeIndexedDB();
  const { ctx } = montar(idb);
  const db = await ctx.openDb();
  await ctx.idbPut(db, 'appState', { savedAt: 1000, saidas: SAIDAS, entradas: [], lancamentos: LANCS });
  await ctx.loadState();
  await ctx._gravarEstadoAgora({ semSap: true, semMeses: true });
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ids(SAIDAS), 'Saídas não podem sumir');
});

teste('persist() pendente não é rebaixado por um persist semMeses', async () => {
  const { ctx, idb } = montar();
  ctx.state.saidas = SAIDAS;
  await ctx._gravarEstadoAgora({ semSap: true });
  ctx.state.saidas = SAIDAS.slice(0, 3);
  ctx.persist({ semSap: true });                 // edição de Saídas
  ctx.persist({ semSap: true, semMeses: true }); // notificação logo depois
  await new Promise(r => setTimeout(r, 1700));   // debounce de 1,5 s
  while (vm.runInContext('_gravacaoAtual', ctx)) await vm.runInContext('_gravacaoAtual', ctx);
  const { ctx: c2 } = montar(idb);
  await c2.loadState();
  assert.deepEqual(ids(c2.state.saidas), ['s1', 's2', 's3']);
});

// Trava entre abas falsa (como navigator.locks): um por vez, em fila.
function fakeLocks() {
  const filas = new Map();
  return { request(nome, fn) {
    const r = (filas.get(nome) || Promise.resolve()).then(() => fn());
    filas.set(nome, r.catch(() => {}));
    return r;
  } };
}

// Duas abas gravando ao mesmo tempo: sem trava, a limpeza de uma apagava os
// blocos que a outra tinha acabado de gravar.
async function duasAbas(navigator, espera) {
  const idb = fakeIndexedDB();
  idb.ctl.atraso = 1;
  const { ctx: a } = montar(idb, navigator);
  a.state.saidas = SAIDAS;
  await a._gravarEstadoAgora({ semSap: true });
  const { ctx: b } = montar(idb, navigator);
  b.state.saidas = SAIDAS.map(r => ({ ...r, id: 'b' + r.id }));
  a.state.saidas = [saida('a0', '01/03/2026'), saida('a9', '01/04/2026'), ...SAIDAS.slice(0, 4)];
  const pa = a._gravarEstadoAgora({ semSap: true });
  await new Promise(r => setTimeout(r, espera));
  const pb = b._gravarEstadoAgora({ semSap: true });
  await Promise.all([pa, pb]);
  await new Promise(r => setTimeout(r, 20));
  const { ctx: c, toasts } = montar(idb, navigator);
  await c.loadState();
  return { lidos: ids(c.state.saidas), toasts };
}

teste('duas abas gravando juntas: o F5 lê inteira a gravação de uma delas', async () => {
  // B começa em momentos diferentes da gravação de A (0–60 ms).
  const opcoes = [JSON.stringify(['a0', 'a9', ...ids(SAIDAS.slice(0, 4))]), JSON.stringify(SAIDAS.map(r => 'b' + r.id))];
  for (let espera = 0; espera <= 60; espera += 2) {
    const { lidos, toasts } = await duasAbas({ locks: fakeLocks() }, espera);
    assert.ok(opcoes.includes(JSON.stringify(lidos)), `B após ${espera} ms, lido: ${JSON.stringify(lidos)}`);
    assert.equal(toasts.length, 0, `B após ${espera} ms: aviso de bloco ausente`);
  }
});

let falhas = 0;
for (const { nome, fn } of casos) {
  try { await fn(); console.log('ok  ', nome); }
  catch (e) { falhas++; console.log('FALHOU', nome, '\n   ', e.stack.split('\n').slice(0, 3).join('\n    ')); }
}
console.log(`\n${casos.length - falhas}/${casos.length} passaram`);
if (falhas) process.exit(1);
