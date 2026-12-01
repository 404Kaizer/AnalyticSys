// node tests/ia-consulta.test.mjs — motor de busca da IA (js/ia-consulta.js), somente leitura.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ state: {} });
vm.runInContext(fs.readFileSync(new URL('../js/ia-consulta.js', import.meta.url), 'utf8'), ctx);
const consultar = (p, est) => { ctx.__est = est; ctx.__p = p; return JSON.parse(vm.runInContext('JSON.stringify(iaConsultar(__p, __est))', ctx)); };
const descrever = est => { ctx.__est = est; return JSON.parse(vm.runInContext('JSON.stringify(iaDescrever(__est))', ctx)); };

const est = {
  entradas: [
    { nf: '0001', dtEmissao: '03/11/2026', fornecedor: 'ACME Ltda', centralDestino: 'VOLTA REDONDA', material: 'CIMENTO CP-II', peso: 1000, valorTotal: 500 },
    { nf: '0002', dtEmissao: '15/11/2026', fornecedor: 'ACME Ltda', centralDestino: 'VOLTA REDONDA', material: 'AREIA', peso: 2000, valorTotal: 300 },
    { nf: '0003', dtEmissao: '20/11/2026', fornecedor: 'Brita São José', centralDestino: 'BARRA', material: 'BRITA 1', peso: 5000, valorTotal: 900 },
    { nf: '0004', dtEmissao: '02/12/2026', fornecedor: 'Brita São José', centralDestino: 'BARRA', material: 'BRITA 1', peso: 700, valorTotal: 100 },
    { nf: '0005', dtEmissao: '2026-10-30', fornecedor: '', centralDestino: 'BARRA', material: 'AREIA', peso: 50, valorTotal: 10 },
  ],
  ocorrencias: [{ central: 'BARRA', concluida: false, dataLimite: '10/12/2026', anexos: [{ a: 1 }] }],
  configs: [{ key: 'segredo' }],
};
const antes = JSON.stringify(est);

// Catálogo: só tabelas permitidas; tipos certos; objetos aninhados fora.
const cat = descrever(est);
assert.deepEqual(cat.tabelas.map(t => t.nome), ['entradas', 'ocorrencias']);
const tipo = (t, c) => cat.tabelas.find(x => x.nome === t).campos.find(x => x.nome === c)?.tipo;
assert.equal(tipo('entradas', 'dtEmissao'), 'data');
assert.equal(tipo('entradas', 'peso'), 'numero');
assert.equal(tipo('entradas', 'fornecedor'), 'texto');
assert.equal(tipo('ocorrencias', 'concluida'), 'booleano');
assert.equal(tipo('ocorrencias', 'anexos'), undefined);

// Total por fornecedor em novembro (datas nos dois formatos), ordenado por soma.
let r = consultar({ tabela: 'entradas', filtros: [{ campo: 'dtEmissao', op: 'entre', valor: ['2026-11-01', '2026-11-30'] }], agrupar: ['fornecedor'], metricas: [{ fn: 'soma', campo: 'peso' }, { fn: 'contagem' }] }, est);
assert.deepEqual(r.resultado, [{ fornecedor: 'Brita São José', soma_peso: 5000, contagem: 1 }, { fornecedor: 'ACME Ltda', soma_peso: 3000, contagem: 2 }]);
assert.equal(r.linhasFiltradas, 3);
assert.equal(r.total.soma_peso, 8000);

// Texto ignora acento/caixa/pontuação; "contem" e "=".
r = consultar({ tabela: 'entradas', filtros: [{ campo: 'fornecedor', op: 'contem', valor: 'brita sao jose' }], metricas: [{ fn: 'soma', campo: 'valorTotal' }] }, est);
assert.equal(r.total.soma_valorTotal, 1000);
r = consultar({ tabela: 'entradas', filtros: [{ campo: 'material', op: '=', valor: 'cimento cp ii' }], campos: ['nf', 'peso'] }, est);
assert.deepEqual(r.resultado, [{ nf: '0001', peso: 1000 }]);

// Agrupar por mês (ordem cronológica quando ordena pelo próprio grupo), data fora do formato conta como grupo próprio.
r = consultar({ tabela: 'entradas', agrupar: ['dtEmissao:mes'], metricas: [{ fn: 'soma', campo: 'peso' }], ordenar: { por: 'dtEmissao:mes' } }, est);
assert.deepEqual(r.resultado.map(x => x['dtEmissao:mes']), ['2026-10', '2026-11', '2026-12']);

