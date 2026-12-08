// Teste da Base de Teste Local (dev/). Sem framework — rode com:
//
//     node tests/base-teste.test.mjs
//
// Sobe o dev/servidor.mjs REAL numa escala pequena (nuvem numa pasta
// temporária) e carrega o dev/fake-supabase.js e os js/ do app REAIS num
// contexto vm. Confere: login automático, paginação do boot, upsert, isolamento
// por perfil, rpc encadeável e — o mais importante — que o app restaura o
// backup condensado (SAP/Lançamentos) e baixa os pacotes da base compartilhada
// (Entradas/Saídas) gerados pela base, com hash conferido.

import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { iniciar } from '../dev/servidor.mjs';
import { USUARIOS } from '../dev/gerar-seed.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ler = f => readFileSync(join(raiz, f), 'utf8');
const dirNuvem = mkdtempSync(join(tmpdir(), 'base-teste-'));
const log = console.log;
console.log = () => {};
const servidor = await iniciar({ escala: 0.01, porta: 0, dirNuvem });
console.log = log;
const origem = `http://localhost:${servidor.address().port}`;
const resumo = JSON.parse(readFileSync(join(dirNuvem, 'e0.01-20261204-v2', 'pronto.json'), 'utf8'));
const tabelas = JSON.parse(readFileSync(join(dirNuvem, 'e0.01-20261204-v2', 'tabelas.json'), 'utf8'));
const [ADM, BRUNO] = USUARIOS;

// Navegador mínimo: o suficiente pro fake e pros módulos de nuvem do app.
function montar(perfil = 'admin') {
  const ls = new Map([['baseteste_perfil', perfil]]);
  const ctx = {
    console: { info() {}, warn() {}, error() {}, log() {} },
    location: { search: '', pathname: '/', origin: origem },
    history: { replaceState() {} },
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k), clear: () => ls.clear() },
    indexedDB: { deleteDatabase: () => { const r = {}; setTimeout(() => r.onsuccess?.(), 0); return r; } },
    navigator: {},
    fetch, crypto: globalThis.crypto, URLSearchParams, Proxy, Blob, Response, Promise, setTimeout, clearTimeout,
    TextEncoder, TextDecoder, CompressionStream, DecompressionStream,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('dev/fake-supabase.js'), ctx);
  vm.runInContext(ler('js/normalize.js'), ctx);
  return { ctx, sb: ctx.supabaseClient };
}

