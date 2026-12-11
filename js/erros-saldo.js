// ═══════════════════════════════════════════════════════════════════════════
// Erros de saldo (Hugo, 11/12/2026) — aba do Analítico + alerta na Micro.
//
// Erro de saldo = OS das Saídas que ainda não deu baixa no SAP (mov 201) por
// algum problema com o material (NF pendente, traço incorreto, saída
// indevida…). Uma linha por central × material; o analista escreve a
// conclusão (o que aconteceu e o que foi feito) e marca OK.
//
// Histórico (tabela erros_saldo, migração 20261211_erros_saldo.sql): uma
// linha por episódio. Atualiza a cada análise (novas Saídas/SAP):
//   par com OS pendente e sem erro aberto → abre;
//   erro aberto → peso/OS atualizados;
//   erro aberto cujas OS baixaram → baixado (histórico);
//   OK marcado, mas uma importação do SAP feita DEPOIS do OK ainda mostra a
//   OS pendente → reaberto.
// Só o ADM grava a abertura, a atualização, a baixa e a reabertura (Hugo,
// 11/12/2026) — uma fonte só (o SAP do ADM), sem vai e volta entre navegadores.
// Os analistas escrevem a conclusão e marcam OK.
//
// Diferença da Micro: lá a OS pendente é do período analisado; aqui vale
// qualquer data, MAS só dentro da janela que o SAP local da central cobre
// (do 1º ao último lançamento SAP dela). Fora dela não dá para saber se a
// OS baixou — sem isso, OS antigas (SAP parcial do analista) ficariam
// pendentes para sempre. "Considerar OS" da Micro não tira nada daqui:
// considerar não é baixar.
// ponytail: OS emitida perto do fim do SAP importado e baixada depois dele
// abre e baixa sozinha na importação seguinte (episódio sem conclusão no
// histórico). Se incomodar, ignorar os últimos N dias da janela.
// ponytail: peso somado como vem das Saídas (UM padrão KG); outra UM não é
// convertida.
// ═══════════════════════════════════════════════════════════════════════════

const _es = { rows: [], carregado: false, erro: null, aba: 'abertos', sinc: false, ch: null, calc: null, abertas: new Set(), catFechadas: new Set(), conf: null, filtro: null };

