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
// Quem grava é o dono da categoria (ou o ADM sem dono) — _trPossoGravar.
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

const _es = { rows: [], carregado: false, erro: null, aba: 'abertos', sinc: false, ch: null, calc: null, abertas: new Set() };

// ── Cálculo (só no navegador: depende do SAP local) ────────────────────────
function errosSaldoCalcular() {
  ensureSaidasIndex();
  const { byCentral } = getSapIndex();
  const pares = new Map(), julgadas = new Set();
  _saidasByCentral.forEach((saidas, central) => {
    const sap = byCentral.get(central) || [];
    if (!sap.length) return;
    let min = Infinity, max = -Infinity;
    const refs = new Set();
    for (const s of sap) {
      const t = parseDateTs(s.dtLanc);
      if (t !== null) { if (t < min) min = t; if (t > max) max = t; }
      if (normMov(s.movimento) !== '201') continue;
      if (String(s.ref || '').trim()) refs.add(_pendNormSapRefOS(s.ref));
      if (String(s.documento || '').trim()) refs.add(_pendNormSapRefOS(s.documento));
    }
    julgadas.add(central);
    for (const r of saidas) {
      if (!r.os || !num(r.peso)) continue;
      const t = parseDateTs(r.dtEmissao);
      if (t === null || t < min || t > max || refs.has(_pendNormOS(r.os))) continue;
      const material = r.material || '—', k = central + '|' + material;
      let e = pares.get(k);
      if (!e) pares.set(k, e = { central, material, peso: 0, os: [] });
      e.peso += num(r.peso);
      e.os.push({ os: String(r.os), data: r.dtEmissao || '', peso: num(r.peso) });
    }
  });
  return (_es.calc = { pares, julgadas, v: _dadosVersao });
}