try {
  // 1. Sem login: a sessão sai pronta, com e-mail confirmado (auth.js exige).
  {
    const { sb } = montar();
    const { data: { session } } = await sb.auth.getSession();
    assert.equal(session.user.id, ADM.id);
    assert.ok(session.user.email_confirmed_at);
    const { data: perfil } = await sb.from('profiles').select('*').eq('id', ADM.id).single();
    assert.equal(perfil.role, 'admin');
    const { error } = await sb.from('profiles').select('*').eq('id', 'nao-existe').single();
    assert.equal(error.code, 'PGRST116');
  }

  // 2. Paginação do boot (fetchAllRows, cursor em id) traz tudo, sem repetir.
  {
    const { ctx } = montar();
    ctx.currentUser = { id: ADM.id, role: 'admin' };
    const custos = await vm.runInContext("fetchAllRows('custos_sap')", ctx);
    assert.equal(new Set(custos.map(r => r.id)).size, tabelas.custos_sap.length);
    assert.ok(tabelas.custos_sap.length > 5000, 'precisa de mais de uma página');
  }

  // 3. Upsert por chave natural atualiza em vez de duplicar; insert preenche id/dono.
  {
    const { sb } = montar();
    const f = tabelas.filiais.find(r => r.user_id === ADM.id);
    await sb.from('filiais').upsert({ origem: f.origem, alias: f.alias, regional: 'NOVA' }, { onConflict: 'user_id,origem,alias' });
    const { data } = await sb.from('filiais').select('*').eq('user_id', ADM.id).eq('origem', f.origem);
    assert.equal(data.length, 1);
    assert.equal(data[0].regional, 'NOVA');
    const { data: ins } = await sb.from('mensagens').insert({ texto: 'oi' }).select();
    assert.equal(ins[0].user_id, ADM.id);
    assert.ok(ins[0].id);
  }

  // 4. Perfil Usuário não enxerga linha de outro dono; ADM enxerga tudo.
  {
    const { data } = await montar('user').sb.from('filiais').select('*');
    assert.ok(data.length > 0 && data.every(r => r.user_id === BRUNO.id));
    const { data: adm } = await montar('admin').sb.from('filiais').select('*');
    assert.equal(adm.length, tabelas.filiais.length);
  }

  // 5. rpc encadeável (rpc().range()) e .or() com grupos and(...).
  {
    const { sb } = montar();
    const { data } = await sb.rpc('usuarios_presenca').range(0, 0);
    assert.equal(data.length, 1);
    const { data: vazio } = await sb.rpc('nao_existe').select('*');
    assert.equal(vazio.length, 0);
    const { data: or } = await sb.from('profiles').select('*').or(`and(id.eq.${ADM.id},role.eq.admin),and(id.eq.${BRUNO.id},role.eq.admin)`);
    assert.equal(or.map(r => r.id).join(), ADM.id);
  }

  // 6. Dispositivo novo: o código REAL do app restaura SAP/Lançamentos do
  //    backup condensado e baixa Entradas/Saídas dos pacotes, conferindo hash.
  {
    const { ctx } = montar();
    Object.assign(ctx, {
      state: { sap: [], lancamentos: [], entradas: [], saidas: [], imports: [] },
      currentUser: { id: ADM.id, role: 'admin' },
      yieldToUI: async () => {}, toast() {}, persist() {}, periodoPreservarFechados: (_m, _a, novos) => novos,
      _compartilhar() {}, // persist.js (só economiza memória; testado em compartilhar-textos)
    });
    vm.runInContext(ler('js/cloud-backup.js'), ctx);
    vm.runInContext(ler('js/base-compartilhada.js'), ctx);
    // Padronização de centrais depende do cadastro carregado — fora do escopo aqui.
    Object.assign(ctx, { invalidateFilialLookup() {}, reaplicarPadronizacaoCentrais() {} });
    await vm.runInContext('restaurarBackupCondensadoSeNecessario()', ctx);
    await vm.runInContext('_baseSyncAgora({ boot: true })', ctx);
    const st = ctx.state;
    assert.equal(st.sap.length, resumo.totais.sap, 'SAP restaurado do backup');
    assert.equal(st.lancamentos.length, resumo.totais.lancamentos, 'Lançamentos restaurados do backup');
    assert.equal(st.saidas.length, resumo.totais.saidas, 'Saídas baixadas dos pacotes');
    assert.equal(st.entradas.length, resumo.totais.entradas, 'Entradas baixadas dos pacotes');
    // Todo registro aponta pra uma importação da nuvem (o merge do boot exige).
    const importIds = new Set(tabelas.imports.map(i => i.id));
    for (const mod of ['sap', 'lancamentos', 'entradas', 'saidas']) {
      assert.ok(st[mod].every(r => r.id && importIds.has(r.importId)), `${mod}: importId`);
    }
    // Y11/Y12 no padrão de ajuste de fechamento: doc = lanç, registro no mês seguinte.
    const mesIdx = s => { const [, m, a] = s.split('/').map(Number); return a * 12 + m; };
    const fech = st.sap.filter(r => r.movimento === 'Y11' || r.movimento === 'Y12');
    assert.ok(fech.length > 0 && fech.every(r => r.dtDoc === r.dtLanc && mesIdx(r.dtReg) === mesIdx(r.dtLanc) + 1));
  }

  console.log('base-teste: ok');
} finally {
  servidor.close();
  rmSync(dirNuvem, { recursive: true, force: true });
}
