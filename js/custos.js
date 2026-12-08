// ══════════════════════════════════════════════════════════════════════
// CUSTOS — mapa de centrais e fornecedores, rotas, preços e alertas de NF.
// Só ADM + INSUMOS (navigate em ui.js, CSS em modules.css, RLS custos_*).
//
// Fonte: state.entradas (base compartilhada no IndexedDB). A central é a de
// DESTINO; compra ≠ destino vira selo "Transferência". Peso em kg pelos
// fatores de conversão das Configurações (_convertNfPesoToKg, ui.js).
// Preço em R$/t (agregado, aglomerante) ou R$/kg (aditivo, adição).
//
// Alerta de preço (regra do Hugo, 19/11/2026), por fornecedor + material +
// central, em ordem de emissão:
//   • "acima"/"abaixo": preço da NF acima/abaixo de TODAS as últimas 5 NFs
//     (com 2–4 anteriores, compara com as que existem); sem tolerância.
//   • "novo": primeira NF do fornecedor naquela central — exceto no 1º mês
//     da base, que não tem histórico para dizer se é novo.
//
// Coordenadas: tabela custos_geo (uma busca por CNPJ, reaproveitada por
// todos): BrasilAPI (CNPJ → endereço/CEP) → AwesomeAPI (CEP → lat/lng) →
// Nominatim (endereço) → centro do município (IBGE).
// Comentários: tabela custos_comentarios (fornecedor + material + central
// [+ NF]); cada um edita/apaga só o próprio.
// ══════════════════════════════════════════════════════════════════════

const CU_D3_URL = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js';
const CU_IBGE = 'https://servicodados.ibge.gov.br/api/v3/malhas/';
// Qualidade intermediária: a mínima deixava os contornos duros/poligonais no zoom de regional (Hugo, 26/11).
// ~3× maior (MG 1,8 MB), mas fica em cache no IndexedDB e é pintada no canvas. A máxima (MG 8,8 MB) pesa demais.
const CU_GEOJSON = 'formato=application/vnd.geo%2Bjson&qualidade=intermediaria';
const CU_UFS = { 11:'RO',12:'AC',13:'AM',14:'RR',15:'PA',16:'AP',17:'TO',21:'MA',22:'PI',23:'CE',24:'RN',25:'PB',26:'PE',27:'AL',28:'SE',29:'BA',31:'MG',32:'ES',33:'RJ',35:'SP',41:'PR',42:'SC',43:'RS',50:'MS',51:'MT',52:'GO',53:'DF' };
const CU_SER = ['--accent', '--teal', '--amber', '--purple', '--red', '--green'];
const CU_ALERTA = { acima: 'Acima das últimas 5', abaixo: 'Abaixo das últimas 5', novo: 'Fornecedor novo' };
const CU_MESES = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const CU_MESES_NOME = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

const CU = {
  // uf/reg/cen = onde o mapa está (navegação); regs/cens/mats/forns = filtros (vários itens).
  // mat/forn = o único material/fornecedor marcado (ou ''), derivado em _cuSync.
  rotas: new Map(), rotaFila: [], rotaTentou: new Set(), rotaRodando: false,
  cenarios: [], cenPar: new Map(), cenOf: new Map(), tarifas: new Map(), ed: null,
  F: { uf: '', reg: '', cen: '', mat: '', forn: '', div: false, regs: new Set(), cens: new Set(), mats: new Set(), forns: new Set() },
  L: { selos: false, cor: true, calor: false, esp: 'gasto', raio: 0 }, // esp: espessura da rota (gasto | frete por km); raio: km em volta da central (0 = desligado) // selos de alerta saíram do mapa (26/11): alertas ficam na gaveta e no tooltip
  sel: null, tab: 'nfs', pmat: null, cmpMat: null,
  mes: 0, viewAno: 0,           // mês selecionado (aaaamm)
  iniciado: false, base: null,  // promessa da carga única (d3, malha, cadastros)
  chave: '', NFS: [], porMes: new Map(), minYm: 0,
  unMat: new Map(), nomeForn: new Map(), fornMats: new Map(),
  cen: new Map(), geo: new Map(), cnpjPorNome: new Map(), fornCad: new Map(),
  coms: [], comPorChave: new Map(), comAtual: null, comEditId: null,
  br: null, mun: {}, munCarregando: {}, K: 1, W: 800, H: 600,
};

/* ───────── formatação ───────── */
const _cuNf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const _cuNf1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const _cuNf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const _cuNf4 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const _cuE = s => escapeHtml(String(s ?? ''));
const _cuBrl = v => 'R$ ' + _cuNf2.format(v);
const _cuBrlc = v => Math.abs(v) >= 1e6 ? 'R$ ' + _cuNf1.format(v / 1e6) + ' mi' : Math.abs(v) >= 1e3 ? 'R$ ' + _cuNf1.format(v / 1e3) + ' mil' : 'R$ ' + _cuNf0.format(v);
const _cuPct = v => (v > 0 ? '+' : '') + _cuNf1.format(v * 100) + '%';
const _cuU = m => CU.unMat.get(m) || 't';
const _cuPn = (m, p) => (_cuU(m) === 'kg' ? _cuNf4 : _cuNf2).format(p);     // número do preço
const _cuP = (m, p) => 'R$ ' + _cuPn(m, p) + '/' + _cuU(m);                  // preço com unidade
const _cuQ = (m, q) => _cuNf0.format(q) + ' ' + _cuU(m);
// Quantidade como veio na NF (na UN da nota).
const _cuNfQ = n => n.nq ? new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(n.nq) + ' ' + _cuUnLbl(n.un) : _cuQ(n.mat, n.qtd);
const _cuTon = kg => _cuNf0.format(kg / 1000) + ' t';
const _cuCss = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || getComputedStyle(document.body).getPropertyValue(n).trim();
const _cuDataNf = d => String(d % 100).padStart(2, '0') + '/' + String(Math.floor(d / 100) % 100).padStart(2, '0') + '/' + Math.floor(d / 10000);
const _cuYmTxt = ym => CU_MESES_NOME[(ym % 100) - 1] + ' de ' + Math.floor(ym / 100);
const _cuEspera = ms => new Promise(r => setTimeout(r, ms));
const _cuGroup = (arr, k) => arr.reduce((m, x) => { const key = typeof k === 'function' ? k(x) : x[k]; (m[key] || (m[key] = [])).push(x); return m; }, {});
function _cuDia(s) { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? +(m[3] + m[2] + m[1]) : 0; }
function _cuNomeNorm(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\b(LTDA|S ?A|EIRELI|ME|EPP|CIA|COMPANHIA)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

/* ───────── carga única ───────── */
function _cuScript(url) {
  return new Promise((ok, err) => {
    if (window.d3) return ok();
    const s = document.createElement('script');
    s.src = url; s.onload = ok; s.onerror = () => err(new Error('não carregou a biblioteca do mapa'));
    document.head.appendChild(s);
  });
}
function _cuRewind(fc) {
  // As malhas do IBGE vêm com anel no sentido que o d3 lê como "o globo
  // menos o polígono" — inverte o que tiver área maior que meio globo.
  // Área plana com sinal do anel externo (lng/lat): positiva = anti-horário → inverte. Igual ao teste com
  // d3.geoArea em 1.666 polígonos (MG, RJ, SP, Brasil), sem a conta esférica cara.
  const fix = poly => { const r = poly[0]; let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); if (a > 0) poly.forEach(x => x.reverse()); };
  (fc.features || [fc]).forEach(f => { const g = f.geometry || f; if (g.type === 'Polygon') fix(g.coordinates); else if (g.type === 'MultiPolygon') g.coordinates.forEach(fix); });
  return fc;
}
async function _cuFetchAll(tabela, cols, ordem) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await window.supabaseClient.from(tabela).select(cols).order(ordem).range(de, de + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
// Malhas do IBGE guardadas no navegador (IndexedDB 'custos-malhas'): baixa uma vez e reaproveita nas
// próximas aberturas. Malha muda raramente; trocar CU_MALHA_VER força baixar de novo.
const CU_MALHA_VER = 'v1|';
function _cuMalhaDb() {
  // Se o IndexedDB não responder em 1,5 s (bloqueado/indisponível), segue sem cache: o mapa nunca espera por ele.
  if (!CU._mdb) CU._mdb = new Promise(ok => { setTimeout(() => ok(null), 1500); try { const r = indexedDB.open('custos-malhas', 1); r.onupgradeneeded = () => r.result.createObjectStore('m'); r.onsuccess = () => ok(r.result); r.onerror = r.onblocked = () => ok(null); } catch (_) { ok(null); } });
  return CU._mdb;
}
async function _cuMalha(url) {
  const db = await _cuMalhaDb(), k = CU_MALHA_VER + url;
  if (db) { const g = await new Promise(ok => { try { const q = db.transaction('m').objectStore('m').get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); } catch (_) { ok(null); } }); if (g) return g; }
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) return null;
  const g = await r.json();
  if (db) try { db.transaction('m', 'readwrite').objectStore('m').put(g, k); } catch (_) { /* sem espaço: segue sem cache */ }
  return g;
}
function _cuGarantirBase() {
  if (CU.base) return CU.base;
  CU.base = (async () => {
    await _cuScript(CU_D3_URL);
    const sb = !!window.supabaseClient;
    const [br, filiais, geo, coms, forns, fretes, rotas, cenarios, tarifas] = await Promise.all([
      _cuMalha(CU_IBGE + 'paises/BR?' + CU_GEOJSON + '&intrarregiao=UF').then(g => { if (!g) throw new Error('malha do IBGE indisponível'); return g; }),
      sb ? _cuFetchAll('filiais', 'origem, alias, cnpj, regional, uf', 'alias').catch(() => []) : [],
      sb ? _cuFetchAll('custos_geo', '*', 'cnpj').catch(e => { console.warn('[Custos] custos_geo:', e); return []; }) : [],
      sb ? _cuFetchAll('custos_comentarios', '*', 'created_at').catch(e => { console.warn('[Custos] custos_comentarios:', e); return []; }) : [],
      sb ? _cuFetchAll('cob_fornecedores', 'nome, cnpj', 'cnpj').catch(() => []) : [],
      sb ? _cuFetchAll('custos_frete', '*', 'created_at').catch(e => { console.warn('[Custos] custos_frete (rodou o SQL 20261119_custos_frete?):', e); return []; }) : [],
      sb ? _cuFetchAll('custos_rotas', '*', 'central').catch(e => { console.warn('[Custos] custos_rotas (rodou o SQL 20261126_custos_rotas?):', e); return []; }) : [],
      sb ? _cuFetchAll('custos_cenarios', '*', 'created_at').catch(e => { console.warn('[Custos] custos_cenarios (rodou o SQL 20261127_custos_cenarios?):', e); return []; }) : [],
      sb ? _cuFetchAll('custos_pedagio_tarifas', '*', 'praca').catch(e => { console.warn('[Custos] custos_pedagio_tarifas:', e); return []; }) : [],
    ]);
    CU.br = _cuRewind(br);
    _cuMontarCentrais([...(state.filiais || []), ...filiais]);
    geo.forEach(g => CU.geo.set(g.cnpj, g));
    _cuSetComs(coms);
    _cuSetFrete(fretes);
    _cuSetRotas(rotas); _cuCenSet(cenarios); _cuTarSet(tarifas);
    forns.forEach(f => { const c = String(f.cnpj || '').replace(/\D/g, ''); if (c.length === 14) { CU.cnpjPorNome.set(_cuNomeNorm(f.nome), c); CU.fornCad.set(c, f.nome || c); } });
    _cuMapaInit();
    if (sb) {
      // ponytail: recarrega a tabela inteira a cada mudança (é pequena); se crescer, aplicar só o payload.
      window.supabaseClient.channel('custos_comentarios')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'custos_comentarios' }, () => _cuRecarregarComs())
        .subscribe();
      window.supabaseClient.channel('custos_frete')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'custos_frete' }, () => _cuRecarregarFrete())
        .subscribe();
      window.supabaseClient.channel('custos_cenarios')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'custos_cenarios' }, () => _cuCenRecarregar())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'custos_pedagio_tarifas' }, () => _cuTarRecarregar())
        .subscribe();
    }
  })().catch(e => { CU.base = null; throw e; });
  return CU.base;
}
function _cuMontarCentrais(lista) {
  // Mesma central aparece no cadastro de vários usuários: fica a linha mais completa.
  const score = f => (String(f.cnpj || '').replace(/\D/g, '').length === 14 ? 2 : 0) + (f.regional ? 1 : 0) + (f.uf ? 1 : 0);
  lista.forEach(f => {
    const alias = String(f.alias || '').trim(); if (!alias) return;
    const atual = CU.cen.get(alias);
    if (atual && atual._s >= score(f)) return;
    const cnpj = String(f.cnpj || '').replace(/\D/g, '');
    CU.cen.set(alias, { alias, nome: f.origem || alias, cnpj: cnpj.length === 14 ? cnpj : '', regional: String(f.regional || '').trim() || 'Sem regional', uf: String(f.uf || '').toUpperCase(), _s: score(f) });
  });
}

/* ───────── cálculo (uma passada na base; refeito só quando ela muda) ───────── */
// Categoria padronizada do material (agrupa o seletor do comparador) e unidade do preço.
function _cuCategoria(cat, mat) {
  let c = (typeof normalizeCategoriaMaterial === 'function' ? normalizeCategoriaMaterial(cat) : cat) || '';
  if (!c && typeof getCategoriaPorGrupo === 'function') c = getCategoriaPorGrupo(mat) || '';
  return c || 'Outros';
}
function _cuUnidade(cat, mat) {
  let c = (typeof normalizeCategoriaMaterial === 'function' ? normalizeCategoriaMaterial(cat) : cat) || '';
  if (!c && typeof getCategoriaPorGrupo === 'function') c = getCategoriaPorGrupo(mat) || '';
  return /aditiv|adi[cç][aã]o/i.test(c) ? 'kg' : 't';
}
async function _cuCalcularSeMudou() {
  const e = state.entradas || [];
  const chave = e.length + '|' + (e[e.length - 1]?.id || '') + '|' + CU.cnpjPorNome.size + '|' + (state.fatoresConversao || []).length;
  if (chave === CU.chave && CU.ents === e) return;
  if (CU.calcP) return CU.calcP; // aba aberta de novo durante o cálculo
  CU.calcP = _cuCalcular(e).then(() => { CU.chave = chave; }).finally(() => { CU.calcP = null; });
  return CU.calcP;
}
// Datas vêm como "dd/mm/aaaa" (fmtDate); poucas datas distintas → cache.
function _cuDiaC(cache, s) { let d = cache.get(s); if (d === undefined) { d = _cuDia(s); cache.set(s, d); } return d; }
async function _cuCalcular(ents) {
  // Base do ADM ~1 mi de linhas. Para não estourar memória nem travar a tela:
  //  • 1ª passada só agrupa ÍNDICES de linha por fornecedor › material › central
  //    (valores por linha em typed arrays temporários);
  //  • cada par vira arrays numéricos compactos (data, qtd, total, preço,
  //    alerta, faixa das últimas 5) — objeto por NF só no mês aberto (_cuMes);
  //  • cede a thread a cada bloco ("Calculando N%").
  // ponytail: ainda na thread principal; se ficar lento com a base real, mover a 1ª passada para um Worker.
  const t0 = performance.now(), N = ents.length;
  let pausa = t0; // cede a thread a cada ~50 ms de trabalho
  const dRow = new Int32Array(N), kgRow = new Float64Array(N), valRow = new Float64Array(N), pkgRow = new Float64Array(N);
  // UN que o fornecedor emitiu na NF e a quantidade como veio na nota: a tela mostra o preço nessa UN
  // (valor ÷ quantidade da nota, sem fator). t/kg convertidos ficam só para comparar entre fornecedores.
  const nqRow = new Float64Array(N), unRow = new Int8Array(N).fill(-1);
  CU.unList = []; const unIdx = new Map(), unDe = um => { const c = (typeof _normalizarUM === 'function' ? _normalizarUM(um) : String(um || '').toUpperCase()) || 'KG'; let i = unIdx.get(c); if (i === undefined) { i = CU.unList.length; CU.unList.push(c); unIdx.set(c, i); } return i; };
  const diaCache = new Map(), kgUnCache = new Map(), fkPorNome = new Map(), pares = new Map(), lista = [], nfFr = new Map();
  CU.unMat = new Map(); CU.catMat = new Map(); CU.nomeForn = new Map(); CU.fornMats = new Map(); CU.cenComCompra = new Set();
  for (let i = 0; i < N; i++) {
    if ((i & 0xfff) === 0 && performance.now() - pausa > 16) { _cuStatus(`Calculando ${Math.round(i / N * 70)}%`); await _cuEspera(0); pausa = performance.now(); }
    const r = ents[i];
    const cen = r.centralDestino || r.centralCompra, mat = r.material;
    if (!cen || cen === '—' || !mat) continue;
    const d = _cuDiaC(diaCache, r.dtEmissao) || _cuDiaC(diaCache, r.dtDescarga); if (!d) continue;
    const peso = Math.abs(num(r.peso)); if (!peso) continue;
    const um = r.um;
    let kgUn;
    if (!um || um === 'KG' || um === 'kg') kgUn = 1;
    else {
      const ck = um + '|' + mat + '|' + (r.fornecedor || '');
      kgUn = kgUnCache.get(ck);
      if (kgUn === undefined) { kgUn = num(_convertNfPesoToKg(1, um, mat, r.fornecedor)) || 0; kgUnCache.set(ck, kgUn); }
      if (!kgUn) continue;
    }
    const custo = Math.abs(num(r.custo));
    const val = Math.abs(num(r.valorTotal)) || peso * custo; if (!val) continue;
    const kg = peso * kgUn;
    dRow[i] = d; kgRow[i] = kg; valRow[i] = val; pkgRow[i] = custo ? custo / kgUn : val / kg; nqRow[i] = peso; unRow[i] = unDe(um);
    if (!CU.unMat.has(mat)) { CU.unMat.set(mat, _cuUnidade(r.categoria, mat)); CU.catMat.set(mat, _cuCategoria(r.categoria, mat)); }
    let fk = r.cnpjFornecedor;
    if (!fk || fk.length !== 14) {
      const nome = r.fornecedor || '';
      fk = fkPorNome.get(nome);
      if (!fk) { const nn = _cuNomeNorm(nome); fk = CU.cnpjPorNome.get(nn) || ('n:' + nn); fkPorNome.set(nome, fk); }
    }
    let pm = pares.get(fk); if (!pm) { pm = new Map(); pares.set(fk, pm); CU.nomeForn.set(fk, r.fornecedor || '—'); }
    let pc = pm.get(mat); if (!pc) { pc = new Map(); pm.set(mat, pc); }
    let p = pc.get(cen); if (!p) { p = { forn: fk, mat, cen, rows: [] }; pc.set(cen, p); lista.push(p); }
    p.rows.push(i);
    // Frete real por NF (todos os materiais da NF juntos): o CTe repetido nos itens conta uma vez (chave ou nº do CTe;
    // sem chave, o maior valor) e o peso total da NF serve para dividir o frete entre os materiais.
    const ft = r.freteTotal;
    if (ft > 0 && r.nf && r.nf !== '—') {
      const kn = fk + '|' + String(r.nf) + '|' + d; let o = nfFr.get(kn);
      if (!o) nfFr.set(kn, o = { kg: 0, fr: 0, sem: 0, v: null });
      o.kg += kg; const kf = r.freteChave || r.freteNumero;
      if (kf) { if (!o.v || !o.v.has(kf)) { (o.v || (o.v = new Set())).add(kf); o.fr += ft; } } else if (ft > o.sem) o.sem = ft;
    }
  }
  let minYm = Infinity;
  lista.forEach(p => { const i = p.rows.reduce((a, b) => dRow[b] < dRow[a] ? b : a); const ym = (dRow[i] / 100) | 0; if (ym < minYm) minYm = ym; });
  const meses = new Set(); let total = 0;
  const nfDe = i => { const v = ents[i].nf; return v && v !== '—' ? String(v) : ''; };
  for (let k = 0; k < lista.length; k++) {
    if (performance.now() - pausa > 16) { _cuStatus(`Calculando ${70 + Math.round(k / lista.length * 30)}%`); await _cuEspera(0); pausa = performance.now(); }
    const p = lista[k], rows = p.rows, n = rows.length;
    rows.sort((a, b) => dRow[a] - dRow[b] || (nfDe(a) < nfDe(b) ? -1 : nfDe(a) > nfDe(b) ? 1 : a - b));
    const un = CU.unMat.get(p.mat), f = un === 'kg' ? 1 : 1000, dec = un === 'kg' ? 1e4 : 100;
    const D = new Int32Array(n), Q = new Float64Array(n), T = new Float64Array(n), PR = new Float64Array(n), MN = new Float64Array(n), MX = new Float64Array(n);
    const AL = new Int8Array(n), BS = new Int8Array(n), RI = new Int32Array(n), TR = new Int32Array(n), NQ = new Float64Array(n), UN = new Int8Array(n);
    let FR = null; // frete real por NF — só nos pares que têm frete nas Entradas
    let m = 0;
    for (let j = 0; j < n;) {
      // Itens da mesma NF (mesmo número e data) viram uma NF só.
      const i0 = rows[j], nf = nfDe(i0);
      let kg = 0, val = 0, pk = 0, tr = -1, jj = j, kgF = 0, frSem = 0, nq = 0, un = unRow[i0];
      do {
        const i = rows[jj], r = ents[i];
        kg += kgRow[i]; val += valRow[i]; pk += pkgRow[i] * kgRow[i];
        if (unRow[i] === un) nq += nqRow[i]; else un = -2; // itens da mesma NF em UNs diferentes (raro)
        if (tr < 0 && r.centralCompra && r.centralDestino && r.centralCompra !== r.centralDestino) tr = i;
        if (r.freteTotal > 0) { kgF += kgRow[i]; if (!nf && r.freteTotal > frSem) frSem = r.freteTotal; } // sem nº de NF: maior valor do item
        jj++;
      } while (jj < n && nf && dRow[rows[jj]] === dRow[i0] && nfDe(rows[jj]) === nf);
      D[m] = dRow[i0]; Q[m] = kg / f; T[m] = val; NQ[m] = un >= 0 ? nq : 0; UN[m] = un >= 0 ? un : -1; PR[m] = Math.round(pk / kg * f * dec) / dec; RI[m] = i0; TR[m] = tr;
      // Frete da NF (todos os materiais) dividido pelo peso deste material: antes o frete inteiro do CTe
      // caía em cada material da NF e um aditivo de poucos kg ficava com o frete do caminhão todo.
      let fr = frSem;
      if (kgF > 0 && nf) { const o = nfFr.get(p.forn + '|' + nf + '|' + dRow[i0]); if (o && o.kg) fr = (o.fr + o.sem) * kgF / o.kg; }
      if (fr > 0) { if (!FR) FR = new Float64Array(n); FR[m] = fr; }
      const b = Math.min(m, 5);
      if (!b) AL[m] = ((D[m] / 100) | 0) !== minYm ? 3 : 0;   // 3 = fornecedor novo (nunca no 1º mês da base)
      else {
        let mn = Infinity, mx = -Infinity;
        for (let t = m - b; t < m; t++) { if (PR[t] < mn) mn = PR[t]; if (PR[t] > mx) mx = PR[t]; }
        MN[m] = mn; MX[m] = mx; BS[m] = b; AL[m] = PR[m] > mx ? 1 : PR[m] < mn ? 2 : 0;
      }
      meses.add((D[m] / 100) | 0); m++; j = jj;
    }
    // Alerta de CTe: frete por unidade fora da faixa dos últimos 5 CTe do mesmo par (mesma regra da NF).
    let ACL = null, CMN = null, CMX = null, CBS = null;
    if (FR) {
      ACL = new Int8Array(m); CMN = new Float64Array(m); CMX = new Float64Array(m); CBS = new Int8Array(m);
      const hist = [];
      for (let t = 0; t < m; t++) {
        if (!FR[t]) continue;
        const u = Math.round(FR[t] / Q[t] * dec) / dec, ult = hist.slice(-5);
        if (ult.length) { let mn = Infinity, mx = -Infinity; ult.forEach(v => { if (v < mn) mn = v; if (v > mx) mx = v; }); CMN[t] = mn; CMX[t] = mx; CBS[t] = ult.length; ACL[t] = u > mx ? 1 : u < mn ? 2 : 0; }
        hist.push(u);
      }
    }
    Object.assign(p, { n: m, D, Q, T, PR, MN, MX, AL, BS, RI, TR, FR, ACL, CMN, CMX, CBS, NQ, UN, dec, rows: null });
    total += m;
    (CU.fornMats.get(p.forn) || CU.fornMats.set(p.forn, new Set()).get(p.forn)).add(p.mat);
    CU.cenComCompra.add(p.cen);
    // Central que aparece nas Entradas mas não no cadastro.
    if (!CU.cen.has(p.cen)) CU.cen.set(p.cen, { alias: p.cen, nome: p.cen, cnpj: '', regional: 'Sem regional', uf: '', _s: -1 });
  }
  CU.ents = ents; CU.pares = lista; CU.meses = meses; CU.nNfs = total; CU.mesCache = new Map();
  CU.minYm = minYm === Infinity ? 0 : minYm;
  CU.mesesSel = (CU.mesesSel || []).filter(ym => meses.has(ym));
  if (!CU.mesesSel.length) CU.mesesSel = meses.size ? [Math.max(...meses)] : [];
  CU.mes = CU.mesesSel[CU.mesesSel.length - 1] || 0;
  console.info(`[Custos] ${N} linhas → ${total} NFs em ${lista.length} pares, ${Math.round(performance.now() - t0)} ms`);
}
// NFs de um mês como objetos (só o que a tela usa; cache dos últimos 8 meses abertos).
function _cuMes(ym) {
  if (!CU.pares) return [];
  let a = CU.mesCache.get(ym);
  if (a) return a;
  a = [];
  const lo = ym * 100, hi = ym * 100 + 99, ents = CU.ents;
  for (const p of CU.pares) {
    const D = p.D; let l = 0, h = p.n;
    while (l < h) { const mid = (l + h) >> 1; if (D[mid] < lo) l = mid + 1; else h = mid; }
    for (let k = l; k < p.n && D[k] <= hi; k++) a.push(_cuNfObj(p, k, ym));
  }
  CU.mesCache.set(ym, a);
  if (CU.mesCache.size > Math.max(8, (CU.mesesSel || []).length + 6)) CU.mesCache.delete(CU.mesCache.keys().next().value);
  return a;
}
// Uma NF (índice k do par) como objeto, com frete aplicado.
function _cuNfObj(p, k, ym) {
  const ents = CU.ents, D = p.D;
  const al = p.AL[k], r = ents[p.RI[k]], tr = p.TR[k], qtd = p.Q[k], pr = p.PR[k];
  const o = { forn: p.forn, mat: p.mat, cen: p.cen, nf: r.nf && r.nf !== '—' ? String(r.nf) : 's/ nº', d: D[k], ym, qtd, tot: p.T[k], pr,
    alerta: al === 1 ? 'acima' : al === 2 ? 'abaixo' : al === 3 ? 'novo' : null, isDiv: al > 0, dif: 0, transf: tr >= 0, compra: tr >= 0 ? ents[tr].centralCompra : '' };
  if (p.BS[k]) { o.min = p.MN[k]; o.max = p.MX[k]; o.base = p.BS[k]; if (al === 1) o.dif = (pr - o.max) * qtd; else if (al === 2) o.dif = (pr - o.min) * qtd; }
  const frT = p.FR ? p.FR[k] : 0;
  if (frT > 0) {
    o.fr = frT; o.frUn = Math.round(frT / qtd * p.dec) / p.dec;
    if (p.CBS[k]) { o.cMin = p.CMN[k]; o.cMax = p.CMX[k]; o.cBase = p.CBS[k]; }
    const ac = p.ACL[k]; if (ac) { o.alertaCte = ac === 1 ? 'acima' : 'abaixo'; o.cteDif = (o.frUn - (ac === 1 ? o.cMax : o.cMin)) * qtd; }
  }
  if (p.NQ && p.NQ[k] > 0) { o.nq = p.NQ[k]; o.un = CU.unList[p.UN[k]]; }
  _cuAplicaFrete(o);
  return o;
}

