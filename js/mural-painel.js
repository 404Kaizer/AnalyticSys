// ═══════════════════════════════════════════════════════════
// OPERAÇÕES — lista + painel
// ═══════════════════════════════════════════════════════════
// Hugo, 10/11/2026 (opção B do quadro de layouts): à esquerda a lista
// Regional → Central → Item; à direita um painel que muda com a seleção:
//   Geral (nada selecionado) → Regional → Central → Item (o Raio-X).
// Mesmos blocos em todo nível: Saúde (variação do período, acumulado,
// tendência da saúde e o donut da Macro), Pendências, O que mais pesa, Ações.
// 11/11/2026: única visão das Operações. Os números são os da Visão Micro
// (window.__anPares, período do Analítico, base de quem está olhando): lista,
// painel e card da Micro mostram o mesmo valor. Depende de mural.js (estado
// _mo) e macro.js (_renderDonut).

const _mp = { sel: { tipo: 'geral' }, aba: 'todos', busca: '', pend: new Map(), acum: new Map(), explic: new Map(), cm: new Map(), serieMes: new Map(), _cm: null, entPorCentral: null, carimbo: '', gen: 0 };

const MP_NIVEL_COR = { critico: 'var(--red)', urgente: 'var(--urgente)', atencao: 'var(--amber)', bom: 'var(--green)' };
const _mpIco = (n, cls = 'mp-ico') => `<i class="ti ${_levelIcon[n] || 'ti-minus'} ${cls}" style="color:${MP_NIVEL_COR[n] || 'var(--text3)'}" aria-hidden="true"></i>`;
const _mpCor = (v) => v < -0.05 ? 'var(--red)' : v > 0.05 ? 'var(--amber)' : 'var(--text2)';
const _mpChave = (c, m) => c + '|' + m;

// Período do Analítico no topo: deixa claro de onde vêm os números.
// ── Pares e saúde ──────────────────────────────────────────────────────────
// Todo par da análise: fila (fora da faixa, com os filtros da barra), faixa e
// sem lançamento no último dia (sl: AUSENTE na Micro, com o mesmo valor dela;
// entra nos totais, como lá).
function _mpPares(itens) {
  // A busca NÃO filtra pares: a lista mostra cada termo como o que ele é (_mpListaHtml).
  const fila = _muralAplicarFiltros(itens).map(i => ({ central: i.central, regional: i.regional || '—', material: i.material,
    v: i.v, rs: i.rs || 0, catKey: i.catKey, nivel: i.nivel, it: i }));
  const faixa = _muralFaixaFiltradas().map(l => ({ central: l.central, regional: l.regional || '—', material: l.material,
    v: l.v, rs: l.rs || 0, catKey: getCatKeyDoCadastro(l.material) || detectCatKey(l.categoria), nivel: 'bom', fx: l }));
  const sem = _mo.fotos.flatMap(f => (f.atual.payload.semLanc || []).map(x => ({ ...x, dono: _muralDonoDe(f.categoria).nome })))
    .filter(x => _muralAplicarFiltros([{ regional: x.regional, central: x.central, categoriaFoto: x.categoria, material: x.material, v: x.v, dono: { nome: x.dono } }], true).length)
    .map(x => ({ central: x.central, regional: x.regional || '—', material: x.material, v: x.v, rs: x.rs || 0, catKey: x.catKey, nivel: x.nivel, sl: x }));
  return fila.concat(faixa, sem);
}

// Nível da regional/central: a mesma conta do card da Micro e da Macro
// (calcHealthScore sobre a variação de cada par; 'ok' = bom).
function _mpSaude(ps) {
  const r = muralSaude(ps.map(p => ({ mat: p.material, diff: p.v, catKey: p.catKey, semLanc: !!p.sl })), getHealthThresholds());
  return { score: r.score, nivel: r.level === 'ok' ? 'bom' : r.level };
}
// Saúde de UMA central: regra da Visão Macro / card da Micro (calcHealthScore
// puro: material sem variação fica fora da conta; tudo parado = bom). Hugo, 02/12/2026.
function _mpSaudeCentral(cps) {
  const r = calcHealthScore(cps.map(p => ({ mat: p.material, diff: p.v, catKey: p.catKey, semLanc: !!p.sl })), null, null, getHealthThresholds());
  return { score: r.score, nivel: r.level === 'ok' ? 'bom' : r.level };
}

function _mpAgrupar(ps, chave) {
  const m = new Map();
  ps.forEach(p => { const k = chave(p); if (!m.has(k)) m.set(k, []); m.get(k).push(p); });
  return m;
}

// Ordem da lista (Hugo, 10/12/2026): maior variação em valor absoluto primeiro,
// nos itens e nos grupos (o total do grupo é o número que a linha mostra).
// A prioridade da fila não ordena mais a lista.
const _mpPeso = (p) => Math.abs(p.v);

// Saúde dia a dia no período: o nível de cada par em cada dia sai da série
// do período (a mesma do Raio-X, _muralSeriePar, com cache) e a saúde do dia
// é a mesma conta do centro do donut e do card da Micro. Calculada em segundo plano (_mpDepois).
// mes ('AAAA-MM', o clicado na Variação mês a mês): a série é a do mês fechado, não a do período.
function _mpSerieMes(p, mes) {
  const k = mes + '|' + _mpChave(p.central, p.material);
  if (!_mp.serieMes.has(k) && mes === 'mes') { const sr = _muralSeriePar(p.central, p.material, p.catKey); _mp.serieMes.set(k, sr && { acc: sr.acc, lanc: sr.lanc, dias: sr.dayList }); } // o período em aberto
  if (!_mp.serieMes.has(k)) { const rx = muralRaioXCalcular(p.central, p.material, p.catKey, 'inv:' + mes, { semExplic: true }); _mp.serieMes.set(k, rx ? { acc: rx.acc, lanc: rx.rows.map(r => !!r.hasLanc), dias: rx.dayList } : null); }
  return _mp.serieMes.get(k);
}
async function _mpSerieSaude(ps, gen, mes) {
  const th = getHealthThresholds(), series = [];
  const ced = { t: performance.now() };
  for (let i = 0; i < ps.length; i++) {
    series.push({ catKey: ps[i].catKey, s: mes ? _mpSerieMes(ps[i], mes) : _muralSeriePar(ps[i].central, ps[i].material, ps[i].catKey) });
    await muralCederTempo(ced); if (gen !== _mp.gen) return null;
  }
  const nDias = series.find(x => x.s)?.s.acc.length || 0;
  const out = [];
  for (let d = 0; d < nDias; d++)
    out.push(muralSaude(series.map(x => ({ mat: '', diff: x.s ? (x.s.acc[d] || 0) : 0, catKey: x.catKey })), th).score);
  return out;
}

function _mpTendHtml(serie, mes) {
  if (mes === 'mes') mes = null; // o período em aberto
  const [ma, mm] = mes ? mes.split('-').map(Number) : [0, 0];
  const P = mes ? { ini: new Date(ma, mm - 1, 1), fim: new Date(ma, mm, 0) } : muralPeriodo();
  const d = serie.length > 1 ? serie[serie.length - 1] - serie[0] : 0;
  const corT = d < 0 ? 'var(--red)' : d > 0 ? 'var(--green)' : 'var(--text2)';
  const W = 200, H = 54, mx = serie.length > 1 ? (W - 8) / (serie.length - 1) : 0, y = (s) => (H - 4 - s / 100 * (H - 10)).toFixed(1);
  const pts = serie.map((s, i) => `${(4 + i * mx).toFixed(1)},${y(s)}`).join(' ');
  const rotP = mes ? 'em ' + _mpMesRot(mes) : 'no período analisado';
  return `<div class="mp-saude-tend-l"><span class="mo-hint">Saúde ${rotP}</span><b style="color:${corT}">${d < 0 ? '▼ piorando' : d > 0 ? '▲ melhorando' : '→ estável'}</b></div>
    ${serie.length > 1 ? `<svg width="100%" viewBox="0 0 ${W} ${H}" role="img" aria-label="Saúde ${d < 0 ? 'piorando' : d > 0 ? 'melhorando' : 'estável'} ${rotP}" style="display:block">
      <polyline points="${pts}" fill="none" stroke="${corT}" stroke-width="2.2" stroke-linejoin="round"></polyline>
      <circle cx="${(4 + (serie.length - 1) * mx).toFixed(1)}" cy="${y(serie[serie.length - 1])}" r="3.5" fill="${corT}"></circle></svg>` : '<span class="mo-hint">Período de um dia só.</span>'}
    <div class="mp-saude-datas mono"><span>${P ? fmtPtDate(P.ini).slice(0, 5) : ''}</span><span>${P ? fmtPtDate(P.fim).slice(0, 5) : ''}</span></div>`;
}

// Nível do par na rosca: sem lançamento no último dia (com cadastro) é fatia própria.
const _mpNivelRosca = (p) => (p.sl && p.catKey) ? 'sem_lancamento' : p.nivel;

// Entrada do _renderDonut para materiais (pares) de um escopo.
function _mpDonutMats(ps) {
  const counts = { bom: 0, atencao: 0, urgente: 0, critico: 0, sem_lancamento: 0 }, meta = {}, itens = {};
  ['critico', 'urgente', 'sem_lancamento', 'atencao', 'bom'].forEach(l => { meta[l] = { diff: 0, custo: 0, w: 0 }; itens[l] = []; });
  ps.forEach(p => {
    const nv = _mpNivelRosca(p);
    counts[nv]++;
    meta[nv].diff += p.v; meta[nv].custo += Math.abs(p.rs);
    if (p.it?.piorando) meta[nv].w++;
    itens[nv].push(`${p.material} (${p.central})`);
  });
  const levelMeta = Object.fromEntries(Object.entries(meta).map(([l, m]) => [l, { diff: m.diff, custo: m.custo, trend: m.w ? 'worsening' : null }]));
  // Centro do donut = Saúde da Micro (calcHealthScore, via muralSaude: sem variação = bom), não a fórmula da Macro (Hugo, 11/11/2026).
  return { counts, levelMeta, itens, score: _mpSaude(ps).score, total: ps.length };
}

// Entrada do _renderDonut para centrais: nível de cada central pela saúde;
// variação/custo agregados pelo nível do par (como a Macro).
function _mpDonutCentrais(ps) {
  const porC = _mpAgrupar(ps, p => p.central);
  const counts = { bom: 0, atencao: 0, urgente: 0, critico: 0, sem_lancamento: 0 }, itens = {};
  porC.forEach((cps, c) => {
    const s = _mpSaudeCentral(cps);
    // Todos os pares com cadastro sem lançamento → a central é a fatia cinza.
    const cad = cps.filter(p => p.catKey), nv = cad.length && cad.every(p => p.sl) ? 'sem_lancamento' : s.nivel;
    counts[nv]++; (itens[nv] = itens[nv] || []).push(c);
  });
  // Centro = mesma conta do donut de centrais da Macro (contagem de centrais por nível).
  return { counts, levelMeta: _mpDonutMats(ps).levelMeta, itens, score: macroScoreFromCounts(counts), total: porC.size };
}

// Saúde por categoria embaixo das roscas do Geral, para todos (Hugo, 10/12/2026).
// Mesma conta do centro de cada rosca, só com os pares da categoria; aditivo + adição juntos.
// Clicar numa linha abre o modal da categoria (muralCatAbrir).
const MP_CATS = [['Aglomerantes', ['aglomerante']], ['Agregados', ['agregado']], ['Aditivos + Adições', ['aditivo', 'adicao']]];
const _mpNivelScore = (s) => s >= 80 ? 'bom' : s >= 55 ? 'atencao' : s >= 30 ? 'urgente' : 'critico'; // faixas de muralSaude
// % de resolução (Hugo, 10/12/2026): das tratativas ENCERRADAS (concluída, resolvida,
// inconclusiva, encerrada no fechamento), quantas terminaram numa faixa menor que a
// de abertura (qualquer queda). Abertas ficam fora até terminar.
// comps: Set de competências 'AAAA-MM' (null = todas); cens: Set de centrais (null = todas).
const _mpTratCat = (t) => (typeof getCatKeyDoCadastro === 'function' && getCatKeyDoCadastro(t.material)) || (typeof detectCatFromMat === 'function' ? detectCatFromMat(t.material) : null);
function _mpResolucao(ks, comps, cens) {
  if (typeof tratLista !== 'function') return null;
  const hoje = _trIso(new Date());
  let enc = 0, res = 0;
  tratLista().forEach(t => {
    if ((comps && !comps.has(t.competencia)) || (cens && !cens.has(t.central)) || !ks.includes(_mpTratCat(t))) return;
    if (tratStatus(t, hoje, tratMesFechado(t.competencia)).aberta) return;
    enc++; if (TRAT_GRAV[t.faixa] < TRAT_GRAV[t.faixa_abertura]) res++;
  });
  return { enc, res, pct: enc ? Math.round(res / enc * 100) : null };
}
// Competências do período do Analítico.
function _mpCompsPeriodo() {
  const P = muralPeriodo(); if (!P) return null;
  const r = new Set(), d = new Date(P.ini.getFullYear(), P.ini.getMonth(), 1);
  while (d <= P.fim) { r.add(localISODate(d).slice(0, 7)); d.setMonth(d.getMonth() + 1); }
  return r;
}
const _mpResTxt = (r) => !r || r.pct == null ? '<span class="mo-hint" title="Nenhuma tratativa encerrada">—</span>'
  : `<b style="color:${r.pct >= 80 ? 'var(--green)' : r.pct >= 55 ? 'var(--amber)' : 'var(--red)'}" title="${r.res} de ${r.enc} tratativas encerradas terminaram numa faixa menor que a de abertura">${r.pct}%</b><small>${r.res}/${r.enc}</small>`;
const _mpMetaTd = (i, k, s) => `<span class="mp-cat-meta" data-i="${i}" data-k="${k}" data-s="${s}" title="Calculando a meta…">…</span>`;
function _mpCatsHtml(ps, tipo, fonte = '') { // fonte 'micro': o modal da categoria usa os pares da Micro
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
  const comps = tipo === 'centrais' ? null : _mpCompsPeriodo(), cens = new Set(ps.map(p => p.central));
  const linhas = MP_CATS.map(([rot, ks], i) => {
    const cps = ps.filter(p => ks.includes(p.catKey));
    if (!cps.length) return `<tr><td>${rot}</td><td colspan="${tipo === 'centrais' ? 3 : 5}" class="mo-hint">sem pares</td></tr>`;
    const d = tipo === 'centrais' ? _mpDonutCentrais(cps) : _mpDonutMats(cps), c = d.counts, fora = c.atencao + c.urgente + c.critico;
    const extra = tipo === 'centrais' ? `<td class="mono">${fora} de ${d.total}</td>` : `<td class="mono">${pct(cps.length, ps.length)}</td><td class="mono">${pct(fora, cps.length)}</td><td class="mono">${_mpResTxt(_mpResolucao(ks, comps, cens))}</td>`;
    const ab = fonte ? `${i}, '${fonte}'` : i;
    return `<tr class="mp-cat-l" tabindex="0" onclick="muralCatAbrir(${ab})" onkeydown="if (event.key === 'Enter') muralCatAbrir(${ab})" title="Ver o detalhe de ${rot}"><td>${rot} <i class="ti ti-chevron-right"></i></td><td class="mono"><b style="color:${MP_NIVEL_COR[_mpNivelScore(d.score)]}">${d.score}%</b></td><td class="mono">${_mpMetaTd(i, tipo === 'centrais' ? 'sc' : 'sm', d.score)}</td>${extra}</tr>`;
  }).join('');
  const cab = tipo === 'centrais' ? '<th>Centrais fora</th>' : '<th>Participação</th><th>Fora</th><th title="Tratativas encerradas no período que terminaram numa faixa menor que a de abertura">Resolução</th>';
  return `<table class="mp-cats"><thead><tr><th>Categoria</th><th>Saúde</th><th>Meta</th>${cab}</tr></thead><tbody>${linhas}</tbody></table>`;
}

// Meta por categoria (Hugo, 10/12/2026): média da Saúde dos 4 últimos meses fechados
// (conta do Cockpit, window.ckCat.meta), arredondada para cima; vale para o mês
// seguinte ao último fechado e muda sozinha quando um mês fecha. É referência: o
// ideal é ficar acima. Em sequência (um mês baixado serve às três categorias).
function _mpCatMetas() {
  const k = (state.periodoFechamentos || []).join();
  if (_mp.catMetas?.k !== k) _mp.catMetas = { k, p: (async () => {
    const r = [];
    for (const [, ks] of MP_CATS) r.push(window.ckCat ? await window.ckCat.meta(ks).catch(err => { console.warn('[Analítico] meta da categoria:', err); return null; }) : null);
    return r;
  })() };
  return _mp.catMetas.p;
}
function _mpCatMetaPintar() {
  _mpCatMetas().then(ms => document.querySelectorAll('.mp-cat-meta').forEach(el => {
    const m = ms[+el.dataset.i], v = m && m[el.dataset.k], s = +el.dataset.s;
    if (v == null) { el.textContent = '—'; el.title = 'Sem meses fechados para calcular a meta'; return; }
    el.innerHTML = `${v}% <small style="color:${s >= v ? 'var(--green)' : 'var(--red)'}">${s >= v ? '✓' : (s - v) + ' pts'}</small>`;
    el.title = `Meta de ${m.alvo}: média de ${m.base}, arredondada para cima. Referência: o ideal é ficar acima.`;
  }));
}

// ── Modal da categoria (Hugo, 10/12/2026) ─────────────────────────────────
// Resumo, KPIs do período do Analítico, onde está o problema (piores centrais e
// materiais) e a tendência mês a mês / semana a semana do Cockpit, com a meta.
function muralCatAbrir(i, fonte = '') {
  const [rot, ks] = MP_CATS[i], ps = ((fonte === 'micro' ? _miSaude.ps : _mp._todos) || []).filter(p => ks.includes(p.catKey));
  if (!ps.length) return;
  let ov = document.getElementById('mp-cat-ov');
  if (!ov) {
    document.body.insertAdjacentHTML('beforeend', `<div class="modal-overlay" id="mp-cat-ov" style="z-index:10050" onclick="if (event.target === this) closeModal('mp-cat-ov')"><div class="modal mp-cat-modal" role="dialog" aria-modal="true" tabindex="-1"></div></div>`);
    ov = document.getElementById('mp-cat-ov');
    ov.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal('mp-cat-ov'); });
  }
  const dm = _mpDonutMats(ps), dc = _mpDonutCentrais(ps), c = dm.counts, fora = c.atencao + c.urgente + c.critico;
  const ccf = dc.counts.atencao + dc.counts.urgente + dc.counts.critico;
  const v = ps.reduce((t, p) => t + p.v, 0), rs = ps.reduce((t, p) => t + p.rs, 0);
  const fila = ps.filter(p => p.it), semTrat = fila.filter(p => ['semAcao', 'escalonado'].includes(p.it.status)).length, alerta = fila.filter(p => p.it.status === 'escalonado').length;
  const cens = [..._mpAgrupar(ps, p => p.central)].map(([cn, cps]) => ({ cn, s: _mpSaudeCentral(cps), v: cps.reduce((t, p) => t + p.v, 0), f: cps.filter(p => MP_NIVEL_COR[p.nivel] && p.nivel !== 'bom').length }))
    .filter(x => x.s.nivel !== 'bom').sort((a, b) => a.s.score - b.s.score || Math.abs(b.v) - Math.abs(a.v)).slice(0, 6);
  const mats = ps.filter(p => p.nivel !== 'bom' && MP_NIVEL_COR[p.nivel]).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 8);
  const P = muralPeriodo(), per = P ? `${fmtPtDate(P.ini)} a ${fmtPtDate(P.fim)}` : '';
  const res = _mpResolucao(ks, _mpCompsPeriodo(), new Set(ps.map(p => p.central)));
  const nivN = (l, n) => n ? `${_mpIco(l)}${n} ${MP_NIVEL_NOME[l].toLowerCase()}` : '';
  const kpi = (l, val, sub) => `<div class="mp-cat-kpi"><span class="mo-hint">${l}</span><b>${val}</b><small>${sub}</small></div>`;
  const pior = cens[0], piorM = mats[0];
  const resumo = `Saúde dos materiais em <b style="color:${MP_NIVEL_COR[_mpNivelScore(dm.score)]}">${dm.score}%</b> (meta ${_mpMetaTd(i, 'sm', dm.score)}) e das centrais em <b style="color:${MP_NIVEL_COR[_mpNivelScore(dc.score)]}">${dc.score}%</b> (meta ${_mpMetaTd(i, 'sc', dc.score)}).
    ${fora} de ${ps.length} pares estão fora da faixa${fora ? ` (${[nivN('critico', c.critico), nivN('urgente', c.urgente), nivN('atencao', c.atencao)].filter(Boolean).join(', ')})` : ''}${semTrat ? `, ${semTrat} sem tratativa` : ''}.
    ${pior ? `A central com pior Saúde é <b>${_moEsc(pior.cn)}</b> (${pior.s.score}%, ${_moPesoSinal(pior.v)})` : 'Nenhuma central fora da faixa'}${piorM ? `; o maior desvio é <b>${_moEsc(piorM.material)}</b> em ${_moEsc(piorM.central)} (${_moPesoSinal(piorM.v)})` : ''}.`;
  ov.querySelector('.modal').innerHTML = `<div class="mp-cat-cab"><div><div class="modal-title"><i class="ti ti-category"></i> ${rot}</div><div class="modal-sub">Período do Analítico: ${per} · ${ps.length} pares em ${dc.total} centrais</div></div>
      <button class="btn" type="button" onclick="closeModal('mp-cat-ov')" aria-label="Fechar"><i class="ti ti-x"></i></button></div>
    <p class="mp-cat-resumo">${resumo}</p>
    <div class="mp-cat-kpis">
      ${kpi('Saúde materiais', `<span style="color:${MP_NIVEL_COR[_mpNivelScore(dm.score)]}">${dm.score}%</span>`, `meta ${_mpMetaTd(i, 'sm', dm.score)}`)}
      ${kpi('Saúde centrais', `<span style="color:${MP_NIVEL_COR[_mpNivelScore(dc.score)]}">${dc.score}%</span>`, `meta ${_mpMetaTd(i, 'sc', dc.score)}`)}
      ${kpi('Pares fora da faixa', `${fora} <small>de ${ps.length}</small>`, [nivN('critico', c.critico), nivN('urgente', c.urgente), nivN('atencao', c.atencao)].filter(Boolean).join(' · ') || 'todos dentro da faixa')}
      ${kpi('Centrais fora da faixa', `${ccf} <small>de ${dc.total}</small>`, c.sem_lancamento ? `${c.sem_lancamento} pares sem lançamento` : 'todas com lançamento')}
      ${kpi('Variação líquida', `<span style="color:${_mpCor(v)}">${_moPesoSinal(v)}</span>`, Math.abs(rs) > 0.5 ? _moRs(rs) : 'sem custo')}
      ${kpi('% de resolução', res && res.pct != null ? `<span style="color:${res.pct >= 80 ? 'var(--green)' : res.pct >= 55 ? 'var(--amber)' : 'var(--red)'}">${res.pct}%</span>` : '—', res && res.enc ? `${res.res} de ${res.enc} encerradas com a faixa menor` : 'nenhuma tratativa encerrada')}
      ${kpi('Sem tratativa', `${semTrat} <small>de ${fila.length} na fila</small>`, alerta ? `<span style="color:var(--red)">${alerta} em alerta (prazo vencido)</span>` : 'nenhuma em alerta')}
    </div>
    <div class="mp-cat-dois">
      <div class="mp-cat-bloco"><h4 class="mp-tit">Centrais com pior Saúde</h4>${cens.length ? `<table class="mp-cats"><thead><tr><th>Central</th><th>Saúde</th><th>Fora</th><th>Variação</th></tr></thead><tbody>${cens.map(x => `<tr><td>${_moEsc(x.cn)}</td><td class="mono"><b style="color:${MP_NIVEL_COR[x.s.nivel]}">${x.s.score}%</b></td><td class="mono">${x.f}</td><td class="mono" style="color:${_mpCor(x.v)}">${_moPesoSinal(x.v)}</td></tr>`).join('')}</tbody></table>` : '<p class="mo-hint">Todas as centrais estão na faixa Bom.</p>'}</div>
      <div class="mp-cat-bloco"><h4 class="mp-tit">Maiores desvios</h4>${mats.length ? `<table class="mp-cats"><thead><tr><th>Material</th><th>Variação</th><th>Situação</th></tr></thead><tbody>${mats.map(p => `<tr><td>${_mpIco(p.nivel)} ${_moEsc(p.material)}<span class="mp-cat-sub">${_moEsc(p.central)}</span></td><td class="mono" style="color:${_mpCor(p.v)}">${_moPesoSinal(p.v)}</td><td>${p.it ? `<span style="color:${MURAL_STATUS[p.it.status]?.cor || 'inherit'}">${MURAL_STATUS[p.it.status]?.label || '—'}</span>` : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="mo-hint">Nenhum par fora da faixa.</p>'}</div>
    </div>
    <div class="mp-cat-bloco"><div class="mp-inv-cab"><h4 class="mp-tit">Tendência da Saúde <span class="mo-hint">mesma conta do Cockpit</span></h4>
      <div class="mp-modo" role="group" aria-label="Mensal ou semanal">${[['mes', 'Mensal'], ['sem', 'Semanal']].map(([k, r]) => `<button data-gr="${k}" onclick="muralCatTend(${i}, '${k}')">${r}</button>`).join('')}</div></div>
    <div id="mp-cat-tend"></div></div>`;
  openModal('mp-cat-ov');
  ov.querySelector('.modal').focus?.();
  _mpCatMetaPintar();
  muralCatTend(i, 'mes');
}

// Mensal: os 6 últimos meses FECHADOS (fotografia). O mês aberto fica fora: sem
// inventário ainda, saía com Saúde 100% e 0 itens fora (Hugo, 10/12/2026). Semanal:
// 8 semanas (quarta a terça, contagens das terças) — cada semana é um cálculo
// completo ao vivo, por isso só roda quando se pede.
async function muralCatTend(i, gr) {
  const box = document.getElementById('mp-cat-tend'); if (!box) return;
  document.querySelectorAll('#mp-cat-ov .mp-modo button').forEach(b => { const on = b.dataset.gr === gr; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  if (!window.ckCat) { box.innerHTML = '<p class="mo-hint">Tendência indisponível (Cockpit não carregado).</p>'; return; }
  const tk = _mp.catTk = (_mp.catTk || 0) + 1, ks = MP_CATS[i][1];
  box.innerHTML = '<p class="mo-hint">Calculando…</p>';
  try {
    let [pts, ms] = await Promise.all([window.ckCat.serie(ks, gr, gr === 'sem' ? 8 : 7, (k, n, r) => { if (tk === _mp.catTk) box.innerHTML = `<p class="mo-hint">Calculando ${r} (${k} de ${n})…</p>`; }), _mpCatMetas()]);
    if (tk !== _mp.catTk) return;
    if (gr === 'mes') pts = pts.filter(p => p.fech).slice(-6);
    if (!pts.length) { box.innerHTML = '<p class="mo-hint">Sem dados no intervalo.</p>'; return; }
    const m = ms[i];
    box.innerHTML = _mpCatTendSvg(pts, m) + `<table class="mp-cats"><thead><tr><th>${gr === 'sem' ? 'Semana' : 'Mês'}</th><th>Saúde mat.</th><th>Saúde cen.</th><th>Itens fora</th><th>Centrais fora</th><th>Variação</th>${gr === 'mes' ? '<th>Resolução</th>' : ''}</tr></thead><tbody>${pts.map(p =>
      `<tr><td>${p.rotL}</td><td class="mono"><b style="color:${MP_NIVEL_COR[_mpNivelScore(p.sm)]}">${p.sm}%</b></td><td class="mono"><b style="color:${MP_NIVEL_COR[_mpNivelScore(p.sc)]}">${p.sc}%</b></td><td class="mono">${p.fora} de ${p.n}</td><td class="mono">${p.ncFora} de ${p.nc}</td><td class="mono" style="color:${_mpCor(p.diff)}">${_moPesoSinal(p.diff)}</td>${gr === 'mes' ? `<td class="mono">${_mpResTxt(_mpResolucao(ks, new Set([p.comp])))}</td>` : ''}</tr>`).join('')}</tbody></table>`
      + (m ? `<p class="mo-hint">Meta de ${m.alvo}: materiais ${m.sm}% e centrais ${m.sc}% (média de ${m.base}, arredondada para cima). É referência: o ideal é ficar acima, com tratativas em dia.</p>` : '');
  } catch (err) {
    console.error('[Analítico] tendência da categoria:', err);
    if (tk === _mp.catTk) box.innerHTML = '<p class="mo-hint">Não foi possível calcular a tendência.</p>';
  }
}

function _mpCatTendSvg(pts, m) {
  const W = 760, H = 230, L = 36, R = 64, T = 22, B = 30, n = pts.length, f = (v) => v.toFixed(1), pad = 24;
  const vals = pts.flatMap(p => [p.sm, p.sc]).concat(m ? [m.sm, m.sc] : []);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 5) / 10) * 10), hi = 100;
  const x = (k) => L + pad + (n > 1 ? k * (W - L - R - 2 * pad) / (n - 1) : (W - L - R - 2 * pad) / 2), y = (v) => T + (hi - v) / (hi - lo || 1) * (H - T - B);
  const COR = { sm: 'var(--accent)', sc: '#a78bfa' }, ROT = { sm: 'materiais', sc: 'centrais' }, s = [];
  for (let v = lo; v <= hi; v += 10) s.push(`<line x1="${L}" x2="${W - R}" y1="${f(y(v))}" y2="${f(y(v))}" stroke="var(--border)"/><text x="${L - 8}" y="${f(y(v) + 4)}" text-anchor="end" class="mo-rx-ax">${v}</text>`);
  // Meta: tracejada, com o valor na ponta direita (rótulos afastados se as metas forem próximas).
  if (m) {
    const ym = { sm: y(m.sm), sc: y(m.sc) };
    if (Math.abs(ym.sm - ym.sc) < 13) { const c = (ym.sm + ym.sc) / 2, up = m.sm >= m.sc ? 'sm' : 'sc'; ym[up] = c - 7; ym[up === 'sm' ? 'sc' : 'sm'] = c + 7; }
    ['sm', 'sc'].forEach(k => s.push(`<line x1="${L}" x2="${W - R}" y1="${f(y(m[k]))}" y2="${f(y(m[k]))}" stroke="${COR[k]}" stroke-dasharray="5 4" opacity=".75"/><text x="${W - R + 6}" y="${f(ym[k] + 4)}" class="mo-rx-ax" style="fill:${COR[k]}">meta ${m[k]}</text>`));
  }
  ['sm', 'sc'].forEach(k => s.push(`<polyline points="${pts.map((p, j) => `${f(x(j))},${f(y(p[k]))}`).join(' ')}" fill="none" stroke="${COR[k]}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`));
  // Valores: o maior acima do ponto, o menor abaixo (iguais: um rótulo só) — não se sobrepõem.
  pts.forEach((p, j) => {
    const cx = f(x(j)), alto = p.sm >= p.sc ? 'sm' : 'sc', baixo = alto === 'sm' ? 'sc' : 'sm';
    ['sm', 'sc'].forEach(k => s.push(`<circle cx="${cx}" cy="${f(y(p[k]))}" r="4.5" fill="${COR[k]}" stroke="var(--bg2)" stroke-width="2"><title>${p.rotL} · Saúde ${ROT[k]} ${p[k]}%</title></circle>`));
    s.push(`<text x="${cx}" y="${f(y(p[alto]) - 10)}" text-anchor="middle" class="mo-rx-ax" style="fill:${COR[alto]};font-weight:600">${p[alto]}</text>`);
    if (p.sm !== p.sc) s.push(`<text x="${cx}" y="${f(y(p[baixo]) + 18)}" text-anchor="middle" class="mo-rx-ax" style="fill:${COR[baixo]};font-weight:600">${p[baixo]}</text>`);
    s.push(`<text x="${cx}" y="${H - 8}" text-anchor="middle" class="mo-rx-ax">${p.rot}</text>`);
  });
  return `<svg class="mp-cat-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tendência da Saúde de materiais e centrais da categoria">${s.join('')}</svg>
    <div class="mp-cat-leg"><span><i style="background:${COR.sm}"></i>Saúde materiais</span><span><i style="background:${COR.sc}"></i>Saúde centrais</span>${m ? '<span><i class="tr"></i>meta (referência)</span>' : ''}</div>`;
}

