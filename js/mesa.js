// ═══════════════════════════════════════════════════════════
// MESA DO ANALISTA — aba ao lado de Operações (Hugo, 11/12/2026)
// ═══════════════════════════════════════════════════════════
// A rotina do analista numa tela: o que agir hoje (fora da faixa, cobrar
// lançamento, NF/OS, sem tratativa), em lista. Mesmos dados e contas de
// Operações (_mpPares, _mpTrat, _mpPend, roscas da Macro): só muda a forma.
// O escopo por categoria vem de _muralFotosDaMicro (ADM vê tudo; o analista,
// a(s) sua(s)). Os filtros (_mo.f, _mp.aba, _mp.trat) são os de Operações.
// Clicar num par abre o Raio-X na gaveta. muralRender (mural.js) é quem
// decide entre esta tela e Operações: as duas usam ids globais (mp-tl, mp-cm…).

const MS_PASSO = 200;
const _ms = { aba: 'fila', chip: 'agir', ord: null, dir: -1, n: MS_PASSO, busca: '', gen: 0 };

function mesaAtiva() { const p = document.getElementById('an-view-pane-mesa'); return !!p && p.style.display !== 'none'; }

// Vindo de muralPainelSel (nomes das tabelas e itens da linha do tempo).
function mesaSel(d) {
  if (typeof _hideTip === 'function') _hideTip();
  if (d.t === 'item') {
    document.querySelector('#mesa-root #mp-tl')?.removeAttribute('id'); // a gaveta usa o seu; fechar remonta a Mesa
    return muralRaioX(d.c, d.m);
  }
  const k = { regional: 'regional', central: 'central', material: 'material' }[d.t];
  if (!k) return;
  _mo.f[k] = new Set([d.t === 'regional' ? d.r : d.t === 'central' ? d.c : d.m]);
  Object.assign(_ms, { aba: 'fila', chip: 'todos', n: MS_PASSO });
  muralRender();
}

// ── Recortes ──────────────────────────────────────────────────────────────
const _msCobrar = (p) => !!(p.sl && p.catKey);
const _msPend = (p) => _mpPendFalta(p, 'nf') || _mpPendFalta(p, 'os');
const _msSemTrat = (p) => !!p.it && !!_mpTrat(p).sem;
const _msAberta = (p) => { const t = _mpTrat(p); return !!(t.andamento || t.escalonado); };
const MS_CHIPS = [
  ['agir', 'Para agir', (p) => !!p.it || _msCobrar(p)],
  ['todos', 'Todos', () => true],
  ['critico', null, (p) => !!p.it && p.nivel === 'critico'],
  ['urgente', null, (p) => !!p.it && p.nivel === 'urgente'],
  ['atencao', null, (p) => !!p.it && p.nivel === 'atencao'],
  ['fora', 'Fora da faixa', (p) => !!p.it],
  ['cobrar', 'Cobrar lançamento', _msCobrar],
  ['pend', 'NF/OS pendente', _msPend],
  ['semtrat', 'Fora sem tratativa', _msSemTrat],
  ['abertas', 'Tratativas abertas', _msAberta],
  ['faixa', 'Na faixa', (p) => !!p.fx]
];
const _msChipFn = (k) => (MS_CHIPS.find(c => c[0] === k) || MS_CHIPS[0])[2];
const _msTermos = () => String(_ms.busca || '').split(/[,;]+/).map(t => normalizeText(t.trim())).filter(Boolean);
const _msCasa = (p, termos) => !termos.length || termos.some(t => normalizeText(`${p.regional} ${p.central} ${p.material}`).includes(t));