/* ───────── recortes ───────── */
const _cuUfCen = c => c.uf || CU.geo.get(c.cnpj)?.uf || '';
// Período = vários meses (CU.mesesSel); CU.mes = o último deles (âncora dos gráficos de 6 meses).
function _cuPeriodo() {
  const sel = CU.mesesSel || [CU.mes], k = sel.join(',');
  if (CU._perK === k && CU._perA && CU.mesCache.has(sel[0])) return CU._perA;
  CU._perK = k;
  return CU._perA = sel.length === 1 ? _cuMes(sel[0]) : [].concat(...sel.map(_cuMes));
}
function _cuPerTxt() {
  const s = CU.mesesSel || [CU.mes]; if (!s.length || !s[0]) return '';
  if (s.length === 1) return _cuYmTxt(s[0]);
  const ab = ym => CU_MESES[ym % 100 - 1] + '/' + Math.floor(ym / 100);
  const idx = ym => Math.floor(ym / 100) * 12 + ym % 100, seguidos = s.every((ym, i) => !i || idx(ym) - idx(s[i - 1]) === 1);
  return seguidos ? `${ab(s[0])} a ${ab(s[s.length - 1])}` : `${s.length} meses (${s.map(ab).join(', ')})`;
}
// Navegação do mapa ↔ filtros: clicar no mapa/migalhas troca uf/reg/cen e o filtro passa a
// mostrar só aquele item; filtro com vários itens não mexe aqui (já acertou CU._navAnt).
function _cuSync() {
  const F = CU.F, nav = F.uf + '|' + F.reg + '|' + F.cen;
  if (nav !== CU._navAnt) { F.regs = new Set(F.reg ? [F.reg] : []); F.cens = new Set(F.cen ? [F.cen] : []); CU._navAnt = nav; }
  F.mat = F.mats.size === 1 ? [...F.mats][0] : '';
  F.forn = F.forns.size === 1 ? [...F.forns][0] : '';
}
function _cuNfsF() {
  // Chamado várias vezes por clique (mapa, painel, comparador): guarda o último recorte.
  const F = CU.F, a = _cuPeriodo(), j = s => [...s].join(','), chave = [F.uf, F.reg, F.cen, j(F.regs), j(F.cens), j(F.mats), j(F.forns), F.div, CU.geo.size].join('|');
  if (CU._nfsA === a && CU._nfsK === chave) return CU._nfsR;
  CU._nfsA = a; CU._nfsK = chave;
  return CU._nfsR = a.filter(n => {
    if (F.cen && n.cen !== F.cen) return false;
    if (F.cens.size && !F.cens.has(n.cen)) return false;
    const c = CU.cen.get(n.cen);
    if (F.reg && c.regional !== F.reg) return false;
    if (F.regs.size && !F.regs.has(c.regional)) return false;
    if (F.uf && _cuUfCen(c) !== F.uf) return false;
    return (!F.mats.size || F.mats.has(n.mat)) && (!F.forns.size || F.forns.has(n.forn)) && (!F.div || n.isDiv);
  });
}
// g/pm = valor e preço da NF; ge/pe = custo entregue (NF + frete); d = alertas de NF; dc = alertas de CTe.
function _cuAgg(arr) {
  let g = 0, q = 0, d = 0, dr = 0, ge = 0, dc = 0, dcr = 0, nq = 0, un; const mats = new Set();
  arr.forEach(n => { g += n.tot; q += n.qtd; ge += n.te; mats.add(n.mat); nq += n.nq || 0; un = un === undefined ? (n.un || null) : un === n.un ? un : null; if (n.isDiv) { d++; if (n.dif > 0) dr += n.dif; } if (n.isCte) { dc++; if (n.cteDif > 0) dcr += n.cteDif; } });
  return { g, q, n: arr.length, d, dr, ge, dc, dcr, mats, pm: q ? g / q : 0, pe: q ? ge / q : 0, fu: q ? (ge - g) / q : 0, un: mats.size === 1 && un ? un : null, nq };
}
// ── Preço na UN da NF ──
// Todas as NFs do grupo na mesma UN: valor ÷ quantidade da nota (exato, sem fator). UNs misturadas (ex.: média
// de uma central com fornecedores em m³ e em t): fica na unidade de comparação (t/kg via fator), marcado "conv.".
const _cuUnLbl = u => ({ TO: 't', T: 't', KG: 'kg', M3: 'm³', L: 'L', LT: 'L', UN: 'un', SC: 'sc' })[u] || String(u || '').toLowerCase();
function _cuVa(s, campo) { if (s.un && s.nq > 0) { const b = campo === 'pm' ? s.g : campo === 'pe' ? s.ge : s.ge - s.g; return b / s.nq; } return s[campo]; }
function _cuUa(m, s) { return s.un && s.nq > 0 ? _cuUnLbl(s.un) : _cuU(m) + ' conv.'; }
const _cuNfA = s => (s.un && s.nq > 0 ? ({ kg: 1, L: 1 })[_cuUnLbl(s.un)] : _cuU(s.mats ? [...s.mats][0] : '') === 'kg') ? _cuNf4 : _cuNf2;
function _cuPna(m, s, campo) { return _cuNfA(s).format(_cuVa(s, campo)); }
function _cuPa(m, s, campo) { return 'R$ ' + _cuPna(m, s, campo) + '/' + _cuUa(m, s); }
// Valor por unidade de comparação de UMA NF → na UN dessa NF (faixa das últimas 5, frete do CTe…).
function _cuNfUn(n, v) { return n.nq ? v * n.qtd / n.nq : v; }
function _cuNfP(n, v) { const s = { un: n.un, nq: n.nq, mats: new Set([n.mat]) }; return 'R$ ' + _cuNfA(s).format(_cuNfUn(n, v)) + '/' + (n.nq ? _cuUnLbl(n.un) : _cuU(n.mat)); }
function _cuNfPn(n, v) { return _cuNfA({ un: n.un, nq: n.nq, mats: new Set([n.mat]) }).format(_cuNfUn(n, v)); }
// Índice de preço (rotas coloridas, calor) sobre o custo ENTREGUE.
function _cuRef(arr) { const m = {}; arr.forEach(n => { (m[n.mat] || (m[n.mat] = { g: 0, q: 0 })).g += n.te; m[n.mat].q += n.qtd; }); Object.values(m).forEach(o => o.p = o.g / o.q); return m; }
function _cuIdx(arr, ref) { let s = 0, w = 0; arr.forEach(n => { const r = ref[n.mat]; if (!r || !r.p) return; s += (n.ent - r.p) / r.p * n.te; w += n.te; }); return w ? s / w : 0; }

/* ───────── frete: cadastro (custos_frete) + frete real da NF ───────── */
const CU_MODAL = { cif: 'CIF (frete no preço)', cte: 'CTe (FOB)', proprio: 'Transporte próprio' };
function _cuSetFrete(rows) {
  CU.frete = rows; CU.freteIdx = new Map();
  rows.slice().sort((a, b) => (b.vigencia || '').localeCompare(a.vigencia || '')).forEach(r => { (CU.freteIdx.get(r.fornecedor) || CU.freteIdx.set(r.fornecedor, []).get(r.fornecedor)).push(r); });
  // O frete entra nos objetos do mês: refaz os meses abertos.
  CU.mesCache = new Map(); CU._perK = null; CU._nfsA = null;
}
async function _cuRecarregarFrete() {
  try { _cuSetFrete(await _cuFetchAll('custos_frete', '*', 'created_at')); } catch (e) { console.warn('[Custos] custos_frete:', e); return; }
  if (document.getElementById('page-custos')?.classList.contains('active') && CU.pares) _cuUpdate(false);
}
// Linha vigente mais específica: central > regional; material > todos; depois a vigência mais recente.
function _cuFreteCad(forn, mat, cen, d) {
  const rows = CU.freteIdx?.get(forn); if (!rows) return null;
  const reg = CU.cen.get(cen)?.regional, ds = `${Math.floor(d / 10000)}-${String(Math.floor(d / 100) % 100).padStart(2, '0')}-${String(d % 100).padStart(2, '0')}`;
  let melhor = null, ms = -1;
  for (const r of rows) {
    if (r.vigencia > ds) continue;
    if (r.central ? r.central !== cen : r.regional !== reg) continue;
    if (r.material && r.material !== mat) continue;
    const s = (r.central ? 2 : 0) + (r.material ? 1 : 0);
    if (s > ms) { ms = s; melhor = r; }
  }
  return melhor;
}
function _cuAplicaFrete(o) {
  // Frete cadastrado: com `unidade` (cadastros novos) é por UN da NF (R$/m³, R$/t, R$/kg…) e vira R$ por unidade de
  // comparação; sem `unidade` (cadastros antigos) já está em R$/t ou R$/kg, como era digitado antes.
  const cad = _cuFreteCad(o.forn, o.mat, o.cen, o.d), rb = cad?.unidade && o.nq ? o.nq / o.qtd : 1;
  const esperado = cad ? (cad.modalidade === 'cif' ? 0 : (+cad.valor || 0) * rb) : null;
  o.cad = cad;
  o.frete = o.fr > 0 ? o.frUn : (esperado || 0);
  o.freteFonte = o.fr > 0 ? 'nf' : cad ? cad.modalidade : '';
  o.divCte = !!(o.fr > 0 && cad && Math.abs(o.frUn - esperado) > 0.005);
  if (o.divCte) { o.cteEsperado = esperado; if (!o.alertaCte) o.cteDif = (o.frUn - esperado) * o.qtd; }
  o.isCte = !!o.alertaCte || o.divCte;
  o.ent = o.pr + o.frete; o.te = o.tot + o.frete * o.qtd;
}
function _cuEscopo() {
  const s = CU.sel;
  if (s?.t === 'cen') return s.id; if (s?.t === 'rota') return s.cen;
  if (CU.F.cen) return CU.F.cen;
  if (CU.F.reg) return 'reg:' + CU.F.reg;
  if (CU.F.uf) return 'uf:' + CU.F.uf;
  return 'BR';
}
const _cuEscopoNome = k => k === 'BR' ? 'Brasil' : k.startsWith('reg:') ? k.slice(4) : k.startsWith('uf:') ? k.slice(3) : (CU.cen.get(k)?.nome || k);
function _cuNomeF(fk) { return CU.nomeForn.get(fk) || CU.fornCad.get(fk) || CU.geo.get(fk)?.nome || (fk.startsWith('n:') ? fk.slice(2) : fk); }
function _cuRegsDaUf(uf) { return [...new Set([...CU.cen.values()].filter(c => _cuUfCen(c) === uf && CU.cenComCompra?.has(c.alias)).map(c => c.regional))].sort(); }
// Cor da regional (nível Estado): paleta fixa de 12 cores distintas, legível nos dois temas.
const CU_CORES_REG = ['#f59e0b', '#22c3d9', '#a78bfa', '#f472b6', '#34d399', '#60a5fa', '#fb7185', '#facc15', '#2dd4bf', '#c084fc', '#fb923c', '#4ade80'];
function _cuCorReg(reg) { const regs = _cuRegsDaUf(CU.F.uf); const i = regs.indexOf(reg); return CU_CORES_REG[(i < 0 ? 0 : i) % CU_CORES_REG.length]; }

/* ───────── posições ───────── */
function _cuLL(cnpj) { const g = cnpj && CU.geo.get(cnpj); return g && g.lat != null && g.lng != null ? [g.lng, g.lat] : null; }
function _cuXY(cnpj) { const ll = _cuLL(cnpj); return ll ? CU.proj(ll) : null; }
function _cuKm(a, b) { const r = Math.PI / 180, dl = (b[1] - a[1]) * r, dn = (b[0] - a[0]) * r, h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dn / 2) ** 2; return 6371 * 2 * Math.asin(Math.sqrt(h)) * 1.3; }
function _cuKmPar(cen, fk) { const r = _cuRota(cen, fk); if (r) return r.km; const a = _cuLL(CU.cen.get(cen)?.cnpj), b = _cuLL(fk); return a && b ? _cuKm(a, b) : null; }
/* ───────── rota rodoviária (OSRM) ─────────
   Servidor público do OSRM: gratuito, mas de cortesia (sem uso em massa). Por isso só pede as rotas que
   estão na tela (central aberta ou fornecedor em foco), uma por vez com 1,1 s de intervalo, e cada rota é
   calculada uma única vez e guardada em custos_rotas para todos. Sem rota, fica a linha reta × 1,3.
   ponytail: servidor público; se o volume crescer, apontar CU_OSRM para um OSRM próprio ou serviço pago. */