// ── Pendências (por central, sob demanda, com cache) ──────────────────────
// NF da PUZL sem entrada no SAP e OS da PUZL sem baixa no SAP: a mesma conta
// das "NFs/OS pendentes" da Micro (calcPendentesIntegracao), no período do Analítico.
function _mpCarimbo() {
  const P = muralPeriodo();
  return [_mo.gen, state.sap?.length, state.entradas?.length, state.saidas?.length, P ? localISODate(P.ini) + localISODate(P.fim) : ''].join('|');
}
function _mpConferirCaches() {
  const car = _mpCarimbo();
  if (car !== _mp.carimbo) { _mp.carimbo = car; _mp.pend.clear(); _mp.acum.clear(); _mp.serieMes.clear(); _mp.explic.clear(); _mp.cm.clear(); _mp.entPorCentral = null; }
}
function _mpPendCentral(central) {
  _mpConferirCaches();
  if (_mp.pend.has(central)) return _mp.pend.get(central);
  if (!_mp.entPorCentral) {
    _mp.entPorCentral = new Map();
    (state.entradas || []).forEach(e => {
      const c = e.centralCompra || e.centralDestino || '';
      if (!_mp.entPorCentral.has(c)) _mp.entPorCentral.set(c, []);
      _mp.entPorCentral.get(c).push(e);
    });
  }
  const P = muralPeriodo();
  const ini = P.ini, fim = new Date(P.fim); fim.setHours(23, 59, 59, 999);
  const sap = (getSapIndex().byCentral.get(central) || []).filter(r => { const d = parseDate(r.dtLanc); return d && d >= ini && d <= fim; });
  const r = calcPendentesIntegracao({ central, dtIni: ini, dtFim: fim, sapNoPeriodo: sap, entradasDaCentral: _mp.entPorCentral.get(central) || [] });
  _mp.pend.set(central, r);
  return r;
}

// ── Acumulado (inventários antes do período + o período), por par, com cache ──
// Guarda até MP_INV_MAX meses (o seletor de meses do inventário), mas o
// Acumulado continua sendo os últimos MURAL_RX_MESES inventários + o período.
const MP_INV_MAX = 12;
// Desempenho (Hugo, 10/12/2026): cada mês custa um cálculo completo por par, então
// só se calcula o que alguém pediu — os últimos MURAL_RX_MESES (Acumulado), os
// do seletor de meses e o mês clicado. Meses novos entram no cache sem refazer os antigos.
function _mpMesesNecessarios(todos = false) { // todos: o arquivo exportado leva os 12 meses do seletor
  const q = new Set(_mpInvMesesDisp().slice(todos ? 0 : -MURAL_RX_MESES).map(m => m.chave));
  _mpInvSel().forEach(c => { if (c !== 'mes') q.add(c); });
  if (_mp.mes && _mp.mes !== 'mes') q.add(_mp.mes);
  return q;
}
function _mpAcumPar(p, todos = false) {
  const k = _mpChave(p.central, p.material);
  let e = _mp.acum.get(k);
  const faltam = [..._mpMesesNecessarios(todos)].filter(c => !e?.meses.some(m => m.chave === c));
  if (!e || faltam.length) {
    const novos = _muralRxMeses(p.central, p.material, p.catKey, false, MP_INV_MAX, new Set(faltam)).map(m => ({ chave: m.chave, rot: m.rot, v: m.v }));
    const meses = [...(e?.meses || []), ...novos].sort((a, b) => a.chave.localeCompare(b.chave));
    const fech = meses.slice(-MURAL_RX_MESES).filter(m => m.v != null);
    _mp.acum.set(k, e = { v: fech.reduce((t, m) => t + m.v, 0), n: fech.length, meses });
  }
  return { v: e.v + p.v, n: e.n, meses: e.meses };
}

// Justificativas Operacionais (Visão Inventário) de um mês, só dos pares do
// escopo: chave 'AAAA-MM|||central|||material' em state.invJustificativas.
function _mpJustificativas(mesKey, ps) {
  const pares = new Set(ps.map(p => p.central + '|||' + p.material)), pre = mesKey + '|||';
  return (state.invJustificativas || []).filter(r => r && r.k && r.k.startsWith(pre) && pares.has(r.k.slice(pre.length)) && (r.op || r.fiscal))
    .map(r => { const [, central, material] = r.k.split('|||'); return { central, material, texto: String(r.op || r.fiscal), doc: r.documentoSap || '' }; });
}

// ── Inventário a inventário do escopo (Hugo, 10/11/2026) ──────────────────
// Linha da variação LÍQUIDA por inventário: soma, mês a mês, da variação de
// inventário de todos os pares da regional/central (mesma conta do gráfico
// de barras do Raio-X) + o período do Analítico (tracejado). Sai do cache do
// acumulado, então não custa cálculo a mais. Desenhado na largura real.
// opts.meses: Set das chaves 'AAAA-MM' (+ 'mes' = o período) a mostrar; sem
// ele, os últimos MURAL_RX_MESES inventários + o período. opts.sep: modo
// Separado da regional — em cada mês uma barra por central, lado a lado.
function _mpInvHtml(ps, larg, opts = {}) {
  const P = muralPeriodo();
  const meses = new Map(), soma = (x, central, nome, v) => {
    x.v += v; x.n++; if (v < 0) x.des += v; else x.sob += v;
    x.pares.push({ nome, v });
    const c = x.porC.get(central) || { v: 0, n: 0 }; c.v += v; c.n++; x.porC.set(central, c);
  };
  ps.forEach(p => {
    const a = _mp.acum.get(_mpChave(p.central, p.material));
    (a?.meses || []).forEach(m => {
      if (!meses.has(m.chave)) meses.set(m.chave, { chave: m.chave, rot: m.rot, v: 0, n: 0, des: 0, sob: 0, pares: [], porC: new Map() });
      if (m.v != null) soma(meses.get(m.chave), p.central, `${p.material} · ${p.central}`, m.v);
    });
  });
  const ab = { chave: 'mes', rot: `${fmtPtDate(P.ini).slice(0, 5)}–${fmtPtDate(P.fim).slice(0, 5)}`, v: 0, n: 0, des: 0, sob: 0, pares: [], porC: new Map(), aberto: true };
  ps.forEach(p => soma(ab, p.central, `${p.material} · ${p.central}`, p.v));
  const chaves = [...meses.keys()].sort();
  const sel = opts.meses || new Set([...chaves.slice(-MURAL_RX_MESES), 'mes']);
  const pts = [...chaves.filter(k => sel.has(k)).map(k => meses.get(k)), ...(sel.has('mes') ? [ab] : [])];
  const comV = pts.filter(x => x.n);
  if (!comV.length) return '<p class="mo-hint">Nenhum inventário nos meses escolhidos.</p>';
  // Separado: as centrais na ordem do peso nos meses mostrados; cor fixa por central.
  const sep = !!opts.sep, pesoC = new Map();
  if (sep) comV.forEach(p => p.porC.forEach((c, nome) => pesoC.set(nome, (pesoC.get(nome) || 0) + Math.abs(c.v))));
  const centrais = [...pesoC.keys()].sort((a, b) => pesoC.get(b) - pesoC.get(a));
  const corC = new Map(centrais.map((c, i) => [c, MP_PALETA[i % MP_PALETA.length]]));

  // Barras (Hugo, 18/11/2026): uma coluna por inventário + o período; a barra
  // sai do zero — desfalque vermelho para baixo, sobra âmbar para cima; o
  // período (ainda aberto) mais claro e com contorno tracejado. O balão abre
  // na coluna inteira (retângulo transparente com a classe mo-rx-pt).
  // Nunca menor que 560 px: abaixo disso os rótulos dos meses se atropelam;
  // em tela estreita (celular) o gráfico rola na horizontal (.mp-inv).
  const W = Math.max(560, Math.round(larg)), H = 230, L = 96, R = 24, T = 26, B = 40, f = (v) => v.toFixed(1);
  const vals = sep ? comV.flatMap(p => [...p.porC.values()].map(c => c.v)) : comV.map(x => x.v);
  const mn = Math.min(0, ...vals), mxv = Math.max(0, ...vals), pad = (mxv - mn || 1) * 0.12;
  const y = (v) => T + (mxv + pad - v) / (mxv - mn + 2 * pad) * (H - T - B);
  const slot = (W - L - R) / pts.length, bw = Math.min(slot * 0.46, 72), y0 = y(0);
  const x = (i) => L + (i + 0.5) * slot;
  const svg = [];
  // Eixo: máximo, zero e mínimo (pula rótulo a menos de 14 px de outro).
  const ticks = []; [mxv, 0, mn].forEach(v => { if (!ticks.some(t => Math.abs(y(t) - y(v)) < 14)) ticks.push(v); });
  ticks.forEach(v => svg.push(`<text x="${L - 10}" y="${f(y(v) + 4)}" text-anchor="end" class="mo-rx-ax">${_moPesoSinal(v)}</text>`));
  svg.push(`<line x1="${L}" x2="${W - R}" y1="${f(y0)}" y2="${f(y0)}" stroke="var(--border3)"/>`);
  pts.forEach((p, i) => {
    svg.push(`<text x="${f(x(i))}" y="${H - 20}" text-anchor="middle" class="mo-rx-ax" style="fill:var(--text2)">${_moEsc(p.rot)}</text>`,
      `<text x="${f(x(i))}" y="${H - 6}" text-anchor="middle" class="mo-rx-ax">${p.aberto ? 'período' : p.n ? (slot < 84 ? 'inv.' : 'inventário') : 'sem inv.'}</text>`); // coluna estreita: "inv." não atropela o vizinho
    if (!p.n) return;
    const c = _moRxHex(p.v), top = [...p.pares].sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 3);
    const aberto = p.aberto ? ` fill-opacity=".35" stroke-width="1.5" stroke-dasharray="4 3"` : '';
    let grade, extra;
    if (sep) {
      // Uma barra por central (na cor dela), lado a lado dentro da coluna.
      const larg = Math.min(slot * 0.82, 26 * centrais.length), bwC = larg / centrais.length;
      centrais.forEach((nome, j) => {
        const cc = p.porC.get(nome);
        if (!cc) return;
        const topo = Math.min(y(cc.v), y0), alt = Math.max(Math.abs(y(cc.v) - y0), 1.5), cor = corC.get(nome);
        svg.push(`<rect x="${f(x(i) - larg / 2 + j * bwC + bwC * 0.08)}" y="${f(topo)}" width="${f(bwC * 0.84)}" height="${f(alt)}" rx="2" fill="${cor}"${aberto ? aberto + ` stroke="${cor}"` : ''} style="pointer-events:none"/>`);
      });
      grade = centrais.filter(nome => p.porC.has(nome)).sort((a, b) => Math.abs(p.porC.get(b).v) - Math.abs(p.porC.get(a).v))
        .map(nome => _moRxLinha(`<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${corC.get(nome)};margin-right:7px;vertical-align:-1px"></span>${_moEsc(nome)}`, _moKg(p.porC.get(nome).v), _moRxHex(p.porC.get(nome).v))).join('')
        + _moRxLinha('<b style="color:var(--text)">Total</b>', _moKg(p.v), c);
      extra = '';
    } else {
      grade = _moRxLinha('Variação líquida', _moKg(p.v), c) + _moRxLinha('Desfalques', _moKg(p.des), '#f43f5e')
        + _moRxLinha('Sobras', _moKg(p.sob), '#f59e0b') + _moRxLinha(p.aberto ? 'Pares' : 'Pares com inventário', `${p.n} de ${ps.length}`);
      extra = `<div style="margin-top:10px;font-size:12.5px;color:var(--text2)">Os que mais pesam:</div>` + top.map(t =>
        `<div style="display:flex;gap:10px;font-size:12.5px;margin-top:3px"><span style="color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${_moEsc(t.nome)}</span><span style="margin-left:auto;font-family:var(--mono);color:${_moRxHex(t.v)}">${_moKg(t.v)}</span></div>`).join('');
      const ly = p.v < 0 ? y(p.v) + 15 : y(p.v) - 7, topo = Math.min(y(p.v), y0), alt = Math.max(Math.abs(y(p.v) - y0), 1.5);
      svg.push(`<rect x="${f(x(i) - bw / 2)}" y="${f(topo)}" width="${f(bw)}" height="${f(alt)}" rx="3" fill="${c}"${aberto ? aberto + ` stroke="${c}"` : ''} style="pointer-events:none"/>`,
        `<text x="${f(x(i))}" y="${f(ly)}" text-anchor="middle" class="mo-rx-ax" style="fill:${c};font-weight:600;pointer-events:none">${_moPesoSinal(p.v)}</text>`);
    }
    // Regional e central: clicar na coluna filtra o painel naquele mês (_mp.mes).
    if (opts.abrir) extra += '<div style="margin-top:10px;font-size:12.5px;color:var(--text2)">Clique para ver o painel só deste mês</div>';
    const tip = _moRxTip(c, `${p.rot}${p.aberto ? ' · período do Analítico' : ''}`, '', grade, extra);
    const colX = f(x(i) - slot / 2), colY = T - 8, colW = f(slot), colH = H - B - T + 8;
    if (opts.abrir && _mp.mes === p.chave) svg.unshift(`<rect x="${colX}" y="${colY}" width="${colW}" height="${colH}" rx="6" fill="var(--accent)" fill-opacity=".1" stroke="var(--accent)" stroke-width="1.5" style="pointer-events:none"/>`);
    svg.push(`<rect class="mo-rx-pt" x="${colX}" y="${colY}" width="${colW}" height="${colH}" rx="6" data-tip="${tip}" data-col="${c}"${opts.abrir ? ` onclick="muralPainelMes('${p.chave}')" style="cursor:pointer"` : ''}/>`);
    // Ponto das Justificativas Operacionais do mês (Visão Inventário), do
    // lado oposto ao da barra, junto do zero; balão com o texto de cada uma.
    const js = p.aberto ? [] : _mpJustificativas(p.chave, ps);
    if (js.length) {
      const jy = p.v < 0 ? y0 - 12 : y0 + 12, MAX = 8;
      const lista = js.slice(0, MAX).map(j => `<div style="margin-top:9px;font-size:12.5px;line-height:1.4"><b style="color:var(--text)">${_moEsc(j.central)} · ${_moEsc(j.material)}</b>${j.doc ? `<span style="color:var(--text3);font-family:var(--mono);font-size:11.5px"> · doc ${_moEsc(j.doc)}</span>` : ''}<div style="color:var(--text2);white-space:normal">${_moEsc(j.texto.length > 220 ? j.texto.slice(0, 220) + '…' : j.texto)}</div></div>`).join('')
        + (js.length > MAX ? `<div style="margin-top:8px;font-size:12.5px;color:var(--text3)">+ ${js.length - MAX} justificativa${js.length - MAX === 1 ? '' : 's'} na Visão Inventário</div>` : '');
      const jtip = _moRxTip('#60a5fa', `Justificativas · ${p.rot}`, String(js.length), '', lista);
      svg.push(`<circle class="mo-rx-pt mp-just" cx="${f(x(i))}" cy="${f(jy)}" r="5.5" fill="#60a5fa" stroke="var(--bg2)" stroke-width="2" data-tip="${jtip}" data-col="#60a5fa"><title>${js.length} justificativa${js.length === 1 ? '' : 's'}</title></circle>`);
    }
  });
  const leg = sep ? `<div class="mp-inv-leg">${centrais.map(nome => `<span><i style="background:${corC.get(nome)}"></i>${_moEsc(nome)}</span>`).join('')}</div>` : '';
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Variação mês a mês, em barras${sep ? ' por central' : ''}" style="display:block;overflow:visible">${svg.join('')}</svg>${leg}`;
}

// ── Regional (Hugo, 18/11/2026: layout "Regional 3" do quadro de layouts) ──
// Resumo em 3 colunas (Saúde · Tendência · Piores variações), filtro de
// criticidade dos materiais (vários níveis; vazio = todos) que muda o gráfico
// de inventários e os cartões, e um cartão por central (pior Saúde primeiro)
// com a tendência inventário a inventário — Única (a soma) ou Separada (uma
// linha por material) — e os materiais agrupados por nível.
const MP_NIVEIS = [['critico', 'CRÍTICO'], ['urgente', 'URGENTE'], ['atencao', 'ATENÇÃO'], ['bom', 'BOM']];
const MP_NIVEL_NOME = { critico: 'CRÍTICO', urgente: 'URGENTE', atencao: 'ATENÇÃO', bom: 'SAUDÁVEL' };
const MP_PALETA = ['#60a5fa', '#f472b6', '#a78bfa', '#2dd4bf', '#fbbf24', '#fb7185', '#38bdf8', '#fb923c', '#c084fc', '#4ade80', '#e879f9', '#94a3b8'];
_mp.niv = new Set();
_mp.tendModo = (() => { try { return localStorage.getItem('mural.tendModo') || 'unico'; } catch (_) { return 'unico'; } })();
function muralPainelNivel(l) {
  if (!l) _mp.niv.clear(); else if (_mp.niv.has(l)) _mp.niv.delete(l); else _mp.niv.add(l);
  _mpCentraisRedesenhar();
}
function muralPainelTendModo(m) {
  _mp.tendModo = m;
  try { localStorage.setItem('mural.tendModo', m); } catch (_) { /* sem storage */ }
  _mpCentraisRedesenhar();
}
const _mpNivFiltro = (ps) => _mp.niv.size ? ps.filter(p => _mp.niv.has(p.nivel)) : ps;

// Mês clicado na "Variação mês a mês" da regional/central (Hugo, 10/12/2026):
// o painel (resumo, saúde, cartões das centrais, ações) passa a mostrar os pares
// com a variação daquele inventário; clicar de novo, ou no período, volta.
// Giro e cobertura e Tratativas seguem no período do Analítico.
// ponytail: monta os meses na hora (_mpAcumPar, com cache) se o cache ainda não
// os tem — só pesa na 1ª vez, em escopo grande; mover pro assíncrono se travar.
_mp.mes = null;
// 'mes' = o período em aberto do Analítico (Hugo, 11/12/2026): a coluna dele também abre a tendência.
const _mpMesRot = (k) => { if (k === 'mes') { const P = muralPeriodo(); return `${fmtPtDate(P.ini).slice(0, 5)}–${fmtPtDate(P.fim).slice(0, 5)}`; } const [a, m] = k.split('-').map(Number); return new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '/' + String(a).slice(2); };
function _mpParesMes(ps) {
  if (!_mp.mes || !ps.length) return ps;
  if (_mp.mes === 'mes') return ps.slice(); // período: todos os pares, com a variação atual (cópia: _mpDepois reconhece o mês aberto por base !== ps)
  _mpConferirCaches();
  const th = getHealthThresholds(), out = [];
  ps.forEach(p => {
    const m = _mpAcumPar(p).meses.find(x => x.chave === _mp.mes);
    if (!m || m.v == null) return; // sem inventário no mês: fora da conta
    const nv = classifyVariation(Math.abs(m.v), p.catKey, th);
    out.push({ ...p, v: m.v, rs: _r1(m.v * (window.__anPares?.get(_mpChave(p.central, p.material))?.custoMed || 0)),
      nivel: nv === 'sem_cadastro' ? p.nivel : nv, it: null, fx: null, sl: null });
  });
  if (!out.length) { // nenhum par com inventário nesse mês (ex.: período novo): volta ao período
    _mp.mes = null;
    if (typeof toast === 'function') toast('Sem inventário neste mês para esta seleção.', 'error');
    return ps;
  }
  return out;
}
function muralPainelMes(k) {
  _mp.mes = (!k || _mp.mes === k) ? null : k; // sem k: volta às barras
  if (typeof _hideTip === 'function') _hideTip();
  muralRender();
}
// Título da seção do gráfico: com mês escolhido, diz qual e como voltar.
const _mpInvTit = (ps) => `Variação mês a mês <span class="mo-hint">${_mp.mes ? `${_mpMesRot(_mp.mes)} · ${ps.length} pares com inventário · <button type="button" class="mo-link" onclick="muralPainelMes()">voltar ao período</button>` : `soma líquida dos ${ps.length} pares`}</span>`;

