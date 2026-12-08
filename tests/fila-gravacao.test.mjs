// Regras da fila única de gravação (P3 da auditoria de performance,
// 01/12/2026): persistStateNow e o persist() agendado nunca gravam em
// paralelo; pedidos que chegam durante uma gravação viram UMA próxima
// gravação (com SAP se algum pedir); cada chamador recebe o resultado da
// gravação que incluiu a mudança dele; uma gravação direta absorve o
// persist() ainda no aguardo. Usa o js/persist.js real, trocando só a
// gravação em si (_gravarEstadoAgora) por uma controlável.
//
// Rode com: node tests/fila-gravacao.test.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

function novoContexto() {
  const ctx = {
    console: { info() {}, warn() {}, error() {}, log() {} },
    STORAGE_KEY: 'teste', localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener() {}, setTimeout, clearTimeout, Promise,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(raiz, 'js', 'persist.js'), 'utf8'), ctx);
  // Gravação controlável: cada chamada fica pendente até ser resolvida no teste.
  ctx.chamadas = [];
  ctx.emCurso = 0; ctx.maxEmCurso = 0;
  ctx._gravarEstadoAgora = ({ semSap = false } = {}) => {
    ctx.emCurso++; ctx.maxEmCurso = Math.max(ctx.maxEmCurso, ctx.emCurso);
    let resolve, reject;
    const p = new Promise((res, rej) => { resolve = res; reject = rej; });
    const c = { semSap, resolve: v => { ctx.emCurso--; resolve(v); }, reject: e => { ctx.emCurso--; reject(e); } };
    ctx.chamadas.push(c);
    return p;
  };
  return ctx;
}
const tick = () => new Promise(r => setTimeout(r, 0));

const casos = [];
const teste = (nome, fn) => casos.push({ nome, fn });

teste('sem gravação em curso, grava na hora e devolve o resultado', async () => {
  const ctx = novoContexto();
  const p = ctx.persistStateNow();
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.chamadas[0].semSap, false);
  ctx.chamadas[0].resolve(true);
  assert.equal(await p, true);
});

teste('duas chamadas sobrepostas gravam uma depois da outra, nunca juntas', async () => {
  const ctx = novoContexto();
  const p1 = ctx.persistStateNow();
  const p2 = ctx.persistStateNow();
  assert.equal(ctx.chamadas.length, 1, 'a 2ª só começa quando a 1ª termina');
  ctx.chamadas[0].resolve(true);
  await tick();
  assert.equal(ctx.chamadas.length, 2);
  ctx.chamadas[1].resolve('segunda');
  assert.equal(await p1, true);
  assert.equal(await p2, 'segunda', 'quem esperou recebe o resultado da gravação que incluiu a mudança dele');
  assert.equal(ctx.maxEmCurso, 1);
});

teste('vários pedidos durante uma gravação viram uma gravação só, com SAP se algum pedir', async () => {
  const ctx = novoContexto();
  ctx.persistStateNow({ semSap: true });
  const ps = [ctx.persistStateNow({ semSap: true }), ctx.persistStateNow(), ctx.persistStateNow({ semSap: true })];
  ctx.chamadas[0].resolve(true);
  await tick();
  assert.equal(ctx.chamadas.length, 2);
  assert.equal(ctx.chamadas[1].semSap, false, 'um dos pedidos precisava do SAP');
  ctx.chamadas[1].resolve(true);
  assert.deepEqual(await Promise.all(ps), [true, true, true]);
});

teste('pedidos só com semSap seguem sem o SAP', async () => {
  const ctx = novoContexto();
  ctx.persistStateNow();
  ctx.persistStateNow({ semSap: true });
  ctx.chamadas[0].resolve(true);
  await tick();
  assert.equal(ctx.chamadas[1].semSap, true);
  ctx.chamadas[1].resolve(true);
});

teste('falha numa gravação vai para quem a pediu, e a fila continua', async () => {
  const ctx = novoContexto();
  const p1 = ctx.persistStateNow();
  const p2 = ctx.persistStateNow();
  ctx.chamadas[0].reject(new Error('idb'));
  await assert.rejects(p1, /idb/);
  await tick();
  assert.equal(ctx.chamadas.length, 2, 'a próxima gravação ainda roda');
  ctx.chamadas[1].resolve(true);
  assert.equal(await p2, true);
});

