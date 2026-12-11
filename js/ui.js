// Skeleton animado do Analítico (CSS: .sk em components.css). Usado no boot
// (#an-skeleton) e na aba Operações enquanto o Mural carrega (mural.js).
function skelAnalitico(semAbas) {
  const b = (h, w) => `<div class="sk" style="height:${h}px;width:${w}%"></div>`;
  const kpi = `<div class="sk-card">${b(11, 45)}${b(26, 65)}${b(10, 35)}</div>`;
  const lista = `<div class="sk-card">${b(14, 40)}${[92, 78, 85, 64, 88, 70].map(w => b(14, w)).join('')}</div>`;
  const grafico = `<div class="sk-card">${b(14, 35)}${b(190, 100)}</div>`;
  return `<div class="sk-wrap" role="status" aria-label="Carregando">
    ${semAbas ? '' : `<div class="sk-abas">${b(30, 14)}${b(30, 14)}${b(30, 14)}${b(30, 14)}</div>`}
    <div class="sk-grade">${kpi}${kpi}${kpi}${kpi}</div>
    <div class="sk-grade sk-grade-lg">${grafico}${lista}</div>
    <div class="sk-grade sk-grade-lg">${lista}${grafico}</div>
  </div>`;
}

// Liga o estado "carregando" do Analítico: skeleton (primeira carga) + pulso (dashboard.js remove a classe).
function anSkelLigar() {
  const sk = document.getElementById('an-skeleton');
  if (sk && !sk.firstChild) sk.innerHTML = skelAnalitico();
  document.getElementById('page-analitico')?.classList.add('carregando');
}

function closeSidebar() {
  document.querySelector('.sidebar')?.classList.remove('open');
  document.getElementById('nav-overlay')?.classList.remove('open');
}

// Cache de referências DOM para o navigate (populado no primeiro uso)
let _navCache = null;
function _buildNavCache() {
  const navItems = qsa('.tab-item');
  const pages = qsa('.page');
  // Mapeia page-key → tab-item element
  const navByPage = {};
  navItems.forEach(n => {
    const key = n.getAttribute('data-page');
    if (key) navByPage[key] = n;
  });
  // Mapeia page-key → page element
  const pageById = {};
  pages.forEach(p => {
    const key = p.id?.replace('page-', '');
    if (key) pageById[key] = p;
  });
  return { navItems, pages, navByPage, pageById };
}

// Salva posição de scroll por página
const _pageScrollPos = {};

function navigate(page) {
  // Perfil insumos só enxerga as páginas da Cobrança (ver cobrancas.js) —
  // qualquer outro destino (atalho de teclado, link interno) cai nela.
  // Cobranças em si é de todos (perfil Usuário só consulta — cobrancas.js).
  const _role = window.currentUser?.role;
  if (_role === 'insumos' && !COB_PAGINAS_INSUMOS.has(page)) page = 'cobrancas';
  // Custos, Acordos e Reposições são só de ADM + INSUMOS (a trava de verdade é a RLS de cada um).
  if ((page === 'custos' || page === 'acordos' || page === 'reposicoes') && _role !== 'admin' && _role !== 'insumos') page = 'dashboard';
  // Inventário foi movido para uma "Visão" dentro do Dashboard Analítico
  // (alterna com a Visão Micro, compartilhando o mesmo período/toolbar).
  if (page === 'inventario') {
    navigate('analitico');
    setTimeout(() => { if (typeof anSwitchView === 'function') anSwitchView('inventario'); }, 50);
    return;
  }
  // FAB will update itself via setTimeout after DOM settles
  if (!_navCache) _navCache = _buildNavCache();
  const { navItems, pages, navByPage, pageById } = _navCache;

  const currentPage = document.querySelector('.page.active')?.id?.replace('page-', '');
  const alreadyActive = currentPage === page;

  // Salva scroll da página atual antes de sair
  if (currentPage && !alreadyActive) {
    _pageScrollPos[currentPage] = window.scrollY;
  }

  // Remover active da página atual (sem varrer todas)
  if (currentPage && pageById[currentPage]) pageById[currentPage].classList.remove('active');
  else pages.forEach(p => p.classList.remove('active'));

  // Ativar a nova página
  const newPage = pageById[page] || document.getElementById('page-' + page);
  if (newPage) newPage.classList.add('active');

  // Os gráficos Chart.js do Dashboard Gerencial (Visão Geral) podem ter
  // sido pré-calculados pela carga automática do boot enquanto a página
  // ainda estava oculta (ver STEP 6.5 em restoreAndRender, dashboard.js).
  // Um canvas criado com container display:none nasce com dimensão zero,
  // então é preciso forçar um resize agora que a página está visível.
  // Idempotente e barato — seguro chamar em toda navegação para cá.
  if (page === 'dashboard' && typeof _dgResizeCharts === 'function') {
    requestAnimationFrame(() => _dgResizeCharts());
  }

  // Remover active do tab-item atual e ativar o novo
  if (currentPage && navByPage[currentPage]) navByPage[currentPage].classList.remove('active');
  else navItems.forEach(n => n.classList.remove('active'));
  if (navByPage[page]) navByPage[page].classList.add('active');

  if (!alreadyActive) renderPage(page);
  closeSidebar();

  // Restaura scroll da página destino (após render)
  setTimeout(function(){
    window.scrollTo({ top: _pageScrollPos[page] ?? 0, behavior: 'instant' });
    if(window.updatePeriodFab) updatePeriodFab();
  }, 30);
}

function setTab(tabId, btn) {
  // Central/Material/Categoria dessas abas são <select> populados pelo
  // cadastro atual (ver _manualModalPopularSelects, import.js) — repopula
  // aqui, ponto único chamado em toda troca de aba do modal-manual, em vez
  // de espalhar a chamada em cada onclick de aba/botão "Adicionar".
  if (typeof _manualModalPopularSelects === 'function') _manualModalPopularSelects();
  if (tabId === 'tab-custo-sap' && typeof _custosSapManualPopularSelects === 'function') _custosSapManualPopularSelects();
  ['tab-entrada', 'tab-saida', 'tab-lancamento', 'tab-sap', 'tab-custo-sap'].forEach(t => {
    const el = document.getElementById(t);
    if (el) el.style.display = 'none';
  });
  const activeTab = document.getElementById(tabId);
  if (activeTab) activeTab.style.display = '';
  qsa('.tab-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
}

function setModulo(mod) {
  const map = {
    'Entrada': 'tab-entrada',
    'Saída': 'tab-saida',
    'Lançamento': 'tab-lancamento',
    'SAP': 'tab-sap',
    'Custo SAP': 'tab-custo-sap'
  };
  const tabId = map[mod];
  if (!tabId) return;
  const btn = qs(`.tab-btn[onclick*="${tabId}"]`);
  if (btn) setTab(tabId, btn);
}

function exportarDados() {
  try {
    const now   = new Date();
    const stamp = localISODate(now) + '_'
      + String(now.getHours()).padStart(2,'0')
      + String(now.getMinutes()).padStart(2,'0');

    const lsGet = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch(e) { return null; } };

    // Build backup object — use Blob streaming to avoid 512MB string limit
    const header = JSON.stringify({
      _version:    'analyticsys_backup_v2',
      _exportedAt: now.toLocaleString('pt-BR'),
      _notas:      lsGet('analyticsys_notes_v2'),
      _atalhos:    lsGet('analyticsys_shortcuts_v1'),
      _fechamento: lsGet('analyticsys_fech_v1'),
    });

    // Serialize each large array as a Blob chunk to avoid single-string limits
    const fields = ['entradas','saidas','lancamentos','sap','custosSap','imports','configs','filiais','materiais','ocorrencias'];

    // Build JSON manually in parts
    const parts = [];
    // Open object, add header fields (without closing brace)
    parts.push(header.slice(0, -1)); // remove trailing }

    for (const field of fields) {
      const arr = state[field] || [];
      parts.push(',"' + field + '":');
      // Serialize in 10k-item chunks to avoid huge strings
      if (arr.length === 0) {
        parts.push('[]');
      } else {
        parts.push('[');
        const CHUNK = 5000;
        for (let i = 0; i < arr.length; i += CHUNK) {
          const slice = arr.slice(i, i + CHUNK);
          if (i > 0) parts.push(',');
          // JSON.stringify an array slice is safe — each slice is small
          const sliceJson = JSON.stringify(slice);
          parts.push(sliceJson.slice(1, -1)); // strip [ and ]
        }
        parts.push(']');
      }
    }

    parts.push('}'); // close object

    const blob = new Blob(parts, { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'analyticsys_backup_' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Backup exportado com sucesso');
  } catch(err) {
    console.error('Erro ao exportar backup:', err);
    toast('Erro ao gerar backup — tente novamente.', 'error');
  }
}

function restaurarBackup(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      const parsed = JSON.parse(e.target.result);

      // Validação mínima
      if (typeof parsed !== 'object' || Array.isArray(parsed)) {
        toast('Arquivo inválido — não é um backup AnalyticSys', 'error');
        return;
      }

      const temDados = ['entradas','saidas','lancamentos','sap','filiais','materiais']
        .some(k => Array.isArray(parsed[k]) && parsed[k].length > 0);
      if (!temDados) {
        toast('Arquivo não contém dados reconhecíveis', 'error');
        return;
      }

      const totalAtual = (state.entradas?.length||0) + (state.lancamentos?.length||0) + (state.sap?.length||0);
      const msg = totalAtual > 0
        ? `Restaurar este backup substituirá TODOS os dados atuais (${totalAtual.toLocaleString('pt-BR')} registros). Esta ação não pode ser desfeita. Confirmar?`
        : 'Restaurar backup? Os dados serão carregados no sistema.';

      if (!confirm(msg)) return;

      showLoadingOverlay('Restaurando backup', 'Carregando dados do arquivo...');
      if (typeof loadingShowSteps === 'function') loadingShowSteps([
        { id: 'bkp-parse',   icon: 'ti-file-import',     label: 'Lendo arquivo de backup' },
        { id: 'bkp-restore', icon: 'ti-database-import',  label: 'Restaurando dados no sistema' },
        { id: 'bkp-index',   icon: 'ti-list-search',      label: 'Reconstruindo índices' },
        { id: 'bkp-save',    icon: 'ti-device-floppy',    label: 'Salvando estado' },
        { id: 'bkp-render',  icon: 'ti-layout',           label: 'Atualizando interface' },
      ]);
      await nextFrame();

      _lstepSet('bkp-parse', 'done'); _lbarSet(20);

      // Restaura cada campo, com fallback para array vazio
      _lstepSet('bkp-restore', 'running'); _lbarSet(35);
      const fields = ['entradas','saidas','lancamentos','sap','custosSap','imports','configs','filiais','materiais','ocorrencias'];
      fields.forEach(f => {
        // Mês fechado não muda por restauração (ver periodoPreservarFechados).
        state[f] = Array.isArray(parsed[f]) ? periodoPreservarFechados(f, state[f], parsed[f]) : (state[f] || []);
      });
      // Backfill de id nos 5 módulos grandes (Fase 4) — um backup gerado
      // antes desta atualização não tem id nos registros; sem isso, eles
      // ficariam sem sincronizar com a nuvem até o próximo reload da página
      // (o backfill normal só roda no boot, em applySavedState).
      ['entradas', 'saidas', 'lancamentos', 'sap', 'custosSap'].forEach(key => {
        if (!Array.isArray(state[key])) return;
        state[key] = state[key].map(item => (item && item.id) ? item : { ...item, id: gerarIdRegistro() });
      });
      _lstepSet('bkp-restore', 'done'); _lbarSet(50);

      // Reprocessa índices e normalizações
      _lstepSet('bkp-index', 'running');
      invalidateMaterialLookup();
      invalidateFilialLookup();
      invalidateLancIndex();
      invalidateSapIndex();
      invalidateSaidasIndex();
      if (typeof invalidateAllSearchIndexes === 'function') invalidateAllSearchIndexes();
      if (typeof reaplicarPadronizacaoMateriais === 'function') reaplicarPadronizacaoMateriais();
      _lstepSet('bkp-index', 'done'); _lbarSet(70);

      // Restaura dados do localStorage (notas, atalhos, fechamento)
      const lsSet = (key, val) => { try { if (val !== null && val !== undefined) localStorage.setItem(key, JSON.stringify(val)); } catch(e) {} };
      lsSet('analyticsys_notes_v2',    parsed._notas);
      lsSet('analyticsys_shortcuts_v1', parsed._atalhos);
      lsSet('analyticsys_fech_v1',     parsed._fechamento);

      _lstepSet('bkp-save', 'running'); _lbarSet(85);
      await persistStateNow();
      _lstepSet('bkp-save', 'done');

      _lstepSet('bkp-render', 'running'); _lbarSet(95);
      if (typeof renderAll === 'function') renderAll();
      if (typeof updateImportPrereqUI === 'function') updateImportPrereqUI();
      _lstepSet('bkp-render', 'done'); _lbarSet(100);

      hideLoadingOverlay('Backup restaurado');
      if (typeof loadingHideSteps === 'function') loadingHideSteps();

      const info = parsed._exportedAt ? ` (exportado em ${parsed._exportedAt})` : '';
      toast('Backup restaurado com sucesso' + info);

    } catch (err) {
      console.error(err);
      hideLoadingOverlay('Erro');
      toast('Falha ao restaurar: arquivo corrompido ou inválido', 'error');
    }
  };
  reader.onerror = () => toast('Não foi possível ler o arquivo', 'error');
  reader.readAsText(file, 'utf-8');
}

function updatePageInfo(module) {
  // Todos os chamadores (renderEntradas/Saidas/Lancamentos/SAP/CustosSap)
  // acabaram de resolver filtro+sort em _lastFiltered — refazer aqui
  // dobrava o custo de cada render (sort de 1 M linhas ~9 s, 2x).
  const data = _lastFiltered[module] || getFilteredData(module);
  const total = data.length;
  const page = module === 'custosSap' ? currentPageCustosSap : pages[module];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const start = total === 0 ? 0 : (page * PAGE_SIZE) + 1;
  const end = Math.min((page + 1) * PAGE_SIZE, total);
  const el = document.getElementById('pi-' + module);
  if (el) {
    el.textContent = total === 0
      ? '0 registros'
      : `${start}-${end} de ${total} registros (pág. ${page + 1}/${totalPages})`;
  }
}

// ── Filtro "Somente manuais" por módulo ──────────────────────────────────────
const _somenteManuais = { entradas: false, saidas: false, lancamentos: false, sap: false };
let _somenteDuplicatas = false;

function toggleSomenteDuplicatas() {
  _somenteDuplicatas = !_somenteDuplicatas;
  const btn = document.getElementById('btn-duplicatas-sap');
  if (btn) {
    btn.classList.toggle('active', _somenteDuplicatas);
    btn.title = _somenteDuplicatas ? 'Exibindo somente duplicatas — clique para voltar' : 'Filtrar somente integrações duplicadas';
  }
  renderSAP?.() || renderModule?.('sap');
}
window.toggleSomenteDuplicatas = toggleSomenteDuplicatas;

// ponytail: toggle irmão do de cima, provisório — ver getSap861862DuplicateKeys.
let _somente861862 = false;

function toggleSomente861862() {
  _somente861862 = !_somente861862;
  const btn = document.getElementById('btn-861862-sap');
  if (btn) {
    btn.classList.toggle('active', _somente861862);
    btn.title = _somente861862 ? 'Exibindo somente transferência duplicada — clique para voltar' : 'Filtrar somente entrada (101/801) + transferência duplicada (dois 862)';
  }
  renderSAP?.() || renderModule?.('sap');
}
window.toggleSomente861862 = toggleSomente861862;

const _SAP_REVERSE_MOVS = new Set(['102','864','863','552','802']);

// ── Cache de duplicatas SAP ───────────────────────────────────────────────
// getSapDuplicateKeys faz 3 varreduras sobre state.sap (600k+ registros).
// Cacheia o resultado — só recalcula quando state.sap muda.
let _sapDupCache = null;
let _sapDupCacheVersion = -1; // compara com state.sap.length para invalidar

function _invalidateSapDupCache() {
  _sapDupCache = null;
  _sapDupCacheVersion = -1;
}

function getSapDuplicateKeys() {
  const currentVersion = (state.sap || []).length;
  if (_sapDupCache && _sapDupCacheVersion === currentVersion) {
    return _sapDupCache;
  }

  const normMov = m => String(m || '').trim().toUpperCase();

  const cancelledKeys = new Set(); // pares anulados por estorno → amarelo
  const realDupKeys   = new Set(); // duplicatas reais            → vermelho

  // Chave-base de todo registro: ref + central + depósito + material + |peso|
  // (sem movimento, documento nem data). Uma duplicata real (PASSO 1) tem
  // obrigatoriamente a mesma chave-base, e um par que se anula (PASSO 2)
  // também — então só registros cuja base se repete podem cair em qualquer
  // um dos dois. Montar a chave exata e os grupos só para esses evita
  // milhões de strings e um objeto-dicionário com uma chave por registro
  // (~4,7 s → ~2 s em 1 milhão). Resultado idêntico ao cálculo antigo.
  //
  // Antes de montar a chave-base em texto, um filtro por hash numérico (FNV-1a
  // dos mesmos campos, num balde de 32 M posições): chaves iguais caem sempre
  // no mesmo balde, então quem está sozinho no balde não se repete e nem vira
  // texto. Colisão só manda um registro a mais pra conferência exata abaixo —
  // o resultado não muda. Motivo: 3 mi de textos num Map levavam de 2 s a
  // 20 s conforme o estado da memória da aba (12–21 s logo após baixar a base
  // num dispositivo novo); o filtro fica em ~3 s estável.
  const sap = state.sap || [];
  const n = sap.length;
  const hs = (h, s) => {
    for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619);
    return Math.imul(h ^ 124, 16777619); // separador, como o '||' da chave
  };
  const BITS = 25;
  const balde = new Uint8Array(1 << BITS); // 32 MB, só durante a chamada
  const hashes = new Int32Array(n);
  const pesos = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = sap[i];
    const pesoVal = num(r.peso);
    pesos[i] = pesoVal;
    let h = hs(-2128831035, (r.ref || '').trim());
    h = hs(h, (r.central || '').trim());
    h = hs(h, (r.deposito || '').trim());
    h = hs(h, (r.material || r.materialOriginal || '').trim());
    h = hs(h, String(Math.abs(pesoVal)));
    hashes[i] = h;
    const j = h >>> (32 - BITS);
    if (balde[j] < 2) balde[j]++;
  }
  const bases = new Array(n); // só preenchida para quem dividiu balde
  const baseCount = new Map();
  for (let i = 0; i < n; i++) {
    if (balde[hashes[i] >>> (32 - BITS)] < 2) continue;
    const r = sap[i];
    const b = (r.ref || '').trim() + '||' + (r.central || '').trim() + '||' + (r.deposito || '').trim() + '||' +
              (r.material || r.materialOriginal || '').trim() + '||' + Math.abs(pesos[i]);
    bases[i] = b;
    baseCount.set(b, (baseCount.get(b) || 0) + 1);
  }

  // ── PASSO 1: duplicatas reais ────────────────────────────────────────────
  // Mesmo movimento + ref + central + depósito + material + peso + dtLanc
  // aparecendo mais de uma vez = integração enviada em duplicidade.
  // Documento é excluído pois o estorno gera documento próprio.
  const exactCounts = new Map();
  const exatas = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!(baseCount.get(bases[i]) >= 2)) continue; // fora do Map = não se repete
    const r = sap[i];
    const key = normMov(r.movimento) + '||' + (r.ref || '').trim() + '||' + (r.central || '').trim() + '||' +
                (r.deposito || '').trim() + '||' + (r.material || r.materialOriginal || '').trim() + '||' +
                String(pesos[i]) + '||' + (r.dtLanc || '').trim();
    exatas[i] = key;
    exactCounts.set(key, (exactCounts.get(key) || 0) + 1);
  }
  for (let i = 0; i < n; i++) {
    if (exatas[i] !== undefined && exactCounts.get(exatas[i]) > 1) realDupKeys.add(getSapRecordKey(sap[i]));
  }

  // ── PASSO 2: pares que se anulam ────────────────────────────────────────
  // Agrupa pela chave-base para casar originais com seus estornos.
  const groups = new Map();
  for (let i = 0; i < n; i++) {
    if (!(baseCount.get(bases[i]) >= 2)) continue; // fora do Map = não se repete
    const r = sap[i];
    let g = groups.get(bases[i]);
    if (!g) { g = []; groups.set(bases[i], g); }
    g.push({ r, mv: normMov(r.movimento), pesoVal: pesos[i], used: false });
  }

  const consumePair = (entries, negTest, posTest) => {
    const negEntry = entries.find(e => !e.used && negTest(e));
    if (!negEntry) return false;
    const posEntry = entries.find(e => !e.used && e !== negEntry && posTest(e));
    if (!posEntry) return false;
    negEntry.used = true;
    posEntry.used = true;
    [negEntry.r, posEntry.r].forEach(r => {
      // Só marca como anulado se não é já uma duplicata real
      if (!realDupKeys.has(getSapRecordKey(r)))
        cancelledKeys.add(getSapRecordKey(r));
    });
    return true;
  };

  groups.forEach(entries => {
    // Consome pares estorno (102/864/863/552/802 negativo) + original positivo
    let found = true;
    while (found) found = consumePair(
      entries,
      e => _SAP_REVERSE_MOVS.has(e.mv) && e.pesoVal < 0,
      e => !_SAP_REVERSE_MOVS.has(e.mv) && e.pesoVal > 0
    );

    // Consome pares Y11 (negativo) + Y12 (positivo)
    found = true;
    while (found) found = consumePair(
      entries,
      e => e.mv === 'Y11' && e.pesoVal < 0,
      e => e.mv === 'Y12' && e.pesoVal > 0
    );
  });

  const result = { cancelled: cancelledKeys, real: realDupKeys };
  _sapDupCache = result;
  _sapDupCacheVersion = currentVersion;
  return result;
}
window.getSapDuplicateKeys = getSapDuplicateKeys;

// ── Filtro provisório: duplicidade 862 (transferência duplicada) ──────────
// ponytail: feature provisória pedida pra caçar um bug específico: mercadoria
// entra (101/801, QUALQUER data) e depois é transferida (862) duas vezes por
// engano. O 862 (saída) e o 861 (entrada, se existir) são necessariamente do
// mesmo dia — só esses comparam DT DOC+DT LANÇAMENTO+DT REGISTRO entre si. A
// entrada 101/801 só precisa bater CENTRAL+DEPOSITO+MATERIAL+PESO, sem data
// (pode ter chegado dias antes da transferência). Remover (botão, toggle e
// esta função) quando o bug de origem no SAP for corrigido e não houver mais
// dados legados pra auditar.
let _sap861862Cache = null;
let _sap861862CacheVersion = -1;

function getSap861862DuplicateKeys() {
  const currentVersion = (state.sap || []).length;
  if (_sap861862Cache && _sap861862CacheVersion === currentVersion) {
    return _sap861862Cache;
  }

  const normMov = m => String(m || '').trim().toUpperCase();
  const semData = r => [
    (r.central  || '').trim(),
    (r.deposito || '').trim(),
    (r.material || r.materialOriginal || '').trim(),
    String(Math.abs(num(r.peso))) // entrada/861 vem positivo, 862 (saída) negativo — compara magnitude
  ].join('||');
  const comData = r => [
    semData(r),
    (r.dtDoc  || '').trim(),
    (r.dtLanc || '').trim(),
    (r.dtReg  || '').trim()
  ].join('||');

  const entradasPorChave = {}; // semData → registros 101/801 (data livre)
  const transfPorChave = {};   // comData → registros 862/861 (mesmo dia)
  (state.sap || []).forEach(r => {
    const mv = normMov(r.movimento);
    if (mv === '101' || mv === '801') {
      (entradasPorChave[semData(r)] || (entradasPorChave[semData(r)] = [])).push(r);
    } else if (mv === '862' || mv === '861') {
      (transfPorChave[comData(r)] || (transfPorChave[comData(r)] = [])).push(r);
    }
  });

  const flagged = new Set();
  Object.entries(transfPorChave).forEach(([chave, entries]) => {
    const m862 = entries.filter(r => normMov(r.movimento) === '862');
    const m861 = entries.filter(r => normMov(r.movimento) === '861');
    if (m862.length !== 2) return;
    const chaveSemData = chave.split('||').slice(0, 4).join('||');
    const entradas = entradasPorChave[chaveSemData];
    if (!entradas || entradas.length === 0) return;
    [...entradas, ...m862, ...m861].forEach(r => flagged.add(getSapRecordKey(r)));
  });

  _sap861862Cache = flagged;
  _sap861862CacheVersion = currentVersion;
  return flagged;
}
window.getSap861862DuplicateKeys = getSap861862DuplicateKeys;

function getSapRecordKey(r) {
  return [
    (r.movimento || '').trim(),
    (r.ref       || '').trim(),
    (r.central   || '').trim(),
    (r.deposito  || '').trim(),
    (r.dtLanc    || '').trim(),
    (r.material  || r.materialOriginal || '').trim(),
    String(num(r.peso))
  ].join('||');
}

// ── Cache de duplicatas — Lançamentos ─────────────────────────────────────
// Critério pedido: mesma central + mesma data (dtLanc) + mesmo material.
// Mais simples que o do SAP — lançamentos de saldo real são inserções
// diretas (não movimentações), então não existe conceito de estorno/anulação
// aqui: qualquer repetição da tripla é considerada duplicata.
let _lancDupCache = null;
let _lancDupCacheVersion = -1; // compara com state.lancamentos.length para invalidar

function _invalidateLancDupCache() {
  _lancDupCache = null;
  _lancDupCacheVersion = -1;
}

function getLancamentoRecordKey(r) {
  return [
    (r.central  || '').trim(),
    (r.dtLanc   || '').trim(),
    (r.material || r.materialOriginal || '').trim()
  ].join('||');
}
window.getLancamentoRecordKey = getLancamentoRecordKey;

function getLancamentoDuplicateKeys() {
  const currentVersion = (state.lancamentos || []).length;
  if (_lancDupCache && _lancDupCacheVersion === currentVersion) {
    return _lancDupCache;
  }

  const counts = {};
  (state.lancamentos || []).forEach(r => {
    counts[getLancamentoRecordKey(r)] = (counts[getLancamentoRecordKey(r)] || 0) + 1;
  });

  const dupKeys = new Set();
  Object.keys(counts).forEach(key => {
    if (counts[key] > 1) dupKeys.add(key);
  });

  _lancDupCache = dupKeys;
  _lancDupCacheVersion = currentVersion;
  return dupKeys;
}
window.getLancamentoDuplicateKeys = getLancamentoDuplicateKeys;

// ── Filtro "Somente duplicatas" — Lançamentos ─────────────────────────────
let _somenteDuplicatasLanc = false;

function toggleSomenteDuplicatasLanc() {
  _somenteDuplicatasLanc = !_somenteDuplicatasLanc;
  const btn = document.getElementById('btn-duplicatas-lancamentos');
  if (btn) {
    btn.classList.toggle('active', _somenteDuplicatasLanc);
    btn.title = _somenteDuplicatasLanc
      ? 'Exibindo somente duplicatas — clique para voltar'
      : 'Filtrar somente lançamentos duplicados (mesma central, data e material)';
  }
  renderLancamentos?.() || renderModule?.('lancamentos');
}
window.toggleSomenteDuplicatasLanc = toggleSomenteDuplicatasLanc;

function toggleSomenteManuais(module) {
  _somenteManuais[module] = !_somenteManuais[module];
  // Atualiza visual do botão
  const btn = document.getElementById(`btn-manuais-${module}`);
  if (btn) {
    btn.classList.toggle('active', _somenteManuais[module]);
    btn.title = _somenteManuais[module] ? 'Exibindo somente registros manuais — clique para voltar' : 'Filtrar somente registros manuais';
  }
  // Re-renderiza
  if (module === 'entradas')    renderEntradas?.() || renderModule?.('entradas');
  if (module === 'saidas')      renderSaidas?.()   || renderModule?.('saidas');
  if (module === 'lancamentos') renderLancamentos?.() || renderModule?.('lancamentos');
  if (module === 'sap')         renderSAP?.()      || renderModule?.('sap');
}
window.toggleSomenteManuais = toggleSomenteManuais;

// ── Ordenação das tabelas de módulo ──────────────────────────────────────────
const _moduleSortState = {
  entradas:    { col: null, dir: 'asc' },
  saidas:      { col: null, dir: 'asc' },
  lancamentos: { col: null, dir: 'asc' },
  sap:         { col: null, dir: 'asc' },
};

function moduleSortBy(module, col) {
  const s = _moduleSortState[module];
  if (!s) return;
  if (s.col === col) {
    s.dir = s.dir === 'asc' ? 'desc' : 'asc';
  } else {
    s.col = col;
    s.dir = 'asc';
  }
  // Atualiza visual dos headers
  const table = document.getElementById(`tb-${module}`)?.closest('table');
  if (table) {
    table.querySelectorAll('thead th[data-sort-col]').forEach(th => {
      th.classList.remove('sort-asc', 'sort-desc');
      if (th.dataset.sortCol === col)
        th.classList.add(s.dir === 'asc' ? 'sort-asc' : 'sort-desc');
    });
  }
  pages[module] = 0;
  renderModule?.(module);
}
window.moduleSortBy = moduleSortBy;

// Mesmo comparador de sempre, mas com as duas chaves (número e texto
// "aaaammdd") calculadas 1× por linha em vez de 2× por comparação (4 regex +
// parseFloat + localeCompare com options — ~11 s para ordenar 1 milhão), e
// um Intl.Collator único (localeCompare com options cria um por chamada). A
// ordem resultante é idêntica: mesmas comparações, sort estável.
// O resultado fica guardado para a paginação: "próxima página" e
// renderModule pedem o mesmo getFilteredData seguidas vezes, e cada um
// reordenava tudo de novo.
const _sortCollator = new Intl.Collator('pt-BR', { numeric: true });
const _moduleSortCache = {};
function _applyModuleSort(module, data) {
  const s = _moduleSortState[module];
  if (!s || !s.col) return data;
  const col = s.col;
  const dir = s.dir === 'asc' ? 1 : -1;
  const c = _moduleSortCache[module];
  if (c && c.data === data && c.len === data.length && c.col === col && c.dir === dir && c.versao === _dadosVersao) {
    return c.result;
  }
  const n = data.length;
  const nums = new Float64Array(n);
  const textos = new Array(n);
  const idx = new Array(n);
  for (let i = 0; i < n; i++) {
    const v = String(data[i][col] ?? '');
    // Comparação numérica para peso/custo/valor
    nums[i] = parseFloat(v.replace(/\./g,'').replace(',','.').replace(/[^\d.-]/g,''));
    // Datas dd/mm/aaaa → aaaa/mm/dd para comparação lexicográfica correta
    const p = v.split('/');
    textos[i] = p.length === 3 ? `${p[2]}${p[1]}${p[0]}` : v;
    idx[i] = i;
  }
  idx.sort((x, y) => {
    const an = nums[x], bn = nums[y];
    if (!isNaN(an) && !isNaN(bn)) return (an - bn) * dir;
    return _sortCollator.compare(textos[x], textos[y]) * dir;
  });
  const result = idx.map(i => data[i]);
  _moduleSortCache[module] = { data, len: n, col, dir, versao: _dadosVersao, result };
  return result;
}

// ── Cache de índices que passam os filtros de coluna ─────────────────────
// Pre-computa quais registros passam nos colFilters ativos, evitando
// recomputar a cada render. Invalidado ao mudar colFilters ou dados.
const _colFilterPassCache = {};

function _invalidateColFilterPassCache(module) {
  delete _colFilterPassCache[module];
}

// Normaliza cada valor bruto DISTINTO uma vez só: normalizeText (NFD + regex)
// por registro custava segundos em 1,5 M de Saídas / 3 M de SAP. Os valores
// repetem muito (central, material, data), então o memo resolve quase tudo.
// Atalho: texto já em ASCII maiúsculo, sem espaço sobrando (OS, NF,
// documento, datas, números) sai igual de normalizeText — pula o NFD.
const _CF_JA_NORMAL = /^[!-`{-~]+(?: [!-`{-~]+)*$/;
function _cfNorm(v) {
  const s = String(v ?? '—');
  return _CF_JA_NORMAL.test(s) ? s : normalizeText(s);
}
// Set sem o hash de texto do V8: na página do app (GBs de heap) o V8 levou
// ~7 µs pra calcular o hash de cada texto novo — Set/Map de 1,5 M OS/documentos
// únicos travava 15–21 s. FNV-1a via charCodeAt faz o mesmo em < 1 s. Texto cuja
// vaga já é de outro texto (colisão do FNV) e não-texto vão pro Set comum.
function _cfHash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h;
}
function _cfConjunto() {
  const vagas = new Map(), resto = new Set();
  return {
    has(k) {
      if (typeof k === 'string') {
        const c = vagas.get(_cfHash(k));
        if (c === k) return true;
        if (c === undefined) return false; // não consultar o resto: o has() dele calcula o hash do V8
      }
      return resto.has(k);
    },
    add(k) { // true se era novo
      if (typeof k === 'string') {
        const h = _cfHash(k), c = vagas.get(h);
        if (c === undefined) { vagas.set(h, k); return true; }
        if (c === k) return false;
      }
      if (resto.has(k)) return false;
      resto.add(k); return true;
    },
  };
}
// Valores distintos na ordem da 1ª ocorrência (igual a [...new Set(lista)]).
function _cfUnicos(lista) {
  const c = _cfConjunto();
  return lista.filter(v => c.add(v));
}

// Mesma regra de recordPassesColFiltersExcept, montada uma vez por varredura
// em vez de normalizar célula por célula.
function _colFilterPredicate(module, excludeColIdx = null) {
  const cf = colFilters[module], meta = colFilterMeta[module];
  if (!cf || !meta) return null;
  const testes = [];
  for (const [colIdx, activeSet] of Object.entries(cf)) {
    if (excludeColIdx !== null && Number(colIdx) === Number(excludeColIdx)) continue;
    if (!activeSet || !activeSet.size) continue;
    const field = meta.fields[Number(colIdx)];
    if (!field) continue;
    const ativos = _cfConjunto();
    for (const a of activeSet) ativos.add(a);
    // Texto já normal (OS, NF, documento — milhões de únicos) vai direto, sem
    // memo nem hash do V8. O resto (central, material: poucos distintos e com
    // acento) passa pelo memo valor bruto → passa.
    const memo = new Map();
    const passa = v => {
      if (typeof v === 'string' && _CF_JA_NORMAL.test(v)) return ativos.has(v);
      let p = memo.get(v);
      if (p === undefined) { p = ativos.has(_cfNorm(v)); memo.set(v, p); }
      return p;
    };
    testes.push(typeof field === 'function' ? r => passa(field(r)) : r => passa(r[field]));
  }
  if (!testes.length) return null;
  return r => { for (let i = 0; i < testes.length; i++) if (!testes[i](r)) return false; return true; };
}

function getFilteredData(module) {
  const textFiltered = _getModuleTextFilteredData(module);
  // Apply column filters
  let result;
  const passa = _colFilterPredicate(module);
  if (passa) {
    result = textFiltered.filter(passa);
  } else {
    result = textFiltered;
  }
  // Aplica ordenação por coluna se ativa
  return _applyModuleSort(module, result);
}

// Cache do último getFilteredData(module) resolvido por pageSlice — a
// seleção em massa (toggleSelecaoRegistro/atualizarBarraLote, dashboard.js)
// lê daqui em vez de recalcular filtro+sort a cada clique de checkbox.
// Sem isso, com ordenação ativa numa tabela grande, cada clique custava um
// re-sort completo (O(n log n), ~500ms em 50 mil linhas) — 2x por clique,
// já que os dois pontos de leitura chamavam getFilteredData direto.
const _lastFiltered = {};

function pageSlice(module) {
  const data = getFilteredData(module);
  _lastFiltered[module] = data;
  const page = module === 'custosSap' ? currentPageCustosSap : pages[module];
  const totalPages = Math.max(1, Math.ceil(data.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(page, 0), totalPages - 1);
  if (module === 'custosSap') currentPageCustosSap = safePage;
  else pages[module] = safePage;
  return data.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
}

function getListFilteredData(scope) {
  let data;
  if (scope === 'dashboard') {
    const feed = [
      ...state.entradas.map(r => ({ modulo: 'Entrada', material: r.material, central: r.centralDestino || r.centralCompra, valor: money(r.valorTotal), data: r.createdAt || 0, status: 'badge-green' })),
      ...state.saidas.map(r => ({ modulo: 'Saída', material: r.material, central: r.central, valor: money(r.valorTotal), data: r.createdAt || 0, status: 'badge-red' })),
      ...state.lancamentos.map(r => ({ modulo: 'Lançamento', material: r.material, central: r.central, valor: `${num(r.peso)} KG`, data: r.createdAt || 0, status: 'badge-amber' })),
      ...state.sap.map(r => ({ modulo: 'SAP', material: r.material, central: r.central, valor: money(r.valorTotal), data: r.createdAt || 0, status: 'badge-blue' })),
      ...state.custosSap.map(r => ({ modulo: 'Custos SAP', material: r.material, central: r.central, valor: money(r.valorTotal), data: r.createdAt || 0, status: 'badge-purple' }))
    ].sort((a, b) => (b.data || 0) - (a.data || 0));
    // Feed do dashboard é recriado a cada chamada — não tem scope fixo para indexar
    data = filterRecords(feed, listFilters.dashboard, getSearchableFields('dashboard'));
  } else {
    data = _getScopeTextFilteredData(scope);
  }
  // Apply column filters usando recordPassesColFilters (O(colunas) por registro — ok)
  // O cache _colFilterPassCache não é aplicado aqui pois o data já é pré-filtrado por texto,
  // tornando-o pequeno o suficiente para a varredura linear ser rápida.
  const passa = _colFilterPredicate(scope);
  if (passa) data = data.filter(passa);
  return data;
}

function getListPageData(scope) {
  const data = getListFilteredData(scope);
  const page = Math.max(0, listPages[scope] || 0);
  const totalPages = Math.max(1, Math.ceil(data.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  listPages[scope] = safePage;
  return {
    data,
    page: safePage,
    totalPages,
    pageData: data.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)
  };
}

function updateListPageInfo(scope) {
  const { data, page, totalPages } = getListPageData(scope);
  const el = document.getElementById('pi-' + scope);
  if (!el) return;
  el.textContent = data.length === 0
    ? '0 registros'
    : `${Math.min(page * PAGE_SIZE + 1, data.length)}-${Math.min((page + 1) * PAGE_SIZE, data.length)} de ${data.length} registros (pág. ${page + 1}/${totalPages})`;
}

function renderScope(scope) {
  if (scope in pages || scope === 'custosSap') return renderModule(scope);

  if (scope === 'imports') return renderImports();
  if (scope === 'configs') return renderConfigs();
  if (scope === 'filiais') return renderFiliais();
  if (scope === 'materiais') return renderMateriais();
  if (scope === 'acoesRelatorio') return renderAcoesRelatorio();
}

function irParaPagina(module, page) {
  if (module in pages) {
    pages[module] = Math.max(0, page);
    renderModule(module);
    return;
  }
  if (module in listPages) {
    listPages[module] = Math.max(0, page);
    renderScope(module);
  }
}

function paginaAnterior(module) {
  if (module in pages) {
    pages[module] = Math.max(0, pages[module] - 1);
    renderModule(module);
    return;
  }
  if (module in listPages) {
    listPages[module] = Math.max(0, listPages[module] - 1);
    renderScope(module);
  }
}

function proximaPagina(module) {
  if (module in pages) {
    const total = Math.ceil(getFilteredData(module).length / PAGE_SIZE);
    if (pages[module] < Math.max(total - 1, 0)) pages[module]++;
    renderModule(module);
    return;
  }
  if (module in listPages) {
    const total = Math.ceil(getListFilteredData(module).length / PAGE_SIZE);
    if (listPages[module] < Math.max(total - 1, 0)) listPages[module]++;
    renderScope(module);
  }
}

function irParaUltima(module) {
  if (module in pages) {
    pages[module] = Math.max(Math.ceil(getFilteredData(module).length / PAGE_SIZE) - 1, 0);
    renderModule(module);
    return;
  }
  if (module in listPages) {
    listPages[module] = Math.max(Math.ceil(getListFilteredData(module).length / PAGE_SIZE) - 1, 0);
    renderScope(module);
  }
}

function primeiraPaginaCustosSap() { currentPageCustosSap = 0; renderCustosSap(); }
function paginaAnteriorCustosSap() { currentPageCustosSap = Math.max(0, currentPageCustosSap - 1); renderCustosSap(); }
function proximaPaginaCustosSap() {
  const total = Math.ceil(getFilteredData('custosSap').length / PAGE_SIZE);
  currentPageCustosSap = Math.min(Math.max(total - 1, 0), currentPageCustosSap + 1);
  renderCustosSap();
}
function ultimaPaginaCustosSap() {
  currentPageCustosSap = Math.max(Math.ceil(getFilteredData('custosSap').length / PAGE_SIZE) - 1, 0);
  renderCustosSap();
}

// ═══════════════════════════════════════════════════════════
// COLUMN FILTER ENGINE — estilo Excel/Google Sheets
// ═══════════════════════════════════════════════════════════

// colFilters[module] = { colIndex: Set<string> }
// An empty Set or missing entry = no filter on that column
const colFilters = {};

// Map each module to its tbody id and the data-field for each column index
// (same order as the thead <th> elements)
const colFilterMeta = {
  entradas:    { tbodyId: 'tb-entradas',    fields: [null,'centralCompra','centralDestino','nf','dtEmissao','dtDescarga','fornecedor','categoria','material','peso','um','custo','valorTotal',null] },
  saidas:      { tbodyId: 'tb-saidas',      fields: [null,'central','dtEmissao','os','contrato','categoria','fornecedor','material','peso','um','custo','valorTotal',null] },
  lancamentos: { tbodyId: 'tb-lancamentos', fields: [null,'central','dtLanc','fornecedor','categoria','material','peso','um','custo','valorTotal',null] },
  sap:         { tbodyId: 'tb-sap',         fields: [null,'usuario','movimento','ref','pedido','documento','central','deposito','dtDoc','dtLanc','dtReg','material','peso','um','custoUnit','valorTotal',null] },
  // Coluna 0 (Material) é calculada, não existe como campo do registro —
  // resolvida por _custosSapResolveMaterial (dashboard.js, carrega depois
  // deste arquivo; daqui o wrapper com typeof em vez de referência direta).
  custosSap:   { tbodyId: 'tb-custos-sap',  fields: [null, r => (typeof _custosSapResolveMaterial === 'function' ? _custosSapResolveMaterial(r) : ''),'material','central','ano','mes','estoqueTotal','valorTotal','custo',null] },
  imports:     { tbodyId: 'tb-imports',     fields: ['arquivo','modulo','registros','dataHora','status',null] },
  configs:     { tbodyId: 'tb-configs',     fields: ['key','value','desc','created',null] },
  filiais:     { tbodyId: 'tb-filiais',     fields: [null,'origem','alias','cnpj','uf','regional',null,'created',null] },
  materiais:   { tbodyId: 'tb-materiais',   fields: [null,'origem','alias','codSap','categoria',null,'created',null] },
};

// Returns true if a record passes ALL active column filters for a module
function recordPassesColFilters(module, record) {
  return recordPassesColFiltersExcept(module, record, null);
}

// Um "field" de colFilterMeta normalmente é o nome de uma propriedade do
// registro — mas pode ser uma função (record) => valor, pra colunas
// calculadas na hora do render (ex: Grupo SAP resolvido em Custos SAP, que
// não existe como campo próprio no registro).
function _colFilterFieldValue(field, record) {
  return typeof field === 'function' ? field(record) : record[field];
}

// Returns true if a record passes all active column filters for a module,
// exceto o da própria coluna informada em excludeColIdx (usado para montar
// as opções do dropdown daquela coluna sem que ela filtre a si mesma)
function recordPassesColFiltersExcept(module, record, excludeColIdx) {
  const cf = colFilters[module];
  if (!cf) return true;
  const meta = colFilterMeta[module];
  if (!meta) return true;
  for (const [colIdx, activeSet] of Object.entries(cf)) {
    if (excludeColIdx !== null && Number(colIdx) === Number(excludeColIdx)) continue;
    if (!activeSet || !activeSet.size) continue;
    const field = meta.fields[Number(colIdx)];
    if (!field) continue;
    const cellVal = normalizeText(String(_colFilterFieldValue(field, record) ?? '—'));
    if (!activeSet.has(cellVal)) return false;
  }
  return true;
}

// Reaproveita a lógica de filtro de TEXTO/BUSCA (+ toggles "somente manuais"
// / "somente duplicatas") de getFilteredData, sem aplicar os colFilters —
// usado como base para montar as opções dos dropdowns de coluna, já que a
// regra é: se o registro nem passa no filtro de texto ativo, o valor dele
// não deve aparecer como opção em NENHUM dropdown.
function _getModuleTextFilteredData(module) {
  let data = state[module] || [];
  if (_somenteManuais[module]) data = data.filter(r => r.fonte === 'manual' || r.editado);
  if (module === 'sap' && _somenteDuplicatas) {
    const { cancelled, real } = getSapDuplicateKeys();
    data = data.filter(r => { const k = getSapRecordKey(r); return cancelled.has(k) || real.has(k); });
  }
  if (module === 'lancamentos' && _somenteDuplicatasLanc) {
    const dupKeys = getLancamentoDuplicateKeys();
    data = data.filter(r => dupKeys.has(getLancamentoRecordKey(r)));
  }
  if (module === 'sap' && _somente861862) {
    const keys = getSap861862DuplicateKeys();
    data = data.filter(r => keys.has(getSapRecordKey(r)));
  }
  const f = module === 'custosSap' ? filtroCustosSap : filters[module];
  return filterRecords(data, f, getSearchableFields(module), module);
}

// Mesma ideia de _getModuleTextFilteredData, mas para os "scopes" de lista
// (imports, configs, filiais, materiais), que usam listFilters em vez de
// filters/filtroCustosSap.
function _getScopeTextFilteredData(scope) {
  if (scope === 'imports') {
    return filterRecords(
      state.imports.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      listFilters.imports,
      getSearchableFields('imports'),
      'imports'
    );
  }
  return filterRecords(state[scope] || [], listFilters[scope], getSearchableFields(scope), scope);
}

const _COLFILTER_LIST_SCOPES = ['imports', 'configs', 'filiais', 'materiais'];

// Collect unique display values for a column, considerando QUALQUER outro
// filtro já aplicado na tabela — texto/busca, "somente manuais", "somente
// duplicatas" e os demais dropdowns de coluna (exceto o da própria coluna).
// Regra: se um registro não passa em algum desses filtros, o valor dele não
// deve aparecer como opção em nenhum dropdown, mesmo que "exista" na base.
function getColUniqueValues(module, colIdx) {
  const meta = colFilterMeta[module];
  if (!meta) return [];
  const field = meta.fields[colIdx];
  if (!field) return [];

  // meta.fonte: tabelas fora do state (ex.: Cobranças) entregam a própria
  // base já com os filtros de texto/barra aplicados.
  const baseData = meta.fonte ? meta.fonte()
    : _COLFILTER_LIST_SCOPES.includes(module)
    ? _getScopeTextFilteredData(module)
    : _getModuleTextFilteredData(module);

  const passa = _colFilterPredicate(module, colIdx);

  // Junta os valores brutos distintos e só depois normaliza (ver _cfConjunto).
  const valores = [];
  for (let i = 0; i < baseData.length; i++) {
    const r = baseData[i];
    if (!passa || passa(r)) valores.push(_colFilterFieldValue(field, r));
  }
  const brutos = _cfUnicos(valores);
  const norm = brutos.map(_cfNorm);
  // Nada mudou na normalização (OS, NF, documento): já são distintos.
  const vals = norm.some((n, i) => n !== brutos[i]) ? _cfUnicos(norm) : norm;
  // ponytail: acima de 20 mil valores (OS, NF, documento) ordena por código de
  // caractere — os valores já vêm sem acento e em maiúsculas, então a ordem
  // quase não muda e o Collator levaria segundos em 1,5 M valores.
  if (vals.length > 20000) return vals.sort();
  return vals.sort(new Intl.Collator('pt-BR').compare);
}

// Initialise colFilters for a module if needed
function ensureColFilters(module) {
  if (!colFilters[module]) colFilters[module] = {};
}

// Check if a column has any active filter
function colHasFilter(module, colIdx) {
  const cf = colFilters[module];
  return cf && cf[colIdx] && cf[colIdx].size > 0;
}

// Check if module has ANY active column filter
function moduleHasColFilter(module) {
  const cf = colFilters[module];
  if (!cf) return false;
  return Object.values(cf).some(s => s && s.size > 0);
}

// ── Popover state ──────────────────────────────────────────
let _cfPopover      = null;   // current open popover element
let _cfModule       = null;
let _cfColIdx       = null;
let _cfSearchQuery  = '';
// Seleções acumuladas na sessão atual do popover — independente do que está
// visível na lista filtrada pela busca, para não perder marcações ao
// pesquisar por outro valor (ver refreshColFilterList/applyColFilter).
let _cfPendingChecked = new Set();
// Valores do dropdown aberto — calculados uma vez ao abrir; a busca só filtra.
let _cfAllVals = [];
// Acima disso a lista desenha só os primeiros (coluna de OS/NF/documento tem
// 1 valor por registro: 1,5 M caixas travavam a aba por minutos).
const CF_MAX_LINHAS = 500;

function _cfFiltrados() {
  const q = normalizeText(_cfSearchQuery);
  return q ? _cfAllVals.filter(v => v.includes(q)) : _cfAllVals;
}

function _cfLinhasHtml(filtered, activeSet) {
  if (!filtered.length) return `<div class="cf-empty">Nenhum valor encontrado</div>`;
  const rows = filtered.slice(0, CF_MAX_LINHAS).map(v => {
    const checked = activeSet.has(v) ? 'checked' : '';
    const label = v === '' || v === '—' ? '<em style="opacity:.5">vazio</em>' : escapeHtml(v);
    return `<label class="cf-row">
      <input type="checkbox" class="cf-check" value="${escapeHtml(v)}" ${checked}>
      <span class="cf-label">${label}</span>
    </label>`;
  }).join('');
  const mais = filtered.length > CF_MAX_LINHAS
    ? `<div class="cf-empty">Mostrando ${CF_MAX_LINHAS} de ${filtered.length.toLocaleString('pt-BR')} — use a busca para achar os demais</div>` : '';
  return rows + mais;
}

function openColFilterPopover(thEl, module, colIdx) {
  closeColFilterPopover();
  _cfModule  = module;
  _cfColIdx  = colIdx;
  _cfSearchQuery = '';

  ensureColFilters(module);
  const activeSet = colFilters[module][colIdx] || new Set();
  _cfPendingChecked = new Set(activeSet);
  _cfAllVals = getColUniqueValues(module, colIdx);
  const allVals = _cfAllVals;

  if (!allVals.length) return;

  const pop = document.createElement('div');
  pop.className = 'cf-popover';
  pop.setAttribute('role', 'dialog');
  pop.innerHTML = buildColFilterHTML(allVals, _cfPendingChecked, '');
  document.body.appendChild(pop);
  _cfPopover = pop;

  positionColFilterPopover(thEl, pop);

  pop.querySelector('.cf-search')?.focus();
  pop.addEventListener('mousedown', e => e.stopPropagation());
}

function buildColFilterHTML(allVals, activeSet, query) {
  const q = normalizeText(query);
  const filtered = q ? allVals.filter(v => v.includes(q)) : allVals;
  const allChecked = filtered.length > 0 && filtered.every(v => activeSet.has(v));
  const someChecked = filtered.some(v => activeSet.has(v));

  return `
    <div class="cf-header">
      <div class="cf-search-wrap">
        <i class="ti ti-search" style="font-size:12px;color:var(--text3)"></i>
        <input class="cf-search" type="text" placeholder="Buscar valores…" value="${escapeHtml(query)}" autocomplete="off">
      </div>
    </div>
    <label class="cf-row cf-select-all" style="border-bottom:1px solid var(--border);margin-bottom:4px;padding-bottom:6px">
      <input type="checkbox" class="cf-check-all" data-indeterminate="${someChecked && !allChecked}" ${allChecked ? 'checked' : ''}>
      <span class="cf-label" style="font-weight:600">Selecionar tudo</span>
    </label>
    <div class="cf-list">${_cfLinhasHtml(filtered, activeSet)}</div>
    <div class="cf-footer">
      <button class="btn cf-btn-clear" data-cf-action="clear">Limpar</button>
      <button class="btn btn-primary cf-btn-apply" data-cf-action="apply">Aplicar</button>
    </div>`;
}

function positionColFilterPopover(thEl, pop) {
  const rect = thEl.getBoundingClientRect();
  const popW = 240;
  const popH = 340;

  let left = rect.left;
  if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
  left = Math.max(4, left);

  let top = rect.bottom + 4;
  if (top + popH > window.innerHeight - 8) top = rect.top - popH - 4;
  top = Math.max(4, top);

  pop.style.left = left + 'px';
  pop.style.top  = top  + 'px';
  pop.style.width = popW + 'px';

  // Wire up events
  const searchEl = pop.querySelector('.cf-search');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      _cfSearchQuery = searchEl.value;
      refreshColFilterList();
    });
  }

  const checkAll = pop.querySelector('.cf-check-all');
  if (checkAll) {
    checkAll.indeterminate = checkAll.dataset.indeterminate === 'true';
    // Marca/desmarca TODOS os valores que batem com a busca, inclusive os que
    // não foram desenhados (ver CF_MAX_LINHAS).
    checkAll.addEventListener('change', () => {
      for (const v of _cfFiltrados()) {
        if (checkAll.checked) _cfPendingChecked.add(v);
        else _cfPendingChecked.delete(v);
      }
      pop.querySelectorAll('.cf-check').forEach(c => { c.checked = checkAll.checked; });
    });
  }

  // Delegado: toggling .checked via JS (select-all acima) não dispara
  // 'change', então essa marcação individual cobre o clique manual do
  // usuário em cada checkbox da lista.
  pop.addEventListener('change', e => {
    const cb = e.target.closest('.cf-check');
    if (!cb) return;
    if (cb.checked) _cfPendingChecked.add(cb.value);
    else _cfPendingChecked.delete(cb.value);
  });

  pop.querySelector('[data-cf-action="apply"]')?.addEventListener('click', e => {
    e.stopPropagation();
    applyColFilter();
  });
  pop.querySelector('[data-cf-action="clear"]')?.addEventListener('click', e => {
    e.stopPropagation();
    clearColFilter();
  });
}

function refreshColFilterList() {
  if (!_cfPopover || _cfModule === null || _cfColIdx === null) return;
  ensureColFilters(_cfModule);

  const filtered = _cfFiltrados();
  const allChecked = filtered.length > 0 && filtered.every(v => _cfPendingChecked.has(v));
  const someChecked = filtered.some(v => _cfPendingChecked.has(v));

  const list = _cfPopover.querySelector('.cf-list');
  const checkAll = _cfPopover.querySelector('.cf-check-all');
  if (checkAll) {
    checkAll.checked = allChecked;
    checkAll.indeterminate = !allChecked && someChecked;
  }

  if (list) list.innerHTML = _cfLinhasHtml(filtered, _cfPendingChecked);
}

function applyColFilter() {
  if (!_cfPopover || _cfModule === null || _cfColIdx === null) return;
  ensureColFilters(_cfModule);

  colFilters[_cfModule][_cfColIdx] = new Set(_cfPendingChecked);

  // Capture before closeColFilterPopover() nulls them
  const module = _cfModule;
  const colIdx = _cfColIdx;

  closeColFilterPopover();
  _invalidateColFilterPassCache(module);
  resetPageForModule(module);
  renderModuleByName(module);
  updateAllColFilterIcons(module);
}

function clearColFilter() {
  if (_cfModule === null || _cfColIdx === null) return;
  ensureColFilters(_cfModule);
  colFilters[_cfModule][_cfColIdx] = new Set();

  // Capture before closeColFilterPopover() nulls them
  const module = _cfModule;

  closeColFilterPopover();
  _invalidateColFilterPassCache(module);
  resetPageForModule(module);
  renderModuleByName(module);
  updateAllColFilterIcons(module);
}

function clearAllColFilters(module) {
  colFilters[module] = {};
  _invalidateColFilterPassCache(module);
  resetPageForModule(module);
  renderModuleByName(module);
  updateAllColFilterIcons(module);
}

function closeColFilterPopover() {
  if (_cfPopover) {
    _cfPopover.remove();
    _cfPopover = null;
  }
  _cfModule = null;
  _cfColIdx = null;
  _cfSearchQuery = '';
  _cfPendingChecked = new Set();
  _cfAllVals = [];
}

function resetPageForModule(module) {
  if (module in pages) pages[module] = 0;
  else if (module in listPages) listPages[module] = 0;
  else if (module === 'custosSap') currentPageCustosSap = 0;
}

function renderModuleByName(module) {
  if (colFilterMeta[module]?.render) return colFilterMeta[module].render();   // ver meta.fonte
  const map = {
    entradas: renderEntradas,
    saidas: renderSaidas,
    lancamentos: renderLancamentos,
    sap: renderSAP,
    custosSap: renderCustosSap,
    imports: renderImports,
    configs: renderConfigs,
    filiais: renderFiliais,
    materiais: renderMateriais,
  };
  if (map[module]) map[module]();
}

// Update filter icon indicators on all ths of a table
function updateAllColFilterIcons(module) {
  const meta = colFilterMeta[module];
  if (!meta) return;
  const tbody = document.getElementById(meta.tbodyId);
  if (!tbody) return;
  const table = tbody.closest('table');
  if (!table) return;
  const ths = table.querySelectorAll('thead th');
  ths.forEach((th, idx) => {
    const btn = th.querySelector('.cf-btn');
    if (!btn) return;
    const active = colHasFilter(module, idx);
    btn.classList.toggle('cf-btn--active', active);
    btn.title = active ? 'Filtro ativo — clique para editar' : 'Filtrar coluna';
  });
  // Show/hide "clear all" badge
  const card = tbody.closest('.table-card');
  if (card) {
    let badge = card.querySelector('.cf-active-badge');
    if (moduleHasColFilter(module)) {
      if (!badge) {
        badge = document.createElement('button');
        badge.className = 'cf-active-badge';
        badge.innerHTML = '<i class="ti ti-filter-off"></i> Limpar filtros';
        badge.onclick = () => clearAllColFilters(module);
        // BUG REAL (04/08): .cf-active-badge tem margin-left:auto pra ficar
        // colado à direita DENTRO da toolbar — inserido direto no
        // .table-header (que já é space-between entre título e toolbar),
        // esse auto-margin consumia todo o espaço livre do cabeçalho antes
        // do badge, empurrando título+toolbar juntos pra esquerda. Insere
        // na toolbar (onde o margin-left:auto faz o que a regra prevê).
        const toolbar = card.querySelector('.table-toolbar') || card.querySelector('.table-header');
        if (toolbar) toolbar.appendChild(badge);
      }
    } else {
      badge?.remove();
    }
  }
}

// Inject filter buttons into all <th> of a table after render
function injectColFilterButtons(table, module) {
  if (!table || !module) return;
  const meta = colFilterMeta[module];
  if (!meta) return;
  const ths = table.querySelectorAll('thead th');
  ths.forEach((th, idx) => {
    if (meta.fields[idx] === null) return; // action column
    if (th.querySelector('.cf-btn')) return; // already injected
    const btn = document.createElement('button');
    btn.className = 'cf-btn';
    btn.innerHTML = '<i class="ti ti-filter"></i>';
    btn.title = 'Filtrar coluna';
    btn.setAttribute('aria-label', 'Filtrar coluna');
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (_cfPopover && _cfModule === module && _cfColIdx === idx) {
        closeColFilterPopover();
        return;
      }
      openColFilterPopover(th, module, idx);
    });
    if (colHasFilter(module, idx)) btn.classList.add('cf-btn--active');
    th.appendChild(btn);
  });
}

// Escapa os 5 caracteres que têm significado em HTML. As duas aspas são
// obrigatórias: sem elas, qualquer valor interpolado dentro de um atributo
// (title="...", data-x='...') consegue fechar o atributo e injetar outro.
//
// ATENÇÃO — isto NÃO torna seguro interpolar dado em handler inline
// (onclick="fn('${...}')"). Naquele contexto o navegador decodifica a
// entidade ANTES do motor de JS ler o atributo, então &#39; volta a ser
// aspa e a injeção reabre. Em handler inline, passe o dado por data-* e
// leia com this.dataset — ver o render da tabela em admin.js.
function escapeHtml(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// ── NATUREZA DO MOVIMENTO SAP — ENTRADAS / SAÍDAS / AJUSTES ──────────────
// Decisão do Hugo (27/08/2026). Antes o rateio era pelo SINAL do peso:
// positivo → Entradas, negativo → Saídas (ver buildSnapshot). Isso mistura
// NATUREZA com DIREÇÃO — um 862 (transferência saindo), um 102 (estorno de
// compra) e um Y11 negativo caíam todos na mesma coluna vermelha, apesar de
// serem três coisas completamente diferentes para o analista.
//
// Passa a ratear pelo CÓDIGO, em três baldes:
//   ENTRADAS — compra/recebimento e transferência entre centros. Inclui os
//              estornos (102, 802, 863/864) e o lado NEGATIVO da
//              transferência (862, 303): o valor tem que SAIR da coluna de
//              Entradas, então entra ali como negativo e se anula com o
//              positivo que o originou. Por isso a coluna é LÍQUIDA e pode
//              ficar negativa (central que só transferiu para fora).
//   SAÍDAS   — consumo (201) e seu estorno (202).
//   AJUSTES  — fechamento mensal (Y11/Y12), sucateamento (551/552) e
//              transferência entre materiais/depósitos (309/310, 311/312).
//
// AJUSTES é também o balde de FALLBACK: qualquer código fora das listas cai
// aqui (ver classificarMovSap). Sem isso, um código novo do SAP — ou um
// campo em branco — sumiria das três colunas e o Est. Teórico deixaria de
// fechar em silêncio. Com o fallback, esquecer um código vira imprecisão
// VISÍVEL (badge "não classificado", ver movNaoClassificado) em vez de bug
// de fechamento.
//
// A soma dos três baldes é idêntica à soma antiga (ENT+SAÍ por sinal) — é
// reparticionamento puro, o Est. Teórico e a Variação não mudam.
const MOV_NAT_ENTRADA = new Set(['101','102','801','802','861','862','863','864','301','302','303','304','305','306']);
const MOV_NAT_SAIDA   = new Set(['201','202']);
const MOV_NAT_AJUSTE  = new Set(['Y11','Y12','551','552','309','310','311','312']);

// 'ent' | 'sai' | 'aju' — recebe o código JÁ normalizado (normMov).
function classificarMovSap(cod) {
  if (MOV_NAT_ENTRADA.has(cod)) return 'ent';
  if (MOV_NAT_SAIDA.has(cod))   return 'sai';
  return 'aju';
}

// true quando o código caiu em AJUSTES por FALLBACK (não está em lista
// nenhuma) — usado para marcar o badge no modal de Movimentações.
function movNaoClassificado(cod) {
  return !MOV_NAT_ENTRADA.has(cod) && !MOV_NAT_SAIDA.has(cod) && !MOV_NAT_AJUSTE.has(cod);
}

// Reparte um conjunto de registros SAP nos três baldes, já com os totais
// (peso COM sinal — a coluna é líquida). Registros de peso 0 são ignorados,
// como sempre foram em buildSnapshot. A ordenação de cada balde é por |peso|
// decrescente: agora que um balde tem os dois sinais, ordenar pelo valor cru
// jogaria os estornos grandes para o fim da lista.
function repartirSapPorNatureza(sap) {
  const rec = { ent: [], sai: [], aju: [] };
  const tot = { ent: 0,  sai: 0,  aju: 0  };
  (sap || []).forEach(s => {
    const p = num(s.peso);
    if (!p) return;
    const nat = classificarMovSap(normMov(s.movimento));
    rec[nat].push(s);
    tot[nat] += p;
  });
  Object.values(rec).forEach(arr => arr.sort((a, b) => Math.abs(num(b.peso)) - Math.abs(num(a.peso))));
  return { entRecords: rec.ent, saiRecords: rec.sai, ajuRecords: rec.aju,
           totalEnt: tot.ent,   totalSai: tot.sai,   totalAju: tot.aju };
}

// ── Badge colorido por código de MOVIMENTO ───────────────────────────────
// Usado no modal "Movimentações SAP" (openBreakdownModal): cada código tem
// sempre a mesma cor em qualquer lugar do sistema, pra o usuário bater o
// olho e já reconhecer o código sem precisar ler o resumo toda vez.
// ── ATRIBUIÇÃO DE COR (revisão do Hugo, 27/08/2026) ──────────────────────
// O esquema anterior fixava só 101/801/201 e jogava TODO o resto num pool de
// apenas 2 cores (purple/amber) escolhidas por hash. Com 20+ códigos em 2
// cores, colisão não era acidente e sim regra: 862 e 864 saíam idênticos,
// que é exatamente o par que o analista mais precisa distinguir (uma
// transferência e o estorno dela).
//
// O esquema agora tem DOIS eixos, e é isso que torna os códigos distintos
// "logicamente" e não por sorte de hash:
//
//   MATIZ    = família da operação  (101/102 verde, 801/802 teal, …)
//   VARIANTE = normal x estorno     (sólido x contorno, .mv-badge-estorno)
//
// Ou seja: 862 e 864 continuam roxos — são a mesma operação — mas 864 vem
// em CONTORNO por ser o estorno. Distingue à primeira vista e ainda informa
// o parentesco entre os dois, coisa que duas cores aleatórias não fariam.
//
// A paleta tem 7 matizes utilizáveis (--gold é reservado ao status "Ajuste
// Sistêmico" do DAI, ver tokens.css). 7 matizes x 2 variantes = 14 badges
// distinguíveis — exatamente o tamanho do maior balde (ENTRADAS tem 14
// códigos), então DENTRO DE CADA BALDE não existe cor repetida.
//
// Matiz SE REPETE entre baldes diferentes de propósito (ex.: vermelho é
// 305/306 em ENTRADAS, 201/202 em SAÍDAS e 551/552 em AJUSTES): cada modal
// e cada coluna mostra um balde só, então esses códigos nunca aparecem lado
// a lado. Cada código continua com UMA cor fixa em todo o sistema.
//
// A matiz identifica QUAL código é — não a direção do valor. Quem mostra
// direção é o número ao lado, que já sai verde/vermelho pelo sinal (ver
// movValorCor). Por isso não estranhe um 305 vermelho dentro de Entradas.
const MOV_BADGE_CLASS = {
  // ── ENTRADAS ──
  '101': 'mv-badge-green',  '102': 'mv-badge-green mv-badge-estorno',   // compra/recebimento
  '801': 'mv-badge-teal',   '802': 'mv-badge-teal mv-badge-estorno',    // entrada especial
  // Transferência entre centros: 861 (recebe) e 862 (envia) são os DOIS
  // LADOS, não um o estorno do outro — por isso matizes diferentes. Quem
  // estorna é o +2: 863 estorna 861 e 864 estorna 862 (confirmado pelo
  // Hugo, 27/08/2026). Não inverter esse par ao mexer aqui.
  '861': 'mv-badge-blue',   '863': 'mv-badge-blue mv-badge-estorno',
  '862': 'mv-badge-purple', '864': 'mv-badge-purple mv-badge-estorno',
  '301': 'mv-badge-amber',  '302': 'mv-badge-amber mv-badge-estorno',   // transf. entre centros, 1 passo
  '303': 'mv-badge-orange', '304': 'mv-badge-orange mv-badge-estorno',  // transf. 2 passos — retirada
  '305': 'mv-badge-red',    '306': 'mv-badge-red mv-badge-estorno',     // transf. 2 passos — colocação
  // ── SAÍDAS ──
  '201': 'mv-badge-red',    '202': 'mv-badge-red mv-badge-estorno',     // consumo
  // ── AJUSTES ──
  'Y11': 'mv-badge-purple', 'Y12': 'mv-badge-purple mv-badge-estorno',  // fechamento mensal
  '551': 'mv-badge-red',    '552': 'mv-badge-red mv-badge-estorno',     // sucateamento
  '309': 'mv-badge-teal',   '310': 'mv-badge-teal mv-badge-estorno',    // transf. entre materiais
  '311': 'mv-badge-blue',   '312': 'mv-badge-blue mv-badge-estorno',    // transf. entre depósitos
};

// Código NOVO/desconhecido nunca colide com os de cima porque não disputa a
// mesma paleta: sai em CINZA TRACEJADO, que nenhum código mapeado usa. É a
// contrapartida visual do balde de fallback (ver classificarMovSap) e do
// ícone "?" no chip — o código aparece marcado como "ainda não classificado"
// em vez de se disfarçar de categoria conhecida. Ao mapeá-lo aqui, ele
// ganha matiz e some do cinza.
const MOV_BADGE_NAO_MAPEADO = 'mv-badge-slate';

function movBadgeClass(cod) {
  // normMov e não só trim(): o mapa é indexado pelo código normalizado, e
  // sem isso um " 0101 " vindo cru do SAP cairia no cinza de não-mapeado.
  return MOV_BADGE_CLASS[normMov(cod)] || MOV_BADGE_NAO_MAPEADO;
}
function movBadgeHtml(cod, size) {
  const sizeClass = size === 'sm' ? ' mv-badge-sm' : '';
  return `<span class="mv-badge ${movBadgeClass(cod)}${sizeClass}">${escapeHtml(cod || '—')}</span>`;
}
// Chip do resumo "Movimentos considerados" do modal de Movimentações — é um
// BOTÃO de filtro: clicar liga/desliga o código na tabela abaixo (ver
// openBreakdownModal). Multi-seleção de propósito: ver 861+862 juntos é a
// leitura natural dos dois lados de uma transferência.
function movSummaryChipHtml(cod, count, ativo = false) {
  // Código fora das três listas de natureza caiu em AJUSTES por fallback —
  // sinaliza aqui para o analista descobrir o código novo em vez de ele
  // passar despercebido dentro do balde (ver classificarMovSap acima).
  const naoClass = movNaoClassificado(normMov(cod))
    ? ` <i class="ti ti-help-circle" style="font-size:9px;opacity:.85" title="Código não classificado — contabilizado em Ajustes por fallback"></i>`
    : '';
  const codTxt = escapeHtml(cod || '—');
  return `<button type="button" class="mv-badge mv-badge-chip mv-badge-btn ${movBadgeClass(cod)}${ativo ? ' mv-badge-chip-on' : ''}"
    data-cod="${codTxt}" aria-pressed="${ativo ? 'true' : 'false'}"
    title="${ativo ? 'Filtrando por' : 'Clique para filtrar por'} ${codTxt} — clique de novo para remover"
    >${codTxt} <b>${count}</b>${naoClass}</button>`;
}

const analiticoDetailState = {
  key: null,
  fullscreen: false
};

window.__analiticoDetailCache = new Map();

// Normalização da busca do modal de Movimentações — aplicada NOS DOIS LADOS
// (texto indexado de cada linha e termo digitado). Sem isso, o menos
// tipográfico (−, U+2212) que o fmtKgSigned imprime nunca casaria com o
// hífen que o teclado produz: buscar "-10.210" não acharia "−10.210,00 kg".
function _normBuscaMov(s) {
  return String(s || '').toLowerCase().replace(/−/g, '-');
}

// ── Conferência PUZL × SAP ───────────────────────────────────────────────
// Severidade da divergência entre o total lançado na PUZL (páginas
// Entradas/Saídas) e o total do SAP, compartilhada por DOIS lugares que
// olham para o MESMO par de números e por isso precisam concordar sempre:
//   1) o ícone das células Entradas/Saídas da VISÃO MICRO
//      (buildAnaliticoDetailBreakdown, logo abaixo);
//   2) o rodapé do modal de Movimentações (_compareHtml em
//      openBreakdownModal).
// Régua: só bate (verde) quando a diferença é ZERO — tolerância só para o
// resíduo de ponto flutuante (<0,01 kg), nunca para diferença real, por
// menor que seja em % (Hugo, 04/09/2026: um "OK" verde numa diferença de
// milhares de kg escondia o problema só porque o total do SAP era grande).
// A partir daí a régua de % de antes decide a gravidade: <15% atenção
// (âmbar), acima disso discrepância grande (vermelho) — mesma paleta de
// status dos demais badges do sistema.
//
// Compara MAGNITUDES (Math.abs) dos dois lados: os registros da PUZL têm
// peso sempre positivo, enquanto a soma do SAP em Saídas é negativa —
// confrontar com sinal daria uma "diferença" que é na verdade a soma dos
// dois. Quem tem direção é a DIFERENÇA (SAP acima/abaixo da PUZL).
const _BDM_NIVEL_ESTILO = {
  ok:        { color: 'var(--green)',  icon: 'ti-circle-check'   },
  explicado: { color: 'var(--accent)', icon: 'ti-info-circle'    },
  atencao:   { color: 'var(--amber)',  icon: 'ti-alert-triangle' },
  critico:   { color: 'var(--red)',    icon: 'ti-alert-circle'   }
};

function _bdmDivergencia(sapTotal, localTotal, diag = null) {
  const sapAbs = Math.abs(num(sapTotal));
  const local  = Math.abs(num(localTotal));
  const diff   = sapAbs - local;
  const pct    = sapAbs !== 0 ? (Math.abs(diff) / sapAbs) * 100 : (local !== 0 ? 100 : 0);
  // Zero tolerância: só "ok" com diferença abaixo do resíduo de ponto
  // flutuante. Qualquer diferença real, mesmo pequena em %, é pelo menos
  // "atencao" — o corte de <1% que dava OK aqui foi removido de propósito.
  let nivel    = Math.abs(diff) < 0.01 ? 'ok' : (pct < 15 ? 'atencao' : 'critico');
  // Diferença inteiramente explicada por causa estrutural conhecida deixa de
  // ser alerta e ganha estado próprio (decisão do Hugo, 01/09/2026):
  // "diverge e eu sei por quê" não pode se parecer com "diverge e ninguém
  // sabe" — é o segundo que precisa de atenção, e hoje ele se perde no meio
  // do primeiro. Só rebaixa o que SERIA alerta: o que já bate (diferença
  // zero) continua verde, sem promoção a azul.
  if (nivel !== 'ok' && diag && diag.tudoExplicado) nivel = 'explicado';
  const estilo = _BDM_NIVEL_ESTILO[nivel];
  return { diff, pct, nivel, color: estilo.color, icon: estilo.icon };
}

// ── Pareamento de lançamento × estorno ──────────────────────────────────
// CHAVE: PEDIDO + |peso|.
//
// O pedido de compra é o mesmo nos dois lados — vale para o estorno e para
// a transferência (confirmado com o Hugo, 01/09/2026) — e é ele que fecha o
// buraco que o peso sozinho deixava aberto: duas cargas independentes de
// 30.000 kg, uma entrando e outra saindo, se anulavam por magnitude e
// sumiam as duas da conta. Peso redondo é rotina em carga, então isso não
// era hipótese remota. Com o pedido na chave, só se anula o que é de fato
// o mesmo pedido.
//
// Pedido VAZIO não invalida o pareamento, mesma regra de _transferPairKey:
// a coluna Pedido só existe nos arquivos MB51 que trazem esse cabeçalho, e
// em base importada antes dela os dois lados ficam vazios — continuam
// casando só pelo peso, como antes. toFixed(3) é a mesma precisão de
// casamento usada lá.
//
// QUEM É O ESTORNO é decidido pelo CÓDIGO (ver MOV_ESTORNO), nunca pelo
// sinal. Duas razões:
//
//   1. O sinal não identifica o papel de forma uniforme. Num par 101/102 o
//      estorno é o negativo; num par 862/864 — transferência para fora
//      desfeita — o 862 é o lançamento e vem negativo, e o 864 que o desfaz
//      vem positivo. Ler o papel pelo sinal apontaria para o registro
//      errado em metade dos casos.
//   2. Sem essa trava, um 101 de +30.000 kg e um 862 de −30.000 kg do mesmo
//      pedido se anulariam — e eles não são um par: um é a entrada real da
//      compra, o outro é a transferência daquele material para outro
//      centro. Cancelar os dois esconderia a entrada (a NF viraria
//      "pendente") e sumiria com a transferência. Exigindo que um dos lados
//      seja código de estorno, esse par nunca se forma.
//
// O sinal ainda é exigido OPOSTO entre os dois: duas parcelas iguais da
// mesma compra (mesmo pedido, mesmo peso, ambas positivas) não são um par.
//
// @param {{cod, pedido, peso, rec}[]} itens
// @returns {{pares: {orig, estorno}[], sobra: object[]}}
// Códigos de ESTORNO — o lado que DESFAZ. No SAP o estorno é o original
// +2: 101→102, 201→202, 301→302, 303→304, 305→306, 309→310, 311→312,
// 551→552, 801→802, 861→863, 862→864 (mesma regra já anotada em
// MOV_BADGE_CLASS, acima).
//
// Os DOIS lados da transferência têm estorno próprio, e os dois entram
// aqui: 863 desfaz o 861 (a chegada) e 864 desfaz o 862 (a saída).
//
// 861 e 862 NÃO entram: nenhum dos dois desfaz nada. Eles são as duas
// pontas de uma transferência — um par entre si, não um par
// lançamento/estorno.
//
// Parte de _SAP_REVERSE_MOVS (102, 863, 864, 552, 802), que já existia para
// o detector de duplicatas do módulo SAP, e ACRESCENTA os que faltavam lá:
// sem o 202, um consumo estornado nunca pareava e a coluna Saídas tratava
// os dois lançamentos como movimento novo.
//
// Não mexo em _SAP_REVERSE_MOVS no lugar dele porque aquele conjunto
// alimenta getSapDuplicateKeys, com regras próprias (lá o estorno precisa
// ser o lado NEGATIVO): ampliá-lo mudaria o que a tela de SAP pinta como
// duplicata anulada, que não é o que se pediu aqui.
const MOV_ESTORNO = new Set([
  ..._SAP_REVERSE_MOVS,  // 102, 863, 864, 552, 802
  '202',                 // estorno de consumo (201)
  '302', '304', '306',   // estornos das transferências 301 / 303 / 305
  '310',                 // estorno da transferência entre materiais (309)
  '312'                  // estorno da transferência entre depósitos (311)
]);

function _parearEstornos(itens) {
  const grupos = new Map();
  (itens || []).forEach(it => {
    const k = `${String(it.pedido || '').trim().toUpperCase()}|${Math.abs(num(it.peso)).toFixed(3)}`;
    let g = grupos.get(k);
    if (!g) { g = { orig: [], estorno: [] }; grupos.set(k, g); }
    (MOV_ESTORNO.has(normMov(it.cod)) ? g.estorno : g.orig).push(it);
  });
  const pares = [];
  const sobra = [];
  grupos.forEach(g => {
    const usados = new Set();
    g.estorno.forEach(e => {
      const alvo = g.orig.find(o => !usados.has(o) && (num(o.peso) < 0) !== (num(e.peso) < 0));
      if (!alvo) return;
      usados.add(alvo);
      usados.add(e);
      pares.push({ orig: alvo, estorno: e });
    });
    [...g.orig, ...g.estorno].forEach(it => { if (!usados.has(it)) sobra.push(it); });
  });
  return { pares, sobra };
}

// ── Contagem LÍQUIDA de registros do SAP ────────────────────────────────
// A PUZL registra literalmente uma linha por nota fiscal. O SAP registra
// tudo: o lançamento, o estorno que o anula, os dois lados de uma
// transferência entre centros. Contar `entries.length` cru e confrontar com
// a PUZL acusaria divergência em todo material que teve um estorno no
// período — ruído, não informação (pedido do Hugo, 01/09/2026).
//
// Sobra o que não se anulou — o que de fato representa movimento novo. É a
// mesma leitura que a coluna já faz no VALOR ("LÍQUIDO: estornos e
// transferências para fora entram como negativo e anulam o positivo que os
// originou"), então contagem e valor contam a mesma história.
// ── O que fica FORA da comparação PUZL × SAP ────────────────────────────
// Duas coisas, e as duas pelo mesmo motivo: a PUZL não tem como ter aquele
// registro nesta central.
//
//   1. A TRANSFERÊNCIA em si (861/862 e a família 30x). A PUZL não registra
//      transferência, só nota fiscal de compra — confrontá-la seria comparar
//      coisa com nada.
//
//   2. A ENTRADA QUE FOI TRANSFERIDA PARA OUTRA CENTRAL. O SAP contabiliza a
//      NF PRIMEIRO na central de compra e só depois a transfere para o
//      destino (Hugo, 01/09/2026, com o caso da NF 120657-1: 101 de +8.950
//      na central de compra, seguido de um 862 de −8.950 para ITQ). A PUZL
//      registra aquela nota na central de DESTINO, não nesta — então essa
//      101 não tem, e nunca vai ter, contrapartida local aqui. Sem esta
//      regra ela caía em "Movimento no SAP sem NF correspondente na PUZL":
//      um erro que não existe, e que apareceria em toda central de compra.
//
// O VÍNCULO entre a 101 e o 862 que a levou embora não é pedido nem
// referência — naquele caso os pedidos eram 4500241551 e 4500241568, e as
// refs 120657-1 e 000000244-2. O que resta é depósito + material + |peso|,
// exatamente o critério que getSap861862DuplicateKeys já usa para ligar
// entrada e transferência. Material e central são fixos no balde, então a
// chave aqui é depósito + |peso|.
//
// Recebe itens normalizados ({cod, deposito, peso}) e devolve o Set dos
// PRÓPRIOS objetos a excluir — a identidade é do chamador, que sabe mapear
// de volta para o registro dele.
function _foraDaComparacao(itens) {
  const fora  = new Set();
  const chave = it => `${String(it.deposito || '').trim().toUpperCase()}|${Math.abs(num(it.peso)).toFixed(3)}`;

  const entradasPorChave = new Map();
  (itens || []).forEach(it => {
    if (!CODIGOS_ENTRADA.has(normMov(it.cod))) return;
    const k = chave(it);
    if (!entradasPorChave.has(k)) entradasPorChave.set(k, []);
    entradasPorChave.get(k).push(it);
  });

  (itens || []).forEach(it => {
    const cod = normMov(it.cod);
    if (!MOV_TRANSF_CENTRO.has(cod)) return;
    fora.add(it);
    // Só a SAÍDA de transferência (862) leva uma entrada junto: ela é que
    // tira daqui o material que a 101 tinha trazido.
    if (cod !== '862') return;
    const alvo = (entradasPorChave.get(chave(it)) || []).find(e => !fora.has(e));
    if (alvo) fora.add(alvo);
  });

  return fora;
}

// Contagem líquida do SAP sobre o MESMO conjunto que a soma usa (ver
// _foraDaComparacao): conta e peso não podem olhar universos diferentes.
function _bdmContagemLiquida(entries) {
  const itens = (entries || []).map(([cod, value, , , , extra]) => ({
    cod,
    deposito: extra && extra.deposito,
    pedido:   extra && extra.pedido,
    peso:     value
  }));
  const fora = _foraDaComparacao(itens);
  return _parearEstornos(itens.filter(it => !fora.has(it))).sobra.length;
}

// Número com 2 casas, SEM unidade — para o peso que não pôde ser convertido
// e sai acompanhado da unidade original (M3, TO...). Mesma formatação do
// modal canônico de Pendentes de Integração.
function _fmtNum2(n) {
  const v = num(n);
  return isNaN(v) ? '—' : Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Inteiro com sinal explícito, para a diferença de contagem. Mesmo menos
// tipográfico (−, U+2212) do fmtKgSigned, para os dois sinais do balão
// saírem idênticos.
function _fmtIntSigned(n) {
  const v = Math.round(num(n));
  return v === 0 ? '0' : (v > 0 ? '+' : '−') + Math.abs(v);
}

// ═══════════════════════════════════════════════════════════════════════════
// DIAGNÓSTICO DA DIVERGÊNCIA PUZL × SAP
// ═══════════════════════════════════════════════════════════════════════════
// Saber QUANTO diverge é metade do trabalho; a outra metade é saber POR QUÊ.
// Este bloco reconcilia os dois lados registro a registro e devolve motivos,
// cada um com quantos kg da diferença ele explica.
//
// A reconciliação é por REFERÊNCIA, nunca por peso: casa a NF da PUZL com a
// Ref./Doc. do movimento no SAP. Casar por peso encontraria par onde não há
// — duas cargas de 30.000 kg no mesmo dia são rotina, não coincidência.
// Reaproveita _pimNormNF/_pimNormOS/_pimNormSapRefOS (as mesmas de
// calcPendentesIntegracao) de propósito: uma terceira noção de "é a mesma
// nota" acabaria divergindo das outras duas.
//
// PREMISSA DE NEGÓCIO (confirmada com o Hugo, 01/09/2026): a página Entradas
// da PUZL registra SOMENTE nota fiscal de compra. Transferência entre
// centros (861/862 e a família 30x) existe no SAP e nunca na PUZL — é
// diferença ESTRUTURAL, não erro, e sai marcada como tal. Se um dia a PUZL
// passar a registrar transferência recebida, esta premissa cai e o motivo
// 'transf' vira erro em vez de rotina.
//
// TOLERÂNCIA DE PESO: nenhuma (decisão do Hugo). NF que casa por referência
// mas difere em qualquer quilo entra na lista. O 0.001 usado abaixo é ruído
// de ponto flutuante, não folga de balança — se um dia diferença de pesagem
// poluir a lista, é aqui que se afrouxa.
const MOV_TRANSF_CENTRO = new Set(['861','862','863','864','301','302','303','304','305','306']);

// Tom do motivo. Decide ícone/cor e, principalmente, se a diferença conta
// como explicada E EM PAZ ('estrutural') ou explicada mas problemática
// ('erro'). Só a primeira rebaixa o alerta do indicador — ver
// _bdmDivergencia.
const DIAG_TOM_ICONE = {
  estrutural: { icon: 'ti-arrows-right-left', cor: 'var(--text3)' },
  alerta:     { icon: 'ti-alert-triangle',    cor: 'var(--amber)' },
  erro:       { icon: 'ti-alert-circle',      cor: 'var(--red)'   }
};

// Rótulo curto de cada motivo, para o BALÃO. O rótulo longo continua no
// modal, onde há largura para explicar. No balão a frase inteira
// ("Transferência entre centros (não existe na PUZL)") quebrava em duas
// linhas por motivo e deixava a caixa alta demais para se ler de relance.
// {doc} vira NF ou OS conforme o balde. Chave sem entrada aqui cai no
// rótulo longo — nada quebra se um motivo novo esquecer de se cadastrar.
// Cada rótulo diz O QUE está errado e EM QUAL lado (Hugo, 09/10/2026):
// "Peso divergente" sozinho obrigava a abrir a lista para entender.
const DIAG_CURTO = {
  'duplicada':           '{doc} duplicada no SAP (em aberto)',
  'duplicada-estornada': '{doc} duplicada no SAP (já estornada)',
  'transf-duplicada':  'Transferência 862 duplicada no SAP',
  'transf-incompleta': 'Transferência sem o 861/862 de contrapartida',
  'pendente':          '{doc} pendente: na PUZL e não no SAP',
  'estornada':         '{doc} estornada no SAP, ativa na PUZL',
  'estorno-orfao':     'Estorno no SAP sem o lançamento original',
  'sem-ref-sap':       '{doc} no SAP e não na PUZL',
  'peso':              '{doc} com quantidade diferente PUZL × SAP',
  'sem-ref-puzl':      'Registro da PUZL sem nº de {doc}',
  'fator-volumetrico': 'NF em m³ sem fator de conversão'
};

// Frase do motivo para a seção de divergências do card: o rótulo com a
// CONTAGEM e concordância ("16 OS pendentes…", "1 NF está…"), para o
// analista entender o problema sem expandir.
function _diagMotivoFrase(m, doc) {
  const n = m.count, um = n === 1;
  const docs = `${n} ${um ? doc : (doc === 'NF' ? 'NFs' : 'OS')}`;
  const s = um ? '' : 's';
  const esta = um ? 'está' : 'estão';
  switch (m.chave) {
    case 'sem-ref-sap':         return `${docs} ${esta} no SAP e não na PUZL`;
    case 'pendente':            return `${docs} pendente${s} de integração — na PUZL e não no SAP`;
    case 'peso':                return `${docs} com quantidade diferente entre PUZL e SAP`;
    case 'estornada':           return `${docs} estornada${s} no SAP mas ainda ativa${s} na PUZL`;
    case 'duplicada':           return `${n} ${doc === 'NF' ? 'entrada' : 'saída'}${s} duplicada${s} no SAP, ainda em aberto`;
    case 'duplicada-estornada': return `${n} lançamento${s} duplicado${s} no SAP, já estornado${s}`;
    case 'estorno-orfao':       return `${n} estorno${s} no SAP sem o lançamento original no período`;
    case 'sem-ref-puzl':        return `${n} registro${s} na PUZL sem número de ${doc}`;
    case 'fator-volumetrico':   return `${docs} em m³ sem fator de conversão para kg`;
    case 'transf-duplicada':    return `${n} transferência${s} 862 lançada${s} em duplicidade no SAP`;
    case 'transf-incompleta':   return `${n} transferência${s} sem o 861/862 de contrapartida no SAP`;
    default:                    return m.curto || m.label;
  }
}

// O que o analista FAZ com cada motivo — a segunda linha, apagada, de cada
// motivo na seção de divergências do card (buildDiagDivergenciaSection).
// Curto de propósito: uma linha só, sem competir com o rótulo. {doc} vira
// NF ou OS. Motivo sem entrada aqui simplesmente fica sem a linha de ação.
const DIAG_ACAO = {
  'duplicada':         'Estornar a cópia extra no SAP (a 1ª é a legítima).',
  'duplicada-estornada': 'Nada a fazer — a cópia já foi estornada.',
  'transf-duplicada':  'Estornar o 862 duplicado no SAP.',
  'transf-incompleta': 'Lançar o 861/862 complementar na outra central.',
  'pendente':          'Integrar a {doc} no SAP ou cancelá-la na PUZL.',
  'estornada':         'Cancelar a {doc} na PUZL ou relançá-la no SAP.',
  'estorno-orfao':     'Conferir se o lançamento original caiu em outro período.',
  'sem-ref-sap':       'Lançar a {doc} na PUZL ou corrigir a Ref. no SAP.',
  'peso':              'Corrigir a quantidade no lado errado (valores em Obs.).',
  'sem-ref-puzl':      'Preencher o nº da {doc} no registro da PUZL.',
  'fator-volumetrico': 'Cadastrar o fator de conversão m³ → kg.'
};

/**
 * Reconcilia um balde do SAP (Entradas ou Saídas de um material + central +
 * período) contra os registros da PUZL do mesmo escopo e explica a
 * diferença.
 *
 * @param {object[]} sapRecords  registros SAP crus do balde (natureza.entRecords/saiRecords)
 * @param {object[]} puzlRecords NFs (state.entradas) ou OS (state.saidas) já filtradas
 * @param {'ent'|'sai'} lado
 * @param {string} material      usado só no pareamento de transferência
 * @returns {{diff, explicado, naoExplicado, tudoExplicado, motivos}}
 */
function diagnosticarDivergenciaSapPuzl({ sapRecords = [], puzlRecords = [], lado = 'ent', material = '' } = {}) {
  const ehSaida  = lado === 'sai';
  const sinal    = ehSaida ? -1 : 1;
  const docLabel = ehSaida ? 'OS' : 'NF';

  // Contribuição de um registro SAP para a MAGNITUDE do lado SAP. A
  // comparação toda roda em grandeza (ver _bdmDivergencia), então uma saída
  // 201 — que vem negativa — contribui positivamente para o total de Saídas,
  // e o estorno dela (202, positivo) contribui negativamente.
  const contrib = r => sinal * num(r.peso);

  const motivos = new Map();
  const add = (chave, label, tom, kg, count, detalhe) => {
    let m = motivos.get(chave);
    if (!m) {
      const curto = DIAG_CURTO[chave] ? DIAG_CURTO[chave].replace(/\{doc\}/g, docLabel) : label;
      m = { chave, label, curto, tom, kg: 0, count: 0, detalhes: [] };
      motivos.set(chave, m);
    }
    m.kg    += kg;
    m.count += count;
    // No máximo 40 exemplos por motivo: o detalhe viaja serializado num
    // data-attribute até o modal, e a função dele é dar o rastro para o
    // analista puxar o fio — não replicar a tabela inteira que está logo
    // abaixo dele.
    if (detalhe && m.detalhes.length < 40) m.detalhes.push(detalhe);
  };

  // ── Detalhe de um registro, com as MESMAS colunas da tabela do modal ────
  // Só código/ref/peso não bastava para agir sobre a linha: sem data e sem
  // pedido, achar aquele registro na tabela abaixo virava caça manual
  // (Hugo, 01/09/2026).
  //
  // Lado SAP: pedido, doc MIGO e dt. lançamento (com fallback para a de
  // documento, que é a ordem que a própria tabela usa).
  const _detSap = r => ({
    cod:     normMov(r.movimento),
    ref:     String(r.ref || r.documento || '—'),
    pedido:  String(r.pedido || ''),
    doc:     String(r.documento || ''),
    dt:      String(r.dtLanc || r.dtDoc || ''),
    usuario: String(r.usuario || ''),
    kg:      contrib(r)
  });

  // Lado PUZL: a nota não tem código de movimento nem doc MIGO. No lugar do
  // pedido vai o FORNECEDOR, e a data é a de DESCARGA (com fallback para a
  // de emissão) — que é a data pela qual o período filtra as entradas.
  // A central de destino entra como nota quando difere da de compra: é ela
  // que denuncia a nota que na verdade foi transferida.
  const _detPuzl = p => {
    const r = p.rec;
    const destino = !ehSaida && r.centralDestino && r.centralDestino !== r.centralCompra
      ? `destino ${r.centralDestino}` : '';
    // O peso da NF não vem necessariamente em kg — pode ser TO ou M³, e o
    // fator depende do MATERIAL. Quando não há fator cadastrado,
    // _convertNfPesoToKg devolve o valor BRUTO: rotulá-lo "kg" seria
    // mentira. Mesmo tratamento do modal canônico de Pendentes de
    // Integração (ver o tbody de _pimRender, adiante neste arquivo) e do
    // Inventário — mostra o número na unidade ORIGINAL, com aviso, em vez
    // de converter no chute.
    const semFator = !ehSaida && typeof _nfNeedsConversionWarning === 'function'
      && _nfNeedsConversionWarning(r.um, r.material, r.fornecedor);
    return {
      cod:     '',
      ref:     String(p.doc || '—'),
      pedido:  String(r.fornecedor && r.fornecedor !== '—' ? r.fornecedor : ''),
      doc:     '',
      dt:      String((ehSaida ? r.dtEmissao : (r.dtDescarga || r.dtEmissao)) || ''),
      usuario: '',
      kg:      -p.kg,
      semFator,
      um:      String(r.um || ''),
      nota:    destino
    };
  };

  // ── 1. Duplicatas de integração ─────────────────────────────────────────
  // Reaproveita o detector que o módulo SAP já usa para pintar a linha
  // duplicada de vermelho (getSapDuplicateKeys) em vez de inventar outro
  // critério — o analista já conhece aquele, e dois critérios divergentes
  // para "duplicata" seriam pior que nenhum.
  const dup = (typeof getSapDuplicateKeys === 'function')
    ? getSapDuplicateKeys()
    : { real: new Set(), cancelled: new Set() };
  const vistosDup = new Map();
  const sapUteis  = [];
  const dupExtras = [];
  sapRecords.forEach(r => {
    const k = (typeof getSapRecordKey === 'function') ? getSapRecordKey(r) : '';
    if (k && dup.real.has(k)) {
      const n = (vistosDup.get(k) || 0) + 1;
      vistosDup.set(k, n);
      // A PRIMEIRA cópia é o lançamento legítimo e segue para a
      // reconciliação; da segunda em diante é o que infla o SAP.
      if (n > 1) { dupExtras.push({ rec: r, n }); return; }
    }
    // dup.cancelled (par lançamento+estorno que se anula) NÃO vira motivo:
    // ele não move peso, e a contagem do balão já é líquida — os dois lados
    // se anulam lá também (ver _bdmContagemLiquida). Viraria uma linha em
    // todo material que teve um estorno no período, explicando 0 kg. Quando
    // o estorno de fato importa — a NF sumiu do SAP mas continua na PUZL —
    // quem conta a história é o motivo 'estornada', com o peso junto.
    sapUteis.push(r);
  });

  // ── 1b. Duplicata já estornada × duplicata em aberto ────────────────────
  // Um motivo só, somando tudo, escondia a informação que importa: dez
  // duplicatas somando 0 kg podem ser cinco lançamentos duplicados que
  // alguém já estornou (resolvido) ou dez erros que por acaso se anulam
  // (nada resolvido). Pareando as cópias extras entre si — mesmo
  // _parearEstornos do resto, então o critério não diverge — o que casa é
  // duplicata já corrigida e o que sobra é o que ainda precisa de ação.
  //
  // A conta não muda: o par soma zero e a sobra carrega o peso, exatamente
  // como o motivo único carregava antes.
  if (dupExtras.length) {
    const _dp = _parearEstornos(dupExtras.map(d => ({
      cod: d.rec.movimento, pedido: d.rec.pedido, peso: num(d.rec.peso), rec: d.rec, n: d.n
    })));
    _dp.pares.forEach(({ orig, estorno }) => [orig, estorno].forEach(it =>
      add('duplicada-estornada', 'Integração duplicada, já estornada no SAP', 'alerta',
          contrib(it.rec), 1, { ..._detSap(it.rec), nota: `${it.n}ª cópia · já estornada` })));
    _dp.sobra.forEach(it =>
      add('duplicada', 'Integração duplicada no SAP — em aberto', 'erro',
          contrib(it.rec), 1, { ..._detSap(it.rec), nota: `${it.n}ª cópia` }));
  }

  // ── 2. Padrão de transferência duplicada (862 em duplicidade) ───────────
  // Reaproveita o detector dedicado que o módulo SAP já tem
  // (getSap861862DuplicateKeys): mercadoria entra por 101/801 e é
  // transferida por 862 DUAS vezes. Ele marca o grupo inteiro — a entrada
  // legítima junto com as transferências —, então serve para NOMEAR a causa,
  // não para atribuir kg: somar o grupo contaria a entrada boa como erro. O
  // peso desses registros é atribuído pelos motivos 'duplicada' (passo 1) e
  // 'transf' (passo 5); aqui o valor é apontar o dedo para o padrão.
  //
  // Aquele detector é declaradamente provisório (existe para caçar um bug de
  // origem no SAP). Quando ele for removido, este motivo sai junto — por
  // isso o typeof, que já deixa o código sobreviver à remoção.
  if (typeof getSap861862DuplicateKeys === 'function' && typeof getSapRecordKey === 'function') {
    const flag862 = getSap861862DuplicateKeys();
    const atingidos = sapRecords.filter(r => flag862.has(getSapRecordKey(r)));
    atingidos.forEach(r => add(
      'transf-duplicada', 'Padrão de transferência duplicada (862 lançado em duplicidade)', 'erro', 0, 1,
      { ref: r.ref || r.documento || '—', cod: normMov(r.movimento), kg: 0 }
    ));
  }

  const chaveSap  = r => ehSaida
    ? _pimNormSapRefOS(r.ref || r.documento)
    : _pimNormNF(r.ref || r.documento);
  const chavePuzl = r => ehSaida ? _pimNormOS(r.os) : _pimNormNF(r.nf);

  // ── 3. Índice da PUZL por referência ────────────────────────────────────
  const puzlPorChave = new Map();
  puzlRecords.forEach(r => {
    const doc = ehSaida ? r.os : r.nf;
    const kg  = _convertNfPesoToKg(r.peso, r.um, r.material, r.fornecedor);
    if (!doc) {
      // Sem NF/OS cadastrada não há como reconciliar: o peso entra na soma
      // da PUZL e não casa com nada. Vira motivo próprio para não
      // contaminar outro grupo como "peso divergente" fantasma.
      add('sem-ref-puzl', `Registro da PUZL sem ${docLabel} cadastrada`, 'alerta', -kg, 1,
          _detPuzl({ rec: r, kg, doc: '—' }));
      return;
    }
    // Peso da PUZL em m³ sem fator cadastrado entra BRUTO na conta (ver
    // _convertNfPesoToKg) — a diferença que ele gera é real, mas de tamanho
    // desconhecido. Entra como aviso de kg 0 para não fingir precisão.
    if (!ehSaida && typeof _nfNeedsConversionWarning === 'function' && _nfNeedsConversionWarning(r.um, r.material, r.fornecedor)) {
      add('fator-volumetrico', 'NF em unidade volumétrica sem fator de conversão cadastrado', 'alerta', 0, 1,
          { ..._detPuzl({ rec: r, kg: 0, doc: String(doc) }), nota: `unidade ${r.um || '—'}` });
    }
    const k = chavePuzl(r);
    if (!puzlPorChave.has(k)) puzlPorChave.set(k, []);
    puzlPorChave.get(k).push({ rec: r, kg, doc: String(doc) });
  });

  // ── 4. Lançamentos anulados por estorno ─────────────────────────────────
  // Roda ANTES da separação das transferências (pedido do Hugo,
  // 01/09/2026), sobre o conjunto INTEIRO: assim um 862 desfeito pelo 864
  // some pareado, em vez de os dois seguirem para a lista de transferências
  // como dois movimentos que por acaso somam zero. O que a trava de
  // MOV_ESTORNO garante é que passar aqui primeiro não faz um 101
  // engolir um 862 do mesmo pedido — ver o cabeçalho de _parearEstornos.
  //
  // Pareado por PEDIDO + |peso|, e não pela referência: o estorno gera
  // documento próprio no SAP (é por isso que getSapDuplicateKeys exclui o
  // documento da chave dela), então casar pela Ref. deixaria escapar
  // justamente os pares cujo estorno não herdou a referência do original.
  //
  // O par soma zero no SAP, então não explica peso por si — o que explica é
  // a PUZL ainda contar a nota que o SAP anulou. Quando é esse o caso, os
  // DOIS lados saem da reconciliação: o par do SAP porque já se resolveu, e
  // o registro da PUZL porque senão ele voltaria como "pendente", contando
  // o mesmo peso duas vezes.
  const { pares, sobra } = _parearEstornos(
    sapUteis.map(r => ({ cod: r.movimento, pedido: r.pedido, peso: num(r.peso), rec: r }))
  );
  const puzlConsumidos = new Set();
  pares.forEach(({ orig, estorno }) => {
    const lista = puzlPorChave.get(chaveSap(orig.rec)) || [];
    const alvo  = lista.find(p => !puzlConsumidos.has(p));
    // Sem contrapartida na PUZL o par é irrelevante: o SAP lançou e desfez
    // algo que a PUZL nunca teve — caso de toda transferência desfeita, e
    // a diferença dele já é zero.
    if (!alvo) return;
    puzlConsumidos.add(alvo);
    add('estornada', `${docLabel} anulada por estorno no SAP, ainda ativa na PUZL`, 'erro', -alvo.kg, 1,
        { ..._detSap(orig.rec), kg: -alvo.kg,
          nota: `estornado por ${normMov(estorno.rec.movimento)}` });
  });

  // ── 5. Transferência entre centros: FORA DA COMPARAÇÃO ──────────────────
  // A PUZL não registra transferência — só nota fiscal de compra. Então
  // não existe divergência a explicar aqui: é dimensão que só um dos lados
  // tem, e confrontá-la seria comparar coisa com nada (Hugo, 01/09/2026).
  //
  // Por isso a transferência NÃO vira motivo: ela sai da base da comparação
  // inteira (ver sapComparavel, no passo 7) e é apenas REPORTADA à parte,
  // para o analista saber o que ficou de fora e conferir o total da coluna.
  // Antes ela entrava como motivo "estrutural" que explicava kg da
  // diferença — o que, no fundo, era maquiar uma comparação errada em vez
  // de corrigi-la.
  //
  // O que continua sendo problema DO SAP segue sinalizado, com kg 0 (não
  // participa da conta, porque a conta não inclui transferência): uma 861/
  // 862 sem o movimento complementar é transferência incompleta — o outro
  // centro não lançou, ou o arquivo importado não cobre o período dele.
  //
  // Junto com a transferência sai a ENTRADA que ela levou para outra
  // central — a NF que o SAP lançou aqui só de passagem e que a PUZL
  // registrou no destino (ver _foraDaComparacao, que decide os dois casos
  // com o mesmo critério que a contagem do balão usa).
  //
  // Opera sobre o que SOBROU do pareamento: transferência já desfeita por
  // estorno não chega aqui.
  const foraItens = sobra.map(({ rec }) => ({
    cod: rec.movimento, deposito: rec.deposito, peso: rec.peso, rec
  }));
  const foraSet = _foraDaComparacao(foraItens);
  const foraRecs = new Set([...foraSet].map(it => it.rec));

  // ── 5c. Resgate: entrada que "parece" ter ido embora mas tem NF batendo
  // aqui mesmo ─────────────────────────────────────────────────────────────
  // _foraDaComparacao liga 101/801 a 862 só por depósito + |peso| — o único
  // vínculo disponível, porque pedido e ref DIVERGEM entre a entrada e a
  // transferência que a levou (ver o comentário do passo 5, caso da NF
  // 120657-1). Essa chave é fraca: quando duas NFs desta central têm o
  // MESMO peso — rotina, porque capacidade de caminhão é padronizada —, o
  // pareamento pode agarrar a entrada errada e escondê-la como "foi
  // transferida", quando na verdade ela tem NF própria batendo aqui (Hugo,
  // 04/09/2026 — NFs 1437/1438 da MKM, 27.300 kg cada, cada uma sumindo
  // como pendente apesar de estarem íntegras no SAP com a mesma referência).
  //
  // O desempate é a própria definição do que o passo 5 existe para cobrir:
  // "essa 101 não tem, e nunca vai ter, contrapartida local aqui" — se TEM
  // (achou NF com a mesma referência em puzlPorChave, ainda não consumida),
  // não é o caso, e ela volta para a comparação normal. Só a entrada é
  // resgatada — o 861/862 em si continua fora sempre, regra 1 não muda.
  sobra.forEach(({ rec: r }) => {
    if (!foraRecs.has(r) || !CODIGOS_ENTRADA.has(normMov(r.movimento))) return;
    const lista = puzlPorChave.get(chaveSap(r)) || [];
    if (lista.some(p => !puzlConsumidos.has(p))) foraRecs.delete(r);
  });

  const sapDoc = [];
  const transfExcluidas = { kg: 0, count: 0, detalhes: [] };
  sobra.forEach(({ rec: r }) => {
    if (!foraRecs.has(r)) { sapDoc.push(r); return; }
    const cod = normMov(r.movimento);
    const ref = (r.ref && String(r.ref).trim())
      ? String(r.ref).trim()
      : String(r.documento || '').trim();
    const det = _detSap(r);
    if (cod === '861' || cod === '862') {
      const par = findTransferPairCentral(cod, ref, r.material || material, { pedido: r.pedido }, num(r.peso));
      if (par) det.nota = `${cod === '861' ? 'de' : 'para'} ${par.central}`;
      else add('transf-incompleta', 'Transferência sem o movimento complementar no SAP', 'erro', 0, 1, det);
    } else if (!MOV_TRANSF_CENTRO.has(cod)) {
      // Entrada que saiu daqui por transferência — o que a distingue de um
      // erro é justamente esta nota.
      det.nota = 'transferida para outra central';
    }
    transfExcluidas.kg += contrib(r);
    transfExcluidas.count++;
    if (transfExcluidas.detalhes.length < 40) transfExcluidas.detalhes.push(det);
  });

  // ── 5b. Entrada que CHEGOU por transferência ────────────────────────────
  // O espelho do caso acima (Hugo, 01/09/2026, com as NFs 120640 e 120641):
  // a nota entrou pela central de compra e chegou AQUI como 861. A PUZL
  // registra a nota na central de DESTINO — esta —, mas o SAP não tem 101
  // aqui: tem o 861, cuja referência é a da transferência (000000997-2) e
  // não a da nota (120640). Por referência eles nunca casam, e o resultado
  // era o pior dos dois mundos: a NF virava "pendente no SAP" e o 861
  // virava "movimento sem NF na PUZL" — dois erros falsos que, somados, se
  // anulavam em kg, provando que eram o mesmo movimento contado duas vezes.
  //
  // Casa por |peso|, o único vínculo disponível, e o par sai da
  // reconciliação SEM virar motivo: o 861 é a contrapartida real daquela
  // nota nesta central, então os dois PERMANECEM nos totais e se anulam
  // sozinhos na diferença. Um 861 que não acha nota fica de fora da
  // comparação, como qualquer transferência.
  sobra.forEach(({ rec: r }) => {
    if (normMov(r.movimento) !== '861' || !foraRecs.has(r)) return;
    const alvoPeso = Math.abs(num(r.peso)).toFixed(3);
    let alvo = null;
    puzlPorChave.forEach(lista => {
      if (alvo) return;
      alvo = lista.find(p => !puzlConsumidos.has(p) && Math.abs(num(p.kg)).toFixed(3) === alvoPeso) || null;
    });
    if (!alvo) return;
    puzlConsumidos.add(alvo);
    // Volta para a base comparável: ele tem contrapartida na PUZL, logo é
    // comparável — e o peso dos dois se cancela na diferença.
    foraRecs.delete(r);
    transfExcluidas.kg -= contrib(r);
    transfExcluidas.count--;
    const _i = transfExcluidas.detalhes.findIndex(d => d.cod === '861' && Math.abs(num(d.kg)).toFixed(3) === alvoPeso);
    if (_i >= 0) transfExcluidas.detalhes.splice(_i, 1);
  });

  // ── 6. Reconciliação por referência do que sobrou ───────────────────────
  const grupos = new Map();
  const grupo  = k => {
    let g = grupos.get(k);
    if (!g) { g = { sapKg: 0, sapN: 0, puzlKg: 0, puzlN: 0, sapRecs: [], puzlRecs: [], ref: '' }; grupos.set(k, g); }
    return g;
  };

  // sapDoc, não `sobra`: as transferências já saíram no passo 5 com motivo
  // próprio e não podem entrar aqui de novo. Os registros ficam guardados
  // no grupo para o detalhe sair um por linha, com as mesmas colunas da
  // tabela do modal — um detalhe por GRUPO esconderia os demais quando a
  // mesma referência tem mais de um movimento.
  sapDoc.forEach(r => {
    const g = grupo(chaveSap(r));
    g.sapKg += contrib(r);
    g.sapN++;
    g.sapRecs.push(r);
    g.ref = g.ref || String(r.ref || r.documento || '');
  });

  puzlPorChave.forEach((lista, k) => {
    lista.forEach(p => {
      if (puzlConsumidos.has(p)) return;
      const g = grupo(k);
      g.puzlKg += p.kg;
      g.puzlN++;
      g.puzlRecs.push(p);
      g.ref = g.ref || p.doc;
    });
  });

  grupos.forEach(g => {
    if (g.puzlN > 0 && g.sapN === 0) {
      g.puzlRecs.forEach(p => add('pendente', `${docLabel} lançada na PUZL e ausente no SAP`,
        'erro', -p.kg, 1, _detPuzl(p)));
      return;
    }
    if (g.sapN > 0 && g.puzlN === 0) {
      if (g.sapKg < 0) {
        // Negativo que chegou até aqui é órfão de verdade: o pareamento por
        // pedido + peso do passo 4 já teria casado qualquer estorno com o
        // lançamento dele. Sobrar negativo significa que o lançamento
        // anulado não está no período (ou não está na base importada).
        g.sapRecs.forEach(r => add('estorno-orfao', 'Estorno sem o lançamento correspondente no período',
          'erro', contrib(r), 1, _detSap(r)));
      } else {
        g.sapRecs.forEach(r => add('sem-ref-sap', `Movimento no SAP sem ${docLabel} correspondente na PUZL`,
          'erro', contrib(r), 1, _detSap(r)));
      }
      return;
    }
    // Os dois lados têm o documento. O caso "lançado e estornado" não cai
    // mais aqui — sai antes, no passo 4, pareado por pedido.
    const delta = g.sapKg - g.puzlKg;
    if (Math.abs(delta) >= 0.001) {
      // Detalhe do lado SAP, com os dois valores na nota: é a comparação
      // que interessa aqui, e ela não cabe numa coluna só.
      add('peso', `Peso divergente entre ${docLabel} e SAP`, 'erro', delta, 1,
          { ..._detSap(g.sapRecs[0]), kg: delta,
            nota: `PUZL ${fmtKg(g.puzlKg)} · SAP ${fmtKg(g.sapKg)}` });
    }
  });

  // ── 7. Fecha a conta ────────────────────────────────────────────────────
  // O lado SAP da comparação é o COMPARÁVEL: fora dele ficam a
  // transferência e a entrada que ela levou embora (passo 5) — mas NÃO o
  // 861 que já achou a nota dele na PUZL (passo 5b), que é contrapartida
  // legítima e volta para a base. É este número, e não o total cheio da
  // coluna, que vai ao confronto e ao indicador.
  //
  // A checagem é só `foraRecs`: ele já contém todas as transferências, e
  // testar o código de novo aqui reexcluiria justamente os 861 resgatados.
  //
  // Os pares lançamento+estorno CONTINUAM na base: eles somam zero e não
  // distorcem nada, e tirá-los faria a conta deixar de fechar com o motivo
  // 'estornada', que é quem explica a nota que a PUZL ainda tem.
  const comparaveis  = sapRecords.filter(r => !foraRecs.has(r));
  const sapComparavel = comparaveis.reduce((s, r) => s + contrib(r), 0);
  // Contagem sobre EXATAMENTE o mesmo conjunto do peso — conta e soma não
  // podem olhar universos diferentes. Vai pronta para o balão, que assim
  // não precisa reproduzir estas regras a partir dos `entries` serializados
  // (ver _bdmContagemLiquida, que segue como fallback de quem não tem
  // diagnóstico).
  const sapCount = _parearEstornos(comparaveis.map(r => ({
    cod: r.movimento, deposito: r.deposito, pedido: r.pedido, peso: num(r.peso)
  }))).sobra.length;
  const puzlTotal = puzlRecords.reduce((s, r) => s + _convertNfPesoToKg(r.peso, r.um, r.material, r.fornecedor), 0);
  const diff      = sapComparavel - puzlTotal;
  const lista     = [...motivos.values()].sort((a, b) => Math.abs(b.kg) - Math.abs(a.kg));
  const explicado = lista.reduce((s, m) => s + m.kg, 0);
  const naoExplicado = diff - explicado;

  return {
    diff, explicado, naoExplicado, motivos: lista,
    // Base real da comparação e o que ficou de fora dela.
    sapComparavel, sapCount, transfExcluidas,
    // "Explicado e em paz": a diferença inteira sai de causa conhecida e
    // nada na lista é erro. Ficou raro depois que a transferência saiu da
    // base — que é o certo: a central que só recebe transferência agora
    // simplesmente BATE (verde), em vez de precisar de um estado especial
    // para justificar um alerta que nunca deveria ter existido.
    tudoExplicado: lista.length > 0
      && !lista.some(m => m.tom === 'erro')
      && Math.abs(naoExplicado) < 0.01
  };
}

// Conteúdo do tooltip flutuante do indicador (ver data-diff-tip-html e
// _ensureFloatTip): três linhas — os dois lados confrontados e a diferença,
// esta acompanhada do MESMO ícone de status que aparece na célula, para o
// balão e a coluna nunca contarem histórias diferentes.
//
// Os dois lados saem com o SINAL DA COLUNA — ambos positivos em Entradas,
// ambos negativos em Saídas — e não com o sinal cru de cada origem: a PUZL
// guarda peso sempre positivo e o SAP devolve saída negativa, então
// imprimir os valores como vêm mostraria "+1.227.298 / −1.227.298" para um
// par que bate exatamente. A DIFERENÇA é calculada sobre magnitudes (ver
// _bdmDivergencia) e leva o único sinal com significado aqui: positivo =
// SAP acima da PUZL.
//
// Cada linha leva também a CONTAGEM de registros daquele lado, e a de DIFF.
// a diferença entre elas. A do SAP é a líquida (ver _bdmContagemLiquida) —
// sem isso ela contaria estornos e os dois lados de cada transferência
// contra uma PUZL que só tem notas fiscais, e acusaria divergência de
// quantidade em quase toda linha. Os contadores só aparecem quando o
// chamador sabe quantos registros a PUZL tem (localCount); no Inventário e
// no breakdown diário esse dado não existe e o balão fica só com os pesos.
//
// Volta HTML, não texto: o ícone precisa da cor de status. Quem consome
// escapa isto UMA vez ao gravar no atributo e devolve ao innerHTML na
// leitura — os números vêm de Number, não de entrada de usuário.
function _bdmDivergenciaTipHtml(dv, sapTotal, localTotal, entries = null, localCount = null, diag = null) {
  const sinal = num(sapTotal) < 0 ? -1 : 1;
  const temCont = localCount !== null && localCount !== undefined;
  // Contagem vinda do diagnóstico quando existe: ela já aplica as mesmas
  // exclusões do peso (transferência, entrada transferida, 861 resgatado).
  // _bdmContagemLiquida é o fallback de quem não tem diagnóstico.
  const sapCount = !temCont ? 0
    : (diag && diag.sapCount != null ? diag.sapCount : _bdmContagemLiquida(entries));
  const reg = (n, sufixo = '') => temCont ? ` · ${n} reg.${sufixo}` : '';

  // A linha "SAP" mostra o TOTAL CHEIO — o mesmo número que está na coluna.
  // Chamar o comparável de "SAP" fazia o balão contradizer a célula que o
  // abriu (Hugo, 02/09/2026): eram dois valores diferentes sob o mesmo
  // nome. Quando há exclusão, a dedução e o comparável saem em linhas
  // próprias, e aí todo número da conta é rastreável até o de cima.
  const tx = diag && diag.transfExcluidas;
  const temExclusao = !!(tx && tx.count);
  const sapCheio = sinal * Math.abs(num(sapTotal));
  const sapCmp   = (diag && diag.sapComparavel != null) ? diag.sapComparavel : num(sapTotal);

  const linhas = [
    `PUZL: ${fmtKgSigned(sinal * Math.abs(num(localTotal)))}${reg(localCount)}`,
    `SAP: ${fmtKgSigned(sapCheio)}`
  ];
  if (temExclusao) {
    // "registro(s)" e não "transferência(s)": o conjunto inclui também a
    // entrada que a transferência levou para outra central.
    linhas.push(`<span style="color:var(--text3)">fora da comparação: ${fmtKgSigned(sinal * tx.kg)} · ${tx.count} reg.</span>`);
    linhas.push(`SAP comparável: ${fmtKgSigned(sinal * Math.abs(sapCmp))}${reg(sapCount, ' (líq.)')}`);
  } else {
    // Sem exclusão os dois são o mesmo número — repetir a linha só ocuparia
    // espaço. A contagem líquida volta para a linha do SAP.
    linhas[1] += reg(sapCount, ' (líq.)');
  }
  linhas.push(`DIFF.: ${fmtKgSigned(dv.diff)} <i class="ti ${dv.icon}" style="color:${dv.color};font-size:1em;vertical-align:middle"></i>${temCont ? ` · ${_fmtIntSigned(sapCount - localCount)} reg.` : ''}`);

  // ── Diagnóstico: por que diverge ─────────────────────────────────────
  // Só os DOIS motivos de maior peso, e um contador para o resto. O balão
  // não tem rolagem e uma lista de dez linhas em hover não se lê — a lista
  // completa, com o rastro registro a registro, fica na seção Diagnóstico
  // do modal (decisão do Hugo, 01/09/2026). Rótulo CURTO aqui (ver
  // DIAG_CURTO): a frase inteira quebrava em duas linhas por motivo.
  if (diag && diag.motivos && diag.motivos.length) {
    linhas.push('');
    diag.motivos.slice(0, 2).forEach(m => {
      const est = DIAG_TOM_ICONE[m.tom] || DIAG_TOM_ICONE.alerta;
      linhas.push(`<i class="ti ${est.icon}" style="color:${est.cor};font-size:1em;vertical-align:middle"></i> ${escapeHtml(m.curto || m.label)}: ${fmtKgSigned(m.kg)} (${m.count})`);
    });
    const resto = diag.motivos.length - 2;
    if (resto > 0) linhas.push(`+ ${resto} outro(s) motivo(s) — clique para ver`);
    // O saldo sem explicação é o que de fato precisa de investigação: se
    // some, o analista sabe que a lista acima fecha a conta inteira.
    if (Math.abs(diag.naoExplicado) >= 0.01) {
      linhas.push(`sem motivo identificado: ${fmtKgSigned(diag.naoExplicado)}`);
    }
  }
  return linhas.join('<br>');
}

// Registros dos botões de detalhamento (.bdm-trigger) ficam AQUI, não no
// HTML: antes cada botão levava a lista inteira em data-entries (JSON + URL
// encode) — 103 MB de HTML num mês de Analítico, 312 MB em três, e o tempo
// ia quase todo em montar/parsear essa string. Agora o botão leva só
// data-bdm="<id>" e o modal busca a lista neste Map.
const _bdmDados = new Map();
let _bdmSeq = 0, _bdmVarredura = null;
function _bdmGuardar(dados) {
  const id = String(++_bdmSeq);
  _bdmDados.set(id, dados);
  if (!_bdmVarredura) { const ate = _bdmSeq; _bdmVarredura = setTimeout(() => _bdmVarrer(ate), 60000); }
  return id;
}
// Solta as listas de botões que saíram da tela (re-render, troca de
// período). Só ids criados há 60 s ou mais — HTML recém-montado ainda pode
// não ter entrado no DOM. ids guardados em data-orig-bdm/data-orig-html
// (Ocultar dias sem lançamento, que restaura depois) contam como vivos.
// ponytail: varre o documento inteiro a cada minuto de uso; trocar por
// limpeza explícita no re-render se isso aparecer em perfil.
function _bdmVarrer(ate) {
  _bdmVarredura = null;
  const vivos = new Set();
  document.querySelectorAll('[data-bdm]').forEach(el => vivos.add(el.dataset.bdm));
  document.querySelectorAll('[data-orig-bdm]').forEach(el => vivos.add(el.dataset.origBdm));
  document.querySelectorAll('[data-orig-html]').forEach(el => {
    for (const m of el.dataset.origHtml.matchAll(/data-bdm="(\d+)"/g)) vivos.add(m[1]);
  });
  for (const id of _bdmDados.keys()) if (Number(id) <= ate && !vivos.has(id)) _bdmDados.delete(id);
  // Botões criados depois do corte ainda não puderam ser julgados: nova
  // rodada só para eles. Sem botão novo, a próxima _bdmGuardar reagenda.
  if (_bdmSeq > ate && !_bdmVarredura) { const prox = _bdmSeq; _bdmVarredura = setTimeout(() => _bdmVarrer(prox), 60000); }
}
// Lê entries/fechExcluidos/diag de um botão: do Map (data-bdm) ou, para
// quem ainda grava no atributo (Dashboard Gerencial), do dataset como antes.
function _bdmLer(trigger) {
  const d = trigger.dataset.bdm && _bdmDados.get(trigger.dataset.bdm);
  if (d) return d;
  const parse = (v, padrao) => { try { return JSON.parse(decodeURIComponent(v)); } catch (e) { return padrao; } };
  return {
    entries: parse(trigger.dataset.entries || '[]', []),
    fechExcluidos: parse(trigger.dataset.fechExcluidos || '[]', []),
    diag: parse(trigger.dataset.diag || '', null),
  };
}

function buildAnaliticoDetailBreakdown(entries, total, colorVar, title, localCount = null, mat = '', central = '', fechExcluidos = [], localTotal = null, diag = null) {
  if (!entries.length && !(fechExcluidos && fechExcluidos.length)) {
    // Sem movimento no SAP mas COM lançamento na PUZL, o "—" sozinho
    // esconderia justamente a divergência que o indicador existe para
    // mostrar. Marca o alerta ao lado — sem botão, porque não há
    // movimentação nenhuma para detalhar no modal.
    if (localTotal !== null && Math.abs(num(localTotal)) > 0) {
      const dv = _bdmDivergencia(0, localTotal, diag);
      return `<span class="analitico-detail-empty">—</span> <i class="ti ${dv.icon} bdm-icon bdm-icon-cmp" style="color:${dv.color}" data-diff-tip-html="${escapeHtml(_bdmDivergenciaTipHtml(dv, 0, localTotal, entries, localCount, diag))}"></i>`;
    }
    return `<span class="analitico-detail-empty">—</span>`;
  }


  // Ícone do botão: quando existe total da PUZL para confrontar (colunas
  // Entradas e Saídas da VISÃO MICRO), ele deixa de ser um enfeite de
  // "abrir detalhes" e vira o INDICADOR de conferência — bate com o SAP
  // (check verde) ou diverge (triângulo âmbar / círculo vermelho), mesma
  // régua do rodapé do modal (ver _bdmDivergencia). Sem esse dado — coluna
  // Ajustes, breakdown diário — segue o ícone neutro de antes.
  let iconHtml  = '<i class="ti ti-table-options bdm-icon"></i>';
  // O botão segue com a dica nativa de sempre: a conferência inteira mora
  // no balão do número, e repeti-la aqui daria dois tooltips dizendo o
  // mesmo por cima do outro.
  const btnTitle = 'Clique para ver detalhes';
  // Tooltip do NÚMERO: PUZL, SAP e a diferença com o indicador, no balão
  // flutuante do sistema (data-diff-tip-html, ver _ensureFloatTip) — o
  // mesmo visual dos badges AUSENTE, não o `title` nativo, que não
  // aceitaria nem quebra de linha nem o ícone colorido.
  //
  // O `title=""` vazio junto é proposital e NÃO é sobra: sem ele o
  // navegador subiria até o botão e mostraria o title dele por cima do
  // balão — dois tooltips na mesma passada de mouse. Vazio, o span declara
  // "não tenho dica nativa" e a herança para aqui.
  let totalTipAttr = '';
  if (localTotal !== null) {
    // Confronta o SAP COMPARÁVEL, não o total cheio da coluna: a coluna
    // mostra o movimento líquido de estoque (transferência incluída, que é
    // o certo para o saldo), mas a PUZL não tem transferência nenhuma — ver
    // diagnosticarDivergenciaSapPuzl. Sem diagnóstico, cai no total cheio,
    // que é o comportamento de antes.
    const sapCmp = (diag && diag.sapComparavel != null) ? diag.sapComparavel : total;
    const dv = _bdmDivergencia(sapCmp, localTotal, diag);
    iconHtml = `<i class="ti ${dv.icon} bdm-icon bdm-icon-cmp" style="color:${dv.color}"></i>`;
    // Passa o total CHEIO: o balão mostra o número da coluna na linha "SAP"
    // e deriva o comparável do próprio diag — ver _bdmDivergenciaTipHtml.
    totalTipAttr = ` title="" data-diff-tip-html="${escapeHtml(_bdmDivergenciaTipHtml(dv, total, localTotal, entries, localCount, diag))}"`;
  }

  // O diagnóstico viaja para o modal junto com as entries (_bdmDados). Só os
  // campos que a seção Diagnóstico usa — o objeto inteiro seguraria os
  // registros crus da PUZL na memória à toa.
  // sapComparavel / sapCount / transfExcluidas viajam junto: o rodapé e a
  // linha "Registros" do modal decidem por eles qual é a base da
  // comparação. Sem esses campos o modal caía no fallback (somar as linhas
  // exibidas, que inclui transferência) e mostrava um SAP diferente do que
  // o balão da mesma célula mostrava — dois números para a mesma coisa.
  const diagModal = (diag && diag.motivos)
    ? {
        motivos: diag.motivos,
        naoExplicado: diag.naoExplicado,
        tudoExplicado: diag.tudoExplicado,
        sapComparavel: diag.sapComparavel,
        sapCount: diag.sapCount,
        transfExcluidas: diag.transfExcluidas
      }
    : null;
  const bdmId = _bdmGuardar({ entries, fechExcluidos: (fechExcluidos && fechExcluidos.length) ? fechExcluidos : [], diag: diagModal });

  return `
    <button class="bdm-trigger" style="color:${colorVar}"
      onclick="event.stopPropagation(); openBreakdownModal(event.currentTarget)"
      data-bdm="${bdmId}"
      data-title="${escapeHtml(title)}"
      data-color="${escapeHtml(colorVar)}"
      data-local-count="${localCount === null ? '' : localCount}"
      data-local-total="${localTotal === null ? '' : localTotal}"
      data-mat="${escapeHtml(mat)}"
      data-central="${escapeHtml(central)}"
      title="${escapeHtml(btnTitle)}">
      <span class="bdm-total"${totalTipAttr}>${fmtKgSigned(total)}</span>
      ${iconHtml}
    </button>`;
}

// ── Breakdown Modal ─────────────────────────────────────────
// ── Transferência entre centros (861/862): índice de pares ──────────────
// 862 (saída no centro de compra) e 861 (entrada no centro destino) são
// gerados juntos pelo SAP, com a MESMA referência (a NF de transferência
// gerada pelo 862), mesmo usuário, mesma data de lançamento e mesmo peso —
// só mudam a central e o sinal do peso. Dado um registro 861 ou 862,
// localizamos o registro do código complementar com o mesmo pedido +
// material + referência + peso, pra exibir "qual é o movimento relacionado"
// na mesma linha do modal de Movimentações SAP.
//
// state.sap pode ter 600k+ registros (ver getSapDuplicateKeys) — nada de
// .find() linear a cada linha do modal. Constrói uma vez um Map de
// "código-alvo|pedido|material|referência|peso" → central, com cache
// invalidado junto com o resto do índice SAP (invalidateSapIndex, abaixo).
//
// PEDIDO entra na chave e a DT. LANÇAMENTO sai dela (Hugo, 28/08/2026):
// o pedido de compra é o mesmo nos dois lados e é o identificador mais
// forte da transferência, enquanto a data de lançamento pode divergir
// quando o centro destino lança o 861 num dia posterior ao 862 — prendê-la
// na chave transformaria par legítimo em órfão. Peso entra em valor
// ABSOLUTO porque o sinal é justamente o que difere os dois lados (861
// entra positivo, 862 sai negativo); casar o peso cru nunca daria par.
//
// Pedido VAZIO não invalida o pareamento: a coluna só existe nos arquivos
// MB51 que trazem o cabeçalho "Pedido" (ver COL_DEFS.pedido em
// buildSapColumnMap, dashboard.js), então em base importada antes dela os
// dois lados ficam vazios e continuam casando pelos demais campos.
let _transferPairCache = null;
let _transferPairCacheVersion = -1;

function _invalidateTransferPairCache() {
  _transferPairCache = null;
  _transferPairCacheVersion = -1;
}

// Chave única dos dois lados. Usada na construção do índice e na busca —
// mesma função nos dois lugares, pra normalização não divergir.
function _transferPairKey(cod, pedido, mat, ref, absPeso) {
  return [
    cod,
    String(pedido || '').trim().toUpperCase(),
    mat || '',
    String(ref).trim().toUpperCase(),
    absPeso.toFixed(3)
  ].join('|');
}

function getTransferPairIndex() {
  const currentVersion = (state.sap || []).length;
  if (_transferPairCache && _transferPairCacheVersion === currentVersion) {
    return _transferPairCache;
  }
  const idx = new Map();
  (state.sap || []).forEach(s => {
    const cod = normMov(s.movimento);
    if (cod !== '861' && cod !== '862') return;
    const ref = (s.ref && String(s.ref).trim()) ? String(s.ref).trim() : String(s.documento || '').trim();
    if (!ref) return;
    const key = _transferPairKey(cod, s.pedido, s.material, ref, Math.abs(num(s.peso)));
    // Referência de transferência é única — em tese só existe 1 registro
    // por chave. Mantém o primeiro em caso de dado inesperado.
    if (!idx.has(key)) idx.set(key, s.central || '—');
  });
  _transferPairCache = idx;
  _transferPairCacheVersion = currentVersion;
  return _transferPairCache;
}

/**
 * Dado um registro 861 ou 862 (código + pedido + material + referência +
 * peso), retorna o código complementar e a central onde ele foi lançado —
 * ou null se não houver correspondência (dado incompleto/fora do que foi
 * importado, ou algum dos campos não batendo com o outro lado).
 *
 * O pedido vem do `extra` do toEntry (valor cru de s.pedido, ver
 * analitico.js/inventario.js) — mesmo campo que o índice indexa.
 */
function findTransferPairCentral(cod, ref, mat, extra, peso) {
  const targetCod = cod === '861' ? '862' : cod === '862' ? '861' : null;
  if (!targetCod || !ref) return null;
  const idx = getTransferPairIndex();
  const key = _transferPairKey(targetCod, extra && extra.pedido, mat, ref, Math.abs(num(peso)));
  const central = idx.get(key);
  return central ? { cod: targetCod, central } : null;
}

// ── Transferência entre materiais (309) ──────────────────────────────────
// Diferente do 861/862, os DOIS lados usam o MESMO código (309) — só o
// sinal do peso distingue quem é o material DE (saída, peso negativo) e
// quem é o PARA (entrada, peso positivo). Não há referência compartilhada
// pra usar como chave, então o par é localizado por: mesma central + mesmo
// depósito + mesmo usuário + TODAS as datas (documento, lançamento,
// registro) + mesmo |peso| — com sinal OPOSTO (o material, por definição,
// é diferente entre os dois lados, então nunca entra na chave de busca).
let _matTransferPairCache = null;
let _matTransferPairCacheVersion = -1;

function _invalidateMatTransferPairCache() {
  _matTransferPairCache = null;
  _matTransferPairCacheVersion = -1;
}

function _matTransferPairKey(central, deposito, usuario, dtDoc, dtLanc, dtReg, absPeso, sign) {
  return [
    String(central  || '').trim().toUpperCase(),
    String(deposito || '').trim().toUpperCase(),
    String(usuario  || '').trim().toUpperCase(),
    String(dtDoc    || '').trim(),
    String(dtLanc   || '').trim(),
    String(dtReg    || '').trim(),
    absPeso.toFixed(3),
    sign
  ].join('||');
}

function getMatTransferPairIndex() {
  const currentVersion = (state.sap || []).length;
  if (_matTransferPairCache && _matTransferPairCacheVersion === currentVersion) {
    return _matTransferPairCache;
  }
  const idx = new Map();
  (state.sap || []).forEach(s => {
    if (normMov(s.movimento) !== '309') return;
    const peso = num(s.peso);
    if (!peso) return;
    const key = _matTransferPairKey(
      s.central, s.deposito, s.usuario, s.dtDoc, s.dtLanc, s.dtReg,
      Math.abs(peso), peso > 0 ? '+' : '-'
    );
    // Em tese só existe 1 registro por chave (mesma central/depósito/
    // usuário/datas/peso só deveria repetir numa transferência real).
    // Mantém o primeiro em caso de dado inesperado.
    if (!idx.has(key)) idx.set(key, s.material || '—');
  });
  _matTransferPairCache = idx;
  _matTransferPairCacheVersion = currentVersion;
  return _matTransferPairCache;
}

/**
 * Dado um registro 309 (central + campos extra do toEntry + peso com
 * sinal), retorna o material do lado complementar da transferência — ou
 * null se não houver correspondência.
 */
function findMaterialTransferPair(central, usuario, extra, peso) {
  if (!peso || !extra) return null;
  const targetSign = peso > 0 ? '-' : '+'; // procura sempre o lado OPOSTO
  const idx = getMatTransferPairIndex();
  const key = _matTransferPairKey(
    central, extra.deposito, usuario, extra.dtDoc, extra.dtLanc, extra.dtReg,
    Math.abs(peso), targetSign
  );
  const material = idx.get(key);
  return material ? { material } : null;
}

// ── DAI (Documento de Ajuste de Inventário) pelo documento SAP ───────────
// Todo AJUSTE manual (nivelar estoque por perda, balança, coleta, etc.)
// nasce de uma DAI: o analista gera a DAI nas Ocorrências e preenche nela o
// MESMO nº de documento que o SAP devolveu — o mesmo que aparece na coluna
// Documento deste modal. Quando os dois batem, a célula vira um link para o
// detalhe da ocorrência da DAI (ver abrirDaiPorDocumentoSap).
//
// Só dígitos e sem zeros à esquerda dos dois lados: o SAP ora exporta o
// documento cru, ora zero-padded, e o campo da DAI só aceita dígitos
// (_daiSomenteDigitos em dai.js).
function _normDocSap(doc) {
  return String(doc || '').replace(/\D/g, '').replace(/^0+/, '');
}

// documento SAP normalizado → { daiId, itemId, rotulo }.
// Sem cache de propósito: o caso comum é o analista preencher/corrigir o nº
// SAP de uma DAI existente (editarSapDai), o que não muda a quantidade de
// DAIs — qualquer cache versionado por length nasceria velho. A lista de
// DAIs é pequena (dezenas), então reconstruir na abertura do modal e no
// clique custa menos que manter invalidação.
function _daiIndexPorDocumentoSap() {
  const idx = new Map();
  (state.ajustesSistemicos || []).forEach(dai => {
    const itens = (typeof _daiGetItens === 'function') ? _daiGetItens(dai) : (dai.itens || []);
    itens.forEach(it => {
      if (!it || it.sapDocumento === 'PENDENTE') return;
      const doc = _normDocSap(it.sapDocumento);
      if (!doc) return;
      // Primeiro vence: o mesmo documento em duas DAIs é erro de
      // preenchimento, não caso de uso — abrir a primeira é melhor que
      // não abrir nenhuma.
      if (!idx.has(doc)) idx.set(doc, { daiId: dai.id, itemId: it.id || null, rotulo: dai.tag || dai.numero || '' });
    });
  });
  return idx;
}

// Abre o detalhe da ocorrência da DAI que registrou este documento SAP.
// A DAI em si não tem modal próprio — ela é exibida dentro do modal de
// detalhe da ocorrência vinculada (seção .oc-detail-dai, ocorrencias.js),
// que já destaca o item correspondente quando a ocorrência é por item.
function abrirDaiPorDocumentoSap(doc) {
  const hit = _daiIndexPorDocumentoSap().get(_normDocSap(doc));
  if (!hit) { toast('Nenhuma DAI encontrada para o documento ' + doc, 'error'); return; }
  const ocs = (state.ocorrencias || []).filter(o => o.daiId === hit.daiId);
  // DAI com uma ocorrência por item: abre a do item que tem ESTE documento.
  // DAI com ocorrência única: cai na primeira, que cobre o DAI inteiro.
  const oc = (hit.itemId && ocs.find(o => o.daiItemId === hit.itemId)) || ocs[0];
  if (!oc || typeof openOcDetailModal !== 'function') {
    toast('DAI localizada, mas a ocorrência vinculada não está carregada.', 'error');
    return;
  }
  // O modal de Movimentações (.bdm-overlay, z 600) continua ABERTO por
  // baixo — fechar tiraria o analista do lugar em que ele estava
  // conferindo. A classe sobe a família .modal-overlay acima dele (ver
  // css/modules.css); closeOcDetailModal a remove.
  document.body.classList.add('bdm-modal-acima');
  openOcDetailModal(oc.id);
}

// Renderiza a seção "Diagnóstico" do resumo do modal: a lista COMPLETA dos
// motivos da divergência PUZL × SAP (o balão da coluna mostra só os dois
// maiores — ver _bdmDivergenciaTipHtml), cada um com quanto explica em kg,
// quantos registros envolve e uma lista expansível com o rastro documento a
// documento. Ver diagnosticarDivergenciaSapPuzl para como cada motivo é
// identificado.
// Lista registro a registro de um motivo (o "rastro" do diagnóstico).
// Compartilhada entre o modal (_bdmDiagnosticoHtml) e a seção de
// divergências do card (buildDiagDivergenciaSection) — mesmas colunas nos
// dois lugares, para o analista reconhecer o registro de um no outro.
function _bdmDiagListaHtml(detalhes) {
  // Célula cortada por ellipsis (ver .bdm-diag-item > span) leva o valor
  // inteiro no title — razão social de fornecedor não cabe em coluna
  // nenhuma e não pode ficar inalcançável.
  const cel = (v, cls) => {
    const txt = String(v || '—');
    return `<span class="${cls}" title="${escapeHtml(txt)}">${escapeHtml(txt)}</span>`;
  };
  return `
    <div class="bdm-diag-list">
      <div class="bdm-diag-item bdm-diag-item--head">
        <span>Mov.</span><span>Ref.</span><span>Pedido / Forn.</span>
        <span>Doc MIGO</span><span>Data</span><span>Peso</span><span>Obs.</span>
      </div>
      ${detalhes.map(d => `
      <div class="bdm-diag-item">
        <span>${d.cod ? movBadgeHtml(d.cod, 'sm') : ''}</span>
        ${cel(d.ref,    'td-mono')}
        ${cel(d.pedido, 'td-mono td-muted')}
        ${cel(d.doc,    'td-mono td-muted')}
        ${cel(d.dt,     'td-mono td-muted')}
        ${d.semFator
          ? `<span class="td-mono" style="color:var(--amber)" title="Sem fator de conversão cadastrado para ${escapeHtml(String(d.um || ''))} — valor exibido na unidade original, sem conversão"><i class="ti ti-alert-triangle" style="font-size:10px;margin-right:2px;vertical-align:middle"></i>${_fmtNum2(d.kg)} ${escapeHtml(String(d.um || ''))}</span>`
          : `<span class="td-mono" style="color:${movValorCor(d.kg)}">${fmtKgSigned(d.kg)}</span>`}
        ${cel(d.nota,   'td-muted')}
      </div>`).join('')}
    </div>`;
}

function _bdmDiagnosticoHtml(diag) {
  if (!diag || !diag.motivos || !diag.motivos.length) return '';

  const linhas = diag.motivos.map(m => {
    const est = DIAG_TOM_ICONE[m.tom] || DIAG_TOM_ICONE.alerta;
    // Motivo sem detalhe nenhum (não deveria acontecer) não ganha <details>
    // vazio — melhor a linha sozinha do que um expansor que abre em branco.
    const det = (m.detalhes && m.detalhes.length)
      ? `<details class="bdm-diag-details">
          <summary>Ver ${m.detalhes.length}${m.count > m.detalhes.length ? ` de ${m.count}` : ''} registro(s)</summary>
          ${_bdmDiagListaHtml(m.detalhes)}
        </details>`
      : '';
    return `
      <div class="bdm-diag-motivo">
        <div class="bdm-diag-head">
          <i class="ti ${est.icon}" style="color:${est.cor}"></i>
          <span class="bdm-diag-label">${escapeHtml(m.label)}</span>
          <span class="bdm-diag-kg" style="color:${movValorCor(m.kg)}">${fmtKgSigned(m.kg)}</span>
          <span class="bdm-diag-count">${m.count} reg.</span>
        </div>
        ${det}
      </div>`;
  }).join('');

  // O saldo sem explicação é o que sobra para investigar na mão. Quando é
  // zero ele some: dizer "sem motivo identificado: 0 kg" só ocuparia linha.
  const sobra = Math.abs(num(diag.naoExplicado)) >= 0.01
    ? `<div class="bdm-diag-motivo bdm-diag-sobra">
        <div class="bdm-diag-head">
          <i class="ti ti-help-circle" style="color:var(--text3)"></i>
          <span class="bdm-diag-label">Sem motivo identificado</span>
          <span class="bdm-diag-kg" style="color:${movValorCor(diag.naoExplicado)}">${fmtKgSigned(diag.naoExplicado)}</span>
          <span class="bdm-diag-count">—</span>
        </div>
      </div>`
    : '';

  // Transferência e a entrada que ela levou embora não são motivo — ficaram
  // FORA da comparação (ver diagnosticarDivergenciaSapPuzl). Aparecem no
  // rodapé da seção só para o analista fechar a conta com o total cheio da
  // coluna, que continua incluindo tudo.
  const tx = diag.transfExcluidas;
  const foraHtml = (tx && tx.count)
    ? `<div class="bdm-diag-motivo bdm-diag-sobra">
        <div class="bdm-diag-head">
          <i class="ti ti-arrows-right-left" style="color:var(--text3)"></i>
          <span class="bdm-diag-label">Fora da comparação — a PUZL não registra transferência</span>
          <span class="bdm-diag-kg" style="color:var(--text3)">${fmtKgSigned(tx.kg)}</span>
          <span class="bdm-diag-count">${tx.count} reg.</span>
        </div>
      </div>`
    : '';

  // COLAPSADO por padrão, numa linha só. O diagnóstico é consulta
  // ocasional; aberto sempre, ele empurrava a tabela — que é o conteúdo
  // principal do modal — para três linhas visíveis (Hugo, 01/09/2026).
  // O resumo do <summary> diz o essencial sem precisar abrir: quantos
  // motivos e qual o maior deles.
  const n = diag.motivos.length;
  const maior = diag.motivos[0];
  const resumo = `${n} motivo${n === 1 ? '' : 's'} · maior: ${escapeHtml(maior.curto || maior.label)} ${fmtKgSigned(maior.kg)}`;

  return `
    <details class="bdm-diag-box">
      <summary class="bdm-diag-summary">
        <i class="ti ti-info-circle" style="color:var(--accent)"></i>
        <span class="bdm-diag-titulo">Diagnóstico</span>
        <span class="bdm-diag-resumo">${resumo}</span>
        <i class="ti ti-chevron-down bdm-diag-chev"></i>
      </summary>
      <div class="bdm-diag-motivos">${linhas}${sobra}${foraHtml}</div>
    </details>`;
}

// ═══════════════════════════════════════════════════════════════════════════
// SEÇÃO "DIVERGÊNCIAS PUZL × SAP" DO CARD (Visão Micro)
// ═══════════════════════════════════════════════════════════════════════════
// O mesmo diagnóstico do modal (diagnosticarDivergenciaSapPuzl), trazido
// para dentro do card e agrupado POR MATERIAL (decisão do Hugo, 09/10/2026):
// no modal ele ficava três cliques abaixo da tabela e passava despercebido.
// Não recalcula nada — recebe os diags que buildCentralCard já calculou
// para as colunas Entradas/Saídas.
//
// Divide os motivos em dois grupos:
//   • ACIONÁVEIS — erro/alerta e o saldo sem motivo. Ficam à vista.
//   • ESTRUTURAIS — duplicata já estornada e transferência fora da
//     comparação. Não pedem ação; ficam recolhidos no fim (decisão do Hugo).
// NF/OS ausente no SAP não repete a lista: aponta para o botão de
// pendentes da seção Integração SAP logo abaixo (decisão do Hugo).
const DIAG_SEM_ACAO = new Set(['duplicada-estornada']);

// Grupos de cada card, guardados fora do DOM até o analista abrir o modal
// (openDiagMotivoModal): o rastro de dezenas de materiais × até 40
// registros por motivo não precisa existir em HTML enquanto ninguém olha.
// Chave determinística (card + grupo), então cada render sobrescreve a
// anterior em vez de acumular.
const _diagSecStore = new Map();
// Corpo do card que abriu o modal — de onde saem a tabela (Ver
// movimentações) e o chip de pendentes.
let _dgmCardBody = null;

// Abre o modal de Movimentações da célula Entradas/Saídas daquela linha da
// tabela do card, com o Diagnóstico já expandido — o mesmo modal de clicar
// na célula, para os dois caminhos nunca mostrarem coisas diferentes.
function _diagSecAbrirModal(btn) {
  const { central, mat, lado } = btn.dataset;
  const body = _dgmCardBody;
  closeDiagMotivoModal();
  const row  = body && [...body.querySelectorAll('tr.material-row')]
    .find(tr => tr.dataset.central === central && tr.dataset.material === mat);
  // Colunas 4 = Entradas, 5 = Saídas (ver o <thead> de buildCentralCard).
  const trig = row && row.children[lado === 'sai' ? 5 : 4]?.querySelector('.bdm-trigger');
  if (!trig) { if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  trig.dataset.abrirDiag = '1';
  trig.click();
}

function _diagSecVerPendentes(btn, tipo) {
  const body = btn.closest('.micro-filial-body');
  const chip = body && body.querySelector(`.pend-integ-chip[data-tipo="${tipo}"][data-items]`);
  if (chip) chip.click();
  else body?.querySelector('.pend-integ-section')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function openDiagMotivoModal(row) {
  const g = _diagSecStore.get(row.dataset.k);
  const overlay = document.getElementById('dgm-overlay');
  if (!g || !overlay) return;
  _dgmCardBody = row.closest('.micro-filial-body');

  document.getElementById('dgm-title').textContent = g.titulo;
  document.getElementById('dgm-sub').textContent = g.sub;
  const LADO = { ent: 'Entradas', sai: 'Saídas' };
  document.getElementById('dgm-body').innerHTML = g.blocos.map(b => `
    <div class="dgm-bloco">
      <div class="dgm-bloco-head">
        <span class="dgm-bloco-nome">${escapeHtml(b.nome)}</span>
        <span class="diagsec-lado-tag diagsec-lado-${b.lado}">${LADO[b.lado]}</span>
        ${b.info ? `<span class="dgm-bloco-info">${escapeHtml(b.info)}</span>` : ''}
        <span class="dgm-bloco-kg">${b.kg === null ? '' : fmtKgSigned(b.kg, 0)}</span>
        <button class="diagsec-link" data-central="${escapeHtml(b.central)}" data-mat="${escapeHtml(b.mat)}" data-lado="${b.lado}"
          onclick="_diagSecAbrirModal(this)" title="Abre as movimentações com o diagnóstico expandido">
          Ver movimentações <i class="ti ti-external-link"></i>
        </button>
      </div>
      ${b.detalhes && b.detalhes.length ? _bdmDiagListaHtml(b.detalhes) : ''}
      ${b.detalhes && b.count > b.detalhes.length
        ? `<div class="dgm-bloco-nota">Mostrando ${b.detalhes.length} de ${b.count} — o restante está em “Ver movimentações”.</div>` : ''}
    </div>`).join('');

  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function closeDiagMotivoModal() {
  const overlay = document.getElementById('dgm-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

/**
 * Seção "Divergências PUZL × SAP" do card: UMA LINHA POR MOTIVO (e por
 * NF/OS — "NFs no SAP e não na PUZL" e "OS no SAP e não na PUZL" são
 * problemas de páginas diferentes), somando todos os materiais. Clicar na
 * linha abre o modal com os documentos agrupados por material (Hugo,
 * 09/10/2026). Pendente de integração abre o modal de pendentes que já
 * existe, na seção Integração SAP.
 *
 * @param {object[]} itens  { nome, central, mat, ent, sai } — ent/sai são
 *                          retornos de diagnosticarDivergenciaSapPuzl
 * @param {boolean}  isMat  card agrupado por material (itens são centrais)
 */
function buildDiagDivergenciaSection(itens, isMat = false) {
  const DOC = { ent: 'NF', sai: 'OS' };
  const LADO = { ent: 'Entradas', sai: 'Saídas' };
  const cardKey = itens.length ? (isMat ? `M|${itens[0].mat}` : `C|${itens[0].central}`) : '';
  const escopo  = itens.length ? (isMat ? itens[0].mat : itens[0].central) : '';
  const grupos = new Map();
  const grupo = (k, init) => { if (!grupos.has(k)) grupos.set(k, { kg: 0, count: 0, blocos: [], ...init }); return grupos.get(k); };
  const comDivergencia = new Set();

  itens.forEach(it => {
    ['ent', 'sai'].forEach(lado => {
      const d = it[lado];
      if (!d) return;
      const base = { nome: it.nome, central: it.central, mat: it.mat, lado };
      (d.motivos || []).forEach(m => {
        const estrut = m.tom === 'estrutural' || DIAG_SEM_ACAO.has(m.chave);
        const g = estrut
          ? grupo('estrut', { tipo: 'estrut', tom: 'estrutural' })
          : grupo(`${m.chave}|${lado}`, { tipo: 'motivo', chave: m.chave, lado, tom: m.tom, label: m.label });
        g.kg += m.kg; g.count += m.count;
        if (!estrut) comDivergencia.add(it);
        g.blocos.push({ ...base, kg: m.kg, count: m.count, detalhes: m.detalhes || [],
          info: estrut ? (m.curto || m.label) : _diagMotivoFrase(m, DOC[lado]) });
      });
      const sobra = Math.abs(num(d.naoExplicado)) >= 0.01 ? num(d.naoExplicado) : 0;
      if (sobra) {
        const g = grupo('sobra', { tipo: 'sobra', tom: 'erro' });
        g.kg += sobra;
        g.blocos.push({ ...base, kg: sobra, info: 'Nenhuma causa conhecida explica este saldo' });
        comDivergencia.add(it);
      }
      const fora = d.transfExcluidas;
      if (fora && fora.count) {
        const g = grupo('estrut', { tipo: 'estrut', tom: 'estrutural' });
        g.count += fora.count;
        g.blocos.push({ ...base, kg: fora.kg, count: fora.count, detalhes: fora.detalhes,
          info: `${fora.count} transferência${fora.count === 1 ? '' : 's'} fora da comparação` });
      }
    });
  });

  // Ordem: erros pelo tamanho em kg, depois alertas, depois o saldo sem
  // motivo e, por último, as estruturais.
  const ORDEM = { motivo: 0, sobra: 1, estrut: 2 };
  const lista = [...grupos.entries()].sort(([, a], [, b]) =>
    (ORDEM[a.tipo] - ORDEM[b.tipo])
    || ((a.tom === 'erro' ? 0 : 1) - (b.tom === 'erro' ? 0 : 1))
    || (Math.abs(b.kg) - Math.abs(a.kg)));

  const linhas = lista.map(([k, g]) => {
    const nomes = [...new Set(g.blocos.map(b => b.nome))];
    const qtd = `${nomes.length} ${isMat ? (nomes.length === 1 ? 'central' : 'centrais') : (nomes.length === 1 ? 'material' : 'materiais')}`;
    let icon, cor, titulo, acao = '', pendTipo = '';
    if (g.tipo === 'motivo') {
      const est = DIAG_TOM_ICONE[g.tom] || DIAG_TOM_ICONE.alerta;
      icon = est.icon; cor = est.cor;
      // Frase com a contagem do grupo inteiro (todos os materiais).
      titulo = _diagMotivoFrase({ chave: g.chave, count: g.count, label: g.label }, DOC[g.lado]);
      acao = DIAG_ACAO[g.chave] ? DIAG_ACAO[g.chave].replace(/\{doc\}/g, DOC[g.lado]) : '';
      if (g.chave === 'pendente') pendTipo = DOC[g.lado];
      g.titulo = titulo;
      g.sub = acao;
    } else if (g.tipo === 'sobra') {
      icon = 'ti-help-circle'; cor = 'var(--red)';
      titulo = 'Saldo sem motivo identificado';
      acao = 'Nenhuma causa conhecida explica a diferença — conferir nas movimentações.';
      g.titulo = titulo; g.sub = acao;
    } else {
      icon = 'ti-arrows-right-left'; cor = 'var(--text3)';
      titulo = 'Estruturais — sem ação necessária';
      acao = 'Duplicatas já estornadas e transferências, que a PUZL não registra.';
      g.titulo = titulo; g.sub = acao;
    }
    g.sub = escopo ? `${escopo} · ${g.sub}` : g.sub;
    _diagSecStore.set(`${cardKey}|${k}`, g);
    const click = pendTipo
      ? `_diagSecVerPendentes(this,'${pendTipo}')`
      : 'openDiagMotivoModal(this)';
    return `
      <div class="diagsec-linha${g.tipo === 'estrut' ? ' diagsec-linha--estrut' : ''}" data-k="${escapeHtml(`${cardKey}|${k}`)}"
        onclick="event.stopPropagation();${click}" title="${pendTipo ? `Abrir ${pendTipo === 'NF' ? 'NFs' : 'OS'} pendentes SAP` : 'Ver os documentos'}">
        <i class="ti ${icon}" style="color:${cor}"></i>
        <span class="diagsec-txt">
          <span class="diagsec-titulo">${escapeHtml(titulo)}</span>
          ${acao ? `<span class="diagsec-acao">${escapeHtml(acao)}</span>` : ''}
        </span>
        <span class="diagsec-qtd" title="${escapeHtml(nomes.join('\n'))}">${g.tipo === 'estrut' ? `${g.blocos.length} ocorrência${g.blocos.length === 1 ? '' : 's'}` : qtd}</span>
        <span class="diagsec-kg">${g.tipo === 'estrut' ? '' : fmtKgSigned(g.kg, 0)}</span>
        <i class="ti ${pendTipo ? 'ti-cloud-off' : 'ti-chevron-right'} diagsec-chev"></i>
      </div>`;
  }).join('');

  const n = comDivergencia.size;
  const resumo = n
    ? `<span class="diagsec-chip diagsec-chip--erro"><i class="ti ti-alert-circle"></i> ${n} ${isMat ? (n === 1 ? 'central' : 'centrais') : (n === 1 ? 'material' : 'materiais')} com divergência</span>
       <span class="diagsec-dica">Clique num motivo para ver os documentos</span>`
    : `<span class="pend-integ-chip pend-integ-chip-ok"><i class="ti ti-circle-check" style="font-size:13px"></i> PUZL e SAP batem em ${isMat ? 'todas as centrais' : 'todos os materiais'}</span>`;

  return `
    <div class="diagsec">
      <div class="micro-section-title"><i class="ti ti-stethoscope"></i> Divergências PUZL × SAP</div>
      <div class="diagsec-resumo">${resumo}</div>
      ${linhas ? `<div class="diagsec-lista">${linhas}</div>` : ''}
    </div>`;
}

// Renderiza o bloco de "Ajustes de Fechamento Mensal desconsiderados" no
// resumo do modal de breakdown (Entradas/Saídas por material) — mostra a
// soma de Peso e Custo Total, e uma lista expansível com cada registro
// individual (para o Hugo poder ver exatamente quais foram excluídos).
function _bdmFechExcluidosHtml(fechExcluidos) {
  if (!fechExcluidos || !fechExcluidos.length) return '';
  const { peso, custo } = (typeof somarPesoCustoSap === 'function')
    ? somarPesoCustoSap(fechExcluidos)
    : { peso: 0, custo: 0 };
  const itensHtml = fechExcluidos.map(r => `
    <div class="bdm-fech-item">
      <span class="td-mono" style="color:${num(r.peso) < 0 ? '#ef4444' : '#22c55e'}">${r.movimento || '—'}</span>
      <span class="td-muted">${r.pedido || '—'}</span>
      <span class="td-muted">${r.documento || '—'}</span>
      <span class="td-muted">${r.dtLanc || '—'}</span>
      <span class="td-mono">${fmtKg(num(r.peso))}</span>
      <span class="td-mono">${money(r.valorTotal || (num(r.custoUnit) * Math.abs(num(r.peso))))}</span>
    </div>`).join('');

  return `
    <div class="bdm-summary-row bdm-fech-row">
      <span class="bdm-summary-label">
        <i class="ti ti-calendar-check" style="color:var(--purple)"></i>
        Ajustes de Fechamento desconsiderados
      </span>
      <span class="bdm-summary-compare">
        <b>${fechExcluidos.length}</b> registro(s) &nbsp;·&nbsp;
        Peso: <b>${fmtKg(peso)}</b> &nbsp;·&nbsp;
        Custo Total: <b>${money(custo)}</b>
      </span>
    </div>
    <details class="bdm-fech-details">
      <summary>Ver registros desconsiderados</summary>
      <div class="bdm-fech-list">
        <div class="bdm-fech-item bdm-fech-item--head">
          <span>Mov.</span><span>Pedido</span><span>Doc MIGO</span><span>Dt. Lanç.</span><span>Peso</span><span>Custo Total</span>
        </div>
        ${itensHtml}
      </div>
    </details>`;
}

function openBreakdownModal(trigger) {
  const overlay   = document.getElementById('breakdown-modal-overlay');
  const titleEl   = document.getElementById('bdm-title');
  const summaryEl = document.getElementById('bdm-summary');
  const searchEl  = document.getElementById('bdm-search-input');
  const tbody     = document.getElementById('bdm-tbody');
  const totalEl   = document.getElementById('bdm-total-val');
  const labelEl   = document.getElementById('bdm-footer-label');
  if (!overlay || !titleEl || !tbody || !totalEl) return;

  // Diagnóstico da divergência, calculado no card (onde os registros crus da
  // PUZL estão à mão) e trazido pronto — ver diagnosticarDivergenciaSapPuzl.
  // Cópia rasa das listas: o modal pode reordenar/filtrar sem mexer no Map.
  const _bdm = _bdmLer(trigger);
  let entries = [..._bdm.entries];
  let fechExcluidos = [..._bdm.fechExcluidos];
  let diag = _bdm.diag;
  // Aberto pela seção de divergências do card (_diagSecAbrirModal): o
  // analista veio justamente pelo diagnóstico, então ele já abre expandido.
  // Flag de uso único — o próximo clique direto na célula volta ao padrão.
  const abrirDiag = !!trigger.dataset.abrirDiag;
  delete trigger.dataset.abrirDiag;
  const title      = trigger.dataset.title  || '';
  const colorVar   = trigger.dataset.color  || 'var(--text)';
  const localCountRaw = trigger.dataset.localCount;
  const localCount = localCountRaw === '' || localCountRaw == null ? null : Number(localCountRaw);
  const mat        = trigger.dataset.mat    || '';
  const central    = trigger.dataset.central || '';
  // Ativado pelos cards de KPI do Dashboard Gerencial (Compras/Consumo, ver
  // _dgVgBotaoDetalhado em dashboard.js): a lista cobre o PERÍODO INTEIRO,
  // todas as centrais e materiais de uma vez — sem essas duas colunas a
  // mais não daria pra saber de quem é cada linha (o resto do modal foi
  // desenhado pra um par (central, material) já fixo, mostrado só no
  // título/contexto de fora). O pareamento de transferência 861/862/309
  // (findTransferPairCentral/findMaterialTransferPair) usa o `mat`/`central`
  // ÚNICOS do modal pra casar o complementar — aqui eles vêm vazios de
  // propósito, então uma transferência pode aparecer "sem par encontrado"
  // mesmo quando o par existe (limitação aceita: o valor de ver TODAS as
  // centrais numa lista só supera a precisão do pareamento neste modo).
  const mostrarCentralMaterial = trigger.dataset.mostrarCentralMaterial === '1';
  // Card Ajustes do Gerencial: coluna de Justificativa + linha expansível
  // com a DAI (ver _dgVgAjusteDetalheHtml em dashboard.js).
  const detalheAjuste = trigger.dataset.detalheAjuste === '1';

  // Cabeçalho ganha (ou perde) as 2 colunas extras a cada abertura — o
  // modal é um único overlay fixo reaproveitado entre chamadas (ver
  // index.html), então sem remover antes de inserir, abrir uma vez no modo
  // agregado e depois no modo normal deixaria as colunas "grudadas".
  const theadRow = document.querySelector('#bdm-thead tr');
  if (theadRow) {
    theadRow.querySelectorAll('.bdm-th-extra').forEach(th => th.remove());
    if (mostrarCentralMaterial) {
      theadRow.insertAdjacentHTML('afterbegin',
        '<th class="bdm-th-extra" data-sort-col="central">Central <i class="ti ti-selector mod-sort-icon"></i></th>'
        + '<th class="bdm-th-extra" data-sort-col="material">Material <i class="ti ti-selector mod-sort-icon"></i></th>');
    }
    if (detalheAjuste) {
      theadRow.insertAdjacentHTML('afterbegin',
        '<th class="bdm-th-extra" data-sort-col="just">Justificativa <i class="ti ti-selector mod-sort-icon"></i></th>');
    }
    // Usuário/Pedido/Doc MIGO/Dt. Registro somem no modo agregado (pedido
    // do Hugo) — fazem sentido no par (central, material) fixo do
    // Analítico/Inventário, mas viram ruído numa lista de milhares de
    // linhas cobrindo o período inteiro. As colunas continuam lá pra quem
    // abre o modal do jeito normal (mostrarCentralMaterial=false).
    ['usuario', 'pedido', 'documento', 'dtReg'].forEach(col => {
      const th = theadRow.querySelector(`th[data-sort-col="${col}"]`);
      if (th) th.style.display = mostrarCentralMaterial ? 'none' : '';
    });
  }

  titleEl.textContent = title + ' — Movimentações';

  // ── Ordena por Dt. Lançamento, mais recente primeiro ─────────────────────
  // Registros sem data parseável (raro — dado incompleto) vão pro final,
  // não interferem na ordenação dos que têm data.
  entries.sort((a, b) => {
    const dtA = parseDate((a[5] && a[5].dtLanc) || a[4] || '');
    const dtB = parseDate((b[5] && b[5].dtLanc) || b[4] || '');
    if (!dtA && !dtB) return 0;
    if (!dtA) return 1;
    if (!dtB) return -1;
    return dtB - dtA;
  });

  // Códigos de movimento selecionados nos chips do resumo. Set VAZIO = sem
  // filtro (mostra tudo), não "esconde tudo" — é o estado inicial de toda
  // abertura do modal. Multi-seleção: ver 861+862 juntos (os dois lados de
  // uma transferência) é leitura corriqueira, então clicar num segundo chip
  // SOMA ao filtro em vez de trocar a seleção.
  const codsFiltro = new Set();
  // Mesma lógica (Set vazio = sem filtro) pros chips de Justificativa.
  const statusFiltro = new Set();

  // ── Sub-filtro do 862: TODOS | COM DESTINO | SEM DESTINO ────────────────
  // Um 862 é a saída da transferência; o 861 do outro centro é a chegada.
  // Quando o par não é encontrado no SAP importado a linha sai marcada "sem
  // par encontrado" — e caçar justamente essas é auditoria corriqueira
  // (pedido do Hugo, 01/09/2026), hoje só possível varrendo a tabela no
  // olho. O sub-filtro age SOMENTE sobre as linhas 862: os demais códigos
  // continuam governados pelos chips, então "só 862 + sem destino" isola os
  // órfãos sem esconder o resto quando o chip do 862 nem está ligado.
  let destino862 = 'todos'; // 'todos' | 'com' | 'sem'

  // ── Resumo fixo (sempre visível, abaixo do título) ───────────────────────
  // 1) Quais códigos de MOVIMENTO compõem o total e quantos registros cada
  //    um contribui — visão rápida do que está sendo contabilizado.
  // 2) Comparação entre a quantidade de registros SAP mostrados aqui e a
  //    quantidade de registros cadastrados na página local (Entradas/Saídas)
  //    para o MESMO material + central + período — ajuda a identificar
  //    divergência de cadastro sem precisar abrir a página separadamente.
  //    Quando o chamador não tem esse dado (localCount === null — caso do
  //    Inventário e do detalhamento por dia), a comparação é omitida em vez
  //    de mostrar um "0 registros" enganoso. Sempre reflete o TOTAL real
  //    (não muda com a busca abaixo).
  if (summaryEl) {
    const codCounts = new Map();
    entries.forEach(([cod]) => codCounts.set(cod, (codCounts.get(cod) || 0) + 1));
    const codsOrdenados = [...codCounts.entries()].sort((a, b) => b[1] - a[1]);

    const sapCount = entries.length;
    // Lado local identificado pelo SISTEMA de origem (PUZL), não pela página
    // — é assim que o contraponto ao SAP é chamado no resto do app (ver
    // "Registros PUZL sem correspondência no SAP", em Pendências). Diz de
    // qual página vieram logo em seguida, para não perder a referência.
    const localLabel = title === 'Saídas' ? 'na PUZL (página Saídas)' : 'na PUZL (página Entradas)';
    // O confronto com a PUZL usa a contagem LÍQUIDA do SAP, não a bruta
    // (ver _bdmContagemLiquida): a bruta inclui estorno e os dois lados de
    // cada transferência, que a PUZL — só notas fiscais — nunca teria, e
    // acusaria divergência em quase todo material com estorno no período.
    // A bruta continua à vista, entre parênteses, porque é ela que explica
    // o número de linhas da tabela logo abaixo; some quando as duas são
    // iguais, que é o caso comum e não merece parêntese.
    // Mesma contagem comparável do balão — vinda do diagnóstico quando ele
    // existe, porque só ele sabe quais 861 acharam nota na PUZL.
    const sapCountLiq = (diag && diag.sapCount != null) ? diag.sapCount : _bdmContagemLiquida(entries);
    const registrosHtml = localCount === null
      ? `<b>${sapCount}</b> no SAP`
      : (() => {
          const bateComLocal = sapCountLiq === localCount;
          const compareIcon  = bateComLocal
            ? '<i class="ti ti-circle-check" style="color:var(--green)" title="Contagens batem"></i>'
            : `<i class="ti ti-alert-triangle" style="color:var(--amber)" title="Contagens divergem em ${_fmtIntSigned(sapCountLiq - localCount)} registro(s)"></i>`;
          const bruto = sapCountLiq === sapCount
            ? ''
            : ` <span style="color:var(--text3)" title="${sapCount} linhas na tabela abaixo; ${sapCount - sapCountLiq} se anulam entre positivo e negativo">(${sapCount} c/ estornos e transferências)</span>`;
          return `<b>${sapCountLiq}</b> no SAP${bruto} &nbsp;·&nbsp; <b>${localCount}</b> ${localLabel} ${compareIcon}`;
        })();

    summaryEl.innerHTML = `
      <div class="bdm-summary-row">
        <div class="bdm-summary-codes"></div>
      </div>
      <div class="bdm-summary-row">
        <span class="bdm-summary-compare">${registrosHtml}</span>
      </div>${detalheAjuste ? '<div class="bdm-summary-row bdm-just-chips"></div>' : ''}${_bdmDiagnosticoHtml(diag)}${_bdmFechExcluidosHtml(fechExcluidos)}`;
    if (abrirDiag) {
      const box = summaryEl.querySelector('.bdm-diag-box');
      if (box) box.open = true;
    }

    // Chips = filtro por código. Só o container dos chips é re-renderizado a
    // cada clique; o resto do resumo ("Registros") continua mostrando o total
    // REAL do período, sem reagir a filtro nenhum — mesmo critério já usado
    // pra busca (ver comentário do bloco acima).
    const codesBox = summaryEl.querySelector('.bdm-summary-codes');

    // Contagem de 862 com e sem destino, para rotular as opções do
    // sub-filtro. Calculada uma vez sobre o conjunto TOTAL (não muda com
    // chip nem com busca, mesmo critério do "Registros" acima).
    const _r862 = entries.filter(([cod]) => cod === '862');
    const _com862 = _r862.filter(([cod, value, ref, , , extra]) =>
      !!findTransferPairCentral(cod, ref, mat, extra, value)).length;
    const _sem862 = _r862.length - _com862;

    // Segmentado do 862. Só existe quando há 862 no conjunto — num material
    // que nunca teve transferência, o controle seria ruído permanente.
    // DROPDOWN, não segmentado à mostra: fechado ele é um botão só, e o
    // cabeçalho do modal já estava espremendo a tabela — que é o conteúdo
    // principal (Hugo, 01/09/2026). O rótulo do gatilho carrega a seleção
    // corrente, então o filtro ativo continua visível sem o menu aberto.
    const _LABEL862 = { todos: 'destino', com: 'c/ destino', sem: 's/ destino' };
    const _render862 = () => {
      if (!_r862.length) return '';
      const opt = (val, label, n) => `<button type="button" class="bdm-862-opt${destino862 === val ? ' on' : ''}"
        data-destino="${val}" aria-pressed="${destino862 === val ? 'true' : 'false'}"
        >${label} <b>${n}</b></button>`;
      const ativo = destino862 !== 'todos';
      return `<span class="bdm-862-drop">
        <button type="button" class="bdm-862-trigger${ativo ? ' on' : ''}"
          title="Filtra apenas as linhas 862 pelo destino da transferência — os demais códigos seguem pelos chips">
          ${movBadgeHtml('862', 'sm')}
          <span>${_LABEL862[destino862]}</span>
          <i class="ti ti-chevron-down"></i>
        </button>
        <span class="bdm-862-menu">
          ${opt('todos', 'Todos', _r862.length)}
          ${opt('com',   'Com destino', _com862)}
          ${opt('sem',   'Sem destino', _sem862)}
        </span>
      </span>`;
    };

    const _renderChips = () => {
      if (!codesBox) return;
      codesBox.innerHTML = (codsOrdenados.length
        ? codsOrdenados.map(([cod, n]) => movSummaryChipHtml(cod, n, codsFiltro.has(cod))).join('')
        : '<span style="color:var(--text3);font-size:11.5px">—</span>') + _render862();
      // Marca o container quando há filtro ativo — o CSS apaga os chips não
      // selecionados, deixando óbvio que a tabela está restrita.
      codesBox.classList.toggle('has-filter', codsFiltro.size > 0);
    };
    _renderChips();

    // Contador + filtro por Justificativa (sempre sobre o TOTAL, como os
    // chips de código).
    const justBox = summaryEl.querySelector('.bdm-just-chips');
    const justCounts = { ok: 0, parcial: 0, sem: 0 };
    if (justBox) entries.forEach(en => { justCounts[_dgVgAjusteStatus(en[5] && en[5].just)]++; });
    const _renderJustChips = () => {
      if (!justBox) return;
      justBox.innerHTML = ['ok', 'parcial', 'sem'].map(st =>
        `<button type="button" class="bdm-just-chip${statusFiltro.has(st) ? ' on' : ''}" data-st="${st}">${_dgVgAjusteBadgeHtml(st)} <b>${justCounts[st]}</b></button>`).join('');
      justBox.classList.toggle('has-filter', statusFiltro.size > 0);
    };
    _renderJustChips();

    // Atribuição (não addEventListener): o modal reabre várias vezes na
    // mesma sessão e `onclick` substitui o handler anterior em vez de
    // empilhar um novo a cada abertura.
    summaryEl.onclick = (ev) => {
      // Lê o campo pelo id: o listener de busca substitui o nó do input
      // (clone) mais abaixo, então guardar a referência aqui daria stale.
      const _busca = () => document.getElementById('bdm-search-input')?.value || '';

      // Abre/fecha o menu do 862. O estado de aberto vive só no DOM: todo
      // caminho que muda um filtro re-renderiza os chips e já fecha o menu
      // junto, então não há o que preservar entre renders.
      const trg862 = ev.target.closest('.bdm-862-trigger');
      if (trg862 && summaryEl.contains(trg862)) {
        trg862.closest('.bdm-862-drop')?.classList.toggle('open');
        return;
      }

      const opt862 = ev.target.closest('.bdm-862-opt');
      if (opt862 && summaryEl.contains(opt862)) {
        destino862 = opt862.dataset.destino || 'todos';
        _renderChips();
        renderRows(_busca());
        return;
      }

      // Clique em qualquer outro ponto do resumo fecha o menu aberto.
      summaryEl.querySelectorAll('.bdm-862-drop.open').forEach(d => d.classList.remove('open'));

      const jChip = ev.target.closest('.bdm-just-chip');
      if (jChip && summaryEl.contains(jChip)) {
        const st = jChip.dataset.st;
        if (statusFiltro.has(st)) statusFiltro.delete(st); else statusFiltro.add(st);
        _renderJustChips();
        renderRows(_busca());
        return;
      }

      const chip = ev.target.closest('.mv-badge-btn');
      if (!chip || !summaryEl.contains(chip)) return;
      const cod = chip.dataset.cod || '';
      if (codsFiltro.has(cod)) codsFiltro.delete(cod);
      else                     codsFiltro.add(cod);
      _renderChips();
      renderRows(_busca());
    };
  }

  // ── Rodapé: comparação entre o total lançado na página Entradas/Saídas
  //    (mesmo material + central + período) e o TOTAL do SAP — dá ao
  //    analista uma base pra saber se o volume físico do SAP condiz com o
  //    que foi de fato emitido/lançado em NF (Entradas) ou OS (Saídas).
  //    Ordem fixa: Entradas/Saídas → SAP → diferença. Quando presente,
  //    substitui o par label+total padrão do rodapé (ver usaCompare em
  //    renderRows, abaixo) — mostra os 3 valores numa linha só, em vez de
  //    repetir o total do SAP duas vezes. Omitida quando o chamador não tem
  //    esse dado (mesmo critério do "Registros" acima — ver localCount).
  const footerCompareEl = document.getElementById('bdm-footer-compare');
  const _localTotalRaw = trigger.dataset.localTotal;
  const localTotal = _localTotalRaw === '' || _localTotalRaw == null ? null : Number(_localTotalRaw);

  // Monta a linha de comparação sobre um conjunto de linhas. Chamada pelo
  // renderRows a cada filtro — o rodapé acompanha o que está na tela.
  //
  // A comparação usa MAGNITUDE dos dois lados (Math.abs, dentro de
  // _bdmDivergencia): os registros da PUZL têm peso sempre positivo, então
  // num modal de Saídas — cuja soma do SAP é negativa — confrontar os
  // valores com sinal daria uma "diferença" que é na verdade a soma dos
  // dois. Por isso o total do SAP aqui sai com fmtKg (grandeza), não
  // fmtKgSigned: quem tem direção é a DIFERENÇA (SAP acima/abaixo da PUZL),
  // e essa sim leva sinal.
  const _compareHtml = (linhas) => {
    // Sem filtro ativo, o lado SAP é o COMPARÁVEL do diagnóstico (sem
    // transferência nem a entrada que ela levou) — o mesmo número que o
    // indicador da coluna usa, senão rodapé e célula diriam coisas
    // diferentes sobre o mesmo par. Sem diagnóstico, soma as linhas como
    // sempre fez.
    const sapTotal = (diag && diag.sapComparavel != null)
      ? Math.abs(diag.sapComparavel)
      : Math.abs(linhas.reduce((sum, r) => sum + r.value, 0));
    // Mesma régua do indicador da célula da VISÃO MICRO (ver
    // _bdmDivergencia): os dois confrontam o mesmo par de números, e ver
    // check verde na tabela e alerta aqui dentro seria contradição pura.
    const dv = _bdmDivergencia(sapTotal, localTotal, diag);
    const compareIcon = dv.nivel === 'ok'
      ? '<i class="ti ti-circle-check" style="color:var(--green)" title="Valores batem"></i>'
      : dv.nivel === 'explicado'
        ? `<i class="ti ${dv.icon}" style="color:${dv.color}" title="Divergência de ${dv.pct.toFixed(1)}%, inteiramente explicada — ver Diagnóstico acima"></i>`
        : `<i class="ti ${dv.icon}" style="color:${dv.color}" title="Divergência de ${dv.pct.toFixed(1)}%"></i>`;
    // Ordem pedida pelo Hugo (06/08): lado local → SAP → diferença.
    // Substitui o par label+total padrão do rodapé (ver renderRows abaixo)
    // — evita repetir o total do SAP duas vezes. O lado local se chama PUZL
    // (Hugo, 01/09/2026): a linha confronta dois SISTEMAS, e repetir
    // "Entradas" ao lado de "SAP" fazia parecer categoria, não origem.
    //
    // O rótulo do SAP vira "SAP comparável" quando houve exclusão: sob o
    // nome "SAP" o analista compara com o total da coluna e vê dois valores
    // conflitantes (Hugo, 02/09/2026). O quanto foi deduzido fica no title,
    // que é onde cabe sem estourar a linha do rodapé.
    const tx = diag && diag.transfExcluidas;
    const sapLabel = (tx && tx.count)
      ? `<span title="Total do SAP menos ${tx.count} registro(s) de transferência (${fmtKgSigned(tx.kg)}), que a PUZL não tem como ter — ver Diagnóstico acima" style="border-bottom:1px dotted var(--text3);cursor:help">SAP comparável</span>`
      : 'SAP';
    return `PUZL: <b>${fmtKg(localTotal)}</b> &nbsp;·&nbsp; ${sapLabel}: <b style="color:${colorVar}">${fmtKg(sapTotal)}</b> &nbsp;·&nbsp; diferença: <b style="color:${dv.color}">${fmtKgSigned(dv.diff)}</b> ${compareIcon}`;
  };

  // Linha do rodapé quando há filtro ativo. A comparação com a PUZL é
  // SUSPENSA de propósito: os registros de Entradas/Saídas não carregam
  // código de movimento, então confrontar um subconjunto de códigos do SAP
  // contra o total cheio da PUZL produziria uma "diferença" sem
  // significado — pior que não mostrar, porque parece um alerta real.
  // Mostra o subtotal do que está na tela e diz por que a comparação sumiu.
  const _compareFiltradoHtml = (linhas, totalLinhas) => {
    const sub = linhas.reduce((sum, r) => sum + r.value, 0);
    return `
    <span title="A PUZL (página ${escapeHtml(title)}) não registra código de movimento, então não dá pra recortá-la pelos mesmos códigos — a comparação volta ao limpar o filtro">
      SAP (filtrado): <b style="color:${movValorCor(sub)}">${fmtKgSigned(sub)}</b>
      &nbsp;·&nbsp; <b>${linhas.length}</b> de <b>${totalLinhas}</b> registro(s)
      &nbsp;·&nbsp; <span style="color:var(--text3)">comparação com a PUZL suspensa no subconjunto <i class="ti ti-info-circle" style="font-size:1em;vertical-align:middle"></i></span>
    </span>`;
  };

  // Índice documento SAP → DAI, montado uma vez por abertura do modal (ver
  // _daiIndexPorDocumentoSap): a coluna Documento vira link nas linhas cujo
  // documento foi registrado numa DAI.
  const daiPorDoc = _daiIndexPorDocumentoSap();

  // ── Pré-computa HTML + texto de busca de cada linha, uma vez ─────────────
  // (inclui o par 861/862/309 relacionado no texto de busca, já que ele
  // aparece visualmente na linha — buscar "AAA1" deve achar a linha cujo
  // par de transferência está lançado lá, por exemplo)
  // ── Pares lançamento + estorno ──────────────────────────────────────────
  // As duas linhas de um par que se anula saem pintadas de vermelho, juntas
  // (pedido do Hugo, 01/09/2026). Sozinha no meio da tabela, uma linha
  // negativa não diz de QUEM ela é o estorno — e a que ela anulou não dá
  // nenhum sinal de que já não vale mais.
  //
  // Usa o MESMO _parearEstornos do diagnóstico de propósito: o que a
  // tabela pinta como par é exatamente o que a conta trata como anulado.
  // Se um par não acender aqui, é porque a chave (pedido + |peso|, com um
  // dos lados em código de estorno) não casou — e aí o problema é de dado,
  // não de pintura.
  const _idxEstornados = new Set();
  _parearEstornos(entries.map(([cod, value, , , , extra], i) => ({
    cod, pedido: extra && extra.pedido, peso: value, i
  }))).pares.forEach(({ orig, estorno }) => {
    _idxEstornados.add(orig.i);
    _idxEstornados.add(estorno.i);
  });

  const rows = entries.map(([cod, value, ref, usuario, dtLanc, extra], _idx) => {
    const dtDoc     = (extra && extra.dtDoc)  || '';
    const dtLancRaw = (extra && extra.dtLanc) || dtLanc || '';
    const dtReg     = (extra && extra.dtReg)  || '';
    // Ref./Pedido/Doc MIGO exibidos como colunas separadas (valores crus do SAP)
    // — `ref` (parâmetro acima) é o valor "efetivo" com fallback, usado só
    // internamente pelo pareamento de transferência 861/862 logo abaixo
    // (junto com extra.pedido e o peso).
    const refCol      = (extra && extra.refRaw)    || '';
    const pedidoCol   = (extra && extra.pedido)   || '';
    const documentoCol = (extra && extra.documento) || '';
    // Só presentes (e só viram coluna) no modo agregado — ver
    // mostrarCentralMaterial acima.
    const centralCol  = (extra && extra.central)  || '';
    const materialCol = (extra && extra.material) || '';

    // Transferência entre centros (861/862): mostra na mesma linha qual é
    // o movimento relacionado (código complementar) e em qual central ele
    // está lançado — ver findTransferPairCentral.
    // Transferência entre materiais (309): mostra na mesma linha qual é o
    // material relacionado (mesmo código, sinal oposto) — ver
    // findMaterialTransferPair.
    let pairHtml = '';
    let pairSearchText = '';
    // null nos códigos que não são transferência entre centros; true/false
    // no 861/862 conforme o movimento complementar foi encontrado. Alimenta
    // o sub-filtro de destino do 862 (ver destino862).
    let temPar = null;
    if (cod === '861' || cod === '862') {
      const pair = findTransferPairCentral(cod, ref, mat, extra, value);
      temPar = !!pair;
      if (pair) {
        const direcao = cod === '861' ? 'de' : 'para';
        pairHtml = `<div class="mv-pair-note" title="Movimento relacionado desta transferência">
          <i class="ti ti-arrows-right-left"></i>
          ${movBadgeHtml(pair.cod, 'sm')}
          <span class="mv-pair-value">${direcao} ${escapeHtml(pair.central)}</span>
        </div>`;
        pairSearchText = `${pair.cod} ${pair.central}`;
      } else if (_idxEstornados.has(_idx)) {
        // Transferência ANULADA por estorno (o 864 do mesmo pedido e peso,
        // ver _idxEstornados): cobrar dela um 861 correspondente não faz
        // sentido — ela foi desfeita, o outro centro nunca recebeu nada.
        // Sem esta exceção a linha saía pintada como estornada E acusada de
        // "sem par encontrado" ao mesmo tempo, duas leituras contraditórias.
        pairHtml = `<div class="mv-pair-note" title="Transferência anulada pelo estorno de mesmo pedido e peso — não há 861 a procurar">
          <i class="ti ti-arrow-back-up"></i> anulada por estorno
        </div>`;
        pairSearchText = 'anulada por estorno';
      } else {
        pairHtml = `<div class="mv-pair-note mv-pair-note-missing" title="Nenhum movimento complementar com o mesmo pedido, material, referência e peso no SAP importado">
          <i class="ti ti-help-circle"></i> sem par encontrado
        </div>`;
        // Indexa a própria nota: "sem par" é um filtro de auditoria útil —
        // achar de uma vez todas as transferências órfãs do período.
        pairSearchText = 'sem par encontrado';
      }
    } else if (cod === '309') {
      const pair = findMaterialTransferPair(central, usuario, extra, value);
      if (pair) {
        const direcao = value >= 0 ? 'de' : 'para'; // entrada: veio "de"; saída: foi "para"
        pairHtml = `<div class="mv-pair-note" title="Material relacionado desta transferência">
          <i class="ti ti-replace"></i>
          <span class="mv-pair-value">${direcao} ${escapeHtml(pair.material)}</span>
        </div>`;
        pairSearchText = pair.material;
      } else {
        pairHtml = `<div class="mv-pair-note mv-pair-note-missing" title="Nenhum material complementar encontrado no SAP importado">
          <i class="ti ti-help-circle"></i> sem par encontrado
        </div>`;
        // Indexa a própria nota: "sem par" é um filtro de auditoria útil —
        // achar de uma vez todas as transferências órfãs do período.
        pairSearchText = 'sem par encontrado';
      }
    }

    // Documento com DAI correspondente vira link para o detalhe da
    // ocorrência dela. O parâmetro do onclick é o documento JÁ normalizado
    // (só dígitos) — nunca texto cru dentro do atributo.
    const daiHit = daiPorDoc.get(_normDocSap(documentoCol));
    const documentoCell = daiHit
      ? `<button type="button" class="bdm-dai-link" onclick="event.stopPropagation();abrirDaiPorDocumentoSap('${_normDocSap(documentoCol)}')"
           title="Ajuste registrado na DAI ${escapeHtml(daiHit.rotulo || '—')} — clique para abrir"
           ><i class="ti ti-file-text"></i>${escapeHtml(documentoCol)}</button>`
      : escapeHtml(documentoCol || '—');

    // Sinal +/− em vez do ícone indicador (antes: circle-arrow-up "Sobra" /
    // circle-arrow-down "Desfalque"). O indicador é vocabulário de VARIAÇÃO e
    // não cabe aqui — uma saída 201 é uma saída normal, não um "Desfalque".
    // Ver fmtKgSigned em dashboard.js.
    const centralMaterialCols = mostrarCentralMaterial
      ? `<td class="td-muted">${escapeHtml(centralCol || '—')}</td><td class="td-muted">${escapeHtml(materialCol || '—')}</td>`
      : '';
    // Usuário/Pedido/Doc MIGO/Dt. Registro somem no modo agregado — mesmo
    // motivo do thead acima (ver mostrarCentralMaterial ali).
    const usuarioCol   = mostrarCentralMaterial ? '' : `<td class="td-muted">${escapeHtml(usuario || '—')}</td>`;
    const pedidoColHtml = mostrarCentralMaterial ? '' : `<td class="td-muted">${escapeHtml(pedidoCol || '—')}</td>`;
    const documentoColHtml = mostrarCentralMaterial ? '' : `<td class="td-muted">${documentoCell}</td>`;
    const dtRegColHtml = mostrarCentralMaterial ? '' : `<td class="td-muted">${escapeHtml(dtReg || '—')}</td>`;
    const justSt = detalheAjuste ? _dgVgAjusteStatus(extra && extra.just) : null;
    const trCls = [_idxEstornados.has(_idx) ? 'bdm-row-estorno' : '', justSt ? 'bdm-aju-row' : ''].filter(Boolean).join(' ');
    const html = `<tr${trCls ? ` class="${trCls}"` : ''}${justSt ? ` data-aju-i="${_idx}"` : ''}>
      ${justSt ? `<td><i class="ti ti-chevron-right bdm-aju-chev"></i>${_dgVgAjusteBadgeHtml(justSt)}</td>` : ''}
      ${centralMaterialCols}
      <td>${movBadgeHtml(cod)}</td>
      ${usuarioCol}
      <td class="td-muted">${escapeHtml(refCol || '—')}${pairHtml}</td>
      ${pedidoColHtml}
      ${documentoColHtml}
      <td class="td-muted">${escapeHtml(dtDoc || '—')}</td>
      <td class="td-muted">${escapeHtml(dtLancRaw || '—')}</td>
      ${dtRegColHtml}
      <td class="td-mono" style="color:${movValorCor(value)};text-align:right;font-weight:600">${fmtKgSigned(value)}</td>
    </tr>`;

    // SALDO era a ÚNICA coluna visível fora da busca — buscar "198900" não
    // achava nada. Indexa em três formas porque o que aparece na tela
    // ("+198.900,00 kg") não é o que o analista digita: com separador de
    // milhar, sem separador, e com/sem casas decimais. O valor absoluto
    // entra junto pra "198900" achar tanto o lançamento quanto o estorno.
    const _valAbs = Math.abs(num(value));
    const valorFormas = [
      fmtKgSigned(value),                    // "+198.900,00 kg" / "−10.210,00 kg"
      _valAbs.toFixed(2).replace('.', ','),  // "198900,00"
      String(Math.round(_valAbs))            // "198900"
    ];

    // Só entra aqui o que está VISÍVEL na linha. Campo oculto casando com a
    // busca faz a linha aparecer sem motivo aparente na tela — pior que não
    // achar (por isso `deposito`, que vem no extra mas não é coluna, fica de
    // fora; se virar coluna um dia, entra junto).
    // Usuário/Pedido/Doc MIGO/Dt. Registro saem da busca no modo agregado
    // junto com a coluna (mesmo motivo de "só o que está VISÍVEL" logo
    // abaixo) — Central/Material entram no lugar delas.
    const searchText = _normBuscaMov(
      [cod, refCol, dtDoc, dtLancRaw, pairSearchText,
       mostrarCentralMaterial ? centralCol  : '',
       mostrarCentralMaterial ? materialCol : '',
       mostrarCentralMaterial ? '' : pedidoCol,
       mostrarCentralMaterial ? '' : documentoCol,
       mostrarCentralMaterial ? '' : usuario,
       mostrarCentralMaterial ? '' : dtReg,
       justSt ? { ok: 'justificado', parcial: 'parcial', sem: 'nao justificado' }[justSt] : '',
       ...valorFormas]
        .filter(Boolean).join(' ')
    );

    // Chaves de ordenação, pré-calculadas junto com o HTML (o sort roda a
    // cada clique de cabeçalho; reparsear data em toda comparação seria
    // O(n log n) parses). Datas viram timestamp; vazio/inválido vira null e
    // é tratado como "sempre no fim" pelo comparador.
    const _ts = (s) => { const d = parseDate(s); return d ? d.getTime() : null; };
    const sort = {
      cod,
      // Só preenchidas/ordenáveis no modo agregado (colunas escondidas
      // fora dele, ver mostrarCentralMaterial) — inofensivo deixar aqui
      // sempre, só não tem `th` clicável pra chegar nelas fora desse modo.
      central:    centralCol || '',
      material:   materialCol || '',
      usuario:    usuario || '',
      ref:        refCol || '',
      pedido:     pedidoCol || '',
      documento:  documentoCol || '',
      dtDoc:      _ts(dtDoc),
      dtLanc:     _ts(dtLancRaw),
      dtReg:      _ts(dtReg),
      // SALDO ordena por valor ABSOLUTO (pedido do Hugo, 27/08/2026): um
      // estorno de −198.900 pertence ao lado do lançamento de +198.900 que
      // ele anula, não no extremo oposto da tabela. Ordenar pelo valor cru
      // separaria justamente o par que o analista quer conferir junto.
      saldo:      Math.abs(num(value)),
      just:       justSt ? { sem: 0, parcial: 1, ok: 2 }[justSt] : ''
    };

    return { cod, value, html, searchText, sort, temPar, justSt };
  });

  // ── Ordenação por coluna ────────────────────────────────────────────────
  // Estado local do modal (não o _moduleSortState global das páginas): o
  // modal é transitório e cada abertura recomeça em Dt. Lançamento
  // decrescente — a mesma ordem que ele já usava antes das colunas virarem
  // clicáveis, então quem não clicar em nada não vê diferença.
  let sortCol = 'dtLanc';
  let sortDir = 'desc';
  // Paginação (50 em 50, mesmo PAGE_SIZE global do resto do sistema — ver
  // state.js) — sem isso, um card de KPI do Gerencial que abre o modo
  // agregado (Compras/Consumo, todas as centrais do período) pode jogar
  // dezenas de milhares de <tr> na tbody de uma vez só. bdmPage é local a
  // esta abertura do modal, igual sortCol/sortDir/codsFiltro acima —
  // reseta sozinho a cada `renderRows` chamado por filtro/busca/ordenação
  // nova (resetPage=true, o padrão), mas NÃO quando quem chamou foi um
  // botão de navegação de página (resetPage=false, ver _bdmIrParaPagina
  // etc. abaixo).
  let bdmPage = 0;

  const _ordenar = (linhas) => {
    const mul = sortDir === 'asc' ? 1 : -1;
    return [...linhas].sort((a, b) => {
      const av = a.sort[sortCol], bv = b.sort[sortCol];
      // Vazio/data inválida sempre no FIM, nas duas direções — registro com
      // campo incompleto disputando o topo só atrapalha a conferência.
      const aVazio = av === null || av === undefined || av === '';
      const bVazio = bv === null || bv === undefined || bv === '';
      if (aVazio || bVazio) return (aVazio && bVazio) ? 0 : (aVazio ? 1 : -1);
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mul;
      // numeric:true faz "460291-5" vir depois de "460170-5" (e não antes,
      // como no comparador puramente lexicográfico).
      return String(av).localeCompare(String(bv), 'pt-BR', { numeric: true, sensitivity: 'base' }) * mul;
    });
  };

  // Colunas numéricas/de data começam DESC (maior/mais recente primeiro, que
  // é o que se procura); as de texto começam ASC.
  const _SORT_DESC_PRIMEIRO = new Set(['saldo', 'dtDoc', 'dtLanc', 'dtReg']);

  const theadEl = document.getElementById('bdm-thead');
  const _syncSortHeaders = () => {
    if (!theadEl) return;
    theadEl.querySelectorAll('th[data-sort-col]').forEach(th => {
      th.classList.remove('sort-asc', 'sort-desc');
      if (th.dataset.sortCol === sortCol) th.classList.add(sortDir === 'asc' ? 'sort-asc' : 'sort-desc');
    });
  };
  if (theadEl) {
    // Atribuição, não addEventListener — mesmo motivo dos chips: o modal
    // reabre várias vezes e o handler tem que ser substituído, não empilhado.
    theadEl.onclick = (ev) => {
      const th = ev.target.closest('th[data-sort-col]');
      if (!th || !theadEl.contains(th)) return;
      const col = th.dataset.sortCol;
      if (sortCol === col) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      else { sortCol = col; sortDir = _SORT_DESC_PRIMEIRO.has(col) ? 'desc' : 'asc'; }
      _syncSortHeaders();
      renderRows(document.getElementById('bdm-search-input')?.value || '');
    };
  }
  _syncSortHeaders();

  // Expande/recolhe a justificativa do ajuste. O painel só é montado no
  // clique (nada pré-renderizado pras centenas de linhas) e some no próximo
  // renderRows (página/filtro/ordenação), como o resto da tabela.
  tbody.onclick = !detalheAjuste ? null : (ev) => {
    const tr = ev.target.closest('tr.bdm-aju-row');
    if (!tr || !tbody.contains(tr)) return;
    const det = tr.nextElementSibling;
    if (det && det.classList.contains('bdm-aju-det')) { det.remove(); tr.classList.remove('bdm-aju-open'); return; }
    const en = entries[+tr.dataset.ajuI];
    tr.classList.add('bdm-aju-open');
    tr.insertAdjacentHTML('afterend',
      `<tr class="bdm-aju-det"><td colspan="${tr.children.length}">${_dgVgAjusteDetalheHtml(en[5], en[3])}</td></tr>`);
  };

  // ── Renderiza a tabela + total, aplicando os dois filtros ────────────────
  // Chips (código) e busca (texto) se COMBINAM — os dois ativos ao mesmo
  // tempo restringem juntos, em vez de um sobrescrever o outro.
  function renderRows(term, resetPage = true) {
    if (resetPage) bdmPage = 0;
    const t = _normBuscaMov(term).trim();
    // O sub-filtro de destino só julga linhas 862; qualquer outro código
    // passa direto por ele (ver destino862). Assim "sem destino" isola os
    // 862 órfãos sem apagar o resto da tabela quando o chip do 862 está
    // desligado.
    const passaDestino = r =>
      destino862 === 'todos' || r.cod !== '862' ||
      (destino862 === 'com' ? r.temPar === true : r.temPar === false);
    const filtered = _ordenar(rows.filter(r =>
      (codsFiltro.size === 0 || codsFiltro.has(r.cod)) &&
      (statusFiltro.size === 0 || statusFiltro.has(r.justSt)) &&
      passaDestino(r) &&
      (t === '' || r.searchText.includes(t))
    ));

    // Página atual, sempre válida pro tamanho ATUAL do filtro — sem o
    // clamp, trocar de filtro numa página alta (ex.: pág. 5) pra um
    // resultado menor (ex.: 2 páginas) deixaria a tabela "vazia" até o
    // usuário notar e voltar manualmente.
    const totalPaginas = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    bdmPage = Math.min(Math.max(0, bdmPage), totalPaginas - 1);
    const pageItems = filtered.slice(bdmPage * PAGE_SIZE, (bdmPage + 1) * PAGE_SIZE);
    _bdmRenderPaginacao(filtered.length, totalPaginas);

    // Mensagem do vazio diz QUAL filtro está restringindo — sem isso o
    // analista vê "nenhum registro" num modal que ele sabe ter 117 linhas e
    // não relaciona com o chip que deixou ligado.
    const motivos = [];
    if (codsFiltro.size) motivos.push(`código ${[...codsFiltro].join(', ')}`);
    if (destino862 !== 'todos') motivos.push(`862 ${destino862 === 'com' ? 'com' : 'sem'} destino`);
    if (statusFiltro.size) motivos.push(`justificativa ${[...statusFiltro].join(', ')}`);
    if (t) motivos.push(`"${escapeHtml(term.trim())}"`);

    tbody.innerHTML = filtered.length
      ? pageItems.map(r => r.html).join('')
      : `<tr><td colspan="${(mostrarCentralMaterial ? 7 : 9) + (detalheAjuste ? 1 : 0)}" style="text-align:center;color:var(--text3);padding:22px 16px">
           Nenhum registro encontrado${motivos.length ? ` para ${motivos.join(' + ')}` : ''}
         </td></tr>`;

    // ── Rodapé — acompanha o filtro ─────────────────────────────────────
    // Três estados:
    //   sem localTotal (Inventário, detalhamento por dia) → par label+total;
    //   com localTotal e SEM filtro                       → comparação cheia;
    //   com localTotal e COM filtro                       → subtotal + aviso
    //                                                       (ver _compareFiltradoHtml).
    // Nos dois últimos o par label+total padrão fica escondido pra não
    // repetir o total do SAP uma segunda vez na mesma linha.
    const temFiltro = codsFiltro.size > 0 || statusFiltro.size > 0 || destino862 !== 'todos' || t !== '';
    const usaCompare = !!footerCompareEl && localTotal !== null;

    if (footerCompareEl) {
      footerCompareEl.style.display = usaCompare ? '' : 'none';
      footerCompareEl.innerHTML = !usaCompare ? ''
        : temFiltro ? _compareFiltradoHtml(filtered, rows.length)
        : _compareHtml(filtered);
    }

    totalEl.style.display = usaCompare ? 'none' : '';
    if (labelEl) labelEl.style.display = usaCompare ? 'none' : '';
    if (usaCompare) return;

    const subtotal = filtered.reduce((sum, r) => sum + r.value, 0);
    // Mesmo motivo das linhas acima: sinal, não indicador de variação.
    totalEl.textContent = fmtKgSigned(subtotal);
    // Mesma regra das linhas: cor pelo SINAL do subtotal, não pela cor do
    // balde — um subtotal negativo em Entradas (só estornos/transferências
    // no filtro) tem que sair vermelho. Ver movValorCor em dashboard.js.
    totalEl.style.color = movValorCor(subtotal);
    if (labelEl) {
      // Conta como "filtrado" também quando a restrição veio dos chips, não
      // só da busca — senão o rodapé diz "Total" para um subtotal parcial.
      labelEl.textContent = temFiltro
        ? `Total (${filtered.length} filtrado${filtered.length === 1 ? '' : 's'})`
        : 'Total';
    }
  }

  // Mesmo texto/formato de _fechMgrRenderPaginacao (Ajustes de Fechamento
  // Mensal) — único outro modal do sistema com paginação nesse estilo.
  function _bdmRenderPaginacao(total, totalPaginas) {
    const infoEl = document.getElementById('bdm-page-info');
    if (!infoEl) return;
    if (!total) {
      infoEl.textContent = '0 registros';
    } else {
      const inicio = bdmPage * PAGE_SIZE + 1;
      const fim = Math.min((bdmPage + 1) * PAGE_SIZE, total);
      infoEl.textContent = `${inicio}-${fim} de ${total} registro(s) (pág. ${bdmPage + 1}/${totalPaginas})`;
    }
  }

  // Globais, não addEventListener — mesmo motivo de theadEl.onclick/
  // summaryEl.onclick acima: o modal reabre várias vezes na mesma sessão,
  // e a atribuição em window substitui o handler da abertura anterior em
  // vez de empilhar (os botões no HTML — index.html — chamam por nome
  // global, já que vivem fora do fechamento desta função).
  window._bdmIrParaPagina = (p) => { bdmPage = Math.max(0, p); renderRows(document.getElementById('bdm-search-input')?.value || '', false); };
  window._bdmPaginaAnterior = () => { bdmPage = Math.max(0, bdmPage - 1); renderRows(document.getElementById('bdm-search-input')?.value || '', false); };
  window._bdmProximaPagina  = () => { bdmPage = bdmPage + 1; renderRows(document.getElementById('bdm-search-input')?.value || '', false); };
  window._bdmIrParaUltima   = () => { bdmPage = Number.MAX_SAFE_INTEGER; renderRows(document.getElementById('bdm-search-input')?.value || '', false); };

  renderRows('');

  // Reseta o campo e reatribui o listener (clona o nó pra descartar
  // listeners de aberturas anteriores do modal, sem precisar guardar
  // referência externa).
  if (searchEl) {
    searchEl.value = '';
    const freshSearchEl = searchEl.cloneNode(true);
    searchEl.parentNode.replaceChild(freshSearchEl, searchEl);
    freshSearchEl.addEventListener('input', () => renderRows(freshSearchEl.value));
  }

  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function closeBreakdownModal() {
  const overlay = document.getElementById('breakdown-modal-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

// ── Modal de Ajustes de Fechamento Mensal desconsiderados (Y11/Y12) ──────
// Reutilizado pelo badge da Visão Geral (Dashboard Gerencial) e pelo badge
// por linha do Inventário — recebe o array de registros SAP brutos já
// filtrados (isSapExcluidoPorFechamento) e um rótulo de contexto (ex: nome
// da central/material ou "Período selecionado").
function openFechModal(records, contextLabel) {
  const overlay  = document.getElementById('fech-modal-overlay');
  const titleEl  = document.getElementById('fech-modal-title');
  const summaryEl = document.getElementById('fech-modal-summary');
  const tbody    = document.getElementById('fech-modal-tbody');
  const pesoEl   = document.getElementById('fech-modal-total-peso');
  const custoEl  = document.getElementById('fech-modal-total-custo');
  if (!overlay || !tbody) return;

  const recs = Array.isArray(records) ? records : [];
  titleEl.textContent = contextLabel ? `Registros desconsiderados — ${contextLabel}` : 'Registros desconsiderados';

  const { peso, custo } = somarPesoCustoSap(recs);
  if (summaryEl) {
    summaryEl.innerHTML = `
      <div class="bdm-summary-row">
        <span class="bdm-summary-label">Motivo</span>
        <span class="bdm-summary-compare">Ajuste de saldo de fechamento mensal de inventário (Y11/Y12) — não entra no cálculo de variação para não mascarar o resultado do mês.</span>
      </div>
      <div class="bdm-summary-row">
        <span class="bdm-summary-label">Registros</span>
        <span class="bdm-summary-compare"><b>${recs.length}</b> registro(s)</span>
      </div>`;
  }

  const sorted = recs.slice().sort((a, b) => {
    const da = parseDate(a.dtLanc), db = parseDate(b.dtLanc);
    return dateCmp(db ?? new Date(0), da ?? new Date(0));
  });

  tbody.innerHTML = sorted.length ? sorted.map(r => {
    const neg = num(r.peso) < 0;
    const custoLinha = num(r.valorTotal) !== 0 ? num(r.valorTotal) : (num(r.custoUnit) * Math.abs(num(r.peso)));
    return `
    <tr>
      <td class="td-mono" style="color:${neg ? '#ef4444' : '#22c55e'}">${r.movimento || '—'}</td>
      <td class="td-mono">${r.central || '—'}</td>
      <td class="td-mono">${r.material || r.materialOriginal || '—'}</td>
      <td class="td-mono">${r.pedido || '—'}</td>
      <td class="td-mono">${r.documento || '—'}</td>
      <td class="td-muted">${r.dtLanc || '—'}</td>
      <td class="td-muted">${r.dtReg || '—'}</td>
      <td class="td-mono" style="text-align:right">${fmtKg(num(r.peso))}</td>
      <td class="td-mono" style="text-align:right">${money(custoLinha)}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="9"><div class="empty-state"><i class="ti ti-calendar-check"></i><p>Nenhum registro.</p></div></td></tr>';

  if (pesoEl)  pesoEl.textContent  = 'Peso: ' + fmtKg(peso);
  if (custoEl) custoEl.textContent = 'Custo Total: ' + money(custo);

  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}
window.openFechModal = openFechModal;

function closeFechModal() {
  const overlay = document.getElementById('fech-modal-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}
window.closeFechModal = closeFechModal;

// ── Pendentes de Integração SAP ──────────────────────────────────────────
/**
 * Given a central's entradas/saidas in the period and the sapNoPeriodo,
 * returns { pendNF: [...], pendOS: [...] } — records NOT matched in SAP.
 *
 * Matching logic:
 *   NF  (mov 101/801) → entrada.nf matched against sap.ref OR sap.documento.
 *       Normalisation: strip leading zeros from the numeric part before the
 *       last "-N" suffix so that "000642190-1" matches "642190-1" in SAP.
 *       Format: both sides are reduced to "<digits>-<suffix>" e.g. "642190-1".
 *
 *   OS  (mov 201) → saida.os (plain number, e.g. "6047") matched against
 *       sap.ref which the SAP exports as "I004-6047" (prefix-NNNN).
 *       Normalisation: from the SAP ref, extract only the numeric part after
 *       the last "-" and compare against the OS number (also stripped of
 *       leading zeros), so "I004-6047" → "6047" matches os "6047".
 */
// ── Estado global: pendentes considerados no analítico ──────────────────
// _pendConsiderados: { [central]: { nf, os } } — cada um é false, true (a
//     central inteira) ou um Set de materiais (marcado pelo card da Micro
//     agrupada por material ou pelas Operações). O Set nunca fica vazio, então
//     "há algo considerado na central" continua sendo o valor ser truthy.
// _pendCache:        { [central]: { pendNF: [...], pendOS: [...] } }
// Um estado só para Micro, Macro, Pendências e Operações (07/12/2026).
window._pendConsiderados = window._pendConsiderados || {};
window._pendCache        = window._pendCache        || {};

function pendConsidera(central, material, tipo) {
  const v = window._pendConsiderados[central]?.[tipo];
  return v === true || !!v?.has?.(material);
}

// Materiais com pendência do tipo na central (não alterar o Set devolvido).
const _pendMatsCache = new WeakMap(), _PEND_SEM_MATS = new Set();
function pendMateriais(central, tipo) {
  const lista = window._pendCache[central]?.[tipo === 'nf' ? 'pendNF' : 'pendOS'];
  if (!lista) return _PEND_SEM_MATS;
  let s = _pendMatsCache.get(lista);
  if (!s) _pendMatsCache.set(lista, s = new Set(lista.map(e => e.material || '—')));
  return s;
}

// Liga/desliga alguns materiais de uma central. Devolve true se algo mudou.
function pendMarcar(central, tipo, materiais, ligar) {
  if (!materiais.some(m => pendConsidera(central, m, tipo) !== ligar)) return false;
  const todos = pendMateriais(central, tipo);
  const st = window._pendConsiderados[central] || (window._pendConsiderados[central] = { nf: false, os: false });
  const set = new Set(st[tipo] === true ? todos : st[tipo] || []);
  materiais.forEach(m => ligar ? set.add(m) : set.delete(m));
  st[tipo] = !set.size ? false : [...todos].every(m => set.has(m)) ? true : set;
  return true;
}

// NFs/OS pendentes CONSIDERADAS de uma central como registros SAP sintéticos:
// a mesma injeção para a Micro, a Macro e o Raio-X das Operações.
function pendSinteticos(central, material = null) {
  const st = window._pendConsiderados[central];
  if (!st || (!st.nf && !st.os)) return [];
  const c = window._pendCache[central] || {}, out = [];
  const junta = (lista, tipo, montar) => (lista || []).forEach(e => {
    const m = e.material || '—';
    if ((material == null || m === material) && pendConsidera(central, m, tipo))
      out.push({ ...montar(e), documento: '', material: m, _sintetico: true, _pend: tipo });
  });
  junta(c.pendNF, 'nf', e => ({ movimento: '101', peso: _convertNfPesoToKg(e.peso, e.um, e.material, e.fornecedor),
    ref: String(e.nf || ''), dtLanc: e.dtDescarga || e.dtEmissao || '' }));
  junta(c.pendOS, 'os', e => ({ movimento: '201', peso: -Math.abs(num(e.peso)), ref: String(e.os || ''), dtLanc: e.dtEmissao || '' }));
  return out;
}

// Depois de mudar o estado: refaz na Micro os cards afetados e a Macro (que
// avisa as Operações). ponytail: acima de 8 cards, o render completo sai mais
// barato (ele pré-agrupa Entradas uma vez) — ele recolhe os cards abertos.
function pendAtualizarTelas(centrais, materiais) {
  const R = window.__analiticoResults, ini = window.__analiticoDtIni, fim = window.__analiticoDtFim;
  if (!R || !ini || !fim) return;
  const porMat = typeof _anGroupMode !== 'undefined' && _anGroupMode === 'material';
  const alvos = porMat ? materiais : centrais;
  if (alvos.length <= 8 && alvos.every(x => porMat ? refreshMaterialCard(x, { skipMacro: true }) : refreshCentralCard(x, { skipMacro: true }))) {
    renderMacroPanels(R, getHealthThresholds(), ini, fim);
  } else {
    renderAnaliticoMicro(R, ini, fim, true);
  }
  if (typeof microPendSync === 'function') microPendSync(); // botões NF/OS da barra da Micro
}

// ═══════════════════════════════════════════════════════════════════════
// FATORES DE CONVERSÃO DE UNIDADE → KG — cadastro do analista
// ═══════════════════════════════════════════════════════════════════════
// Até 02/09/2026 estas densidades viviam FIXAS no código (constantes
// _DENSIDADE_AREIA_NATURAL etc.) — mudar um valor, ou cadastrar um
// fornecedor novo, exigia mexer em JS. Agora o analista cadastra em
// Configurações → Fatores de Conversão (ver abrirFatorConversao/
// salvarFatorConversao, config.js), e este bloco só CONSULTA
// state.fatoresConversao — nenhum valor de densidade mora mais aqui.
//
// A areia não tem densidade única: varia com a jazida, e cada fornecedor
// entrega a sua. Sem fator por fornecedor, toda NF em m3 era convertida
// por um fator único do material, e a diferença contra o SAP aparecia
// como "peso divergente" em TODA nota daquele fornecedor — foi assim que
// o primeiro caso se revelou: 8 notas do mesmo material com exatamente o
// mesmo gap de 4.200 kg cada.

// Vocabulário canônico de unidade — a PRIMEIRA lista de unidades real do
// sistema (antes cada função reconhecia sua própria regex solta). Serve
// tanto o motor de conversão quanto os dropdowns "de/para" do cadastro em
// Configurações (ver UM_CANONICAS, config.js) — os dois usam esta MESMA
// lista de propósito, pra nunca divergir no que é uma unidade válida.
const UM_CANONICAS = [
  { cod: 'KG', label: 'KG — quilograma' },
  { cod: 'TO', label: 'TO — tonelada' },
  { cod: 'M3', label: 'M³ — metro cúbico' },
  { cod: 'L',  label: 'L — litro' }
];

// Normaliza qualquer grafia de unidade (como vem digitada em Entradas/
// Saídas/Lançamentos/SAP) para um dos códigos canônicos acima, ou null se
// não reconhecida. TO/T são conversão de peso (1 tonelada = 1000 kg,
// constante física universal) — não entram no cadastro de densidades
// porque não SÃO densidade, são só troca de escala de peso; ficam
// tratadas à parte em _convertNfPesoToKg, antes de consultar o cadastro.
function _normalizarUM(um) {
  const u = String(um || '').trim().toUpperCase();
  if (!u) return null;
  if (/^(KG|K|QUILOGRAMAS?|KGS)$/.test(u)) return 'KG';
  if (/^(T|TO|TON|TL|TN|TONELADAS?)$/.test(u)) return 'TO';
  if (/^(M|M3|MT|CBM|METROS?|METROS?\s*C[UÚ]BICOS?)$/.test(u) || u === 'M³') return 'M3';
  if (/^(L|LT|LITROS?)$/.test(u)) return 'L';
  return null;
}

// Mapeamento CATEGORIA → unidade de origem padrão, usado só para PRÉ-
// PREENCHER o formulário de "novo fator" em Configurações (o analista
// pode trocar à vontade — não é regra imposta pelo sistema, é atalho de
// digitação). Pedido explícito do Hugo, 02/09/2026: agregados nascem
// pensados em M3→KG, aditivos e adições em L→KG. Aglomerante fica de fora
// — cimento normalmente é vendido por peso/saco, não por volume, então
// não há um padrão óbvio a sugerir.
const UM_PADRAO_POR_CATEGORIA = {
  'Agregado Graúdo': 'M3',
  'Agregado Miúdo':  'M3',
  'Aditivo':         'L',
  'Adição':          'L'
};

// ── Busca o fator aplicável a um material + unidade + fornecedor ────────
// Contrato de casamento (preserva o comportamento das densidades legadas
// que este cadastro substituiu):
//   1. `grupo` casa por SUBSTRING contra o material do registro — "BRITA"
//      cobre "BRITA 0"/"BRITA 1"/qualquer variante numa linha só. Entre
//      vários grupos que casam (ex.: "AREIA NATURAL" e "AREIA NATURAL
//      FINA" contra o material "AREIA NATURAL FINA"), vence o MAIS
//      ESPECÍFICO — o grupo de nome mais longo — em vez de depender da
//      ordem de cadastro (que o analista não controla/enxerga na tabela).
//   2. Entre os que casam, um fator com FORNECEDOR que bate (substring na
//      razão social, sem acento) tem prioridade sobre o fator padrão do
//      grupo (fornecedor vazio).
//   3. Só fatores com umDestino='KG' entram na disputa — é a única
//      unidade que o resto do sistema sabe consumir hoje (ver o
//      comentário de fatoresConversao em state.js).
// Retorna a LINHA do cadastro (não só o número), pra quem chama poder
// citar o fator/fonte em mensagens de erro/tooltip se precisar.
function _lookupFatorConversao(material, umCanonico, fornecedor) {
  if (!umCanonico || umCanonico === 'KG') return null;
  const m = String(material || '').trim().toUpperCase();
  if (!m) return null;
  const fNorm = String(fornecedor || '').trim().toUpperCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');

  const candidatos = (state.fatoresConversao || []).filter(r =>
    r && r.grupo && r.umOrigem === umCanonico && (r.umDestino || 'KG') === 'KG' &&
    m.includes(String(r.grupo).trim().toUpperCase())
  );
  if (!candidatos.length) return null;

  const especificos = fNorm
    ? candidatos.filter(r => r.fornecedor &&
        fNorm.includes(String(r.fornecedor).trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')))
    : [];
  const pool = especificos.length ? especificos : candidatos.filter(r => !r.fornecedor);
  if (!pool.length) return null;

  // Mais específico (grupo mais longo) primeiro — desempate determinístico
  // que não depende da ordem de inserção na tabela.
  return [...pool].sort((a, b) => String(b.grupo).length - String(a.grupo).length)[0];
}

/**
 * Converte o peso de uma NF para KG, aplicando o fator de conversão
 * correto conforme a unidade de medida, o material e o FORNECEDOR —
 * consultando o cadastro de Configurações → Fatores de Conversão.
 *
 * Regras:
 *  TO → × 1000 (constante física universal, não é densidade — não passa
 *       pelo cadastro).
 *  M3 / L → busca em state.fatoresConversao (ver _lookupFatorConversao):
 *       achou fator → aplica; não achou → retorna peso BRUTO (mesmo
 *       contrato de sempre: nunca inventa fator).
 *  KG / unidade não reconhecida → sem conversão.
 *
 * @param {number|string} peso
 * @param {string} um - unidade de medida do registro
 * @param {string} material - nome do material
 * @param {string} [fornecedor] - razão social; só pesa quando há fator
 *        específico cadastrado para ele. Omitir usa só o fator padrão do
 *        grupo (mesmo comportamento de quando o parâmetro não existia).
 * @returns {number} peso em KG
 */
function _convertNfPesoToKg(peso, um, material, fornecedor) {
  const p = Math.abs(num(peso));
  const canon = _normalizarUM(um);
  if (canon === 'TO') return p * 1000;
  if (!canon || canon === 'KG') return p;
  const fator = _lookupFatorConversao(material, canon, fornecedor);
  return fator ? p * num(fator.fator) : p; // sem fator cadastrado — retorna bruto
}

/**
 * Retorna true se uma NF precisa de fator de conversão volumétrico mas
 * nenhum está cadastrado (nem padrão do grupo, nem específico do
 * fornecedor) — sinaliza que o peso injetado no cálculo está bruto e pode
 * estar errado.
 *
 * @param {string} um       - unidade de medida
 * @param {string} material - nome do material
 * @param {string} [fornecedor] - razão social. Sem ela, a checagem só
 *        enxerga o fator PADRÃO do grupo — um material com fator só
 *        específico-por-fornecedor (sem padrão) dispararia aviso falso
 *        pra quem não passar este parâmetro. Call sites que têm o dado à
 *        mão devem passá-lo (ver os 5 call sites em ui.js/analitico.js).
 * @returns {boolean}
 */
function _nfNeedsConversionWarning(um, material, fornecedor) {
  const canon = _normalizarUM(um);
  if (canon !== 'M3' && canon !== 'L') return false; // só unidades volumétricas avisam
  return !_lookupFatorConversao(material, canon, fornecedor);
}

// ── Migração única (ver applySavedState, persist.js) ────────────────────
// Os 11 fatores que antes viviam fixos no código, agora como linhas do
// cadastro — roda UMA VEZ, só em snapshots salvos antes desta
// funcionalidade existir (nunca de novo depois, mesmo que o analista
// apague tudo — ver o comentário no chamador). BRITA e AREIA ARTIFICIAL
// entram como fator PADRÃO do grupo (sem fornecedor): não tinham tabela de
// fornecedor no código legado, e não é este migrador que deveria inventar
// uma.
function _seedFatoresConversaoLegado() {
  const agora = new Date().toLocaleDateString('pt-BR');
  // gerarIdRegistro() (normalize.js) — precisa ser UUID de verdade pra
  // sincronizar com a coluna `id uuid` do Supabase, mesmo motivo do id
  // gerado em salvarFatorConversao (config.js).
  const linha = (grupo, fornecedor, fator) => ({
    id: gerarIdRegistro(),
    grupo, fornecedor, umOrigem: 'M3', umDestino: 'KG', fator, created: agora
  });
  return [
    linha('AREIA NATURAL FINA', '',                  1400),
    linha('AREIA NATURAL FINA', 'GMB',                1500),
    linha('AREIA NATURAL FINA', 'GATTO',              1500),
    linha('AREIA NATURAL FINA', 'AREAL SANTA ROSA',   1300),
    linha('AREIA NATURAL',      '',                   1300),
    linha('AREIA NATURAL',      'MINERAJIL',          1440),
    linha('AREIA NATURAL',      'GATTO',              1450),
    linha('AREIA NATURAL',      'GMB',                1450),
    linha('AREIA NATURAL',      'ITAGUACU',           1400),
    linha('BRITA',              '',                   1400),
    linha('AREIA ARTIFICIAL',   '',                   1500)
  ];
}

// Normalizadores de OS fora de calcPendentesIntegracao para a aba Erros de saldo
// (js/erros-saldo.js) usar os mesmos — corpo idêntico (11/12/2026).
function _pendNormSapRefOS(raw) {
  const s = String(raw || '').trim().toUpperCase();
  const dashIdx = s.lastIndexOf('-');
  if (dashIdx >= 0) {
    return s.slice(dashIdx + 1).replace(/^0+/, '') || '0';
  }
  return s.replace(/^0+/, '') || '0';
}
function _pendNormOS(raw) {
  return String(raw || '').trim().toUpperCase().replace(/^0+/, '') || '0';
}

function calcPendentesIntegracao({ central, dtIni, dtFim, sapNoPeriodo, entradasDaCentral }) {

  /**
   * Normalise a NF number for matching.
   *
   * The local system stores only the numeric part, e.g. "15464", "5151".
   * SAP stores it with a check-digit suffix, e.g. "15464-2", "0005151-7".
   *
   * Strategy: always reduce to just the numeric base (strip leading zeros,
   * discard the "-suffix" check digit entirely), so both sides compare equal.
   *
   * Examples:
   *   Local "15464"      → "15464"
   *   SAP   "15464-2"    → "15464"
   *   SAP   "0005151-7"  → "5151"
   *   Local "555555"     → "555555"
   *   SAP   "555555-2"   → "555555"
   */
  function normNF(raw) {
    const s = String(raw || '').trim().toUpperCase();
    const dashIdx = s.lastIndexOf('-');
    // Drop the check-digit suffix (everything after the last dash)
    const base = dashIdx > 0 ? s.slice(0, dashIdx) : s;
    return base.replace(/^0+/, '') || '0';
  }

  /**
   * Normalise a SAP ref for OS matching: extract the numeric portion after
   * the last "-". "I004-6047" → "6047", "6047" → "6047".
   * Leading zeros are stripped so "I004-00123" → "123".
   */
  const normSapRefOS = _pendNormSapRefOS;

  /**
   * Normalise an OS number from the Saídas module: strip leading zeros.
   * "06047" → "6047", "6047" → "6047".
   */
  const normOS = _pendNormOS;

  // Build lookup sets from SAP records for this central+period.
  // Two sets: one for NF matching (normalised NF format),
  //           one for OS matching (numeric part of ref only).
  const sapNFRefs  = new Set(); // normalised NF values
  const sapOSRefs  = new Set(); // numeric part of SAP ref (for OS lookup)

  sapNoPeriodo.forEach(s => {
    const cod = normMov(s.movimento);
    const ref = String(s.ref       || '').trim().toUpperCase();
    const doc = String(s.documento || '').trim().toUpperCase();

    if (CODIGOS_ENTRADA.has(cod)) {
      // Entradas SAP (101/801) → used for NF matching
      if (ref) sapNFRefs.add(normNF(ref));
      if (doc) sapNFRefs.add(normNF(doc));
    } else if (cod === '201') {
      // Saídas SAP mov 201 ONLY → used for OS matching (numeric part of ref)
      if (ref) sapOSRefs.add(normSapRefOS(ref));
      if (doc) sapOSRefs.add(normSapRefOS(doc));
    }
  });

  const inPeriodLocal = (dateStr) => {
    const d = parseDate(dateStr);
    return d && d >= dtIni && d <= dtFim;
  };

  // NFs pendentes: entradas desta central no período cujo NF não aparece no SAP
  // Only check mov 101 and 801 (CODIGOS_ENTRADA).
  // Usa dtDescarga para o filtro de período (data relevante para o período de análise);
  // fallback para dtEmissao caso dtDescarga não esteja preenchida.
  //
  // Prioridade de central: centralCompra, com fallback para centralDestino.
  // Motivo: em NF de TRANSFERÊNCIA (centralCompra ≠ centralDestino), o SAP
  // gera uma REF. própria para o movimento de transferência na central de
  // destino — essa REF. não é a mesma da NF original, então a checagem pelo
  // lado do destino nunca bate e a NF fica pendente "para sempre". Checando
  // pelo lado da centralCompra (onde a REF. da NF original de fato aparece
  // no SAP) evita esse falso-positivo. Fallback para centralDestino cobre
  // os registros sem centralCompra preenchida (comportamento antigo).
  // Fonte das entradas desta central: se o chamador já pré-agrupou
  // state.entradas por central (ver renderAnaliticoMicro em analitico.js),
  // usa o array pronto — evita repetir a varredura completa de
  // state.entradas uma vez por central (O(centrais × registros)). Sem o
  // pré-agrupamento (ex.: refresh avulso de um único card), cai no filtro
  // original — sempre correto, só não é o caminho rápido.
  const entradasBase = entradasDaCentral || (state.entradas || []).filter(r =>
    (r.centralCompra || r.centralDestino || '') === central
  );
  const pendNF = entradasBase.filter(r => {
    if (!inPeriodLocal(r.dtDescarga || r.dtEmissao)) return false;
    if (!r.nf) return false; // sem NF cadastrada — ignorar
    const nfNorm = normNF(r.nf);
    return !sapNFRefs.has(nfNorm);
  });

  // OS pendentes: saídas desta central no período cujo OS não aparece no SAP.
  // SAP stores the OS reference as "I004-NNNN"; the local Saídas module stores
  // just the number (e.g. "6047"). We match on the numeric part only.
  //
  // Reaproveita o índice _saidasByCentral já mantido em ui.js (o mesmo usado
  // pelo restante do Analítico/Dashboard Gerencial, com invalidação própria
  // em todos os pontos onde state.saidas muda) em vez de filtrar
  // state.saidas inteiro a cada central.
  ensureSaidasIndex();
  const saidasBase = _saidasByCentral.get(central) || [];
  const pendOS = saidasBase.filter(r => {
    if (!inPeriodLocal(r.dtEmissao)) return false;
    if (!r.os) return false; // sem OS cadastrada — ignorar
    if (!num(r.peso)) return false; // peso 0 — ignorar
    const osNorm = normOS(r.os);
    return !sapOSRefs.has(osNorm);
  });

  return { pendNF, pendOS };
}

/**
 * Builds the "Pendentes de Integração SAP" section HTML for a central card.
 */
function buildPendIntegSection({ central, dtIni, dtFim, sapNoPeriodo, entradasDaCentral }) {
  const { pendNF, pendOS } = calcPendentesIntegracao({ central, dtIni, dtFim, sapNoPeriodo, entradasDaCentral });
  const nfCount = pendNF.length;
  const osCount = pendOS.length;

  // Salva no cache global — consumido por renderAnaliticoMicro ao injetar sintéticos
  window._pendCache[central] = { pendNF, pendOS };
  const pendState = window._pendConsiderados[central] || {};

  let chipsHtml = '';

  if (nfCount === 0 && osCount === 0) {
    chipsHtml = `<span class="pend-integ-chip pend-integ-chip-ok">
      <i class="ti ti-circle-check" style="font-size:13px"></i>
      Todas NFs e OS integradas
    </span>`;
  } else {
    if (nfCount > 0) {
      const encoded = encodeURIComponent(JSON.stringify(pendNF.map(r => ({
        nf: r.nf, material: r.material || '—', peso: r.peso || 0,
        um: r.um || 'kg', dtEmissao: r.dtEmissao || '—', dtDescarga: r.dtDescarga || '—', fornecedor: r.fornecedor || '—'
      }))));
      const nfAtivo = !!pendState.nf;
      chipsHtml += `<button class="pend-integ-chip pend-integ-chip-nf"
        onclick="event.stopPropagation(); openPendIntegModal(event.currentTarget)"
        data-tipo="NF" data-central="${escapeHtml(central)}" data-items="${encoded}"
        title="Ver NFs não integradas no SAP">
        <i class="ti ti-file-invoice" style="font-size:13px"></i>
        NFs pendentes SAP
        <span class="pend-count-badge">${nfCount}</span>
      </button>
      <button class="pend-integ-chip pend-integ-chip-nf pend-considerar-btn${nfAtivo ? ' pend-considerar-ativo' : ''}"
        onclick="event.stopPropagation(); togglePendConsiderados('${escapeHtml(central)}','nf')"
        title="${nfAtivo ? 'Clique para desconsiderar as NFs pendentes do cálculo' : 'Clique para incluir as NFs pendentes no cálculo'}">
        <i class="ti ${nfAtivo ? 'ti-eye-off' : 'ti-eye-plus'}" style="font-size:13px"></i>
        ${nfAtivo ? 'Desconsiderar NFs' : 'Considerar NFs'}
      </button>`;
    }
    if (osCount > 0) {
      const encoded = encodeURIComponent(JSON.stringify(pendOS.map(r => ({
        os: r.os, material: r.material || '—', peso: r.peso || 0,
        um: r.um || 'kg', dtEmissao: r.dtEmissao || '—', fornecedor: r.fornecedor || '—'
      }))));
      const osAtivo = !!pendState.os;
      chipsHtml += `<button class="pend-integ-chip pend-integ-chip-os"
        onclick="event.stopPropagation(); openPendIntegModal(event.currentTarget)"
        data-tipo="OS" data-central="${escapeHtml(central)}" data-items="${encoded}"
        title="Ver OS não integradas no SAP">
        <i class="ti ti-clipboard-list" style="font-size:13px"></i>
        OS pendentes SAP
        <span class="pend-count-badge">${osCount}</span>
      </button>
      <button class="pend-integ-chip pend-integ-chip-os pend-considerar-btn${osAtivo ? ' pend-considerar-ativo' : ''}"
        onclick="event.stopPropagation(); togglePendConsiderados('${escapeHtml(central)}','os')"
        title="${osAtivo ? 'Clique para desconsiderar as OS pendentes do cálculo' : 'Clique para incluir as OS pendentes no cálculo'}">
        <i class="ti ${osAtivo ? 'ti-eye-off' : 'ti-eye-plus'}" style="font-size:13px"></i>
        ${osAtivo ? 'Desconsiderar OS' : 'Considerar OS'}
      </button>`;
    }
  }

  return `
    <div class="pend-integ-section">
      <div class="micro-section-title">
        <i class="ti ti-cloud-off"></i>
        Integração SAP
      </div>
      <div class="pend-integ-chips">${chipsHtml}</div>
    </div>`;
}

/**
 * Mesma seção "Integração SAP", mas para o card de MATERIAL da Visão Micro
 * agrupada por material: as pendências são as daquele material em TODAS as
 * centrais, e o "Considerar" passa a ser por material (não por central).
 *
 * Não recalcula nada — recebe pronto o que renderAnaliticoMicro já apurou
 * chamando calcPendentesIntegracao uma vez por central (mesma passada que
 * alimenta window._pendCache).
 *
 * @param {string}   material
 * @param {object[]} pendNF - itens { e, central } (e = registro de Entradas)
 * @param {object[]} pendOS - itens { e, central } (e = registro de Saídas)
 */
function buildPendIntegSectionMaterial({ material, pendNF, pendOS }) {
  const nfCount = pendNF.length;
  const osCount = pendOS.length;
  const pendState = {
    nf: pendNF.some(({ central }) => pendConsidera(central, material, 'nf')),
    os: pendOS.some(({ central }) => pendConsidera(central, material, 'os'))
  };

  let chipsHtml = '';

  if (nfCount === 0 && osCount === 0) {
    chipsHtml = `<span class="pend-integ-chip pend-integ-chip-ok">
      <i class="ti ti-circle-check" style="font-size:13px"></i>
      Todas NFs e OS deste material integradas
    </span>`;
  } else {
    if (nfCount > 0) {
      const encoded = encodeURIComponent(JSON.stringify(pendNF.map(({ e, central }) => ({
        central, nf: e.nf, material: e.material || '—', peso: e.peso || 0,
        um: e.um || 'kg', dtEmissao: e.dtEmissao || '—', dtDescarga: e.dtDescarga || '—', fornecedor: e.fornecedor || '—'
      }))));
      const nfAtivo = !!pendState.nf;
      chipsHtml += `<button class="pend-integ-chip pend-integ-chip-nf"
        onclick="event.stopPropagation(); openPendIntegModal(event.currentTarget)"
        data-tipo="NF" data-escopo="material" data-material="${escapeHtml(material)}" data-central="—" data-items="${encoded}"
        title="Ver NFs deste material não integradas no SAP">
        <i class="ti ti-file-invoice" style="font-size:13px"></i>
        NFs pendentes SAP
        <span class="pend-count-badge">${nfCount}</span>
      </button>
      <button class="pend-integ-chip pend-integ-chip-nf pend-considerar-btn${nfAtivo ? ' pend-considerar-ativo' : ''}"
        onclick="event.stopPropagation(); togglePendConsideradosMat('${escapeHtml(material)}','nf')"
        title="${nfAtivo ? 'Clique para desconsiderar as NFs pendentes deste material do cálculo' : 'Clique para incluir as NFs pendentes deste material no cálculo'}">
        <i class="ti ${nfAtivo ? 'ti-eye-off' : 'ti-eye-plus'}" style="font-size:13px"></i>
        ${nfAtivo ? 'Desconsiderar NFs' : 'Considerar NFs'}
      </button>`;
    }
    if (osCount > 0) {
      const encoded = encodeURIComponent(JSON.stringify(pendOS.map(({ e, central }) => ({
        central, os: e.os, material: e.material || '—', peso: e.peso || 0,
        um: e.um || 'kg', dtEmissao: e.dtEmissao || '—', fornecedor: e.fornecedor || '—'
      }))));
      const osAtivo = !!pendState.os;
      chipsHtml += `<button class="pend-integ-chip pend-integ-chip-os"
        onclick="event.stopPropagation(); openPendIntegModal(event.currentTarget)"
        data-tipo="OS" data-escopo="material" data-material="${escapeHtml(material)}" data-central="—" data-items="${encoded}"
        title="Ver OS deste material não integradas no SAP">
        <i class="ti ti-clipboard-list" style="font-size:13px"></i>
        OS pendentes SAP
        <span class="pend-count-badge">${osCount}</span>
      </button>
      <button class="pend-integ-chip pend-integ-chip-os pend-considerar-btn${osAtivo ? ' pend-considerar-ativo' : ''}"
        onclick="event.stopPropagation(); togglePendConsideradosMat('${escapeHtml(material)}','os')"
        title="${osAtivo ? 'Clique para desconsiderar as OS pendentes deste material do cálculo' : 'Clique para incluir as OS pendentes deste material no cálculo'}">
        <i class="ti ${osAtivo ? 'ti-eye-off' : 'ti-eye-plus'}" style="font-size:13px"></i>
        ${osAtivo ? 'Desconsiderar OS' : 'Considerar OS'}
      </button>`;
    }
  }

  return `
    <div class="pend-integ-section">
      <div class="micro-section-title">
        <i class="ti ti-cloud-off"></i>
        Integração SAP
      </div>
      <div class="pend-integ-chips">${chipsHtml}</div>
    </div>`;
}

// ── Estado compartilhado do modal de pendentes ───────────────────────────
// Permite que o filtro de mês funcione tanto no modal por central quanto
// no modal global, sem duplicar a lógica de renderização da tabela.
// ── Cache SAP global para o modal de pendentes ───────────────────────────
// Construído uma única vez por sessão (ou até que os dados SAP mudem via
// importação). Evita rebuildar os Sets de referências a cada abertura do modal.
let _pimGlobalSapCache = null;

/** Funções de normalização — espelham as de calcPendentesIntegracao. */
const _pimNormNF = raw => {
  const s = String(raw || '').trim().toUpperCase();
  const dash = s.lastIndexOf('-');
  return (dash > 0 ? s.slice(0, dash) : s).replace(/^0+/, '') || '0';
};
const _pimNormOS       = raw => String(raw || '').trim().toUpperCase().replace(/^0+/, '') || '0';
const _pimNormSapRefOS = raw => {
  const s = String(raw || '').trim().toUpperCase();
  const dash = s.lastIndexOf('-');
  return (dash >= 0 ? s.slice(dash + 1) : s).replace(/^0+/, '') || '0';
};

/**
 * Constrói (ou retorna em cache) os Sets de NF/OS já integradas por central,
 * varrendo todo o histórico SAP sem filtro de período.
 * @returns {{ nfRefs: Map<string, Set>, osRefs: Map<string, Set> }}
 */
function _pimGetSapCache() {
  if (_pimGlobalSapCache) return _pimGlobalSapCache;
  const { byCentral } = getSapIndex();
  const nfRefs = new Map();
  const osRefs = new Map();
  byCentral.forEach((records, central) => {
    const nfSet = new Set(), osSet = new Set();
    records.forEach(s => {
      const cod = String(s.movimento || '').trim().toUpperCase();
      const ref = String(s.ref       || '').trim().toUpperCase();
      const doc = String(s.documento || '').trim().toUpperCase();
      if (cod === '101' || cod === '801') {
        if (ref) nfSet.add(_pimNormNF(ref));
        if (doc) nfSet.add(_pimNormNF(doc));
      } else if (cod === '201') {
        if (ref) osSet.add(_pimNormSapRefOS(ref));
        if (doc) osSet.add(_pimNormSapRefOS(doc));
      }
    });
    nfRefs.set(central, nfSet);
    osRefs.set(central, osSet);
  });
  _pimGlobalSapCache = { nfRefs, osRefs };
  return _pimGlobalSapCache;
}

/** Invalida o cache (chamar após importação de dados SAP). */
function _pimClearSapCache() { _pimGlobalSapCache = null; }

const _pimState = {
  allItems:    [],     // todos os itens sem filtro de mês/busca
  filtered:    [],     // itens após filtro de mês + busca
  tipo:        'NF',   // 'NF' | 'OS'
  isGlobal:    false,  // true = exibe coluna Central
  showCentral: false,  // true = exibe coluna Central sem ser o modal global
                       // (modal por MATERIAL: itens de várias centrais)
  scopePrefix: 'Central', // rótulo do recorte no sub-título ('Central'|'Material')
  activeMonth: 'all',  // 'all' | 'YYYY-MM'
  search:      '',     // texto de busca livre (Material, Fornecedor, NF/OS, Datas)
  centralLabel:'',     // texto exibido no sub-título (modal por central/material)
  page:        0,      // página atual (0-indexed)
  totalPages:  1,      // calculado em _pimRender
  PAGE_SIZE:   100,    // linhas por página
};

const _PIM_MESES = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

/** Extrai 'YYYY-MM' de uma string de data (DD/MM/AAAA ou YYYY-MM-DD). */
function _pimMonthKey(dateStr) {
  if (!dateStr || dateStr === '—') return null;
  const s = String(dateStr);
  const m1 = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m1) return `${m1[3]}-${m1[2]}`;
  const m2 = s.match(/^(\d{4})-(\d{2})/);
  if (m2) return `${m2[1]}-${m2[2]}`;
  return null;
}

/** Retorna a data relevante de um item para fins de filtro de mês. */
function _pimItemDate(it, tipo) {
  return tipo === 'NF' ? (it.dtDescarga || it.dtEmissao) : it.dtEmissao;
}

/**
 * Verifica se um item bate com o texto de busca livre.
 * Campos considerados: Material, Fornecedor, NF/OS e Datas (Emissão + Descarga
 * quando aplicável). Comparação insensível a maiúsculas/acentos via normalizeText().
 */
function _pimMatchesSearch(it, tipo, normQuery) {
  if (!normQuery) return true;
  const haystack = [
    it.material,
    it.fornecedor,
    tipo === 'NF' ? it.nf : it.os,
    it.dtEmissao,
    tipo === 'NF' ? it.dtDescarga : null
  ];
  return haystack.some(v => v != null && normalizeText(String(v)).includes(normQuery));
}

/**
 * Reaplica o filtro de mês + busca sobre allItems e reseta para a primeira
 * página. Chamada tanto por pimSetMonth quanto por pimSetSearch — mantém os
 * dois filtros combinados (AND) sem duplicar a lógica de filtragem.
 */
function _pimApplyFilters() {
  const { allItems, tipo, activeMonth, search } = _pimState;
  const normQuery = normalizeText(search || '');
  _pimState.filtered = allItems.filter(it => {
    if (activeMonth !== 'all' && _pimMonthKey(_pimItemDate(it, tipo)) !== activeMonth) return false;
    return _pimMatchesSearch(it, tipo, normQuery);
  });
  _pimState.page = 0;
}

/** Renderiza thead + tbody + count + pills + paginação com o estado atual. */
function _pimRender() {
  const { filtered, tipo, isGlobal, allItems, activeMonth, PAGE_SIZE } = _pimState;
  // Coluna "Central": sempre no modal global e também no modal por MATERIAL
  // (Visão Micro agrupada por material — ali os pendentes vêm de várias
  // centrais, então sem essa coluna a lista fica ambígua).
  const showCentral = isGlobal || !!_pimState.showCentral;
  const _num = v => { const n = parseFloat(String(v ?? 0).replace(',','.')); return Number.isFinite(n) ? n : 0; };
  const _fmt = n => isNaN(n) ? '—' : Math.abs(n).toLocaleString('pt-BR', {minimumFractionDigits:2, maximumFractionDigits:2});

  // ── Paginação ────────────────────────────────────────────────────────────
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  _pimState.totalPages = totalPages;
  const page = Math.min(_pimState.page, totalPages - 1);
  _pimState.page = page;
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  // ── Sub-título ───────────────────────────────────────────────────────────
  const subTotal = filtered.length;
  const subSuffix = `${subTotal} registro${subTotal !== 1 ? 's' : ''} pendente${subTotal !== 1 ? 's' : ''}`;
  const subEl = document.getElementById('pim-sub');
  if (subEl) {
    subEl.textContent = isGlobal
      ? `${subSuffix} em todas as centrais`
      : `${_pimState.scopePrefix || 'Central'}: ${_pimState.centralLabel} · ${subSuffix}`;
  }

  // ── Resumo por material (topo do modal) ─────────────────────────────────
  // Soma a quantidade pendente de cada material dentro do recorte ATUAL
  // (mês + busca já aplicados em `filtered`) — dinâmico, some/reaparece
  // conforme o usuário filtra. NF é sempre somado já convertido para KG
  // (mesmo valor exibido na coluna Quantidade); OS agrupa por material+UM
  // pra nunca somar unidades diferentes sob o mesmo total.
  const summaryEl = document.getElementById('pim-material-summary');
  if (summaryEl) {
    if (!filtered.length) {
      summaryEl.innerHTML = '';
      summaryEl.style.display = 'none';
    } else {
      const totalsByKey = new Map(); // key -> { mat, um, qty }
      filtered.forEach(it => {
        const mat = it.material || '—';
        if (tipo === 'NF') {
          const qty = _convertNfPesoToKg(it.peso, it.um, it.material, it.fornecedor);
          const cur = totalsByKey.get(mat) || { mat, um: 'KG', qty: 0 };
          cur.qty += qty;
          totalsByKey.set(mat, cur);
        } else {
          const um = String(it.um || 'kg').toUpperCase();
          const key = mat + '|' + um;
          const cur = totalsByKey.get(key) || { mat, um, qty: 0 };
          cur.qty += _num(it.peso);
          totalsByKey.set(key, cur);
        }
      });
      const sortedTotals = [...totalsByKey.values()].sort((a, b) => b.qty - a.qty);
      const MAX_CELLS = 24;
      const shown = sortedTotals.slice(0, MAX_CELLS);
      const rest  = sortedTotals.length - shown.length;
      const chipColor = tipo === 'NF' ? 'var(--green)' : 'var(--red)';
      const cellsHtml = shown.map(t => `
        <div class="pim-material-cell" title="${escapeHtml(t.mat)}">
          <div class="pim-material-cell-name">Total ${escapeHtml(t.mat)}</div>
          <div class="pim-material-cell-qty" style="color:${chipColor}">${_fmt(t.qty)} ${escapeHtml(t.um)}</div>
        </div>`).join('');
      const moreHtml = rest > 0
        ? `<div class="pim-material-cell pim-material-cell-more">+${rest} material${rest > 1 ? 'is' : ''}</div>`
        : '';
      summaryEl.innerHTML = `<div class="pim-material-grid">${cellsHtml}${moreHtml}</div>`;
      summaryEl.style.display = '';
    }
  }

  // ── Filter bar (pills de mês) ─────────────────────────────────────────────
  const filterBar = document.getElementById('pim-filter-bar');
  if (filterBar) {
    const monthKeys = [...new Set(
      allItems.map(it => _pimMonthKey(_pimItemDate(it, tipo))).filter(Boolean)
    )].sort();
    if (monthKeys.length > 1) {
      filterBar.innerHTML = [
        `<button class="pim-month-pill${activeMonth === 'all' ? ' active' : ''}" onclick="pimSetMonth('all')">Todos</button>`,
        ...monthKeys.map(key => {
          const [yyyy, mm] = key.split('-');
          const label = `${_PIM_MESES[parseInt(mm,10)-1]}/${yyyy}`;
          return `<button class="pim-month-pill${activeMonth === key ? ' active' : ''}" onclick="pimSetMonth('${key}')">${label}</button>`;
        })
      ].join('');
      filterBar.style.display = '';
    } else {
      filterBar.innerHTML = '';
      filterBar.style.display = 'none';
    }
  }

  // ── Thead ─────────────────────────────────────────────────────────────────
  const thead = document.getElementById('pim-thead');
  if (thead) {
    thead.innerHTML = tipo === 'NF'
      ? `<tr>${showCentral ? '<th>Central</th>' : ''}<th>NF</th><th>Material</th><th>Fornecedor</th><th>Dt. Emissão</th><th>Dt. Descarga</th><th style="text-align:right">Quantidade</th></tr>`
      : `<tr>${showCentral ? '<th>Central</th>' : ''}<th>OS</th><th>Material</th><th>Fornecedor</th><th>Dt. Emissão</th><th style="text-align:right">Quantidade</th></tr>`;
  }

  // ── Tbody (apenas a página atual) ─────────────────────────────────────────
  const tbody = document.getElementById('pim-tbody');
  if (tbody) {
    const colSpan = tipo === 'NF' ? (showCentral ? 7 : 6) : (showCentral ? 6 : 5);
    if (!pageItems.length) {
      tbody.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center;color:var(--text3);padding:24px">Nenhum registro pendente encontrado</td></tr>`;
    } else if (tipo === 'NF') {
      tbody.innerHTML = pageItems.map(it => {
        const noConv = _nfNeedsConversionWarning(it.um, it.material, it.fornecedor);
        const convertedPeso = _convertNfPesoToKg(it.peso, it.um, it.material, it.fornecedor);
        const qtdCell = noConv
          ? `<td class="td-mono" style="text-align:right;color:var(--amber)" title="Sem fator de conversão cadastrado para ${escapeHtml(String(it.um||''))} — valor exibido sem conversão">
               <i class="ti ti-alert-triangle" style="font-size:11px;margin-right:3px;vertical-align:middle"></i>${_fmt(convertedPeso)} ${escapeHtml(String(it.um||'kg'))}
             </td>`
          : `<td class="td-mono" style="text-align:right;color:var(--green)">${_fmt(convertedPeso)} KG</td>`;
        return `<tr${noConv ? ' class="pim-row-no-conv"' : ''}>
          ${showCentral ? `<td class="td-muted">${escapeHtml(it.central||'—')}</td>` : ''}
          <td class="td-mono" style="font-weight:600;color:var(--green)">${escapeHtml(String(it.nf||'—'))}</td>
          <td>${escapeHtml(String(it.material||'—'))}</td>
          <td class="td-muted">${escapeHtml(String(it.fornecedor||'—'))}</td>
          <td class="td-muted">${escapeHtml(String(it.dtEmissao||'—'))}</td>
          <td class="td-muted">${escapeHtml(String(it.dtDescarga||'—'))}</td>
          ${qtdCell}
        </tr>`;
      }).join('');
    } else {
      tbody.innerHTML = pageItems.map(it => `<tr>
        ${showCentral ? `<td class="td-muted">${escapeHtml(it.central||'—')}</td>` : ''}
        <td class="td-mono" style="font-weight:600;color:var(--red)">${escapeHtml(String(it.os||'—'))}</td>
        <td>${escapeHtml(String(it.material||'—'))}</td>
        <td class="td-muted">${escapeHtml(String(it.fornecedor||'—'))}</td>
        <td class="td-muted">${escapeHtml(String(it.dtEmissao||'—'))}</td>
        <td class="td-mono" style="text-align:right;color:var(--red)">${_fmt(_num(it.peso))} ${escapeHtml(String(it.um||'kg'))}</td>
      </tr>`).join('');
    }
  }

  // ── Rodapé: contagem + paginação ──────────────────────────────────────────
  const countEl = document.getElementById('pim-count');
  if (countEl) {
    if (totalPages > 1) {
      const start = page * PAGE_SIZE + 1;
      const end   = Math.min((page + 1) * PAGE_SIZE, filtered.length);
      countEl.textContent = `${start}–${end} de ${subTotal} registro${subTotal !== 1 ? 's' : ''}`;
    } else {
      countEl.textContent = `${subTotal} registro${subTotal !== 1 ? 's' : ''} pendente${subTotal !== 1 ? 's' : ''}`;
    }
  }

  const pgEl = document.getElementById('pim-pagination');
  if (pgEl) {
    if (totalPages > 1) {
      pgEl.style.display = '';
      const pgInfo = document.getElementById('pim-pg-info');
      if (pgInfo) pgInfo.textContent = `${page + 1} / ${totalPages}`;
      const first = document.getElementById('pim-pg-first');
      const prev  = document.getElementById('pim-pg-prev');
      const next  = document.getElementById('pim-pg-next');
      const last  = document.getElementById('pim-pg-last');
      if (first) first.disabled = page === 0;
      if (prev)  prev.disabled  = page === 0;
      if (next)  next.disabled  = page >= totalPages - 1;
      if (last)  last.disabled  = page >= totalPages - 1;
    } else {
      pgEl.style.display = 'none';
    }
  }
}

/** Aplica filtro de mês (combinado com a busca ativa), reseta página e re-renderiza. */
function pimSetMonth(monthKey) {
  _pimState.activeMonth = monthKey;
  _pimApplyFilters();
  _pimRender();
}

// Pequeno debounce evita re-renderizar a tabela inteira a cada tecla digitada
// (a paginação/thead/tbody são recriados via innerHTML) — 120ms é imperceptível
// pro usuário mas poupa DOM churn em buscas rápidas.
let _pimSearchDebounce = null;

/** Aplica busca livre (combinada com o filtro de mês ativo), reseta página e re-renderiza. */
function pimSetSearch(value) {
  _pimState.search = value || '';
  clearTimeout(_pimSearchDebounce);
  _pimSearchDebounce = setTimeout(() => {
    _pimApplyFilters();
    _pimRender();
  }, 120);
}

/** Navega para uma página específica da tabela. */
function pimGoToPage(n) {
  const total = _pimState.totalPages || 1;
  _pimState.page = Math.max(0, Math.min(n, total - 1));
  _pimRender();
}

function openPendIntegModal(trigger) {
  const overlay = document.getElementById('pim-overlay');
  if (!overlay) return;

  const tipo    = trigger.dataset.tipo || '?';
  const central = trigger.dataset.central || '—';
  // escopo 'material': chip aberto a partir de um card de MATERIAL (Visão
  // Micro agrupada por material) — os itens vêm de várias centrais, então o
  // recorte do sub-título é o material e a coluna Central passa a aparecer.
  // escopo 'multi' (Operações): vários itens/centrais, rótulo e prefixo vêm de data-rotulo / data-prefixo.
  const multi = trigger.dataset.escopo === 'multi';
  const isMaterial = trigger.dataset.escopo === 'material' || multi;
  let items = [];
  try { items = JSON.parse(decodeURIComponent(trigger.dataset.items || '[]')); } catch(e) {}

  document.getElementById('pim-title').textContent =
    tipo === 'NF' ? 'NFs sem integração SAP' : 'OS sem integração SAP';

  // Inicializa estado compartilhado
  _pimState.allItems    = items;
  _pimState.filtered    = items;
  _pimState.tipo        = tipo;
  _pimState.isGlobal    = false;
  _pimState.showCentral = isMaterial;
  _pimState.scopePrefix = multi ? trigger.dataset.prefixo : isMaterial ? 'Material' : 'Central';
  _pimState.activeMonth = 'all';
  _pimState.search      = '';
  _pimState.centralLabel = multi ? trigger.dataset.rotulo : isMaterial ? (trigger.dataset.material || '—') : central;
  const pimSearchEl = document.getElementById('pim-search');
  if (pimSearchEl) pimSearchEl.value = '';

  _pimRender();
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function closePendIntegModal() {
  const overlay = document.getElementById('pim-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

/**
 * Monta a lista de TODAS as NFs ou OS pendentes de integração SAP, sem filtro
 * de período ou central.
 *
 * Lógica:
 *  • NFs: varre state.entradas inteiro; considera pendente qualquer registro
 *    com campo `nf` que não tenha correspondência no SAP (mov 101/801) da
 *    central de destino/compra daquela entrada, usando toda a história SAP
 *    (sem filtro de período).
 *  • OS: varre state.saidas inteiro; considera pendente qualquer registro com
 *    campo `os` que não tenha correspondência no SAP (mov 201) da central,
 *    usando toda a história SAP.
 *
 * Extraída de openPendIntegGlobalModal para ser reaproveitada pela Visão
 * Pendências do Analítico (pendencias.js), que precisa dos MESMOS itens mas
 * com recorte de período/central próprio.
 *
 * @param {'NF'|'OS'} tipo
 * @returns {object[]} itens pendentes, ordenados por central + data + doc
 */
function buildPendIntegGlobalItems(tipo) {
  const { nfRefs, osRefs } = _pimGetSapCache(); // cache SAP — O(1) após primeira chamada
  const items = [];

  if (tipo === 'NF') {
    (state.entradas || []).forEach(r => {
      if (!r.nf) return;
      // Mesma prioridade de calcPendentesIntegracao: centralCompra primeiro,
      // fallback centralDestino — evita falso-positivo em NF de
      // transferência (REF. gerada pelo SAP na central de destino não bate
      // com a REF. da NF original).
      const central = r.centralCompra || r.centralDestino || '';
      if (!central) return;
      const centralNFRefs = nfRefs.get(central) || new Set();
      if (!centralNFRefs.has(_pimNormNF(r.nf))) {
        items.push({
          central, nf: r.nf,
          material:  r.material   || '—',
          fornecedor:r.fornecedor  || '—',
          dtEmissao: r.dtEmissao  || '—',
          dtDescarga:r.dtDescarga || '—',
          peso: r.peso || 0, um: r.um || 'kg'
        });
      }
    });
    items.sort((a, b) =>
      a.central.localeCompare(b.central, 'pt-BR') ||
      (a.dtDescarga || a.dtEmissao).localeCompare(b.dtDescarga || b.dtEmissao) ||
      String(a.nf).localeCompare(String(b.nf), 'pt-BR')
    );
  } else {
    (state.saidas || []).forEach(r => {
      if (!r.os) return;
      if (!num(r.peso)) return; // peso 0 — ignorar
      const central = r.central || '';
      if (!central) return;
      const centralOSRefs = osRefs.get(central) || new Set();
      if (!centralOSRefs.has(_pimNormOS(r.os))) {
        items.push({
          central, os: r.os,
          material:  r.material   || '—',
          fornecedor:r.fornecedor  || '—',
          dtEmissao: r.dtEmissao  || '—',
          peso: r.peso || 0, um: r.um || 'kg'
        });
      }
    });
    items.sort((a, b) =>
      a.central.localeCompare(b.central, 'pt-BR') ||
      a.dtEmissao.localeCompare(b.dtEmissao) ||
      String(a.os).localeCompare(String(b.os), 'pt-BR')
    );
  }

  return items;
}

/**
 * Exibe TODAS as NFs ou OS pendentes de integração SAP, sem filtro de
 * período ou central. Chamado pelos botões globais nas páginas Entradas/Saídas.
 *
 * @param {'NF'|'OS'} tipo
 */
function openPendIntegGlobalModal(tipo) {
  const overlay = document.getElementById('pim-overlay');
  if (!overlay) return;

  // ── Abre o modal imediatamente com spinner ───────────────────────────────
  // O cálculo pesado acontece após o browser pintar o estado de carregamento,
  // eliminando a sensação de "travamento" ao clicar no botão.
  document.getElementById('pim-title').textContent =
    tipo === 'NF' ? 'NFs sem integração SAP — Todas as Centrais'
                  : 'OS sem integração SAP — Todas as Centrais';
  document.getElementById('pim-sub').textContent = 'Calculando...';
  const filterBarEl = document.getElementById('pim-filter-bar');
  if (filterBarEl) { filterBarEl.innerHTML = ''; filterBarEl.style.display = 'none'; }
  const summaryElInit = document.getElementById('pim-material-summary');
  if (summaryElInit) { summaryElInit.innerHTML = ''; summaryElInit.style.display = 'none'; }
  const pimSearchElInit = document.getElementById('pim-search');
  if (pimSearchElInit) pimSearchElInit.value = '';
  _pimState.search = '';
  const theadEl = document.getElementById('pim-thead');
  const tbodyEl = document.getElementById('pim-tbody');
  const colSpan = tipo === 'NF' ? 7 : 6;
  if (theadEl) theadEl.innerHTML = '';
  if (tbodyEl) tbodyEl.innerHTML = `<tr><td colspan="${colSpan}" style="text-align:center;padding:36px;color:var(--text3)">
    <i class="ti ti-loader-2" style="font-size:22px;display:block;margin:0 auto 10px;animation:spin 1s linear infinite"></i>
    Calculando pendentes de todas as centrais...
  </td></tr>`;
  const pgEl = document.getElementById('pim-pagination');
  if (pgEl) pgEl.style.display = 'none';
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');

  // ── Computa após o browser pintar o spinner ──────────────────────────────
  setTimeout(() => {
    const items = buildPendIntegGlobalItems(tipo);

    // Atualiza contadores nos botões globais
    const nfCountEl = document.getElementById('pend-global-nf-count');
    const osCountEl = document.getElementById('pend-global-os-count');
    if (tipo === 'NF' && nfCountEl) nfCountEl.textContent = items.length;
    if (tipo === 'OS' && osCountEl) osCountEl.textContent = items.length;

    // Popula _pimState e renderiza (somente a primeira página)
    _pimState.allItems    = items;
    _pimState.filtered    = items;
    _pimState.tipo        = tipo;
    _pimState.isGlobal    = true;
    _pimState.activeMonth = 'all';
    _pimState.search      = '';
    _pimState.centralLabel = '';
    _pimState.page        = 0;

    _pimRender();
  }, 0);
}

/**
 * Ativa/desativa a consideração de pendentes (NF ou OS) no cálculo do analítico.
 * Chamado pelos botões "Considerar NFs / OS" nos cards de integração SAP.
 * @param {string} central - Nome da central
 * @param {'nf'|'os'} tipo - Tipo de pendente a alternar
 */
/**
 * Mesmo toggle, no escopo MATERIAL — usado pelo card da Visão Micro
 * agrupada por material: liga/desliga as NFs (ou OS) pendentes daquele
 * material em TODAS as centrais. Escreve no mesmo estado por central.
 */
function togglePendConsideradosMat(material, tipo) {
  const centrais = Object.keys(window._pendCache).filter(c => pendMateriais(c, tipo).has(material));
  const ligar = !centrais.some(c => pendConsidera(c, material, tipo));
  centrais.forEach(c => pendMarcar(c, tipo, [material], ligar));
  pendAtualizarTelas(centrais, [material]);
}

function togglePendConsiderados(central, tipo) {
  if (!window._pendConsiderados[central]) {
    window._pendConsiderados[central] = { nf: false, os: false };
  }
  window._pendConsiderados[central][tipo] = !window._pendConsiderados[central][tipo];

  // Refresh cirúrgico: atualiza só o card desta central + o cabeçalho do
  // regional ao qual ela pertence, sem tocar nas demais centrais nem
  // reordenar nada (decisão deliberada — ver refreshCentralCard em
  // analitico.js). Se der certo, encerra aqui.
  if (typeof refreshCentralCard === 'function' && refreshCentralCard(central)) {
    if (typeof microPendSync === 'function') microPendSync(); // botões NF/OS da barra da Micro
    return;
  }

  // ── Fallback de segurança ────────────────────────────────────────────
  // Só chega aqui se o refresh cirúrgico não foi possível (ex: estado
  // global ausente, card não encontrado em tela). Mantém o comportamento
  // antigo — render completo com restauração manual do que estava aberto —
  // para o toggle nunca ficar "travado" sem efeito visível.
  if (window.__analiticoResults && window.__analiticoDtIni && window.__analiticoDtFim) {
    // Salva estado aberto/fechado dos regionais (chave: id do chevron rchev-*)
    const regionaisAbertos = new Set();
    document.querySelectorAll('#an-micro-container .regional-group').forEach(group => {
      const body = group.querySelector('.regional-group-body');
      const chev = group.querySelector('[id^="rchev-"]');
      if (body && body.classList.contains('open') && chev) regionaisAbertos.add(chev.id);
    });

    // Salva estado aberto/fechado dos cards de central (chave: data-central)
    const cardsAbertos = new Set();
    document.querySelectorAll('#an-micro-container .micro-filial-card').forEach(card => {
      const body = card.querySelector('.micro-filial-body');
      if (body && body.classList.contains('open')) cardsAbertos.add(card.dataset.central);
    });

    renderAnaliticoMicro(window.__analiticoResults, window.__analiticoDtIni, window.__analiticoDtFim);

    // Restaura regionais
    document.querySelectorAll('#an-micro-container .regional-group').forEach(group => {
      const body = group.querySelector('.regional-group-body');
      const chev = group.querySelector('[id^="rchev-"]');
      if (chev && regionaisAbertos.has(chev.id)) {
        if (body) body.classList.add('open');
        group.classList.remove('collapsed');
        chev.style.transform = '';
      }
    });

    // Restaura cards de central
    document.querySelectorAll('#an-micro-container .micro-filial-card').forEach(card => {
      if (!cardsAbertos.has(card.dataset.central)) return;
      const body = card.querySelector('.micro-filial-body');
      const chev = card.querySelector('[id^="chev-"]');
      if (body) body.classList.add('open');
      if (chev) chev.style.transform = 'rotate(180deg)';
    });
  }
}

Object.assign(window, { openBreakdownModal, closeBreakdownModal, openPendIntegModal, closePendIntegModal, openPendIntegGlobalModal, buildPendIntegGlobalItems, pimSetMonth, pimGoToPage, _pimClearSapCache, togglePendConsiderados });

// ── Conflict Resolution Modal ───────────────────────────────
let _lrcDetailKey = null;
let _lrcChecked   = new Set();

function _lrcFingerprint(l) {
  return [l.central, l.dtLanc, l.material, String(num(l.peso)), l.fornecedor, l.um].join('|');
}

function _lrcRefreshDetailModal(key) {
  if (!key) return;
  const overlay = document.getElementById('analitico-detail-overlay');
  if (!overlay || !overlay.classList.contains('open')) return;
  // rodarAnalitico é síncrono — cache já está atualizado aqui
  const payload = window.__analiticoDetailCache?.get(String(key));
  if (!payload) return;
  const body = document.getElementById('analitico-detail-body');
  if (body) {
    body.innerHTML = buildAnaliticoDetailHtml(payload);
    if (typeof initHelpBadges === 'function') initHelpBadges();
  }
}

function _lrcRenderCards() {
  const overlay = document.getElementById('lrc-overlay');
  if (!overlay) return;
  const lancs = overlay._lancs || [];

  const checkedTotal = lancs.reduce((sum, l, i) =>
    _lrcChecked.has(i) ? sum + num(l.peso) : sum, 0);

  const estEl = document.getElementById('lrc-est-inicial');
  if (estEl) estEl.textContent = fmtKg(checkedTotal);

  const body = document.getElementById('lrc-body');
  body.innerHTML = lancs.map((l, i) => {
    const checked = _lrcChecked.has(i);
    return `
    <div class="lrc-card${checked ? ' selected' : ''}" onclick="lrcToggle(${i})">
      <div class="lrc-card-top">
        <div class="lrc-checkbox${checked ? ' checked' : ''}">
          <i class="ti ti-check" style="font-size:11px;color:#fff;opacity:${checked ? 1 : 0}"></i>
        </div>
        <span class="lrc-peso">${fmtKg(num(l.peso))}</span>
        <button class="lrc-delete-btn" onclick="event.stopPropagation(); lrcDelete(${i})"
          title="Excluir permanentemente do módulo Lançamentos">
          <i class="ti ti-trash"></i> Excluir
        </button>
      </div>
      <div class="lrc-card-meta">
        <div class="lrc-meta-item">
          <span class="lrc-meta-label">Fornecedor</span>
          <span class="lrc-meta-val">${escapeHtml(l.fornecedor || '—')}</span>
        </div>
        <div class="lrc-meta-item">
          <span class="lrc-meta-label">Categoria</span>
          <span class="lrc-meta-val">${escapeHtml(l.categoria || '—')}</span>
        </div>
        <div class="lrc-meta-item">
          <span class="lrc-meta-label">Un. Medida</span>
          <span class="lrc-meta-val">${escapeHtml(l.um || '—')}</span>
        </div>
        <div class="lrc-meta-item">
          <span class="lrc-meta-label">Custo Unit.</span>
          <span class="lrc-meta-val">${money(l.custo)}</span>
        </div>
      </div>
    </div>`;
  }).join('') +
  `<p class="lrc-hint">Marque os lançamentos a incluir no Est. Inicial. Use a lixeira para excluir permanentemente.</p>`;
}

function openLancConflictModal(trigger) {
  const overlay = document.getElementById('lrc-overlay');
  if (!overlay) return;

  let lancs = [];
  try { lancs = JSON.parse(decodeURIComponent(trigger.dataset.lancs || '[]')); } catch(e) {}
  const date    = trigger.dataset.date      || '';
  _lrcDetailKey = trigger.dataset.detailKey || null;
  _lrcChecked   = new Set(lancs.map((_, i) => i));

  document.getElementById('lrc-date').textContent  = date;
  document.getElementById('lrc-count').textContent = lancs.length + ' lançamento' + (lancs.length !== 1 ? 's' : '');

  overlay._lancs = lancs;
  _lrcRenderCards();
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function closeLancConflictModal() {
  const overlay = document.getElementById('lrc-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
  _lrcDetailKey = null;
  _lrcChecked   = new Set();
}

function lrcToggle(idx) {
  if (_lrcChecked.has(idx)) _lrcChecked.delete(idx);
  else _lrcChecked.add(idx);
  _lrcRenderCards();
}

function lrcSelect(card, idx) { lrcToggle(idx); }

async function lrcConfirm() {
  // Desmarcar = excluir os desmarcados do state
  const overlay = document.getElementById('lrc-overlay');
  if (!overlay) return;
  const lancs = overlay._lancs || [];
  if (!lancs.length) return;

  let toRemove = lancs.filter((_, i) => !_lrcChecked.has(i));
  const _trava = periodoSepararFechados('lancamentos', toRemove);
  if (_trava.bloqueados.length) {
    periodoAvisarFechado(`excluir ${_trava.bloqueados.length} lançamento(s)`, _trava.meses);
    toRemove = _trava.livres;
  }
  if (toRemove.length) {
    if (typeof showLoadingOverlay === 'function') showLoadingOverlay('Resolvendo conflito', 'Excluindo lançamentos selecionados...');
    if (typeof loadingShowSteps === 'function') loadingShowSteps([
      { id: 'lrc-remove', icon: 'ti-trash',          label: 'Excluindo lançamentos' },
      { id: 'lrc-save',   icon: 'ti-device-floppy',  label: 'Salvando alterações' },
    ]);
    await nextFrame();
    _lstepSet('lrc-remove', 'running'); _lbarSet(30);
    toRemove.forEach(l => {
      const fp = _lrcFingerprint(l);
      state.lancamentos = state.lancamentos.filter(r => _lrcFingerprint(r) !== fp);
    });
    invalidateLancIndex();
    _lstepSet('lrc-remove', 'done'); _lstepSet('lrc-save', 'running'); _lbarSet(70);
    await persistStateNow();
    _lstepSet('lrc-save', 'done'); _lbarSet(100);
    hideLoadingOverlay('Conflito resolvido');
    if (typeof loadingHideSteps === 'function') loadingHideSteps();
  }

  const key = _lrcDetailKey;
  closeLancConflictModal();

  // rodarAnalitico agenda o recálculo real via rAF+setTimeout — não é
  // síncrono. Chamar _lrcRefreshDetailModal logo em seguida lia o cache
  // ainda com os dados antigos (pré-exclusão), fazendo o modal parecer que
  // nada tinha mudado. onDone dispara só depois que renderAnaliticoMicro
  // já repovoou window.__analiticoDetailCache.
  rodarAnalitico(undefined, undefined, () => _lrcRefreshDetailModal(key));

  if (toRemove.length) toast(toRemove.length + ' lançamento(s) excluído(s) — conflito resolvido');
}

async function lrcDelete(idx) {
  const overlay = document.getElementById('lrc-overlay');
  if (!overlay) return;
  const lancs = overlay._lancs || [];
  const target = lancs[idx];
  if (!target) return;
  if (_periodoFechadoDoRegistro('lancamentos', target)) { periodoAvisarFechado('excluir este lançamento'); return; }

  const confirmed = await new Promise(resolve => {
    document.getElementById('lrc-confirm-inline')?.remove();
    const mini = document.createElement('div');
    mini.id = 'lrc-confirm-inline';
    mini.style.cssText = 'position:absolute;inset:0;background:rgba(0,0,0,0.55);backdrop-filter:blur(2px);border-radius:var(--radius-xl);display:flex;align-items:center;justify-content:center;z-index:10;padding:24px';
    mini.innerHTML = `
      <div style="background:var(--bg2);border:1px solid var(--border2);border-radius:var(--radius-lg);padding:20px 24px;max-width:320px;width:100%;box-shadow:0 12px 40px rgba(0,0,0,0.45)">
        <div style="font-size:13.5px;font-weight:600;color:var(--text);margin-bottom:6px;display:flex;align-items:center;gap:8px">
          <i class="ti ti-trash" style="color:var(--red);font-size:16px"></i> Excluir lançamento?
        </div>
        <p style="font-size:12px;color:var(--text2);margin:0 0 6px;line-height:1.5">
          <strong style="color:var(--text);font-family:var(--mono)">${fmtKg(num(target.peso))}</strong>
          — ${escapeHtml(target.fornecedor || '—')} · ${escapeHtml(target.dtLanc || '—')}
        </p>
        <p style="font-size:12px;color:var(--text2);margin:0 0 18px;line-height:1.5">
          Removido permanentemente da aba <strong>Lançamentos</strong>. Não pode ser desfeito.
        </p>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button id="lrc-confirm-cancel" class="btn" style="font-size:12px">Cancelar</button>
          <button id="lrc-confirm-ok" class="btn" style="font-size:12px;background:var(--red);border-color:var(--red);color:#fff;font-weight:600">
            <i class="ti ti-trash"></i> Excluir permanentemente
          </button>
        </div>
      </div>`;
    const dialog = overlay.querySelector('.lrc-dialog') ?? overlay.firstElementChild;
    if (dialog) { dialog.style.position = 'relative'; dialog.appendChild(mini); }
    else overlay.appendChild(mini);
    document.getElementById('lrc-confirm-ok')?.addEventListener('click', () => { mini.remove(); resolve(true); });
    document.getElementById('lrc-confirm-cancel')?.addEventListener('click', () => { mini.remove(); resolve(false); });
    const onKey = e => { if (e.key === 'Escape') { mini.remove(); resolve(false); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);
  });

  if (!confirmed) return;

  // Salvar key ANTES de qualquer close
  const key = _lrcDetailKey;

  if (typeof showLoadingOverlay === 'function') showLoadingOverlay('Excluindo lançamento', 'Removendo da base de dados...');
  if (typeof loadingShowSteps === 'function') loadingShowSteps([
    { id: 'del-remove', icon: 'ti-trash',         label: 'Removendo lançamento' },
    { id: 'del-save',   icon: 'ti-device-floppy', label: 'Salvando alterações' },
  ]);
  await nextFrame();
  _lstepSet('del-remove', 'running'); _lbarSet(30);
  const fp = _lrcFingerprint(target);
  const before = state.lancamentos.length;
  state.lancamentos = state.lancamentos.filter(r => _lrcFingerprint(r) !== fp);
  const removed = before - state.lancamentos.length;
  invalidateLancIndex();
  _lstepSet('del-remove', 'done'); _lstepSet('del-save', 'running'); _lbarSet(70);
  await persistStateNow();
  _lstepSet('del-save', 'done'); _lbarSet(100);
  hideLoadingOverlay('Lançamento excluído');
  if (typeof loadingHideSteps === 'function') loadingHideSteps();

  const newLancs = lancs.filter((_, i) => i !== idx);
  overlay._lancs = newLancs;

  const newChecked = new Set();
  _lrcChecked.forEach(ci => {
    if (ci < idx) newChecked.add(ci);
    else if (ci > idx) newChecked.add(ci - 1);
  });
  _lrcChecked = newChecked;

  toast(removed + ' lançamento(s) excluído(s) permanentemente');

  // Sempre recalcular e atualizar o modal do material — rodarAnalitico
  // agenda o recálculo via rAF+setTimeout, então o refresh do modal só
  // pode acontecer no onDone (ver mesmo ajuste em lrcConfirm).
  rodarAnalitico(undefined, undefined, () => _lrcRefreshDetailModal(key));

  if (newLancs.length <= 1) {
    closeLancConflictModal();
    return;
  }

  document.getElementById('lrc-count').textContent = newLancs.length + ' lançamento' + (newLancs.length !== 1 ? 's' : '');
  _lrcRenderCards();
}

Object.assign(window, { openLancConflictModal, closeLancConflictModal, lrcSelect, lrcToggle, lrcConfirm, lrcDelete });

// parte: 'cards' (os KPIs) ou 'tabela' (dia a dia); sem ela, o modal inteiro.
// O Raio-X das Operações usa as duas partes separadas (Hugo, 09/12/2026).
function buildAnaliticoDetailHtml(payload, parte) {
  const s = payload.summary;

  // Helper: célula de saldo real (Est. Inicial ou Est. Final confirmado)
  const realSaldoCell = (value, title = '') =>
    `<span class="td-mono stock-real" title="${title}">${fmtKg(value)}</span>`;

  // Helper: célula de saldo estimado (sem lançamento real)
  const estimatedSaldoCell = (value, title = '') => `
    <span class="estimated-stock-cell" title="${title || 'Saldo estimado — sem lançamento no período esperado'}">
      <i class="ti ti-alert-triangle" style="font-size:11px;margin-right:3px;opacity:.9"></i>${fmtKg(value)}
      <span class="estimated-badge">Est.</span>
    </span>`;

  // Helper: célula vazia (não aplicável)
  const emptyCell = () => `<span class="td-mono" style="color:var(--text3)">—</span>`;

  // Helper: célula AUSENTE com tooltip mostrando lançamentos mais próximos
  const absentSaldoCell = (nearest) => {
    const beforeTxt = nearest?.before
      ? `Último antes do período: ${nearest.before.dtLabel} — ${fmtKg(nearest.before.value)}`
      : `Último antes do período: não encontrado`;
    const afterTxt = nearest?.after
      ? `Primeiro no período: ${nearest.after.dtLabel} — ${fmtKg(nearest.after.value)}`
      : `Primeiro no período: não encontrado`;
    const tooltip = `${beforeTxt}|${afterTxt}`;
    return `<span class='absent-badge' data-absent-tooltip='${tooltip}' style='cursor:help'>AUSENTE</span>`;
  };

  const saldoCell = (value, isEstimated, realTitle, estTitle) => {
    if (value === null || value === undefined) return emptyCell();
    return isEstimated ? estimatedSaldoCell(value, estTitle) : realSaldoCell(value, realTitle);
  };

  // Alertas de consistência da medição (só Aglomerante — silo medido/batido
  // todo dia). Compara o quanto o físico mudou (Final − Inicial) com o que o
  // SAP permite: (A) subiu mais que as entradas, (B) caiu mais que as saídas,
  // (C) valor repetido com movimento líquido relevante. Ajuste positivo conta
  // como entrada, negativo como saída.
  // ponytail: tolerância fixa de 5 t pra todo aglomerante; se precisar por
  // material/silo, vira campo no cadastro de Capacidades.
  const ALERTA_TOL_KG = 5000;
  const alertaAtivo = /AGLOMERANTE/i.test(getCategoriaPorGrupo(payload.material));
  const alertaMedicao = (day) => {
    if (!alertaAtivo || !day.hasLanc || day.finalIsEstimated) return null;
    const ini = day.initialStock, fim = day.finalStock;
    if (ini == null || fim == null) return null;
    const aju = day.totalAju || 0;
    const ent = Math.max(day.totalEnt || 0, 0) + Math.max(aju, 0);
    const sai = Math.abs(day.totalSai || 0) + Math.max(-aju, 0);
    const delta = fim - ini;
    const t = (kg) => fmtKg(kg);
    if (delta > ent + ALERTA_TOL_KG)
      return `Aumento sem entrada: estoque subiu ${t(delta)} com ${t(ent)} de entrada no SAP. Medição errada ou entrada não registrada no SAP?`;
    if (-delta > sai + ALERTA_TOL_KG)
      return `Queda sem saída: estoque caiu ${t(-delta)} com ${t(sai)} de saída no SAP. Medição errada ou saída não registrada no SAP?`;
    if (Math.abs(delta) < 0.5 && Math.abs(ent - sai) > ALERTA_TOL_KG)
      return `Valor repetido: Est. Final igual ao Est. Inicial (${t(fim)}) com movimento líquido de ${t(ent - sai)} no SAP. Silo foi medido?`;
    return null;
  };
  const alertaIcon = (msg) => msg
    ? `<i class="ti ti-alert-octagon" style="color:var(--red);font-size:13px;margin-left:5px;cursor:help;vertical-align:-2px" title="${escapeHtml(msg)}"></i>`
    : '';
  let alertaCount = 0;

  // Var. Acumulada: soma contínua do diff de todos os dias (incluindo semanais não-terça).
  let _accum = 0;
  const dayAccum = payload.days.map(day => {
    _accum += (day.diff ?? 0);
    return _accum;
  });

  const rows = payload.days.map((day, _di) => {
    const accumVal = dayAccum[_di];
    const accumCls = accumVal === null ? '' : varClass(accumVal);
    const accumCell = accumVal === null
      ? `<span class="td-mono" style="color:var(--text3)">—</span>`
      : `<span class="td-mono ${accumCls}" style="white-space:nowrap">${varSymbol(accumVal)} ${fmtKg(Math.abs(accumVal))}</span>`;

    // Dias não-terça de agregados: fundo apagado (opacity reduzida) para focar o analista
    // nas terças que são os dias de conferência real. Exibe SAP + variação/acumulada normalmente.
    if (day.isSemanalNaoConferencia) {
      // (day.totalAju || 0): payload vindo de outro módulo pode não ter a
      // coluna Ajustes — sem o || 0, `undefined !== 0` daria true sempre.
      const temSap = day.totalEnt !== 0 || day.totalSai !== 0 || (day.totalAju || 0) !== 0;
      const dClsSem = varClass(day.diff);
      const varCellSem = `<span class="td-mono ${dClsSem}" style="white-space:nowrap">${varSymbol(day.diff)} ${fmtKg(Math.abs(day.diff))}</span>`;
      return `
        <tr class="row-sem-conferencia" data-no-lanc="1">
          <td class="day-col" style="color:var(--text3)">${escapeHtml(day.dateLabel)}</td>
          <td>${emptyCell()}</td>
          <td>${saldoCell(day.initialStock, day.initialIsEstimated, 'Est. Inicial', 'Est. Inicial estimado')}</td>
          <td data-col="ent">${temSap ? buildAnaliticoDetailBreakdown(day.entEntries, day.totalEnt, 'var(--green)', 'Entradas', null, payload.material, payload.central) : emptyCell()}</td>
          <td data-col="sai">${temSap ? buildAnaliticoDetailBreakdown(day.saiEntries, day.totalSai, 'var(--red)', 'Saídas', null, payload.material, payload.central) : emptyCell()}</td>
          <td data-col="aju">${temSap ? buildAnaliticoDetailBreakdown(day.ajuEntries || [], day.totalAju || 0, movValorCor(day.totalAju || 0, 'var(--amber)'), 'Outros', null, payload.material, payload.central) : emptyCell()}</td>
          <td>${saldoCell(day.finalStock, day.finalIsEstimated, 'Est. Final', 'Est. Final estimado')}</td>
          <td><span class="td-mono" style="color:var(--purple)">${fmtKg(day.theoreticalStock ?? 0)}</span></td>
          <td>${varCellSem}</td>
          <td>${accumCell}</td>
        </tr>`;
    }

    const dCls = varClass(day.diff);

    // Linha sem lançamento quando era esperado → fundo âmbar suave
    // Terça de agregado → fundo sutil indicando dia de conferência
    const rowClasses = [];
    if (!day.hasLanc && day.precisaLanc) rowClasses.push('row-no-lanc');
    if (day.isTercaConferencia) rowClasses.push('row-terca-conferencia');
    const rowStyle = rowClasses.length ? ` class="${rowClasses.join(' ')}"` : '';
    // data-no-lanc marks rows that have no launch (hidden when filter is active)
    const noLancAttr = (!day.hasLanc) ? ' data-no-lanc="1"' : '';

    // iniCell: AUSENTE (com tooltip) apenas no primeiro dia sem carry; estimado nos demais
    const iniCell = (day.initialStock === null || day.initialStock === undefined)
      ? absentSaldoCell(payload.summary.absentNearest)
      : saldoCell(
          day.initialStock,
          day.initialIsEstimated,
          'Est. Inicial — saldo real do último lançamento anterior',
          'Est. Inicial estimado — herdado do Est. Teórico anterior (sem lançamento real)'
        );

    const alertaMsg = alertaMedicao(day);
    if (alertaMsg) alertaCount++;
    const realCell = saldoCell(
      day.finalStock,
      day.finalIsEstimated,
      'Est. Final — confirmado por lançamento',
      'Est. Final estimado — sem lançamento nesta data'
    ) + alertaIcon(alertaMsg);

    const varCell = (day.diff === null)
      ? emptyCell()
      : `<span class="td-mono ${dCls}" style="white-space:nowrap">${varSymbol(day.diff)} ${fmtKg(Math.abs(day.diff))}</span>`;

    const lancCell = day.hasLanc
      ? (day.hasConflict
          ? `<button class="lanc-conflict-badge"
              onclick="event.stopPropagation(); openLancConflictModal(event.currentTarget)"
              data-lancs="${encodeURIComponent(JSON.stringify(day.lancamentos))}"
              data-date="${escapeHtml(day.dateLabel)}"
              data-detail-key="${escapeHtml(payload.key)}"
              title="Múltiplos lançamentos no mesmo dia — clique para resolver">
              <i class="ti ti-alert-triangle"></i>
              ${day.lancCount} lançamentos
            </button>`
          : `<span class="lanc-count-badge">${day.lancCount} lançamento${day.lancCount !== 1 ? 's' : ''}</span>`)
      : (day.precisaLanc
          ? `<span class="lanc-missing-badge"><i class="ti ti-alert-circle"></i> Sem lançamento</span>`
          : emptyCell());

    const teoCell = (day.theoreticalStock === null)
      ? emptyCell()
      : `<span class="td-mono" style="color:var(--purple)">${fmtKg(day.theoreticalStock)}</span>`;

    return `
      <tr${rowStyle}${noLancAttr}>
        <td class="day-col">${escapeHtml(day.dateLabel)}</td>
        <td>${lancCell}</td>
        <td>${iniCell}</td>
        <td data-col="ent">${buildAnaliticoDetailBreakdown(day.entEntries, day.totalEnt, 'var(--green)', 'Entradas', null, payload.material, payload.central)}</td>
        <td data-col="sai">${buildAnaliticoDetailBreakdown(day.saiEntries, day.totalSai, 'var(--red)', 'Saídas', null, payload.material, payload.central)}</td>
        <td data-col="aju">${buildAnaliticoDetailBreakdown(day.ajuEntries || [], day.totalAju || 0, movValorCor(day.totalAju || 0, 'var(--amber)'), 'Outros', null, payload.material, payload.central)}</td>
        <td>${realCell}</td>
        <td>${teoCell}</td>
        <td>${varCell}</td>
        <td>${accumCell}</td>
      </tr>`;
  }).join('');

  // Legenda: só aparece se houver algum dia estimado no período
  const temEstimado = payload.days.some(d => d.initialIsEstimated || d.finalIsEstimated);
  const legendaHtml = temEstimado ? `
    <div class="estimated-legend">
      <i class="ti ti-alert-triangle"></i>
      <span>Saldos marcados com <strong>Est.</strong> são estimados — não houve lançamento real nesta data. O sistema utilizou o Est. Teórico do período anterior como base.</span>
    </div>` : '';
  const alertaLegendaHtml = alertaCount ? `
    <div class="estimated-legend" style="background:var(--red-bg);border-color:var(--red-border);color:var(--red)">
      <i class="ti ti-alert-octagon"></i>
      <span><strong>${alertaCount} dia${alertaCount !== 1 ? 's' : ''} com possível medição errada</strong> — Est. Final incoerente com as movimentações do SAP (tolerância de 5 t). Passe o mouse no ícone <i class="ti ti-alert-octagon" style="font-size:12px"></i> da coluna Est. Final para ver o motivo.</span>
    </div>` : '';

  const html = `
    <div class="analitico-detail-summary">
      <div class="analitico-detail-card${s.pesoIniAusente ? ' detail-card-absent' : ''}">
        <div class="analitico-detail-card-label">Est. Inicial${s.pesoIniAusente ? ` ${absentSaldoCell(s.absentNearest)}` : ''}</div>
        <div class="analitico-detail-card-value ${s.pesoIniAusente ? 'c-absent' : 'c-teal'}">${s.pesoIniAusente ? '—' : fmtKg(s.pesoIni)}</div>
        <div class="analitico-detail-card-sub">${escapeHtml(s.dtIniLabel)}</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Entradas SAP</div>
        <div class="analitico-detail-card-value c-green">${fmtKgSigned(s.totalEnt)}</div>
        <div class="analitico-detail-card-sub">${escapeHtml(s.entLabel)}</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Saídas SAP</div>
        <div class="analitico-detail-card-value c-red">${fmtKgSigned(s.totalSai)}</div>
        <div class="analitico-detail-card-sub">${escapeHtml(s.saiLabel)}</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Outros SAP</div>
        <div class="analitico-detail-card-value ${(() => {
          // Mesma regra da coluna Ajustes (ver movValorCor): sinal manda, e
          // zero é âmbar porque significa "houve ajuste, mas se anulou".
          // Deixar o card sempre âmbar contradiria a célula logo abaixo.
          const n = num(s.totalAju || 0);
          return n > 0.0001 ? 'c-green' : n < -0.0001 ? 'c-red' : 'c-amber';
        })()}">${fmtKgSigned(s.totalAju || 0)}</div>
        <div class="analitico-detail-card-sub">${escapeHtml(s.ajuLabel || 'Sem ajustes no período')}</div>
      </div>
      <div class="analitico-detail-card${s.pesoFimAusente ? ' detail-card-absent' : ''}">
        <div class="analitico-detail-card-label">Est. Final${
          s.pesoFimAusente
            ? ' <span class="absent-badge" title="Sem lançamento no período">ausente</span>'
            : (s.fimFallback ? ' <span class="absent-badge" style="background:var(--amber-bg);color:var(--amber);border-color:var(--amber-border)" title="Lançamento mais recente encontrado no período — não é o último dia">retroativo</span>' : '')
        }</div>
        <div class="analitico-detail-card-value ${s.pesoFimAusente ? 'c-absent' : 'c-teal'}">${s.pesoFimAusente ? '—' : fmtKg(s.pesoFim)}</div>
        <div class="analitico-detail-card-sub">${escapeHtml(s.dtFimLabel)}</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Est. Teórico</div>
        <div class="analitico-detail-card-value c-blue">${fmtKg(s.estTeorico)}</div>
        <div class="analitico-detail-card-sub">Ini + Entradas + Saídas + Ajustes</div>
      </div>
      <div class="analitico-detail-card${s.pesoFimAusente ? ' detail-card-absent' : ''}">
        <div class="analitico-detail-card-label">Variação${
          s.pesoFimAusente ? ' <span class="absent-badge" title="Sem lançamento no período — Est. Final ausente, variação não pode ser calculada">ausente</span>' : ''
        }</div>
        <div class="analitico-detail-card-value ${s.pesoFimAusente ? 'c-absent' : varClass(s.diff)}">${s.pesoFimAusente ? '—' : `${varSymbol(s.diff)} ${fmtKg(Math.abs(s.diff))}`}</div>
        <div class="analitico-detail-card-sub">Últ. lançamento − Teórico total</div>
      </div>
    </div>
<!--corte-->
    ${legendaHtml}
    ${alertaLegendaHtml}

    <div class="analitico-detail-table-toolbar">
      <button class="btn btn-sm detail-filter-btn" id="detail-filter-btn-${payload.key}" onclick="toggleDetailFilter(this)" data-active="0">
        <i class="ti ti-eye-off"></i>
        <span>Ocultar dias sem dados</span>
      </button>
    </div>

    <div class="analitico-detail-table-shell">
      <table class="analitico-detail-table" id="detail-table-${payload.key}">
        <thead>
          <tr>
            <th>Data</th>
            <th>Lançamentos</th>
            <th>Est. Inicial<br><span style="font-size:9px;font-weight:400;opacity:.7">(Saldo Anterior)</span></th>
            <th>Entradas<br><span style="font-size:9px;font-weight:400;opacity:.7">(líq. por código)</span></th>
            <th>Saídas<br><span style="font-size:9px;font-weight:400;opacity:.7">(por código)</span></th>
            <th>Outros<br><span style="font-size:9px;font-weight:400;opacity:.7">(líq. por código)</span></th>
            <th>Est. Final<br><span style="font-size:9px;font-weight:400;opacity:.7">(Últ. Lançamento)</span></th>
            <th>Est. Teórico<br><span style="font-size:9px;font-weight:400;opacity:.7">(Ini+Ent+Sai+Aju)</span></th>
            <th>Variação<br><span style="font-size:9px;font-weight:400;opacity:.7">(Real − Teórico)</span></th>
            <th>Var. Acumulada<br><span style="font-size:9px;font-weight:400;opacity:.7">(Σ diffs diários)</span></th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="10"><div class="analitico-detail-empty"><i class="ti ti-calendar-off"></i> Sem dados para o período.</div></td></tr>'}
        </tbody>
      </table>
    </div>`;
  const i = html.indexOf('<!--corte-->');
  return parte === 'cards' ? html.slice(0, i) : parte === 'tabela' ? html.slice(i + 12) : html.replace('<!--corte-->', '');
}

function toggleDetailFilter(btn) {
  const active = btn.dataset.active === '1';
  const newActive = !active;
  btn.dataset.active = newActive ? '1' : '0';

  const body = btn.closest('.analitico-detail-body') || document.getElementById('analitico-detail-body');
  if (!body) return;

  const allRows = Array.from(body.querySelectorAll('tbody tr'));

  if (newActive) {
    // ── OCULTAR: acumula os movimentos dos dias ocultos no próximo visível ──
    // Uma entrada por coluna de natureza (ver classificarMovSap). Ajustes
    // entrou junto com Entradas/Saídas: sem isso, os ajustes dos dias ocultos
    // sumiriam da tela ao ligar o filtro em vez de serem acumulados.
    const MERGE_COLS = [
      { col: 'ent', color: 'var(--green)', title: 'Entradas (+ dias anteriores)' },
      { col: 'sai', color: 'var(--red)',   title: 'Saídas (+ dias anteriores)'   },
      { col: 'aju', color: 'var(--amber)', title: 'Outros (+ dias anteriores)'  }
    ];
    const pending = {};
    const _resetPending = () => MERGE_COLS.forEach(({ col }) => { pending[col] = { entries: [], total: 0 }; });
    const _temPendente = () => MERGE_COLS.some(({ col }) => pending[col].entries.length || pending[col].total);
    _resetPending();

    allRows.forEach(tr => {
      const isHidden = tr.dataset.noLanc === '1';

      if (isHidden) {
        // Coleta os movimentos usando data-col para seleção robusta
        MERGE_COLS.forEach(({ col }) => {
          const trigger = tr.querySelector(`td[data-col="${col}"] .bdm-trigger`);
          if (!trigger) return;
          const e = _bdmLer(trigger).entries;
          pending[col].entries.push(...e);
          pending[col].total += e.reduce((s, [,v]) => s + v, 0);
        });
        tr.style.display = 'none';

      } else if (_temPendente()) {
        // Primeiro dia visível após dias ocultos: mescla os pendentes

        const _mergeTd = (col, pendingEntries, pendingTotal, color, title) => {
          if (!pendingEntries.length && !pendingTotal) return;
          const td = tr.querySelector(`td[data-col="${col}"]`);
          if (!td) return;
          const existing = td.querySelector('.bdm-trigger');
          if (existing) {
            // Mescla nos dados existentes
            const orig = _bdmLer(existing);
            existing.dataset.origBdm     = existing.dataset.bdm;
            existing.dataset.origTotal   = existing.querySelector('.bdm-total')?.textContent || '';
            existing.dataset.origTitle   = existing.dataset.title || '';
            const existingEntries = orig.entries;
            const merged      = [...pendingEntries, ...existingEntries];
            const mergedTotal = pendingTotal + existingEntries.reduce((s, [,v]) => s + v, 0);
            existing.dataset.bdm = _bdmGuardar({ ...orig, entries: merged });
            existing.dataset.title   = title;   // atualiza título para refletir consolidação
            existing.dataset.merged  = '1';
            existing.classList.add('merged-from-hidden');  // borda tracejada
            const totalEl = existing.querySelector('.bdm-total');
            if (totalEl) totalEl.textContent = fmtKgSigned(mergedTotal);
          } else {
            // Cria botão novo onde havia —
            const bdmId = _bdmGuardar({ entries: pendingEntries, fechExcluidos: [], diag: null });
            td.dataset.origHtml = td.innerHTML;
            td.innerHTML = `<button class="bdm-trigger merged-from-hidden" style="color:${color}"
              onclick="event.stopPropagation();openBreakdownModal(event.currentTarget)"
              data-bdm="${bdmId}" data-title="${title}"
              data-color="${color}" data-merged="1"
              title="Acumulado dos dias anteriores ocultos">
              <span class="bdm-total">${fmtKgSigned(pendingTotal)}</span>
              <i class="ti ti-table-options bdm-icon"></i>
              <i class="ti ti-stack-2" style="font-size:9px;opacity:.65;margin-left:3px"></i>
            </button>`;
          }
        };

        MERGE_COLS.forEach(({ col, color, title }) =>
          _mergeTd(col, pending[col].entries, pending[col].total, color, title));

        _resetPending();
      }
    });

    btn.innerHTML = '<i class="ti ti-eye"></i><span>Mostrar todos os dias</span>';
    btn.classList.add('btn-active');

  } else {
    // ── MOSTRAR: restaura tudo ao estado original ────────────────────
    allRows.forEach(tr => {
      tr.style.display = '';
      // Restaura botões mesclados
      tr.querySelectorAll('.bdm-trigger[data-merged="1"]').forEach(b => {
        if (b.dataset.origBdm !== undefined) {
          b.dataset.bdm = b.dataset.origBdm;
          if (b.dataset.origTotal && b.querySelector('.bdm-total')) {
            b.querySelector('.bdm-total').textContent = b.dataset.origTotal;
          }
          b.classList.remove('merged-from-hidden');
          if (b.dataset.origTitle !== undefined) b.dataset.title = b.dataset.origTitle;
          delete b.dataset.merged;
          delete b.dataset.origBdm;
          delete b.dataset.origTotal;
          delete b.dataset.origTitle;
        }
      });
      // Restaura células que tiveram HTML substituído. Seleciona por
      // data-col em vez de índice fixo — a tabela ganhou a coluna Ajustes e
      // os índices literais [3],[4] já apontavam para a célula errada.
      tr.querySelectorAll('td[data-col]').forEach(td => {
        if (td?.dataset.origHtml !== undefined) {
          td.innerHTML = td.dataset.origHtml;
          delete td.dataset.origHtml;
        }
      });
    });

    btn.innerHTML = '<i class="ti ti-eye-off"></i><span>Ocultar dias sem dados</span>';
    btn.classList.remove('btn-active');
  }
}
window.toggleDetailFilter = toggleDetailFilter;

// Nó único do tooltip flutuante do sistema, criado sob demanda no body.
// Compartilhado pelos badges AUSENTE (initAbsentTooltips, abaixo) e pelo
// tooltip de diferença PUZL × SAP das colunas Entradas/Saídas
// (data-diff-tip-html) — duas definições do mesmo balão envelheceriam
// desalinhadas na primeira vez que alguém mexesse numa delas.
function _ensureFloatTip() {
  let tip = document.getElementById('absent-tip');
  if (tip) return tip;
  tip = document.createElement('div');
  tip.id = 'absent-tip';
  tip.style.cssText = [
    'position:fixed',
    'z-index:99999',
    'background:var(--bg2,#1e2130)',
    'border:1px solid var(--border,#2e3347)',
    'border-radius:6px',
    'padding:8px 12px',
    'font-size:12px',
    'color:var(--text,#e2e8f0)',
    'line-height:1.6',
    'pointer-events:none',
    'white-space:pre',
    'box-shadow:0 4px 16px rgba(0,0,0,.4)',
    'display:none',
    'max-width:320px',
  ].join(';');
  document.body.appendChild(tip);
  return tip;
}

// Os dois consumidores do balão querem formatações diferentes, e um default
// global serviria mal aos dois:
//   'estreito' — badges AUSENTE: linhas curtas, alinhadas em colunas, que
//                não podem quebrar (por isso white-space:pre).
//   'largo'    — conferência PUZL × SAP: frases inteiras ("Transferência
//                entre centros (não existe na PUZL): +28.580,00 kg"), que
//                com `pre` não quebram e VAZAM para fora da caixa de 320px
//                em vez de ocupar mais linhas.
// Por isso cada consumidor declara seu modo na hora de mostrar. Precisa ser
// via style (e não classe CSS) porque o nó já carrega essas duas
// propriedades inline, e inline vence regra de folha.
function _floatTipModo(tip, modo) {
  const largo = modo === 'largo';
  tip.style.whiteSpace = largo ? 'pre-wrap' : 'pre';
  tip.style.maxWidth   = largo ? '440px'    : '320px';
}

// ── Tooltip da conferência PUZL × SAP (data-diff-tip-html) ──────────────
// DELEGADO no document, ao contrário do initAbsentTooltips logo abaixo que
// amarra três listeners por elemento. Aqui o alvo é toda célula de
// Entradas/Saídas: uma central com 200 materiais rende 400 desses num card
// só, e a VISÃO MICRO desenha vários cards — prender listener em cada um
// daria milhares de handlers vivos para mostrar uma linha de texto.
// Delegado é um par só, e vale para qualquer tela que use
// buildAnaliticoDetailBreakdown (VISÃO MICRO, Inventário, breakdown diário)
// sem precisar de chamada de init depois de renderizar.
//
// mouseover/mouseout (e não mouseenter/mouseleave) porque só esses sobem na
// árvore — sem bolha não há delegação.
//
// innerHTML e não textContent: o conteúdo traz <br> e o ícone colorido de
// status (ver _bdmDivergenciaTipHtml). O que entra aqui é montado a partir
// de Number pelo próprio sistema — nada de texto digitado por usuário.
let _diffTipAlvo = null;
document.addEventListener('mouseover', e => {
  const alvo = e.target.closest?.('[data-diff-tip-html]');
  if (!alvo || alvo === _diffTipAlvo) return;
  _diffTipAlvo = alvo;
  const tip = _ensureFloatTip();
  _floatTipModo(tip, 'largo');
  tip.innerHTML = alvo.dataset.diffTipHtml || '';
  tip.style.display = 'block';
  positionAbsentTip(tip, e);
});
document.addEventListener('mousemove', e => {
  if (!_diffTipAlvo) return;
  positionAbsentTip(_ensureFloatTip(), e);
});
document.addEventListener('mouseout', e => {
  if (!_diffTipAlvo) return;
  // Ignora a saída para um filho do próprio alvo — o mouseout dispara ao
  // cruzar fronteira interna e esconderia o balão com o cursor ainda em
  // cima.
  if (e.relatedTarget && _diffTipAlvo.contains(e.relatedTarget)) return;
  _diffTipAlvo = null;
  const tip = document.getElementById('absent-tip');
  if (tip) tip.style.display = 'none';
});

// Tooltip flutuante para badges AUSENTE
function initAbsentTooltips(container) {
  const tip = _ensureFloatTip();

  container.querySelectorAll('[data-absent-tooltip]').forEach(el => {
    el.addEventListener('mouseenter', e => {
      _floatTipModo(tip, 'estreito');
      tip.textContent = el.dataset.absentTooltip.split('|').join('\n');
      tip.style.display = 'block';
      positionAbsentTip(tip, e);
    });
    el.addEventListener('mousemove', e => positionAbsentTip(tip, e));
    el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
}

function positionAbsentTip(tip, e) {
  const margin = 12;
  let x = e.clientX + margin;
  let y = e.clientY + margin;
  const tw = tip.offsetWidth  || 260;
  const th = tip.offsetHeight || 48;
  if (x + tw > window.innerWidth  - 8) x = e.clientX - tw - margin;
  if (y + th > window.innerHeight - 8) y = e.clientY - th - margin;
  tip.style.left = x + 'px';
  tip.style.top  = y + 'px';
}

function openAnaliticoDetailModal(detailKey) {
  const payload = window.__analiticoDetailCache?.get(String(detailKey));
  if (!payload) {
    toast('Detalhamento não encontrado.', 'error');
    return;
  }

  const overlay = document.getElementById('analitico-detail-overlay');
  const title = document.getElementById('analitico-detail-title');
  const sub = document.getElementById('analitico-detail-sub');
  const body = document.getElementById('analitico-detail-body');
  const fullBtn = document.getElementById('analitico-detail-fullscreen-btn');
  if (!overlay || !title || !sub || !body || !fullBtn) return;

  if (typeof muralRxModalFechar === 'function') muralRxModalFechar(); // outro conteúdo no lugar do Raio-X
  analiticoDetailState.key = String(detailKey);
  // Abre sempre expandido (tela cheia); o botão segue disponível pra recolher.
  analiticoDetailState.fullscreen = true;
  overlay.classList.add('is-fullscreen');
  title.textContent = `${payload.material}`;
  sub.textContent = `${payload.central} · ${payload.periodLabel}`;
  body.innerHTML = buildAnaliticoDetailHtml(payload);
  if (typeof initHelpBadges === 'function') initHelpBadges();
  initAbsentTooltips(body);
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.classList.add('analitico-modal-open');
  fullBtn.innerHTML = '<i class="ti ti-minimize"></i> <span>Recolher</span>';
}

function closeAnaliticoDetailModal() {
  const overlay = document.getElementById('analitico-detail-overlay');
  if (!overlay) return;
  overlay.classList.remove('open', 'is-fullscreen');
  overlay.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('analitico-modal-open');
  if (typeof muralRxModalFechar === 'function') muralRxModalFechar();
  analiticoDetailState.key = null;
  analiticoDetailState.fullscreen = false;
}

function toggleAnaliticoDetailFullscreen() {
  const overlay = document.getElementById('analitico-detail-overlay');
  const fullBtn = document.getElementById('analitico-detail-fullscreen-btn');
  if (!overlay || !fullBtn) return;

  analiticoDetailState.fullscreen = !analiticoDetailState.fullscreen;
  overlay.classList.toggle('is-fullscreen', analiticoDetailState.fullscreen);
  fullBtn.innerHTML = analiticoDetailState.fullscreen
    ? '<i class="ti ti-minimize"></i> <span>Recolher</span>'
    : '<i class="ti ti-maximize"></i> <span>Expandir</span>';
  // Raio-X no modal: redesenha os gráficos na largura nova.
  if (typeof _muralRxModalBody === 'function' && _muralRxModalBody() && _mo.rx) muralRaioXPeriodo(_mo.rx.periodo);
}

// Oculta cards de resumo + alertas pra sobrar espaço pra tabela. A classe
// fica no overlay (que não é recriado), então a escolha vale pras próximas
// aberturas do modal até recarregar a página.
function toggleAnaliticoDetailResumo() {
  const overlay = document.getElementById('analitico-detail-overlay');
  const btn = document.getElementById('analitico-detail-resumo-btn');
  if (!overlay || !btn) return;
  const oculto = overlay.classList.toggle('hide-resumo');
  btn.innerHTML = oculto
    ? '<i class="ti ti-eye"></i> <span>Mostrar resumo</span>'
    : '<i class="ti ti-eye-off"></i> <span>Ocultar resumo</span>';
}

// Close popover on outside click
document.addEventListener('mousedown', e => {
  if (_cfPopover && !_cfPopover.contains(e.target)) {
    closeColFilterPopover();
  }
});

// Fecha o menu de destino do 862 (modal de Movimentações) ao clicar fora
// dele. Cliques DENTRO do resumo já são tratados pelo onclick de lá; este
// aqui cobre o resto da tela — a tabela, o campo de busca, o overlay.
document.addEventListener('mousedown', e => {
  if (e.target.closest?.('.bdm-862-drop')) return;
  document.querySelectorAll('.bdm-862-drop.open').forEach(d => d.classList.remove('open'));
});

// Close popover on scroll OUTSIDE it (not inside .cf-list)
document.addEventListener('scroll', e => {
  if (!_cfPopover) return;
  if (_cfPopover.contains(e.target)) return;   // scrolling inside popover — keep open
  closeColFilterPopover();
}, true);

// ── Patch getFilteredData to also apply colFilters ─────────
// We wrap the existing logic: after the text-search filter,
// also run recordPassesColFilters.
const _origGetFilteredData = getFilteredData;
// (We redefine getFilteredData below after reading it)

// ── Keep old filtrar* functions as stubs (called from window.assign) ──────
function filtrarTabela(tbodyId, value) {
  const module = moduleMap[tbodyId];
  if (!module) return;
  // Atualiza o filtro imediatamente para manter estado correto,
  // mas só dispara o render após o debounce.
  filters[module] = String(value || '').toLowerCase().trim();
  pages[module] = 0;
  debouncedFilter(module, value, () => renderModule(module));
}

function filtrarCustosSap(value) {
  filtroCustosSap = String(value || '').trim();
  currentPageCustosSap = 0;
  debouncedFilter('custosSap', value, () => renderCustosSap());
}

function filtrarLista(scope, value) {
  if (!(scope in listFilters)) return;
  listFilters[scope] = String(value || '').trim();
  listPages[scope] = 0;
  debouncedFilter(scope, value, () => renderScope(scope));
}

// ═══════════════════════════════════════════════════════════
// ÍNDICE DE LANÇAMENTOS E SAP POR CENTRAL+MATERIAL
// ═══════════════════════════════════════════════════════════
// Problema original: getPrePeriodLaunchStock e o loop do analítico
// fazem .filter() linear sobre state.lancamentos e state.sap a cada
// chamada — O(n) por material × central. Com 1M de registros isso é
// dezenas de segundos de processamento.
//
// Solução: mantemos dois índices Map-of-Map que agrupam os registros
// por central → material e os ordenam por data de forma lazy.
// O índice é invalidado sempre que os arrays mudam (após import/remoção).
//
// Chave composta: `central\x00material` para evitar colisões.

let _lancIndexBuilt = false;
let _sapIndexBuilt  = false;

// Map<central, Map<material, Record[]>> — ordenado por dtLanc ASC
const _lancByCentralMat = new Map();
// Map<central, Map<material, Record[]>>
const _sapByCentralMat  = new Map();
// Map<central, Record[]> — todos os lançamentos da central (qualquer material), ASC
const _lancByCentral    = new Map();
// Map<central, Record[]> — todos os SAP da central
const _sapByCentral     = new Map();

function _buildLancIndex() {
  _lancByCentralMat.clear();
  _lancByCentral.clear();
  const recs = state.lancamentos;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    const c = r.central || '';
    const m = r.material || '—';
    if (!_lancByCentralMat.has(c)) _lancByCentralMat.set(c, new Map());
    const matMap = _lancByCentralMat.get(c);
    if (!matMap.has(m)) matMap.set(m, []);
    matMap.get(m).push(r);
    if (!_lancByCentral.has(c)) _lancByCentral.set(c, []);
    _lancByCentral.get(c).push(r);
  }
  // Ordena cada bucket por data ASC (necessário para getPrePeriodLaunchStock)
  const porData = (a, b) => (parseDateTs(a.dtLanc) ?? 0) - (parseDateTs(b.dtLanc) ?? 0);
  _lancByCentralMat.forEach(matMap => {
    matMap.forEach(arr => arr.sort(porData));
  });
  _lancByCentral.forEach(arr => arr.sort(porData));
  _lancIndexBuilt = true;
}

function _buildSapIndex() {
  _sapByCentralMat.clear();
  _sapByCentral.clear();
  const recs = state.sap;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    const c = r.central || '';
    const m = r.material || '—';
    if (!_sapByCentralMat.has(c)) _sapByCentralMat.set(c, new Map());
    const matMap = _sapByCentralMat.get(c);
    if (!matMap.has(m)) matMap.set(m, []);
    matMap.get(m).push(r);
    if (!_sapByCentral.has(c)) _sapByCentral.set(c, []);
    _sapByCentral.get(c).push(r);
  }
  _sapIndexBuilt = true;
}

function invalidateLancIndex() {
  _lancIndexBuilt = false;
  _lancByCentralMat.clear();
  _lancByCentral.clear();
  _invalidateLancDupCache();        // invalida cache de duplicatas
  invalidateSearchIndex('lancamentos');
  if (typeof _ausInvalidateCache === 'function') _ausInvalidateCache();
}

function invalidateSapIndex() {
  _sapIndexBuilt = false;
  _sapByCentralMat.clear();
  _sapByCentral.clear();
  _invalidateSapDupCache();        // invalida cache de duplicatas
  _invalidateTransferPairCache();  // invalida cache de pares 861/862
  _invalidateMatTransferPairCache(); // invalida cache de pares 309
  invalidateSearchIndex('sap');
  if (typeof _ausInvalidateCache === 'function') _ausInvalidateCache();
}

// Índice simples de saídas por central (não precisa de material nem data pré-ordenada)
const _saidasByCentral = new Map();
let _saidasIndexBuilt = false;

function _buildSaidasIndex() {
  _saidasByCentral.clear();
  const recs = state.saidas;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    const c = r.central || '';
    if (!_saidasByCentral.has(c)) _saidasByCentral.set(c, []);
    _saidasByCentral.get(c).push(r);
  }
  _saidasIndexBuilt = true;
}

function invalidateSaidasIndex() {
  _saidasIndexBuilt = false;
  _saidasByCentral.clear();
  invalidateSearchIndex('saidas');
}

function ensureSaidasIndex() {
  if (!_saidasIndexBuilt) _buildSaidasIndex();
}

// Registros de uma lista (Saídas/Entradas de uma central) agrupados por
// `material`, na ordem original. Os cards do Analítico e o Inventário
// filtravam a lista inteira da central a cada material (~185 mi de
// comparações por análise na escala do ADM). Mesmo resultado: o filtro por
// material vira uma consulta ao grupo, e o de data continua com o chamador.
// Validade: a mesma lista (identidade), o mesmo tamanho e a mesma
// _dadosVersao (sobe em todo persist(), ver lookup.js) — edição no lugar
// de um registro não serve agrupamento velho.
const _porMaterialCache = new WeakMap();
function agruparPorMaterial(lista) {
  const c = _porMaterialCache.get(lista);
  if (c && c.len === lista.length && c.versao === _dadosVersao) return c.mapa;
  const mapa = new Map();
  for (let i = 0; i < lista.length; i++) {
    const r = lista[i];
    let g = mapa.get(r.material);
    if (!g) mapa.set(r.material, g = []);
    g.push(r);
  }
  _porMaterialCache.set(lista, { len: lista.length, versao: _dadosVersao, mapa });
  return mapa;
}

// Materiais que a central JÁ usou — movimento SAP ou Lançamento em qualquer
// data (decisão do Hugo, 01/12/2026: todo material que a central já utilizou
// aparece para o analista, mesmo sem movimento no período). Só os
// cadastrados com categoria, pela regra de sempre: a categoria vem do
// materialOriginal de um registro, nunca do nome resolvido.
// Devolve Map material → materialOriginal (de um registro cadastrado).
function materiaisUsadosNaCentral(central) {
  const out = new Map();
  const cadastrado = new Map(); // materialOriginal → bool (poucos nomes distintos)
  const ok = orig => {
    if (!cadastrado.has(orig)) cadastrado.set(orig, !!getCatKeyDoCadastro(orig));
    return cadastrado.get(orig);
  };
  for (const { byCentralMat } of [getLancIndex(), getSapIndex()]) {
    const porMat = byCentralMat.get(central);
    if (!porMat) continue;
    for (const [mat, recs] of porMat) {
      if (!mat || mat === '—' || out.has(mat)) continue;
      for (const r of recs) {
        if (ok(r.materialOriginal)) { out.set(mat, r.materialOriginal); break; }
      }
    }
  }
  return out;
}

// Saldo teórico do SAP (o mesmo Est. Inicial da Visão Micro, Inventário e
// Gerencial) diferente de zero em dtIni−1. Regra para material sem movimento
// no período (Hugo, 01/12/2026): com saldo ele precisa ser contado (sem
// contagem → AUSENTE); zerado, só aparece como "Sem movimento".
function temSaldoSapNoInicio(central, material, dtIni) {
  const s = (typeof _anGetSapStock === 'function') ? _anGetSapStock({ central, material, dtIni }) : null;
  return !!s && Math.abs(num(s.value)) >= 0.001;
}

function getLancIndex() {
  if (!_lancIndexBuilt) _buildLancIndex();
  return { byCentralMat: _lancByCentralMat, byCentral: _lancByCentral };
}

function getSapIndex() {
  if (!_sapIndexBuilt) _buildSapIndex();
  return { byCentralMat: _sapByCentralMat, byCentral: _sapByCentral };
}




// Retorna todos os lançamentos de uma central dentro de um período.
function getLancsByCentralInPeriod(central, dtIni, dtFim) {
  const { byCentral } = getLancIndex();
  const arr = byCentral.get(central) || [];
  if (!dtIni && !dtFim) return arr;
  // Timestamp em vez de Date (parseDateTs, dashboard.js) — mesma comparação
  // (Date vira número no < e >), sem alocar um objeto por registro.
  return arr.filter(r => {
    const d = parseDateTs(r.dtLanc);
    if (d === null) return false;
    if (dtIni && d < dtIni) return false;
    if (dtFim && d > dtFim) return false;
    return true;
  });
}

// Retorna todos os SAP de uma central dentro de um período.
function getSapByCentralInPeriod(central, dtIni, dtFim) {
  const { byCentral } = getSapIndex();
  const arr = byCentral.get(central) || [];
  if (!dtIni && !dtFim) return arr;
  return arr.filter(r => {
    const d = parseDateTs(r.dtLanc); // ver getLancsByCentralInPeriod
    if (d === null) return false;
    if (dtIni && d < dtIni) return false;
    if (dtFim && d > dtFim) return false;
    return true;
  });
}

// ═══════════════════════════════════════════════════════════
// AJUSTES DE FECHAMENTO MENSAL DE INVENTÁRIO (Y11/Y12) ────────────────────
// ═══════════════════════════════════════════════════════════
// Contexto: todo fim de mês a central consolida estoque e faz ajustes de
// saldo (movimentos SAP Y11 negativo / Y12 positivo) para bater o físico.
// Esses ajustes são LANÇADOS NO SISTEMA e, se entrassem no cálculo de
// variação (buildSnapshot) sem revisão, podem mascarar (ou, se
// desconsiderados à toa, distorcer) o histórico de variação real do mês —
// por isso ficam sinalizados como candidatos de Fechamento em TODO o
// sistema (Inventário, Dashboard Gerencial, Analítico, Trend, Macro,
// Assistente), mas SEM alterar o dado bruto — a página SAP continua
// mostrando o registro original, sempre, para auditoria.
//
// Critério de detecção (definido com o usuário em 22/07/2026 — substitui a
// versão anterior baseada em "último dia útil do mês" + janela de dias):
// DT DOCUMENTO e DT LANÇAMENTO caem no mesmo mês/ano (o "mês anterior"), e
// DT REGISTRO cai exatamente no mês/ano seguinte (o "mês atual"). Não
// exige mais que DT DOCUMENTO === DT LANÇAMENTO no mesmo DIA, nem que a
// DT LANÇAMENTO seja o último dia útil — só que ambas estejam no mesmo mês,
// um mês antes do registro.
//
// Padrão de inclusão (Hugo, 07/08/2026 — inverte a regra anterior): um
// candidato detectado entra no cálculo por padrão. Só é desconsiderado se
// (a) o Documento SAP está justificado em alguma linha do Inventário
// (trava incondicional) ou (b) o analista desconsiderou manualmente no
// modal de Fechamento (checkbox + ação em lote na página SAP) — ver
// isSapExcluidoPorFechamento.

// Retorna um índice numérico crescente pro mês/ano de uma data, útil pra
// comparar "mesmo mês" ou "mês seguinte" sem se importar com o dia.
function _fechMesIndice(date) {
  return date.getFullYear() * 12 + date.getMonth();
}

// Detecta se um registro SAP bate no padrão de Ajuste de Fechamento Mensal.
// Pura — não considera overrides manuais (ver isSapExcluidoPorFechamento).
function isSapFechamentoPattern(r) {
  if (!r) return false;
  const mov = normMov(r.movimento);
  if (mov !== 'Y11' && mov !== 'Y12') return false;

  const dtDoc  = parseDate(r.dtDoc);
  const dtLanc = parseDate(r.dtLanc);
  const dtReg  = parseDate(r.dtReg);
  if (!dtDoc || !dtLanc || !dtReg) return false;

  const mesDoc  = _fechMesIndice(dtDoc);
  const mesLanc = _fechMesIndice(dtLanc);
  const mesReg  = _fechMesIndice(dtReg);

  // DT DOCUMENTO e DT LANÇAMENTO no mesmo mês/ano (o "mês anterior")
  if (mesDoc !== mesLanc) return false;

  // DT REGISTRO exatamente um mês/ano depois (o "mês atual")
  if (mesReg !== mesLanc + 1) return false;

  return true;
}

// Chave única de um registro SAP para fins de override manual — usa o
// número do documento (único por transação no SAP), diferente de
// getSapRecordKey (usada para duplicatas), que NÃO inclui documento e por
// isso não é precisa o bastante aqui: o Hugo confirmou que pode haver
// vários Y11 independentes para o mesmo material/central no mesmo mês
// (não vêm em pares), então cada um precisa de identidade própria.
function getSapFechKey(r) {
  return [
    (r.documento || '').trim(),
    (r.movimento || '').trim(),
    (r.central   || '').trim(),
    (r.deposito  || '').trim(),
    (r.material  || r.materialOriginal || '').trim(),
    (r.dtLanc    || '').trim(),
    String(num(r.peso))
  ].join('||');
}

// ── Cache do Set de overrides (desconsiderados manualmente do cálculo) ───
let _fechOverrideSetCache = null;
let _fechOverrideSetSig = null;

function _getFechOverrideSet() {
  const list = state.sapFechamentoOverrides || [];
  const sig = list.length + '|' + (list.length ? list[list.length - 1] : '');
  if (_fechOverrideSetCache && _fechOverrideSetSig === sig) return _fechOverrideSetCache;
  _fechOverrideSetCache = new Set(list);
  _fechOverrideSetSig = sig;
  return _fechOverrideSetCache;
}

function invalidateFechOverrideCache() {
  _fechOverrideSetCache = null;
  _fechOverrideSetSig = null;
}

// ── Cache do Set de DESBLOQUEIOS manuais da trava do Inventário (11/08) ──
// Chaves (getSapFechKey) que o ADM destravou explicitamente no modal de
// Fechamento — ver setSapFechInvLockOverrideEmLote. Mesmo padrão de cache
// de _getFechOverrideSet (a lista pode crescer, mas nunca na escala do
// state.sap inteiro).
let _fechInvUnlockSetCache = null;
let _fechInvUnlockSetSig = null;

function _getFechInvUnlockSet() {
  const list = state.sapFechInvUnlockOverrides || [];
  const sig = list.length + '|' + (list.length ? list[list.length - 1] : '');
  if (_fechInvUnlockSetCache && _fechInvUnlockSetSig === sig) return _fechInvUnlockSetCache;
  _fechInvUnlockSetCache = new Set(list);
  _fechInvUnlockSetSig = sig;
  return _fechInvUnlockSetCache;
}

function invalidateFechInvUnlockCache() {
  _fechInvUnlockSetCache = null;
  _fechInvUnlockSetSig = null;
}

// Conjunto de números de Documento SAP preenchidos em QUALQUER justificativa
// do Inventário (campo "Documento SAP" do fechamento de inventário — ver
// invJustificativas em inventario.js/state.js). Documentos aqui são
// desconsiderados do cálculo por padrão (ver isSapExcluidoPorFechamento
// abaixo), mesmo que reincluídos via "Considerar Ajuste" no modal de
// Fechamento — só uma linha explicitamente desbloqueada pelo ADM (ver
// isSapDocJustificadoInventario/setSapFechInvLockOverrideEmLote, 11/08)
// escapa dessa trava.
//
// Propositalmente SEM CACHE (diferente de _getFechOverrideSet): a lista
// de justificativas do Inventário é pequena (uma linha por central×
// material×mês justificado, nunca a escala de 600k do SAP) e precisa
// refletir o estado ATUAL a cada chamada — o Hugo confirmou que apagar o
// campo Documento SAP de uma justificativa deve destravar aquele
// documento imediatamente, sem nenhuma ação de "sincronizar". Cachear
// aqui reintroduziria o mesmo risco de staleness entre módulos já
// evitado de propósito em _anStockCache (ver notas de analitico.js).
// Uma justificativa pode ter VÁRIOS Nº de Documento SAP (07/10) — gravados
// na mesma coluna texto documento_sap, separados por ", " (sem migração).
// Aceita também espaço/";" como separador (CSV, dado colado à mão).
function splitDocsSap(v) {
  return String(v == null ? '' : v).split(/[\s,;]+/).filter(Boolean);
}

function _getInvJustDocSet() {
  // Map em vez de Set: guarda o valor ORIGINAL (como foi digitado) junto
  // com a chave normalizada, só para poder mostrar no tooltip do cadeado
  // qual documento específico está causando o travamento — a comparação
  // em si continua sendo pela chave normalizada, sem mudança de lógica.
  const map = new Map();
  (state.invJustificativas || []).forEach(j => {
    splitDocsSap(j && j.documentoSap).forEach(doc => map.set(_fechImportNormDoc(doc), doc));
  });
  return map;
}

// Um registro SAP tem seu Documento "justificado no Inventário" quando
// (a) bate no padrão Y11/Y12 de fechamento E (b) o número do documento
// aparece em alguma justificativa do Inventário E (c) a LINHA (chave via
// getSapFechKey, não o documento) não foi desbloqueada manualmente pelo
// ADM (11/08 — ver setSapFechInvLockOverrideEmLote). Escopo intencional-
// mente restrito a (a) — por decisão do Hugo, isto NÃO é um mecanismo de
// exclusão genérico por documento, só uma trava adicional sobre o mesmo
// universo de candidatos já coberto por isSapFechamentoPattern.
function isSapDocJustificadoInventario(r) {
  if (!isSapFechamentoPattern(r)) return false;
  if (_getFechInvUnlockSet().has(getSapFechKey(r))) return false;
  return _getInvJustDocSet().has(_fechImportNormDoc(r.documento));
}

// Candidatos Y11/Y12 por documento normalizado — só pra trava de período
// abaixo. Cache pela identidade/tamanho de state.sap (importar troca o array).
let _fechCandPorDocCache = null, _fechCandPorDocSrc = null, _fechCandPorDocLen = -1;
function _fechCandidatosPorDoc() {
  const sap = state.sap || [];
  if (_fechCandPorDocCache && _fechCandPorDocSrc === sap && _fechCandPorDocLen === sap.length) return _fechCandPorDocCache;
  const map = new Map();
  for (const r of sap) {
    const mv = String(r.movimento || '');
    if (mv.indexOf('Y11') < 0 && mv.indexOf('Y12') < 0) continue; // pré-filtro barato
    if (!isSapFechamentoPattern(r)) continue;
    const d = _fechImportNormDoc(r.documento);
    if (!d) continue;
    if (!map.has(d)) map.set(d, []);
    map.get(d).push(r);
  }
  _fechCandPorDocCache = map; _fechCandPorDocSrc = sap; _fechCandPorDocLen = sap.length;
  return map;
}

// Trocar o Documento SAP de uma justificativa (k) de docsAntes → docsDepois
// muda se as linhas Y11/Y12 daquele documento contam no cálculo
// (isSapDocJustificadoInventario) — e elas podem ser de um mês já fechado,
// mesmo com a justificativa num mês aberto. Devolve os meses fechados
// ('MM/AAAA') que a troca alteraria; [] = pode gravar. Documento que
// continua em OUTRA justificativa não muda nada e não conta.
function periodoMesesFechadosDosDocs(k, docsAntes, docsDepois) {
  const fechados = new Set(state.periodoFechamentos || []);
  if (!fechados.size) return [];
  const norm = v => new Set(splitDocsSap(v).map(_fechImportNormDoc).filter(Boolean));
  const a = norm(docsAntes), b = norm(docsDepois);
  const mudou = [...a].filter(d => !b.has(d)).concat([...b].filter(d => !a.has(d)));
  if (!mudou.length) return [];
  const outros = new Set();
  (state.invJustificativas || []).forEach(j => {
    if (j && j.k !== k) splitDocsSap(j.documentoSap).forEach(d => outros.add(_fechImportNormDoc(d)));
  });
  const idx = _fechCandidatosPorDoc();
  const meses = new Set();
  mudou.filter(d => !outros.has(d)).forEach(d => (idx.get(d) || []).forEach(r => {
    const mk = _periodoMesDoRegistro('sap', r);
    if (mk && fechados.has(mk)) meses.add(_periodoRotulo(mk));
  }));
  return [...meses].sort();
}

// Verdadeira função de decisão usada por TODO o sistema: um registro deve
// ser desconsiderado do cálculo de variação/entradas/saídas se:
//   (1) o Documento SAP está justificado em alguma linha do Inventário e a
//       linha não foi desbloqueada manualmente pelo ADM — trava verificada
//       ANTES do override manual, então nenhum "Considerar Ajuste" no
//       modal de Fechamento consegue reincluir esse registro enquanto
//       travado (só "Desbloquear" no mesmo modal faz isso, 11/08); OU
//   (2) bate no padrão de fechamento e foi desconsiderado manualmente pelo
//       analista no modal de Fechamento — padrão é CONSIDERAR (Hugo,
//       07/08), a exclusão automática por data foi removida.
function isSapExcluidoPorFechamento(r) {
  if (!isSapFechamentoPattern(r)) return false;
  if (isSapDocJustificadoInventario(r)) return true;
  return _getFechOverrideSet().has(getSapFechKey(r));
}

// Soma Peso (kg) e Custo Total (R$) de um conjunto de registros SAP —
// usada nos rodapés dos modais/popovers de Ajustes desconsiderados.
// Custo Total: usa valorTotal quando disponível; senão custoUnit × |peso|.
function somarPesoCustoSap(records) {
  let peso = 0, custo = 0;
  (records || []).forEach(r => {
    peso += num(r.peso);
    const vt = num(r.valorTotal);
    custo += vt !== 0 ? vt : (num(r.custoUnit) * Math.abs(num(r.peso)));
  });
  return { peso, custo };
}

// Mesma ideia de somarPesoCustoSap, mas para Entradas/Saídas — nesses dois
// módulos o campo de custo unitário se chama `custo` (não `custoUnit` como
// no SAP). Usada pelos cards-resumo das páginas Entradas/Saídas.
function somarPesoValor(records) {
  let peso = 0, valor = 0;
  (records || []).forEach(r => {
    peso += num(r.peso);
    const vt = num(r.valorTotal);
    valor += vt !== 0 ? vt : (num(r.custo) * Math.abs(num(r.peso)));
  });
  return { peso, valor };
}

// Mesma ideia de somarPesoValor, mas específica de ENTRADAS — aplica a MESMA
// conversão de unidade de medida já usada no modal "Pendentes de Integração
// SAP" (_convertNfPesoToKg, definida acima): o peso de uma NF pode vir em
// TO ou M³ (fator dependente do material), não só em KG. Sem essa conversão,
// os cards por central somariam grandezas de unidades diferentes juntas.
// O CUSTO (fallback custoUnit×peso) continua usando o peso BRUTO — o custo
// unitário cadastrado é sempre relativo à unidade original do registro
// (ex.: R$/TO), não ao kg já convertido. Saídas NÃO usa esta função: o
// sistema trata OS de propósito com peso bruto, sem conversão (ver
// calcPendentesIntegracao/comentário de _convertNfPesoToKg acima).
function somarPesoValorEntradas(records) {
  let peso = 0, valor = 0;
  (records || []).forEach(r => {
    peso += _convertNfPesoToKg(r.peso, r.um, r.material, r.fornecedor);
    const vt = num(r.valorTotal);
    valor += vt !== 0 ? vt : (num(r.custo) * Math.abs(num(r.peso)));
  });
  return { peso, valor };
}

// ═══════════════════════════════════════════════════════════
// CARDS-RESUMO — ENTRADAS / SAÍDAS / SAP
// Reaproveitam o componente .inv-kpi-card (mesmo usado no Inventário/
// Dashboard/Fechamento) — total geral em destaque + grid por grupo
// (central pra Entradas/Saídas, código de movimento pro SAP). Sempre
// reativos ao filtro atual da tabela (getFilteredData), sem duplicar
// lógica de filtro. Estado de "ver todas" é mantido por containerId e
// resetado ao trocar de página (não precisa persistir entre sessões).
// ═══════════════════════════════════════════════════════════
const _modSummaryExpandState = {};

function _toggleModSummaryExpand(containerId) {
  _modSummaryExpandState[containerId] = !_modSummaryExpandState[containerId];
  if (containerId === 'ent-summary-cards') renderEntradasSummary();
  else if (containerId === 'sai-summary-cards') renderSaidasSummary();
  else if (containerId === 'sap-summary-cards') renderSapSummary();
  else if (containerId === 'lanc-summary-cards') renderLancamentosSummary();
}
window._toggleModSummaryExpand = _toggleModSummaryExpand;

// Monta o HTML de 1 card de destaque "extra" no bloco hero — usado pelo SAP
// pros cards de Total de Entradas/Total de Saídas (por sinal do peso).
// Reaproveita o MESMO template dos cards de grupo (valor=peso, unit=custo
// + contagem opcional), só que na área de destaque (.inv-kpi-card-featured).
function _heroSubCardHtml({ icon, iconBg, iconColor, colorClass, label, unitLabel, peso, custo, count, title, subtext }) {
  return `
      <div class="inv-kpi-card inv-kpi-card-featured${colorClass ? ' ' + colorClass : ''}"${title ? ` title="${escapeHtml(title)}"` : ''}>
        <div class="inv-kpi-icon" style="background:${iconBg};color:${iconColor}"><i class="ti ${icon}"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">${escapeHtml(label)}</div>
          <div class="inv-kpi-value">${fmtKg(peso)}</div>
          <div class="inv-kpi-unit">${money(custo)}${count !== undefined ? ` · ${count.toLocaleString('pt-BR')} registro(s)` : ''}</div>
          ${subtext ? `<div class="inv-kpi-unit">${subtext}</div>` : ''}
        </div>
      </div>`;
}

// Monta o HTML do bloco: cards de total geral (Peso/Custo, + Registros se
// totalCount for informado, + cards extras se extraHeroCards for informado)
// em destaque + grid de cards por grupo, ordenados por peso absoluto desc,
// limitados a topN até o usuário clicar em "ver todas". grupoLabelFn permite
// customizar o rótulo do card (ex.: badge colorido de código de movimento
// no SAP); por padrão usa o texto simples do grupo (ex.: nome da central).
// totalCount/g.count/extraHeroCards são OPCIONAIS — só aparecem quando o
// chamador informa (Entradas e SAP usam totalCount/count; só SAP usa
// extraHeroCards; Saídas não usa nenhum dos dois).
function _buildResumoCardsHtml({ totalLabel, totalPeso, totalValor, totalCount, grupos, grupoNomePlural, topN, containerId, grupoLabelFn, extraHeroCards, pesoLabel, modulo, grupoTituloFn, hidePesoTotal, countSubtext }) {
  if (!grupos.length) {
    return `<div class="mod-summary-empty">Nenhum registro no filtro atual.</div>`;
  }

  const expandido = !!_modSummaryExpandState[containerId];
  // Sempre por peso absoluto desc, nos 4 módulos (Entradas/Saídas/
  // Lançamentos/SAP) — quem move mais material aparece primeiro.
  const ordenados = grupos.slice().sort((a, b) => Math.abs(b.peso) - Math.abs(a.peso));
  // Top N sempre em cards (destaque); o resto só aparece expandido, e como
  // tabela — não como mais cards (ver .mod-summary-table-wrap em components.css).
  const topVisiveis = ordenados.slice(0, topN);
  const extras = ordenados.slice(topN);
  const _pesoLabel = pesoLabel || 'Peso Total';
  const clicavelAttrs = g => modulo
    ? ` onclick="_abrirModalDetalheMaterialFromEl(this)" data-modulo="${escapeHtml(modulo)}" data-grupo="${escapeHtml(g.label)}" data-titulo="${escapeHtml(grupoTituloFn ? grupoTituloFn(g) : g.label)}" title="Ver detalhamento por material"`
    : '';

  const countCardHtml = totalCount !== undefined ? `
      <div class="inv-kpi-card inv-kpi-card-featured kpi-purple">
        <div class="inv-kpi-icon" style="background:var(--purple-bg);color:var(--purple)"><i class="ti ti-list-numbers"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">${escapeHtml(totalLabel)} · Registros</div>
          <div class="inv-kpi-value">${totalCount.toLocaleString('pt-BR')}</div>
          <div class="inv-kpi-unit">registro(s) no filtro atual</div>
          ${countSubtext ? `<div class="inv-kpi-unit">${countSubtext}</div>` : ''}
        </div>
      </div>` : '';

  const extraHtml = (extraHeroCards || []).join('');

  // Peso Total é opcional (hidePesoTotal) — no SAP, entradas e saídas somadas
  // com sinal dão um número líquido confuso; melhor mostrar só o par
  // Entradas/Saídas (via extraHeroCards) no lugar dele.
  const pesoCardHtml = hidePesoTotal ? '' : `
      <div class="inv-kpi-card inv-kpi-card-featured kpi-accent">
        <div class="inv-kpi-icon" style="background:var(--accent-dim);color:var(--accent)"><i class="ti ti-scale"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">${escapeHtml(totalLabel)} · ${escapeHtml(_pesoLabel)}</div>
          <div class="inv-kpi-value">${fmtKg(totalPeso)}</div>
          <div class="inv-kpi-unit">kg — soma do filtro atual</div>
        </div>
      </div>`;

  const heroHtml = `
    <div class="mod-summary-hero">
      ${pesoCardHtml}${extraHtml}
      <div class="inv-kpi-card inv-kpi-card-featured kpi-green">
        <div class="inv-kpi-icon" style="background:var(--green-bg);color:var(--green)"><i class="ti ti-currency-dollar"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">${escapeHtml(totalLabel)} · Custo Total</div>
          <div class="inv-kpi-value">${money(totalValor)}</div>
          <div class="inv-kpi-unit">soma do filtro atual</div>
        </div>
      </div>${countCardHtml}
    </div>`;

  // Cards de GRUPO (não os de total geral) são clicáveis quando `modulo` é
  // informado — abrem o modal de detalhamento por material (ver
  // _abrirModalDetalheMaterial). Usa data-attributes em vez de interpolar
  // o valor direto no onclick pra não quebrar com nomes de central/material
  // que tenham aspas simples (escapeHtml não trata aspas simples, só é
  // seguro pra atributos, não pra dentro de uma string JS de onclick).
  const gridHtml = `
    <div class="mod-summary-grid">
      ${topVisiveis.map(g => `
        <div class="inv-kpi-card"${clicavelAttrs(g)}>
          <div class="inv-kpi-body">
            <div class="inv-kpi-label">${grupoLabelFn ? grupoLabelFn(g) : escapeHtml(g.label)}</div>
            <div class="inv-kpi-value">${fmtKg(g.peso)}</div>
            <div class="inv-kpi-unit">${money(g.valor)}</div>
            ${g.count !== undefined ? `<div class="inv-kpi-unit">${g.count.toLocaleString('pt-BR')} registro(s)</div>` : ''}
          </div>
        </div>`).join('')}
    </div>`;

  const temContagem = extras.length && extras[0].count !== undefined;
  const tableHtml = (expandido && extras.length) ? `
    <div class="mod-summary-table-wrap">
      <table class="mod-summary-table">
        <thead>
          <tr>
            <th>${escapeHtml(grupoNomePlural)}</th>
            <th style="text-align:right">${escapeHtml(_pesoLabel)}</th>
            <th style="text-align:right">Custo</th>
            ${temContagem ? '<th style="text-align:right">Registros</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${extras.map(g => `
            <tr${clicavelAttrs(g)}>
              <td>${grupoLabelFn ? grupoLabelFn(g) : escapeHtml(g.label)}</td>
              <td class="td-mono" style="text-align:right">${fmtKg(g.peso)}</td>
              <td class="td-mono" style="text-align:right">${money(g.valor)}</td>
              ${temContagem ? `<td class="td-mono" style="text-align:right">${g.count.toLocaleString('pt-BR')}</td>` : ''}
            </tr>`).join('')}
        </tbody>
      </table>
    </div>` : '';

  const toggleHtml = extras.length
    ? `<button class="mod-summary-toggle" onclick="_toggleModSummaryExpand('${containerId}')">
         <i class="ti ti-chevron-${expandido ? 'up' : 'down'}"></i>
         ${expandido ? 'Ver menos' : `Ver todas as ${escapeHtml(grupoNomePlural)} (+${extras.length})`}
       </button>`
    : '';

  return heroHtml + gridHtml + tableHtml + toggleHtml;
}

// Agrupa um array de registros por uma chave (função ou nome de campo) e
// retorna [{ key, records }], sem depender de agregações prévias — reaproveitável
// pelos 3 renders abaixo.
function _agruparRegistros(records, keyFn) {
  const map = new Map();
  (records || []).forEach(r => {
    const key = keyFn(r) || '—';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  });
  return map;
}

// Soma peso/custo de um conjunto de registros, unificando o formato de
// retorno ({peso, valor}) independente do módulo — Entradas usa
// somarPesoValorEntradas (com conversão de unidade), Saídas usa
// somarPesoValor (sem conversão), Lançamentos/SAP usam somarPesoCustoSap
// (retorna {peso, custo} em vez de {peso, valor} — normalizado aqui).
function _somaGenericaPorModulo(modulo, records) {
  if (modulo === 'entradas') return somarPesoValorEntradas(records);
  if (modulo === 'saidas') return somarPesoValor(records);
  const { peso, custo } = somarPesoCustoSap(records);
  return { peso, valor: custo };
}

// ═══════════════════════════════════════════════════════════
// MODAL — Detalhamento por Material (clique num card de grupo)
// Reaproveita o mesmo padrão de modal dinâmico já usado no Inventário
// (.modal-overlay > .modal-card com .modal-header/.modal-body/.modal-footer,
// injetado via JS, ESC fecha + botão explícito — NUNCA fecha ao clicar
// fora). A tabela usa <table>/<thead>/<tbody> puro: o CSS global de
// thead th/tbody tr já estiliza automaticamente, sem precisar de classe.
// ═══════════════════════════════════════════════════════════
function _abrirModalDetalheMaterialFromEl(el) {
  _abrirModalDetalheMaterial(el.dataset.modulo, el.dataset.grupo, el.dataset.titulo);
}
window._abrirModalDetalheMaterialFromEl = _abrirModalDetalheMaterialFromEl;

function _abrirModalDetalheMaterial(modulo, grupoValor, grupoTitulo) {
  const data = getFilteredData(modulo);
  let recsDoGrupo, tituloModulo;
  if (modulo === 'entradas') {
    recsDoGrupo = data.filter(r => (r.centralDestino || '—') === grupoValor);
    tituloModulo = 'Entradas';
  } else if (modulo === 'saidas') {
    recsDoGrupo = data.filter(r => (r.central || '—') === grupoValor);
    tituloModulo = 'Saídas';
  } else if (modulo === 'lancamentos') {
    recsDoGrupo = data.filter(r => (r.central || '—') === grupoValor);
    tituloModulo = 'Lançamentos';
  } else if (modulo === 'sap') {
    recsDoGrupo = data.filter(r => normMov(r.movimento) === grupoValor);
    tituloModulo = 'SAP';
  } else {
    return;
  }

  const porMaterial = _agruparRegistros(recsDoGrupo, r => r.material);
  const linhas = [...porMaterial.entries()].map(([material, recs]) => {
    const { peso, valor } = _somaGenericaPorModulo(modulo, recs);
    return { material, peso, valor, count: recs.length };
  }).sort((a, b) => Math.abs(b.peso) - Math.abs(a.peso));
  const totais = _somaGenericaPorModulo(modulo, recsDoGrupo);

  let modal = document.getElementById('mod-material-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'mod-material-modal';
    modal.className = 'modal-overlay';
    modal.style.cssText = 'position:fixed;z-index:9999';
    document.body.appendChild(modal);
  }

  const linhasHtml = linhas.length ? linhas.map(l => `
    <tr>
      <td>${escapeHtml(l.material || '—')}</td>
      <td style="text-align:right">${fmtKg(l.peso)}</td>
      <td style="text-align:right">${money(l.valor)}</td>
      <td style="text-align:right;color:var(--text3)">${l.count}</td>
    </tr>`).join('') : `
    <tr><td colspan="4" style="text-align:center;padding:28px;color:var(--text3)">Nenhum material encontrado no filtro atual.</td></tr>`;

  modal.innerHTML = `
    <div class="modal-card" style="max-width:640px;width:94vw">
      <div class="modal-header">
        <div>
          <span class="modal-title"><i class="ti ti-list-details"></i> ${escapeHtml(tituloModulo)} · ${escapeHtml(grupoTitulo)}</span>
          <div style="font-size:11px;color:var(--text2);margin-top:3px">Total por material — respeitando o filtro atual da tabela</div>
        </div>
        <button class="modal-close" onclick="_fecharModalDetalheMaterial()"><i class="ti ti-x"></i></button>
      </div>
      <div class="modal-body" style="max-height:60vh;overflow-y:auto;padding:0">
        <table style="width:100%">
          <thead>
            <tr>
              <th>Material</th>
              <th style="text-align:right">Peso</th>
              <th style="text-align:right">Custo</th>
              <th style="text-align:right">Registros</th>
            </tr>
          </thead>
          <tbody>${linhasHtml}</tbody>
        </table>
      </div>
      <div class="modal-footer" style="justify-content:space-between">
        <span style="font-size:12px;color:var(--text3)">${linhas.length} material${linhas.length === 1 ? '' : 'is'}</span>
        <div style="display:flex;gap:16px;font-size:12px;font-weight:700">
          <span>${fmtKg(totais.peso)}</span>
          <span style="color:var(--green)">${money(totais.valor)}</span>
        </div>
      </div>
    </div>`;
  modal.classList.add('open');

  const _escModMaterial = e => {
    if (!document.body.contains(modal)) { document.removeEventListener('keydown', _escModMaterial); return; }
    if (e.key === 'Escape') window._fecharModalDetalheMaterial();
  };
  document.addEventListener('keydown', _escModMaterial);
}
window._abrirModalDetalheMaterial = _abrirModalDetalheMaterial;

function _fecharModalDetalheMaterial() {
  document.getElementById('mod-material-modal')?.classList.remove('open');
}
window._fecharModalDetalheMaterial = _fecharModalDetalheMaterial;

function renderEntradasSummary() {
  const el = document.getElementById('ent-summary-cards');
  if (!el) return;
  // pageSlice já rodou getFilteredData+sort um pouco antes (dentro de
  // renderEntradas) e deixou o resultado em cache — reaproveita em vez de
  // recalcular filtro+sort do zero de novo aqui (2x o custo por render sem
  // isso). Fallback cobre a chamada avulsa antes de qualquer render.
  const data = _lastFiltered.entradas || getFilteredData('entradas');
  const { peso: totalPeso, valor: totalValor } = somarPesoValorEntradas(data);
  const porCentral = _agruparRegistros(data, r => r.centralDestino);
  const grupos = [...porCentral.entries()].map(([label, recs]) => {
    const { peso, valor } = somarPesoValorEntradas(recs);
    return { label, peso, valor, count: recs.length };
  });
  el.innerHTML = _buildResumoCardsHtml({
    totalLabel: 'Entradas', totalPeso, totalValor, totalCount: data.length, grupos,
    grupoNomePlural: 'centrais', topN: 6, containerId: 'ent-summary-cards', modulo: 'entradas'
  });
}
window.renderEntradasSummary = renderEntradasSummary;

function renderSaidasSummary() {
  const el = document.getElementById('sai-summary-cards');
  if (!el) return;
  const data = _lastFiltered.saidas || getFilteredData('saidas');
  const { peso: totalPeso, valor: totalValor } = somarPesoValor(data);
  const porCentral = _agruparRegistros(data, r => r.central);
  const grupos = [...porCentral.entries()].map(([label, recs]) => {
    const { peso, valor } = somarPesoValor(recs);
    return { label, peso, valor };
  });
  el.innerHTML = _buildResumoCardsHtml({
    totalLabel: 'Saídas', totalPeso, totalValor, grupos,
    grupoNomePlural: 'centrais', topN: 6, containerId: 'sai-summary-cards', modulo: 'saidas'
  });
}
window.renderSaidasSummary = renderSaidasSummary;

// Totais do resumo SAP — somar 1 milhão de registros custava ~0,7 s em TODO
// render da página SAP (paginação, seleção, "ver todas"). Guardados por
// (array filtrado, tamanho, _dadosVersao): o array é o mesmo enquanto
// filtro/ordenação não mudam (ver _applyModuleSort). Só os números ficam em
// cache; o HTML continua sendo refeito a cada chamada.
let _sapSummaryCache = null;
function _sapSummaryTotais(data) {
  const c = _sapSummaryCache;
  if (c && c.data === data && c.len === data.length && c.versao === _dadosVersao) return c;
  const { peso: totalPeso, custo: totalValor } = somarPesoCustoSap(data);
  const porMov = _agruparRegistros(data, r => normMov(r.movimento));
  const grupos = [...porMov.entries()].map(([cod, recs]) => {
    const { peso, custo } = somarPesoCustoSap(recs);
    return { label: cod, cod, peso, valor: custo, count: recs.length };
  });

  // Total de Entradas/Saídas — pelo SINAL do peso (decisão do Hugo), cobre
  // 100% dos registros do filtro (inclusive códigos de transferência/
  // fechamento), diferente do critério por CÓDIGO (101/801/201) usado no
  // Dashboard Gerencial. peso===0 não entra em nenhum dos dois.
  const recsEntrada = data.filter(r => num(r.peso) > 0);
  const recsSaida   = data.filter(r => num(r.peso) < 0);
  const { peso: pesoEnt, custo: custoEnt } = somarPesoCustoSap(recsEntrada);
  const { peso: pesoSai, custo: custoSai } = somarPesoCustoSap(recsSaida);
  _sapSummaryCache = {
    data, len: data.length, versao: _dadosVersao,
    totalPeso, totalValor, grupos, pesoEnt, custoEnt, pesoSai, custoSai,
    nEnt: recsEntrada.length, nSai: recsSaida.length,
  };
  return _sapSummaryCache;
}

function renderSapSummary() {
  const el = document.getElementById('sap-summary-cards');
  if (!el) return;
  const data = _lastFiltered.sap || getFilteredData('sap');
  const t = _sapSummaryTotais(data);
  const { totalPeso, totalValor, grupos, pesoEnt, custoEnt, pesoSai, custoSai } = t;

  // 101/801 (entrada) e 201 (saída) são os códigos principais de
  // movimentação no SAP — reaproveita o agrupamento por código (`grupos`,
  // já calculado acima) em vez de refiltrar `data`.
  const g101 = grupos.find(g => g.cod === '101');
  const g801 = grupos.find(g => g.cod === '801');
  const g201 = grupos.find(g => g.cod === '201');
  const badgeKg = (g, cod) => `${movBadgeHtml(cod, 'sm')} ${g ? fmtKgShort(Math.abs(g.peso)) : '—'}`;
  const badgeCount = (g, cod) => `${movBadgeHtml(cod, 'sm')} ${g ? g.count.toLocaleString('pt-BR') : 0}`;

  el.innerHTML = _buildResumoCardsHtml({
    totalLabel: 'SAP', totalPeso, totalValor, totalCount: data.length, grupos,
    grupoNomePlural: 'movimentações', topN: 8, containerId: 'sap-summary-cards',
    grupoLabelFn: g => movBadgeHtml(g.cod),
    modulo: 'sap', grupoTituloFn: g => 'Movimento ' + g.cod,
    hidePesoTotal: true,
    countSubtext: `${badgeCount(g101, '101')} · ${badgeCount(g801, '801')} · ${badgeCount(g201, '201')}`,
    extraHeroCards: [
      _heroSubCardHtml({
        icon: 'ti-package-import', iconBg: 'var(--green-bg)', iconColor: 'var(--green)', colorClass: 'kpi-green',
        label: 'SAP · Total de Entradas', peso: pesoEnt, custo: custoEnt, count: t.nEnt,
        title: 'Todos os registros com peso positivo no filtro atual',
        subtext: `${badgeKg(g101, '101')} · ${badgeKg(g801, '801')}`
      }),
      _heroSubCardHtml({
        icon: 'ti-package-export', iconBg: 'var(--red-bg)', iconColor: 'var(--red)', colorClass: 'kpi-red',
        label: 'SAP · Total de Saídas', peso: Math.abs(pesoSai), custo: Math.abs(custoSai), count: t.nSai,
        title: 'Todos os registros com peso negativo no filtro atual',
        subtext: badgeKg(g201, '201')
      })
    ]
  });
}
window.renderSapSummary = renderSapSummary;

// LANÇAMENTOS — "Est. Total" (peso) e "Custo Total", somando tudo que está
// na tabela FILTRADA agora (sem lógica de período/Est. Inicial-Final — isso
// fica pra quando retomarmos aquela discussão). Usa somarPesoCustoSap
// direto porque os registros de Lançamentos usam os MESMOS nomes de campo
// do SAP (custoUnit/valorTotal), não custo/valorTotal como Entradas/Saídas.
function renderLancamentosSummary() {
  const el = document.getElementById('lanc-summary-cards');
  if (!el) return;
  const data = _lastFiltered.lancamentos || getFilteredData('lancamentos');
  const { peso: totalPeso, custo: totalValor } = somarPesoCustoSap(data);
  const porCentral = _agruparRegistros(data, r => r.central);
  const grupos = [...porCentral.entries()].map(([label, recs]) => {
    const { peso, custo } = somarPesoCustoSap(recs);
    return { label, peso, valor: custo, count: recs.length };
  });
  el.innerHTML = _buildResumoCardsHtml({
    totalLabel: 'Lançamentos', totalPeso, totalValor, totalCount: data.length, grupos,
    grupoNomePlural: 'centrais', topN: 6, containerId: 'lanc-summary-cards',
    pesoLabel: 'Est. Total', modulo: 'lancamentos'
  });
}
window.renderLancamentosSummary = renderLancamentosSummary;

// ── Override manual (desconsiderar/reconsiderar no cálculo) ───────────────
// Padrão agora é CONSIDERAR — o Set guarda as chaves DESCONSIDERADAS
// manualmente pelo analista, não mais as reincluídas (ver
// isSapExcluidoPorFechamento). incluir=true: sai do Set (volta a contar,
// comportamento padrão). incluir=false: entra no Set (desconsiderado).
function setSapFechOverrideEmLote(chaves, incluir) {
  if (!Array.isArray(chaves) || !chaves.length) return;
  // Decisão 07/08 — só o ADM considera/desconsidera Ajustes de Fechamento
  // (ferramenta GLOBAL, afeta o cálculo de estoque de todo mundo). Os
  // botões já ficam escondidos pra quem não é admin (auth.js/
  // updateAccountUI); esta guarda é só pra dar uma mensagem clara caso a
  // função seja chamada por outro caminho (mesmo padrão de salvarHealthConfig).
  if (window.currentUser?.role !== 'admin') {
    toast('Somente o administrador pode alterar Ajustes de Fechamento.', 'error');
    return;
  }
  const _travadas = chaves.filter(_periodoFechadoDaChaveSapFech);
  if (_travadas.length) {
    periodoAvisarFechado(`alterar ${_travadas.length} ajuste(s) de fechamento`);
    chaves = chaves.filter(k => !_periodoFechadoDaChaveSapFech(k));
    if (!chaves.length) return;
  }
  const set = new Set(state.sapFechamentoOverrides || []);
  chaves.forEach(k => { if (incluir) set.delete(k); else set.add(k); });
  state.sapFechamentoOverrides = [...set];
  invalidateFechOverrideCache();
  if (typeof persist === 'function') persist({ semSap: true }); // só a lista de overrides mudou

  if (!window.supabaseClient) return;
  // Global por chave (08/08) — não mais escopado por dono da linha (ver
  // migração sap_fechamento_overrides_global_by_chave). user_id aqui é só
  // metadado de auditoria ("aplicado por"), não afeta mais quem consegue
  // ler: a RLS libera SELECT pra qualquer autenticado, então o mesmo ajuste
  // (mesma chave) fica desconsiderado/considerado pra TODO usuário que tiver
  // aquele registro, não só pro dono original da linha no SAP.
  if (!incluir) {
    const rows = chaves.map(chave => ({ chave, user_id: window.currentUser.id }));
    window.supabaseClient.from('sap_fechamento_overrides').upsert(rows, { onConflict: 'chave' })
      .then(({ error }) => { if (error) console.warn('[Supabase] Falha ao sincronizar override de fechamento:', error); });
  } else {
    _supaDeleteInLotes(() => window.supabaseClient.from('sap_fechamento_overrides').delete(), 'chave', chaves)
      .then(({ error }) => { if (error) console.warn('[Supabase] Falha ao remover override de fechamento na nuvem:', error); });
  }
}

async function syncSapFechamentoOverridesFromSupabase() {
  try {
    // Global por chave (08/08) — sem noção de "meu ou integrado" (igual
    // custos_sap, ver import.js): a RLS já libera SELECT geral pra qualquer
    // autenticado, então busca a tabela inteira. fetchAllRows pagina por
    // cursor (sem teto de 10k do PostgREST — esta tabela já passou de
    // 4.000 linhas).
    const todos = await fetchAllRows('sap_fechamento_overrides', 'id, chave');
    // O BANCO MANDA (30/07). Este era o caso mais exposto do sistema: o
    // estado local é só um conjunto de textos, sem id nem data, então unir
    // local ∪ nuvem e reenviar o que sobrasse tornava impossível distinguir
    // "removi este override de propósito" de "esta chave é nova aqui" — e
    // todo override desmarcado voltava sozinho. A nuvem substitui o
    // conjunto inteiro; erro de busca cai no catch e preserva o local.
    state.sapFechamentoOverrides = [...new Set(todos.map(r => r.chave))];
    invalidateFechOverrideCache();
  } catch (err) {
    console.warn('[Supabase] Falha ao buscar overrides de fechamento — mantendo dados locais.', err);
  }
}

// ── Realtime (07/08, global por chave desde 08/08) ─────────────────────
// Ajuste feito pelo ADM precisa refletir na hora pra QUALQUER sessão aberta
// que tenha aquele registro (mesma chave), não só pro dono original da
// linha no SAP — a RLS libera SELECT geral pra qualquer autenticado (igual
// custos_sap), então todo evento que chega já é pra aplicar. Mesmo padrão
// de canal de _custosSapRealtimeInit (import.js).
let _fechChannel = null;
function _fechRealtimeInit() {
  if (!window.supabaseClient || !window.currentUser || _fechChannel) return;
  const handle = (payload, tipo) => {
    const row = tipo === 'DELETE' ? payload.old : payload.new;
    if (!row?.chave) return;
    const set = new Set(state.sapFechamentoOverrides || []);
    if (tipo === 'DELETE') set.delete(row.chave); else set.add(row.chave);
    state.sapFechamentoOverrides = [...set];
    invalidateFechOverrideCache();
    if (typeof updateDashboard === 'function') updateDashboard();
    if (typeof renderModule === 'function' && document.getElementById('page-sap')?.classList.contains('active')) renderModule('sap');
    if (typeof _fechMgrRender === 'function' && document.getElementById('fech-manager-overlay')?.classList.contains('open')) _fechMgrRender();
  };
  _fechChannel = window.supabaseClient
    .channel('sap_fechamento_overrides_realtime')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sap_fechamento_overrides' }, (p) => handle(p, 'INSERT'))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sap_fechamento_overrides' }, (p) => handle(p, 'UPDATE'))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'sap_fechamento_overrides' }, (p) => handle(p, 'DELETE'))
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('[Fechamento SAP] Canal Realtime com problema:', status);
    });
}
function _fechRealtimeStop() {
  if (_fechChannel && window.supabaseClient) window.supabaseClient.removeChannel(_fechChannel);
  _fechChannel = null;
}

// ── Desbloqueio manual da trava de Inventário (11/08) ────────────────────
// Tabela própria (sap_fech_inv_unlock_overrides), separada de
// sap_fechamento_overrides: são conceitos independentes — "considerar/
// desconsiderar" (o override de cima) só importa quando a linha NÃO está
// travada; "desbloquear/bloquear" (aqui) decide se a trava do Inventário
// se aplica àquela linha. desbloquear=true: chave entra no Set (trava
// deixa de valer, linha volta ao comportamento padrão de qualquer
// candidato Y11/Y12). desbloquear=false ("Bloquear"): chave sai do Set
// (trava do Inventário volta a valer, se ainda houver Documento SAP
// justificado — ver isSapDocJustificadoInventario).
function setSapFechInvLockOverrideEmLote(chaves, desbloquear) {
  if (!Array.isArray(chaves) || !chaves.length) return;
  // Mesma guarda de setSapFechOverrideEmLote — ferramenta GLOBAL, só ADM.
  if (window.currentUser?.role !== 'admin') {
    toast('Somente o administrador pode alterar o bloqueio do Inventário.', 'error');
    return;
  }
  const _travadas = chaves.filter(_periodoFechadoDaChaveSapFech);
  if (_travadas.length) {
    periodoAvisarFechado(`alterar o bloqueio de ${_travadas.length} ajuste(s)`);
    chaves = chaves.filter(k => !_periodoFechadoDaChaveSapFech(k));
    if (!chaves.length) return;
  }
  const set = new Set(state.sapFechInvUnlockOverrides || []);
  chaves.forEach(k => { if (desbloquear) set.add(k); else set.delete(k); });
  state.sapFechInvUnlockOverrides = [...set];
  invalidateFechInvUnlockCache();
  if (typeof persist === 'function') persist({ semSap: true }); // só a lista de desbloqueios mudou

  if (!window.supabaseClient) return;
  // Mesmo padrão "global por chave" de setSapFechOverrideEmLote.
  if (desbloquear) {
    const rows = chaves.map(chave => ({ chave, user_id: window.currentUser.id }));
    window.supabaseClient.from('sap_fech_inv_unlock_overrides').upsert(rows, { onConflict: 'chave' })
      .then(({ error }) => { if (error) console.warn('[Supabase] Falha ao sincronizar desbloqueio de Inventário:', error); });
  } else {
    _supaDeleteInLotes(() => window.supabaseClient.from('sap_fech_inv_unlock_overrides').delete(), 'chave', chaves)
      .then(({ error }) => { if (error) console.warn('[Supabase] Falha ao remover desbloqueio de Inventário na nuvem:', error); });
  }
}

// Re-trava local (07/10): espelha na sessão atual o gatilho do banco
// trg_inv_just_relock_docs — Documento SAP adicionado numa justificativa
// do Inventário perde os desbloqueios manuais das suas linhas. Só estado
// local (vale pra analista também); quem apaga no banco é o gatilho.
function retravarDocsInventarioLocal(docs) {
  const alvo = new Set((docs || []).map(_fechImportNormDoc));
  if (!alvo.size) return;
  const antes = state.sapFechInvUnlockOverrides || [];
  // Desbloqueio de linha de mês fechado não re-trava (gatilho do banco
  // também pula essas chaves).
  const depois = antes.filter(chave => !alvo.has(_fechImportNormDoc(chave.split('||')[0])) || _periodoFechadoDaChaveSapFech(chave));
  if (depois.length === antes.length) return;
  state.sapFechInvUnlockOverrides = depois;
  invalidateFechInvUnlockCache();
  if (typeof persist === 'function') persist({ semSap: true });
}

async function syncSapFechInvUnlockOverridesFromSupabase() {
  try {
    // Mesmo padrão "o banco manda" de syncSapFechamentoOverridesFromSupabase.
    const todos = await fetchAllRows('sap_fech_inv_unlock_overrides', 'id, chave');
    state.sapFechInvUnlockOverrides = [...new Set(todos.map(r => r.chave))];
    invalidateFechInvUnlockCache();
  } catch (err) {
    console.warn('[Supabase] Falha ao buscar desbloqueios de Inventário — mantendo dados locais.', err);
  }
}

// ── Realtime (11/08) — mesmo padrão de _fechRealtimeInit/Stop, tabela própria.
let _fechInvUnlockChannel = null;
let _fechInvUnlockResyncTimer = null;
function _fechInvUnlockRealtimeInit() {
  if (!window.supabaseClient || !window.currentUser || _fechInvUnlockChannel) return;
  const rerender = () => {
    invalidateFechInvUnlockCache();
    if (typeof updateDashboard === 'function') updateDashboard();
    if (typeof renderModule === 'function' && document.getElementById('page-sap')?.classList.contains('active')) renderModule('sap');
    if (typeof _fechMgrRender === 'function' && document.getElementById('fech-manager-overlay')?.classList.contains('open')) _fechMgrRender();
  };
  const handle = (payload, tipo) => {
    const row = tipo === 'DELETE' ? payload.old : payload.new;
    if (!row?.chave) {
      // A tabela não tem REPLICA IDENTITY FULL: DELETE chega só com o id.
      // Relê a lista do banco (pequena) — 1 vez por rajada, já que o
      // gatilho de re-trava (inv_justificativas, 07/10) apaga várias linhas.
      if (tipo !== 'DELETE') return;
      clearTimeout(_fechInvUnlockResyncTimer);
      _fechInvUnlockResyncTimer = setTimeout(() => syncSapFechInvUnlockOverridesFromSupabase().then(rerender), 400);
      return;
    }
    const set = new Set(state.sapFechInvUnlockOverrides || []);
    if (tipo === 'DELETE') set.delete(row.chave); else set.add(row.chave);
    state.sapFechInvUnlockOverrides = [...set];
    rerender();
  };
  _fechInvUnlockChannel = window.supabaseClient
    .channel('sap_fech_inv_unlock_overrides_realtime')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sap_fech_inv_unlock_overrides' }, (p) => handle(p, 'INSERT'))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sap_fech_inv_unlock_overrides' }, (p) => handle(p, 'UPDATE'))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'sap_fech_inv_unlock_overrides' }, (p) => handle(p, 'DELETE'))
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('[Desbloqueio Inventário] Canal Realtime com problema:', status);
    });
}
function _fechInvUnlockRealtimeStop() {
  if (_fechInvUnlockChannel && window.supabaseClient) window.supabaseClient.removeChannel(_fechInvUnlockChannel);
  _fechInvUnlockChannel = null;
}

// ═══════════════════════════════════════════════════════════
// FECHAMENTO DE PERÍODO (mensal) — trava TUDO o que tem data naquele mês:
// lançamentos/entradas/saídas/SAP (manual, importação, edição, exclusão,
// exclusão de importação, restauração), Custos SAP, justificativas do
// Inventário, ajustes sistêmicos e Ajustes de Fechamento Y11/Y12.
//
// Vale para TODOS, inclusive o ADM (decisão do Hugo, 09/10/2026): mudar algo
// de um mês fechado = ADM reabre (com motivo), corrige e fecha de novo — o
// que gera uma nova fotografia do Dashboard Gerencial (dashboard.js,
// dgFotografia*). Anotações (ocorrências, comentários de variação, conclusão
// de DAI no SAP) continuam livres.
//
// Na nuvem a garantia é a RLS (migração periodo_fechado_trava_total);
// SAP/Saídas/Entradas importados só existem no IndexedDB de cada um, então
// para eles as guardas DAQUI são a trava de verdade.
// ═══════════════════════════════════════════════════════════
async function syncPeriodoFechamentosFromSupabase() {
  try {
    const { data, error } = await window.supabaseClient
      .from('periodo_fechamentos').select('ano, mes, fechado');
    if (error) throw error;
    state.periodoFechamentos = [...new Set(
      (data || []).filter(r => r.fechado).map(r => `${r.ano}-${String(r.mes).padStart(2, '0')}`)
    )];
  } catch (err) {
    console.warn('[Supabase] Falha ao buscar fechamentos de período — mantendo dados locais.', err);
  }
}

function isPeriodoFechado(ano, mes) {
  return (state.periodoFechamentos || []).includes(`${ano}-${String(mes).padStart(2, '0')}`);
}
// dataBr no formato 'DD/MM/YYYY' — mesmo parsing usado nas policies de RLS
function isPeriodoFechadoDataBr(dataBr) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dataBr || ''));
  return m ? isPeriodoFechado(m[3], m[2]) : false;
}

// 'AAAA-MM' do mês a que o registro pertence — mesma escolha de campo-data
// das policies de RLS de cada tabela. null = sem data reconhecível (não trava,
// igual ao banco). Módulos = chaves de state (custosSap usa ano/mes do próprio
// registro, não uma data).
function _periodoMesDoRegistro(module, rec) {
  if (!rec) return null;
  let dataBr;
  switch (module) {
    case 'lancamentos': dataBr = rec.dtLanc; break;
    // Entradas/Saídas ficam FORA da trava de fechamento (decisão de
    // 18/11/2026): null = "sem mês" → nenhuma guarda bloqueia. O Gerencial
    // de mês fechado segue intacto porque lê só a fotografia.
    case 'entradas':
    case 'saidas':      return null;
    case 'sap':         dataBr = rec.dtLanc || rec.dtDoc; break;
    case 'custosSap': {
      const a = Number(String(rec.ano ?? '').trim()), m = Number(String(rec.mes ?? '').trim());
      return (a >= 1000 && m >= 1 && m <= 12) ? `${a}-${String(m).padStart(2, '0')}` : null;
    }
    default: return null;
  }
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dataBr || ''));
  return m ? `${m[3]}-${m[2]}` : null;
}

// Usada em TODO ponto de escrita local (criar/editar/excluir/importar/
// restaurar) pra bloquear ANTES de mexer no estado — sem exceção pro ADM.
function _periodoFechadoDoRegistro(module, rec) {
  const k = _periodoMesDoRegistro(module, rec);
  return !!k && (state.periodoFechamentos || []).includes(k);
}

function _periodoRotulo(chave) {
  const [a, m] = String(chave).split('-');
  return `${m}/${a}`;
}

// Separa uma lista em registros de mês aberto (livres) e fechado
// (bloqueados). meses = rótulos 'MM/AAAA' dos meses fechados atingidos.
function periodoSepararFechados(module, recs) {
  const fechados = new Set(state.periodoFechamentos || []);
  if (!fechados.size) return { livres: recs || [], bloqueados: [], meses: [] };
  const livres = [], bloqueados = [], meses = new Set();
  (recs || []).forEach(r => {
    const k = _periodoMesDoRegistro(module, r);
    if (k && fechados.has(k)) { bloqueados.push(r); meses.add(k); }
    else livres.push(r);
  });
  return { livres, bloqueados, meses: [...meses].sort().map(_periodoRotulo) };
}

function periodoAvisarFechado(acao, meses) {
  const quais = meses && meses.length ? ` (${meses.join(', ')})` : '';
  toast(`Período fechado${quais} — não é possível ${acao}. Para alterar, o ADM precisa reabrir o mês.`, 'error');
}

// Restauração/limpeza local não podem mudar mês fechado: os registros de mês
// fechado que ESTE dispositivo já tem ficam exatamente como estão; a cópia que
// chega só entra nos meses abertos — ou num mês fechado do qual este
// dispositivo não tem nenhum registro (recuperação de base perdida, que é o
// motivo de existir restauração).
function periodoPreservarFechados(module, atual, novo) {
  const fechados = new Set(state.periodoFechamentos || []);
  if (!fechados.size) return novo;
  const manter = [], mesesComLocal = new Set();
  (atual || []).forEach(r => {
    const k = _periodoMesDoRegistro(module, r);
    if (k && fechados.has(k)) { manter.push(r); mesesComLocal.add(k); }
  });
  if (!manter.length) return novo;
  const entra = (novo || []).filter(r => !mesesComLocal.has(_periodoMesDoRegistro(module, r)));
  return [...entra, ...manter];
}

// Chave de override de Ajuste de Fechamento (getSapFechKey) → registro
// "mínimo" com dtLanc, pra reusar _periodoFechadoDoRegistro('sap', …). Mesmo
// split_part(chave, '||', 6) das policies de RLS dessas tabelas.
function _periodoFechadoDaChaveSapFech(chave) {
  return _periodoFechadoDoRegistro('sap', { dtLanc: String(chave || '').split('||')[5] || '' });
}

// Chave de justificativa do Inventário ('AAAA-MM|…') — mesmo prefixo das
// policies de inv_justificativas (_periodo_fechado_key_prefixo).
function _periodoFechadoDaChaveInv(k) {
  const m = /^(\d{4})-(\d{2})\|/.exec(String(k || ''));
  return !!m && isPeriodoFechado(m[1], m[2]);
}

async function periodoFecharMes(ano, mes) {
  const { error } = await window.supabaseClient.from('periodo_fechamentos')
    .upsert({ ano, mes, fechado: true, fechado_por: window.currentUser.id, fechado_em: new Date().toISOString() }, { onConflict: 'ano,mes' });
  if (error) { toast('Falha ao fechar o período: ' + error.message, 'error'); return false; }
  await syncPeriodoFechamentosFromSupabase();
  toast(`Período ${String(mes).padStart(2, '0')}/${ano} fechado.`, 'success');
  return true;
}

// Reabrir exige motivo — o banco recusa sem ele (gatilho
// _periodo_fechamento_guarda), registra em periodo_fechamento_log e tira a
// fotografia do mês de vigência.
async function periodoReabrirMes(ano, mes, motivo) {
  motivo = String(motivo || '').trim();
  if (!motivo) { toast('Informe o motivo da reabertura.', 'error'); return false; }
  const { error } = await window.supabaseClient.from('periodo_fechamentos')
    .update({ fechado: false, reaberto_por: window.currentUser.id, reaberto_em: new Date().toISOString(), motivo_reabertura: motivo })
    .eq('ano', ano).eq('mes', mes);
  if (error) { toast('Falha ao reabrir o período: ' + error.message, 'error'); return false; }
  await syncPeriodoFechamentosFromSupabase();
  if (typeof dgFotografiaDescartarCache === 'function') dgFotografiaDescartarCache(ano, mes);
  toast(`Período ${String(mes).padStart(2, '0')}/${ano} reaberto.`, 'success');
  return true;
}

let _periodoFechChannel = null;
function _periodoFechRealtimeInit() {
  if (!window.supabaseClient || !window.currentUser || _periodoFechChannel) return;
  const handle = async () => {
    await syncPeriodoFechamentosFromSupabase();
    if (typeof renderAll === 'function') renderAll();
    if (typeof _adminPeriodoFechRender === 'function' && document.getElementById('admin-section-fechamento')?.style.display !== 'none') _adminPeriodoFechRender();
  };
  _periodoFechChannel = window.supabaseClient
    .channel('periodo_fechamentos_realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'periodo_fechamentos' }, handle)
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') console.warn('[Fechamento de Período] Canal Realtime com problema:', status);
    });
}
function _periodoFechRealtimeStop() {
  if (_periodoFechChannel && window.supabaseClient) window.supabaseClient.removeChannel(_periodoFechChannel);
  _periodoFechChannel = null;
}

// ═══════════════════════════════════════════════════════════
// MODAL: GERENCIAR AJUSTES DE FECHAMENTO MENSAL (Y11/Y12)
// ═══════════════════════════════════════════════════════════
// Ferramenta de gestão GLOBAL (não escopada a central/período) dos Ajustes
// de Fechamento detectados em todo o state.sap — agrupados por mês, com
// seleção em massa/individual e filtro por coluna. Aberta pelo botão
// "Fechamento" da página Movimentações SAP (ver abrirFechManager). Toda a
// decisão de incluir/desconsiderar acontece aqui — a tabela SAP em si só
// mostra o destaque visual passivo (linha + badge), sem interação.
//
// O filtro por coluna replica visualmente o "COLUMN FILTER ENGINE" usado
// no resto do sistema (mesmas classes .cf-popover/.cf-row/.cf-list etc,
// reaproveitando buildColFilterHTML), mas com estado e wiring PRÓPRIOS
// (_fechMgrColFilters, _fechMgrPopover...) — não usa colFilters[module]
// nem _cfPopover porque este modal não é um "módulo" da paginação genérica
// (pages/renderModuleByName), e sim uma lista computada (candidatos Y11/Y12
// de todo o SAP), então integrá-lo ao motor genérico exigiria alterar
// funções centrais usadas por todas as outras tabelas — risco desnecessário
// para uma tela com volume de dados tipicamente pequeno (dezenas/centenas
// de registros por mês, nunca a escala de 600k do SAP completo).

const _fechMgrColFilters   = {};        // { colIdx: Set<string valor normalizado> }
const _fechMgrSelecionados = new Set(); // Set<chave (getSapFechKey)>
let _fechMgrPopover     = null;
let _fechMgrPopColIdx   = null;
// Seleções acumuladas na sessão atual do popover — independente do que está
// visível na lista filtrada pela busca (ver _cfPendingChecked, mesmo padrão).
let _fechMgrPendingChecked = new Set();
let _fechMgrPage        = 0;    // página atual (0-based) — evita renderizar milhares de linhas de uma vez
let _fechMgrLastFiltrados = [];  // cache do resultado filtrado+ordenado do último render — reaproveitado
                                  // pra não recalcular tudo de novo a cada clique de checkbox individual

// Índice da coluna (na <thead> do modal) → campo do registro. null = sem
// filtro discreto nessa coluna (checkbox, Peso e Custo Total são valores
// contínuos — não fazem sentido como lista de valores únicos, mesmo padrão
// já usado nas colunas de valor das outras tabelas do sistema).
const _FECHMGR_COLS = [null, 'usuario', 'movimento', 'central', 'deposito', 'material', 'pedido', 'documento', 'dtLanc', 'dtReg', null, null, '_statusLabel'];

// Cache dos registros SAP BRUTOS que batem no padrão de fechamento — a
// varredura de isSapFechamentoPattern acontece sobre TODO o state.sap
// (600k+ registros), então é recalculada uma única vez por abertura do
// modal (ver abrirFechManager, que zera este cache) em vez de a cada
// clique num filtro de coluna. O que muda a cada render (status
// desconsiderado/incluído) é barato de recalcular por registro.
let _fechMgrCandidatosRawCache = null;

// Todos os candidatos de TODO o state.sap (não filtrado por período/central
// — é uma ferramenta de gestão global), já enriquecidos com os campos
// computados usados pela tabela/filtros do modal.
//
// Otimização: como _fechMgrCandidatosRawCache já contém SÓ registros que
// bateram isSapFechamentoPattern, não precisamos checar de novo aqui — só
// precisamos saber se cada um está no Set de overrides (desconsiderado
// manualmente). Chamar isSapExcluidoPorFechamento(r) de novo repetiria o
// isSapFechamentoPattern (já sabido) E getSapFechKey (já calculado abaixo)
// à toa — em 3-4 mil registros isso soma bastante trabalho redundante toda
// vez que o modal renderiza.
function _fechMgrGetTodosCandidatos() {
  if (!_fechMgrCandidatosRawCache) {
    _fechMgrCandidatosRawCache = (state.sap || []).filter(isSapFechamentoPattern);
  }
  const overrideSet = _getFechOverrideSet();
  const unlockSet = _getFechInvUnlockSet();
  const invDocMap = _getInvJustDocSet(); // sem cache, de propósito — ver _getInvJustDocSet
  return _fechMgrCandidatosRawCache.map(r => {
    const chave = getSapFechKey(r);
    // Documento justificado no Inventário é a trava BASE — mas o ADM pode
    // desbloquear cada LINHA manualmente (11/08, ver
    // setSapFechInvLockOverrideEmLote); a trava efetiva só vale enquanto a
    // linha não tiver sido desbloqueada (mesma regra de
    // isSapDocJustificadoInventario, reaplicada aqui pra exibir o motivo
    // certo em vez de só o resultado).
    const docNorm = _fechImportNormDoc(r.documento);
    const travadoBaseInventario = invDocMap.has(docNorm);
    const desbloqueadoManualmente = travadoBaseInventario && unlockSet.has(chave);
    const travadoPorInventario = travadoBaseInventario && !desbloqueadoManualmente;
    const excluido = travadoPorInventario ? true : overrideSet.has(chave);
    let statusLabel;
    if (travadoPorInventario)        statusLabel = 'Justificado no Inventário';
    else if (desbloqueadoManualmente) statusLabel = 'Desbloqueado manualmente (Inventário)';
    else if (excluido)                statusLabel = 'Desconsiderado manualmente';
    else                              statusLabel = 'Incluído';
    return {
      ...r,
      _chave: chave,
      _statusLabel: statusLabel,
      _statusExcluido: excluido,
      // Valores crus pro diagnóstico no tooltip do cadeado — mostra lado a
      // lado o que veio do SAP e o que está salvo no Inventário, mesmo que
      // pareçam "iguais" a olho nu (ajuda a pegar espaço/zero à esquerda
      // escondido, formatação diferente, etc.).
      _travadoDocSap: r.documento,
      _travadoDocInvOriginal: invDocMap.get(docNorm) || '',
      _travadoPorInventario: travadoPorInventario,
      // Trava BASE (antes de considerar desbloqueio manual) e flag de
      // desbloqueio — usados pra decidir quando Desbloquear/Bloquear fazem
      // sentido numa linha (ver _fechMgrAplicarDesbloqueio).
      _travadoBaseInventario: travadoBaseInventario,
      _desbloqueadoManualmente: desbloqueadoManualmente
    };
  });
}

// Aplica os filtros de coluna ativos sobre a lista de candidatos.
function _fechMgrAplicarFiltros(lista, { excludeColIdx = null } = {}) {
  const entries = Object.entries(_fechMgrColFilters).filter(([, s]) => s && s.size > 0);
  if (!entries.length) return lista;
  return lista.filter(r => {
    for (const [colIdx, activeSet] of entries) {
      if (excludeColIdx !== null && Number(colIdx) === Number(excludeColIdx)) continue;
      const field = _FECHMGR_COLS[Number(colIdx)];
      if (!field) continue;
      const cellVal = normalizeText(String(r[field] ?? '—'));
      if (!activeSet.has(cellVal)) return false;
    }
    return true;
  });
}

// Valores únicos disponíveis para o dropdown de uma coluna — respeita os
// DEMAIS filtros ativos (estilo Excel: a lista de opções reflete o que
// ainda é alcançável), exceto o da própria coluna.
function _fechMgrGetColUniqueValues(colIdx) {
  const field = _FECHMGR_COLS[colIdx];
  if (!field) return [];
  const base = _fechMgrAplicarFiltros(_fechMgrGetTodosCandidatos(), { excludeColIdx: colIdx });
  const set = new Set();
  base.forEach(r => set.add(normalizeText(String(r[field] ?? '—'))));
  return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function abrirFechManager() {
  const overlay = document.getElementById('fech-manager-overlay');
  if (!overlay) return;
  _fechMgrSelecionados.clear();
  _fechMgrPage = 0;
  _fechMgrCandidatosRawCache = null; // força reler o state.sap atual
  Object.keys(_fechMgrColFilters).forEach(k => delete _fechMgrColFilters[k]);
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  _fechMgrInjectColFilterButtons();
  _fechMgrRender();
}
window.abrirFechManager = abrirFechManager;

function fecharFechManager() {
  _fechMgrClosePopover();
  const overlay = document.getElementById('fech-manager-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}
window.fecharFechManager = fecharFechManager;

function _fechMgrRender() {
  const tbody = document.getElementById('fechmgr-tbody');
  const cardsEl = document.getElementById('fechmgr-cards');
  const subEl = document.getElementById('fechmgr-sub');
  if (!tbody) return;

  const todos = _fechMgrGetTodosCandidatos();
  const filtrados = _fechMgrAplicarFiltros(todos);

  // Resumo em cards agora reflete o FILTRO ATUAL da tabela (não mais
  // sempre o total geral) — pedido explícito: os KPIs devem responder
  // aos filtros de coluna aplicados, servindo como um "subtotal" do que
  // está sendo exibido. Sem filtro ativo, filtrados === todos e o
  // comportamento não muda.
  // Peso/Custo somam TODOS os registros filtrados, independente do status
  // (desconsiderado ou incluído) — só as contagens abaixo (Desconsiderados/
  // Incluídos) continuam segmentadas por status, já que é essa a razão de
  // existir delas.
  const desconsiderados = filtrados.filter(r => r._statusExcluido);
  const incluidos = filtrados.filter(r => !r._statusExcluido);
  const travadosPorInventario = filtrados.filter(r => r._travadoPorInventario).length;
  const { peso: pesoFiltro, custo: custoFiltro } = somarPesoCustoSap(filtrados);
  const filtroAtivo = filtrados.length !== todos.length;

  if (subEl) {
    subEl.textContent = filtroAtivo
      ? `${todos.length} registro(s) detectado(s) — exibindo ${filtrados.length} com o filtro atual`
      : `${todos.length} registro(s) detectado(s) em todo o histórico`;
  }

  // Resumo em cards — mesmo componente visual usado no Inventário/Dashboard
  // (.inv-kpi-card), pra manter consistência com o resto do sistema.
  if (cardsEl) {
    cardsEl.innerHTML = `
      <div class="inv-kpi-card">
        <div class="inv-kpi-icon" style="background:var(--purple-bg);color:var(--purple)"><i class="ti ti-calendar-check"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">Desconsiderados</div>
          <div class="inv-kpi-value">${desconsiderados.length}</div>
          <div class="inv-kpi-unit">${filtroAtivo ? `de ${filtrados.length} exibido(s) no filtro` : `de ${todos.length} detectado(s)`}${travadosPorInventario ? ` · ${travadosPorInventario} via Inventário` : ''}</div>
        </div>
      </div>
      <div class="inv-kpi-card">
        <div class="inv-kpi-icon" style="background:var(--bg3);color:var(--text2)"><i class="ti ti-scale"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">Peso total filtrado</div>
          <div class="inv-kpi-value">${fmtKg(pesoFiltro)}</div>
          <div class="inv-kpi-unit">kg, soma bruta — considerados + desconsiderados</div>
        </div>
      </div>
      <div class="inv-kpi-card">
        <div class="inv-kpi-icon" style="background:var(--bg3);color:var(--text2)"><i class="ti ti-currency-dollar"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">Custo total filtrado</div>
          <div class="inv-kpi-value">${money(custoFiltro)}</div>
          <div class="inv-kpi-unit">custo total — considerados + desconsiderados</div>
        </div>
      </div>
      <div class="inv-kpi-card">
        <div class="inv-kpi-icon" style="background:var(--accent-dim);color:var(--accent)"><i class="ti ti-hand-click"></i></div>
        <div class="inv-kpi-body">
          <div class="inv-kpi-label">Incluídos</div>
          <div class="inv-kpi-value">${incluidos.length}</div>
          <div class="inv-kpi-unit">considerados no cálculo (padrão)</div>
        </div>
      </div>`;
  }

  // Ordena uma vez e guarda em cache — reaproveitado por _fechMgrAtualizarBarraLote
  // e pela navegação de página, pra não repetir filtro+sort a cada clique.
  const ordenados = filtrados.slice().sort((a, b) => dateCmp(parseDate(b.dtLanc) || new Date(0), parseDate(a.dtLanc) || new Date(0)));
  _fechMgrLastFiltrados = ordenados;

  if (!ordenados.length) {
    tbody.innerHTML = `<tr><td colspan="13"><div class="empty-state"><i class="ti ti-calendar-check"></i><p>${todos.length ? 'Nenhum registro corresponde ao filtro.' : 'Nenhum Ajuste de Fechamento Mensal detectado.'}</p></div></td></tr>`;
    _fechMgrRenderPaginacao(0, 0);
    _fechMgrAtualizarBarraLote();
    _fechMgrUpdateColFilterIcons();
    return;
  }

  // ── Paginação: só monta o HTML da página atual, não da lista inteira —
  // é o que evita travar a UI com milhares de linhas de uma vez. ──────────
  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / PAGE_SIZE));
  _fechMgrPage = Math.min(Math.max(0, _fechMgrPage), totalPaginas - 1);
  const inicio = _fechMgrPage * PAGE_SIZE;
  const pagina = ordenados.slice(inicio, inicio + PAGE_SIZE);

  tbody.innerHTML = pagina.map(r => {
    const neg = num(r.peso) < 0;
    const custoLinha = num(r.valorTotal) !== 0 ? num(r.valorTotal) : (num(r.custoUnit) * Math.abs(num(r.peso)));
    const checked = _fechMgrSelecionados.has(r._chave);
    // Status como indicador compacto (bolinha colorida + tooltip) em vez de
    // badge de texto — libera espaço horizontal pra material/valores, que
    // são as colunas que realmente importam pra decisão. Cadeado fechado
    // (teal) tem prioridade sobre os outros — trava real enquanto não
    // desbloqueada aqui. Cadeado aberto (11/08) marca quem foi desbloqueado
    // manualmente e voltou ao comportamento padrão (Incluído/Desconsiderado).
    const statusDot = r._travadoPorInventario
      ? `<i class="ti ti-lock fechmgr-status-icon fechmgr-status-icon--travado" title="Travado — Documento SAP desta linha: '${escapeHtml(r._travadoDocSap)}'. Encontrado na justificativa do Inventário como: '${escapeHtml(r._travadoDocInvOriginal)}'. Selecione e use &quot;Desbloquear (Inventário)&quot; pra liberar, ou remova esse documento da lista Documento SAP naquela justificativa."></i>`
      : r._desbloqueadoManualmente
        ? `<i class="ti ti-lock-open fechmgr-status-icon fechmgr-status-icon--desbloqueado" title="Desbloqueado manualmente da trava do Inventário (Documento SAP: '${escapeHtml(r._travadoDocSap)}'). Volta ao comportamento padrão: ${r._statusExcluido ? 'Desconsiderado manualmente' : 'Incluído no cálculo'}. Use &quot;Bloquear (Inventário)&quot; pra travar de novo."></i>`
        : r._statusExcluido
          ? `<i class="ti ti-circle-x fechmgr-status-icon fechmgr-status-icon--desc" title="Desconsiderado manualmente do cálculo de variação"></i>`
          : `<i class="ti ti-circle-check fechmgr-status-icon fechmgr-status-icon--inc" title="Incluído no cálculo (padrão)"></i>`;
    // Escapa uma vez e reaproveita no title + conteúdo visível — antes só o
    // title era escapado; o texto exibido ia direto sem escapeHtml, então
    // um material/usuário/documento com "<", ">" ou "&" (comum em specs
    // técnicas, ex: "Ø<25mm") quebrava o HTML da linha.
    const usuarioSafe   = escapeHtml(r.usuario || '—');
    const movimentoSafe = escapeHtml(r.movimento || '—');
    const centralSafe   = escapeHtml(r.central || '—');
    const depositoSafe  = escapeHtml(r.deposito || '—');
    const materialSafe  = escapeHtml(r.material || r.materialOriginal || '—');
    const pedidoSafe    = escapeHtml(r.pedido || '—');
    const documentoSafe = escapeHtml(r.documento || '—');
    const dtLancSafe    = escapeHtml(r.dtLanc || '—');
    const dtRegSafe     = escapeHtml(r.dtReg || '—');
    const rowClass = r._travadoPorInventario ? 'fechmgr-row-travado' : (r._statusExcluido ? '' : 'fechmgr-row-incluido');
    // Checkbox sempre habilitado (11/08) — mesmo travada, a linha pode ser
    // selecionada pra "Desbloquear (Inventário)"; Considerar/Desconsiderar
    // ignoram linhas travadas (ver _fechMgrAplicarLote).
    const checkboxHtml = `<input type="checkbox" ${checked ? 'checked' : ''} onchange="_fechMgrToggleSelecao('${r._chave.replace(/'/g,"\\'")}', this.checked)">`;
    return `
    <tr class="${rowClass}">
      <td class="th-checkbox">${checkboxHtml}</td>
      <td class="td-mono" title="${usuarioSafe}">${usuarioSafe}</td>
      <td class="td-mono" style="color:${neg ? '#ef4444' : '#22c55e'};font-weight:600" title="${movimentoSafe}">${movimentoSafe}</td>
      <td class="td-mono" title="${centralSafe}">${centralSafe}</td>
      <td class="td-muted" title="${depositoSafe}">${depositoSafe}</td>
      <td class="td-mono fechmgr-td-material" title="${materialSafe}">${materialSafe}</td>
      <td class="td-mono" title="${pedidoSafe}">${pedidoSafe}</td>
      <td class="td-mono" title="${documentoSafe}">${documentoSafe}</td>
      <td class="td-muted" title="${dtLancSafe}">${dtLancSafe}</td>
      <td class="td-muted" title="${dtRegSafe}">${dtRegSafe}</td>
      <td class="td-mono" style="text-align:right">${fmtKg(num(r.peso))}</td>
      <td class="td-mono" style="text-align:right">${money(custoLinha)}</td>
      <td style="text-align:center">${statusDot}</td>
    </tr>`;
  }).join('');

  _fechMgrRenderPaginacao(ordenados.length, totalPaginas);
  _fechMgrAtualizarBarraLote();
  _fechMgrUpdateColFilterIcons();
}

function _fechMgrRenderPaginacao(total, totalPaginas) {
  const infoEl = document.getElementById('fechmgr-page-info');
  if (infoEl) {
    if (!total) {
      infoEl.textContent = '0 registros';
    } else {
      const inicio = _fechMgrPage * PAGE_SIZE + 1;
      const fim = Math.min((_fechMgrPage + 1) * PAGE_SIZE, total);
      infoEl.textContent = `${inicio}-${fim} de ${total} registro(s) (pág. ${_fechMgrPage + 1}/${totalPaginas})`;
    }
  }
}

function _fechMgrIrParaPagina(p) {
  _fechMgrPage = Math.max(0, p);
  _fechMgrRender();
}
window._fechMgrIrParaPagina = _fechMgrIrParaPagina;

function _fechMgrPaginaAnterior() {
  _fechMgrPage = Math.max(0, _fechMgrPage - 1);
  _fechMgrRender();
}
window._fechMgrPaginaAnterior = _fechMgrPaginaAnterior;

function _fechMgrProximaPagina() {
  const totalPaginas = Math.max(1, Math.ceil(_fechMgrLastFiltrados.length / PAGE_SIZE));
  _fechMgrPage = Math.min(totalPaginas - 1, _fechMgrPage + 1);
  _fechMgrRender();
}
window._fechMgrProximaPagina = _fechMgrProximaPagina;

function _fechMgrIrParaUltima() {
  _fechMgrPage = Math.max(0, Math.ceil(_fechMgrLastFiltrados.length / PAGE_SIZE) - 1);
  _fechMgrRender();
}
window._fechMgrIrParaUltima = _fechMgrIrParaUltima;

function _fechMgrToggleSelecao(chave, checked) {
  if (checked) _fechMgrSelecionados.add(chave);
  else _fechMgrSelecionados.delete(chave);
  _fechMgrAtualizarBarraLote();
}
window._fechMgrToggleSelecao = _fechMgrToggleSelecao;

// Seleciona/deseleciona os registros da PÁGINA ATUAL (checkbox no cabeçalho
// da tabela) — usa o cache _fechMgrLastFiltrados, sem recalcular filtro.
function _fechMgrToggleSelecionarTudo(checked) {
  const inicio = _fechMgrPage * PAGE_SIZE;
  const pagina = _fechMgrLastFiltrados.slice(inicio, inicio + PAGE_SIZE);
  // Checkbox nunca é desabilitado (11/08) — linhas travadas também entram
  // na seleção, pra permitir "Desbloquear (Inventário)" em lote.
  pagina.forEach(r => {
    if (checked) _fechMgrSelecionados.add(r._chave);
    else _fechMgrSelecionados.delete(r._chave);
  });
  _fechMgrAtualizarBarraLote();
  // Só precisa re-renderizar as linhas (os checkboxes) — reaproveita a
  // mesma página já calculada, sem refazer filtro/paginação do zero.
  document.querySelectorAll('#fechmgr-tbody input[type="checkbox"]').forEach((cb, i) => {
    if (pagina[i]) cb.checked = _fechMgrSelecionados.has(pagina[i]._chave);
  });
}
window._fechMgrToggleSelecionarTudo = _fechMgrToggleSelecionarTudo;

function _fechMgrAtualizarBarraLote() {
  const bar = document.getElementById('fechmgr-lote-bar');
  const countEl = document.getElementById('fechmgr-lote-count');
  const checkAllEl = document.getElementById('fechmgr-check-all');
  const n = _fechMgrSelecionados.size;
  if (bar) bar.style.display = n > 0 ? 'flex' : 'none';
  if (countEl) countEl.textContent = n === 1 ? '1 registro selecionado' : `${n} registros selecionados`;

  // Reaproveita o cache da última renderização (não recalcula o filtro
  // inteiro só pra saber o estado do checkbox "selecionar tudo").
  const inicio = _fechMgrPage * PAGE_SIZE;
  const pagina = _fechMgrLastFiltrados.slice(inicio, inicio + PAGE_SIZE);
  // Todas as linhas são selecionáveis (11/08, inclusive travadas — ver
  // _fechMgrToggleSelecionarTudo).
  const todosPaginaSelecionados = pagina.length > 0 && pagina.every(r => _fechMgrSelecionados.has(r._chave));
  if (checkAllEl) {
    checkAllEl.checked = todosPaginaSelecionados;
    checkAllEl.indeterminate = !todosPaginaSelecionados && pagina.some(r => _fechMgrSelecionados.has(r._chave));
  }

  // ── Banner "selecionar todos os N filtrados" (padrão Gmail) ────────────
  // Só aparece quando a página inteira já está marcada E ainda existe mais
  // registro no filtro atual do que o já selecionado — senão não haveria
  // nada a mais pra oferecer.
  const banner = document.getElementById('fechmgr-selectall-banner');
  if (banner) {
    const totalFiltrado = _fechMgrLastFiltrados.length;
    const mostrar = todosPaginaSelecionados && n < totalFiltrado;
    banner.style.display = mostrar ? 'flex' : 'none';
    if (mostrar) {
      banner.innerHTML = `
        <span><i class="ti ti-info-circle"></i> Todos os ${pagina.length} registros desta página estão selecionados.</span>
        <button type="button" class="fechmgr-selectall-link" onclick="_fechMgrSelecionarTodosFiltrados()">Selecionar todos os ${totalFiltrado.toLocaleString('pt-BR')} que batem no filtro atual</button>
      `;
    }
  }
}

// Marca TODOS os registros que batem no filtro atual (não só a página
// visível) — ação deliberada de 2º clique (banner só aparece depois que a
// página inteira já foi selecionada), evitando selecionar milhares de
// registros sem querer.
function _fechMgrSelecionarTodosFiltrados() {
  _fechMgrLastFiltrados.forEach(r => { _fechMgrSelecionados.add(r._chave); });
  _fechMgrAtualizarBarraLote();
  document.querySelectorAll('#fechmgr-tbody input[type="checkbox"]').forEach(cb => { cb.checked = true; });
  toast(`${_fechMgrSelecionados.size.toLocaleString('pt-BR')} registro(s) selecionado(s).`);
}
window._fechMgrSelecionarTodosFiltrados = _fechMgrSelecionarTodosFiltrados;

function _fechMgrAplicarLote(incluir) {
  if (!_fechMgrSelecionados.size) return;
  // Linha com cadeado (travada pelo Inventário) não aceita Considerar/
  // Desconsiderar — só "Desbloquear (Inventário)". Antes o override era
  // gravado mesmo assim e passava a valer, escondido, quando a linha fosse
  // desbloqueada. Usa todos os candidatos (não só o filtro atual) pra
  // nunca deixar passar uma chave selecionada fora do filtro.
  const travadas = new Set(_fechMgrGetTodosCandidatos().filter(r => r._travadoPorInventario).map(r => r._chave));
  const selecionadas = [..._fechMgrSelecionados];
  const chaves = selecionadas.filter(chave => !travadas.has(chave));
  const ignorados = selecionadas.length - chaves.length;
  if (!chaves.length) {
    toast('Os registros selecionados estão travados pelo Inventário (cadeado). Use "Desbloquear (Inventário)" antes de considerar/desconsiderar.', 'error');
    return;
  }
  // Confirmação extra pra lotes grandes — "selecionar tudo o que bate no
  // filtro" tornou possível marcar milhares de registros em 2 cliques, e
  // Considerar/Desconsiderar afeta o cálculo de estoque em TODO o sistema
  // (Dashboard, Analítico, Inventário, Trend, Assistente) — vale um
  // freio antes de aplicar em massa. Mesmo padrão de confirm() já usado
  // em outras ações destrutivas/grandes do sistema (ver restaurar backup).
  const LIMITE_CONFIRMACAO_LOTE = 200;
  if (chaves.length > LIMITE_CONFIRMACAO_LOTE) {
    const acao = incluir ? 'considerar' : 'desconsiderar';
    const msg = `Você está prestes a ${acao} ${chaves.length.toLocaleString('pt-BR')} registros no cálculo de estoque. Isso afeta Dashboard, Analítico, Inventário e Trend. Confirmar?`;
    if (!confirm(msg)) return;
  }
  setSapFechOverrideEmLote(chaves, incluir);
  _fechMgrSelecionados.clear();
  toast((incluir
    ? `${chaves.length} registro(s) considerado(s) no cálculo de estoque.`
    : `${chaves.length} registro(s) desconsiderado(s) do cálculo de estoque.`)
    + (ignorados ? ` ${ignorados} ignorado(s) — travado(s) pelo Inventário.` : ''));
  _fechMgrRender();
  // Recalcula qualquer análise já aberta pra refletir a mudança imediatamente
  if (typeof updateDashboard === 'function') updateDashboard();
  if (typeof renderModule === 'function' && document.getElementById('page-sap')?.classList.contains('active')) renderModule('sap');
}
window._fechMgrAplicarLote = _fechMgrAplicarLote;

// Desbloqueia/bloqueia a trava do Inventário nas linhas selecionadas —
// mecanismo independente de Considerar/Desconsiderar (ver
// setSapFechInvLockOverrideEmLote). Filtra a seleção pelas linhas onde a
// ação realmente se aplica: Desbloquear só faz sentido em quem está com a
// trava BASE do Inventário ativa (_travadoBaseInventario) e ainda não foi
// desbloqueado; Bloquear só em quem já foi desbloqueado manualmente —
// aplicar nas demais seria um no-op silencioso, então nem entram na chamada
// (e o usuário é avisado de quantas foram ignoradas).
function _fechMgrAplicarDesbloqueio(desbloquear) {
  if (!_fechMgrSelecionados.size) return;
  const porChave = new Map(_fechMgrLastFiltrados.map(r => [r._chave, r]));
  const selecionadas = [..._fechMgrSelecionados];
  const relevantes = selecionadas.filter(chave => {
    const r = porChave.get(chave);
    if (!r || !r._travadoBaseInventario) return false;
    return desbloquear ? !r._desbloqueadoManualmente : r._desbloqueadoManualmente;
  });
  if (!relevantes.length) {
    toast(desbloquear
      ? 'Nenhum dos registros selecionados está travado por justificativa do Inventário.'
      : 'Nenhum dos registros selecionados foi desbloqueado manualmente.', 'error');
    return;
  }
  // Mesmo freio de confirmação de _fechMgrAplicarLote pra lotes grandes.
  const LIMITE_CONFIRMACAO_LOTE = 200;
  if (relevantes.length > LIMITE_CONFIRMACAO_LOTE) {
    const acao = desbloquear ? 'desbloquear' : 'bloquear novamente';
    const msg = `Você está prestes a ${acao} ${relevantes.length.toLocaleString('pt-BR')} registros da trava do Inventário. Isso afeta Dashboard, Analítico, Inventário e Trend. Confirmar?`;
    if (!confirm(msg)) return;
  }
  setSapFechInvLockOverrideEmLote(relevantes, desbloquear);
  _fechMgrSelecionados.clear();
  const ignorados = selecionadas.length - relevantes.length;
  toast(
    (desbloquear
      ? `${relevantes.length} registro(s) desbloqueado(s) da trava do Inventário.`
      : `${relevantes.length} registro(s) bloqueado(s) novamente pela trava do Inventário.`)
    + (ignorados ? ` ${ignorados} ignorado(s) (ação não se aplicava).` : '')
  );
  _fechMgrRender();
  // Recalcula qualquer análise já aberta pra refletir a mudança imediatamente
  if (typeof updateDashboard === 'function') updateDashboard();
  if (typeof renderModule === 'function' && document.getElementById('page-sap')?.classList.contains('active')) renderModule('sap');
}
window._fechMgrAplicarDesbloqueio = _fechMgrAplicarDesbloqueio;

function _fechMgrLimparSelecao() {
  _fechMgrSelecionados.clear();
  _fechMgrRender();
}
window._fechMgrLimparSelecao = _fechMgrLimparSelecao;

// ═══════════════════════════════════════════════════════════
// MODAL: IMPORTAR DOCUMENTOS PARA DESCONSIDERAR (atalho em lote)
// ═══════════════════════════════════════════════════════════
// Atalho de entrada pro mecanismo de override JÁ EXISTENTE
// (setSapFechOverrideEmLote) — não é um mecanismo de exclusão novo/
// paralelo. O usuário cola uma lista de números de Documento SAP; o
// sistema casa cada um contra os candidatos Y11/Y12 já detectados
// (_fechMgrGetTodosCandidatos, mesmo universo do modal principal) e
// aplica "desconsiderar" (incluir=false) nos que baterem — único sentido
// suportado, por decisão explícita (não existe importação pra
// "considerar", já que considerar é o padrão). Pensado pra desconsiderar em
// massa uma lista de documentos conhecidos, sem precisar filtrar/selecionar
// linha a linha.

// Normaliza um número de documento pra comparação: trim + maiúsculas +
// remove zeros à esquerda — mesmo padrão de normNF/normOS
// (calcPendentesIntegracao, acima) — evita que "00123" colado no import
// não bata com um documento salvo como "123", ou vice-versa.
function _fechImportNormDoc(raw) {
  return String(raw || '').trim().toUpperCase().replace(/^0+/, '') || '0';
}

// Guarda o resultado da última pré-visualização — usado por _fechImportAplicar
// pra não precisar refazer o parsing/matching no momento de aplicar.
let _fechImportUltimoResultado = null;

function abrirFechImportModal() {
  const overlay = document.getElementById('fech-import-overlay');
  if (!overlay) return;
  const textarea = document.getElementById('fech-import-textarea');
  const resultEl = document.getElementById('fech-import-resultado');
  if (textarea) textarea.value = '';
  if (resultEl) resultEl.innerHTML = '';
  _fechImportUltimoResultado = null;
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  if (textarea) setTimeout(() => textarea.focus(), 50);
}
window.abrirFechImportModal = abrirFechImportModal;

function fecharFechImportModal() {
  const overlay = document.getElementById('fech-import-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}
window.fecharFechImportModal = fecharFechImportModal;

// Faz o parsing da lista colada + o matching contra os candidatos Y11/Y12
// já detectados, e mostra a pré-visualização — NÃO aplica nada ainda
// (aplicação só acontece em _fechImportAplicar, com confirmação se o lote
// afetado for grande).
function _fechImportPreVisualizar() {
  const textarea = document.getElementById('fech-import-textarea');
  const resultEl = document.getElementById('fech-import-resultado');
  if (!textarea || !resultEl) return;

  // Aceita colagem direta de uma coluna do Excel (quebra de linha) ou lista
  // separada por vírgula/ponto-e-vírgula/tab.
  const bruto = textarea.value.split(/[\r\n,;\t]+/).map(s => s.trim()).filter(Boolean);
  const docsUnicos = [...new Set(bruto.map(_fechImportNormDoc))];

  if (!docsUnicos.length) {
    resultEl.innerHTML = `<div class="fechimp-vazio"><i class="ti ti-info-circle"></i> Cole ao menos um número de documento.</div>`;
    _fechImportUltimoResultado = null;
    return;
  }

  // Candidatos Y11/Y12 já detectados — mesmo universo do modal principal
  // (_fechMgrGetTodosCandidatos já traz _statusExcluido e _chave prontos).
  const candidatos = _fechMgrGetTodosCandidatos();
  const porDocNorm = new Map(); // docNorm -> [candidatos]
  candidatos.forEach(r => {
    const key = _fechImportNormDoc(r.documento);
    if (!porDocNorm.has(key)) porDocNorm.set(key, []);
    porDocNorm.get(key).push(r);
  });

  const encontrados = [];      // registros que serão desconsiderados (hoje incluídos, o padrão)
  const jaDesconsiderado = []; // registros encontrados mas já desconsiderados manualmente (no-op)
  const naoEncontrados = [];   // documentos importados sem candidato correspondente (typo ou não é Y11/Y12)

  docsUnicos.forEach(doc => {
    const matches = porDocNorm.get(doc) || [];
    if (!matches.length) { naoEncontrados.push(doc); return; }
    matches.forEach(r => {
      if (r._statusExcluido) jaDesconsiderado.push(r);
      else encontrados.push(r);
    });
  });

  _fechImportUltimoResultado = { encontrados, jaDesconsiderado, naoEncontrados };

  const { peso, custo } = somarPesoCustoSap(encontrados);
  const docsAfetados = new Set(encontrados.map(r => _fechImportNormDoc(r.documento))).size;

  resultEl.innerHTML = `
    <div class="fechimp-resumo">
      <div class="fechimp-linha fechimp-ok">
        <i class="ti ti-circle-check"></i>
        <span><b>${encontrados.length}</b> registro(s) em <b>${docsAfetados}</b> documento(s) serão desconsiderados
        ${encontrados.length ? `— Peso: <b>${fmtKg(peso)}</b> · Custo: <b>${money(custo)}</b>` : ''}</span>
      </div>
      ${jaDesconsiderado.length ? `
      <div class="fechimp-linha fechimp-neutro">
        <i class="ti ti-minus"></i>
        <span><b>${jaDesconsiderado.length}</b> registro(s) já estavam desconsiderados (nenhuma mudança)</span>
      </div>` : ''}
      ${naoEncontrados.length ? `
      <div class="fechimp-linha fechimp-erro">
        <i class="ti ti-alert-triangle"></i>
        <span><b>${naoEncontrados.length}</b> documento(s) não encontrados entre os Ajustes de Fechamento detectados nesta tela:
        <div class="fechimp-nao-encontrados">${naoEncontrados.map(d => escapeHtml(d)).join(', ')}</div></span>
      </div>` : ''}
    </div>
    <button class="btn btn-primary" type="button" onclick="_fechImportAplicar()" ${encontrados.length ? '' : 'disabled'}>
      <i class="ti ti-check"></i> Aplicar — Desconsiderar ${encontrados.length} registro(s)
    </button>`;
}
window._fechImportPreVisualizar = _fechImportPreVisualizar;

function _fechImportAplicar() {
  const resultado = _fechImportUltimoResultado;
  if (!resultado || !resultado.encontrados.length) return;

  const encontrados = resultado.encontrados;
  const docsAfetados = new Set(encontrados.map(r => _fechImportNormDoc(r.documento))).size;

  const aplicar = () => {
    const chaves = encontrados.map(r => r._chave);
    setSapFechOverrideEmLote(chaves, false);
    fecharFechImportModal();
    toast(`${chaves.length} registro(s) desconsiderado(s) do cálculo (${docsAfetados} documento(s)).`);
    _fechMgrRender();
    // Recalcula qualquer análise já aberta pra refletir a mudança imediatamente
    // — mesmo padrão de _fechMgrAplicarLote.
    if (typeof updateDashboard === 'function') updateDashboard();
    if (typeof renderModule === 'function' && document.getElementById('page-sap')?.classList.contains('active')) renderModule('sap');
  };

  // Mesmo limiar de confirmação extra já usado em _fechMgrAplicarLote —
  // lotes grandes merecem uma pausa antes de aplicar. Aqui usamos
  // confirmarDestrutivo (em vez do confirm() simples) porque já temos um
  // resumo rico (peso/custo/documentos) pra mostrar, o que ajuda a
  // confirmar que a lista colada é mesmo a pretendida antes de aplicar.
  const LIMITE_CONFIRMACAO_LOTE = 200;
  if (encontrados.length > LIMITE_CONFIRMACAO_LOTE) {
    confirmarDestrutivo({
      title: 'Desconsiderar em massa via importação',
      sub: `${encontrados.length} registro(s) — ${docsAfetados} documento(s)`,
      body: `
        <div style="font-size:12px;color:var(--text2);line-height:1.6">
          Isso afeta o cálculo de variação em Dashboard, Analítico, Inventário e Trend.
          Os registros voltam ao comportamento automático (desconsiderados) — nenhum dado bruto é alterado.
        </div>`,
      confirmLabel: `Desconsiderar ${encontrados.length} registro(s)`,
      onConfirm: aplicar
    });
    return;
  }

  aplicar();
}
window._fechImportAplicar = _fechImportAplicar;

// ── Filtro por coluna (réplica isolada do COLUMN FILTER ENGINE) ──────────
function _fechMgrInjectColFilterButtons() {
  const headRow = document.getElementById('fechmgr-thead-row');
  if (!headRow) return;
  const ths = headRow.querySelectorAll('th');
  ths.forEach((th, idx) => {
    if (!_FECHMGR_COLS[idx]) return;
    if (th.querySelector('.cf-btn')) return;
    const btn = document.createElement('button');
    btn.className = 'cf-btn';
    btn.innerHTML = '<i class="ti ti-filter"></i>';
    btn.title = 'Filtrar coluna';
    btn.setAttribute('aria-label', 'Filtrar coluna');
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (_fechMgrPopover && _fechMgrPopColIdx === idx) { _fechMgrClosePopover(); return; }
      _fechMgrOpenColFilterPopover(th, idx);
    });
    th.appendChild(btn);
  });
  _fechMgrUpdateColFilterIcons();
}

function _fechMgrUpdateColFilterIcons() {
  const headRow = document.getElementById('fechmgr-thead-row');
  if (!headRow) return;
  headRow.querySelectorAll('th').forEach((th, idx) => {
    const btn = th.querySelector('.cf-btn');
    if (!btn) return;
    const active = _fechMgrColFilters[idx] && _fechMgrColFilters[idx].size > 0;
    btn.classList.toggle('cf-btn--active', !!active);
  });
  // Mostra a barra "Limpar filtros" só quando algum filtro de coluna
  // está de fato ativo — mesma lógica do badge genérico (updateAllColFilterIcons).
  const bar = document.getElementById('fechmgr-filter-bar');
  if (bar) {
    const qtdAtivos = Object.values(_fechMgrColFilters).filter(s => s && s.size > 0).length;
    bar.style.display = qtdAtivos > 0 ? 'flex' : 'none';
    const countEl = document.getElementById('fechmgr-filter-count');
    if (countEl) {
      countEl.innerHTML = `<i class="ti ti-filter"></i> ${qtdAtivos} filtro(s) de coluna ativo(s)`;
    }
  }
}

function _fechMgrLimparTodosFiltros() {
  Object.keys(_fechMgrColFilters).forEach(k => delete _fechMgrColFilters[k]);
  _fechMgrClosePopover();
  _fechMgrPage = 0;
  _fechMgrRender();
}
window._fechMgrLimparTodosFiltros = _fechMgrLimparTodosFiltros;

// Cache dos valores únicos da coluna ATUALMENTE aberta no popover — evita
// recalcular _fechMgrGetTodosCandidatos() (map + getSapFechKey por
// registro) e reaplicar os outros filtros do zero a cada tecla digitada
// na busca do popover. Só é recalculado quando o popover abre/reabre.
let _fechMgrPopoverAllVals = [];

function _fechMgrOpenColFilterPopover(thEl, colIdx) {
  _fechMgrClosePopover();
  _fechMgrPopColIdx = colIdx;

  const activeSet = _fechMgrColFilters[colIdx] || new Set();
  _fechMgrPendingChecked = new Set(activeSet);
  const allVals = _fechMgrGetColUniqueValues(colIdx);
  _fechMgrPopoverAllVals = allVals;
  if (!allVals.length) return;

  const pop = document.createElement('div');
  pop.className = 'cf-popover';
  pop.setAttribute('role', 'dialog');
  pop.innerHTML = buildColFilterHTML(allVals, _fechMgrPendingChecked, '');
  document.body.appendChild(pop);
  _fechMgrPopover = pop;

  const rect = thEl.getBoundingClientRect();
  const popW = 240, popH = 340;
  let left = rect.left;
  if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
  left = Math.max(4, left);
  let top = rect.bottom + 4;
  if (top + popH > window.innerHeight - 8) top = rect.top - popH - 4;
  top = Math.max(4, top);
  pop.style.left = left + 'px';
  pop.style.top  = top  + 'px';
  pop.style.width = popW + 'px';

  const searchEl = pop.querySelector('.cf-search');
  if (searchEl) {
    searchEl.addEventListener('input', () => _fechMgrRefreshPopoverList(searchEl.value));
  }
  const checkAll = pop.querySelector('.cf-check-all');
  if (checkAll) {
    checkAll.addEventListener('change', () => {
      pop.querySelectorAll('.cf-check').forEach(c => {
        c.checked = checkAll.checked;
        if (checkAll.checked) _fechMgrPendingChecked.add(c.value);
        else _fechMgrPendingChecked.delete(c.value);
      });
    });
  }
  // Delegado: toggling .checked via JS (select-all acima) não dispara
  // 'change', então essa marcação individual cobre o clique manual do
  // usuário em cada checkbox da lista.
  pop.addEventListener('change', e => {
    const cb = e.target.closest('.cf-check');
    if (!cb) return;
    if (cb.checked) _fechMgrPendingChecked.add(cb.value);
    else _fechMgrPendingChecked.delete(cb.value);
  });
  pop.querySelector('[data-cf-action="apply"]')?.addEventListener('click', e => { e.stopPropagation(); _fechMgrApplyColFilter(); });
  pop.querySelector('[data-cf-action="clear"]')?.addEventListener('click', e => { e.stopPropagation(); _fechMgrClearColFilter(); });

  pop.querySelector('.cf-search')?.focus();
  pop.addEventListener('mousedown', e => e.stopPropagation());
}

function _fechMgrRefreshPopoverList(query) {
  if (!_fechMgrPopover || _fechMgrPopColIdx === null) return;

  const allVals = _fechMgrPopoverAllVals;
  const q = normalizeText(query || '');
  const filtered = q ? allVals.filter(v => v.includes(q)) : allVals;
  const allChecked = filtered.length > 0 && filtered.every(v => _fechMgrPendingChecked.has(v));
  const someChecked = filtered.some(v => _fechMgrPendingChecked.has(v));

  const list = _fechMgrPopover.querySelector('.cf-list');
  const checkAll = _fechMgrPopover.querySelector('.cf-check-all');
  if (checkAll) { checkAll.checked = allChecked; checkAll.indeterminate = !allChecked && someChecked; }
  if (list) {
    list.innerHTML = filtered.length ? filtered.map(v => {
      const checked = _fechMgrPendingChecked.has(v) ? 'checked' : '';
      const label = v === '' || v === '—' ? '<em style="opacity:.5">vazio</em>' : escapeHtml(v);
      return `<label class="cf-row"><input type="checkbox" class="cf-check" value="${escapeHtml(v)}" ${checked}><span class="cf-label">${label}</span></label>`;
    }).join('') : `<div class="cf-empty">Nenhum valor encontrado</div>`;
  }
}

function _fechMgrApplyColFilter() {
  if (!_fechMgrPopover || _fechMgrPopColIdx === null) return;
  _fechMgrColFilters[_fechMgrPopColIdx] = new Set(_fechMgrPendingChecked);
  _fechMgrClosePopover();
  _fechMgrPage = 0;
  _fechMgrRender();
}

function _fechMgrClearColFilter() {
  if (_fechMgrPopColIdx === null) return;
  delete _fechMgrColFilters[_fechMgrPopColIdx];
  _fechMgrClosePopover();
  _fechMgrPage = 0;
  _fechMgrRender();
}

function _fechMgrClosePopover() {
  if (_fechMgrPopover) _fechMgrPopover.remove();
  _fechMgrPopover = null;
  _fechMgrPopColIdx = null;
  _fechMgrPopoverAllVals = [];
  _fechMgrPendingChecked = new Set();
}

document.addEventListener('mousedown', e => {
  if (_fechMgrPopover && !_fechMgrPopover.contains(e.target)) _fechMgrClosePopover();
});
document.addEventListener('scroll', e => {
  if (!_fechMgrPopover) return;
  if (_fechMgrPopover.contains(e.target)) return;
  _fechMgrClosePopover();
}, true);

// ═══════════════════════════════════════════════════════════
// SAÚDE DA CENTRAL
// ═══════════════════════════════════════════════════════════

const HEALTH_DEFAULTS = {
  aglomerante: { bom: 5000,  atencao: 10000, urgente: 15000 },
  agregado:    { bom: 30000, atencao: 45000, urgente: 60000 },
  aditivo:     { bom: 120,   atencao: 250,   urgente: 350   },
  adicao:      { bom: 30,    atencao: 60,    urgente: 90    }
};

// Conferência SEMANAL (toda terça): Agregado e Adição (Hugo, 09/11/2026).
// Aglomerante e Aditivo são diários. Fonte única — Micro, Ausentes,
// carry do Inventário e Mural leem daqui.
function isCatKeySemanal(catKey) {
  return catKey === 'agregado' || catKey === 'agregado_graudo' || catKey === 'agregado_miudo' || catKey === 'adicao';
}

// Detect category from categoria field
function detectCatKey(categoria) {
  const c = String(categoria || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  if (/AGLOMERANTE/.test(c) || /CIMENTO/.test(c) || /POZOLANA/.test(c)) return 'aglomerante';
  if (/AGREGA/.test(c)) return 'agregado';
  if (/ADITIV/.test(c)) return 'aditivo';
  if (/ADIC[AÃ]O/.test(c) || /ADICAO/.test(c) || /ADIC/.test(c)) return 'adicao';
  // fallback: try material name heuristics handled at call site
  return null;
}

function detectCatFromMat(matName) {
  const m = String(matName || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  if (/CIMENTO|POZOLANA|ESCORIA|CALCARIO/.test(m)) return 'aglomerante';
  if (/BRITA|AREIA|AGREGAD|PEDRISCO|PEDRA/.test(m)) return 'agregado';
  if (/ADITIV|PLASTIF|SUPERPLAST|INCORPOR|POLIFUNC|ESTABILIZ|RETARD|ACELER/.test(m)) return 'aditivo';
  if (/ADIC[AO]|CINZA|SILICA|METACAOLIN/.test(m)) return 'adicao';
  return 'aglomerante'; // safe fallback
}

// Retorna subcategoria de agregado para distinguir miúdo de graúdo.
// Usa o campo rawCat dos dados (ex: "AGREGADO MIUDO", "AGREGADO GRAUDO")
// e como fallback o nome do material (BRITA/BICA = graúdo, AREIA = miúdo).
function detectCatSubKey(rawCat, matName) {
  const c = String(rawCat || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  const m = String(matName || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  // Só aplica distinção se for agregado
  if (!/AGREGA/.test(c) && !/BRITA|BICA|AREIA|PEDRISCO|PEDRA/.test(m)) return null;
  // Graúdo: rawCat contém GRAUD ou material é BRITA/BICA/PEDRISCO/PEDRA
  if (/GRAUD/.test(c) || /BRITA|BICA|PEDRISCO|PEDRA(?!ISCA)/.test(m)) return 'agregado_graudo';
  // Miúdo: rawCat contém MIUD ou material é AREIA
  if (/MIUD/.test(c) || /AREIA/.test(m)) return 'agregado_miudo';
  // Agregado sem distinção clara — retorna null (não participa do match fino)
  return null;
}

function getHealthThresholds() {
  const t = JSON.parse(JSON.stringify(HEALTH_DEFAULTS));
  const cfgKey = key => (state.configs.find(c => normalizeText(c.key) === normalizeText(key)) || {}).value;
  const cats = ['aglomerante','agregado','aditivo','adicao'];
  const levels = ['bom','atencao','urgente'];
  cats.forEach(cat => {
    levels.forEach(lvl => {
      const v = parseFloat(cfgKey(`saude_${cat}_${lvl}`));
      if (Number.isFinite(v) && v > 0) t[cat][lvl] = v;
    });
  });
  return t;
}

// Classifica a variação (bom/atenção/urgente/crítico) usando os limites da
// categoria do material. Se catKey vier null/undefined — material sem
// cadastro ou cadastrado sem categoria — NÃO cai mais silenciosamente nos
// limites de Aglomerante (bug anterior). Retorna 'sem_cadastro', um nível
// distinto que os chamadores devem tratar explicitamente (nunca combinar
// com bom/atencao/urgente/critico como se fosse uma classificação real).
function classifyVariation(absVal, catKey, thresholds) {
  if (!catKey) return 'sem_cadastro';
  const t = thresholds[catKey] || thresholds.aglomerante;
  if (absVal <= t.bom)     return 'bom';
  if (absVal <= t.atencao) return 'atencao';
  if (absVal <= t.urgente) return 'urgente';
  return 'critico';
}

// Penalty weights per level
// sem_lancamento: Est. Final AUSENTE (par com saldo, sem lançamento no último
// dia) — pesa 1,5× o CRÍTICO (Hugo, 09/12/2026): sem lançamento compromete a
// análise do analista. Pode passar do máximo; o score é travado em 0.
// Variação é 0 por definição, então o flag `semLanc` do matDiffs é quem o tira de "neutro".
const HEALTH_PENALTIES = { bom: 0, atencao: 1, urgente: 3, critico: 6, sem_lancamento: 9 };

function calcHealthScore(matDiffs, lancsByMat, sapByMat, thresholds) {
  // matDiffs: array of { mat, diff, catKey }
  // Materiais sem cadastro (catKey null) são excluídos do cálculo de saúde
  // por completo — não contam pontos bons nem ruins, para não contaminar
  // o score/donut com uma classificação que não existe. Ficam isolados em
  // counts.sem_cadastro, contados à parte (decisão: cadastro pendente não
  // deve influenciar a nota de saúde da central).
  const semCadastro = matDiffs.filter(m => !m.catKey);
  const comCadastro = matDiffs.filter(m => m.catKey);
  const nonNeutral = comCadastro.filter(m => m.semLanc || Math.abs(m.diff) > 0.0001);
  if (!nonNeutral.length) {
    return {
      score: 100,
      level: 'ok',
      counts: { bom: 0, atencao: 0, urgente: 0, critico: 0, sem_lancamento: 0, neutro: comCadastro.length, sem_cadastro: semCadastro.length }
    };
  }

  let totalPenalty = 0;
  const counts = { bom: 0, atencao: 0, urgente: 0, critico: 0, sem_lancamento: 0, neutro: comCadastro.length - nonNeutral.length, sem_cadastro: semCadastro.length };

  nonNeutral.forEach(m => {
    const catKey = m.catKey;
    const lvl = m.semLanc ? 'sem_lancamento' : classifyVariation(Math.abs(m.diff), catKey, thresholds);
    counts[lvl]++;
    totalPenalty += HEALTH_PENALTIES[lvl];
  });

  // Max possible penalty = all critico
  const maxPenalty = nonNeutral.length * HEALTH_PENALTIES.critico;
  const score = maxPenalty === 0 ? 100 : Math.max(0, Math.round((1 - totalPenalty / maxPenalty) * 100));

  let level;
  if (score >= 80)      level = 'ok';
  else if (score >= 55) level = 'atencao';
  else if (score >= 30) level = 'urgente';
  else                  level = 'critico';

  return { score, level, counts };
}


// ── EST. INICIAL: busca o lançamento mais adequado para usar como estoque inicial.
//
// Regra:
//   1. Dia-alvo = último dia do mês anterior a dtIni.
//      Se domingo → recua para sábado.
//   2. Se houver lançamento no dia-alvo → retorna esse valor.
//   3. Se não houver → busca dentro do período (dtIni a dtFim) o lançamento
//      mais ANTIGO (menor data = primeiro registro real disponível).
//   4. Se não encontrar em nenhum dos dois → retorna null.
// Retorna os dois lançamentos mais próximos do início do período quando o Est. Inicial é AUSENTE:
// - before: lançamento mais recente ANTES do dtIni (mês anterior)
// - after:  lançamento mais antigo DENTRO do período (mês atual)
// Usado para exibir tooltip informativo no badge AUSENTE.
function getNearestLancsForAbsent({ central, material, dtIni, dtFim }) {
  const materialKey = material || '—';
  const { byCentralMat } = getLancIndex();
  const arr = byCentralMat.get(central)?.get(materialKey) || [];
  const dtIniDate = dtIni instanceof Date ? dtIni : new Date(dtIni);
  const dtFimDate = dtFim instanceof Date ? dtFim : new Date(dtFim);
  const dtIniISO = localISODate(dtIniDate);
  const dtFimISO = localISODate(dtFimDate);

  let before = null;
  let after  = null;

  const byDay = new Map();
  for (const rec of arr) {
    const d = parseDate(rec.dtLanc);
    if (!d) continue;
    const iso = localISODate(d);
    if (!byDay.has(iso)) byDay.set(iso, { total: 0, date: d });
    byDay.get(iso).total += num(rec.peso);
  }

  let bestBeforeISO = null;
  let bestAfterISO  = null;
  for (const [iso] of byDay) {
    if (iso < dtIniISO) {
      if (!bestBeforeISO || iso > bestBeforeISO) bestBeforeISO = iso;
    } else if (iso >= dtIniISO && iso <= dtFimISO) {
      if (!bestAfterISO || iso < bestAfterISO) bestAfterISO = iso;
    }
  }

  if (bestBeforeISO) {
    const e = byDay.get(bestBeforeISO);
    before = { value: e.total, dtLabel: fmtPtDate(e.date) };
  }
  if (bestAfterISO) {
    const e = byDay.get(bestAfterISO);
    after = { value: e.total, dtLabel: fmtPtDate(e.date) };
  }

  return { before, after };
}

// Busca o lançamento para o carry inicial da TABELA DE DIAS.
// Regra:
//   - 1º do mês → lançamento no último dia do mês anterior (recuando domingo → sábado)
//   - Outro dia  → lançamento mais recente estritamente ANTES de dtIni
// Retorna null se não encontrado.
function getPrevDayLaunchStock({ central, material, dtIni, catKey }) {
  const dtIniDate = dtIni instanceof Date ? new Date(dtIni) : new Date(dtIni);
  if (isNaN(dtIniDate)) return null;

  const materialKey = material || '—';
  const { byCentralMat } = getLancIndex();
  const arr = byCentralMat.get(central)?.get(materialKey) || [];
  if (!arr.length) return null;

  const isAgregado = isCatKeySemanal(catKey); // Agregado e Adição (semanais)
  const isPrimeiroDiaMes = dtIniDate.getDate() === 1;
  const dtIniISO = localISODate(dtIniDate);

  // Helper: busca total + registros de lançamentos em uma data ISO exata.
  // `records` (aditivo) = registros brutos que casaram naquela data — usado
  // pelo Inventário nos indicadores de Divergências (fonte==='manual',
  // cruzamento com getLancamentoDuplicateKeys); demais consumidores desta
  // função seguem usando só value/dtLabel/date, sem impacto.
  const findByISO = (iso) => {
    let total = 0, found = false;
    const recs = [];
    for (const rec of arr) {
      const d = parseDate(rec.dtLanc);
      if (!d) continue;
      if (localISODate(d) === iso) { total += num(rec.peso); found = true; recs.push(rec); }
    }
    return found ? { total, recs } : null;
  };

  if (isAgregado) {
    // Agregados: lançamentos ocorrem nas terças-feiras.
    // 1. Encontra a última terça-feira antes de dtIni
    // 2. Se houver lançamento em dia posterior à terça e anterior a dtIni, usa esse
    // 3. Senão usa o da terça; se não houver → AUSENTE
    const lastTerca = new Date(dtIniDate);
    lastTerca.setHours(0, 0, 0, 0);
    // Recua até encontrar uma terça (getDay() === 2)
    do { lastTerca.setDate(lastTerca.getDate() - 1); } while (lastTerca.getDay() !== 2);
    const lastTercaISO = localISODate(lastTerca);

    // Busca lançamento mais recente entre lastTerca+1 e dtIni-1
    let bestPost = null, bestPostISO = null;
    for (const rec of arr) {
      const d = parseDate(rec.dtLanc);
      if (!d) continue;
      const iso = localISODate(d);
      if (iso > lastTercaISO && iso < dtIniISO) {
        if (!bestPostISO || iso > bestPostISO) { bestPostISO = iso; bestPost = d; }
      }
    }
    if (bestPostISO) {
      const res = findByISO(bestPostISO);
      if (res) return { value: res.total, dtLabel: fmtPtDate(bestPost), date: bestPost, records: res.recs };
    }

    // Usa lançamento da última terça
    const tercaRes = findByISO(lastTercaISO);
    if (tercaRes) return { value: tercaRes.total, dtLabel: fmtPtDate(lastTerca), date: lastTerca, records: tercaRes.recs };
    return null;

  } else if (isPrimeiroDiaMes) {
    // 1º do mês: busca exata no último dia do mês anterior (recuando domingo → sábado)
    const targetDate = new Date(dtIniDate.getFullYear(), dtIniDate.getMonth(), 0);
    targetDate.setHours(0, 0, 0, 0);
    if (targetDate.getDay() === 0) targetDate.setDate(targetDate.getDate() - 1);
    const res = findByISO(localISODate(targetDate));
    if (res) return { value: res.total, dtLabel: fmtPtDate(targetDate), date: targetDate, records: res.recs };
    return null;

  } else {
    // Outro dia: dia anterior; se domingo → sábado
    const targetDate = new Date(dtIniDate);
    targetDate.setDate(targetDate.getDate() - 1);
    targetDate.setHours(0, 0, 0, 0);
    if (targetDate.getDay() === 0) targetDate.setDate(targetDate.getDate() - 1);
    const res = findByISO(localISODate(targetDate));
    if (res) return { value: res.total, dtLabel: fmtPtDate(targetDate), date: targetDate, records: res.recs };
    return null;
  }
}

// getPrePeriodLaunchStock: mesma lógica de getPrevDayLaunchStock
// Ambos usam a mesma regra — mantido por compatibilidade com chamadas existentes.
// catKey é OPCIONAL: quando omitido, mantém o comportamento legado (regra "diária",
// sem considerar Agregado/lançamento semanal) — não altera call sites existentes
// que não passarem catKey explicitamente.
function getPrePeriodLaunchStock({ central, material, dtIni, dtFim, catKey }) {
  return getPrevDayLaunchStock({ central, material, dtIni, catKey });
}

// ── EST. FINAL: soma todos os lançamentos do último dia não-domingo do período.
//    Retorna { value, dtLabel, missing } onde missing=true indica dado ausente.
// ALTERADO: busca SOMENTE a data esperada (último não-domingo do período —
// se cair domingo, recua exatamente 1 dia pro sábado, nunca mais que isso).
// NÃO recua mais dia a dia procurando qualquer lançamento no período — se
// não achar exatamente na data esperada, é AUSENTE. Mesmo critério de
// getLastPeriodLaunchStock (ui.js), mantido aqui como função separada por
// compatibilidade de assinatura/retorno com os call sites existentes
// (Inventário, Dashboard Gerencial Visão Geral/Saúde, Analítico Visão Micro).
// `fallback` é mantido no retorno por compatibilidade, mas agora é sempre
// false — não há mais cenário em que o valor usado seja de uma data
// diferente da esperada, então o badge "retroativo" nunca mais é exibido.
// Usado na visão micro do Analítico (EST. FINAL).
function getLastPeriodLaunchStockWithFallback({ central, material, dtIni, dtFim }) {
  const dtFimDate = dtFim instanceof Date ? dtFim : new Date(dtFim);
  const dtIniDate = dtIni instanceof Date ? dtIni : new Date(dtIni);
  if (isNaN(dtFimDate) || isNaN(dtIniDate)) return null;

  const materialKey = material || '—';
  const { byCentralMat } = getLancIndex();
  const arr = byCentralMat.get(central)?.get(materialKey) || [];

  // Último dia útil esperado: último não-domingo do período (recua no
  // máximo 1 dia — só pula domingo). Calculado ANTES do early-return de
  // array vazio pra expectedLabel vir preenchido em todo caminho (usado
  // pelo Inventário na mensagem "cobrar lançamento de X").
  const expectedDate = new Date(dtFimDate);
  expectedDate.setHours(0, 0, 0, 0);
  if (expectedDate.getDay() === 0) {
    expectedDate.setDate(expectedDate.getDate() - 1);
  }
  const expectedISO   = localISODate(expectedDate);
  const expectedLabel = fmtPtDate(expectedDate);

  if (!arr.length) return { value: null, dtLabel: '—', missing: true, expectedLabel };

  // Busca SOMENTE na data esperada exata — sem recuo adicional.
  let total = 0;
  let found = false;
  const recs = [];
  for (const rec of arr) {
    const d = parseDate(rec.dtLanc);
    if (!d) continue;
    if (localISODate(d) === expectedISO) {
      total += num(rec.peso);
      found = true;
      recs.push(rec);
    }
  }

  if (!found) return { value: null, dtLabel: '—', missing: true, expectedLabel };

  return {
    value:    total,
    dtLabel:  expectedLabel,
    missing:  false,
    fallback: false,
    records:  recs,
    expectedLabel
  };
}

function getLastPeriodLaunchStock({ central, material, dtFim }) {
  const dtFimDate = dtFim instanceof Date ? dtFim : new Date(dtFim);
  if (!(dtFimDate instanceof Date) || Number.isNaN(dtFimDate.getTime())) return null;

  // Último dia não-domingo do período
  const targetDate = new Date(dtFimDate);
  // Volta até achar um não-domingo (máx 1 dia — só pula domingo)
  while (targetDate.getDay() === 0) {
    targetDate.setDate(targetDate.getDate() - 1);
  }
  const targetISO = localISODate(targetDate);

  const materialKey = material || '—';
  const { byCentralMat } = getLancIndex();
  const matMap = byCentralMat.get(central);
  if (!matMap) return { value: 0, dtLabel: fmtPtDate(targetDate), missing: true };
  const arr = matMap.get(materialKey) || [];
  if (!arr.length) return { value: 0, dtLabel: fmtPtDate(targetDate), missing: true };

  let total = 0;
  let found = false;
  for (const rec of arr) {
    const d = parseDate(rec.dtLanc);
    if (!d) continue;
    if (localISODate(d) === targetISO) {
      total += num(rec.peso);
      found = true;
    }
  }

  if (!found) return { value: 0, dtLabel: fmtPtDate(targetDate), missing: true };

  return { value: total, dtLabel: fmtPtDate(targetDate), missing: false };
}

// ── buildSnapshot: moved to module scope so buildHealthPanel and
//    renderAnaliticoMicro can both use it ────────────────────────────────
function buildSnapshot({ lancs, sap, initialStockOverride = null, initialDateLabelOverride = null, finalStockOverride = undefined, finalDateLabelOverride = null }) {
    const lancsOrdenados = [...lancs].sort((a, b) => {
      const da = parseDate(a.dtLanc), db = parseDate(b.dtLanc);
      return dateCmp(da ?? new Date(0), db ?? new Date(0));
    });

    const lancIni = lancsOrdenados[0];
    const lancFim = lancsOrdenados[lancsOrdenados.length - 1];

    // Agrupa lançamentos por data para somar corretamente múltiplos no mesmo dia
    const _dtKey = (rec) => {
      const d = parseDate(rec.dtLanc);
      return d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : null;
    };
    const _dtIniKey = lancIni ? _dtKey(lancIni) : null;
    const _dtFimKey = lancFim ? _dtKey(lancFim) : null;

    // EST. INICIAL: usa o valor do dia anterior ao período (via getPrePeriodLaunchStock).
    // Se não encontrado → 0 kg, sem fallback. Ausência será indicada na UI.
    const pesoIni = Number.isFinite(initialStockOverride) ? num(initialStockOverride) : 0;
    const pesoIniAusente = !Number.isFinite(initialStockOverride);

    // EST. FINAL: usa finalStockOverride quando fornecido (via getLastPeriodLaunchStock).
    // Se não fornecido, calcula a partir dos lancs (comportamento legado para snaps diários).
    // Se finalStockOverride === null explicitamente → ausente (0 kg, sem data).
    let pesoFim = 0;
    let pesoFimAusente = false;
    if (finalStockOverride !== undefined) {
      // Caller forneceu valor explícito (pode ser null = ausente, ou número)
      pesoFim = Number.isFinite(finalStockOverride) ? num(finalStockOverride) : 0;
      pesoFimAusente = !Number.isFinite(finalStockOverride);
    } else {
      // Fallback legado: último dia não-domingo nos lancs passados
      const seen = new Set();
      let targetFimKey = null;
      for (let i = lancsOrdenados.length - 1; i >= 0; i--) {
        const d = parseDate(lancsOrdenados[i].dtLanc);
        if (!d) continue;
        const dk = _dtKey(lancsOrdenados[i]);
        if (!seen.has(dk)) {
          seen.add(dk);
          if (d.getDay() !== 0) {
            targetFimKey = dk;
            break;
          }
        }
      }
      if (targetFimKey) {
        pesoFim = lancsOrdenados
          .filter(l => _dtKey(l) === targetFimKey)
          .reduce((acc, l) => acc + num(l.peso), 0);
      }
    }

    const entCods = {};
    const saiCods = {};
    const entRefs = {};
    const saiRefs = {};
    sap.forEach(s => {
      const cod = normMov(s.movimento);
      const p = num(s.peso);
      const refVal = (s.ref && String(s.ref).trim()) ? String(s.ref).trim()
                   : (s.documento && String(s.documento).trim()) ? String(s.documento).trim()
                   : '';
      if (p > 0) {
        entCods[cod] = (entCods[cod] || 0) + p;
        if (refVal) {
          if (!entRefs[cod]) entRefs[cod] = new Set();
          entRefs[cod].add(refVal);
        }
      } else if (p < 0) {
        saiCods[cod] = (saiCods[cod] || 0) + p;
        if (refVal) {
          if (!saiRefs[cod]) saiRefs[cod] = new Set();
          saiRefs[cod].add(refVal);
        }
      }
    });

    const totalEnt = Object.values(entCods).reduce((a, b) => a + b, 0);
    const totalSai = Object.values(saiCods).reduce((a, b) => a + b, 0);
    const estTeorico = pesoIni + totalEnt + totalSai;
    const diff = pesoFim - estTeorico;

    const entRecords = sap.filter(s => num(s.peso) > 0).sort((a, b) => num(b.peso) - num(a.peso));
    const saiRecords = sap.filter(s => num(s.peso) < 0).sort((a, b) => num(a.peso) - num(b.peso));

    return {
      lancIni, lancFim, pesoIni, pesoFim,
      entCods, saiCods, entRefs, saiRefs,
      entRecords, saiRecords,
      totalEnt, totalSai, estTeorico, diff,
      dtIniLabel: pesoIniAusente ? '—' : (initialDateLabelOverride || (lancIni?.dtLanc ? fmtPtDate(parseDate(lancIni.dtLanc) || new Date(lancIni.dtLanc)) : '—')),
      pesoIniAusente,
      dtFimLabel: pesoFimAusente ? '—' : (finalDateLabelOverride || (lancFim?.dtLanc ? fmtPtDate(parseDate(lancFim.dtLanc) || new Date(lancFim.dtLanc)) : '—')),
      pesoFimAusente
    };
}

function buildHealthPanel(central, dtIni, allMatsSorted, lancsByMat, sapByMat, categoriaByMat, dtFim) {
  const thresholds = getHealthThresholds();

  const prePeriodStockCache = new Map();
  const getPrePeriodStock = (mat) => {
    if (prePeriodStockCache.has(mat)) return prePeriodStockCache.get(mat);
    const stock = getPrePeriodLaunchStock({ central, material: mat, dtIni, dtFim });
    prePeriodStockCache.set(mat, stock);
    return stock;
  };

  const matDiffs = allMatsSorted.map(mat => {
    const prev = getPrePeriodStock(mat);
    const fim  = dtFim
      ? getLastPeriodLaunchStockWithFallback({ central, material: mat, dtIni, dtFim })
      : null;
    const snap = buildSnapshot({
      lancs: lancsByMat.get(mat) || [],
      sap: sapByMat.get(mat) || [],
      initialStockOverride:     prev?.value   ?? null,
      initialDateLabelOverride: prev?.dtLabel ?? null,
      finalStockOverride:       fim && !fim.missing ? fim.value   : null,
      finalDateLabelOverride:   fim && !fim.missing ? fim.dtLabel : null
    });
    const rawCat = categoriaByMat.get(mat) || '';
    const catKey = detectCatKey(rawCat) || detectCatFromMat(mat);
    return { mat, diff: snap.diff, catKey, semLanc: !!snap.pesoFimAusente };
  });

  const { score, level, counts } = calcHealthScore(matDiffs, lancsByMat, sapByMat, thresholds);

  const levelLabel = { ok: 'SAUDÁVEL', atencao: 'ATENÇÃO', urgente: 'URGENTE', critico: 'CRÍTICO' };
  const levelCls   = { ok: 'hs-ok', atencao: 'hs-atencao', urgente: 'hs-urgente', critico: 'hs-critico' };

  // Top worst materials (non-neutral, sorted by |diff| desc)
  const nonNeutral = matDiffs.filter(m => Math.abs(m.diff) > 0.0001);
  const sorted = [...nonNeutral].sort((a,b) => Math.abs(b.diff) - Math.abs(a.diff));
  const top3 = sorted.slice(0, 3);

  const badgeStyle = {
    bom:     'background:var(--green-bg);color:var(--green);border:1px solid var(--green-border)',
    atencao: 'background:var(--amber-bg);color:var(--amber);border:1px solid var(--amber-border)',
    urgente: 'background:var(--urgente-bg);color:var(--urgente);border:1px solid var(--urgente-border)',
    critico: 'background:var(--red-bg);color:var(--red);border:1px solid var(--red-border)'
  };

  const worstRows = top3.map(m => {
    const lvl = classifyVariation(Math.abs(m.diff), m.catKey, thresholds);
    const lvlLabel = { bom:'BOM', atencao:'ATENÇÃO', urgente:'URGENTE', critico:'CRÍTICO' }[lvl];
    const valCls = m.diff < 0 ? 'neg' : 'pos';
    return `<div class="health-worst-row">
      <span class="health-worst-mat" title="${escapeHtml(m.mat)}">${escapeHtml(m.mat)}</span>
      <span class="health-worst-val ${valCls}" style="color:${m.diff < 0 ? 'var(--red)' : 'var(--green)'}">${varSymbol(m.diff)} ${fmtKg(Math.abs(m.diff))}</span>
      <span class="health-worst-badge" style="${badgeStyle[lvl]};border-radius:4px;padding:1px 6px;font-size:9px;font-weight:700;font-family:var(--mono)">${lvlLabel}</span>
    </div>`;
  }).join('');

  return `
    <div class="health-panel">
      <div class="health-top">
        <span class="health-title"><i class="ti ti-heartbeat"></i> Saúde da Central</span>
        <div class="health-score-wrap">
          <div class="health-bar-wrap" style="width:120px">
            <div class="health-bar-fill ${levelCls[level]}" style="width:${score}%"></div>
          </div>
          <span class="health-score-value ${levelCls[level]}">${score}%</span>
          <span style="font-size:10px;font-family:var(--mono);font-weight:700;padding:2px 8px;border-radius:5px;${badgeStyle[level] || ''}">${levelLabel[level]}</span>
        </div>
      </div>
      <div class="health-stats-row">
        <div class="health-stat hs-bom"><i class="ti ti-circle-check"></i><span class="hs-n">${counts.bom}</span><span>bom</span></div>
        <div class="health-stat hs-atencao-chip"><i class="ti ti-alert-triangle"></i><span class="hs-n">${counts.atencao}</span><span>atenção</span></div>
        <div class="health-stat hs-urgente-chip"><i class="ti ti-alert-circle"></i><span class="hs-n">${counts.urgente}</span><span>urgente</span></div>
        <div class="health-stat hs-critico-chip"><i class="ti ti-flame"></i><span class="hs-n">${counts.critico}</span><span>crítico</span></div>
        <div class="health-stat hs-neutro"><i class="ti ti-equal"></i><span class="hs-n">${counts.neutro}</span><span>neutro</span></div>
        ${top3.length ? `
        <div class="health-worst" style="flex:1;min-width:220px">
          <div class="health-worst-title"><i class="ti ti-sort-descending" style="font-size:10px;margin-right:3px"></i>Maiores variações</div>
          ${worstRows}
        </div>` : ''}
      </div>
    </div>`;
}

function salvarHealthConfig() {
  // Decisão 28/07: Limites de Saúde viram globais, só o ADM edita. Os
  // campos/botão já ficam desabilitados pra quem não é admin (auth.js/
  // updateAccountUI) e a RLS de configs bloqueia o UPSERT no banco pras
  // chaves saude_* — esta guarda é só pra dar uma mensagem clara caso a
  // função seja chamada por outro caminho.
  if (window.currentUser?.role !== 'admin') {
    toast('Somente o administrador pode alterar os limites de saúde.', 'error');
    return;
  }
  const cats = ['aglomerante','agregado','aditivo','adicao'];
  const levels = ['bom','atencao','urgente'];
  const catLabels = { aglomerante:'Aglomerantes', agregado:'Agregados', aditivo:'Aditivos', adicao:'Adições' };
  const lvlLabels = { bom:'BOM', atencao:'ATENÇÃO', urgente:'URGENTE' };
  let saved = 0;
  const recsParaSincronizar = [];
  cats.forEach(cat => {
    levels.forEach(lvl => {
      const input = document.getElementById(`hcfg-${cat}-${lvl}`);
      if (!input) return;
      const v = input.value.trim();
      if (!v) return;
      const n = parseFloat(v);
      if (!Number.isFinite(n) || n <= 0) return;
      const key = `saude_${cat}_${lvl}`;
      const desc = `Limite ${lvlLabels[lvl]} para ${catLabels[cat]}`;
      const existing = state.configs.findIndex(c => normalizeText(c.key) === normalizeText(key));
      const rec = { key, value: String(n), desc, created: new Date().toLocaleDateString('pt-BR') };
      if (existing >= 0) state.configs[existing] = rec; else state.configs.unshift(rec);
      recsParaSincronizar.push(rec);
      saved++;
    });
  });
  persistStateNow();
  renderConfigs();
  updateImportPrereqUI();
  toast(saved > 0 ? `${saved} limite(s) salvo(s)` : 'Nenhum valor preenchido', saved > 0 ? 'success' : 'error');
  // CORREÇÃO: esta função fazia upsert cru com os campos 'desc'/'created'
  // (nomes de exibição), mas as colunas reais são 'descricao'/'created_at'
  // — batia sempre em "Could not find the 'created' column of 'configs'
  // in the schema cache" (PGRST204), silenciosamente (só toast de aviso).
  // Reaproveita _configsSyncUpsert (config.js), que já faz o mapeamento
  // certo, em vez de duplicar a lógica de upsert aqui.
  if (recsParaSincronizar.length && window.supabaseClient && typeof _configsSyncUpsert === 'function') {
    recsParaSincronizar.forEach(rec => _configsSyncUpsert(rec));
  }
}

function loadHealthConfigInputs() {
  const cats = ['aglomerante','agregado','aditivo','adicao'];
  const levels = ['bom','atencao','urgente'];
  cats.forEach(cat => {
    levels.forEach(lvl => {
      const input = document.getElementById(`hcfg-${cat}-${lvl}`);
      if (!input) return;
      const cfg = state.configs.find(c => normalizeText(c.key) === normalizeText(`saude_${cat}_${lvl}`));
      if (cfg) input.value = cfg.value;
    });
  });
}

Object.assign(window, { salvarHealthConfig, loadHealthConfigInputs });

// ══════════════════════════════════════════════════════════════════════════════
// BACKUP / RESTAURAR POR MÓDULOS
// ══════════════════════════════════════════════════════════════════════════════

const _BKP_MODULES = [
  { key: 'entradas',    label: 'Entradas (NF)',        icon: 'ti-package-import',  color: 'var(--green)'  },
  { key: 'saidas',      label: 'Saídas (OS)',           icon: 'ti-package-export',  color: 'var(--red)'    },
  { key: 'lancamentos', label: 'Lançamentos',           icon: 'ti-clipboard-list',  color: 'var(--teal)'   },
  { key: 'sap',         label: 'SAP',                   icon: 'ti-database',        color: 'var(--purple)' },
  { key: 'custosSap',   label: 'Custos SAP',            icon: 'ti-building-factory',color: 'var(--amber)'  },
  { key: 'filiais',     label: 'Filiais / Centrais',   icon: 'ti-building',        color: 'var(--accent)' },
  { key: 'materiais',   label: 'Materiais',             icon: 'ti-box',             color: 'var(--blue)'   },
  { key: 'configs',     label: 'Configurações',         icon: 'ti-settings',        color: 'var(--text2)'  },
  { key: 'ocorrencias', label: 'Ocorrências',           icon: 'ti-alert-circle',    color: 'var(--red)'    },
  { key: 'imports',     label: 'Histórico de Importações', icon: 'ti-history',     color: 'var(--text3)'  },
  { key: 'invJustificativas', label: 'Inventário — Justificativas', icon: 'ti-clipboard-check', color: 'var(--amber)' },
  { key: 'sapFechamentoOverrides', label: 'SAP — Overrides de Fechamento', icon: 'ti-calendar-check', color: 'var(--purple)' },
  { key: 'sapFechInvUnlockOverrides', label: 'SAP — Desbloqueios de Fechamento (Inventário)', icon: 'ti-lock-open', color: 'var(--purple)' },
  { key: 'ajustesSistemicos', label: 'Documentos de Ajuste (DAI)', icon: 'ti-rubber-stamp', color: 'var(--gold)' },
  { key: 'ajustesExcluidos', label: 'DAI — Log de Exclusões', icon: 'ti-history', color: 'var(--gold)' },
  { key: 'notasAjuste', label: 'Notas de Crédito/Débito', icon: 'ti-receipt', color: 'var(--teal)' },
];

// Módulos selecionados para exportar (persiste durante a sessão do modal)
let _bkpSelected = new Set(_BKP_MODULES.map(m => m.key));
let _bkpMode = 'exportar'; // 'exportar' | 'restaurar'

// ── Leitura em streaming do backup ──────────────────────────────────────────
// Chaves que podem conter arrays muito grandes (um por registro). Para essas,
// os elementos são lidos e processados um a um (em lotes pequenos), nunca
// como uma string única. 'acoesRelatorio' é mantido por compatibilidade com
// formatos de backup mais antigos que podiam incluir esse campo.
const _BKP_BIG_KEYS = new Set([..._BKP_MODULES.map(m => m.key), 'acoesRelatorio']);

/**
 * Faz uma única passada pelo arquivo de backup usando file.stream(), sem
 * nunca acumular o conteúdo inteiro numa string só — isso é o que evita o
 * erro "JSON inválido ou corrompido" em arquivos grandes (o motor JS tem um
 * limite de ~512 milhões de caracteres por string).
 *
 * Campos de cabeçalho (pequenos: _version, _exportedAt, _notas, etc.) são
 * sempre lidos por completo. Para os campos "grandes" (listas de registros
 * por módulo, ver _BKP_BIG_KEYS):
 *   - se a chave estiver em `wantedBigKeys`, cada registro é convertido em
 *     objeto JS (em lotes, para reduzir overhead) e empilhado no resultado;
 *   - caso contrário, os registros são apenas contados, sem alocar objetos
 *     (usado na pré-visualização, que só precisa mostrar quantidades).
 *
 * @param {File} file
 * @param {{wantedBigKeys?: Set<string>, onProgress?: (frac:number)=>void}} opts
 * @returns {Promise<{header: object, counts: Record<string, number>, data: Record<string, any[]>}>}
 */
async function _bkpParseStreaming(file, opts = {}) {
  const wantedBigKeys = opts.wantedBigKeys || new Set();
  const onProgress = opts.onProgress;

  if (typeof file.stream !== 'function') {
    throw new Error('Este navegador não suporta leitura em streaming de arquivos (file.stream indisponível).');
  }

  const reader = file.stream().getReader();
  const decoder = new TextDecoder('utf-8');

  let buffer = '';
  let pos = 0;
  let bytesRead = 0;
  const totalBytes = file.size || 0;

  const header = {};
  const counts = {};
  const data = {};

  const BATCH_COUNT = 2000;      // nº de registros por lote antes de fazer JSON.parse
  const BATCH_BYTES  = 500000;   // ~500 KB de texto acumulado antes de forçar o parse do lote
  let pendingTexts = [];
  let pendingLen = 0;
  let currentArrBuf = null;
  let currentWantsData = false;

  function flushBatch() {
    if (pendingTexts.length === 0) return;
    const arrText = '[' + pendingTexts.join(',') + ']';
    const parsedBatch = JSON.parse(arrText);
    if (currentArrBuf) for (let i = 0; i < parsedBatch.length; i++) currentArrBuf.push(parsedBatch[i]);
    pendingTexts = [];
    pendingLen = 0;
  }

  const WS = new Set([' ', '\n', '\r', '\t']);
  const DELIMS = new Set([',', '}', ']', ' ', '\n', '\r', '\t']);

  function skipWs() { while (pos < buffer.length && WS.has(buffer[pos])) pos++; }

  // Retorna o índice logo após o fim do valor JSON que começa em `start`
  // (string, número/literal, objeto ou array). Retorna -1 se o buffer
  // terminar antes do valor estar completo (é preciso esperar mais dados).
  function findValueEnd(start) {
    if (start >= buffer.length) return -1;
    const c = buffer[start];

    if (c === '"') {
      let i = start + 1;
      while (i < buffer.length) {
        const ch = buffer[i];
        if (ch === '\\') { i += 2; continue; }
        if (ch === '"') return i + 1;
        i++;
      }
      return -1;
    }

    if (c === '{' || c === '[') {
      let depth = 0, i = start, inStr = false;
      while (i < buffer.length) {
        const ch = buffer[i];
        if (inStr) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === '"') inStr = false;
          i++;
          continue;
        }
        if (ch === '"') { inStr = true; i++; continue; }
        if (ch === '{' || ch === '[') depth++;
        else if (ch === '}' || ch === ']') { depth--; if (depth === 0) return i + 1; }
        i++;
      }
      return -1;
    }

    // número, true, false ou null — vai até o primeiro delimitador
    let i = start;
    while (i < buffer.length && !DELIMS.has(buffer[i])) i++;
    if (i >= buffer.length) return -1;
    return i;
  }

  let topState = 'open'; // open | key-or-close | colon | value | in-array | comma-or-close | done
  let currentKey = null;

  // Tenta avançar o máximo possível dentro do buffer atual.
  // Retorna true quando o objeto raiz é fechado.
  function advance() {
    while (true) {
      skipWs();
      if (pos >= buffer.length) return false;

      if (topState === 'open') {
        if (buffer[pos] !== '{') throw new Error('O arquivo não começa com um objeto JSON válido.');
        pos++; topState = 'key-or-close'; continue;
      }

      if (topState === 'key-or-close') {
        if (buffer[pos] === '}') { pos++; topState = 'done'; return true; }
        const end = findValueEnd(pos);
        if (end === -1) return false;
        currentKey = JSON.parse(buffer.slice(pos, end));
        pos = end; topState = 'colon'; continue;
      }

      if (topState === 'colon') {
        if (buffer[pos] !== ':') throw new Error('JSON malformado (esperava ":" após uma chave).');
        pos++; topState = 'value'; continue;
      }

      if (topState === 'value') {
        if (_BKP_BIG_KEYS.has(currentKey)) {
          if (buffer[pos] !== '[') throw new Error(`Campo "${currentKey}" deveria ser uma lista.`);
          pos++;
          counts[currentKey] = 0;
          currentWantsData = wantedBigKeys.has(currentKey);
          currentArrBuf = currentWantsData ? (data[currentKey] = []) : null;
          pendingTexts = []; pendingLen = 0;
          topState = 'array-elem';
          continue;
        }
        const end = findValueEnd(pos);
        if (end === -1) return false;
        header[currentKey] = JSON.parse(buffer.slice(pos, end));
        pos = end; topState = 'comma-or-close'; continue;
      }

      // 'array-elem': espera ']' (fim da lista) ou o início de um novo registro.
      // 'array-sep': espera ',' (mais um registro) ou ']' (fim da lista) — estado
      // separado do anterior para que, se faltar dado bem depois de já termos
      // consumido um registro, a retomada saiba que o próximo caractere
      // esperado é um separador, e não tente reinterpretar uma ',' como se
      // fosse o início de um valor (isso causava registros vazios/corrompidos
      // quando um chunk terminava exatamente entre um registro e a vírgula
      // seguinte).
      if (topState === 'array-elem') {
        if (buffer[pos] === ']') { pos++; flushBatch(); topState = 'comma-or-close'; continue; }
        const end = findValueEnd(pos);
        if (end === -1) return false;
        counts[currentKey]++;
        if (currentWantsData) {
          const text = buffer.slice(pos, end);
          pendingTexts.push(text);
          pendingLen += text.length;
          if (pendingTexts.length >= BATCH_COUNT || pendingLen >= BATCH_BYTES) flushBatch();
        }
        pos = end;
        topState = 'array-sep';
        continue;
      }

      if (topState === 'array-sep') {
        if (buffer[pos] === ',') { pos++; topState = 'array-elem'; continue; }
        if (buffer[pos] === ']') { pos++; flushBatch(); topState = 'comma-or-close'; continue; }
        throw new Error(`JSON malformado dentro da lista "${currentKey}".`);
      }

      if (topState === 'comma-or-close') {
        if (buffer[pos] === ',') { pos++; topState = 'key-or-close'; continue; }
        if (buffer[pos] === '}') { pos++; topState = 'done'; return true; }
        throw new Error('JSON malformado (esperava "," ou "}").');
      }

      return true; // topState === 'done'
    }
  }

  while (true) {
    const { value: chunk, done } = await reader.read();
    if (done) break;
    bytesRead += chunk.byteLength;
    buffer += decoder.decode(chunk, { stream: true });

    let finished;
    try { finished = advance(); }
    catch (err) { try { reader.cancel(); } catch(e){} throw err; }

    if (pos > 0) { buffer = buffer.slice(pos); pos = 0; }
    if (onProgress) onProgress(totalBytes ? Math.min(1, bytesRead / totalBytes) : 0);
    if (finished) { try { reader.cancel(); } catch(e){} break; }
  }

  if (topState !== 'done') {
    buffer += decoder.decode(); // flush final do decodificador
    let finished;
    try { finished = advance(); }
    catch (err) { throw err; }
    if (pos > 0) buffer = buffer.slice(pos);
    if (!finished) throw new Error('O arquivo terminou de forma inesperada (JSON incompleto).');
  }

  if (onProgress) onProgress(1);
  return { header, counts, data };
}

// ── Estado do arquivo de restauração ────────────────────────────────────────
// IMPORTANTE: o arquivo NUNCA é lido inteiro para uma string única (isso é o
// que causava "JSON inválido ou corrompido" em backups grandes — o motor JS
// tem um limite de ~512 milhões de caracteres por string, e um backup
// "Completo" facilmente ultrapassa isso). Guardamos apenas a referência ao
// File e metadados leves; a leitura real acontece em streaming (ver
// _bkpParseStreaming), tanto na pré-visualização quanto na restauração.
let _bkpPendingFile   = null; // File selecionado, ainda não processado
let _bkpPendingHeader = null; // metadados (_version, _exportedAt, _notas, _atalhos, _fechamento...)
let _bkpPendingCounts = null; // contagem de registros por módulo, obtida na pré-visualização

function abrirModalBackup(modo) {
  _bkpMode = modo || 'exportar';
  _bkpPendingFile = null;
  _bkpPendingHeader = null;
  _bkpPendingCounts = null;
  _renderBkpModuleList();
  bkpSwitchTab(_bkpMode);
  document.getElementById('bkp-preview').style.display = 'none';
  openModal('modal-backup');
}

function bkpSwitchTab(modo) {
  _bkpMode = modo;
  const isExportar = modo === 'exportar';

  document.getElementById('bkp-panel-exportar').style.display = isExportar ? '' : 'none';
  document.getElementById('bkp-panel-restaurar').style.display = isExportar ? 'none' : '';

  const btnExp = document.getElementById('bkp-tab-exportar');
  const btnRes = document.getElementById('bkp-tab-restaurar');
  if (btnExp) btnExp.classList.toggle('btn-primary', isExportar);
  if (btnRes) btnRes.classList.toggle('btn-primary', !isExportar);

  const iconEl  = document.getElementById('bkp-btn-icon');
  const labelEl = document.getElementById('bkp-btn-label');
  if (iconEl)  iconEl.className = 'ti ' + (isExportar ? 'ti-download' : 'ti-database-import');
  if (labelEl) labelEl.textContent = isExportar ? 'Exportar selecionados' : 'Restaurar selecionados';

  const subEl = document.getElementById('bkp-modal-sub');
  if (subEl) subEl.textContent = isExportar
    ? 'Selecione os módulos para exportar'
    : 'Carregue um arquivo e escolha o que restaurar';
}

function _renderBkpModuleList() {
  const container = document.getElementById('bkp-module-list');
  if (!container) return;

  container.innerHTML = _BKP_MODULES.map(m => {
    const count = (state[m.key] || []).length;
    const checked = _bkpSelected.has(m.key);
    return `
      <label style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:var(--surface2);
        border-radius:8px;cursor:pointer;border:1.5px solid ${checked ? 'var(--accent)' : 'transparent'};
        transition:border-color .15s" id="bkp-row-${m.key}">
        <input type="checkbox" ${checked ? 'checked' : ''} style="display:none"
          id="bkp-chk-${m.key}" onchange="bkpToggleModule('${m.key}')">
        <span style="width:30px;height:30px;border-radius:7px;display:flex;align-items:center;justify-content:center;
          background:color-mix(in srgb, ${m.color} 15%, transparent);color:${m.color};font-size:15px;flex-shrink:0">
          <i class="ti ${m.icon}"></i>
        </span>
        <span style="flex:1;font-size:13px;font-weight:500;color:var(--text1)">${m.label}</span>
        <span style="font-size:11px;font-family:var(--mono);color:var(--text3);background:var(--surface3);
          padding:2px 7px;border-radius:5px">${count.toLocaleString('pt-BR')} reg.</span>
        <i class="ti ${checked ? 'ti-square-check-filled' : 'ti-square'}" style="color:${checked ? 'var(--accent)' : 'var(--text3)'}"></i>
      </label>`;
  }).join('');
}

function bkpToggleModule(key) {
  if (_bkpSelected.has(key)) {
    _bkpSelected.delete(key);
  } else {
    _bkpSelected.add(key);
  }
  // Re-render somente a linha alterada para melhor performance
  const row = document.getElementById('bkp-row-' + key);
  const mod = _BKP_MODULES.find(m => m.key === key);
  if (row && mod) {
    const checked = _bkpSelected.has(key);
    row.style.borderColor = checked ? 'var(--accent)' : 'transparent';
    const icon = row.querySelector('.ti-square-check-filled, .ti-square');
    if (icon) { icon.className = 'ti ' + (checked ? 'ti-square-check-filled' : 'ti-square'); icon.style.color = checked ? 'var(--accent)' : 'var(--text3)'; }
  }
}

function bkpSelectAll(select) {
  _BKP_MODULES.forEach(m => {
    const chk = document.getElementById('bkp-chk-' + m.key);
    if (chk) chk.checked = select;
    if (select) _bkpSelected.add(m.key); else _bkpSelected.delete(m.key);
  });
  _renderBkpModuleList();
}

function bkpConfirmar() {
  if (_bkpMode === 'exportar') {
    _exportarModulos();
  } else {
    _restaurarModulosConfirmar();
  }
}

// ── EXPORTAR ─────────────────────────────────────────────────────────────────

function _exportarModulos() {
  if (_bkpSelected.size === 0) {
    toast('Selecione ao menos um módulo para exportar', 'error');
    return;
  }

  try {
    const now   = new Date();
    const stamp = localISODate(now) + '_'
      + String(now.getHours()).padStart(2,'0')
      + String(now.getMinutes()).padStart(2,'0');

    const lsGet = key => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch(e) { return null; } };

    // Filtra dados de um módulo antes de exportar/contar. Hoje só afeta
    // invJustificativas: uma justificativa "vazia" (registrada em branco,
    // ver modal em lote/individual — campos deixaram de ser obrigatórios)
    // não tem nenhuma informação real e não deveria ir pro backup — se
    // for restaurada depois, uma entrada vazia pode SOBRESCREVER uma
    // justificativa de verdade que exista nesse meio-tempo.
    const _bkpFiltrarModulo = (key, arr) => {
      if (key !== 'invJustificativas') return arr;
      return (arr || []).filter(rec => !!(rec && (rec.op || rec.fiscal || rec.saldo || rec.custoMedioSap || rec.documentoSap)));
    };

    // Metadados do arquivo
    const selectedKeys = [..._bkpSelected];
    const header = {
      _version:    'analyticsys_backup_v3',
      _exportedAt: now.toLocaleString('pt-BR'),
      _modules:    selectedKeys,
      _counts:     {},
    };
    selectedKeys.forEach(k => { header._counts[k] = _bkpFiltrarModulo(k, state[k]).length; });

    // Inclui dados auxiliares sempre
    header._notas      = lsGet('analyticsys_notes_v2');
    header._atalhos    = lsGet('analyticsys_shortcuts_v1');
    header._fechamento = lsGet('analyticsys_fech_v1');

    // Constrói JSON em partes (evita limite de string)
    const parts = [];
    parts.push(JSON.stringify(header).slice(0, -1)); // remove }

    for (const key of selectedKeys) {
      const arr = _bkpFiltrarModulo(key, state[key]);
      parts.push(',"' + key + '":');
      if (arr.length === 0) {
        parts.push('[]');
      } else {
        parts.push('[');
        const CHUNK = 5000;
        for (let i = 0; i < arr.length; i += CHUNK) {
          const slice = arr.slice(i, i + CHUNK);
          if (i > 0) parts.push(',');
          parts.push(JSON.stringify(slice).slice(1, -1));
        }
        parts.push(']');
      }
    }

    parts.push('}');

    const blob = new Blob(parts, { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    // Se exportação parcial, inclui nomes dos módulos no nome do arquivo
    const suffix = selectedKeys.length === _BKP_MODULES.length
      ? 'completo'
      : selectedKeys.join('-');
    a.download = `analyticsys_backup_${suffix}_${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);

    closeModal('modal-backup');
    const total = selectedKeys.reduce((s, k) => s + _bkpFiltrarModulo(k, state[k]).length, 0);
    toast(`Backup exportado — ${selectedKeys.length} módulo(s), ${total.toLocaleString('pt-BR')} registros`);
  } catch(err) {
    console.error('Erro ao exportar backup:', err);
    toast('Erro ao gerar backup — tente novamente.', 'error');
  }
}

// ── RESTAURAR ────────────────────────────────────────────────────────────────

function bkpHandleDrop(event) {
  const file = event.dataTransfer?.files?.[0];
  if (file) _bkpCarregarArquivo(file);
}

function restaurarBackupModular(file) {
  if (!file) return;
  const modal = document.getElementById('modal-backup');
  if (!modal || !modal.classList.contains('open')) {
    abrirModalBackup('restaurar');
    setTimeout(() => _bkpCarregarArquivo(file), 100);
  } else {
    _bkpCarregarArquivo(file);
  }
}

async function _bkpCarregarArquivo(file) {
  if (!file) return;

  const previewEl = document.getElementById('bkp-preview');
  if (previewEl) previewEl.style.display = 'none';

  const sizeMB = file.size / (1024 * 1024);
  const isBig = file.size > 20 * 1024 * 1024; // acima de ~20MB, mostra overlay com progresso

  if (isBig) {
    showLoadingOverlay('Lendo backup', 'Analisando o arquivo selecionado...');
    if (typeof loadingShowSteps === 'function') loadingShowSteps([
      { id: 'bkp-scan', icon: 'ti-file-search', label: 'Lendo cabeçalho e contando registros' },
    ]);
    await nextFrame();
  }

  try {
    const result = await _bkpParseStreaming(file, {
      wantedBigKeys: new Set(), // pré-visualização: só contar, sem materializar os registros
      onProgress: (frac) => {
        if (!isBig) return;
        _lbarSet(Math.round(frac * 100));
        updateLoadingOverlay(`Analisando... ${(frac * 100).toFixed(0)}% (${(sizeMB * frac).toFixed(0)} MB de ${sizeMB.toFixed(0)} MB)`);
      }
    });

    const { header, counts } = result;

    if (typeof header !== 'object' || header === null) {
      toast('Arquivo inválido — não é um backup AnalyticSys', 'error');
      return;
    }

    // Detecta módulos disponíveis no arquivo (com base no que foi de fato encontrado)
    const available = _BKP_MODULES.filter(m => counts[m.key] !== undefined);
    if (available.length === 0) {
      toast('Arquivo não contém dados reconhecíveis', 'error');
      return;
    }

    _bkpPendingFile   = file;
    _bkpPendingHeader = header;
    _bkpPendingCounts = counts;

    if (isBig) { _lstepSet('bkp-scan', 'done'); _lbarSet(100); }

    // Garante que o modal está no modo restaurar
    if (_bkpMode !== 'restaurar') bkpSwitchTab('restaurar');

    // Renderiza preview com checkboxes dos módulos disponíveis
    const listEl = document.getElementById('bkp-preview-list');
    if (!previewEl || !listEl) return;

    const expAt = header._exportedAt ? `Exportado em: ${header._exportedAt}` : '';
    const version = header._version || 'v1';

    listEl.innerHTML = `
      <div style="padding:8px 12px;background:var(--surface3);border-radius:8px;font-size:11px;
        color:var(--text3);display:flex;gap:16px;flex-wrap:wrap;margin-bottom:4px">
        <span><i class="ti ti-tag" style="margin-right:3px"></i>${version}</span>
        ${expAt ? `<span><i class="ti ti-clock" style="margin-right:3px"></i>${expAt}</span>` : ''}
        <span><i class="ti ti-database" style="margin-right:3px"></i>${available.length} módulo(s) no arquivo</span>
        <span><i class="ti ti-file" style="margin-right:3px"></i>${sizeMB.toFixed(sizeMB < 10 ? 1 : 0)} MB</span>
      </div>
      ${available.map(m => {
        const count = counts[m.key] || 0;
        const atualCount = (state[m.key] || []).length;
        return `
        <label style="display:flex;align-items:center;gap:10px;padding:7px 12px;background:var(--surface2);
          border-radius:8px;cursor:pointer;border:1.5px solid var(--accent);transition:border-color .15s"
          id="bkp-rst-row-${m.key}">
          <input type="checkbox" checked style="display:none"
            id="bkp-rst-chk-${m.key}" onchange="bkpToggleRestoreModule('${m.key}')">
          <span style="width:28px;height:28px;border-radius:7px;display:flex;align-items:center;justify-content:center;
            background:color-mix(in srgb, ${m.color} 15%, transparent);color:${m.color};font-size:14px;flex-shrink:0">
            <i class="ti ${m.icon}"></i>
          </span>
          <span style="flex:1">
            <span style="font-size:13px;font-weight:500;color:var(--text1);display:block">${m.label}</span>
            <span style="font-size:10px;color:var(--text3);font-family:var(--mono)">
              ${count.toLocaleString('pt-BR')} no backup
              ${atualCount > 0 ? ` · ${atualCount.toLocaleString('pt-BR')} atuais serão substituídos` : '· (módulo vazio)'}
            </span>
          </span>
          <i class="ti ti-square-check-filled" style="color:var(--accent)" id="bkp-rst-icon-${m.key}"></i>
        </label>`;
      }).join('')}
    `;

    previewEl.style.display = '';

  } catch (err) {
    console.error('[Backup] Erro ao ler arquivo para restauração:', err);
    toast('Falha ao ler o arquivo: JSON inválido ou corrompido', 'error');
  } finally {
    if (isBig) {
      hideLoadingOverlay('Leitura concluída');
      if (typeof loadingHideSteps === 'function') loadingHideSteps();
    }
  }
}

function bkpToggleRestoreModule(key) {
  const chk  = document.getElementById('bkp-rst-chk-' + key);
  const row  = document.getElementById('bkp-rst-row-' + key);
  const icon = document.getElementById('bkp-rst-icon-' + key);
  if (!chk) return;
  const checked = chk.checked;
  if (row)  row.style.borderColor  = checked ? 'var(--accent)' : 'transparent';
  if (icon) { icon.className = 'ti ' + (checked ? 'ti-square-check-filled' : 'ti-square'); icon.style.color = checked ? 'var(--accent)' : 'var(--text3)'; }
}

async function _restaurarModulosConfirmar() {
  if (!_bkpPendingFile) {
    toast('Nenhum arquivo carregado. Selecione um backup primeiro.', 'error');
    return;
  }

  const file   = _bkpPendingFile;
  const counts = _bkpPendingCounts || {};

  // Coleta módulos marcados para restaurar
  const toRestore = _BKP_MODULES.filter(m => {
    const chk = document.getElementById('bkp-rst-chk-' + m.key);
    return chk && chk.checked && counts[m.key] !== undefined;
  });

  if (toRestore.length === 0) {
    toast('Selecione ao menos um módulo para restaurar', 'error');
    return;
  }

  const totalNovo   = toRestore.reduce((s, m) => s + (counts[m.key] || 0), 0);
  const totalAtual  = toRestore.reduce((s, m) => s + (state[m.key] || []).length, 0);
  const moduloNomes = toRestore.map(m => m.label).join(', ');

  const msg = totalAtual > 0
    ? `Restaurar ${toRestore.length} módulo(s): ${moduloNomes}?\n\nIsso substituirá ${totalAtual.toLocaleString('pt-BR')} registros atuais por ${totalNovo.toLocaleString('pt-BR')} do backup. Esta ação não pode ser desfeita.`
    : `Restaurar ${toRestore.length} módulo(s): ${moduloNomes}?\n\n${totalNovo.toLocaleString('pt-BR')} registros serão carregados.`;

  if (!confirm(msg)) return;

  closeModal('modal-backup');

  const sizeMB = file.size / (1024 * 1024);

  showLoadingOverlay('Restaurando backup', 'Lendo e processando o arquivo...');
  if (typeof loadingShowSteps === 'function') loadingShowSteps([
    { id: 'bkp-restore', icon: 'ti-database-import', label: `Lendo e restaurando ${toRestore.length} módulo(s)` },
    { id: 'bkp-index',   icon: 'ti-list-search',     label: 'Reconstruindo índices' },
    { id: 'bkp-save',    icon: 'ti-device-floppy',   label: 'Salvando estado' },
    { id: 'bkp-render',  icon: 'ti-layout',          label: 'Atualizando interface' },
  ]);
  await nextFrame();

  try {
    _lstepSet('bkp-restore', 'running'); _lbarSet(0);

    // Lê o arquivo em streaming, materializando apenas os módulos selecionados
    // (mais 'acoesRelatorio', mantido por compatibilidade com backups antigos).
    // Os módulos não selecionados são apenas percorridos/contados — nunca
    // convertidos em objetos — o que também acelera restaurações parciais.
    const wantedBigKeys = new Set([...toRestore.map(m => m.key), 'acoesRelatorio']);
    const { header, data } = await _bkpParseStreaming(file, {
      wantedBigKeys,
      onProgress: (frac) => {
        // Reserva os últimos ~30% da barra para índices/salvamento/render abaixo
        _lbarSet(Math.round(frac * 65));
        updateLoadingOverlay(`Lendo backup... ${(frac * 100).toFixed(0)}% (${(sizeMB * frac).toFixed(0)} MB de ${sizeMB.toFixed(0)} MB)`);
      }
    });

    // Aplica os módulos selecionados
    toRestore.forEach(m => {
      if (!Array.isArray(data[m.key])) return;
      if (m.key === 'invJustificativas') {
        // Restaura só as justificativas PREENCHIDAS do backup (defensivo —
        // backups antigos, de antes desse filtro existir na exportação,
        // ainda podem ter entradas vazias), e MESCLA por chave em cima do
        // que já existe hoje — nunca substitui a lista inteira. Uma
        // justificativa que existe agora mas não está no backup (feita
        // DEPOIS que o backup foi tirado) continua intacta; uma que existe
        // nos dois lugares é sobrescrita pelo valor do backup, que é
        // literalmente o que "restaurar aquele módulo" pede pra fazer.
        // Isso evita o cenário que já aconteceu: restaurar um backup
        // antigo apagando justificativas feitas depois dele.
        const atual = new Map((state.invJustificativas || []).map(r => [r.k, r]));
        data.invJustificativas
          .filter(rec => !!(rec && (rec.op || rec.fiscal || rec.saldo || rec.custoMedioSap || rec.documentoSap)))
          .filter(rec => !_periodoFechadoDaChaveInv(rec.k)) // mês fechado não muda por restauração
          .forEach(rec => { if (rec && rec.k) atual.set(rec.k, rec); });
        state.invJustificativas = [...atual.values()];
      } else {
        state[m.key] = periodoPreservarFechados(m.key, state[m.key], data[m.key]);
      }
    });

    // Backfill de id nos módulos grandes restaurados (Fase 4) — mesmo motivo
    // do fluxo de backup legado: um backup anterior a esta atualização não
    // tem id nos registros, e sem isso eles ficariam sem sincronizar com a
    // nuvem até o próximo reload da página.
    ['entradas', 'saidas', 'lancamentos', 'sap', 'custosSap'].forEach(key => {
      if (!Array.isArray(state[key])) return;
      state[key] = state[key].map(item => (item && item.id) ? item : { ...item, id: gerarIdRegistro() });
    });

    // Restaura acoesRelatorio se presente no arquivo (compatibilidade com backups antigos)
    if (Array.isArray(data.acoesRelatorio)) {
      state.acoesRelatorio = data.acoesRelatorio;
    }
    _lstepSet('bkp-restore', 'done'); _lbarSet(70);

    // Reprocessa índices
    _lstepSet('bkp-index', 'running');
    invalidateMaterialLookup();
    invalidateFilialLookup();
    invalidateLancIndex();
    invalidateSapIndex();
    invalidateSaidasIndex();
    if (typeof invalidateAllSearchIndexes === 'function') invalidateAllSearchIndexes();
    if (typeof reaplicarPadronizacaoMateriais === 'function') reaplicarPadronizacaoMateriais();
    // Se os overrides de Ajuste de Fechamento Mensal foram restaurados, o
    // cache (Set derivado) precisa ser invalidado — senão o sistema continua
    // aplicando as decisões antigas até a próxima mutação.
    if (typeof invalidateFechOverrideCache === 'function') invalidateFechOverrideCache();
    _lstepSet('bkp-index', 'done'); _lbarSet(80);

    // Se as justificativas do Inventário foram restauradas, força o módulo a
    // re-hidratar seu mapa em memória a partir do novo state — senão o
    // próximo salvamento (_invSyncJustificativasToState) sobrescreveria os
    // dados recém-restaurados. Fica após o rebuild de índices para que a
    // eventual regeneração da tabela use os índices já atualizados.
    if (toRestore.some(m => m.key === 'invJustificativas') && typeof window._invReloadJustificativas === 'function') {
      window._invReloadJustificativas();
    }

    // Restaura dados auxiliares do localStorage
    const lsSet = (key, val) => { try { if (val !== null && val !== undefined) localStorage.setItem(key, JSON.stringify(val)); } catch(e) {} };
    lsSet('analyticsys_notes_v2',     header._notas);
    lsSet('analyticsys_shortcuts_v1', header._atalhos);
    lsSet('analyticsys_fech_v1',      header._fechamento);

    _lstepSet('bkp-save', 'running'); _lbarSet(90);
    await persistStateNow();
    _lstepSet('bkp-save', 'done');

    _lstepSet('bkp-render', 'running'); _lbarSet(97);
    if (typeof renderAll === 'function') renderAll();
    if (typeof updateImportPrereqUI === 'function') updateImportPrereqUI();
    _lstepSet('bkp-render', 'done'); _lbarSet(100);

    const info = header._exportedAt ? ` (exportado em ${header._exportedAt})` : '';
    setTimeout(() => toast(`${toRestore.length} módulo(s) restaurado(s)${info} — ${totalNovo.toLocaleString('pt-BR')} registros`), 300);

    _bkpPendingFile   = null;
    _bkpPendingHeader = null;
    _bkpPendingCounts = null;

  } catch (err) {
    console.error('[Backup] Erro durante a restauração:', err);
    setTimeout(() => toast('Erro durante a restauração. Os dados podem não ter sido salvos corretamente.', 'error'), 300);

  } finally {
    hideLoadingOverlay('Backup restaurado');
    if (typeof loadingHideSteps === 'function') loadingHideSteps();
  }
}

Object.assign(window, {
  abrirModalBackup, bkpSwitchTab, bkpToggleModule, bkpSelectAll, bkpConfirmar,
  bkpHandleDrop, restaurarBackupModular, bkpToggleRestoreModule,
  exportarDados: _exportarModulos // mantém compatibilidade com chamadas externas
});

  function makeResizable(table) {
  if (!table) return;
  const ths = table.querySelectorAll('thead th');
  ths.forEach(th => {
    if (th.querySelector('.col-resizer')) return;
    const resizer = document.createElement('div');
    resizer.className = 'col-resizer';
    th.appendChild(resizer);

    let startX, startW;
    resizer.addEventListener('mousedown', e => {
      startX = e.clientX;
      startW = th.offsetWidth;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      function onMove(ev) {
        const newW = Math.max(60, startW + (ev.clientX - startX));
        th.style.width = newW + 'px';
        th.style.minWidth = newW + 'px';
      }
      function onUp() {
        resizer.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        // O click do mouseup ainda vai borbulhar até o <th>. Em cabeçalhos
        // ordenáveis isso reordenaria a tabela no fim de todo arraste de
        // largura — a marca abaixo é lida (e só existe até o click passar)
        // por quem trata a ordenação, ex.: sortMicroTable em analitico.js.
        th.dataset.justResized = '1';
        setTimeout(() => { delete th.dataset.justResized; }, 0);
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      e.preventDefault();
    });
  });
}

function initResizable() {
  qsa('.table-scroll table').forEach(makeResizable);
  qsa('.micro-table-wrap table').forEach(makeResizable);
}

function _importStatusBadge(r) {
  const s = r.status || 'Importado';
  const tip = r.statusTip ? ` title="${escapeHtml(r.statusTip)}"` : '';
  const cfg = {
    'Salvo':            { cls:'badge-green',  icon:'ti-circle-check',    label:'Salvo'           },
    'Importado':        { cls:'badge-green',  icon:'ti-circle-check',    label:'Importado'       },
    'Sem persistência': { cls:'badge-amber',  icon:'ti-alert-triangle',  label:'Sem persistência'},
    'Parcial':          { cls:'badge-teal',   icon:'ti-adjustments',     label:'Parcial'         },
    'Já existia':       { cls:'badge-teal',   icon:'ti-minus',           label:'Já existia'      },
    'Erro':             { cls:'badge-red',    icon:'ti-circle-x',        label:'Erro'            },
    'Processando':      { cls:'badge-purple', icon:'ti-loader',          label:'Processando'     },
    'Abortado':         { cls:'badge-red',    icon:'ti-player-stop',     label:'Abortado'        },
  };
  const c = cfg[s] || { cls:'badge-green', icon:'ti-circle-check', label: s };
  return `<span class="badge ${c.cls}"${tip} style="display:inline-flex;align-items:center;gap:4px;cursor:${r.statusTip?'help':'default'}">
    <i class="ti ${c.icon}" style="font-size:11px"></i>${c.label}
  </span>`;
}

function renderImports() {
  const tb = document.getElementById('tb-imports');
  if (!tb) return;

  const { data, pageData } = getListPageData('imports');
  updateListPageInfo('imports');

  if (!data.length) {
    tb.innerHTML = '<tr><td colspan="6"><div class="empty-state"><i class="ti ti-file-off"></i><p>Nenhum arquivo importado ainda.</p></div></td></tr>';
    return;
  }

  tb.innerHTML = pageData.map(r => `
      <tr>
        <td>${r.arquivo || '—'}</td>
        <td><span class="badge badge-purple">${r.modulo || '—'}</span></td>
        <td class="td-mono">
          ${r.registros ?? 0}
          ${r.totalArquivo && r.totalArquivo > r.registros
            ? `<span style="font-size:10px;color:var(--text3);font-family:var(--mono);margin-left:4px" title="Arquivo continha ${(r.totalArquivo).toLocaleString('pt-BR')} registros no total">(de ${(r.totalArquivo).toLocaleString('pt-BR')})</span>`
            : ''}
        </td>
        <td class="td-muted">${r.dataHora || '—'}</td>
        <td>${_importStatusBadge(r)}</td>
        <td style="width:56px">
          <button class="btn-icon danger" title="Excluir importação"
            onclick="excluirImportacao('${r.id}')">
            <i class="ti ti-trash"></i>
          </button>
        </td>
      </tr>
    `).join('');
  makeResizable(tb.closest('table'));
  injectColFilterButtons(tb.closest('table'), 'imports');
  updateImportPrereqUI();
}

// Sidebar expand/collapse via hover — controla classe .expanded
(function() {
  function initSidebarHover() {
    const sidebar = document.getElementById('main-sidebar');
    if (!sidebar) return;
    sidebar.addEventListener('mouseenter', function() {
      sidebar.classList.add('expanded');
    });
    sidebar.addEventListener('mouseleave', function() {
      sidebar.classList.remove('expanded');
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSidebarHover);
  } else {
    initSidebarHover();
  }
})();


// ── Busca nas listas .mp-lista e nos filtros .micro-filter (Operações, Acordos,
// Reposições) sem redesenhar a tela a cada letra (26/11/2026) ─────────────────
// Busca dentro do filtro (Regional, Central…): só esconde as opções que não
// batem. As marcadas continuam marcadas; nada é redesenhado.
function mfFiltrarOpcoes(input) {
  const box = input?.closest('.micro-filter-dropdown')?.querySelector('.micro-filter-options');
  if (!box) return;
  const q = normalizeText(input.value).toLowerCase();
  let n = 0;
  box.querySelectorAll('.micro-filter-option').forEach(l => {
    const ok = !q || normalizeText(l.textContent).toLowerCase().includes(q);
    l.style.display = ok ? '' : 'none';
    if (ok) n++;
  });
  let vazio = box.querySelector('.mf-vazio');
  if (!n && box.querySelector('.micro-filter-option')) {
    if (!vazio) box.insertAdjacentHTML('beforeend', '<div class="mf-vazio" style="padding:12px 10px;color:var(--text3);font-size:13.5px;text-align:center">Nenhum resultado</div>');
  } else vazio?.remove();
}
// Busca da lista: troca só o que vem abaixo do campo de busca (o campo fica,
// com o foco e o cursor). `html` = a lista inteira desenhada de novo. Devolve
// false se a lista está recolhida (sem campo) — aí quem chama redesenha tudo.
function mpTrocarCorpoLista(lista, html) {
  if (!lista?.firstElementChild?.classList.contains('mp-lista-head')) return false;
  const t = document.createElement('div');
  t.innerHTML = html;
  const nova = t.querySelector('.mp-lista');
  if (!nova?.firstElementChild?.classList.contains('mp-lista-head')) return false;
  [...lista.children].slice(1).forEach(c => c.remove());
  [...nova.children].slice(1).forEach(c => lista.appendChild(c));
  const dd = lista.querySelector('.mp-lista-head .mpdd'), nd = nova.querySelector('.mp-lista-head .mpdd');
  if (dd && nd) dd.replaceWith(nd); // os números do menu mudam com a busca
  return true;
}

// Menu da lista (Operações, Acordos, Reposições, Registros): colado à esquerda
// da busca, no lugar da antiga faixa de sub-abas (Hugo, 04/12/2026).
// itens: [chave, ícone, rótulo, número?, dica?]; chave null = título de seção.
// acao(chave) devolve os atributos do clique (onclick=… ou data-*).
function mpDropdown(itens, ativo, acao) {
  const cur = itens.find(i => i[0] != null && i[0] === ativo) || itens.find(i => i[0] != null);
  const corpo = ([, ic, rot, n]) => `<i class="ti ${ic}"></i><span class="mpdd-rot">${rot}</span>${n == null ? '' : `<b>${n}</b>`}`;
  return `<span class="mpdd"><button type="button" class="mpdd-btn" aria-haspopup="listbox" aria-expanded="false" onclick="mpDropdownAbrir(this)">${corpo(cur)}<i class="ti ti-chevron-down mpdd-chev"></i></button>
    <span class="mpdd-menu" role="listbox">${itens.map(it => it[0] == null ? `<span class="mpdd-sec">${it[2]}</span>`
      : `<button type="button" role="option" aria-selected="${it[0] === ativo}" class="mpdd-item${it[0] === ativo ? ' on' : ''}" ${acao(it[0])}${it[4] ? ` title="${it[4]}"` : ''}>${corpo(it)}</button>`).join('')}</span></span>`;
}
// O menu aberto vai para o <body> (fica por cima de tudo, sem corte da lista nem
// contexto de empilhamento dos pais) e volta para o seu .mpdd ao fechar.
let _mpddAberto = null;
function mpDropdownFechar() {
  if (!_mpddAberto) return;
  const { dd, m } = _mpddAberto; _mpddAberto = null;
  m.classList.remove('open'); dd.appendChild(m);
  dd.classList.remove('open'); dd.firstElementChild.setAttribute('aria-expanded', 'false');
}
function mpDropdownAbrir(btn) {
  const dd = btn.parentElement, abrir = !dd.classList.contains('open');
  mpDropdownFechar();
  if (!abrir) return;
  const r = btn.getBoundingClientRect(), m = dd.querySelector('.mpdd-menu');
  m.style.cssText = `top:${r.bottom + 4}px;left:${r.left}px`;
  document.body.appendChild(m); m.classList.add('open'); _mpddAberto = { dd, m };
  dd.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
}
document.addEventListener('click', e => { if (!e.target.closest?.('.mpdd-btn')) mpDropdownFechar(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') mpDropdownFechar(); });
window.addEventListener('scroll', e => { if (!e.target.closest?.('.mpdd-menu')) mpDropdownFechar(); }, true);
window.addEventListener('resize', mpDropdownFechar);
