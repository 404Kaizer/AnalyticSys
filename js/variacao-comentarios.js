// ═══════════════════════════════════════════════════════════
// COMENTÁRIOS DE VARIAÇÃO — Visão Micro (Hugo, 06/10/2026)
// ═══════════════════════════════════════════════════════════
// Ícone ao lado do valor da Variação em cada linha da Visão Micro. O clique
// abre um modal onde o analista registra, com data, um ou mais comentários
// sobre o motivo da variação. Passar o mouse mostra os comentários e a
// tratativa.
//
// Vínculo é central × material. Cada linha tem a DATA DA VARIAÇÃO (`data`,
// escolhida no modal) e a DATA DO COMENTÁRIO (data_comentario). Tudo se
// posiciona e filtra pela data da variação: a Micro só mostra os do período.
// Compartilhado entre todos os usuários (tabela variacao_comentarios — RLS:
// todo autenticado lê; só o autor ou admin exclui; não há edição).
//
// TRATATIVAS (01/12/2026, js/tratativas.js): o comentário de um item fora
// da faixa Bom abre (ou alimenta) a tratativa do mês — prazo, escalonamento
// e status automáticos — no lugar da antiga "Abrir ocorrência". Os eventos
// automáticos da tratativa (mudança de faixa, prazo vencido, conclusão)
// são linhas desta mesma tabela com tipo = 'evento'. Linhas antigas com
// oc_id são vínculos com ocorrências de antes da mudança.

let _varComs = [];      // todas as linhas da tabela
let _varComCtx = null;  // { central, material, diff, nivel, periodo, ini, fim, semUso } do modal aberto

const _VARCOM_OC_STATUS = {
  normal: 'em aberto', urgente: 'em aberto · prazo próximo', vencida: 'vencida',
  'concluída': 'concluída', inconclusiva: 'inconclusiva',
};

// `data` = DATA DA VARIAÇÃO (escolhida no modal); created_at = DATA DO
// COMENTÁRIO. ini/fim (ISO 'YYYY-MM-DD', opcionais) restringem pela data da
// variação — a Micro só mostra os do período analisado (Hugo, 19/11/2026).
function _varComDe(central, material, ini, fim) {
  return _varComs
    .filter(r => r.central === central && r.material === material && !r.nf_chave
              && (!ini || r.data >= ini) && (!fim || r.data <= fim))
    .sort((a, b) => a.data.localeCompare(b.data) || String(a.created_at).localeCompare(String(b.created_at)));
}
const _varComEhEvento = r => r.tipo === 'evento';

function _varComIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function _varComHoje() { return _varComIso(new Date()); }

// Data do comentário: campo do modal (data_comentario); linha sem ela cai
// no dia do registro (created_at).
function varComDataComentario(r) {
  if (r.data_comentario) return fmtDateBR(r.data_comentario);
  return r.created_at ? new Date(r.created_at).toLocaleDateString('pt-BR') : '';
}

// "Variação 17/11/2026 · comentado 19/11/2026 · Autor"
function _varComMeta(r) {
  if (_varComEhEvento(r)) return `Automático · ${fmtDateBR(r.data)}`;
  const em = varComDataComentario(r);
  return `Variação ${fmtDateBR(r.data)}${em ? ` · comentado ${em}` : ''} · ${escapeHtml(r.autor_nome || '—')}`;
}

// Status só pra quem enxerga a ocorrência (state.ocorrencias segue a RLS
// dela); null = sem acesso, mostra só o número.
function _varComOcStatus(ocId) {
  const o = (state.ocorrencias || []).find(x => x.id === ocId);
  if (!o) return null;
  const st = ocStatusLabel(o);
  return _VARCOM_OC_STATUS[st] || st;
}

// Carga inicial no boot; depois o canal em tempo real abaixo mantém a lista.
async function syncVariacaoComentariosFromSupabase() {
  if (!window.supabaseClient || !window.currentUser) return;
  try {
    _varComs = await fetchAllRows('variacao_comentarios');
    _varComRefreshBtns();
  } catch (err) {
    console.warn('[Supabase] Falha ao buscar comentários de variação:', err);
  }
}