teste('gravação direta absorve o persist() no aguardo (sem gravação extra depois)', async () => {
  const ctx = novoContexto();
  ctx.persist();                                   // agenda (pede SAP)
  const p = ctx.persistStateNow({ semSap: true }); // direta chega antes do debounce
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.chamadas[0].semSap, false, 'o persist() agendado pedia o SAP');
  ctx.chamadas[0].resolve(true);
  assert.equal(await p, true);
  await new Promise(r => setTimeout(r, 1700));     // passou o debounce
  assert.equal(ctx.chamadas.length, 1, 'o persist() não gravou de novo');
});

teste('persist() agendado grava pela mesma fila e espera a gravação em curso', async () => {
  const ctx = novoContexto();
  ctx.persistStateNow();
  ctx.persist({ semSap: true });
  await new Promise(r => setTimeout(r, 1700));
  assert.equal(ctx.chamadas.length, 1, 'não grava em paralelo');
  ctx.chamadas[0].resolve(true);
  await tick();
  assert.equal(ctx.chamadas.length, 2);
  assert.equal(ctx.chamadas[1].semSap, true);
  ctx.chamadas[1].resolve(true);
  assert.equal(ctx.maxEmCurso, 1);
});

teste('falha de gravação com SAP pedida pelo persist() faz a próxima voltar a incluir o SAP', async () => {
  const ctx = novoContexto();
  ctx.persist();
  await new Promise(r => setTimeout(r, 1700));
  ctx.chamadas[0].resolve(false);
  await tick(); await tick();
  ctx.persist({ semSap: true });
  await new Promise(r => setTimeout(r, 1700));
  assert.equal(ctx.chamadas[1].semSap, false);
  ctx.chamadas[1].resolve(true);
});

teste('boot: persist() agendado espera e é absorvido pela gravação do passo 8', async () => {
  const ctx = novoContexto();
  ctx.segurarGravacoesAgendadas(true);
  ctx.persist();                                   // notifSync no passo 5
  await new Promise(r => setTimeout(r, 1700));
  assert.equal(ctx.chamadas.length, 0, 'segurado durante o boot');
  const p = ctx.persistStateNow();                 // passo 8
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.chamadas[0].semSap, false);
  ctx.chamadas[0].resolve(true);
  assert.equal(await p, true);
  ctx.segurarGravacoesAgendadas(false);            // finally do boot
  await new Promise(r => setTimeout(r, 1700));
  assert.equal(ctx.chamadas.length, 1, 'uma gravação completa no boot, não duas');
});

teste('boot: sapDecidido ignora persist() segurado — exceto se o usuário já interagiu', async () => {
  for (const [interagiu, semSapEsperado] of [[false, true], [true, false]]) {
    const ctx = novoContexto();
    ctx.navigator = { userActivation: { hasBeenActive: interagiu } };
    ctx.segurarGravacoesAgendadas(true);
    ctx.persist();                                 // sem semSap: código do boot ou edição do usuário
    await new Promise(r => setTimeout(r, 1700));
    const p = ctx.persistStateNow({ semSap: true, sapDecidido: true });
    assert.equal(ctx.chamadas[0].semSap, semSapEsperado, `interagiu=${interagiu}`);
    ctx.chamadas[0].resolve(true);
    await p;
    ctx.segurarGravacoesAgendadas(false);
  }
});

teste('boot que falha antes do passo 8: soltar grava o que ficou segurado', async () => {
  const ctx = novoContexto();
  ctx.segurarGravacoesAgendadas(true);
  ctx.persist({ semSap: true });
  await new Promise(r => setTimeout(r, 1700));
  assert.equal(ctx.chamadas.length, 0);
  ctx.segurarGravacoesAgendadas(false);
  assert.equal(ctx.chamadas.length, 1);
  assert.equal(ctx.chamadas[0].semSap, true);
  ctx.chamadas[0].resolve(true);
});

teste('gravação direta nunca é segurada', async () => {
  const ctx = novoContexto();
  ctx.segurarGravacoesAgendadas(true);
  const p = ctx.persistStateNow();
  assert.equal(ctx.chamadas.length, 1);
  ctx.chamadas[0].resolve(true);
  assert.equal(await p, true);
  ctx.segurarGravacoesAgendadas(false);
});

let falhas = 0;
for (const { nome, fn } of casos) {
  try { await fn(); console.log('ok  ', nome); }
  catch (e) { falhas++; console.log('FALHOU', nome, '\n   ', e.message); }
}
console.log(`\n${casos.length - falhas}/${casos.length} passaram`);
if (falhas) process.exit(1);