const CU_OSRM = 'https://router.project-osrm.org/route/v1/driving/';
const _cuRotaK = (cen, fk) => fk + '|' + cen;
// Praças de pedágio: nós barrier=toll_booth do OpenStreetMap, num arquivo estático do projeto
// (data/pedagios.json, [id, lng, lat, operador, nome]). As instâncias públicas do Overpass são lentas e
// instáveis demais para consultar a cada abertura. ponytail: atualizar o arquivo de tempos em tempos
// (python data/pedagios_gerar.py); se precisar ficar sempre atual, mover para uma tabela.
const CU_PED_URL = 'data/pedagios.json';
function _cuPedagios() {
  return CU._pedP || (CU._pedP = fetch(CU_PED_URL).then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
    CU.ped = new Map((j?.p || []).map(([id, lng, lat, op, nome]) => [id, { id, ll: [lng, lat], op: op || '', nome: nome || '' }]));
    CU.pedOk = !!j;
  }));
}
function _cuSetRotas(rows) { rows.forEach(r => CU.rotas.set(_cuRotaK(r.central, r.fornecedor), r)); }
// Rota guardada só vale se foi calculada com as mesmas coordenadas (folga de ~1 km).
function _cuRota(cen, fk) {
  // Cenário oficial do criador de rotas tem prioridade sobre a rota automática.
  const of = CU.cenOf.get(_cuRotaK(cen, fk)); if (of) return of;
  const r = CU.rotas.get(_cuRotaK(cen, fk)); if (!r) return null;
  const o = _cuLL(fk), d = _cuLL(CU.cen.get(cen)?.cnpj); if (!o || !d) return null;
  const perto = (lat, lng, p) => lat != null && Math.abs(lat - p[1]) < .01 && Math.abs(lng - p[0]) < .01;
  // Sem a lista de pedágios (rota de antes dos pedágios): recalcula.
  return Array.isArray(r.pedagios) && perto(r.o_lat, r.o_lng, o) && perto(r.d_lat, r.d_lng, d) ? r : null;
}
// Polyline do OSRM (precisão 5) → [[lng, lat], ...]
function _cuPolyline(s) {
  const out = []; let i = 0, lat = 0, lng = 0;
  while (i < s.length) {
    for (let k = 0; k < 2; k++) { let b, sh = 0, v = 0; do { b = s.charCodeAt(i++) - 63; v |= (b & 31) << sh; sh += 5; } while (b >= 32); const dv = v & 1 ? ~(v >> 1) : v >> 1; if (k) lng += dv; else lat += dv; }
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}
// Caminho projetado (fornecedor → central) e ponto do meio, guardados no próprio registro.
function _cuRotaGeo(r) {
  if (!r._d) { const pts = _cuPolyline(r.geometria).map(p => CU.proj(p).map(v => +v.toFixed(2))); r._d = pts.join('L'); r._mid = pts[pts.length >> 1]; }
  return r;
}
function _cuPedTxt(r) { const n = r?.pedagios?.length || 0; return n ? n + ' pedágio' + (n > 1 ? 's' : '') : 'sem pedágio'; }
function _cuRotasPedir(pares) {
  pares.forEach(([c, f]) => { const k = _cuRotaK(c, f); if (!_cuRota(c, f) && !CU.rotaTentou.has(k) && _cuLL(f) && _cuLL(CU.cen.get(c)?.cnpj)) { CU.rotaTentou.add(k); CU.rotaFila.push([c, f]); } });
  if (!CU.rotaRodando && CU.rotaFila.length) _cuRotasRodar();
}
async function _cuRotasRodar() {
  CU.rotaRodando = true; let mudou = 0, ultimo = 0;
  await _cuPedagios();
  while (CU.rotaFila.length) {
    const [c, f] = CU.rotaFila.shift(), o = _cuLL(f), d = _cuLL(CU.cen.get(c)?.cnpj);
    if (!o || !d) continue;
    const espera = 1100 - (Date.now() - ultimo); if (espera > 0) await new Promise(r => setTimeout(r, espera));
    ultimo = Date.now();
    const j = await fetch(`${CU_OSRM}${o[0]},${o[1]};${d[0]},${d[1]}?overview=simplified&geometries=polyline&annotations=nodes`).then(r => r.ok ? r.json() : null).catch(() => null);
    if (!j) { CU.rotaFila.forEach(([c2, f2]) => CU.rotaTentou.delete(_cuRotaK(c2, f2))); CU.rotaTentou.delete(_cuRotaK(c, f)); CU.rotaFila.length = 0; break; } // fora do ar: tenta de novo depois
    const rt = j.code === 'Ok' && j.routes?.[0]; if (!rt) continue; // sem rota por estrada (ilha, coordenada ruim): fica a reta
    // Pedágios = nós da rota que são praças (a praça é um nó na própria via): exato, sem estimar distância.
    // Sem o arquivo de praças, grava null (a rota é refeita numa próxima vez).
    const ped = new Set(); if (CU.pedOk) rt.legs.forEach(lg => (lg.annotation?.nodes || []).forEach(id => { if (CU.ped.has(id)) ped.add(id); }));
    const row = { fornecedor: f, central: c, km: Math.round(rt.distance / 100) / 10, minutos: Math.round(rt.duration / 60), geometria: rt.geometry, o_lat: o[1], o_lng: o[0], d_lat: d[1], d_lng: d[0], pedagios: CU.pedOk ? [...ped] : null };
    CU.rotas.set(_cuRotaK(c, f), { ...row }); mudou++;
    if (window.supabaseClient) window.supabaseClient.from('custos_rotas').upsert(row, { onConflict: 'fornecedor,central' }).then(({ error }) => { if (error) console.warn('[Custos] custos_rotas (rodou o SQL 20261126_custos_rotas?):', error.message); });
    if (mudou % 3 === 0) _cuDesenharLogo(); // redesenha em lotes enquanto chegam
  }
  CU.rotaRodando = false;
  if (mudou) { _cuDesenhar(); if (CU.tab !== 'frete') _cuPainel(); } // km do painel passam a ser os da estrada
}

/* ───────── mapa ───────── */
let _cuSvg, _cuG, _cuZoom, _cuGr = {};
/* ───────── Canvas: estados e municípios ─────────
   Os <path> continuam no SVG com visibility:hidden + pointer-events:fill (CSS): recebem mouse/clique,
   classes e :hover como antes, sem custo de pintura. Só a pintura vai para o <canvas>, que no zoom/arrasto redesenha um bitmap em vez de o
   navegador re-rasterizar centenas de polígonos SVG.
   ponytail: o estilo de cada path vem de getComputedStyle (relido só quando classe/hover/tema mudam);
   se passar de alguns milhares de polígonos, trocar por tabela de cores por classe. */
const CV = { el: null, lista: null, raf: 0, p2: new WeakMap() };
function _cuCvSuja() { CV.lista = null; _cuCvAgenda(); }
function _cuCvAgenda() { if (!CV.raf) CV.raf = requestAnimationFrame(() => { CV.raf = 0; _cuCvDesenha(); }); }
function _cuCvLista() {
  const out = [];
  [_cuGr.st, _cuGr.mun].forEach(g => {
    if (getComputedStyle(g.node()).display === 'none') return;
    g.node().querySelectorAll('path').forEach(el => {
      if (el.style.display === 'none') return; // sem getComputedStyle nos ~850 municípios escondidos
      const d = el.getAttribute('d'); if (!d) return;
      const cs = getComputedStyle(el); if (cs.display === 'none') return; // visibility é sempre hidden (ver CSS)
      let c = CV.p2.get(el); if (!c || c.d !== d) CV.p2.set(el, c = { d, p: new Path2D(d) });
      const op = +cs.opacity;
      out.push({ p: c.p, f: cs.fill, fo: +cs.fillOpacity * op, s: cs.stroke, so: +cs.strokeOpacity * op, w: parseFloat(cs.strokeWidth) || 0 });
    });
  });
  return out;
}
function _cuCvDesenha() {
  const cv = CV.el; if (!cv || !_cuSvg) return;
  // Durante o zoom repinta a cada quadro em 1× (4× menos pixels em telas 2×); nítido de novo ao soltar.
  const dpr = CV.gesto ? 1 : Math.min(devicePixelRatio || 1, 2), W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (!W || !H) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  if (!CV.lista) CV.lista = _cuCvLista();
  const ctx = cv.getContext('2d'), t = d3.zoomTransform(_cuSvg.node()), mx = -cv.offsetLeft, my = -cv.offsetTop;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
  // O canvas tem margem de 15% em volta da tela (CSS): o arrasto não mostra borda vazia antes de repintar.
  ctx.setTransform(dpr * t.k, 0, 0, dpr * t.k, dpr * (t.x + mx), dpr * (t.y + my)); ctx.lineJoin = 'round';
  CV.t0 = t; CV.m = [mx, my]; cv.style.transformOrigin = `${mx}px ${my}px`; cv.style.transform = '';
  for (const o of CV.lista) {
    if (o.fo > 0 && o.f !== 'none') { ctx.globalAlpha = o.fo; ctx.fillStyle = o.f; ctx.fill(o.p); }
    if (o.so > 0 && o.w > 0 && o.s !== 'none') { ctx.globalAlpha = o.so; ctx.strokeStyle = o.s; ctx.lineWidth = o.w; ctx.stroke(o.p); }
  }
  ctx.globalAlpha = 1;
}
// Arrasto: não repinta, move o bitmap por CSS (só composição, ~0 ms); repinta se sair da margem.
// Zoom: repinta a cada quadro (ver abaixo).
function _cuCvMove(t) {
  const cv = CV.el, t0 = CV.t0; if (!cv || !CV.gesto || !t0) return _cuCvAgenda();
  // Zoom repinta a cada quadro (linhas com espessura constante; escalar o bitmap engrossava tudo e
  // "encolhia" ao soltar). Só o arrasto puro move o bitmap por CSS.
  if (Math.abs(t.k / t0.k - 1) > 1e-9) return _cuCvAgenda();
  const s = 1, dx = t.x - t0.x, dy = t.y - t0.y, [mx, my] = CV.m, W = CU.W, H = CU.H;
  if ( -mx * s + dx > 0 || -my * s + dy > 0 || (W + mx) * s + dx < W || (H + my) * s + dy < H) return _cuCvAgenda();
  cv.style.transform = `translate(${dx}px,${dy}px) scale(${s})`;
}
// Redesenho pedido por tarefas de segundo plano (endereços, rotas, malhas): no máximo 1 a cada 600 ms e
// nunca durante zoom/arrasto (fica para o fim do gesto). Era o que travava o mapa "até tudo carregar".
function _cuDesenharLogo() {
  if (CU._redT) return;
  CU._redT = setTimeout(() => { CU._redT = 0; if (CV.gesto) { CU._redPend = true; return; } if (document.getElementById('page-custos')?.classList.contains('active')) _cuDesenhar(); }, 600);
}
function _cuCvInit() {
  CV.el = document.getElementById('cu-canvas'); if (!CV.el) return;
  [_cuGr.st, _cuGr.mun].forEach(g => {
    // Qualquer mudança de classe/estilo/geometria ou hover nos paths relê os estilos.
    new MutationObserver(_cuCvSuja).observe(g.node(), { attributes: true, childList: true, subtree: true, attributeFilter: ['class', 'style', 'd'] });
    // Hover durante o arrasto não repinta (o mouse passa por vários estados; o fim do gesto repinta).
    const hov = () => { if (!CV.gesto) _cuCvSuja(); };
    g.node().addEventListener('mouseover', hov); g.node().addEventListener('mouseout', hov);
  });
  // Classes do SVG (esmaece, movendo), --sw no fim do zoom e troca de tema mudam o estilo calculado.
  new MutationObserver(_cuCvSuja).observe(_cuSvg.node(), { attributes: true, attributeFilter: ['class', 'style'] });
  new MutationObserver(_cuCvSuja).observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-look'] });
  new ResizeObserver(_cuCvAgenda).observe(CV.el);
}
function _cuMapaInit() {
  CU.proj = d3.geoMercator().fitSize([1000, 1000], CU.br);
  // 3 casas decimais no espaço projetado (0–1000): caminhos bem menores, sem perda visível até o zoom de município.
  CU.path = d3.geoPath(CU.proj); if (CU.path.digits) CU.path.digits(3);
  _cuSvg = d3.select('#cu-map'); _cuG = _cuSvg.append('g');
  ['st', 'mun', 'stl', 'agg', 'raio', 'rt', 'hit', 'pd', 'f', 'c', 'b', 'l', 'rg', 'ed'].forEach(k => _cuGr[k] = _cuG.append('g'));
  _cuGr.ed.attr('class', 'ed-g');
  _cuCvInit();
  // Criador de rotas: com o editor aberto, clique no mapa inclui ponto de passagem (captura: antes de
  // estados/centrais navegarem). O clique depois de um arrasto o d3-zoom já descarta.
  _cuSvg.node().addEventListener('click', ev => {
    if (!CU.ed || ev.defaultPrevented || ev.target.closest?.('.ed-g')) return;
    ev.stopPropagation(); ev.preventDefault();
    const p = d3.zoomTransform(_cuSvg.node()).invert(d3.pointer(ev, _cuSvg.node())), ll = CU.proj.invert(p);
    if (ll) _cuEdInserir(ll);
  }, true);
  // Fluidez: o transform do grupo muda a cada evento (barato); a reescala de marcadores, rótulos e rotas
  // roda no máximo uma vez por quadro (requestAnimationFrame), não a cada evento de roda/arrasto.
  _cuZoom = d3.zoom().scaleExtent([.6, 800])
    // Roda ~50% mais rápida que o padrão do d3 e mapa preso perto do Brasil (não some ao arrastar).
    .wheelDelta(e => -e.deltaY * (e.deltaMode === 1 ? .05 : e.deltaMode ? 1 : .003))
    .translateExtent([[-700, -700], [1700, 1700]])
    .on('start', e => { CV.gesto = true; if (e.sourceEvent) CU._mexeu = true; _cuSvg.classed('movendo', true); })
    .on('end', () => { CV.gesto = false; _cuCvAgenda(); if (CU._redPend) { CU._redPend = false; _cuDesenharLogo(); } _cuSvg.classed('movendo', false); _cuSvg.style('--sw', String(1 / CU.K)); _cuNavSalvar(); }) // largura das linhas: 1x no fim, não a cada quadro
    .on('zoom', e => { _cuG.attr('transform', e.transform); _cuCvMove(e.transform); if (Math.abs(e.transform.k - CU.K) > 1e-6) { CU.K = e.transform.k; if (!CU._raf) CU._raf = requestAnimationFrame(() => { CU._raf = 0; _cuSvg.style('--sw', String(1 / CU.K)); _cuRescale(); }); } });
  // Duplo clique no FUNDO aproxima 2× onde clicou (nos estados/pontos o clique já navega).
  _cuSvg.call(_cuZoom).on('dblclick.zoom', null).on('dblclick', e => { if (e.target !== _cuSvg.node()) return; e.preventDefault(); _cuSvg.transition().duration(300).call(_cuZoom.scaleBy, 2, d3.pointer(e)); });
  // Troca de tema com a aba aberta: as cores calculadas no desenho (tom dos estados, rotas) vêm das variáveis --mp-*.
  new MutationObserver(() => { if (CU.pares) { _cuDesenhar(); _cuLegenda(); } }).observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-look'] });
  _cuGr.st.selectAll('path').data(CU.br.features).join('path').attr('class', 'st').attr('d', CU.path)
    .on('click', (e, f) => _cuClicaUf(CU_UFS[f.properties.codarea], e))
    .on('mousemove', (e, f) => {
      const uf = CU_UFS[f.properties.codarea], a = _cuAggUf(uf);
      _cuTip(e, `<b>${uf}</b><br><span class="mono">${a.n ? _cuBrlc(a.g) + ' · ' + a.d + ' alertas' : 'sem compras no período'}</span>`);
    })
    .on('mouseleave', _cuTipOff);
  _cuGr.stl.selectAll('text').data(CU.br.features).join('text').attr('class', 'stlbl').text(f => CU_UFS[f.properties.codarea])
    .attr('x', f => CU.path.centroid(f)[0]).attr('y', f => CU.path.centroid(f)[1]);
  // Área do mapa mudou de tamanho (status, comparador, janela): mantém o centro e o zoom. Reenquadrar
  // aqui reiniciava o zoom a cada mudança do texto "Localizando endereços…" (Hugo, 27/11).
  new ResizeObserver(() => {
    const W0 = CU.W, H0 = CU.H; _cuMedir();
    if (!_cuSvg || !W0 || !H0 || (CU.W === W0 && CU.H === H0)) return;
    _cuSvg.call(_cuZoom.translateBy, (CU.W - W0) / 2 / CU.K, (CU.H - H0) / 2 / CU.K);
  }).observe(document.getElementById('cu-mapwrap'));
}
function _cuClicaUf(uf, e) {
  const regs = _cuRegsDaUf(uf);
  if (!regs.length) { _cuTip(e, `<b>${uf}</b><br><span class="mono">sem centrais com compra</span>`); return; }
  Object.assign(CU.F, { uf, cen: '', reg: regs.length === 1 ? regs[0] : '' });
  CU.sel = regs.length === 1 ? { t: 'reg', reg: regs[0] } : { t: 'uf', uf };
  _cuUpdate(true);
}
function _cuCarregarMun(uf) {
  if (CU.mun[uf] || CU.munCarregando[uf]) return;
  const cod = Object.keys(CU_UFS).find(k => CU_UFS[k] === uf); if (!cod) return;
  CU.munCarregando[uf] = true;
  // ponytail: malha municipal só em memória (cache HTTP do navegador cobre o resto); persistir no IndexedDB se a API do IBGE ficar lenta.
  _cuMalha(CU_IBGE + 'estados/' + cod + '?' + CU_GEOJSON + '&intrarregiao=municipio').then(g => {
    if (!g) return;
    CU.mun[uf] = { fc: _cuRewind(g), sel: _cuGr.mun.append('g').selectAll('path').data(g.features).join('path').attr('class', 'mn').style('display', 'none')
      // Eventos ligados uma vez; o mapa feição→centrais da regional atual fica em CU._munCen (_cuDesenhar).
      .on('mousemove', (e, f) => { const rg = CU._munReg?.get(f); if (rg) { const r = CU._regInfo?.get(rg); _cuTip(e, `<b>${_cuE(rg)}</b><br><span class="mono">${r ? _cuBrlc(r.s.g) + ' · ' + r.n + ' centra' + (r.n > 1 ? 'is' : 'l') + (r.s.d ? ' · ' + r.s.d + ' alertas' : '') : 'sem NF no período'}<br>clique para abrir a regional</span>`); return; } const cs = CU._munCen?.get(f); if (cs) _cuTip(e, cs.map(c => `<b>${_cuE(c.nome)}</b>`).join('<br>') + `<br><span class="mono">${CU.munNome?.get(String(f.properties.codarea)) ? _cuE(CU.munNome.get(String(f.properties.codarea))) + '/' + uf + ' · ' : ''}${cs.length > 1 ? 'clique para aproximar' : 'clique para abrir a central'}</span>`); })
      .on('mouseenter', (e, f) => _cuRealcaMun(f)).on('mouseleave', () => { _cuTipOff(); _cuRealceOff(); })
      .on('click', (e, f) => { const rg = CU._munReg?.get(f); if (rg) { _cuTipOff(); CU.F.reg = rg; CU.sel = { t: 'reg', reg: rg }; _cuUpdate(true); return; } const cs = CU._munCen?.get(f); if (!cs) return; _cuTipOff(); if (cs.length === 1) _cuAbreCentral(cs[0]); else _cuFit(CU.path.bounds(f)); }) };
    CU.mun[uf].el = new Map(); CU.mun[uf].sel.each(function (f) { CU.mun[uf].el.set(f, this); });
    _cuGeoCorrigirUf(uf);
    _cuDesenhar(); if (CU.F.cen && !CU._mexeu) _cuFit(_cuBounds()); // não desfaz o zoom de quem já mexeu
  }).catch(() => {}).finally(() => { CU.munCarregando[uf] = false; });
}
// Ponto fora do município do próprio endereço (CEP com coordenada genérica/errada na AwesomeAPI): vai para
// o centro do município do endereço (BrasilAPI) e é gravado em custos_geo com precisão 'municipio'.
// Também guarda os nomes dos municípios (IBGE) para os tooltips.
const _cuNomeMun = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
async function _cuGeoCorrigirUf(uf) {
  const m = CU.mun[uf], cod = Object.keys(CU_UFS).find(k => CU_UFS[k] === uf); if (!m || !cod) return;
  const lista = await _cuMalha('https://servicodados.ibge.gov.br/api/v1/localidades/estados/' + cod + '/municipios').catch(() => null);
  if (!Array.isArray(lista)) return;
  CU.munNome = CU.munNome || new Map(); lista.forEach(x => CU.munNome.set(String(x.id), x.nome));
  const porNome = new Map(lista.map(x => [_cuNomeMun(x.nome), String(x.id)])), porCod = new Map(m.fc.features.map(f => [String(f.properties.codarea), f]));
  const mud = [];
  CU.geo.forEach(g => {
    if (g.uf !== uf || g.lat == null || g.lng == null || !g.municipio || g.precisao === 'manual') return;
    const f = porCod.get(porNome.get(_cuNomeMun(g.municipio))); if (!f || d3.geoContains(f, [g.lng, g.lat])) return;
    // ponytail: centro geométrico; num município muito côncavo pode cair fora dele (raro). Upgrade: ponto interno (polylabel).
    const c = d3.geoCentroid(f);
    console.info(`[Custos] ${g.nome || g.cnpj}: coordenada fora de ${g.municipio}/${uf} (CEP impreciso) → centro do município.`);
    Object.assign(g, { lat: +c[1].toFixed(6), lng: +c[0].toFixed(6), precisao: 'municipio', atualizado_em: new Date().toISOString() }); mud.push(g);
  });
  if (!mud.length) return;
  CU._munPt?.clear(); CU._nfsA = null; _cuDesenharLogo();
  if (window.supabaseClient) for (const g of mud) {
    const row = { cnpj: g.cnpj, tipo: g.tipo, nome: g.nome, logradouro: g.logradouro, numero: g.numero, bairro: g.bairro, cep: g.cep, municipio: g.municipio, uf: g.uf, lat: g.lat, lng: g.lng, precisao: g.precisao, atualizado_em: g.atualizado_em };
    const { error } = await window.supabaseClient.from('custos_geo').upsert(row, { onConflict: 'cnpj' });
    if (error) console.warn('[Custos] custos_geo:', error.message);
  }
}
// Malha MÁXIMA só dos municípios desenhados (os com central): a do estado vem na intermediária
// (MG inteiro na máxima = 8,8 MB); cada município na máxima tem ~10 KB e fica no cache (IndexedDB).
// Os vértices da malha do IBGE são únicos, então vizinhos na máxima continuam se encaixando.
function _cuMunMaxPedir(feats) {
  const novos = feats.filter(f => !f._max && !f._maxPedido);
  if (!novos.length) return;
  novos.forEach(f => { f._maxPedido = true; (CU.munMaxFila || (CU.munMaxFila = [])).push(f); });
  if (CU.munMaxRodando) return;
  CU.munMaxRodando = true;
  const url = f => CU_IBGE + 'municipios/' + f.properties.codarea + '?formato=application/vnd.geo%2Bjson&qualidade=maxima';
  const um = async () => { let f; while ((f = CU.munMaxFila.shift())) { const g = await _cuMalha(url(f)).catch(() => null); const gm = g && _cuRewind(g).features?.[0]?.geometry; if (gm) { f.geometry = gm; f._max = true; } } };
  // 4 por vez; ao terminar, redesenha uma vez (paths novos + vizinhos recalculados).
  Promise.all([um(), um(), um(), um()]).then(() => {
    CU.munMaxRodando = false; CU._vizK = null;
    const resto = CU.munMaxFila.splice(0); if (resto.length) { resto.forEach(f => { f._maxPedido = false; }); _cuMunMaxPedir(resto); }
    Object.values(CU.mun).forEach(m => m.el?.forEach((el, f) => { if (f._max && !f._maxD && el._d) { f._maxD = true; el.setAttribute('d', CU.path(f)); } }));
    _cuDesenharLogo();
  });
}
// Contorno MÁXIMO do estado em foco (30–80 KB cada), para casar com os municípios na máxima.
function _cuUfMaxPedir(ufs) {
  ufs.forEach(uf => {
    const cod = uf && Object.keys(CU_UFS).find(k => CU_UFS[k] === uf), f = cod && CU.br.features.find(x => x.properties.codarea === cod);
    if (!f || f._max || f._maxPedido) return; f._maxPedido = true;
    _cuMalha(CU_IBGE + 'estados/' + cod + '?formato=application/vnd.geo%2Bjson&qualidade=maxima').then(g => {
      const gm = g && _cuRewind(g).features?.[0]?.geometry; if (!gm) return;
      f.geometry = gm; f._max = true;
      _cuGr.st.selectAll('path').filter(x => x === f).attr('d', CU.path);
    }).catch(() => {});
  });
}
// Municípios (do conjunto) que dividem borda com outro do conjunto: a malha do IBGE é única, então
// vizinhos têm vértices idênticos. Cache pela lista de municípios (refeito só quando ela muda).
function _cuVizinhos(feats) {
  if (feats.length < 2) return new Set();
  const chave = feats.map(f => f.properties.codarea).sort().join(',');
  if (CU._vizK === chave) return CU._vizR;
  const dono = new Map(), viz = new Set();
  const anel = (r, i) => r.forEach(p => { const k = p[0] + ',' + p[1], o = dono.get(k); if (o === undefined) dono.set(k, i); else if (o !== i) { viz.add(feats[o]); viz.add(feats[i]); } });
  feats.forEach((f, i) => { const g = f.geometry; (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).forEach(poly => poly.forEach(r => anel(r, i))); });
  CU._vizK = chave; CU._vizR = viz;
  return viz;
}
// Município que contém o ponto, com cache (geoContains em ~850 municípios por central custava a cada desenho).
function _cuMunDoPonto(uf, ll) {
  if (!ll || !CU.mun[uf]) return undefined;
  const k = uf + '|' + ll[0] + '|' + ll[1], c = (CU._munPt || (CU._munPt = new Map()));
  if (!c.has(k)) c.set(k, CU.mun[uf].fc.features.find(f => d3.geoContains(f, ll)));
  return c.get(k);
}
function _cuBounds() {
  const F = CU.F;
  if (F.cen) {
    // Padrão: central + seus fornecedores (o conteúdo deste nível). "Ver só o município" aproxima.
    const c = CU.cen.get(F.cen), ll = _cuLL(c?.cnpj);
    const m = _cuMunDoPonto(_cuUfCen(c), ll);
    let b = m ? CU.path.bounds(m) : ll ? (p => [[p[0] - 1.2, p[1] - 1.2], [p[0] + 1.2, p[1] + 1.2]])(CU.proj(ll)) : null;
    if (b && !CU.soMun) {
      const pts = [...new Set(_cuNfsF().filter(n => n.cen === F.cen).map(n => n.forn))].map(_cuXY).filter(Boolean);
      if (pts.length) b = [[Math.min(b[0][0], ...pts.map(p => p[0] - 4)), Math.min(b[0][1], ...pts.map(p => p[1] - 4))], [Math.max(b[1][0], ...pts.map(p => p[0] + 4)), Math.max(b[1][1], ...pts.map(p => p[1] + 4))]];
    }
    if (b) return b;
  }
  if (F.reg) {
    const regs = F.uf ? _cuRegsDaUf(F.uf) : [];
    if (!(F.uf && regs.length === 1)) {
      const pts = [...CU.cen.values()].filter(c => c.regional === F.reg).map(c => _cuXY(c.cnpj)).filter(Boolean);
      if (pts.length) { const pad = 6; return [[d3.min(pts, p => p[0]) - pad, d3.min(pts, p => p[1]) - pad], [d3.max(pts, p => p[0]) + pad, d3.max(pts, p => p[1]) + pad]]; }
    }
  }
  const uf = F.uf || (F.reg && _cuUfCen([...CU.cen.values()].find(c => c.regional === F.reg) || {}));
  const st = uf && CU.br.features.find(f => CU_UFS[f.properties.codarea] === uf);
  return CU.path.bounds(st || CU.br);
}
function _cuMedir() { const r = document.getElementById('cu-mapwrap').getBoundingClientRect(); CU.W = r.width; CU.H = r.height; }
function _cuFit(b, dur = 450) {
  if (!_cuSvg || !CU.W) return;
  const aberto = document.getElementById('cu-panel').classList.contains('open');
  const pw = aberto && innerWidth > 820 ? document.getElementById('cu-panel').offsetWidth + 20 : 0;
  const ph = aberto && innerWidth <= 820 ? CU.H * .62 : 0;
  const w = CU.W - pw, h = CU.H - ph, dx = b[1][0] - b[0][0] || 1, dy = b[1][1] - b[0][1] || 1;
  const k = Math.min(w / dx, h / dy) * .86;
  const t = d3.zoomIdentity.translate(w / 2 - k * (b[0][0] + b[1][0]) / 2, h / 2 - k * (b[0][1] + b[1][1]) / 2).scale(k);
  (dur ? _cuSvg.transition().duration(dur) : _cuSvg).call(_cuZoom.transform, t);
}
function _cuAlternaMunicipio() { CU.soMun = !CU.soMun; _cuCrumbs(); _cuFit(_cuBounds()); }
// Cores do MAPA (sempre claro, decisão do Hugo 23/11): variáveis --mp-* em #cu-mapwrap.
const _cuCssM = n => getComputedStyle(document.getElementById('cu-mapwrap')).getPropertyValue(n).trim();
function _cuHeat(ix) { const c = d3.color(_cuCssM(ix >= 0 ? '--mp-ruim' : '--mp-bom')) || d3.color('#888'); c.opacity = Math.min(.85, .15 + Math.abs(ix) / .12 * .7); return c + ''; }
function _cuRtCor(ix) { return _cuCssM(ix > .06 ? '--mp-ruim' : ix > .02 ? '--mp-medio' : ix < -.03 ? '--mp-bom' : '--mp-neutro'); }
// Sigla SAP da central para o rótulo do mapa: o alias (ex.: "VRE"); se vier no formato
// "36 | VRE | VOLTA REDONDA", a parte do meio. O nome completo fica no tooltip.
function _cuSigla(c) { const s = String(c.alias || c.nome || ''); const p = s.split('|').map(x => x.trim()).filter(Boolean); return p.length >= 2 ? p[1] : s; }
// Pontos (sem ícones, pedido do Hugo 26/11): central laranja, fornecedor cinza-azulado, foco ciano.
// Tamanho fixo na tela: raio em this._r, posição em this._xy (ver _cuRescale).
function _cuPontos(sel, tipo) { return sel.join(en => en.append('circle').attr('class', 'pt pt-' + tipo)); }

// O mapa revela um nível por clique, para não poluir:
//   Brasil   → só estados, pintados pelo gasto, selo de alertas no centro do estado;
//   Estado   → municípios das centrais em laranja, pontos com a SIGLA; clique abre a regional;
//   Regional → as centrais dela em ciano (municípios e pontos), ligadas por uma faixa; as demais
//              centrais do estado ficam apagadas, só para contexto (nome da regional só no tooltip);
//   Central  → rotas, fornecedores com compra e as alternativas em cinza.
// Fornecedor em foco (painel, comparador ou filtro) mostra as rotas dele em qualquer nível.
function _cuAbreCentral(c) { Object.assign(CU.F, { uf: _cuUfCen(c), reg: c.regional, cen: c.alias }); CU.sel = { t: 'cen', id: c.alias }; CU.tab = 'nfs'; _cuUpdate(true); }
function _cuAbreRegional(reg) { _cuTipOff(); CU.F.reg = reg; CU.F.cen = ''; CU.sel = { t: 'reg', reg }; _cuUpdate(true); }
// ── Realce no hover (26/11): o item sob o mouse e o que é dele ficam acesos; o resto esmaece. ──
function _cuRealceOff() { if (!_cuSvg) return; _cuSvg.classed('esmaece', false); _cuSvg.selectAll('.ativo').classed('ativo', false); }
function _cuRealca({ cens = new Set(), forns = new Set(), rota = null }) {
  if (!_cuSvg) return;
  // Rotas acesas: as de uma central acesa, as de um fornecedor aceso, ou só a rota sob o mouse.
  const rtOn = l => rota ? (l.c === rota.c && l.f === rota.f) : (cens.has(l.c) || forns.has(l.f));
  const fs = new Set(forns), cs = new Set(cens);
  _cuGr.rt.selectAll('path').each(l => { if (rtOn(l)) { fs.add(l.f); cs.add(l.c); } });
  const xys = new Set(), muns = new Set();
  cs.forEach(a => { const c = CU.cen.get(a); if (!c) return; if (c._xy) xys.add(c._xy); const m = _cuMunDoPonto(_cuUfCen(c), _cuLL(c.cnpj)); if (m) muns.add(m); });
  _cuSvg.classed('esmaece', true);
  _cuGr.c.selectAll('circle.pt').classed('ativo', c => cs.has(c.alias));
  _cuGr.f.selectAll('circle.pt').classed('ativo', fk => fs.has(fk));
  d3.selectAll(CU._munEls || []).classed('ativo', f => muns.has(f));
  _cuGr.rt.selectAll('path').classed('ativo', rtOn);
  _cuGr.l.selectAll('text').classed('ativo', d => d.forn && d.cen ? rtOn({ c: d.cen, f: d.forn }) : d.cen ? cs.has(d.cen) : d.forn ? fs.has(d.forn) : false);
}
function _cuRealcaMun(f) { const cs = [...CU.cen.values()].filter(c => _cuMunDoPonto(_cuUfCen(c), _cuLL(c.cnpj)) === f).map(c => c.alias); if (cs.length) _cuRealca({ cens: new Set(cs) }); }
function _cuNivel() { const F = CU.F; return F.cen ? 'cen' : F.reg ? 'reg' : F.uf ? 'uf' : 'br'; }
function _cuFornFoco() { const s = CU.sel; return s?.t === 'forn' ? new Set([s.id]) : s?.t === 'rota' ? new Set([s.forn]) : CU.F.forns.size ? CU.F.forns : null; }
function _cuDesenhar() {
  if (!_cuSvg) return;
  _cuRealceOff(); // redesenho troca as classes: não deixa o mapa esmaecido sem item aceso
  const F = CU.F, L = CU.L, sel = CU.sel, arr = _cuNfsF(), ref = _cuRef(arr), nivel = _cuNivel(), fornFoco = _cuFornFoco();
  const cenPos = new Map();
  CU.cen.forEach(c => { const xy = _cuXY(c.cnpj); if (xy) cenPos.set(c.alias, xy); });
  // Estado destacado = tem central (com UF), mesmo que ela ainda não tenha coordenada.
  const cenUfs = new Set([...CU.cen.values()].filter(c => cenPos.has(c.alias) || CU.cenComCompra?.has(c.alias)).map(_cuUfCen).filter(Boolean));
  const ufFoco = F.uf || (F.reg && _cuUfCen([...CU.cen.values()].find(c => c.regional === F.reg) || {}));
  // Nível Brasil: tom do estado pelo gasto no período (creme → laranja); calor troca pelo índice de preço.
  const porUf = !ufFoco ? _cuGroup(arr, n => _cuUfCen(CU.cen.get(n.cen))) : {};
  const gUf = Object.fromEntries(Object.entries(porUf).map(([u, a]) => [u, _cuAgg(a)]));
  const gUfMax = d3.max(Object.values(gUf), s => s.g) || 1;
  const tom = d3.interpolateRgb(_cuCssM('--mp-uf-min'), _cuCssM('--mp-uf-max'));
  // Estados com central mantêm o tom em todos os níveis; sem central ficam cinza (dim).
  _cuGr.st.selectAll('path').attr('class', f => { const uf = CU_UFS[f.properties.codarea]; return 'st' + (cenUfs.has(uf) ? ' has' : '') + (ufFoco && uf === ufFoco ? ' foco' : '') + (ufFoco && uf !== ufFoco && !cenUfs.has(uf) ? ' dim' : ''); })
    .style('fill', f => {
      if (ufFoco) return null;
      const uf = CU_UFS[f.properties.codarea], s = gUf[uf];
      if (!s) return null;
      return L.calor ? _cuHeat(_cuIdx(porUf[uf], ref)) : tom(Math.sqrt(s.g / gUfMax));
    });
  _cuGr.stl.style('display', ufFoco ? 'none' : null).selectAll('text').classed('has', f => cenUfs.has(CU_UFS[f.properties.codarea]));
  // ── Municípios: só os que têm central são desenhados ──
  //   Estado: todos em laranja (clicáveis → regional); Regional/Central: os da regional em ciano
  //   (clicáveis → central), os das outras regionais do estado apagados; o da central aberta, ciano forte.
  const naRegional = (nivel === 'reg' || nivel === 'cen') && F.reg;
  const munCen = new Map(); // feição → centrais da regional em foco
  CU._munCen = munCen;      // lido pelos eventos fixos dos municípios (_cuCarregarMun)
  const temReg = new Map(); // nível Estado: feição → regional (clique e tooltip)
  CU._munReg = nivel === 'uf' && !fornFoco ? temReg : null;
  const ufsReg = new Set();
  if (naRegional) [...CU.cen.values()].filter(c => c.regional === F.reg && _cuLL(c.cnpj)).forEach(c => {
    const uf = _cuUfCen(c); if (!uf) return;
    ufsReg.add(uf); _cuCarregarMun(uf);
    const f = _cuMunDoPonto(uf, _cuLL(c.cnpj)); if (f) (munCen.get(f) || munCen.set(f, []).get(f)).push(c);
  });
  if (ufFoco) _cuCarregarMun(ufFoco);
  const munSel = F.cen ? _cuMunDoPonto(_cuUfCen(CU.cen.get(F.cen) || {}), _cuLL(CU.cen.get(F.cen)?.cnpj)) : null;
  const comCentral = L.calor && ufFoco ? new Map() : null;
  if (comCentral) [...CU.cen.values()].filter(c => _cuUfCen(c) === ufFoco && _cuLL(c.cnpj)).forEach(c => { const mm = _cuMunDoPonto(ufFoco, _cuLL(c.cnpj)); if (mm) (comCentral.get(mm) || comCentral.set(mm, []).get(mm)).push(c.alias); });
  const munVis = [], munEls = [];
  Object.entries(CU.mun).forEach(([uf, m]) => {
    const ativo = uf === ufFoco || ufsReg.has(uf);
    const temC = new Set();
    if (uf === ufFoco) [...CU.cen.values()].forEach(c => { if (_cuUfCen(c) === uf) { const mm = _cuMunDoPonto(uf, _cuLL(c.cnpj)); if (mm) { temC.add(mm); if (!temReg.has(mm)) temReg.set(mm, c.regional); } } });
    // Só os municípios visíveis (os com central) são tocados: mexer nos ~850 de MG a cada desenho/realce
    // forçava o navegador a recalcular o estilo de todos. O contorno ('d') é gerado na 1ª vez que aparece.
    const vis = new Set(); if (ativo) m.fc.features.forEach(f => { if (temC.has(f) || munCen.has(f) || f === munSel) vis.add(f); });
    (m.shown || []).forEach(f => { if (!vis.has(f)) m.el.get(f).style.display = 'none'; });
    vis.forEach(f => { const el = m.el.get(f); if (!el._d) { el.setAttribute('d', CU.path(f)); el._d = 1; } el.style.display = ''; munVis.push(f); munEls.push(el); });
    m.shown = vis;
    if (!ativo) return;
    // Contorno só onde dois municípios com central se encostam (separa os vizinhos; isolados ficam lisos).
    const viz = _cuVizinhos([...new Set([...temC, ...munCen.keys(), munSel].filter(Boolean))]);
    d3.selectAll([...vis].map(f => m.el.get(f))).attr('class', f => 'mn' + (viz.has(f) ? ' viz' : '') + (munCen.has(f) ? ' foco hasc' + (F.cen && f !== munSel ? ' irma' : '') : temC.has(f) ? (naRegional ? ' temc fora' : ' temc' + (CU._munReg ? ' hasc' : '')) : '') + (f === munSel ? ' sel' : ''))
      .style('stroke', null)
      .style('fill', f => { if (!comCentral || f === munSel) return null; const al = comCentral.get(f); if (!al) return null; const a = arr.filter(n => al.includes(n.cen)); return a.length ? _cuHeat(_cuIdx(a, ref)) : null; });
  });
  CU._munEls = munEls; // realce (hover) toca só estes
  _cuMunMaxPedir(munVis); _cuUfMaxPedir([ufFoco, ...ufsReg]);
  // rotas: só no nível da central, ou as do fornecedor em foco
  const base = nivel === 'cen' ? arr.filter(n => n.cen === F.cen) : fornFoco ? arr.filter(n => fornFoco.has(n.forn)) : [];
  const vis = Object.entries(_cuGroup(base, n => n.cen + '\u0001' + n.forn)).map(([k, a]) => { const [c, f] = k.split('\u0001'); const s = _cuAgg(a); return { c, f, a, s, ix: _cuIdx(a, ref), mats: [...s.mats] }; })
    .filter(l => cenPos.has(l.c) && _cuXY(l.f));
  const foco = l => sel && ((sel.t === 'forn' && l.f === sel.id) || (sel.t === 'rota' && l.c === sel.cen && l.f === sel.forn));
  // Rota pela estrada (OSRM) quando já calculada; senão a curva estimada.
  const curva = l => { const r = _cuRota(l.c, l.f), a = cenPos.get(l.c), b = _cuXY(l.f); if (r) return `M${b}L${_cuRotaGeo(r)._d}L${a}`; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1]; return `M${b[0]},${b[1]}Q${mx - dy * .18},${my + dx * .18} ${a[0]},${a[1]}`; };
  // Espessura da rota: pelo gasto (padrão) ou pelo FRETE POR KM (frete por unidade ÷ km estimados).
  vis.forEach(l => { const km = _cuKmPar(l.c, l.f); l.km = km; l.fkm = km ? l.s.fu / km : 0; l.val = L.esp === 'frete' ? l.fkm : l.s.g; });
  const vmax = d3.max(vis, l => l.val) || 1;
  _cuRotasPedir(vis.map(l => [l.c, l.f]));
  _cuGr.rt.selectAll('path').data(vis, l => l.c + '|' + l.f).join('path').attr('d', curva)
    .attr('class', 'rt') // sem animação do tracejado: ela redesenhava o mapa inteiro a cada quadro
    .style('stroke', l => L.cor ? _cuRtCor(l.ix) : foco(l) ? _cuCssM('--mp-foco') : _cuCssM('--mp-rota'))
    .style('opacity', l => nivel === 'cen' && sel && (sel.t === 'forn' || sel.t === 'rota') ? (foco(l) ? 1 : .2) : .9)
    .each(l => { l.w = (foco(l) ? 1.4 : 1) + 3.2 * Math.sqrt(l.val / vmax); });
  _cuGr.hit.selectAll('path').data(vis, l => l.c + '|' + l.f).join('path').attr('class', 'rthit').attr('d', curva)
    .on('mousemove', (e, l) => { const km = _cuKmPar(l.c, l.f); _cuTip(e, `<b>${_cuE(_cuNomeF(l.f))}</b> → <b>${_cuE(_cuSigla(CU.cen.get(l.c)))}</b><br><span class="mono">${l.mats.map(_cuE).join(', ')}<br>${km ? (_cuRota(l.c, l.f) ? _cuNf0.format(km) + ' km pela estrada · ' + _cuPedTxt(_cuRota(l.c, l.f)) + ' · ' : '~' + _cuNf0.format(km) + ' km estimados · ') : ''}${_cuBrlc(l.s.g)}${l.mats.length === 1 ? ' · ' + _cuPa(l.mats[0], l.s, 'pm') : ''}<br>frete ${l.mats.length === 1 ? _cuPa(l.mats[0], l.s, 'fu') : _cuBrlc(l.s.ge - l.s.g)}${l.fkm && l.mats.length === 1 && l.km ? ' · ' + _cuNfA(l.s).format(_cuVa(l.s, 'fu') / l.km) + '/' + _cuUa(l.mats[0], l.s) + '·km' : ''}<br>preço vs média: ${_cuPct(l.ix)}${l.s.d ? ` · ${l.s.d} alerta${l.s.d > 1 ? 's' : ''}` : ''}</span>`); })
    .on('mouseenter', (e, l) => _cuRealca({ rota: l })).on('mouseleave', () => { _cuTipOff(); _cuRealceOff(); })
    .on('click', (e, l) => { CU.sel = { t: 'rota', cen: l.c, forn: l.f }; CU.tab = 'nfs'; _cuUpdate(false); });
  // fornecedores: os das rotas visíveis + (nível central) alternativas em cinza
  const ativos = new Set(vis.map(l => l.f));
  const fl = [...ativos];
  if (fornFoco) fornFoco.forEach(fk => { if (!ativos.has(fk) && _cuXY(fk)) fl.push(fk); });
  // Central aberta: além dos que entregaram no período, só os que JÁ entregaram nesta central em algum
  // momento da base (em cinza). Não mostra todos os que vendem o mesmo material (Hugo, 26/11: poluía).
  if (nivel === 'cen') (CU.pares || []).forEach(p => { if (p.cen === F.cen && !ativos.has(p.forn) && !fl.includes(p.forn) && _cuXY(p.forn) && (!F.mats.size || F.mats.has(p.mat))) fl.push(p.forn); });
  // Raio de atendimento (central aberta): círculo de N km em LINHA RETA e os fornecedores dentro dele
  // que vendem algum material desta central, mesmo sem compra aqui (alternativas próximas).
  const llCen = nivel === 'cen' ? _cuLL(CU.cen.get(F.cen)?.cnpj) : null, noRaio = new Map();
  if (llCen && L.raio > 0) {
    const matsCen = new Set((CU.pares || []).filter(p => p.cen === F.cen).map(p => p.mat));
    const cand = new Set([...CU.fornMats.keys(), ...[...CU.geo.values()].filter(g => g.tipo === 'fornecedor').map(g => g.cnpj)]);
    cand.forEach(fk => {
      const ll = _cuLL(fk); if (!ll || fl.includes(fk)) return;
      const vende = !CU.fornMats.has(fk) || [...CU.fornMats.get(fk)].some(m => matsCen.has(m) && (!F.mats.size || F.mats.has(m)));
      const km = _cuKm(llCen, ll) / 1.3; // _cuKm já vem × 1,3 (estrada); o raio é linha reta
      if (vende && km <= L.raio) { noRaio.set(fk, km); fl.push(fk); }
    });
  }
  _cuGr.raio.selectAll('path').data(llCen && L.raio > 0 ? [d3.geoCircle().center(llCen).radius(L.raio / 111.2)()] : []).join('path').attr('class', 'raio').attr('d', CU.path);
  // Tooltip do fornecedor: soma uma vez por desenho (antes filtrava o recorte inteiro a cada movimento do mouse).
  const porFornArr = _cuGroup(arr, 'forn'), aggFornCache = new Map();
  const aggForn = fk => { let s = aggFornCache.get(fk); if (!s) aggFornCache.set(fk, s = _cuAgg(porFornArr[fk] || [])); return s; };
  const selF = fk => !!fornFoco?.has(fk) && (sel?.t === 'forn' || sel?.t === 'rota');
  // Alternativas (cinza) desenhadas primeiro: ficam por baixo dos fornecedores com compra.
  const flOrd = [...fl.filter(fk => !ativos.has(fk)), ...fl.filter(fk => ativos.has(fk))];
  _cuPontos(_cuGr.f.selectAll('circle.pt').data(flOrd, fk => fk), 'forn')
    .attr('class', fk => 'pt pt-forn' + (ativos.has(fk) ? '' : ' off') + (noRaio.has(fk) ? ' raio' : '') + (selF(fk) ? ' sel' : ''))
    .each(function (fk) { this._xy = _cuXY(fk); this._r = selF(fk) ? 6 : ativos.has(fk) ? 4.5 : 3.5; })
    .on('mousemove', (e, fk) => { const a = aggForn(fk), g = CU.geo.get(fk); _cuTip(e, `<b>${_cuE(_cuNomeF(fk))}</b><br><span class="mono">${_cuE((g?.municipio || '') + (g?.uf ? '/' + g.uf : ''))}<br>${a.n ? _cuBrlc(a.g) + ' no recorte' : noRaio.has(fk) ? 'no raio: ' + _cuNf0.format(noRaio.get(fk)) + ' km em linha reta · nunca entregou nesta central' : 'sem compra no período (já entregou nesta central)'}</span>`); })
    .on('mouseenter', (e, fk) => _cuRealca({ forns: new Set([fk]) })).on('mouseleave', () => { _cuTipOff(); _cuRealceOff(); })
    .on('click', (e, fk) => { CU.sel = { t: 'forn', id: fk }; CU.tab = 'nfs'; _cuUpdate(false); })
    .order();
  // ── Pedágios nas rotas desenhadas ──
  const peds = new Map();
  if (CU.ped) vis.forEach(l => (_cuRota(l.c, l.f)?.pedagios || []).forEach(id => { const p = CU.ped.get(id); if (p) (peds.get(p) || peds.set(p, []).get(p)).push(l); }));
  _cuPontos(_cuGr.pd.selectAll('circle.pt').data([...peds.keys()], p => p.id), 'ped')
    .each(function (p) { this._xy = CU.proj(p.ll); this._r = 5.5; })
    .on('mousemove', (e, p) => { const ls = peds.get(p) || []; _cuTip(e, `<b>Pedágio</b>${p.op || p.nome ? ' · ' + _cuE([p.op, p.nome].filter(Boolean).join(' · ')) : ''}<br><span class="mono">${ls.length} rota${ls.length > 1 ? 's' : ''} passa${ls.length > 1 ? 'm' : ''} aqui: ${ls.slice(0, 4).map(l => _cuE(_cuNomeF(l.f))).join(', ')}${ls.length > 4 ? '…' : ''}</span>`); })
    .on('mouseenter', (e, p) => _cuRealca({ forns: new Set((peds.get(p) || []).map(l => l.f)) })).on('mouseleave', () => { _cuTipOff(); _cuRealceOff(); });
  if (!CU.ped && vis.length) _cuPedagios().then(() => _cuDesenhar());
  // ── Centrais ──
  const porCen = _cuGroup(arr, 'cen');
  let cs = [];
  if (nivel === 'uf' && !fornFoco) cs = [...CU.cen.values()].filter(c => cenPos.has(c.alias) && _cuUfCen(c) === ufFoco);
  else if (naRegional) cs = [...CU.cen.values()].filter(c => cenPos.has(c.alias) && (c.regional === F.reg || _cuUfCen(c) === ufFoco));
  else if (fornFoco) cs = [...CU.cen.values()].filter(c => cenPos.has(c.alias) && vis.some(l => l.c === c.alias));
  const cenSel = c => F.cen === c.alias || (sel?.t === 'cen' && sel.id === c.alias) || (sel?.t === 'rota' && sel.cen === c.alias) || (CU.cmpCen || []).includes(c.alias);
  cs.forEach(c => {
    // Com uma central aberta o recorte fica só nela: as outras da regional não viram "sem NF" (cinza) por isso.
    const a = _cuAgg(porCen[c.alias] || []); c._g = a.g; c._nd = a.d; c._sem = !porCen[c.alias] && nivel !== 'cen'; c._xy = cenPos.get(c.alias);
    c._foco = naRegional && c.regional === F.reg; c._fora = naRegional && !c._foco;
    // Central aberta: as outras da mesma regional esmaecem (continuam clicáveis para trocar).
    c._irma = c._foco && !!F.cen && c.alias !== F.cen;
  });
  const gmax = d3.max(cs, c => c._g) || 1;
  cs.forEach(c => { c._rr = cenSel(c) ? 7 : c._fora ? 3.5 : L.calor && !c._sem ? 4 + 5 * Math.sqrt(c._g / gmax) : 5; });
  // Desenha as apagadas primeiro (ficam por baixo das centrais da regional em foco).
  const csOrd = [...cs.filter(c => c._fora), ...cs.filter(c => !c._fora)];
  _cuPontos(_cuGr.c.selectAll('circle.pt').data(csOrd, c => c.alias), 'cen')
    .attr('class', c => 'pt pt-cen' + (c._sem ? ' off' : '') + (c._foco ? ' foco' : '') + (c._irma ? ' irma' : '') + (c._fora ? ' fora' : '') + (cenSel(c) ? ' sel' : ''))
    .each(function (c) { this._xy = c._xy; this._r = c._rr; })
    .on('mousemove', (e, c) => _cuTip(e, `<b>${_cuE(_cuSigla(c))}</b> · ${_cuE(c.nome)}<br><span class="mono">${_cuE(c.regional)}${CU.geo.get(c.cnpj)?.municipio ? ' · ' + _cuE(CU.geo.get(c.cnpj).municipio + '/' + (CU.geo.get(c.cnpj).uf || '')) : ''}<br>${c._sem ? 'sem NF no período e filtros' : _cuBrlc(c._g)}${c._nd ? ` · ${c._nd} alerta${c._nd > 1 ? 's' : ''} de preço` : ''}<br>${nivel === 'uf' ? 'clique para abrir a regional' : 'clique para abrir a central'} · Ctrl+clique compara</span>`))
    .on('mouseenter', (e, c) => _cuRealca({ cens: new Set([c.alias]) })).on('mouseleave', () => { _cuTipOff(); _cuRealceOff(); })
    .on('click', (e, c) => (e.ctrlKey || e.metaKey) ? _cuComparaAdd(c) : nivel === 'uf' && !fornFoco ? _cuAbreRegional(c.regional) : _cuAbreCentral(c))
    .order();
  // Nível Estado: soma por regional para o tooltip do município (CU._regInfo, lido pelos eventos fixos).
  CU._regInfo = nivel === 'uf' && !fornFoco ? new Map(Object.entries(_cuGroup(arr, n => CU.cen.get(n.cen).regional)).map(([r, a]) => [r, { s: _cuAgg(a), n: new Set(a.map(x => x.cen)).size }])) : null;
  // selos de alerta: no centro do estado (Brasil) ou ao lado do ponto da central (não nas apagadas)
  const selosUf = nivel === 'br' && !fornFoco ? Object.entries(gUf).filter(([u, s]) => s.d > 0).map(([u, s]) => { const st = CU.br.features.find(f => CU_UFS[f.properties.codarea] === u); return st ? { id: 'uf' + u, _xy: CU.path.centroid(st), _nd: s.d, _rr: 7 } : null; }).filter(Boolean) : [];
  _cuGr.b.selectAll('g').data(L.selos ? [...selosUf, ...cs.filter(c => !c._fora)].filter(x => x._nd > 0) : [], x => x.id || x.alias)
    .join(en => { const g = en.append('g').attr('class', 'bdg'); g.append('circle'); g.append('text'); return g; })
    .each(function (x) { d3.select(this).select('text').text(x._nd > 999 ? '999+' : x._nd); });
  // rótulos (dx/dy em px de tela; só do que está visível)
  // Distância de cada rota no meio do traçado: pela estrada (OSRM) ou, sem rota ainda, ~ linha reta × 1,3.
  const kmRotas = vis.length > 60 ? [] : vis.map(l => {
    const a = cenPos.get(l.c), b = _cuXY(l.f), km = _cuKmPar(l.c, l.f); if (!km) return null;
    const r = _cuRota(l.c, l.f); if (r) { const m = _cuRotaGeo(r)._mid; return { id: 'k' + l.c + '|' + l.f, cen: l.c, forn: l.f, x: m[0], y: m[1], t: _cuNf0.format(km) + ' km', cls: 'lbl km', dy: 4, pri: -1 }; }
    const cx = (a[0] + b[0]) / 2 - (b[1] - a[1]) * .18, cy = (a[1] + b[1]) / 2 + (b[0] - a[0]) * .18;
    return { id: 'k' + l.c + '|' + l.f, cen: l.c, forn: l.f, x: .25 * b[0] + .5 * cx + .25 * a[0], y: .25 * b[1] + .5 * cy + .25 * a[1], t: '~' + _cuNf0.format(km) + ' km', cls: 'lbl km', dy: 4, pri: -1 };
  }).filter(Boolean);
  const lb = [
    ...kmRotas,
    // Nomes aparecem conforme o zoom, só os que cabem sem encostar (_cuLblCull): prioridade para o
    // aberto/selecionado, depois o maior gasto; km das rotas por último (Hugo, 27/11).
    ...cs.filter(c => !c._fora).map(c => ({ id: 'c' + c.alias, cen: c.alias, x: c._xy[0], y: c._xy[1], t: _cuSigla(c), cls: 'lbl dir' + (c._foco ? ' foco' : '') + (c._irma ? ' irma' : ''), dx: c._rr + 4, dy: 4, pri: cenSel(c) ? 1e15 : (c._g || 0) + (c._irma ? 0 : 1) })),
    ...fl.filter(fk => ativos.has(fk) || fornFoco?.has(fk)).map(fk => { const p = _cuXY(fk); return { id: 'f' + fk, forn: fk, x: p[0], y: p[1], t: _cuNomeF(fk), cls: 'lbl f' + (ativos.has(fk) ? '' : ' off'), dy: -10, pri: selF(fk) ? 1e15 : aggForn(fk).g || 0 }; }),
  ];
  _cuGr.l.selectAll('text').data(lb, d => d.id).join('text').attr('class', d => d.cls).text(d => d.t);
  _cuEdDesenhar();
  _cuRescale();
}
// Esconde os rótulos que encostariam num de prioridade maior, na escala atual (roda a cada quadro de zoom;
// ~100 rótulos no máximo, comparação direta). Largura estimada pelo nº de caracteres.
function _cuLblCull(k) {
  const boxes = [], itens = [];
  _cuGr.l.node().childNodes.forEach(el => { if (el.__data__) itens.push(el); });
  itens.sort((a, b) => (b.__data__.pri ?? 0) - (a.__data__.pri ?? 0));
  for (const el of itens) {
    const d = el.__data__, w = d.t.length * 6.6 + 6, h = 14, x = d.x * k + (d.dx || 0), y = d.y * k + (d.dy || 0);
    const x0 = d.cls.includes('dir') ? x : x - w / 2, y0 = y - h + 3;
    const ok = d.pri >= 1e15 || !boxes.some(b => x0 < b[2] && x0 + w > b[0] && y0 < b[3] && y0 + h > b[1]);
    if (ok) boxes.push([x0, y0, x0 + w, y0 + h]);
    const v = ok ? '' : 'none'; if (el.style.display !== v) el.style.display = v;
  }
}
function _cuRescale() {
  if (!_cuG) return;
  _cuReguaEscala();
  const k = CU.K;
  _cuGr.rt.selectAll('path').style('stroke-width', l => l.w / k).style('stroke-dasharray', CU.L.cor ? `${6 / k} ${5 / k}` : `${4 / k} ${3 / k}`);
  _cuGr.hit.selectAll('path').style('stroke-width', 10 / k);
  // Pontos com tamanho fixo na tela (o zoom só muda a posição).
  [_cuGr.c, _cuGr.f, _cuGr.pd, _cuGr.ed].forEach(g => g.selectAll('circle.pt').each(function () { this.setAttribute('cx', this._xy[0]); this.setAttribute('cy', this._xy[1]); this.setAttribute('r', (this._r || 5) / k); this.style.strokeWidth = (1.6 / k) + 'px'; }));
  _cuGr.b.selectAll('g').each(function (x) { const o = (x._rr || 6) * .72 + 3, cx = x._xy[0] + o / k, cy = x._xy[1] - o / k; d3.select(this).select('circle').attr('cx', cx).attr('cy', cy).attr('r', (x._nd > 99 ? 9 : 7) / k).style('stroke-width', 1.2 / k); d3.select(this).select('text').attr('x', cx).attr('y', cy).style('font-size', ((x._nd > 99 ? 7.5 : 8.5) / k) + 'px'); });
  _cuGr.stl.selectAll('text').style('font-size', (14 / k) + 'px').style('display', k > 2.6 ? 'none' : null);
  _cuLblCull(k);
  _cuGr.l.selectAll('text').style('font-size', (11.5 / k) + 'px').attr('x', d => d.x + (d.dx || 0) / k).attr('y', d => d.y + d.dy / k).style('stroke-width', 3.5 / k);
}