// Sub-abas da regional e da central, como no Raio-X do material (Hugo,
// 10/12/2026): Analítico, Giro e cobertura (central e material) e Tratativas. Todos os
// painéis ficam no HTML (só um aparece), então os blocos assíncronos (#mp-cm,
// #mp-giro, #mp-tl…) continuam achando o seu lugar.
const MP_SUB_ROT = { analitico: 'Analítico', giro: 'Giro e cobertura', trat: 'Tratativas' };
_mp.sub = 'analitico';
function _mpSubAbasHtml(paineis) { // paineis: [[chave, html], …]
  const aba = paineis.some(p => p[0] === _mp.sub) ? _mp.sub : paineis[0][0];
  return `<div class="mp-subtabs" role="tablist">${paineis.map(([k]) => `<button class="mp-subtab${aba === k ? ' on' : ''}" data-aba="${k}" role="tab" onclick="muralPainelSubAba('${k}')">${MP_SUB_ROT[k]}</button>`).join('')}</div>
    <div class="mp-subpanes" data-aba="${aba}">${paineis.map(([k, h]) => `<div class="mp-subpane" data-aba="${k}">${h}</div>`).join('')}</div>`;
}
function muralPainelSubAba(k) {
  _mp.sub = k;
  if (k === 'giro' && typeof _mpGiroCalcular === 'function') _mpGiroCalcular(); // o HTML exportado não tem o cálculo
  document.querySelector('.mp-subpanes')?.setAttribute('data-aba', k);
  document.querySelectorAll('.mp-subtab').forEach(b => b.classList.toggle('on', b.dataset.aba === k));
  _mpGraficos(true); // o que foi desenhado escondido saiu sem largura
}

// Seletor de meses e Único/Separado do inventário da regional (Hugo,
// 18/11/2026): até MP_INV_MAX meses fechados + o período; padrão = os últimos
// MURAL_RX_MESES + o período. Os meses valem também para a tendência dos
// cartões. Trocar só redesenha os gráficos (o painel não é refeito).
_mp.invSel = null;
_mp.invModo = (() => { try { return localStorage.getItem('mural.invModo') || 'unico'; } catch (_) { return 'unico'; } })();
function _mpInvMesesDisp() {
  const P = muralPeriodo();
  return Array.from({ length: MP_INV_MAX }, (_, i) => {
    const d = new Date(P.ini.getFullYear(), P.ini.getMonth() - MP_INV_MAX + i, 1);
    return { chave: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      rot: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '/' + String(d.getFullYear()).slice(2) };
  });
}
const _mpInvSel = () => _mp.invSel || new Set([..._mpInvMesesDisp().slice(-MURAL_RX_MESES).map(m => m.chave), 'mes']);
// Meses valem na regional, central e material; Único/Separado só na regional.
// abrir: clicar na coluna do mês filtra o painel da regional/central/material naquele mês.
const _mpInvOpts = (s) => (s.tipo === 'regional' ? { meses: _mpInvSel(), sep: _mp.invModo === 'separado', abrir: true } : s.tipo === 'central' ? { meses: _mpInvSel(), abrir: true } : s.tipo === 'material' ? { meses: _mpInvSel(), abrir: true } : {});
function _mpInvCtlHtml(aberto = false, modo = true) {
  const sel = _mpInvSel(), disp = _mpInvMesesDisp(), n = disp.filter(m => sel.has(m.chave)).length;
  const bt = (k, rot) => `<button class="mp-mes${sel.has(k) ? ' on' : ''}" onclick="muralInvMes('${k}')" aria-pressed="${sel.has(k)}">${rot}</button>`;
  return `<details class="mp-meses"${aberto ? ' open' : ''}><summary class="btn btn-sm" title="Meses exibidos nos gráficos e na tendência dos cartões"><i class="ti ti-calendar-month"></i>${n} ${n === 1 ? 'mês' : 'meses'}${sel.has('mes') ? ' + período' : ''}<i class="ti ti-chevron-down"></i></summary>
      <div class="mp-meses-pop"><div class="mp-meses-at"><span class="mo-hint">Últimos</span>${[3, 6, 12].map(k => `<button class="mp-mes" onclick="muralInvAtalho(${k})">${k}</button>`).join('')}</div>
        <div class="mp-meses-grade">${disp.map(m => bt(m.chave, m.rot)).join('')}${bt('mes', 'Período')}</div></div></details>
    ${modo ? `<div class="mp-modo" role="group" aria-label="Barras do inventário">${[['unico', 'Único'], ['separado', 'Separado']]
      .map(([k, r]) => `<button class="${_mp.invModo === k ? 'on' : ''}" onclick="muralInvModo('${k}')" aria-pressed="${_mp.invModo === k}">${r}</button>`).join('')}</div>` : ''}
    ${_mp.mes ? `<div class="mp-modo" role="group" aria-label="Diário ou semanal">${_mpMesGranBtns()}</div>` : ''}`;
}
function muralInvMes(k) {
  const s = new Set(_mpInvSel());
  if (s.has(k)) s.delete(k); else s.add(k);
  _mp.invSel = s; _mpInvRedesenhar(true, true);
}
function muralInvAtalho(n) { _mp.invSel = new Set([..._mpInvMesesDisp().slice(-n).map(m => m.chave), 'mes']); _mpInvRedesenhar(true, true); }
function muralInvModo(m) {
  _mp.invModo = m;
  try { localStorage.setItem('mural.invModo', m); } catch (_) { /* sem storage */ }
  _mpInvRedesenhar(false);
}
// novos: meses marcados que ainda não estão no cache — calcula-os atrás de um
// skeleton (o gráfico não some nem pisca com texto).
function _mpInvRedesenhar(aberto, novos = false) {
  const noModal = typeof _muralRxModalBody === 'function' && _muralRxModalBody(); // Raio-X no modal da Micro
  if (_mp.sel.tipo === 'item' || noModal) { // inventário do Raio-X do material: refaz o Raio-X
    if (_mo.rx?.periodo === 'invs') { _mo.rx.manterScroll = true; muralRaioX(_mo.rx.central, _mo.rx.mat, 'invs'); if (aberto) document.querySelector(noModal ? '.mo-rx-modal .mp-meses' : '#mp-rx .mp-meses')?.setAttribute('open', ''); }
    return;
  }
  const ctl = document.getElementById('mp-inv-ctl');
  if (ctl) ctl.innerHTML = _mpInvCtlHtml(aberto, _mp._esc?.s.tipo === 'regional');
  const inv = document.getElementById('mp-inv');
  if (!novos || !inv || typeof _mpAcumPar !== 'function') { _mpGraficos(true); return; } // (o arquivo exportado já leva todos os meses)
  inv.innerHTML = MP_INV_SKEL;
  const gen = _mp.gGen = (_mp.gGen || 0) + 1;
  setTimeout(() => { if (gen !== _mp.gGen) return; (_mp._esc?.base || _mp._esc?.ps || []).forEach(p => _mpAcumPar(p)); _mpGraficos(true); }, 0);
}
// Gráfico de inventário + tendência dos cartões (depois que o acumulado
// trouxe os meses de cada par: _mp._esc, gravado em _mpDepois).
// forcar: opções mudaram; sem ele, o gráfico já desenhado na mesma largura fica como está.
function _mpGraficos(forcar) {
  const e = _mp._esc;
  if (!e) return;
  const b = e.base || e.ps; // os gráficos mostram todos os meses: sempre os pares do período
  const inv = document.getElementById('mp-inv');
  if (inv && _mp.mes && ['regional', 'central', 'material'].includes(e.s.tipo)) { // mês clicado: o gráfico vira a tendência do mês
    if (_mp._mesPronto) _mpTendMesPintar();
  } else if (inv) {
    const w = Math.round(inv.clientWidth);
    if (w) _mp._invW = w;
    if (forcar || inv.dataset.w === undefined || Math.abs(+inv.dataset.w - w) > 2) { inv.innerHTML = _mpInvHtml(b, inv.clientWidth, _mpInvOpts(e.s)); inv.dataset.w = w; }
  }
  const cm = document.getElementById('mp-cm');
  if (cm && _mp._cm && !cm._meses) cm.innerHTML = _mpCmHtml(_mp._cm, cm.clientWidth, _mpCmMeses(e.s), b); // _meses: está no dia a dia, não desfaz
  document.querySelectorAll('.mp-ccs .mp-cc-tend[data-c]').forEach(el => {
    const cps = b.filter(p => p.central === el.dataset.c);
    el.innerHTML = _mpCartaoTendHtml(cps, _mpNivFiltro(cps), el.clientWidth);
  });
}
// Skeleton do gráfico de inventário (altura = a do gráfico, 230 px).
const MP_INV_SKEL = '<div class="mp-sk" style="height:230px" aria-label="Calculando os inventários"></div>';
// Bloco #mp-inv já na renderização do painel: se os meses de todos os pares estão
// no cache e a largura é conhecida, o gráfico sai pronto (sem piscar); senão, skeleton.
function _mpInvBloco(base, s) {
  _mpConferirCaches();
  const w = _mp._invW, q = _mpMesesNecessarios();
  const pronto = !_mp.mes && w && base.length && base.every(p => { const e = _mp.acum.get(_mpChave(p.central, p.material)); return e && [...q].every(c => e.meses.some(m => m.chave === c)); });
  return pronto ? `<div id="mp-inv" class="mp-inv" data-w="${w}">${_mpInvHtml(base, w, _mpInvOpts(s))}</div>` : `<div id="mp-inv" class="mp-inv">${MP_INV_SKEL}</div>`;
}
const _mpNivTexto = () => MP_NIVEIS.filter(([l]) => _mp.niv.has(l)).map(([, r]) => r.toLowerCase()).join(' + ');
// Custo da variação (R$) ao lado do kg; sem custo cadastrado não mostra "R$ 0" (Hugo, 08/12/2026).
const _mpRs = (rs, sep = '') => (Math.abs(rs) > 0.5 ? `<small class="mo-hint mono mp-rs">${sep}${_moRs(rs)}</small>` : '');
const _mpRsSoma = (ps) => ps.reduce((t, p) => t + (p.rs || 0), 0);
const _mpCurto =(v) => Math.abs(v) >= 10000 ? (v < 0 ? '−' : v > 0 ? '+' : '') + Math.round(Math.abs(v) / 1000).toLocaleString('pt-BR') + ' t' : _moPesoSinal(v);

// Resumo em 3 colunas, o mesmo na regional e na central (Hugo, 08/12/2026);
// na central as piores variações são só por material.
function _mpResumoHtml(ps, nivel) {
  const v = ps.reduce((t, p) => t + p.v, 0), reg = nivel === 'regional', mat = nivel === 'material';
  const top = [...ps].sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 5), max = Math.max(1, ...top.map(p => Math.abs(p.v)));
  return `<div class="mp-card mp-resumo">
    <div class="mp-res-col mp-res-saude"><h4 class="mp-res-tit">Saúde ${mat ? 'do' : 'da'} ${nivel}</h4>${_mpDonutCaixa('mp-mats')}</div>
    <div class="mp-res-col mp-res-tend"><h4 class="mp-res-tit">Tendência</h4>
      <div><span class="mo-hint">${_mp.mes ? 'Variação em ' + _mpMesRot(_mp.mes) : 'Variação do período analisado'}</span><b class="mp-big" style="color:${_mpCor(v)}">${_moPesoSinal(v)}</b>${_mpRs(_mpRsSoma(ps))}</div>
      ${_mp.mes ? '' : '<div id="mp-acum"><span class="mo-hint">Acumulado</span><b class="mp-big mo-hint">calculando…</b></div>'}
      <div class="mp-saude-tend" id="mp-tend"><div class="mp-sk" style="height:88px" aria-label="Calculando a tendência"></div></div></div>
    <div class="mp-res-col mp-res-top"><h4 class="mp-res-tit">${mat ? 'Piores centrais' : 'Top 5 piores variações'}</h4>${top.map(p => `<button class="mp-res-var" ${_mpLinhaAttrs('item', p)}>
      <span class="mp-res-var-l"><span>${reg ? `<b>${_moEsc(p.central)}</b> · ${_moEsc(p.material)}` : `<b>${_moEsc(mat ? p.central : p.material)}</b>`}</span><span class="mono" style="color:${_mpCor(p.v)}">${_moPesoSinal(p.v)}${_mpRs(p.rs, ' · ')}</span></span>
      <span class="mp-res-barra"><i style="width:${(Math.abs(p.v) / max * 100).toFixed(1)}%;background:${_mpCor(p.v)}"></i></span></button>`).join('') || '<p class="mo-hint">Sem variação no período.</p>'}</div>
  </div>`;
}

function _mpRegionalHtml(ps, base) { // ps = pares do painel (do mês, se escolhido); base = os do período
  const resumo = _mpResumoHtml(ps, 'regional');
  const inv = `<div class="mp-card"><div class="mp-inv-cab"><h4 class="mp-tit">${_mpInvTit(ps)}</h4>
      <div id="mp-inv-ctl" class="mp-inv-ctl">${_mpInvCtlHtml()}</div></div>
    ${_mpInvBloco(base, _mp.sel)}</div>`;
  // Pendências saíram da regional (ficam na central, material e Geral); no
  // lugar, "Ações por criticidade" dentro da seção das centrais (Hugo, 18/11/2026).
  // Sub-abas Analítico, Giro e cobertura e Tratativas (o relatório exportado fica sem a de Giro).
  return _mpSubAbasHtml([['analitico', `${resumo}${inv}<div id="mp-centrais" class="mp-centrais">${_mpCentraisHtml(ps)}</div>`], ['giro', _mpHistGiroHtml()], ['trat', _mpTlHtml()]]);
}

// Ações por criticidade: um card por nível marcado no filtro (sem filtro:
// Crítico, Urgente e Atenção). As ações são as das Configurações → Ações de
// Relatório (state.acoesRelatorio: por categoria + nível), resolvidas como no
// relatório da Micro (_resolverAcoesParaMaterial, relatorio.js); materiais que
// caem na mesma regra dividem o mesmo bloco (Hugo, 18/11/2026).
function _mpAcoesNivelHtml(ps) {
  const niveis = MP_NIVEIS.filter(([l]) => (_mp.niv.size ? _mp.niv.has(l) : l !== 'bom'));
  const catNome = (k) => (typeof _REL_CAT_NOMES !== 'undefined' && _REL_CAT_NOMES[k]) || 'Sem cadastro';
  const resolver = (p, l) => (l === 'bom' || typeof _resolverAcoesParaMaterial !== 'function' ? null : _resolverAcoesParaMaterial(p.material, p.v, '', l, p.catKey, ''));
  return `<div class="mp-card mp-acoes"><h4 class="mp-tit">Ações por criticidade <span class="mo-hint">definidas em Configurações → Ações de Relatório</span></h4><div class="mp-acoes-grade">${niveis.map(([l, rot]) => {
    const ms = ps.filter(p => p.nivel === l), v = ms.reduce((t, p) => t + p.v, 0), nc = new Set(ms.map(p => p.central)).size;
    const grupos = new Map();
    ms.forEach(p => {
      const acoes = resolver(p, l), k = acoes || '';
      if (!grupos.has(k)) grupos.set(k, { acoes, cats: new Set(), n: 0 });
      const g = grupos.get(k); g.cats.add(catNome(p.catKey)); g.n++;
    });
    const blocos = [...grupos.values()].sort((a, b) => (b.acoes ? 1 : 0) - (a.acoes ? 1 : 0) || b.n - a.n).map(g => `<div class="mp-acao-g">
      <div class="mp-acao-cat"><b>${_moEsc([...g.cats].join(' · '))}</b><span class="mo-hint">${g.n} materia${g.n === 1 ? 'l' : 'is'}</span></div>
      ${g.acoes ? `<ul>${String(g.acoes).split(/[;|\n]/).map(a => a.trim().replace(/^[-•–]\s*/, '')).filter(Boolean).map(a => `<li>${_moEsc(a)}</li>`).join('')}</ul>`
        : `<p class="mo-hint">${l === 'bom' ? 'Dentro do esperado — sem ação necessária.' : 'Sem ação cadastrada para esta categoria e nível.'}</p>`}</div>`).join('');
    return `<div class="mp-acao" style="--c:${MP_NIVEL_COR[l]}"><div class="mp-acao-cab">${_mpIco(l)}<b>${rot}</b>
        <span class="mp-acao-nums"><span><b>${ms.length}</b> materia${ms.length === 1 ? 'l' : 'is'}</span><span><b>${nc}</b> centra${nc === 1 ? 'l' : 'is'}</span><span class="mono" style="color:${_mpCor(v)}">${_moPesoSinal(v)}</span></span></div>
      ${ms.length ? blocos : '<p class="mo-hint">Nenhum material neste nível.</p>'}</div>`;
  }).join('')}</div></div>`;
}

// Seção "Centrais da regional": título, Único/Separado da tendência, filtro de
// criticidade (vale só para os cartões) e os cartões. Redesenhada sozinha
// quando o filtro ou o modo mudam (também no HTML exportado).
function _mpCentraisHtml(ps) {
  const niv = `<div class="mp-niv" role="group" aria-label="Filtrar as centrais pela criticidade dos materiais"><span class="mo-hint">Criticidade dos materiais</span>
    <button class="mp-niv-b${_mp.niv.size ? '' : ' on'}" onclick="muralPainelNivel('')" aria-pressed="${!_mp.niv.size}">Todos</button>
    ${MP_NIVEIS.map(([l, rot]) => { const n = ps.filter(p => p.nivel === l).length, on = _mp.niv.has(l);
      return `<button class="mp-niv-b mp-niv-l${on ? ' on' : ''}" style="--c:${MP_NIVEL_COR[l]}" onclick="muralPainelNivel('${l}')" aria-pressed="${on}"${n || on ? '' : ' disabled'}>${_mpIco(l)}${n} ${rot}</button>`; }).join('')}</div>`;
  const cards = [..._mpAgrupar(ps, p => p.central)].map(([c, cps]) => ({ c, cps, fcps: _mpNivFiltro(cps), s: _mpSaudeCentral(cps) }))
    .filter(x => x.fcps.length).sort((a, b) => a.s.score - b.s.score);
  const modo = `<div class="mp-modo" role="group" aria-label="Linhas da tendência das centrais"><span class="mo-hint">Tendência</span>${[['unico', 'Único'], ['separado', 'Separado']]
    .map(([k, r]) => `<button class="${_mp.tendModo === k ? 'on' : ''}" onclick="muralPainelTendModo('${k}')" aria-pressed="${_mp.tendModo === k}">${r}</button>`).join('')}</div>`;
  return `<div class="mp-cc-sec"><h4 class="mp-tit">Centrais da regional <span class="mo-hint">${_mp.niv.size ? `só as centrais com materiais ${_mpNivTexto()} · ` : ''}pior saúde primeiro</span></h4>${modo}</div>
    ${niv}
    <div class="mp-ccs">${cards.map(x => _mpCartaoHtml(x.c, x.cps, x.fcps, x.s)).join('') || '<p class="mo-hint">Nenhuma central com materiais nesse nível.</p>'}</div>
    ${_mpAcoesNivelHtml(ps)}`;
}
// Redesenha só a seção das centrais (e as tendências dos cartões, se o
// acumulado já trouxe os meses); sem ela na tela, refaz o painel.
function _mpCentraisRedesenhar() {
  const el = document.getElementById('mp-centrais');
  if (!el || !_mp._esc) { muralRender(); return; }
  el.innerHTML = _mpCentraisHtml(_mp._esc.ps);
  _mpGraficos();
  if (typeof _mpPintar === 'function') _mpPintar(); // não vai no HTML exportado
}

// Grupos de nível do cartão e as linhas do modo Separado — mesma ordem e
// cores na lista e no gráfico. Sem filtro, o Bom fica resumido (uma linha só).
function _mpCartaoGrupos(fcps) {
  const linhas = [], nova = (nome, ps) => { const sw = MP_PALETA[linhas.length % MP_PALETA.length]; linhas.push({ nome, ps, sw }); return sw; };
  const grupos = MP_NIVEIS.map(([l, rot]) => {
    const ms = fcps.filter(p => p.nivel === l).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    if (!ms.length) return null;
    const resumir = l === 'bom' && !_mp.niv.size;
    const sw = resumir ? nova(`Bom · ${ms.length} materiais`, ms) : null;
    return { l, rot, ms, sw, itens: resumir ? [] : ms.map(p => ({ p, sw: nova(p.material, [p]) })) };
  }).filter(Boolean);
  return { grupos, linhas };
}

function _mpCartaoHtml(c, cps, fcps, s) {
  const v = fcps.reduce((t, p) => t + p.v, 0), sep = _mp.tendModo === 'separado';
  const sw = (cor) => sep ? `<i class="mp-sw" style="background:${cor}"></i>` : '';
  const { grupos } = _mpCartaoGrupos(fcps);
  return `<article class="mp-cc">
    <button class="mp-cc-cab" ${_mpLinhaAttrs('central', { regional: cps[0].regional, central: c })} title="Abrir a central">${_mpIco(s.nivel)}<b>${_moEsc(c)}</b>
      <span class="mp-cc-saude" style="color:${MP_NIVEL_COR[s.nivel]}"><b>${s.score}%</b><small>${MP_NIVEL_NOME[s.nivel]}</small></span></button>
    <span class="mp-cc-barra"><i style="width:${s.score}%;background:${MP_NIVEL_COR[s.nivel]}"></i></span>
    <div class="mp-cc-v"><span class="mo-hint">${v < 0 ? 'Desfalque' : 'Sobra'}${_mp.niv.size ? ` · ${_mpNivTexto()}` : ''}</span><b style="color:${_mpCor(v)}">${_moPesoSinal(v)}</b>${_mpRs(_mpRsSoma(fcps))}</div>
    <div class="mp-cc-tend" data-c="${_moEsc(c)}"><div class="mp-sk" style="height:150px" aria-label="Calculando a tendência"></div></div>
    <div>${grupos.map(g => `<div class="mp-faixa" style="--c:${MP_NIVEL_COR[g.l]}">${_mpIco(g.l)}<b>${g.rot}</b>
        <span class="mono">${g.sw ? sw(g.sw) : ''}${g.ms.length} · ${_moPesoSinal(g.ms.reduce((t, p) => t + p.v, 0))}</span></div>
      ${g.itens.length ? `<div class="mp-cc-itens">${g.itens.map(({ p, sw: cor }) => `<button class="mp-cc-it" ${_mpLinhaAttrs('item', p)}>${sw(cor)}<span>${_moEsc(p.material)}</span><span class="mono" style="color:${_mpCor(p.v)}">${_moPesoSinal(p.v)}</span></button>`).join('')}</div>` : ''}`).join('')}</div>
  </article>`;
}

// Tendência do cartão (depois do acumulado, que traz os inventários de cada
// par): soma, por inventário, dos pares listados + o período. Único = uma
// linha com pontos na cor da Saúde da central no mês; Separado = uma linha por
// material. Desenhada na largura real; balão por coluna (classe mp-ct-col).
function _mpCartaoTendHtml(cps, fcps, larg) {
  const th = getHealthThresholds(), rotM = new Map();
  const mm = new Map(cps.map(p => {
    const ms = _mp.acum.get(_mpChave(p.central, p.material))?.meses || [];
    ms.forEach(m => rotM.set(m.chave, m.rot));
    return [p, new Map(ms.map(m => [m.chave, m.v]))];
  }));
  // Os meses do seletor do inventário (e o período, se marcado); ult = índice
  // do período (-1 quando desmarcado).
  const sel = _mpInvSel(), ord = [...rotM.keys()].sort().filter(k => sel.has(k));
  const n = ord.length + (sel.has('mes') ? 1 : 0), ult = sel.has('mes') ? n - 1 : -1;
  // Valor de um grupo de pares no ponto i (null = ninguém com inventário no mês).
  const val = (ps, i) => {
    if (i === ult) return ps.reduce((t, p) => t + p.v, 0);
    let s = 0, k = 0;
    ps.forEach(p => { const x = mm.get(p).get(ord[i]); if (x != null) { s += x; k++; } });
    return k ? s : null;
  };
  const sep = _mp.tendModo === 'separado', { linhas } = _mpCartaoGrupos(fcps);
  const soma = Array.from({ length: n }, (_, i) => val(fcps, i));
  const series = sep ? linhas.map(ln => ({ ...ln, s: Array.from({ length: n }, (_, i) => val(ln.ps, i)) })) : [{ nome: 'Total', sw: 'var(--text2)', s: soma }];
  const saude = Array.from({ length: n }, (_, i) => {
    const ds = cps.map(p => ({ mat: p.material, catKey: p.catKey, diff: i === ult ? p.v : mm.get(p).get(ord[i]), semLanc: i === ult && !!p.sl })).filter(d => d.diff != null);
    if (!ds.length) return null;
    const r = muralSaude(ds, th);
    return { score: r.score, nivel: r.level === 'ok' ? 'bom' : r.level };
  });
  // Piorando/melhorando: o último ponto mostrado contra o anterior com valor.
  const comV = soma.filter(x => x != null), ant = comV.length > 1 ? comV[comV.length - 2] : null;
  const piora = ant != null && Math.abs(comV[comV.length - 1]) > Math.abs(ant);
  const cab = `<div class="mp-cc-tend-l"><span class="mo-hint">Tendência · mês a mês</span>${ant == null ? '' : `<b style="color:${piora ? 'var(--red)' : 'var(--green)'}">${piora ? '▼ piorando' : '▲ melhorando'}</b>`}</div>`;
  if (soma.filter(x => x != null).length < 2) return cab + '<p class="mo-hint">Sem inventários suficientes nesta central.</p>';

  const W = Math.max(240, Math.round(larg)), H = 118, L = 62, R = 10, T = 10, B = 22, f = (v) => v.toFixed(1);
  const vals = series.flatMap(x => x.s).filter(x => x != null), mn = Math.min(0, ...vals), mx = Math.max(0, ...vals), pad = (mx - mn || 1) * 0.1;
  const y = (v) => T + (mx + pad - v) / (mx - mn + 2 * pad) * (H - T - B), x = (i) => L + i * (W - L - R) / (n - 1), y0 = y(0);
  const svg = [`<line x1="${L}" x2="${W - R}" y1="${f(y0)}" y2="${f(y0)}" stroke="var(--border3)"/>`];
  [mx, 0, mn].filter((v, i, a) => a.indexOf(v) === i && (v === 0 || Math.abs(y(v) - y0) > 14))
    .forEach(v => svg.push(`<text x="${L - 8}" y="${f(y(v) + 4)}" text-anchor="end" class="mo-rx-ax" style="font-size:11px">${_mpCurto(v)}</text>`));
  series.forEach(ln => {
    const idx = ln.s.map((v, i) => (v == null ? -1 : i)).filter(i => i >= 0);
    idx.forEach((i, k) => {
      if (!k) return;
      const j = idx[k - 1];
      svg.push(`<line x1="${f(x(j))}" y1="${f(y(ln.s[j]))}" x2="${f(x(i))}" y2="${f(y(ln.s[i]))}" style="stroke:${ln.sw}" stroke-width="${sep ? 1.6 : 2}"${i === ult || i - j > 1 ? ' stroke-dasharray="4 3"' : ''}/>`);
    });
    idx.forEach(i => svg.push(sep
      ? `<circle cx="${f(x(i))}" cy="${f(y(ln.s[i]))}" r="${i === ult ? 3.5 : 2.5}" style="fill:${ln.sw};pointer-events:none"/>`
      : `<circle cx="${f(x(i))}" cy="${f(y(ln.s[i]))}" r="${i === ult ? 5.5 : 3.5}" style="fill:${saude[i] ? MP_NIVEL_COR[saude[i].nivel] : 'var(--text3)'};pointer-events:none"/>`));
  });
  const colW = (W - L - R) / (n - 1);
  for (let i = 0; i < n; i++) {
    const rot = i === ult ? (n > 8 ? 'P' : 'per.') : rotM.get(ord[i]).slice(0, 1).toUpperCase(); // P: com muitos meses não cabe "per."
    svg.push(`<text x="${f(x(i))}" y="${H - 4}" text-anchor="middle" class="mo-rx-ax" style="font-size:11px">${rot}</text>`);
    const titulo = i === ult ? 'Período do Analítico' : rotM.get(ord[i]);
    const grade = sep
      ? series.filter(ln => ln.s[i] != null).sort((a, b) => Math.abs(b.s[i]) - Math.abs(a.s[i]))
          .map(ln => _moRxLinha(`<span style="display:inline-block;width:12px;height:3px;border-radius:2px;background:${ln.sw};margin-right:6px;vertical-align:middle"></span>${_moEsc(ln.nome)}`, _moKg(ln.s[i]), _moRxHex(ln.s[i]))).join('')
        + (soma[i] != null ? _moRxLinha('<b style="color:var(--text)">Total</b>', _moKg(soma[i]), _moRxHex(soma[i])) : '')
      : (soma[i] != null ? _moRxLinha('Variação líquida', _moKg(soma[i]), _moRxHex(soma[i])) : _moRxLinha('Variação líquida', 'sem inventário'))
        + (saude[i] ? _moRxLinha('Saúde da central', saude[i].score + '%', MP_NIVEL_COR[saude[i].nivel]) : '');
    const c = soma[i] == null ? '#7b85a0' : _moRxHex(soma[i]);
    svg.push(`<rect class="mp-ct-col" x="${f(x(i) - colW / 2)}" y="0" width="${f(colW)}" height="${H - B + 4}" rx="4" data-tip="${_moRxTip(c, titulo, i === ult ? '' : 'inventário', grade)}" data-col="${c}"/>`);
  }
  return cab + `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tendência da central, mês a mês" style="display:block;overflow:visible">${svg.join('')}</svg>`;
}

