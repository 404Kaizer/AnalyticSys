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
    id: t.id, numero: t.oc_origem || `Tratativa ${tratCompetenciaLabel(t.competencia)}`, tratativa: true, tipo: 'estoque', hierarquia: [],
    central: t.central, material: t.material,
    motivo: (ult && typeof varComCausaDe === 'function' && varComCausaDe(ult.texto)) || TRAT_FAIXA[t.faixa]?.label || '',
    descricao: ult ? String(ult.texto || '') : '',
    dataAbertura: String(t.created_at || '').slice(0, 10), dataLimite: t.prazo,
    concluida: !st.aberta && st.key !== 'inconclusivo', inconclusiva: st.key === 'inconclusivo',
    dataConclusao: t.concluida_em || null, operador: t.contato_nome || '', contato: t.contato_tel || '',
    criadoPorNome: t.autor_nome || '', userId: t.user_id, faixa: t.faixa, statusKey: st.key,
    criadoEm: Date.parse(t.created_at) || 0, competencia: t.competencia,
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
// Comentários SEM tratativa (01/12/2026): os de antes da mudança, de item
// na faixa Bom, da aba Sem uso e os de NF da Cobranças. Também aparecem na
// aba Ocorrências, agrupados por central × material × mês (NF: por nota),
// sem faixa nem prazo — são registro, não tratativa.
function tratComentariosAvulsos() {
  const g = new Map();
  (typeof _varComs !== 'undefined' ? _varComs : []).forEach(r => {
    if (r.tratativa_id || r.oc_id || r.tipo === 'evento') return;
    const nf = !!r.nf_chave;
    if (!nf && (!r.central || !r.material)) return;
    const comp = String(r.data || r.created_at || '').slice(0, 7);
    // id vai dentro de onclick='…': codificado (nome com apóstrofo não quebra).
    const cod = v => encodeURIComponent(v).replace(/'/g, '%27');
    const id = nf ? `nf:${cod(r.nf_chave)}` : `com:${cod(`${r.central}|${r.material}|${comp}`)}`;
    if (!g.has(id)) g.set(id, { id, nf, chave: r.nf_chave, central: r.central || '', material: nf ? '' : r.material, comp, coms: [] });
    g.get(id).coms.push(r);
  });
  return [...g.values()].map(x => {
    const coms = x.coms.sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.created_at).localeCompare(String(b.created_at)));
    const pri = coms[0], ult = coms[coms.length - 1];
    const causa = typeof varComCausaDe === 'function' ? varComCausaDe(ult.texto) : null;
    const numNf = x.nf ? String(x.chave || '').split('|')[1] || '' : '';
    const fornecedor = x.nf ? ((/^NF \S+ \(([^)]+)\)/.exec(pri.texto || '') || [])[1] || '') : '';
    return {
      id: x.id, avulso: true, nf: x.nf, nfChave: x.chave || null, comentarios: coms, competencia: x.comp,
      numero: x.nf ? `NF ${numNf}` : `Comentários ${tratCompetenciaLabel(x.comp)}`,
      tipo: x.nf ? 'insumos' : 'estoque', nfs: numNf || null, fornecedor: fornecedor || null,
      central: x.central, material: x.material,
      motivo: causa || (x.nf ? 'Comentário de NF' : 'Comentário'),
      descricao: String(ult.texto || ''),
      dataAbertura: String(pri.data || pri.created_at || '').slice(0, 10), dataUltimo: String(ult.data || ult.created_at || '').slice(0, 10),
      dataLimite: null, concluida: false, inconclusiva: false, hierarquia: [],
      criadoPorNome: pri.autor_nome || '', userId: pri.user_id, criadoEm: Date.parse(pri.created_at) || 0,
    };
  });
}

// Abre os comentários de um grupo avulso: NF → detalhe da nota na
// Cobranças; item → modal de comentários no mês do grupo.
function tratAbrirAvulso(id) {
  const g = tratComentariosAvulsos().find(x => x.id === id);
  if (!g) return;
  if (g.nf) { if (typeof cobAbrirNfDeNotificacao === 'function') cobAbrirNfDeNotificacao(g.nfChave, 'cob_justificativas'); return; }
  if (typeof openVarComModal !== 'function') return;
  const tr = document.createElement('tr');
  const b = document.createElement('button');
  const [a, m] = g.competencia.split('-').map(Number);
  Object.assign(b.dataset, { central: g.central, material: g.material, periodo: tratCompetenciaLabel(g.competencia),
    ini: g.competencia + '-01', fim: _trIso(new Date(a, m, 0)) });
  tr.appendChild(b);
  openVarComModal(b, 'historico');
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
    if (document.getElementById('page-ocorrencias')?.classList.contains('active') && typeof renderOcorrenciasPage === 'function') renderOcorrenciasPage();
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

// Variação subindo > 10% desde a referência (abertura ou última faixa).
function tratPiorando(t) {
  return !!t.kg_ref && t.kg_atual != null && t.faixa !== 'bom' && Math.abs(t.kg_atual) > Math.abs(t.kg_ref) * 1.1;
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
  openVarComModal(b, 'historico');
}

Object.assign(window, {
  tratContatosRender, tratContatoSalvarLinha, tratAbrir, tratPiorando, tratComentariosAvulsos, tratAbrirAvulso,
  TRAT_PRAZO, TRAT_FAIXA, TRAT_STATUS, TRAT_STATUS_MANUAL,
  tratCompetencia, tratCompetenciaLabel, tratUltimoDiaUtil, tratPrazo, tratEscalonamento, tratStatus, tratStatusLabel,
  tratAvaliar, tratComoOcorrencia, tratMesFechado, tratLista, tratDe, tratPorId, tratComentarios, tratEstaAberta,
  ocorrenciasNaoMigradas, tratOcorrenciasUnificadas, syncTratativasFromSupabase, tratRefresh, tratAtualizar,
  tratGarantir, tratReabrir, tratSincronizar, tratContatoCadastro, tratRegionalDe, tratContatosEscalonamento,
  tratLinkWhatsApp, tratLinkEmail, tratContatosHtml, tratSalvarContato,
});
