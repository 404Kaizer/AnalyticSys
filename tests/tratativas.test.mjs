// Motor das tratativas (js/tratativas.js, 01/12/2026): prazo pela faixa com
// teto no fechamento, escalonamento acompanhando a faixa (sobe e desce),
// conclusão só com faixa Bom depois do prazo, alerta de vencido e de +10%.
//
// Rode com: node tests/tratativas.test.mjs

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { console, state: {}, document: {}, setTimeout };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(join(raiz, 'js', 'tratativas.js'), 'utf8'), ctx);
const { tratPrazo, tratUltimoDiaUtil, tratAvaliar, tratStatus } = ctx;

// Limites fictícios: bom ≤ 100, atenção ≤ 200, urgente ≤ 300, crítico acima.
const classificar = v => { const a = Math.abs(v); return a <= 100 ? 'bom' : a <= 200 ? 'atencao' : a <= 300 ? 'urgente' : 'critico'; };
const base = { competencia: '2026-12', faixa: 'atencao', faixa_desde: '2026-12-02', prazo: '2026-12-08', kg_ref: 150, kg_atual: 150 };

// Prazos 6/4/2 e teto no último dia útil (31/12/2026 é quinta).
assert.equal(tratUltimoDiaUtil('2026-12'), '2026-12-31');
assert.equal(tratUltimoDiaUtil('2026-10'), '2026-10-30'); // 31/10/2026 é sábado
assert.equal(tratPrazo('2026-12-02', 'atencao', '2026-12'), '2026-12-08');
assert.equal(tratPrazo('2026-12-02', 'urgente', '2026-12'), '2026-12-06');
assert.equal(tratPrazo('2026-12-02', 'critico', '2026-12'), '2026-12-04');
assert.equal(tratPrazo('2026-12-29', 'atencao', '2026-12'), '2026-12-31');
assert.equal(tratPrazo('2026-12-02', 'bom', '2026-12'), null);

// Piora Atenção → Crítico: escalona, prazo encurta (min), evento registrado.
let r = tratAvaliar(base, { pontos: [['03/12/2026', 160], ['04/12/2026', 350]], faixaAtual: 'critico', kgAtual: 350, classificar, hojeIso: '2026-12-04' });
assert.equal(r.patch.faixa, 'critico');
assert.equal(r.patch.prazo, '2026-12-06');
assert.equal(r.eventos.length, 1);
assert.match(r.eventos[0].texto, /Escalonamento avançou: Central → Gerência \+ Supervisor \(ADM\)/);
assert.equal(r.eventos[0].chave, 'faixa:2026-12-04:critico');

// Melhora Crítico → Atenção: escalonamento retrocede, prazo novo a partir da mudança.
const crit = { ...base, faixa: 'critico', faixa_desde: '2026-12-04', prazo: '2026-12-06', kg_ref: 350 };
r = tratAvaliar(crit, { pontos: [['05/12/2026', 180]], faixaAtual: 'atencao', kgAtual: 180, classificar, hojeIso: '2026-12-05' });
assert.equal(r.patch.faixa, 'atencao');
assert.equal(r.patch.prazo, '2026-12-11');
assert.match(r.eventos[0].texto, /retrocedeu: Gerência \+ Supervisor \(ADM\) → Central/);

// Voltou a Bom ANTES do prazo: não conclui ainda.
r = tratAvaliar(base, { pontos: [['05/12/2026', 50]], faixaAtual: 'bom', kgAtual: 50, classificar, hojeIso: '2026-12-05' });
assert.equal(r.patch.faixa, 'bom');
assert.equal(r.patch.concluida_em, undefined);
assert.equal(tratStatus({ ...base, ...r.patch }, '2026-12-05', false).key, 'no_prazo');

// Passado o prazo e em Bom: conclui na data do prazo.
const emBom = { ...base, faixa: 'bom', faixa_desde: '2026-12-05' };
r = tratAvaliar(emBom, { pontos: [], faixaAtual: 'bom', kgAtual: 40, classificar, hojeIso: '2026-12-10' });
assert.equal(r.patch.concluida_em, '2026-12-08');
assert.equal(r.eventos[0].chave, 'concluida:2026-12-08');