// Tempo real (Hugo, 10/11/2026): comentário de outro usuário chega na hora
// — ícone da Micro, situação/prazo do Mural e Raio-X aberto (os três via
// _varComRefreshBtns → muralRender) — e avisa no sino (notifPushComentario).
// Mesmo padrão de _ocRealtimeInit. O próprio comentário já entrou na lista
// pelo _varComInserir: o id repetido é ignorado.
let _varComChannel = null;
function _varComRealtimeInit() {
  if (!window.supabaseClient || !window.currentUser || _varComChannel) return;
  _varComChannel = window.supabaseClient
    .channel('variacao_comentarios_realtime')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'variacao_comentarios' }, (p) => {
      const r = p.new;
      if (!r || _varComs.some(x => x.id === r.id)) return;
      _varComs.push(r);
      _varComRefreshBtns(r.central, r.material);
      if (_varComCtx) _varComRenderLista();
      if (r.nf_chave && typeof cobComentariosRender === 'function') cobComentariosRender();
      if (typeof tratRefresh === 'function' && r.tratativa_id) tratRefresh();
      if (typeof notifPushComentario === 'function') notifPushComentario(r);
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'variacao_comentarios' }, (p) => {
      const r = _varComs.find(x => x.id === p.old?.id);
      if (!r) return;
      _varComs = _varComs.filter(x => x.id !== r.id);
      _varComRefreshBtns(r.central, r.material);
      if (_varComCtx) _varComRenderLista();
      if (r.nf_chave && typeof cobComentariosRender === 'function') cobComentariosRender();
    })
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('[Comentários] Canal Realtime com problema:', status);
    });
}

// Tratativa do par na competência do período mostrado (mês do fim; sem
// período, o mês corrente).
function _varComTratDe(central, material, fim) {
  if (typeof tratDe !== 'function') return null;
  return tratDe(central, material, (fim || _varComHoje()).slice(0, 7));
}

// ── Ícone da linha ──────────────────────────────────────────
// Chamado por buildCentralCard (analitico.js). Central/material vão em
// data-* (lidos via dataset) — nunca interpolados dentro do onclick.
function varComBtnHtml(central, material, periodo, ini, fim) {
  const itens = _varComDe(central, material, ini, fim);
  const nCom  = itens.filter(r => !r.oc_id && !_varComEhEvento(r)).length;
  const t = _varComTratDe(central, material, fim);
  const temOc = itens.some(r => r.oc_id) || (t && tratEstaAberta(t));
  return `<button type="button" class="varcom-btn${nCom ? ' tem-com' : ''}${temOc ? ' tem-oc' : ''}" data-central="${escapeHtml(central)}" data-material="${escapeHtml(material)}" data-periodo="${escapeHtml(periodo || '')}" data-ini="${ini || ''}" data-fim="${fim || ''}" aria-label="Comentários da variação" onclick="openVarComModal(this)" onmouseenter="showVarComTip(event,this)" onmousemove="_moveHelpTip(event)" onmouseleave="_hideHelpTip()"><i class="ti ${nCom ? 'ti-message-dots' : 'ti-message-plus'}"></i>${nCom ? `<span class="varcom-n">${nCom}</span>` : ''}</button>`;
}

// Troca só os ícones já desenhados (sem re-renderizar o card). Sem
// argumentos = todos.
function _varComRefreshBtns(central, material) {
  document.querySelectorAll('.varcom-btn').forEach(b => {
    if (central != null && (b.dataset.central !== central || b.dataset.material !== material)) return;
    b.outerHTML = varComBtnHtml(b.dataset.central, b.dataset.material, b.dataset.periodo, b.dataset.ini, b.dataset.fim);
  });
  // Comentário/tratativa nova conta como ação do dono no Mural de Operações.
  if (typeof muralRender === 'function') muralRender();
}

