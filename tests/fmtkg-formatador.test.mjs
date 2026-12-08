// Equivalência do fmtKg/fmtKgSigned com a formatação original
// (n.toLocaleString('pt-BR', {...}) a cada chamada). O fmtKg passou a
// reaproveitar um Intl.NumberFormat por nº de casas (P2 da auditoria de
// performance, 01/12/2026); a string tem de sair idêntica.
//
// Rode com: node tests/fmtkg-formatador.test.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {
  console: { info() {}, warn() {}, error() {}, log() {} },
  document: { getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {} },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout,
};
ctx.window = ctx;
ctx.location = { hash: '' }; ctx.addEventListener = () => {}; // format.js: modo foco
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const arq of ['format.js', 'dashboard.js']) vm.runInContext(readFileSync(join(raiz, 'js', arq), 'utf8'), ctx);

// A formatação de antes, literal.
const fmtKgAntigo = (v, decimals = 2) =>
  ctx.num(v).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + ' kg';
const fmtKgSignedAntigo = (v, decimals = 2) => {
  const n = ctx.num(v);
  if (Math.abs(n) < 0.0001) return fmtKgAntigo(0, decimals);
  return (n > 0 ? '+' : '−') + fmtKgAntigo(Math.abs(n), decimals);
};

// Valores: bordas + 200 mil aleatórios em várias magnitudes (semente fixa).
let s = 20261201;
const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const bordas = [0, -0, 1, -1, 0.5, -0.5, 0.005, -0.005, 0.0049999, 0.00001, -0.00001, 999.995, 1234.5, -1234.5, 1e6, -1e6,
  123456789.987, 1e15, -1e15, 2 ** 53, Number.MAX_SAFE_INTEGER, 1e-7, NaN, Infinity, -Infinity, null, undefined, '', '1.234,56', '1234.56', '-10', 'abc', true, false];
const valores = [...bordas];
for (let i = 0; i < 200000; i++) {
  const mag = 10 ** Math.floor(rnd() * 12 - 3);
  valores.push((rnd() - 0.5) * 2 * mag);
}

let casos = 0;
for (const d of [undefined, 0, 1, 2, 3, 4]) {
  for (const v of valores) {
    const esperado = d === undefined ? fmtKgAntigo(v) : fmtKgAntigo(v, d);
    const obtido = d === undefined ? ctx.fmtKg(v) : ctx.fmtKg(v, d);
    if (obtido !== esperado) assert.fail(`fmtKg(${String(v)}, ${d}) = ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`);
    casos++;
  }
}
for (const v of valores.slice(0, 50000)) {
  const esperado = fmtKgSignedAntigo(v);
  const obtido = ctx.fmtKgSigned(v);
  if (obtido !== esperado) assert.fail(`fmtKgSigned(${String(v)}) = ${JSON.stringify(obtido)}, esperado ${JSON.stringify(esperado)}`);
  casos++;
}
console.log(`ok   fmtKg/fmtKgSigned idênticos à formatação original em ${casos.toLocaleString('pt-BR')} casos`);