// ── Supabase: carga, tempo real e gravação ─────────────────────────────────
async function syncErrosSaldoFromSupabase() {
  if (!window.supabaseClient || !window.currentUser) return;
  try {
    _es.rows = await fetchAllRows('erros_saldo');
    _es.carregado = true; _es.erro = null;
    _esRealtimeInit();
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

// Chamado ao fim da análise do Mural (mesmo ponto do tratSincronizar).
async function errosSaldoSincronizar() {
  const eu = window.currentUser;
  if (_es.sinc || !_es.carregado || !window.supabaseClient || !eu || eu.role === 'insumos' || !state.sap?.length) return;
  if (typeof _trPossoGravar !== 'function') return;
  _es.sinc = true;
  try {
    if (typeof _baseFila !== 'undefined') await _baseFila; // base compartilhada terminando de chegar
    const { pares, julgadas } = errosSaldoCalcular();
    const abertos = new Map(_es.rows.filter(_esAberto).map(r => [r.central + '|' + r.material, r]));
    const ultSap = _esUltSap(), agora = new Date().toISOString(), ced = { t: performance.now() };
    for (const [k, e] of pares) {
      if (!_trPossoGravar(e.material)) continue;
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
      if (pares.has(k) || !julgadas.has(r.central) || !_trPossoGravar(r.material)) continue;
      await _esGravar(r.id, { status: 'baixado', baixado_em: agora, atualizado_em: agora });
      await muralCederTempo(ced);
    }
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
const _esMeu = r => typeof muralParMeInteressa !== 'function' || muralParMeInteressa(r.material);
const _esPendentes = () => _es.rows.filter(r => _esAberto(r) && !r.ok && _esMeu(r));
const _esKg = v => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const _esDia = iso => iso ? new Date(iso).toLocaleDateString('pt-BR') : '—';
const _esCat = m => normalizeCategoriaMaterial(getCategoriaPorGrupo(m)) || 'Sem categoria';
const _esOsTip = l => (l || []).map(o => `OS ${o.os} · ${o.data || '—'} · ${_esKg(o.peso)} kg`).join('\n');

function errosSaldoAba(aba) { _es.aba = aba; renderErrosSaldo(); }
function errosSaldoGrupo(k) { _es.abertas.has(k) ? _es.abertas.delete(k) : _es.abertas.add(k); renderErrosSaldo(); }

function renderErrosSaldo() {
  const box = document.getElementById('an-erros-container');
  if (!box) return;
  if (_es.erro) { box.innerHTML = '<div class="es-vazio">Tabela de erros de saldo indisponível — rodar a migração 20261211_erros_saldo.sql no Supabase.</div>'; return; }
  const abertos = _es.rows.filter(r => _esAberto(r) && _esMeu(r)).sort((a, b) => a.ok - b.ok || b.peso - a.peso);
  const hist = _es.rows.filter(r => !_esAberto(r) && _esMeu(r)).sort((a, b) => String(b.baixado_em).localeCompare(String(a.baixado_em)));
  // OS pendentes: recalcula só com a sub-aba aberta e dados novos (_dadosVersao).
  const osPend = _es.aba === 'os' || _es.calc?.v === _dadosVersao ? _esOsPendentes() : null;
  const abas = [['abertos', 'Abertos', abertos.length], ['historico', 'Histórico', hist.length], ['os', 'OS pendentes', osPend ? osPend.length : '…']];
  const topo = `<div class="es-topo"><div class="an-view-switch">${abas.map(([k, rot, n]) =>
    `<button class="an-view-btn${_es.aba === k ? ' active' : ''}" onclick="errosSaldoAba('${k}')">${rot} <span class="an-view-btn-count">${n}</span></button>`).join('')}</div>
    <span class="es-nota">OS das Saídas sem baixa no SAP (mov 201), dentro do período que o SAP importado cobre. Atualiza a cada importação.</span></div>`;
  const corpo = _es.aba === 'historico' ? _esHistHtml(hist) : _es.aba === 'os' ? _esOsHtml(osPend) : _esAbertosHtml(abertos);
  box.innerHTML = topo + corpo;
}

function _esAbertosHtml(rows) {
  if (!rows.length) return `<div class="es-vazio">${_es.carregado ? 'Nenhum erro de saldo em aberto.' : 'Carregando…'}</div>`;
  return `<div class="ms-rolo"><table class="mp-tab es-tab"><thead><tr><th>Categoria</th><th>Central</th><th>Material</th><th>Cód. material</th><th class="num">Peso (kg)</th><th>Conclusão</th><th>OK</th></tr></thead><tbody>
    ${rows.map(r => `<tr class="${r.ok ? 'es-ok' : ''}">
      <td>${escapeHtml(_esCat(r.material))}</td>
      <td>${escapeHtml(r.central)}</td>
      <td>${escapeHtml(r.material)}${r.status === 'reaberto' ? ' <span class="es-selo">Reaberto</span>' : ''}${r.ok ? ' <span class="es-selo es-selo-ok">Aguardando baixa no SAP</span>' : ''}</td>
      <td>${escapeHtml(r.cod_material || '—')}</td>
      <td class="num" title="${escapeHtml(_esOsTip(r.os))}">${_esKg(r.peso)} <span class="es-nos">${(r.os || []).length} OS</span></td>
      <td><textarea class="es-concl" rows="2" placeholder="O que aconteceu e o que foi feito" onchange="errosSaldoConcluir('${r.id}', this.value)">${escapeHtml(r.conclusao || '')}</textarea></td>
      <td class="es-chk"><input type="checkbox"${r.ok ? ' checked' : ''} title="${r.ok ? `OK por ${escapeHtml(r.ok_por_nome || '—')} em ${_esDia(r.ok_em)}` : 'Marcar como resolvido'}" onchange="errosSaldoOk('${r.id}', this)"></td>
    </tr>`).join('')}</tbody></table></div>`;
}

function _esHistHtml(rows) {
  if (!rows.length) return '<div class="es-vazio">Nenhum erro de saldo baixado ainda.</div>';
  return `<div class="ms-rolo"><table class="mp-tab es-tab"><thead><tr><th>Central</th><th>Material</th><th>Cód. material</th><th class="num">Peso (kg)</th><th>Conclusão</th><th>Resolvido por</th><th>Aberto em</th><th>Baixou em</th></tr></thead><tbody>
    ${rows.map(r => `<tr>
      <td>${escapeHtml(r.central)}</td><td>${escapeHtml(r.material)}${r.reaberto_em ? ' <span class="es-selo">Reabriu</span>' : ''}</td><td>${escapeHtml(r.cod_material || '—')}</td>
      <td class="num" title="${escapeHtml(_esOsTip(r.os))}">${_esKg(r.peso)}</td>
      <td class="es-txt">${r.conclusao ? escapeHtml(r.conclusao) : '<span class="es-sem">Baixou sem conclusão</span>'}</td>
      <td>${r.ok ? `${escapeHtml(r.ok_por_nome || '—')} · ${_esDia(r.ok_em)}` : '—'}</td>
      <td>${_esDia(r.aberto_em)}</td><td>${_esDia(r.baixado_em)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

// Todas as OS pendentes (cálculo local), agrupadas por categoria e central.
function _esOsPendentes() {
  const c = _es.calc?.v === _dadosVersao ? _es.calc : state.sap?.length && state.saidas?.length ? errosSaldoCalcular() : null;
  if (!c) return [];
  const out = [];
  c.pares.forEach(e => { if (_esMeu(e)) e.os.forEach(o => out.push({ cat: _esCat(e.material), central: e.central, material: e.material, ...o })); });
  return out.sort((a, b) => a.cat.localeCompare(b.cat) || a.central.localeCompare(b.central) || (parseDateTs(a.data) ?? 0) - (parseDateTs(b.data) ?? 0));
}

function _esOsHtml(lista) {
  if (!lista.length) return `<div class="es-vazio">${state.sap?.length ? 'Nenhuma OS pendente.' : 'Importe o SAP para ver as OS pendentes.'}</div>`;
  const tot = new Map(), soma = (k, v) => tot.set(k, (tot.get(k) || 0) + v);
  lista.forEach(o => { soma(o.cat, o.peso); soma(o.cat + '|' + o.central, o.peso); });
  // Mais de 500 OS: centrais recolhidas (clique abre) — desenhar 300 mil linhas trava a tela.
  const recolhe = lista.length > 500;
  let cat = null, cen = null;
  const linhas = lista.map(o => {
    let h = '';
    const k = o.cat + '|' + o.central, aberta = !recolhe || _es.abertas.has(k);
    if (o.cat !== cat) { cat = o.cat; cen = null; h += `<tr class="es-g1"><td colspan="4">${escapeHtml(o.cat)}</td><td class="num">${_esKg(tot.get(o.cat))}</td></tr>`; }
    if (o.central !== cen) { cen = o.central; h += `<tr class="es-g2${recolhe ? ' es-g2-clic' : ''}"${recolhe ? ` onclick="errosSaldoGrupo('${escapeHtml(k).replace(/'/g, '&#39;')}')"` : ''}><td></td><td colspan="3">${recolhe ? `<i class="ti ti-chevron-${aberta ? 'down' : 'right'}"></i> ` : ''}${escapeHtml(o.central)}</td><td class="num">${_esKg(tot.get(k))}</td></tr>`; }
    return aberta ? h + `<tr><td></td><td></td><td title="OS ${escapeHtml(o.os)}">${escapeHtml(o.data || '—')}</td><td>${escapeHtml(o.material)}</td><td class="num">${_esKg(o.peso)}</td></tr>` : h;
  }).join('');
  return `<div class="ms-rolo"><table class="mp-tab es-tab"><thead><tr><th>Categoria</th><th>Central</th><th>Data OS</th><th>Material</th><th class="num">Peso (kg)</th></tr></thead><tbody>${linhas}</tbody></table></div>`;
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