// ── Render ────────────────────────────────────────────────────────────────
function mesaRender(el, itens) {
  _mp._tratMemo = null;
  const todos = _mp._todos = _mpPares(itens), fila = _muralAplicarFiltros(itens);
  // Base da Mesa: Aba da lista e Tratativa do menu de filtros também valem aqui.
  const base = _ms._base = todos.filter(p => _mpDaAba(p, _mp.aba) && (!_mp.trat || _mpTrat(p)[_mp.trat]));
  if (!el.dataset.msTip && typeof _showTip === 'function') {
    el.dataset.msTip = '1';
    const ALVO = '.mp-inv .mo-rx-pt, .mp-cm .mo-rx-pt, .mp-top .mo-rx-pt, .mp-prio, .mp-ct-col';
    el.addEventListener('mouseover', e => { const p = e.target.closest?.(ALVO); if (p) _showTip(e, decodeURIComponent(p.dataset.tip), p.dataset.col); });
    el.addEventListener('mousemove', e => { if (e.target.closest?.(ALVO)) _moveTip(e); });
    el.addEventListener('mouseout', e => { if (e.target.closest?.(ALVO)) _hideTip(); });
  }
  const dc = _mpDonutCentrais(base), dm = _mpDonutMats(base);
  const variasCats = new Set(base.map(p => p.catKey === 'adicao' ? 'aditivo' : p.catKey).filter(Boolean)).size > 1;
  const abas = [['fila', 'Fila'], ['rank', 'Ranking'], ['inv', 'Inventários'], ['giro', 'Giro e cobertura'], ['trat', 'Tratativas'], ['tl', 'Linha do tempo']];
  el.innerHTML = `<div class="ms">
    <div class="ms-adm"><i class="ti ti-lock"></i> Visível apenas para o ADM (em teste)</div>
    ${_msCalHtml(base)}
    ${_muralPlacarHtml(fila, todos)}
    ${_msKpisHtml(base)}
    <div class="mp-dois">
      <div class="mp-card"><h4 class="mp-tit">Saúde das centrais <span class="mo-hint">${dc.total} centrais</span><span class="macro-help-badge" data-help="centrais">?</span></h4>${_mpDonutCaixa('mesa-centrais')}${variasCats ? _mpCatsHtml(base, 'centrais') : ''}</div>
      <div class="mp-card"><h4 class="mp-tit">Materiais por nível <span class="mo-hint">${base.length} pares</span><span class="macro-help-badge" data-help="materiais">?</span></h4>${_mpDonutCaixa('mesa-mats')}${variasCats ? _mpCatsHtml(base, 'mats') : ''}</div>
    </div>
    <div class="mp-subtabs" role="tablist">${abas.map(([k, r]) => `<button class="mp-subtab${_ms.aba === k ? ' on' : ''}" role="tab" aria-selected="${_ms.aba === k}" onclick="mesaAba('${k}')">${r}</button>`).join('')}</div>
    <div class="ms-corpo">${_msCorpoHtml(base)}</div>
  </div>`;
  if (typeof _renderDonut === 'function') {
    _renderDonut('mesa-centrais', dc.counts, [], dc.levelMeta, dc.score, dc.total, dc.itens);
    _renderDonut('mesa-mats', dm.counts, [], dm.levelMeta, dm.score, dm.total, dm.itens);
  }
  if (variasCats) _mpCatMetaPintar();
  if (typeof initHelpBadges === 'function') initHelpBadges();
  _msDepois(base);
}

function mesaAba(k) { _ms.aba = k; if (typeof _hideTip === 'function') _hideTip(); muralRender(); }
function mesaChip(k) { _ms.chip = k; _ms.n = MS_PASSO; if (_ms.aba !== 'fila') _ms.aba = 'fila'; muralRender(); }
function mesaOrd(k) { if (_ms.ord === k) _ms.dir = -_ms.dir; else { _ms.ord = k; _ms.dir = k === 'central' || k === 'material' ? 1 : -1; } _msFilaPintar(); }
function mesaMais() { _ms.n += MS_PASSO; _msFilaPintar(); }
let _msBuscaT = 0;
function mesaBusca(q) { _ms.busca = q; _ms.n = MS_PASSO; clearTimeout(_msBuscaT); _msBuscaT = setTimeout(_msFilaPintar, 250); }