/* ───────── migalhas, legenda, filtros ───────── */
function _cuCrumbs() {
  const F = CU.F, el = document.getElementById('cu-crumbs'); el.innerHTML = '';
  const it = [['Brasil', () => { Object.assign(F, { uf: '', reg: '', cen: '' }); CU.sel = null; _cuUpdate(true); }, !F.uf && !F.reg && !F.cen]];
  const regsUf = F.uf ? _cuRegsDaUf(F.uf) : [];
  if (F.uf && regsUf.length > 1) it.push([F.uf, () => { Object.assign(F, { reg: '', cen: '' }); CU.sel = { t: 'uf', uf: F.uf }; _cuUpdate(true); }, !F.reg]);
  if (F.reg) it.push([F.reg, () => { F.cen = ''; CU.sel = { t: 'reg', reg: F.reg }; _cuUpdate(true); }, !F.cen]);
  if (F.cen) it.push([CU.cen.get(F.cen)?.nome || F.cen, null, true]);
  it.forEach(([t, fn, cur], i) => {
    if (i) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '›'; el.append(s); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'c' + (cur ? ' cur' : ''); b.textContent = t; if (fn && !cur) b.onclick = fn; el.append(b);
  });
  // (As regionais do estado ficam no mapa, pintadas, e no filtro Regional: sem fila de botões aqui.)
  if (F.cen) { const b = document.createElement('button'); b.type = 'button'; b.className = 'c'; b.textContent = CU.soMun ? 'Ver fornecedores' : 'Ver só o município'; b.onclick = _cuAlternaMunicipio; el.append(b); }
}
function _cuLegenda() {
  // Legenda e dica mudam com o nível: só explica o que está desenhado.
  const L = CU.L, nivel = _cuNivel(), rotas = nivel === 'cen' || !!_cuFornFoco();
  const dica = rotas ? 'Clique numa rota ou fornecedor para detalhar' : { br: 'Clique num estado para ver as regionais', uf: 'Clique numa regional para ver as centrais', reg: 'Clique numa central para ver os fornecedores' }[nivel];
  let h = `<div class="dica">${dica}</div><div class="lyr"><b>Camadas</b>
    ${rotas ? `<label><input type="checkbox" data-l="cor"${L.cor ? ' checked' : ''}> Rotas coloridas por preço</label>` : ''}
    <label><input type="checkbox" data-l="calor"${L.calor ? ' checked' : ''}> Mapa de calor</label>
    ${rotas ? `<label>Espessura <select data-l="esp" class="cu-leg-sel"><option value="gasto"${L.esp === 'gasto' ? ' selected' : ''}>gasto</option><option value="frete"${L.esp === 'frete' ? ' selected' : ''}>frete por km</option></select></label>` : ''}
    ${nivel === 'cen' ? `<label>Raio <select data-l="raio" class="cu-leg-sel">${[0, 50, 100, 200, 300].map(v => `<option value="${v}"${L.raio === v ? ' selected' : ''}>${v ? v + ' km' : 'desligado'}</option>`).join('')}</select></label>` : ''}</div>`;
  // Ponto da legenda (mesmo desenho do mapa).
  const ic = (tipo, cor) => `<i style="width:10px;height:10px;border-radius:50%;background:${cor};box-shadow:0 0 0 1.5px var(--mp-halo)"></i>`;
  if (nivel === 'br' && !rotas && !L.calor) h += `<div class="r"><i class="grad" style="width:60px;background:linear-gradient(90deg,var(--mp-uf-min),var(--mp-uf-max))"></i>Estado · tom = gasto no período</div>`;
  if (nivel === 'uf' && !rotas) h += `<div class="r">${ic('cen', 'var(--mp-cen)')}Central (sigla SAP) · clique abre a regional</div><div class="r"><i style="width:14px;height:10px;border-radius:2px;background:var(--mp-mun);border:1px solid var(--mp-mun-borda)"></i>Município com central</div>`;
  if (nivel === 'reg' || nivel === 'cen') h += `<div class="r">${ic('cen', 'var(--mp-foco)')}Central da regional (ligadas pela faixa)</div><div class="r">${ic('cen', 'var(--mp-cen-fora)')}Outras centrais do estado</div>`;
  else if (rotas) h += `<div class="r">${ic('cen', 'var(--mp-cen)')}Central</div>`;
  if (nivel === 'reg') h += `<div class="r"><i style="width:14px;height:10px;border-radius:2px;background:var(--mp-foco-mun);border:1px solid var(--mp-foco)"></i>Município da regional (clique para abrir)</div>`;
  if (rotas) {
    h += `<div class="r">${ic('forn', 'var(--mp-forn)')}Fornecedor com compra</div>`;
    if (nivel === 'cen') {
      h += `<div class="r">${ic('forn', 'var(--mp-forn-off)')}Já entregou nesta central, sem compra no período</div>`;
      if (L.raio) h += `<div class="r"><i style="width:10px;height:10px;border-radius:50%;background:var(--mp-forn-off);box-shadow:0 0 0 1.5px var(--mp-foco)"></i>No raio de ${L.raio} km, nunca entregou aqui</div>`;
      h += `<div class="r">${ic('ped', 'var(--mp-ped)')}Praça de pedágio no trajeto <span style="opacity:.6">· © OpenStreetMap</span></div>`;
      const fora = _cuForaDoMapa(_cuNfsF().filter(n => n.cen === CU.F.cen)).forns.length;
      if (fora) h += `<div class="r" style="color:var(--mp-medio)"><i class="ti ti-map-pin-off"></i>${fora} fornecedor${fora > 1 ? 'es' : ''} com compra sem localização · veja no Resumo</div>`;
    }
    h += L.cor ? `<div class="r"><i style="width:18px;height:3px;background:var(--mp-ruim)"></i>rota &gt; 6% acima da média</div><div class="r"><i style="width:18px;height:3px;background:var(--mp-medio)"></i>2 a 6% acima</div><div class="r"><i style="width:18px;height:3px;background:var(--mp-bom)"></i>abaixo da média</div><div class="r" style="color:var(--mp-txt2)">espessura = ${L.esp === 'frete' ? 'frete por km' : 'gasto'}</div>`
      : `<div class="r"><i style="width:18px;border-top:2px dashed var(--mp-rota)"></i>Fornecimento no período</div>`;
  }
  if (L.calor) h += `<div class="r"><i class="grad" style="background:linear-gradient(90deg,var(--mp-bom),var(--mp-chip) 50%,var(--mp-ruim))"></i></div><div class="r" style="justify-content:space-between;width:120px;color:var(--mp-txt2)"><span>−12%</span><span>média</span><span>+12%</span></div>`;
  // Recolhida por padrão (atrapalhava a visão do mapa); a escolha fica guardada no navegador.
  if (CU.legAberta === undefined) { try { CU.legAberta = localStorage.getItem('custos.legenda') === '1'; } catch (_) { CU.legAberta = false; } }
  const el = document.getElementById('cu-legend');
  const fora = nivel === 'cen' ? _cuForaDoMapa(_cuNfsF().filter(n => n.cen === CU.F.cen)).forns.length : 0;
  el.classList.toggle('fechada', !CU.legAberta);
  el.innerHTML = CU.legAberta
    ? `<div class="cu-leg-top"><b>Legenda e camadas</b><button type="button" class="cu-leg-tg" title="Recolher a legenda">−</button></div>${h}`
    : `<button type="button" class="cu-leg-tg cu-leg-btn" title="${_cuE(dica)}"><i class="ti ti-list-details"></i> Legenda${fora ? ` <span class="cu-leg-aviso" title="${fora} fornecedor(es) com compra sem localização">${fora} fora do mapa</span>` : ''}</button>`;
  el.querySelector('.cu-leg-tg').onclick = () => { CU.legAberta = !CU.legAberta; try { localStorage.setItem('custos.legenda', CU.legAberta ? '1' : '0'); } catch (_) { /* sem storage */ } _cuLegenda(); };
  el.querySelectorAll('[data-l]').forEach(i => i.onchange = () => { CU.L[i.dataset.l] = i.type === 'checkbox' ? i.checked : i.dataset.l === 'raio' ? +i.value : i.value; _cuUpdate(false); });
}
// Seleção múltipla com busca (Regional, Central, Material, Fornecedor). O conjunto é o
// próprio filtro em CU.F; onChange recebe o conjunto já alterado.
function _cuMulti(id, opts, set, todos, onChange) {
  const host = document.getElementById(id);
  if (!host._ok) {
    host._ok = true;
    host.innerHTML = `<button type="button" class="form-select cu-ms-btn"></button><div class="cu-ms-pop" hidden><input class="form-input cu-ms-busca" placeholder="Buscar"><div class="cu-ms-acoes"><button type="button" data-a="vis">Marcar os visíveis</button><button type="button" data-a="limpar">Limpar</button></div><div class="cu-ms-lista"></div></div>`;
    const pop = host.querySelector('.cu-ms-pop'), busca = host.querySelector('.cu-ms-busca');
    host.querySelector('.cu-ms-btn').onclick = () => {
      const abrir = pop.hidden;
      document.querySelectorAll('.cu-ms-pop').forEach(p => { p.hidden = true; });
      if (abrir) { pop.hidden = false; busca.value = ''; _cuMultiLista(host); busca.focus(); }
    };
    busca.oninput = () => _cuMultiLista(host);
    host.querySelector('.cu-ms-lista').onchange = e => { const v = e.target.dataset.v; if (v == null) return; e.target.checked ? host._set.add(v) : host._set.delete(v); host._onChange(host._set); };
    host.querySelector('[data-a="vis"]').onclick = () => { host._visiveis.forEach(v => host._set.add(v)); host._onChange(host._set); };
    host.querySelector('[data-a="limpar"]').onclick = () => { host._set.clear(); host._onChange(host._set); };
  }
  // Itens marcados que saíram da lista (ex.: trocou o período) continuam visíveis para desmarcar.
  const tem = new Set(opts.map(o => o[0]));
  host._opts = [...opts, ...[...set].filter(v => !tem.has(v)).map(v => [v, (id === 'cu-f-forn' ? _cuNomeF(v) : CU.cen.get(v)?.nome || v) + ' (sem NF no período)'])];
  host._set = set; host._onChange = onChange;
  const sel = host._opts.filter(o => set.has(o[0]));
  const btn = host.querySelector('.cu-ms-btn');
  btn.textContent = !set.size ? todos : set.size === 1 ? (sel[0]?.[1] || [...set][0]) : `${set.size} selecionados`;
  btn.title = sel.map(o => o[1]).join('\n');
  host.classList.toggle('on', set.size > 0);
  if (!host.querySelector('.cu-ms-pop').hidden) _cuMultiLista(host);
}
function _cuMultiLista(host) {
  const q = _cuNomeNorm(host.querySelector('.cu-ms-busca').value), lista = host.querySelector('.cu-ms-lista');
  const vis = host._opts.filter(([v, t]) => !q || _cuNomeNorm(t + ' ' + v).includes(q));
  host._visiveis = vis.map(o => o[0]);
  // Marcados primeiro; ponytail: lista corta em 400 itens (a busca acha o resto).
  const ord = [...vis.filter(o => host._set.has(o[0])), ...vis.filter(o => !host._set.has(o[0]))].slice(0, 400);
  const top = lista.scrollTop;
  lista.innerHTML = ord.length ? ord.map(([v, t]) => `<label><input type="checkbox" data-v="${_cuE(v)}"${host._set.has(v) ? ' checked' : ''}> <span>${_cuE(t)}</span></label>`).join('') + (vis.length > 400 ? `<div class="cu-ms-mais">+ ${vis.length - 400}: refine a busca</div>` : '') : '<div class="cu-ms-mais">Nada encontrado</div>';
  lista.scrollTop = top;
}
function _cuFiltros() {
  const F = CU.F, per = _cuPeriodo();
  const cens = [...new Set(per.map(n => n.cen))].map(a => CU.cen.get(a));
  _cuMulti('cu-f-reg', [...new Set(cens.map(c => c.regional))].sort().map(r => [r, r]), F.regs, 'Todas', s => {
    // Uma regional: o mapa vai até ela. Várias: volta ao Brasil mostrando só as marcadas.
    const r = s.size === 1 ? [...s][0] : '', c = r && [...CU.cen.values()].find(x => x.regional === r);
    Object.assign(F, { reg: r, cen: '', uf: c ? _cuUfCen(c) : '' }); F.cens = new Set();
    CU.sel = r ? { t: 'reg', reg: r } : null; _cuNavFeita(); _cuUpdate(true);
  });
  _cuMulti('cu-f-cen', cens.filter(c => !F.regs.size || F.regs.has(c.regional)).sort((a, b) => a.nome.localeCompare(b.nome)).map(c => [c.alias, c.nome]), F.cens, 'Todas', s => {
    // Uma central: abre. Várias da mesma regional: vai à regional. Várias regionais: Brasil.
    const cs = [...s].map(a => CU.cen.get(a)).filter(Boolean), regs = [...new Set(cs.map(c => c.regional))];
    if (cs.length === 1) { Object.assign(F, { uf: _cuUfCen(cs[0]), reg: cs[0].regional, cen: cs[0].alias }); CU.sel = { t: 'cen', id: cs[0].alias }; }
    else if (regs.length === 1) { Object.assign(F, { uf: _cuUfCen(cs[0]), reg: regs[0], cen: '' }); CU.sel = { t: 'reg', reg: regs[0] }; }
    else { Object.assign(F, { uf: '', reg: '', cen: '' }); CU.sel = null; }
    _cuNavFeita(); _cuUpdate(true);
  });
  _cuMulti('cu-f-mat', [...new Set(per.map(n => n.mat))].sort().map(m => [m, m]), F.mats, 'Todos', () => _cuUpdate(false));
  _cuMulti('cu-f-forn', [...new Set(per.filter(n => !F.mats.size || F.mats.has(n.mat)).map(n => n.forn))].map(fk => [fk, _cuNomeF(fk)]).sort((a, b) => a[1].localeCompare(b[1])), F.forns, 'Todos', s => {
    CU.sel = s.size === 1 ? { t: 'forn', id: [...s][0] } : (CU.sel?.t === 'forn' || CU.sel?.t === 'rota' ? null : CU.sel); _cuUpdate(false);
  });
  document.getElementById('cu-f-div').checked = F.div;
  const lbl = document.getElementById('cu-month-label'); if (lbl) lbl.textContent = _cuPerTxt() || 'Selecionar mês';
}
// O filtro já acertou a navegação: registra para _cuSync não sobrescrever os conjuntos.
function _cuNavFeita() { const F = CU.F; CU._navAnt = F.uf + '|' + F.reg + '|' + F.cen; }
// Seletor de meses: clique marca/desmarca; Shift+clique marca o intervalo; atalhos.
function _cuMesGrid() {
  const y = CU.viewAno, temDados = CU.meses || new Set(), sel = new Set(CU.mesesSel || []);
  document.getElementById('cu-month-inner').innerHTML = `<div class="cal-header"><button class="cal-nav-btn" type="button" data-cuano="-1"><i class="ti ti-chevron-left"></i></button><span class="cal-header-center" style="cursor:default">${y}</span><button class="cal-nav-btn" type="button" data-cuano="1"><i class="ti ti-chevron-right"></i></button></div>
    <div class="cal-month-grid">${CU_MESES.map((n, i) => { const ym = y * 100 + i + 1; return `<button class="cal-grid-item${sel.has(ym) ? ' active' : ''}" type="button" data-cumes="${ym}" style="${temDados.has(ym) ? '' : 'opacity:.45'}">${n}</button>`; }).join('')}</div>
    <div class="cu-mes-atalhos"><button type="button" data-cuat="1">Último mês</button><button type="button" data-cuat="3">Últimos 3</button><button type="button" data-cuat="ano">Ano ${y}</button></div>
    <div class="cu-mes-dica">Clique marca ou desmarca · Shift+clique marca o intervalo</div>`;
  document.querySelectorAll('#cu-month-inner [data-cuano]').forEach(b => b.onclick = e => { e.stopPropagation(); CU.viewAno += +b.dataset.cuano; _cuMesGrid(); });
  document.querySelectorAll('#cu-month-inner [data-cumes]').forEach(b => b.onclick = e => {
    const ym = +b.dataset.cumes, s = new Set(CU.mesesSel || []);
    if (e.shiftKey && CU._mesAnc) {
      const idx = v => Math.floor(v / 100) * 12 + v % 100 - 1, [a, z] = [idx(CU._mesAnc), idx(ym)].sort((p, q) => p - q);
      for (let k = a; k <= z; k++) s.add(Math.floor(k / 12) * 100 + k % 12 + 1);
    } else if (s.has(ym)) { if (s.size > 1) s.delete(ym); } else s.add(ym);
    CU._mesAnc = ym; _cuSetMeses([...s]);
  });
  document.querySelectorAll('#cu-month-inner [data-cuat]').forEach(b => b.onclick = () => {
    const ms = [...(CU.meses || [])].sort((p, q) => p - q), at = b.dataset.cuat;
    _cuSetMeses(at === 'ano' ? ms.filter(ym => Math.floor(ym / 100) === y) : ms.slice(-(+at)));
  });
}
function _cuSetMeses(lista) {
  if (!lista.length) return;
  CU.mesesSel = [...new Set(lista)].sort((p, q) => p - q); CU.mes = CU.mesesSel[CU.mesesSel.length - 1];
  _cuMesGrid(); _cuUpdate(false);
}

