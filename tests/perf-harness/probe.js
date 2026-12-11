// Carregado por último (defer), antes do DOMContentLoaded: envolve as globais
// do sistema com cronômetro, gera a base (#populate) ou roda boot + roteiro (#boot).
(function () {
  const H = window.__H;
  const now = () => performance.now();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const MB = b => Math.round(b / 1048576);
  const heap = () => (performance.memory ? MB(performance.memory.usedJSHeapSize) : null);

  // ── Cronômetro das globais ────────────────────────────────────────────
  let persistPendenteAte = 0, gravacoesEmCurso = 0;
  function rec(name, t0, sync, err) {
    const ms = now() - t0;
    const c = H.calls[name] || (H.calls[name] = { n: 0, total: 0, max: 0, primeiras: [] });
    c.n++; c.total += ms; if (ms > c.max) c.max = ms;
    if (c.primeiras.length < 12) c.primeiras.push({ t: Math.round(t0), ms: Math.round(ms), sync: sync == null ? undefined : Math.round(sync), err: err || undefined });
  }
  function wrap(name) {
    const f = window[name];
    if (typeof f !== 'function') { H.naoEncontradas = (H.naoEncontradas || []).concat(name); return; }
    window[name] = function (...args) {
      const t0 = now();
      if (name === 'persist') persistPendenteAte = t0 + 1700;
      if (name === 'persistStateNow' || name === '_gravarEstadoAgora') gravacoesEmCurso++;
      let r;
      try { r = f.apply(this, args); }
      catch (e) { if (name === 'persistStateNow' || name === '_gravarEstadoAgora') gravacoesEmCurso--; rec(name, t0, null, String(e).slice(0, 120)); throw e; }
      if (r && typeof r.then === 'function') {
        const s = now() - t0;
        return r.then(v => { if (name === 'persistStateNow' || name === '_gravarEstadoAgora') gravacoesEmCurso--; rec(name, t0, s); return v; },
                      e => { if (name === 'persistStateNow' || name === '_gravarEstadoAgora') gravacoesEmCurso--; rec(name, t0, s, String(e).slice(0, 120)); throw e; });
      }
      if (name === 'persistStateNow') gravacoesEmCurso--;
      rec(name, t0, null);
      return r;
    };
  }
  ['loadState', 'loadSapChunks', 'applySavedState', 'reconcilePendingDeletes', 'checarWipePendente',
   'restaurarBackupCondensadoSeNecessario', 'baseSync', 'migrarCategoriaLegadaMateriais',
   'reaplicarPadronizacaoMateriais', 'padraoAdmAposBoot', 'getLancIndex', 'getSapIndex', 'notifSync',
   '_rodarAnaliticoCore', 'updateDashboard', 'updateParamGerais', 'renderFiliais', 'renderMateriais', 'navigate',
   'renderPage', 'renderModule', 'renderSAP', 'renderSapSummary', 'getSapDuplicateKeys', 'buildDashboardGerencialResults',
   'persist', 'persistStateNow', '_gravarEstadoAgora', 'buildStateSnapshot', 'saveSapChunks', 'compactSapRecords', 'muralRender',
   'processImportedRows', '_mergeWithConflictCheck', '_mergeDedup', 'renderImports', 'renderAll',
   'calcPendentesIntegracao', 'getSapByCentralInPeriod', '_buildLancIndex', '_buildSapIndex', '_emergencySave'
  ].forEach(wrap);

  const passos = [];
  const _lstep = window._lstepSet;
  window._lstepSet = function (id, st) { passos.push([id, st, Math.round(now()), heap()]); return _lstep.apply(this, arguments); };
  let prontoEm = null;
  const _hide = window.hideLoadingOverlay;
  window.hideLoadingOverlay = function (status) { if (status === 'Sistema pronto' && prontoEm == null) prontoEm = now(); return _hide.apply(this, arguments); };

  // ── Espera até a tela ficar livre ─────────────────────────────────────
  // Livre = sem overlay, sem gravação pendente/em curso e 1,5 s sem travada.
  async function esperarLivre(t0, limiteMs = 900000) {
    let ocupadoAte = now();
    for (;;) {
      await sleep(100);
      const t = now();
      const ocupado = (typeof isLoadingOverlayVisible === 'function' && isLoadingOverlayVisible()) ||
        t < persistPendenteAte || gravacoesEmCurso > 0 || (typeof persistInFlight !== 'undefined' && persistInFlight) || (typeof _gravacaoAtual !== 'undefined' && !!_gravacaoAtual);
      if (ocupado) ocupadoAte = t;
      const ultGap = H.gaps.length ? H.gaps[H.gaps.length - 1][0] : 0;
      const fim = Math.max(ocupadoAte, ultGap);
      if (!ocupado && t - fim > 1500) return { fim, timeout: false };
      if (t - t0 > limiteMs) return { fim: t, timeout: true };
    }
  }
  function travadas(t0, t1) {
    let max = 0, soma = 0, n200 = 0;
    for (const [t, g] of H.gaps) {
      if (t < t0 || t > t1 + 60) continue;
      if (g > max) max = g;
      if (g > 50) soma += g;
      if (g > 200) n200++;
    }
    return { maiorTravadaMs: max, telaPresaMs: Math.round(soma), travadasAcima200ms: n200 };
  }

  // ── Base sintética (semente fixa → mesma base em toda execução) ─────────
  function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const R = rng(20261201);
  const pick = a => a[Math.floor(R() * a.length)];
  const p2 = n => String(n).padStart(2, '0');
  const DATAS = [];
  for (let d = new Date(2025, 0, 1); d < new Date(2026, 11, 1); d.setDate(d.getDate() + 1)) DATAS.push(`${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`);
  const UFS = ['BA', 'SE', 'PE', 'AL', 'RJ'];
  const CENTRAIS = Array.from({ length: 74 }, (_, i) => ({ origem: 'C' + String(i + 1).padStart(3, '0'), alias: 'CENTRAL ' + p2(i + 1), cnpj: '', uf: UFS[i % 5], regional: 'REGIONAL ' + (1 + i % 6), created: '01/01/2025' }));
  const MATERIAIS = Array.from({ length: 180 }, (_, i) => ({ id: 'mat_h_' + i, origem: 'MAT ORIGINAL ' + String(i + 1).padStart(3, '0'), alias: 'MATERIAL ' + String(i + 1).padStart(3, '0'), codSap: String(100000 + i), categoria: CATEGORIAS_MATERIAL[i % CATEGORIAS_MATERIAL.length], created: '01/01/2025' }));
  const MOVS = [['261', 55, -1, 'Saída p/ ordem'], ['101', 15, 1, 'Entrada mercadoria'], ['201', 10, -1, 'Consumo centro custo'], ['311', 5, 1, 'Transferência'], ['601', 5, -1, 'Saída remessa'], ['262', 3, 1, 'Estorno saída'], ['102', 2, -1, 'Estorno entrada'], ['Y11', 2.5, 1, 'Ajuste fech.'], ['Y12', 2.5, -1, 'Ajuste fech.']];
  const MOV_TAB = []; MOVS.forEach(m => { for (let k = 0; k < m[1] * 2; k++) MOV_TAB.push(m); });
  const USUARIOS = Array.from({ length: 12 }, (_, i) => 'USR' + p2(i));
  const FORNEC = Array.from({ length: 40 }, (_, i) => 'FORNECEDOR ' + p2(i));
  let seqId = 0; const nid = () => 'h' + (++seqId).toString(36);
  const ts0 = Date.now() - 400 * 86400000;

  function sapRec(imp) {
    const c = pick(CENTRAIS), m = pick(MATERIAIS), mv = pick(MOV_TAB), dt = pick(DATAS);
    const peso = Math.round((50 + R() * 30000)) * mv[2], cu = Math.round((0.05 + R() * 2) * 100) / 100;
    return { id: nid(), movimento: mv[0], peso, material: m.alias, central: c.alias, dtLanc: dt, dtDoc: dt, ref: String(4500000000 + Math.floor(R() * 9e6)),
      documento: String(4900000000 + Math.floor(R() * 9e8)), usuario: pick(USUARIOS), deposito: 'D00' + Math.floor(R() * 4), dtReg: dt,
      valorTotal: Math.round(Math.abs(peso) * cu * 100) / 100, custoUnit: cu, um: 'KG', importId: imp, materialOriginal: m.origem,
      centralOriginal: c.origem, createdAt: ts0 + Math.floor(R() * 3e10), txtMov: mv[3] };
  }
  function saidaRec(imp) {
    const c = pick(CENTRAIS), m = pick(MATERIAIS), peso = Math.round(50 + R() * 30000), cu = Math.round((0.05 + R() * 2) * 100) / 100;
    return { importId: imp, central: c.alias, centralOriginal: c.origem, dtEmissao: pick(DATAS), os: String(Math.floor(R() * 9e7)), contrato: 'CT' + Math.floor(R() * 900),
      categoriaOriginal: m.categoria, categoria: m.categoria, fornecedor: pick(FORNEC), materialOriginal: m.origem, material: m.alias, peso, um: 'KG', custo: cu,
      valorTotal: Math.round(peso * cu * 100) / 100, id: nid(), createdAt: ts0 + Math.floor(R() * 3e10) };
  }
  function entradaRec(imp) {
    const c = pick(CENTRAIS), m = pick(MATERIAIS), peso = Math.round(1000 + R() * 40000), cu = Math.round((0.05 + R() * 2) * 100) / 100, dt = pick(DATAS);
    return { importId: imp, centralCompra: c.alias, centralCompraOriginal: c.origem, centralDestino: c.alias, centralDestinoOriginal: c.origem, nf: String(Math.floor(R() * 9e5)),
      dtEmissao: dt, dtDescarga: dt, fornecedor: pick(FORNEC), categoriaOriginal: m.categoria, categoria: m.categoria, materialOriginal: m.origem, material: m.alias,
      peso, um: 'KG', custo: cu, valorTotal: Math.round(peso * cu * 100) / 100, id: nid(), createdAt: ts0 + Math.floor(R() * 3e10) };
  }
  function lancRec(imp) {
    const c = pick(CENTRAIS), m = pick(MATERIAIS), peso = Math.round(50 + R() * 30000), cu = Math.round((0.05 + R() * 2) * 100) / 100;
    return { importId: imp, dtLanc: pick(DATAS), central: c.alias, centralOriginal: c.origem, fornecedor: pick(FORNEC), municipio: 'CIDADE', categoriaOriginal: m.categoria,
      categoria: m.categoria, materialOriginal: m.origem, material: m.alias, peso, um: 'KG', custo: cu, valorTotal: Math.round(peso * cu * 100) / 100, id: nid(), createdAt: ts0 + Math.floor(R() * 3e10) };
  }
  function gerarBase(scale) {
    const N = { sap: Math.round(1070000 * scale), saidas: Math.round(1030000 * scale), entradas: Math.round(100000 * scale), lancamentos: Math.round(100000 * scale) };
    const mods = { sap: ['SAP', sapRec, 40], saidas: ['Saída', saidaRec, 30], entradas: ['Entrada', entradaRec, 12], lancamentos: ['Lançamento', lancRec, 12] };
    state.filiais = CENTRAIS.map(c => ({ ...c })); state.materiais = MATERIAIS.map(m => ({ ...m }));
    state.imports = [];
    for (const [k, [mod, fn, nImp]] of Object.entries(mods)) {
      const ids = Array.from({ length: nImp }, (_, i) => `imp_${mod}_h${i}`);
      ids.forEach((id, i) => state.imports.push({ id, arquivo: `${k}_${i}.xlsx`, modulo: mod, registros: Math.round(N[k] / nImp), totalArquivo: Math.round(N[k] / nImp), dataHora: '01/11/2026 08:00:00', status: 'Salvo', statusTip: 'ok', createdAt: ts0 }));
      const arr = new Array(N[k]);
      for (let i = 0; i < N[k]; i++) arr[i] = fn(ids[i % nImp]);
      state[k] = arr;
    }
    // Casos de borda no SAP: duplicatas exatas e pares que se anulam (0,3 %).
    const extra = [];
    for (let i = 0; i < Math.round(N.sap * 0.003); i++) {
      const o = state.sap[Math.floor(R() * N.sap)];
      extra.push(i % 2 ? { ...o, id: nid() } : { ...o, id: nid(), movimento: o.movimento === '101' ? '102' : '262', peso: -o.peso });
    }
    state.sap.push(...extra);
    state.custosSap = [];
    for (const c of CENTRAIS) for (let j = 0; j < 60; j++) { const m = MATERIAIS[(j * 3) % 180]; state.custosSap.push({ id: nid(), central: c.alias, centralOriginal: c.origem, material: m.codSap, materialOriginal: m.codSap, /* Custos SAP guarda o Cód SAP em material */ ano: '2026', mes: '10', estoqueTotal: Math.round(R() * 1e5), custo: 1, valorTotal: 1, importId: 'imp_Custos SAP_h0', createdAt: ts0 }); }
    state.notifications = Array.from({ length: 150 }, (_, i) => ({ id: 'n' + i, type: 'atividade', level: 'info', title: 'Atividade ' + i, body: '', createdAt: ts0 + i, read: i % 3 === 0 }));
    state.ocorrencias = Array.from({ length: 300 }, (_, i) => ({ id: 'OC-H-' + i, numero: 'OC-HARNESS-' + (i + 1), central: pick(CENTRAIS).alias, material: pick(MATERIAIS).alias, criadoEm: ts0 + i, userId: 'harness-user', status: 'aberta', descricao: 'teste' }));
    if (new URLSearchParams(location.search).get('bordas') === '1') aplicarBordas();
    state.invJustificativas = Array.from({ length: 500 }, (_, i) => ({ k: `2026-10|||${pick(CENTRAIS).alias}|||${pick(MATERIAIS).alias}`, op: 'ok', fiscal: 0, saldo: 0 }));
    return { sap: state.sap.length, saidas: state.saidas.length, entradas: state.entradas.length, lancamentos: state.lancamentos.length, custosSap: state.custosSap.length };
  }

  // Casos de borda para provas de equivalência (não usados na série de baseline).
  function aplicarBordas() {
    const outras = CENTRAIS.map(c => c.alias);
    state.entradas.forEach((r, i) => {
      if (i % 7 === 0) { r.centralDestino = ''; r.centralDestinoOriginal = ''; }           // cai no fallback centralCompra
      else if (i % 11 === 0) { r.centralCompra = outras[(i / 11) % outras.length | 0]; }  // compra noutra central
      if (i % 13 === 0) r.um = 'TO'; else if (i % 17 === 0) r.um = 'M3';
      if (i % 29 === 0) { r.material = 'MATERIAL FORA ' + (i % 5); r.materialOriginal = r.material; }
    });
    state.saidas.forEach((r, i) => {
      if (i % 23 === 0) r.um = 'TO';
      if (i % 31 === 0) { r.material = 'MATERIAL FORA ' + (i % 5); r.materialOriginal = r.material; }
      if (i % 37 === 0) r.dtEmissao = '';                                                // data inválida
    });
    // Um material que a central usou só no passado (some do período): tira as
    // movimentações recentes de alguns pares.
    const corte = p => { const [d, m, a] = p.split('/'); return +a * 10000 + +m * 100 + +d; };
    state.sap = state.sap.filter(r => !(r.material === 'MATERIAL 007' && corte(r.dtLanc) >= 20260901));
    state.lancamentos = state.lancamentos.filter(r => !(r.material === 'MATERIAL 007' && corte(r.dtLanc) >= 20260901));
    const somePer = m => r => !(r.material === m && corte(r.dtLanc) >= 20260901);
    state.sap = state.sap.filter(somePer('MATERIAL 002')).filter(somePer('MATERIAL 010'));
    state.lancamentos = state.lancamentos.filter(somePer('MATERIAL 002')).filter(r => r.material !== 'MATERIAL 010');
  }

  // Linhas de planilha (layout posicional do importador) — metade já existe na base.
  function linhasSap(n) {
    const rows = [['Usuário', 'Tipo de movimento', 'Texto', 'Referência', 'Documento', 'Centro', 'Depósito', 'Data doc', 'Data lçto', 'Data reg', 'Material', 'Quantidade', 'UM', 'Montante']];
    for (let i = 0; i < n; i++) {
      const r = i % 2 ? state.sap[Math.floor(R() * state.sap.length)] : sapRec('x');
      rows.push([r.usuario, r.movimento, r.txtMov, r.ref, r.documento, r.centralOriginal, r.deposito, r.dtDoc, r.dtLanc, r.dtReg, r.materialOriginal, r.peso, 'KG', r.valorTotal]);
    }
    return rows;
  }
  function linhasSaidas(n) {
    const rows = [];
    for (let i = 0; i < n; i++) {
      const r = i % 2 ? state.saidas[Math.floor(R() * state.saidas.length)] : saidaRec('x');
      rows.push([r.centralOriginal, r.dtEmissao, r.os, r.contrato, r.categoriaOriginal, r.fornecedor, r.materialOriginal, '', '', '', r.peso, r.custo]);
    }
    return rows;
  }

  // ── Roteiro ───────────────────────────────────────────────────────────
  async function acao(nome, fn) {
    if (window.gc) window.gc();
    await sleep(300);
    const heapAntes = heap();
    const t0 = now();
    let syncMs = null, erro = null;
    try {
      const r = fn();
      syncMs = now() - t0;
      if (r && typeof r.then === 'function') await Promise.race([r, sleep(900000)]);
    } catch (e) { erro = String(e && (e.stack || e)).slice(0, 300); syncMs = syncMs ?? now() - t0; }
    const { fim, timeout } = await esperarLivre(t0);
    const res = { acao: nome, respostaMs: Math.round(syncMs), ateLivreMs: Math.round(fim - t0), ...travadas(t0, fim), heapAntesMB: heapAntes, heapDepoisMB: heap(), timeout, erro };
    H.out('ACAO', res);
    return res;
  }
  function hashStr(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + ':' + str.length; }
  function estavel(v) {
    return JSON.stringify(v, (k, x) => k === 'createdAt' ? undefined : x instanceof Map ? [...x.entries()].sort() : x instanceof Set ? [...x].sort() : x instanceof Date ? x.toISOString() : x);
  }
  const esperaOverlay = () => new Promise(r => { const f = () => isLoadingOverlayVisible() ? setTimeout(f, 100) : r(1); setTimeout(f, 300); });
  async function equivalencia() {
    const out = {};
    for (const [ini, fim] of [['2026-11-01', '2026-11-30'], ['2026-10-05', '2026-10-20']]) {
      for (const modo of ['regional', 'material']) {
        const t0 = now();
        await new Promise(r => rodarAnalitico(ini, fim, () => setTimeout(r, 50)));
        if (modo === 'material') await new Promise(r => anSetGroupMode('material', () => setTimeout(r, 300)));
        await esperaOverlay();
        const cont = document.getElementById('an-micro-container');
        const cards = [...(cont ? cont.querySelectorAll('.micro-filial-card') : [])];
        const html = cont ? cont.innerHTML : '';
        const pares = [...(window.__anPares || new Map()).entries()].sort((a, b) => a[0] < b[0] ? -1 : 1);
        const NOVOS = ['MATERIAL 002', 'MATERIAL 007', 'MATERIAL 010'];
        const ehNovo = k => NOVOS.some(m => k.endsWith('|' + m));
        const res = window.__analiticoResults || [];
        const val = { paresSemNovos: hashStr(estavel(pares.filter(([k]) => !ehNovo(k)))),
          paresNovos: Object.fromEntries(NOVOS.map(m => [m, pares.filter(([k]) => k.endsWith('|' + m)).length])),
          ausentesNovos: pares.filter(([k, v]) => ehNovo(k) && v.ausente).length,
          semMov: Object.fromEntries(NOVOS.map(m => [m, res.filter(r => (r.matsSemMovimento || []).includes(m)).length])),
          semMovTotal: res.reduce((a, r) => a + (r.matsSemMovimento || []).length, 0),
          htmlSemMov: (html.match(/micro-sem-mov/g) || []).length };
        if (modo === 'regional') val.porPar = Object.fromEntries(pares.map(([k, v]) => [k, hashStr(estavel(v))]));
        out[`val_${ini}_${modo}`] = val;
        out[`an_${ini}_${modo}`] = { ms: Math.round(now() - t0), html: hashStr(html), pares: hashStr(estavel(pares)), nPares: pares.length,
          porCard: cards.slice(0, 400).map(c => hashStr(c.outerHTML)) };
        if (modo === 'material') await new Promise(r => anSetGroupMode('regional', () => setTimeout(r, 300)));
      }
    }
    const t1 = now();
    anSwitchView('inventario'); invSyncMonthFromPeriod(new Date(2026, 10, 1)); await window.invGerar(); await esperaOverlay();
    const d = window._invGetDadosParaNotas();
    const alvo = Number(new URLSearchParams(location.search).get('linha') || -1);
    if (alvo >= 0) { const r = d.invRows[alvo]; const campos = {}; for (const k of Object.keys(r).sort()) campos[k] = estavel(r[k]); H.out('LINHA', { alvo, campos }); }
    out.inv = { ms: Math.round(now() - t1), rows: hashStr(estavel(d.invRows)), n: d.invRows.length, porLinha: d.invRows.map(r => hashStr(estavel(r))),
      html: hashStr(document.getElementById('inv-table')?.innerHTML || '') };
    const NOV = ['MATERIAL 002', 'MATERIAL 007', 'MATERIAL 010'];
    out.inv.porMaterialNovo = Object.fromEntries(NOV.map(m => [m, d.invRows.filter(r => r.material === m).length]));
    out.inv.semNovos = hashStr(estavel(d.invRows.filter(r => !NOV.includes(r.material))));
    out.inv.porLinhaK = Object.fromEntries(d.invRows.map(r => [r.k, hashStr(estavel(r))]));
    // Gerencial (ao vivo) de novembro
    const g = buildDashboardGerencialResults(new Date(2026, 10, 1), new Date(2026, 10, 30, 23, 59, 59), { aoVivo: true });
    out.ger = { centrais: g.length, porMaterialNovo: Object.fromEntries(NOV.map(m => [m, g.filter(r => (r.allMats || []).includes(m)).length])),
      somaPrimeiro: Math.round(g.reduce((a, r) => a + (r.somaPrimeiro || 0), 0)),
      semNovos: hashStr(estavel(g.map(r => ({ c: r.central, m: (r.allMats || []).filter(x => !NOV.includes(x)) })))) };
    out.ger.porCentral = Object.fromEntries(g.map(r => [r.central, { ini: r.somaPrimeiro, mats: Object.fromEntries((r.allMats || []).map(m => { const s0 = _anGetSapStock({ central: r.central, material: m, dtIni: new Date(2026, 10, 1) }); return [m, s0 ? s0.value : null]; })) }]));
    H.out('EQUIV', out);
  }
  // #rxmeses (11/12/2026): _muralRxMeses antigo (HEAD, old_rx.js) × novo, na mesma
  // página — igualdade par a par e tempo (mediana de 3, alternando, caches zerados).
  async function rxmeses() {
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = new URL('old_rx.js', document.currentScript?.src || location.href.replace(/[^/]*$/, '')).href; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    // Âncoras do Custos SAP em vários meses (a base só tem out/2026), com buracos
    // para exercitar a busca para trás (getEstoqueSapCustosSap cascateia).
    const mats = state.materiais;
    if (!state.custosSap.some(r => String(r.id).startsWith('rx'))) state.filiais.forEach((c, ci) => mats.forEach((m, mi) => {
      if ((ci + mi) % 3) return; // 1/3 dos pares com âncora; o resto fica sem
      for (let k = 0; k < 13; k++) {
        const d = new Date(2025, 10 + k, 1); // nov/2025 … nov/2026
        if ((ci + mi + k) % 4 === 0 || (d.getFullYear() === 2026 && d.getMonth() === 9)) continue;
        state.custosSap.push({ id: 'rx' + ci + '_' + mi + '_' + k, central: c.alias, centralOriginal: c.origem, material: m.codSap, materialOriginal: m.codSap,
          ano: String(d.getFullYear()), mes: String(d.getMonth() + 1), estoqueTotal: Math.round(((ci * 7 + mi * 13 + k * 31) % 1000) * 97.3), custo: 1, valorTotal: 1, importId: 'imp_Custos SAP_h0', createdAt: 0 });
      }
    }));
    _anClearStockCache();
    await new Promise(r => rodarAnalitico('2026-11-01', '2026-11-30', () => setTimeout(r, 50)));
    await esperaOverlay();
    const pares = [...(window.__anPares || new Map()).keys()].map(k => k.split('|'));
    const limpar = () => { _anClearStockCache(); OLD__cache.clear(); };
    const rodar = (f) => pares.map(([c, m]) => f(c, m, '', false, MP_INV_MAX, null));
    // Igualdade
    limpar(); const a = rodar(OLD__muralRxMeses);
    limpar(); const b = rodar(_muralRxMeses);
    let dif = 0, comAnc = 0, comV = 0, meses = 0; const exemplos = [];
    a.forEach((x, i) => {
      const sa = estavel(x), sb = estavel(b[i]);
      x.forEach(m => { meses++; if (m.anc) comAnc++; if (m.v != null) comV++; });
      if (sa !== sb) { dif++; if (exemplos.length < 3) exemplos.push({ par: pares[i].join('|'), antigo: sa.slice(0, 600), novo: sb.slice(0, 600) }); }
    });
    H.out('RX_EQUIV', { pares: pares.length, meses, comAncora: comAnc, comVariacao: comV, diferentes: dif, exemplos, registrosSap: state.sap.length,
      sapPorPar: +(state.sap.length / pares.length).toFixed(1), lancPorPar: +(state.lancamentos.length / pares.length).toFixed(1) });
    // 6 meses (o padrão da tela: _mpAcumPar pede só _mpMesesNecessarios())
    const solo = _mpMesesNecessarios();
    const rodar6 = (f) => pares.map(([c, m]) => f(c, m, '', false, MP_INV_MAX, solo));
    limpar(); const a6 = rodar6(OLD__muralRxMeses); limpar(); const b6 = rodar6(_muralRxMeses);
    H.out('RX_EQUIV6', { meses: [...solo], diferentes: a6.filter((x, i) => estavel(x) !== estavel(b6[i])).length });
    // Saldo inicial (compartilhado com Micro, Inventário e Gerencial): antigo × novo
    let difSt = 0, nSt = 0;
    for (const dt of [new Date(2026, 10, 1), new Date(2026, 9, 1), new Date(2026, 4, 1)]) pares.forEach(([c, m]) => {
      nSt++; if (estavel(OLD__anGetSapTheoreticalStock({ central: c, material: m, dtIni: dt })) !== estavel(_anGetSapTheoreticalStock({ central: c, material: m, dtIni: dt }))) difSt++;
    });
    H.out('RX_SALDO', { comparacoes: nSt, diferentes: difSt });
    // Onde vai o tempo (versão nova, 6 meses)
    const quebra = {};
    const embrulhar = (n) => { const f = window[n]; window[n] = function (...x) { const t0 = now(); try { return f.apply(this, x); } finally { quebra[n] = (quebra[n] || 0) + now() - t0; } }; return () => { window[n] = f; }; };
    const desfazer = ['getLastPeriodLaunchStockWithFallback', 'repartirSapPorNatureza', '_anSapAncora', 'parseDateTs', 'getCatKeyDoCadastro', 'isSapExcluidoPorFechamento'].map(embrulhar);
    limpar(); const tq = now(); rodar6(_muralRxMeses); quebra.total = now() - tq;
    desfazer.forEach(f => f());
    H.out('RX_QUEBRA', Object.fromEntries(Object.entries(quebra).map(([k, v]) => [k, Math.round(v)])));
    // Tempo: 3 rodadas alternadas; a 1ª de cada lado aquece o cache de datas.
    const t = { antigo: [], novo: [], antigo6: [], novo6: [] };
    for (let r = 0; r < 3; r++) for (const [nome, f, rr] of [['antigo', OLD__muralRxMeses, rodar], ['novo', _muralRxMeses, rodar], ['antigo6', OLD__muralRxMeses, rodar6], ['novo6', _muralRxMeses, rodar6]]) {
      limpar(); if (window.gc) window.gc(); await sleep(200);
      const t0 = now(); rr(f); t[nome].push(Math.round(now() - t0));
    }
    const med = v => v.slice().sort((x, y) => x - y)[1];
    H.out('RX_TEMPO', { ...t, m12: [med(t.antigo), med(t.novo)], ganho12: (med(t.antigo) / Math.max(1, med(t.novo))).toFixed(2) + 'x',
      m6: [med(t.antigo6), med(t.novo6)], ganho6: (med(t.antigo6) / Math.max(1, med(t.novo6))).toFixed(2) + 'x' });
  }
  // #rxmodal (11/12/2026): o payload do modal da Micro (cache da análise) × o do
  // Raio-X do material no período ('mes'), que vai passar a alimentar o modal.
  async function rxmodal() {
    await new Promise(r => rodarAnalitico('2026-11-01', '2026-11-30', () => setTimeout(r, 50)));
    await esperaOverlay();
    const cache = window.__analiticoDetailCache, campos = {};
    let n = 0, difSum = 0, difDias = 0, semRx = 0; const ex = [];
    const E = (x) => String(estavel(x === undefined ? '__undef' : x));
    const limpa = (o) => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
    for (const [k, pl] of cache) {
      if (!pl || !pl.central || String(k).includes('-mov')) continue;
      n++;
      const rx = muralRaioXCalcular(pl.central, pl.material, pl.catKey || _muralRxItem(pl.central, pl.material).catKey, 'mes', { semExplic: true });
      if (!rx) { semRx++; continue; }
      const a = limpa(pl.summary), b = limpa(rx.payload.summary);
      const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
      let d = false;
      ks.forEach(c => { if (E(a[c]) !== E(b[c])) { d = true; campos[c] = (campos[c] || 0) + 1; if (ex.length < 6) ex.push({ par: pl.central + '|' + pl.material, campo: c, modal: E(a[c]).slice(0, 160), rx: E(b[c]).slice(0, 160) }); } });
      if (d) difSum++;
      if (E(limpa(pl.days || [])) !== E(limpa(rx.payload.days || []))) { difDias++; if (ex.length < 8) { const da = pl.days || [], db = rx.payload.days || []; const i = da.findIndex((x, j) => E(limpa(x)) !== E(limpa(db[j]))); ex.push({ par: pl.central + '|' + pl.material, dia: i, nModal: da.length, nRx: db.length, modal: E(limpa(da[i] || null)).slice(0, 400), rx: E(limpa(db[i] || null)).slice(0, 400) }); } }
    }
    H.out('RX_MODAL', { pares: n, semRx, difSummary: difSum, difDias, campos, ex });
  }
  // #erros (11/12/2026): tempo do cálculo de erros de saldo e coerência com a OS
  // pendente da Micro num mês: o que a aba acha no mês ⊆ o que a Micro acha (a
  // aba usa o SAP de todas as datas, a Micro só o do período).
  async function erros() {
    const t0 = performance.now(); const c = errosSaldoCalcular(); const ms = performance.now() - t0;
    const ini = new Date(2026, 10, 1), fim = new Date(2026, 10, 30, 23, 59, 59);
    let nAba = 0, nMicro = 0, foraDaMicro = 0; const ex = [];
    for (const central of c.julgadas) {
      const { pendOS } = calcPendentesIntegracao({ central, dtIni: ini, dtFim: fim, sapNoPeriodo: getSapByCentralInPeriod(central, ini, fim) });
      const micro = new Set(pendOS.map(r => r.os + '|' + (r.material || '—')));
      nMicro += micro.size;
      c.pares.forEach(e => { if (e.central !== central) return; e.os.forEach(o => { const t = parseDateTs(o.data); if (t === null || t < +ini || t > +fim) return; nAba++; if (!micro.has(o.os + '|' + e.material)) { foraDaMicro++; if (ex.length < 5) ex.push({ central, mat: e.material, os: o.os, data: o.data }); } }); });
    }
    const perAntes = [window.__analiticoDtIni, window.__analiticoDtFim]; window.__analiticoDtIni = ini; window.__analiticoDtFim = new Date(2026, 10, 30);
    const t1 = performance.now(); _es.aba = 'abertos'; _es.carregado = true;
    document.getElementById('an-view-pane-erros').style.display = ''; renderErrosSaldo(); const msTela = performance.now() - t1;
    // Nomes de material: SAP 201 × Saídas casam? (a baixa agora é por OS + material)
    let s201 = 0, sapMats = new Set(), saiMats = new Set();
    state.sap.forEach(x => { if (normMov(x.movimento) === '201') { s201++; sapMats.add(x.material || '—'); } });
    state.saidas.forEach(x => saiMats.add(x.material || '—'));
    const comuns = [...saiMats].filter(m => sapMats.has(m)).length;
    H.out('ERROS_MAT', { s201, sapMats: sapMats.size, saiMats: saiMats.size, comuns, travados: c.travados.length, exSap: [...sapMats].slice(0, 5), exSai: [...saiMats].slice(0, 5) });
    H.out('ERROS', { ms: Math.round(ms), msTela: Math.round(msTela), pares: c.pares.size, os: [...c.pares.values()].reduce((s, e) => s + e.os.length, 0), centrais: c.julgadas.size,
      nov: { nAba, nMicro, foraDaMicro, ex }, perAntes: perAntes.map(String), osNoPer: _esOsPendentes().length, foraDoPer: _esOsPendentes().filter(o => { const t = parseDateTs(o.data); return t < +ini || t > +fim; }).length, linhasTela: document.querySelectorAll('#an-erros-container tbody tr').length, saidas: state.saidas.length, sap: state.sap.length });
  }
  // #rxmodalui (11/12/2026): abre o Raio-X no modal da Micro e passa pelos botões.
  async function rxmodalui() {
    await new Promise(r => rodarAnalitico('2026-11-01', '2026-11-30', () => setTimeout(r, 50)));
    await esperaOverlay();
    const errosJs = []; window.addEventListener('error', e => errosJs.push(String(e.message)));
    const row = document.querySelector('#an-micro-container tr.material-row');
    const passos = {}, body = () => document.getElementById('analitico-detail-body');
    const chk = (nome, f) => { try { passos[nome] = f(); } catch (e) { passos[nome] = 'ERRO ' + String(e && (e.stack || e)).slice(0, 300); } };
    chk('abrir', () => { toggleMaterialDetail(row, null); const b = body(); return { modal: !!b.querySelector('.mo-rx-modal'), abas: [...b.querySelectorAll('.mo-rx-tab')].map(x => x.textContent), cards: !!b.querySelector('.analitico-detail-summary'), arm: !!b.querySelector('.mo-dr-arm'), grafico: !!b.querySelector('.mo-rx-chart, svg'), tabela: !!b.querySelector('.mo-dr-mov table'), enviar: !!b.querySelector('[onclick^="muralEnviarCaso"]'), mov: !!b.querySelector('[onclick^="muralMovimentacoes"]'), explic: b.textContent.includes('Explicado') }; });
    chk('semanal', () => { muralRxGran('sem'); return body().querySelector('.mo-dr-mov')?.previousElementSibling?.textContent?.slice(0, 80) || body().textContent.includes('semanal (terça a terça)'); });
    chk('inventarios', () => { muralRaioXPeriodo('invs'); return { barras: !!body().querySelector('.mo-dr-chart svg'), ctl: !!body().querySelector('.mp-meses') }; });
    chk('mesSeletor', () => { const k = _mpInvMesesDisp()[0].chave; muralInvMes(k); return { ainda: !!body().querySelector('.mo-rx-modal'), periodo: _mo.rx?.periodo }; });
    chk('abaTrat', () => { muralRxAba('trat'); return body().querySelector('.mo-dr-body')?.dataset.aba; });
    chk('expandir', () => { toggleAnaliticoDetailFullscreen(); return !!body().querySelector('.mo-rx-modal'); });
    chk('pontoClique', () => { muralRaioXPeriodo('mes'); muralMovDia(0); return !!body().querySelector('.mo-rx-modal'); });
    chk('fechar', () => { closeAnaliticoDetailModal(); return { rxModal: _mo.rxModal, vazio: body().innerHTML === '' }; });
    chk('modalComum', () => { const k = [...window.__analiticoDetailCache.keys()][0]; openAnaliticoDetailModal(k); const r = { rx: !!body().querySelector('.mo-rx-modal'), tabela: !!body().querySelector('table') }; closeAnaliticoDetailModal(); return r; });
    H.out('RX_MODALUI', { passos, errosJs });
  }
  const comOverlayOuCallback = (iniciar) => new Promise(res => { iniciar(res); });

  async function roteiro() {
    await acao('nav_sap', () => navigate('sap'));
    await acao('sap_ordenar_peso', () => moduleSortBy('sap', 'peso'));
    await acao('sap_proxima_pagina_ordenado', () => proximaPagina('sap'));
    await acao('sap_ordenar_data', () => moduleSortBy('sap', 'dtLanc'));
    await acao('sap_busca_texto_1a', () => { _moduleSortState.sap.col = null; filters.sap = 'material 01'; pages.sap = 0; renderModule('sap'); });
    await acao('sap_busca_texto_2a', () => { filters.sap = 'central 05'; pages.sap = 0; renderModule('sap'); });
    await acao('sap_limpa_busca', () => { filters.sap = ''; pages.sap = 0; renderModule('sap'); });
    for (const p of ['saidas', 'lancamentos', 'entradas', 'configuracoes', 'dashboard']) await acao('nav_' + p, () => navigate(p));
    await acao('gerencial_atualizar_nov', () => { _dgMonthState.selectedYear = 2026; _dgMonthState.selectedMonth = 10; rodarDashboardGerencial(); });
    await acao('nav_analitico', () => navigate('analitico'));
    await acao('analisar_nov', () => comOverlayOuCallback(done => rodarAnalitico('2026-11-01', '2026-11-30', done)));
    await acao('analisar_nov_2a', () => comOverlayOuCallback(done => rodarAnalitico('2026-11-01', '2026-11-30', done)));
    await acao('inventario_nov', () => { anSwitchView('inventario'); invSyncMonthFromPeriod(new Date(2026, 10, 1)); return window.invGerar(); });
    for (const p of ['ocorrencias', 'cobrancas', 'custos', 'acordos', 'reposicoes', 'solicitacoes', 'importar', 'sap']) await acao('nav_' + p, () => navigate(p));
    await acao('persist_completo', () => persist());
    await acao('persist_semSap', () => persist({ semSap: true }));
    await acao('emergency_save', () => _emergencySave());

    // Importação SAP: parse XLSX (como handleImport) + processamento.
    const nImp = Math.max(1000, Math.round(100000 * H.scale));
    let linhas = null;
    if (typeof XLSX !== 'undefined') {
      const ws0 = XLSX.utils.aoa_to_sheet(linhasSap(nImp));
      const wb0 = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb0, ws0, 'Sheet1');
      const buf = XLSX.write(wb0, { type: 'array', bookType: 'xlsx' });
      H.out('XLSX_GERADO', { linhas: nImp, bytes: buf.byteLength || buf.length });
      let ws;
      await acao('import_sap_xlsx_read', () => { const wb = XLSX.read(buf, { type: 'array', cellDates: false, dense: false }); ws = wb.Sheets[wb.SheetNames[0]]; });
      await acao('import_sap_sanitize', () => sanitizeWorksheet(ws));
      await acao('import_sap_sheet_to_json', () => { linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }); });
    } else {
      H.out('AVISO', { msg: 'XLSX (CDN) indisponível — parse não medido' });
      linhas = linhasSap(nImp);
    }
    const corpo = linhas.slice(1);
    await acao('import_sap_processar', () => { showLoadingOverlay('Importando SAP', 'harness'); return processImportedRows('SAP', corpo, 'harness_sap.xlsx', {}); });
    const saidas = linhasSaidas(nImp);
    await acao('import_saidas_processar', () => { showLoadingOverlay('Importando Saída', 'harness'); return processImportedRows('Saída', saidas, 'harness_saidas.xlsx', {}); });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    if (H.mode === 'populate') {
      await sleep(800);
      try { localStorage.clear(); } catch (_) {}
      const tg = now();
      const n = gerarBase(H.scale);
      const geracaoMs = now() - tg;
      stateHydrated = true;
      if (window.gc) window.gc();
      const h0 = heap(); H.peakHeap = 0;
      const t0 = now();
      const ok = await persistStateNow();
      const t1 = now();
      H.out('POPULATE', { registros: n, geracaoMs: Math.round(geracaoMs), heapBaseMB: h0, persistOk: ok, persistMs: Math.round(t1 - t0), ...travadas(t0, t1), picoHeapMB: MB(H.peakHeap) });
      H.out('FIM', {});
      return;
    }
    // #boot: espera o "Sistema pronto" do restoreAndRender e depois a tela ficar livre.
    const tDcl = now();
    while (prontoEm == null) { await sleep(100); if (now() > 1800000) break; }
    const { fim } = await esperarLivre(prontoEm);
    H.out('BOOT', {
      domInteractiveMs: Math.round(nav.domInteractive || 0), dclMs: Math.round(nav.domContentLoadedEventStart || tDcl),
      prontoMs: Math.round(prontoEm), livreMs: Math.round(fim), ...travadas(0, prontoEm), travadasPosPronto: travadas(prontoEm, fim),
      passos, picoHeapMB: MB(H.peakHeap), heapMB: heap(),
      registros: { sap: state.sap.length, saidas: state.saidas.length, entradas: state.entradas.length, lancamentos: state.lancamentos.length },
      naoEncontradas: H.naoEncontradas
    });
    H.out('CHAMADAS_BOOT', H.calls);
    for (const k of Object.keys(H.calls)) delete H.calls[k];
    if (H.mode === 'equiv') { await equivalencia(); H.out('FIM', { erros: H.erros }); return; }
    if (H.mode === 'erros') { try { await erros(); } catch (e) { H.out('ERRO', { msg: 'erros: ' + String(e && (e.stack || e)).slice(0, 600) }); } H.out('FIM', { erros: H.erros }); return; }
    if (H.mode === 'rxmodalui') { try { await rxmodalui(); } catch (e) { H.out('ERRO', { msg: 'rxmodalui: ' + String(e && (e.stack || e)).slice(0, 600) }); } H.out('FIM', { erros: H.erros }); return; }
    if (H.mode === 'rxmodal') { try { await rxmodal(); } catch (e) { H.out('ERRO', { msg: 'rxmodal: ' + String(e && (e.stack || e)).slice(0, 600) }); } H.out('FIM', { erros: H.erros }); return; }
    if (H.mode === 'rxmeses') { try { await rxmeses(); } catch (e) { H.out('ERRO', { msg: 'rxmeses: ' + String(e && (e.stack || e)).slice(0, 600) }); } H.out('FIM', { erros: H.erros }); return; }
    if (H.mode === 'bootonly') { H.out('FIM', { erros: H.erros }); return; }
    if (H.mode === 'perfil') { H.linhasSap = linhasSap; H.linhasSaidas = linhasSaidas; H.out('PRONTO_PERFIL', {}); return; } // cdp.py assume daqui
    try { await roteiro(); } catch (e) { H.out('ERRO', { msg: 'roteiro: ' + String(e && (e.stack || e)).slice(0, 400) }); }
    H.out('CHAMADAS_ROTEIRO', H.calls);
    H.out('FIM', { picoHeapMB: MB(H.peakHeap), erros: H.erros });
  });
})();
