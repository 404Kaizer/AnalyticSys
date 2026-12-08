'use strict';

// ═══════════════════════════════════════════════════════════
// IA — busca nos dados do sistema (SOMENTE LEITURA)
// A IA (Claude Code via ponte local, ver assistente.js) pede "descrever" e
// "consultar"; tudo roda aqui, no navegador, e só o resultado (limitado)
// volta. Nunca grava nem altera o state.
// ponytail: filtro/agrupamento genérico numa passada única pela tabela, sem
// índices. Em ~1 milhão de linhas custa na casa de 1 s por consulta; se a IA
// passar a fazer muitas consultas pesadas, o próximo passo é reaproveitar os
// índices de getLancIndex/getSapIndex para filtros por central/material.
// ═══════════════════════════════════════════════════════════

const _IAQ_TABELAS = {
  entradas: 'Notas fiscais de ENTRADA de material (chegadas)',
  saidas: 'SAÍDAS de material (ordens de serviço)',
  lancamentos: 'AFERIÇÕES do estoque físico das usinas: cada linha é o SALDO (peso, kg) de um material numa central numa data (dtLanc). NÃO são entradas nem saídas e não movimentam estoque: nunca some pesos de datas diferentes; para "quanto tem" use o último lançamento até a data (ordene por dtLanc desc, limite 1)',
  sap: 'Movimentações contábeis do SAP (campo movimento: entradas, saídas e ajustes)',
  custosSap: 'Saldo de estoque e valor contábil mensal do SAP por central e material (campos ano e mes)',
  ocorrencias: 'Ocorrências',
  materiais: 'Cadastro de materiais',
  filiais: 'Cadastro de centrais (filiais)',
  ajustesSistemicos: 'Documentos de Ajuste de Inventário (DAI)',
  notasAjuste: 'Notas de crédito/débito de ajuste',
  fatoresConversao: 'Fatores de conversão de unidade para kg',
};
const _IAQ_MAX_AGRUPADO = 500;
const _IAQ_MAX_LISTA = 500;
// ponytail: teto por aba do Excel; acima disso o navegador sofre para montar o arquivo. Subir só com escrita em blocos.
const _IAQ_MAX_EXCEL = 200_000;
const _IAQ_FUNCOES = ['soma', 'media', 'contagem', 'min', 'max', 'distintos'];

function _iaqTexto(v) {
  return String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Data → número comparável AAAAMMDD (aceita DD/MM/AAAA, AAAA-MM-DD, Date).
function _iaqDataKey(v) {
  if (typeof v === 'string') {
    let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v);
    if (m) return +m[3] * 10000 + +m[2] * 100 + +m[1];
    m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
    return m ? +m[1] * 10000 + +m[2] * 100 + +m[3] : null;
  }
  if (v instanceof Date && !isNaN(v)) return v.getFullYear() * 10000 + (v.getMonth() + 1) * 100 + v.getDate();
  return null;
}

function _iaqNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'string' && /^\s*-?\d+([.,]\d+)?\s*$/.test(v)) return Number(v.replace(',', '.'));
  return NaN;
}

function _iaqVazio(v) { return v == null || v === ''; }

// Campos e tipos (numero | data | texto | booleano) vistos numa amostra do começo e do fim da tabela.
function _iaqCampos(linhas) {
  const amostra = linhas.length <= 400 ? linhas : [...linhas.slice(0, 200), ...linhas.slice(-200)];
  const campos = new Map();
  for (const r of amostra) {
    if (!r || typeof r !== 'object') continue;
    for (const k of Object.keys(r)) {
      const v = r[k];
      if (typeof v === 'object' && v !== null && !(v instanceof Date)) continue; // listas/objetos ficam de fora
      const c = campos.get(k) || { votos: { numero: 0, data: 0, texto: 0, booleano: 0 }, exemplo: undefined };
      campos.set(k, c);
      if (_iaqVazio(v)) continue;
      const tipo = typeof v === 'number' ? 'numero' : typeof v === 'boolean' ? 'booleano' : _iaqDataKey(v) !== null ? 'data' : 'texto';
      c.votos[tipo]++;
      if (c.exemplo === undefined) c.exemplo = v instanceof Date ? _iaqDataKey(v) : v;
    }
  }
  const saida = new Map();
  for (const [k, c] of campos) {
    const tipo = Object.entries(c.votos).sort((a, b) => b[1] - a[1])[0];
    saida.set(k, { tipo: tipo[1] ? tipo[0] : 'texto', exemplo: c.exemplo });
  }
  return saida;
}