/* ───────── comentários ───────── */
const _cuComKey = (f, m, c, nf) => [f, m, c, nf || ''].join('\u0001');
function _cuSetComs(rows) { CU.coms = rows; CU.comPorChave = new Map(); rows.forEach(r => { const k = _cuComKey(r.fornecedor, r.material, r.central, r.nf); (CU.comPorChave.get(k) || CU.comPorChave.set(k, []).get(k)).push(r); }); }
async function _cuRecarregarComs() {
  try { _cuSetComs(await _cuFetchAll('custos_comentarios', '*', 'created_at')); } catch (e) { console.warn('[Custos] comentários:', e); return; }
  if (CU.comAtual) _cuComLista();
  if (document.getElementById('page-custos')?.classList.contains('active')) { _cuStrip(); _cuPainel(); }
}
const _CU_ICO = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2.5 3h11v7.5h-6L4.5 13v-2.5h-2z" style="fill:none;stroke:currentColor;stroke-width:1.4;stroke-linejoin:round"/></svg>';
function _cuComBtn(f, m, c, nf, rotulo, compacto) {
  const n = (CU.comPorChave.get(_cuComKey(f, m, c, nf)) || []).length;
  return `<button type="button" class="cu-cbtn${n ? ' has' : ''}" data-cuc-f="${_cuE(f)}" data-cuc-m="${_cuE(m)}" data-cuc-c="${_cuE(c)}" data-cuc-n="${_cuE(nf || '')}" data-cuc-l="${_cuE(rotulo)}" title="Comentários do analista">${_CU_ICO}${n ? '<span>' + n + '</span>' : compacto ? '' : '<span>Comentar</span>'}</button>`;
}
function _cuComAbrir(ctx) { CU.comAtual = ctx; CU.comEditId = null; document.getElementById('cu-com-lbl').textContent = ctx.l; document.getElementById('cu-com-txt').value = ''; document.getElementById('cu-com-salvar').textContent = 'Salvar comentário'; _cuComLista(); document.getElementById('cu-com').hidden = false; document.getElementById('cu-com-txt').focus(); }
function _cuComLista() {
  const c = CU.comAtual, l = CU.comPorChave.get(_cuComKey(c.f, c.m, c.c, c.n)) || [], meu = window.currentUser?.id;
  document.getElementById('cu-com-list').innerHTML = l.length ? l.map(r => `<div class="cu-ci"><div class="cm"><span><b>${_cuE(r.autor_nome || '—')}</b> · ${_cuE(new Date(r.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }))}${r.updated_at && r.updated_at !== r.created_at ? ' · editado' : ''}</span>${r.user_id === meu ? `<button type="button" data-ed="${r.id}">Editar</button><button type="button" class="del" data-del="${r.id}">Apagar</button>` : ''}</div>${_cuE(r.texto)}</div>`).join('') : '<div class="cu-note">Nenhum comentário ainda.</div>';
  document.querySelectorAll('#cu-com-list [data-ed]').forEach(b => b.onclick = () => { const r = CU.coms.find(x => x.id === b.dataset.ed); CU.comEditId = r.id; const t = document.getElementById('cu-com-txt'); t.value = r.texto; t.focus(); document.getElementById('cu-com-salvar').textContent = 'Salvar edição'; });
  document.querySelectorAll('#cu-com-list [data-del]').forEach(b => b.onclick = async () => {
    if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar exclusão'; return; }
    const { error } = await window.supabaseClient.from('custos_comentarios').delete().eq('id', b.dataset.del);
    if (error) { toast('Não foi possível apagar o comentário: ' + error.message, 'error'); return; }
    await _cuRecarregarComs();
  });
}
async function _cuComSalvar(e) {
  e.preventDefault();
  const t = document.getElementById('cu-com-txt'), texto = t.value.trim(), c = CU.comAtual;
  if (!texto) { t.focus(); return; }
  const q = window.supabaseClient.from('custos_comentarios');
  const autor = typeof _ocNomeAtor === 'function' ? _ocNomeAtor() : (window.currentUser?.name || window.currentUser?.email || '—');
  const { error } = CU.comEditId
    ? await q.update({ texto, updated_at: new Date().toISOString() }).eq('id', CU.comEditId)
    : await q.insert({ fornecedor: c.f, material: c.m, central: c.c, nf: c.n || null, texto, autor_nome: autor });
  if (error) { toast('Não foi possível salvar o comentário: ' + error.message, 'error'); return; }
  t.value = ''; CU.comEditId = null; document.getElementById('cu-com-salvar').textContent = 'Salvar comentário';
  await _cuRecarregarComs();
}

