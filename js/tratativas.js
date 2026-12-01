'use strict';

// ═══════════════════════════════════════════════════════════
// TRATATIVAS — substituem as ocorrências comuns (Hugo, 01/12/2026)
// ═══════════════════════════════════════════════════════════
// Uma tratativa por central × material × COMPETÊNCIA (mês da data da
// variação). Nasce com o 1º comentário de um item fora da faixa Bom; os
// comentários seguintes são andamentos dela (variacao_comentarios.tratativa_id).
//
// Regras (decisões de 01/12/2026):
//   prazo automático pela faixa: Atenção 6 · Urgente 4 · Crítico 2 dias,
//     nunca depois do último dia útil do mês (o fechamento);
//   escalonamento automático pela faixa: Atenção → Central; Urgente →
//     Regional + ADM; Crítico → Gerência + ADM. Acompanha a faixa nos dois
//     sentidos — cada mudança vira um EVENTO registrado na própria tratativa;
//   conclusão automática só quando, passado o prazo, a variação está na
//     faixa Bom; vencido sem Bom = alerta. Variação crescendo > 10% desde a
//     última mudança de faixa = alerta antecipado;
//   status manual opcional (Em apuração, Aguardando terceiro — não pausa o
//     prazo —, Resolvido, Inconclusivo); sem escolha = Automático;
//   mês fechado (periodo_fechamentos) = encerrada no fechamento, somente
//     leitura (a trava de verdade é o trigger no banco).
//
// A faixa só existe no navegador (a Micro calcula sobre a base local): quem
// grava os eventos automáticos é o dono da categoria (analistas_categoria),
// ou o ADM quando a categoria não tem dono, ao terminar a análise do mês
// (tratSincronizar, chamado pelo Mural). Evento tem chave única por
// tratativa: dois navegadores nunca gravam o mesmo duas vezes.
// ponytail: se ninguém abrir o app, o evento chega atrasado (com a data
// certa do lançamento). Job no servidor só se isso incomodar.

const TRAT_PRAZO = { atencao: 6, urgente: 4, critico: 2 };
const TRAT_GRAV  = { bom: 0, atencao: 1, urgente: 2, critico: 3 };
const TRAT_FAIXA = {
  bom:     { label: 'Bom',     cor: 'var(--green)' },
  atencao: { label: 'Atenção', cor: 'var(--amber)' },
  urgente: { label: 'Urgente', cor: 'var(--urgente)' },
  critico: { label: 'Crítico', cor: 'var(--red)' },
};
const TRAT_ESC = { bom: [], atencao: ['central'], urgente: ['regional', 'adm'], critico: ['gerencia', 'adm'] };
const TRAT_ESC_LABEL = { central: 'Central', regional: 'Regional', gerencia: 'Gerência', adm: 'Supervisor (ADM)' };
const TRAT_STATUS_MANUAL = { em_apuracao: 'Em apuração', aguardando: 'Aguardando terceiro', resolvido: 'Resolvido', inconclusivo: 'Inconclusivo' };
const TRAT_STATUS = {
  no_prazo:  { label: 'No prazo',                cor: 'var(--accent)' },
  vencida:   { label: 'Prazo vencido',           cor: 'var(--red)' },
  concluida: { label: 'Concluída (voltou a Bom)', cor: 'var(--green)' },
  resolvido: { label: 'Resolvido',               cor: 'var(--green)' },
  inconclusivo: { label: 'Inconclusivo',         cor: 'var(--text3)' },
  encerrada: { label: 'Encerrada no fechamento', cor: 'var(--purple)' },
};