// Resumo da tratativa: "Crítico · Gerência + Supervisor (ADM) · prazo 04/12 · Prazo vencido"
function _varComTratResumo(t) {
  const st = tratStatus(t, _varComHoje(), tratMesFechado(t.competencia));
  return `<span style="color:${TRAT_FAIXA[t.faixa]?.cor}">●</span> <b>${TRAT_FAIXA[t.faixa]?.label}</b> · ${escapeHtml(tratEscalonamento(t.faixa))} · prazo ${fmtDateBR(t.prazo)} · <span style="color:${TRAT_STATUS[st.key]?.cor}">${escapeHtml(tratStatusLabel(t, st))}</span>`;
}

function showVarComTip(e, btn) {
  const itens = _varComDe(btn.dataset.central, btn.dataset.material, btn.dataset.ini, btn.dataset.fim);
  const coms  = itens.filter(r => !r.oc_id && !_varComEhEvento(r));
  const ocs   = itens.filter(r => r.oc_id);
  const t     = _varComTratDe(btn.dataset.central, btn.dataset.material, btn.dataset.fim);
  const ult   = coms.slice(-3);
  let html = '';
  if (t) html += `<div class="varcom-tip-h">Tratativa ${tratCompetenciaLabel(t.competencia)}</div><div class="varcom-tip-item">${_varComTratResumo(t)}</div>`;
  html += `<div class="varcom-tip-h"${t ? ' style="margin-top:10px"' : ''}>Comentários (${coms.length})</div>`;
  if (!coms.length) html += `<div class="varcom-tip-vazio">Nenhum comentário${btn.dataset.ini ? ' no período' : ''}. Clique para comentar.</div>`;
  if (coms.length > ult.length) html += `<div class="varcom-tip-vazio">+${coms.length - ult.length} anterior(es)</div>`;
  html += ult.map(r => `
    <div class="varcom-tip-item">
      <div class="varcom-item-meta">${_varComMeta(r)}</div>
      <div class="varcom-tip-txt">${escapeHtml(r.texto)}</div>
    </div>`).join('');
  if (ocs.length) {
    html += `<div class="varcom-tip-h" style="margin-top:10px">Ocorrências antigas (${ocs.length})</div>`;
    html += ocs.map(r => {
      const st = _varComOcStatus(r.oc_id);
      return `<div class="varcom-tip-item"><i class="ti ti-alert-octagon" style="color:var(--amber)"></i> <strong>${escapeHtml(r.oc_numero || r.oc_id)}</strong> · ${fmtDateBR(r.data)}${st ? ` · ${st}` : ''}</div>`;
    }).join('');
  }
  _showHelpTip(e, html);
}

// ── Modal ───────────────────────────────────────────────────
// Causa obrigatória do comentário (Hugo, 09/11/2026): é o tratamento que o
// Mural de Operações exige antes do fechamento, e o que chega pronto para a
// justificativa do Inventário.
// ponytail: a causa vai no começo do próprio texto ("Causa: X. resto"), sem
// coluna nova no banco — os comentários antigos continuam válidos. Se um dia
// precisar filtrar/contar no SQL, vira coluna `causa` em variacao_comentarios.
const VARCOM_CAUSAS = [
  'Integração SAP pendente (NF/OS)', 'Duplicidade ou estorno no SAP', 'Peso divergente PUZL × SAP',
  'Erro de lançamento do estoque', 'Medição / cubagem', 'Perda física', 'Consumo fora do traço',
  'Transferência entre centrais', 'Em apuração com a central', 'Outro'
];
const _VARCOM_CAUSA_RE = /^Causa: ([^.]+)\.\s*/;
function varComCausaDe(texto) { const m = _VARCOM_CAUSA_RE.exec(String(texto || '')); return m ? m[1] : null; }
function _varComSemCausa(texto) { return String(texto || '').replace(_VARCOM_CAUSA_RE, ''); }