// ── Linha do tempo do escopo (Hugo, 18/11/2026) ───────────────────────────
// Substitui "Ações no período" na regional, central e material. Só o período
// do Analítico: comentários do analista, ocorrências (abertura, escalonamento,
// conclusão), Registros operacionais (data do ocorrido) e alertas (sem
// lançamento, lançamento pendente, sem uso). O inventário do mês anterior
// fechado fica fixo no topo. Vertical por dia (mais recente em cima), chips
// por tipo, 30 por vez; o clique abre a origem. Fila fora (decisão do Hugo).
const MP_TL = [['inv', 'Inventário', 'ti-clipboard-check', 'var(--green)'], ['com', 'Comentários', 'ti-message-2', 'var(--accent)'],
  ['oc', 'Ocorrências', 'ti-file-alert', 'var(--red)'], ['reg', 'Registros', 'ti-clipboard-text', 'var(--purple)'], ['alerta', 'Alertas', 'ti-bell-ringing', 'var(--amber)']];
const MP_TL_PASSO = 30;
_mp.tlTipos = new Set();
_mp.tlN = MP_TL_PASSO;
const _mpTlHtml = () => `<div class="mp-card"><h4 class="mp-tit">Linha do tempo <span class="mo-hint">período do Analítico</span></h4><div id="mp-tl"><span class="mo-hint">Montando a linha do tempo…</span></div></div>`;

// per: período próprio (o do Raio-X do item); sem ele, o do Analítico.
function _mpTlMontar(ps, s, per) {
  const doItem = s.tipo === 'item';
  const P = per || muralPeriodo(), de = localISODate(P.ini), ate = localISODate(P.fim);
  const noPer = (iso) => !!iso && iso >= de && iso <= ate, iso = (d) => (d ? localISODate(d) : '');
  // Central comparada pela FILIAL do cadastro (origem, alias ou CNPJ): o
  // Registro grava origem || alias, a análise usa outro nome — por texto
  // exato não casava e os Registros sumiam da linha (Hugo, 18/11/2026).
  const fil = typeof getFilialLookupIndex === 'function' ? getFilialLookupIndex().exact : null;
  const cKey = (c) => {
    const n = normalizeText(String(c || '').trim());
    const f = fil && (fil.get(n) || fil.get(String(c || '').replace(/\D/g, '')));
    return f ? normalizeText(f.alias || f.origem) : n;
  };
  const nomeDe = new Map(ps.map(p => [cKey(p.central), p.central])); // chave → nome usado no painel
  const cent = new Set(nomeDe.keys()), soMat = s.tipo === 'material' || doItem ? normalizeText(s.material) : null;
  const doEscopo = (c, m) => cent.has(cKey(c)) && (!soMat || normalizeText(m || '') === soMat);
  const regDe = new Map(ps.map(p => [p.central, p.regional]));
  // No item já aberto, clicar no comentário abre a conversa dele.
  const abrirItem = (c, m) => () => doItem
    ? muralComentar({ dataset: { central: c, material: m, diff: ps[0].v || 0, periodo: `${fmtPtDate(P.ini)} a ${fmtPtDate(P.fim)}` } })
    : muralPainelSel({ dataset: { t: 'item', r: regDe.get(c) || '', c, m } });
  const ev = [];
  const add = (tipo, dia, ts, titulo, onde, texto, abrir) => ev.push({ i: ev.length, tipo, dia, ts: ts || 0, titulo, onde, texto, abrir });

  ps.forEach(p => (typeof _varComDe === 'function' ? _varComDe(p.central, p.material) : []).forEach(r => {
    if ((r.oc_id && !doItem) || !noPer(r.data)) return; // comentário de ocorrência entra como ocorrência (no item, aparece também)
    if (r.tipo === 'evento') { add('oc', r.data, Date.parse(r.created_at), 'Tratativa · automático', `${p.material} · ${p.central}`, _moEsc(r.texto || ''), abrirItem(p.central, p.material)); return; }
    const causa = typeof varComCausaDe === 'function' ? varComCausaDe(r.texto) : null;
    const resto = typeof _varComSemCausa === 'function' ? _varComSemCausa(r.texto) : r.texto;
    add(r.oc_id ? 'oc' : 'com', r.data, Date.parse(r.created_at), `${r.oc_id ? 'Ocorrência ' + (r.oc_numero || '') : 'Comentário'} · ${r.autor_nome || '—'}${typeof varComDataComentario === 'function' && varComDataComentario(r) ? ` · comentado ${varComDataComentario(r)}` : ''}`, `${p.material} · ${p.central}`,
      (causa ? `<b>${_moEsc(causa)}.</b> ` : '') + _moEsc(resto || ''), abrirItem(p.central, p.material));
  }));

  (typeof ocorrenciasNaoMigradas === 'function' ? ocorrenciasNaoMigradas() : (state.ocorrencias || [])).forEach(o => {
    if (!doEscopo(o.central, o.material)) return;
    const onde = [o.material, o.central].filter(Boolean).join(' · '), num = o.numero ? ` #${o.numero}` : '';
    const abrir = () => typeof openOcDetailModal === 'function' && openOcDetailModal(o.id);
    if (noPer(o.dataAbertura)) add('oc', o.dataAbertura, o.criadoEm, `Ocorrência${num} aberta`, onde, _moEsc(o.motivo || o.descricao || ''), abrir);
    (o.hierarquia || []).forEach(h => {
      const d = String(h.data || '').slice(0, 10);
      if (noPer(d)) add('oc', d, h.criadoEm, `Ocorrência${num} escalonada · ${(typeof OC_HIERARQUIA !== 'undefined' && OC_HIERARQUIA[h.nivel]?.label) || ''}`, onde, _moEsc(h.motivo || ''), abrir);
    });
    if (o.concluida && noPer(o.dataConclusao)) add('oc', o.dataConclusao, 0, `Ocorrência${num} concluída`, onde, _moEsc(o.descConclusao || ''), abrir);
    if (o.inconclusiva && noPer(o.dataInconclusiva)) add('oc', o.dataInconclusiva, 0, `Ocorrência${num} inconclusiva`, onde, _moEsc(o.motivoInconclusiva || ''), abrir);
  });

  // Registros operacionais (solicitacoes.js / Supabase): só o envio, na data do ocorrido.
  (typeof _sol !== 'undefined' ? _sol.lista : []).forEach(r => {
    const d = String(r.data_ocorrido || '').slice(0, 10);
    let k = cKey(r.central);
    if (!cent.has(k) && r.cnpj_central) k = cKey(r.cnpj_central);
    if (r.status === 'excluida' || !noPer(d) || !cent.has(k)) return;
    const central = nomeDe.get(k) || r.central;
    const mats = (r.itens || []).map(i => i.material).filter(Boolean);
    if (soMat && !mats.some(m => normalizeText(m) === soMat)) return;
    add('reg', d, Date.parse(r.created_at), `${r.categoria_situacao || 'Registro'}${r.motivo ? ' · ' + r.motivo : ''}`, `${r.protocolo || ''} · ${central}`,
      _moEsc(mats.slice(0, 4).join(', ') + (mats.length > 4 ? ` + ${mats.length - 4}` : '')), () => typeof solAbrir === 'function' && solAbrir(r.id));
  });

  // Alertas: sem lançamento no último dia (AUSENTE), lançamento pendente, sem uso.
  ps.forEach(p => {
    const onde = `${p.material} · ${p.central}`;
    const d1 = iso(p.sl?.esperado && parseDate(p.sl.esperado));
    if (noPer(d1)) add('alerta', d1, 0, 'Sem lançamento no dia', onde, 'Est. Final AUSENTE na Visão Micro', abrirItem(p.central, p.material));
    const d2 = iso(p.it?.lancPendente && parseDate(p.it.lancPendente));
    if (noPer(d2)) add('alerta', d2, 0, 'Lançamento pendente', onde, '', abrirItem(p.central, p.material));
  });
  if (typeof suItens === 'function' && typeof SU_NIVEIS !== 'undefined') suItens().forEach(i => {
    const lim = SU_NIVEIS.find(([, n]) => n === i.nivel)?.[0];
    if (!lim || !i.ultUso || !doEscopo(i.central, i.material)) return;
    const d = new Date(i.ultUso); d.setDate(d.getDate() + lim);
    if (noPer(iso(d))) add('alerta', iso(d), 0, `Sem uso há ${lim} dias`, `${i.material} · ${i.central}`,
      `Saldo de ${_moPeso(i.kg)} parado desde ${fmtPtDate(new Date(i.ultUso))}`, () => muralPainelAba('semuso'));
  });

  // Central: sem inventário na linha do tempo (Hugo, 08/12/2026).
  if (s.tipo === 'central') { _mp.tlTipos.delete('inv'); return { ev, fixo: null, semInv: true }; } // chip oculto não fica marcado
  // Fixo no topo: o inventário do mês anterior ao período, fechado.
  const ant = new Date(P.ini.getFullYear(), P.ini.getMonth() - 1, 1), chave = `${ant.getFullYear()}-${String(ant.getMonth() + 1).padStart(2, '0')}`;
  let v = 0, des = 0, sob = 0, n = 0;
  ps.forEach(p => {
    const m = (_mp.acum.get(_mpChave(p.central, p.material))?.meses || []).find(x => x.chave === chave);
    if (m && m.v != null) { v += m.v; n++; if (m.v < 0) des += m.v; else sob += m.v; }
  });
  const fixo = n ? { rot: ant.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), v, des, sob, n, js: _mpJustificativas(chave, ps) } : null;
  return { ev, fixo };
}

function _mpTlRender() {
  // A gaveta do Raio-X (sino) pode abrir por cima de um painel que já tem a linha.
  const el = document.querySelector('.mo-rx-modal #mp-tl') || document.querySelector('#mo-drawer.open #mp-tl') || document.getElementById('mp-tl'), t = _mp._tl;
  if (!el || !t) return;
  const ativo = (k) => !_mp.tlTipos.size || _mp.tlTipos.has(k);
  const conta = (k) => (k === 'inv' ? (t.fixo ? 1 : 0) : t.ev.filter(e => e.tipo === k).length);
  const chips = `<div class="mp-niv mp-tl-chips" role="group" aria-label="Filtrar a linha do tempo por tipo">
    <button class="mp-niv-b${_mp.tlTipos.size ? '' : ' on'}" onclick="muralTlTipo('')" aria-pressed="${!_mp.tlTipos.size}">Todos</button>
    ${MP_TL.filter(([k]) => !(t.semInv && k === 'inv')).map(([k, rot, ic, cor]) => { const on = _mp.tlTipos.has(k), n = conta(k);
      return `<button class="mp-niv-b mp-niv-l${on ? ' on' : ''}" style="--c:${cor}" onclick="muralTlTipo('${k}')" aria-pressed="${on}"${n || on ? '' : ' disabled'}><i class="ti ${ic}"></i>${n} ${rot}</button>`; }).join('')}</div>`;
  const f = t.fixo;
  const fixo = f && ativo('inv') ? `<button class="mp-tl-fixo" onclick="anSwitchView('inventario')" title="Abrir a Visão Inventário">
    <i class="ti ti-clipboard-check"></i><span><b>Inventário de ${_moEsc(f.rot)} fechado</b>
      <small>${f.n} par${f.n === 1 ? '' : 'es'} · desfalques ${_moPesoSinal(f.des)} · sobras ${_moPesoSinal(f.sob)} · ${f.js.length} justificativa${f.js.length === 1 ? '' : 's'}</small>
      ${f.js.slice(0, 3).map(j => `<span class="mp-tl-just"><b>${_moEsc(j.central)} · ${_moEsc(j.material)}:</b> ${_moEsc(j.texto)}</span>`).join('')}
      ${f.js.length > 3 ? `<small>+ ${f.js.length - 3} na Visão Inventário</small>` : ''}</span>
    <b class="mono" style="color:${_mpCor(f.v)}">${_moPesoSinal(f.v)}</b></button>` : '';
  const vis = t.ev.filter(e => ativo(e.tipo)).sort((a, b) => b.dia.localeCompare(a.dia) || b.ts - a.ts);
  const TIPO = Object.fromEntries(MP_TL.map(([k, , ic, cor]) => [k, { ic, cor }]));
  let dia = '', lista = '';
  vis.slice(0, _mp.tlN).forEach(e => {
    if (e.dia !== dia) {
      dia = e.dia;
      lista += `<div class="mp-tl-dia">${new Date(dia + 'T00:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</div>`;
    }
    lista += `<button class="mp-tl-ev" data-dia="${e.dia}" style="--c:${TIPO[e.tipo].cor}" onclick="muralTlAbrir(${e.i})"><i class="ti ${TIPO[e.tipo].ic}"></i>
      <span class="mp-tl-txt"><span class="mp-tl-l"><b>${_moEsc(e.titulo)}</b><small>${_moEsc(e.onde)}</small></span>${e.texto ? `<span class="mp-tl-desc">${e.texto}</span>` : ''}</span></button>`;
  });
  const mais = vis.length > _mp.tlN ? `<button class="btn btn-sm mp-tl-mais" onclick="muralTlMais()">Ver mais (${vis.length - _mp.tlN})</button>` : '';
  el.innerHTML = chips + fixo + (lista ? `<div class="mp-tl">${lista}</div>${mais}` : (fixo ? '' : '<p class="mo-hint">Nenhum evento no período.</p>'));
}
function muralTlTipo(k) {
  if (!k) _mp.tlTipos.clear(); else if (_mp.tlTipos.has(k)) _mp.tlTipos.delete(k); else _mp.tlTipos.add(k);
  _mp.tlN = MP_TL_PASSO; _mpTlRender();
}
function muralTlMais() { _mp.tlN += MP_TL_PASSO; _mpTlRender(); }
function muralTlAbrir(i) { const e = _mp._tl?.ev[i]; if (e) e.abrir(); }
// Monta (depois do acumulado, que traz o inventário do mês anterior) e, se os
// Registros ainda não foram carregados do Supabase, carrega uma vez e remonta.
function _mpTlAtualizar(ps, s, per) {
  if (!document.getElementById('mp-tl') || (!per && (document.querySelector('#mo-drawer.open') || (typeof _muralRxModalBody === 'function' && _muralRxModalBody())))) return;
  _mp.tlN = MP_TL_PASSO;
  const montar = () => {
    _mp._tl = _mpTlMontar(ps, s, per);
    if (per?.semFixo) _mp._tl.fixo = null;
    _mpTlRender();
  };
  montar();
  if (typeof solCarregar === 'function' && typeof _sol !== 'undefined' && !_sol.lista.length && !_mp._tlSolPedido) {
    _mp._tlSolPedido = true;
    const gen = _mp.gen;
    solCarregar().then(() => { if (gen === _mp.gen && document.getElementById('mp-tl')) montar(); });
  }
}

// ── Exportar HTML (Hugo, 18/11/2026) ──────────────────────────────────────
// O painel exatamente como está na tela, com os filtros aplicados, num arquivo
// único: CSS do app, fontes e ícones embutidos e os balões religados por
// data-tip (helpers do Relatório Gerencial, relatorio.js). Botões ficam
// inertes (o arquivo não tem o app); a linha do tempo sai inteira.
const _mpExportarBtnHtml = () => _mp.aba === 'semuso' ? '' : `<span class="mp-exp-btn">${typeof reEmailBtnsHtml === 'function' ? reEmailBtnsHtml() : ''}<button class="btn btn-sm" onclick="muralPainelExportar(this)" title="Exportar HTML: baixar o painel como está na tela, com os filtros aplicados" aria-label="Exportar HTML"><i class="ti ti-file-download"></i></button></span>`;