// ── Funções puras (datas em ISO 'AAAA-MM-DD') ─────────────────────────────
function _trIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function _trAddDias(iso, n) { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return _trIso(d); }
function _trBr(iso) { return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—'; }
// 'DD/MM/AAAA' (séries do Mural) → ISO; ISO passa direto.
function _trParaIso(s) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(s || ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(s || '').slice(0, 10);
}
function _trKg(v) { return (typeof fmtKg === 'function') ? fmtKg(Math.abs(v)) : `${Math.abs(Math.round(v))} kg`; }
function tratCompetencia(iso) { return String(iso || '').slice(0, 7); }
function tratCompetenciaLabel(comp) { return comp ? `${comp.slice(5, 7)}/${comp.slice(0, 4)}` : '—'; }

// Último dia útil do mês = o fechamento (mesma regra de _muralFechamento).
function tratUltimoDiaUtil(comp) {
  const [a, m] = comp.split('-').map(Number);
  const d = new Date(a, m, 0);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return _trIso(d);
}

// Prazo a partir de uma data e da faixa; teto no fechamento do mês (quando
// a data ainda é anterior a ele). Faixa Bom não tem prazo próprio: null.
function tratPrazo(baseIso, faixa, comp) {
  const dias = TRAT_PRAZO[faixa];
  if (!dias) return null;
  const p = _trAddDias(baseIso, dias), teto = tratUltimoDiaUtil(comp || tratCompetencia(baseIso));
  return baseIso < teto && p > teto ? teto : p;
}

function tratEscalonamento(faixa) {
  return (TRAT_ESC[faixa] || []).map(k => TRAT_ESC_LABEL[k]).join(' + ') || 'sem escalonamento';
}

// Status derivado. fechado = mês da competência fechado.
function tratStatus(t, hojeIso, fechado) {
  if (t.status_manual === 'resolvido')    return { key: 'resolvido', aberta: false };
  if (t.status_manual === 'inconclusivo') return { key: 'inconclusivo', aberta: false };
  if (t.concluida_em || (t.faixa === 'bom' && hojeIso > t.prazo)) return { key: 'concluida', aberta: false };
  if (fechado) return { key: 'encerrada', aberta: false };
  return { key: hojeIso > t.prazo ? 'vencida' : 'no_prazo', aberta: true };
}
function tratStatusLabel(t, st) {
  const base = TRAT_STATUS[st.key]?.label || st.key;
  return st.aberta && t.status_manual ? `${base} · ${TRAT_STATUS_MANUAL[t.status_manual]}` : base;
}

function _trTextoFaixa(de, para, kg, prazo) {
  if (para === 'bom') {
    return `A variação voltou para a faixa Bom (${_trKg(kg)}). Escalonamento encerrado (era ${tratEscalonamento(de)}). Conclui sozinha no prazo (${_trBr(prazo)}) se continuar na faixa.`;
  }
  const sobe = TRAT_GRAV[para] > TRAT_GRAV[de];
  const esc = de === 'bom' ? `Escalonamento: ${tratEscalonamento(para)}`
    : `Escalonamento ${sobe ? 'avançou' : 'retrocedeu'}: ${tratEscalonamento(de)} → ${tratEscalonamento(para)}`;
  return `Faixa ${TRAT_FAIXA[de].label} → ${TRAT_FAIXA[para].label} (${_trKg(kg)}). ${esc}. Prazo: ${_trBr(prazo)}.`;
}

// Avalia uma tratativa ABERTA contra a série do mês e a situação atual do
// card da Micro. Pura: devolve { patch, eventos } (patch só com o que mudou)
// ou null quando não há o que avaliar.
//   pontos     : [[data 'DD/MM/AAAA' ou ISO, kg acumulado], ...] só dias com lançamento
//   faixaAtual : nivel do card (bom/atencao/urgente/critico)
//   kgAtual    : diff do card
//   classificar: kg → faixa
function tratAvaliar(t, { pontos = [], faixaAtual, kgAtual, classificar, hojeIso }) {
  if (t.status_manual === 'resolvido' || t.status_manual === 'inconclusivo' || t.concluida_em) return null;
  const comp = t.competencia, eventos = [];
  let faixa = t.faixa, desde = t.faixa_desde, prazo = t.prazo, kgRef = t.kg_ref, vencida = t.vencida_em;
  const mudar = (nova, dia, kg) => {
    if (!TRAT_FAIXA[nova] || nova === faixa) return;
    const novoPrazo = nova === 'bom' ? prazo
      : TRAT_GRAV[nova] > TRAT_GRAV[faixa] ? [prazo, tratPrazo(dia, nova, comp)].sort()[0]
      : tratPrazo(dia, nova, comp);
    eventos.push({ chave: `faixa:${dia}:${nova}`, data: dia, texto: _trTextoFaixa(faixa, nova, kg, novoPrazo) });
    if (novoPrazo !== prazo) vencida = null;
    faixa = nova; desde = dia; prazo = novoPrazo; kgRef = kg;
  };
  for (const [dt, v] of pontos) {
    const iso = _trParaIso(dt);
    if (iso <= desde || tratCompetencia(iso) !== comp || iso > hojeIso) continue;
    mudar(classificar(v), iso, v);
  }
  // A Micro manda (é o número que o analista vê): se a série terminou em
  // outra faixa, vale a do card, com a data de hoje.
  if (faixaAtual && kgAtual != null) mudar(faixaAtual, hojeIso, kgAtual);

  const patch = {};
  let concluida = null;
  if (hojeIso > prazo) {
    if (faixa === 'bom') {
      concluida = desde > prazo ? desde : prazo;
      eventos.push({ chave: `concluida:${concluida}`, data: concluida, texto: 'Concluída automaticamente: passado o prazo, a variação está na faixa Bom.' });
    } else if (!vencida) {
      vencida = _trAddDias(prazo, 1);
      eventos.push({ chave: `vencido:${prazo}`, data: vencida,
        texto: `Alerta: prazo de ${_trBr(prazo)} vencido sem a variação voltar para a faixa Bom (${TRAT_FAIXA[faixa].label}, ${tratEscalonamento(faixa)}).` });
    }
  }
  if (!concluida && faixa !== 'bom' && kgRef && kgAtual != null && Math.abs(kgAtual) > Math.abs(kgRef) * 1.1) {
    eventos.push({ chave: `piora:${desde}`, data: hojeIso,
      texto: `Alerta antecipado: a variação cresceu mais de 10% desde ${_trBr(desde)} (${_trKg(kgRef)} → ${_trKg(kgAtual)}).` });
  }

  if (faixa !== t.faixa) Object.assign(patch, { faixa, faixa_desde: desde, kg_ref: kgRef });
  if (prazo !== t.prazo) patch.prazo = prazo;
  if ((vencida || null) !== (t.vencida_em || null)) patch.vencida_em = vencida;
  if (concluida) patch.concluida_em = concluida;
  if (kgAtual != null && Math.abs((t.kg_atual ?? NaN) - kgAtual) > 0.05 || (kgAtual != null && t.kg_atual == null)) patch.kg_atual = Math.round(kgAtual * 10) / 10;
  return { patch, eventos };
}

// Tratativa no formato de ocorrência (relatórios PDF, sino, Assistente,
// Inventário, Analítico leem esse formato). ponytail: adaptador em vez de
// reescrever cada consumidor; migrar consumidor a consumidor se um deles
// precisar de algo que só a tratativa tem.
// ultCom: último comentário (não evento) da tratativa, quando o chamador já
// indexou (tratOcorrenciasUnificadas) — evita varrer os comentários por item.
function tratComoOcorrencia(t, hojeIso = _trIso(new Date()), ultCom) {
  const st = tratStatus(t, hojeIso, tratMesFechado(t.competencia));
  const ult = ultCom !== undefined ? ultCom : tratComentarios(t.id).filter(r => r.tipo !== 'evento').pop();
  return {
    id: t.id, numero: `TR ${t.material} · ${tratCompetenciaLabel(t.competencia)}`, tratativa: true,
    central: t.central, material: t.material,
    motivo: (ult && typeof varComCausaDe === 'function' && varComCausaDe(ult.texto)) || TRAT_FAIXA[t.faixa]?.label || '',
    descricao: ult ? String(ult.texto || '') : '',
    dataAbertura: String(t.created_at || '').slice(0, 10), dataLimite: t.prazo,
    concluida: !st.aberta && st.key !== 'inconclusivo', inconclusiva: st.key === 'inconclusivo',
    dataConclusao: t.concluida_em || null, operador: t.contato_nome || '', contato: t.contato_tel || '',
    criadoPorNome: t.autor_nome || '', userId: t.user_id, faixa: t.faixa, statusKey: st.key,
  };
}

// ── Estado e sincronização ────────────────────────────────────────────────
let _trats = [];
let _trContatos = [];
const _trHoje = () => _trIso(new Date());

function tratMesFechado(comp) {
  return typeof isPeriodoFechado === 'function' && !!comp && isPeriodoFechado(comp.slice(0, 4), comp.slice(5, 7));
}
function tratLista() { return _trats; }
// Índice central|material|competência — tratDe roda para cada linha da Micro.
// Refeito na próxima consulta depois de qualquer mudança em _trats.
let _trIdx = null;
function tratDe(central, material, comp) {
  if (!_trIdx) _trIdx = new Map(_trats.map(t => [t.central + '|' + t.material + '|' + t.competencia, t]));
  return _trIdx.get(central + '|' + material + '|' + comp) || null;
}
function tratPorId(id) { return _trats.find(t => t.id === id) || null; }
function tratComentarios(id) {
  return (typeof _varComs !== 'undefined' ? _varComs : []).filter(r => r.tratativa_id === id)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.created_at).localeCompare(String(b.created_at)));
}
function tratEstaAberta(t) { return !!t && tratStatus(t, _trHoje(), tratMesFechado(t.competencia)).aberta; }

