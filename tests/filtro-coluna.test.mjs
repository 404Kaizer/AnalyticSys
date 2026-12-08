// Filtro de coluna das tabelas (ui.js: getColUniqueValues, getFilteredData,
// _cfNorm). Rode com:
//
//     node tests/filtro-coluna.test.mjs
//
// Por que existe: o filtro foi reescrito para não normalizar célula por
// célula (travava ~10 s em 1,5 M de Saídas). O resultado tem que continuar
// idêntico à regra antiga: normalizeText(String(valor ?? '—')).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fonteUi = readFileSync(join(raiz, 'js', 'ui.js'), 'utf8');
const fonteNorm = /function normalizeText\(v\) \{[\s\S]*?\n\}/.exec(readFileSync(join(raiz, 'js', 'state.js'), 'utf8'))[0];

function montar(saidas) {
  const ctx = {
    console: { info() {}, warn() {}, error() {} },
    document: { getElementById() { return null; }, querySelector() { return null; }, addEventListener() {} },
    state: { saidas },
    filterRecords: r => r, getSearchableFields: () => [], filters: { saidas: '' },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  vm.runInContext(fonteNorm, ctx);
  vm.runInContext(fonteUi, ctx);
  ctx.cf = vm.runInContext('colFilters', ctx); // const do script: não vira propriedade do ctx
  return ctx;
}

const casos = [];
const teste = (nome, fn) => casos.push({ nome, fn });
const COL_CENTRAL = 1, COL_MATERIAL = 7, COL_PESO = 8;
const S = [
  { central: 'Niterói', material: 'brita 0', peso: 10 },
  { central: 'NITEROI', material: 'Areia  fina', peso: 10.5 },
  { central: '  São Gonçalo ', material: 'BRITA 0', peso: null },
  { central: null, material: 'Água', peso: 0 },
  { material: 'AREIA FINA', peso: '7' },
];

teste('_cfNorm dá o mesmo que normalizeText em texto aleatório', () => {
  const ctx = montar([]);
  const letras = ['A', 'z', '0', ' ', '  ', '\t', 'Á', 'ç', 'ã', '-', '/', '`', '~', '{', '—', ' ', 'Ê'];
  let x = 7;
  const rnd = n => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 20000; i++) {
    let s = ''; for (let j = rnd(8); j >= 0; j--) s += letras[rnd(letras.length)];
    assert.equal(ctx._cfNorm(s), ctx.normalizeText(s), JSON.stringify(s));
  }
  for (const v of [null, undefined, 0, 12.5, NaN, true]) assert.equal(ctx._cfNorm(v), ctx.normalizeText(String(v ?? '—')));
});

teste('valores do dropdown: distintos, normalizados e em ordem pt-BR', () => {
  const ctx = montar(S);
  assert.deepEqual([...ctx.getColUniqueValues('saidas', COL_CENTRAL)], ['—', 'NITEROI', 'SAO GONCALO']);
  assert.deepEqual([...ctx.getColUniqueValues('saidas', COL_MATERIAL)], ['AGUA', 'AREIA FINA', 'BRITA 0']);
  assert.deepEqual([...ctx.getColUniqueValues('saidas', COL_PESO)], ['—', '0', '10', '10.5', '7']);
});

teste('filtro aplicado bate com a regra antiga registro a registro', () => {
  const ctx = montar(S);
  ctx.cf.saidas = { [COL_CENTRAL]: new Set(['NITEROI', '—']), [COL_MATERIAL]: new Set(['AREIA FINA', 'AGUA']) };
  const novo = ctx.getFilteredData('saidas');
  const antigo = S.filter(r => ctx.recordPassesColFilters('saidas', r));
  assert.deepEqual(novo, antigo);
  assert.equal(novo.length, 3); // linhas 2, 4 e 5
});

teste('dropdown de uma coluna respeita os filtros das OUTRAS colunas, não o próprio', () => {
  const ctx = montar(S);
  ctx.cf.saidas = { [COL_CENTRAL]: new Set(['NITEROI']), [COL_MATERIAL]: new Set(['BRITA 0']) };
  assert.deepEqual([...ctx.getColUniqueValues('saidas', COL_MATERIAL)], ['AREIA FINA', 'BRITA 0']);
  assert.deepEqual([...ctx.getColUniqueValues('saidas', COL_CENTRAL)], ['NITEROI', 'SAO GONCALO']);
});

// _cfConjunto troca o hash do V8 por FNV-1a; colisões do FNV não podem juntar
// textos diferentes. Pares que colidem de verdade (achados por força bruta):
const PARES = ['S8FDU7LG', '9BV07YLS', '8BHUCGS3', 'EHYIYZF9', 'J6POS2XW', 'RR7JOO64', 'ACYEFSVX', 'CR1AS4UJ'];
function colisoes(ctx) {
  for (let i = 0; i < PARES.length; i += 2) assert.equal(ctx._cfHash(PARES[i]), ctx._cfHash(PARES[i + 1]), 'par colide');
  return PARES;
}

teste('_cfUnicos = [...new Set()] com colisões de FNV e não-texto', () => {
  // (-0 fica fora: o Set devolve 0 e _cfUnicos -0 — String() dá '0' nos dois.)
  const ctx = montar([]);
  const pares = colisoes(ctx);
  assert.ok(pares.length >= 4, 'achou colisões de FNV pra testar');
  let x = 3;
  const rnd = n => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  const pool = [...pares, 'a', 'A', '', ' ', 'Ç', 0, NaN, null, undefined, 12, '12', true];
  const lista = Array.from({ length: 50000 }, () => (rnd(3) ? pool[rnd(pool.length)] : 'X' + rnd(20000)));
  assert.deepEqual([...ctx._cfUnicos(lista)], [...new Set(lista)]); // [...]: array do vm tem outro prototype
});

teste('dropdown e filtro iguais à regra antiga com 60 mil OS (com colisões)', () => {
  const pares = colisoes(montar([]));
  const linhas = [];
  for (let i = 0; i < 60000; i++) linhas.push({ os: i % 7 ? String(100000 + i) : pares[i % pares.length], central: i % 11 ? 'Niterói' : null });
  const ctx = montar(linhas);
  const COL_OS = 3;
  const antigoDrop = vals => [...new Set([...new Set(vals)].map(v => ctx.normalizeText(String(v ?? '—'))))].sort();
  assert.deepEqual([...ctx.getColUniqueValues('saidas', COL_OS)], antigoDrop(linhas.map(r => r.os)));
  ctx.cf.saidas = { [COL_OS]: new Set([pares[0], pares[3], '100001', 'NAO EXISTE']), [COL_CENTRAL]: new Set(['NITEROI']) };
  assert.deepEqual(ctx.getFilteredData('saidas'), linhas.filter(r => ctx.recordPassesColFilters('saidas', r)));
});

let falhas = 0;
for (const { nome, fn } of casos) {
  try { await fn(); console.log('ok  ', nome); }
  catch (e) { falhas++; console.log('FALHOU', nome, '\n   ', e.stack.split('\n').slice(0, 3).join('\n    ')); }
}
console.log(`\n${casos.length - falhas}/${casos.length} passaram`);
if (falhas) process.exit(1);
