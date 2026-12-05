// Teste da Base de Teste Local (dev/). Sem framework — rode com:
//
//     node tests/base-teste.test.mjs
//
// Carrega o dev/fake-supabase.js e o js/normalize.js REAIS num contexto vm e
// confere: login automático, paginação por cursor do boot (fetchAllRows),
// upsert por chave natural, isolamento por perfil e coerência da base mock.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { gerarSeed, USUARIOS } from '../dev/gerar-seed.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ler = f => readFileSync(join(raiz, f), 'utf8');
const seed = gerarSeed();

// Monta o navegador mínimo com a base já carregada (caminho sem reseed, que
// é o único que não precisa de IndexedDB).
function montar(perfil = 'admin') {
  const ls = new Map([
    ['baseteste_seed_versao', seed.versao],
    ['baseteste_tabelas_v1', JSON.stringify(seed.tabelas)],
    ['baseteste_perfil', perfil],
  ]);
  const ctx = {
    console: { info() {}, warn() {}, error() {}, log() {} },
    location: { search: '', pathname: '/', origin: 'http://localhost:5050' },
    history: { replaceState() {} },
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), clear: () => ls.clear() },
    fetch: async () => ({ text: async () => seed.versao }),
    crypto: globalThis.crypto, URLSearchParams, Proxy, Blob, Promise, setTimeout,
    TextEncoder, TextDecoder,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ler('dev/fake-supabase.js'), ctx);
  vm.runInContext(ler('js/normalize.js'), ctx);
  return { ctx, sb: ctx.supabaseClient, ls };
}

const [ADM, BRUNO] = USUARIOS;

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

// 2. Paginação por cursor (gt em id) devolve tudo, sem repetir nem perder.
{
  const { sb, ctx } = montar();
  const ids = new Set();
  let ultimo = null;
  for (;;) {
    let q = sb.from('custos_sap').select('*').order('id', { ascending: true }).limit(100);
    if (ultimo !== null) q = q.gt('id', ultimo);
    const { data } = await q;
    if (!data.length) break;
    data.forEach(r => ids.add(r.id));
    ultimo = data[data.length - 1].id;
  }
  assert.equal(ids.size, seed.tabelas.custos_sap.length);
  ctx.window.currentUser = { id: ADM.id, role: 'admin' };
  const todos = await vm.runInContext("fetchAllRows('imports')", ctx);
  assert.equal(todos.length, seed.tabelas.imports.length);
}

// 3. Upsert por chave natural atualiza em vez de duplicar, e persiste.
{
  const { sb, ls } = montar();
  const f = seed.tabelas.filiais.find(r => r.user_id === ADM.id);
  await sb.from('filiais').upsert({ origem: f.origem, alias: f.alias, regional: 'NOVA' }, { onConflict: 'user_id,origem,alias' });
  const { data } = await sb.from('filiais').select('*').eq('user_id', ADM.id).eq('origem', f.origem);
  assert.equal(data.length, 1);
  assert.equal(data[0].regional, 'NOVA');
  assert.match(ls.get('baseteste_tabelas_v1'), /"regional":"NOVA"/);
  const { data: ins } = await sb.from('mensagens').insert({ texto: 'oi' }).select();
  assert.equal(ins[0].user_id, ADM.id);
  assert.ok(ins[0].id);
}

// 4. Perfil Usuário não enxerga linha de outro dono; ADM enxerga tudo.
{
  const { sb } = montar('user');
  const { data } = await sb.from('filiais').select('*');
  assert.ok(data.length > 0 && data.every(r => r.user_id === BRUNO.id));
  const { data: adm } = await montar('admin').sb.from('filiais').select('*');
  assert.equal(adm.length, seed.tabelas.filiais.length);
}

// 5. Base mock coerente com o que o boot espera.
{
  const importIds = new Set(seed.tabelas.imports.map(i => i.id));
  const aliases = new Set(seed.tabelas.materiais.map(m => m.alias));
  const origens = new Set(seed.tabelas.materiais.map(m => m.origem));
  for (const mod of ['entradas', 'saidas', 'lancamentos', 'sap']) {
    const lista = seed.estado[mod];
    assert.ok(lista.length > 0, mod);
    // Sem importId o merge do boot (_mesclarGrandeComBanco) descartaria o registro.
    assert.ok(lista.every(r => importIds.has(r.importId) && r.id), `${mod}: importId/id`);
    assert.ok(lista.every(r => aliases.has(r.material) && origens.has(r.materialOriginal)), `${mod}: material fora do cadastro`);
  }
  // Y11/Y12 no padrão de ajuste de fechamento: doc = lanç, registro no mês seguinte.
  const mesIdx = s => { const [, m, a] = s.split('/').map(Number); return a * 12 + m; };
  const fech = seed.estado.sap.filter(r => r.movimento === 'Y11' || r.movimento === 'Y12');
  assert.ok(fech.length > 0);
  assert.ok(fech.every(r => r.dtDoc === r.dtLanc && mesIdx(r.dtReg) === mesIdx(r.dtLanc) + 1));
  // Determinística.
  assert.equal(JSON.stringify(gerarSeed().estado.sap.slice(0, 50)), JSON.stringify(seed.estado.sap.slice(0, 50)));
}

// 6. rpc encadeável (rpc().range()) e .or() com grupos and(...).
{
  const { sb } = montar();
  const { data } = await sb.rpc('usuarios_presenca').range(0, 0);
  assert.equal(data.length, 1);
  const { data: vazio } = await sb.rpc('nao_existe').select('*');
  assert.equal(vazio.length, 0);
  const { data: or } = await sb.from('profiles').select('*').or(`and(id.eq.${ADM.id},role.eq.admin),and(id.eq.${BRUNO.id},role.eq.admin)`);
  assert.equal(or.map(r => r.id).join(), ADM.id);
}

console.log('base-teste: ok');