// Ocorrências antigas que continuam valendo (DAI e as que ficaram fora da
// migração). As migradas viraram tratativa.
function ocorrenciasNaoMigradas() {
  return (state.ocorrencias || []).filter(o => !o.tratativaId);
}
// Abertas em formato de ocorrência: antigas não migradas + tratativas.
function tratOcorrenciasUnificadas() {
  const hoje = _trHoje(), ult = new Map();
  (typeof _varComs !== 'undefined' ? _varComs : []).forEach(r => {
    if (!r.tratativa_id || r.tipo === 'evento') return;
    const a = ult.get(r.tratativa_id);
    if (!a || String(a.data).localeCompare(String(r.data)) < 0 || (a.data === r.data && String(a.created_at) < String(r.created_at))) ult.set(r.tratativa_id, r);
  });
  return [...ocorrenciasNaoMigradas(), ..._trats.map(t => tratComoOcorrencia(t, hoje, ult.get(t.id) || null))];
}

async function syncTratativasFromSupabase() {
  if (!window.supabaseClient || !window.currentUser) return;
  try {
    const [trats, contatos] = await Promise.all([fetchAllRows('tratativas'), fetchAllRows('contatos_escalonamento')]);
    _trats = trats; _trContatos = contatos; _trIdx = null;
    _trRealtimeInit();
    tratRefresh();
  } catch (err) {
    console.warn('[Supabase] Falha ao buscar tratativas (migração 20261201_tratativas rodou?):', err);
  }
}

function _trAplicar(row) {
  _trIdx = null;
  const i = _trats.findIndex(t => t.id === row.id);
  if (i >= 0) _trats[i] = { ..._trats[i], ...row }; else _trats.push(row);
}

let _trChannel = null;
function _trRealtimeInit() {
  if (!window.supabaseClient || _trChannel) return;
  _trChannel = window.supabaseClient
    .channel('tratativas_realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tratativas' }, (p) => {
      if (p.eventType === 'DELETE') { _trats = _trats.filter(t => t.id !== p.old?.id); _trIdx = null; }
      else if (p.new) _trAplicar(p.new);
      tratRefresh();
    })
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('[Tratativas] Canal Realtime com problema:', status);
    });
}