// ── Cálculo (só no navegador: depende do SAP local) ────────────────────────
// Ordem de baixa do SAP (Hugo, 11/12/2026): dentro de uma OS ele baixa
// Aglomerante > Agregado graúdo > Agregado miúdo > Aditivo > Adição; um erro
// num grupo trava os seguintes. Por isso a baixa é conferida por OS + CATEGORIA
// (não só pelo nº da OS) — por categoria e não pelo nome porque Saídas e SAP
// nomeiam diferente o mesmo material (CIMENTO - BLEND × CIMENTO, AREIA
// INDUSTRIAL × AREIA ULTRAFINA; PSU1, 11/12/2026); material sem categoria
// casa pelo nome. Em cada OS, só o primeiro grupo pendente na ordem
// é a CAUSA (vira erro de saldo); os grupos seguintes ficam TRAVADOS (só
// aparecem nas OS pendentes, esmaecidos). Material sem categoria não entra na
// ordem: é causa própria e não trava nada. Água potável não baixa: fora.
// ponytail: a Micro (botões NF/OS, Visão Pendências) segue conferindo só pelo nº da OS.
const _ES_ORDEM = CATEGORIAS_MATERIAL; // já está na ordem de baixa
function errosSaldoCalcular() {
  ensureSaidasIndex();
  const { byCentral } = getSapIndex();
  const pares = new Map(), julgadas = new Set(), travados = [];
  const ordemDe = new Map(), ign = new Map(); // por material: a busca no cadastro é o que custa
  const ordem = m => { let o = ordemDe.get(m); if (o === undefined) ordemDe.set(m, o = _ES_ORDEM.indexOf(normalizeCategoriaMaterial(getCategoriaPorGrupo(m)))); return o; };
  const grupo = m => { const o = ordem(m); return o < 0 ? 'M:' + m : 'C' + o; }; // categoria, ou o nome sem ela
  const ignorar = m => { let v = ign.get(m); if (v === undefined) ign.set(m, v = _esIgnorar(m)); return v; };
  // Só até o dia ANTERIOR: o dia atual não se corrige (Hugo, 11/12/2026).
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0); const ateOntem = hoje.getTime();
  _saidasByCentral.forEach((saidas, central) => {
    const sap = byCentral.get(central) || [];
    if (!sap.length) return;
    let min = Infinity, max = -Infinity;
    const refs = new Set();
    for (const s of sap) {
      const t = parseDateTs(s.dtLanc);
      if (t !== null) { if (t < min) min = t; if (t > max) max = t; }
      if (normMov(s.movimento) !== '201') continue;
      const m = '|' + grupo(s.material || '—');
      if (String(s.ref || '').trim()) refs.add(_pendNormSapRefOS(s.ref) + m);
      if (String(s.documento || '').trim()) refs.add(_pendNormSapRefOS(s.documento) + m);
    }
    julgadas.add(central);
    const porOs = new Map(); // nº da OS → linhas pendentes dela
    for (const r of saidas) {
      if (!r.os || r.os === '—' || !num(r.peso) || ignorar(r.material)) continue;
      const t = parseDateTs(r.dtEmissao), material = r.material || '—', osN = _pendNormOS(r.os);
      if (t === null || t < min || t > max || t >= ateOntem || refs.has(osN + '|' + grupo(material))) continue;
      let l = porOs.get(osN); if (!l) porOs.set(osN, l = []);
      l.push({ r, material, ordem: ordem(material) });
    }
    porOs.forEach(l => {
      const causa = Math.min(...l.map(x => x.ordem < 0 ? Infinity : x.ordem));
      for (const { r, material, ordem } of l) {
        const o = { os: String(r.os), data: r.dtEmissao || '', peso: num(r.peso), contrato: r.contrato || '' };
        if (ordem > causa) { travados.push({ central, material, por: _ES_ORDEM[causa], ...o }); continue; }
        const k = central + '|' + material;
        let e = pares.get(k);
        if (!e) pares.set(k, e = { central, material, peso: 0, os: [] });
        e.peso += o.peso; e.os.push(o);
      }
    });
  });
  return (_es.calc = { pares, julgadas, travados, v: _dadosVersao });
}

// ── Supabase: carga, tempo real e gravação ─────────────────────────────────
async function syncErrosSaldoFromSupabase() {
  if (!window.supabaseClient || !window.currentUser) return;
  try {
    _es.rows = await fetchAllRows('erros_saldo');
    _es.carregado = true; _es.erro = null;
    _esRealtimeInit();
    _esConfCarregar();
  } catch (err) {
    _es.erro = err;
    console.warn('[Erros de saldo] Tabela indisponível (a migração 20261211_erros_saldo rodou?):', err);
  }
  errosSaldoRefresh();
}

function _esAplicar(row) {
  const i = _es.rows.findIndex(r => r.id === row.id);
  if (i >= 0) _es.rows[i] = { ..._es.rows[i], ...row }; else _es.rows.push(row);
}

function _esRealtimeInit() {
  if (_es.ch || !window.supabaseClient) return;
  _es.ch = window.supabaseClient.channel('erros_saldo_realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'erros_saldo' }, (p) => {
      if (p.eventType === 'DELETE') _es.rows = _es.rows.filter(r => r.id !== p.old?.id);
      else if (p.new) _esAplicar(p.new);
      errosSaldoRefresh();
    })
    .subscribe();
}