// Calendário do analista: período, fechamento e ritmo de lançamento.
function _msCalHtml(base) {
  const P = muralPeriodo(), hoje = new Date(), chip = (cor, ic, txt, tip = '') => `<span class="mo-status" style="--sc:${cor}"${tip ? ` title="${tip}"` : ''}><i class="ti ${ic}"></i> ${txt}</span>`;
  const sem = base.some(p => isCatKeySemanal(p.catKey)), dia = base.some(p => p.catKey && !isCatKeySemanal(p.catKey));
  const ter = new Date(hoje); ter.setDate(ter.getDate() + (2 - ter.getDay() + 7) % 7);
  const agr = base.some(p => String(p.catKey || '').startsWith('agregado')) && typeof _agrCutoffDate === 'function' ? _agrCutoffDate(P.fim.getFullYear(), P.fim.getMonth()) : null;
  return `<div class="ms-cal">
    ${chip('var(--text2)', 'ti-calendar', `Período ${fmtPtDate(P.ini).slice(0, 5)} a ${fmtPtDate(P.fim).slice(0, 5)}`, 'Período do Analítico')}
    ${chip('var(--accent)', 'ti-calendar-due', `Fechamento ${fmtPtDate(_muralFechamento(_moDia(hoje))).slice(0, 5)}`, 'Último dia útil do mês')}
    ${dia ? chip('var(--green)', 'ti-calendar-event', 'Aglomerantes e aditivos: lançamento diário') : ''}
    ${sem ? chip('var(--purple)', 'ti-calendar-week', `Agregados e adições: semanal · próxima terça ${fmtPtDate(ter).slice(0, 5)}`) : ''}
    ${agr ? chip('var(--amber)', 'ti-cut', `Corte dos agregados ${fmtPtDate(agr).slice(0, 5)}`, 'Último dia útil antes da última semana do mês') : ''}
  </div>`;
}

function _msKpisHtml(base) {
  const n = (f) => base.filter(f).length, fora = base.filter(p => p.it), rs = fora.reduce((t, p) => t + p.rs, 0);
  const nv = (k) => fora.filter(p => p.nivel === k).length, ab = base.filter(_msAberta);
  const esc = ab.filter(p => _mpTrat(p).escalonado).length, inc = base.filter(p => _mpTrat(p).inconclusiva).length;
  const kpi = (chip, ic, cor, rot, val, sub) => `<div class="mo-kpi${_ms.chip === chip ? ' ms-on' : ''}" role="button" tabindex="0" onclick="mesaChip('${chip}')" onkeydown="if (event.key === 'Enter') mesaChip('${chip}')" style="--kc:${cor}">
    <span class="mo-kpi-label"><i class="ti ${ic}" style="color:${cor}"></i>${rot}</span><span class="mo-kpi-val">${val}</span><span class="mo-kpi-sub">${sub}</span></div>`;
  return `<div class="mo-kpis">
    ${kpi('fora', 'ti-alert-triangle', 'var(--red)', 'Fora da faixa', fora.length, `${nv('critico')} crít · ${nv('urgente')} urg · ${nv('atencao')} aten · ${_moRs(rs)}`)}
    ${kpi('cobrar', 'ti-clock-exclamation', 'var(--text3)', 'Cobrar lançamento', n(_msCobrar), 'sem lançamento no último dia')}
    ${kpi('pend', 'ti-file-invoice', 'var(--green)', 'NF/OS pendente', n(_msPend), 'ainda não consideradas')}
    ${kpi('semtrat', 'ti-message-off', 'var(--amber)', 'Fora sem tratativa', n(_msSemTrat), 'nem tratativa nem comentário no mês')}
    ${kpi('abertas', 'ti-progress', 'var(--accent)', 'Tratativas abertas', ab.length, `${esc} escalonada${esc === 1 ? '' : 's'} · ${inc} inconclusiva${inc === 1 ? '' : 's'}`)}
  </div>`;
}