function iaDescrever(est) {
  est = est || state;
  const tabelas = [];
  for (const [nome, descricao] of Object.entries(_IAQ_TABELAS)) {
    const linhas = est[nome];
    if (!Array.isArray(linhas)) continue;
    tabelas.push({
      nome, descricao, linhas: linhas.length,
      campos: [..._iaqCampos(linhas)].map(([campo, c]) => ({ nome: campo, tipo: c.tipo, exemplo: typeof c.exemplo === 'string' ? c.exemplo.slice(0, 40) : c.exemplo })),
    });
  }
  return { observacoes: 'Pesos (peso, estoque) estão em kg; valores (valorTotal, custo) em reais (R$). Datas em DD/MM/AAAA. ATENÇÃO: lancamentos são aferições de SALDO do estoque físico (não movimento): entradas e saídas movimentam o estoque; lançamentos medem quanto existe.', tabelas };
}

function _iaqPredicado(f, tipos, cacheTexto) {
  const campo = f.campo;
  if (!tipos.has(campo)) throw new Error(`Campo "${campo}" não existe. Campos: ${[...tipos.keys()].join(', ')}`);
  const tipo = tipos.get(campo).tipo;
  const op = String(f.op || '').toLowerCase().trim();
  const norm = v => { let t = cacheTexto.get(v); if (t === undefined) { t = _iaqTexto(v); cacheTexto.set(v, t); } return t; };
  const get = r => r[campo];

  if (op === 'vazio') return r => _iaqVazio(get(r));
  if (op === 'preenchido') return r => !_iaqVazio(get(r));

  // data/numero comparam por chave numérica; o resto, por texto normalizado.
  const chave = tipo === 'data' ? _iaqDataKey : tipo === 'numero' ? _iaqNum : null;
  const conv = v => {
    const k = chave ? chave(v) : norm(v);
    if (chave && (k === null || Number.isNaN(k))) throw new Error(`Valor inválido para "${campo}" (${tipo}): ${JSON.stringify(v)}`);
    return k;
  };
  const doRegistro = chave ? (r => chave(get(r))) : (r => norm(get(r)));
  const comparavel = chave ? (x => x !== null && !Number.isNaN(x)) : (x => x !== '');

  switch (op) {
    case '=': case '==': case '!=': case '<>': {
      const a = conv(f.valor), aNum = chave ? NaN : _iaqNum(f.valor);
      // Código/nota em texto ("0003") também casa com o número pedido (3).
      const igual = r => doRegistro(r) === a || (!Number.isNaN(aNum) && _iaqNum(get(r)) === aNum);
      return op === '=' || op === '==' ? igual : r => !igual(r);
    }
    case 'contem': { const a = norm(f.valor); return r => norm(get(r)).includes(a); }
    case 'nao_contem': { const a = norm(f.valor); return r => !norm(get(r)).includes(a); }
    case '>': case '>=': case '<': case '<=': {
      const a = chave ? conv(f.valor) : _iaqNum(f.valor);
      if (!chave && Number.isNaN(a)) throw new Error(`"${campo}" é texto: use "=" ou "contem" (ou informe um número).`);
      const lido = chave ? doRegistro : (r => _iaqNum(get(r)));
      return op === '>' ? r => { const x = lido(r); return comparavel(x) && x > a; }
        : op === '>=' ? r => { const x = lido(r); return comparavel(x) && x >= a; }
        : op === '<' ? r => { const x = lido(r); return comparavel(x) && x < a; }
        : r => { const x = lido(r); return comparavel(x) && x <= a; };
    }
    case 'entre': {
      if (!Array.isArray(f.valor) || f.valor.length !== 2) throw new Error('"entre" pede valor [inicio, fim].');
      const a = chave ? conv(f.valor[0]) : _iaqNum(f.valor[0]), b = chave ? conv(f.valor[1]) : _iaqNum(f.valor[1]);
      if (Number.isNaN(a) || Number.isNaN(b)) throw new Error(`"${campo}" é texto: "entre" só serve para número ou data.`);
      const lido = chave ? doRegistro : (r => _iaqNum(get(r)));
      return r => { const x = lido(r); return comparavel(x) && x >= a && x <= b; };
    }
    case 'em': {
      if (!Array.isArray(f.valor)) throw new Error('"em" pede uma lista de valores.');
      const conjunto = new Set(f.valor.map(conv));
      const nums = chave ? null : new Set(f.valor.map(_iaqNum).filter(n => !Number.isNaN(n)));
      return r => conjunto.has(doRegistro(r)) || (nums !== null && nums.size > 0 && nums.has(_iaqNum(get(r))));
    }
    default: throw new Error(`Operador "${f.op}" desconhecido. Use: =, !=, contem, nao_contem, >, >=, <, <=, entre, em, vazio, preenchido.`);
  }
}