// Última conferência do ADM (tabela erros_saldo_conferencia, migração
// 20261211_erros_saldo_conferencia.sql). Canal próprio: sem a tabela, só não aparece.
async function _esConfCarregar() {
  const { data, error } = await window.supabaseClient.from('erros_saldo_conferencia').select('*').eq('id', 1).maybeSingle();
  if (error) { console.warn('[Erros de saldo] Conferência indisponível (rodou a migração 20261211_erros_saldo_conferencia?):', error); return; }
  _es.conf = data;
  errosSaldoRefresh();
  window.supabaseClient.channel('erros_saldo_conf_realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'erros_saldo_conferencia' }, (p) => { if (p.new?.id) { _es.conf = p.new; errosSaldoRefresh(); } })
    .subscribe();
}

async function _esGravar(id, dados) {
  const t = window.supabaseClient.from('erros_saldo');
  const { data, error } = await (id ? t.update(dados).eq('id', id) : t.insert(dados)).select().single();
  if (error) {
    if (error.code === '23505') { // outro navegador abriu o mesmo par agora
      const { data: ja } = await window.supabaseClient.from('erros_saldo').select('*')
        .eq('central', dados.central).eq('material', dados.material).neq('status', 'baixado').maybeSingle();
      if (ja) _esAplicar(ja);
      return ja || null;
    }
    console.warn('[Erros de saldo] Falha ao gravar:', error);
    return null;
  }
  _esAplicar(data);
  return data;
}

const _esAberto = r => r.status !== 'baixado';
const _esAssin = l => (l || []).map(o => `${o.os}@${o.data}@${Number(o.peso).toFixed(3)}`).sort().join(',');
const _esUltSap = () => (state.imports || []).reduce((m, i) => i.modulo === 'SAP' ? Math.max(m, i.createdAt || 0) : m, 0);

// Fim de importação de SAP/Saídas (dashboard.js) e chegada da base compartilhada:
// recalcula as OS pendentes, grava os erros (só o ADM) e redesenha a aba e o alerta.
function errosSaldoAposDados() {
  _es.calc = null;
  errosSaldoSincronizar().finally(errosSaldoRefresh);
}

// Chamado ao fim da análise do Mural (mesmo ponto do tratSincronizar).
async function errosSaldoSincronizar() {
  const eu = window.currentUser;
  if (_es.sinc || !_es.carregado || !window.supabaseClient || eu?.role !== 'admin' || !state.sap?.length) return;
  _es.sinc = true;
  try {
    if (typeof _baseFila !== 'undefined') await _baseFila; // base compartilhada terminando de chegar
    const { pares, julgadas } = errosSaldoCalcular();
    const abertos = new Map(_es.rows.filter(_esAberto).map(r => [r.central + '|' + r.material, r]));
    const ultSap = _esUltSap(), agora = new Date().toISOString(), ced = { t: performance.now() };
    for (const [k, e] of pares) {
      if (_esIgnorar(e.material)) continue;
      const r = abertos.get(k);
      if (!r) {
        await _esGravar(null, { central: e.central, material: e.material, cod_material: getCodSapPorGrupo(e.material) || null, peso: e.peso, os: e.os });
      } else {
        const patch = {};
        if (Math.abs(Number(r.peso) - e.peso) > 0.001 || _esAssin(r.os) !== _esAssin(e.os)) Object.assign(patch, { peso: e.peso, os: e.os });
        if (r.ok && r.ok_em && ultSap > Date.parse(r.ok_em)) Object.assign(patch, { status: 'reaberto', ok: false, reaberto_em: agora });
        if (Object.keys(patch).length) await _esGravar(r.id, { ...patch, atualizado_em: agora });
      }
      await muralCederTempo(ced);
    }
    for (const [k, r] of abertos) {
      if (pares.has(k) || !julgadas.has(r.central) || _esIgnorar(r.material)) continue;
      await _esGravar(r.id, { status: 'baixado', baixado_em: agora, atualizado_em: agora });
      await muralCederTempo(ced);
    }
    const conf = { id: 1, conferido_em: new Date().toISOString(), conferido_por: eu.nome_exibicao?.trim() || eu.email || null };
    const { error } = await window.supabaseClient.from('erros_saldo_conferencia').upsert(conf);
    if (!error) _es.conf = conf;
  } catch (err) {
    console.warn('[Erros de saldo] Erro na sincronização:', err);
  } finally {
    _es.sinc = false;
  }
  errosSaldoRefresh();
}

// ── Ações do analista ──────────────────────────────────────────────────────
async function errosSaldoConcluir(id, texto) {
  await _esGravar(id, { conclusao: texto.trim() || null, atualizado_em: new Date().toISOString() });
  errosSaldoRefresh();
}

async function errosSaldoOk(id, chk) {
  const r = _es.rows.find(x => x.id === id);
  const txt = chk.closest('tr')?.querySelector('textarea')?.value.trim() || r?.conclusao || '';
  if (chk.checked && !txt) {
    chk.checked = false;
    toast('Escreva a conclusão (o que aconteceu e o que foi feito) antes de marcar OK.', 'error');
    return;
  }
  const eu = window.currentUser, agora = new Date().toISOString();
  await _esGravar(id, chk.checked
    ? { ok: true, conclusao: txt, ok_por: eu.id, ok_por_nome: eu.nome_exibicao?.trim() || eu.email || null, ok_em: agora, atualizado_em: agora }
    : { ok: false, ok_por: null, ok_por_nome: null, ok_em: null, atualizado_em: agora });
  errosSaldoRefresh();
}

// ── Tela ───────────────────────────────────────────────────────────────────
// Água potável (cód. 13) fica fora de tudo (Hugo, 11/12/2026). As Saídas não
// guardam o código: casa pelo cadastro (cód. 13) ou pelo nome.
// ponytail: lista fixa; se aparecerem outros materiais a ignorar, virar config.
const _esIgnorar = m => String(getCodSapPorGrupo(m) || '').replace(/^0+/, '') === '13'
  || String(m || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().includes('AGUA POTAVEL');
const _esMeu = r => !_esIgnorar(r.material) && (typeof muralParMeInteressa !== 'function' || muralParMeInteressa(r.material));
// Tela, alerta e contadores só com as OS do período do seletor do Analítico
// (Hugo, 11/12/2026). O que fica gravado (histórico) segue com todas as datas:
// trocar o mês no seletor não pode "baixar" erro que continua aberto.
function _esPer() {
  const a = window.__analiticoDtIni, b = window.__analiticoDtFim;
  if (!a || !b) return null;
  const fim = new Date(b); fim.setHours(23, 59, 59, 999);
  return { ini: new Date(a).setHours(0, 0, 0, 0), fim: fim.getTime() };
}
const _esNoPer = (data, per = _esPer()) => { if (!per) return true; const t = parseDateTs(data); return t !== null && t >= per.ini && t <= per.fim; };
// Erro gravado → só as OS dele no período (peso refeito); nenhuma = fora.
function _esRecorte(r, per = _esPer()) {
  if (!per) return r;
  const os = (r.os || []).filter(o => _esNoPer(o.data, per));
  return os.length ? { ...r, os, peso: os.reduce((t, o) => t + Number(o.peso || 0), 0) } : null;
}
const _esPerRot = () => { const p = _esPer(); return p ? `${new Date(p.ini).toLocaleDateString('pt-BR')} a ${new Date(p.fim).toLocaleDateString('pt-BR')}` : 'todas as datas'; };
const _esPendentes = () => _es.rows.filter(r => _esAberto(r) && !r.ok && _esMeu(r)).map(r => _esRecorte(r)).filter(Boolean);
const _esKg = v => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const _esDia = iso => iso ? new Date(iso).toLocaleDateString('pt-BR') : '—';
const _esCat = m => normalizeCategoriaMaterial(getCategoriaPorGrupo(m)) || 'Sem categoria';
const _esOsTip = l => (l || []).map(o => `OS ${o.os} · ${o.data || '—'} · ${_esKg(o.peso)} kg`).join('\n');
const _esH = escapeHtml;

function errosSaldoAba(aba) { _es.aba = aba; renderErrosSaldo(); }
function errosSaldoCat(c) { _es.catFechadas.has(c) ? _es.catFechadas.delete(c) : _es.catFechadas.add(c); renderErrosSaldo(); }
// Clique num erro em aberto filtra as OS pendentes pelo par (de novo = limpa).
function errosSaldoFiltrar(ev, id) {
  if (ev?.target.closest('textarea, input, button')) return;
  const r = _es.rows.find(x => x.id === id);
  _es.filtro = !r || (_es.filtro?.central === r.central && _es.filtro?.material === r.material) ? null
    : { central: r.central, material: r.material, os: new Set((r.os || []).map(o => String(o.os))) }; // as OS do erro, com o que ele trava
  renderErrosSaldo();
}
function errosSaldoGrupo(k) { _es.abertas.has(k) ? _es.abertas.delete(k) : _es.abertas.add(k); renderErrosSaldo(); }

// Card no padrão da Visão Pendências (table-card / pv-card / pv-table).
const _esCard = (icone, titulo, cont, sub, corpo, extra = '') => `<div class="table-card pv-card es-card ${extra}">
  <div class="table-header pv-card-header"><span class="table-title"><i class="ti ${icone}"></i> ${titulo}</span><span class="pv-card-count">${cont}</span></div>
  <div class="pv-card-sub">${sub}</div><div class="pv-card-body es-body">${corpo}</div></div>`;

function renderErrosSaldo() {
  const box = document.getElementById('an-erros-container');
  if (!box) return;
  // Alguém digitando a conclusão: redesenhar apagaria o texto. Espera sair do campo.
  const foco = box.querySelector('.es-concl:focus');
  if (foco) { if (!foco._esEspera) { foco._esEspera = true; foco.addEventListener('blur', () => setTimeout(renderErrosSaldo), { once: true }); } return; }
  if (_es.erro) { box.innerHTML = '<div class="es-vazio"><i class="ti ti-database-off"></i>Tabela de erros de saldo indisponível — rodar a migração 20261211_erros_saldo.sql no Supabase.</div>'; return; }
  // Por categoria e depois central (Hugo, 11/12/2026); no mesmo par, o maior peso primeiro.
  const abertos = _es.rows.filter(r => _esAberto(r) && _esMeu(r)).map(r => _esRecorte(r)).filter(Boolean).sort((a, b) => _esCat(a.material).localeCompare(_esCat(b.material)) || a.central.localeCompare(b.central) || b.peso - a.peso);
  const hist = _es.rows.filter(r => !_esAberto(r) && _esMeu(r)).map(r => _esRecorte(r)).filter(Boolean).sort((a, b) => String(b.baixado_em).localeCompare(String(a.baixado_em)));
  // Abertos = erros em aberto e OS pendentes lado a lado (Hugo, 11/12/2026).
  // As OS só recalculam com a aba aberta e dados novos (_dadosVersao).
  const osPend = _es.aba !== 'historico' ? _esOsPendentes() : null;
  const abas = [['abertos', 'ti-alert-octagon', 'Abertos', abertos.filter(r => !r.ok).length], ['historico', 'ti-history', 'Histórico', hist.length]];
  const topo = `<div class="es-seg" role="tablist">${abas.map(([k, ic, rot, n]) =>
    `<button class="es-seg-btn${_es.aba === k ? ' active' : ''}" role="tab" aria-selected="${_es.aba === k}" onclick="errosSaldoAba('${k}')"><i class="ti ${ic}"></i>${rot}<span>${n}</span></button>`).join('')}</div>`
    + `<span class="es-conf${_es.conf ? '' : ' es-conf-nunca'}"><i class="ti ti-refresh"></i>${_es.conf
      ? `Atualizado pelo ADM em <b>${new Date(_es.conf.conferido_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</b>`
      : 'Ainda não atualizado pelo ADM'}</span>`;
  const corpo = _es.aba === 'historico' ? _esHistHtml(hist) : `<div class="es-lado">${_esOsHtml(osPend)}${_esAbertosHtml(abertos)}</div>`;
  box.innerHTML = `<div class="es-topo">${topo}</div>` + corpo;
}

function _esAbertosHtml(rows) {
  const pend = rows.filter(r => !r.ok).length;
  const sub = `Período analisado: <b>${_esPerRot()}</b>. Par central × material com OS sem baixa no SAP (mov. 201). Escreva o que aconteceu e o que foi feito e marque OK.`;
  if (!rows.length) return _esCard('ti-alert-octagon', 'Erros de saldo em aberto', 0, sub, `<div class="es-vazio"><i class="ti ti-circle-check"></i>${_es.carregado ? 'Nenhum erro de saldo em aberto.' : 'Carregando…'}</div>`, 'es-card-ok');
  return _esCard('ti-alert-octagon', 'Erros de saldo em aberto', `${pend} pendente${pend === 1 ? '' : 's'}`, sub, `<table class="pv-table es-tab">
    <colgroup><col style="width:100px"><col style="width:66px"><col><col style="width:78px"><col style="width:112px"><col style="width:38%"><col style="width:44px"></colgroup>
    <thead><tr><th>Categoria</th><th>Central</th><th>Material</th><th>Cód. material</th><th class="num">Peso (kg)</th><th>Conclusão</th><th class="es-c">OK</th></tr></thead><tbody>
    ${rows.map(r => `<tr class="es-clic${r.ok ? ' es-ok' : ''}${_es.filtro?.central === r.central && _es.filtro?.material === r.material ? ' es-sel' : ''}" onclick="errosSaldoFiltrar(event, '${r.id}')" title="Clique para ver só as OS deste item">
      <td>${_esH(_esCat(r.material))}</td>
      <td class="es-forte">${_esH(r.central)}</td>
      <td class="pv-mat-cell" title="${_esH(r.material)}">${_esH(r.material)}${r.status === 'reaberto' ? ' <span class="es-selo">Reaberto</span>' : ''}</td>
      <td class="es-mono">${_esH(r.cod_material || '—')}</td>
      <td class="num" title="${_esH(_esOsTip(r.os))}"><span class="es-forte">${_esKg(r.peso)}</span> <span class="es-nos">${(r.os || []).length} OS</span></td>
      <td><textarea class="es-concl" rows="1" placeholder="O que aconteceu e o que foi feito…" onchange="errosSaldoConcluir('${r.id}', this.value)">${_esH(r.conclusao || '')}</textarea>${r.ok ? `<div class="es-okpor"><i class="ti ti-clock"></i> OK por ${_esH(r.ok_por_nome || '—')} em ${_esDia(r.ok_em)} · aguardando baixa no SAP</div>` : ''}</td>
      <td class="es-c"><input type="checkbox" class="es-chk"${r.ok ? ' checked' : ''} title="${r.ok ? 'Desmarcar' : 'Marcar como resolvido'}" onchange="errosSaldoOk('${r.id}', this)"></td>
    </tr>`).join('')}</tbody></table>`);
}

function _esHistHtml(rows) {
  const sub = `Período analisado: <b>${_esPerRot()}</b>. Erros cujas OS do período já deram baixa no SAP, com a conclusão registrada.`;
  if (!rows.length) return _esCard('ti-history', 'Histórico de correções', 0, sub, '<div class="es-vazio"><i class="ti ti-history"></i>Nenhum erro de saldo baixado ainda.</div>');
  return _esCard('ti-history', 'Histórico de correções', rows.length, sub, `<table class="pv-table es-tab">
    <colgroup><col style="width:120px"><col style="width:90px"><col style="width:220px"><col style="width:96px"><col style="width:110px"><col><col style="width:170px"><col style="width:90px"><col style="width:90px"></colgroup>
    <thead><tr><th>Categoria</th><th>Central</th><th>Material</th><th>Cód. material</th><th class="num">Peso (kg)</th><th>Conclusão</th><th>Resolvido por</th><th>Aberto</th><th>Baixou</th></tr></thead><tbody>
    ${rows.map(r => `<tr>
      <td>${_esH(_esCat(r.material))}</td><td class="es-forte">${_esH(r.central)}</td>
      <td class="pv-mat-cell" title="${_esH(r.material)}">${_esH(r.material)}${r.reaberto_em ? ' <span class="es-selo">Reabriu</span>' : ''}</td>
      <td class="es-mono">${_esH(r.cod_material || '—')}</td>
      <td class="num" title="${_esH(_esOsTip(r.os))}">${_esKg(r.peso)}</td>
      <td class="es-txt">${r.conclusao ? _esH(r.conclusao) : '<span class="es-sem">Baixou sem conclusão</span>'}</td>
      <td>${r.ok ? _esH(r.ok_por_nome || '—') + ` <span class="es-nos">${_esDia(r.ok_em)}</span>` : '—'}</td>
      <td class="es-mono">${_esDia(r.aberto_em)}</td><td class="es-mono">${_esDia(r.baixado_em)}</td>
    </tr>`).join('')}</tbody></table>`);
}

// Todas as OS pendentes (cálculo local), agrupadas por categoria e central.
function _esOsPendentes() {
  const c = _es.calc?.v === _dadosVersao ? _es.calc : state.sap?.length && state.saidas?.length ? errosSaldoCalcular() : null;
  if (!c) return [];
  const out = [];
  const per = _esPer();
  c.pares.forEach(e => { if (_esMeu(e)) e.os.forEach(o => { if (_esNoPer(o.data, per)) out.push({ cat: _esCat(e.material), central: e.central, material: e.material, ...o }); }); });
  c.travados.forEach(t => { if (_esMeu(t) && _esNoPer(t.data, per)) out.push({ cat: _esCat(t.material), ...t }); });
  return out.sort((a, b) => a.cat.localeCompare(b.cat) || a.central.localeCompare(b.central) || (parseDateTs(a.data) ?? 0) - (parseDateTs(b.data) ?? 0));
}

// Uma seção por categoria (cabeçalho com OS e kg); dentro, uma linha-resumo
// por central (clique abre as OS dela) — com poucas OS, já vem tudo aberto.
function _esOsHtml(lista) {
  const f = _es.filtro;
  if (f && lista) lista = lista.filter(o => o.central === f.central && f.os.has(String(o.os)));
  const chip = f ? `<button class="es-filtro" onclick="_es.filtro = null; renderErrosSaldo()" title="Limpar o filtro"><i class="ti ti-filter"></i>${_esH(f.central)} · ${_esH(f.material)}<i class="ti ti-x"></i></button>` : '';
  const sub = `Período analisado: <b>${_esPerRot()}</b> (até ontem). OS das Saídas sem baixa no SAP (mov. 201), conferidas por OS e categoria.`
    + '  Travado = esperando o grupo anterior da ordem de baixa (Aglomerante › Agregado graúdo › Agregado miúdo › Aditivo › Adição).';
  if (!lista.length) return _esCard('ti-file-text', 'OS pendentes', 0, sub + chip, `<div class="es-vazio"><i class="ti ti-circle-check"></i>${state.sap?.length ? 'Nenhuma OS pendente.' : 'Importe o SAP para ver as OS pendentes.'}</div>`);
  const grupos = new Map();
  lista.forEach(o => {
    let g = grupos.get(o.cat); if (!g) grupos.set(o.cat, g = { kg: 0, n: 0, cen: new Map() });
    let c = g.cen.get(o.central); if (!c) g.cen.set(o.central, c = { kg: 0, os: [] });
    g.n++; c.os.push(o);
    if (!o.por) { g.kg += o.peso; c.kg += o.peso; } // totais = peso com erro; travado à parte
  });
  const recolhe = !f && lista.length > 500; // filtrado: tudo aberto
  const travKg = lista.reduce((t, o) => t + (o.por ? o.peso : 0), 0);
  // Categoria: clique recolhe/expande (começa aberta).
  const secoes = [...grupos].map(([cat, g]) => { const catAberta = !_es.catFechadas.has(cat); return `<tbody class="es-sec">
    <tr class="es-g1" onclick="errosSaldoCat('${_esH(cat).replace(/'/g, '&#39;')}')"><td colspan="5"><i class="ti ti-chevron-${catAberta ? 'down' : 'right'}"></i> ${_esH(cat)} <span class="es-nos">${g.cen.size} ${g.cen.size === 1 ? 'central' : 'centrais'} · ${g.n} OS</span></td><td class="num">${_esKg(g.kg)}</td></tr>
    ${!catAberta ? '' : [...g.cen].map(([central, c]) => {
      const k = cat + '|' + central, aberta = !recolhe || _es.abertas.has(k);
      return `<tr class="es-g2" onclick="errosSaldoGrupo('${_esH(k).replace(/'/g, '&#39;')}')">
        <td><i class="ti ti-chevron-${aberta ? 'down' : 'right'}"></i> <span class="es-forte">${_esH(central)}</span></td><td colspan="4"><span class="es-nos">${c.os.length} OS</span></td><td class="num es-forte">${_esKg(c.kg)}</td></tr>`
        + (aberta ? c.os.map(o => `<tr class="es-os${o.por ? ' es-trav' : ''}"><td></td><td class="es-mono">${_esH(o.data || '—')}</td><td class="es-mono es-forte">${_esH(o.os)}</td><td class="pv-mat-cell" title="${_esH(o.contrato || '—')}">${_esH(o.contrato && o.contrato !== '—' ? o.contrato : '—')}</td><td class="pv-mat-cell" title="${_esH(o.material)}${o.por ? ` — travado: o SAP só baixa depois que o ${_esH(o.por)} desta OS for resolvido` : ''}">${_esH(o.material)}${o.por ? ` <span class="es-selo es-selo-trav"><i class="ti ti-lock"></i> Travado por ${_esH(o.por)}</span>` : ''}</td><td class="num">${_esKg(o.peso)}</td></tr>`).join('') : '');
    }).join('')}</tbody>`; }).join('');
  return _esCard('ti-file-text', 'OS pendentes', `${lista.length} OS`, sub + chip, `<table class="pv-table es-tab es-tab-os">
    <colgroup><col style="width:130px"><col style="width:88px"><col style="width:70px"><col style="width:22%"><col><col style="width:96px"></colgroup>
    <thead><tr><th>Categoria / Central</th><th>Data OS</th><th>OS</th><th>Contrato</th><th>Material</th><th class="num">Peso (kg)</th></tr></thead>${secoes}
    <tfoot><tr class="es-tot"><td colspan="5">Total geral com erro <span class="es-nos">${grupos.size} ${grupos.size === 1 ? 'categoria' : 'categorias'} · ${lista.length} OS${travKg ? ` · <i class="ti ti-lock"></i> ${_esKg(travKg)} kg travados` : ''}</span></td><td class="num">${_esKg(lista.reduce((t, o) => t + (o.por ? 0 : o.peso), 0))}</td></tr></tfoot></table>`);
}

// Alerta da Micro + contador da aba + a aba aberta.
let _esRefreshPend = false;
function errosSaldoRefresh() {
  if (_esRefreshPend) return;
  _esRefreshPend = true;
  setTimeout(() => {
    _esRefreshPend = false;
    const pend = _esPendentes(), n = pend.length;
    const cnt = document.getElementById('an-view-btn-erros-count');
    if (cnt) { cnt.textContent = n; cnt.style.display = n ? '' : 'none'; }
    const al = document.getElementById('micro-erros-alerta');
    if (al) {
      al.style.display = n ? '' : 'none';
      if (n) al.innerHTML = `<i class="ti ti-alert-octagon"></i><b>HÁ ERROS DE SALDO PENDENTES. VERIFICAR É PRIORIDADE</b>
        <span>${n} ${n === 1 ? 'erro' : 'erros'} · ${_esKg(pend.reduce((s, r) => s + Number(r.peso || 0), 0))} kg</span><span class="es-alerta-ir">Ver erros <i class="ti ti-arrow-right"></i></span>`;
    }
    if (document.getElementById('an-view-pane-erros')?.style.display !== 'none') renderErrosSaldo();
  }, 50);
}