// Listar um registro específico (NF), "em", "vazio", ordenação e limite.
r = consultar({ tabela: 'entradas', filtros: [{ campo: 'nf', op: '=', valor: 3 }] }, est);
assert.equal(r.resultado.length, 1); assert.equal(r.resultado[0].fornecedor, 'Brita São José');
assert.equal(consultar({ tabela: 'entradas', filtros: [{ campo: 'fornecedor', op: 'vazio' }] }, est).linhasFiltradas, 1);
assert.equal(consultar({ tabela: 'entradas', filtros: [{ campo: 'centralDestino', op: 'em', valor: ['barra'] }] }, est).linhasFiltradas, 3);
r = consultar({ tabela: 'entradas', ordenar: { por: 'peso', dir: 'desc' }, limite: 2, campos: ['nf'] }, est);
assert.deepEqual(r.resultado.map(x => x.nf), ['0003', '0002']);
assert.match(r.aviso, /2 de 5/);
r = consultar({ tabela: 'entradas', filtros: [{ campo: 'peso', op: '>', valor: 900 }, { campo: 'peso', op: '<=', valor: 2000 }], agrupar: ['centralDestino'], metricas: [{ fn: 'media', campo: 'peso' }, { fn: 'distintos', campo: 'material' }, { fn: 'max', campo: 'peso' }] }, est);
assert.deepEqual(r.resultado, [{ centralDestino: 'VOLTA REDONDA', media_peso: 1500, distintos_material: 2, max_peso: 2000 }]);

// Erros viram mensagem útil, nunca exceção.
assert.match(consultar({ tabela: 'configs' }, est).erro, /desconhecida/);
assert.match(consultar({ tabela: 'entradas', filtros: [{ campo: 'xyz', op: '=', valor: 1 }] }, est).erro, /não existe.*peso/);
assert.match(consultar({ tabela: 'entradas', filtros: [{ campo: 'peso', op: 'parecido', valor: 1 }] }, est).erro, /Operador/);
assert.match(consultar({ tabela: 'entradas', filtros: [{ campo: 'dtEmissao', op: '>', valor: 'ontem' }] }, est).erro, /inválido/);
assert.match(consultar({ tabela: 'entradas', metricas: [{ fn: 'mediana', campo: 'peso' }] }, est).erro, /desconhecida/);

// Lançamentos são aferições de SALDO (não entrada/saída): a IA precisa saber disso pelo catálogo.
const lanc = descrever({ lancamentos: [{ central: 'BARRA', material: 'CIMENTO', dtLanc: '30/11/2026', peso: 9000 }] });
assert.match(lanc.tabelas[0].descricao, /AFERIÇÕES.*SALDO.*NÃO são entradas nem saídas.*nunca some/s);
assert.match(lanc.observacoes, /lancamentos são aferições de SALDO/);

assert.equal(JSON.stringify(est), antes, 'a consulta não altera os dados');

// Escala: ~1 milhão de linhas — filtro de datas + agrupamento por mês e por central.
const N = 1_000_000, centrais = Array.from({ length: 40 }, (_, i) => 'CENTRAL ' + i), materiais = Array.from({ length: 200 }, (_, i) => 'MATERIAL ' + i);
const grande = { sap: Array.from({ length: N }, (_, i) => ({ central: centrais[i % 40], material: materiais[i % 200], movimento: '101', dtLanc: `${String(1 + (i % 28)).padStart(2, '0')}/${String(1 + (i % 12)).padStart(2, '0')}/2026`, peso: i % 977, valorTotal: i % 313 })) };
let t0 = performance.now();
r = consultar({ tabela: 'sap', filtros: [{ campo: 'dtLanc', op: 'entre', valor: ['2026-03-01', '2026-06-30'] }, { campo: 'material', op: 'contem', valor: 'material 1' }], agrupar: ['central', 'dtLanc:mes'], metricas: [{ fn: 'soma', campo: 'peso' }], limite: 100 }, grande);
const ms = Math.round(performance.now() - t0);
console.log(`1 mi de linhas: ${ms} ms, ${r.grupos} grupos, ${r.linhasFiltradas} linhas`);
assert.ok(r.grupos > 0 && ms < 5000, 'consulta em escala real em poucos segundos');
t0 = performance.now();
consultar({ tabela: 'sap', ordenar: { por: 'dtLanc', dir: 'desc' }, filtros: [{ campo: 'peso', op: '>', valor: 900 }], limite: 20 }, grande);
console.log(`listar ordenado em 1 mi: ${Math.round(performance.now() - t0)} ms`);

console.log('ia-consulta: ok');