function _msCorpoHtml(base) {
  if (_ms.aba === 'rank') return _mpTopHtml(base) + `<div class="mp-card"><h4 class="mp-tit">Por regional <span class="mo-hint">pior saúde primeiro</span></h4>${_msRankTab(base, 'regional')}</div>
    <div class="mp-card"><h4 class="mp-tit">Por central <span class="mo-hint">pior saúde primeiro</span></h4>${_msRankTab(base, 'central')}</div>`;
  if (_ms.aba === 'inv') return `<div class="mp-card"><h4 class="mp-tit">Inventário a inventário <span class="mo-hint">pares do recorte da Fila · últimos ${MURAL_RX_MESES} meses + o período</span></h4>
    <div id="ms-inv" class="mp-inv"><span class="mo-hint">Calculando…</span></div></div><div class="mp-card"><h4 class="mp-tit">Mês a mês por par <span class="mo-hint">maior acumulado primeiro</span></h4><div id="ms-inv-tab" class="ms-rolo"><span class="mo-hint">Calculando…</span></div></div>`;
  if (_ms.aba === 'giro') return _mpHistGiroHtml();
  if (_ms.aba === 'trat') return `<div class="mp-card"><h4 class="mp-tit">Tratativas por central <span class="mo-hint">mês do período</span></h4>${_msTratTab(base)}</div>`;
  if (_ms.aba === 'tl') return _mpTlHtml();
  const cnt = (f) => base.filter(f).length;
  const chips = MS_CHIPS.map(([k, rot, f]) => {
    const niv = !rot, on = _ms.chip === k ? ' on' : '';
    return `<button class="mp-niv-b${niv ? ' mp-niv-l' : ''}${on}"${niv ? ` style="--c:${_levelColor[k]}"` : ''} onclick="mesaChip('${k}')" aria-pressed="${!!on}">${niv ? _mpIco(k) + _levelLabel[k] : rot} <span class="mono">${cnt(f)}</span></button>`;
  }).join('');
  return `<div class="mp-niv">${chips}</div>
    <div class="ms-barra"><label class="mp-busca"><i class="ti ti-search"></i><input id="ms-busca" type="text" placeholder="Buscar: regional, central, material… (separe por vírgula)" value="${_moEsc(_ms.busca)}" oninput="mesaBusca(this.value)" aria-label="Buscar"></label>${_mpFiltrosBtnHtml()}</div>
    <div id="ms-fila" class="mp-card">${_msFilaHtml(base)}</div>`;
}

