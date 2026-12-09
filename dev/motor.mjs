// Motor de consulta do "Postgres" falso (ver dev/LEIAME.md). Roda no
// servidor: o dev/fake-supabase.js só monta a consulta e manda pra cá.
//
// ponytail: sem RLS de verdade — só esconde linha de outro dono pra quem
// não é ADM (exceto TABELAS_GLOBAIS); sem SQL, triggers nem trava de mês
// fechado no banco. Testar isso exige o Supabase real.
import { randomUUID } from 'node:crypto';

export const TABELAS_GLOBAIS = new Set(['profiles', 'periodo_fechamentos', 'periodo_fechamento_log', 'custos_sap',
  'mensagens', 'admin_alerts', 'base_pacotes', 'solicitacoes', 'solicitacao_fornecedores', 'record_integrations',
  'tratativas', 'variacao_comentarios', 'contatos_escalonamento', 'analistas_categoria']);   // "todos leem tudo" na produção

const cmp = (a, b) => (a == null) - (b == null) || (a < b ? -1 : a > b ? 1 : 0);
const comoRegex = p => new RegExp('^' + String(p).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$');
const OPS = {
  eq: (v, x) => String(v) === String(x), neq: (v, x) => String(v) !== String(x),
  gt: (v, x) => cmp(v, x) > 0, gte: (v, x) => cmp(v, x) >= 0, lt: (v, x) => cmp(v, x) < 0, lte: (v, x) => cmp(v, x) <= 0,
  in: (v, x) => (Array.isArray(x) ? x : String(x).replace(/^\(|\)$/g, '').split(',')).map(String).includes(String(v)),
  is: (v, x) => (x === null || x === 'null') ? v == null : v === (x === 'true' || x === true),
  like: (v, x) => comoRegex(x).test(String(v ?? '')), ilike: (v, x) => new RegExp(comoRegex(x).source, 'i').test(String(v ?? '')),
  contains: (v, x) => Array.isArray(v) ? [].concat(x).every(i => v.includes(i)) : Object.entries(x || {}).every(([k, y]) => v?.[k] === y),
};
OPS.cs = OPS.contains;
const operador = op => OPS[op] || (() => { console.warn(`[Base teste] operador '${op}' não é simulado.`); return true; });

// Separa por vírgula fora de parênteses: 'a.eq.1,and(b.eq.2,c.eq.3)'.
const partes = s => { const out = []; let n = 0, ini = 0; s = String(s);
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === '(') n++; else if (s[i] === ')') n--;
    else if ((s[i] === ',' && !n) || i === s.length) { out.push(s.slice(ini, i)); ini = i + 1; }
  }
  return out.filter(Boolean);
};
// .or('a.eq.1,b.is.null,and(c.eq.2,d.eq.3)') — in.(x,y) com vírgula interna não é suportado.
const parseOr = s => partes(s).map(t => {
  const grupo = t.match(/^(and|or)\((.*)\)$/);
  if (grupo) { const fs = parseOr(grupo[2]); return grupo[1] === 'and' ? r => fs.every(f => f(r)) : r => fs.some(f => f(r)); }
  const [col, op, ...resto] = t.split('.');
  return op === 'not' ? r => !operador(resto[0])(r[col], resto.slice(1).join('.')) : r => operador(op)(r[col], resto.join('.'));
});

// Filtro vem como dado: [col, op, val] | ['or', texto] | [col, 'not', op, val].
function filtro([col, op, a, b]) {
  if (col === 'or') { const fs = parseOr(op); return r => fs.some(f => f(r)); }
  if (op === 'not') return r => !operador(a)(r[col], b);
  return r => operador(op)(r[col], a);
}

function fechar(q, data, count) {
  if (q.unico && Array.isArray(data)) {
    if (data.length > 1 || (q.unico === 'single' && data.length === 0)) {
      return { data: null, error: { code: 'PGRST116', message: `JSON object requested, ${data.length} rows returned` }, count, status: 406 };
    }
    data = data[0] ?? null;
  }
  return { data, error: null, count: q.count ? count : null, status: 200 };
}

function selecionar(linhas, q, fs, ver) {
  let data = linhas.filter(r => ver(r) && fs.every(f => f(r)));
  for (const [c, asc] of [...(q.ordem || [])].reverse()) data.sort((a, z) => (asc ? 1 : -1) * cmp(a[c], z[c]));
  const count = data.length;
  if (q.rng) data = data.slice(q.rng[0], q.rng[1] + 1);
  if (q.lim != null) data = data.slice(0, q.lim);
  return fechar(q, q.head ? null : data, count);
}

// RPCs usadas pelo app; o resto devolve [].
function rpc(tabelas, nome, args) {
  const adm = tabelas.profiles.find(p => p.role === 'admin');
  if (nome.startsWith('padrao_adm_')) return (tabelas[nome.slice(11)] || []).filter(r => r.user_id === adm.id);   // insumos espelha o cadastro do ADM
  if (nome === 'usuarios_presenca') return tabelas.profiles;
  if (nome === 'admin_list_auth_users') return tabelas.profiles.map(p => ({ ...p, last_sign_in_at: null, banned_until: null }));
  console.info(`[Base teste] rpc('${nome}') sem simulação — devolvendo [].`);
  return [];
}

// Executa uma consulta. Devolve { resposta, mudou } — mudou = precisa salvar.
export function executar(tabelas, q) {
  const usuario = q.usuario || {};
  const fs = (q.filtros || []).map(filtro);
  if (q.rpc) {
    const d = rpc(tabelas, q.rpc, q.args);
    return { resposta: Array.isArray(d) ? selecionar(d, q, fs, () => true) : { data: d, error: null }, mudou: false };
  }
  const nome = q.tabela;
  const linhas = tabelas[nome] || (tabelas[nome] = []);
  const ver = r => usuario.role === 'admin' || TABELAS_GLOBAIS.has(nome) || r.user_id == null || r.user_id === usuario.id;
  if (q.op === 'select') return { resposta: selecionar(linhas, q, fs, ver), mudou: false };

  const passa = r => ver(r) && fs.every(f => f(r));
  const novo = r => ({ id: randomUUID(), created_at: new Date().toISOString(), user_id: usuario.id, ...r });
  const opts = q.opts || {};
  let data;
  if (q.op === 'insert') {
    data = [].concat(q.payload).map(novo);
    linhas.push(...data);
  } else if (q.op === 'upsert') {
    const chaves = (opts.onConflict || 'id').split(',').map(s => s.trim());
    data = [].concat(q.payload).map(p => {
      const r = novo(p);
      const existente = linhas.find(l => chaves.every(k => String(l[k]) === String(r[k])));
      if (!existente) { linhas.push(r); return r; }
      if (!opts.ignoreDuplicates) Object.assign(existente, p);
      return existente;
    });
  } else if (q.op === 'update') {
    data = linhas.filter(passa);
    data.forEach(r => Object.assign(r, q.payload));
  } else if (q.op === 'delete') {
    data = linhas.filter(passa);
    const fora = new Set(data);
    tabelas[nome] = linhas.filter(r => !fora.has(r));
  }
  return { resposta: fechar(q, q.retornar ? data : null, data.length), mudou: true };
}
