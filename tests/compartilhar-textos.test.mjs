// compartilharTextos (js/persist.js): valores iguais passam a ser a MESMA
// string, nenhum valor muda e campos únicos (id, documento…) ficam de fora.
// Rode com: node tests/compartilhar-textos.test.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import v8 from 'node:v8';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, STORAGE_KEY: 'teste', localStorage: { getItem() { return null; } }, addEventListener() {}, setTimeout, clearTimeout, Promise };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(raiz, 'js', 'persist.js'), 'utf8'), ctx);
let cedeu = 0;
ctx.yieldToUI = async () => { cedeu++; };

// Strings montadas em tempo de execução: iguais em valor, objetos distintos.
const txt = s => [...s].join('');
const sap = Array.from({ length: 5 }, (_, i) => ({ id: txt('id' + i), central: txt('CENTRAL A'), documento: txt('500'), peso: i, dtLanc: txt('01/02/2026') }));
const saidas = [{ id: txt('s1'), central: txt('CENTRAL A'), material: txt('BRITA 0') }];
const antes = JSON.stringify([sap, saidas]);

const distintos = await vm.runInContext('compartilharTextos', ctx)([sap, saidas, null], 2);

assert.equal(JSON.stringify([sap, saidas]), antes, 'nenhum valor muda');
assert.equal(distintos, 3, 'CENTRAL A, data e BRITA 0');
assert.ok(cedeu >= 2, 'cede a vez em fatias');
assert.equal(await vm.runInContext('compartilharTextos', ctx)([sap, saidas]), 3, 'rodar de novo é seguro');

// Identidade de string não é visível em JS: confere pela memória. 200 mil
// registros com o mesmo texto em cópias distintas precisam encolher.
// (Pegou o bug do "p !== v", que compara por valor e nunca trocava nada.)
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc');
const usado = () => { gc(); gc(); return process.memoryUsage().heapUsed; };
const muitos = Array.from({ length: 200000 }, () => ({ central: txt('CENTRAL PETROPOLIS LTDA'), material: txt('BRITA 0 GNAISSE T1') }));
const h0 = usado();
await vm.runInContext('compartilharTextos', ctx)([muitos]);
const liberado = h0 - usado();
assert.ok(liberado > 200000 * 40, `liberou só ${Math.round(liberado / 1e6)} MB`);
console.log('compartilhar-textos: ok');