// ── Fila ──────────────────────────────────────────────────────────────────
const MS_NIV_ORD = { critico: 0, urgente: 1, sem_lancamento: 2, atencao: 3, bom: 4 };
const _msUlt = (p) => { const r = window.__anPares?.get(p.central + '|' + p.material); return r && !r.ausente ? r.dtFimLabel || '' : ''; };
const _msDataKey = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? m[3] + m[2] + m[1] : ''; };
const MS_ORD = {
  niv: (p) => -MS_NIV_ORD[_mpNivelRosca(p)] || 0, central: (p) => p.central, material: (p) => p.material,
  v: (p) => Math.abs(p.v), rs: (p) => Math.abs(p.rs), ult: (p) => _msDataKey(_msUlt(p)), sit: (p) => p.it?.prioridade || 0
};
function _msFilaPintar() {
  const f = document.getElementById('ms-fila');
  if (!f || !_ms._base) return muralRender();
  _mp._tratMemo = null;
  f.innerHTML = _msFilaHtml(_ms._base);
}
function _msFilaHtml(base) {
  const termos = _msTermos(), fn = _msChipFn(_ms.chip);
  const ps = base.filter(p => fn(p) && _msCasa(p, termos));
  if (_ms.ord) {
    const k = MS_ORD[_ms.ord];
    ps.sort((a, b) => { const x = k(a), y = k(b); return (x < y ? -1 : x > y ? 1 : 0) * _ms.dir; });
  } else ps.sort((a, b) => MS_NIV_ORD[_mpNivelRosca(a)] - MS_NIV_ORD[_mpNivelRosca(b)] || Math.abs(b.rs) - Math.abs(a.rs) || Math.abs(b.v) - Math.abs(a.v));
  if (!ps.length) return `<div class="empty-state" style="padding:24px"><p>${termos.length ? 'Nada encontrado.' : 'Nada neste recorte.'}</p></div>`;
  const adm = _moEhAdm();
  const th = (k, rot, tip) => `<th onclick="mesaOrd('${k}')" title="${tip || 'Ordenar'}">${rot}${_ms.ord === k ? ` <i class="ti ti-arrow-${_ms.dir > 0 ? 'up' : 'down'}"></i>` : ''}</th>`;
  // ponytail: corta em _ms.n linhas (Mostrar mais); virar rolagem virtual se o ADM precisar de milhares de uma vez.
  const linhas = ps.slice(0, _ms.n).map(p => _msLinha(p, adm)).join('');
  return `<div class="ms-rolo"><table class="mp-tab ms-tab"><thead><tr>
      ${th('niv', 'Nível')}${th('central', 'Central')}${th('material', 'Material')}${th('v', 'Variação')}${th('rs', 'R$')}
      ${th('ult', 'Último lanç.', 'Data do Est. Final no Analítico')}<th>Pendências</th><th>Tratativa</th>${th('sit', 'Situação', 'Ordenar pela prioridade da fila')}<th></th>
    </tr></thead><tbody>${linhas}</tbody></table></div>
    <div class="ms-rod"><span class="mo-hint">${Math.min(_ms.n, ps.length)} de ${ps.length} pares</span>${ps.length > _ms.n ? `<button class="btn btn-sm" onclick="mesaMais()">Mostrar mais ${Math.min(MS_PASSO, ps.length - _ms.n)}</button>` : ''}</div>`;
}
function _msLinha(p, adm) {
  const nv = _mpNivelRosca(p), it = p.it, pend = _mpPend([p], true);
  const trat = Object.entries(_mpTrat(p)).filter(([k]) => k !== 'sem' || it).map(([k, n]) => { const [rot, ic, cor] = MP_TRAT[k]; return _mpPill(cor, ic, n > 1 ? `${rot} ${n}` : rot, `${n} tratativa(s): ${rot.toLowerCase()}`); }).join('');
  const ult = _msUlt(p), esp = p.sl?.esperado;
  const sit = it ? (() => { const st = MURAL_STATUS[it.status] || {}, pr = _muralPrazoTxt(it);
      return `<span class="mo-status" style="--sc:${st.cor}">${st.label || ''}</span><small class="ms-sub"${pr.red ? ' style="color:var(--red)"' : ''}>${_moEsc(pr.t)}</small>`; })()
    : p.sl ? `<span class="mo-status" style="--sc:var(--text3)">Cobrar lançamento</span>` : `<span class="mo-status" style="--sc:var(--green)">Na faixa</span>`;
  return `<tr class="ms-lin${pend.cls}" onclick="muralPainelSel(this)" data-t="item" data-c="${_moEsc(p.central)}" data-m="${_moEsc(p.material)}" title="Abrir o Raio-X">
    <td><span class="mp-pill" style="--c:${_levelColor[nv]}"><i class="ti ${_levelIcon[nv]}"></i>${_levelLabel[nv]}</span></td>
    <td><b>${_moEsc(p.central)}</b><small class="ms-sub">${_moEsc(p.regional)}</small></td>
    <td><b>${_moEsc(p.material)}</b><small class="ms-sub">${adm ? _moEsc(it?.categoriaFoto || p.catKey || '') : ''}${it?.formato ? `${adm ? ' · ' : ''}${MURAL_FORMATO_LABEL[it.formato] || ''}` : ''}</small></td>
    <td class="mono" style="color:${_mpCor(p.v)}">${_moPesoSinal(p.v)}</td>
    <td class="mono">${Math.abs(p.rs) < 0.5 ? '' : _moRs(p.rs)}</td>
    <td class="mono">${p.sl ? `<span style="color:var(--red)">${ult ? 'último ' + ult.slice(0, 5) : 'nenhum'}</span><small class="ms-sub">esperado ${_moEsc(String(esp || '—').slice(0, 5))}</small>` : _moEsc(ult.slice(0, 5))}</td>
    <td><span class="mp-pills">${pend.html}${_mpOcupPill(p)}</span></td>
    <td><span class="mp-pills">${trat}</span>${it?.causa ? `<small class="ms-sub">${_moEsc(it.causa)}</small>` : ''}</td>
    <td class="ms-sit">${sit}</td>
    <td><span class="mp-com" role="button" title="Comentar / ocorrência" aria-label="Comentar / ocorrência" data-c="${_moEsc(p.central)}" data-m="${_moEsc(p.material)}" data-v="${p.v}" onclick="event.stopPropagation(); muralComentarItem(this)"><i class="ti ti-message-plus"></i></span></td>
  </tr>`;
}