// "campo" ou "campo:mes|ano|dia" → { campo, nome, valor(r) }
function _iaqAgrupador(spec, tipos) {
  const [campo, gran] = String(spec).split(':');
  if (!tipos.has(campo)) throw new Error(`Campo "${campo}" não existe. Campos: ${[...tipos.keys()].join(', ')}`);
  const nome = gran ? `${campo}:${gran}` : campo;
  if (tipos.get(campo).tipo === 'data') {
    const g = gran || 'dia', p = n => String(n).padStart(2, '0');
    if (!['dia', 'mes', 'ano'].includes(g)) throw new Error(`Granularidade "${gran}" inválida: use dia, mes ou ano.`);
    return {
      nome,
      valor: r => {
        const k = _iaqDataKey(r[campo]);
        if (k === null) return '(sem data)';
        const a = Math.floor(k / 10000), m = Math.floor(k / 100) % 100, d = k % 100;
        return g === 'ano' ? String(a) : g === 'mes' ? `${a}-${p(m)}` : `${a}-${p(m)}-${p(d)}`;
      },
    };
  }
  return { nome, valor: r => (_iaqVazio(r[campo]) ? '(vazio)' : r[campo]) };
}

const _iaqRound = x => (Number.isFinite(x) ? Math.round(x * 100) / 100 : x);

// opc.excel: sem os limites da resposta à IA (o resultado vai inteiro para a planilha).
function _iaqLimite(pedido, padrao, max, opc) {
  const n = parseInt(pedido.limite, 10);
  return opc.excel ? Math.min(n > 0 ? n : _IAQ_MAX_EXCEL, _IAQ_MAX_EXCEL) : Math.min(Math.max(n || padrao, 1), max);
}

