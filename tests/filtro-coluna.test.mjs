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

let falhas = 0;
for (const { nome, fn } of casos) {
  try { await fn(); console.log('ok  ', nome); }
  catch (e) { falhas++; console.log('FALHOU', nome, '\n   ', e.stack.split('\n').slice(0, 3).join('\n    ')); }
}
console.log(`\n${casos.length - falhas}/${casos.length} passaram`);
if (falhas) process.exit(1);