// ── Ranking por regional / central ────────────────────────────────────────
function _msRankTab(base, campo) {
  const rows = [..._mpAgrupar(base, p => p[campo])].map(([nome, ps]) => {
    const s = campo === 'central' ? _mpSaudeCentral(ps) : _mpSaude(ps), fora = ps.filter(p => p.it), cnt = (f) => ps.filter(f).length;
    return { nome, reg: ps[0].regional, s, n: ps.length, cr: fora.filter(p => p.nivel === 'critico').length, ur: fora.filter(p => p.nivel === 'urgente').length,
      at: fora.filter(p => p.nivel === 'atencao').length, cob: cnt(_msCobrar), v: ps.reduce((t, p) => t + p.v, 0), rs: ps.reduce((t, p) => t + p.rs, 0),
      pend: cnt(_msPend), sem: cnt(_msSemTrat), ab: cnt(_msAberta) };
  }).sort((a, b) => a.s.score - b.s.score || Math.abs(b.rs) - Math.abs(a.rs));
  const z = (n, cor) => n ? `<b style="color:${cor}">${n}</b>` : '<span class="mo-hint">0</span>';
  return `<div class="ms-rolo"><table class="mp-tab"><thead><tr><th>${campo === 'central' ? 'Central' : 'Regional'}</th><th>Saúde</th><th>Pares</th><th>Crít</th><th>Urg</th><th>Aten</th><th title="Sem lançamento no último dia">Cobrar</th><th>Variação</th><th>R$</th><th>NF/OS</th><th>Sem tratativa</th><th>Abertas</th></tr></thead>
    <tbody>${rows.map(r => `<tr><td><button class="mp-tab-nome" onclick="muralPainelSel(this)" data-t="${campo}" data-r="${_moEsc(r.reg)}" data-c="${_moEsc(r.nome)}" title="Filtrar a Fila">${_moEsc(r.nome)}</button>${campo === 'central' ? `<small class="ms-sub">${_moEsc(r.reg)}</small>` : ''}</td>
      <td class="mono">${_mpIco(r.s.nivel)} ${r.s.score}%</td><td class="mono">${r.n}</td><td class="mono">${z(r.cr, 'var(--red)')}</td><td class="mono">${z(r.ur, 'var(--urgente)')}</td><td class="mono">${z(r.at, 'var(--amber)')}</td>
      <td class="mono">${z(r.cob, 'var(--text2)')}</td><td class="mono" style="color:${_mpCor(r.v)}">${_moPesoSinal(r.v)}</td><td class="mono">${_moRs(r.rs)}</td>
      <td class="mono">${z(r.pend, 'var(--green)')}</td><td class="mono">${z(r.sem, 'var(--amber)')}</td><td class="mono">${z(r.ab, 'var(--accent)')}</td></tr>`).join('')}</tbody></table></div>`;
}