// Filtros do painel que continuam funcionando no arquivo (Hugo, 18/11/2026):
// criticidade, Único/Separado (inventário e tendência), meses e chips da
// linha do tempo. O arquivo leva os dados do escopo e as MESMAS funções de
// desenho (toString), com stubs para o que é do app (muralRender, Raio-X…).
const MP_EXP_ATIVOS = /^(muralPainelSubAba|muralPainelNivel|muralPainelTendModo|muralInvMes|muralInvAtalho|muralInvModo|muralTlTipo|muralTlMais)\(/;
function _mpExpScript() {
  const e = _mp._esc;
  if (!e) return ''; // os meses ainda não tinham sido calculados: sai estático
  const fns = { _mpIco, _mpCor, _mpChave, _mpSaude, _mpAgrupar, _mpJustificativas, _mpInvHtml, muralPainelSubAba, muralPainelNivel, muralPainelTendModo,
    _mpNivFiltro, _mpMesGranBtns, _mpInvMesesDisp, _mpInvSel, _mpInvOpts, _mpInvCtlHtml, muralInvMes, muralInvAtalho, muralInvModo, _mpInvRedesenhar,
    _mpGraficos, _mpNivTexto, _mpCurto, _mpCentraisHtml, _mpCentraisRedesenhar, _mpCartaoGrupos, _mpCartaoHtml, _mpCartaoTendHtml, _mpCmMeses, _mpCmHtml,
    _mpTlRender, muralTlTipo, muralTlMais, _mpLinhaAttrs, _mpAcoesNivelHtml, _resolverAcoesParaMaterial, _moEsc, _moKg, _moPeso, _moPesoSinal, _moRs, _mpRs, _mpRsSoma, _moRxHex, _moRxLinha, _moRxTip,
    muralSaude, calcHealthScore, classifyVariation, escapeHtml, fmtPtDate, localISODate };
  const vals = { _REL_CAT_NOMES, MP_NIVEL_COR, MP_INV_MAX, MP_NIVEIS, MP_NIVEL_NOME, MP_PALETA, MP_TL, MP_TL_PASSO, MURAL_RX_MESES, HEALTH_PENALTIES, _levelIcon };
  const codigo = Object.entries(fns).map(([n, f]) => { const src = f.toString(); return /^\s*(async\s+)?function[\s*]/.test(src) ? src : `var ${n} = ${src};`; })
    .concat(Object.entries(vals).map(([n, v]) => `var ${n} = ${JSON.stringify(v)};`)).join('\n');
  const P = muralPeriodo();
  (e.base || e.ps).forEach(p => _mpAcumPar(p, true)); // o arquivo leva todos os meses do seletor (o app só calcula os pedidos)
  const enxuto = (p) => ({ central: p.central, regional: p.regional, material: p.material, v: p.v, rs: p.rs, nivel: p.nivel, catKey: p.catKey });
  const ps = e.ps.map(enxuto), pb = (e.base || e.ps).map(enxuto);
  const pares = new Set(ps.map(p => p.central + '|||' + p.material));
  const dados = {
    P: [P.ini.getTime(), P.fim.getTime()], th: getHealthThresholds(), ps, pb, s: e.s,
    acum: ps.map(p => [_mpChave(p.central, p.material), _mp.acum.get(_mpChave(p.central, p.material))]).filter(([, a]) => a),
    js: (state.invJustificativas || []).filter(r => r && r.k && pares.has(r.k.split('|||').slice(1).join('|||'))),
    ar: state.acoesRelatorio || [],
    cm: [...(_mp._cm || (e.s.tipo !== 'geral' ? _mpCmEscopo(e.base || e.ps) : []))], // Giro é sob demanda: o arquivo calcula se faltar
    tl: _mp._tl ? { ev: _mp._tl.ev.map(({ abrir, ...r }) => r), fixo: _mp._tl.fixo } : null,
    niv: [..._mp.niv], tendModo: _mp.tendModo, invModo: _mp.invModo, invSel: _mp.invSel ? [..._mp.invSel] : null, tlTipos: [..._mp.tlTipos]
  };
  const seguro = (t) => String(t).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  return `<script>
${seguro(codigo)}
var DADOS = ${seguro(JSON.stringify(dados))};
var state = { invJustificativas: DADOS.js, acoesRelatorio: DADOS.ar };
function muralPeriodo() { return { ini: new Date(DADOS.P[0]), fim: new Date(DADOS.P[1]) }; }
function getHealthThresholds() { return DADOS.th; }
function muralRender() {} function muralPainelSel() {} function muralTlAbrir() {} function anSwitchView() {} function muralPainelAba() {} function muralPainelMes() {} function _hideTip() {}
var _mp = { sel: DADOS.s, niv: new Set(DADOS.niv), tendModo: DADOS.tendModo, invModo: DADOS.invModo, invSel: DADOS.invSel ? new Set(DADOS.invSel) : null,
  tlTipos: new Set(DADOS.tlTipos), tlN: 1e9, acum: new Map(DADOS.acum), _cm: new Map(DADOS.cm), _esc: { ps: DADOS.ps, base: DADOS.pb, s: DADOS.s }, _tl: DADOS.tl, mes: ${JSON.stringify(_mp.mes)} };
// Gráficos redesenhados na largura de quem abre o arquivo (e ao redimensionar).
var _mpExpT = null;
window.addEventListener('load', function () { _mpGraficos(); });
window.addEventListener('resize', function () { clearTimeout(_mpExpT); _mpExpT = setTimeout(_mpGraficos, 150); });
<\/script>`;
}

// Balão do arquivo exportado: o mesmo do app (#macro-donut-tip, com as regras
// do modules.css — inclusive o limite à largura da tela no celular) e com
// toque: tocar num ponto/barra mostra, tocar fora ou rolar esconde.
function _mpExpTipScript() {
  return `<script>
(function () {
  var tip = null;
  function el() {
    if (tip) return tip;
    tip = document.createElement('div'); tip.id = 'macro-donut-tip';
    tip.style.cssText = 'position:fixed;z-index:9999;pointer-events:none;display:none;background:var(--bg2);border:1px solid var(--border3);border-radius:10px;padding:12px 15px;min-width:200px;max-width:260px;box-shadow:0 8px 32px rgba(0,0,0,.5);font-family:var(--font);font-size:12px';
    document.body.appendChild(tip); return tip;
  }
  function pos(t, x, y) {
    var P = 10, W = innerWidth, H = innerHeight, r = t.getBoundingClientRect(), w = r.width || 260, h = r.height || 160;
    var lx = x + 14, ly = y + 14;
    if (lx + w + P > W) lx = x - w - 10;
    if (ly + h + P > H) ly = y - h - 10;
    t.style.left = Math.max(P, Math.min(lx, W - w - P)) + 'px'; t.style.top = Math.max(P, Math.min(ly, H - h - P)) + 'px';
  }
  function alvo(e) { return e.target.closest && e.target.closest('[data-tip]'); }
  function mostrar(a, x, y) { var t = el(); t.innerHTML = decodeURIComponent(a.dataset.tip); t.style.borderColor = (a.dataset.col || '#3b82f6') + '55'; t.style.display = 'block'; pos(t, x, y); }
  function esconder() { if (tip) tip.style.display = 'none'; }
  document.addEventListener('mouseover', function (e) { var a = alvo(e); if (a) mostrar(a, e.clientX, e.clientY); });
  document.addEventListener('mousemove', function (e) { if (tip && tip.style.display !== 'none' && alvo(e)) pos(tip, e.clientX, e.clientY); });
  document.addEventListener('mouseout', function (e) { if (alvo(e)) esconder(); });
  document.addEventListener('click', function (e) { var a = alvo(e); if (a) mostrar(a, e.clientX, e.clientY); else esconder(); });
  window.addEventListener('scroll', esconder, { passive: true });
})();
<\/script>`;
}

async function muralPainelExportar(btn) {
  if (btn) btn.disabled = true;
  try {
    const r = await _mpGerarHtml();
    if (!r) { toast('Exportação indisponível nesta tela.', 'error'); return; }
    _mpBaixar(r.html, r.nome, 'text/html;charset=utf-8');
  } catch (err) {
    console.error('[Operações] Erro ao exportar:', err);
    toast('Não foi possível exportar: ' + (err.message || err), 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
function _mpBaixar(conteudo, nome, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
// O arquivo do painel na tela ({ html, nome, titulo }) — usado pelo Exportar
// HTML e como anexo do e-mail (relatorio-email.js). null fora do painel.
async function _mpGerarHtml() {
  const painel = document.querySelector('#mural-root .mp-painel');
  if (!painel || typeof _dgrCssApp !== 'function') return null;
  const s = _mp.sel, nAntes = _mp.tlN;
  try {
    if (_mp._tl) { _mp.tlN = Infinity; _mpTlRender(); }
    const clone = painel.cloneNode(true);
    clone.querySelectorAll('.mp-tl-mais, .mp-rk-btns, .mp-exp-btn').forEach(e => e.remove());
    // O relatório da regional não leva Giro e cobertura (Hugo, 10/12/2026); na tela a aba existe.
    if (s.tipo === 'regional') clone.querySelectorAll('.mp-subtab[data-aba="giro"], .mp-subpane[data-aba="giro"]').forEach(e => e.remove());
    // Ficam só os cliques dos filtros do painel (as funções vão no arquivo).
    clone.querySelectorAll('[onclick]').forEach(e => { if (!MP_EXP_ATIVOS.test(e.getAttribute('onclick'))) e.removeAttribute('onclick'); });
    const titulo = s.tipo === 'geral' ? 'Geral' : s.tipo === 'item' ? `${s.material} · ${s.central}`
      : s.tipo === 'regional' ? s.regional : s.tipo === 'central' ? s.central : s.material;
    // Cabeçalho, barra de ações (tema, baixar, imprimir) e rodapé dos
    // relatórios do sistema (_buildRankingShellHTML, relatorio.js) — Hugo,
    // 18/11/2026; o painel entra como corpo, com o CSS do app embutido.
    const agora = new Date(), tema = document.body.dataset.theme || '', css = await _dgrCssApp();
    const quem = window.currentUser?.nome_exibicao || '';
    const P = muralPeriodo(), periodo = `${fmtPtDate(P.ini)} a ${fmtPtDate(P.fim)}`;
    const nivel = { geral: 'Geral', regional: 'Regional', central: 'Central', material: 'Material', item: 'Raio-X' }[s.tipo] || '';
    const slug = String(titulo).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const nome = `operacoes-${slug || 'painel'}-${localISODate(agora)}.html`;
    const corpo = `<style>
.mp-exp{display:flex;flex-direction:column;gap:14px;font-size:14px;color:var(--text)}
.mp-exp button:not([onclick]){pointer-events:none}
.mp-exp .mp-cc-cab,.mp-exp .mp-cc-it,.mp-exp .mp-res-var,.mp-exp .mp-tl-ev,.mp-exp .mp-tl-fixo{cursor:default}
.mp-exp .mp-cc-tend svg{max-width:100%;height:auto}
.mp-exp .mp-migalhas,.mp-exp .mp-cab h2{display:none}
/* Celular em pé (Hugo, 18/11/2026): margens menores, colunas do resumo
   empilhadas com filete em cima, cartões em uma coluna; o gráfico de
   inventário rola na horizontal em vez de encolher. */
@media (max-width:640px){
  .rk-hero-inner{padding:16px 14px 14px}
  .rk-page{padding:12px 10px 20px}
  .rk-hero h1{font-size:22px}
  .action-bar{padding:10px 12px;gap:10px}
  .action-bar-title span{display:block;margin-left:0}
  .report-footer{padding:12px 14px}
  .mp-exp .mp-card{padding:14px 12px}
  .mp-exp .mp-resumo{padding:16px 0}
  .mp-exp .mp-res-col{padding:0 14px;max-width:none}
  .mp-exp .mp-res-col + .mp-res-col{border-left:0;border-top:1px solid var(--border);padding-top:16px}
  .mp-exp .mp-ccs{grid-template-columns:1fr}
  .mp-exp .mp-cc{padding:14px 12px}
  .mp-exp .mp-faixa{margin:0 -12px;padding:8px 12px 8px 9px}
  .mp-exp .mp-inv-ctl{margin-left:0}
  .mp-exp .mp-meses-pop{right:auto;left:0;width:min(300px,calc(100vw - 40px))}
  .mp-exp .mp-inv::before{content:'Arraste para o lado para ver todos os meses →';display:block;position:sticky;left:0;font-size:11.5px;color:var(--text3);margin-bottom:4px}
  .mp-exp .mp-tl-l{font-size:13px}
}
</style>
<div class="mp-exp"><section class="mp-painel">${clone.innerHTML}</section></div>
${_mpExpScript()}
${_mpExpTipScript()}`;
    const html = _buildRankingShellHTML({ periodoBadge: periodo, periodo, now: agora.toLocaleString('pt-BR') }, {
      pageTitle: `Operações · ${titulo}`, badge: `Operações · ${nivel}`, title: titulo,
      subtitle: `${quem ? `Gerado por ${quem} · ` : ''}mesmos números da Visão Micro`,
      bodyHtml: corpo, cssApp: css, offlineCompleto: true,
      temaAlternavel: true,
      permitirDownload: true, nomeArquivoDownload: nome,
      notaRodape: 'Operações · variações do período do Analítico, com os mesmos números da Visão Micro.'
    });
    return { html, nome, titulo };
  } finally {
    _mp.tlN = nAntes;
    if (_mp._tl) _mpTlRender();
  }
}

// ── Visões da lista (Hugo, 11/11/2026: as 3 da Visão Micro) ──────────────
//   regional → Regional › Central › itens
//   central  → Central › itens
//   material → Material › centrais (cada par)
_mp.grupo = (() => { try { return localStorage.getItem('mural.grupo') || 'regional'; } catch (_) { return 'regional'; } })();
function muralPainelGrupo(g) {
  _mp.grupo = g; _mp.sel = { tipo: 'geral' }; _mo.rx = null;
  try { localStorage.setItem('mural.grupo', g); } catch (_) { /* sem storage */ }
  muralRender();
}
// O par está no escopo selecionado (regional, central ou material)?
const _mpNoEscopo = (p, s) => s.tipo === 'regional' ? p.regional === s.regional
  : s.tipo === 'material' ? p.material === s.material : p.central === s.central;

// ── Seleção ────────────────────────────────────────────────────────────────
// via: de qual bloco da lista a seleção veio — 'reg' (Regional › Central ›
// itens), 'cen' (Central › itens) ou 'mat' (Material › centrais). Decide qual
// bloco abre e para onde o "×" do Raio-X volta. Sem via (cliques no painel),
// vale a da seleção atual ou a da visão escolhida.
const _MP_VIA_DO_GRUPO = { regional: 'reg', central: 'cen', material: 'mat' };
// Blocos expandidos (Hugo, 10/12/2026): abrir um grupo não recolhe os outros.
// Chave = via + caminho do grupo; o caminho da seleção atual também abre.
_mp.abertos = new Set();
const _mpAbKey = (d, via) => [via, d.t, d.t === 'material' ? d.m : d.t === 'central' ? d.c : d.r].join('|');
function muralPainelSel(el) {
  if (microRegHost()) { // Micro: o par abre na gaveta; ela tem o seu #mp-inv-ctl (fechar remonta o painel)
    if (el.dataset.t !== 'item') return;
    microRegHost().querySelector('#mp-inv-ctl')?.removeAttribute('id');
    return muralRaioX(el.dataset.c, el.dataset.m);
  }
  if (typeof mesaAtiva === 'function' && mesaAtiva()) return mesaSel(el.dataset);
  const d = el.dataset, s = _mp.sel;
  const via = d.via || (s.tipo !== 'geral' && s.via) || _MP_VIA_DO_GRUPO[_mp.grupo];
  const ab = d.t === 'item' || d.t === 'geral' ? null : _mpAbKey(d, via);
  // Clicar de novo no que já está aberto sobe um nível (e recolhe só ele).
  if (d.t === 'regional' && s.tipo === 'regional' && s.regional === d.r) _mp.sel = { tipo: 'geral' };
  else if (d.t === 'central' && s.tipo === 'central' && s.central === d.c) _mp.sel = via === 'reg' ? { tipo: 'regional', regional: d.r, via } : { tipo: 'geral' };
  else if (d.t === 'material' && s.tipo === 'material' && s.material === d.m) _mp.sel = { tipo: 'geral' };
  else { _mp.sel = d.t === 'geral' ? { tipo: 'geral' } : { tipo: d.t, regional: d.r, central: d.c, material: d.m, via }; if (ab) _mp.abertos.add(ab); }
  if (ab && _mp.sel.tipo !== d.t) _mp.abertos.delete(ab);
  if (_mp.sel.tipo !== 'item') _mo.rx = null;
  _mp.mes = null; // o mês da Variação mês a mês vale só para a seleção em que foi clicado
  if (typeof _hideTip === 'function') _hideTip();
  muralRender();
}
// Card de criticidade (Crítico/Urgente/Atenção): abre o material NA central, no
// mês do Analítico (Hugo, 10/12/2026) — não mais o modal de movimentações.
function muralPainelItemMes(central, material) {
  const p = (_mp._todos || []).find(x => x.central === central && x.material === material);
  _mp.mes = null;
  _mp.abrirPeriodo = 'mes';
  _mp.sel = { tipo: 'item', regional: p?.regional, central, material, via: _MP_VIA_DO_GRUPO[_mp.grupo] };
  if (typeof _hideTip === 'function') _hideTip();
  muralRender();
}
function muralPainelVoltar() {
  _mp.mes = null;
  const s = _mp.sel;
  _mp.sel = s.tipo !== 'item' ? { tipo: 'geral' }
    : s.via === 'mat' ? { tipo: 'material', material: s.material, via: 'mat' }
    : { tipo: 'central', regional: s.regional, central: s.central, via: s.via };
  muralRender();
}
function muralPainelAba(a) { _mp.aba = a; muralRender(); }
// Chevron: expande/recolhe o grupo sem mudar a seleção (Hugo, 10/12/2026).
function muralPainelExpandir(ev, chev) {
  ev.stopPropagation();
  const d = chev.closest('.mp-row').dataset, k = _mpAbKey(d, d.via);
  if (chev.classList.contains('ti-chevron-down')) {
    _mp.abertos.delete(k);
    // Recolher o grupo onde está a seleção: ela sobe para Geral (senão o caminho o reabriria).
    const s = _mp.sel, dentro = s.tipo !== 'geral' && s.via === d.via && (d.t === 'regional' ? s.regional === d.r : d.t === 'central' ? s.central === d.c : s.material === d.m);
    if (dentro) { _mp.sel = d.t === 'central' && d.via === 'reg' ? { tipo: 'regional', regional: d.r, via: 'reg' } : { tipo: 'geral' }; _mo.rx = null; _mp.mes = null; }
  } else _mp.abertos.add(k);
  if (typeof _hideTip === 'function') _hideTip();
  muralRender();
}
// Início (Hugo, 10/12/2026): volta ao painel Geral, sem filtros, busca nem blocos abertos.
function muralPainelInicio() {
  MURAL_FILTROS.forEach(x => { _mo.f[x.k] = new Set(); });
  Object.assign(_mp, { sel: { tipo: 'geral' }, aba: 'todos', trat: '', busca: '', mes: null });
  _mp.abertos.clear(); _mo.rx = null;
  if (typeof _hideTip === 'function') _hideTip();
  muralRender();
}
function muralPainelBusca(q) {
  _mp.busca = q;
  clearTimeout(_mpBuscaT);
  _mpBuscaT = setTimeout(() => {
    // Só a lista muda (o painel não depende da busca); sem lista na tela, tudo.
    document.querySelector('#mural-root .mp-grupos')?.classList.toggle('mp-grupos-off', _mpTermos().length > 0);
    if (_mp._todos && _mp.aba !== 'semuso' && mpTrocarCorpoLista(document.querySelector('#mural-root .mp-lista'), _mpListaHtml(_mp._todos))) { _mpPintar(); return; }
    muralRender();
    const i = document.getElementById('mp-busca');
    if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }, 250);
}
// Termos da busca: vários, separados por vírgula ou ponto e vírgula.
function _mpTermos() { return String(_mp.busca || '').split(/[,;]+/).map(t => normalizeText(t.trim())).filter(Boolean); }

// ── Lista (esquerda) ───────────────────────────────────────────────────────
function _mpLinhaAttrs(t, p, via = '') {
  return `onclick="muralPainelSel(this)" data-t="${t}" data-r="${_moEsc(p.regional || '')}" data-c="${_moEsc(p.central || '')}" data-m="${_moEsc(p.material || '')}"${via ? ` data-via="${via}"` : ''}`;
}

// ── Pills da lista (Hugo, 09/12/2026): as da Visão Micro + tratativa ──────
// Tratativas do par no mês do período: { estado: quantas }. Sem tratativa,
// mas com comentário no período, conta como "em andamento".
// Escalonado = aberta em Urgente/Crítico (escalada a Regional ou Gerência + ADM).
const MP_TRAT = { andamento: ['Em andamento', 'ti-progress', 'accent'], escalonado: ['Escalonado', 'ti-arrow-big-up-lines', 'red'], concluida: ['Concluída', 'ti-rosette-discount-check', 'green'],
  inconclusiva: ['Inconclusiva', 'ti-help-circle', 'amber'], encerrada: ['Encerrada no fechamento', 'ti-lock', 'purple'],
  sem: ['Sem tratativa', 'ti-message-off', 'text3'] };
// Memo por desenho da lista (_mpListaHtml zera): tratDe é indexado, mas os
// comentários do período viram um Set uma vez só.
function _mpTrat(p) {
  const m = _mp._tratMemo || (_mp._tratMemo = new Map()), k = _mpChave(p.central, p.material);
  if (m.has(k)) return m.get(k);
  if (!m.coms) {
    const per = muralPeriodo(), fim = localISODate(per ? per.fim : new Date());
    m.comp = fim.slice(0, 7); m.fechado = typeof tratMesFechado === 'function' && tratMesFechado(m.comp);
    const ini = per ? localISODate(per.ini) : '';
    m.coms = new Set((typeof _varComs !== 'undefined' ? _varComs : [])
      .filter(r => !r.nf_chave && r.tipo !== 'evento' && r.data >= ini && r.data <= fim).map(r => _mpChave(r.central, r.material)));
  }
  // Várias tratativas por mês (sequenciais): conta cada uma pelo seu estado.
  const r = {};
  (typeof tratTodasDe === 'function' ? tratTodasDe(p.central, p.material, m.comp) : []).forEach(t => {
    const st = tratStatus(t, _trHoje(), m.fechado).key;
    const b = st === 'no_prazo' || st === 'vencida' ? (t.faixa === 'urgente' || t.faixa === 'critico' ? 'escalonado' : 'andamento') : st === 'inconclusivo' ? 'inconclusiva' : st === 'encerrada' ? 'encerrada' : 'concluida';
    r[b] = (r[b] || 0) + 1;
  });
  if (!Object.keys(r).length) r[m.coms.has(k) ? 'andamento' : 'sem'] = 1;
  m.set(k, r);
  return r;
}
const _mpPill = (cor, ic, txt, tip) => `<span class="mp-pill" style="--c:var(--${cor})" title="${tip}"><i class="ti ${ic}"></i>${txt}</span>`;
function _mpPendDocs(p, tipo) {
  const l = window._pendCache?.[p.central]?.[tipo === 'nf' ? 'pendNF' : 'pendOS'] || [];
  return l.filter(e => (e.material || '—') === p.material).length;
}
// NF/OS pendentes de um conjunto de pares (Hugo, 09/12/2026): pill com o
// número (item = documentos; grupo = materiais) e ícone de check quando tudo
// já está considerado. O que ainda NÃO foi considerado faz a linha piscar
// (verde NF, vermelho OS, alternando se ambos).
function _mpPend(ps, item = false) {
  let html = '', cls = '';
  [['nf', 'NF', 'green', 'ti-file-invoice'], ['os', 'OS', 'red', 'ti-tool']].forEach(([t, r, c, ic]) => {
    const com = ps.filter(p => _mpPendNoPar(p, t));
    if (!com.length) return;
    const falta = com.some(p => !pendConsidera(p.central, p.material, t));
    const n = item ? _mpPendDocs(ps[0], t) : com.length;
    html += _mpPill(c, falta ? ic : 'ti-square-check', `${r} ${n}`,
      `${n} ${item ? `${r} pendente(s)` : `material(is) com ${r} pendente`}${falta ? '' : ' — já considerada(s)'}`);
    if (falta) cls += ' mp-pisca-' + t;
  });
  return { html, cls };
}
// Ocupação: Est. Final do card da Micro contra a capacidade da central.
function _mpOcupPill(p) {
  const r = window.__anPares?.get(p.central + '|' + p.material);
  if (!r || r.ausente || typeof classificarEstoqueCapacidade !== 'function') return '';
  const c = classificarEstoqueCapacidade(p.central, p.material, r.pesoFim);
  if (c.faixa === 'sem_base' || c.faixa === 'normal') return '';
  return `<span class="mp-pill" style="--c:${c.cor}" title="Ocupação: ${c.label}"><i class="ti ti-building-warehouse"></i>${Math.round(c.pctCap)}%</span>`;
}

// Linha de um par (item): só as pills. Sob um Material o título é a central.
function _mpItemLinha(p, s, recuo, via) {
  const porMat = via === 'mat';
  const esteItem = s.tipo === 'item' && s.central === p.central && s.material === p.material;
  const trat = Object.entries(_mpTrat(p)).filter(([k]) => k !== 'sem').map(([k, n]) => {
    const [rot, ic, cor] = MP_TRAT[k];
    return _mpPill(cor, ic, n > 1 ? `${rot} ${n}` : rot, `${n} tratativa(s) ${rot.toLowerCase()} no mês do período`);
  }).join('');
  const pend = _mpPend([p], true);
  return `<button class="mp-row mp-item ${recuo}${pend.cls}${esteItem ? ' sel' : s.tipo === 'item' ? ' apagado' : ''}" ${_mpLinhaAttrs('item', p, via)}>
    ${_mpIco(p.nivel)}<span class="mp-nome"><b>${_moEsc(porMat ? p.central : p.material)}</b>${porMat ? `<small>${_moEsc(p.regional)}</small>` : ''}
    <span class="mp-pills">${trat}${pend.html}${_mpOcupPill(p)}</span></span>
    <span class="mp-dir"><span class="mp-v-lin"><span class="mp-com" role="button" title="Comentar / ocorrência" aria-label="Comentar / ocorrência" data-c="${_moEsc(p.central)}" data-m="${_moEsc(p.material)}" data-v="${p.v}" onclick="event.stopPropagation(); muralComentarItem(this)"><i class="ti ti-message-plus"></i></span><span class="mp-v" style="color:${_mpCor(p.v)}">${_moPesoSinal(p.v)}</span></span>${_mpRs(p.rs)}</span></button>`;
}
// Comentar / ocorrência direto da linha do item (Hugo, 10/12/2026).
function muralComentarItem(el) {
  const P = muralPeriodo(), d = el.dataset;
  muralComentar({ dataset: { central: d.c, material: d.m, diff: d.v, periodo: `${fmtPtDate(P.ini)} a ${fmtPtDate(P.fim)}` } });
}

// Prioridade de ação de cada item da fila (Hugo, 17/11/2026): faixa pela
// pontuação de "Por que está nesta posição da fila"; o detalhamento vira o
// balão do selo. ponytail: cortes fixos (≥ 20 Alta, ≥ 12 Média) — calibrar
// com o uso (ou trocar por tercis da fila) se a distribuição pedir.
const MP_PRIO_FAIXAS = [[20, 'Alta', '#f43f5e'], [12, 'Média', '#f59e0b'], [-Infinity, 'Baixa', '#94a3b8']];
const _mpPrioNum = (n) => n.toFixed(1).replace('.', ',');
function _mpPrioHtml(it) {
  const [, rot, cor] = MP_PRIO_FAIXAS.find(([min]) => it.prioridade >= min);
  const grade = it.partes.filter(p => p[1]).map(p => _moRxLinha(_moEsc(p[0]), '+' + _mpPrioNum(p[1]))).join('')
    + _moRxLinha('<b style="color:var(--text)">Prioridade</b>', _mpPrioNum(it.prioridade), cor);
  const tip = _moRxTip(cor, `Prioridade ${rot}`, _mpPrioNum(it.prioridade), grade,
    '<div style="margin-top:10px;font-size:12.5px;color:var(--text2)">Por que está nesta posição da fila</div>');
  return `<span class="mp-prio" style="--c:${cor}" data-tip="${tip}" data-col="${cor}" aria-label="Prioridade ${rot}">${_mpPrioNum(it.prioridade)}</span>`;
}

// Linha de grupo (regional, central ou material): o número é o total de
// TODOS os pares do grupo, o mesmo do painel e da Micro.
function _mpGrupoLinha(t, dados, titulo, sub, gTodos, aberta, sel, recuo, apagado, via, gVis = gTodos) {
  const sG = t === 'central' ? _mpSaudeCentral(gTodos) : _mpSaude(gTodos), v =gTodos.reduce((a, p) => a + p.v, 0);
  return `<button class="mp-row ${recuo}${_mpPend(gTodos).cls}${sel ? ' sel' : apagado ? ' apagado' : ''}" ${_mpLinhaAttrs(t, dados, via)} title="Saúde ${sG.score}%">
    <i class="ti ti-chevron-${aberta ? 'down' : 'right'} mp-chev" onclick="muralPainelExpandir(event, this)" title="${aberta ? 'Recolher' : 'Expandir'}"></i>${_mpIco(sG.nivel)}
    <span class="mp-nome"><b>${_moEsc(titulo)}</b><small>${sub}</small><span class="mp-pills">${_mpGrupoPills(gTodos, gVis)}</span></span>
    <span class="mp-dir"><span class="mp-v" style="color:${_mpCor(v)}">${_moPesoSinal(v)}</span>${_mpRs(_mpRsSoma(gTodos))}</span></button>`;
}
// Grupo: ícone + contagem por estado de tratativa (sem "Sem tratativa",
// que é o padrão) + NF/OS — só o que não é zero (Hugo, 09/12/2026).
// Criticidade: só os pares listados (aba + filtros), não o total do grupo.
function _mpGrupoPills(ps, vis = ps) {
  const cnt = (f) => ps.reduce((n, p) => n + (f(p) ? 1 : 0), 0);
  const trat = Object.entries(MP_TRAT).filter(([k]) => k !== 'sem').map(([k, [rot, ic, cor]]) => { const n = ps.reduce((a, p) => a + (_mpTrat(p)[k] || 0), 0);
    return n ? _mpPill(cor, ic, n, `${rot}: ${n}`) : ''; }).join('');
  const niv = MP_NIVEIS.map(([k, r]) => { const n = vis.reduce((a, p) => a + (p.nivel === k ? 1 : 0), 0);
    return n ? `<span class="micro-health-count-chip hcc-${k}" title="${n} ${r}">${_mpIco(k, '')}${n}</span>` : ''; }).join('');
  return niv + trat + _mpPend(ps).html;
}

// Botões de visão (Regional / Central / Material): à esquerda da busca, no
// cabeçalho da lista (Hugo, 09/12/2026). Com busca
// ficam esmaecidos — cada resultado aparece como o que ele é.
function _mpGruposHtml() {
  const g = _mp.grupo, busca = _mpTermos().length;
  const grupos = [['regional', 'ti-users-group', 'Por Regional — regional → central → itens'],
                  ['central', 'ti-building-warehouse', 'Por Central — central → itens'],
                  ['material', 'ti-box', 'Por Material — material → centrais']];
  return `<div class="micro-group-mode mp-grupos${busca ? ' mp-grupos-off' : ''}" role="group" aria-label="Agrupar a lista"${busca ? ' title="Com busca, cada resultado aparece como o que ele é (regional, central ou material)"' : ''}>${grupos.map(([k, ic, t]) =>
    `<button class="${g === k ? 'active' : ''}" onclick="muralPainelGrupo('${k}')" title="${t}" aria-label="${t}" aria-pressed="${g === k}"><i class="ti ${ic}"></i></button>`).join('')}</div>`;
}

// A aba só decide QUAIS ITENS aparecem; o número de cada grupo é sempre o
// total de todos os pares dele (fila + faixa + sem lançamento) — o mesmo do
// cabeçalho do painel e do card da Visão Micro (Hugo, 11/11/2026).
// Sem busca: a visão escolhida (Regional, Central ou Material). Com busca:
// cada termo aparece COMO O QUE ELE É — regional na seção Regionais, central
// em Centrais, material em Materiais —, qualquer que seja a visão (Hugo).
// Lista recolhível para a lateral (Hugo, 11/11/2026): vira uma faixa fina e o
// painel ocupa a largura; a escolha fica guardada neste navegador.
_mp.listaRecolhida = (() => { try { return localStorage.getItem('mural.listaRecolhida') === '1'; } catch (_) { return false; } })();
// Animação: a largura e o conteúdo da lista que JÁ está na tela transitam
// (CSS .mp-anim) e só no fim tudo é redesenhado — assim os gráficos do painel
// saem na largura final. O conteúdo novo entra com um fade (.entrando).
const MP_LISTA_ANIM_MS = 260;
function muralPainelLista() {
  if (_mp.listaAnim) return;
  _mp.listaRecolhida = !_mp.listaRecolhida;
  try { localStorage.setItem('mural.listaRecolhida', _mp.listaRecolhida ? '1' : '0'); } catch (_) { /* sem storage */ }
  if (typeof _hideTip === 'function') _hideTip();
  const lista = document.querySelector('#mural-root .mp-lista');
  if (!lista || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return muralRender();
  _mp.listaAnim = true; _mp.listaEntrando = true;
  // Congela a largura do conteúdo para ele não refluir enquanto a lista encolhe.
  [...lista.children].forEach(c => { c.style.width = c.offsetWidth + 'px'; });
  lista.classList.add('mp-anim');
  lista.classList.toggle('recolhida', _mp.listaRecolhida);
  setTimeout(() => { _mp.listaAnim = false; muralRender(); }, MP_LISTA_ANIM_MS);
}
// Aba da lista (menu de filtros): também vale na Mesa do analista (js/mesa.js).
const _mpDaAba = (p, aba) => aba === 'todos' ? !!(p.it || p.fx || p.sl) : aba === 'faixa' ? !!p.fx : aba === 'sem' ? !!p.sl
  : aba === 'erro' ? _mpPendFalta(p, 'os') : aba === 'integrar' ? _mpPendFalta(p, 'nf') : !!p.it;
function _mpListaHtml(todos) {
  const ent = _mp.listaEntrando ? ' entrando' : '';
  _mp.listaEntrando = false;
  if (_mp.listaRecolhida) {
    const n = todos.filter(p => p.it).length;
    return `<section class="mp-lista recolhida${ent}"><button class="mp-lista-abrir" onclick="muralPainelLista()" title="Mostrar a lista" aria-label="Mostrar a lista" aria-expanded="false">
      <i class="ti ti-layout-sidebar-left-expand"></i><span>Lista · ${n} na fila</span></button></section>`;
  }
  const s = _mp.sel, aba = _mp.aba, g = _mp.grupo, termos = _mpTermos();
  // Erro de saldo = par com OS pendente; Integrar = par com NF pendente (Hugo, 09/12/2026).
  // Todos = fila + faixa + sem lançamento juntos (Hugo, 09/12/2026).
  const daAba = (p) => _mpDaAba(p, aba);
  _mp._tratMemo = null;
  const vis = todos.filter(p => daAba(p) && (!_mp.trat || _mpTrat(p)[_mp.trat]));
  const rotAba = { todos: 'itens', fila: 'na fila', faixa: 'na faixa', sem: 'sem lançamento', erro: 'com erro de saldo', integrar: 'a integrar' }[aba];
  // Total de TODOS os pares do grupo (o mesmo que a linha mostra), não só dos listados.
  const tot = {};
  const totGrupo = (campo, k) => {
    if (!tot[campo]) { tot[campo] = new Map(); todos.forEach(p => tot[campo].set(p[campo], (tot[campo].get(p[campo]) || 0) + p.v)); }
    return Math.abs(tot[campo].get(k) || 0);
  };
  const ordenar = (m, campo) => [...m].sort((a, b) => totGrupo(campo, b[0]) - totGrupo(campo, a[0]));
  const plural = (n, s1, sN) => `${n} ${n === 1 ? s1 : sN}`;
  const tem = s.tipo !== 'geral'; // com seleção, o que está fora do caminho esmaece
  const itens = (ps, recuo, via) => ps.sort((a, b) => _mpPeso(b) - _mpPeso(a)).map(p => _mpItemLinha(p, s, recuo, via)).join('');
  const naCentral = s.tipo === 'central' || s.tipo === 'item';
  const ab = (via, t, k) => _mp.abertos.has([via, t, k].join('|'));

  const blocoMat = ([m, mps]) => {
    const aberta = (s.via === 'mat' && s.material === m && (s.tipo === 'material' || s.tipo === 'item')) || ab('mat', 'material', m);
    const ncent = new Set(mps.map(p => p.central)).size;
    return `<div class="mp-bloco${aberta ? ' aberto' : ''}">` + _mpGrupoLinha('material', { material: m }, m, `${plural(ncent, 'central', 'centrais')} · ${mps.length} ${rotAba}`,
      todos.filter(p => p.material === m), aberta, s.via === 'mat' && s.tipo === 'material' && s.material === m, 'mp-reg', tem && !aberta, 'mat', mps)
      + (aberta ? itens(mps, 'mp-item-1', 'mat') : '') + '</div>';
  };
  const blocoCen = ([c, cps]) => {
    const aberta = (s.via === 'cen' && s.central === c && naCentral) || ab('cen', 'central', c);
    return `<div class="mp-bloco${aberta ? ' aberto' : ''}">` + _mpGrupoLinha('central', { regional: cps[0].regional, central: c }, c, `${_moEsc(cps[0].regional)} · ${cps.length} ${rotAba}`,
      todos.filter(p => p.central === c), aberta, s.via === 'cen' && s.tipo === 'central' && s.central === c, 'mp-reg', tem && !aberta, 'cen', cps)
      + (aberta ? itens(cps, 'mp-item-1', 'cen') : '') + '</div>';
  };
  const blocoReg = ([reg, rps]) => {
    const aberta = (s.via === 'reg' && s.regional === reg && tem) || ab('reg', 'regional', reg);
    const centrais = ordenar(_mpAgrupar(rps, p => p.central), 'central');
    let h = `<div class="mp-bloco${aberta ? ' aberto' : ''}">` + _mpGrupoLinha('regional', { regional: reg }, reg, `${plural(centrais.length, 'central', 'centrais')} · ${rps.length} ${rotAba}`,
      todos.filter(p => p.regional === reg), aberta, s.tipo === 'regional' && s.regional === reg, 'mp-reg', tem && !aberta, 'reg', rps);
    if (!aberta) return h + '</div>';
    // Dentro da regional aberta: com uma central (ou item) escolhida, as outras centrais esmaecem.
    centrais.forEach(([c, cps]) => {
      const cAberta = (s.via === 'reg' && s.central === c && naCentral) || ab('reg', 'central', c);
      h += `<div class="mp-sub${cAberta ? ' aberto' : ''}">` + _mpGrupoLinha('central', { regional: reg, central: c }, c, `${cps.length} ${rotAba}`,
        todos.filter(p => p.central === c), cAberta, s.tipo === 'central' && s.central === c, 'mp-cen', naCentral && !cAberta, 'reg', cps);
      if (cAberta) h += itens(cps, '', 'reg');
      h += '</div>';
    });
    return h + '</div>';
  };

  let linhas = '', contar = vis;
  if (termos.length) {
    const casa = (txt) => { const n = normalizeText(txt); return termos.some(t => n.includes(t)); };
    const secao = (titulo, grupos, bloco) => grupos.length ? `<div class="mp-secao">${titulo} <b>${grupos.length}</b></div>` + grupos.map(bloco).join('') : '';
    linhas = secao('Regionais', ordenar(_mpAgrupar(vis.filter(p => casa(p.regional)), p => p.regional), 'regional'), blocoReg)
      + secao('Centrais', ordenar(_mpAgrupar(vis.filter(p => casa(p.central)), p => p.central), 'central'), blocoCen)
      + secao('Materiais', ordenar(_mpAgrupar(vis.filter(p => casa(p.material)), p => p.material), 'material'), blocoMat);
    contar = todos.filter(p => casa(p.regional) || casa(p.central) || casa(p.material));
  } else if (g === 'material') linhas = ordenar(_mpAgrupar(vis, p => p.material), 'material').map(blocoMat).join('');
  else if (g === 'central') linhas = ordenar(_mpAgrupar(vis, p => p.central), 'central').map(blocoCen).join('');
  else linhas = ordenar(_mpAgrupar(vis, p => p.regional), 'regional').map(blocoReg).join('');

  if (aba === 'semuso' && typeof suListaHtml === 'function') linhas = suListaHtml();
  return `<section class="mp-lista${ent}">
    <div class="mp-lista-head">
      <div class="mp-lista-linha">
        <button class="mp-lista-recolher" onclick="muralPainelInicio()" title="Início: volta ao painel geral, sem filtros nem busca" aria-label="Início"><i class="ti ti-home"></i></button>${_mpGruposHtml()}<label class="mp-busca"><i class="ti ti-search"></i><input id="mp-busca" type="text" placeholder="Buscar: regional, central, material… (separe por vírgula)" value="${_moEsc(_mp.busca)}" oninput="muralPainelBusca(this.value)" aria-label="Buscar regional, central ou material"></label>
        ${_mpFiltrosBtnHtml()}<button class="mp-lista-recolher" onclick="muralPainelLista()" title="Recolher a lista para a lateral" aria-label="Recolher a lista" aria-expanded="true"><i class="ti ti-layout-sidebar-left-collapse"></i></button>
      </div>
      ${aba === 'semuso' ? '' : _mpPendBtnsHtml(todos)}
    </div>
    <div class="mp-lista-corpo">${linhas || `<div class="empty-state" style="padding:24px"><p>${termos.length ? (contar.length ? 'Nada nesta aba — o número de cada aba mostra onde está.' : 'Nada encontrado.') : 'Nada com esses filtros.'}</p></div>`}</div>
  </section>`;
}
// ── Menu de filtros (Hugo, 09/12/2026) ────────────────────────────────────
// Um botão antes do "recolher a lista": abre um menu com todos os filtros —
// Aba da lista, Tratativa e os de dimensão (regional, central, categoria,
// material, nível, tipo) — para o analista marcar de uma vez e Aplicar. A
// busca fica no cabeçalho da lista. O menu vive no <body> (não é refeito pelo
// muralRender), trabalha numa cópia (_fm) e acompanha o botão (_mpFmSeguir).
const MP_FM_ABAS = [['todos', 'Todos'], ['fila', 'Fila'], ['faixa', 'Na faixa'], ['sem', 'Sem lançamento'], ['erro', 'Erro de saldo'], ['integrar', 'Integrar'], ['semuso', 'Sem uso']];
let _fm = null;
function _mpFiltrosQtd() {
  return MURAL_FILTROS.filter(x => !x.oculto && _mo.f[x.k].size).length + (_mp.aba !== 'todos' ? 1 : 0) + (_mp.trat ? 1 : 0);
}
function _mpFiltrosBtnHtml() {
  const n = _mpFiltrosQtd();
  return `<button class="mp-lista-recolher mp-lista-filtro${n ? ' on' : ''}" onclick="muralFiltroMenu(this)" title="Filtros: todos de uma vez" aria-label="Filtros" aria-haspopup="dialog"><i class="ti ti-filter"></i>${n ? `<b>${n}</b>` : ''}</button>`;
}
function _mpFmOpcoesHtml(k, q = '') {
  const def = _muralFiltroDef(k), nome = def.nome || (v => v), t = normalizeText(q.trim());
  const lista = _muralOpcoes(k, _mo._ultItens || []).filter(v => !t || normalizeText(String(nome(v))).includes(t));
  return lista.map(v => `<label class="micro-filter-option"><input type="checkbox" data-k="${k}" data-v="${_moEsc(v)}" ${_fm.f[k].has(v) ? 'checked' : ''} onchange="muralFmMarcar(this)">
    <span class="micro-filter-option-label" title="${_moEsc(nome(v))}">${_moEsc(nome(v))}</span></label>`).join('') || '<div class="mp-fm-vazio">Nenhum resultado</div>';
}
// Escolha única (aba, tratativa): grupo com rádios; o resumo mostra a escolha.
function _mpFmUnicoHtml(campo, rot, icone, itens) {
  const at = itens.find(([k]) => k === _fm[campo]) || itens[0];
  return `<details class="mp-fm-g"><summary><i class="ti ${icone}"></i>${rot}<span class="mp-fm-v">${_moEsc(at[1])}</span><i class="ti ti-chevron-down"></i></summary>
    <div class="mp-fm-op">${itens.map(([k, r]) => `<label class="micro-filter-option"><input type="radio" name="mp-fm-${campo}" data-c="${campo}" data-v="${k}" ${k === at[0] ? 'checked' : ''} onchange="muralFmEscolher(this)">
      <span class="micro-filter-option-label">${_moEsc(r)}</span></label>`).join('')}</div></details>`;
}
function _mpFmHtml() {
  const grupos = MURAL_FILTROS.filter(x => !x.oculto).map(x => `<details class="mp-fm-g" data-k="${x.k}"${_fm.f[x.k].size ? ' open' : ''}>
      <summary><i class="ti ${x.icon}"></i>${x.label}<b class="mp-fm-n">${_fm.f[x.k].size || ''}</b><i class="ti ti-chevron-down"></i></summary>
      <input class="micro-filter-search" type="text" placeholder="Buscar ${x.label.toLowerCase()}…" oninput="muralFmBuscar('${x.k}', this.value)">
      <div class="mp-fm-op" id="mp-fm-op-${x.k}">${_mpFmOpcoesHtml(x.k)}</div></details>`).join('');
  return `<div class="mp-fm-cab"><b><i class="ti ti-filter"></i> Filtros</b><button type="button" class="mp-fm-x" onclick="muralFmFechar()" aria-label="Fechar"><i class="ti ti-x"></i></button></div>
    <div class="mp-fm-corpo">
      ${_mpFmUnicoHtml('aba', 'Aba da lista', 'ti-list', MP_FM_ABAS)}
      ${_mpFmUnicoHtml('trat', 'Tratativa', 'ti-filter', [['', 'Todas'], ...Object.entries(MP_TRAT).map(([k, v]) => [k, v[0]])])}
      ${grupos}
    </div>
    <div class="mp-fm-rod"><button class="btn btn-filter-clear" onclick="muralFmLimpar()"><i class="ti ti-filter-off"></i> Limpar tudo</button><span></span>
      <button class="btn" onclick="muralFmFechar()">Cancelar</button><button class="btn btn-primary" onclick="muralFmAplicar()"><i class="ti ti-check"></i> Aplicar</button></div>`;
}
// Acompanha o botão (rolagem, redimensionar, lista redesenhada); some se o botão sumir.
function _mpFmSeguir(m) {
  if (!m.isConnected) return;
  const b = document.querySelector('#mural-root .mp-lista-filtro, #mesa-root .mp-lista-filtro');
  m.style.visibility = b ? '' : 'hidden';
  if (b) {
    const r = b.getBoundingClientRect(), w = m.offsetWidth, top = Math.round(r.bottom + 6), left = Math.round(Math.max(12, Math.min(r.right - w, innerWidth - w - 12))), pos = `${top},${left}`;
    if (m._pos !== pos) { m._pos = pos; m.style.cssText += `;top:${top}px;left:${left}px;max-height:${Math.max(200, innerHeight - top - 12)}px`; }
  }
  requestAnimationFrame(() => _mpFmSeguir(m));
}
function muralFiltroMenu() {
  if (_fm) return muralFmFechar();
  _fm = { f: Object.fromEntries(MURAL_FILTROS.map(x => [x.k, new Set(_mo.f[x.k])])), aba: _mp.aba, trat: _mp.trat || '' };
  const m = document.createElement('div');
  m.id = 'mp-fm'; m.className = 'mp-fm'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Filtros');
  m.style.width = Math.min(400, innerWidth - 24) + 'px';
  m.innerHTML = _mpFmHtml();
  document.body.appendChild(m);
  _mpFmSeguir(m);
}
function muralFmFechar() { document.getElementById('mp-fm')?.remove(); _fm = null; }
function muralFmMarcar(el) {
  const c = _fm.f[el.dataset.k];
  el.checked ? c.add(el.dataset.v) : c.delete(el.dataset.v);
  document.querySelector(`#mp-fm .mp-fm-g[data-k="${el.dataset.k}"] .mp-fm-n`).textContent = c.size || '';
}
function muralFmBuscar(k, q) { document.getElementById(`mp-fm-op-${k}`).innerHTML = _mpFmOpcoesHtml(k, q); }
function muralFmEscolher(el) {
  _fm[el.dataset.c] = el.dataset.v;
  const d = el.closest('details');
  d.querySelector('.mp-fm-v').textContent = el.nextElementSibling.textContent;
  d.open = false;
}
function muralFmLimpar() {
  MURAL_FILTROS.forEach(x => { _fm.f[x.k] = new Set(); });
  _fm.aba = 'todos'; _fm.trat = '';
  document.getElementById('mp-fm').innerHTML = _mpFmHtml();
}
function muralFmAplicar() {
  MURAL_FILTROS.forEach(x => { _mo.f[x.k] = new Set(_fm.f[x.k]); });
  _mp.aba = _fm.aba; _mp.trat = _fm.trat;
  muralFmFechar();
  muralRender();
}
// Fora do menu ou Esc = Cancelar.
document.addEventListener('click', e => { if (_fm && e.target.isConnected && !e.target.closest('#mp-fm, .mp-lista-filtro')) muralFmFechar(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && _fm) muralFmFechar(); });

// ── Considerar NFs / OS pendentes (Hugo, 07/12/2026) ──────────────────────
// Vale para o que está selecionado (Geral = tudo o que os filtros mostram) e
// usa o mesmo estado da Micro (ui.js). Cores da Micro: verde = NF, vermelho =
// OS, destaque = ambos.
const _mpPendNoPar = (p, tipo) => pendMateriais(p.central, tipo).has(p.material);
// Pendente e ainda não considerada — o que entra em Erro de saldo / Integrar.
const _mpPendFalta = (p, tipo) => _mpPendNoPar(p, tipo) && !pendConsidera(p.central, p.material, tipo);
function _mpPendAlvos(todos, tipo) {
  const s = _mp.sel;
  return todos.filter(p => (s.tipo === 'geral' || (s.tipo === 'item' ? p.central === s.central && p.material === s.material : _mpNoEscopo(p, s)))
    && _mpPendNoPar(p, tipo));
}
function _mpPendBtnsHtml(todos) {
  const onde = { geral: 'em tudo o que está na lista', regional: 'na regional selecionada', central: 'na central selecionada',
    material: 'no material selecionado', item: 'neste item' }[_mp.sel.tipo];
  // E-mails e Exportar HTML ficam aqui, antes de NF/OS (Hugo, 10/12/2026).
  return `<div class="mp-pend-btns">${typeof _mpExportarBtnHtml === 'function' ? _mpExportarBtnHtml() : ''}${[['nf', 'NF', 'NFs'], ['os', 'OS', 'OS']].map(([t, rot, plural]) => {
    const alvos = _mpPendAlvos(todos, t), n = alvos.filter(p => pendConsidera(p.central, p.material, t)).length;
    const pares = new Set(alvos.map(p => _mpChave(p.central, p.material)));
    const docs = [...new Set(alvos.map(p => p.central))].reduce((tot, c) =>
      tot + (window._pendCache[c]?.[t === 'nf' ? 'pendNF' : 'pendOS'] || []).filter(e => pares.has(_mpChave(c, e.material || '—'))).length, 0);
    const todosOn = n > 0 && n === alvos.length;
    const title = !alvos.length ? `Nenhuma ${rot} pendente ${onde}` : `Ver as ${plural} pendentes ${onde}`;
    const tChk = `${todosOn ? 'Desconsiderar' : 'Considerar'} as ${plural} pendentes ${onde}${n && !todosOn ? ' (hoje só parte está considerada)' : ''}`;
    // Só o quadradinho considera/desconsidera; o resto do botão abre as pendências (como na Micro).
    return `<button class="pend-integ-chip pend-integ-chip-${t} pend-considerar-btn${n ? ' pend-considerar-ativo' : ''}" onclick="muralPendAbrir('${t}')" title="${title}" aria-pressed="${todosOn ? 'true' : n ? 'mixed' : 'false'}"${alvos.length ? '' : ' disabled'}>
      <span class="pend-chk" role="checkbox" aria-checked="${todosOn ? 'true' : n ? 'mixed' : 'false'}" aria-label="${tChk}" title="${tChk}" onclick="event.stopPropagation(); muralPendConsiderar('${t}')"><i class="ti ${todosOn ? 'ti-square-check' : n ? 'ti-square-minus' : 'ti-square'}"></i></span>${rot}<span class="pend-count-badge">${docs}</span></button>`;
  }).join('')}</div>`;
}
// Abre o modal de pendências da Micro com as NFs/OS do escopo (Hugo, 10/12/2026).
function muralPendAbrir(tipo) {
  const alvos = _mpPendAlvos(_mp._todos || [], tipo), s = _mp.sel;
  if (!alvos.length) return;
  const pares = new Set(alvos.map(p => _mpChave(p.central, p.material)));
  const itens = [...new Set(alvos.map(p => p.central))].flatMap(c =>
    (window._pendCache[c]?.[tipo === 'nf' ? 'pendNF' : 'pendOS'] || [])
      .filter(e => pares.has(_mpChave(c, e.material || '—'))).map(e => ({ ...e, central: c, material: e.material || '—', um: e.um || 'kg' })));
  const rotulo = { geral: 'tudo o que está na lista', regional: s.regional, central: s.central, material: s.material, item: `${s.central} · ${s.material}` }[s.tipo];
  openPendIntegModal({ dataset: { tipo: tipo.toUpperCase(), escopo: 'multi', prefixo: 'Escopo', rotulo, items: encodeURIComponent(JSON.stringify(itens)) } });
}
function muralPendConsiderar(tipo) {
  const alvos = _mpPendAlvos(_mp._todos || [], tipo);
  if (!alvos.length) return;
  const ligar = !alvos.every(p => pendConsidera(p.central, p.material, tipo));
  _anComOverlay(ligar ? 'Considerando pendentes' : 'Desconsiderando pendentes', 'Recalculando a análise…', () => {
    const centrais = [], materiais = new Set();
    _mpAgrupar(alvos, p => p.central).forEach((ps, c) => {
      const ms = ps.map(p => p.material);
      if (!pendMarcar(c, tipo, ms, ligar)) return;
      centrais.push(c); ms.forEach(m => materiais.add(m));
    });
    pendAtualizarTelas(centrais, [...materiais]);
  });
}
// Pinta tudo o que está na tela e aponta para um escopo (data-t) com
// pendentes consideradas; o cabeçalho do painel acompanha a seleção.
function _mpPintar() {
  const bits = new Map(); // escopo → 1 = NF, 2 = OS
  const marcar = (k, b) => bits.set(k, (bits.get(k) || 0) | b);
  (_mp._todos || []).forEach(p => {
    const b = (pendConsidera(p.central, p.material, 'nf') && _mpPendNoPar(p, 'nf') ? 1 : 0)
      | (pendConsidera(p.central, p.material, 'os') && _mpPendNoPar(p, 'os') ? 2 : 0);
    if (b) [`item:${p.central}|${p.material}`, `central:${p.central}`, `regional:${p.regional}`, `material:${p.material}`].forEach(k => marcar(k, b));
  });
  if (!bits.size) return;
  const chave = (t, r, c, m) => t === 'item' ? `item:${c}|${m}` : t === 'central' ? `central:${c}` : t === 'regional' ? `regional:${r}` : `material:${m}`;
  const pintar = (el, k) => { const b = bits.get(k); if (el && b) el.classList.add(['mp-pc-nf', 'mp-pc-os', 'mp-pc-ambos'][b - 1]); };
  document.querySelectorAll('#mural-root [data-t]:not(.mo-link)').forEach(el => {
    const d = el.dataset;
    pintar(el.classList.contains('mp-cc-cab') ? el.closest('.mp-cc') : el, chave(d.t, d.r, d.c, d.m));
  });
  const s = _mp.sel;
  if (s.tipo !== 'geral') pintar(document.querySelector('#mural-root .mp-cab, #mp-rx'), chave(s.tipo, s.regional, s.central, s.material));
}

// ── Compra × consumo por mês (Hugo, 07/12/2026) ───────────────────────────
// Compra = 101/801 menos os estornos 102/802 (REP_COMPRA, a das Reposições);
// consumo = 201/202. Cada barra é o mês inteiro, com os últimos 7 dias em cor
// cheia (é quando a central deve baixar o estoque). Transferências entre
// centrais ficam fora das barras e aparecem no balão.
const MP_CM_TRANSF = new Set(['861', '862', '863', '864']);

// 'AAAA-MM' → [compra, compra nos últimos 7 dias, consumo, idem, transferências].
function _mpCmAcumular(mapa, recs, ate, dia) {
  recs.forEach(r => {
    const cod = normMov(r.movimento);
    const i = REP_COMPRA.has(cod) ? 0 : MOV_NAT_SAIDA.has(cod) ? 2 : MP_CM_TRANSF.has(cod) ? 4 : -1;
    if (i < 0) return;
    const d = parseDate(r.dtLanc);
    if (!d || d > ate || (!r._sintetico && !getCatKeyDoCadastro(r.materialOriginal))) return;
    const ano = d.getFullYear(), mes = d.getMonth(), k = dia ? localISODate(d) : ano + '-' + String(mes + 1).padStart(2, '0');
    let m = mapa.get(k);
    if (!m) mapa.set(k, m = [0, 0, 0, 0, 0]);
    const kg = i === 2 ? -num(r.peso) : num(r.peso);
    m[i] += kg;
    if (i < 4 && d.getDate() > new Date(ano, mes + 1, 0).getDate() - 7) m[i + 1] += kg;
  });
  return mapa;
}
const _mpCmAte = () => { const d = new Date(muralPeriodo().fim); d.setHours(23, 59, 59, 999); return d; };
// Meses de um par: uma passada só no SAP dele, com cache por análise.
function _mpCmPar(p) {
  const k = _mpChave(p.central, p.material);
  if (!_mp.cm.has(k)) _mp.cm.set(k, _mpCmAcumular(new Map(), getSapIndex().byCentralMat.get(p.central)?.get(p.material) || [], _mpCmAte()));
  return _mp.cm.get(k);
}
function _mpCmEscopo(ps, dia) { // dia: chaves 'AAAA-MM-DD' em vez de 'AAAA-MM' (sem cache)
  _mpConferirCaches();
  const tot = new Map();
  const somar = (m) => m.forEach((v, k) => { const t = tot.get(k); if (t) v.forEach((x, i) => { t[i] += x; }); else tot.set(k, v.slice()); });
  ps.forEach(p => {
    somar(dia ? _mpCmAcumular(new Map(), getSapIndex().byCentralMat.get(p.central)?.get(p.material) || [], _mpCmAte(), true) : _mpCmPar(p));
    const consideradas = pendSinteticos(p.central, p.material); // NF/OS consideradas, como na Micro
    if (consideradas.length) somar(_mpCmAcumular(new Map(), consideradas, _mpCmAte(), dia));
  });
  return tot;
}
// Giro e cobertura sob demanda (_mpDepois guarda o escopo em _mp._giro); false = o painel mudou no meio.
async function _mpGiroCalcular(ced = { t: performance.now() }) {
  const g = _mp._giro;
  if (!g || g.gen !== _mp.gen || g.feito || g.rodando) return true;
  g.rodando = true;
  const { ps, s, gen } = g;
  try {
    for (let i = 0; i < ps.length; i++) {
      _mpCmPar(ps[i]);
      await muralCederTempo(ced); if (gen !== _mp.gen) return false;
    }
    _mp._cm = _mpCmEscopo(ps);
    const cm = document.getElementById('mp-cm');
    if (cm) cm.innerHTML = _mpCmHtml(_mp._cm, cm.clientWidth, _mpCmMeses(s), ps);
    const giro = document.getElementById('mp-giro');
    if (giro) { giro.innerHTML = _mpGiroHtml(ps, s); _mpPintar(); }
    g.feito = true;
  } catch (err) { // nunca ficar em "calculando…": mostra o erro, e clicar de novo tenta outra vez
    console.error('[Operações] Erro no Giro e cobertura:', err);
    ['mp-cm', 'mp-giro'].forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = `<span class="mo-hint" style="color:var(--red)">Não foi possível calcular: ${_moEsc(err.message || String(err))}</span>`; });
  } finally { g.rodando = false; }
  return true;
}
// Meses exibidos: os fechados antes do período (na regional, os do seletor do
// inventário) + cada mês do período, até o fim dele.
function _mpCmMeses(s) {
  const P = muralPeriodo(), disp = _mpInvMesesDisp();
  const sel = ['regional', 'central', 'material'].includes(s.tipo) ? _mpInvSel() : new Set([...disp.slice(-MURAL_RX_MESES).map(m => m.chave), 'mes']);
  const meses = disp.filter(m => sel.has(m.chave));
  if (!sel.has('mes')) return meses;
  for (let d = new Date(P.ini.getFullYear(), P.ini.getMonth(), 1); d <= P.fim; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const ult = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    meses.push({ chave: localISODate(d).slice(0, 7), rot: d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '/' + String(d.getFullYear()).slice(2),
      parcial: localISODate(ult) > localISODate(P.fim) ? fmtPtDate(P.fim).slice(0, 5) : '' });
  }
  return meses;
}
// Barras verticais lado a lado (compra e consumo), com os números em tabela.
// mat: as barras são materiais (um dia só): cor cheia, sem os 7 dias, nomes inclinados.
function _mpCmHtml(tot, larg, meses, ps, mat) {
  if (ps) _mp._cmPs = ps; // escopo do clique no mês (muralCmDia)
  const dados = meses.map(m => ({ ...m, v: tot.get(m.chave) || [0, 0, 0, 0, 0] }));
  if (!dados.some(d => d.v.some(x => x))) return '<p class="mo-hint">Sem compra nem consumo no SAP nesses meses.</p>';
  const L = 92, R = 8, W = Math.max(560, Math.round(larg || 700), mat ? L + R + dados.length * 44 : 0), H = mat ? 300 : 240, T = 12, base = H - (mat ? 100 : 42);
  const max = Math.max(1, ...dados.flatMap(d => [d.v[0], d.v[2]]));
  const f = (n) => n.toFixed(1), y = (v) => base - Math.max(0, v) / max * (base - T);
  const slot = (W - L - R) / dados.length, bw = Math.max(5, Math.min(26, slot * 0.34));
  const svg = [0, 0.5, 1].map(k => `<line x1="${L}" x2="${W - R}" y1="${f(y(max * k))}" y2="${f(y(max * k))}" stroke="var(--border)"/>
    <text x="${L - 8}" y="${f(y(max * k) + 4)}" text-anchor="end" class="mo-rx-ax">${_moPeso(max * k)}</text>`);
  const pct = (a, b) => b > 0 ? ` (${Math.round(a / b * 100)}%)` : '';
  dados.forEach((d, i) => {
    const cx = L + slot * i + slot / 2, [c, cs, s, ss, tr] = d.v;
    [[c, cs, 'var(--green)', cx - bw - 1], [s, ss, 'var(--red)', cx + 1]].forEach(([valor, sem, cor, x]) => {
      const total = Math.max(0, valor), fim = Math.min(total, Math.max(0, sem)), resto = total - fim;
      if (resto > 0) svg.push(`<rect x="${f(x)}" y="${f(y(resto))}" width="${f(bw)}" height="${f(base - y(resto))}" fill="${cor}" opacity=".38"/>`);
      if (fim > 0) svg.push(`<rect x="${f(x)}" y="${f(y(total))}" width="${f(bw)}" height="${f(Math.max(1, y(resto) - y(total) - (resto > 0 ? 2 : 0)))}" rx="2" fill="${cor}"/>`);
    });
    svg.push(mat ? `<text transform="translate(${f(cx + 4)} ${base + 14}) rotate(-40)" text-anchor="end" class="mo-rx-ax" style="fill:var(--text2)">${_moEsc(d.rot)}</text>`
      : `<text x="${f(cx)}" y="${H - 24}" text-anchor="middle" class="mo-rx-ax" style="fill:var(--text2)">${_moEsc(d.rot)}</text>`);
    if (d.parcial) svg.push(`<text x="${f(cx)}" y="${H - 8}" text-anchor="middle" class="mo-rx-ax">até ${d.parcial}</text>`);
    const grade = (mat ? _moRxLinha('Compra', _moPeso(c)) + _moRxLinha('Consumo', _moPeso(s))
      : _moRxLinha('Compra', _moPeso(c)) + _moRxLinha('· últimos 7 dias', _moPeso(cs) + pct(cs, c))
      + _moRxLinha('Consumo', _moPeso(s)) + _moRxLinha('· últimos 7 dias', _moPeso(ss) + pct(ss, s)))
      + _moRxLinha('Compra − consumo', _moPesoSinal(c - s)) + (Math.abs(tr) > 0.5 ? _moRxLinha('Transferências (líquido)', _moPesoSinal(tr)) : '');
    svg.push(`<rect class="mo-rx-pt" x="${f(cx - slot / 2)}" y="${T}" width="${f(slot)}" height="${base - T}" fill="transparent" data-tip="${_moRxTip('#10b981', d.tip || d.rot, d.parcial ? 'até ' + d.parcial : '', grade)}" data-col="#10b981"${/^\d{4}-\d\d$/.test(d.chave) ? ` data-mes="${d.chave}" data-rot="${_moEsc(d.rot)}" data-ate="${d.parcial || ''}" onclick="muralCmDia(this)"` : /^\d{4}-\d\d-\d\d$/.test(d.chave) ? ` data-dia="${d.chave}" data-rot="${_moEsc(d.tip)}" onclick="muralCmCompra(this)" style="cursor:pointer"` : ''}/>`);
  });
  const leg = [['Compra', 'green'], ['Consumo', 'red']].map(([n, c]) => mat ? `<span><i style="background:var(--${c})"></i>${n}</span>`
    : `<span><i style="background:var(--${c})"></i>${n} · últimos 7 dias</span>
    <span><i style="background:var(--${c});opacity:.38"></i>${n} · resto do mês</span>`).join('');
  const td = (v) => `<td class="mono">${v}</td>`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Compra e consumo por mês">${svg.join('')}</svg>
    <div class="mp-inv-leg">${leg}${mat ? '' : /^\d{4}-\d\d$/.test(meses[0]?.chave) ? '<span class="mo-hint">Clique num mês para ver por dia</span>' : '<span class="mo-hint">Clique num dia para ver por material</span>'}</div>
    <details><summary class="mo-hint">Ver os números</summary><table class="mp-tab"><thead><tr><th>${mat ? 'Material' : 'Mês'}</th><th>Compra</th>${mat ? '' : '<th>Últimos 7 dias</th>'}<th>Consumo</th>${mat ? '' : '<th>Últimos 7 dias</th>'}</tr></thead>
      <tbody>${dados.map(d => `<tr><td>${_moEsc(mat ? d.tip : d.rot)}${d.parcial ? ' (até ' + d.parcial + ')' : ''}</td>${td(_moPeso(d.v[0]))}${mat ? '' : td(_moPeso(d.v[1]) + pct(d.v[1], d.v[0]))}${td(_moPeso(d.v[2]))}${mat ? '' : td(_moPeso(d.v[3]) + pct(d.v[3], d.v[2]))}</tr>`).join('')}</tbody></table></details>`;
}

// Clique num mês: as mesmas barras, dia a dia (Hugo, 10/12/2026). "Meses" volta.
function muralCmDia(el) {
  const host = el.closest('.mp-cm'), ps = _mp._cmPs;
  if (!host || !ps) return;
  if (typeof _hideTip === 'function') _hideTip();
  const { mes, rot, ate } = el.dataset, [a, mm] = mes.split('-'), n = parseInt(ate) || new Date(+a, +mm, 0).getDate();
  const dias = Array.from({ length: n }, (_, i) => { const d = String(i + 1).padStart(2, '0'); return { chave: `${mes}-${d}`, rot: String(i + 1), tip: `${d}/${mm}/${a}` }; });
  host._meses = host.innerHTML;
  host.innerHTML = `<div class="mp-cm-dia"><button class="mo-link" onclick="muralCmMeses(this)"><i class="ti ti-arrow-left"></i> Meses</button><b>${rot}${ate ? ' (até ' + ate + ')' : ''} · por dia</b></div>`
    + _mpCmHtml(_mpCmEscopo(ps, true), host.clientWidth, dias);
}
function muralCmMeses(btn) { const h = btn.closest('.mp-cm'); if (h?._meses) { h.innerHTML = h._meses; h._meses = null; } }

// Clique num dia: o mesmo gráfico, agora por material (Hugo, 10/12/2026), com a
// compra (verde) e o consumo (vermelho) daquele dia. Compra = REP_COMPRA já com
// os estornos; consumo = 201/202. Linhas = materiais; no Material, as centrais.
// "Dias" volta ao gráfico por dia.
function muralCmCompra(el) {
  const host = el.closest('.mp-cm'), ps = _mp._cmPs;
  if (!host || !ps) return;
  if (typeof _hideTip === 'function') _hideTip();
  const dia = el.dataset.dia, porC = _mp.sel.tipo === 'material', linhas = new Map();
  ps.forEach(p => {
    const recs = (getSapIndex().byCentralMat.get(p.central)?.get(p.material) || []).concat(pendSinteticos(p.central, p.material));
    const v = _mpCmAcumular(new Map(), recs.filter(r => { const d = parseDate(r.dtLanc); return d && localISODate(d) === dia; }), _mpCmAte(), true).get(dia);
    if (!v || (v[0] <= 0 && v[2] <= 0)) return;
    const nome = porC ? p.central : p.material, l = linhas.get(nome) || { nome, c: 0, s: 0 };
    l.c += Math.max(0, v[0]); l.s += Math.max(0, v[2]);
    linhas.set(nome, l);
  });
  const ls = [...linhas.values()].sort((a, b) => (b.c + b.s) - (a.c + a.s)), un = porC ? 'centra' : 'materia';
  const tot = new Map(ls.map((l, i) => ['m' + i, [l.c, l.c, l.s, l.s, 0]]));
  const mats = ls.map((l, i) => ({ chave: 'm' + i, rot: l.nome.length > 22 ? l.nome.slice(0, 21) + '…' : l.nome, tip: l.nome }));
  host._dias = host.innerHTML;
  host.innerHTML = `<div class="mp-cm-dia"><button class="mo-link" onclick="muralCmDias(this)"><i class="ti ti-arrow-left"></i> Dias</button><b>${_moEsc(el.dataset.rot)} · por ${porC ? 'central' : 'material'}</b>
      <span class="mo-hint">${ls.length} ${un}${ls.length === 1 ? 'l' : 'is'}</span></div>`
    + (ls.length ? _mpCmHtml(tot, host.clientWidth, mats, null, true) : '<p class="mo-hint">Sem compra nem consumo neste dia.</p>');
}
function muralCmDias(btn) { const h = btn.closest('.mp-cm'); if (h?._dias) { h.innerHTML = h._dias; h._dias = null; } }

// ── Giro & cobertura do período (Hugo, 07/12/2026) ────────────────────────
// As MESMAS contas do relatório Giro por Usina, por central (regional e
// material) ou por material (central). NF/OS consideradas entram em
// Entradas/Saídas, como na Micro.
// ponytail: mês já fechado é calculado ao vivo, sem a fotografia do Gerencial.
function _mpGiroHtml(ps, s) {
  const R = window.__analiticoResults, dtIni = window.__analiticoDtIni, dtFim = window.__analiticoDtFim;
  if (!R || typeof _dgmCoberturaInfo !== 'function') return '';
  const porMat = s.tipo === 'central' || s.tipo === 'item';
  const dias = _dgGiroPeriodoEstimado(R);
  const daCentral = new Map(R.map(r => [r.central, r])), grupos = new Map(), linhas = new Map();
  const total = { entradas: 0, saidas: 0, estMedio: 0 };
  ps.forEach(p => {
    const r = daCentral.get(p.central);
    if (!r) return;
    if (!grupos.has(p.central)) grupos.set(p.central, { sap: _mpAgrupar(r.sapNoPeriodo.filter(x => !x._sintetico), x => x.material || '—'), lanc: _mpAgrupar(r.lancsNoPeriodo, x => x.material || '—') });
    const g = grupos.get(p.central);
    const sap = (g.sap.get(p.material) || []).concat(pendSinteticos(p.central, p.material));
    const snap = _giroSnapshotMaterial({ central: p.central, mat: p.material, lancs: g.lanc.get(p.material) || [], sap, dtIni, dtFim, catKey: r.materialCatKeyMap?.get(p.material) || null });
    const nome = porMat ? p.material : p.central;
    if (!linhas.has(nome)) linhas.set(nome, { entradas: 0, saidas: 0, estMedio: 0, regional: p.regional });
    const l = linhas.get(nome), saidas = _consumoKgSaidas(sap), estMedio = (snap.pesoIni + snap.pesoFim) / 2;
    [l, total].forEach(t => { t.entradas += snap.totalEnt; t.saidas += saidas; t.estMedio += estMedio; });
  });
  if (!linhas.size) return '<p class="mo-hint">Sem dados no período.</p>';
  const medir = (v) => { const it = _giroMetricas(v.entradas, v.saidas, v.estMedio, dias); it.nivel = _giroNivelInfo(it); return it; };
  const rows = [...linhas].map(([nome, v]) => ({ nome, regional: v.regional, ...medir(v) })).sort((a, b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro);
  const chip = (texto, cor, icone, ajuda) => `<span class="mo-status" style="--sc:${cor}" title="${_dgmTitle(ajuda)}">${icone ? `<i class="ti ${icone}"></i> ` : ''}${texto}</span>`;
  const cels = (it) => {
    const ab = _dgrAbastInfo(it.entradas, it.saidas, it.giro >= 1 ? 'alto' : 'baixo'), cob = _dgmCoberturaInfo(it.cobertura);
    return `<td>${chip(it.nivel.label, _dgrNivelCor(it.nivel.level), null, _dgmAjudaNivel(it))}</td>
      <td class="mono">${_moPeso(it.entradas)}</td><td class="mono">${_moPeso(it.saidas)}</td>
      <td>${chip(ab.texto, ab.cor, ab.icone, _dgmAjudaAbast(it))}</td><td class="mono">${_moPeso(it.estMedio)}</td>
      <td>${chip(it.giro.toFixed(2) + '×', _dgrGiroCor(it.giro), null, _dgmAjudaGiro(it))}</td>
      <td>${chip(cob.texto, cob.cor, cob.icone, _dgmAjudaCobertura(it, dias))}</td>`;
  };
  const nomeHtml = (l) => s.tipo === 'item' ? _moEsc(l.nome) : `<button class="mp-tab-nome" ${s.tipo === 'regional'
    ? _mpLinhaAttrs('central', { regional: l.regional, central: l.nome })
    : _mpLinhaAttrs('item', { regional: l.regional, central: porMat ? s.central : l.nome, material: porMat ? l.nome : s.material })}>${_moEsc(l.nome)}</button>`;
  return `<table class="mp-tab"><thead><tr><th>${porMat ? 'Material' : 'Central'}</th>${_DGM_COLUNAS.slice(1, 8).map(c => `<th title="${_dgmAjudaTexto(c)}">${c.label}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(l => `<tr><td>${nomeHtml(l)}</td>${cels(l)}</tr>`).join('')}</tbody>
    ${rows.length > 1 ? `<tfoot><tr><td>Total</td>${cels(medir(total))}</tr></tfoot>` : ''}</table>`;
}

const _mpHistGiroHtml = () => `<div class="mp-card"><h4 class="mp-tit">Compra × consumo por mês <span class="mo-hint">SAP · os últimos 7 dias de cada mês em cor cheia</span></h4>
    <div id="mp-cm" class="mp-cm"><span class="mo-hint">Calculando…</span></div></div>
  <div class="mp-card"><h4 class="mp-tit">Giro &amp; cobertura <span class="mo-hint">período do Analítico · mesmas contas do relatório Giro por Usina</span></h4>
    <div id="mp-giro" class="mp-giro"><span class="mo-hint">Calculando…</span></div></div>`;

// No Raio-X: o mesmo histórico e o mesmo giro, só deste par.
function _mpRxConsumoHtml(central, material, sec) {
  if (!window.__analiticoResults) return ['', ''];
  const ps = [{ central, material }], s = { tipo: 'item' };
  return [sec('ti-chart-bar', 'Compra × consumo por mês', `<div class="mp-cm">${_mpCmHtml(_mpCmEscopo(ps), _moRxDim.W, _mpCmMeses(s), ps)}</div>`),
    sec('ti-rotate', 'Giro & cobertura do período', `<div class="mp-giro">${_mpGiroHtml(ps, s)}</div>
      <p class="mo-hint">A Cobertura usa o estoque médio e os dias entre o 1º e o último lançamento; a Autonomia acima usa o Est. Final e dias corridos.</p>`)];
}

// ── Painel (direita) ──────────────────────────────────────────────────────

// Na regional as pílulas de contagem ficam ocultas no PC (o filtro de
// criticidade já tem os números) e aparecem no celular, no lugar das
// chamadas do donut, que ficam ilegíveis em tela pequena (modules.css).
function _mpDonutCaixa(tipo) {
  return `<div class="macro-donut-area"><svg id="chart-${tipo}-donut" viewBox="0 0 420 300" width="100%" height="300" style="display:block;overflow:visible"></svg></div>
    <div class="macro-summary-row" id="chart-${tipo}-summary"></div>`;
}

// Ranking de Criticidade (Crítico/Urgente/Atenção): os corpos são preenchidos por
// _renderCrankPanel (macro.js) a partir de window._rankByLevel — ver _mpRankPintar.
function _mpRankHtml() {
  return `<div class="mp-card"><h4 class="mp-tit">Ranking de Criticidade</h4>
<!-- Botões de relatório -->
          <div class="mp-rk-btns" style="display:flex;justify-content:flex-end;gap:10px">
            <button class="btn btn-primary" onclick="abrirModalCategoriasRelatorio('diretoria')" style="gap:7px;font-size:13px;padding:8px 18px;border-radius:8px;cursor:pointer;display:flex;align-items:center">
              <i class="ti ti-chart-pie" style="font-size:15px"></i>
              <span>Visão Diretoria</span>
            </button>
            <button class="btn btn-primary" onclick="abrirModalCategoriasRelatorio('detalhado')" style="gap:7px;font-size:13px;padding:8px 18px;border-radius:8px;cursor:pointer;display:flex;align-items:center">
              <i class="ti ti-file-report" style="font-size:15px"></i>
              <span>Relatório Detalhado</span>
            </button>
          </div>

          <div class="criticality-rankings-wrap">
            <!-- CRÍTICO -->
            <div class="table-card crank-card crank-critico">
              <div class="table-header crank-header">
                <span class="table-title"><i class="ti ti-flame"></i> Crítico</span><span class="macro-help-badge" data-help="crank">?</span>
                <span class="crank-badge-count" id="crank-critico-count">—</span>
                <button class="btn-icon crank-copy-btn" onclick="_crankCopy('critico')" title="Copiar lista para área de transferência"><i class="ti ti-copy"></i></button>
              </div>
              <div class="crank-action-banner crank-banner-critico">
                <i class="ti ti-alert-octagon"></i>
                <span>Ação imediata · Escalar à gerência</span>
              </div>
              <div class="crank-body" id="crank-critico-body">
                <div class="crank-empty"><i class="ti ti-check"></i><span>Nenhum material crítico</span></div>
              </div>
            </div>
            <!-- URGENTE -->
            <div class="table-card crank-card crank-urgente">
              <div class="table-header crank-header">
                <span class="table-title"><i class="ti ti-alert-circle"></i> Urgente</span>
                <span class="crank-badge-count crank-urgente-cnt" id="crank-urgente-count">—</span>
                <button class="btn-icon crank-copy-btn" onclick="_crankCopy('urgente')" title="Copiar lista para área de transferência"><i class="ti ti-copy"></i></button>
              </div>
              <div class="crank-action-banner crank-banner-urgente">
                <i class="ti ti-antenna-bars-5"></i>
                <span>Atenção redobrada · Repassar aos regionais</span>
              </div>
              <div class="crank-body" id="crank-urgente-body">
                <div class="crank-empty"><i class="ti ti-check"></i><span>Nenhum material urgente</span></div>
              </div>
            </div>
            <!-- ATENÇÃO -->
            <div class="table-card crank-card crank-atencao">
              <div class="table-header crank-header">
                <span class="table-title"><i class="ti ti-alert-triangle"></i> Atenção</span>
                <span class="crank-badge-count crank-atencao-cnt" id="crank-atencao-count">—</span>
                <button class="btn-icon crank-copy-btn" onclick="_crankCopy('atencao')" title="Copiar lista para área de transferência"><i class="ti ti-copy"></i></button>
              </div>
              <div class="crank-action-banner crank-banner-atencao">
                <i class="ti ti-phone-call"></i>
                <span>Alerta de escalada · Contatar operador</span>
              </div>
              <div class="crank-body" id="crank-atencao-body">
                <div class="crank-empty"><i class="ti ti-check"></i><span>Nenhum material em atenção</span></div>
              </div>
            </div>
          </div></div>`;
}
function _mpRankPintar() {
  ['critico', 'urgente', 'atencao'].forEach(l => _renderCrankPanel(l, window._rankByLevel?.[l] || []));
}

// Piores centrais e piores materiais (Hugo, 10/12/2026): colunas verticais no
// estilo do Cockpit — desfalque para baixo (vermelho), sobra para cima
// (âmbar), bolinha = líquido. "Pior" = maior variação bruta (desfalque + sobra),
// Top 5 ou 10; clicar na coluna abre a central ou o material.
_mp.topN = (() => { try { return localStorage.getItem('mural.topN') === '10' ? 10 : 5; } catch (_) { return 5; } })();
function muralPainelTopN(n) {
  _mp.topN = n;
  try { localStorage.setItem('mural.topN', String(n)); } catch (_) { /* sem storage */ }
  muralRender();
}
function _mpTopColunasHtml(ps, campo, W) {
  const g = new Map();
  ps.forEach(p => {
    const x = g.get(p[campo]) || { nome: p[campo], regional: p.regional, d: 0, s: 0, n: 0 };
    if (p.v < 0) x.d += p.v; else x.s += p.v;
    x.n++; g.set(p[campo], x);
  });
  // Mesma seleção do Cockpit (colunasVar): lado pelo líquido; N colunas NO TOTAL, metade
  // de cada lado (Top 5 = 3 desfalques + 2 sobras) — à esquerda do maior desfalque ao menor,
  // à direita da menor sobra à maior; se um lado tiver menos, o outro completa até N.
  const liqDe = (x) => x.d + x.s, N = _mp.topN, gs = [...g.values()].filter(x => x.d < 0 || x.s > 0);
  const negA = gs.filter(x => liqDe(x) < 0).sort((a, b) => a.d - b.d), posA = gs.filter(x => liqDe(x) >= 0).sort((a, b) => b.s - a.s);
  const nPos = Math.min(posA.length, Math.max(Math.floor(N / 2), N - negA.length));
  const rows = [...negA.slice(0, N - nPos), ...posA.slice(0, nPos).reverse()];
  if (!rows.length) return '<p class="mo-hint">Sem variação no período.</p>';
  // Estilo do Cockpit (Hugo, 10/12/2026, svgColunas em cockpit.js): na mesma coluna
  // desfalque para baixo (vermelho) e sobra para cima (âmbar); bolinha = líquido; grade em valores redondos.
  // Desenhado na largura real do card (sem escalar o viewBox), fontes em px como no Cockpit.
  const H = 320, L = 64, R = 10, T = 12, B = 78, f = (v) => v.toFixed(1);
  const lo0 = Math.min(0, ...rows.map(r => r.d)), hi0 = Math.max(0, ...rows.map(r => r.s));
  const raw = (hi0 - lo0) / 4 || 1, p10 = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(m => m * p10).find(s => s >= raw);
  const lo = Math.floor(lo0 / st) * st, hi = Math.ceil(hi0 / st) * st, ticks = [];
  for (let v = lo; v <= hi + st / 2; v += st) ticks.push(Math.abs(v) < st / 1e6 ? 0 : v);
  const y = (v) => T + (hi - v) / ((hi - lo) || 1) * (H - T - B), y0 = y(0);
  const slot = (W - L - R) / rows.length, bw = Math.max(8, Math.min(120, slot * 0.6)), svg = [];
  ticks.forEach(v => svg.push(`<line x1="${L}" x2="${W - R}" y1="${f(y(v))}" y2="${f(y(v))}" stroke="${v ? 'var(--border)' : 'var(--border3)'}"/>`,
    `<text x="${L - 8}" y="${f(y(v) + 4)}" text-anchor="end" class="mo-rx-ax" style="font-size:12px">${_mpCurto(v)}</text>`));
  rows.forEach((r, i) => {
    const cx = L + (i + 0.5) * slot, liq = r.d + r.s, c = _moRxHex(liq), x = f(cx - bw / 2);
    if (r.d < 0) svg.push(`<rect x="${x}" y="${f(y0)}" width="${f(bw)}" height="${f(Math.max(1, y(r.d) - y0))}" rx="3" fill="var(--red)" opacity=".85" style="pointer-events:none"/>`);
    if (r.s > 0) svg.push(`<rect x="${x}" y="${f(y(r.s))}" width="${f(bw)}" height="${f(Math.max(1, y0 - y(r.s)))}" rx="3" fill="var(--amber)" opacity=".85" style="pointer-events:none"/>`);
    svg.push(`<circle cx="${f(cx)}" cy="${f(y(liq))}" r="4" fill="var(--text)" stroke="var(--bg2)" stroke-width="1.5" style="pointer-events:none"/>`,
      `<text transform="translate(${f(cx + 4)} ${H - B + 14}) rotate(-38)" text-anchor="end" class="mo-rx-ax" style="font-size:11px;fill:var(--text2);pointer-events:none">${_moEsc(r.nome.length > 16 ? r.nome.slice(0, 15) + '…' : r.nome)}</text>`);
    const grade = _moRxLinha('Líquido', _moKg(liq), c) + _moRxLinha('Desfalques', _moKg(r.d), '#f43f5e') + _moRxLinha('Sobras', _moKg(r.s), '#f59e0b')
      + _moRxLinha(campo === 'central' ? 'Materiais' : 'Centrais', String(r.n));
    const tip = _moRxTip(c, _moEsc(r.nome), '', grade, `<div style="margin-top:10px;font-size:12.5px;color:var(--text2)">Clique para abrir ${campo === 'central' ? 'a central' : 'o material'}</div>`);
    const alvo = campo === 'central' ? _mpLinhaAttrs('central', { regional: r.regional, central: r.nome }) : _mpLinhaAttrs('material', { material: r.nome });
    svg.push(`<rect class="mo-rx-pt" x="${f(cx - slot / 2)}" y="${T - 8}" width="${f(slot)}" height="${H - T - 2}" rx="6" data-tip="${tip}" data-col="${c}" ${alvo} style="cursor:pointer"/>`);
  });
  const leg = (cor, rot, r = '3px') => `<span style="display:inline-flex;align-items:center;gap:6px"><i style="width:10px;height:10px;border-radius:${r};background:${cor}"></i>${rot}</span>`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Piores ${campo === 'central' ? 'centrais' : 'materiais'} pela variação, em colunas" style="display:block;overflow:visible">${svg.join('')}</svg>
    <div style="display:flex;gap:16px;margin-top:6px;font-size:12px;color:var(--text2)">${leg('var(--red)', 'desfalque')}${leg('var(--amber)', 'sobra')}${leg('var(--text)', 'líquido', '50%')}</div>`;
}
// Pinta depois do HTML, com a largura do card; redesenha ao redimensionar a janela.
function _mpTopPintar() {
  document.querySelectorAll('.mp-top[data-campo]').forEach(el => { el.innerHTML = _mpTopColunasHtml(_mp._topPs || [], el.dataset.campo, Math.max(320, el.clientWidth || 900)); });
}
let _mpTopRz = 0;
window.addEventListener('resize', () => { clearTimeout(_mpTopRz); _mpTopRz = setTimeout(_mpTopPintar, 150); });
function _mpTopHtml(ps) {
  _mp._topPs = ps;
  const modo = `<div class="mp-modo" role="group" aria-label="Quantos mostrar">${[5, 10].map(n =>
    `<button class="${_mp.topN === n ? 'on' : ''}" onclick="muralPainelTopN(${n})" aria-pressed="${_mp.topN === n}" title="${n} colunas: maiores desfalques e maiores sobras">Top ${n}</button>`).join('')}</div>`;
  const card = (tit, campo) => `<div class="mp-card"><div class="mp-inv-cab"><h4 class="mp-tit">${tit} <span class="mo-hint">variação líquida, do maior desfalque à maior sobra</span></h4>${modo}</div><div class="mp-top" data-campo="${campo}"></div></div>`;
  // Um embaixo do outro (Hugo, 10/12/2026): o painel já empilha os cards.
  return card('Piores centrais', 'central') + card('Piores materiais', 'material');
}

// Variação acumulada do mês clicado (Hugo, 10/12/2026): o mesmo gráfico do Raio-X
// do material (diário ou semanal, terça a terça), com a SOMA dos pares do escopo.
// Sem faixas de limite (cada categoria tem as suas) e sem o nível no balão.
_mp.mesGran = 'dia';
const _mpMesGranBtns = () => [['dia', 'Diário'], ['sem', 'Semanal']].map(([k, r]) => `<button class="${_mp.mesGran === k ? 'on' : ''}" onclick="muralPainelMesGran('${k}')" aria-pressed="${_mp.mesGran === k}">${r}</button>`).join('');
function muralPainelMesGran(g) {
  _mp.mesGran = g;
  const ctl = document.getElementById('mp-inv-ctl');
  if (ctl) ctl.innerHTML = _mpInvCtlHtml(false, _mp._esc?.s.tipo === 'regional');
  _mpTendMesPintar();
}
// Desenha DENTRO do #mp-inv (no lugar das barras): "← Inventários" volta às barras.
function _mpTendMesPintar() {
  const inv = document.getElementById('mp-inv'), e = _mp._esc;
  if (!inv || !_mp.mes || !e) return;
  // Diário/Semanal fica no cabeçalho, ao lado de Único/Separado (_mpInvCtlHtml; Hugo, 11/12/2026).
  const nav = `<div class="mp-cm-dia"><button class="mo-link" onclick="muralPainelMes()"><i class="ti ti-arrow-left"></i> Inventários</button><b>${_mpMesRot(_mp.mes)} · variação acumulada</b></div>`;
  const el = { set innerHTML(h) { inv.innerHTML = nav + h; } };
  const ser = [], cens = [];
  e.ps.forEach(p => { const sr = _mpSerieMes(p, _mp.mes); if (sr) { ser.push(sr); cens.push(p.central); } });
  const n = ser[0]?.acc.length;
  if (!n) { el.innerHTML = '<p class="mo-hint">Sem dados neste mês.</p>'; return; }
  const dias = ser[0].dias, sem = _mp.mesGran === 'sem';
  // Separado (regional): uma linha por central, mesmas cores do Separado das barras (Hugo, 11/12/2026).
  const sep = _mp.invModo === 'separado' && e.s.tipo === 'regional';
  const grupo = (is, nome) => ({ nome, np: is.length,
    soma: Array.from({ length: n }, (_, d) => is.reduce((t, i) => t + (ser[i].acc[d] || 0), 0)),
    lanc: Array.from({ length: n }, (_, d) => is.reduce((t, i) => t + (ser[i].lanc[d] ? 1 : 0), 0)) });
  let grupos;
  if (!sep) grupos = [grupo(ser.map((_, i) => i), null)];
  else {
    const porC = new Map(); cens.forEach((c, i) => { if (!porC.has(c)) porC.set(c, []); porC.get(c).push(i); });
    grupos = [...porC].map(([c, is]) => grupo(is, c)).sort((a, b) => Math.abs(b.soma[n - 1]) - Math.abs(a.soma[n - 1]));
    grupos.forEach((g, i) => { g.cor = MP_PALETA[i % MP_PALETA.length]; });
  }
  // Pontos: um por dia com lançamento (diário) ou um por semana (quarta a terça), na terça (ou no último dia do mês).
  grupos.forEach(g => {
    const { soma, lanc } = g, pts = g.pts = [];
    if (!sem) lanc.forEach((c, d) => { if (c) pts.push({ i: d, j: d, v: soma[d] }); });
    else {
      const porSem = new Map();
      dias.forEach((dt, d) => { if (!lanc[d]) return; const ter = new Date(dt); ter.setDate(ter.getDate() + (2 - ter.getDay() + 7) % 7); const k = localISODate(ter); if (!porSem.has(k)) porSem.set(k, { ter, js: [] }); porSem.get(k).js.push(d); });
      porSem.forEach(({ ter, js }) => { const it = dias.findIndex(x => localISODate(x) === localISODate(ter)), j = js[js.length - 1]; pts.push({ i: it >= 0 ? it : j, j, v: soma[j], ter, nl: js.length }); });
    }
    g.linha = !pts.length ? [] : sem ? [...(pts[0].i > 0 ? [{ i: 0, v: 0 }] : []), ...pts] : soma.slice(0, pts[pts.length - 1].j + 1).map((v, i) => ({ i, v }));
  });
  grupos = grupos.filter(g => g.pts.length);
  if (!grupos.length) { el.innerHTML = '<p class="mo-hint">Nenhum lançamento neste mês.</p>'; return; }
  // Largura real do bloco (escala 1): com 900 fixo o SVG esticava e a fonte crescia junto (Hugo, 11/12/2026).
  const W = Math.max(500, Math.round(inv.clientWidth) || 900), H = 300, L = 96, R = 16, T = 22, B = 40, f = (v) => v.toFixed(1), vals = grupos.flatMap(g => g.linha.map(p => p.v));
  const mx = Math.max(0, ...vals), mn = Math.min(0, ...vals), pad = (mx - mn || 1) * 0.12;
  const y = (v) => T + (mx + pad - v) / (mx - mn + 2 * pad) * (H - T - B), x = (i) => L + (n > 1 ? i * (W - L - R) / (n - 1) : (W - L - R) / 2), y0 = y(0);
  const corV = (v) => v < -0.05 ? 'var(--red)' : v > 0.05 ? 'var(--amber)' : 'var(--text2)', svg = [];
  const ticks = []; [mx, 0, mn].forEach(v => { if (!ticks.some(t => Math.abs(y(t) - y(v)) < 14)) ticks.push(v); });
  ticks.forEach(v => svg.push(`<text x="${L - 8}" y="${f(y(v) + 4)}" text-anchor="end" class="mo-rx-ax">${_moPesoSinal(v)}</text>`));
  svg.push(`<line x1="${L}" x2="${W - R}" y1="${f(y0)}" y2="${f(y0)}" stroke="var(--border3)"/>`);
  const passo = Math.max(1, Math.ceil(n / 10));
  dias.forEach((dt, i) => {
    if (sem && dt.getDay() === 2) svg.push(`<line x1="${f(x(i))}" x2="${f(x(i))}" y1="${T}" y2="${H - B}" stroke="var(--border2)"/>`);
    if (i % passo === 0 || i === n - 1) svg.push(`<text x="${f(x(i))}" y="${H - 12}" text-anchor="${i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle'}" class="mo-rx-ax">${fmtPtDate(dt).slice(0, 5)}</text>`);
  });
  const pontos = [];
  grupos.forEach(g => {
    const { linha, pts } = g, cor = g.cor || (typeof _moGradZero === 'function' ? (g.gz = _moGradZero(y0, T, H - B)).url : corV(linha[linha.length - 1].v)); // Único: gradiente pelo lado do zero
    const lp = linha.map(p => `${f(x(p.i))},${f(y(p.v))}`).join(' ');
    if (g.gz) svg.push(g.gz.def);
    if (!sep && linha.length > 1) svg.push(`<polygon points="${f(x(linha[0].i))},${f(y0)} ${lp} ${f(x(linha[linha.length - 1].i))},${f(y0)}" fill="${cor}" opacity=".12"/>`);
    if (linha.length > 1) svg.push(`<polyline points="${lp}" fill="none" stroke="${cor}" stroke-width="2" stroke-linejoin="round"/>`);
    pts.forEach((p, k) => {
      const ant = k ? pts[k - 1].v : 0, c = g.cor || corV(p.v);
      const quando = sem ? `Semana ${fmtPtDate(new Date(new Date(p.ter).setDate(p.ter.getDate() - 6))).slice(0, 5)} a ${fmtPtDate(p.ter).slice(0, 5)}` : fmtPtDate(dias[p.j]);
      // Separado: o balão lista a variação acumulada de TODAS as centrais na data (Hugo, 11/12/2026),
      // na ordem da legenda; a do ponto em negrito.
      const grade = sep
        ? grupos.map(g2 => { const v2 = g2.soma[p.i]; return _moRxLinha(`<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${g2.cor};margin-right:7px;vertical-align:-1px"></span>${g2 === g ? `<b style="color:var(--text)">${_moEsc(g2.nome)}</b>` : _moEsc(g2.nome)}`, _moKg(v2), _moRxHex(v2)); }).join('')
        : _moRxLinha('Variação acumulada', _moKg(p.v), _moRxHex(p.v)) + _moRxLinha(sem ? 'Na semana' : 'No dia', _moKg(p.v - ant), _moRxHex(p.v - ant))
          + _moRxLinha(sem ? 'Dias com lançamento' : 'Pares com lançamento', String(sem ? p.nl : g.lanc[p.j])) + _moRxLinha('Pares no escopo', String(g.np));
      // Pontos por cima de todas as linhas (no Separado as linhas se cruzam).
      pontos.push(`<circle class="mo-rx-pt" cx="${f(x(p.i))}" cy="${f(y(p.v))}" r="${k === pts.length - 1 ? 5.5 : 4}" fill="${c}" stroke="var(--bg2)" stroke-width="1.5" data-tip="${_moRxTip(g.cor || _moRxHex(p.v), quando, '', grade)}" data-col="${g.cor || _moRxHex(p.v)}"/>`);
    });
  });
  svg.push(...pontos);
  const leg = sep ? `<div class="mp-inv-leg">${grupos.map(g => `<span><i style="background:${g.cor}"></i>${_moEsc(g.nome)}</span>`).join('')}</div>` : '';
  el.innerHTML = `<svg class="mo-rx-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Variação acumulada do mês, ${sep ? 'uma linha por central' : 'soma dos pares'}">${svg.join('')}</svg>${leg}`;
}

function _mpPainelHtml(todos, itensFila) {
  const s = _mp.sel;
  if (s.tipo === 'item') return `<div class="mp-rx" id="mp-rx" data-c="${_moEsc(s.central)}" data-m="${_moEsc(s.material)}"></div>`;
  if (s.tipo === 'geral') {
    const dc = _mpDonutCentrais(todos);
    _mp._donuts = { centrais: dc, mats: _mpDonutMats(todos) };
    return `${_muralPlacarHtml(itensFila, todos)}
      <div class="mp-dois">
        <div class="mp-card"><h4 class="mp-tit">Saúde das centrais <span class="mo-hint">${dc.total} centrais</span><span class="macro-help-badge" data-help="centrais">?</span></h4>${_mpDonutCaixa('mp-centrais')}${_mpCatsHtml(todos, 'centrais')}</div>
        <div class="mp-card"><h4 class="mp-tit">Materiais por nível <span class="mo-hint">${todos.length} pares</span><span class="macro-help-badge" data-help="materiais">?</span></h4>${_mpDonutCaixa('mp-mats')}${_mpCatsHtml(todos, 'mats')}</div>
      </div>
      ${_mpTopHtml(todos)}
      ${_mpRankHtml()}`;
  }
  // Mês escolhido na Variação mês a mês: regional, central e material filtram (_mpParesMes).
  const base = todos.filter(p => _mpNoEscopo(p, s));
  const ps = ['regional', 'central', 'material'].includes(s.tipo) ? _mpParesMes(base) : base;
  _mp._donuts = { mats: _mpDonutMats(ps) };
  // Sem cabeçalho (nome, contas e total) na regional, central e material (Hugo, 08/12/2026).
  if (s.tipo === 'regional') return _mpRegionalHtml(ps, base);
  const inv = `<div class="mp-card"><div class="mp-inv-cab"><h4 class="mp-tit">${_mpInvTit(ps)}</h4>
      <div id="mp-inv-ctl" class="mp-inv-ctl">${_mpInvCtlHtml(false, false)}</div></div>
    ${_mpInvBloco(base, s)}</div>`;
  // Central: sem Pendências e sem "O que mais pesa" (Hugo, 08/12/2026).
  if (s.tipo === 'central') return _mpSubAbasHtml([['analitico', `${_mpResumoHtml(ps, 'central')}${inv}`], ['giro', _mpHistGiroHtml()], ['trat', _mpTlHtml()]]);
  // Material: mesmo resumo da regional e da central, com as piores centrais; sem
  // "Centrais com …" nem "O que mais pesa" (Hugo, 10/12/2026). Sub-abas como na central.
  return _mpSubAbasHtml([['analitico', `${_mpResumoHtml(ps, 'material')}${inv}`], ['giro', _mpHistGiroHtml()], ['trat', _mpTlHtml()]]);
}

// ── Render ─────────────────────────────────────────────────────────────────
// Aba Sem uso (mural-semuso.js): lista e painel próprios, fora das contas de
// saúde e variação dos pares.
const _mpSemUsoConta = () => typeof suItensFiltrados === 'function' ? suItensFiltrados().filter(i => !i.trat).length : 0;
function muralPainelRender(el, itens) {
  const semUso = _mp.aba === 'semuso' && typeof suPainelHtml === 'function';
  const todos = _mp._todos = _mpPares(itens); // _todos: regionais do envio em massa (relatorio-email.js)
  const fila = _muralAplicarFiltros(itens);
  // Seleção que sumiu (filtro, busca, item que saiu da fila) volta ao Geral.
  const s = _mp.sel;
  if (s.tipo !== 'geral' && !todos.some(p => s.tipo === 'item' ? (p.central === s.central && p.material === s.material) : _mpNoEscopo(p, s))) _mp.sel = { tipo: 'geral' };
  // Balão dos pontos do gráfico de inventários e do selo de prioridade da
  // lista (o do Raio-X tem o seu, em #mp-rx).
  if (!el.dataset.mpTip && typeof _showTip === 'function') {
    el.dataset.mpTip = '1';
    const ALVO = '.mp-inv .mo-rx-pt, .mp-cm .mo-rx-pt, .mp-top .mo-rx-pt, .mp-prio, .mp-ct-col';
    el.addEventListener('mouseover', e => { const p = e.target.closest?.(ALVO); if (p) _showTip(e, decodeURIComponent(p.dataset.tip), p.dataset.col); });
    el.addEventListener('mousemove', e => { if (e.target.closest?.(ALVO)) _moveTip(e); });
    el.addEventListener('mouseout', e => { if (e.target.closest?.(ALVO)) _hideTip(); });
  }
  // Mantém a rolagem da fila ao redesenhar (clique num item não volta ao topo).
  const sc = el.querySelector('.mp-lista-corpo')?.scrollTop;
  el.innerHTML = `<div class="mp-root">
    <div class="mp">${_mpListaHtml(todos)}
      <section class="mp-painel">${semUso ? suPainelHtml() : _mpPainelHtml(todos, fila)}</section></div></div>`;
  const c = el.querySelector('.mp-lista-corpo'); if (c && sc) c.scrollTop = sc;
  if (!semUso) { _mpPintar(); _mpDepois(todos); }
}

// Depois do HTML: donuts (o próprio _renderDonut da Macro), Raio-X no painel
// e os blocos que demoram (pendências, acumulado) em segundo plano.
function _mpDepois(todos) {
  const gen = ++_mp.gen, s = _mp.sel, d = _mp._donuts || {};
  _mp._esc = null; // os gráficos só redesenham depois do acumulado deste painel
  _mp._mesPronto = false; // a tendência do mês só entra depois das séries do mês
  _mp._cm = null;
  if (typeof _renderDonut === 'function') {
    if (d.centrais) _renderDonut('mp-centrais', d.centrais.counts, [], d.centrais.levelMeta, d.centrais.score, d.centrais.total, d.centrais.itens);
    if (d.mats) _renderDonut('mp-mats', d.mats.counts, [], d.mats.levelMeta, d.mats.score, d.mats.total, d.mats.itens);
  }
  if (s.tipo === 'geral') { _mpTopPintar(); _mpRankPintar(); _mpCatMetaPintar(); if (typeof initHelpBadges === 'function') initHelpBadges(); }
  if (s.tipo === 'item') {
    const mesmo = _mo.rx && _mo.rx.central === s.central && _mo.rx.mat === s.material;
    if (mesmo) _mo.rx.manterScroll = true;
    const per = _mp.abrirPeriodo; _mp.abrirPeriodo = null; // vindo do card de criticidade: já no mês
    muralRaioX(s.central, s.material, per || (mesmo ? _mo.rx.periodo : 'invs'));
    return;
  }
  const ps = s.tipo === 'geral' ? todos : todos.filter(p => _mpNoEscopo(p, s));
  _mp._giro = s.tipo === 'geral' ? null : { ps, s, gen };
  setTimeout(async () => { try {
    const ced = { t: performance.now() };
    if (s.tipo === 'geral') return;
    _mpConferirCaches();
    // Giro e cobertura só com a sub-aba aberta (Hugo, 11/12/2026): antes vinha
    // primeiro e o Acumulado e o gráfico de inventários esperavam por ele.
    if (_mp.sub === 'giro' && !(await _mpGiroCalcular(ced))) return;
    let tot = 0, nInv = 0;
    for (let i = 0; i < ps.length; i++) {
      const a = _mpAcumPar(ps[i]); tot += a.v; nInv = Math.max(nInv, a.n);
      await muralCederTempo(ced); if (gen !== _mp.gen) return;
    }
    const ac = document.getElementById('mp-acum');
    if (ac) ac.innerHTML = `<span class="mo-hint">Acumulado</span><b class="mp-big" style="color:${_mpCor(tot)}">${_moPesoSinal(tot)}</b><small class="mo-hint">${nInv} ${nInv === 1 ? 'mês' : 'meses'} + o período analisado</small>`;
    // Inventário (o filtro de criticidade da regional vale só para os cartões)
    // e a tendência de cada cartão — os meses já estão no cache.
    // ps = pares do painel (os do mês escolhido, se houver); base = os do período, para os gráficos.
    _mp._esc = { ps: ['regional', 'central', 'material'].includes(s.tipo) ? _mpParesMes(ps) : ps, base: ps, s };
    _mpGraficos();
    _mpTlAtualizar(ps, s);
    const mesTend = _mp.mes && _mp._esc.base !== _mp._esc.ps ? _mp.mes : null; // mês clicado: tendência do mês, só dos pares com inventário nele
    const serie = await _mpSerieSaude(mesTend ? _mp._esc.ps : ps, gen, mesTend);
    if (!serie || gen !== _mp.gen) return;
    const tend = document.getElementById('mp-tend');
    if (tend) tend.innerHTML = _mpTendHtml(serie, mesTend);
    if (mesTend) { _mp._mesPronto = true; _mpTendMesPintar(); } // as séries do mês já estão no cache (_mpSerieSaude)
  } catch (err) {
    // Nunca ficar em "calculando…" para sempre: mostra o erro no lugar.
    console.error('[Operações] Erro no cálculo do painel:', err);
    const msg = `<span class="mo-hint" style="color:var(--red)">Não foi possível calcular: ${_moEsc(err.message || String(err))}</span>`;
    ['mp-acum', 'mp-inv', 'mp-tend', 'mp-tl'].forEach(id => { const e = document.getElementById(id); if (e && (/calculando|montando/i.test(e.textContent) || e.querySelector('.mp-sk'))) e.innerHTML = msg; }); // skeleton não tem texto
    document.querySelectorAll('#mural-root .mp-cc-tend').forEach(e => { if (/calculando/i.test(e.textContent)) e.innerHTML = msg; });
  } }, 0);
}

// ── Saúde na Visão Micro (Hugo, 11/12/2026) ──────────────────────────────
// Os dois roscas da Geral das Operações (Saúde das centrais e Materiais por
// nível), com a lista por categoria, acima dos filtros da Micro. Sempre a
// análise inteira: não seguem a busca/filtros da Micro nem os das Operações.
const _miSaude = { ps: null };
function microSaudeRender(itens = null) {
  const el = document.getElementById('mi-saude'), pane = document.getElementById('an-view-pane-micro');
  if (!el || !pane || pane.style.display === 'none' || typeof _renderDonut !== 'function') return; // fora da Micro: desenha ao entrar (anSwitchView)
  if (!_mo.carregado || _mo.semAnalise || _mo.erro || !window.__analiticoResults) {
    el.style.display = 'none';
    if (!_mo.carregado && !_mo.carregando && !_mo.erro && window.__analiticoResults) muralRecarregar(); // o muralRender do fim chama de volta
    return;
  }
  // ponytail: zera os filtros das Operações (_mo.f) só durante a conta, porque
  // _mpPares os aplica; se _mpPares ganhar um parâmetro "sem filtros", usar ele.
  const f = _mo.f;
  _mo.f = Object.fromEntries(Object.keys(f).map(k => [k, new Set()]));
  let ps;
  try { ps = _mpPares(itens || _mo._ultItens || muralItensDerivados()); } finally { _mo.f = f; }
  _miSaude.ps = ps;
  const dc = _mpDonutCentrais(ps), dm = _mpDonutMats(ps);
  el.innerHTML = `<div class="mp-card"><h4 class="mp-tit">Saúde das centrais <span class="mo-hint">${dc.total} centrais</span><span class="macro-help-badge" data-help="centrais">?</span></h4>${_mpDonutCaixa('mi-centrais')}${_mpCatsHtml(ps, 'centrais', 'micro')}</div>
    <div class="mp-card"><h4 class="mp-tit">Materiais por nível <span class="mo-hint">${ps.length} pares</span><span class="macro-help-badge" data-help="materiais">?</span></h4>${_mpDonutCaixa('mi-mats')}${_mpCatsHtml(ps, 'mats', 'micro')}</div>`;
  el.style.display = '';
  _renderDonut('mi-centrais', dc.counts, [], dc.levelMeta, dc.score, dc.total, dc.itens);
  _renderDonut('mi-mats', dm.counts, [], dm.levelMeta, dm.score, dm.total, dm.itens);
  _mpCatMetaPintar();
  if (typeof initHelpBadges === 'function') initHelpBadges();
}

// ── Painel da regional na Visão Micro (Hugo, 11/12/2026) ──────────────────
// O mesmo painel da regional das Operações (resumo em 3 colunas + Variação mês
// a mês, e a sub-aba Giro e cobertura; sem Tratativas nem os cartões das
// centrais, que a Micro já mostra), no topo do bloco da regional. muralRender
// desenha aqui quando a Micro está à vista e há uma regional ativa; os cliques
// do painel (mês, meses, Único/Separado, sub-abas) seguem pelo muralRender.
// Os ids são globais: só uma regional tem o painel; as outras abertas mostram
// o botão. A seleção das Operações (_mp.sel, sub, mes) é guardada ao entrar e
// devolvida quando as Operações voltam a desenhar (microRegDevolver).
let _miReg = null; // { regional, el, salvo }
const _MI_REG_BTN = '<button type="button" class="btn btn-sm mi-reg-abrir" onclick="microRegAbrir(this.parentElement)"><i class="ti ti-chart-donut"></i> Painel da regional</button>';
function microRegHost() {
  const pane = document.getElementById('an-view-pane-micro');
  return _miReg && _miReg.el.isConnected && pane && pane.style.display !== 'none' ? _miReg.el : null;
}
function microRegAbrir(host) {
  if (_miReg && _miReg.el !== host) _miReg.el.innerHTML = _MI_REG_BTN;
  _miReg = { regional: host.dataset.regional, el: host, salvo: _miReg?.salvo || null };
  muralRender();
}
function microRegDevolver() {
  if (!_miReg) return;
  if (_miReg.salvo) Object.assign(_mp, _miReg.salvo);
  _miReg.salvo = null;
  _miReg.el.innerHTML = _MI_REG_BTN;
  if (!_miReg.el.isConnected) _miReg = null; // a Micro foi remontada (nova análise)
}
function microRegFechar() { microRegDevolver(); _miReg = null; }
// Ao voltar para a Micro: redesenha o painel se a regional dele segue aberta.
function microRegReabrir() {
  if (_miReg?.el.isConnected && _miReg.el.closest('.regional-group-body')?.classList.contains('open')) muralRender();
}
function microRegRender(el, itens) {
  if (!_miReg.salvo) _miReg.salvo = { sel: _mp.sel, sub: _mp.sub, mes: _mp.mes };
  const s = _mp.sel = { tipo: 'regional', regional: _miReg.regional, via: 'reg' };
  if (!['analitico', 'giro'].includes(_mp.sub)) _mp.sub = 'analitico';
  _mp._tratMemo = null;
  const todos = _mp._todos = _mpPares(itens), base = todos.filter(p => _mpNoEscopo(p, s));
  if (!base.length) { el.innerHTML = '<span class="mo-hint">Sem pares desta regional nas Operações.</span>'; return; }
  const ps = _mpParesMes(base);
  _mp._donuts = { mats: _mpDonutMats(ps) };
  const inv = `<div class="mp-card"><div class="mp-inv-cab"><h4 class="mp-tit">${_mpInvTit(ps)}</h4>
      <div id="mp-inv-ctl" class="mp-inv-ctl">${_mpInvCtlHtml()}</div></div>
    ${_mpInvBloco(base, s)}</div>`;
  if (!el.dataset.mpTip && typeof _showTip === 'function') { // balão dos pontos dos gráficos, como em muralPainelRender
    el.dataset.mpTip = '1';
    const ALVO = '.mp-inv .mo-rx-pt, .mp-cm .mo-rx-pt, .mp-ct-col';
    el.addEventListener('mouseover', e => { const p = e.target.closest?.(ALVO); if (p) _showTip(e, decodeURIComponent(p.dataset.tip), p.dataset.col); });
    el.addEventListener('mousemove', e => { if (e.target.closest?.(ALVO)) _moveTip(e); });
    el.addEventListener('mouseout', e => { if (e.target.closest?.(ALVO)) _hideTip(); });
  }
  el.innerHTML = `<div class="mp-painel">${_mpSubAbasHtml([['analitico', _mpResumoHtml(ps, 'regional') + inv], ['giro', _mpHistGiroHtml()]])}</div>`;
  _mpDepois(todos);
}