// Passado o prazo fora da faixa: alerta de vencido uma vez (vencida_em gravado).
r = tratAvaliar(base, { pontos: [], faixaAtual: 'atencao', kgAtual: 150, classificar, hojeIso: '2026-12-10' });
assert.equal(r.patch.vencida_em, '2026-12-09');
assert.equal(r.eventos[0].chave, 'vencido:2026-12-08');
r = tratAvaliar({ ...base, vencida_em: '2026-12-09' }, { pontos: [], faixaAtual: 'atencao', kgAtual: 150, classificar, hojeIso: '2026-12-11' });
assert.equal(r.eventos.length, 0);
assert.equal(tratStatus({ ...base, vencida_em: '2026-12-09' }, '2026-12-11', false).key, 'vencida');

// Alerta antecipado: +10% desde a última mudança de faixa, mesma faixa.
r = tratAvaliar(base, { pontos: [], faixaAtual: 'atencao', kgAtual: 170, classificar, hojeIso: '2026-12-05' });
assert.equal(r.eventos[0].chave, 'piora:2026-12-02');
r = tratAvaliar(base, { pontos: [], faixaAtual: 'atencao', kgAtual: 160, classificar, hojeIso: '2026-12-05' });
assert.equal(r.eventos.length, 0);

// Encerrada manualmente / mês fechado.
assert.equal(tratAvaliar({ ...base, status_manual: 'resolvido' }, { classificar, hojeIso: '2026-12-05' }), null);
assert.equal(tratStatus(base, '2026-12-05', true).key, 'encerrada');
assert.equal(tratStatus({ ...base, status_manual: 'aguardando' }, '2026-12-10', false).key, 'vencida'); // aguardando não pausa

// Pontos de outro mês ou anteriores à última mudança são ignorados.
r = tratAvaliar(base, { pontos: [['30/11/2026', 999], ['02/12/2026', 999]], faixaAtual: 'atencao', kgAtual: 150, classificar, hojeIso: '2026-12-03' });
assert.equal(r.eventos.length, 0);

// Comentários sem tratativa viram grupos da aba: item × mês e NF por nota;
// eventos, vínculos antigos e comentários de tratativa ficam fora.
vm.runInContext(`var varComCausaDe = t => (/^Causa: ([^.]+)\./.exec(t || '') || [])[1] || null;
var _varComs = [
  { id: 1, central: "D'AGUA", material: 'AREIA', data: '2026-10-05', created_at: '2026-10-05T10:00', texto: 'Causa: Medição / cubagem. a', autor_nome: 'Ana' },
  { id: 2, central: "D'AGUA", material: 'AREIA', data: '2026-10-20', created_at: '2026-10-20T10:00', texto: 'Causa: Perda física. b' },
  { id: 3, central: 'X', material: 'BRITA', data: '2026-11-02', created_at: '2026-11-02T10:00', texto: 'c' },
  { id: 4, nf_chave: '123|999', central: 'X', data: '2026-11-03', created_at: '2026-11-03T10:00', texto: 'NF 999 (FORN SA): atraso' },
  { id: 5, central: 'X', material: 'BRITA', data: '2026-11-02', tipo: 'evento', texto: 'auto' },
  { id: 6, central: 'X', material: 'BRITA', data: '2026-11-02', oc_id: 'OC-1' },
  { id: 7, central: 'X', material: 'BRITA', data: '2026-12-02', tratativa_id: 't1', texto: 'd' },
];`, ctx);
const grupos = ctx.tratComentariosAvulsos();
assert.equal(grupos.length, 3);
const areia = grupos.find(g => g.material === 'AREIA');
assert.equal(areia.comentarios.length, 2);
assert.equal(areia.motivo, 'Perda física');
assert.equal(areia.dataAbertura, '2026-10-05');
assert.ok(!areia.id.includes("'"));
const nf = grupos.find(g => g.nf);
assert.equal(nf.nfs, '999');
assert.equal(nf.fornecedor, 'FORN SA');

console.log('tratativas: ok');