function iaConsultar(pedido, est, opc = {}) {
  est = est || state;
  try {
    pedido = pedido || {};
    const linhas = est[pedido.tabela];
    if (!_IAQ_TABELAS[pedido.tabela] || !Array.isArray(linhas)) {
      return { erro: `Tabela "${pedido.tabela}" desconhecida.`, tabelas: Object.keys(_IAQ_TABELAS) };
    }
    const tipos = _iaqCampos(linhas);
    const cacheTexto = new Map();
    const filtros = (pedido.filtros || []).map(f => _iaqPredicado(f, tipos, cacheTexto));
    const passa = r => { for (let i = 0; i < filtros.length; i++) if (!filtros[i](r)) return false; return true; };

    const agrupar = (pedido.agrupar || []).map(s => _iaqAgrupador(s, tipos));
    const metricasPedidas = (pedido.metricas || []).map(m => {
      const fn = String(m.fn || '').toLowerCase();
      if (!_IAQ_FUNCOES.includes(fn)) throw new Error(`Função "${m.fn}" desconhecida. Use: ${_IAQ_FUNCOES.join(', ')}.`);
      if (fn !== 'contagem' && !tipos.has(m.campo)) throw new Error(`Métrica "${fn}" pede um campo existente. Campos: ${[...tipos.keys()].join(', ')}`);
      if (m.campo && !tipos.has(m.campo)) throw new Error(`Campo "${m.campo}" não existe.`);
      return { fn, campo: m.campo, nome: m.campo ? `${fn}_${m.campo}` : fn };
    });

    if (!agrupar.length && !metricasPedidas.length) return _iaqListar(pedido, linhas, passa, tipos, opc);

    const metricas = metricasPedidas.length ? metricasPedidas : [{ fn: 'contagem', nome: 'contagem' }];
    const novo = () => metricas.map(() => ({ n: 0, soma: 0, min: Infinity, max: -Infinity, set: null }));
    const acumular = (acc, r) => {
      for (let i = 0; i < metricas.length; i++) {
        const m = metricas[i], a = acc[i], v = m.campo ? r[m.campo] : 1;
        if (m.fn === 'contagem') { if (!m.campo || !_iaqVazio(v)) a.n++; continue; }
        if (m.fn === 'distintos') { if (!_iaqVazio(v)) (a.set || (a.set = new Set())).add(v); continue; }
        const x = _iaqNum(v);
        if (Number.isNaN(x)) continue;
        a.n++; a.soma += x; if (x < a.min) a.min = x; if (x > a.max) a.max = x;
      }
    };
    const resultadoDe = acc => Object.fromEntries(metricas.map((m, i) => {
      const a = acc[i];
      const v = m.fn === 'contagem' ? a.n : m.fn === 'distintos' ? (a.set ? a.set.size : 0)
        : !a.n ? null : m.fn === 'soma' ? a.soma : m.fn === 'media' ? a.soma / a.n : m.fn === 'min' ? a.min : a.max;
      return [m.nome, v === null ? null : _iaqRound(v)];
    }));

    const grupos = new Map(), geral = novo();
    let filtradas = 0;
    for (let i = 0; i < linhas.length; i++) {
      const r = linhas[i];
      if (!r || !passa(r)) continue;
      filtradas++;
      acumular(geral, r);
      if (!agrupar.length) continue;
      const valores = agrupar.map(g => g.valor(r));
      const chave = valores.length === 1 ? String(valores[0]) : valores.join('\u0001');
      let g = grupos.get(chave);
      if (!g) { g = { valores, acc: novo() }; grupos.set(chave, g); }
      acumular(g.acc, r);
    }

    const resposta = { tabela: pedido.tabela, linhasNaTabela: linhas.length, linhasFiltradas: filtradas, total: resultadoDe(geral) };
    if (agrupar.length) {
      let saida = [...grupos.values()].map(g => ({
        ...Object.fromEntries(agrupar.map((a, i) => [a.nome, g.valores[i]])), ...resultadoDe(g.acc),
      }));
      const por = pedido.ordenar?.por || metricas[0].nome;
      if (saida.length && !(por in saida[0])) throw new Error(`Não dá para ordenar por "${por}". Opções: ${Object.keys(saida[0]).join(', ')}`);
      const asc = String(pedido.ordenar?.dir || (pedido.ordenar?.por && agrupar.some(a => a.nome === por) ? 'asc' : 'desc')).toLowerCase() === 'asc';
      saida.sort((a, b) => {
        const x = a[por], y = b[por];
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'pt-BR');
        return asc ? c : -c;
      });
      const limite = _iaqLimite(pedido, 30, _IAQ_MAX_AGRUPADO, opc);
      resposta.grupos = saida.length;
      resposta.resultado = saida.slice(0, limite);
      if (saida.length > limite) resposta.aviso = `Mostrando ${limite} de ${saida.length} grupos; use "limite" (até ${_IAQ_MAX_AGRUPADO}) ou filtre mais.`;
    }
    return resposta;
  } catch (err) {
    return { erro: err.message };
  }
}

function _iaqListar(pedido, linhas, passa, tipos, opc = {}) {
  const limite = _iaqLimite(pedido, 20, _IAQ_MAX_LISTA, opc);
  const campos = pedido.campos?.length ? pedido.campos : [...tipos.keys()].slice(0, opc.excel ? Infinity : 12);
  for (const c of campos) if (!tipos.has(c)) throw new Error(`Campo "${c}" não existe. Campos: ${[...tipos.keys()].join(', ')}`);
  const por = pedido.ordenar?.por;
  if (por && !tipos.has(por)) throw new Error(`Não dá para ordenar por "${por}". Campos: ${[...tipos.keys()].join(', ')}`);

  let filtradas = 0;
  const achadas = [];
  for (let i = 0; i < linhas.length; i++) {
    const r = linhas[i];
    if (!r || !passa(r)) continue;
    filtradas++;
    if (por || achadas.length < limite) achadas.push(r); // sem ordem pedida, basta o começo da tabela
  }
  if (por) {
    const t = tipos.get(por).tipo;
    const k = t === 'data' ? (r => _iaqDataKey(r[por])) : t === 'numero' ? (r => _iaqNum(r[por])) : (r => _iaqTexto(r[por]));
    const asc = String(pedido.ordenar.dir || 'asc').toLowerCase() === 'asc';
    achadas.sort((a, b) => {
      const x = k(a), y = k(b);
      const c = typeof x === 'string' ? x.localeCompare(y) : (x ?? -Infinity) - (y ?? -Infinity);
      return asc ? c : -c;
    });
  }
  const corte = v => (typeof v === 'string' && v.length > 120 && !opc.excel ? v.slice(0, 120) + '…' : v instanceof Date && !opc.excel ? _iaqDataKey(v) : v);
  const resposta = {
    tabela: pedido.tabela, linhasNaTabela: linhas.length, linhasFiltradas: filtradas,
    resultado: achadas.slice(0, limite).map(r => Object.fromEntries(campos.map(c => [c, corte(r[c])]))),
  };
  if (filtradas > limite) resposta.aviso = `Mostrando ${limite} de ${filtradas} registros${por ? '' : ' (ordem da tabela)'}.`;
  return resposta;
}