// Redesenha o que mostra tratativa: ícones da Micro (e o Mural, via
// _varComRefreshBtns), o modal aberto e a aba Ocorrências.
let _trRefreshPend = false;
function tratRefresh() {
  if (_trRefreshPend) return;
  _trRefreshPend = true;
  setTimeout(() => {
    _trRefreshPend = false;
    if (typeof _varComRefreshBtns === 'function') _varComRefreshBtns();
    if (typeof _varComCtx !== 'undefined' && _varComCtx && typeof _varComRenderLista === 'function') _varComRenderLista();
    if (document.getElementById('page-ocorrencias')?.classList.contains('active') && typeof tratRenderPagina === 'function') tratRenderPagina();
    if (typeof notifSync === 'function') notifSync();
  }, 50);
}

async function tratAtualizar(id, patch) {
  const { data, error } = await window.supabaseClient.from('tratativas').update(patch).eq('id', id).select().single();
  if (error) { console.warn('[Tratativas] Falha ao atualizar:', error); return null; }
  _trAplicar(data);
  return data;
}

// Abre (ou reabre) a tratativa do item na competência. faixa/kg = situação
// atual do card. Devolve a tratativa ou null (erro já avisado).
async function tratGarantir({ central, material, dataIso, faixa, kg }) {
  const comp = tratCompetencia(dataIso);
  let t = tratDe(central, material, comp);
  const f = TRAT_FAIXA[faixa] && faixa !== 'bom' ? faixa : (t?.faixa && t.faixa !== 'bom' ? t.faixa : 'atencao');
  if (!t) {
    const row = { central, material, competencia: comp, faixa: f, faixa_abertura: f, faixa_desde: dataIso,
      prazo: tratPrazo(dataIso, f, comp), kg_ref: kg ?? null, kg_atual: kg ?? null, autor_nome: _ocNomeAtor() };
    const { data, error } = await window.supabaseClient.from('tratativas').insert(row).select().single();
    if (!error) { _trAplicar(data); return data; }
    // Corrida: outro analista abriu no mesmo instante — usa a dele.
    const { data: ja } = await window.supabaseClient.from('tratativas').select('*')
      .eq('central', central).eq('material', material).eq('competencia', comp).maybeSingle();
    if (!ja) { console.warn('[Tratativas] Falha ao abrir:', error); toast('Falha ao abrir a tratativa.', 'error'); return null; }
    _trAplicar(ja); t = ja;
  }
  return t;
}

// Reabre uma tratativa encerrada (Resolvido/Inconclusivo/concluída) quando
// o analista volta a tratá-la. Fica registrado como evento.
async function tratReabrir(t, { dataIso, faixa, kg }) {
  const f = TRAT_FAIXA[faixa] && faixa !== 'bom' ? faixa : t.faixa === 'bom' ? 'atencao' : t.faixa;
  const novo = await tratAtualizar(t.id, { status_manual: null, concluida_em: null, vencida_em: null,
    faixa: f, faixa_desde: dataIso, prazo: tratPrazo(dataIso, f, t.competencia), kg_ref: kg ?? t.kg_ref });
  if (novo) await _trInserirEventos(novo, [{ chave: null, data: dataIso, texto: `Tratativa reaberta por ${_ocNomeAtor() || 'usuário'}. Faixa ${TRAT_FAIXA[f].label} · ${tratEscalonamento(f)} · prazo ${_trBr(novo.prazo)}.` }]);
  return novo;
}

async function _trInserirEventos(t, eventos, { avisar = false } = {}) {
  if (!eventos.length) return;
  const rows = eventos.map(e => ({ central: t.central, material: t.material, data: e.data, data_comentario: e.data,
    texto: e.texto, tipo: 'evento', evento_chave: e.chave, tratativa_id: t.id, autor_nome: 'Automático' }));
  const comChave = rows.filter(r => r.evento_chave), semChave = rows.filter(r => !r.evento_chave);
  const novos = [];
  if (comChave.length) {
    const { data, error } = await window.supabaseClient.from('variacao_comentarios')
      .upsert(comChave, { onConflict: 'tratativa_id,evento_chave', ignoreDuplicates: true }).select();
    if (error) console.warn('[Tratativas] Falha ao gravar eventos:', error); else novos.push(...(data || []));
  }
  if (semChave.length) {
    const { data, error } = await window.supabaseClient.from('variacao_comentarios').insert(semChave).select();
    if (error) console.warn('[Tratativas] Falha ao gravar evento:', error); else novos.push(...(data || []));
  }
  novos.forEach(r => {
    if (!_varComs.some(x => x.id === r.id)) _varComs.push(r);
    // O próprio navegador que detectou o alerta também avisa o seu usuário
    // (o tempo real só avisa os OUTROS).
    if (avisar && typeof notifPushComentario === 'function') notifPushComentario(r, { forcar: true });
  });
}