// ── Tratativas por central ────────────────────────────────────────────────
function _msTratTab(base) {
  const comps = _mpCompsPeriodo(), hoje = _trHoje(), cens = new Map(), noRecorte = new Set(base.map(p => p.central + '|' + p.material));
  base.forEach(p => { if (!cens.has(p.central)) cens.set(p.central, { reg: p.regional, fora: 0, sem: 0, andamento: 0, escalonado: 0, inconclusiva: 0, concluida: 0, encerrada: 0, velhas: 0, maisVelha: null });
    const c = cens.get(p.central); if (p.it) c.fora++; if (_msSemTrat(p)) c.sem++; });
  const lim = new Date(); lim.setDate(lim.getDate() - 15);
  (typeof tratLista === 'function' ? tratLista() : []).forEach(t => {
    if (!cens.has(t.central) || !noRecorte.has(t.central + '|' + t.material) || (comps && !comps.has(t.competencia))) return;
    const c = cens.get(t.central), st = tratStatus(t, hoje, tratMesFechado(t.competencia));
    const b = st.key === 'no_prazo' || st.key === 'vencida' ? (t.faixa === 'urgente' || t.faixa === 'critico' ? 'escalonado' : 'andamento') : st.key === 'inconclusivo' ? 'inconclusiva' : st.key === 'encerrada' ? 'encerrada' : 'concluida';
    c[b]++;
    const d = t.created_at ? new Date(t.created_at) : null;
    if (st.aberta && d) { if (d < lim) c.velhas++; if (!c.maisVelha || d < c.maisVelha) c.maisVelha = d; }
  });
  const ks = ['aglomerante', 'agregado', 'aditivo', 'adicao'];
  const rows = [...cens].sort((a, b) => b[1].sem - a[1].sem || b[1].fora - a[1].fora);
  const z = (n, cor) => n ? `<b style="color:${cor}">${n}</b>` : '<span class="mo-hint">0</span>';
  return `<div class="ms-rolo"><table class="mp-tab"><thead><tr><th>Central</th><th>Fora</th><th>Sem tratativa</th><th>Em andamento</th><th>Escalonadas</th><th>Inconclusivas</th><th>Concluídas</th><th>Encerradas</th><th title="Abertas há mais de 15 dias">Abertas &gt; 15 d</th><th>Mais antiga</th><th title="Tratativas encerradas que terminaram numa faixa menor que a de abertura">Resolução</th></tr></thead>
    <tbody>${rows.map(([c, r]) => `<tr><td><button class="mp-tab-nome" onclick="muralPainelSel(this)" data-t="central" data-r="${_moEsc(r.reg)}" data-c="${_moEsc(c)}" title="Filtrar a Fila">${_moEsc(c)}</button><small class="ms-sub">${_moEsc(r.reg)}</small></td>
      <td class="mono">${z(r.fora, 'var(--red)')}</td><td class="mono">${z(r.sem, 'var(--amber)')}</td><td class="mono">${z(r.andamento, 'var(--accent)')}</td><td class="mono">${z(r.escalonado, 'var(--red)')}</td>
      <td class="mono">${z(r.inconclusiva, 'var(--amber)')}</td><td class="mono">${z(r.concluida, 'var(--green)')}</td><td class="mono">${z(r.encerrada, 'var(--purple)')}</td>
      <td class="mono">${z(r.velhas, 'var(--red)')}</td><td class="mono">${r.maisVelha ? fmtPtDate(r.maisVelha).slice(0, 5) : '<span class="mo-hint">—</span>'}</td>
      <td class="mono">${_mpResTxt(_mpResolucao(ks, comps, new Set([c])))}</td></tr>`).join('')}</tbody></table></div>`;
}