/* ───────── painel ───────── */
function _cuEscopoNfs() {
  let a = _cuNfsF(); const s = CU.sel; if (!s) return a;
  if (s.t === 'forn') a = a.filter(n => n.forn === s.id);
  if (s.t === 'rota') a = a.filter(n => n.cen === s.cen && n.forn === s.forn);
  if (s.t === 'reg') a = a.filter(n => CU.cen.get(n.cen).regional === s.reg);
  if (s.t === 'uf') a = a.filter(n => _cuUfCen(CU.cen.get(n.cen)) === s.uf);
  if (s.t === 'cen') a = a.filter(n => n.cen === s.id);
  return a;
}
function _cuBarras(items, fmt, act) { const mx = d3.max(items, i => i.v) || 1; return `<div class="cu-bars">${items.map(it => `<div class="cu-bar" data-k="${_cuE(it.k)}" data-act="${act}"><span class="t">${_cuE(it.t)}</span><span class="v">${fmt(it)}</span><span class="tr"><i style="width:${it.v / mx * 100}%"></i></span></div>`).join('')}</div>`; }
function _cuMesesSerie() { const out = []; let y = Math.floor(CU.mes / 100), m = CU.mes % 100; for (let i = 0; i < 6; i++) { out.unshift(y * 100 + m); if (--m === 0) { m = 12; y--; } } return out; }
function _cuSerie(filtro, base = false) {
  // Últimos 6 meses até o mês escolhido, no mesmo recorte de fornecedor/material/central.
  // Na UN da NF; base = true (fornecedores em UNs diferentes no mesmo gráfico) usa a unidade de comparação.
  return _cuMesesSerie().map((ym, i) => { const a = _cuMes(ym).filter(filtro); const g = _cuAgg(a); return { x: i, ym, y: g.q ? (base ? g.pm : _cuVa(g, 'pm')) : null }; });
}
function _cuGrafico(series, mat, h = 150) {
  const w = 380, m = { l: 52, r: 8, t: 8, b: 20 }, all = series.flatMap(s => s.pts.filter(p => p.y != null).map(p => p.y));
  if (!all.length) return '<div class="cu-note">Sem NFs nos últimos 6 meses.</div>';
  let lo = d3.min(all), hi = d3.max(all); const pad = (hi - lo) * .15 || hi * .03; lo -= pad; hi += pad;
  const meses = _cuMesesSerie(), x = d3.scalePoint().domain(meses.map((_, i) => i)).range([m.l, w - m.r]), y = d3.scaleLinear().domain([lo, hi]).range([h - m.b, m.t]).nice(4);
  const fmt = _cuU(mat) === 'kg' ? _cuNf2 : _cuNf0;
  let s = `<svg class="cu-chart" viewBox="0 0 ${w} ${h}" width="100%">`;
  y.ticks(4).forEach(t => s += `<line class="gl" x1="${m.l}" x2="${w - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 6}" y="${y(t) + 3}" text-anchor="end">${fmt.format(t)}</text>`);
  meses.forEach((ym, i) => s += `<text x="${x(i)}" y="${h - 5}" text-anchor="middle">${CU_MESES[(ym % 100) - 1]}</text>`);
  series.forEach((se, i) => {
    const pts = se.pts.filter(p => p.y != null), col = `var(${CU_SER[i % CU_SER.length]})`;
    s += `<path d="${d3.line().x(p => x(p.x)).y(p => y(p.y))(pts)}" style="fill:none;stroke:${col};stroke-width:2"/>`;
    pts.forEach((p, j) => s += `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="${j === pts.length - 1 ? 3.5 : 2.2}" style="fill:${col}"/>`);
  });
  return s + `</svg><div class="cu-lgd">${series.map((se, i) => `<span><i style="background:var(${CU_SER[i % CU_SER.length]})"></i>${_cuE(se.n)}</span>`).join('')}</div>`;
}
function _cuTabelaForn(arr, mats) {
  const esc = _cuEscopo();
  return mats.map(m => {
    const am = arr.filter(n => n.mat === m), tq = _cuAgg(am).q;
    // Ordena e compara pelo custo ENTREGUE (NF + frete).
    // km: até a central escolhida; sem central, média das rotas ponderada pelo volume.
    const kmDe = (f, a) => { if (CU.F.cen) return _cuKmPar(CU.F.cen, f); let s = 0, w = 0; a.forEach(n => { const k = _cuKmPar(n.cen, f); if (k) { s += k * n.qtd; w += n.qtd; } }); return w ? s / w : null; };
    const rows = Object.entries(_cuGroup(am, 'forn')).map(([f, a]) => ({ f, a, s: _cuAgg(a), km: kmDe(f, a) })).sort((a, b) => a.s.pe - b.s.pe);
    const best = rows[0]?.s.pe;
    // NF + frete e alertas numa 2ª linha sob o nome: a gaveta tem 420 px.
    const det = r => [`NF ${_cuPna(m, r.s, 'pm')} + frete ${_cuPna(m, r.s, 'fu')}/${_cuUa(m, r.s)} (${_cuFonteFrete(r.a)})`, r.s.d ? `<span class="cu-worse">${r.s.d} alerta${r.s.d > 1 ? 's' : ''} NF</span>` : '', r.s.dc ? `<span class="cu-worse">${r.s.dc} CTe</span>` : ''].filter(Boolean).join(' · ');
    return `<div class="cu-sec"><h3>${_cuE(m)}</h3><div style="overflow-x:auto"><table><thead><tr><th>Fornecedor</th><th class="n" title="Custo entregue = preço da NF + frete">Entregue</th><th class="n" title="Diferença para o melhor custo entregue">Dif.</th><th class="n" title="${CU.F.cen ? 'Distância estimada até a central' : 'Distância média das rotas, ponderada pelo volume'}">km</th><th class="n">Vol.</th><th></th></tr></thead><tbody>${
      rows.map((r, i) => `<tr class="cl" data-forn="${_cuE(r.f)}"><td>${_cuE(_cuNomeF(r.f))}<br><span style="font-size:11px;color:var(--text3)">${det(r)}</span></td><td class="n" title="ranking pelo custo convertido (fator de conversão)">${_cuPna(m, r.s, 'pe')}<span class="cu-semloc">/${_cuUa(m, r.s)}</span></td><td class="n ${i ? 'cu-worse' : 'cu-best'}">${i ? _cuPct(r.s.pe / best - 1) : 'melhor'}</td><td class="n">${r.km ? _cuNf0.format(r.km) : '–'}</td><td class="n">${_cuNf0.format(r.s.q / tq * 100)}%</td><td>${_cuComBtn(r.f, m, esc, '', `${_cuNomeF(r.f)} · ${m} · ${_cuEscopoNome(esc)}`, true)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }).join('');
}
function _cuListaNfs(arr) {
  const d = arr.filter(n => n.isDiv).sort((a, b) => b.d - a.d);
  const tr = arr.filter(n => n.transf).length;
  if (!d.length) return `<div class="cu-note">Nenhuma NF em alerta neste recorte.${tr ? ` ${tr} NF${tr > 1 ? 's' : ''} de transferência.` : ''}</div>`;
  const c = d3.rollup(d, v => v.length, n => n.alerta), tot = d3.sum(d.filter(n => n.dif > 0), n => n.dif);
  const ini = CU.minYm ? `Base começa em ${_cuYmTxt(CU.minYm)}: nesse mês não há "fornecedor novo".` : '';
  return `<div class="cu-note">Alerta quando o preço da NF fica acima ou abaixo de todas as últimas 5 NFs do mesmo fornecedor, material e central, ou quando é a primeira NF do fornecedor naquela central. ${ini}<br><b>${c.get('acima') || 0}</b> acima · <b>${c.get('abaixo') || 0}</b> abaixo · <b>${c.get('novo') || 0}</b> fornecedor novo · pago acima da faixa: <b>${_cuBrl(tot)}</b>${tr ? ` · ${tr} NF${tr > 1 ? 's' : ''} de transferência no recorte` : ''}</div>` +
    d.slice(0, 80).map(n => `<div class="cu-nf ${n.alerta}"><span><b>NF ${_cuE(n.nf)}</b> · ${_cuDataNf(n.d)} <span class="cu-pill ${n.alerta === 'acima' ? 'up' : n.alerta === 'abaixo' ? 'dn' : 'nv'}">${CU_ALERTA[n.alerta]}</span>${n.transf ? ` <span class="cu-pill tr" title="Comprada por ${_cuE(CU.cen.get(n.compra)?.nome || n.compra)}">Transferência</span>` : ''}<br><span class="m">${_cuE(_cuNomeF(n.forn))} → ${_cuE(CU.cen.get(n.cen).nome)}${n.transf ? ` (comprada por ${_cuE(CU.cen.get(n.compra)?.nome || n.compra)})` : ''}<br>${_cuE(n.mat)} · ${_cuNfQ(n)} · NF ${_cuNfP(n, n.pr)}${n.alerta === 'novo' ? ' · primeira NF nesta central' : ` · últimas ${n.base}: ${n.min === n.max ? _cuNfP(n, n.min) : _cuNfPn(n, n.min) + ' a ' + _cuNfP(n, n.max)}`}</span></span><span class="d">${n.alerta !== 'novo' ? `<span class="cu-pill ${n.dif > 0 ? 'up' : 'dn'}">${_cuPct(n.pr / (n.dif > 0 ? n.max : n.min) - 1)}</span><br>${n.dif > 0 ? '+' : ''}${_cuBrl(n.dif)}` : ''}<br>${_cuComBtn(n.forn, n.mat, n.cen, n.nf, `NF ${n.nf} · ${_cuNomeF(n.forn)} → ${CU.cen.get(n.cen).nome}`)}</span></div>`).join('') +
    (d.length > 80 ? `<div class="cu-note">+ ${d.length - 80} NFs — filtre por central ou fornecedor para ver todas.</div>` : '');
}
// Endereço completo + CEP (BrasilAPI, guardado em custos_geo).
function _cuEndereco(cnpj) {
  const g = cnpj && CU.geo.get(cnpj);
  if (!g || (!g.logradouro && !g.municipio)) return '';
  const rua = [g.logradouro, g.numero].filter(Boolean).join(', ') + (g.bairro ? ' – ' + g.bairro : '');
  const cep = g.cep ? 'CEP ' + String(g.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2') : '';
  return [rua, g.municipio && `${g.municipio}/${g.uf}`, cep].filter(Boolean).join(' · ');
}
/* ───────── aba Frete (fornecedor ou rota): cadastro por regional/central ───────── */
function _cuFretePainel(s) {
  const fk = s.t === 'rota' ? s.forn : s.id;
  const pares = (CU.pares || []).filter(p => p.forn === fk);
  const cens = [...new Set(pares.map(p => p.cen))].map(a => CU.cen.get(a)).filter(Boolean);
  const regs = [...new Set(cens.map(c => c.regional))].sort();
  const mats = [...new Set(pares.map(p => p.mat))].sort();
  const regPadrao = s.t === 'rota' ? CU.cen.get(s.cen)?.regional : regs[0];
  const hoje = new Date(), dHoje = hoje.getFullYear() * 10000 + (hoje.getMonth() + 1) * 100 + hoje.getDate();
  // Frete cadastrado por unidade da NF do fornecedor (R$/m³, R$/t, R$/kg…).
  const unid = m => _cuUnForn(fk, m || null) || 'UN da NF';
  // Situação vigente hoje por regional (e por central atendida, quando houver valor próprio).
  const linhas = regs.map(r => {
    const cr = cens.filter(c => c.regional === r);
    const vig = _cuFreteCad(fk, null, cr[0]?.alias, dHoje);
    const porCen = cr.map(c => ({ c, v: _cuFreteCad(fk, null, c.alias, dHoje) })).filter(x => x.v && x.v.central);
    const txt = v => v ? `${CU_MODAL[v.modalidade]}${v.modalidade === 'cif' ? '' : v.valor != null ? ' · R$ ' + _cuNf2.format(v.valor) + '/' + (v.unidade || (v.material ? _cuU(v.material) : 't')) : ' · sem custo'}${v.material ? ' · ' + _cuE(v.material) : ''} <span class="cu-semloc">desde ${v.vigencia.split('-').reverse().join('/')}</span>` : '<span class="cu-worse">sem frete cadastrado</span>';
    return `<tr><td><b>${_cuE(r)}</b>${porCen.map(x => `<br><span class="cu-semloc">↳ ${_cuE(x.c.nome)}</span>`).join('')}</td><td>${vig && !vig.central ? txt(vig) : txt(null)}${porCen.map(x => `<br>${txt(x.v)}`).join('')}</td></tr>`;
  }).join('');
  const hist = (CU.frete || []).filter(r => r.fornecedor === fk).sort((a, b) => a.regional.localeCompare(b.regional) || (a.central || '').localeCompare(b.central || '') || b.vigencia.localeCompare(a.vigencia));
  const opt = (v, t, sel) => `<option value="${_cuE(v)}"${v === sel ? ' selected' : ''}>${_cuE(t)}</option>`;
  const cenOpts = r => cens.filter(c => c.regional === r).map(c => opt(c.alias, c.nome, s.t === 'rota' ? s.cen : '')).join('');
  return `<div class="cu-note">Frete que entra no <b>custo entregue</b> quando a NF não traz o CTe real. CIF soma zero; CTe soma o valor; transporte próprio soma o valor, se houver. Se a NF trouxer o frete real e ele diferir do cadastrado, vira alerta de CTe.</div>
    <div class="cu-sec"><h3>Vigente hoje, por região atendida</h3><div style="overflow-x:auto"><table><thead><tr><th>Regional</th><th>Frete</th></tr></thead><tbody>${linhas || '<tr><td colspan="2">Sem compras na base.</td></tr>'}</tbody></table></div></div>
    <div class="cu-sec"><h3>Cadastrar frete</h3><form class="cu-fr-form" id="cu-fr-form">
      <label>Regional<select class="form-select" id="cu-fr-reg">${regs.map(r => opt(r, r, regPadrao)).join('')}</select></label>
      <label>Central<select class="form-select" id="cu-fr-cen"><option value="">Toda a regional</option>${cenOpts(regPadrao)}</select></label>
      <label>Material<select class="form-select" id="cu-fr-mat"><option value="">Todos</option>${mats.map(m => opt(m, m, '')).join('')}</select></label>
      <label>Modalidade<select class="form-select" id="cu-fr-mod">${Object.entries(CU_MODAL).map(([k, t]) => opt(k, t, 'cte')).join('')}</select></label>
      <label><span>Valor (<span id="cu-fr-un">R$/${unid('')}</span>)</span><input class="form-input" id="cu-fr-val" type="number" min="0" step="0.0001" inputmode="decimal" placeholder="0,00"></label>
      <label>Vale a partir de<input class="form-input" id="cu-fr-vig" type="date" value="${hoje.toISOString().slice(0, 10)}"></label>
      <label class="larga">Observação<input class="form-input" id="cu-fr-obs" placeholder="nº do contrato, tabela, combinado com…"></label>
      <div class="larga cu-mact"><button type="submit" class="cu-btn cu-pri">Salvar frete</button></div>
    </form></div>
    <div class="cu-sec"><h3>Histórico</h3>${hist.length ? `<div style="overflow-x:auto"><table><thead><tr><th>Região</th><th>Frete</th><th>Vigência</th><th></th></tr></thead><tbody>${hist.map(r => `<tr><td>${_cuE(r.regional)}${r.central ? `<br><span class="cu-semloc">${_cuE(CU.cen.get(r.central)?.nome || r.central)}</span>` : ''}${r.material ? `<br><span class="cu-semloc">${_cuE(r.material)}</span>` : ''}</td><td>${CU_MODAL[r.modalidade]}${r.modalidade === 'cif' ? '' : r.valor != null ? '<br>R$ ' + _cuNf2.format(r.valor) + '/' + (r.unidade || (r.material ? _cuU(r.material) : 't')) : '<br>sem custo'}${r.obs ? `<br><span class="cu-semloc">${_cuE(r.obs)}</span>` : ''}</td><td class="n">${r.vigencia.split('-').reverse().join('/')}<br><span class="cu-semloc">${_cuE(r.autor_nome || '')}</span></td><td><button type="button" class="cu-cbtn" data-frdel="${r.id}">Apagar</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="cu-note">Nenhum frete cadastrado para este fornecedor.</div>'}</div>`;
}
function _cuFreteLigar(el, s) {
  const fk = s.t === 'rota' ? s.forn : s.id, $ = id => el.querySelector('#' + id);
  const form = $('cu-fr-form'); if (!form) return;
  const ajusta = () => {
    const mod = $('cu-fr-mod').value, m = $('cu-fr-mat').value;
    $('cu-fr-val').disabled = mod === 'cif'; if (mod === 'cif') $('cu-fr-val').value = '';
    $('cu-fr-un').textContent = 'R$/' + (_cuUnForn(fk, m || null) || 'UN da NF');
  };
  $('cu-fr-reg').onchange = () => {
    const r = $('cu-fr-reg').value, cs = [...new Set((CU.pares || []).filter(p => p.forn === fk).map(p => p.cen))].map(a => CU.cen.get(a)).filter(c => c && c.regional === r);
    $('cu-fr-cen').innerHTML = '<option value="">Toda a regional</option>' + cs.map(c => `<option value="${_cuE(c.alias)}">${_cuE(c.nome)}</option>`).join('');
  };
  $('cu-fr-mod').onchange = ajusta; $('cu-fr-mat').onchange = ajusta; ajusta();
  form.onsubmit = async e => {
    e.preventDefault();
    const mod = $('cu-fr-mod').value, v = $('cu-fr-val').value;
    if (mod === 'cte' && v === '') { toast('Informe o valor do CTe por unidade.', 'error'); $('cu-fr-val').focus(); return; }
    const row = { fornecedor: fk, regional: $('cu-fr-reg').value, central: $('cu-fr-cen').value || null, material: $('cu-fr-mat').value || null, modalidade: mod,
      valor: mod === 'cif' || v === '' ? null : num(v), vigencia: $('cu-fr-vig').value, obs: $('cu-fr-obs').value.trim() || null,
      unidade: _cuUnForn(fk, $('cu-fr-mat').value || null) || null,
      autor_nome: typeof _ocNomeAtor === 'function' ? _ocNomeAtor() : (window.currentUser?.name || null) };
    if (!row.regional || !row.vigencia) { toast('Escolha a regional e a data de vigência.', 'error'); return; }
    const { error } = await window.supabaseClient.from('custos_frete').insert(row);
    if (error) { toast('Não foi possível salvar o frete: ' + error.message, 'error'); return; }
    toast('Frete salvo.'); await _cuRecarregarFrete();
  };
  el.querySelectorAll('[data-frdel]').forEach(b => b.onclick = async () => {
    if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar'; return; }
    const { error } = await window.supabaseClient.from('custos_frete').delete().eq('id', b.dataset.frdel);
    if (error) { toast('Não foi possível apagar: ' + error.message, 'error'); return; }
    await _cuRecarregarFrete();
  });
}
// De onde veio o frete de um grupo de NFs (texto curto).
function _cuFonteFrete(arr) {
  const f = new Set(arr.map(n => n.freteFonte));
  if (f.size > 1) return 'misto';
  const x = [...f][0];
  return x === 'nf' ? 'CTe da NF' : x === 'cif' ? 'CIF' : x === 'cte' ? 'CTe cadastrado' : x === 'proprio' ? 'transp. próprio' : 'frete não cadastrado';
}
const CU_ALERTA_CTE = { acima: 'Acima dos últimos 5 CTe', abaixo: 'Abaixo dos últimos 5 CTe' };
function _cuListaCte(arr) {
  const d = arr.filter(n => n.isCte).sort((a, b) => b.d - a.d);
  const comFrete = arr.filter(n => n.fr > 0).length;
  if (!d.length) return `<div class="cu-note">Nenhum alerta de CTe neste recorte.${comFrete ? '' : ' Nenhuma NF do recorte traz frete nas Entradas (coluna TOTAL FRETE): reimporte as Entradas para ter o CTe real.'}</div>`;
  const ac = d.filter(n => n.alertaCte === 'acima').length, ab = d.filter(n => n.alertaCte === 'abaixo').length, dv = d.filter(n => n.divCte).length, tot = d3.sum(d.filter(n => n.cteDif > 0), n => n.cteDif);
  return `<div class="cu-note">Alerta quando o frete da NF (CTe real, por unidade) fica acima ou abaixo de todos os últimos 5 CTe do mesmo fornecedor, material e central, ou quando difere do frete cadastrado para a região.<br><b>${ac}</b> acima · <b>${ab}</b> abaixo · <b>${dv}</b> divergente do cadastro · pago acima: <b>${_cuBrl(tot)}</b></div>` +
    d.slice(0, 80).map(n => {
      const ref = n.alertaCte ? (n.alertaCte === 'acima' ? n.cMax : n.cMin) : n.cteEsperado;
      const pills = (n.alertaCte ? `<span class="cu-pill ${n.alertaCte === 'acima' ? 'up' : 'dn'}">${CU_ALERTA_CTE[n.alertaCte]}</span> ` : '') + (n.divCte ? `<span class="cu-pill nv">Divergente do cadastro</span>` : '');
      const faixa = n.alertaCte ? ` · últimos ${n.cBase}: ${n.cMin === n.cMax ? _cuNfP(n, n.cMin) : _cuNfPn(n, n.cMin) + ' a ' + _cuNfP(n, n.cMax)}` : '';
      const cad = n.divCte ? ` · cadastro: ${CU_MODAL[n.cad.modalidade]}${n.cad.modalidade === 'cif' ? '' : ' ' + _cuNfP(n, n.cteEsperado)}` : '';
      return `<div class="cu-nf ${n.cteDif > 0 ? 'acima' : 'abaixo'}"><span><b>NF ${_cuE(n.nf)}</b> · ${_cuDataNf(n.d)} ${pills}<br><span class="m">${_cuE(_cuNomeF(n.forn))} → ${_cuE(CU.cen.get(n.cen).nome)}<br>${_cuE(n.mat)} · ${_cuNfQ(n)} · frete ${_cuBrl(n.fr)} = ${_cuNfP(n, n.frUn)}${faixa}${cad}</span></span><span class="d">${ref ? `<span class="cu-pill ${n.cteDif > 0 ? 'up' : 'dn'}">${_cuPct(n.frUn / ref - 1)}</span><br>` : ''}${n.cteDif > 0 ? '+' : ''}${_cuBrl(n.cteDif || 0)}<br>${_cuComBtn(n.forn, n.mat, n.cen, 'cte:' + n.nf, `CTe da NF ${n.nf} · ${_cuNomeF(n.forn)} → ${CU.cen.get(n.cen).nome}`)}</span></div>`;
    }).join('') + (d.length > 80 ? `<div class="cu-note">+ ${d.length - 80} — filtre por central ou fornecedor para ver todas.</div>` : '');
}
function _cuForaDoMapa(arr) {
  return { cens: [...new Set(arr.map(n => n.cen))].map(a => CU.cen.get(a)).filter(c => !_cuLL(c.cnpj)), forns: [...new Set(arr.map(n => n.forn))].filter(fk => !_cuLL(fk)) };
}
function _cuSemLocal(arr) {
  const { cens, forns } = _cuForaDoMapa(arr);
  if (!cens.length && !forns.length) return '';
  const motivo = fk => !/^\d{14}$/.test(fk) ? 'sem CNPJ' : CU.geo.get(fk)?.precisao === 'falhou' ? 'endereço não encontrado' : 'buscando';
  return `<div class="cu-sec"><h3>Fora do mapa (sem localização)</h3><div class="cu-note">${cens.length ? `<b>Centrais:</b> ${cens.map(c => _cuE(c.nome) + (c.cnpj ? '' : ' (sem CNPJ no cadastro)')).join(', ')}<br>` : ''}${forns.length ? `<b>Fornecedores:</b> ${forns.slice(0, 40).map(fk => _cuE(_cuNomeF(fk)) + ` (${motivo(fk)})`).join(', ')}${forns.length > 40 ? ` e mais ${forns.length - 40}` : ''}<br>Sem CNPJ: reimporte as Entradas com a coluna CNPJ FORNECEDOR ou cadastre o fornecedor nas Cobranças.` : ''}</div></div>`;
}
/* ───────── criador de rotas (cenários de trajeto) ─────────
   O analista monta o trajeto de um par fornecedor → central: parte da rota automática (OSRM) e acrescenta
   pontos de passagem no mapa (clique adiciona, arrastar move, duplo clique remove); escolhe as praças que
   o motorista paga e informa caminhão, combustível, outros custos e frete contratado. Vários cenários por
   par (custos_cenarios); o OFICIAL substitui a rota automática no mapa, nos km e nos pedágios.
   Tarifa por eixo fica na praça (custos_pedagio_tarifas) e vale para todos os cenários. */
const CU_CEN_PADRAO = { eixos: 6, carga: 32, consumo: 2.2, diesel: 6.2, volta: false, outros: [], frete: { v: null, tipo: 't' } };
function _cuCenSet(rows) {
  CU.cenarios = rows; CU.cenPar = new Map(); CU.cenOf = new Map();
  rows.slice().sort((a, b) => (b.oficial - a.oficial) || (b.updated_at || '').localeCompare(a.updated_at || '')).forEach(r => {
    const k = _cuRotaK(r.central, r.fornecedor);
    (CU.cenPar.get(k) || CU.cenPar.set(k, []).get(k)).push(r);
    if (r.oficial) { const fora = new Set(r.pedagios_fora || []); CU.cenOf.set(k, { ...r, pedagios: (r.pedagios || []).filter(id => !fora.has(id)), _cenario: true }); }
  });
}
function _cuTarSet(rows) { CU.tarifas = new Map(rows.map(r => [Number(r.praca), r])); }
async function _cuCenRecarregar() {
  try { _cuCenSet(await _cuFetchAll('custos_cenarios', '*', 'created_at')); } catch (e) { console.warn('[Custos] custos_cenarios:', e); return; }
  _cuCenAtualizarTela();
}
async function _cuTarRecarregar() {
  try { _cuTarSet(await _cuFetchAll('custos_pedagio_tarifas', '*', 'praca')); } catch (e) { console.warn('[Custos] custos_pedagio_tarifas:', e); return; }
  if (CU.ed) _cuEdParcial(); else _cuCenAtualizarTela();
}
// Com o editor aberto não refaz o painel (perderia o que está sendo digitado): só o mapa.
function _cuCenAtualizarTela() {
  if (!document.getElementById('page-custos')?.classList.contains('active') || !CU.pares) return;
  if (CU.ed) _cuDesenhar(); else _cuUpdate(false);
}
// Custos de um cenário (por viagem e por unidade do material).
function _cuCenCusto(c, mat) {
  const p = { ...CU_CEN_PADRAO, ...(c.params || {}) }, fora = c.fora || new Set(c.pedagios_fora || []), mult = p.volta ? 2 : 1;
  const pagas = (c.pedagios || []).filter(id => !fora.has(id));
  let ped = 0, semTar = 0;
  pagas.forEach(id => { const t = CU.tarifas?.get(Number(id)); if (t) ped += Number(t.tarifa_eixo) * (p.eixos || 0); else semTar++; });
  ped *= mult;
  const comb = p.consumo > 0 ? c.km * mult / p.consumo * (p.diesel || 0) : 0;
  const outros = (p.outros || []).reduce((s, o) => s + (Number(o.v) || 0) * (o.tipo === 'km' ? c.km * mult : 1), 0);
  const total = ped + comb + outros, unid = p.carga || 0; // carga já na UN da NF
  const fv = p.frete?.v != null && p.frete.v !== '' ? Number(p.frete.v) : null;
  const freteViagem = fv == null ? null : p.frete.tipo === 't' ? fv * (p.carga || 0) : fv;
  return { p, pagas, semTar, ped, comb, outros, total, unid, porU: unid ? total / unid : null, freteViagem, fretePorU: freteViagem != null && unid ? freteViagem / unid : null };
}
// UN da NF que o fornecedor usa para o material (mais frequente na base); '' se não houver.
function _cuUnForn(fk, mat) {
  const c = new Map(); (CU.pares || []).forEach(p => { if (p.forn !== fk || (mat && p.mat !== mat) || !p.UN) return; for (let k = 0; k < p.n; k++) { const u = p.UN[k]; if (u >= 0) c.set(u, (c.get(u) || 0) + 1); } });
  let best = -1, bn = 0; c.forEach((n, u) => { if (n > bn) { bn = n; best = u; } });
  return best >= 0 ? _cuUnLbl(CU.unList[best]) : '';
}
const _cuMatDaRota = arr => { const g = _cuGroup(arr, 'mat'); return Object.keys(g).sort((x, y) => _cuAgg(g[y]).g - _cuAgg(g[x]).g); };

// ── painel: lista de cenários ou editor ──
function _cuTrajetoPainel(s) {
  const k = _cuRotaK(s.cen, s.forn);
  if (CU.ed && CU.ed.k === k) return _cuEdHtml(s);
  const arr = _cuEscopoNfs(), mats = _cuMatDaRota(arr), m = mats.includes(CU.trMat) ? CU.trMat : mats[0];
  const auto = CU.rotas.get(k), cens = CU.cenPar?.get(k) || [];
  const card = r => {
    const c = _cuCenCusto(r, m), u = _cuUnForn(s.forn, m) || 'un';
    return `<div class="cu-cen${r.oficial ? ' of' : ''}"><div class="cu-cen-top"><b>${_cuE(r.nome)}</b>${r.oficial ? '<span class="cu-pill ok">oficial</span>' : ''}</div>
      <div class="cu-cen-num"><span>${_cuNf0.format(r.km)} km</span><span>${c.pagas.length} pedágio${c.pagas.length === 1 ? '' : 's'}</span><span>${_cuBrl(c.total)}/viagem</span>${c.porU != null ? `<span>R$ ${_cuNf2.format(c.porU)}/${u}</span>` : ''}</div>
      <div class="cu-semloc">${_cuE(r.autor_nome || '')} · ${(r.updated_at || r.created_at || '').slice(0, 10).split('-').reverse().join('/')}${c.semTar ? ` · <span style="color:var(--mp-medio)">${c.semTar} praça${c.semTar > 1 ? 's' : ''} sem tarifa</span>` : ''}</div>
      <div class="cu-cen-act"><button type="button" class="cu-btn" data-cen-ed="${r.id}">Editar</button><button type="button" class="cu-btn" data-cen-of="${r.id}">${r.oficial ? 'Deixar de ser oficial' : 'Tornar oficial'}</button><button type="button" class="cu-btn" data-cen-del="${r.id}" title="Excluir cenário">Excluir</button></div></div>`;
  };
  return `<div class="cu-note">Monte o trajeto que o motorista faz: pontos de passagem, praças pagas e custos da viagem. O cenário <b>oficial</b> passa a valer no mapa (km e pedágios) no lugar da rota automática.</div>
    ${mats.length > 1 ? `<div class="cu-sec"><h3>Material da carga</h3><select class="form-select" id="cu-tr-mat">${mats.map(x => `<option value="${_cuE(x)}"${x === m ? ' selected' : ''}>${_cuE(x)}</option>`).join('')}</select></div>` : ''}
    <div class="cu-sec"><h3>Rota automática</h3><div class="cu-cen"><div class="cu-cen-num">${auto ? `<span>${_cuNf0.format(auto.km)} km</span><span>${_cuPedTxt(auto)}</span><span>${_cuNf0.format(auto.minutos || 0)} min</span>` : '<span>ainda não calculada</span>'}</div>
      <div class="cu-cen-act"><button type="button" class="cu-btn cu-pri" id="cu-tr-novo">Novo cenário a partir dela</button></div></div></div>
    <div class="cu-sec"><h3>Cenários (${cens.length})</h3>${cens.length ? cens.map(card).join('') : '<div class="cu-note">Nenhum cenário ainda.</div>'}</div>`;
}
function _cuTrajetoLigar(el, s) {
  const $ = id => el.querySelector('#' + id);
  if (CU.ed) return _cuEdLigar(el, s);
  if ($('cu-tr-mat')) $('cu-tr-mat').onchange = e => { CU.trMat = e.target.value; _cuPainel(); };
  if ($('cu-tr-novo')) $('cu-tr-novo').onclick = () => _cuEdAbrir(s, null);
  el.querySelectorAll('[data-cen-ed]').forEach(b => b.onclick = () => _cuEdAbrir(s, CU.cenarios.find(r => r.id === b.dataset.cenEd)));
  el.querySelectorAll('[data-cen-of]').forEach(b => b.onclick = async () => { const r = CU.cenarios.find(x => x.id === b.dataset.cenOf); if (r) await _cuCenOficial(r, !r.oficial); });
  el.querySelectorAll('[data-cen-del]').forEach(b => b.onclick = async () => {
    const r = CU.cenarios.find(x => x.id === b.dataset.cenDel); if (!r || !confirm(`Excluir o cenário "${r.nome}"?`)) return;
    const { error } = await window.supabaseClient.from('custos_cenarios').delete().eq('id', r.id);
    if (error) { toast('Não foi possível excluir: ' + error.message, 'error'); return; }
    toast('Cenário excluído.'); await _cuCenRecarregar();
  });
}
// Oficial: no máximo um por par (índice único no banco): desmarca os outros antes.
async function _cuCenOficial(r, sim) {
  const sb = window.supabaseClient;
  if (sim) for (const o of (CU.cenPar.get(_cuRotaK(r.central, r.fornecedor)) || []).filter(x => x.oficial && x.id !== r.id)) {
    const { error } = await sb.from('custos_cenarios').update({ oficial: false }).eq('id', o.id); if (error) { toast('Não foi possível trocar o oficial: ' + error.message, 'error'); return false; }
  }
  const { error } = await sb.from('custos_cenarios').update({ oficial: sim, updated_at: new Date().toISOString() }).eq('id', r.id);
  if (error) { toast('Não foi possível marcar como oficial: ' + error.message, 'error'); return false; }
  toast(sim ? 'Cenário oficial: o mapa passa a usar este trajeto.' : 'O mapa volta a usar a rota automática.');
  await _cuCenRecarregar(); return true;
}

// ── editor ──
function _cuEdAbrir(s, r) {
  const k = _cuRotaK(s.cen, s.forn), auto = CU.rotas.get(k);
  let pdr = CU_CEN_PADRAO; try { pdr = { ...CU_CEN_PADRAO, ...JSON.parse(localStorage.getItem('custos.cenParams') || '{}') }; } catch (_) { /* sem storage */ }
  const base = r || auto;
  CU.ed = { k, id: r?.id || null, cen: s.cen, forn: s.forn, nome: r?.nome || '', oficial: !!r?.oficial || !(CU.cenPar?.get(k) || []).length,
    pontos: (r?.pontos || []).map(p => p.slice()), geometria: base?.geometria || null, km: base?.km || 0, minutos: base?.minutos || 0,
    pedagios: (base?.pedagios || []).slice(), fora: new Set(r?.pedagios_fora || []), params: JSON.parse(JSON.stringify(r?.params ? { ...CU_CEN_PADRAO, ...r.params } : { ...pdr, outros: [], frete: { v: null, tipo: 't' } })) };
  // Carga na UN da NF do fornecedor: padrão e última usada por UN (32 t, 32.000 kg, 23 m³…).
  if (!r) { const un = _cuUnForn(s.forn, null) || 't'; CU.ed.params.carga = pdr.cargas?.[un] ?? ({ kg: 32000, 'm³': 23, L: 30000 })[un] ?? 32; }
  CU.tab = 'trajeto'; _cuSvg.classed('editando', true);
  if (!CU.ed.geometria) _cuEdRota(); else { _cuPainel(); _cuDesenhar(); }
}
function _cuEdFechar() { CU.ed = null; if (_cuSvg) _cuSvg.classed('editando', false); _cuPainel(); _cuDesenhar(); }
function _cuEdHtml(s) {
  const e = CU.ed, arr = _cuEscopoNfs(), mats = _cuMatDaRota(arr), m = mats.includes(CU.trMat) ? CU.trMat : mats[0], p = e.params;
  const num = (id, v, step, rot, un) => `<label>${rot}<span class="cu-tr-in"><input class="form-input" id="${id}" type="number" min="0" step="${step}" value="${v ?? ''}" inputmode="decimal">${un ? `<em>${un}</em>` : ''}</span></label>`;
  return `<div class="cu-note"><b>Editando trajeto.</b> Clique no mapa para incluir um ponto de passagem · arraste para mover · duplo clique remove. Clique numa praça no mapa para marcar se o motorista paga.</div>
    <div class="cu-sec"><label class="cu-tr-nome">Nome do cenário<input class="form-input" id="cu-ed-nome" value="${_cuE(e.nome)}" placeholder="ex.: via Dutra, carreta 6 eixos"></label>
      <div class="cu-tr-status" id="cu-ed-status"></div></div>
    <div class="cu-sec"><h3>Praças no trajeto</h3><div id="cu-ed-pracas"></div></div>
    <div class="cu-sec"><h3>Caminhão e combustível</h3><div class="cu-fr-form">
      ${num('cu-ed-eixos', p.eixos, 1, 'Eixos', '')}${num('cu-ed-carga', p.carga, 0.1, 'Carga por viagem', _cuUnForn(e.forn, m) || 'UN da NF')}
      ${num('cu-ed-consumo', p.consumo, 0.1, 'Consumo', 'km/l')}${num('cu-ed-diesel', p.diesel, 0.01, 'Diesel', 'R$/l')}
      <label class="larga cu-tog"><input type="checkbox" id="cu-ed-volta"${p.volta ? ' checked' : ''}> Contar a volta (dobra combustível, pedágios e custos por km)</label></div></div>
    <div class="cu-sec"><h3>Outros custos da viagem</h3><div id="cu-ed-outros"></div><button type="button" class="cu-btn" id="cu-ed-outro-add">+ Adicionar custo</button></div>
    <div class="cu-sec"><h3>Frete contratado</h3><div class="cu-fr-form">${num('cu-ed-frete', p.frete?.v, 0.01, 'Valor', 'R$')}
      <label>Cobrado por<select class="form-select" id="cu-ed-frete-tipo"><option value="t"${p.frete?.tipo !== 'viagem' ? ' selected' : ''}>${_cuE(_cuUnForn(e.forn, m) || 'UN da NF')}</option><option value="viagem"${p.frete?.tipo === 'viagem' ? ' selected' : ''}>viagem</option></select></label></div></div>
    ${mats.length > 1 ? `<div class="cu-sec"><h3>Material da carga</h3><select class="form-select" id="cu-tr-mat">${mats.map(x => `<option value="${_cuE(x)}"${x === m ? ' selected' : ''}>${_cuE(x)}</option>`).join('')}</select></div>` : ''}
    <div class="cu-sec"><h3>Custo até o destino</h3><div id="cu-ed-res"></div></div>
    <div class="cu-sec cu-tr-salvar"><label class="cu-tog"><input type="checkbox" id="cu-ed-oficial"${e.oficial ? ' checked' : ''}> Oficial (vale no mapa)</label>
      <div class="cu-mact"><button type="button" class="cu-btn" id="cu-ed-cancel">Cancelar</button><button type="button" class="cu-btn cu-pri" id="cu-ed-salvar">Salvar cenário</button></div></div>`;
}
function _cuEdLigar(el, s) {
  const e = CU.ed, $ = id => el.querySelector('#' + id), p = e.params;
  const lerNum = id => { const v = $(id).value; return v === '' ? null : Number(v); };
  const muda = () => {
    p.eixos = lerNum('cu-ed-eixos') || 0; p.carga = lerNum('cu-ed-carga') || 0; p.consumo = lerNum('cu-ed-consumo') || 0; p.diesel = lerNum('cu-ed-diesel') || 0;
    p.volta = $('cu-ed-volta').checked; p.frete = { v: lerNum('cu-ed-frete'), tipo: $('cu-ed-frete-tipo').value };
    _cuEdParcial();
  };
  ['cu-ed-eixos', 'cu-ed-carga', 'cu-ed-consumo', 'cu-ed-diesel', 'cu-ed-frete'].forEach(id => $(id).oninput = muda);
  $('cu-ed-volta').onchange = muda; $('cu-ed-frete-tipo').onchange = muda;
  $('cu-ed-nome').oninput = ev => { e.nome = ev.target.value; };
  $('cu-ed-oficial').onchange = ev => { e.oficial = ev.target.checked; };
  if ($('cu-tr-mat')) $('cu-tr-mat').onchange = ev => { CU.trMat = ev.target.value; _cuEdParcial(); };
  $('cu-ed-outro-add').onclick = () => { p.outros.push({ d: '', v: null, tipo: 'viagem' }); _cuEdOutros(); };
  $('cu-ed-cancel').onclick = _cuEdFechar;
  $('cu-ed-salvar').onclick = _cuEdSalvar;
  _cuEdOutros(); _cuEdParcial();
}
// Linhas livres de custo: descrição, valor, por viagem ou por km.
function _cuEdOutros() {
  const box = document.getElementById('cu-ed-outros'); if (!box) return;
  const p = CU.ed.params;
  box.innerHTML = p.outros.map((o, i) => `<div class="cu-tr-outro" data-i="${i}"><input class="form-input" data-f="d" value="${_cuE(o.d || '')}" placeholder="motorista, balsa, manutenção…"><input class="form-input" data-f="v" type="number" min="0" step="0.01" value="${o.v ?? ''}" placeholder="R$"><select class="form-select" data-f="tipo"><option value="viagem"${o.tipo !== 'km' ? ' selected' : ''}>por viagem</option><option value="km"${o.tipo === 'km' ? ' selected' : ''}>por km</option></select><button type="button" class="cu-x" data-f="rm" title="Remover">×</button></div>`).join('');
  box.querySelectorAll('.cu-tr-outro').forEach(row => {
    const o = p.outros[+row.dataset.i];
    row.querySelector('[data-f="d"]').oninput = ev => { o.d = ev.target.value; };
    row.querySelector('[data-f="v"]').oninput = ev => { o.v = ev.target.value === '' ? null : Number(ev.target.value); _cuEdParcial(); };
    row.querySelector('[data-f="tipo"]').onchange = ev => { o.tipo = ev.target.value; _cuEdParcial(); };
    row.querySelector('[data-f="rm"]').onclick = () => { p.outros.splice(+row.dataset.i, 1); _cuEdOutros(); _cuEdParcial(); };
  });
}
// Atualiza só status, praças e resultado (os campos digitados ficam como estão).
function _cuEdParcial() {
  const e = CU.ed; if (!e) return;
  const st = document.getElementById('cu-ed-status'), pr = document.getElementById('cu-ed-pracas'), rs = document.getElementById('cu-ed-res');
  if (!st || !pr || !rs) return;
  const arr = _cuEscopoNfs(), mats = _cuMatDaRota(arr), m = mats.includes(CU.trMat) ? CU.trMat : mats[0], u = _cuUnForn(e.forn, m) || 'un';
  st.innerHTML = e.calc ? '<span class="cu-semloc">Calculando o trajeto…</span>' : e.erro ? `<span style="color:var(--mp-ruim)">${_cuE(e.erro)}</span>`
    : `<b>${_cuNf1.format(e.km)} km</b> · ${_cuNf0.format(e.minutos)} min · ${e.pontos.length} ponto${e.pontos.length === 1 ? '' : 's'} de passagem${e.pontos.length ? ' · <button type="button" class="cu-lnk" id="cu-ed-limpa">limpar pontos</button>' : ''}`;
  const lp = document.getElementById('cu-ed-limpa'); if (lp) lp.onclick = () => { e.pontos = []; _cuEdRota(); };
  const eixos = e.params.eixos || 0;
  pr.innerHTML = e.pedagios.length ? `<div style="overflow-x:auto"><table><thead><tr><th>Paga</th><th>Praça</th><th class="n">R$/eixo</th><th class="n">× ${eixos} eixos</th></tr></thead><tbody>${e.pedagios.map(id => {
    const pc = CU.ped?.get(id), t = CU.tarifas?.get(Number(id)), paga = !e.fora.has(id);
    return `<tr class="${paga ? '' : 'cu-tr-off'}"><td><input type="checkbox" data-pg="${id}"${paga ? ' checked' : ''}></td><td>${_cuE(pc ? [pc.op, pc.nome].filter(Boolean).join(' · ') || 'Praça sem nome' : 'Praça ' + id)}</td>
      <td class="n"><input class="form-input cu-tr-tar" data-tar="${id}" type="number" min="0" step="0.01" value="${t ? t.tarifa_eixo : ''}" placeholder="—"></td><td class="n">${t && paga ? _cuBrl(t.tarifa_eixo * eixos) : '–'}</td></tr>`;
  }).join('')}</tbody></table></div><div class="cu-tr-dica">A tarifa por eixo fica salva na praça e vale para todos os cenários.</div>` : '<div class="cu-note">Nenhuma praça de pedágio neste trajeto.</div>';
  pr.querySelectorAll('[data-pg]').forEach(c => c.onchange = () => { const id = Number(c.dataset.pg); c.checked ? e.fora.delete(id) : e.fora.add(id); _cuEdParcial(); _cuEdDesenhar(); });
  pr.querySelectorAll('[data-tar]').forEach(i => i.onchange = () => _cuTarSalvar(Number(i.dataset.tar), i.value));
  const c = _cuCenCusto({ km: e.km, pedagios: e.pedagios, fora: e.fora, params: e.params }, m);
  // Preço e frete das NFs na UN da nota (mesma UN da carga do caminhão).
  const am = arr.filter(n => n.mat === m), ag = _cuAgg(am), preco = ag.q ? _cuVa(ag, 'pm') : null, freteNf = ag.q && ag.ge > ag.g ? _cuVa(ag, 'fu') : null;
  const lin = (r, v, x = '') => `<tr${x ? ` class="${x}"` : ''}><td>${r}</td><td class="n">${v}</td></tr>`;
  const pu = v => v == null ? '–' : 'R$ ' + _cuNfA(ag).format(v) + '/' + u;
  rs.innerHTML = `<table><tbody>
    ${lin(`Pedágios (${c.pagas.length} praça${c.pagas.length === 1 ? '' : 's'}${c.p.volta ? ', ida e volta' : ''})${c.semTar ? ` <span style="color:var(--mp-medio)">· ${c.semTar} sem tarifa</span>` : ''}`, _cuBrl(c.ped))}
    ${lin(`Combustível (${_cuNf0.format(e.km * (c.p.volta ? 2 : 1))} km ÷ ${_cuNf1.format(c.p.consumo || 0)} km/l × ${_cuBrl(c.p.diesel || 0)})`, _cuBrl(c.comb))}
    ${c.p.outros.length ? lin('Outros custos', _cuBrl(c.outros)) : ''}
    ${lin('<b>Total por viagem</b>', `<b>${_cuBrl(c.total)}</b>`, 'cu-tr-tot')}
    ${lin(`Transporte por ${u} (carga de ${_cuNf1.format(c.p.carga || 0)} ${u})`, pu(c.porU))}
    ${lin('Preço do material na NF (média da rota)', pu(preco))}
    ${lin('<b>Custo final entregue</b>', `<b>${preco != null && c.porU != null ? pu(preco + c.porU) : '–'}</b>`, 'cu-tr-tot')}
    ${c.fretePorU != null ? lin(`Frete contratado (${_cuBrl(c.freteViagem)}/viagem)`, `${pu(c.fretePorU)} <span class="${c.porU != null && c.fretePorU > c.porU ? 'cu-worse' : 'cu-best'}">${c.porU ? _cuPct(c.fretePorU / c.porU - 1) + ' vs calculado' : ''}</span>`) : ''}
    ${freteNf != null ? lin('Frete real das NFs/CTe (média)', `${pu(freteNf)} <span class="${c.porU != null && freteNf > c.porU ? 'cu-worse' : 'cu-best'}">${c.porU ? _cuPct(freteNf / c.porU - 1) + ' vs calculado' : ''}</span>`) : ''}
  </tbody></table>`;
}
async function _cuTarSalvar(id, v) {
  if (v === '' || !(Number(v) >= 0)) return;
  const row = { praca: id, tarifa_eixo: Math.round(Number(v) * 100) / 100, autor_nome: typeof _ocNomeAtor === 'function' ? _ocNomeAtor() : (window.currentUser?.name || null), atualizado_em: new Date().toISOString() };
  CU.tarifas.set(id, row); _cuEdParcial();
  const { error } = await window.supabaseClient.from('custos_pedagio_tarifas').upsert(row, { onConflict: 'praca' });
  if (error) toast('Não foi possível salvar a tarifa: ' + error.message, 'error');
}
// Recalcula o trajeto no OSRM passando pelos pontos (aguarda 350 ms sem mudanças; só a última resposta vale).
function _cuEdRota() {
  const e = CU.ed; if (!e) return;
  e.calc = true; e.erro = ''; _cuEdParcial();
  clearTimeout(CU._edT);
  CU._edT = setTimeout(async () => {
    const o = _cuLL(e.forn), d = _cuLL(CU.cen.get(e.cen)?.cnpj), req = (CU._edReq || 0) + 1; CU._edReq = req;
    if (!o || !d) { e.calc = false; e.erro = 'Fornecedor ou central sem localização.'; _cuEdParcial(); return; }
    await _cuPedagios();
    const pts = [o, ...e.pontos, d].map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(';');
    const j = await fetch(`${CU_OSRM}${pts}?overview=simplified&geometries=polyline&annotations=nodes`).then(r => r.ok ? r.json() : null).catch(() => null);
    if (CU.ed !== e || CU._edReq !== req) return;
    e.calc = false;
    const rt = j?.code === 'Ok' && j.routes?.[0];
    if (!rt) { e.erro = j ? 'Sem caminho por estrada passando por esses pontos.' : 'Serviço de rotas fora do ar. Tente de novo em instantes.'; _cuEdParcial(); return; }
    const ped = new Set(); rt.legs.forEach(lg => (lg.annotation?.nodes || []).forEach(id => { if (CU.ped?.has(id)) ped.add(id); }));
    Object.assign(e, { geometria: rt.geometry, km: Math.round(rt.distance / 100) / 10, minutos: Math.round(rt.duration / 60), pedagios: [...ped] });
    e._geo = null; _cuEdParcial(); _cuEdDesenhar();
  }, 350);
}
async function _cuEdSalvar() {
  const e = CU.ed; if (!e || e.calc) return;
  if (!e.nome.trim()) { toast('Dê um nome ao cenário.', 'error'); document.getElementById('cu-ed-nome')?.focus(); return; }
  if (!e.geometria) { toast('O trajeto ainda não foi calculado.', 'error'); return; }
  const sb = window.supabaseClient, agora = new Date().toISOString();
  const row = { fornecedor: e.forn, central: e.cen, nome: e.nome.trim(), oficial: false, pontos: e.pontos, geometria: e.geometria, km: e.km, minutos: e.minutos,
    pedagios: e.pedagios, pedagios_fora: [...e.fora].filter(id => e.pedagios.includes(id)), params: e.params,
    autor_nome: typeof _ocNomeAtor === 'function' ? _ocNomeAtor() : (window.currentUser?.name || null), updated_at: agora };
  let id = e.id, error;
  if (id) ({ error } = await sb.from('custos_cenarios').update(row).eq('id', id));
  else { id = crypto.randomUUID(); ({ error } = await sb.from('custos_cenarios').insert({ ...row, id })); }
  if (error) { toast('Não foi possível salvar o cenário: ' + error.message, 'error'); return; }
  try { const { outros, frete, ...pp } = e.params, un = _cuUnForn(e.forn, null) || 't', ant = JSON.parse(localStorage.getItem('custos.cenParams') || '{}'); pp.cargas = { ...(ant.cargas || {}), [un]: pp.carga }; localStorage.setItem('custos.cenParams', JSON.stringify(pp)); } catch (_) { /* sem storage */ }
  const salvo = { ...row, id };
  if (e.oficial) await _cuCenOficial(salvo, true); else { toast('Cenário salvo.'); await _cuCenRecarregar(); }
  CU.ed = null; if (_cuSvg) _cuSvg.classed('editando', false); _cuUpdate(false);
}
// Inclui o ponto no trecho em que ele menos desvia (origem → pontos → destino).
function _cuEdInserir(ll) {
  const e = CU.ed, P = [_cuLL(e.forn), ...e.pontos, _cuLL(CU.cen.get(e.cen)?.cnpj)].map(p => CU.proj(p)), q = CU.proj(ll), dd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let best = 0, bv = Infinity;
  for (let i = 0; i < P.length - 1; i++) { const v = dd(P[i], q) + dd(q, P[i + 1]) - dd(P[i], P[i + 1]); if (v < bv) { bv = v; best = i; } }
  e.pontos.splice(best, 0, [+ll[0].toFixed(5), +ll[1].toFixed(5)]);
  _cuEdDesenhar(); _cuEdRota();
}
// Desenho do editor: trajeto em edição, pontos de passagem (arrastáveis) e praças (clique alterna "paga").
function _cuEdDesenhar() {
  if (!_cuGr.ed) return;
  const e = CU.ed;
  _cuGr.pd.style('display', e ? 'none' : null);
  if (!e) { _cuGr.ed.selectAll('*').remove(); return; }
  if (e.geometria && !e._geo) e._geo = _cuRotaGeo({ geometria: e.geometria });
  const a = _cuXY(e.forn), b = _cuXY(CU.cen.get(e.cen)?.cnpj);
  _cuGr.ed.selectAll('path.ed-rt').data(e._geo && a && b ? [e._geo] : []).join('path').attr('class', 'ed-rt').attr('d', g => `M${a}L${g._d}L${b}`);
  _cuPontos(_cuGr.ed.selectAll('circle.pt-ped').data(e.pedagios.map(id => CU.ped?.get(id)).filter(Boolean), p => p.id), 'ped')
    .attr('class', p => 'pt pt-ped' + (e.fora.has(p.id) ? ' fora' : ''))
    .each(function (p) { this._xy = CU.proj(p.ll); this._r = 4.5; })
    .on('click', (ev, p) => { ev.stopPropagation(); e.fora.has(p.id) ? e.fora.delete(p.id) : e.fora.add(p.id); _cuEdParcial(); _cuEdDesenhar(); })
    .on('mousemove', (ev, p) => { const t = CU.tarifas?.get(Number(p.id)); _cuTip(ev, `<b>${_cuE([p.op, p.nome].filter(Boolean).join(' · ') || 'Praça de pedágio')}</b><br><span class="mono">${t ? _cuBrl(t.tarifa_eixo) + '/eixo' : 'sem tarifa'} · ${e.fora.has(p.id) ? 'não paga' : 'paga'} · clique alterna</span>`); })
    .on('mouseleave', _cuTipOff);
  _cuPontos(_cuGr.ed.selectAll('circle.pt-wp').data(e.pontos), 'wp')
    .each(function (p) { this._xy = CU.proj(p); this._r = 6; })
    .on('dblclick', (ev, p) => { ev.stopPropagation(); ev.preventDefault(); e.pontos.splice(e.pontos.indexOf(p), 1); _cuEdDesenhar(); _cuEdRota(); })
    .on('mousemove', ev => _cuTip(ev, 'Ponto de passagem<br><span class="mono">arraste para mover · duplo clique remove</span>')).on('mouseleave', _cuTipOff)
    .call(d3.drag()
      .subject(function () { return { x: this._xy[0], y: this._xy[1] }; })
      .on('drag', function (ev, p) { const ll = CU.proj.invert([ev.x, ev.y]); p[0] = +ll[0].toFixed(5); p[1] = +ll[1].toFixed(5); this._xy = [ev.x, ev.y]; this.setAttribute('cx', ev.x); this.setAttribute('cy', ev.y); _cuTipOff(); })
      .on('end', () => _cuEdRota()));
  _cuRescale();
}

/* ───────── comparar duas centrais (Ctrl+clique) ───────── */
function _cuComparaAdd(c) {
  _cuTipOff();
  const l = (CU.cmpCen || []).filter(a => a !== c.alias); l.push(c.alias); CU.cmpCen = l.slice(-2);
  if (CU.cmpCen.length < 2) { toast(`${_cuSigla(c)} marcada. Ctrl+clique em outra central para comparar.`); _cuDesenhar(); return; }
  CU.sel = { t: 'cmp', a: CU.cmpCen[0], b: CU.cmpCen[1] }; _cuUpdate(false);
}
// NFs de uma central no período, com os filtros de material/fornecedor/alerta (sem a navegação do mapa).
function _cuNfsDe(alias) { const F = CU.F; return _cuPeriodo().filter(n => n.cen === alias && (!F.mats.size || F.mats.has(n.mat)) && (!F.forns.size || F.forns.has(n.forn)) && (!F.div || n.isDiv)); }
function _cuComparaHtml(s) {
  const A = CU.cen.get(s.a), B = CU.cen.get(s.b), na = _cuNfsDe(s.a), nb = _cuNfsDe(s.b), a = _cuAgg(na), b = _cuAgg(nb);
  const kmMed = (arr, al) => { let x = 0, w = 0; arr.forEach(n => { const k = _cuKmPar(al, n.forn); if (k) { x += k * n.qtd; w += n.qtd; } }); return w ? x / w : null; };
  // Destaca o menor valor da linha (custo menor = melhor) quando os dois existem.
  const lin = (rot, va, vb, fmt, menorMelhor = true) => {
    const m = va != null && vb != null && va !== vb ? ((va < vb) === menorMelhor ? 'a' : 'b') : '';
    return `<tr><td>${rot}</td><td class="n${m === 'a' ? ' cu-best' : ''}">${va == null ? '–' : fmt(va)}</td><td class="n${m === 'b' ? ' cu-best' : ''}">${vb == null ? '–' : fmt(vb)}</td></tr>`;
  };
  const nForn = arr => new Set(arr.map(n => n.forn)).size;
  const mats = [...new Set([...na, ...nb].map(n => n.mat))].sort();
  const melhor = (arr, m) => { const g = _cuGroup(arr.filter(n => n.mat === m), 'forn'); let best = null; Object.entries(g).forEach(([f, v]) => { const s2 = _cuAgg(v); if (!best || s2.pe < best.pe) best = { f, pe: s2.pe }; }); return best; };
  const tabMat = mats.map(m => {
    const sa = _cuAgg(na.filter(n => n.mat === m)), sb = _cuAgg(nb.filter(n => n.mat === m)), ma = melhor(na, m), mb = melhor(nb, m);
    const va = sa.q ? sa.pe : null, vb = sb.q ? sb.pe : null, d = va && vb ? vb / va - 1 : null;
    return `<tr><td><b>${_cuE(m)}</b><br><span class="cu-semloc">${ma ? 'A: ' + _cuE(_cuNomeF(ma.f)) : 'A: –'}<br>${mb ? 'B: ' + _cuE(_cuNomeF(mb.f)) : 'B: –'}</span></td><td class="n${va && vb && va < vb ? ' cu-best' : ''}">${va ? _cuPna(m, sa, 'pe') + '<span class="cu-semloc">/' + _cuUa(m, sa) + '</span>' : '–'}</td><td class="n${va && vb && vb < va ? ' cu-best' : ''}">${vb ? _cuPna(m, sb, 'pe') + '<span class="cu-semloc">/' + _cuUa(m, sb) + '</span>' : '–'}</td><td class="n ${d > 0 ? 'cu-worse' : d < 0 ? 'cu-best' : ''}">${d == null ? '–' : _cuPct(d)}</td></tr>`;
  }).join('');
  return `<div class="cu-ph"><div><div class="ey">Comparação</div><h2>${_cuE(_cuSigla(A))} × ${_cuE(_cuSigla(B))}</h2><p>A: ${_cuE(A.nome)} · ${_cuE(A.regional)}<br>B: ${_cuE(B.nome)} · ${_cuE(B.regional)}</p></div><button type="button" class="cu-x" id="cu-px" title="Fechar a comparação">×</button></div>
    <div class="cu-pb">
      <div class="cu-sec"><h3>${_cuE(_cuPerTxt())}</h3><div style="overflow-x:auto"><table><thead><tr><th></th><th class="n">A · ${_cuE(_cuSigla(A))}</th><th class="n">B · ${_cuE(_cuSigla(B))}</th></tr></thead><tbody>
        ${lin('Gasto NF', a.g, b.g, _cuBrlc, false)}${lin('Frete', a.ge - a.g, b.ge - b.g, _cuBrlc)}${lin('Volume', a.q ? d3.sum(na, n => n.qtd * (_cuU(n.mat) === 'kg' ? 1 : 1000)) : null, b.q ? d3.sum(nb, n => n.qtd * (_cuU(n.mat) === 'kg' ? 1 : 1000)) : null, _cuTon, false)}
        ${lin('Alertas NF', a.d, b.d, x => _cuNf0.format(x))}${lin('Alertas CTe', a.dc, b.dc, x => _cuNf0.format(x))}${lin('Fornecedores', nForn(na), nForn(nb), x => _cuNf0.format(x), false)}${lin('Distância média dos fornecedores', kmMed(na, s.a), kmMed(nb, s.b), x => _cuNf0.format(x) + ' km')}
      </tbody></table></div></div>
      <div class="cu-sec"><h3>Custo entregue por material</h3>${tabMat ? `<div style="overflow-x:auto"><table><thead><tr><th>Material · melhor fornecedor</th><th class="n">A</th><th class="n">B</th><th class="n">B vs A</th></tr></thead><tbody>${tabMat}</tbody></table></div>` : '<div class="cu-note">Sem NFs no período para estas centrais.</div>'}</div>
      <div class="cu-note">Em verde, o menor custo (ou menos alertas). Ctrl+clique em outra central troca a comparação.</div>
    </div>`;
}
function _cuPainel() {
  const el = document.getElementById('cu-panel'), main = document.getElementById('cu-main'), s = CU.sel;
  el.classList.toggle('open', !!s); main.classList.toggle('popen', !!s);
  // Editor de trajeto só vive com a própria rota selecionada.
  if (CU.ed && !(s?.t === 'rota' && _cuRotaK(s.cen, s.forn) === CU.ed.k)) { CU.ed = null; _cuSvg?.classed('editando', false); _cuEdDesenhar(); }
  if (!s) { el.innerHTML = ''; CU.cmpCen = []; return; }
  if (s.t === 'cmp') { el.innerHTML = _cuComparaHtml(s); el.querySelector('#cu-px').onclick = () => { CU.sel = null; CU.cmpCen = []; _cuUpdate(false); }; return; }
  CU.cmpCen = [];
  const arr = _cuEscopoNfs(), a = _cuAgg(arr), ref = _cuRef(_cuNfsF());
  let ey = 'Visão geral', ttl = 'Brasil', sub = _cuPerTxt(), eyc = '', end = '';
  const fmtCnpj = c => /^\d{14}$/.test(c || '') ? 'CNPJ ' + c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : 'sem CNPJ';
  if (s.t === 'uf') { ey = 'Estado'; ttl = s.uf; sub = _cuRegsDaUf(s.uf).length + ' regionais · ' + sub; }
  if (s.t === 'reg') { ey = 'Regional'; ttl = s.reg; }
  if (s.t === 'cen') { const c = CU.cen.get(s.id); ey = 'Central'; ttl = c.nome; sub = `${c.regional} · ${fmtCnpj(c.cnpj)}`; end = _cuEndereco(c.cnpj); }
  if (s.t === 'forn') { ey = 'Fornecedor'; eyc = 'f'; ttl = _cuNomeF(s.id); sub = fmtCnpj(s.id); end = _cuEndereco(s.id); }
  if (s.t === 'rota') { ey = 'Rota'; eyc = 'f'; ttl = `${_cuNomeF(s.forn)} → ${CU.cen.get(s.cen).nome}`; end = [_cuEndereco(s.forn), _cuEndereco(CU.cen.get(s.cen).cnpj)].filter(Boolean).join('  →  '); }
  const umMat = a.mats.size === 1, m1 = [...a.mats][0];
  const gMat = new Map(); arr.forEach(n => gMat.set(n.mat, (gMat.get(n.mat) || 0) + n.tot));
  const mats = [...a.mats].sort((x, y) => gMat.get(y) - gMat.get(x));
  const tabs = [['resumo', 'Resumo'], ['forn', 'Fornecedores'], ['precos', 'Preços'], ['nfs', 'Alertas', a.d + a.dc]];
  if (s.t === 'forn' || s.t === 'rota') tabs.push(['frete', 'Frete']);
  if (s.t === 'rota') tabs.push(['trajeto', 'Trajeto']);
  if (CU.tab === 'trajeto' && s.t !== 'rota') CU.tab = 'resumo';
  if (CU.tab === 'frete' && s.t !== 'forn' && s.t !== 'rota') CU.tab = 'resumo';
  let body = '';
  if (CU.tab === 'frete') body = _cuFretePainel(s);
  else if (CU.tab === 'trajeto') body = _cuTrajetoPainel(s);
  else if (!arr.length) body = s.t === 'forn' ? '<div class="cu-note">Fornecedor sem compra no período e filtros. Fica no mapa em cinza para servir de alternativa na comparação.</div>' : '<div class="cu-note">Nenhuma NF com os filtros atuais.</div>';
  else if (CU.tab === 'resumo') {
    if (s.t === 'br' || s.t === 'uf' || s.t === 'reg') {
      const nivel = s.t === 'br' ? ['regional', n => CU.cen.get(n.cen).regional, 'reg'] : s.t === 'uf' ? ['regional', n => CU.cen.get(n.cen).regional, 'reg'] : ['central', n => n.cen, 'cen'];
      const items = Object.entries(_cuGroup(arr, nivel[1])).map(([k, v]) => ({ k, t: nivel[2] === 'cen' ? CU.cen.get(k).nome : k, v: _cuAgg(v).g, ix: _cuIdx(v, ref) })).sort((x, y) => y.v - x.v);
      body += `<div class="cu-sec"><h3>Gasto por ${nivel[0]}</h3>${_cuBarras(items, i => `${_cuBrlc(i.v)} <span class="cu-pill ${i.ix > .02 ? 'up' : i.ix < -.02 ? 'dn' : 'ok'}">${_cuPct(i.ix)}</span>`, nivel[2])}</div>`;
    }
    if (s.t === 'forn') {
      const rows = Object.entries(_cuGroup(arr, n => n.cen + '\u0001' + n.mat)).map(([k, v]) => { const [c, m] = k.split('\u0001'); return { c, m, s: _cuAgg(v), km: _cuKmPar(c, s.id) }; }).sort((x, y) => x.m.localeCompare(y.m) || x.s.pm - y.s.pm);
      body += `<div class="cu-sec"><h3>Centrais atendidas</h3><div style="overflow-x:auto"><table><thead><tr><th>Central</th><th>Material</th><th class="n">Preço</th><th class="n">km</th></tr></thead><tbody>${rows.map(r => `<tr class="cl" data-rota="${_cuE(r.c)}"><td>${_cuE(CU.cen.get(r.c).nome)}</td><td>${_cuE(r.m)}</td><td class="n">${_cuPa(r.m, r.s, 'pm')}</td><td class="n">${r.km ? _cuNf0.format(r.km) : '–'}</td></tr>`).join('')}</tbody></table></div></div>`;
    }
    if (s.t === 'rota') {
      const m = mats[0], am = arr.filter(n => n.mat === m).sort((x, y) => x.d - y.d), last = am[am.length - 1], km = _cuKmPar(s.cen, s.forn), med = ref[m]?.p, ixr = _cuIdx(arr, ref);
      body += `<div class="cu-facts"><div><span>Distância ${_cuRota(s.cen, s.forn) ? 'pela estrada' : 'estimada'}</span><b>${km ? _cuNf0.format(km) + ' km' : '–'}</b></div>${(() => { const r = _cuRota(s.cen, s.forn); if (!r) return ''; const ps = r.pedagios.map(id => CU.ped?.get(id)).filter(Boolean); return `<div title="${_cuE(ps.map(p => [p.op, p.nome].filter(Boolean).join(' · ') || 'praça sem nome').join(' / '))}"><span>Pedágios no trajeto</span><b>${ps.length || 'nenhum'}</b></div>`; })()}<div><span>Frete por 100 km</span><b>${km && umMat && _cuAgg(am).ge > _cuAgg(am).g ? 'R$ ' + _cuNfA(_cuAgg(am)).format(_cuVa(_cuAgg(am), 'fu') / km * 100) + '/' + _cuUa(m, _cuAgg(am)) : '–'}</b></div><div><span>Última NF</span><b>${_cuNfP(last, last.pr)}</b></div><div><span>Faixa das últimas 5</span><b>${last.min == null ? '–' : last.min === last.max ? _cuNfPn(last, last.min) : _cuNfPn(last, last.min) + ' a ' + _cuNfPn(last, last.max)}</b></div><div><span>Média do material</span><b>${med ? _cuPa(m, _cuAgg(_cuNfsF().filter(n => n.mat === m)), 'pe') : '–'}</b></div><div><span>Rota vs média</span><b class="${ixr > .02 ? 'cu-worse' : ''}">${_cuPct(ixr)}</b></div><div><span>Frete (${_cuFonteFrete(am)})</span><b>${_cuPa(m, _cuAgg(am), 'fu')}</b></div><div><span>Custo entregue</span><b>${_cuPa(m, _cuAgg(am), 'pe')}</b></div></div>
        <div class="cu-sec"><h3>Preço por mês · ${_cuE(m)} (R$/${_cuUa(m, _cuAgg(am))})</h3>${_cuGrafico([{ n: 'Preço médio das NFs', pts: _cuSerie(n => n.mat === m && n.cen === s.cen && n.forn === s.forn) }], m)}</div>`;
    }
    if (s.t !== 'rota') {
      const items = Object.entries(_cuGroup(arr, 'mat')).map(([k, v]) => ({ k, t: k, v: _cuAgg(v).g, s: _cuAgg(v) })).sort((x, y) => y.v - x.v);
      body += `<div class="cu-sec"><h3>Gasto por material</h3>${_cuBarras(items, i => `${_cuBrlc(i.v)} · ${_cuPa(i.k, i.s, 'pm')}`, 'mat')}</div>`;
    }
    if (s.t === 'cen') {
      const tr = arr.filter(n => n.transf);
      if (tr.length) body += `<div class="cu-note"><b>${tr.length}</b> NF${tr.length > 1 ? 's' : ''} de transferência (compradas por outra central): ${[...new Set(tr.map(n => CU.cen.get(n.compra)?.nome || n.compra))].map(_cuE).join(', ')}. Entram no preço desta central.</div>`;
      const ls = Object.entries(_cuGroup(arr, 'forn')).map(([f, v]) => ({ f, k: _cuKmPar(s.id, f), s: _cuAgg(v) })).sort((x, y) => (x.k ?? 1e9) - (y.k ?? 1e9));
      body += `<div class="cu-sec"><h3>Fornecedores desta central</h3><div style="overflow-x:auto"><table><thead><tr><th>Fornecedor</th><th class="n">km</th><th class="n">Gasto</th></tr></thead><tbody>${ls.map(l => { const g = CU.geo.get(l.f); return `<tr class="cl" data-rota2="${_cuE(l.f)}"><td>${_cuE(_cuNomeF(l.f))}${g?.municipio ? `<br><span style="color:var(--text3);font-size:11px">${_cuE(g.municipio)}/${_cuE(g.uf)}</span>` : ''}</td><td class="n">${l.k ? _cuNf0.format(l.k) : '–'}</td><td class="n">${_cuBrlc(l.s.g)}</td></tr>`; }).join('')}</tbody></table></div></div>`;
    }
    if (s.t === 'br' || s.t === 'cen') body += _cuSemLocal(arr);
  } else if (CU.tab === 'forn') {
    if (s.t === 'forn') {
      const cens = new Set(arr.map(n => n.cen)), comp = _cuNfsF().filter(n => cens.has(n.cen) && a.mats.has(n.mat));
      body = '<div class="cu-note">Comparação com quem entrega o mesmo material nas mesmas centrais.</div>' + _cuTabelaForn(comp, mats);
    } else body = _cuTabelaForn(arr, mats);
  } else if (CU.tab === 'precos') {
    if (!CU.pmat || !a.mats.has(CU.pmat)) CU.pmat = CU.F.mat || mats[0];
    const pm = CU.pmat, am = arr.filter(n => n.mat === pm);
    const top = Object.entries(_cuGroup(am, 'forn')).sort((x, y) => _cuAgg(y[1]).q - _cuAgg(x[1]).q).slice(0, 5).map(([f]) => f);
    const noEscopo = n => { const c = CU.cen.get(n.cen); if (s.t === 'cen' && n.cen !== s.id) return false; if (s.t === 'rota' && n.cen !== s.cen) return false; if (s.t === 'reg' && c.regional !== s.reg) return false; if (s.t === 'uf' && _cuUfCen(c) !== s.uf) return false; return true; };
    body = `<div class="cu-chips">${mats.map(m => `<button type="button" class="cu-chip${m === pm ? ' on' : ''}" data-pmat="${_cuE(m)}">${_cuE(m)}</button>`).join('')}</div>
      <div class="cu-sec"><h3>R$/${_cuUa(pm, _cuAgg(am.filter(n => top.includes(n.forn))))} por mês, por fornecedor</h3>${_cuGrafico(top.map(f => ({ n: _cuNomeF(f), pts: _cuSerie(n => n.mat === pm && n.forn === f && noEscopo(n), !_cuAgg(am.filter(n => top.includes(n.forn))).un) })), pm)}</div>`;
    if (s.t !== 'cen' && s.t !== 'rota') {
      const med = _cuAgg(am).pm, bc = Object.entries(_cuGroup(am, 'cen')).map(([k, v]) => ({ k, t: CU.cen.get(k).nome, s: _cuAgg(v), v: _cuAgg(v).pm })).sort((x, y) => y.v - x.v);
      body += `<div class="cu-sec"><h3>Preço pago por central · média ${_cuPa(pm, _cuAgg(am), 'pm')}</h3>${_cuBarras(bc, i => `${_cuPa(pm, i.s, 'pm')} <span class="cu-pill ${i.v / med - 1 > .02 ? 'up' : i.v / med - 1 < -.02 ? 'dn' : 'ok'}">${_cuPct(i.v / med - 1)}</span>`, 'cen')}</div>`;
    }
  } else {
    // Alertas em duas abinhas: NF (preço da nota) e CTe (frete).
    if (CU.alTipo !== 'cte') CU.alTipo = 'nf';
    body = `<div class="cu-chips"><button type="button" class="cu-chip${CU.alTipo === 'nf' ? ' on' : ''}" data-al="nf">Alertas NF (${a.d})</button><button type="button" class="cu-chip${CU.alTipo === 'cte' ? ' on' : ''}" data-al="cte">Alertas CTe (${a.dc})</button></div>` + (CU.alTipo === 'cte' ? _cuListaCte(arr) : _cuListaNfs(arr));
  }
  el.innerHTML = `<div class="cu-ph"><div><div class="ey ${eyc}">${ey}</div><h2>${_cuE(ttl)}</h2><p>${_cuE(sub)}</p>${end ? `<p class="end"><i class="ti ti-map-pin"></i> ${_cuE(end)}</p>` : (s.t === 'cen' || s.t === 'forn') ? '<p class="end">Endereço ainda não localizado (veja o Diagnóstico)</p>' : ''}</div><button type="button" class="cu-x" id="cu-px" title="Fechar">×</button></div>
    <div class="cu-pk">
      <div><span>Gasto NF</span><b>${_cuBrlc(a.g)}</b><em>${umMat ? (a.un && a.nq ? _cuNf0.format(a.nq) + ' ' + _cuUnLbl(a.un) : _cuQ(m1, a.q)) : _cuTon(d3.sum(arr, n => n.qtd * (_cuU(n.mat) === 'kg' ? 1 : 1000)))}</em></div>
      <div><span>Frete</span><b>${a.ge > a.g ? _cuBrlc(a.ge - a.g) : '—'}</b><em>${a.ge > a.g && a.g ? _cuNf1.format((a.ge - a.g) / a.g * 100) + '% do gasto' : 'sem frete no recorte'}</em></div>
      <div><span>${umMat ? 'Custo entregue' : 'Custo vs média'}</span><b>${umMat ? _cuPa(m1, a, 'pe') : _cuPct(_cuIdx(arr, ref))}</b><em>${umMat ? 'NF ' + _cuPna(m1, a, 'pm') + ' + frete ' + _cuPna(m1, a, 'fu') : 'índice do custo entregue'}</em></div>
      <div><span>Alertas</span><b class="${a.d + a.dc ? 'red' : ''}">${a.d + a.dc}</b><em>NF ${a.d} · CTe ${a.dc}${a.dr + a.dcr ? ' · +' + _cuBrlc(a.dr + a.dcr) : ''}</em></div>
    </div>
    <div class="cu-tabs" role="tablist">${tabs.map(([k, t, n]) => `<button type="button" role="tab" class="${k === CU.tab ? 'on' : ''}" data-tab="${k}">${t}${n != null ? `<span class="n ${n ? 'red' : ''}">${n}</span>` : ''}</button>`).join('')}</div>
    <div class="cu-pb">${body}</div>`;
  el.querySelector('#cu-px').onclick = () => { CU.sel = null; _cuUpdate(false); _cuFit(_cuBounds()); };
  el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { CU.tab = b.dataset.tab; _cuPainel(); });
  el.querySelectorAll('[data-pmat]').forEach(b => b.onclick = () => { CU.pmat = b.dataset.pmat; _cuPainel(); });
  el.querySelectorAll('[data-al]').forEach(b => b.onclick = () => { CU.alTipo = b.dataset.al; _cuPainel(); });
  if (CU.tab === 'frete') _cuFreteLigar(el, s);
  if (CU.tab === 'trajeto') _cuTrajetoLigar(el, s);
  el.querySelectorAll('.cu-bar').forEach(b => b.onclick = () => {
    const k = b.dataset.k, act = b.dataset.act;
    if (act === 'reg') { const c = [...CU.cen.values()].find(x => x.regional === k); Object.assign(CU.F, { reg: k, cen: '', uf: c ? _cuUfCen(c) : '' }); CU.sel = { t: 'reg', reg: k }; _cuUpdate(true); }
    else if (act === 'cen') { const c = CU.cen.get(k); Object.assign(CU.F, { uf: _cuUfCen(c), reg: c.regional, cen: k }); CU.sel = { t: 'cen', id: k }; _cuUpdate(true); }
    else if (act === 'mat') { CU.F.mats = new Set([k]); _cuUpdate(false); }
  });
  el.querySelectorAll('[data-forn]').forEach(r => r.onclick = () => { CU.sel = { t: 'forn', id: r.dataset.forn }; _cuUpdate(false); });
  el.querySelectorAll('[data-rota]').forEach(r => r.onclick = () => { CU.sel = { t: 'rota', cen: r.dataset.rota, forn: s.id }; _cuUpdate(false); });
  el.querySelectorAll('[data-rota2]').forEach(r => r.onclick = () => { CU.sel = { t: 'rota', cen: s.id, forn: r.dataset.rota2 }; _cuUpdate(false); });
}

/* ───────── comparador ───────── */
// Opções do seletor de material do comparador: agrupadas por categoria, com nº de fornecedores no recorte.
function _cuOpcoesMat(mats, atual, arr, pares = []) {
  const nf = new Map(); arr.forEach(n => { let s = nf.get(n.mat); if (!s) nf.set(n.mat, s = new Set()); s.add(n.forn); });
  // Fornecedores do escopo sem NF no período (entram no comparador com o preço antigo).
  const nv = new Map(); pares.forEach(p => { if (nf.get(p.mat)?.has(p.forn)) return; let s = nv.get(p.mat); if (!s) nv.set(p.mat, s = new Set()); s.add(p.forn); });
  const grupos = _cuGroup(mats, m => CU.catMat?.get(m) || 'Outros');
  return Object.keys(grupos).sort().map(g => `<optgroup label="${_cuE(g)}">${grupos[g].map(m => `<option value="${_cuE(m)}"${m === atual ? ' selected' : ''}>${_cuE(m)} (${nf.get(m)?.size || 0} forn.${nv.get(m)?.size ? ` + ${nv.get(m).size} sem entrega` : ''})</option>`).join('')}</optgroup>`).join('');
}
function _cuStrip() {
  const el = document.getElementById('cu-strip');
  // Recolhido por padrão (a faixa ocupava um terço da tela); a escolha fica guardada no navegador.
  if (CU.cmpAberto === undefined) { try { CU.cmpAberto = localStorage.getItem('custos.comparador') === '1'; } catch (_) { CU.cmpAberto = false; } }
  const alterna = () => { CU.cmpAberto = !CU.cmpAberto; try { localStorage.setItem('custos.comparador', CU.cmpAberto ? '1' : '0'); } catch (_) { /* sem storage */ } _cuStrip(); requestAnimationFrame(() => { _cuMedir(); _cuFit(_cuBounds(), 0); }); };
  el.classList.toggle('fechado', !CU.cmpAberto);
  if (!CU.cmpAberto) { el.innerHTML = `<button type="button" class="cu-cmp-tg"><i class="ti ti-chevron-up"></i> Comparador de fornecedores · ${_cuE(_cuEscopoNome(_cuEscopo()))}</button>`; el.querySelector('.cu-cmp-tg').onclick = alterna; return; }
  const arr = _cuNfsF(), F = CU.F;
  // Central/regional escolhida: entram também os pares que já existiram ali, mesmo sem NF no período.
  const noEscopo = p => F.cen ? p.cen === F.cen : F.reg ? CU.cen.get(p.cen)?.regional === F.reg : false;
  const paresEsc = (CU.pares || []).filter(noEscopo);
  const mats = [...new Set([...arr.map(n => n.mat), ...paresEsc.map(p => p.mat)])].sort();
  if (!CU.cmpMat || !mats.includes(CU.cmpMat)) CU.cmpMat = CU.F.mat || mats[0];
  const m = CU.cmpMat, am = arr.filter(n => n.mat === m), esc = _cuEscopo();
  // Série de 6 meses de todos os fornecedores numa passada por mês (não uma por fornecedor).
  const ser = new Map();
  _cuMesesSerie().forEach((ym, i) => { for (const n of _cuMes(ym)) {
    if (n.mat !== m || (CU.F.cen && n.cen !== CU.F.cen) || (CU.F.reg && CU.cen.get(n.cen).regional !== CU.F.reg)) continue;
    let s = ser.get(n.forn); if (!s) ser.set(n.forn, s = Array.from({ length: 6 }, (_, x) => ({ x, g: 0, q: 0 })));
    s[i].g += n.tot; s[i].q += n.qtd;
  } });
  const serie = f => (ser.get(f) || []).map(p => ({ x: p.x, y: p.q ? p.g / p.q : null }));
  const rows = Object.entries(_cuGroup(am, 'forn')).map(([f, v]) => ({ f, s: _cuAgg(v), ser: serie(f) })).sort((x, y) => x.s.pe - y.s.pe); // custo entregue (NF + frete)
  // Sem entrega no período: última NF do fornecedor (até o fim do período) neste escopo, para comparar.
  const fimYm = Math.max(...(CU.mesesSel.length ? CU.mesesSel : [CU.mes])), lim = fimYm * 100 + 99, ativos = new Set(rows.map(r => r.f)), velhos = new Map();
  paresEsc.forEach(p => {
    if (p.mat !== m || ativos.has(p.forn) || (F.forns.size && !F.forns.has(p.forn))) return;
    let l = 0, h = p.n; while (l < h) { const mid = (l + h) >> 1; if (p.D[mid] <= lim) l = mid + 1; else h = mid; }
    if (!l) return; // só entregou depois do período
    const k = l - 1, d = p.D[k], ym = Math.floor(d / 100), v = velhos.get(p.forn);
    if (!v || d > v.d) velhos.set(p.forn, { d, ym, o: _cuNfObj(p, k, ym) });
  });
  const mesesEntre = (a, b) => (Math.floor(b / 100) - Math.floor(a / 100)) * 12 + (b % 100) - (a % 100);
  const rowsV = [...velhos].map(([f, v]) => ({ f, s: _cuAgg([v.o]), ser: serie(f), velho: true, ym: v.ym, meses: mesesEntre(v.ym, fimYm) })).sort((x, y) => x.s.pe - y.s.pe);
  const best = rows[0]?.s.pe ?? rowsV[0]?.s.pe, tq = _cuAgg(am).q;
  const mesTxt = ym => String(ym % 100).padStart(2, '0') + '/' + Math.floor(ym / 100);
  // Fornecedores em UNs diferentes: cada cartão mostra a UN da própria NF; ranking e % usam o fator de conversão.
  const uns = new Set([...rows, ...rowsV].map(r => r.s.un || '?')), misto = uns.size > 1;
  const fatorTxt = r => r.s.un && r.s.nq && _cuUnLbl(r.s.un) !== _cuU(m) ? `1 ${_cuUnLbl(r.s.un)} ≈ ${new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 4 }).format(r.s.q / r.s.nq)} ${_cuU(m)} (fator de conversão)` : '';
  const spark = ser => { const p = ser.filter(q => q.y != null); if (p.length < 2) return '<svg viewBox="0 0 186 22" width="100%" height="22"></svg>'; const x = d3.scaleLinear().domain([0, 5]).range([2, 184]), ex = d3.extent(p, q => q.y), y = d3.scaleLinear().domain(ex[0] === ex[1] ? [ex[0] * .98, ex[1] * 1.02] : ex).range([20, 3]); return `<svg viewBox="0 0 186 22" width="100%" height="22"><path d="${d3.line().x(q => x(q.x)).y(q => y(q.y))(p)}" style="fill:none;stroke:var(--amber);stroke-width:1.5"/></svg>`; };
  el.innerHTML = `<div class="sh"><button type="button" class="cu-cmp-tg" title="Recolher o comparador"><i class="ti ti-chevron-down"></i></button><b>Comparador · ${_cuE(_cuEscopoNome(esc))}</b>${misto ? `<span class="cu-cmp-conv" title="Cada cartão mostra o preço na UN da NF do fornecedor; o ranking e o % comparam pelo fator de conversão das Configurações">UNs diferentes · comparados pelo fator de conversão</span>` : ''}<label class="cu-cmp-sel">Material <select class="form-select" id="cu-cmp-mat">${_cuOpcoesMat(mats, m, arr, paresEsc)}</select></label></div>
    <div class="cu-cards">${[...rows, ...rowsV].map((r, i) => r.velho ? `<div class="cu-card velho" data-cf="${_cuE(r.f)}"><span class="nm" title="${_cuE(_cuNomeF(r.f))}">${_cuE(_cuNomeF(r.f))}</span><span class="pr" title="Custo entregue da última NF (${mesTxt(r.ym)})">R$ ${_cuPna(m, r.s, 'pe')}<span style="font-size:11px;color:var(--text3)">/${_cuUa(m, r.s)} entregue</span></span><span class="sub"><span>NF ${_cuPna(m, r.s, 'pm')} + frete ${_cuPna(m, r.s, 'fu')}</span></span><span class="sub"><span class="${best && r.s.pe < best ? 'cu-best' : 'cu-worse'}">${best ? _cuPct(r.s.pe / best - 1) + ' vs melhor' : ''}</span><span>sem entrega no período</span></span><span class="cu-velho-al" title="Preço da última NF, de ${mesTxt(r.ym)}: pode estar desatualizado"><i class="ti ti-clock-exclamation"></i> Não entrega há ${r.meses} ${r.meses === 1 ? 'mês' : 'meses'} · preço de ${mesTxt(r.ym)}</span><span class="sub"><span></span>${_cuComBtn(r.f, m, esc, '', `${_cuNomeF(r.f)} · ${m} · ${_cuEscopoNome(esc)}`)}</span></div>` : `<div class="cu-card" data-cf="${_cuE(r.f)}"><span class="nm" title="${_cuE(_cuNomeF(r.f))}">${_cuE(_cuNomeF(r.f))}</span><span class="pr" title="Custo entregue = NF + frete${misto && fatorTxt(r) ? ' · ' + fatorTxt(r) : ''}">R$ ${_cuPna(m, r.s, 'pe')}<span style="font-size:11px;color:var(--text3)">/${_cuUa(m, r.s)} entregue</span></span><span class="sub"><span>NF ${_cuPna(m, r.s, 'pm')} + frete ${_cuPna(m, r.s, 'fu')}</span></span><span class="sub"><span class="${i ? 'cu-worse' : 'cu-best'}">${i ? _cuPct(r.s.pe / best - 1) : 'melhor custo'}</span><span>${_cuNf0.format(r.s.q / tq * 100)}% do vol.</span></span>${spark(r.ser)}<span class="sub"><span class="${r.s.d ? 'cu-worse' : ''}">${r.s.d ? r.s.d + ' alerta' + (r.s.d > 1 ? 's' : '') : 'sem alerta'}</span>${_cuComBtn(r.f, m, esc, '', `${_cuNomeF(r.f)} · ${m} · ${_cuEscopoNome(esc)}`)}</span></div>`).join('') || '<div class="cu-note">Sem NFs no período.</div>'}</div>`;
  el.querySelector('#cu-cmp-mat').onchange = e => { CU.cmpMat = e.target.value; _cuStrip(); };
  el.querySelector('.cu-cmp-tg').onclick = alterna;
  el.querySelectorAll('[data-cf]').forEach(b => b.onclick = () => { CU.sel = { t: 'forn', id: b.dataset.cf }; CU.tab = 'forn'; _cuUpdate(false); });
}

/* ───────── geocodificação em segundo plano ───────── */
async function _cuGeoUm(a) {
  let b = null;
  // Falha TEMPORÁRIA (limite 429, 5xx, rede) não vira 'falhou': devolve null e tenta de novo na próxima abertura.
  // Só 'falhou' quando a BrasilAPI diz que o CNPJ não existe (404) ou quando nada localiza o endereço.
  let st = 0;
  try { const r = await fetch('https://brasilapi.com.br/api/cnpj/v1/' + a.cnpj); st = r.status; if (r.ok) b = await r.json(); } catch (_) { st = 0; }
  if (!b && st !== 404 && st !== 400) return null;
  const row = { cnpj: a.cnpj, tipo: a.tipo, nome: b?.nome_fantasia || b?.razao_social || a.nome || null, logradouro: b?.logradouro || null, numero: b?.numero || null, bairro: b?.bairro || null,
    cep: String(b?.cep || '').replace(/\D/g, '') || null, municipio: b?.municipio || null, uf: b?.uf || null, lat: null, lng: null, precisao: 'falhou', atualizado_em: new Date().toISOString() };
  if (!b) return row;
  if (row.cep) {
    try { const r = await fetch('https://cep.awesomeapi.com.br/json/' + row.cep); if (r.ok) { const j = await r.json(), la = +j.lat, lo = +j.lng; if (la && lo && isFinite(la) && isFinite(lo)) return Object.assign(row, { lat: la, lng: lo, precisao: 'cep' }); } } catch (_) { /* tenta o endereço */ }
  }
  try {
    const q = new URLSearchParams({ format: 'json', limit: '1', countrycodes: 'br', street: [row.numero, row.logradouro].filter(Boolean).join(' '), city: row.municipio || '', state: row.uf || '' });
    const r = await fetch('https://nominatim.openstreetmap.org/search?' + q);
    await _cuEspera(1100); // política do Nominatim: 1 consulta por segundo
    if (r.ok) { const j = await r.json(); if (j[0]) return Object.assign(row, { lat: +j[0].lat, lng: +j[0].lon, precisao: 'endereco' }); }
  } catch (_) { /* tenta o município */ }
  if (b.codigo_municipio_ibge) {
    try { const r = await fetch(CU_IBGE + 'municipios/' + b.codigo_municipio_ibge + '?' + CU_GEOJSON); if (r.ok) { const c = d3.geoCentroid(_cuRewind(await r.json())); Object.assign(row, { lng: c[0], lat: c[1], precisao: 'municipio' }); } } catch (_) { /* fica sem */ }
  }
  return row;
}
async function _cuGeocodificar() {
  if (CU.geoRodando || !window.supabaseClient) return;
  CU.geoRodando = true;
  try {
    const velho = g => g.precisao === 'falhou' && Date.now() - Date.parse(g.atualizado_em) > 30 * 864e5;
    const falta = c => c && (!CU.geo.has(c) || velho(CU.geo.get(c)));
    const alvos = [];
    // Todas as centrais com CNPJ (inclusive sem compra, que ficam cinza no mapa).
    CU.cen.forEach(c => { if (c.cnpj && falta(c.cnpj)) alvos.push({ cnpj: c.cnpj, tipo: 'central', nome: c.nome }); });
    // Fornecedores do mês escolhido primeiro (por gasto), depois o resto do histórico,
    // depois os cadastrados nas Cobranças sem compra (alternativas em cinza).
    const gasto = new Map(); _cuPeriodo().forEach(n => gasto.set(n.forn, (gasto.get(n.forn) || 0) + n.tot));
    [...CU.fornMats.keys()].filter(fk => /^\d{14}$/.test(fk) && falta(fk)).sort((x, y) => (gasto.get(y) || 0) - (gasto.get(x) || 0))
      .forEach(fk => alvos.push({ cnpj: fk, tipo: 'fornecedor', nome: _cuNomeF(fk) }));
    CU.fornCad.forEach((nome, c) => { if (!CU.fornMats.has(c) && falta(c)) alvos.push({ cnpj: c, tipo: 'fornecedor', nome }); });
    let feitos = 0, seguidas = 0;
    for (const a of alvos) {
      _cuStatus(`Localizando endereços: ${feitos} de ${alvos.length}`);
      const row = await _cuGeoUm(a); feitos++;
      if (!row) {
        // BrasilAPI fora ou limitando: espera mais; 5 seguidas → para e retoma na próxima abertura da aba.
        if (++seguidas >= 5) { console.warn('[Custos] BrasilAPI sem resposta; a busca de endereços continua na próxima abertura.'); break; }
        await _cuEspera(3000 * seguidas); continue;
      }
      seguidas = 0;
      CU.geo.set(a.cnpj, row);
      const { error } = await window.supabaseClient.from('custos_geo').upsert(row, { onConflict: 'cnpj' });
      if (error) console.warn('[Custos] custos_geo:', error.message);
      if (feitos % 5 === 0) _cuDesenharLogo();
      await _cuEspera(300); // ritmo da BrasilAPI (mesmo de preencherUfFiliais)
    }
    if (alvos.length) _cuUpdate(false);
  } finally { CU.geoRodando = false; _cuStatus(''); }
}

/* ───────── régua: distância e custo entre dois pontos que o analista escolhe ─────────
   Clique em dois pontos do mapa; perto de uma central ou fornecedor o ponto gruda nele.
   Mostra linha reta e estimativa por estrada (× 1,3, mesma regra das rotas) e, com o
   custo por km digitado, o custo total (ida ou ida e volta). Esc ou × fecha. */
const CU_REGUA_KEY = 'custos.regua.rkm';
CU.regua = { on: false, pts: [] };
function _cuReguaLiga(on) {
  CU.regua.on = on; CU.regua.pts = [];
  document.getElementById('cu-regua').hidden = !on;
  document.getElementById('cu-z-regua').classList.toggle('on', on);
  document.getElementById('cu-map').classList.toggle('regua', on);
  if (on) { try { document.getElementById('cu-regua-rkm').value = localStorage.getItem(CU_REGUA_KEY) || ''; } catch (_) { /* sem storage */ } }
  _cuTipOff(); _cuReguaDesenha();
}
function _cuReguaPonto(e) {
  // Ponto no sistema do mapa (já descontado o zoom); gruda na central/fornecedor desenhado mais próximo.
  const [x, y] = d3.pointer(e, _cuG.node()), raio = 16 / CU.K;
  let melhor = null, dmin = raio;
  _cuGr.c.selectAll('circle.pt').each(c => { const d = Math.hypot(c._xy[0] - x, c._xy[1] - y); if (d < dmin) { dmin = d; melhor = { xy: c._xy, nome: _cuSigla(c) + ' · ' + c.nome }; } });
  _cuGr.f.selectAll('circle.pt').each(fk => { const p = _cuXY(fk), d = Math.hypot(p[0] - x, p[1] - y); if (d < dmin) { dmin = d; melhor = { xy: p, nome: _cuNomeF(fk) }; } });
  const xy = melhor ? melhor.xy : [x, y];
  return { xy, ll: CU.proj.invert(xy), nome: melhor?.nome || null };
}
function _cuReguaClique(e) {
  if (!CU.regua.on) return;
  e.stopPropagation(); e.preventDefault(); // não abre central/estado por baixo
  const p = _cuReguaPonto(e), pts = CU.regua.pts;
  if (pts.length >= 2) pts.length = 0;
  pts.push(p); _cuReguaDesenha();
}
function _cuReguaDesenha() {
  const pts = CU.regua.on ? CU.regua.pts : [], g = _cuGr.rg;
  if (!g) return;
  g.selectAll('*').remove();
  const res = document.getElementById('cu-regua-res'), dica = document.getElementById('cu-regua-dica');
  pts.forEach(p => g.append('circle').attr('class', 'rg-pt').attr('cx', p.xy[0]).attr('cy', p.xy[1]));
  if (pts.length === 2) {
    const [a, b] = pts, mx = (a.xy[0] + b.xy[0]) / 2, my = (a.xy[1] + b.xy[1]) / 2;
    const reta = _cuKm(a.ll, b.ll) / 1.3, estrada = reta * 1.3; // _cuKm já devolve × 1,3
    g.insert('line', ':first-child').attr('class', 'rg-ln').attr('x1', a.xy[0]).attr('y1', a.xy[1]).attr('x2', b.xy[0]).attr('y2', b.xy[1]);
    g.append('text').attr('class', 'rg-tx').attr('x', mx).attr('y', my).text(`${_cuNf0.format(reta)} km (~${_cuNf0.format(estrada)} por estrada)`);
    const nome = p => p.nome || `${_cuNf2.format(p.ll[1])}, ${_cuNf2.format(p.ll[0])}`;
    const rkm = num(document.getElementById('cu-regua-rkm').value), iv = document.getElementById('cu-regua-iv').checked, km = estrada * (iv ? 2 : 1);
    res.innerHTML = `<div class="trecho">${_cuE(nome(a))} → ${_cuE(nome(b))}</div>
      <div class="cu-facts"><div><span>Linha reta</span><b>${_cuNf1.format(reta)} km</b></div><div><span>Por estrada (estimado)</span><b>~${_cuNf0.format(estrada)} km</b></div>
      <div><span>Km considerados${iv ? ' (ida e volta)' : ''}</span><b>${_cuNf0.format(km)} km</b></div><div><span>Custo total</span><b class="${rkm ? 'tot' : ''}">${rkm ? _cuBrl(km * rkm) : 'informe o R$/km'}</b></div></div>`;
    dica.textContent = 'Clique de novo para começar outra medida';
  } else {
    res.innerHTML = '';
    dica.textContent = pts.length ? 'Agora clique no segundo ponto' : 'Clique no primeiro ponto (perto de uma central ou fornecedor, o ponto gruda nele)';
  }
  _cuReguaEscala();
}
function _cuReguaEscala() {
  const g = _cuGr.rg, k = CU.K; if (!g) return;
  g.selectAll('.rg-pt').attr('r', 5 / k).style('stroke-width', 2 / k);
  g.selectAll('.rg-ln').style('stroke-width', 2 / k).style('stroke-dasharray', `${6 / k} ${4 / k}`);
  g.selectAll('.rg-tx').style('font-size', (12 / k) + 'px').style('stroke-width', 4 / k).attr('dy', -8 / k);
}

/* ───────── diagnóstico: o que está (e o que não está) no mapa, e por quê ───────── */const CU_PRECISAO = { cep: 'pelo CEP', endereco: 'pelo endereço', municipio: 'centro do município', manual: 'manual' };
function _cuGeoStatus(cnpj) {
  if (!cnpj) return ['sem CNPJ', 'err'];
  const g = CU.geo.get(cnpj);
  if (!g) return [CU.geoRodando ? 'buscando endereço…' : 'endereço ainda não buscado', 'warn'];
  if (g.precisao === 'falhou' || g.lat == null) return ['endereço não encontrado', 'err'];
  return [`${CU_PRECISAO[g.precisao] || g.precisao}${g.municipio ? ' · ' + g.municipio + '/' + g.uf : ''}`, 'ok'];
}
function _cuDiagnostico() {
  const nfMes = new Map(), nfBase = new Map(), fMes = new Map();
  _cuPeriodo().forEach(n => { nfMes.set(n.cen, (nfMes.get(n.cen) || 0) + 1); fMes.set(n.forn, (fMes.get(n.forn) || 0) + 1); });
  (CU.pares || []).forEach(p => nfBase.set(p.cen, (nfBase.get(p.cen) || 0) + p.n));
  const cens = [...CU.cen.values()].map(c => {
    const [geo, st] = _cuGeoStatus(c.cnpj), prob = [];
    if (c._s === -1) prob.push('não está no cadastro de filiais (o nome nas Entradas é diferente do cadastro?)');
    else if (!c.cnpj) prob.push('sem CNPJ válido no cadastro de filiais');
    if (c.regional === 'Sem regional' && c._s !== -1) prob.push('sem regional no cadastro');
    if (!_cuUfCen(c)) prob.push('sem UF');
    if (c.cnpj && st !== 'ok') prob.push(geo);
    if (!nfBase.get(c.alias)) prob.push('nenhuma NF na base de Entradas');
    else if (!nfMes.get(c.alias)) prob.push('sem NF no período (aparece em cinza)');
    return { c, geo, st, prob, mapa: !!_cuLL(c.cnpj), mes: nfMes.get(c.alias) || 0, base: nfBase.get(c.alias) || 0 };
  }).sort((a, b) => (a.mapa - b.mapa) || a.c.regional.localeCompare(b.c.regional) || a.c.nome.localeCompare(b.c.nome));
  const regs = Object.entries(_cuGroup(cens, x => x.c.regional)).map(([r, l]) => ({ r, n: l.length, mapa: l.filter(x => x.mapa).length, ufs: [...new Set(l.map(x => _cuUfCen(x.c)).filter(Boolean))].join(', ') || '—', mes: d3.sum(l, x => x.mes) })).sort((a, b) => a.r.localeCompare(b.r));
  const forns = [...CU.fornMats.keys()].map(fk => { const cnpj = /^\d{14}$/.test(fk) ? fk : ''; const [geo, st] = _cuGeoStatus(cnpj); return { fk, cnpj, geo, st, mapa: !!_cuLL(fk), mes: fMes.get(fk) || 0 }; })
    .sort((a, b) => (a.mapa - b.mapa) || b.mes - a.mes || _cuNomeF(a.fk).localeCompare(_cuNomeF(b.fk)));
  const fmtCnpj = c => c ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '—';
  const pill = (ok, t) => `<span class="cu-pill ${ok}">${_cuE(t)}</span>`;
  const linha = (busca, fora, html) => `<tr data-busca="${_cuE(_cuNomeNorm(busca))}" data-fora="${fora ? 1 : 0}">${html}</tr>`;
  const cOk = cens.filter(x => x.mapa).length, fOk = forns.filter(x => x.mapa).length, fMesOk = forns.filter(x => x.mes && x.mapa).length, fMesN = forns.filter(x => x.mes).length;
  document.getElementById('cu-diag-body').innerHTML = `
    <div class="cu-diag-res"><div><b>${cOk} de ${cens.length}</b>centrais no mapa</div><div><b>${fMesOk} de ${fMesN}</b>fornecedores com compra em ${_cuPerTxt()} no mapa</div><div><b>${fOk} de ${forns.length}</b>fornecedores da base no mapa</div><div><b>${regs.length}</b>regionais</div></div>
    <div class="cu-note">Uma central entra no mapa quando tem CNPJ no cadastro de filiais e o endereço foi encontrado. No nível Brasil e Estado ela conta na bolha pela UF; na regional, sem NF no período fica em cinza.</div>
    <div class="cu-sec"><h3>Centrais</h3><div style="overflow-x:auto"><table><thead><tr><th>Central</th><th>Regional</th><th>UF</th><th>CNPJ</th><th>Localização</th><th class="n">NFs período</th><th class="n">NFs base</th><th>Problemas</th></tr></thead><tbody>${
      cens.map(x => linha(`${x.c.nome} ${x.c.alias} ${x.c.regional} ${x.c.cnpj}`, !x.mapa, `<td><b>${_cuE(x.c.nome)}</b>${x.c.nome !== x.c.alias ? `<br><span class="cu-semloc">${_cuE(x.c.alias)}</span>` : ''}</td><td>${_cuE(x.c.regional)}</td><td>${_cuE(_cuUfCen(x.c) || '—')}</td><td class="mono">${fmtCnpj(x.c.cnpj)}</td><td>${pill(x.st, x.mapa ? x.geo : 'fora do mapa')}</td><td class="n">${x.mes}</td><td class="n">${x.base}</td><td class="mot">${x.prob.map(_cuE).join('; ') || '—'}</td>`)).join('')}</tbody></table></div></div>
    <div class="cu-sec"><h3>Regionais</h3><div style="overflow-x:auto"><table><thead><tr><th>Regional</th><th>UF</th><th class="n">Centrais</th><th class="n">No mapa</th><th class="n">NFs período</th></tr></thead><tbody>${
      regs.map(r => linha(`${r.r} ${r.ufs}`, r.mapa < r.n, `<td><b>${_cuE(r.r)}</b></td><td>${_cuE(r.ufs)}</td><td class="n">${r.n}</td><td class="n ${r.mapa < r.n ? 'cu-worse' : ''}">${r.mapa}</td><td class="n">${r.mes}</td>`)).join('')}</tbody></table></div></div>
    <div class="cu-sec"><h3>Fornecedores com compra na base</h3><div style="overflow-x:auto"><table><thead><tr><th>Fornecedor</th><th>CNPJ</th><th>Localização</th><th class="n">NFs período</th><th>Materiais</th></tr></thead><tbody>${
      forns.map(x => linha(`${_cuNomeF(x.fk)} ${x.cnpj}`, !x.mapa, `<td>${_cuE(_cuNomeF(x.fk))}</td><td class="mono">${fmtCnpj(x.cnpj)}</td><td>${pill(x.st, x.st === 'err' && !x.cnpj ? 'sem CNPJ · reimporte as Entradas ou cadastre nas Cobranças' : x.geo)}</td><td class="n">${x.mes}</td><td class="mot">${[...CU.fornMats.get(x.fk)].map(_cuE).join(', ')}</td>`)).join('')}</tbody></table></div></div>`;
  _cuDiagFiltrar();
}
function _cuDiagFiltrar() {
  const q = _cuNomeNorm(document.getElementById('cu-diag-busca').value), so = document.getElementById('cu-diag-so').checked;
  document.querySelectorAll('#cu-diag-body tbody tr').forEach(tr => { tr.hidden = (q && !tr.dataset.busca.includes(q)) || (so && tr.dataset.fora !== '1'); });
}
function _cuDiagRefazer() {
  // Esquece as buscas que falharam (e as centrais/fornecedores sem coordenada) e busca de novo.
  let n = 0;
  const alvo = c => { const g = c && CU.geo.get(c); if (g && (g.precisao === 'falhou' || g.lat == null)) { CU.geo.delete(c); n++; } };
  CU.cen.forEach(c => alvo(c.cnpj)); CU.fornMats.forEach((_, fk) => alvo(fk));
  toast(n ? `Buscando de novo o endereço de ${n} CNPJ(s) em segundo plano.` : 'Nenhuma busca com falha para refazer. Os itens "sem CNPJ" precisam de cadastro.');
  if (n) _cuGeocodificar().then(() => { if (!document.getElementById('cu-diag').hidden) _cuDiagnostico(); });
}

/* ───────── tooltip, status, seletor de mês ───────── */
// Tooltip: só reescreve e mede o conteúdo quando ele muda; a cada movimento só reposiciona.
function _cuTip(e, h) { const t = document.getElementById('cu-tip'); if (t._h !== h || t.hidden) { t.innerHTML = h; t._h = h; t.hidden = false; t._r = t.getBoundingClientRect(); } const r = t._r; let x = e.clientX + 14, y = e.clientY + 14; if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14; t.style.left = x + 'px'; t.style.top = y + 'px'; }
// Soma por UF do período (tooltip dos estados), refeita só quando o período muda.
function _cuAggUf(uf) {
  const per = _cuPeriodo();
  if (CU._aggUfA !== per) { CU._aggUfA = per; const m = new Map(); per.forEach(n => { const u = _cuUfCen(CU.cen.get(n.cen)); (m.get(u) || m.set(u, []).get(u)).push(n); }); CU._aggUf = new Map([...m].map(([u, a]) => [u, _cuAgg(a)])); }
  return CU._aggUf.get(uf) || _cuAgg([]);
}
function _cuTipOff() { document.getElementById('cu-tip').hidden = true; }
function _cuStatus(t) { const el = document.getElementById('cu-status'); if (el) el.textContent = t; }
function _cuVazio(t) { const el = document.getElementById('cu-empty'); el.textContent = t; el.hidden = !t; }
function _cuFechaMes() { document.getElementById('cu-month-dropdown')?.classList.remove('open'); document.getElementById('cu-month-trigger')?.classList.remove('open'); }
window.cuToggleMonthPicker = function () {
  const dd = document.getElementById('cu-month-dropdown');
  if (dd.classList.contains('open')) { _cuFechaMes(); return; }
  document.querySelectorAll('.cal-picker-dropdown.open').forEach(x => { x.classList.remove('open'); document.getElementById(x.id.replace('-dropdown', '-trigger'))?.classList.remove('open'); });
  CU.viewAno = Math.floor((CU.mes || (new Date().getFullYear() * 100 + 1)) / 100);
  dd.classList.add('open'); document.getElementById('cu-month-trigger').classList.add('open'); _cuMesGrid();
};

/* ───────── ciclo ───────── */
function _cuUpdate(refit) {
  _cuSync();
  if (CU.F.cen !== CU._cenAnt) { CU.soMun = false; CU._cenAnt = CU.F.cen; } // outra central: volta a enquadrar os fornecedores
  const temMes = _cuPeriodo().length > 0;
  _cuVazio(!CU.nNfs ? 'Nenhuma entrada com material, peso e valor na base. Importe as Entradas para montar os custos.' : !temMes ? `Nenhuma NF em ${_cuPerTxt()}. Escolha outro mês.` : '');
  _cuFiltros(); _cuCrumbs(); _cuLegenda(); _cuDesenhar(); _cuStrip(); _cuPainel();
  if (refit) { CU._mexeu = false; requestAnimationFrame(() => { _cuMedir(); _cuFit(_cuBounds()); }); }
  _cuNavSalvar();
}
function _cuInitUI() {
  const F = CU.F;
  // Os filtros de vários itens (_cuMulti) ligam os próprios eventos em _cuFiltros.
  document.getElementById('cu-f-div').addEventListener('change', e => { F.div = e.target.checked; _cuUpdate(false); });
  document.getElementById('cu-diag-abrir').onclick = () => { if (!CU.pares) return; _cuDiagnostico(); document.getElementById('cu-diag').hidden = false; document.getElementById('cu-diag-busca').focus(); };
  document.getElementById('cu-diag-x').onclick = () => { document.getElementById('cu-diag').hidden = true; };
  document.getElementById('cu-diag').addEventListener('click', e => { if (e.target.id === 'cu-diag') e.currentTarget.hidden = true; });
  document.getElementById('cu-diag-busca').addEventListener('input', _cuDiagFiltrar);
  document.getElementById('cu-diag-so').addEventListener('change', _cuDiagFiltrar);
  document.getElementById('cu-diag-refazer').onclick = _cuDiagRefazer;
  document.getElementById('cu-f-clear').addEventListener('click', () => { Object.assign(F, { uf: '', reg: '', cen: '', div: false, regs: new Set(), cens: new Set(), mats: new Set(), forns: new Set() }); _cuNavFeita(); CU.sel = null; _cuUpdate(true); });
  document.getElementById('cu-z-in').onclick = () => _cuSvg?.transition().duration(220).call(_cuZoom.scaleBy, 1.8);
  document.getElementById('cu-z-out').onclick = () => _cuSvg?.transition().duration(220).call(_cuZoom.scaleBy, 1 / 1.8);
  // Teclado (aba Custos aberta, fora de campos): + aproxima, − afasta, 0 enquadra o nível atual.
  document.addEventListener('keydown', e => {
    if (!document.getElementById('page-custos')?.classList.contains('active') || e.ctrlKey || e.metaKey || e.altKey || /input|select|textarea/i.test(e.target.tagName)) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); document.getElementById('cu-z-in').click(); }
    else if (e.key === '-') { e.preventDefault(); document.getElementById('cu-z-out').click(); }
    else if (e.key === '0') { e.preventDefault(); _cuFit(_cuBounds()); }
  });
  document.getElementById('cu-z-fit').onclick = () => _cuFit(_cuBounds());
  document.getElementById('cu-z-regua').onclick = () => _cuReguaLiga(!CU.regua.on);
  document.getElementById('cu-regua-x').onclick = () => _cuReguaLiga(false);
  document.getElementById('cu-map').addEventListener('click', _cuReguaClique, true); // captura: régua ligada não abre o que está por baixo
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && CU.regua.on) _cuReguaLiga(false); });
  document.getElementById('cu-regua-rkm').addEventListener('input', e => { try { localStorage.setItem(CU_REGUA_KEY, e.target.value); } catch (_) { /* sem storage */ } _cuReguaDesenha(); });
  document.getElementById('cu-regua-iv').addEventListener('change', _cuReguaDesenha);
  // Botão de comentário: captura antes do clique do card/linha que o contém.
  document.getElementById('page-custos').addEventListener('click', e => {
    const b = e.target.closest('[data-cuc-f]'); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    _cuComAbrir({ f: b.dataset.cucF, m: b.dataset.cucM, c: b.dataset.cucC, n: b.dataset.cucN, l: b.dataset.cucL });
  }, true);
  document.getElementById('cu-com-x').onclick = document.getElementById('cu-com-cancel').onclick = () => { document.getElementById('cu-com').hidden = true; CU.comAtual = null; };
  document.getElementById('cu-com').addEventListener('click', e => { if (e.target.id === 'cu-com') { e.currentTarget.hidden = true; CU.comAtual = null; } });
  document.getElementById('cu-com-form').addEventListener('submit', _cuComSalvar);
  // Fecha o seletor de meses e as listas de filtro ao clicar fora (alvo que saiu do DOM = clique dentro que redesenhou).
  document.addEventListener('click', e => {
    if (!e.target.isConnected) return;
    if (!e.target.closest('#cu-month-wrap')) _cuFechaMes();
    if (!e.target.closest('.cu-ms')) document.querySelectorAll('.cu-ms-pop').forEach(p => { p.hidden = true; });
  });
}
/* ───────── lembrar onde parou (estado, regional, central, seleção e zoom) ───────── */
// Por usuário/navegador (localStorage): é conveniência de tela, não dado.
const CU_NAV_K = 'custos.nav';
function _cuNavSalvar() {
  if (!_cuSvg || !CU.navPronto) return;
  const F = CU.F, t = d3.zoomTransform(_cuSvg.node()), s = CU.sel && CU.sel.t !== 'cmp' ? CU.sel : null;
  try { localStorage.setItem(CU_NAV_K, JSON.stringify({ uf: F.uf, reg: F.reg, cen: F.cen, sel: s, tab: CU.tab, z: [t.x, t.y, t.k], wh: [CU.W, CU.H] })); } catch (_) { /* sem storage */ }
}
// true = restaurou o zoom (quem chamou não precisa enquadrar).
function _cuNavRestaurar() {
  let v; try { v = JSON.parse(localStorage.getItem(CU_NAV_K) || 'null'); } catch (_) { v = null; }
  if (!v) return false;
  const regOk = r => !r || [...CU.cen.values()].some(c => c.regional === r);
  if ((v.cen && !CU.cen.has(v.cen)) || !regOk(v.reg)) { try { localStorage.removeItem(CU_NAV_K); } catch (_) { /* sem storage */ } return false; }
  Object.assign(CU.F, { uf: v.uf || '', reg: v.reg || '', cen: v.cen || '' });
  const s = v.sel;
  CU.sel = !s ? null : (s.t === 'cen' && !CU.cen.has(s.id)) || (s.t === 'rota' && !CU.cen.has(s.cen)) ? null : s;
  if (v.tab) CU.tab = v.tab;
  // Zoom só volta se a janela tem o mesmo tamanho; senão enquadra o nível salvo.
  return !!(v.z && v.wh && Math.abs(v.wh[0] - CU.W) < 2 && Math.abs(v.wh[1] - CU.H) < 2);
}
async function custosRender() {
  if (!CU.iniciado) { CU.iniciado = true; _cuInitUI(); }
  _cuStatus('Carregando…');
  try { await _cuGarantirBase(); }
  catch (e) { _cuStatus(''); _cuVazio('Não foi possível carregar o mapa: ' + e.message + '. Verifique a conexão e abra a aba de novo.'); return; }
  _cuStatus('Calculando…');
  await new Promise(r => setTimeout(r, 0)); // deixa o "Calculando…" aparecer antes da passada na base
  await _cuCalcularSeMudou();
  _cuStatus('');
  _cuMedir();
  // Na primeira abertura volta onde o usuário parou; nas seguintes o CU já está como ficou.
  const primeira = !CU.navPronto; let zoomOk = false;
  if (primeira) zoomOk = _cuNavRestaurar(); else zoomOk = true;
  CU.navPronto = true;
  _cuUpdate(!zoomOk);
  if (zoomOk && primeira) { try { const z = JSON.parse(localStorage.getItem(CU_NAV_K)).z; _cuSvg.call(_cuZoom.transform, d3.zoomIdentity.translate(z[0], z[1]).scale(z[2])); } catch (_) { _cuFit(_cuBounds(), 0); } }
  _cuGeocodificar();
}
window.custosRender = custosRender;
