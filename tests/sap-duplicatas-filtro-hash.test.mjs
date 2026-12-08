// getSapDuplicateKeys (js/ui.js) usa um filtro por hash numérico antes de
// montar a chave-base em texto. Este teste prova que o filtro não muda o
// resultado: compara com a mesma função sem filtro (todo registro no mesmo
// balde = todo mundo vai pra conferência exata, como era antes).
//
// Rode com: node tests/sap-duplicatas-filtro-hash.test.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fonte = readFileSync(join(raiz, 'js', 'ui.js'), 'utf8');
const semFiltro = fonte
  .replace('const j = h >>> (32 - BITS);', 'const j = 0;')
  .replace('if (balde[hashes[i] >>> (32 - BITS)] < 2) continue;', 'if (balde[0] < 2) continue;');
assert.notEqual(semFiltro, fonte, 'troca do filtro não encontrou o código — atualize o teste');

function montar(src, sap) {
  const ctx = {
    console: { info() {}, warn() {}, error() {} },
    document: { getElementById() { return null; }, querySelector() { return null; }, addEventListener() {} },
    num: v => typeof v === 'number' ? v : (parseFloat(String(v).replace(',', '.')) || 0),
    state: { sap },
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {};
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.getSapDuplicateKeys();
}

// Gerador determinístico com domínios pequenos → muitas repetições,
// estornos (102/864…), pares Y11/Y12, espaços sobrando e material vazio.
let semente = 42;
const rnd = k => { semente = (Math.imul(semente, 1103515245) + 12345) & 0x7fffffff; return (semente >>> 16) % k; };
const pick = a => a[rnd(a.length)];
function gerar(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const mv = pick(['101', '102', '201', '262', '864', 'Y11', 'Y12', '551']);
    const p = pick([10, 25.5, 100, 0.001, 3, 7.25]);
    const neg = ['102', '864', 'Y11', '201', '551'].includes(mv);
    const mat = pick(['M1', 'M2', ' M3', '', 'M4 ']);
    out.push({
      id: 'r' + i, movimento: mv, ref: pick(['A', 'B', 'C ', 'D', String(rnd(40))]),
      central: pick(['C1', 'C2', ' C1']), deposito: pick(['D1', 'D2']),
      material: mat, materialOriginal: mat ? undefined : pick(['MO1', 'MO2']),
      peso: rnd(5) === 0 ? String(neg ? -p : p) : (neg ? -p : p),
      dtLanc: pick(['01/01/2026', '02/01/2026', ' 03/01/2026']),
    });
  }
  return out;
}

const iguais = (a, b) => a.size === b.size && [...a].every(k => b.has(k));
let ok = 0;
for (const n of [0, 1, 50, 2000, 20000]) {
  const sap = gerar(n);
  const novo = montar(fonte, sap), velho = montar(semFiltro, sap);
  assert.ok(iguais(novo.real, velho.real), `real difere com ${n} registros`);
  assert.ok(iguais(novo.cancelled, velho.cancelled), `cancelled difere com ${n} registros`);
  if (n === 20000) assert.ok(novo.real.size > 0 && novo.cancelled.size > 0, `gerador fraco: real ${novo.real.size}, cancelled ${novo.cancelled.size}`);
  ok++;
}

// Caso conhecido: duplicata real + par estorno.
const conhecido = [
  { movimento: '201', ref: 'X', central: 'C', deposito: 'D', material: 'M', peso: -5, dtLanc: '01/01/2026' },
  { movimento: '201', ref: 'X', central: 'C', deposito: 'D', material: 'M', peso: -5, dtLanc: '01/01/2026' },
  { movimento: '101', ref: 'Y', central: 'C', deposito: 'D', material: 'M', peso: 8, dtLanc: '01/01/2026' },
  { movimento: '102', ref: 'Y', central: 'C', deposito: 'D', material: 'M', peso: -8, dtLanc: '05/01/2026' },
  { movimento: '101', ref: 'Z', central: 'C', deposito: 'D', material: 'M', peso: 8, dtLanc: '01/01/2026' },
];
const r = montar(fonte, conhecido);
assert.equal(r.real.size, 1, 'duplicata real 201 não detectada');
assert.equal(r.cancelled.size, 2, 'par 101/102 não detectado');
ok++;

console.log(`OK — ${ok} casos.`);