// ── Sincronização automática (faixa, prazo, alertas) ──────────────────────
// Chamada pelo Mural ao terminar de calcular as séries do mês. Só roda com
// o Analítico num MÊS (dia 1 até o fim, no mesmo mês) ainda aberto.
function _trPossoGravar(material) {
  const donos = (typeof _mo !== 'undefined' && _mo.donos) || [];
  const cat = normalizeCategoriaMaterial(getCategoriaPorGrupo(material));
  const dono = donos.find(d => normalizeCategoriaMaterial(d.categoria) === cat);
  if (dono) return dono.analista_user_id === window.currentUser?.id;
  return window.currentUser?.role === 'admin';
}

let _trSincronizando = false;
async function tratSincronizar() {
  if (_trSincronizando || !window.supabaseClient || !_trats.length) return;
  const per = typeof muralPeriodo === 'function' ? muralPeriodo() : null;
  if (!per || per.ini.getDate() !== 1 || per.ini.getMonth() !== per.fim.getMonth()) return;
  const comp = _trIso(per.ini).slice(0, 7);
  if (tratMesFechado(comp)) return;
  const reg = window.__anPares, th = getHealthThresholds(), hoje = _trHoje();
  const alvo = _trats.filter(t => t.competencia === comp && reg?.has(t.central + '|' + t.material) && _trPossoGravar(t.material));
  if (!alvo.length) return;
  _trSincronizando = true;
  const ced = { t: performance.now() };
  try {
    for (const t of alvo) {
      const e = reg.get(t.central + '|' + t.material);
      const s = typeof _muralSeriePar === 'function' ? _muralSeriePar(t.central, t.material, e.catKey) : null;
      const pontos = s ? s.lanc.map((l, i) => l ? [s.dt[i], s.acc[i]] : null).filter(Boolean) : [];
      const r = tratAvaliar(t, { pontos, faixaAtual: e.nivel, kgAtual: e.diff, hojeIso: hoje,
        classificar: v => classifyVariation(Math.abs(v), e.catKey, th) });
      if (!r) continue;
      const jaTem = new Set(tratComentarios(t.id).map(c => c.evento_chave).filter(Boolean));
      const eventos = r.eventos.filter(ev => !jaTem.has(ev.chave));
      if (Object.keys(r.patch).length) await tratAtualizar(t.id, r.patch);
      await _trInserirEventos(t, eventos, { avisar: true });
      if (typeof muralCederTempo === 'function') await muralCederTempo(ced);
    }
  } finally {
    _trSincronizando = false;
  }
  tratRefresh();
}

// ── Contatos de escalonamento ─────────────────────────────────────────────
// Cadastro (Configurações) = padrão; a tratativa pode ter um contato próprio.
function tratContatoCadastro(nivel, chave) {
  const k = normalizeText(chave || '');
  return _trContatos.find(c => c.nivel === nivel && normalizeText(c.chave) === k) || null;
}
function tratRegionalDe(central) {
  return (getFilialLookupIndex().exact.get(normalizeText(central))?.regional || '').trim();
}
// Chave do cadastro de contato da central: a sigla (alias) — o nome que a
// Micro usa —, ou o nome original quando não há sigla.
function _trChaveCentral(central) {
  const f = getFilialLookupIndex().exact.get(normalizeText(central));
  return String(f?.alias || f?.origem || central || '').trim();
}
// Contatos do escalonamento atual da tratativa: [{ nivel, label, nome, telefone, email }]
function tratContatosEscalonamento(t) {
  const out = [];
  (TRAT_ESC[t.faixa] || []).forEach(k => {
    if (k === 'adm') return;
    const chave = k === 'central' ? _trChaveCentral(t.central) : k === 'regional' ? tratRegionalDe(t.central) : 'GERENCIA';
    const c = tratContatoCadastro(k, chave);
    out.push({ nivel: k, label: `${TRAT_ESC_LABEL[k]}${k !== 'gerencia' && chave ? ` (${chave})` : ''}`, nome: c?.nome || '', telefone: c?.telefone || '', email: c?.email || '' });
  });
  if (t.contato_nome || t.contato_tel || t.contato_email) {
    out.push({ nivel: 'tratativa', label: 'Contato da tratativa', nome: t.contato_nome || '', telefone: t.contato_tel || '', email: t.contato_email || '' });
  }
  return out;
}

function _trMensagem(t) {
  const coms = tratComentarios(t.id).filter(r => r.tipo !== 'evento');
  const ult = coms[coms.length - 1];
  return `Olá! Contato referente a uma variação de estoque acompanhada no AnalyticSys.\n\n` +
    `*Central:* ${t.central}\n*Material:* ${t.material}\n*Faixa:* ${TRAT_FAIXA[t.faixa]?.label || t.faixa}` +
    `${t.kg_atual != null ? ` (${_trKg(t.kg_atual)})` : ''}\n*Prazo:* ${_trBr(t.prazo)}\n` +
    (ult ? `\n*Último comentário:*\n${ult.texto}\n` : '') +
    `\nPor favor, verifique e nos retorne assim que possível. Obrigado!`;
}
function tratLinkWhatsApp(tel, t) {
  const n = String(tel || '').replace(/\D/g, '');
  if (!n) return '';
  return `https://wa.me/${n.startsWith('55') ? n : '55' + n}?text=${encodeURIComponent(_trMensagem(t))}`;
}
function tratLinkEmail(email, t) {
  if (!email) return '';
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Variação ${t.material} · ${t.central}`)}&body=${encodeURIComponent(_trMensagem(t).replace(/\*/g, ''))}`;
}
function tratContatosHtml(t) {
  const cs = tratContatosEscalonamento(t);
  if (!cs.length) return '';
  return cs.map(c => {
    const wa = tratLinkWhatsApp(c.telefone, t), em = tratLinkEmail(c.email, t);
    const links = [wa && `<a class="btn btn-sm" href="${wa}" target="_blank" rel="noopener"><i class="ti ti-brand-whatsapp"></i> WhatsApp</a>`,
                   em && `<a class="btn btn-sm" href="${em}"><i class="ti ti-mail"></i> E-mail</a>`].filter(Boolean).join('');
    return `<div class="trat-contato"><span><b>${escapeHtml(c.label)}</b>${c.nome ? ` · ${escapeHtml(c.nome)}` : ''}${!wa && !em ? ' <span class="trat-muted">— sem contato cadastrado</span>' : ''}</span>${links}</div>`;
  }).join('');
}

