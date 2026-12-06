// Botões de detalhamento (.bdm-trigger): a lista de registros fica em
// _bdmDados (ui.js), não no HTML. Rode com:
//
//     node tests/bdm-store.test.mjs
//
// Por que existe: data-entries em JSON+URL gerava 100–300 MB de HTML no
// Analítico. O modal tem que receber exatamente o que o botão recebeu, e
// botões que ainda gravam no atributo (Gerencial) têm que seguir abrindo.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {
  console: { info() {}, warn() {}, error() {} },
  document: { getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {} },
  setTimeout() { return 1; },
  fmtKgSigned: v => String(v), num: v => Number(v) || 0,
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {};
vm.createContext(ctx);
vm.runInContext(readFileSync(join(raiz, 'js', 'ui.js'), 'utf8'), ctx);

const entries = [['101', 10.5, 'NF1', 'ana', '01/11/2026', { deposito: 'D1' }], ['261', -3, '', 'bia', '02/11/2026', {}]];
const fech = [['Y11', 2, 'X', 'c', '03/11/2026', {}]];
const html = ctx.buildAnaliticoDetailBreakdown(entries, 7.5, 'var(--green)', 'Entradas', null, 'BRITA 0', 'CENTRAL A', fech);
assert.ok(!/data-entries=/.test(html), 'lista não pode ir no HTML');
const id = /data-bdm="(\d+)"/.exec(html)[1];
const lido = ctx._bdmLer({ dataset: { bdm: id } });
assert.deepEqual(lido.entries, entries);
assert.deepEqual(lido.fechExcluidos, fech);
assert.equal(lido.diag, null);

// Fallback: botão que ainda grava no atributo (Dashboard Gerencial).
const velho = ctx._bdmLer({ dataset: { entries: encodeURIComponent(JSON.stringify(entries)), fechExcluidos: '', diag: '' } });
// JSON: o parse roda dentro do vm (arrays de outro realm).
assert.equal(JSON.stringify(velho.entries), JSON.stringify(entries));
assert.equal(JSON.stringify(velho.fechExcluidos), '[]');
assert.equal(velho.diag, null);

// Célula sem movimento não cria botão nem entrada no Map.
const antes = vm.runInContext('_bdmDados.size', ctx);
assert.ok(!/bdm-trigger/.test(ctx.buildAnaliticoDetailBreakdown([], 0, 'x', 'Saídas')));
assert.equal(vm.runInContext('_bdmDados.size', ctx), antes);

console.log('ok   bdm-store: 3/3');