function openVarComModal(btn) {
  _hideHelpTip();
  const diff = parseFloat(btn.closest('tr')?.dataset.diff) || 0;
  // dataset.semuso: aberto pela aba Sem uso do Mural (mural-semuso.js) —
  // causas próprias e sem tratativa (não tem faixa de variação).
  const semUso = btn.dataset.semuso || '';
  const ini = btn.dataset.ini || '', fim = btn.dataset.fim || '';
  // Faixa = a do card da Micro (o mesmo número que o analista vê); aberto
  // pela aba Ocorrências, vem a da tratativa (data-nivel).
  const par = window.__anPares?.get(btn.dataset.central + '|' + btn.dataset.material);
  _varComCtx = { central: btn.dataset.central, material: btn.dataset.material, periodo: btn.dataset.periodo, diff, semUso, ini, fim,
    nivel: btn.dataset.nivel || par?.nivel || null };
  document.getElementById('varcom-sub').textContent = `${_varComCtx.central} · ${_varComCtx.material}`;
  document.getElementById('varcom-var').innerHTML = semUso ? `Sem uso: ${escapeHtml(semUso)}` :
    `Variação${_varComCtx.periodo ? ` em ${escapeHtml(_varComCtx.periodo)}` : ''}: <span class="td-mono ${varClass(diff)}">${varSymbol(diff)} ${fmtKg(Math.abs(diff))}</span>`;
  // Data da variação: dentro do período analisado; padrão = hoje, ou o fim
  // do período se ele já passou.
  const inpData = document.getElementById('varcom-data');
  inpData.min = ini; inpData.max = fim;
  const hoje = _varComHoje();
  inpData.value = fim && hoje > fim ? fim : ini && hoje < ini ? ini : hoje;
  document.getElementById('varcom-data-com').value = hoje;
  document.getElementById('varcom-texto').value = '';
  document.getElementById('varcom-texto').placeholder = semUso ? 'Por que o material está parado…' : 'Motivo da variação…';
  const sel = document.getElementById('varcom-causa');
  const causas = semUso && typeof SU_CAUSAS !== 'undefined' ? SU_CAUSAS : VARCOM_CAUSAS;
  if (sel) sel.innerHTML = ['<option value="">Escolha a causa</option>', ...causas.map(c => `<option>${escapeHtml(c)}</option>`)].join('');
  _varComRenderTrat();
  _varComRenderLista();
  document.getElementById('varcom-modal').classList.add('open');
  document.getElementById('varcom-texto').focus();
  // Traz o que outros analistas comentaram desde o boot.
  syncVariacaoComentariosFromSupabase().then(() => { if (_varComCtx) _varComRenderLista(); });
}

function closeVarComModal() {
  document.getElementById('varcom-modal').classList.remove('open');
  _varComCtx = null;
}

// Tratativa da competência da DATA DA VARIAÇÃO escolhida (muda com ela).
function _varComCtxTrat() {
  if (!_varComCtx || _varComCtx.semUso || typeof tratDe !== 'function') return { t: null, comp: null };
  const comp = (document.getElementById('varcom-data').value || _varComHoje()).slice(0, 7);
  return { t: tratDe(_varComCtx.central, _varComCtx.material, comp), comp };
}