async function tratSalvarContato({ nivel, chave, nome, telefone, email }) {
  const row = { nivel, chave, nome: nome || null, telefone: telefone || null, email: email || null, atualizado_em: new Date().toISOString() };
  const { data, error } = await window.supabaseClient.from('contatos_escalonamento').upsert(row, { onConflict: 'nivel,chave' }).select().single();
  if (error) { toast('Falha ao salvar o contato.', 'error'); return null; }
  const i = _trContatos.findIndex(c => c.id === data.id);
  if (i >= 0) _trContatos[i] = data; else _trContatos.push(data);
  return data;
}

// ── Cadastro em Configurações (só o ADM grava; todos leem) ────────────────
function tratContatosRender() {
  const el = document.getElementById('trat-contatos-tbody');
  if (!el) return;
  const adm = window.currentUser?.role === 'admin';
  const filiais = (state.filiais || []).filter(f => f.alias || f.origem);
  const regionais = [...new Set(filiais.map(f => String(f.regional || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const centrais = [...new Set(filiais.map(f => String(f.alias || f.origem).trim()))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const linhas = [['gerencia', 'GERENCIA', 'Gerência'], ...regionais.map(r => ['regional', r, r]), ...centrais.map(c => ['central', c, c])];
  const busca = normalizeText(document.getElementById('trat-contatos-busca')?.value || '');
  const inp = (v, campo, ph, w) => adm
    ? `<input class="health-cfg-input" data-campo="${campo}" value="${escapeHtml(v || '')}" placeholder="${ph}" style="width:${w}">`
    : escapeHtml(v || '—');
  el.innerHTML = linhas.filter(([, chave, rot]) => !busca || normalizeText(rot).includes(busca)).map(([nivel, chave, rot]) => {
    const c = _trContatos.find(x => x.nivel === nivel && normalizeText(x.chave) === normalizeText(chave)) || {};
    return `<tr data-nivel="${nivel}" data-chave="${escapeHtml(chave)}">
      <td>${{ gerencia: 'Gerência', regional: 'Regional', central: 'Central' }[nivel]}</td><td>${escapeHtml(rot)}</td>
      <td>${inp(c.nome, 'nome', 'Nome', '100%')}</td><td>${inp(c.telefone, 'telefone', '(00) 00000-0000', '150px')}</td><td>${inp(c.email, 'email', 'e-mail', '100%')}</td>
      <td>${adm ? `<button class="btn btn-sm" title="Salvar" onclick="tratContatoSalvarLinha(this)"><i class="ti ti-device-floppy"></i></button>` : ''}</td></tr>`;
  }).join('') || '<tr><td colspan="6" style="color:var(--text3)">Nenhuma central cadastrada.</td></tr>';
  if (adm && typeof applyPhoneMask === 'function') el.querySelectorAll('[data-campo="telefone"]').forEach(applyPhoneMask);
}

async function tratContatoSalvarLinha(btn) {
  const tr = btn.closest('tr');
  const v = campo => tr.querySelector(`[data-campo="${campo}"]`)?.value.trim() || '';
  btn.disabled = true;
  const ok = await tratSalvarContato({ nivel: tr.dataset.nivel, chave: tr.dataset.chave, nome: v('nome'), telefone: v('telefone'), email: v('email') });
  btn.disabled = false;
  if (ok) toast('Contato salvo.', 'success');
}

// ── Aba Ocorrências: cards + linha do tempo ───────────────────────────────
// ponytail: filtros em <select> simples (não o dropdown com busca da lista
// antiga) e variação mostrada como "referência → atual" em vez de
// mini-gráfico (a série custa um muralRaioXCalcular por par). Trocar se a
// lista crescer ou o gráfico fizer falta.
function _trCategoria(material) {
  return (typeof normalizeCategoriaMaterial === 'function' && normalizeCategoriaMaterial(getCategoriaPorGrupo(material))) || '—';
}
function _trPiorando(t) {
  return !!t.kg_ref && t.kg_atual != null && t.faixa !== 'bom' && Math.abs(t.kg_atual) > Math.abs(t.kg_ref) * 1.1;
}
// Preenche um <select> mantendo a escolha (padrão só na 1ª vez).
function _trSelect(id, opcoes, padrao) {
  const el = document.getElementById(id);
  if (!el) return '';
  const atual = el.dataset.init ? el.value : padrao;
  el.innerHTML = opcoes.map(([v, l]) => `<option value="${escapeHtml(v)}">${escapeHtml(l)}</option>`).join('');
  el.value = opcoes.some(([v]) => v === atual) ? atual : (opcoes[0]?.[0] ?? '');
  el.dataset.init = '1';
  return el.value;
}

function _trCardHtml({ t, st, reg }, hoje) {
  const coms = tratComentarios(t.id), soComs = coms.filter(r => r.tipo !== 'evento');
  const ult = soComs[soComs.length - 1];
  const causa = ult && typeof varComCausaDe === 'function' ? varComCausaDe(ult.texto) : null;
  const d = Math.round((new Date(t.prazo + 'T00:00:00') - new Date(hoje + 'T00:00:00')) / 86400000);
  const prazo = !st.aberta ? `prazo ${_trBr(t.prazo).slice(0, 5)}`
    : d < 0 ? `<b style="color:var(--red)">prazo vencido há ${-d} dia${d < -1 ? 's' : ''}</b>`
    : d === 0 ? '<b>prazo vence hoje</b>' : `prazo ${_trBr(t.prazo).slice(0, 5)} (${d} dia${d > 1 ? 's' : ''})`;
  const mudou = t.kg_ref != null && t.kg_atual != null && Math.abs(t.kg_ref - t.kg_atual) > 0.05;
  const kg = t.kg_atual != null
    ? `Variação ${mudou ? `${_trKg(t.kg_ref)} → ` : ''}${_trKg(t.kg_atual)}${_trPiorando(t) ? ' <b style="color:var(--urgente)">(+10%)</b>' : ''} · ` : '';
  const nEv = coms.length - soComs.length;
  return `<div class="trat-card" style="--trat-cor:${TRAT_FAIXA[t.faixa]?.cor}">
    <div class="trat-card-h"><div style="min-width:0"><b>${escapeHtml(t.material)}</b> <span class="trat-muted">· ${escapeHtml(t.central)} · ${escapeHtml(reg)}</span></div>
      <span class="trat-badge" style="color:${TRAT_STATUS[st.key]?.cor}">${escapeHtml(tratStatusLabel(t, st))}</span></div>
    <div class="trat-card-l"><span style="color:${TRAT_FAIXA[t.faixa]?.cor}">●</span> <b>${TRAT_FAIXA[t.faixa]?.label}</b> · ${escapeHtml(tratEscalonamento(t.faixa))} · ${prazo}</div>
    <div class="trat-card-l trat-muted">${kg}${tratCompetenciaLabel(t.competencia)} · aberta ${_trBr(String(t.created_at || '').slice(0, 10)).slice(0, 5)} por ${escapeHtml(t.autor_nome || '—')}${t.origem === 'migrada' ? ` · migrada de ${escapeHtml(t.oc_origem || 'ocorrência')}` : ''}</div>
    ${ult ? `<div class="trat-card-com">${causa ? `<span class="varcom-causa">${escapeHtml(causa)}</span> ` : ''}${escapeHtml(_varComSemCausa(ult.texto))}</div>` : ''}
    ${st.aberta ? `<div class="trat-contatos">${tratContatosHtml(t)}</div>` : ''}
    <div class="trat-card-f"><span class="trat-muted">${soComs.length} comentário${soComs.length === 1 ? '' : 's'} · ${nEv} evento${nEv === 1 ? '' : 's'}</span>
      <button class="btn btn-sm btn-primary" onclick="tratAbrir('${t.id}')"><i class="ti ti-message-dots"></i> Abrir</button></div>
  </div>`;
}

function tratRenderPagina() {
  const elCards = document.getElementById('trat-cards');
  if (!elCards) return;
  const hoje = _trHoje(), mesAtual = hoje.slice(0, 7);
  const comps = [...new Set([mesAtual, ..._trats.map(t => t.competencia)])].sort().reverse();
  const todas = _trats.map(t => ({ t, st: tratStatus(t, hoje, tratMesFechado(t.competencia)),
    reg: tratRegionalDe(t.central) || '—', cat: _trCategoria(t.material) }));
  const comp = _trSelect('trat-f-comp', [...comps.map(c => [c, `Competência ${tratCompetenciaLabel(c)}`]), ['*', 'Todas as competências']], mesAtual);
  const regional = _trSelect('trat-f-regional', [['', 'Todas as regionais'], ...[...new Set(todas.map(l => l.reg))].sort().map(r => [r, r])], '');
  const cat = _trSelect('trat-f-cat', [['', 'Todas as categorias'], ...[...new Set(todas.map(l => l.cat))].sort().map(c => [c, c])], '');
  const status = document.getElementById('trat-f-status')?.value || '';
  const faixa = document.getElementById('trat-f-faixa')?.value || '';
  const busca = normalizeText(document.getElementById('trat-f-busca')?.value || '');

  const linhas = todas.filter(({ t, st, reg, cat: c }) => {
    if (comp !== '*' && t.competencia !== comp) return false;
    if ((regional && reg !== regional) || (cat && c !== cat) || (faixa && t.faixa !== faixa)) return false;
    if (status === 'abertas' && !st.aberta) return false;
    if (status === 'alerta' && !(st.key === 'vencida' || (st.aberta && _trPiorando(t)))) return false;
    if (status && status !== 'abertas' && status !== 'alerta' && st.key !== status) return false;
    if (busca && !normalizeText([t.central, t.material, ...tratComentarios(t.id).map(r => r.texto)].join(' ')).includes(busca)) return false;
    return true;
  }).sort((a, b) => (b.st.aberta - a.st.aberta) || (TRAT_GRAV[b.t.faixa] - TRAT_GRAV[a.t.faixa])
    || String(a.t.prazo).localeCompare(String(b.t.prazo)) || String(b.t.atualizado_em).localeCompare(String(a.t.atualizado_em)));

  const n = k => linhas.filter(l => l.st.key === k).length;
  const kpis = [
    ['Abertas', linhas.filter(l => l.st.aberta).length, 'var(--accent)'],
    ['Prazo vencido', n('vencida'), 'var(--red)'],
    ['Crescendo > 10%', linhas.filter(l => l.st.aberta && _trPiorando(l.t)).length, 'var(--urgente)'],
    ['Concluídas / resolvidas', n('concluida') + n('resolvido'), 'var(--green)'],
    ['Inconclusivas', n('inconclusivo'), 'var(--text3)'],
    ['Encerradas no fechamento', n('encerrada'), 'var(--purple)'],
  ];
  const elK = document.getElementById('trat-kpis');
  if (elK) elK.innerHTML = kpis.map(([l, v, c]) => `<div class="trat-kpi"><b style="color:${c}">${v}</b><span>${l}</span></div>`).join('');

  const LIM = 200;
  elCards.innerHTML = linhas.length
    ? linhas.slice(0, LIM).map(l => _trCardHtml(l, hoje)).join('') + (linhas.length > LIM ? `<div class="trat-muted">Mostrando ${LIM} de ${linhas.length}. Use os filtros.</div>` : '')
    : '<div class="trat-muted" style="padding:16px">Nenhuma tratativa no filtro. Elas nascem do comentário de um item fora da faixa Bom (Visão Micro ou Mural).</div>';

  // Linha do tempo: comentários e eventos das tratativas do recorte, por dia.
  const elT = document.getElementById('trat-timeline');
  if (!elT) return;
  const porId = new Map(linhas.map(l => [l.t.id, l.t]));
  const evs = (typeof _varComs !== 'undefined' ? _varComs : []).filter(r => porId.has(r.tratativa_id))
    .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.created_at).localeCompare(String(a.created_at)));
  let dia = '', html = '';
  evs.slice(0, 150).forEach(r => {
    const t = porId.get(r.tratativa_id), ev = r.tipo === 'evento';
    if (r.data !== dia) { dia = r.data; html += `<div class="trat-tl-dia">${_trBr(dia)}</div>`; }
    html += `<div class="trat-tl-item${ev ? ' ev' : ''}" onclick="tratAbrir('${t.id}')"><i class="ti ${ev ? 'ti-bolt' : 'ti-message'}"></i><div style="min-width:0">
      <div><b>${escapeHtml(t.material)}</b> <span class="trat-muted">· ${escapeHtml(t.central)} · ${ev ? 'Automático' : escapeHtml(r.autor_nome || '—')}</span></div>
      <div class="trat-tl-txt">${escapeHtml(r.texto || '')}</div></div></div>`;
  });
  elT.innerHTML = html
    ? html + (evs.length > 150 ? `<div class="trat-muted">+${evs.length - 150} anteriores</div>` : '')
    : '<div class="trat-muted" style="padding:16px">Sem registros no filtro.</div>';
}

// Abre o modal de comentários do item na competência da tratativa.
function tratAbrir(id) {
  const t = tratPorId(id);
  if (!t || typeof openVarComModal !== 'function') return;
  const tr = document.createElement('tr');
  tr.dataset.diff = t.kg_atual ?? t.kg_ref ?? 0;
  const b = document.createElement('button');
  const [a, m] = t.competencia.split('-').map(Number);
  Object.assign(b.dataset, { central: t.central, material: t.material, periodo: tratCompetenciaLabel(t.competencia),
    ini: t.competencia + '-01', fim: _trIso(new Date(a, m, 0)), nivel: t.faixa });
  tr.appendChild(b);
  openVarComModal(b);
}

Object.assign(window, {
  tratContatosRender, tratContatoSalvarLinha, tratRenderPagina, tratAbrir,
  TRAT_PRAZO, TRAT_FAIXA, TRAT_STATUS, TRAT_STATUS_MANUAL,
  tratCompetencia, tratCompetenciaLabel, tratUltimoDiaUtil, tratPrazo, tratEscalonamento, tratStatus, tratStatusLabel,
  tratAvaliar, tratComoOcorrencia, tratMesFechado, tratLista, tratDe, tratPorId, tratComentarios, tratEstaAberta,
  ocorrenciasNaoMigradas, tratOcorrenciasUnificadas, syncTratativasFromSupabase, tratRefresh, tratAtualizar,
  tratGarantir, tratReabrir, tratSincronizar, tratContatoCadastro, tratRegionalDe, tratContatosEscalonamento,
  tratLinkWhatsApp, tratLinkEmail, tratContatosHtml, tratSalvarContato,
});