// ── Excel pedido pela IA: cada aba é uma consulta completa; baixa no PC e só o resumo volta. ──
const _IAQ_MAX_ABAS = 10;

function iaGerarExcel(pedido, est) {
  if (typeof XLSX === 'undefined' || !XLSX.utils) return { erro: 'Biblioteca de Excel não carregou nesta página. Recarregue e tente de novo.' };
  const abas = Array.isArray(pedido?.abas) ? pedido.abas : [];
  if (!abas.length || abas.length > _IAQ_MAX_ABAS) return { erro: `Informe de 1 a ${_IAQ_MAX_ABAS} abas.` };
  const U = XLSX.utils, wb = U.book_new(), usados = new Set(), resumo = [];
  for (const aba of abas) {
    const r = iaConsultar(aba, est, { excel: true });
    let nome = String(aba.nome || aba.tabela || 'Dados').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Dados';
    for (let i = 2; usados.has(nome.toUpperCase()); i++) nome = nome.slice(0, 28) + ' ' + i;
    usados.add(nome.toUpperCase());
    if (r.erro) return { erro: `Aba "${nome}": ${r.erro}` };
    // Sem agrupar e sem métrica só há total: vira uma linha.
    const linhas = r.resultado || [r.total];
    const cols = linhas.length ? Object.keys(linhas[0]) : [];
    const titulos = aba.titulos && typeof aba.titulos === 'object' ? aba.titulos : {};
    const celula = v => {
      if (v instanceof Date) return v;
      if (typeof v !== 'string') return v ?? '';
      let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v) || /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
      if (m) return m[1].length === 4 ? new Date(+m[1], m[2] - 1, +m[3]) : new Date(+m[3], m[2] - 1, +m[1]);
      m = /^(\d{4})-(\d{2})$/.exec(v); // agrupado por mês
      return m ? `${m[2]}/${m[1]}` : v;
    };
    const aoa = [cols.map(c => String(titulos[c] || c)), ...linhas.map(l => cols.map(c => celula(l[c])))];
    if (r.resultado && r.total && aba.agrupar?.length) aoa.push(cols.map((c, i) => (c in r.total ? r.total[c] : i === 0 ? 'Total' : '')));
    const ws = U.aoa_to_sheet(aoa, { cellDates: true });
    const larg = cols.map((c, j) => ({ wch: Math.min(60, Math.max(8, ...aoa.slice(0, 500).map(l => (l[j] instanceof Date ? 10 : String(l[j] ?? '').length + 2)))) }));
    for (let i = 1; i < aoa.length; i++) for (let j = 0; j < cols.length; j++) {
      const x = ws[U.encode_cell({ r: i, c: j })];
      if (x?.t === 'n') x.z = Number.isInteger(x.v) ? '#,##0' : '#,##0.00';
      else if (x?.t === 'd') x.z = 'dd/mm/yyyy';
    }
    ws['!cols'] = larg;
    if (cols.length) ws['!autofilter'] = { ref: U.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: cols.length - 1 } }) };
    U.book_append_sheet(wb, ws, nome);
    resumo.push({ aba: nome, linhas: linhas.length, ...(linhas.length >= _IAQ_MAX_EXCEL ? { aviso: `Cortada em ${_IAQ_MAX_EXCEL} linhas.` } : {}) });
  }
  const arquivo = (String(pedido.arquivo || 'Consulta').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Consulta') + '.xlsx';
  XLSX.writeFile(wb, arquivo);
  return { arquivo, abas: resumo, observacao: 'Arquivo baixado no PC de quem perguntou.' };
}