// Painel da tratativa + status + contato. Sem tratativa: explica o que o
// comentário vai fazer (abrir uma, ou ser só registro na faixa Bom).
function _varComRenderTrat() {
  const box = document.getElementById('varcom-trat');
  if (!box || !_varComCtx) return;
  const btnAdd = document.getElementById('varcom-btn-add');
  if (btnAdd) btnAdd.disabled = false;
  if (_varComCtx.semUso || typeof tratDe !== 'function') { box.style.display = 'none'; return; }
  box.style.display = '';
  const { t, comp } = _varComCtxTrat();
  const fechado = tratMesFechado(comp), nivel = _varComCtx.nivel;
  const foraDaFaixa = !!TRAT_FAIXA[nivel] && nivel !== 'bom';
  let topo, opcoes, contato = '';
  if (!t) {
    if (fechado && foraDaFaixa) {
      topo = `<i class="ti ti-lock"></i> Mês ${tratCompetenciaLabel(comp)} fechado: não dá para abrir tratativa.`;
      if (btnAdd) btnAdd.disabled = true;
    } else if (foraDaFaixa) {
      topo = `<i class="ti ti-flag"></i> O comentário abre a tratativa de ${tratCompetenciaLabel(comp)}: <b>${TRAT_FAIXA[nivel].label}</b> · ${escapeHtml(tratEscalonamento(nivel))} · prazo ${fmtDateBR(tratPrazo(document.getElementById('varcom-data').value || _varComHoje(), nivel, comp))}`;
    } else {
      topo = `<i class="ti ti-circle-check"></i> Item na faixa Bom: comentário sem prazo nem escalonamento.`;
    }
    opcoes = foraDaFaixa && !fechado ? [['', 'Automático'], ...Object.entries(TRAT_STATUS_MANUAL)] : null;
  } else {
    const st = tratStatus(t, _varComHoje(), fechado);
    topo = `<div class="trat-resumo">Tratativa ${tratCompetenciaLabel(t.competencia)} · ${_varComTratResumo(t)}</div>`;
    if (fechado) {
      topo += `<div class="trat-muted"><i class="ti ti-lock"></i> Encerrada no fechamento: somente leitura.</div>`;
      if (btnAdd) btnAdd.disabled = true;
      opcoes = null;
    } else if (st.aberta) {
      opcoes = [['', 'Automático'], ...Object.entries(TRAT_STATUS_MANUAL)];
    } else {
      opcoes = [['manter', 'Manter encerrada'], ['', 'Reabrir · Automático'], ['em_apuracao', 'Reabrir · Em apuração'], ['aguardando', 'Reabrir · Aguardando terceiro']];
    }
    contato = tratContatosHtml(t);
  }
  const statusSel = opcoes ? `<div class="oc-form-group" style="width:210px"><label class="oc-label" for="varcom-status">Status da tratativa</label>
      <select id="varcom-status" class="oc-input">${opcoes.map(([v, l]) => `<option value="${v}"${t && _varComStatusAtual(t) === v ? ' selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select></div>` : '';
  const contatoCampos = opcoes ? `<details class="trat-contato-det"${t?.contato_nome || t?.contato_tel || t?.contato_email ? ' open' : ''}><summary>Contato da tratativa (além do cadastro)</summary>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px">
        <input id="varcom-ct-nome" class="oc-input" style="flex:1;min-width:140px" placeholder="Nome / operador" value="${escapeHtml(t?.contato_nome || '')}">
        <input id="varcom-ct-tel" class="oc-input" style="width:150px" placeholder="(00) 00000-0000" value="${escapeHtml(t?.contato_tel || '')}">
        <input id="varcom-ct-email" class="oc-input" style="flex:1;min-width:160px" placeholder="e-mail" value="${escapeHtml(t?.contato_email || '')}">
      </div></details>` : '';
  box.innerHTML = `<div class="trat-box-topo">${topo}</div>${contato ? `<div class="trat-contatos">${contato}</div>` : ''}${statusSel || contatoCampos ? `<div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end">${statusSel}</div>${contatoCampos}` : ''}`;
  const tel = document.getElementById('varcom-ct-tel');
  if (tel && typeof applyPhoneMask === 'function') applyPhoneMask(tel);
}
// Valor do select que corresponde ao estado atual da tratativa.
function _varComStatusAtual(t) {
  if (!tratEstaAberta(t)) return 'manter';
  return t.status_manual || '';
}

function _varComRenderLista() {
  const itens  = _varComDe(_varComCtx.central, _varComCtx.material, _varComCtx.ini, _varComCtx.fim);
  const meuId  = window.currentUser?.id;
  const admin  = window.currentUser?.role === 'admin';
  document.getElementById('varcom-lista').innerHTML = itens.length ? itens.map(r => {
    const meta    = `<div class="varcom-item-meta">${_varComMeta(r)}</div>`;
    const podeDel = _varComEhEvento(r) ? admin : (r.user_id === meuId || admin);
    const excluir = podeDel
      ? `<button type="button" class="varcom-del" title="${r.oc_id ? 'Desvincular' : 'Excluir'}" onclick="varComExcluir('${r.id}')"><i class="ti ${r.oc_id ? 'ti-unlink' : 'ti-trash'}"></i></button>`
      : '';
    if (r.oc_id) {
      const st  = _varComOcStatus(r.oc_id);
      const ver = st ? `<button type="button" class="btn btn-sm" onclick="closeVarComModal();openOcDetailModal('${r.oc_id}')">Ver</button>` : '';
      return `<div class="varcom-item varcom-item-oc"><i class="ti ti-alert-octagon"></i><div class="varcom-item-body">${meta}<div>Ocorrência <strong>${escapeHtml(r.oc_numero || r.oc_id)}</strong> aberta${st ? ` · ${st}` : ''}</div></div>${ver}${excluir}</div>`;
    }
    if (_varComEhEvento(r)) {
      return `<div class="varcom-item varcom-item-ev"><i class="ti ti-bolt"></i><div class="varcom-item-body">${meta}<div class="varcom-item-txt">${escapeHtml(r.texto)}</div></div>${excluir}</div>`;
    }
    const causa = varComCausaDe(r.texto);
    return `<div class="varcom-item"><i class="ti ti-message"></i><div class="varcom-item-body">${meta}${causa ? `<div class="varcom-causa">${escapeHtml(causa)}</div>` : ''}<div class="varcom-item-txt">${escapeHtml(_varComSemCausa(r.texto))}</div></div>${excluir}</div>`;
  }).join('') : `<div class="varcom-tip-vazio">Nenhum comentário${_varComCtx.ini ? ' neste período' : ' ainda'}.</div>`;
}

async function _varComInserir(row) {
  if (!window.supabaseClient) { toast('Sem conexão com o Supabase agora.', 'error'); return null; }
  const { data, error } = await window.supabaseClient.from('variacao_comentarios')
    .insert({ ...row, autor_nome: _ocNomeAtor() }).select().single();
  if (error) {
    console.warn('[Supabase] Falha ao salvar comentário de variação:', error);
    toast(/fechado/i.test(error.message || '') ? 'Mês fechado: a tratativa está somente leitura.' : 'Falha ao salvar o comentário.', 'error');
    return null;
  }
  _varComs.push(data);
  _varComRefreshBtns(row.central, row.material);
  if (_varComCtx) _varComRenderLista();
  return data;
}

async function varComAdicionar(btn) {
  const data  = document.getElementById('varcom-data').value;
  const texto = document.getElementById('varcom-texto').value.trim();
  const causa = document.getElementById('varcom-causa')?.value || '';
  const dataCom = document.getElementById('varcom-data-com').value;
  if (!data)  { toast('Informe a data da variação.', 'error'); return false; }
  if (!dataCom) { toast('Informe a data do comentário.', 'error'); return false; }
  if (dataCom < data) { toast('A data do comentário não pode ser anterior à data da variação.', 'error'); return false; }
  if ((_varComCtx.ini && data < _varComCtx.ini) || (_varComCtx.fim && data > _varComCtx.fim)) {
    toast(`A data da variação deve estar no período (${_varComCtx.periodo}).`, 'error'); return false;
  }
  if (!causa) { toast('Escolha a causa da variação.', 'error'); return false; }
  if (!texto) { toast('Escreva o comentário.', 'error'); return false; }

  const ctx = _varComCtx;
  let { t, comp } = _varComCtxTrat();
  const foraDaFaixa = !!TRAT_FAIXA?.[ctx.nivel] && ctx.nivel !== 'bom';
  const precisaTrat = !ctx.semUso && typeof tratGarantir === 'function' && (t || foraDaFaixa);
  if (precisaTrat && tratMesFechado(comp)) { toast('Mês fechado: a tratativa está somente leitura.', 'error'); return false; }
  const statusEl = document.getElementById('varcom-status');
  const statusSel = statusEl ? statusEl.value : 'manter';
  if (btn) btn.disabled = true;
  try {
    if (precisaTrat) {
      if (!t) t = await tratGarantir({ central: ctx.central, material: ctx.material, dataIso: data, faixa: ctx.nivel, kg: ctx.diff });
      if (!t) return false;
      if (!tratEstaAberta(t) && statusSel !== 'manter') t = await tratReabrir(t, { dataIso: data, faixa: ctx.nivel, kg: ctx.diff });
      if (!t) return false;
    }
    const r = await _varComInserir({ central: ctx.central, material: ctx.material, data, data_comentario: dataCom,
      texto: `Causa: ${causa}. ${texto}`, tratativa_id: t?.id || null });
    if (!r) return false;
    if (t) await _varComAplicarStatusEContato(t, statusSel, data);
  } finally {
    if (btn) btn.disabled = false;
  }
  document.getElementById('varcom-texto').value = '';
  document.getElementById('varcom-causa').value = '';
  _varComRenderTrat();
  _varComRenderLista();
  toast('Comentário adicionado.', 'success');
  return true;
}

// Status manual e contato da tratativa — mudam junto com um comentário (o
// comentário é a justificativa). Mudança de status fica registrada.
async function _varComAplicarStatusEContato(t, statusSel, dataIso) {
  const patch = {};
  const atual = tratPorId(t.id) || t;
  if (statusSel !== 'manter' && (statusSel || null) !== (atual.status_manual || null)) {
    patch.status_manual = statusSel || null;
  }
  const v = id => (document.getElementById(id)?.value || '').trim() || null;
  if (document.getElementById('varcom-ct-nome')) {
    const ct = { contato_nome: v('varcom-ct-nome'), contato_tel: v('varcom-ct-tel'), contato_email: v('varcom-ct-email') };
    Object.keys(ct).forEach(k => { if ((ct[k] || null) !== (atual[k] || null)) patch[k] = ct[k]; });
  }
  if (!Object.keys(patch).length) return;
  const novo = await tratAtualizar(t.id, patch);
  if (!novo || !('status_manual' in patch)) return;
  const de = atual.status_manual ? TRAT_STATUS_MANUAL[atual.status_manual] : 'Automático';
  const para = patch.status_manual ? TRAT_STATUS_MANUAL[patch.status_manual] : 'Automático';
  await _varComInserir({ central: t.central, material: t.material, data: dataIso, data_comentario: _varComHoje(),
    texto: `Status: ${de} → ${para} (por ${_ocNomeAtor() || 'usuário'}).`, tipo: 'evento', tratativa_id: t.id });
}

function varComExcluir(id) {
  const r = _varComs.find(x => x.id === id);
  if (!r) return;
  confirmarDestrutivo({
    title: r.oc_id ? 'Desvincular ocorrência' : 'Excluir comentário',
    sub: `${r.central} · ${r.material}`,
    body: r.oc_id ? 'Remove só o vínculo com a variação. A ocorrência continua existindo.' : 'O comentário será excluído para todos os usuários.',
    confirmLabel: r.oc_id ? 'Desvincular' : 'Excluir',
    onConfirm: async () => {
      const { error } = await window.supabaseClient.from('variacao_comentarios').delete().eq('id', id);
      if (error) { toast('Falha ao excluir.', 'error'); return; }
      _varComs = _varComs.filter(x => x.id !== id);
      _varComRefreshBtns(r.central, r.material);
      if (_varComCtx) _varComRenderLista();
    },
  });
}

// Ocorrência excluída (deleteOcorrencia) — leva o vínculo junto. A RLS só
// deixa o autor do vínculo/admin apagar; pros demais ele fica (o .select()
// devolve só o que saiu de fato). Desfazer a exclusão não recria o vínculo.
async function _varComDesvincularOc(ocId) {
  if (!window.supabaseClient || !_varComs.some(r => r.oc_id === ocId)) return;
  const { data, error } = await window.supabaseClient.from('variacao_comentarios').delete().eq('oc_id', ocId).select('id, central, material');
  if (error || !data?.length) return;
  const ids = new Set(data.map(r => r.id));
  _varComs = _varComs.filter(r => !ids.has(r.id));
  data.forEach(r => _varComRefreshBtns(r.central, r.material));
}

Object.assign(window, {
  syncVariacaoComentariosFromSupabase,
  varComBtnHtml,
  showVarComTip,
  openVarComModal,
  closeVarComModal,
  varComAdicionar,
  varComExcluir,
  _varComDesvincularOc,
  _varComRenderTrat,
});