// ── Visões pesadas: só calculam quando a sub-aba está aberta ──────────────
function _msDepois(base) {
  const gen = ++_ms.gen;
  if (_ms.aba === 'rank') { _mpTopPintar(); return; }
  if (_ms.aba === 'tl') { _mpTlAtualizar(base, { tipo: 'geral' }); return; }
  if (_ms.aba !== 'inv' && _ms.aba !== 'giro') return;
  const fn = _msChipFn(_ms.chip), termos = _msTermos();
  // ponytail: giro e inventários só dos 400 pares de maior variação do recorte (Operações nem calcula no Geral); subir o teto se não travar.
  const todosRec = base.filter(p => fn(p) && _msCasa(p, termos)), ps = todosRec.slice().sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 400);
  const corte = todosRec.length > ps.length ? `<p class="mo-hint">Os ${ps.length} pares de maior variação, de ${todosRec.length}. Use os chips ou os filtros para ver o resto.</p>` : '';
  setTimeout(async () => { try {
    const ced = { t: performance.now() };
    _mpConferirCaches();
    if (_ms.aba === 'giro') {
      for (let i = 0; i < ps.length; i++) { _mpCmPar(ps[i]); await muralCederTempo(ced); if (gen !== _ms.gen) return; }
      const cm = document.getElementById('mp-cm');
      if (cm) cm.innerHTML = _mpCmHtml(_mp._cm = _mpCmEscopo(ps), cm.clientWidth, _mpCmMeses({ tipo: 'geral' }), ps);
      const giro = document.getElementById('mp-giro');
      if (giro) giro.innerHTML = _mpGiroHtml(ps, { tipo: 'regional' }) + corte;
      return;
    }
    const top = ps;
    const inv = document.getElementById('ms-inv'), acum = [];
    for (let i = 0; i < top.length; i++) {
      acum.push([top[i], _mpAcumPar(top[i])]);
      if (inv && i % 20 === 0) inv.innerHTML = `<span class="mo-hint">Calculando… ${i} de ${top.length} pares</span>`;
      await muralCederTempo(ced); if (gen !== _ms.gen) return;
    }
    if (inv) inv.innerHTML = _mpInvHtml(top, inv.clientWidth) + corte;
    const tab = document.getElementById('ms-inv-tab');
    if (tab) tab.innerHTML = _msInvTab(acum);
  } catch (err) {
    console.error('[Mesa] Erro no cálculo:', err);
    ['ms-inv', 'ms-inv-tab', 'mp-cm', 'mp-giro'].forEach(id => { const e = document.getElementById(id); if (e && /calculando/i.test(e.textContent)) e.innerHTML = `<span class="mo-hint" style="color:var(--red)">Não foi possível calcular: ${_moEsc(err.message || String(err))}</span>`; });
  } }, 0);
}
// Matriz par × mês: os últimos MURAL_RX_MESES inventários + o período + o acumulado.
function _msInvTab(acum) {
  const meses = _mpInvMesesDisp().slice(-MURAL_RX_MESES);
  const v = (x) => x == null ? '<span class="mo-hint">—</span>' : `<span style="color:${_mpCor(x)}">${_moPesoSinal(x)}</span>`;
  // ponytail: mostra os 100 de maior acumulado; o gráfico acima já soma todos.
  const rows = acum.sort((a, b) => Math.abs(b[1].v) - Math.abs(a[1].v)).slice(0, 100);
  return `<table class="mp-tab"><thead><tr><th>Par</th>${meses.map(m => `<th>${m.rot}</th>`).join('')}<th>Período</th><th>Acumulado</th></tr></thead>
    <tbody>${rows.map(([p, a]) => `<tr class="ms-lin" onclick="muralPainelSel(this)" data-t="item" data-c="${_moEsc(p.central)}" data-m="${_moEsc(p.material)}" title="Abrir o Raio-X">
      <td><b>${_moEsc(p.material)}</b><small class="ms-sub">${_moEsc(p.central)}</small></td>
      ${meses.map(m => `<td class="mono">${v(a.meses.find(x => x.chave === m.chave)?.v)}</td>`).join('')}
      <td class="mono">${v(p.v)}</td><td class="mono"><b>${v(a.v)}</b></td></tr>`).join('')}</tbody></table>`;
}
