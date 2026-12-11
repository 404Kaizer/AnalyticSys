// ── Modo de cálculo do EST. FINAL do Dashboard Gerencial (toggle) ───────
// 'sap'  = IMPORTADO — Est. Final do Custos SAP (_dgEstFimCustosSap), o padrão.
// 'lanc' = CALCULADO — soma dos LANÇAMENTOS (getLancIndex) do último dia do
//          mês, recuando pro sábado se cair domingo — ver _dgGetEstFimStock.
// O EST. INICIAL é SEMPRE o saldo TEÓRICO do SAP (_anGetSapStock), nos dois
// modos (Hugo, 06/11/2026): assim o Calculado é a MESMA conta do Inventário e
// da Visão Micro do Analítico (Ini SAP + Final lançamentos) e o custo bate
// com o deles. Antes o Calculado também tirava o Est. Inicial dos
// lançamentos do último dia do mês anterior.
// O nome _dgEstIniMode/dgEstIniMode ficou por compatibilidade (localStorage
// e onclick do index.html).
// Persistido em localStorage — a escolha do usuário sobrevive a reload.
let _dgEstIniMode = 'sap';
try {
  const _dgEstIniSaved = localStorage.getItem('dgEstIniMode');
  if (_dgEstIniSaved === 'lanc' || _dgEstIniSaved === 'sap') _dgEstIniMode = _dgEstIniSaved;
} catch (e) { /* noop — localStorage indisponível */ }

// Mês anterior FECHADO com fotografia: o Est. Final dela ganha de tudo (ver
// _dgEstIniDoFechamentoAnterior).
// Fonte ÚNICA do EST. INICIAL pro Dashboard Gerencial inteiro (Visão Geral,
// Visão de Consumo/Giro) — os três call sites (buildDashboardGerencialResults,
// _dgVgBuildPares, _giroSnapshotMaterial) passam por aqui. Sempre o SAP,
// independente do toggle (ver topo do arquivo).
function _dgGetEstIniStock({ central, material, dtIni, dtFim, catKey }) {
  const fech = _dgEstIniDoFechamentoAnterior(central, material, dtIni);
  if (fech) return fech;
  return (typeof _anGetSapStock === 'function')
    ? _anGetSapStock({ central, material, dtIni })
    : getPrePeriodLaunchStock({ central, material, dtIni, dtFim, catKey });
}

// Fonte ÚNICA do EST. FINAL ao vivo, pelo toggle: IMPORTADO = Custos SAP
// (_dgEstFimCustosSap); CALCULADO = soma literal dos LANÇAMENTOS do
// central+material no último dia do mês de dtFim, recuando pro sábado se cair
// domingo (Hugo, 06/11/2026) — mesma data de getLastPeriodLaunchStockWithFallback
// (Inventário/Visão Micro) com o período sendo o mês inteiro. Busca SOMENTE
// nessa data exata: sem lançamento → ausente (0), sem cascata nem fallback
// pro Custos SAP, e sem a exceção semanal de Agregado. A fotografia também
// passa por aqui: congela o modo que o ADM deixou no toggle ao fechar.
function _dgGetEstFimStock({ central, material, dtFim }) {
  if (_dgEstIniMode !== 'lanc') return _dgEstFimCustosSap({ central, material, dtFim });
  const targetDate = new Date(dtFim.getFullYear(), dtFim.getMonth() + 1, 0);
  if (targetDate.getDay() === 0) targetDate.setDate(targetDate.getDate() - 1);
  const targetISO = localISODate(targetDate);
  const arr = getLancIndex().byCentralMat.get(central)?.get(material || '—') || [];
  let total = 0, found = false;
  for (const rec of arr) {
    const d = parseDate(rec.dtLanc);
    if (d && localISODate(d) === targetISO) { total += num(rec.peso); found = true; }
  }
  return found ? { value: total, dtLabel: fmtPtDate(targetDate), date: targetDate, missing: false } : null;
}

function _dgUpdateEstIniToggleUI() {
  document.getElementById('dg-esti-btn-sap')?.classList.toggle('active', _dgEstIniMode === 'sap');
  document.getElementById('dg-esti-btn-lanc')?.classList.toggle('active', _dgEstIniMode === 'lanc');
}

window.dgSetEstIniMode = function (mode) {
  if (mode !== 'sap' && mode !== 'lanc') return;
  if (_dgEstIniMode === mode) return;
  _dgEstIniMode = mode;
  try { localStorage.setItem('dgEstIniMode', mode); } catch (e) { /* noop */ }
  _dgUpdateEstIniToggleUI();
  // Só recalcula se já existir uma análise na tela (mesmo padrão de
  // dgSelectMonth, que também dispara rodarDashboardGerencial direto).
  if (document.getElementById('dg-content')?.style.display !== 'none') {
    rodarDashboardGerencial();
  }
};

// ── Ocultar Ajustes — botão discreto que esconde o card "Ajustes dentro
// do Mês" (Resumo do Período) e a coluna Ajustes/Custo Ajuste da tabela
// Detalhamento por Material (Detalhado Analítico). Puramente visual (CSS,
// ver .dg-ocultar-ajustes em modules.css) — não recalcula nada, os dados
// continuam existindo, só saem da vista de quem não quer olhar ajuste
// agora. Persistido em localStorage, mesmo padrão de _dgEstIniMode.
let _dgOcultarAjustes = false;
try {
  _dgOcultarAjustes = localStorage.getItem('dgOcultarAjustes') === '1';
} catch (e) { /* noop — localStorage indisponível */ }

function _dgAplicarOcultarAjustesUI() {
  document.body.classList.toggle('dg-ocultar-ajustes', _dgOcultarAjustes);
  const btn = document.getElementById('dg-btn-ocultar-ajustes');
  if (!btn) return;
  btn.classList.toggle('active', _dgOcultarAjustes);
  btn.innerHTML = `<i class="ti ${_dgOcultarAjustes ? 'ti-eye' : 'ti-eye-off'}"></i>`;
  btn.title = _dgOcultarAjustes ? 'Mostrar Outros' : 'Ocultar Outros (card e colunas do Detalhado)';
}

window.dgToggleOcultarAjustes = function () {
  _dgOcultarAjustes = !_dgOcultarAjustes;
  try { localStorage.setItem('dgOcultarAjustes', _dgOcultarAjustes ? '1' : '0'); } catch (e) { /* noop */ }
  _dgAplicarOcultarAjustesUI();
};

// opts.aoVivo     — ignora a fotografia do mês fechado e calcula dos dados.
// opts.fotografia — cálculo PARA a fotografia (ver dgFotografiaGerar): Est.
//                   Inicial sempre pelo SAP (sem o toggle) e grava o Est. de
//                   cada material (r.estPorMat) + a regional (r.regional) no
//                   resultado, pra fotografia não depender de nada vivo. (O
//                   Est. Final é o Custos SAP sempre, com ou sem fotografia.)
function buildDashboardGerencialResults(dtIni, dtFim, opts = {}) {
  // Mês fechado com fotografia carregada → os números congelados, sem
  // recalcular nada (ver _dgFotografiaDoPeriodo).
  if (!opts.aoVivo && !opts.fotografia) {
    const fz = _dgFotografiaDoPeriodo(dtIni, dtFim);
    if (fz) return fz.results;
  }
  const fotografia = !!opts.fotografia;
  const _filIdxFz  = fotografia ? getFilialLookupIndex() : null;

  // Se dtIni/dtFim fornecidos, filtra por período; caso contrário usa todos os dados
  function inPeriod(dateStr) {
    if (!dtIni || !dtFim) return true;
    const d = parseDate(dateStr);
    if (!d) return false;
    return d >= dtIni && d <= dtFim;
  }

  const _dgLancIdx = getLancIndex();
  const _dgSapIdx  = getSapIndex();
  ensureSaidasIndex();
  const allCentrals = new Set([
    ..._dgLancIdx.byCentral.keys(),
    ..._dgSapIdx.byCentral.keys()
  ]);

  // Custo médio: SÓ Custos SAP (central + Cód SAP + ano/mês), sem cascata
  // Saídas/SAP — mesma fonte única do Inventário e do Analítico (decisão
  // do Hugo, ver getCustoMedioCustosSap/buildCustosSapIndex em
  // normalize.js). ano/mes vêm de dtFim porque o período do Gerencial é
  // sempre um mês fechado (_dgMonthState) — mesmo critério usado na Visão
  // Micro do Analítico.
  const _custosSapIdx = buildCustosSapIndex();
  const _custosSapAno = dtFim ? dtFim.getFullYear()   : null;
  const _custosSapMes = dtFim ? dtFim.getMonth() + 1  : null;

  const results = [];

  allCentrals.forEach(central => {
    const lancsNoPeriodoRaw = (dtIni && dtFim)
      ? getLancsByCentralInPeriod(central, dtIni, dtFim).slice().sort((a, b) => {
          const da = parseDate(a.dtLanc), db = parseDate(b.dtLanc);
          return dateCmp(da ?? new Date(0), db ?? new Date(0));
        })
      : (_dgLancIdx.byCentral.get(central) || []).slice();

    const sapNoPeriodoRaw = (dtIni && dtFim)
      ? getSapByCentralInPeriod(central, dtIni, dtFim)
      : (_dgSapIdx.byCentral.get(central) || []);

    // ── Filtragem na origem: materiais sem cadastro (ou cadastrados sem
    //    categoria) são separados AQUI, antes de qualquer agregação por
    //    material. Busca SEMPRE via materialOriginal — nunca via .material
    //    (nome já resolvido, que pode coincidir por acaso com o alias/
    //    origem de outro cadastro não relacionado). Mesmo padrão de
    //    analitico.js — decisão confirmada: exclusão total até serem
    //    cadastrados, sem contar em nenhuma soma/gráfico/indicador.
    const materialCatKeyMap = new Map();
    const materialCatSubKeyMap = new Map();
    const matsSemCadastroSet = new Set();
    const lancsNoPeriodo = lancsNoPeriodoRaw.filter(r => {
      const catKey = getCatKeyDoCadastro(r.materialOriginal);
      if (!catKey) { matsSemCadastroSet.add(r.materialOriginal || '—'); return false; }
      materialCatKeyMap.set(r.material || '—', catKey);
      materialCatSubKeyMap.set(r.material || '—', getCatSubKeyDoCadastro(r.materialOriginal));
      return true;
    });
    // Ajustes de Fechamento Mensal (Y11/Y12) — desconsiderados do cálculo,
    // coletados (globalmente e por material) para o badge/modal de
    // "Ajustes desconsiderados" na Visão Geral do Dashboard Gerencial.
    const sapFechExcluidos = [];
    const sapFechExcluidosByMat = new Map();
    const sapNoPeriodo = sapNoPeriodoRaw.filter(r => {
      const catKey = getCatKeyDoCadastro(r.materialOriginal);
      if (!catKey) { matsSemCadastroSet.add(r.materialOriginal || '—'); return false; }
      materialCatKeyMap.set(r.material || '—', catKey);
      materialCatSubKeyMap.set(r.material || '—', getCatSubKeyDoCadastro(r.materialOriginal));
      if (isSapExcluidoPorFechamento(r)) {
        sapFechExcluidos.push(r);
        const mat = r.material || '—';
        if (!sapFechExcluidosByMat.has(mat)) sapFechExcluidosByMat.set(mat, []);
        sapFechExcluidosByMat.get(mat).push(r);
        return false;
      }
      return true;
    });

    // Rateio por NATUREZA do código (classificarMovSap, ui.js), não pelo
    // sinal do peso — mesmo critério da Visão Micro e do Inventário. Os três
    // totais são LÍQUIDOS e COM SINAL: totalSaidas é negativo, e é por isso
    // que estoqueTeoricoMacro abaixo SOMA os três em vez de subtrair saídas.
    const entradasPorCod = {};
    const saidasPorCod   = {};
    const ajustesPorCod  = {};
    sapNoPeriodo.forEach(r => {
      const cod = normMov(r.movimento);
      const p   = num(r.peso);
      if (!p) return;
      const nat = classificarMovSap(cod);
      if (nat === 'ent')      entradasPorCod[cod] = (entradasPorCod[cod] || 0) + p;
      else if (nat === 'sai') saidasPorCod[cod]   = (saidasPorCod[cod]   || 0) + p;
      else                    ajustesPorCod[cod]  = (ajustesPorCod[cod]  || 0) + p;
    });

    const totalEntradas = Object.values(entradasPorCod).reduce((s, v) => s + v, 0);
    const totalSaidas   = Object.values(saidasPorCod).reduce((s, v) => s + v, 0);
    const totalAjustes  = Object.values(ajustesPorCod).reduce((s, v) => s + v, 0);

    // Pré-agrupa lançamentos por material — elimina O(n×m) filter por material
    const lancsByMat = new Map();
    lancsNoPeriodo.forEach(r => {
      const mat = r.material || '—';
      if (!lancsByMat.has(mat)) lancsByMat.set(mat, []);
      lancsByMat.get(mat).push(r);
    });

    const materiaisLancPrimeiro = {};
    lancsNoPeriodo.forEach(r => {
      const mat = r.material || '—';
      if (!materiaisLancPrimeiro[mat]) materiaisLancPrimeiro[mat] = r;
    });

    const _macroIniDayKey = {};
    lancsNoPeriodo.forEach(r => {
      const mat = r.material || '—';
      if (!_macroIniDayKey[mat]) {
        const d = parseDate(r.dtLanc);
        _macroIniDayKey[mat] = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : null;
      }
    });
    const _macroPesoIniSoma = {};
    lancsNoPeriodo.forEach(r => {
      const mat = r.material || '—';
      const d = parseDate(r.dtLanc);
      const dk = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : null;
      if (dk && dk === _macroIniDayKey[mat]) {
        _macroPesoIniSoma[mat] = (_macroPesoIniSoma[mat] || 0) + num(r.peso);
      }
    });

    const lancsDesc = [...lancsNoPeriodo].sort((a, b) => {
      const da = parseDate(a.dtLanc), db = parseDate(b.dtLanc);
      return dateCmp(db ?? new Date(0), da ?? new Date(0));
    });
    const materiaisLancUltimo = {};
    lancsDesc.forEach(r => {
      const mat = r.material || '—';
      if (!materiaisLancUltimo[mat]) materiaisLancUltimo[mat] = r;
    });

    const allMats = new Set([
      ...Object.keys(materiaisLancPrimeiro),
      ...Object.keys(materiaisLancUltimo),
      ...sapNoPeriodo.map(r => r.material || '—')
    ]);

    // Materiais SEM atividade no período (nenhum lançamento nem SAP), mas já
    // lançados em algum mês anterior, continuam com saldo — o Inventário já
    // inclui esses (mats vem de TODOS os lançamentos históricos da central,
    // ver _invGerarCore em inventario.js), então o Dashboard Gerencial ficava
    // sub-contando o Est. Inicial Total por deixá-los de fora do escopo
    // (allMats vinha só de lancsNoPeriodo/sapNoPeriodo, ambos já filtrados
    // pelo período). Alinhado ao Inventário (decisão do Hugo, 10/08): mesmo
    // critério de escopo — qualquer material já lançado nessa central, com
    // cadastro válido, entra no cálculo.
    (_dgLancIdx.byCentral.get(central) || []).forEach(r => {
      const catKey = getCatKeyDoCadastro(r.materialOriginal);
      if (!catKey) return;
      const mat = r.material || '—';
      if (!materialCatKeyMap.has(mat)) materialCatKeyMap.set(mat, catKey);
      if (!materialCatSubKeyMap.has(mat)) materialCatSubKeyMap.set(mat, getCatSubKeyDoCadastro(r.materialOriginal));
      allMats.add(mat);
    });
    // Idem para material usado só no SAP (nunca lançado nesta central): entra
    // se tiver saldo no início do período — mesma regra da Visão Micro e do
    // Inventário (decisão do Hugo, 01/12/2026).
    if (dtIni) for (const [mat, matOrig] of materiaisUsadosNaCentral(central)) {
      if (allMats.has(mat) || !temSaldoSapNoInicio(central, mat, dtIni)) continue;
      materialCatKeyMap.set(mat, getCatKeyDoCadastro(matOrig));
      materialCatSubKeyMap.set(mat, getCatSubKeyDoCadastro(matOrig));
      allMats.add(mat);
    }

    // Agrupa por material usando o índice pré-construído — O(1) por material
    const _macroPesoFimSoma = {};
    allMats.forEach(mat => {
      const lancsMat = lancsByMat.get(mat) || [];
      if (!lancsMat.length) return;
      const lastD = parseDate(lancsMat[lancsMat.length - 1].dtLanc);
      if (!lastD) return;
      const lastISO = lastD.toISOString().substring(0, 10);
      let tot = 0;
      for (let i = lancsMat.length - 1; i >= 0; i--) {
        const d = parseDate(lancsMat[i].dtLanc);
        if (d && d.toISOString().substring(0, 10) === lastISO) tot += num(lancsMat[i].peso);
        else break;
      }
      _macroPesoFimSoma[mat] = tot;
    });

    let somaPrimeiro = 0, somaUltimo = 0;
    const missingIniMats = [], missingFimMats = [];
    const estPorMat = fotografia ? {} : null;
    allMats.forEach(mat => {
      // EST. INICIAL da central — saldo TEÓRICO do SAP (_anGetSapStock) nos
      // dois modos, a mesma fonte da Visão Micro e do Inventário — ver
      // _dgGetEstIniStock acima. A MESMA fonte aqui e em
      // _dgVgBuildPares, senão o total da central discorda dos pares
      // Central×Material — dois Est. Iniciais diferentes dentro da mesma
      // Visão Geral.
      const catKey = materialCatKeyMap.get(mat) || null;
      const prev = !dtIni ? null
        : fotografia ? (_dgEstIniDoFechamentoAnterior(central, mat, dtIni) || _dgEstIniSap({ central, material: mat, dtIni }))
        : _dgGetEstIniStock({ central, material: mat, dtIni, dtFim, catKey });
      if (prev != null) {
        somaPrimeiro += prev.value;
      } else {
        missingIniMats.push(mat);
      }

      // EST. FINAL — pelo toggle (_dgGetEstFimStock), também na fotografia
      // (Hugo, 07/12/2026: o Custos SAP já vem ajustado pelo Y11/Y12, então o
      // ADM escolhe no toggle antes de fechar). O modo usado fica gravado em
      // payload.regras.estFim e aparece na conferência.
      const fim = !dtFim ? null : _dgGetEstFimStock({ central, material: mat, dtFim });
      if (fim && !fim.missing) {
        somaUltimo += fim.value;
      } else {
        missingFimMats.push(mat);
      }
      if (estPorMat) {
        estPorMat[mat] = {
          ini: prev ? { value: prev.value, dtLabel: prev.dtLabel || null } : null,
          fim: (fim && !fim.missing) ? { value: fim.value, dtLabel: fim.dtLabel || null, ancora: fim.ancoraLabel || null } : null
        };
      }
    });

    // Soma os TRÊS baldes (todos líquidos e com sinal) — resultado idêntico
    // ao anterior: é a soma de todo o SAP do período sobre o Est. Inicial.
    const estoqueTeoricoMacro = somaPrimeiro + totalEntradas + totalSaidas + totalAjustes;
    const variacaoEstoque     = somaUltimo - estoqueTeoricoMacro;

    // Custo médio por material: SÓ Custos SAP (central + Cód SAP +
    // ano/mês do período), sem cascata Saídas/SAP — ver _custosSapIdx
    // acima. Sem Cód SAP cadastrado ou sem registro em Custos SAP pro
    // central/mês, fica ausente (0) — mesmo padrão do Inventário/Analítico,
    // nenhum fallback silencioso pro cálculo antigo.
    const custoMedioPorMat = {};
    allMats.forEach(mat => {
      const codSap = getCodSapPorGrupo(mat);
      const sob = precoSobrescrito(central, mat, _custosSapAno, _custosSapMes);
      custoMedioPorMat[mat] = sob !== undefined ? sob : codSap
        ? (getCustoMedioCustosSap(central, codSap, _custosSapAno, _custosSapMes, _custosSapIdx)?.valor ?? 0)
        : 0;
    });

    results.push({
      central, totalEntradas, totalSaidas, totalAjustes,
      estoqueTeoricoMacro, somaPrimeiro, somaUltimo, variacaoEstoque,
      missingIniMats, missingFimMats,
      allMats: [...allMats].sort(),
      materiaisLancPrimeiro, materiaisLancUltimo,
      sapNoPeriodo, lancsNoPeriodo, lancsByMat, custoMedioPorMat,
      matsSemCadastro: [...matsSemCadastroSet].sort(),
      materialCatKeyMap,
      materialCatSubKeyMap,
      sapFechExcluidos, sapFechExcluidosByMat,
      ...(fotografia ? {
        estPorMat,
        regional: (_filIdxFz.exact.get(normalizeText(central))?.regional || '').trim() || '—'
      } : {})
    });
  });

  return results;
}

// EST. INICIAL = EST. FINAL congelado na fotografia do mês FECHADO anterior
// (Hugo, 04/12/2026): o mês seguinte parte do número oficial do fechamento,
// não do SAP de hoje. Só com dtIni no dia 1º. Mês anterior aberto, sem
// fotografia no cache (ver dgFotografiasPrefetch / _dgMesAnterior) → null, e
// quem chamou segue o cálculo normal. Par fora da fotografia ou sem Est. Final
// nela → 0, o mesmo que o fechamento mostra (Hugo, 07/12/2026: SJC1 começava
// novembro com saldo SAP de material ausente do fechamento de outubro).
// Fotografias já gravadas não mudam (leem o próprio ini).
// ponytail: regra de material "sem movimento" fora da fotografia ainda vai ser
// revista com o Hugo — se mudar, o 0 aqui segue o que a fotografia passar a incluir.
function _dgEstIniDoFechamentoAnterior(central, material, dtIni) {
  if (!(dtIni instanceof Date) || dtIni.getDate() !== 1) return null;
  const ant = _dgMesAnterior(dtIni.getFullYear(), dtIni.getMonth() + 1);
  if (!isPeriodoFechado(ant.ano, ant.mes)) return null;
  const fz = _dgFzCache.get(_dgFzChave(ant.ano, ant.mes))?.fz;
  if (!fz) return null;
  if (!fz._estFimIdx) fz._estFimIdx = new Map(fz.results.map(r => [r.central, r.estPorMat || {}]));
  const fim = fz._estFimIdx.get(central)?.[material || '—']?.fim;
  return { value: fim ? fim.value : 0, dtLabel: fim?.dtLabel || null, ancoraLabel: `fechamento ${_dgFzChave(ant.ano, ant.mes)}` };
}

// { ano, mes } (mes 1–12) do mês civil anterior.
function _dgMesAnterior(ano, mes) {
  return mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
}

// Est. Inicial da fotografia — fora o fechamento anterior, o saldo TEÓRICO do SAP (modo
// "Importado"), nunca o toggle local de cada navegador (localStorage), senão
// a fotografia dependeria de quem a gerou.
function _dgEstIniSap({ central, material, dtIni }) {
  return (typeof _anGetSapStock === 'function') ? _anGetSapStock({ central, material, dtIni }) : null;
}

// EST. FINAL "Importado" (padrão; Calculado = lançamentos, ver
// _dgGetEstFimStock) = estoque do Custos SAP, com o mês ABERTO ou
// FECHADO (decisões do Hugo, 09/10/2026: "o estoque final já está em CUSTOS
// SAP" e "independente do período estar fechado ou não"). Substitui o último
// lançamento do operador (getLastPeriodLaunchStock*) no Gerencial.
// Calculado como o saldo SAP do dia SEGUINTE a dtFim (_anGetSapStock, a mesma
// função do Est. Inicial): com dtFim no último dia do mês e o registro do mês
// no Custos SAP, é exatamente o estoqueTotal dele; sem registro (mês corrente,
// MARDH ainda não importada) ou com dtFim no meio do mês, é o último Custos
// SAP disponível + as movimentações SAP até dtFim. Assim Est. Final de agosto
// ≡ Est. Inicial de setembro, por construção. dtLabel = dtFim.
function _dgEstFimCustosSap({ central, material, dtFim }) {
  const diaSeguinte = new Date(dtFim.getFullYear(), dtFim.getMonth(), dtFim.getDate() + 1);
  const r = _dgEstIniSap({ central, material, dtIni: diaSeguinte });
  return r ? { value: r.value, dtLabel: r.dtLabel, ancoraLabel: r.ancoraLabel || null, missing: false } : null;
}

// ═══════════════════════════════════════════════════════════════════════
// FOTOGRAFIA DO DASHBOARD GERENCIAL (mês fechado)
// ═══════════════════════════════════════════════════════════════════════
// Ao fechar um mês, o ADM gera a fotografia: o resultado completo do mês
// (results por central, com os registros SAP/lançamentos do período, + os
// pares Central×Material já classificados + limiares de saúde + regional +
// comparativo da Visão de Consumo), gravado em dg_fotografias (JSON gzip em
// base64). Num mês fechado o Gerencial inteiro (Visão Geral, Consumo, Giro,
// Detalhado, Relatório Gerencial) lê SÓ daqui — nada que mude depois no
// sistema (cadastro, Custos SAP, limiares, regional, toggle de Est. Inicial)
// mexe nesses números. Refazer = nova versão (a anterior fica guardada).
//
// buildDashboardGerencialResults é síncrono e chamado de vários lugares; por
// isso a fotografia é carregada ANTES (dgFotografiasPrefetch) e servida do
// cache em memória (_dgFzCache) por _dgFotografiaDoPeriodo.
// ponytail: cache só em memória (baixa de novo a cada sessão, ~1–2 MB por
// mês); se pesar, guardar no IndexedDB por id.
const DG_FZ_FORMATO = 1;
const _dgFzCache  = new Map(); // 'AAAA-MM' → { id, versao, meta, fz } | { erro }
const _dgFzMeta   = new Map(); // 'AAAA-MM' → linha de metadados (sem payload)

function _dgFzChave(ano, mes) { return `${ano}-${String(mes).padStart(2, '0')}`; }

// O período é EXATAMENTE um mês civil inteiro? (dia 1º 00:00:00.000 → último
// dia do mesmo mês). Qualquer outro recorte (semana, meses somados, "até
// ontem", o "período anterior equivalente" do comparativo) calcula ao vivo.
function _dgMesInteiro(dtIni, dtFim) {
  if (!(dtIni instanceof Date) || !(dtFim instanceof Date)) return null;
  if (dtIni.getDate() !== 1 || dtIni.getHours() || dtIni.getMinutes() || dtIni.getSeconds() || dtIni.getMilliseconds()) return null;
  if (dtFim.getFullYear() !== dtIni.getFullYear() || dtFim.getMonth() !== dtIni.getMonth()) return null;
  const ultimo = new Date(dtIni.getFullYear(), dtIni.getMonth() + 1, 0).getDate();
  if (dtFim.getDate() !== ultimo) return null;
  return { ano: dtIni.getFullYear(), mes: dtIni.getMonth() + 1 };
}

function _dgFotografiaDoPeriodo(dtIni, dtFim) {
  const m = _dgMesInteiro(dtIni, dtFim);
  if (!m || !isPeriodoFechado(m.ano, m.mes)) return null;
  const c = _dgFzCache.get(_dgFzChave(m.ano, m.mes));
  return (c && c.fz) ? c.fz : null;
}

// Estado da fotografia do mês, pro banner da tela: 'aberto' | 'congelado' |
// 'sem_fotografia' | 'erro'.
function dgFotografiaEstado(ano, mes) {
  if (!isPeriodoFechado(ano, mes)) return { estado: 'aberto' };
  const c = _dgFzCache.get(_dgFzChave(ano, mes));
  if (c && c.fz) return { estado: 'congelado', meta: c.meta };
  if (c && c.erro) return { estado: 'erro', erro: c.erro };
  return { estado: 'sem_fotografia' };
}

function dgFotografiaDescartarCache(ano, mes) {
  _dgFzCache.delete(_dgFzChave(ano, mes));
  _dgFzMeta.delete(_dgFzChave(ano, mes));
}

// ── Serialização ─────────────────────────────────────────────────────────
// Maps viram listas de pares; lancsByMat/sapFechExcluidosByMat/
// materiaisLanc* são reconstruídos na carga a partir das listas (mesma ordem
// do cálculo original).
function _dgFzSerializarResult(r) {
  const idxLanc = new Map(r.lancsNoPeriodo.map((l, i) => [l, i]));
  const idxDe = obj => Object.fromEntries(Object.entries(obj || {}).map(([mat, rec]) => [mat, idxLanc.get(rec)]));
  return {
    central: r.central, regional: r.regional,
    totalEntradas: r.totalEntradas, totalSaidas: r.totalSaidas, totalAjustes: r.totalAjustes,
    estoqueTeoricoMacro: r.estoqueTeoricoMacro, somaPrimeiro: r.somaPrimeiro, somaUltimo: r.somaUltimo,
    variacaoEstoque: r.variacaoEstoque,
    missingIniMats: r.missingIniMats, missingFimMats: r.missingFimMats,
    allMats: r.allMats,
    lancPrimeiroIdx: idxDe(r.materiaisLancPrimeiro),
    lancUltimoIdx:   idxDe(r.materiaisLancUltimo),
    sapNoPeriodo: r.sapNoPeriodo, lancsNoPeriodo: r.lancsNoPeriodo,
    custoMedioPorMat: r.custoMedioPorMat,
    matsSemCadastro: r.matsSemCadastro,
    materialCatKeyMap: [...r.materialCatKeyMap],
    materialCatSubKeyMap: [...r.materialCatSubKeyMap],
    sapFechExcluidos: r.sapFechExcluidos,
    estPorMat: r.estPorMat
  };
}

function _dgFzHidratarResult(s) {
  const porMat = arr => {
    const m = new Map();
    arr.forEach(x => { const k = x.material || '—'; if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
    return m;
  };
  const deIdx = obj => Object.fromEntries(Object.entries(obj || {}).map(([mat, i]) => [mat, s.lancsNoPeriodo[i]]));
  return {
    ...s,
    lancsByMat: porMat(s.lancsNoPeriodo),
    materiaisLancPrimeiro: deIdx(s.lancPrimeiroIdx),
    materiaisLancUltimo:   deIdx(s.lancUltimoIdx),
    materialCatKeyMap:    new Map(s.materialCatKeyMap),
    materialCatSubKeyMap: new Map(s.materialCatSubKeyMap),
    sapFechExcluidosByMat: porMat(s.sapFechExcluidos)
  };
}

// Hidrata o payload: results ganham as Maps de volta e o array carrega a
// própria fotografia (results._fotografia) — é por ele que _dgVgBuildPares,
// os limiares, o giro e o comparativo de consumo sabem que estão num mês
// congelado.
function _dgFzHidratar(payload, meta) {
  const results = payload.results.map(_dgFzHidratarResult);
  const fz = {
    ano: payload.ano, mes: payload.mes, meta,
    thresholds: payload.thresholds,
    pares: payload.pares,
    consumoAnt: payload.consumoAnt || null,
    // Ausente (ou no formato antigo [kg, valor]) em fotografia anterior ao
    // Custo Unit. das Saídas — _dgCustoParidadeDados cai no cálculo ao vivo.
    saidasCusto: payload.saidasCusto || null,
    saidasCustoV: payload.saidasCustoV || null,
    resumo: payload.resumo, avisos: payload.avisos || [],
    regras: payload.regras,
    results
  };
  results._fotografia = fz;
  return fz;
}

// ── Geração (ADM) ────────────────────────────────────────────────────────
// Calcula tudo do mês a partir dos dados DESTE navegador (o do ADM, que tem a
// base completa) e devolve { payload, resumo, avisos } — não grava nada.
// Síncrona e pesada (mesmo custo de abrir o Gerencial do mês).
function dgFotografiaGerar(ano, mes) {
  const dtIni = new Date(ano, mes - 1, 1);
  const dtFim = new Date(ano, mes, 0, 23, 59, 59);
  const thresholds = getHealthThresholds();
  // Saldos SAP/Custos SAP do zero — a fotografia não pode herdar um valor
  // em cache de antes da última importação.
  if (typeof _anClearStockCache === 'function') _anClearStockCache();

  const results = buildDashboardGerencialResults(dtIni, dtFim, { fotografia: true });
  const pares = _dgVgBuildPares(results, thresholds, dtIni, dtFim);

  // Comparativo da Visão de Consumo congelado junto — mesmo cálculo da tela
  // (período anterior equivalente, getPeriodoAnteriorEquivalente).
  const { dtIniAnt, dtFimAnt } = getPeriodoAnteriorEquivalente(dtIni, dtFim);
  const resultsAnt = buildDashboardGerencialResults(dtIniAnt, dtFimAnt);
  const consumoAnt = resultsAnt.length ? {
    totalSai: _dgVgMovimentacaoTotais(resultsAnt).totalSai || 0,
    custoSai: _dgVgCustoMovimentacaoTotais(resultsAnt).custoSai || 0,
    ..._dcCalcGiroCoberturaGeral(resultsAnt)
  } : { totalSai: 0, custoSai: 0, giroGeral: 0, coberturaGeral: null };

  // Resumo = os MESMOS números do topo da Visão Geral (renderDgVisaoGeralPdf).
  const estTotais = _dgVgEstoqueTotais(pares);
  const movTotais = _dgVgMovimentacaoTotais(results);
  const resumo = {
    centrais: results.length,
    pares: pares.length,
    varTotalFisica: Object.values(_dgVgVariacaoFisicaPorCategoria(pares)).reduce((a, b) => a + b, 0),
    custoTotal: pares.reduce((s, p) => s + p.custoImplicado, 0),
    estIni: estTotais.totalIni, estFim: estTotais.totalFim,
    custoIni: estTotais.custoIni, custoFim: estTotais.custoFim,
    entradas: movTotais.totalEnt, saidas: movTotais.totalSai, ajustes: movTotais.totalAju
  };

  const avisos = _dgFzConferencia(ano, mes, results, pares);
  // Trava de preço do mês (08/12/2026): par com variação sem custo do próprio
  // mês no Custos SAP — bloqueia o FECHAR (adminPeriodoFecharLinha) e fica
  // registrado como alerta na conferência gravada.
  const precoPend = _dgPrecoMesPendentes(pares, ano, mes);
  if (precoPend.length) avisos.push({ nivel: 'alerta', texto: `${precoPend.length} par(es) Central×Material com variação sem custo no Custos SAP de ${String(mes).padStart(2, '0')}/${ano}.` });
  const payload = {
    formato: DG_FZ_FORMATO, ano, mes,
    geradoEm: new Date().toISOString(),
    regras: { estIni: 'sap', estFim: _dgEstIniMode === 'lanc' ? 'lancamentos' : 'custosSap', ...(window.DG_PRECOS_SOBRESCRITOS?.[`${ano}-${mes}`] ? { precoSobrescrito: window.DG_PRECOS_SOBRESCRITOS[`${ano}-${mes}`].fonte } : {}) },
    thresholds, pares, consumoAnt, resumo, avisos,
    // Saídas por central × material (kg, valor) — paridade Custos SAP ×
    // Saídas do "Ver detalhes" do Custo Var. (_dgCustoParidadeDados).
    saidasCusto: _dgSaidasCustoPorPar(results, dtIni, dtFim),
    saidasCustoV: DG_SAIDAS_CUSTO_V,
    results: results.map(_dgFzSerializarResult)
  };
  return { payload, resumo, avisos, precoPend };
}

// Pares com variação sem custo do próprio mês no Custos SAP (precoMesPendente, normalize.js).
function dgAbrirPrecoPendente(lista) {
  const pend = lista || window._dgPrecoPendAtual || [];
  confirmarDestrutivo({ title: 'Custo do mês pendente no Custos SAP', sub: `${pend.length} par(es) com variação`,
    body: `<div style="font-size:12.5px;color:var(--text2);line-height:1.5">Esses pares estão usando custo de mês anterior ou nenhum custo. O fechamento do mês fica travado até o custo do mês ser cadastrado.</div>${precoMesPendenteHtml(pend)}`,
    confirmLabel: 'Entendi', onConfirm: () => {} });
}

function _dgPrecoMesPendentes(pares, ano, mes) {
  const idx = buildCustosSapIndex();
  return (pares || []).map(p => {
    const codSap = getCodSapPorGrupo(p.mat);
    return { central: p.central, material: p.mat, codSap, varKg: p.diff, motivo: precoMesPendente(p.central, codSap, ano, mes, p.diff, idx) };
  }).filter(p => p.motivo);
}

// Conferência antes de fechar — só AVISA (o ADM confirma ou cancela).
function _dgFzConferencia(ano, mes, results, pares) {
  const avisos = [];
  const rot = `${String(mes).padStart(2, '0')}/${ano}`;
  const add = (nivel, texto) => avisos.push({ nivel, texto });

  const custosDoMes = (state.custosSap || []).filter(r => Number(r.ano) === ano && Number(r.mes) === mes).length;
  if (!custosDoMes) add('alerta', `Custos SAP de ${rot} não foi importado — o Est. Final e o custo médio vão usar o último mês disponível.`);

  let semFim = 0, fimDeOutroMes = 0;
  const ancoraDoMes = `${String(mes).padStart(2, '0')}/${ano}`;
  results.forEach(r => Object.values(r.estPorMat || {}).forEach(e => {
    if (!e.fim) semFim++;
    else if (e.fim.ancora && e.fim.ancora !== ancoraDoMes) fimDeOutroMes++;
  }));
  if (semFim) add('alerta', _dgEstIniMode === 'lanc'
    ? `${semFim} par(es) Central×Material sem lançamento no último dia do mês (Est. Final Calculado) — entram com 0.`
    : `${semFim} par(es) Central×Material sem Est. Final (sem Cód SAP ou sem nenhum Custos SAP) — entram com 0.`);
  if (fimDeOutroMes) add('info', `${fimDeOutroMes} par(es) sem registro de Custos SAP em ${rot} — Est. Final = último Custos SAP disponível + movimentações SAP até o fim do mês.`);

  const semCadastro = new Set();
  results.forEach(r => (r.matsSemCadastro || []).forEach(m => semCadastro.add(m)));
  if (semCadastro.size) add('alerta', `${semCadastro.size} material(is) sem cadastro ficaram FORA do cálculo.`);

  let ajustesFech = 0;
  results.forEach(r => {
    ajustesFech += (r.sapFechExcluidos || []).length;
    (r.sapNoPeriodo || []).forEach(s => { if (isSapFechamentoPattern(s)) ajustesFech++; });
  });
  if (!ajustesFech) add('alerta', `Nenhum Ajuste de Fechamento (Y11/Y12) com lançamento em ${rot} foi importado — se o inventário já foi lançado no SAP, importe o SAP antes de fechar (depois de fechado, a importação desse mês fica bloqueada).`);
  else add('info', `${ajustesFech} Ajuste(s) de Fechamento (Y11/Y12) do mês — a decisão de considerar/desconsiderar cada um fica congelada.`);

  const ant = mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
  if (!isPeriodoFechado(ant.ano, ant.mes)) add('info', `${String(ant.mes).padStart(2, '0')}/${ant.ano} (mês anterior) está aberto — o comparativo da Visão de Consumo foi tirado do cálculo atual dele.`);

  if (!pares.length) add('alerta', `Nenhum dado de ${rot} encontrado neste navegador.`);
  return avisos;
}

// ── Gravação / carga ─────────────────────────────────────────────────────
async function _dgFzB64DeBlob(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

// Grava a fotografia gerada como NOVA versão vigente do mês (RPC
// dg_fotografia_salvar: só ADM; tira a anterior de vigência; exige motivo
// quando já havia uma vigente). Devolve o id ou null.
async function dgFotografiaSalvar(ano, mes, gerada, motivo) {
  if (!_cbSuportado()) { toast('Este navegador não suporta compressão — não dá pra gravar a fotografia.', 'error'); return null; }
  const json = JSON.stringify(gerada.payload);
  const [hash, gz] = await Promise.all([_cbSha256Hex(json), _cbGzipString(json)]);
  const b64 = await _dgFzB64DeBlob(gz);
  const { data, error } = await window.supabaseClient.rpc('dg_fotografia_salvar', {
    p_ano: ano, p_mes: mes, p_formato: DG_FZ_FORMATO, p_payload: b64,
    p_tamanho: json.length, p_hash: hash, p_resumo: gerada.resumo,
    p_motivo: motivo || null, p_nome: window.currentUser?.nome_completo || window.currentUser?.email || null
  });
  if (error) { toast('Falha ao gravar a fotografia: ' + error.message, 'error'); return null; }
  dgFotografiaDescartarCache(ano, mes);
  return data;
}

// Metadados das fotografias vigentes (sem o payload) — tela de Fechamento e
// checagem de versão antes de usar o cache.
async function dgFotografiaListar() {
  const { data, error } = await window.supabaseClient.from('dg_fotografias')
    .select('id, ano, mes, versao, gerado_em, gerado_por_nome, motivo, tamanho, resumo')
    .eq('vigente', true);
  if (error) throw error;
  _dgFzMeta.clear();
  (data || []).forEach(m => _dgFzMeta.set(_dgFzChave(m.ano, m.mes), m));
  return data || [];
}

// Garante no cache a fotografia vigente de cada mês FECHADO da lista
// ([{ano, mes}], mes 1–12). Confere a versão vigente no banco a cada chamada
// (consulta leve, sem payload) e só baixa o payload quando mudou. Mês aberto
// é ignorado. Nunca lança: erro fica registrado no cache (banner mostra).
// Mês que vai ser calculado ao vivo (aberto ou fechado sem fotografia) leva
// junto a do mês anterior: o Est. Inicial dele parte do Est. Final daquele
// fechamento (_dgEstIniDoFechamentoAnterior).
async function dgFotografiasPrefetch(meses) {
  await _dgFzPrefetch(meses);
  const vivos = (meses || []).filter(m => m && !_dgFzCache.get(_dgFzChave(m.ano, m.mes))?.fz);
  if (vivos.length) await _dgFzPrefetch(vivos.map(m => _dgMesAnterior(m.ano, m.mes)));
}

async function _dgFzPrefetch(meses) {
  const fechados = (meses || []).filter(m => m && isPeriodoFechado(m.ano, m.mes));
  if (!fechados.length || !window.supabaseClient) return;
  let metas;
  try {
    const { data, error } = await window.supabaseClient.from('dg_fotografias')
      .select('id, ano, mes, versao, gerado_em, gerado_por_nome, motivo, tamanho, hash, resumo')
      .eq('vigente', true)
      .in('ano', [...new Set(fechados.map(m => m.ano))]);
    if (error) throw error;
    metas = new Map((data || []).map(m => [_dgFzChave(m.ano, m.mes), m]));
  } catch (err) {
    fechados.forEach(m => _dgFzCache.set(_dgFzChave(m.ano, m.mes), { erro: err.message || String(err) }));
    return;
  }
  for (const m of fechados) {
    const k = _dgFzChave(m.ano, m.mes);
    const meta = metas.get(k);
    if (!meta) { _dgFzCache.delete(k); continue; }       // fechado sem fotografia
    const atual = _dgFzCache.get(k);
    if (atual && atual.fz && atual.id === meta.id) continue; // cache já é a vigente
    try {
      const { data, error } = await window.supabaseClient.from('dg_fotografias')
        .select('payload').eq('id', meta.id).single();
      if (error) throw error;
      const blob = await (await fetch('data:application/gzip;base64,' + data.payload)).blob();
      const json = await _cbGunzipBlob(blob);
      if (await _cbSha256Hex(json) !== meta.hash) throw new Error('fotografia corrompida (hash não confere)');
      const payload = JSON.parse(json);
      if (payload.formato !== DG_FZ_FORMATO) throw new Error(`formato ${payload.formato} desconhecido`);
      _dgFzCache.set(k, { id: meta.id, meta, fz: _dgFzHidratar(payload, meta) });
    } catch (err) {
      console.warn(`[Fotografia] Falha ao carregar ${k}:`, err);
      _dgFzCache.set(k, { erro: err.message || String(err) });
    }
  }
}

// ── Funções de controle do filtro de período do Dashboard Gerencial ──
// Período agora é SEMPRE um mês inteiro (ver _dgMonthState, mais abaixo) —
// dtIni/dtFim são derivados do mês selecionado, não mais de um range livre.
// Os hidden inputs dg-dt-ini/dg-dt-fim continuam sendo preenchidos (1º e
// último dia do mês) por compatibilidade com dgSwitchTab('corte'), que lê
// esses ids diretamente pra sincronizar o Controle de Corte.
function rodarDashboardGerencial() {
  // Visão Cockpit ativa (js/cockpit.js): o Atualizar atualiza o Cockpit.
  if (typeof ckAtivo === 'function' && ckAtivo()) return ckAtualizar();
  const dtIni = new Date(_dgMonthState.selectedYear, _dgMonthState.selectedMonth, 1);
  const dtFim = new Date(_dgMonthState.selectedYear, _dgMonthState.selectedMonth + 1, 0, 23, 59, 59);
  const iniEl = document.getElementById('dg-dt-ini');
  const fimEl = document.getElementById('dg-dt-fim');
  if (iniEl) iniEl.value = toISODate(dtIni);
  if (fimEl) fimEl.value = toISODate(dtFim);
  if (typeof showLoadingOverlay === 'function') showLoadingOverlay('Carregando dashboard', 'Calculando métricas consolidadas...');
  if (typeof loadingShowSteps === 'function') loadingShowSteps([
    { id: 'dg-calc',   icon: 'ti-calculator', label: 'Calculando variações e estoques' },
    { id: 'dg-render', icon: 'ti-layout',      label: 'Renderizando abas e gráficos' },
  ]);
  if (typeof _lbarSet === 'function') _lbarSet(10);
  requestAnimationFrame(() => setTimeout(async () => {
    // Mês fechado: carrega (ou confere a versão de) a fotografia antes do
    // cálculo — buildDashboardGerencialResults é síncrono e lê do cache.
    // Mês aberto: carrega a fotografia do mês anterior fechado (Est. Inicial).
    const _ano = dtIni.getFullYear(), _mes = dtIni.getMonth() + 1;
    if (typeof updateLoadingOverlay === 'function') updateLoadingOverlay('Carregando a fotografia do fechamento...');
    await dgFotografiasPrefetch([{ ano: _ano, mes: _mes }]);
    if (typeof _lstepSet === 'function') { _lstepSet('dg-calc', 'running'); _lbarSet(20); }
    const emptyEl   = document.getElementById('dg-empty-state');
    const contentEl = document.getElementById('dg-content');
    if (emptyEl)   emptyEl.style.display   = 'none';
    if (contentEl) contentEl.style.display = '';
    _dgRenderBannerFotografia(_ano, _mes);
    _renderDashboardConteudo(dtIni, dtFim);
    const relBtn = document.getElementById('dg-btn-relatorio-gerencial');
    if (relBtn) relBtn.disabled = !window._dgVgLastData;
    if (typeof _lstepSet === 'function') { _lstepSet('dg-calc', 'done'); _lstepSet('dg-render', 'running'); _lbarSet(75); }
    if (document.getElementById('dg-tab-btn-corte')?.classList.contains('active')) {
      if (typeof rodarControleAgregadosPorPeriodo === 'function' && dtIni && dtFim) {
        rodarControleAgregadosPorPeriodo(dtIni, dtFim);
      }
    }
    if (window.updatePeriodFab) updatePeriodFab();
    if (typeof _lstepSet === 'function') { _lstepSet('dg-render', 'done'); _lbarSet(100); }
    if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay('Dashboard atualizado');
    if (typeof loadingHideSteps === 'function') loadingHideSteps();
  }, 0));
}

// Faixa acima do conteúdo do Gerencial dizendo de onde vêm os números do mês
// (#dg-fotografia-banner). Mês congelado também trava o toggle de Est.
// Inicial — a fotografia já tem o Est. Inicial dela (sempre "Importado").
function _dgRenderBannerFotografia(ano, mes) {
  const el = document.getElementById('dg-fotografia-banner');
  const st = dgFotografiaEstado(ano, mes);
  const congelado = st.estado === 'congelado';
  ['dg-esti-btn-sap', 'dg-esti-btn-lanc'].forEach(id => {
    const b = document.getElementById(id);
    if (!b) return;
    b.disabled = congelado;
    b.title = congelado ? 'Mês fechado — Est. Inicial e Final congelados na fotografia (Importado)' : '';
  });
  if (!el) return;
  const rot = `${MESES_NOME_DG[mes - 1]}/${ano}`;
  const ehAdm = window.currentUser?.role === 'admin';
  const btnGerar = ehAdm ? ` <button type="button" class="btn btn-sm" onclick="dgGerarFotografiaDoBanner(${ano},${mes})"><i class="ti ti-camera"></i> Gerar fotografia</button>` : '';
  let html = '';
  if (congelado) {
    const m = st.meta || {};
    const quando = m.gerado_em ? new Date(m.gerado_em).toLocaleString('pt-BR') : '—';
    html = `<div class="dg-fz-banner dg-fz-ok"><i class="ti ti-lock"></i>
      <span><strong>${rot} fechado</strong> — valores congelados na fotografia v${m.versao || 1} de ${escapeHtml(quando)}${m.gerado_por_nome ? ' por ' + escapeHtml(m.gerado_por_nome) : ''}. Nada alterado no sistema muda estes números. Est. Final = Custos SAP do mês.</span></div>`;
  } else if (st.estado === 'sem_fotografia') {
    html = `<div class="dg-fz-banner dg-fz-alerta"><i class="ti ti-alert-triangle"></i>
      <span><strong>${rot} está fechado, mas ainda não tem fotografia</strong> — os valores abaixo são calculados ao vivo e podem mudar.${ehAdm ? '' : ' Peça ao ADM para gerar a fotografia.'}</span>${btnGerar}</div>`;
  } else if (st.estado === 'erro') {
    html = `<div class="dg-fz-banner dg-fz-alerta"><i class="ti ti-alert-triangle"></i>
      <span><strong>Não foi possível carregar a fotografia oficial de ${rot}</strong> (${escapeHtml(st.erro)}). Os valores abaixo são calculados ao vivo e podem divergir — clique em Atualizar para tentar de novo.</span></div>`;
  }
  el.innerHTML = html;
  el.style.display = html ? '' : 'none';
}

// Botão "Gerar fotografia" do banner (ADM, mês fechado sem fotografia).
async function dgGerarFotografiaDoBanner(ano, mes) {
  if (await dgFotografiaGerarEGravar(ano, mes, null)) rodarDashboardGerencial();
}

// Gera a fotografia do mês com os dados deste navegador e grava como nova
// versão vigente. motivo: obrigatório quando já existe uma vigente (o banco
// recusa sem). Mostra a conferência (avisos + números) e só grava depois do
// OK. Devolve true se gravou.
async function dgFotografiaGerarEGravar(ano, mes, motivo, opts = {}) {
  if (window.currentUser?.role !== 'admin') { toast('Só o administrador gera a fotografia do período.', 'error'); return false; }
  if (typeof showLoadingOverlay === 'function') showLoadingOverlay('Fotografia do mês', `Calculando ${String(mes).padStart(2, '0')}/${ano}...`);
  // Est. Inicial da fotografia = Est. Final da fotografia do mês anterior.
  await _dgFzPrefetch([_dgMesAnterior(ano, mes)]);
  await new Promise(r => setTimeout(r, 30));
  let gerada;
  try { gerada = dgFotografiaGerar(ano, mes); }
  catch (err) {
    if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();
    console.error('[Fotografia] Falha ao calcular:', err);
    toast('Falha ao calcular a fotografia: ' + (err.message || err), 'error');
    return false;
  }
  if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();

  if (opts.exigirPrecoMes && gerada.precoPend.length) {
    const rot = `${String(mes).padStart(2, '0')}/${ano}`;
    confirmarDestrutivo({
      title: `Não é possível fechar ${rot}`,
      sub: `${gerada.precoPend.length} par(es) com variação sem custo no Custos SAP do mês`,
      body: `<div style="font-size:12.5px;color:var(--text2);line-height:1.5">Cadastre o custo de ${rot} no Custos SAP para os materiais abaixo (mesmo que seja igual ao do mês anterior) e feche de novo.</div>${precoMesPendenteHtml(gerada.precoPend)}`,
      confirmLabel: 'Entendi',
      onConfirm: () => {}
    });
    return false;
  }

  const ok = await new Promise(resolve => {
    confirmarDestrutivo({
      title: opts.titulo || `Fotografia de ${String(mes).padStart(2, '0')}/${ano}`,
      sub: 'Confira antes de gravar',
      body: dgFotografiaConferenciaHtml(gerada, opts.textoExtra),
      confirmLabel: opts.confirmLabel || 'Gravar fotografia',
      onConfirm: () => resolve(true)
    });
    // Cancelar/fechar o modal sem confirmar: o onConfirm nunca roda.
    _dgAoFecharModal('modal-confirm-destrutivo', () => resolve(false));
  });
  if (!ok) return false;

  if (typeof showLoadingOverlay === 'function') showLoadingOverlay('Fotografia do mês', 'Gravando...');
  const id = await dgFotografiaSalvar(ano, mes, gerada, motivo);
  if (typeof hideLoadingOverlay === 'function') hideLoadingOverlay();
  if (!id) return false;
  toast(`Fotografia de ${String(mes).padStart(2, '0')}/${ano} gravada.`, 'success');
  return true;
}

// Resolve quando o modal fechar (por qualquer caminho). O confirmarDestrutivo
// fecha o modal ANTES de chamar onConfirm, então quem chama precisa ignorar
// este aviso se o onConfirm já resolveu (Promise só resolve uma vez).
function _dgAoFecharModal(id, fn) {
  const el = document.getElementById(id);
  if (!el) return;
  const obs = new MutationObserver(() => {
    if (!el.classList.contains('open')) { obs.disconnect(); setTimeout(fn, 0); }
  });
  obs.observe(el, { attributes: true, attributeFilter: ['class'] });
}

// Corpo da conferência: avisos (alerta/info) + os números que vão congelar.
function dgFotografiaConferenciaHtml(gerada, textoExtra) {
  const r = gerada.resumo || {};
  const linha = (rotulo, valor) => `<div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;padding:3px 0;border-bottom:1px solid var(--border2)"><span style="color:var(--text3)">${rotulo}</span><strong style="font-family:var(--mono)">${valor}</strong></div>`;
  const avisos = (gerada.avisos || []).map(a => `
    <div style="display:flex;gap:8px;align-items:flex-start;font-size:12px;padding:6px 8px;border-radius:6px;margin-bottom:6px;background:${a.nivel === 'alerta' ? 'var(--amber-bg)' : 'var(--surface2)'};color:${a.nivel === 'alerta' ? 'var(--amber)' : 'var(--text2)'}">
      <i class="ti ${a.nivel === 'alerta' ? 'ti-alert-triangle' : 'ti-info-circle'}" style="margin-top:2px"></i><span>${escapeHtml(a.texto)}</span>
    </div>`).join('');
  return `
    ${textoExtra ? `<div style="font-size:12px;color:var(--text2);margin-bottom:10px">${textoExtra}</div>` : ''}
    ${avisos || '<div style="font-size:12px;color:var(--green);margin-bottom:8px"><i class="ti ti-circle-check"></i> Nenhum alerta na conferência.</div>'}
    <div style="margin-top:10px">
      ${linha('Variação total', dgFmtPesoSigned(r.varTotalFisica || 0))}
      ${linha('Custo da variação', money(r.custoTotal || 0))}
      ${linha('Est. Inicial total', dgFmtPeso(r.estIni || 0, 1))}
      ${linha(`Est. Final total (${gerada.payload?.regras?.estFim === 'lancamentos' ? 'Calculado — lançamentos' : 'Importado — Custos SAP'})`, dgFmtPeso(r.estFim || 0, 1))}
      ${linha('Centrais · pares Central×Material', `${r.centrais || 0} · ${r.pares || 0}`)}
    </div>`;
}

function limparDashboardGerencial() {
  // O mês selecionado no seletor (_dgMonthState) permanece como está —
  // mesmo padrão do Inventário, que não tem um estado "vazio" de período.
  // Limpar só reseta o conteúdo renderizado, não a seleção de mês.
  // Voltar ao estado vazio
  const emptyEl   = document.getElementById('dg-empty-state');
  const contentEl = document.getElementById('dg-content');
  if (emptyEl)   emptyEl.style.display   = 'flex';
  if (contentEl) contentEl.style.display = 'none';
  window._dgVgLastData = null;
  const relBtn = document.getElementById('dg-btn-relatorio-gerencial');
  if (relBtn) relBtn.disabled = true;
  if (window.updatePeriodFab) updatePeriodFab();
}

// ── Seletor de MÊS do Dashboard Gerencial ───────────────────────────────
// Substitui o antigo seletor de range de dias (calendar.js/toggleCalPicker)
// por um componente próprio, só de meses — mesmo padrão já usado no
// Inventário (_invMonthState / invToggleMonthPicker, em inventario.js).
// Motivo: o componente genérico de calendar.js foi feito pra seleção de
// range de dias; aqui o período agora é sempre um mês inteiro.
const MESES_ABREV_DG = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const MESES_NOME_DG  = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

const _dgMonthState = {
  viewYear:      new Date().getFullYear(),  // ano exibido no grid (navegação)
  selectedYear:  new Date().getFullYear(),  // ano efetivamente selecionado
  selectedMonth: new Date().getMonth()      // mês efetivamente selecionado (0-based)
};

function _dgUpdateMonthTriggerLabel() {
  const label = document.getElementById('dg-month-label');
  if (label) label.textContent = MESES_NOME_DG[_dgMonthState.selectedMonth] + ' de ' + _dgMonthState.selectedYear;
  const trigger = document.getElementById('dg-month-trigger');
  if (trigger) trigger.classList.add('has-value');
}

function _dgRenderMonthGrid() {
  const container = document.getElementById('dg-month-inner');
  if (!container) return;
  const y = _dgMonthState.viewYear;
  const items = MESES_ABREV_DG.map((name, i) => {
    const active = (i === _dgMonthState.selectedMonth && y === _dgMonthState.selectedYear) ? ' active' : '';
    return `<button class="cal-grid-item${active}" onclick="dgSelectMonth(${i})" type="button">${name}</button>`;
  }).join('');
  container.innerHTML = `
    <div class="cal-header">
      <button class="cal-nav-btn" onclick="dgNavMonthYear(-1)" type="button"><i class="ti ti-chevron-left"></i></button>
      <span class="cal-header-center" style="cursor:default">${y}</span>
      <button class="cal-nav-btn" onclick="dgNavMonthYear(1)" type="button"><i class="ti ti-chevron-right"></i></button>
    </div>
    <div class="cal-month-grid">${items}</div>`;
}

window.dgNavMonthYear = function(dir) {
  _dgMonthState.viewYear += dir;
  _dgRenderMonthGrid();
};

window.dgSelectMonth = function(month) {
  _dgMonthState.selectedYear  = _dgMonthState.viewYear;
  _dgMonthState.selectedMonth = month;
  _dgUpdateMonthTriggerLabel();
  _dgCloseMonthPicker();
  // Troca de mês: gera (ou regenera) o dashboard desse mês imediatamente.
  rodarDashboardGerencial();
};

function _dgCloseMonthPicker() {
  document.getElementById('dg-month-dropdown')?.classList.remove('open');
  document.getElementById('dg-month-trigger')?.classList.remove('open');
}

window.dgToggleMonthPicker = function() {
  const dropdown = document.getElementById('dg-month-dropdown');
  const trigger  = document.getElementById('dg-month-trigger');
  if (!dropdown) return;
  const isOpen = dropdown.classList.contains('open');
  // Fecha outros pickers de calendário abertos na página (mesmo padrão do calendar.js)
  document.querySelectorAll('.cal-picker-dropdown.open').forEach(el => {
    if (el !== dropdown) {
      el.classList.remove('open');
      document.getElementById(el.id.replace('-dropdown', '-trigger'))?.classList.remove('open');
    }
  });
  if (isOpen) {
    _dgCloseMonthPicker();
  } else {
    _dgMonthState.viewYear = _dgMonthState.selectedYear; // sempre abre focado no ano selecionado
    dropdown.classList.add('open');
    trigger?.classList.add('open');
    _dgRenderMonthGrid();
  }
};

// Fecha ao clicar fora (mesmo padrão usado pelos outros dropdowns do sistema)
document.addEventListener('click', e => {
  const wrap = document.getElementById('dg-month-wrap');
  const dropdown = document.getElementById('dg-month-dropdown');
  if (wrap && dropdown?.classList.contains('open') && !wrap.contains(e.target)) {
    _dgCloseMonthPicker();
  }
});
// Evita que cliques dentro do dropdown fechem ele mesmo (bubbling), e
// inicializa o rótulo do trigger com o mês atual assim que o DOM carregar.
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('dg-month-dropdown')?.addEventListener('click', e => e.stopPropagation());
  _dgUpdateMonthTriggerLabel();
  _dgUpdateEstIniToggleUI();
  _dgAplicarOcultarAjustesUI();
});

Object.assign(window, {
  rodarDashboardGerencial, limparDashboardGerencial,
  buildGiroPorCentralMaterial,
  dgToggleMonthPicker: window.dgToggleMonthPicker,
  dgSelectMonth: window.dgSelectMonth,
  dgNavMonthYear: window.dgNavMonthYear,
  dgSetEstIniMode: window.dgSetEstIniMode
});

function updateDashboard() {
  // O Dashboard Gerencial só é gerado quando o usuário clica em "Analisar".
  // Esta função é mantida para compatibilidade com chamadas legadas (importação,
  // deleção de registros, etc.) mas não dispara render automático.
  // Sincronizar configurações se ativa
  if (document.getElementById('page-configuracoes')?.classList.contains('active')) {
    updateParamGerais();
  }
}

function _renderDashboardConteudo(dtIni, dtFim) {
  // ── Build base results (reuse) ──
  const results = buildDashboardGerencialResults(dtIni, dtFim);
  // Mês fechado: limiares de saúde congelados junto com a fotografia.
  const fz = results._fotografia || null;
  const thresholds = fz ? fz.thresholds : getHealthThresholds();

  // ── 1. Visão Geral — KPIs executivos + gráficos consolidados (reformulada) ──
  renderDgVisaoGeralPdf(results, thresholds, dtIni, dtFim);

  // ── 2. Visão de Consumo — KPIs com comparativo automático vs. período
  // anterior equivalente (mesma duração, encostado antes de dtIni) +
  // rankings de Saídas + Giro & Cobertura (migrado da Visão Geral, agora
  // renderizado só a partir daqui — ver renderDgConsumo). Mês congelado
  // não recalcula o anterior: o comparativo vem da fotografia (consumoAnt). ──
  const { dtIniAnt, dtFimAnt } = getPeriodoAnteriorEquivalente(dtIni, dtFim);
  const resultsAnt = (!fz && dtIniAnt && dtFimAnt) ? buildDashboardGerencialResults(dtIniAnt, dtFimAnt) : [];
  renderDgConsumo(results, resultsAnt, dtIni, dtFim);
}

// ═══════════════════════════════════════════════════════════
// VISÃO GERAL — reformulada (KPIs executivos + gráficos consolidados)
//
// Layout baseado em referência fornecida pelo analista (export de
// Google Planilhas usado pela diretoria). Substitui integralmente os
// KPIs de Est.Inicial/Final, "Riscos Operacionais" e "Top 5 Centrais"
// que existiam antes nesta aba por:
//   1. KPIs de topo: Variação Total / Custo Total / Recorrentes
//   2. Saúde geral: contagem de materiais Crítico/Urgente/Atenção + gauge
//   3. Variação Física por Categoria de Material (Agregado/Aglomerante/
//      Aditivo/Adição)
//   4. Regional/Central com maior desfalque e maior sobra
//   5-6. Variação de Custo por Regional e por Central
//   7. Custo Absoluto por Grupo de Material (combinado)
//   8. Custo Absoluto por categoria (4 donuts: Agregado, Aglomerante,
//      Aditivo, Adição)
//
// Notas de metodologia (decisões tomadas para reformular esta aba):
//  • "Regional" = campo cadastrado em Configurações → Filiais (neste
//    cliente, guarda o nome do gestor responsável, não uma região
//    geográfica).
//  • Crítico/Urgente/Atenção e o score do gauge usam a MESMA
//    metodologia de Est. Inicial/Final (com fallback retroativo) e a
//    mesma fórmula de pontuação (calcHealthScore/HEALTH_PENALTIES) já
//    usadas nos cards de saúde do Dashboard Analítico — os números
//    batem com o "Saúde Geral" do topbar.
//  • "Recorrentes" = pares Central×Material críticos/urgentes que já
//    estavam críticos/urgentes no período equivalente imediatamente
//    anterior (mesma duração, encostado antes de dtIni).
//  • "Custo Absoluto" (donuts) = gasto real registrado nas Saídas
//    (valorTotal) no período, com fallback ao SAP — é um valor
//    diferente de "Custo Total implicado" (que reflete o impacto
//    financeiro da variação/desfalque-sobra).
// ═══════════════════════════════════════════════════════════

const DG_VG_CAT_LABELS = { agregado: 'Agregado', aglomerante: 'Aglomerante', aditivo: 'Aditivo', adicao: 'Adição' };
const DG_VG_CAT_COLORS = { agregado: '#8b5cf6', aglomerante: '#3b82f6', aditivo: '#f59e0b', adicao: '#10b981' };
const DG_VG_CAT_ORDER  = ['agregado', 'aglomerante', 'aditivo', 'adicao'];

// Rótulos de subcategoria de Agregado (Graúdo/Miúdo) — usados só pelo
// Ranking de Categoria do Detalhado Analítico (jul/2026, a pedido do
// Hugo). O restante da Visão Geral (KPIs, donuts, gráficos de saúde)
// continua tratando Agregado como categoria única — só esse ranking abre
// a distinção.
const DG_VG_CATSUB_LABELS = { agregado_graudo: 'Agregado Graúdo', agregado_miudo: 'Agregado Miúdo' };

let _dgVgCharts = {};
function _dgVgDestroyChart(key) {
  if (_dgVgCharts[key]) {
    try { _dgVgCharts[key].destroy(); } catch (e) { /* noop */ }
    _dgVgCharts[key] = null;
  }
}

// Os 3 gráficos Chart.js da Visão Geral (categoria física, custo por
// regional, custo por central) podem ter sido criados enquanto a página
// #page-dashboard ainda estava oculta (display:none) — cenário possível
// sempre que _renderDashboardConteudo rodar com a aba não visível.
// Um <canvas> com container display:none reporta dimensão zero no
// momento da criação, então o Chart.js nasce com o gráfico "quebrado"
// visualmente. Chamada por navigate() (ui.js) sempre que o usuário entra
// na página Dashboard Gerencial, para forçar o Chart.js a reler as
// dimensões reais do canvas agora que ele está visível. Não faz nada se
// os gráficos ainda não existirem (ex.: antes do primeiro "Atualizar").
function _dgResizeCharts() {
  Object.values(_dgVgCharts).forEach(c => {
    if (!c) return;
    try { c.resize(); } catch (e) { /* noop */ }
  });
}

function _dgVgTheme() {
  const isDark = !document.body.dataset.theme || document.body.dataset.theme !== 'light';
  return {
    textCol:  isDark ? 'rgba(123,133,160,0.9)' : 'rgba(61,79,110,0.9)',
    gridCol:  isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)',
    tickFont: { family: "'DM Mono', monospace", size: 10 }
  };
}

// Chart.js desenha em <canvas> (bitmap), então NÃO entende "var(--x)" —
// isso só é resolvido pelo motor de CSS em elementos reais do DOM. Sem
// isso, backgroundColor recebe a string literal "var(--accent)" e o
// Canvas cai no preto padrão (bug reportado: "barras pretas ao invés de
// coloridas"). Resolve o valor REAL da variável (já considerando o tema
// claro/escuro ativo) antes de repassar pro Chart.js.
function _dgResolveCssColor(varName, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    return v || fallback;
  } catch (e) {
    return fallback;
  }
}

// ── Constrói os pares Central×Material com diff (variação), categoria,
//    nível de saúde e custo implicado. Usa a MESMA metodologia de
//    Est. Inicial/Final (com fallback retroativo) já usada nos cards de
//    saúde do Dashboard Analítico, garantindo que os números batam com
//    o "Saúde Geral" exibido no restante do sistema.
//    custoMed de cada par vem de r.custoMedioPorMat (Custos SAP — central +
//    Cód SAP + ano/mês, ver buildDashboardGerencialResults), única fonte
//    de custo do Gerencial inteiro (Visão Geral, Visão de Consumo,
//    Detalhamento por Material e Rankings todos herdam daqui).
function _dgVgBuildPares(results, thresholds, dtIni, dtFim) {
  // Mês fechado: os pares congelados na fotografia (já classificados com os
  // limiares da época). Cópia rasa — quem chama pode anotar campos.
  if (results._fotografia) return results._fotografia.pares.map(p => ({ ...p }));

  const pares = [];
  const filIdx = getFilialLookupIndex();

  results.forEach(r => {
    const lancsByMat = new Map();
    const sapByMat   = new Map();
    r.lancsNoPeriodo.forEach(l => { const m = l.material || '—'; if (!lancsByMat.has(m)) lancsByMat.set(m, []); lancsByMat.get(m).push(l); });
    r.sapNoPeriodo.forEach(s   => { const m = s.material  || '—'; if (!sapByMat.has(m))   sapByMat.set(m, []);   sapByMat.get(m).push(s); });

    const filRec   = filIdx.exact.get(normalizeText(r.central));
    const regional = r.regional ?? ((filRec?.regional || '').trim() || '—');

    r.allMats.forEach(mat => {
      const lancs  = lancsByMat.get(mat) || [];
      const sap    = sapByMat.get(mat)   || [];
      // catKey vem de r.materialCatKeyMap (validado via materialOriginal na
      // filtragem de origem em buildDashboardGerencialResults) — r.allMats
      // já só contém materiais cadastrados, então isto é um lookup seguro,
      // não uma re-derivação por nome resolvido (que poderia colidir com
      // outro cadastro não relacionado).
      const catKey = (r.materialCatKeyMap && r.materialCatKeyMap.get(mat)) || null;
      // catSubKey distingue Agregado Graúdo/Miúdo (usado só pelo Ranking de
      // Categoria) — mesmo lookup seguro via materialCatSubKeyMap, sem
      // re-derivar por nome. null pra qualquer categoria que não seja
      // Agregado (Aglomerante/Aditivo/Adição não têm subcategoria).
      const catSubKey = (r.materialCatSubKeyMap && r.materialCatSubKeyMap.get(mat)) || null;

      let diff, estoqueIni = 0, estoqueFim = 0, entKg = 0, saiKg = 0, ajuKg = 0, diffSaude;
      // Rateio por NATUREZA do código, não pelo sinal — mesmo critério da
      // Visão Micro/Inventário. Os três saem LÍQUIDOS e COM SINAL (saiKg
      // negativo), então o Est. Teórico do Detalhado soma os três.
      const _nat = repartirSapPorNatureza(sap);
      if (dtIni && dtFim) {
        // EST. INICIAL — saldo TEÓRICO do SAP (_anGetSapStock) nos dois
        // modos, a mesma fonte da Visão Micro desde 13/08/2026 e do
        // Inventário — ver _dgGetEstIniStock acima. MESMA fonte usada em
        // buildDashboardGerencialResults, senão
        // o Resumo do Período discorda deste Detalhado para o mesmo
        // material/período.
        // EST. FINAL — pelo toggle (_dgGetEstFimStock), MESMA fonte de
        // buildDashboardGerencialResults. Gerando a fotografia: Est. já
        // resolvido lá (sempre SAP — ver opts.fotografia).
        const est  = r.estPorMat ? (r.estPorMat[mat] || { ini: null, fim: null }) : null;
        const prev = est ? est.ini : _dgGetEstIniStock({ central: r.central, material: mat, dtIni, dtFim, catKey });
        const fim  = est ? (est.fim ? { ...est.fim, missing: false } : { missing: true })
                         : (_dgGetEstFimStock({ central: r.central, material: mat, dtFim }) || { missing: true });
        // Captura os mesmos valores já resolvidos pra calcular o diff —
        // usados pelos cards "Est. Inicial/Final Total" do resumo do
        // período (ver _dgVgEstoqueTotais). Ausente fica 0 (sem aviso,
        // diferente do Inventário — decisão confirmada com o Hugo).
        estoqueIni = prev?.value ?? 0;
        estoqueFim = (fim && !fim.missing) ? fim.value : 0;
        const snap = buildSnapshot({
          lancs, sap,
          initialStockOverride: prev?.value ?? null,
          finalStockOverride:   (fim && !fim.missing) ? fim.value : null
        });
        diff  = snap.diff;
        // Alimentam a tabela de Detalhamento por Material (Detalhado
        // Analítico). Vêm do rateio por natureza (_nat), não do buildSnapshot:
        // o snapshot separa por sinal e não conhece o balde AJUSTES.
        entKg = _nat.totalEnt; saiKg = _nat.totalSai; ajuKg = _nat.totalAju;

        // SAÚDE segue o toggle, igual ao resto (Hugo, 06/11/2026). Antes, no
        // Calculado, a Saúde recalculava pelo SAP à parte — mas o Est. Final
        // do Custos SAP já vem AJUSTADO pelo inventário (Y11/Y12), então os
        // gráficos mostravam variação ~0 enquanto a tabela/custo mostravam a
        // dos lançamentos. Agora gráficos, Variação e Custo Var. saem do
        // MESMO diff nos dois modos.
        diffSaude = diff;
      } else {
        const snap = buildSnapshot({ lancs, sap });
        diff  = snap.diff;
        diffSaude = diff;
        entKg = _nat.totalEnt; saiKg = _nat.totalSai; ajuKg = _nat.totalAju;
      }

      const neutro      = Math.abs(diff)      <= 0.0001;
      const neutroSaude = Math.abs(diffSaude) <= 0.0001;
      // Sem cadastro tem prioridade sobre "neutro" — mesmo com variação
      // próxima de zero, não deve ser contado como 'bom' silenciosamente
      // (decisão: excluído do cálculo de saúde até ser cadastrado).
      const level      = !catKey ? 'sem_cadastro' : (neutro      ? 'bom' : classifyVariation(Math.abs(diff),      catKey, thresholds));
      // Par SEM movimento no período (nenhum lançamento nem SAP) só existe
      // pelo escopo histórico de buildDashboardGerencialResults (Est. Inicial
      // Total = Inventário). Fica FORA da Saúde: o Analítico só classifica
      // material com movimento no período (r.allMats de _rodarAnaliticoCore),
      // e aqui o Est. Final ausente virava variação = −saldo SAP, com par
      // CRÍTICO/URGENTE que o donut do Analítico não tem.
      const semMov     = !lancs.length && !sap.length;
      const levelSaude = !catKey ? 'sem_cadastro' : semMov ? 'sem_movimento' : (neutroSaude ? 'bom' : classifyVariation(Math.abs(diffSaude), catKey, thresholds));
      const custoMed = (r.custoMedioPorMat || {})[mat] || 0;
      const custoImplicado = diff * custoMed;

      // custoIni/custoFim: custo do SALDO de estoque (kg × custo médio do
      // material) — usados pelos cards "Est. Inicial/Final Total" do resumo
      // do período (ver _dgVgEstoqueTotais). Diferente de custoImplicado
      // (custo da VARIAÇÃO, diff × custoMed) — aqui é o custo do saldo em
      // si, não da diferença. Decisão confirmada com o Hugo.
      pares.push({
        central: r.central, regional, mat, catKey, catSubKey, diff, level, neutro,
        diffSaude, levelSaude,
        custoImplicado, estoqueIni, estoqueFim,
        custoIni: estoqueIni * custoMed, custoFim: estoqueFim * custoMed,
        entKg, saiKg, ajuKg, custoMed
      });
    });
  });

  return pares;
}

// Est. Inicial / Est. Final Total — soma o estoqueIni/estoqueFim que
// _dgVgBuildPares já resolve por par (Est. Inicial: _dgGetEstIniStock;
// Est. Final: Custos SAP, _dgEstFimCustosSap) — sem custo extra de
// performance, só captura um valor que já
// era calculado e descartado. Ausente conta como 0, sem aviso (decisão
// confirmada: diferente do Inventário, que mostra "X ausentes"). Custo
// = Σ p.custoIni/p.custoFim (kg × Custos SAP do material naquele par, já
// resolvido em _dgVgBuildPares) — soma literal, aditiva por construção,
// mesmo critério do Custo Var. (custoTotal, em renderDgVisaoGeralPdf).
function _dgVgEstoqueTotais(pares) {
  let totalIni = 0, totalFim = 0, custoIni = 0, custoFim = 0;
  pares.forEach(p => {
    totalIni += p.estoqueIni || 0;
    totalFim += p.estoqueFim || 0;
    custoIni += p.custoIni || 0;
    custoFim += p.custoFim || 0;
  });
  return { totalIni, totalFim, custoIni, custoFim };
}

// Entradas / Saídas / Ajustes Total — soma dos totais já rateados por
// NATUREZA em buildDashboardGerencialResults (mesma exclusão de "sem
// cadastro" já aplicada na origem, antes mesmo de chegar em pares).
//
// ATENÇÃO — os três voltam LÍQUIDOS e COM SINAL (totalSai negativo). Antes
// totalSai vinha em magnitude positiva via Math.abs e os chamadores
// SUBTRAÍAM; agora somam, igual ao Inventário e à Visão Micro. Quem depende
// disso: os Est. Teórico de _dgVgKpis/_dgVgRenderKpisHero e o do relatorio.js.
function _dgVgMovimentacaoTotais(results) {
  let totalEnt = 0, totalSai = 0, totalAju = 0;
  results.forEach(r => {
    totalEnt += r.totalEntradas || 0;
    totalSai += r.totalSaidas   || 0;
    totalAju += r.totalAjustes  || 0;
  });
  return { totalEnt, totalSai, totalAju };
}

// Custo de Entradas/Saídas — kg de cada material (Σ peso SAP do período,
// separado pelo SINAL: positivo = entrada, negativo = saída, MESMO
// critério do kg em _dgVgMovimentacaoTotais) × custo médio daquele
// material (r.custoMedioPorMat, Custos SAP) — única função de custo de
// movimentação do Gerencial, reaproveitada tanto pelo Resumo do Período
// da Visão Geral quanto pelo KPI "Custo Total de Saídas" da Visão de
// Consumo (_dcRenderKpiStrip).
function _dgVgCustoMovimentacaoTotais(results) {
  let custoEnt = 0, custoSai = 0, custoAju = 0;
  results.forEach(r => {
    const pesoPorNat = { ent: {}, sai: {}, aju: {} };
    (r.sapNoPeriodo || []).forEach(s => {
      const mat = s.material || '—';
      const p = num(s.peso);
      if (!p) return;
      // Peso em MAGNITUDE aqui, não líquido: o custo de movimentação é
      // "quanto dinheiro passou", e um estorno movimentou dinheiro tanto
      // quanto o lançamento que ele anula. Quem precisa do líquido é o kg
      // (ver _dgVgMovimentacaoTotais), que alimenta o Est. Teórico.
      const nat = classificarMovSap(normMov(s.movimento));
      pesoPorNat[nat][mat] = (pesoPorNat[nat][mat] || 0) + Math.abs(p);
    });
    const _somar = (bucket) => Object.keys(bucket)
      .reduce((acc, mat) => acc + bucket[mat] * ((r.custoMedioPorMat || {})[mat] || 0), 0);
    custoEnt += _somar(pesoPorNat.ent);
    custoSai += _somar(pesoPorNat.sai);
    custoAju += _somar(pesoPorNat.aju);
  });
  return { custoEnt, custoSai, custoAju };
}

// Tally de pares Central×Material por nível — MESMO critério usado em
// macro.js (matItems/matCounts): todos os materiais entram, inclusive os
// com variação zero (classificados 'bom'), sem exclusão de "neutros".
// Usa levelSaude (não level): todo chamador desta função alimenta Saúde
// (donut/score), que tem que bater com o Dashboard Analítico sempre pelo
// saldo SAP, independente do toggle de Est. Inicial — ver nota em
// _dgVgBuildPares/levelSaude. Quem precisa do nível "de exibição" (que
// segue o toggle) usa p.level direto, não esta função.
function _dgVgCounts(pares) {
  // sem_cadastro/sem_movimento rastreados à parte — nunca somam em
  // critico/urgente/atencao/bom (fora do cálculo de saúde, ver levelSaude).
  const counts = { critico: 0, urgente: 0, atencao: 0, bom: 0, sem_cadastro: 0, sem_movimento: 0 };
  pares.forEach(p => { counts[p.levelSaude] = (counts[p.levelSaude] || 0) + 1; });
  return counts;
}

// Score agregado exibido nos donuts — MESMA fórmula usada pelo Dashboard
// Analítico (macro.js: macroScoreFromCounts):
// penalidade = atenção×0,2 + urgente×0,5 + crítico×1,0, sobre o total de
// itens (não é a mesma fórmula do calcHealthScore individual de central).
function _dgVgScoreFromCounts(counts) {
  const total = (counts.critico || 0) + (counts.urgente || 0) + (counts.atencao || 0) + (counts.bom || 0);
  if (!total) return { score: 100, level: 'bom' };
  const penalty = (counts.atencao || 0) * 0.2 + (counts.urgente || 0) * 0.5 + (counts.critico || 0) * 1.0;
  const score = Math.max(0, Math.round((1 - penalty / total) * 100));
  const level = score >= 80 ? 'bom' : score >= 55 ? 'atencao' : score >= 30 ? 'urgente' : 'critico';
  return { score, level };
}

// Saúde geral por CENTRAL — classifica cada central individualmente com
// calcHealthScore (a MESMA função usada nos cards de saúde do Dashboard
// Analítico, buildCentralCard), agregando os materiais daquela central.
// O resultado (nível por central) alimenta o segundo donut, réplica do
// donut "Centrais" do painel macro.
//
// `results` é opcional mas importante: semeia byCentral com TODA central do
// período (mesmo universo allCentrals de buildDashboardGerencialResults),
// antes de dobrar os pares pra dentro. Sem isso, uma central cujo allMats
// saiu vazio neste mês (ex.: só tem histórico via SAP, sem lançamento
// nenhum, e não movimentou nada agora — allMats não tem o fallback
// histórico que lançamentos já ganharam, ver buildDashboardGerencialResults)
// não gera NENHUM par, e desaparecia do donut inteiro em vez de contar como
// 'bom' (sem problema conhecido) — foi assim que o donut de Centrais do
// Dashboard Gerencial ficou com menos centrais que o de "Centrais mais
// críticas" da Visão Macro (macro.js: renderMacroPanels semeia centralMap
// por TODO r de results, sem essa lacuna — donuts têm que bater).
// Aceita tanto array de objetos (resultado bruto de
// buildDashboardGerencialResults, cada item com .central) quanto array de
// nomes de central já prontos (string) — usado pelo filtro de Saúde Geral
// (_dgVgAplicarFiltroSaude), que semeia direto a partir de pares filtrados
// em vez de cruzar com resultados por um Map à parte.
function _dgVgBuildCentralHealthData(pares, thresholds, results) {
  const byCentral = new Map(); // central -> { matDiffs:[], custo:0, diff:0 }
  if (results) {
    results.forEach(r => {
      const c = typeof r === 'string' ? r : r.central;
      if (!byCentral.has(c)) byCentral.set(c, { matDiffs: [], custo: 0, diff: 0 });
    });
  }
  pares.forEach(p => {
    if (!byCentral.has(p.central)) byCentral.set(p.central, { matDiffs: [], custo: 0, diff: 0 });
    // Par sem movimento: a central entra no universo (sem material ativo
    // conta como BOM, igual à "sem saúde" do Analítico), o par não.
    if (p.levelSaude === 'sem_movimento') return;
    const rec = byCentral.get(p.central);
    // diffSaude (não diff) classifica a central — mesmo motivo de
    // _dgVgCounts/_dgVgBuildHealthDonutData: sempre pelo saldo SAP,
    // independente do toggle de Est. Inicial.
    rec.matDiffs.push({ mat: p.mat, diff: p.diffSaude, catKey: p.catKey });
    rec.custo += Math.abs(p.custoImplicado);
    rec.diff  += p.diffSaude;
  });

  const counts      = { critico: 0, urgente: 0, atencao: 0, bom: 0 };
  const levelMeta    = { critico: { diff: 0, custo: 0 }, urgente: { diff: 0, custo: 0 }, atencao: { diff: 0, custo: 0 }, bom: { diff: 0, custo: 0 } };

  // linhas: o mesmo byCentral já classificado, mas por CENTRAL (não por
  // nível agregado) — alimenta a lista de detalhamento do botão Detalhado
  // do donut (ver abrirDetalheSaude), sem duplicar o agrupamento/
  // classificação acima pra montar essa lista à parte.
  const linhas = [];
  byCentral.forEach((rec, central) => {
    const { level: rawLevel } = calcHealthScore(rec.matDiffs, null, null, thresholds);
    const level = (!rawLevel || rawLevel === 'none' || rawLevel === 'ok') ? 'bom' : rawLevel;
    counts[level]++;
    levelMeta[level].diff  += rec.diff;
    levelMeta[level].custo += rec.custo;
    linhas.push({ central, level, diff: rec.diff, custo: rec.custo, materiais: rec.matDiffs.length });
  });

  return { counts, levelMeta, total: byCentral.size, linhas };
}

// Toda central do período, com a regional do cadastro (mesma busca de
// _dgVgBuildPares) — universo do donut de Centrais no filtro e no "Ver
// detalhes". Derivar de d.pares perdia a central sem NENHUM par no mês, que
// o Analítico (e a carga inicial do donut) contam como BOM.
function _dgVgCentraisDoPeriodo(results) {
  const filIdx = getFilialLookupIndex();
  return results.map(r => ({
    central:  r.central,
    // r.regional = congelada na fotografia (mês fechado)
    regional: r.regional ?? ((filIdx.exact.get(normalizeText(r.central))?.regional || '').trim() || '—')
  }));
}

// Agregação por chave (Regional/Central) do SALDO da variação (kg,
// p.diff) — usada pelo Top 8 do gráfico de barras e como vencedor dos
// extremos (ver _dgVgExtremos/_dgVgTop8SobraDesfalque).
function _dgVgAggKgPorChave(pares, keyFn) {
  const map = new Map();
  pares.forEach(p => {
    const k = keyFn(p);
    if (!k || k === '—') return;
    map.set(k, (map.get(k) || 0) + p.diff);
  });
  return map;
}

// Mesma agregação por chave, mas somando o custo implicado (diff ×
// custoMed, já em preço médio SAP por material desde _dgVgBuildPares) —
// soma aditiva, decorada no vencedor de cada extremo (ver _dgVgExtremos).
function _dgVgAggPorChave(pares, keyFn) {
  const map = new Map();
  pares.forEach(p => {
    const k = keyFn(p);
    if (!k || k === '—') return;
    map.set(k, (map.get(k) || 0) + p.custoImplicado);
  });
  return map;
}

// map define o vencedor min/max (métrica principal). auxMap opcional:
// anexa o valor auxiliar da MESMA chave vencedora — não recalcula o
// extremo por ele, só decora o resultado já decidido por `map`. Chamado
// com o mapa de kg como `map` (vencedor decidido pela variação física) e
// o de custo como `auxMap` (decisão do Hugo: variação em evidência,
// custo como complemento) — ver chamada em renderDgVisaoGeralPdf.
function _dgVgExtremos(map, auxMap = null) {
  let min = null, max = null;
  map.forEach((v, k) => {
    if (!min || v < min.v) min = { k, v };
    if (!max || v > max.v) max = { k, v };
  });
  if (auxMap) {
    if (min) min.aux = auxMap.get(min.k) || 0;
    if (max) max.aux = auxMap.get(max.k) || 0;
  }
  return { min, max };
}

function _dgVgVariacaoFisicaPorCategoria(pares) {
  const out = { agregado: 0, aglomerante: 0, aditivo: 0, adicao: 0 };
  // Materiais sem cadastro (catKey null) ficam de fora — sem categoria
  // conhecida, não há bucket correto para somar; evita criar uma chave
  // fantasma "null" no objeto de saída.
  pares.forEach(p => { if (!p.catKey) return; out[p.catKey] = (out[p.catKey] || 0) + p.diff; });
  return out;
}

// Mesma agregação por categoria acima, mas SEM nettar desfalque contra
// sobra — retorna os dois totais separados por categoria. Decisão: a
// versão líquida (_dgVgVariacaoFisicaPorCategoria) esconde o tamanho real
// de cada lado quando um compensa o outro (ex: -5,0 M kg de desfalque e
// +2,0 M kg de sobra dentro do Agregado apareceriam como -3,0 M kg só).
// Usada pelo gráfico "Variação Física por Categoria de Material", que
// precisa mostrar os dois lados para a diretoria.
function _dgVgVariacaoFisicaPorCategoriaSplit(pares) {
  const out = {
    agregado:    { desfalque: 0, sobra: 0 },
    aglomerante: { desfalque: 0, sobra: 0 },
    aditivo:     { desfalque: 0, sobra: 0 },
    adicao:      { desfalque: 0, sobra: 0 }
  };
  pares.forEach(p => {
    if (!p.catKey || !out[p.catKey]) return;
    if (p.diff < 0)      out[p.catKey].desfalque += p.diff;
    else if (p.diff > 0) out[p.catKey].sobra += p.diff;
  });
  return out;
}

// Volume total movimentado (entradas + saídas SAP, em módulo) por
// categoria no período — usado como base para normalizar o desfalque/
// sobra em percentual. Decisão: comparar categorias direto em kg é
// injusto (Agregado pesa milhões de kg, Aditivo pesa centenas) — usando
// o volume movimentado da PRÓPRIA categoria como denominador, cada
// categoria é julgada só contra ela mesma (ex: 3.000 kg de desfalque em
// Aditivo pode ser 6% do que se movimenta dele, enquanto 30.000 kg em
// Agregado pode ser 0,2% do que se movimenta dele — o gráfico passa a
// refletir isso).
function _dgVgVolumeMovimentadoPorCategoria(results) {
  const out = { agregado: 0, aglomerante: 0, aditivo: 0, adicao: 0 };
  results.forEach(r => {
    const catMap = r.materialCatKeyMap;
    if (!catMap) return;
    (r.sapNoPeriodo || []).forEach(s => {
      const catKey = catMap.get(s.material || '—');
      if (!catKey || !(catKey in out)) return;
      out[catKey] += Math.abs(num(s.peso));
    });
  });
  return out;
}

// Junta o split de desfalque/sobra em kg com o volume movimentado por
// categoria, retornando os dois lados já em percentual (pra tamanho da
// barra) e mantendo o kg original (pra rótulo/tooltip). Categoria sem
// nenhum volume movimentado no período fica com percentual 0 (evita
// divisão por zero) — nesse caso não deveria haver diff de qualquer
// forma, mas o fallback protege contra dado inconsistente.
function _dgVgVariacaoFisicaPercentualPorCategoria(catFisicaSplit, volumePorCategoria) {
  const out = {};
  DG_VG_CAT_ORDER.forEach(k => {
    const vol = volumePorCategoria[k] || 0;
    const kg  = catFisicaSplit[k] || { desfalque: 0, sobra: 0 };
    out[k] = {
      desfalqueKg:  kg.desfalque,
      sobraKg:      kg.sobra,
      desfalquePct: vol > 0 ? (kg.desfalque / vol) * 100 : 0,
      sobraPct:     vol > 0 ? (kg.sobra     / vol) * 100 : 0
    };
  });
  return out;
}

// ── Custo da variação (não o gasto efetivo) por material — soma do valor
//    absoluto do custo implicado (diff × custoMed, já em preço médio SAP
//    desde _dgVgBuildPares) de cada par Central×Material, agregado por
//    material. Reflete o impacto financeiro do desfalque/sobra, não o
//    quanto foi de fato gasto/consumido no período.
function _dgVgCustoVariacaoPorMaterial(pares) {
  const map = new Map(); // mat -> { catKey, total }
  pares.forEach(p => {
    const v = Math.abs(p.custoImplicado);
    if (!v) return;
    if (!map.has(p.mat)) map.set(p.mat, { catKey: p.catKey, total: 0 });
    map.get(p.mat).total += v;
  });
  return map;
}

function _dgVgAgruparCustoVariacaoPorCategoria(map) {
  const cats = { agregado: [], aglomerante: [], aditivo: [], adicao: [] };
  map.forEach(({ catKey, total }, mat) => {
    if (!(total > 0)) return;
    // Sem cadastro (catKey null): fora da agregação por categoria — não
    // há categoria conhecida para colocar, evita bucket fantasma "null".
    if (!catKey) return;
    if (!cats[catKey]) cats[catKey] = [];
    cats[catKey].push({ mat, total });
  });
  Object.values(cats).forEach(arr => arr.sort((a, b) => b.total - a.total));
  return cats;
}

// Clareia (factor>0) ou escurece (factor<0) uma cor hex — usado para dar
// tons diferentes a materiais dentro da mesma categoria nos donuts.
function _dgVgShade(hex, factor) {
  const c = hex.replace('#', '');
  const r = parseInt(c.substring(0, 2), 16), g = parseInt(c.substring(2, 4), 16), b = parseInt(c.substring(4, 6), 16);
  const adj = ch => {
    const v = factor >= 0 ? ch + (255 - ch) * factor : ch + ch * factor;
    return Math.max(0, Math.min(255, Math.round(v)));
  };
  return `rgb(${adj(r)},${adj(g)},${adj(b)})`;
}

// ═══════════════════════════════════════════════════════════
// DONUTS SVG — mesmo design visual do gráfico donut do Dashboard
// Analítico (macro.js: _renderDonut): arcos com pequeno gap entre
// fatias, glow ao passar o mouse, linhas de chamada (callout) para as
// maiores fatias, tooltip rico reaproveitando o sistema de tooltip
// já existente (_showTip/_moveTip/_hideTip) e anel de destaque + texto
// central. Usado tanto no gauge de Saúde Geral quanto nos donuts de
// Custo Absoluto.
// ═══════════════════════════════════════════════════════════

let _dgVgDonutUid = 0;

// slices: [{ value, color, tipHtml, label(já escapado, opcional) }]
// centerSvgFn(CX, CY, ri): retorna string SVG extra desenhada no centro
// (anel + textos) — cada chamador desenha seu próprio conteúdo central.
function _dgVgDrawDonutSvg(svgEl, slices, centerSvgFn, maxCallouts = 6, sizeOverride = null) {
  if (!svgEl) return;
  const total = slices.reduce((s, x) => s + x.value, 0);
  // Tamanho padrão (donuts de custo: Grupo de Material + 4 categorias) —
  // sizeOverride permite outro tamanho sem afetar quem não passar nada
  // (ex: os gauges de Saúde Geral, ajustados pro mesmo tamanho do
  // Dashboard Analítico — ver _dgVgRenderHealthDonutSvg).
  const sz = sizeOverride || { vbW: 340, vbH: 220, CX: 170, CY: 108, R: 74, ri: 44, calloutOffset: 14, elbowOffset: 28, tickLen: 15, calloutPctFontSize: 10, calloutLabelFontSize: 8 };
  svgEl.setAttribute('viewBox', `0 0 ${sz.vbW} ${sz.vbH}`);

  if (!slices.length || total <= 0) {
    svgEl.innerHTML = `<text x="${sz.vbW / 2}" y="${sz.vbH / 2}" text-anchor="middle" font-size="12" fill="var(--text3)" font-family="var(--mono)">Sem dados</text>`;
    return;
  }

  const uid = 'dgvg' + (_dgVgDonutUid++);
  // Anel no tamanho original (R:74 / ri:44). O corte de texto é resolvido
  // alargando o viewBox (300→340, CX 150→170) em vez de aproximar o rótulo
  // do anel — dá margem horizontal extra pro texto sem espremer o callout
  // nem diminuir o donut. CALLOUT_R/ELBOW_R/TICK_LEN voltam à distância
  // confortável original.
  const CX = sz.CX, CY = sz.CY, R = sz.R, ri = sz.ri;
  const CALLOUT_R = R + sz.calloutOffset, ELBOW_R = R + sz.elbowOffset, TICK_LEN = sz.tickLen;
  const gap = slices.length > 1 ? 0.022 : 0;
  let angle = -Math.PI / 2;

  let svg = `<defs>
    <filter id="mglow-${uid}" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="3.5" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <style>
      .dvslice-${uid} { cursor:pointer; transition:opacity .15s; transform-origin:${CX}px ${CY}px; }
      .dvslice-${uid}:hover { opacity:1 !important; filter:url(#mglow-${uid}); }
      .dvslice-${uid}.m-dimmed { opacity:0.32; }
      .dvcallout-${uid} { pointer-events:none; transition:opacity .15s; }
      .dvcallout-${uid}.m-dimmed { opacity:0.18; }
    </style>
  </defs>`;

  const built = [];
  slices.forEach((sl, i) => {
    const pct   = sl.value / total;
    // Teto em "quase 360°", nunca 360° exatos: quando sobra 1 única fatia
    // (100% — ex.: filtro deixou só centrais "Atenção"), sweep bateria 2π
    // certinho, início e fim do arco SVG caem no MESMO ponto, e o círculo
    // inteiro some (path degenerado, sem erro nenhum no console). PRIMEIRA
    // tentativa usou 0,0001 rad de épsilon — matemática correta no papel,
    // mas isso é só ~0,01px de distância entre os dois pontos (R≈104),
    // pequeno demais pro rasterizador não colapsar os dois num pixel só:
    // o sumiço continuava. Reusa o MESMO gap de 0,022 rad já usado (e já
    // comprovadamente visível) entre fatias normais — ordem de grandeza
    // segura que não depende de arredondamento de sub-pixel.
    const sweep = Math.min(Math.max(pct * 2 * Math.PI - gap, 0.01), 2 * Math.PI - 0.022);
    const a0 = angle + gap / 2, ae = a0 + sweep, midA = a0 + sweep / 2;

    const x1 = CX + R * Math.cos(a0),  y1 = CY + R * Math.sin(a0);
    const x2 = CX + R * Math.cos(ae),  y2 = CY + R * Math.sin(ae);
    const x3 = CX + ri * Math.cos(ae), y3 = CY + ri * Math.sin(ae);
    const x4 = CX + ri * Math.cos(a0), y4 = CY + ri * Math.sin(a0);
    const large = sweep > Math.PI ? 1 : 0;
    const pctStr = Math.round(pct * 100);

    svg += `<path class="dvslice-${uid}" data-idx="${i}" data-tip="${encodeURIComponent(sl.tipHtml)}" data-col="${sl.color}"
      d="M${x1.toFixed(1)},${y1.toFixed(1)} A${R},${R} 0 ${large},1 ${x2.toFixed(1)},${y2.toFixed(1)} L${x3.toFixed(1)},${y3.toFixed(1)} A${ri},${ri} 0 ${large},0 ${x4.toFixed(1)},${y4.toFixed(1)} Z"
      fill="${sl.color}" opacity="0.88"/>`;

    built.push({ idx: i, midA, pct, pctStr, col: sl.color, label: sl.label });
    angle += sweep + gap;
  });

  // Callouts apenas para as fatias mais relevantes (evita poluição visual
  // quando há muitos materiais — diferente do caso original de 4 níveis).
  built.filter(b => b.pct >= 0.05).sort((a, b) => b.pct - a.pct).slice(0, maxCallouts).forEach(({ idx, midA, pctStr, col, label }) => {
    const ex = CX + ELBOW_R * Math.cos(midA), ey = CY + ELBOW_R * Math.sin(midA);
    const sx = CX + CALLOUT_R * Math.cos(midA), sy = CY + CALLOUT_R * Math.sin(midA);
    const onRight = Math.cos(midA) >= 0;
    const tx = ex + (onRight ? TICK_LEN : -TICK_LEN), ty = ey;
    const labelX = tx + (onRight ? 4 : -4);
    const labelAnchor = onRight ? 'start' : 'end';

    svg += `<g class="dvcallout-${uid}" data-callout-idx="${idx}">
      <polyline points="${sx.toFixed(1)},${sy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)}"
        fill="none" stroke="${col}" stroke-width="1.1" stroke-opacity="0.7" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="1.8" fill="${col}" opacity="0.7"/>
      <text x="${labelX.toFixed(1)}" y="${(ty - 3).toFixed(1)}" text-anchor="${labelAnchor}"
        font-size="${sz.calloutPctFontSize}" font-weight="700" font-family="var(--mono)" fill="${col}">${pctStr}%</text>
      ${label ? `<text x="${labelX.toFixed(1)}" y="${(ty + 9).toFixed(1)}" text-anchor="${labelAnchor}"
        font-size="${sz.calloutLabelFontSize}" font-family="var(--mono)" fill="${col}" opacity="0.7">${label}</text>` : ''}
    </g>`;
  });

  if (typeof centerSvgFn === 'function') svg += centerSvgFn(CX, CY, ri);

  svgEl.innerHTML = svg;

  // Auto-ajuste do texto central: mede a largura REAL renderizada (evita
  // depender de estimativa por nº de caracteres, que varia por fonte/
  // navegador) e encolhe a fonte proporcionalmente se ultrapassar o
  // espaço seguro dentro do furo do donut.
  svgEl.querySelectorAll('.dv-fit-text').forEach(t => {
    const maxW = parseFloat(t.dataset.maxWidth || '58');
    try {
      const len = t.getComputedTextLength();
      if (len > maxW) {
        const curSize = parseFloat(t.getAttribute('font-size')) || 16;
        t.setAttribute('font-size', Math.max(8, curSize * (maxW / len)).toFixed(1));
      }
    } catch (e) { /* getComputedTextLength pode falhar antes do layout — ignora */ }
  });

  svgEl.querySelectorAll(`.dvslice-${uid}`).forEach(path => {
    const col = path.dataset.col;
    const tip = decodeURIComponent(path.dataset.tip);
    const idx = path.dataset.idx;
    const allSlices   = svgEl.querySelectorAll(`.dvslice-${uid}`);
    const allCallouts = svgEl.querySelectorAll(`.dvcallout-${uid}`);
    path.addEventListener('mouseenter', e => {
      allSlices.forEach(s => s.classList.toggle('m-dimmed', s !== path));
      allCallouts.forEach(c => c.classList.toggle('m-dimmed', c.dataset.calloutIdx !== idx));
      _showTip(e, tip, col);
    });
    path.addEventListener('mousemove', _moveTip);
    path.addEventListener('mouseleave', () => {
      allSlices.forEach(s => s.classList.remove('m-dimmed'));
      allCallouts.forEach(c => c.classList.remove('m-dimmed'));
      _hideTip();
    });
  });
}

// ── Tooltip do gauge de Saúde (por nível: crítico/urgente/atenção/bom) ──
function _dgVgHealthTipHtml(lvl, n, total, meta) {
  const col   = { critico: '#f43f5e', urgente: '#f97316', atencao: '#f59e0b', bom: '#10b981' }[lvl];
  const label = { critico: 'CRÍTICO', urgente: 'URGENTE', atencao: 'ATENÇÃO', bom: 'BOM' }[lvl];
  const pct   = total > 0 ? Math.round(n / total * 100) : 0;
  const diff  = meta?.diff  || 0;
  const custo = meta?.custo || 0;
  const custoColor = diff < 0 ? '#f43f5e' : '#10b981';
  const custoLabel = diff < 0 ? 'Custo estimado (perda)' : 'Custo estimado (sobra)';
  return `<div style="display:flex;align-items:center;gap:7px;margin-bottom:8px">
      <span style="width:10px;height:10px;border-radius:3px;background:${col};display:inline-block;flex-shrink:0"></span>
      <span style="font-weight:700;font-size:13px;color:var(--text)">${label}</span>
      <span style="margin-left:auto;font-family:var(--mono);font-size:11px;color:${col};font-weight:700">${n} (${pct}%)</span>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;font-family:var(--mono);font-size:10.5px">
      <div style="color:var(--text3)">Variação total</div>
      <div style="font-weight:600">${varSymbol(diff)} ${dgFmtPeso(Math.abs(diff), 1)}</div>
      ${custo > 0 ? `<div style="color:var(--text3)">${custoLabel}</div><div style="color:${custoColor};font-weight:600">${money(custo)}</div>` : ''}
      <div style="color:var(--text3)">% do total</div>
      <div style="color:var(--text)">${pct}%</div>
    </div>`;
}

// ── Tooltip dos donuts de Custo Absoluto (por material) ──
function _dgVgMaterialTipHtml(label, value, pct, color) {
  return `<div style="display:flex;align-items:center;gap:7px;margin-bottom:6px">
      <span style="width:10px;height:10px;border-radius:3px;background:${color};display:inline-block;flex-shrink:0"></span>
      <span style="font-weight:700;font-size:12.5px;color:var(--text)">${escapeHtml(label)}</span>
    </div>
    <div style="font-family:var(--mono);font-size:11px;color:var(--text2)">
      ${money(value)} <span style="color:var(--text3)">(${pct}%)</span>
    </div>`;
}

// Agrupa pares (não-neutros) por nível para alimentar o tooltip do gauge:
// itemsByLevel (lista "mat — central") e levelMeta (diff/custo agregados).
// levelSaude/diffSaude (não level/diff) — mesmo motivo de _dgVgCounts: esta
// função só alimenta o tooltip do donut de Saúde, que tem que bater com o
// Dashboard Analítico sempre pelo saldo SAP.
function _dgVgBuildHealthDonutData(pares) {
  const levelMeta = { critico: { diff: 0, custo: 0 }, urgente: { diff: 0, custo: 0 }, atencao: { diff: 0, custo: 0 }, bom: { diff: 0, custo: 0 } };
  pares.forEach(p => {
    // Sem cadastro é excluído do donut de saúde (mesma exclusão do score) —
    // sem essa guarda, levelMeta['sem_cadastro'] é undefined e quebra aqui.
    if (!levelMeta[p.levelSaude]) return;
    levelMeta[p.levelSaude].diff  += p.diffSaude;
    levelMeta[p.levelSaude].custo += Math.abs(p.custoImplicado);
  });
  return { levelMeta };
}

// svgId: id do <svg>. unitLabel: texto exibido sob o score (ex: "pares Central × Material", "centrais analisadas").
function _dgVgRenderHealthDonutSvg(svgId, counts, scoreInfo, levelMeta, unitLabel, subtitleId, summaryId) {
  const svgEl = document.getElementById(svgId);
  if (!svgEl) return;

  const total = counts.critico + counts.urgente + counts.atencao + counts.bom;
  const colorMap = { critico: '#f43f5e', urgente: '#f97316', atencao: '#f59e0b', bom: '#10b981' };
  const labelMap = { critico: 'CRÍTICO', urgente: 'URGENTE', atencao: 'ATENÇÃO', bom: 'BOM' };

  const slices = ['critico', 'urgente', 'atencao', 'bom'].filter(l => counts[l] > 0).map(l => ({
    value: counts[l], color: colorMap[l], label: labelMap[l],
    tipHtml: _dgVgHealthTipHtml(l, counts[l], total, levelMeta[l])
  }));

  const scoreColor = { bom: '#10b981', atencao: '#f59e0b', urgente: '#f97316', critico: '#f43f5e' }[scoreInfo.level] || '#10b981';
  const scoreLabelTxt = { bom: 'SAUDÁVEL', atencao: 'ATENÇÃO', urgente: 'URGENTE', critico: 'CRÍTICO' }[scoreInfo.level] || '';

  // A contagem (não redundante com o título do card) vai pro cabeçalho;
  // o nível de criticidade CONTINUA no centro do donut, junto da %.
  if (subtitleId) {
    const subEl = document.getElementById(subtitleId);
    if (subEl) subEl.textContent = `${total} ${unitLabel || ''}`.trim();
  }

  // Badges com a contagem por nível (Crítico/Urgente/Atenção/Bom) — mesmo
  // padrão visual do Dashboard Analítico (macro.js: _renderDonut, seção
  // "Summary badges"), pra manter os dois dashboards consistentes.
  if (summaryId) {
    const summEl = document.getElementById(summaryId);
    if (summEl) {
      summEl.innerHTML = ['critico', 'urgente', 'atencao', 'bom'].filter(l => counts[l] > 0).map(l => {
        const col = colorMap[l];
        return `<span style="
          display:inline-flex;align-items:center;gap:5px;
          background:${col}18;color:${col};
          border:1px solid ${col}35;
          padding:3px 10px;border-radius:5px;
          font-size:10px;font-weight:700;font-family:var(--mono);
          letter-spacing:.04em;white-space:nowrap;cursor:default">
          <span style="width:6px;height:6px;border-radius:50%;background:${col};display:inline-block;flex-shrink:0"></span>
          ${counts[l]} ${labelMap[l]}
        </span>`;
      }).join('');
    }
  }

  // Tamanho igual ao dos donuts do Dashboard Analítico (macro.js:
  // _renderDonut) — viewBox 420×300, R:104/ri:60, mesmos offsets de
  // callout, mesmas fontes de callout (12/9,5) e do texto central
  // (34/9). Posição Y do texto recalculada pra centralizar de verdade:
  // no Analítico o bloco central tem 3 linhas (score + nível + "N
  // centrais"), e as posições Y de lá foram pensadas pra esse bloco de
  // 3. Aqui a 3ª linha vai pro cabeçalho do card (não fica dentro do
  // donut), então com só 2 linhas nas MESMAS posições Y de lá, o bloco
  // sobrava espaço embaixo e ficava puxado pra cima — CY/CY+21 centraliza
  // o bloco de 2 linhas no anel.
  _dgVgDrawDonutSvg(svgEl, slices, (CX, CY, ri) => {
    const SR = ri - 8, sCirc = 2 * Math.PI * SR, sDash = (scoreInfo.score / 100) * sCirc;
    return `<circle cx="${CX}" cy="${CY}" r="${SR}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="5" style="pointer-events:none"/>
      <circle cx="${CX}" cy="${CY}" r="${SR}" fill="none" stroke="${scoreColor}" stroke-width="5"
        stroke-dasharray="${sDash.toFixed(1)} ${sCirc.toFixed(1)}" stroke-dashoffset="${(sCirc / 4).toFixed(1)}"
        stroke-linecap="round" opacity="0.55" style="pointer-events:none"/>
      <text class="dv-fit-text" data-max-width="92" x="${CX}" y="${CY + 4}" text-anchor="middle" font-size="34" font-weight="700" font-family="var(--mono)" fill="${scoreColor}" style="pointer-events:none">${scoreInfo.score}%</text>
      <text x="${CX}" y="${CY + 25}" text-anchor="middle" font-size="9" font-weight="700" font-family="var(--mono)" fill="${scoreColor}" letter-spacing=".07em" opacity="0.9" style="pointer-events:none">${scoreLabelTxt}</text>`;
  }, 6, { vbW: 420, vbH: 300, CX: 210, CY: 148, R: 104, ri: 60, calloutOffset: 22, elbowOffset: 44, tickLen: 22, calloutPctFontSize: 12, calloutLabelFontSize: 9.5 });
}

// ── Donut de Custo Absoluto (por material) — usado nas 4 categorias e no
//    combinado "Grupo de Material". items: [{ mat, total, color }]
// sizeOverride: mesmo mecanismo de _dgVgDrawDonutSvg — null usa o tamanho
// padrão (donuts de categoria); o combinado "Grupo de Material" passa um
// maior, porque o card dele é proporcionalmente mais alto que largo (ao
// contrário dos 4 pequenos, cujo card já bate certinho com o viewBox
// padrão) — sem isso, o anel ficava "sobrando" espaço vazio acima/abaixo
// dentro do card (letterboxing), parecendo pequeno demais pro tamanho do
// próprio card.
function _dgVgRenderCustoDonutSvg(svgId, items, centerTop, centerBottom, maxCallouts = 6, subtitleId, sizeOverride = null) {
  const svgEl = document.getElementById(svgId);
  if (!svgEl) return;

  const total = items.reduce((s, i) => s + i.total, 0);

  // Só a contagem de materiais vai pro subtítulo do cabeçalho — o rótulo
  // de categoria (ex: "AGREGADO") já está no título do card, seria redundante.
  if (subtitleId) {
    const subEl = document.getElementById(subtitleId);
    if (subEl) subEl.textContent = (!items.length || total <= 0) ? '' : (centerBottom || '');
  }

  if (!items.length || total <= 0) { _dgVgDrawDonutSvg(svgEl, [], null, maxCallouts, sizeOverride); return; }

  const slices = items.map(it => ({
    value: it.total, color: it.color,
    label: escapeHtml(it.mat.length > 11 ? it.mat.slice(0, 9) + '…' : it.mat),
    tipHtml: _dgVgMaterialTipHtml(it.mat, it.total, Math.round(it.total / total * 100), it.color)
  }));

  _dgVgDrawDonutSvg(svgEl, slices, (CX, CY, ri) => {
    const valStr = moneyShort(total);
    // Fonte proporcional ao raio interno (base: 17px pro ri:44 padrão) —
    // escala automaticamente pro tamanho maior do combinado, sem precisar
    // de mais um campo no sizeOverride.
    const fontSize = Math.round(17 * (ri / 44));
    return `<text class="dv-fit-text" data-max-width="${(2 * (ri - 8)).toFixed(0)}" x="${CX}" y="${CY + 6}" text-anchor="middle" font-size="${fontSize}" font-weight="700" font-family="var(--mono)" fill="var(--text)" style="pointer-events:none">${valStr}</text>`;
  }, maxCallouts, sizeOverride);
}

// ────────────────────────────────────────────
// ENTRADA — orquestra o render completo da Visão Geral
// ────────────────────────────────────────────
function renderDgVisaoGeralPdf(results, thresholds, dtIni, dtFim) {
  const topoEl = document.getElementById('dg-vg-kpis-hero');
  if (!topoEl) return; // HTML não presente (defensivo)

  if (!results.length) {
    const msg = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
    ['dg-vg-kpis-hero', 'dg-vg-extremos', 'dg-da-material', 'dg-da-rank-regional', 'dg-da-rank-central', 'dg-da-rank-material', 'dg-da-rank-categoria'].forEach(id => {
      const e = document.getElementById(id); if (e) e.innerHTML = msg;
    });
    ['categoria', 'chartRegional', 'chartUsina'].forEach(k => _dgVgDestroyChart(k));
    ['dg-vg-gauge-chart-svg', 'dg-vg-gauge-central-svg', 'dg-vg-chart-grupo', 'dg-vg-donut-agregado', 'dg-vg-donut-aglomerante', 'dg-vg-donut-aditivo', 'dg-vg-donut-adicao']
      .forEach(id => { const svgEl = document.getElementById(id); if (svgEl) svgEl.innerHTML = ''; });
    ['dg-vg-health-central-summary', 'dg-vg-health-materiais-summary']
      .forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = ''; });
    _dgVgPopularFiltroSaude([]);
    window._dgVgLastData = null;
    return;
  }

  const pares       = _dgVgBuildPares(results, thresholds, dtIni, dtFim);
  const counts      = _dgVgCounts(pares);
  const scoreInfo   = _dgVgScoreFromCounts(counts);

  const catFisica      = _dgVgVariacaoFisicaPorCategoria(pares);
  const catFisicaSplit = _dgVgVariacaoFisicaPorCategoriaSplit(pares);
  const volumePorCategoria = _dgVgVolumeMovimentadoPorCategoria(results);
  const catFisicaPct       = _dgVgVariacaoFisicaPercentualPorCategoria(catFisicaSplit, volumePorCategoria);
  const varTotalFisica = Object.values(catFisica).reduce((a, b) => a + b, 0);

  // Custo Var. (hero + extremos de Regional/Central + rankings) = Σ
  // p.custoImplicado (diff × custoMed, Custos SAP por material desde
  // _dgVgBuildPares) — soma literal, aditiva por construção: somar
  // qualquer recorte (Regional/Central/Material/Categoria) sempre
  // reproduz esse total — Σ(kg_i × preço_i) em vez de (Σkg_i) × preço
  // "blend", que quebraria a conferência "soma das tabelas bate com o
  // card" quando os materiais têm custos diferentes entre si.
  const custoTotal = pares.reduce((s, p) => s + p.custoImplicado, 0);

  const porRegionalKg = _dgVgAggKgPorChave(pares, p => p.regional);
  const porCentralKg  = _dgVgAggKgPorChave(pares, p => p.central);
  const porRegional   = _dgVgAggPorChave(pares, p => p.regional);
  const porCentral    = _dgVgAggPorChave(pares, p => p.central);
  const extRegional = _dgVgExtremos(porRegionalKg, porRegional);
  const extCentral  = _dgVgExtremos(porCentralKg, porCentral);

  const custoVarMap    = _dgVgCustoVariacaoPorMaterial(pares);
  const custoAbsPorCat = _dgVgAgruparCustoVariacaoPorCategoria(custoVarMap);

  // Est. Inicial/Entradas/Saídas/Est. Final Total (cards do Resumo do
  // Período) — mesma fonte única de custo (Custos SAP), somada por par/
  // material em vez de um preço "blend" único: ver _dgVgEstoqueTotais e
  // _dgVgCustoMovimentacaoTotais.
  const movTotais      = _dgVgMovimentacaoTotais(results);
  const estTotais      = _dgVgEstoqueTotais(pares);
  const custoMovTotais = _dgVgCustoMovimentacaoTotais(results);

  // Est. Teórico total (mesma conta do card "Variação Total" do KPI hero) —
  // usado tanto como denominador comum da % Variação de cada linha dos 4
  // rankings (_daBuildRanking) quanto, aqui, só como argumento formal pro
  // cálculo abaixo (que só precisa de Caminhões/Carretas/IBCs, não da %).
  // Ent/Saí/Aju são líquidos com sinal (ver _dgVgMovimentacaoTotais) — SOMA
  // os três. Valor idêntico ao da fórmula antiga, que subtraía a magnitude.
  const totalEstTeoricoKpi = estTotais.totalIni + movTotais.totalEnt + movTotais.totalSai + (movTotais.totalAju || 0);

  // Caminhões/Carretas/IBCs da empresa inteira, pro card "Variação" do KPI
  // hero — mesma metodologia (e mesmas funções) já usadas nos 4 rankings
  // do Detalhado Analítico: chamar _daBuildRanking com uma chave constante
  // agrupa TODOS os pares numa linha só, sem duplicar nenhum cálculo.
  const entradasFlatKpi = _daBuildEntradasFlat(results);
  const pesoMedioKpi     = _daPesoMedioPorTipo(entradasFlatKpi);
  const veiculosTotalKpi = _daBuildRanking(pares, pesoMedioKpi, () => 'total', totalEstTeoricoKpi).total;

  // Ajustes de Fechamento Mensal desconsiderados — agregados de todas as
  // centrais do período selecionado, para o badge/modal do card Variação.
  const sapFechExcluidosPeriodo = results.reduce((acc, r) => acc.concat(r.sapFechExcluidos || []), []);

  // Aviso de preço do mês (08/12/2026) — só ao vivo: mês fechado lê a
  // fotografia, e a pendência dele ficou registrada na conferência.
  const precoPend = (!results._fotografia && dtFim) ? _dgPrecoMesPendentes(pares, dtFim.getFullYear(), dtFim.getMonth() + 1) : [];
  window._dgPrecoPendAtual = precoPend;
  _dgVgRenderKpisHero(varTotalFisica, custoTotal, estTotais, movTotais, sapFechExcluidosPeriodo, custoMovTotais, veiculosTotalKpi, results, undefined, pares, precoPend);
  _dgVgRenderHealthDonuts(pares, counts, scoreInfo, thresholds, null, results);
  _dgVgPopularFiltroSaude(pares);
  _dgVgRenderChartCategoriaFisica(catFisicaPct);
  _dgVgRenderExtremos(extRegional, extCentral);
  const entriesRegional = _dgVgTop8SobraDesfalque(porRegionalKg);
  const entriesCentral  = _dgVgTop8SobraDesfalque(porCentralKg);

  _dgVgRenderChartVariacaoPorChave('dg-vg-chart-regional', entriesRegional, 'chartRegional');
  _dgVgRenderChartVariacaoPorChave('dg-vg-chart-usina',    entriesCentral,  'chartUsina');
  _dgVgRenderChartGrupoMaterial(custoAbsPorCat);
  DG_VG_CAT_ORDER.forEach(catKey => {
    _dgVgRenderDonutCategoria(`dg-vg-donut-${catKey}`, custoAbsPorCat[catKey] || [], catKey);
  });
  // Est. Teórico total já calculado mais acima (totalEstTeoricoKpi) —
  // reaproveitado aqui como denominador comum da % Variação de cada linha
  // dos 4 rankings (ver nota em _daBuildRanking).
  _daRenderDetalhadoAnalitico(results, pares, totalEstTeoricoKpi);

  // Cache de tudo o que já foi calculado nesta renderização — usado pelo
  // botão "Relatório Gerencial" (ver relatorio.js, função
  // gerarRelatorioGerencialDashboard) pra montar o PDF sem recalcular nada
  // e sem risco de os números do relatório divergirem do que está na tela.
  // Guarda também o necessário pras próximas fases do relatório (gráficos
  // de categoria/regional/central, custo por grupo, detalhado analítico),
  // pra não precisar tocar aqui de novo a cada fase. Invalidado (null) em
  // limparDashboardGerencial() e quando o período não tem dados, acima.
  window._dgVgLastData = {
    dtIni, dtFim, results, pares, counts, scoreInfo, thresholds,
    centrais: _dgVgCentraisDoPeriodo(results),
    varTotalFisica, custoTotal, catFisicaPct,
    estTotais, movTotais, custoMovTotais, totalEstTeoricoKpi, pesoMedio: pesoMedioKpi,
    extRegional, extCentral, entriesRegional, entriesCentral,
    custoAbsPorCat, veiculosTotalKpi, fechExcluidos: sapFechExcluidosPeriodo
  };
}

// Registros SAP crus por trás de Compras/Consumo (KPI cards do Resumo do
// Período) — MESMA classificação que produz movTotais.totalEnt/totalSai
// (buildDashboardGerencialResults → classificarMovSap sobre r.sapNoPeriodo,
// que já exclui "sem cadastro" na origem), senão a lista do modal não
// reconciliaria com o número do card. Formato de tupla IDÊNTICO ao toEntry
// de buildCentralCard (analitico.js) — mesmo modal (openBreakdownModal),
// mesmas colunas — só que `extra` carrega central/material A MAIS: o
// modal aqui abre pro PERÍODO INTEIRO, todas as centrais, não um par fixo
// (ver mostrarCentralMaterial em openBreakdownModal/_dgVgBotaoDetalhado).
function _dgVgColetarSapPorNatureza(results, natureza) {
  const out = [];
  // Ajustes levam a justificativa (DAI) embutida — ver _dgVgAjusteJustInfo.
  const daiPorDoc = natureza === 'aju' ? _daiIndexPorDocumentoSap() : null;
  const daiPorId  = daiPorDoc && new Map((state.ajustesSistemicos || []).map(d => [d.id, d]));
  (results || []).forEach(r => {
    (r.sapNoPeriodo || []).forEach(s => {
      const p = num(s.peso);
      if (!p || classificarMovSap(normMov(s.movimento)) !== natureza) return;
      const ref = (s.ref && String(s.ref).trim()) ? String(s.ref).trim()
                : (s.documento && String(s.documento).trim()) ? String(s.documento).trim() : '';
      const extra = {
        deposito: String(s.deposito || '').trim(), refRaw: String(s.ref || '').trim(),
        pedido: String(s.pedido || '').trim(), documento: String(s.documento || '').trim(),
        dtDoc: String(s.dtDoc || '').trim(), dtLanc: String(s.dtLanc || '').trim(), dtReg: String(s.dtReg || '').trim(),
        central: r.central, material: s.material || '—'
      };
      if (daiPorDoc) extra.just = _dgVgAjusteJustInfo(extra.documento, daiPorDoc, daiPorId);
      out.push([normMov(s.movimento), p, ref, String(s.usuario || '').trim(), String(s.dtLanc || s.dtDoc || '').trim(), extra]);
    });
  });
  out.sort((a, b) => Math.abs(num(b[1])) - Math.abs(num(a[1])));
  return out;
}

// ── Justificativa de cada Ajuste (modal "Ver detalhes" do card Ajustes) ──
// Rastreio pra diretoria (Hugo, 06/11/2026): cada linha expande mostrando
// quem fez, por quê e se está justificado. A única fonte com analista/
// motivo/anexos é a DAI, casada pelo nº do documento SAP — mesmo índice do
// link da coluna Documento (_daiIndexPorDocumentoSap). Vai EMBUTIDO na tupla
// (extra.just) porque o relatório exportado não tem state nem DAIs: só o que
// veio no data-entries. 3 níveis (decisão do Hugo):
//   ok      = DAI com ≥1 anexo   · parcial = DAI sem anexo
//   sem     = nenhuma DAI com esse documento
// ponytail: anexo de DAI não tem tipo, então "tem anexo" é o sinal de termo
// assinado; se a diretoria exigir o Termo especificamente, tipar o anexo.
function _dgVgAjusteJustInfo(documento, daiPorDoc, daiPorId) {
  const hit = documento ? daiPorDoc.get(_normDocSap(documento)) : null;
  const dai = hit && daiPorId.get(hit.daiId);
  if (!dai) return null;
  const item = _daiGetItens(dai).find(it => it.id === hit.itemId) || {};
  // Links assinados — só existem durante a geração do relatório (ver
  // _dgrAssinarAnexosDai); no app o download é o ZIP sob demanda.
  const rel = window._dgVgAnexoUrlsRel;
  return {
    daiId: dai.id, rotulo: dai.tag || dai.numero || '', numero: dai.numero || '',
    analista: dai.analista || '', dataOcorrido: dai.dataOcorrido || '',
    descricao: dai.descricao || '', objetivo: item.objetivo || '',
    informantes: _daiGetInformantes(dai).map(i => ({ nome: i.nome || '', cargo: i.cargo || '' })),
    anexos: (dai.anexos || []).map(a => ({ nome: a.nome || 'arquivo', url: (rel && a.path && rel.links[a.path]) || '' })),
    linksAte: rel ? rel.ate : ''
  };
}

function _dgVgAjusteStatus(just) {
  return !just ? 'sem' : (just.anexos && just.anexos.length) ? 'ok' : 'parcial';
}

function _dgVgAjusteBadgeHtml(st) {
  const m = {
    ok:      ['ti-circle-check', 'Justificado',     'var(--green, #10b981)', 'DAI registrada com anexo(s)'],
    parcial: ['ti-alert-circle', 'Parcial',         'var(--amber, #f59e0b)', 'DAI registrada, mas sem nenhum anexo (termo/evidência)'],
    sem:     ['ti-circle-x',     'Não justificado', 'var(--red, #f43f5e)',   'Nenhuma DAI registrada com este nº de documento SAP']
  }[st];
  return `<span class="bdm-just-badge" style="color:${m[2]}" title="${m[3]}"><i class="ti ${m[0]}"></i>${m[1]}</span>`;
}

// Painel da linha expandida. No app: "Abrir DAI" + ZIP sob demanda (nada é
// baixado antes do clique). No relatório: um link assinado por anexo.
function _dgVgAjusteDetalheHtml(extra, usuarioSap) {
  const j = extra && extra.just, doc = (extra && extra.documento) || '';
  const e = s => escapeHtml(String(s || ''));
  const noApp = typeof baixarZipDai === 'function';
  const campo = (label, valor, largo) => `<div class="bdm-just-campo${largo ? ' largo' : ''}"><span>${label}</span><div>${valor || '<span class="td-muted">—</span>'}</div></div>`;
  const base = campo('Lançado no SAP por', e(usuarioSap)) + campo('Doc. SAP', e(doc));
  if (!j) {
    return `<div class="bdm-just-det">${_dgVgAjusteBadgeHtml('sem')}<div class="bdm-just-grid">${base}</div>
      <div class="bdm-just-aviso">${doc ? 'Nenhuma DAI registrada com este documento SAP.' : 'Lançamento sem nº de documento SAP — não dá pra vincular a uma DAI.'}</div></div>`;
  }
  const infs = j.informantes.map(i => e(i.nome) + (i.cargo ? ` <span class="td-muted">(${e(i.cargo)})</span>` : '')).join('<br>');
  const anexos = !j.anexos.length ? ''
    : noApp
      ? j.anexos.map(a => `<span class="bdm-just-anexo"><i class="ti ti-paperclip"></i>${e(a.nome)}</span>`).join('')
        + `<button type="button" class="btn btn-sm" onclick="event.stopPropagation();baixarZipDai('${e(j.daiId)}')"><i class="ti ti-download"></i> Baixar ZIP</button>`
      : j.anexos.map(a => a.url
          ? `<a class="bdm-just-anexo" href="${e(a.url)}" target="_blank" rel="noopener"><i class="ti ti-download"></i>${e(a.nome)}</a>`
          : `<span class="bdm-just-anexo" title="Arquivo não disponível fora do app"><i class="ti ti-paperclip"></i>${e(a.nome)}</span>`).join('')
        + (j.linksAte ? `<span class="td-muted">links válidos até ${e(j.linksAte)}</span>` : '');
  const abrir = noApp && doc
    ? ` <button type="button" class="btn btn-sm" onclick="event.stopPropagation();abrirDaiPorDocumentoSap('${_normDocSap(doc)}')"><i class="ti ti-external-link"></i> Abrir DAI</button>` : '';
  return `<div class="bdm-just-det">${_dgVgAjusteBadgeHtml(_dgVgAjusteStatus(j))}
    <span class="bdm-just-dai"><i class="ti ti-file-text"></i>${e(j.rotulo)}${j.numero && j.numero !== j.rotulo ? ` · ${e(j.numero)}` : ''}</span>${abrir}
    <div class="bdm-just-grid">
      ${campo('Analista (DAI)', e(j.analista))}${base}
      ${campo('Data do ocorrido', e(String(j.dataOcorrido).split('-').reverse().join('/')))}
      ${campo('Função do movimento', e(j.objetivo))}
      ${campo('Informantes', infs)}
      ${campo('Motivo (descrição)', e(j.descricao).replace(/\n/g, '<br>'), true)}
      ${campo(`Anexos (${j.anexos.length})`, anexos ? `<div class="bdm-just-anexos">${anexos}</div>` : '<span style="color:var(--amber, #f59e0b)">Nenhum arquivo anexado</span>', true)}
    </div></div>`;
}

// Botão "Detalhado" — mesmo modal de Movimentações SAP do Dashboard
// Analítico (openBreakdownModal, ui.js), só que sem passar pelo HTML de
// buildAnaliticoDetailBreakdown: aquele já vem com o VALOR formatado
// embutido no botão (em kg puro, fmtKgSigned) — o card do Gerencial já
// mostra o valor certo ao lado (TON/kg, dgFmtPesoSigned), então repeti-lo
// no botão seria redundante e inconsistente.
//
// Vai como último filho do .inv-kpi-card, que ganha .dg-kpi-card-rodape:
// vira uma faixa de rodapé "Ver detalhes →" de ponta a ponta do card (ver
// .dg-kpi-detalhe-btn em components.css).
function _dgVgBotaoDetalhado(entries, title, colorVar, detalheAjuste = false) {
  if (!entries.length) return '';
  // Relatório Gerencial: a lista NÃO vai no atributo (eram ~50 MB por mês
  // e derrubavam a aba) — o gerador recolhe as entries por este gancho, grava
  // compactadas num bloco por mês e o botão só aponta pra lá (ver
  // _dgrBdmCodificarMes/_dgrBdmEmpacotar em relatorio.js). Na tela, null.
  const sink = window._dgVgDetalheSink;
  const dados = sink
    ? `data-entries-ref="${escapeHtml(sink(entries))}"`
    : `data-entries="${encodeURIComponent(JSON.stringify(entries))}"`;
  return `<button type="button" class="dg-kpi-detalhe-btn"
    onclick="event.stopPropagation();openBreakdownModal(event.currentTarget)"
    ${dados} data-fech-excluidos="" data-diag=""
    data-title="${escapeHtml(title)}" data-color="${escapeHtml(colorVar)}"
    data-local-count="" data-local-total="" data-mat="" data-central=""
    data-mostrar-central-material="1" data-detalhe-ajuste="${detalheAjuste ? '1' : ''}"
    title="Ver detalhamento — ${escapeHtml(title)}">Ver detalhes <i class="ti ti-arrow-right"></i></button>`;
}

// ── 1. Resumo do Período: DOIS níveis — Variação Total + Custo Total
//    maiores, em cima (.inv-kpi-featured-row); Est. Inicial/Entradas/
//    Saídas/Est. Final Total menores, embaixo (.inv-kpi-secondary). Sem
//    o wrapper "Destaque do Período" (removido — não fazia sentido), mas
//    MANTENDO os 2 níveis de tamanho/agrupamento. Valores por extenso,
//    sem abreviação M/K (fmtKg/money em vez de fmtKgShort/moneyShort).
// `elId` opcional — default é o container FIXO da tela; o detalhe mensal da
// Evolução (relatório) desenha num container próprio de cada mês.
// pares (opcional): alimenta a linha de Custo Var. por categoria no card
// Custo Var. (ver _dgVgCustoVarPorGrupoVeiculo). O botão "Ver detalhes" desse
// card só existe na tela (sem elId) — no relatório não há o modal.
function _dgVgRenderKpisHero(varTotalFisica, custoTotal, estTotais, movTotais, fechExcluidos = [], custoMovTotais = {}, veiculos = {}, results = [], elId, pares = null, precoPend = []) {
  const el = document.getElementById(elId || 'dg-vg-kpis-hero');
  if (!el) return;

  // Botão "Detalhado" dos cards de Compras/Consumo — abre o MESMO modal de
  // Movimentações SAP do Dashboard Analítico (openBreakdownModal), só que
  // aqui a lista cobre o PERÍODO INTEIRO, todas as centrais (por isso
  // mostrarCentralMaterial:true — o modal ganha colunas extras de Central/
  // Material pra dar pra distinguir as linhas). Reconcilia com o número do
  // card por construção: mesma classificação (classificarMovSap) sobre o
  // mesmo sapNoPeriodo que já alimenta movTotais.totalEnt/totalSai. Não usa
  // buildAnaliticoDetailBreakdown pra montar o botão em si — aquele mostra
  // o valor formatado em kg puro (fmtKgSigned), e o card já mostra o valor
  // certo (TON/kg, dgFmtPesoSigned); o botão daqui só abre o modal.
  const comprasEntries = _dgVgColetarSapPorNatureza(results, 'ent');
  const consumoEntries = _dgVgColetarSapPorNatureza(results, 'sai');
  const btnCompras = _dgVgBotaoDetalhado(comprasEntries, 'Compras', 'var(--green)');
  const btnConsumo = _dgVgBotaoDetalhado(consumoEntries, 'Consumo', 'var(--red)');
  const btnAjustes = _dgVgBotaoDetalhado(_dgVgColetarSapPorNatureza(results, 'aju'), 'Outros', 'var(--amber)', true);

  const colorFor = v => v < -0.0001 ? 'var(--red)'    : v > 0.0001 ? 'var(--amber)'    : 'var(--teal)';
  const varCol = colorFor(varTotalFisica);
  const cstCol = colorFor(custoTotal);

  // Ícone remete a desfalque/sobra FÍSICA (caixa vazia vs. caixa cheia) e
  // desfalque/sobra MONETÁRIA (moeda única vs. pilha de moedas) — mesmo
  // critério de sinal usado em toda a Visão Geral (negativo=desfalque,
  // vermelho / positivo=sobra, âmbar), aplicado também na faixa de
  // destaque no topo do card, no estilo dos cards de resumo do período.
  const varIcon = varTotalFisica < -0.0001 ? 'ti-box-off' : varTotalFisica > 0.0001 ? 'ti-box'  : 'ti-scale';
  const cstIcon = custoTotal     < -0.0001 ? 'ti-coin'    : custoTotal     > 0.0001 ? 'ti-coins' : 'ti-currency-dollar';
  const featTopStyle = col => `border-top:3px solid ${col};border-top-left-radius:var(--radius-lg);border-top-right-radius:var(--radius-lg)`;

  // % da Variação sobre o Est. Teórico Total (Ini + Ent + Saí + Aju) — "o
  // real contra o esperado". Os três baldes vêm LÍQUIDOS e com sinal de
  // _dgVgMovimentacaoTotais (totalSai negativo), por isso somam em vez de
  // subtrair. Base 0 → '—' em vez de dividir por zero (decisão: uma
  // "porcentagem sobre nada" não tem significado, não é 0%).
  const totalEstTeorico = estTotais.totalIni + movTotais.totalEnt + movTotais.totalSai + (movTotais.totalAju || 0);
  const pctVariacao = Math.abs(totalEstTeorico) > 0.0001 ? (varTotalFisica / totalEstTeorico) * 100 : null;

  // % do Custo Var. sobre o Custo Teórico Total — mesma convenção da %
  // física acima, só que com os totais de custo (custoIni do custo médio
  // do material; custoEnt/custoSai do valor real registrado no SAP).
  const custoEstTeorico = (estTotais.custoIni || 0) + (custoMovTotais.custoEnt || 0) - (custoMovTotais.custoSai || 0);
  const pctCusto = Math.abs(custoEstTeorico) > 0.0001 ? (custoTotal / custoEstTeorico) * 100 : null;

  // Evolução Estoque — Est. Final Total vs. Est. Inicial Total (kg/custo/%).
  // Diferente da Variação: aqui é a mudança BRUTA do saldo entre início e
  // fim do período, sem descontar entradas/saídas — mistura movimentação
  // real com desfalque/sobra. custoIni/custoFim já vêm calculados em
  // _dgVgEstoqueTotais (kg × custo médio do material).
  const kgEvolucao    = estTotais.totalFim - estTotais.totalIni;
  const custoEvolucao = (estTotais.custoFim || 0) - (estTotais.custoIni || 0);
  const pctEvolucao   = Math.abs(estTotais.totalIni) > 0.0001 ? (kgEvolucao / estTotais.totalIni) * 100 : null;
  const evoCol = colorFor(kgEvolucao);
  const evoIconCls = kgEvolucao < -0.0001 ? 'ti-trending-down' : kgEvolucao > 0.0001 ? 'ti-trending-up' : 'ti-minus';

  // Badge de Ajustes de Fechamento Mensal desconsiderados — guarda os
  // registros em variável global (evita serializar potencialmente
  // centenas de registros num atributo HTML) para o modal reaproveitável
  // (openFechModal, em ui.js) ler ao clicar. Compacto (ícone + contagem,
  // sem frase) e embutido na linha do rótulo do próprio card "Variação"
  // do KPI hero — ver .dg-fech-badge-compact em modules.css.
  window._dgVgFechExcluidosAtual = fechExcluidos;
  const fechBadgeCompactHtml = fechExcluidos.length
    ? `<button class="dg-fech-badge-compact" onclick="openFechModal(window._dgVgFechExcluidosAtual, 'Período selecionado')" title="${fechExcluidos.length} ajuste(s) de fechamento desconsiderado(s) neste período — clique para ver">
        <i class="ti ti-calendar-check"></i>${fechExcluidos.length}
      </button>`
    : '';

  // Caminhões/Carretas/IBCs — equivalente em veículos da variação física
  // total (mesma metodologia dos rankings do Detalhado Analítico: peso da
  // variação de cada categoria ÷ peso médio observado por entrega).
  // Ícone representa o tipo de veículo/contêiner de cada categoria:
  // Agregado→caminhão, Aglomerante→carreta, Aditivo+Adição→IBC.
  const veiculosRowHtml = `
    <div class="da-veiculos-row">
      <span class="da-veiculo-stat" style="color:${_daColorFor(veiculos.caminhoes)}" title="Caminhões — equivalente da variação de Agregado">
        <i class="ti ti-truck"></i>${_daFmtCountSigned(veiculos.caminhoes)}
      </span>
      <span class="da-veiculo-stat" style="color:${_daColorFor(veiculos.carretas)}" title="Carretas — equivalente da variação de Aglomerante">
        <i class="ti ti-container"></i>${_daFmtCountSigned(veiculos.carretas)}
      </span>
      <span class="da-veiculo-stat" style="color:${_daColorFor(veiculos.ibcs)}" title="IBCs — equivalente da variação de Aditivo + Adição">
        <i class="ti ti-box"></i>${_daFmtCountSigned(veiculos.ibcs)}
      </span>
    </div>`;

  // Custo Var. por categoria — mesmos grupos e ícones da linha de veículos do
  // card Variação (Agregado→caminhão, Aglomerante→carreta, Aditivo+Adição→
  // IBC), só que em R$ (Σ custoImplicado). Soma dos três = Custo Var. do card
  // (pares sem categoria não existem — saem na origem como "sem cadastro").
  const custoCat = pares ? _dgVgCustoVarPorGrupoVeiculo(pares) : null;
  const custoCatRowHtml = custoCat ? `
    <div class="da-veiculos-row">
      <span class="da-veiculo-stat" style="color:${_daColorFor(custoCat.agregado)}" title="Agregado — custo da variação: ${escapeHtml(money(custoCat.agregado))}">
        <i class="ti ti-truck"></i>${varSymbol(custoCat.agregado)} ${moneyShort(Math.abs(custoCat.agregado))}
      </span>
      <span class="da-veiculo-stat" style="color:${_daColorFor(custoCat.aglomerante)}" title="Aglomerante — custo da variação: ${escapeHtml(money(custoCat.aglomerante))}">
        <i class="ti ti-container"></i>${varSymbol(custoCat.aglomerante)} ${moneyShort(Math.abs(custoCat.aglomerante))}
      </span>
      <span class="da-veiculo-stat" style="color:${_daColorFor(custoCat.ibc)}" title="Aditivo + Adição — custo da variação: ${escapeHtml(money(custoCat.ibc))}">
        <i class="ti ti-box"></i>${varSymbol(custoCat.ibc)} ${moneyShort(Math.abs(custoCat.ibc))}
      </span>
    </div>` : '';
  const btnCustoVar = !elId
    ? `<button type="button" class="dg-kpi-detalhe-btn" onclick="event.stopPropagation();abrirDetalheCustoVar()" title="Custos dos materiais e paridade Custos SAP × Saídas">Ver detalhes <i class="ti ti-arrow-right"></i></button>`
    : '';

  // Magnitude do percentual, sem sinal — o sinal de sobra/desfalque já vem
  // do varSymbol() (ícone padrão do sistema), então não repetimos "+ "/"− "
  // em texto aqui (evita redundância símbolo + sinal).
  const pctAbsStr = p => Math.abs(p).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  // Largura da barra de magnitude (0-100%, "cheia" a partir de 100% de
  // desvio) — só um indicador visual rápido de tamanho, não uma escala
  // precisa. null (sem Est./Custo Teórico pra comparar) vira barra vazia.
  const pctBarWidth = p => p === null ? 0 : Math.min(100, Math.abs(p));

  el.innerHTML = `
    <div class="inv-kpi-featured-row">
      <div class="inv-kpi-card inv-kpi-card-featured" style="${featTopStyle(varCol)}">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ${varIcon}" style="color:${varCol}"></i>Variação${fechBadgeCompactHtml}</div>
          <div class="inv-kpi-value" style="color:${varCol}">${varSymbol(varTotalFisica)} ${dgFmtPeso(Math.abs(varTotalFisica))}</div>
          <div class="inv-kpi-unit">${dgPesoUnit(varTotalFisica)} bruto</div>
          ${veiculosRowHtml}
        </div>
        <div class="da-pct-zone">
          <div class="da-pct-value" style="color:${varCol}">${pctVariacao === null ? '—' : varSymbol(varTotalFisica) + ' ' + pctAbsStr(pctVariacao)}</div>
          <div class="da-pct-bar"><div class="da-pct-bar-fill" style="width:${pctBarWidth(pctVariacao)}%;background:${varCol}"></div></div>
          <div class="da-pct-caption">do Est. Teórico</div>
        </div>
      </div>
      <div class="inv-kpi-card inv-kpi-card-featured${btnCustoVar ? ' dg-kpi-card-rodape' : ''}" style="${featTopStyle(cstCol)}">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ${cstIcon}" style="color:${cstCol}"></i>Custo Var.</div>
          <div class="inv-kpi-value" style="color:${cstCol}">${varSymbol(custoTotal)} ${money(Math.abs(custoTotal))}</div>
          <div class="inv-kpi-unit">R$ bruto</div>
          ${custoCatRowHtml}
          ${precoPend.length ? `<div style="margin-top:6px;font-size:11px;color:var(--amber);cursor:pointer" onclick="event.stopPropagation();dgAbrirPrecoPendente()" title="Ver os materiais"><i class="ti ti-alert-triangle"></i> ${precoPend.length} par(es) com variação sem custo do mês no Custos SAP — valor sujeito a mudança</div>` : ''}
        </div>
        <div class="da-pct-zone">
          <div class="da-pct-value" style="color:${cstCol}">${pctCusto === null ? '—' : varSymbol(custoTotal) + ' ' + pctAbsStr(pctCusto)}</div>
          <div class="da-pct-bar"><div class="da-pct-bar-fill" style="width:${pctBarWidth(pctCusto)}%;background:${cstCol}"></div></div>
          <div class="da-pct-caption">do Custo Teórico</div>
        </div>
        ${btnCustoVar}
      </div>
    </div>
    <div class="inv-kpi-secondary">
      <div class="inv-kpi-card">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ti-archive" style="color:var(--accent)"></i>Est. Inicial Total</div>
          <div class="inv-kpi-value">${dgFmtPeso(estTotais.totalIni)}</div>
          <div class="inv-kpi-unit">${money(estTotais.custoIni || 0)}</div>
        </div>
      </div>
      <div class="inv-kpi-card${btnCompras ? ' dg-kpi-card-rodape' : ''}">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ti-arrow-bar-to-down" style="color:var(--green)"></i>Compras</div>
          <div class="inv-kpi-value">${dgFmtPesoSigned(movTotais.totalEnt)}</div>
          <div class="inv-kpi-unit">${money(custoMovTotais.custoEnt || 0)}</div>
        </div>
        ${btnCompras}
      </div>
      <div class="inv-kpi-card${btnConsumo ? ' dg-kpi-card-rodape' : ''}">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ti-arrow-bar-up" style="color:var(--red)"></i>Consumo</div>
          <div class="inv-kpi-value">${dgFmtPesoSigned(movTotais.totalSai)}</div>
          <div class="inv-kpi-unit">${money(custoMovTotais.custoSai || 0)}</div>
        </div>
        ${btnConsumo}
      </div>
      <div class="inv-kpi-card${btnAjustes ? ' dg-kpi-card-rodape' : ''}" id="dg-vg-kpi-ajustes">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ti-adjustments-alt" style="color:var(--amber)"></i>Outros</div>
          <div class="inv-kpi-value" style="color:${movValorCor(movTotais.totalAju || 0, 'var(--amber)')}">${dgFmtPesoSigned(movTotais.totalAju || 0)}</div>
          <div class="inv-kpi-unit">${money(custoMovTotais.custoAju || 0)}</div>
        </div>
        ${btnAjustes}
      </div>
      <div class="inv-kpi-card">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ti-box" style="color:var(--purple)"></i>Est. Final Total</div>
          <div class="inv-kpi-value">${dgFmtPeso(estTotais.totalFim)}</div>
          <div class="inv-kpi-unit">${money(estTotais.custoFim || 0)}</div>
        </div>
      </div>
      <div class="inv-kpi-card">
        <div class="inv-kpi-body">
          <div class="inv-kpi-label"><i class="ti ${evoIconCls}" style="color:${evoCol}"></i>Evolução Estoque</div>
          <div class="inv-kpi-value" style="color:${evoCol}">${pctEvolucao === null ? '—' : varSymbol(kgEvolucao) + ' ' + pctAbsStr(pctEvolucao)}</div>
          <div class="inv-kpi-unit">${varSymbol(kgEvolucao)} ${money(Math.abs(custoEvolucao))}</div>
          <div class="inv-kpi-unit">${varSymbol(kgEvolucao)} ${dgFmtPeso(Math.abs(kgEvolucao))}</div>
        </div>
      </div>
    </div>`;
}

// Abre modal listando os materiais sem cadastro da Visão Geral (Dashboard
// Gerencial) — mesmo padrão visual alert-modal-* já usado em
// ═══════════════════════════════════════════════════════════════════════
// MATERIAIS SEM CADASTRO — Entradas / Saídas / Lançamentos / SAP
// ═══════════════════════════════════════════════════════════════════════
// Mesmo princípio já aplicado em Materiais/Inventário/Analítico/Dashboard
// Gerencial: busca SEMPRE via materialOriginal (nunca material resolvido),
// contra o cadastro atual. Aqui, adicionalmente: botão pulsante no topo de
// cada tela de listagem bruta + selo "Sem cadastro" clicável na própria
// linha, consistente com o padrão alert-pulse-btn/dup-cad-badge já usado
// em todo o sistema.
const SEM_CADASTRO_MODULO_LABEL = {
  entradas: 'Entradas', saidas: 'Saídas', lancamentos: 'Lançamentos', sap: 'SAP'
};

// Lista de materiais sem cadastro (materialOriginal, texto exato, únicos)
// dentro de um módulo — varre o dataset COMPLETO (não só a página/filtro
// atual), mesmo critério de escopo já usado nos outros indicadores.
function getMateriaisSemCadastroDoModulo(modulo) {
  const set = new Set();
  // Memo por texto distinto dentro da varredura: são ~centenas de materiais
  // em até 1 M de linhas, e getCatKeyDoCadastro normaliza (NFD + regex
  // unicode) a cada chamada — sem isso, ~16 s por render da aba SAP.
  const cadastrado = new Map();
  (state[modulo] || []).forEach(r => {
    const raw = String(r.materialOriginal ?? '').trim();
    if (!raw) return;
    let ok = cadastrado.get(raw);
    if (ok === undefined) { ok = !!getCatKeyDoCadastro(raw); cadastrado.set(raw, ok); }
    if (!ok) set.add(raw);
  });
  return [...set].sort();
}

// Renderiza o botão pulsante no container do módulo (chamado ao final de
// cada renderXxx() da lista bruta). Cacheia a lista em window para o modal
// reaproveitar sem recalcular.
function renderSemCadastroModuloBox(modulo) {
  const el = document.getElementById(`pend-cad-${modulo}-box`);
  if (!el) return;
  const lista = getMateriaisSemCadastroDoModulo(modulo);
  window[`__semCadLista_${modulo}`] = lista;

  if (!lista.length) {
    el.innerHTML = `
      <button type="button" class="alert-pulse-btn is-ok" disabled>
        <i class="ti ti-circle-check"></i> Materiais OK
      </button>`;
    return;
  }
  el.innerHTML = `
    <button type="button" class="alert-pulse-btn is-amber" onclick="abrirSemCadastroModuloModal('${modulo}')">
      <i class="ti ti-alert-triangle"></i>
      Há ${lista.length} ${lista.length === 1 ? 'material' : 'materiais'} sem cadastro
    </button>`;
}

function abrirSemCadastroModuloModal(modulo) {
  const lista = window[`__semCadLista_${modulo}`] || [];
  const label = SEM_CADASTRO_MODULO_LABEL[modulo] || modulo;
  const sub = `${lista.length} ${lista.length === 1 ? 'material' : 'materiais'} sem cadastro em ${label} — não contam em nenhuma análise/soma até serem cadastrados`;
  dgAbrirSemCadastroModalGenerico(`alert-modal-semcad-${modulo}`, lista, sub);
}
window.abrirSemCadastroModuloModal = abrirSemCadastroModuloModal;

// Selo "Sem cadastro" clicável, para uso inline na célula de Categoria
// (Entradas/Saídas/Lançamentos) ou junto ao Material (SAP, que não tem
// coluna Categoria). Mesmo visual do badge já usado em Inventário.
function semCadastroBadgeHtml(materialOriginal) {
  return `<span class="dup-cad-badge dup-cad-badge-morto" style="cursor:pointer" title="Material sem cadastro — clique para cadastrar" onclick="event.stopPropagation();analiticoCadastrarMaterial('${escapeHtml(materialOriginal)}', event)"><i class="ti ti-alert-triangle" style="font-size:9px"></i> Sem cadastro</span>`;
}

// Modal genérico de materiais sem cadastro — reaproveitado por qualquer
// painel que precise listar materiais excluídos por falta de cadastro,
// com atalho de cadastro rápido por item. Mesmo padrão visual
// alert-modal-* já usado em Conflitos/Inventário/Pendências/Analítico.
function dgAbrirSemCadastroModalGenerico(modalId, lista, subtitulo) {
  document.getElementById(modalId)?.remove();
  if (!lista || !lista.length) return;

  const rows = lista.map(m => `
    <div class="dup-cad-row">
      <span class="dup-cad-alias" title="${escapeHtml(m)}">${escapeHtml(m)}</span>
      <button class="btn-icon" type="button" title="Cadastrar agora" onclick="analiticoCadastrarMaterial('${escapeHtml(m)}', event)">
        <i class="ti ti-plus"></i>
      </button>
    </div>`).join('');

  const overlay = document.createElement('div');
  overlay.id = modalId;
  overlay.className = 'alert-modal-overlay';
  const _escDgSemCad = (e) => {
    if (!document.body.contains(overlay)) { document.removeEventListener('keydown', _escDgSemCad); return; }
    if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _escDgSemCad); }
  };
  document.addEventListener('keydown', _escDgSemCad);
  overlay.innerHTML = `
    <div class="alert-modal-card">
      <div class="alert-modal-header">
        <div>
          <div class="alert-modal-title is-amber"><i class="ti ti-help-circle"></i> Materiais sem cadastro</div>
          <div class="alert-modal-sub">${subtitulo}</div>
        </div>
        <button class="alert-modal-close" onclick="document.getElementById('${modalId}').remove()"><i class="ti ti-x"></i></button>
      </div>
      <div class="alert-modal-body"><div class="dup-cad-group">${rows}</div></div>
    </div>`;
  document.body.appendChild(overlay);
}

// ── 3. Os dois donuts de saúde — réplica dos donuts "Materiais" e
//    "Centrais" do Dashboard Analítico, com o mesmo cálculo de percentual.
// `ids` é opcional — default é o par de gauges FIXO da tela (Visão Geral);
// passar um objeto próprio permite desenhar o MESMO par contra outro
// conjunto de elementos (ex.: o detalhe por mês da aba Evolução do
// Relatório Gerencial, um conjunto de svg/legenda por mês, ver
// _dgrEvoDetalheCardHtml em relatorio.js).
// `results` opcional — repassado pra _dgVgBuildCentralHealthData semear o
// donut de Centrais com TODA central do período, não só as que sobraram
// pares (ver nota lá). Quem chama sem period-scoped results (nenhum
// chamador hoje) só perde essa semeadura, sem quebrar nada.
function _dgVgRenderHealthDonuts(pares, countsMat, scoreMat, thresholds, ids, results) {
  ids = ids || {
    matSvg: 'dg-vg-gauge-chart-svg',  matSub: 'dg-vg-health-materiais-subtitle', matSum: 'dg-vg-health-materiais-summary',
    cenSvg: 'dg-vg-gauge-central-svg', cenSub: 'dg-vg-health-central-subtitle',   cenSum: 'dg-vg-health-central-summary'
  };
  const { levelMeta: levelMetaMat } = _dgVgBuildHealthDonutData(pares);
  _dgVgRenderHealthDonutSvg(ids.matSvg, countsMat, scoreMat, levelMetaMat, 'pares Central × Material', ids.matSub, ids.matSum);

  const { counts: countsCen, levelMeta: levelMetaCen, total: totalCen } = _dgVgBuildCentralHealthData(pares, thresholds, results);
  const scoreCen = _dgVgScoreFromCounts(countsCen);
  _dgVgRenderHealthDonutSvg(ids.cenSvg, countsCen, scoreCen, levelMetaCen, totalCen === 1 ? 'central analisada' : 'centrais analisadas', ids.cenSub, ids.cenSum);
}

// ── Filtros de Saúde Geral (Regional + Categoria) — mesmo padrão visual
//    do painel Macro do Dashboard Analítico (macro.js: _populateFilters),
//    mas CRUZADOS nos dois donuts (decisão do Hugo, set/2026): diferente
//    de lá, onde Regional só afeta Centrais e Categoria só afeta Materiais,
//    aqui os dois filtros juntos restringem os MESMOS pares usados pelos
//    dois donuts — ver _dgVgAplicarFiltroSaude. Opções vêm do que
//    REALMENTE está presente em pares (não da lista fixa de categorias/
//    regionais cadastradas) — se uma regional não tem nenhuma central no
//    período, ela nem aparece no dropdown.
function _dgVgPopularFiltroSaude(pares) {
  const selReg = document.getElementById('dg-vg-saude-f-regional');
  const selCat = document.getElementById('dg-vg-saude-f-categoria');
  if (!selReg || !selCat) return;

  const cmp = (a, b) => String(a).localeCompare(String(b), 'pt-BR');
  const regionais  = [...new Set(pares.map(p => p.regional).filter(v => v && v !== '—'))].sort(cmp);
  const categorias = [...new Set(pares.map(p => p.catKey).filter(Boolean))].sort(cmp);

  // Reseta pra "Todas" a cada análise nova — o período mudou, um filtro
  // herdado do período anterior pode não fazer sentido mais (ou nem existir).
  selReg.innerHTML = '<option value="">Todas as regionais</option>'
    + regionais.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
  selCat.innerHTML = '<option value="">Todas as categorias</option>'
    + categorias.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(DG_VG_CAT_LABELS[c] || c)}</option>`).join('');
}

// Refiltra e redesenha os 2 donuts de Saúde Geral — nada mais na tela
// recalcula (mesmo pares/thresholds/results já em window._dgVgLastData,
// ver renderDgVisaoGeralPdf). Os DOIS filtros afetam os DOIS donuts
// (decisão do Hugo, set/2026 — cruzados, não mais independentes como o
// painel Macro do Analítico): Regional também restringe Materiais (só os
// pares daquela regional), Categoria também restringe Centrais (só as
// centrais que TÊM material daquela categoria).
//
// Semeadura de central "sem par nenhum" como 'bom' (ver
// _dgVgBuildCentralHealthData) só faz sentido SEM filtro de Categoria: aí
// sim toda central da(s) regional(is) filtrada(s) conta, mesmo sem nenhum
// problema. Com Categoria ativo, uma central sem par NAQUELA categoria
// significa "não tem esse material" — motivo pra ficar de fora da leitura,
// não pra virar 'bom' (que sugeriria "tem e está saudável").
function _dgVgAplicarFiltroSaude() {
  const d = window._dgVgLastData;
  if (!d) return;
  const selReg = document.getElementById('dg-vg-saude-f-regional')?.value || '';
  const selCat = document.getElementById('dg-vg-saude-f-categoria')?.value || '';

  const pares = d.pares.filter(p =>
    (!selReg || p.regional === selReg) && (!selCat || p.catKey === selCat)
  );

  const countsMat = _dgVgCounts(pares);
  const scoreMat  = _dgVgScoreFromCounts(countsMat);
  const { levelMeta: levelMetaMat } = _dgVgBuildHealthDonutData(pares);
  _dgVgRenderHealthDonutSvg('dg-vg-gauge-chart-svg', countsMat, scoreMat, levelMetaMat, 'pares Central × Material', 'dg-vg-health-materiais-subtitle', 'dg-vg-health-materiais-summary');

  // Universo de centrais do donut de Centrais: sem filtro de Categoria, TODA
  // central do período (ou da regional filtrada) — d.centrais, ver
  // _dgVgCentraisDoPeriodo —, inclusive a sem nenhum par no mês, que conta
  // como BOM igual à carga inicial (_dgVgRenderHealthDonuts) e ao Analítico.
  // d.pares fica de fallback (mesmo formato central/regional).
  let centraisUniverso = null;
  if (!selCat) {
    centraisUniverso = [...new Set(
      (d.centrais || d.pares).filter(c => !selReg || c.regional === selReg).map(c => c.central)
    )];
  }

  const { counts: countsCen, levelMeta: levelMetaCen, total: totalCen } = _dgVgBuildCentralHealthData(pares, d.thresholds, centraisUniverso);
  const scoreCen = _dgVgScoreFromCounts(countsCen);
  _dgVgRenderHealthDonutSvg('dg-vg-gauge-central-svg', countsCen, scoreCen, levelMetaCen, totalCen === 1 ? 'central analisada' : 'centrais analisadas', 'dg-vg-health-central-subtitle', 'dg-vg-health-central-summary');
}

// ── Modal "Detalhado" dos donuts de Saúde Geral ────────────────────────
//    O donut só mostra a CONTAGEM por nível; este modal lista quem é cada
//    fatia — uma linha por central (donut de Centrais) ou por par
//    central×material (donut de Materiais), com o nível individual. Abre
//    já recortado pelo filtro de Regional/Categoria ativo nos donuts
//    (mesma leitura de _dgVgAplicarFiltroSaude), pra bater com o que está
//    na tela no momento do clique.
const _DG_VG_NIVEL_COR   = { critico: '#f43f5e', urgente: '#f97316', atencao: '#f59e0b', bom: '#10b981' };
const _DG_VG_NIVEL_LABEL = { critico: 'CRÍTICO', urgente: 'URGENTE', atencao: 'ATENÇÃO', bom: 'BOM' };
const _DG_VG_NIVEL_ORDEM = { critico: 0, urgente: 1, atencao: 2, bom: 3 };

function _dgVgNivelBadgeHtml(lvl) {
  const col = _DG_VG_NIVEL_COR[lvl] || '#94a3b8';
  return `<span style="display:inline-flex;align-items:center;gap:5px;background:${col}18;color:${col};border:1px solid ${col}35;padding:3px 9px;border-radius:5px;font-size:10px;font-weight:700;font-family:var(--mono);letter-spacing:.04em;white-space:nowrap">
    <span style="width:6px;height:6px;border-radius:50%;background:${col};display:inline-block;flex-shrink:0"></span>${_DG_VG_NIVEL_LABEL[lvl] || lvl}
  </span>`;
}

// Sobra pra cima (âmbar) / desfalque pra baixo (vermelho) — mesma
// convenção de cor já usada no resto da Visão Geral (ver _dgrValCor,
// corMov). Direto pelo sinal do kg, não por varSymbol (que devolve um
// ícone, não um sinal — não dá pra comparar string com aquilo).
function _dgVgSaudeDiffCor(v) {
  return v > 0.0001 ? '#f59e0b' : v < -0.0001 ? '#f43f5e' : 'var(--text3)';
}

// Linhas cruas (não o HTML já montado) guardadas à parte pra busca re-
// filtrar/re-renderizar sem recalcular saúde de novo a cada tecla digitada.
let _dgVgSaudeListaAtual = [];

// Atributos que tornam a linha de um modal "Ver detalhes" clicável pra
// filtrar o item no Detalhado Analítico (Hugo, 12/11/2026). Só no relatório
// exportado: lá o detalhe de cada mês traz `periodoId` e o arquivo define
// _dgrFiltrarDetalhado (ver _dgrScriptDetalhado). Na tela devolve '' — o
// Detalhado do app não tem filtros.
function _dgVgFiltroDetalhadoAttr(d, filtro) {
  if (!d || !d.periodoId || typeof _dgrFiltrarDetalhado !== 'function') return '';
  const json = JSON.stringify(Object.assign({ periodo: d.periodoId }, filtro));
  return ` class="dg-row-filtravel" data-filtro="${escapeHtml(json)}" onclick="_dgrFiltrarDetalhado(this)" title="Filtrar no Detalhado Analítico"`;
}

// `dados` opcional: um período específico ({ pares, thresholds }) em vez do
// período da tela — usado pelo detalhe de cada mês na aba Evolução do
// relatório, que não tem filtro de Regional/Categoria (por isso ignora os
// <select> da aba Dashboard nesse caso).
function abrirDetalheSaude(tipo, dados) {
  const d = dados || window._dgVgLastData;
  const overlay = document.getElementById('dg-var-saude-overlay');
  const titleEl = document.getElementById('dg-var-saude-title');
  const searchEl = document.getElementById('dg-var-saude-search');
  if (!d || !overlay) return;

  const selReg = dados ? '' : (document.getElementById('dg-vg-saude-f-regional')?.value || '');
  const selCat = dados ? '' : (document.getElementById('dg-vg-saude-f-categoria')?.value || '');
  const pares = d.pares.filter(p =>
    (!selReg || p.regional === selReg) && (!selCat || p.catKey === selCat)
  );

  if (tipo === 'centrais') {
    let centraisUniverso = null;
    if (!selCat) centraisUniverso = [...new Set((d.centrais || d.pares).filter(c => !selReg || c.regional === selReg).map(c => c.central))];
    const { linhas } = _dgVgBuildCentralHealthData(pares, d.thresholds, centraisUniverso);
    _dgVgSaudeListaAtual = linhas
      .sort((a, b) => _DG_VG_NIVEL_ORDEM[a.level] - _DG_VG_NIVEL_ORDEM[b.level] || Math.abs(b.diff) - Math.abs(a.diff))
      .map(l => ({
        searchText: l.central.toLowerCase(),
        html: `<tr${_dgVgFiltroDetalhadoAttr(dados, { central: l.central })}>
          <td>${escapeHtml(l.central)}</td>
          <td>${_dgVgNivelBadgeHtml(l.level)}</td>
          <td class="da-num" style="color:${_dgVgSaudeDiffCor(l.diff)}">${dgFmtPesoSigned(l.diff, 1)}</td>
          <td class="da-num" style="color:${_dgVgSaudeDiffCor(l.diff)}">${money(l.custo)}</td>
          <td class="da-num">${l.materiais}</td>
        </tr>`
      }));
    if (titleEl) titleEl.textContent = 'Saúde Geral — Centrais' + (selReg ? ` · ${selReg}` : '') + (d.rotulo ? ` · ${d.rotulo}` : '');
    _dgVgRenderSaudeTabela([
      { label: 'Central' }, { label: 'Nível' },
      { label: 'Variação', num: true }, { label: 'Custo', num: true }, { label: 'Materiais', num: true }
    ]);
  } else {
    _dgVgSaudeListaAtual = pares
      .filter(p => p.levelSaude !== 'sem_movimento') // fora do donut — ver _dgVgBuildPares
      .sort((a, b) => _DG_VG_NIVEL_ORDEM[a.levelSaude] - _DG_VG_NIVEL_ORDEM[b.levelSaude] || Math.abs(b.diffSaude) - Math.abs(a.diffSaude))
      .map(p => ({
        searchText: (p.central + ' ' + p.mat).toLowerCase(),
        html: `<tr${_dgVgFiltroDetalhadoAttr(dados, { central: p.central, material: p.mat })}>
          <td>${escapeHtml(p.central)}</td>
          <td>${escapeHtml(p.mat)}</td>
          <td>${_dgVgNivelBadgeHtml(p.levelSaude)}</td>
          <td class="da-num" style="color:${_dgVgSaudeDiffCor(p.diffSaude)}">${dgFmtPesoSigned(p.diffSaude, 1)}</td>
          <td class="da-num" style="color:${_dgVgSaudeDiffCor(p.diffSaude)}">${money(Math.abs(p.custoImplicado))}</td>
        </tr>`
      }));
    if (titleEl) titleEl.textContent = 'Saúde Geral — Materiais' + (selCat ? ` · ${DG_VG_CAT_LABELS[selCat] || selCat}` : '') + (d.rotulo ? ` · ${d.rotulo}` : '');
    _dgVgRenderSaudeTabela([
      { label: 'Central' }, { label: 'Material' }, { label: 'Nível' },
      { label: 'Variação', num: true }, { label: 'Custo', num: true }
    ]);
  }

  if (searchEl) searchEl.value = '';
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function _dgVgRenderSaudeTabela(colunas) {
  const el = document.getElementById('dg-var-saude-body');
  if (!el) return;
  const theadHtml = `<tr>${colunas.map(c => `<th${c.num ? ' class="da-num"' : ''}>${c.label}</th>`).join('')}</tr>`;
  el.innerHTML = `<div class="da-table-wrap"><table class="da-table">
    <thead>${theadHtml}</thead>
    <tbody id="dg-var-saude-tbody" data-cols="${colunas.length}"></tbody>
  </table></div>`;
  _dgVgFiltrarSaudeLista('');
}

function _dgVgFiltrarSaudeLista(term) {
  const tbody = document.getElementById('dg-var-saude-tbody');
  if (!tbody) return;
  const t = String(term || '').trim().toLowerCase();
  const filtradas = t ? _dgVgSaudeListaAtual.filter(l => l.searchText.includes(t)) : _dgVgSaudeListaAtual;
  tbody.innerHTML = filtradas.length
    ? filtradas.map(l => l.html).join('')
    : `<tr><td colspan="${tbody.dataset.cols || 5}" style="text-align:center;color:var(--text3);padding:22px 16px">Nenhum registro encontrado</td></tr>`;
}

function fecharDetalheSaude() {
  const overlay = document.getElementById('dg-var-saude-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

// `elId` opcional — default é o container FIXO da tela; ver nota de
// _dgVgRenderHealthDonuts acima (mesmo motivo/mesmo uso pelo detalhe mensal).
// `dadosJs` opcional — expressão JS passada como 3º argumento de
// abrirDetalheVariacao (os dados do mês, no detalhe mensal do relatório).
function _dgVgRenderExtremos(extRegional, extCentral, elId, dadosJs) {
  const el = document.getElementById(elId || 'dg-vg-extremos');
  if (!el) return;

  // Botão "Detalhado" só nos boxes com vencedor real (o vazio não tem o que
  // detalhar) — chama abrirDetalheVariacao(tipo, ext.k), que filtra pares
  // por aquela regional/central e mostra o ranking da dimensão de baixo
  // (regional→central, central→material). No relatório a função vai
  // embutida (_DGR_NOMES.detalheDash); no detalhe mensal da Evolução,
  // dadosJs aponta pros pares daquele mês (ver _dgrEvoDetalheCardHtml).
  const box = (label, ext, tipo) => {
    if (!ext) return `<div class="dg-vg-extremo-box dg-vg-extremo-empty">
      <span class="dg-vg-extremo-label">${label}</span>
      <span class="dg-vg-extremo-value">—</span>
      <span class="dg-vg-extremo-name">Sem dados no período</span>
    </div>`;
    const cls = ext.v < 0 ? 'dg-vg-extremo-neg' : 'dg-vg-extremo-pos';
    // Escapa pra dentro de string JS de ASPAS SIMPLES (não é escapeHtml —
    // isso é conteúdo de ATRIBUTO onclick, o navegador decodifica entidade
    // HTML antes do parser JS ver o valor; `&#39;` viraria `'` de novo e
    // quebraria a string na mesma hora, igual ao motivo da crase quebrando
    // o relatório).
    const chaveJs = String(ext.k).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `<div class="dg-vg-extremo-box ${cls}">
      <span class="dg-vg-extremo-label">${label}</span>
      <span class="dg-vg-extremo-value">${varSymbol(ext.v)} ${dgFmtPeso(Math.abs(ext.v))}</span>
      <span class="dg-vg-extremo-kg">${varSymbol(ext.aux || 0)} ${money(Math.abs(ext.aux || 0))}</span>
      <span class="dg-vg-extremo-name" title="${escapeHtml(ext.k)}">${escapeHtml(ext.k)}</span>
      <button type="button" class="dg-kpi-detalhe-btn"
        onclick="abrirDetalheVariacao('${tipo}', '${chaveJs}'${dadosJs ? ', ' + dadosJs : ''})"
        title="Ver detalhamento — ${escapeHtml(ext.k)}">Ver detalhes <i class="ti ti-arrow-right"></i></button>
    </div>`;
  };

  el.innerHTML =
    box('Regional · Maior Desfalque', extRegional.min && extRegional.min.v < 0 ? extRegional.min : null, 'regional') +
    box('Regional · Maior Sobra',     extRegional.max && extRegional.max.v > 0 ? extRegional.max : null, 'regional') +
    box('Central · Maior Desfalque',  extCentral.min  && extCentral.min.v  < 0 ? extCentral.min  : null, 'central') +
    box('Central · Maior Sobra',      extCentral.max  && extCentral.max.v  > 0 ? extCentral.max  : null, 'central');
}

// ── Modal "Detalhado" — Variação por Regional e Central ───────────────
//    Reaproveita _daBuildRanking (mesma agregação do Detalhado Analítico),
//    mas renderiza com _daRenderRankingVariacao: Saúde + variação em kg por
//    categoria + % + custo, em vez dos veículos do ranking lá embaixo.
//
//    Dois modos, pelo 2º argumento:
//    - chave preenchida (vem de um card de extremo, ver _dgVgRenderExtremos):
//      recorta pares por aquela regional/central primeiro, e detalha na
//      dimensão de baixo — regional abre ranking de Central, central abre
//      ranking de Material. Responde "quais centrais/materiais compõem
//      esse número".
//    - chave null (vem do botão dos 2 gráficos de barra): sem recorte,
//      ranking cheio na própria dimensão (Regional ou Central) — mesmo
//      dado que os gráficos mostram só o Top 8, aqui vem a lista inteira.
// `periodo` opcional, mesmo papel do `dados` de abrirDetalheSaude: { pares,
// pesoMedio, totalEstTeoricoKpi } de um mês da aba Evolução do relatório.
function abrirDetalheVariacao(tipo, chave, periodo) {
  const d = periodo || window._dgVgLastData;
  const overlay = document.getElementById('dg-var-detalhe-overlay');
  const titleEl = document.getElementById('dg-var-detalhe-title');
  if (!d || !overlay) return;

  // Do cache (já calculado no render) — o relatório não carrega d.results cru.
  const pesoMedio = d.pesoMedio || {};

  let paresEscopo = d.pares, keyFn, colLabel, labelFn;
  if (chave) {
    paresEscopo = d.pares.filter(p => p[tipo] === chave);
    if (tipo === 'regional') { keyFn = p => p.central; colLabel = 'Central'; }
    else                     { keyFn = p => p.mat;     colLabel = 'Material'; }
  } else if (tipo === 'regional') {
    keyFn = p => p.regional; colLabel = 'Regional';
    labelFn = k => k === '—' ? 'Sem regional' : k;
  } else {
    keyFn = p => p.central; colLabel = 'Central';
  }

  if (titleEl) {
    titleEl.textContent = chave
      ? `${tipo === 'regional' ? 'Regional' : 'Central'} ${chave} — Detalhamento por ${colLabel}`
      : `Ranking de ${colLabel === 'Regional' ? 'Regionais' : 'Centrais'} — Variação Física`;
    if (d.rotulo) titleEl.textContent += ` · ${d.rotulo}`;
  }

  // Saúde de cada linha: central → mesmo nível do donut de Centrais;
  // material (dentro de uma central) → nível do par; regional → pior nível
  // entre suas centrais (mesma regra do cabeçalho de regional do Analítico
  // micro, buildRegionalSummaryHtml).
  const { linhas: saudeCen } = _dgVgBuildCentralHealthData(d.pares, d.thresholds, d.centrais);
  const nivelCen = new Map(saudeCen.map(l => [l.central, l.level]));
  let nivelFn = k => nivelCen.get(k), catFn = null;
  if (colLabel === 'Material') {
    const nivelMat = new Map(paresEscopo.map(p => [p.mat, p.levelSaude]));
    nivelFn = k => nivelMat.get(k);
    // Lista de material: uma categoria só por linha → coluna Categoria no
    // lugar de Agregado/Aglomerante/Aditivo (Hugo, 06/11/2026).
    const catMat = new Map(paresEscopo.map(p => [p.mat,
      (typeof DG_VG_CATSUB_LABELS !== 'undefined' && DG_VG_CATSUB_LABELS[p.catSubKey]) || DG_VG_CAT_LABELS[p.catKey] || '—']));
    catFn = k => catMat.get(k) || '—';
  } else if (colLabel === 'Regional') {
    const regDe = new Map((d.centrais || d.pares).map(c => [c.central, c.regional]));
    const pior = new Map();
    nivelCen.forEach((lvl, cen) => {
      const r = regDe.get(cen), atual = pior.get(r);
      if (!atual || _DG_VG_NIVEL_ORDEM[lvl] < _DG_VG_NIVEL_ORDEM[atual]) pior.set(r, lvl);
    });
    nivelFn = k => pior.get(k);
  }

  const dados = _daBuildRanking(paresEscopo, pesoMedio, keyFn, d.totalEstTeoricoKpi, labelFn);
  // Linha → filtro do Detalhado (só no relatório, ver _dgVgFiltroDetalhadoAttr).
  const filtroDe = k => colLabel === 'Regional' ? { regional: k }
    : colLabel === 'Central' ? { central: k }
    : { central: chave, material: k };   // Material só existe dentro de uma central
  _daRenderRankingVariacao('dg-var-detalhe-body', dados, colLabel, nivelFn, catFn,
    k => _dgVgFiltroDetalhadoAttr(periodo, filtroDe(k)));

  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
}

function fecharDetalheVariacao() {
  const overlay = document.getElementById('dg-var-detalhe-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

// ═══════════════════════════════════════════════════════════════════════
// CUSTO VAR. — DETALHE: custos dos materiais + paridade Custos SAP × Saídas
// ═══════════════════════════════════════════════════════════════════════
// Botão "Ver detalhes" do card Custo Var. (Visão Geral). Lista o custo de
// cada material considerado no estoque (pares do Gerencial — custo médio do
// Custos SAP, o mesmo que valoriza a variação) e compara com o custo das
// SAÍDAS (módulo Saídas). Decisões do Hugo (09/10/2026): faixas ≤1% / 1–3% /
// 3–5% / >5%; uma linha por material com detalhe por central.
//
// Custo Saídas (por central × material) = CUSTO UNIT. das saídas (R$/kg —
// "o custo das saídas é referente ao peso em kg"), que muda conforme o
// fornecedor: média ponderada pelos kg das saídas do mês; sem saída no mês,
// a saída MAIS RECENTE de meses anteriores (várias no mesmo dia → média
// ponderada delas). Não usa o Valor Total das Saídas (na base do Hugo ele
// vinha ≈ peso, dando R$ 1,00/kg pra tudo). Ver _dgSaidasCustoPorPar.
//
// Material com várias centrais: os dois custos (SAP e Saídas) são médias das
// centrais PONDERADAS PELOS MESMOS KG (os kg de saída que sustentam o custo
// das Saídas de cada central), senão a diferença misturaria preço com "mix"
// de centrais. Sem saída nenhuma: Custo SAP ponderado pelo Est. Final (só
// exibição, sem comparação).
// Paridade geral (centro do donut) = 100% − desvio absoluto médio ponderado:
// 1 − Σ|custoSAP − custoSaídas|×kg ÷ Σ custoSaídas×kg.
const DG_PARIDADE_FAIXAS = [            // limite superior de |diferença| (%)
  { nivel: 'bom',     ate: 1,        label: 'PARIDADE' },
  { nivel: 'atencao', ate: 3,        label: 'ATENÇÃO' },
  { nivel: 'urgente', ate: 5,        label: 'URGENTE' },
  { nivel: 'critico', ate: Infinity, label: 'CRÍTICO' }
];
const DG_PARIDADE_COR = { bom: '#10b981', atencao: '#f59e0b', urgente: '#f97316', critico: '#f43f5e', sem: '#64748b' };

function _dgParidadeNivel(pctAbs) {
  return DG_PARIDADE_FAIXAS.find(f => pctAbs <= f.ate + 1e-9).nivel;
}

// Custo das Saídas por central × material:
//   { 'central|||mat': [kg, custoKg, ref, n] }
//   kg     = kg das saídas que sustentam o custo (do mês, ou do dia da saída
//            mais recente) — vira o PESO da média por material;
//   custoKg= média do Custo Unit. ponderada por esses kg;
//   ref    = 'mes' (saídas do mês) | 'dd/mm/aaaa' (última saída anterior);
//   n      = nº de saídas usadas.
// Só saídas com peso e custo > 0 (sem custo cadastrado não puxa a média pra
// baixo; devolução não é preço de compra). kg com a mesma conversão de
// unidade (TO/M³ → kg) do resto do sistema (_convertNfPesoToKg). Só os
// materiais dos pares (r.allMats). Objeto simples porque vai pra fotografia.
function _dgSaidasCustoPorPar(results, dtIni, dtFim) {
  ensureSaidasIndex();
  const ini = dtIni.getTime(), fim = dtFim.getTime();
  const out = {};
  (results || []).forEach(r => {
    const mats = new Set(r.allMats || []);
    const doMes = new Map(), anterior = new Map();
    (_saidasByCentral.get(r.central) || []).forEach(s => {
      const mat = s.material || '—';
      if (!mats.has(mat)) return;
      const custo = num(s.custo), p = num(s.peso);
      if (!(custo > 0) || !(p > 0)) return;
      const ts = parseDateTs(s.dtEmissao);
      if (ts === null || ts > fim) return;
      const kg = _convertNfPesoToKg(p, s.um, s.material, s.fornecedor);
      if (ts >= ini) {
        const a = doMes.get(mat) || { kg: 0, cxk: 0, n: 0 };
        a.kg += kg; a.cxk += custo * kg; a.n++;
        doMes.set(mat, a);
      } else {
        const a = anterior.get(mat);
        if (!a || ts > a.ts) anterior.set(mat, { ts, kg, cxk: custo * kg, n: 1 });
        else if (ts === a.ts) { a.kg += kg; a.cxk += custo * kg; a.n++; }
      }
    });
    new Set([...doMes.keys(), ...anterior.keys()]).forEach(mat => {
      const m = doMes.get(mat), a = anterior.get(mat);
      const k = r.central + '|||' + mat;
      if (m && m.kg > 0) out[k] = [m.kg, m.cxk / m.kg, 'mes', m.n];
      else if (a && a.kg > 0) out[k] = [a.kg, a.cxk / a.kg, fmtPtDate(new Date(a.ts)), a.n];
    });
  });
  return out;
}
const DG_SAIDAS_CUSTO_V = 2; // formato de _dgSaidasCustoPorPar gravado na fotografia

// Monta tudo o que o modal mostra a partir do cache da Visão Geral
// (window._dgVgLastData). Mês congelado: Saídas também da fotografia (só se
// ela já tiver o formato atual — fotografia antiga cai no cálculo ao vivo,
// com aviso).
function _dgCustoParidadeDados(d) {
  const fz = d.results && d.results._fotografia;
  const saidasFz = fz && fz.saidasCustoV === DG_SAIDAS_CUSTO_V ? fz.saidasCusto : null;
  const saidas = saidasFz || _dgSaidasCustoPorPar(d.results, d.dtIni, d.dtFim);

  const porMat = new Map();
  d.pares.forEach(p => {
    const [kgRef, custoSai, ref, n] = saidas[p.central + '|||' + p.mat] || [0, null, null, 0];
    if (!porMat.has(p.mat)) {
      porMat.set(p.mat, { mat: p.mat, catKey: p.catKey, catSubKey: p.catSubKey, diff: 0, custoVar: 0, kgRef: 0, saiXkg: 0, sapXkg: 0, sapXestFim: 0, estFim: 0, sapSoma: 0, sapN: 0, refsMes: 0, refsAnt: 0, centrais: [] });
    }
    const m = porMat.get(p.mat);
    m.diff += p.diff; m.custoVar += p.custoImplicado;
    // Par sem Custos SAP não entra na média do material (puxaria o Custo SAP
    // pra baixo); continua na lista de centrais com o motivo.
    if (kgRef > 0 && p.custoMed > 0) {
      m.kgRef += kgRef; m.saiXkg += custoSai * kgRef; m.sapXkg += p.custoMed * kgRef;
      if (ref === 'mes') m.refsMes++; else m.refsAnt++;
    }
    m.estFim += Math.max(0, p.estoqueFim || 0); m.sapXestFim += p.custoMed * Math.max(0, p.estoqueFim || 0);
    if (p.custoMed > 0) { m.sapSoma += p.custoMed; m.sapN++; }
    m.centrais.push({ central: p.central, regional: p.regional, diff: p.diff, custoVar: p.custoImplicado, custoSap: p.custoMed, kgRef, custoSai, ref, n });
  });

  const comparar = (custoSap, custoSai) => {
    if (custoSai === null || custoSai === undefined) return { difPct: null, nivel: 'sem', motivo: 'sem saída registrada' };
    if (!(custoSap > 0)) return { difPct: null, nivel: 'sem', motivo: 'sem Custos SAP' };
    const difPct = (custoSap - custoSai) / custoSai * 100;
    return { difPct, nivel: _dgParidadeNivel(Math.abs(difPct)) };
  };

  let desvio = 0, base = 0;
  const materiais = [...porMat.values()].map(m => {
    const temRef = m.kgRef > 0;
    const custoSap = temRef ? m.sapXkg / m.kgRef
                   : m.estFim > 0.0001 ? m.sapXestFim / m.estFim
                   : (m.sapN ? m.sapSoma / m.sapN : 0);
    const custoSai = temRef ? m.saiXkg / m.kgRef : null;
    const cmp = temRef ? comparar(custoSap, custoSai)
              : m.centrais.some(c => c.custoSai !== null) ? { difPct: null, nivel: 'sem', motivo: 'sem Custos SAP' }
              : { difPct: null, nivel: 'sem', motivo: 'sem saída registrada' };
    if (cmp.difPct !== null) { desvio += Math.abs(custoSap - custoSai) * m.kgRef; base += custoSai * m.kgRef; }
    // Origem do Custo Saídas do material: só do mês, só anteriores, ou misto.
    const origem = !temRef ? null : !m.refsAnt ? 'média do mês' : !m.refsMes ? 'saídas anteriores' : 'mês + saídas anteriores';
    m.centrais.forEach(c => Object.assign(c, comparar(c.custoSap, c.custoSai)));
    m.centrais.sort((a, b) => Math.abs(b.custoVar) - Math.abs(a.custoVar));
    return { ...m, custoSap, custoSai, origem, ...cmp };
  }).sort((a, b) => Math.abs(b.custoVar) - Math.abs(a.custoVar));

  const counts = { bom: 0, atencao: 0, urgente: 0, critico: 0, sem: 0 };
  const meta   = { bom: { valor: 0, dif: 0 }, atencao: { valor: 0, dif: 0 }, urgente: { valor: 0, dif: 0 }, critico: { valor: 0, dif: 0 } };
  materiais.forEach(m => {
    counts[m.nivel]++;
    if (meta[m.nivel]) { meta[m.nivel].valor += m.custoSai * m.kgRef; meta[m.nivel].dif += (m.custoSap - m.custoSai) * m.kgRef; }
  });
  const desvioPct = base > 0 ? desvio / base * 100 : null;
  return {
    materiais, counts, meta,
    paridade: desvioPct === null ? null : Math.max(0, 100 - desvioPct),
    nivelGeral: desvioPct === null ? 'sem' : _dgParidadeNivel(desvioPct),
    custoVarTotal: d.pares.reduce((s, p) => s + p.custoImplicado, 0),
    saidasAoVivoEmMesFechado: !!fz && !saidasFz,
    rotulo: d.dtIni ? `${MESES_NOME_DG[d.dtIni.getMonth()]}/${d.dtIni.getFullYear()}` : ''
  };
}

let _dcpDados = null, _dcpFiltro = 'todos';

function abrirDetalheCustoVar() {
  const d = window._dgVgLastData;
  const overlay = document.getElementById('dg-custo-detalhe-overlay');
  if (!d || !overlay) return;
  _dcpDados = _dgCustoParidadeDados(d);
  _dcpFiltro = 'todos';
  const t = document.getElementById('dg-custo-detalhe-title');
  if (t) t.textContent = `Custo Var. — Custos dos materiais${_dcpDados.rotulo ? ' · ' + _dcpDados.rotulo : ''}`;
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  _dcpRender();
}

function fecharDetalheCustoVar() {
  const overlay = document.getElementById('dg-custo-detalhe-overlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

function dcpFiltrar(nivel) { _dcpFiltro = nivel; _dcpRender(); }

// el = a própria linha do material (clique em qualquer ponto dela).
function dcpToggleMat(el) {
  const tr = el.closest('tr');
  const aberto = tr.classList.toggle('dcp-aberto');
  let prox = tr.nextElementSibling;
  while (prox && prox.classList.contains('dcp-central-row')) { prox.style.display = aberto ? '' : 'none'; prox = prox.nextElementSibling; }
}

function _dcpRender() {
  const body = document.getElementById('dg-custo-detalhe-body');
  const D = _dcpDados;
  if (!body || !D) return;

  // R$/kg com 4 casas — a comparação é em décimos de centavo (faixa de 1%).
  const ckg = v => v === null || v === undefined ? '—' : 'R$ ' + num(v).toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  const ton = v => (num(v) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TON';
  const tonS = v => Math.abs(num(v)) < 0.0001 ? ton(0) : (num(v) > 0 ? '+' : '−') + ton(Math.abs(num(v)));
  const lbl = { bom: 'PARIDADE', atencao: 'ATENÇÃO', urgente: 'URGENTE', critico: 'CRÍTICO', sem: 'SEM COMPARAÇÃO' };
  const badge = (nivel, motivo) => `<span class="dcp-badge" style="color:${DG_PARIDADE_COR[nivel]};background:${DG_PARIDADE_COR[nivel]}18;border-color:${DG_PARIDADE_COR[nivel]}40"${motivo ? ` title="${escapeHtml(motivo)}"` : ''}>${nivel === 'sem' ? escapeHtml(motivo || lbl.sem) : lbl[nivel]}</span>`;
  const difTxt = v => v === null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
  // Origem do Custo Saídas, embaixo do valor (mesmo estilo de .da-mat-cat).
  const origemCentral = c => c.custoSai === null ? '' : c.ref === 'mes'
    ? `<span class="da-mat-cat">média do mês · ${c.n} saída${c.n === 1 ? '' : 's'}</span>`
    : `<span class="da-mat-cat dcp-ref-ant">última saída ${escapeHtml(c.ref)}</span>`;
  const origemMat = m => m.origem ? `<span class="da-mat-cat${m.origem === 'média do mês' ? '' : ' dcp-ref-ant'}">${m.origem}</span>` : '';

  const lista = D.materiais.filter(m => _dcpFiltro === 'todos' || m.nivel === _dcpFiltro);
  const linhas = lista.map(m => `
    <tr class="dcp-mat-row" onclick="dcpToggleMat(this)" title="Clique para ver por central">
      <td>
        <span class="dcp-exp"><i class="ti ti-chevron-right"></i></span>
        <span class="da-mat-name">${escapeHtml(m.mat)}</span>
        ${m.catKey ? `<span class="da-mat-cat">${escapeHtml(DG_VG_CATSUB_LABELS[m.catSubKey] || DG_VG_CAT_LABELS[m.catKey] || m.catKey)}</span>` : ''}
      </td>
      <td class="da-num" style="color:${_daColorFor(m.diff)}">${tonS(m.diff)}</td>
      <td class="da-num">${ckg(m.custoSap)}</td>
      <td class="da-num" style="color:${_daColorFor(m.custoVar)}">${_daFmtMoneySigned(m.custoVar)}</td>
      <td class="da-num">${ckg(m.custoSai)}${origemMat(m)}</td>
      <td class="da-num">${m.kgRef > 0 ? ton(m.kgRef) : '—'}</td>
      <td class="da-num" style="color:${DG_PARIDADE_COR[m.nivel]}">${difTxt(m.difPct)}</td>
      <td class="da-num">${badge(m.nivel, m.motivo)}</td>
    </tr>
    ${m.centrais.map(c => `
    <tr class="dcp-central-row" style="display:none">
      <td><span class="dcp-central-nome">${escapeHtml(c.central)}</span>${c.regional && c.regional !== '—' ? `<span class="da-mat-cat">${escapeHtml(c.regional)}</span>` : ''}</td>
      <td class="da-num" style="color:${_daColorFor(c.diff)}">${tonS(c.diff)}</td>
      <td class="da-num">${ckg(c.custoSap)}</td>
      <td class="da-num" style="color:${_daColorFor(c.custoVar)}">${_daFmtMoneySigned(c.custoVar)}</td>
      <td class="da-num">${ckg(c.custoSai)}${origemCentral(c)}</td>
      <td class="da-num">${c.kgRef > 0 ? ton(c.kgRef) : '—'}</td>
      <td class="da-num" style="color:${DG_PARIDADE_COR[c.nivel]}">${difTxt(c.difPct)}</td>
      <td class="da-num">${badge(c.nivel, c.motivo)}</td>
    </tr>`).join('')}`).join('');

  const totDiff = lista.reduce((s, m) => s + m.diff, 0);
  const totCusto = lista.reduce((s, m) => s + m.custoVar, 0);
  const filtroBtn = (nivel, txt) => `<button type="button" class="dcp-filtro${_dcpFiltro === nivel ? ' active' : ''}" onclick="dcpFiltrar('${nivel}')"${nivel !== 'todos' ? ` style="--dcp-cor:${DG_PARIDADE_COR[nivel]}"` : ''}>${txt}</button>`;
  const totalMat = D.materiais.length;

  body.innerHTML = `
    ${D.saidasAoVivoEmMesFechado ? `<div class="dg-fz-banner dg-fz-alerta"><i class="ti ti-alert-triangle"></i><span>Esta fotografia é anterior ao detalhamento de custos: o custo das Saídas abaixo foi calculado agora (as Saídas do mês fechado estão travadas). Refaça a fotografia em Admin → Fechamento para congelá-lo também.</span></div>` : ''}
    <div class="dcp-topo">
      <div class="oc-chart-card dcp-donut-card">
        <div class="oc-chart-title"><i class="ti ti-scale"></i> Paridade Custos SAP × Saídas</div>
        <div class="dcp-donut-sub">${totalMat - D.counts.sem} de ${totalMat} materiais comparados</div>
        <div style="display:flex;justify-content:center"><div style="width:420px;max-width:96%">
          <svg id="dg-custo-paridade-svg" viewBox="0 0 420 300" style="overflow:visible;width:100%;height:auto;display:block"></svg>
        </div></div>
        <div id="dg-custo-paridade-summary" class="dcp-summary"></div>
      </div>
      <div class="dcp-kpis">
        <div class="inv-kpi-card"><div class="inv-kpi-body">
          <div class="inv-kpi-label">Custo Var. (card)</div>
          <div class="inv-kpi-value" style="color:${_daColorFor(D.custoVarTotal)}">${_daFmtMoneySigned(D.custoVarTotal)}</div>
          <div class="inv-kpi-unit">Σ variação × custo Custos SAP de cada central × material</div>
        </div></div>
        <div class="inv-kpi-card"><div class="inv-kpi-body">
          <div class="inv-kpi-label">Paridade geral</div>
          <div class="inv-kpi-value" style="color:${DG_PARIDADE_COR[D.nivelGeral]}">${D.paridade === null ? '—' : D.paridade.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'}</div>
          <div class="inv-kpi-unit">100% − desvio médio ponderado pelos kg de saída</div>
        </div></div>
        <div class="dcp-legenda">
          <div><strong>Custo SAP</strong> — custo médio do Custos SAP do mês (o que valoriza a variação). No material, média das centrais ponderada pelos kg de saída (sem saída: pelo Est. Final).</div>
          <div><strong>Custo Saídas</strong> — Custo Unit. (R$/kg) das Saídas, que muda conforme o fornecedor: média ponderada pelos kg das saídas do mês; sem saída no mês, a saída mais recente de meses anteriores.</div>
          <div><strong>Kg Saídas</strong> — kg que sustentam o Custo Saídas (do mês, ou do dia da última saída).</div>
          <div><strong>Faixas</strong> — Paridade até 1% · Atenção 1–3% · Urgente 3–5% · Crítico acima de 5%.</div>
        </div>
      </div>
    </div>
    <div class="dcp-filtros">
      ${filtroBtn('todos', `Todos (${totalMat})`)}
      ${['bom', 'atencao', 'urgente', 'critico', 'sem'].filter(n => D.counts[n]).map(n => filtroBtn(n, `${n === 'sem' ? 'Sem comparação' : lbl[n][0] + lbl[n].slice(1).toLowerCase()} (${D.counts[n]})`)).join('')}
    </div>
    <div class="da-table-wrap">
      <table class="da-table dcp-table">
        <thead><tr>
          <th>Grupo SAP</th>
          <th class="da-num">Variação</th>
          <th class="da-num">Custo SAP</th>
          <th class="da-num">Custo Var.</th>
          <th class="da-num">Custo Saídas</th>
          <th class="da-num">Kg Saídas</th>
          <th class="da-num">Diferença</th>
          <th class="da-num">Paridade</th>
        </tr></thead>
        <tbody>${linhas || '<tr><td colspan="8" style="text-align:center;color:var(--text3)">Nenhum material nesta faixa.</td></tr>'}</tbody>
        <tfoot><tr class="da-total-row">
          <td>Total${_dcpFiltro !== 'todos' ? ' (filtro)' : ''}</td>
          <td class="da-num" style="color:${_daColorFor(totDiff)}">${tonS(totDiff)}</td>
          <td class="da-num"></td>
          <td class="da-num" style="color:${_daColorFor(totCusto)}">${_daFmtMoneySigned(totCusto)}</td>
          <td class="da-num"></td><td class="da-num"></td><td class="da-num"></td><td class="da-num"></td>
        </tr></tfoot>
      </table>
    </div>`;

  _dcpRenderDonut(D);
}

// Mesmo desenho do donut de Saúde (_dgVgRenderHealthDonutSvg): fatias =
// materiais por faixa; centro = paridade geral.
function _dcpRenderDonut(D) {
  const svgEl = document.getElementById('dg-custo-paridade-svg');
  if (!svgEl) return;
  const niveis = ['critico', 'urgente', 'atencao', 'bom'];
  const lbl = { bom: 'PARIDADE', atencao: 'ATENÇÃO', urgente: 'URGENTE', critico: 'CRÍTICO' };
  const total = niveis.reduce((s, n) => s + D.counts[n], 0);
  const slices = niveis.filter(n => D.counts[n] > 0).map(n => {
    const pct = total ? Math.round(D.counts[n] / total * 100) : 0;
    const dif = D.meta[n].dif;
    return {
      value: D.counts[n], color: DG_PARIDADE_COR[n], label: lbl[n],
      tipHtml: `<div style="display:flex;align-items:center;gap:7px;margin-bottom:8px">
          <span style="width:10px;height:10px;border-radius:3px;background:${DG_PARIDADE_COR[n]};display:inline-block"></span>
          <span style="font-weight:700;font-size:13px;color:var(--text)">${lbl[n]}</span>
          <span style="margin-left:auto;font-family:var(--mono);font-size:11px;color:${DG_PARIDADE_COR[n]};font-weight:700">${D.counts[n]} (${pct}%)</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 12px;font-family:var(--mono);font-size:10.5px">
          <div style="color:var(--text3)">Kg saídas × Custo Saídas</div><div style="font-weight:600">${money(D.meta[n].valor)}</div>
          <div style="color:var(--text3)">SAP − Saídas (R$)</div><div style="font-weight:600">${dif >= 0 ? '+' : '−'} ${money(Math.abs(dif))}</div>
        </div>`
    };
  });
  const cor = DG_PARIDADE_COR[D.nivelGeral];
  const centroTxt = D.paridade === null ? '—' : D.paridade.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  const centroLbl = D.nivelGeral === 'sem' ? 'SEM DADOS' : lbl[D.nivelGeral];
  const score = D.paridade === null ? 0 : D.paridade;
  _dgVgDrawDonutSvg(svgEl, slices, (CX, CY, ri) => {
    const SR = ri - 8, sCirc = 2 * Math.PI * SR, sDash = (score / 100) * sCirc;
    return `<circle cx="${CX}" cy="${CY}" r="${SR}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="5" style="pointer-events:none"/>
      <circle cx="${CX}" cy="${CY}" r="${SR}" fill="none" stroke="${cor}" stroke-width="5"
        stroke-dasharray="${sDash.toFixed(1)} ${sCirc.toFixed(1)}" stroke-dashoffset="${(sCirc / 4).toFixed(1)}"
        stroke-linecap="round" opacity="0.55" style="pointer-events:none"/>
      <text class="dv-fit-text" data-max-width="92" x="${CX}" y="${CY + 4}" text-anchor="middle" font-size="30" font-weight="700" font-family="var(--mono)" fill="${cor}" style="pointer-events:none">${centroTxt}</text>
      <text x="${CX}" y="${CY + 25}" text-anchor="middle" font-size="9" font-weight="700" font-family="var(--mono)" fill="${cor}" letter-spacing=".07em" opacity="0.9" style="pointer-events:none">${centroLbl}</text>`;
  }, 6, { vbW: 420, vbH: 300, CX: 210, CY: 148, R: 104, ri: 60, calloutOffset: 22, elbowOffset: 44, tickLen: 22, calloutPctFontSize: 12, calloutLabelFontSize: 9.5 });

  const summ = document.getElementById('dg-custo-paridade-summary');
  if (summ) summ.innerHTML = niveis.filter(n => D.counts[n]).map(n => `<span class="dcp-badge" style="color:${DG_PARIDADE_COR[n]};background:${DG_PARIDADE_COR[n]}18;border-color:${DG_PARIDADE_COR[n]}35">
      <span style="width:6px;height:6px;border-radius:50%;background:${DG_PARIDADE_COR[n]};display:inline-block"></span>${D.counts[n]} ${lbl[n]}</span>`).join('')
    + (D.counts.sem ? `<span class="dcp-badge" style="color:${DG_PARIDADE_COR.sem};background:${DG_PARIDADE_COR.sem}18;border-color:${DG_PARIDADE_COR.sem}35">${D.counts.sem} SEM COMPARAÇÃO</span>` : '');
}

// Custo Var. (Σ custoImplicado) por grupo da linha de veículos do card.
function _dgVgCustoVarPorGrupoVeiculo(pares) {
  const out = { agregado: 0, aglomerante: 0, ibc: 0 };
  (pares || []).forEach(p => {
    const g = p.catKey === 'agregado' ? 'agregado' : p.catKey === 'aglomerante' ? 'aglomerante'
            : (p.catKey === 'aditivo' || p.catKey === 'adicao') ? 'ibc' : null;
    if (g) out[g] += p.custoImplicado || 0;
  });
  return out;
}

// Plugin customizado (sem dependência externa — mantém o app 100%
// client-side/offline) que escreve o valor de cada barra logo fora da
// ponta dela. O comprimento da barra reflete o percentual (dataset.data),
// mas o rótulo mostra o kg real (dataset.kgValues, array paralelo) — é o
// kg que importa pra ação, o percentual é só pra dar tamanho justo à
// barra entre categorias de porte muito diferente.
const _dgVgBarValueLabelsPlugin = {
  id: 'dgVgBarValueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const fontSize = chart.options.plugins?.dgVgBarValueLabels?.fontSize || 10;
    chart.data.datasets.forEach((dataset, dsIndex) => {
      const meta = chart.getDatasetMeta(dsIndex);
      if (meta.hidden) return;
      meta.data.forEach((bar, i) => {
        const pctValue = dataset.data[i];
        const kgValue  = (dataset.kgValues && dataset.kgValues[i]) || 0;
        if (!pctValue || !kgValue) return; // sem barra, sem rótulo
        const { x, y, base } = bar.getProps(['x', 'y', 'base'], true);
        const negative = pctValue < 0;
        const texto = dgFmtPeso(Math.abs(kgValue), 1);
        ctx.save();
        ctx.font = `600 ${fontSize}px 'DM Mono', monospace`;
        ctx.textBaseline = 'middle';

        // SEMPRE prefere desenhar DENTRO da barra quando ela tiver espaço
        // pro texto — o texto fica então inteiramente contido dentro dos
        // próprios limites da barra (base↔x), sem depender em nada da
        // posição do rótulo do eixo Y (à esquerda) nem da coluna Δ
        // desenhada por outro plugin (à direita). Isso elimina de vez o
        // risco de colidir com qualquer um dos dois, pra qualquer
        // combinação de dados/fonte. Só cai pra fora (comportamento
        // antigo) quando a própria barra é curta demais pro texto caber
        // dentro dela — nesse caso a barra também está longe das bordas
        // (é a categoria menos grave), então sobra espaço de sobra fora.
        const largura = ctx.measureText(texto).width;
        const larguraBarra = Math.abs(base - x);
        const MARGEM = 14;
        const desenharDentro = larguraBarra >= largura + MARGEM;

        if (desenharDentro) {
          ctx.fillStyle = '#fff';
          ctx.textAlign = negative ? 'left' : 'right';
          ctx.fillText(texto, x + (negative ? 6 : -6), y);
        } else {
          ctx.fillStyle = negative ? '#f43f5e' : '#f59e0b';
          ctx.textAlign = negative ? 'right' : 'left';
          ctx.fillText(texto, x + (negative ? -6 : 6), y);
        }
        ctx.restore();
      });
    });
  }
};

// Segundo plugin: desenha o total líquido (Δ = desfalque + sobra) de cada
// categoria numa coluna fixa à direita do gráfico — sempre na mesma
// posição X, alinhado pela linha (posição Y) de cada categoria via
// chart.scales.y. Ficou numa coluna fixa em vez de embutido no nome da
// categoria (eixo Y) porque nomes de tamanhos diferentes (Adição vs.
// Aglomerante) desalinhavam visualmente as duas linhas empilhadas.
const _dgVgCategoryTotalsPlugin = {
  id: 'dgVgCategoryTotals',
  afterDatasetsDraw(chart) {
    const totals = chart.options.plugins?.dgVgCategoryTotals?.totals;
    if (!totals || !totals.length) return;
    const fontSize = chart.options.plugins?.dgVgCategoryTotals?.fontSize || 10;
    const { ctx, width } = chart;
    ctx.save();
    ctx.font = `600 ${fontSize}px 'DM Mono', monospace`;
    ctx.fillStyle = '#7b85a0';
    ctx.textBaseline = 'middle';
    // Ancorado pela BORDA DIREITA do canvas (textAlign:'right', x fixo
    // perto do fim), não por um X fixo à esquerda crescendo pra direita
    // (versão anterior) — dessa forma o texto NUNCA passa da borda do
    // canvas, não importa o tamanho (ex.: "Δ +123,6 TON" cortado com
    // fonte maior). O texto cresce "pra dentro" a partir da borda.
    ctx.textAlign = 'right';
    totals.forEach((totalKg, i) => {
      const y = chart.scales.y.getPixelForTick(i);
      if (y == null) return;
      ctx.fillText(`Δ ${dgFmtPesoSigned(totalKg, 1)}`, width - 8, y);
    });
    ctx.restore();
  }
};

// canvasId/chartKey opcionais — default é o gráfico FIXO da tela; o detalhe
// mensal da Evolução (relatorio.js) desenha o mesmo gráfico por mês, cada um
// no seu canvas. Mesmo padrão de _dgVgRenderChartVariacaoPorChave.
function _dgVgRenderChartCategoriaFisica(catFisicaPct, canvasId, chartKey) {
  const ctx = document.getElementById(canvasId || 'dg-vg-chart-categoria');
  if (!ctx) return;
  chartKey = chartKey || 'categoria';
  _dgVgDestroyChart(chartKey);
  const { textCol, gridCol, tickFont } = _dgVgTheme();

  // Reordena as categorias da maior pra menor variação líquida — Δ =
  // desfalqueKg + sobraKg, em kg (mesma conta da coluna "Δ" à direita do
  // gráfico). A categoria com o maior desvio em peso sempre aparece no
  // topo do gráfico, não importa a ordem fixa de DG_VG_CAT_ORDER. Antes
  // era ordenado por severidade percentual (|desfalque%| + |sobra%|);
  // decisão do Hugo (09/09/2026) de priorizar o peso em vez do %.
  const catOrdenadaPorVariacao = [...DG_VG_CAT_ORDER].sort((a, b) => {
    const totA = Math.abs((catFisicaPct[a]?.desfalqueKg || 0) + (catFisicaPct[a]?.sobraKg || 0));
    const totB = Math.abs((catFisicaPct[b]?.desfalqueKg || 0) + (catFisicaPct[b]?.sobraKg || 0));
    return totB - totA;
  });

  const labels        = catOrdenadaPorVariacao.map(k => DG_VG_CAT_LABELS[k]);
  const desfalquesPct = catOrdenadaPorVariacao.map(k => catFisicaPct[k]?.desfalquePct || 0);
  const sobrasPct     = catOrdenadaPorVariacao.map(k => catFisicaPct[k]?.sobraPct || 0);
  const desfalquesKg  = catOrdenadaPorVariacao.map(k => catFisicaPct[k]?.desfalqueKg || 0);
  const sobrasKg      = catOrdenadaPorVariacao.map(k => catFisicaPct[k]?.sobraKg || 0);
  // Total líquido por categoria (desfalque + sobra, em kg) — vira a
  // coluna fixa "Δ" à direita do gráfico (ver _dgVgCategoryTotalsPlugin).
  const totaisKg      = catOrdenadaPorVariacao.map((_, i) => desfalquesKg[i] + sobrasKg[i]);
  const fmtPct        = v => Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';

  // Comprimento da barra: 0-100% do MAIOR valor do gráfico, derivado do
  // mesmo kg que define a ordenação — assim a pirâmide (maior no topo)
  // nunca contradiz o desenho. Antes o tamanho vinha do % do volume da
  // própria categoria, o que invertia tudo: Adição movimenta pouco, então
  // 1,3 TON viravam 12% e a barra mais longa do gráfico, acima de um
  // Agregado de 9.354 TON.
  // A raiz cúbica achata a escala: entre a maior e a menor categoria a
  // razão em kg é de ~7.000x, que em escala linear deixaria Aditivo e
  // Adição com meio pixel. Comprimento vira ranking legível, o número
  // exato está no rótulo da barra e na coluna Δ.
  // ponytail: cbrt fixo; se um dia a dispersão mudar de ordem de grandeza,
  // trocar por escala log com piso.
  const maxKg   = Math.max(...desfalquesKg.map(Math.abs), ...sobrasKg.map(Math.abs), 0);
  const barLen  = kg => maxKg > 0 ? Math.sign(kg) * Math.cbrt(Math.abs(kg) / maxKg) * 100 : 0;
  const desfalquesBar = desfalquesKg.map(barLen);
  const sobrasBar     = sobrasKg.map(barLen);

  _dgVgCharts[chartKey] = new Chart(ctx, {
    type: 'bar',
    plugins: [_dgVgBarValueLabelsPlugin, _dgVgCategoryTotalsPlugin],
    data: {
      labels,
      datasets: [
        { label: 'Desfalque', data: desfalquesBar, kgValues: desfalquesKg, pctValues: desfalquesPct, backgroundColor: '#f43f5e', borderRadius: 3, borderSkipped: false, stack: 'variacao' },
        { label: 'Sobra',     data: sobrasBar,     kgValues: sobrasKg,     pctValues: sobrasPct,     backgroundColor: '#f59e0b', borderRadius: 3, borderSkipped: false, stack: 'variacao' }
      ]
    },
    options: {
      indexAxis: 'y', responsive: true, maintainAspectRatio: false,
      layout: { padding: { left: 46, right: 118 } },
      plugins: {
        legend: {
          display: true, position: 'top', align: 'end',
          labels: { color: textCol, font: tickFont, boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: 'rect' }
        },
        tooltip: {
          callbacks: {
            label: c => {
              const kgValue  = (c.dataset.kgValues  && c.dataset.kgValues[c.dataIndex])  || 0;
              const pctValue = (c.dataset.pctValues && c.dataset.pctValues[c.dataIndex]) || 0;
              return `${c.dataset.label} · ${fmtPct(pctValue)} do volume movimentado · ${dgFmtPeso(Math.abs(kgValue), 1)}`;
            }
          }
        },
        dgVgCategoryTotals: { totals: totaisKg, fontSize: 10 },
        dgVgBarValueLabels: { fontSize: 10 }
      },
      scales: {
        x: { stacked: true, grace: '15%', grid: { color: gridCol }, ticks: { display: false } },
        y: {
          stacked: true, grid: { display: false },
          ticks: { color: textCol, font: { ...tickFont, size: 11.5 } }
        }
      }
    }
  });
}

// Seleciona no máximo 4 maiores sobras + 4 maiores desfalques (top 8 total),
// ordenados de forma decrescente para exibição (maior sobra → maior desfalque),
// igual ao padrão do PDF de referência.
function _dgVgTop8SobraDesfalque(map) {
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
  if (entries.length <= 8) return entries;
  const top4Sobra     = entries.slice(0, 4);
  const top4Desfalque = entries.slice(-4);
  const dedup = new Map([...top4Sobra, ...top4Desfalque]); // evita duplicar se houver sobreposição
  return [...dedup.entries()].sort((a, b) => b[1] - a[1]);
}

// entries: array [ [label, valor], ... ] já ordenado como deve aparecer no
// eixo X. valor em kg (variação física) — não mais custo, decisão do Hugo
// pra deixar a variação em evidência nos cards/gráfico de Regional/Central.
function _dgVgRenderChartVariacaoPorChave(canvasId, entries, chartKey) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  _dgVgDestroyChart(chartKey);
  const { textCol, gridCol, tickFont } = _dgVgTheme();

  const inner = ctx.parentElement; // .dg-vg-bar-inner — sempre ocupa 100% do card, sem scroll horizontal

  if (!entries.length) {
    if (inner) inner.style.width = '100%';
    const c2d = ctx.getContext('2d');
    c2d.clearRect(0, 0, ctx.width, ctx.height);
    c2d.fillStyle = textCol;
    c2d.font = "11px 'DM Mono', monospace";
    c2d.textAlign = 'center';
    c2d.fillText('Sem dados no período.', ctx.width / 2, 40);
    return;
  }

  if (inner) inner.style.width = '100%';

  const labels = entries.map(([k]) => k);
  const data   = entries.map(([, v]) => v);
  const colors = data.map(v => v < -0.0001 ? '#f43f5e' : v > 0.0001 ? '#f59e0b' : '#6b7280');

  _dgVgCharts[chartKey] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderRadius: 3, borderSkipped: false }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: c => `${varLabel(c.raw)} · ${dgFmtPeso(Math.abs(c.raw))}` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: textCol, font: { ...tickFont, size: 9.5 }, maxRotation: 55, minRotation: 35, autoSkip: false } },
        y: { grid: { color: gridCol }, ticks: { color: textCol, font: tickFont, callback: v => dgFmtPeso(v, 1) } }
      }
    }
  });
}

// Agrupa itens com participação abaixo do limite (padrão 5%) numa única
// fatia "Outros" — evita poluir o donut com fatias minúsculas demais para
// ter um callout ou até mesmo um clique confiável. O total geral não muda:
// "Outros" apenas absorve visualmente a soma dos pequenos.
function _dgVgAgruparOutros(items, threshold = 0.05) {
  const totalGeral = items.reduce((s, it) => s + it.total, 0);
  if (totalGeral <= 0) return items;

  const grandes  = items.filter(it => it.total / totalGeral >= threshold);
  const pequenos = items.filter(it => it.total / totalGeral <  threshold);
  if (!pequenos.length) return items;

  const somaPequenos = pequenos.reduce((s, it) => s + it.total, 0);
  return [...grandes, { mat: 'Outros', total: somaPequenos, catKey: null, color: '#6b7280' }]
    .sort((a, b) => b.total - a.total);
}

// svgId/subtitleId opcionais — mesmo motivo de _dgVgRenderKpisHero (elId).
function _dgVgRenderChartGrupoMaterial(custoAbsPorCat, svgId = 'dg-vg-chart-grupo', subtitleId = 'dg-vg-grupo-subtitle') {
  const flatRaw = [];
  DG_VG_CAT_ORDER.forEach(catKey => {
    const arr = custoAbsPorCat[catKey] || [];
    arr.forEach((item, i) => {
      const factor = arr.length > 1 ? (i / (arr.length - 1)) * 0.6 - 0.2 : 0;
      flatRaw.push({ mat: item.mat, total: item.total, catKey, color: _dgVgShade(DG_VG_CAT_COLORS[catKey], factor) });
    });
  });
  flatRaw.sort((a, b) => b.total - a.total);

  // Tamanho maior que os 4 donuts de categoria e que os gauges de Saúde
  // Geral (R:104, ver _dgVgRenderHealthDonutSvg) — mas moderadamente maior,
  // não discrepante como antes (era R:115 contra categorias em R:74; agora
  // as categorias sobem pro mesmo R:104 da Saúde Geral, então o hero só
  // precisa de uma folga pequena pra continuar lendo como "o principal").
  // vbW/vbH/CX/CY continuam os mesmos: o card do hero é proporcionalmente
  // mais alto que largo (ocupa a altura inteira da grade 2×2 ao lado), e
  // esse viewBox 440×361 já bate certo com essa proporção — só R/ri e os
  // offsets de callout (que dependem de R) encolheram.
  const sizeOverrideGrupo = {
    vbW: 440, vbH: 361, CX: 220, CY: 180, R: 100, ri: 59,
    calloutOffset: 16, elbowOffset: 33, tickLen: 17,
    calloutPctFontSize: 11, calloutLabelFontSize: 9
  };

  if (!flatRaw.length) {
    _dgVgRenderCustoDonutSvg(svgId, [], null, null, 6, subtitleId, sizeOverrideGrupo);
    return;
  }

  // Materiais com menos de 5% de participação no total viram uma única
  // fatia "Outros" — evita poluir o anel com dezenas de fatias minúsculas.
  const flat = _dgVgAgruparOutros(flatRaw);
  _dgVgRenderCustoDonutSvg(svgId, flat, 'CUSTO VARIAÇÃO', `${flatRaw.length} materiais`, 6, subtitleId, sizeOverrideGrupo);
}

function _dgVgRenderDonutCategoria(svgId, items, catKey) {
  const subtitleId = `${svgId}-subtitle`;
  // Mesmo tamanho dos donuts de Saúde Geral (ver _dgVgRenderHealthDonutSvg)
  // — antes usavam o tamanho padrão de _dgVgDrawDonutSvg (R:74), bem menor
  // que os outros donuts da página, o que deixava a grade 2×2 desproporcional
  // perto do hero "Grupo de Material" e da própria Saúde Geral.
  const sizeOverrideCategoria = { vbW: 420, vbH: 300, CX: 210, CY: 148, R: 104, ri: 60, calloutOffset: 22, elbowOffset: 44, tickLen: 22, calloutPctFontSize: 12, calloutLabelFontSize: 9.5 };
  if (!items.length) {
    _dgVgRenderCustoDonutSvg(svgId, [], null, null, 3, subtitleId, sizeOverrideCategoria);
    return;
  }

  const baseColor = DG_VG_CAT_COLORS[catKey] || '#64748b';
  const flatRaw = items.map((it, i) => ({
    mat: it.mat, total: it.total,
    color: _dgVgShade(baseColor, items.length > 1 ? (i / (items.length - 1)) * 0.6 - 0.2 : 0)
  }));

  // Mesmo agrupamento em "Outros" usado no donut combinado, para materiais
  // com menos de 5% de participação dentro da categoria.
  const flat = _dgVgAgruparOutros(flatRaw);
  _dgVgRenderCustoDonutSvg(svgId, flat, (DG_VG_CAT_LABELS[catKey] || '').toUpperCase(), `${items.length} materiais`, 3, subtitleId, sizeOverrideCategoria);
}

// ────────────────────────────────────────────
// DETALHADO ANALÍTICO — última seção da Visão Geral: tabela de
// detalhamento por material (Grupo SAP) + 4 rankings (Regional, Central,
// Material, Categoria). Reaproveita 100% os "pares" (Central×Material) já
// construídos por _dgVgBuildPares — nenhum recálculo de estoque/variação/
// custo, só agregação em cima do que já existe.
//
// Caminhões/Carretas/IBCs — metodologia confirmada com o Hugo (jul/2026):
// peso total de ENTRADAS SAP (cód. 101/801) da categoria, dividido pelo
// peso médio observado por entrega da MESMA categoria — mesmo princípio
// já usado em agregados.js (Controle de Corte, _avgTruckWeight), mas aqui
// o peso médio é calculado uma única vez, GLOBALMENTE, sobre TODO o
// período/todas as centrais (não recalculado por regional/central/
// material) — decisão deliberada: garante que a coluna seja aditiva (a
// soma das linhas bate com o total geral), já que "Total = soma" foi a
// escolha confirmada pro rodapé dessas colunas.
//   • Agregado              → "Caminhões"
//   • Aglomerante           → "Carretas"
//   • Aditivo + Adição      → "IBCs"
// ────────────────────────────────────────────

// Lista achatada de entradas SAP (só cód. 101/801, peso > 0, com cadastro
// válido) já marcadas com regional/central/material/categoria/"tipo"
// (caminhoes/carretas/ibcs) — fonte única reaproveitada tanto pro peso
// médio global quanto pelas somas por escopo de cada ranking.
function _daBuildEntradasFlat(results) {
  const filIdx = getFilialLookupIndex();
  const flat = [];
  results.forEach(r => {
    const filRec   = filIdx.exact.get(normalizeText(r.central));
    const regional = r.regional ?? ((filRec?.regional || '').trim() || '—');
    (r.sapNoPeriodo || []).forEach(s => {
      const cod = normMov(s.movimento);
      if (!CODIGOS_ENTRADA.has(cod)) return;
      const peso = num(s.peso);
      if (peso <= 0) return;
      const mat = s.material || '—';
      const catKey = (r.materialCatKeyMap && r.materialCatKeyMap.get(mat)) || null;
      if (!catKey) return; // sem cadastro — mesmo critério do resto da Visão Geral
      const tipo = catKey === 'agregado'    ? 'caminhoes'
                 : catKey === 'aglomerante' ? 'carretas'
                 : (catKey === 'aditivo' || catKey === 'adicao') ? 'ibcs'
                 : null;
      if (!tipo) return;
      flat.push({ regional, central: r.central, mat, catKey, tipo, peso });
    });
  });
  return flat;
}

// Peso médio global de UMA entrega, por tipo (caminhões/carretas/IBCs) —
// calculado uma vez sobre TODO o período/todas as centrais (ver nota de
// metodologia acima).
function _daPesoMedioPorTipo(entradasFlat) {
  const acc = { caminhoes: { soma: 0, n: 0 }, carretas: { soma: 0, n: 0 }, ibcs: { soma: 0, n: 0 } };
  entradasFlat.forEach(e => { const a = acc[e.tipo]; if (a) { a.soma += e.peso; a.n++; } });
  return {
    caminhoes: acc.caminhoes.n ? acc.caminhoes.soma / acc.caminhoes.n : 0,
    carretas:  acc.carretas.n  ? acc.carretas.soma  / acc.carretas.n  : 0,
    ibcs:      acc.ibcs.n      ? acc.ibcs.soma      / acc.ibcs.n      : 0,
  };
}

// ── 1. Detalhamento por Material (Grupo SAP) ──────────────────────────
// Uma linha por material, agregando TODAS as centrais do período — mesmo
// nível de resumo já usado em "Custo Médio por Material" (aba Custos),
// com o detalhamento completo de estoque/variação/custo por cima.
// "Sem variação relevante" — mesmo critério já usado no Inventário
// (_invVarIrrelevante, ±0.01 kg, arredondado pra 2 casas pra evitar ruído
// de ponto flutuante). Sem essa tolerância, uma variação praticamente nula
// dividida por um Est. Teórico também pequeno gerava percentuais
// instáveis/absurdos (ex: 100%) mesmo quando, na prática, não houve
// variação real — daí a % ser forçada a 0 nesse caso, independente do
// tamanho do denominador. Reimplementada localmente (em vez de reusar
// window._inv_helpers.varIrrelevante) pra não criar dependência de o
// módulo Inventário já ter sido inicializado.
function _daVarIrrelevante(kg) {
  return Math.round(Math.abs(kg) * 100) / 100 <= 0.01;
}

function _daBuildTabelaMaterial(pares) {
  const map = new Map(); // mat -> acumulador
  pares.forEach(p => {
    if (!map.has(p.mat)) map.set(p.mat, {
      mat: p.mat, catKey: p.catKey, catSubKey: p.catSubKey,
      estIni: 0, entKg: 0, saiKg: 0, ajuKg: 0, estFim: 0, custoAjuste: 0,
      somaValorPond: 0, somaPesoPond: 0
    });
    const m = map.get(p.mat);
    m.estIni      += p.estoqueIni || 0;
    m.entKg       += p.entKg || 0;
    m.saiKg       += p.saiKg || 0;
    m.ajuKg       += p.ajuKg || 0;
    m.estFim      += p.estoqueFim || 0;
    m.custoAjuste += p.custoImplicado || 0;
    // Custo médio ponderado — pondera pela MAGNITUDE das Saídas SAP do
    // material naquela central (saiKg agora é negativo, ver o rateio por
    // natureza; sem Math.abs o peso ficaria negativo e inverteria a média),
    // fallback 1 quando não há saída (evita descartar o custo médio de
    // materiais sem consumo no período).
    const peso = Math.abs(p.saiKg) || 1;
    m.somaValorPond += (p.custoMed || 0) * peso;
    m.somaPesoPond  += peso;
  });

  const linhas = [...map.values()].map(m => {
    const estTeorico  = m.estIni + m.entKg + m.saiKg + m.ajuKg;
    const custoMedio  = m.somaPesoPond > 0 ? m.somaValorPond / m.somaPesoPond : 0;
    const diffTotal   = m.estFim - estTeorico;
    const pctVariacao = _daVarIrrelevante(diffTotal) ? 0
                       : (Math.abs(estTeorico) > 0.0001 ? (diffTotal / estTeorico) * 100 : null);
    return { ...m, estTeorico, custoMedio, pctVariacao };
  }).sort((a, b) => a.custoAjuste - b.custoAjuste); // maior desfalque (mais negativo) primeiro

  // Linha de total — Est Inicial/Entradas/Saídas/Ajustes/Est Final são
  // SOMADOS normalmente (são aditivos de verdade). Est Teórico do Total é
  // RECALCULADO a partir dessas somas (Ini+Ent+Sai+Aju — os três baldes são
  // líquidos e com sinal, por isso somam), e a % Variação do
  // Total é recalculada em cima do Est Teórico e Est Final somados — nunca
  // é a soma nem a média das % de cada linha (percentual não é aditivo).
  // Custo Médio também é recalculado (ponderado), pelo mesmo motivo.
  const totEstIni = linhas.reduce((s, l) => s + l.estIni, 0);
  const totEntKg  = linhas.reduce((s, l) => s + l.entKg, 0);
  const totSaiKg  = linhas.reduce((s, l) => s + l.saiKg, 0);
  const totAjuKg  = linhas.reduce((s, l) => s + l.ajuKg, 0);
  const totEstFim = linhas.reduce((s, l) => s + l.estFim, 0);
  const totAjuste = linhas.reduce((s, l) => s + l.custoAjuste, 0);
  const totEstTeorico    = totEstIni + totEntKg + totSaiKg + totAjuKg;
  const totDiff           = totEstFim - totEstTeorico;
  const totPctVariacao    = _daVarIrrelevante(totDiff) ? 0
                           : (Math.abs(totEstTeorico) > 0.0001 ? (totDiff / totEstTeorico) * 100 : null);
  const totSomaPondValor  = linhas.reduce((s, l) => s + (l.somaValorPond || 0), 0);
  const totSomaPondPeso   = linhas.reduce((s, l) => s + (l.somaPesoPond || 0), 0);
  const totCustoMedio     = totSomaPondPeso > 0 ? totSomaPondValor / totSomaPondPeso : 0;

  return {
    linhas,
    total: {
      estIni: totEstIni, entKg: totEntKg, saiKg: totSaiKg, ajuKg: totAjuKg,
      estTeorico: totEstTeorico, estFim: totEstFim,
      pctVariacao: totPctVariacao, custoMedio: totCustoMedio, custoAjuste: totAjuste
    }
  };
}


// ── 2-5. Rankings (Regional / Central / Material / Categoria) ─────────
// Função genérica reaproveitada pelos 4 rankings — só muda a chave de
// agrupamento (keyFn) e, opcionalmente, o rótulo de exibição (labelFn,
// usado pra Categoria e pra "Sem regional").
//
// % Variação (ajuste confirmado com o Hugo, jul/2026): cada linha passa a
// representar a REPRESENTATIVIDADE daquele escopo na variação TOTAL do
// período, não mais a variação percentual local do próprio escopo. Ou
// seja: % da linha = diff do escopo (Est.Final - Est.Teórico DO ESCOPO) /
// Est.Teórico TOTAL do período (totalEstTeoricoKpi, mesmo denominador do
// card "Variação Total" do KPI hero, recebido como parâmetro) — o mesmo
// denominador em TODAS as linhas, nunca o Est.Teórico individual de cada
// escopo. É essa igualdade de denominador que garante, por construção
// matemática (decomposição linear), que a SOMA das % de todas as linhas
// reproduza EXATAMENTE a % do card do topo — por isso o Total volta a ser
// a soma literal das linhas (não uma reconta separada).
//
// Caminhões/Carretas/IBCs (ajuste confirmado com o Hugo, jul/2026): a base
// passou a ser a VARIAÇÃO (diff) do escopo, não mais o total de entradas
// SAP do período — usar o total de entradas gerava números irreais (ex:
// "500 caminhões" mesmo com variação baixa), já que não tinha relação
// nenhuma com o tamanho do desfalque/sobra. Dentro de cada tipo
// (Agregado→Caminhões / Aglomerante→Carretas / Aditivo+Adição→IBCs), o
// diff é somado COM SINAL (soma líquida — sobra e desfalque do mesmo tipo
// se cancelam) — e o resultado final MANTÉM o sinal (positivo = sobra,
// negativo = desfalque), sem Math.abs(): é a formatação
// (_daFmtCountSigned) que cuida do símbolo/cor, não o cálculo.
function _daBuildRanking(pares, pesoMedio, keyFn, totalEstTeoricoKpi, labelFn) {
  const map = new Map(); // key -> acumulador
  pares.forEach(p => {
    const k = keyFn(p);
    if (k === null || k === undefined || k === '') return;
    if (!map.has(k)) map.set(k, {
      key: k, estIni: 0, entKg: 0, saiKg: 0, ajuKg: 0, estFim: 0, custoTotal: 0,
      caminhoesDiffKg: 0, carretasDiffKg: 0, ibcsDiffKg: 0
    });
    const m = map.get(k);
    m.estIni     += p.estoqueIni || 0;
    m.entKg      += p.entKg || 0;
    m.saiKg      += p.saiKg || 0;
    m.ajuKg      += p.ajuKg || 0;
    m.estFim     += p.estoqueFim || 0;
    m.custoTotal += p.custoImplicado || 0;

    const tipoField = p.catKey === 'agregado'    ? 'caminhoesDiffKg'
                     : p.catKey === 'aglomerante' ? 'carretasDiffKg'
                     : (p.catKey === 'aditivo' || p.catKey === 'adicao') ? 'ibcsDiffKg'
                     : null;
    if (tipoField) m[tipoField] += p.diff || 0;
  });

  const linhas = [...map.values()].map(m => {
    const estTeorico = m.estIni + m.entKg + m.saiKg + m.ajuKg; // teórico DO ESCOPO — só pra achar o diff do escopo
    const diff        = m.estFim - estTeorico;         // desfalque/sobra em kg DO ESCOPO
    return {
      key: m.key,
      nome: labelFn ? labelFn(m.key) : m.key,
      // kg crus por categoria (base dos veículos) — colunas do modal Ver
      // detalhes (_daRenderRankingVariacao), que mostra variação, não veículo.
      agregadoKg: m.caminhoesDiffKg, aglomeranteKg: m.carretasDiffKg, aditivoKg: m.ibcsDiffKg, diff,
      caminhoes: pesoMedio.caminhoes ? m.caminhoesDiffKg / pesoMedio.caminhoes : 0,
      carretas:  pesoMedio.carretas  ? m.carretasDiffKg  / pesoMedio.carretas  : 0,
      ibcs:      pesoMedio.ibcs      ? m.ibcsDiffKg      / pesoMedio.ibcs      : 0,
      // % = fatia desse escopo na variação total — denominador é o
      // Est.Teórico TOTAL do período, igual em toda linha.
      pctVariacao: _daVarIrrelevante(diff) ? 0
                 : (Math.abs(totalEstTeoricoKpi) > 0.0001 ? (diff / totalEstTeoricoKpi) * 100 : null),
      custoTotal: m.custoTotal
    };
  }).sort((a, b) => a.custoTotal - b.custoTotal); // maior desfalque primeiro

  // Linha de total — Caminhões/Carretas/IBCs/Custo continuam soma literal
  // (aditivos de verdade). % Variação também volta a ser soma literal das
  // linhas: como todas usam o mesmo denominador (totalEstTeoricoKpi), essa
  // soma reproduz exatamente a % Variação Total do KPI hero.
  const total = linhas.reduce((t, l) => ({
    caminhoes:   t.caminhoes   + (l.caminhoes   || 0),
    carretas:    t.carretas    + (l.carretas    || 0),
    ibcs:        t.ibcs        + (l.ibcs        || 0),
    agregadoKg:    t.agregadoKg    + l.agregadoKg,
    aglomeranteKg: t.aglomeranteKg + l.aglomeranteKg,
    aditivoKg:     t.aditivoKg     + l.aditivoKg,
    diff:          t.diff          + l.diff,
    pctVariacao: t.pctVariacao + (l.pctVariacao || 0),
    custoTotal:  t.custoTotal  + (l.custoTotal  || 0)
  }), { caminhoes: 0, carretas: 0, ibcs: 0, agregadoKg: 0, aglomeranteKg: 0, aditivoKg: 0, diff: 0, pctVariacao: 0, custoTotal: 0 });

  return { linhas, total };
}

// ── Helpers de formatação/cor — mesmo padrão de sinal (varSymbol) e cor
//    (vermelho=desfalque, âmbar=sobra) já padronizado no resto da Visão
//    Geral nesta conversa. ──
function _daColorFor(v) {
  return v < -0.0001 ? 'var(--red)' : v > 0.0001 ? 'var(--amber)' : 'var(--text3)';
}
function _daFmtPctSigned(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  return `${varSymbol(pct)} ${Math.abs(pct).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}
function _daFmtMoneySigned(v) {
  return `${varSymbol(v)} ${money(Math.abs(v))}`;
}
function _daFmtCountSigned(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${varSymbol(n)} ${Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
}

// ── Render: 1. Tabela de Detalhamento por Material ─────────────────────
function _daRenderTabelaMaterial(containerId, dados) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!dados.linhas.length) {
    el.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
    return;
  }
  // Pesos SEMPRE em TON (kg ÷ 1000, sem o corte de DG_TON_THRESHOLD_KG do
  // dgFmtPeso), todas as categorias — Aditivo/Adição inclusive. Pedido do
  // Hugo (08/10/2026). Custo Médio continua em R$/kg.
  // Helpers locais (não globais) de propósito: vão junto no toString() que
  // o relatório embute (_DGR_NOMES.detalhado), sem nome novo pra registrar.
  const peso  = v => (num(v) / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TON';
  const pesoS = v => Math.abs(num(v)) < 0.0001 ? peso(0) : (num(v) > 0 ? '+' : '−') + peso(Math.abs(num(v)));
  const rowsHtml = dados.linhas.map(l => `
    <tr>
      <td class="da-nome" title="${escapeHtml(l.mat)}">
        <span class="da-mat-name da-nome-txt">${escapeHtml(l.mat)}</span>
        ${l.catKey ? `<span class="da-mat-cat">${escapeHtml(DG_VG_CATSUB_LABELS[l.catSubKey] || DG_VG_CAT_LABELS[l.catKey] || l.catKey)}</span>` : ''}
      </td>
      <td class="da-num" style="color:var(--teal)">${peso(l.estIni)}</td>
      <td class="da-num" style="color:var(--green)">${pesoS(l.entKg)}</td>
      <td class="da-num" style="color:var(--red)">${pesoS(l.saiKg)}</td>
      <td class="da-num dg-col-ajustes" style="color:${movValorCor(l.ajuKg, 'var(--amber)')}">${pesoS(l.ajuKg)}</td>
      <td class="da-num" style="color:var(--teal)">${peso(l.estTeorico)}</td>
      <td class="da-num" style="color:var(--teal)">${peso(l.estFim)}</td>
      <td class="da-num" style="color:${_daColorFor(l.pctVariacao)}">${_daFmtPctSigned(l.pctVariacao)}</td>
      <td class="da-num">${money(l.custoMedio)}/kg</td>
      <td class="da-num dg-col-ajustes" style="color:${_daColorFor(l.custoAjuste)}">${_daFmtMoneySigned(l.custoAjuste)}</td>
    </tr>`).join('');

  const t = dados.total;
  const totalHtml = `
    <tr class="da-total-row">
      <td>Total</td>
      <td class="da-num" style="color:var(--teal)">${peso(t.estIni)}</td>
      <td class="da-num" style="color:var(--green)">${pesoS(t.entKg)}</td>
      <td class="da-num" style="color:var(--red)">${pesoS(t.saiKg)}</td>
      <td class="da-num dg-col-ajustes" style="color:${movValorCor(t.ajuKg, 'var(--amber)')}">${pesoS(t.ajuKg)}</td>
      <td class="da-num" style="color:var(--teal)">${peso(t.estTeorico)}</td>
      <td class="da-num" style="color:var(--teal)">${peso(t.estFim)}</td>
      <td class="da-num" style="color:${_daColorFor(t.pctVariacao)}">${_daFmtPctSigned(t.pctVariacao)}</td>
      <td class="da-num">${money(t.custoMedio)}/kg</td>
      <td class="da-num dg-col-ajustes" style="color:${_daColorFor(t.custoAjuste)}">${_daFmtMoneySigned(t.custoAjuste)}</td>
    </tr>`;

  el.innerHTML = `
    <div class="da-table-wrap">
      <table class="da-table da-detalhado">
        <thead>
          <tr>
            <th>Grupo SAP</th>
            <th class="da-num">Est. Inicial</th>
            <th class="da-num">Entradas</th>
            <th class="da-num">Saídas</th>
            <th class="da-num dg-col-ajustes">Outros</th>
            <th class="da-num">Est. Teórico</th>
            <th class="da-num">Est. Final</th>
            <th class="da-num">% Variação</th>
            <th class="da-num">Custo Médio</th>
            <th class="da-num dg-col-ajustes">Custo Ajuste</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>${totalHtml}</tfoot>
      </table>
    </div>`;
}

// Qual das 3 colunas (Caminhões/Carretas/IBCs) teve o MAIOR impacto
// (maior valor absoluto) nessa linha — usado só pra destacar visualmente
// a célula correspondente no ranking. Em empate, ou quando as 3 são ~0,
// não destaca nenhuma (destacar uma das empatadas seria arbitrário).
function _daMaiorImpacto(l) {
  const abs = {
    caminhoes: Math.abs(l.caminhoes || 0),
    carretas:  Math.abs(l.carretas  || 0),
    ibcs:      Math.abs(l.ibcs      || 0)
  };
  const max = Math.max(abs.caminhoes, abs.carretas, abs.ibcs);
  if (max <= 0.0001) return null;
  const empatados = Object.keys(abs).filter(k => Math.abs(abs[k] - max) <= 0.0001);
  return empatados.length === 1 ? empatados[0] : null;
}

// ── Render: 2-5. Rankings (mesma estrutura de colunas nos 4) ───────────
function _daRenderRanking(containerId, dados, colNomeLabel) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!dados.linhas.length) {
    el.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
    return;
  }
  const rowsHtml = dados.linhas.map(l => {
    const imp = _daMaiorImpacto(l);
    const cell = (campo, valor) => imp === campo
      ? `<span class="da-impacto">${_daFmtCountSigned(valor)}</span>`
      : _daFmtCountSigned(valor);
    return `
    <tr>
      <td class="da-nome" title="${escapeHtml(l.nome)}"><span class="da-nome-txt">${escapeHtml(l.nome)}</span></td>
      <td class="da-num" style="color:${_daColorFor(l.caminhoes)}">${cell('caminhoes', l.caminhoes)}</td>
      <td class="da-num" style="color:${_daColorFor(l.carretas)}">${cell('carretas', l.carretas)}</td>
      <td class="da-num" style="color:${_daColorFor(l.ibcs)}">${cell('ibcs', l.ibcs)}</td>
      <td class="da-num" style="color:${_daColorFor(l.pctVariacao)}">${_daFmtPctSigned(l.pctVariacao)}</td>
      <td class="da-num" style="color:${_daColorFor(l.custoTotal)}">${_daFmtMoneySigned(l.custoTotal)}</td>
    </tr>`;
  }).join('');

  const t = dados.total;
  const totalHtml = `
    <tr class="da-total-row">
      <td>Total</td>
      <td class="da-num" style="color:${_daColorFor(t.caminhoes)}">${_daFmtCountSigned(t.caminhoes)}</td>
      <td class="da-num" style="color:${_daColorFor(t.carretas)}">${_daFmtCountSigned(t.carretas)}</td>
      <td class="da-num" style="color:${_daColorFor(t.ibcs)}">${_daFmtCountSigned(t.ibcs)}</td>
      <td class="da-num" style="color:${_daColorFor(t.pctVariacao)}">${_daFmtPctSigned(t.pctVariacao)}</td>
      <td class="da-num" style="color:${_daColorFor(t.custoTotal)}">${_daFmtMoneySigned(t.custoTotal)}</td>
    </tr>`;

  el.innerHTML = `
    <div class="da-table-wrap">
      <table class="da-table da-detalhado">
        <thead>
          <tr>
            <th>${escapeHtml(colNomeLabel)}</th>
            <th class="da-num">Caminhões</th>
            <th class="da-num">Carretas</th>
            <th class="da-num">IBCs</th>
            <th class="da-num">Variação</th>
            <th class="da-num">Custo Total</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>${totalHtml}</tfoot>
      </table>
    </div>`;
}

// Variante do ranking só pros modais "Ver detalhes" (abrirDetalheVariacao):
// no lugar de Caminhões/Carretas/IBCs, a VARIAÇÃO em kg de cada categoria
// (mesma soma com sinal que gera os veículos) + Saúde + financeiro. Pedido
// do Hugo (08/10/2026). nivelFn(key) → nível ('critico'…'bom') ou null.
// catFn(key) → rótulo da categoria (só na lista de Material): troca as 3
// colunas por categoria por uma coluna Categoria (Hugo, 06/11/2026).
// % Variação aqui é a PARTICIPAÇÃO da linha na listagem (Hugo, 06/11/2026):
// |variação da linha| ÷ Σ |variação| das linhas, com o sinal da linha — as
// linhas somam 100%. Não é a % sobre o Est. Teórico do período do
// _daBuildRanking (essa segue nos rankings do Detalhado Analítico).
// rowAttrFn(key) opcional: atributos extras do <tr> (clique → filtro do Detalhado).
function _daRenderRankingVariacao(containerId, dados, colNomeLabel, nivelFn, catFn, rowAttrFn) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!dados.linhas.length) {
    el.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
    return;
  }
  const kg = v => `<td class="da-num" style="color:${_daColorFor(v)}">${varSymbol(v)} ${dgFmtPeso(Math.abs(v), 1)}</td>`;
  const saude = k => {
    const lvl = nivelFn(k);
    return _DG_VG_NIVEL_COR[lvl] ? _dgVgNivelBadgeHtml(lvl) : '<span style="color:var(--text3)">—</span>';
  };
  const relevante = l => !_daVarIrrelevante(l.diff);
  const somaAbs = dados.linhas.reduce((s, l) => s + (relevante(l) ? Math.abs(l.diff) : 0), 0);
  const pctLinha = l => (somaAbs > 0 && relevante(l)) ? (l.diff / somaAbs) * 100 : 0;
  const pctTotal = somaAbs > 0 ? '100,00%' : '—';
  const custo = l => `<td class="da-num" style="color:${_daColorFor(l.custoTotal)}">${_daFmtMoneySigned(l.custoTotal)}</td>`;
  const catsKg = l => catFn ? '' : `${kg(l.agregadoKg)}${kg(l.aglomeranteKg)}${kg(l.aditivoKg)}`;
  const linha = l => `${catsKg(l)}${kg(l.diff)}
      <td class="da-num" style="color:${_daColorFor(pctLinha(l))}">${_daFmtPctSigned(pctLinha(l))}</td>${custo(l)}`;
  const t = dados.total;
  const totalCols = `${catsKg(t)}${kg(t.diff)}<td class="da-num">${pctTotal}</td>${custo(t)}`;
  const catTd = l => catFn ? `<td>${escapeHtml(catFn(l.key))}</td>` : '';

  el.innerHTML = `
    <div class="da-table-wrap">
      <table class="da-table">
        <thead>
          <tr>
            <th>${escapeHtml(colNomeLabel)}</th>
            <th>Saúde</th>
            ${catFn ? '<th>Categoria</th>' : `<th class="da-num">Agregado</th>
            <th class="da-num">Aglomerante</th>
            <th class="da-num">Aditivo + Adição</th>`}
            <th class="da-num">Variação</th>
            <th class="da-num" title="Participação da linha na variação desta listagem (em módulo)">% Variação</th>
            <th class="da-num">Custo Total</th>
          </tr>
        </thead>
        <tbody>${dados.linhas.map(l => `<tr${rowAttrFn ? rowAttrFn(l.key) : ''}><td>${escapeHtml(l.nome)}</td><td>${saude(l.key)}</td>${catTd(l)}${linha(l)}</tr>`).join('')}</tbody>
        <tfoot><tr class="da-total-row"><td>Total</td><td></td>${catFn ? '<td></td>' : ''}${totalCols}</tr></tfoot>
      </table>
    </div>`;
}

// ── Entrada — orquestra o Detalhado Analítico inteiro (1 tabela + 4 rankings) ──
// totalEstTeoricoKpi: Est. Teórico total do período (mesma conta do KPI
// hero) — denominador comum usado pela % Variação nos 4 rankings.
function _daRenderDetalhadoAnalitico(results, pares, totalEstTeoricoKpi) {
  const el = document.getElementById('dg-da-material');
  if (!el) return; // HTML não presente (defensivo)

  const ids = ['dg-da-material', 'dg-da-rank-regional', 'dg-da-rank-central', 'dg-da-rank-material', 'dg-da-rank-categoria'];
  if (!results.length) {
    ids.forEach(id => {
      const e = document.getElementById(id);
      if (e) e.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
    });
    return;
  }

  const entradasFlat = _daBuildEntradasFlat(results);
  const pesoMedio     = _daPesoMedioPorTipo(entradasFlat);

  _daRenderTabelaMaterial('dg-da-material', _daBuildTabelaMaterial(pares));

  const rankRegional  = _daBuildRanking(pares, pesoMedio, p => p.regional, totalEstTeoricoKpi, k => k === '—' ? 'Sem regional' : k);
  const rankCentral   = _daBuildRanking(pares, pesoMedio, p => p.central,  totalEstTeoricoKpi);
  const rankMaterial  = _daBuildRanking(pares, pesoMedio, p => p.mat,      totalEstTeoricoKpi);
  // Categoria: Agregado é dividido em Graúdo/Miúdo (catSubKey) — as outras
  // 3 categorias (Aglomerante/Aditivo/Adição) continuam agrupadas normal,
  // por catKey. "agregado_sem_subcategoria" é um fallback defensivo (não
  // deve ocorrer na prática: o cadastro exige Graúdo ou Miúdo explícito
  // pra qualquer material marcado como Agregado).
  const rankCategoria = _daBuildRanking(
    pares, pesoMedio,
    p => p.catKey === 'agregado' ? (p.catSubKey || 'agregado_sem_subcategoria') : p.catKey,
    totalEstTeoricoKpi,
    k => DG_VG_CATSUB_LABELS[k] || DG_VG_CAT_LABELS[k] || (k === 'agregado_sem_subcategoria' ? 'Agregado (sem subcategoria)' : k)
  );

  _daRenderRanking('dg-da-rank-regional',  rankRegional,  'Regional');
  _daRenderRanking('dg-da-rank-central',   rankCentral,   'Central');
  _daRenderRanking('dg-da-rank-material',  rankMaterial,  'Material');
  _daRenderRanking('dg-da-rank-categoria', rankCategoria, 'Categoria');
}

// ────────────────────────────────────────────
// 5 & 6. GIRO DE ESTOQUE
// ────────────────────────────────────────────
// Duração efetiva do período, em dias — medida pelo intervalo entre o
// PRIMEIRO e o ÚLTIMO lançamento encontrado (não pelo dtIni/dtFim pedido):
// é ela que divide o giro pra virar cobertura em dias. Sem lançamento
// nenhum, cai em 30 (mês comercial).
// ── Snapshot de um material pro cálculo de giro ────────────────────────────
// Est. Inicial e Est. Final vêm da MESMA fonte da Visão Micro do Analítico:
// inicial = saldo teórico do SAP em dtIni−1 (âncora de Custos SAP +
// movimentações, ver _anGetSapTheoreticalStock em analitico.js), final =
// último lançamento do período com fallback.
//
// Sem o Est. Inicial, buildSnapshot assume pesoIni = 0 e o Est. Médio vira
// METADE do estoque final — o que inflava o giro e derrubava a cobertura de
// qualquer material que já começasse o mês com estoque. Exemplo real (Hugo,
// ago/2026): inicial 100, entrou 50, saiu 100 (a central consumiu exatamente
// o que tinha mais o que recebeu) dava Est.Médio 25 → giro 4,00× "muito alto,
// risco de ruptura"; com o inicial correto dá Est.Médio 75 → giro 1,33×,
// saudável. Os dois eixos alimentam o Nível, então o diagnóstico inteiro
// saía errado.
//
// Guardas de typeof: analitico.js pode não estar carregado em alguns
// contextos (testes, telas isoladas) — ali degrada pro comportamento antigo
// em vez de quebrar.
// ── CONSUMO do período em kg — base do Giro e da Cobertura ───────────────
// Antes era "tudo que tem peso negativo" (Math.abs(snap.totalSai), com o
// buildSnapshot separando por sinal). Isso contava como consumo coisas que
// não são consumo: transferência para outra filial (862), sucateamento
// (551), ajuste de fechamento (Y11/Y12) e estorno de entrada (102). O efeito
// era INFLAR o giro de filiais que transferem muito, como se o material
// tivesse sido usado ali.
//
// Passa a somar só o balde SAÍDAS (201/202) — consumo de verdade. O estorno
// 202 entra com sinal oposto e reduz o consumo, que é o correto.
//
// ATENÇÃO — isto MUDA o valor de Giro e Cobertura em relação ao que era
// divulgado antes (decisão do Hugo, 27/08/2026): giro CAI e cobertura SOBE
// onde havia transferência. Devolve magnitude positiva, que é a convenção
// esperada pelas fórmulas de giro/cobertura.
function _consumoKgSaidas(sapRecords) {
  let total = 0;
  (sapRecords || []).forEach(s => {
    const p = num(s.peso);
    if (!p) return;
    if (classificarMovSap(normMov(s.movimento)) === 'sai') total += p;
  });
  return Math.abs(total);
}

// est = r.estPorMat[mat] quando o results é de fotografia (mês fechado): Est.
// Inicial/Final congelados, os mesmos dos pares — nada vivo.
function _giroSnapshotMaterial({ central, mat, lancs, sap, dtIni, dtFim, catKey, est }) {
  const prev = est ? est.ini : _dgGetEstIniStock({ central, material: mat, dtIni, dtFim, catKey });
  // Est. Final pelo toggle — mesma fonte dos pares (_dgGetEstFimStock).
  const fim = est ? (est.fim ? { ...est.fim, missing: false } : null)
    : dtFim ? _dgGetEstFimStock({ central, material: mat, dtFim }) : null;
  return buildSnapshot({
    lancs, sap,
    initialStockOverride:     prev?.value   ?? null,
    initialDateLabelOverride: prev?.dtLabel ?? null,
    finalStockOverride:       fim && !fim.missing ? fim.value   : null,
    finalDateLabelOverride:   fim && !fim.missing ? fim.dtLabel : null
  });
}

function _dgGiroPeriodoEstimado(results) {
  if (!results || !results.length) return 30;
  let minDate = null, maxDate = null;
  results.forEach(r => {
    (r.lancsNoPeriodo || []).forEach(l => {
      const d = parseDate(l.dtLanc);
      if (!d) return;
      if (!minDate || d < minDate) minDate = d;
      if (!maxDate || d > maxDate) maxDate = d;
    });
  });
  if (!minDate || !maxDate) return 30;
  return Math.max(1, Math.round((maxDate - minDate) / 86400000) + 1);
}

// Giro e cobertura (relatório Giro por Usina e painel das Operações).
function _giroMetricas(entradas, saidas, estMedio, periodoEstimado) {
  const giro = estMedio > 0 ? saidas / estMedio : 0;
  return { entradas, saidas, estMedio, giro, cobertura: saidas > 0 ? (estMedio / saidas) * periodoEstimado : null };
}

// ── Nível de criticidade combinado — correlaciona Cobertura + Giro +
//    Abastecimento num único nível (bom/atenção/urgente/crítico). Usa o
//    PIOR dos 3 eixos como base (o elo mais fraco decide o risco geral),
//    com reforço de +1 quando 2 ou mais eixos já estão ruins ao mesmo
//    tempo (problema correlacionado, não isolado num único indicador).
function _giroNivelPontos(item) {
  let pCob;
  if (item.cobertura === null)   pCob = 3; // sem consumo — pode ser capital parado, tratado como sinal máximo
  else if (item.cobertura < 5)   pCob = 3;
  else if (item.cobertura < 10)  pCob = 2;
  else if (item.cobertura < 20)  pCob = 0;
  else if (item.cobertura <= 40) pCob = 1;
  else                            pCob = 2; // excesso — capital parado

  let pGiro;
  if (item.giro > 4.0)       pGiro = 3;
  else if (item.giro >= 2.0) pGiro = 1;
  else if (item.giro >= 1.0) pGiro = 0;
  else if (item.giro >= 0.5) pGiro = 1;
  else if (item.giro >= 0.2) pGiro = 2;
  else                        pGiro = 3;

  let pAbast = null;
  if (!(item.saidas < 0.001 && item.entradas < 0.001)) {
    if (item.saidas < 0.001) {
      pAbast = 2; // entradas sem consumo — acúmulo
    } else {
      const ratio = (item.entradas / item.saidas) * 100;
      pAbast = item.giro >= 1
        ? (ratio >= 100 ? 0 : ratio >= 80 ? 1 : 3)
        : (ratio > 150 ? 2 : ratio >= 100 ? 1 : ratio >= 80 ? 0 : 2);
    }
  }

  const eixos = [pCob, pGiro, pAbast].filter(p => p !== null);
  const pior  = Math.max(...eixos);
  const ruins = eixos.filter(p => p >= 2).length;
  const reforco = ruins >= 2 ? 1 : 0;
  // Devolve a decomposição junto, não só o total: é ela que o relatório usa
  // pra explicar, célula a célula, POR QUE aquele nível saiu — sem precisar
  // reescrever os limiares acima num segundo lugar.
  return { pontos: Math.min(3, pior + reforco), pCob, pGiro, pAbast, pior, ruins, reforco };
}

const _NIVEL_DEFS = [
  { level: 'bom',     label: 'Bom',     style: 'background:var(--green-bg);color:var(--green);border:1px solid var(--green-border)' },
  { level: 'atencao', label: 'Atenção', style: 'background:var(--amber-bg);color:var(--amber);border:1px solid var(--amber-border)' },
  { level: 'urgente', label: 'Urgente', style: 'background:var(--urgente-bg);color:var(--urgente);border:1px solid var(--urgente-border)' },
  { level: 'critico', label: 'Crítico', style: 'background:var(--red-bg);color:var(--red);border:1px solid var(--red-border)' },
];
function _giroNivelInfo(item) {
  const detalhe = _giroNivelPontos(item);
  return { ...detalhe, ..._NIVEL_DEFS[detalhe.pontos] };
}

// ── Giro & Cobertura por Central × Material (Relatório por Usina) ──────
// Mesma matemática do modal "Giro & Cobertura" (renderDgGiro), só que
// descendo um nível: além do agregado da central, devolve cada material
// DELA com os mesmos indicadores. Reaproveita _dgGiroPeriodoEstimado e
// _giroNivelInfo — a classificação de nível nunca é reescrita.
//
// A coluna Variação usa a conta da VISÃO MICRO (analitico.js), não a do
// giro: Est.Final real − Est.Teórico, com Est.Inicial vindo do saldo
// teórico do SAP (_anGetSapStock) e Est.Final do Custos SAP
// (_dgEstFimCustosSap, desde 09/10/2026). Por isso são DOIS buildSnapshot
// por material: o do giro é sem override (pesoIni = 0, como sempre foi na
// tela de giro) e mudar isso alteraria giro/cobertura de todo o sistema.
// Variação da central = soma da variação dos materiais, igual ao card da
// Micro (ver variacaoCentralMicro em analitico.js).
function buildGiroPorCentralMaterial(dtIni, dtFim, results) {
  results = results || buildDashboardGerencialResults(dtIni, dtFim);
  const periodoEstimado = _dgGiroPeriodoEstimado(results);
  const metricas = (entradas, saidas, estMedio) => _giroMetricas(entradas, saidas, estMedio, periodoEstimado);

  const centrais = results.map(r => {
    const lancsByMat = new Map();
    const sapByMat   = new Map();
    (r.lancsNoPeriodo || []).forEach(l => { const m = l.material || '—'; if (!lancsByMat.has(m)) lancsByMat.set(m, []); lancsByMat.get(m).push(l); });
    (r.sapNoPeriodo   || []).forEach(x => { const m = x.material || '—'; if (!sapByMat.has(m))   sapByMat.set(m, []);   sapByMat.get(m).push(x); });

    let entTot = 0, saiTot = 0, estTot = 0, varTot = 0;

    const mats = (r.allMats || []).map(mat => {
      const lancs = lancsByMat.get(mat) || [];
      const sap   = sapByMat.get(mat)   || [];

      // Um snapshot só: giro/cobertura e variação saem da mesma base, então
      // Est.Médio é de fato (Est. Inicial + Est. Final) ÷ 2 e não pode
      // divergir da Variação exibida ao lado.
      const catKey = (r.materialCatKeyMap && r.materialCatKeyMap.get(mat)) || null;
      const snap = _giroSnapshotMaterial({ central: r.central, mat, lancs, sap, dtIni, dtFim, catKey, est: r.estPorMat && r.estPorMat[mat] });
      const m = metricas(snap.totalEnt, _consumoKgSaidas(sap), (snap.pesoIni + snap.pesoFim) / 2);
      const variacao = snap.diff;

      entTot += m.entradas; saiTot += m.saidas; estTot += m.estMedio; varTot += variacao;

      const item = { name: mat, ...m, variacao };
      item.nivel = _giroNivelInfo(item);
      return item;
    });

    const c = { name: r.central, ...metricas(entTot, saiTot, estTot), variacao: varTot };
    c.nivel = _giroNivelInfo(c);
    // Pior nível primeiro (giro como desempate) — mesma ordenação das listas
    // do modal de Giro & Cobertura.
    c.mats = mats.sort((a, b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro);
    return c;
  }).sort((a, b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro);

  return { periodoEstimado, centrais };
}

function renderDgGiro(results, dtIni, dtFim) {
  const kpiEl = document.getElementById('dg-giro-kpi-inner');
  if (!kpiEl) return;

  // Cabeçalho do modal de detalhe (padrão "Detalhamento do Material") — central(is) + período
  const _dgGiroSubEl = document.getElementById('dg-giro-modal-sub');
  if (_dgGiroSubEl) {
    const nCentrais = results.length;
    const periodoLabel = (dtIni && dtFim) ? `${fmtPtDate(dtIni)} a ${fmtPtDate(dtFim)}` : 'período analisado';
    _dgGiroSubEl.textContent = `${nCentrais} ${nCentrais !== 1 ? 'centrais' : 'central'} · ${periodoLabel}`;
  }

  // Alvos no DOM: aba Materiais/Centrais do modal de detalhe + blocos condensados na Visão Geral
  const _dgGiroTargets = [
    'dg-giro-central-body', 'dg-giro-mat-todos-body',
    'dg-vg-giro-central-alto-body', 'dg-vg-giro-central-baixo-body',
    'dg-vg-giro-mat-alto-body', 'dg-vg-giro-mat-baixo-body'
  ];

  if (!results.length) {
    kpiEl.innerHTML = '<div class="dg-empty-riscos" style="padding:12px 0"><i class="ti ti-database-off"></i><span>Sem dados.</span></div>';
    _dgGiroTargets.forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados.</span></div>'; });
    return;
  }

  // Aggregate giro across all centrals
  let totalSaidasKg = 0;
  let totalEstMedioKg = 0;
  const matGiroMap = new Map(); // mat → { saidas, estMedio }

  // Mês congelado: "últimos 30 dias" contados do fim do mês, não de hoje —
  // senão o número mudaria todo dia (e zeraria depois de 30 dias).
  const now = results._fotografia ? new Date(dtFim) : new Date();
  const dias30 = 30;
  const cutoff30 = new Date(now); cutoff30.setDate(now.getDate() - dias30);

  let totalSaidas30 = 0;
  let totalEstMedio30 = 0;

  results.forEach(r => {
    const lancsByMat = new Map();
    const sapByMat   = new Map();
    r.lancsNoPeriodo.forEach(l => { const m=l.material||'—'; if(!lancsByMat.has(m)) lancsByMat.set(m,[]); lancsByMat.get(m).push(l); });
    r.sapNoPeriodo.forEach(s => { const m=s.material||'—'; if(!sapByMat.has(m)) sapByMat.set(m,[]); sapByMat.get(m).push(s); });

    r.allMats.forEach(mat => {
      const lancs = lancsByMat.get(mat)||[];
      const sap   = sapByMat.get(mat)||[];
      // Est. Inicial do SAP incluído — ver _giroSnapshotMaterial.
      const catKey = (r.materialCatKeyMap && r.materialCatKeyMap.get(mat)) || null;
      const snap  = _giroSnapshotMaterial({ central: r.central, mat, lancs, sap, dtIni, dtFim, catKey, est: r.estPorMat && r.estPorMat[mat] });

      const saidas    = _consumoKgSaidas(sap);
      const estMedio  = (snap.pesoIni + snap.pesoFim) / 2;

      totalSaidasKg  += saidas;
      totalEstMedioKg += estMedio;

      // 30-day saídas
      const sap30 = sap.filter(s => {
        const d = parseDate(s.dtLanc);
        return d && d >= cutoff30;
      });
      const saidas30 = _consumoKgSaidas(sap30);
      totalSaidas30  += saidas30;
      totalEstMedio30 += estMedio;

      // Per material
      if (!matGiroMap.has(mat)) matGiroMap.set(mat, { saidas:0, estMedio:0 });
      const mg = matGiroMap.get(mat);
      mg.saidas  += saidas;
      mg.estMedio += estMedio;
      mg.entradas  = (mg.entradas||0) + snap.totalEnt;
    });
  });

  const giroGeral = totalEstMedioKg > 0 ? totalSaidasKg / totalEstMedioKg : 0;
  const giro30    = totalEstMedio30  > 0 ? totalSaidas30  / totalEstMedio30  : 0;
  const periodoEstimado = _dgGiroPeriodoEstimado(results);
  const giroDia = periodoEstimado > 0 ? giroGeral / periodoEstimado : 0;

  // ── Thresholds calibrados para concreteira ──────────────
  function classificarGiro(g) {
    if (g > 4.0)  return { cls:'muito-alto', label:'Muito Alto — Risco Ruptura' };
    if (g >= 2.0) return { cls:'alto',        label:'Alto — Operação Enxuta' };
    if (g >= 1.0) return { cls:'normal',      label:'Saudável' };
    if (g >= 0.5) return { cls:'baixo',       label:'Baixo — Atenção Excesso' };
    if (g >= 0.2) return { cls:'muito-baixo', label:'Muito Baixo — Estoque Elevado' };
    return { cls:'parado', label:'Parado — Capital Imobilizado' };
  }

  // Cobertura média geral (dias) = (Est.Médio / totalSaídas) × periodoEstimado
  const coberturaGeral = totalSaidasKg > 0
    ? (totalEstMedioKg / totalSaidasKg) * periodoEstimado
    : null;

  function coberturaClass(dias) {
    if (dias === null || dias === undefined) return 'neutro';
    if (dias < 5)   return 'critico';
    if (dias < 10)  return 'urgente';
    if (dias < 20)  return 'ok';
    if (dias <= 40) return 'atencao';
    return 'excesso';
  }
  function coberturaLabel(dias) {
    if (dias === null) return '—';
    if (dias < 5)   return 'Crítico';
    if (dias < 10)  return 'Urgente';
    if (dias < 20)  return 'Saudável';
    if (dias <= 40) return 'Atenção';
    return 'Excesso';
  }
  const { cls, label } = classificarGiro(giroGeral);

  const giroValColor = { 'muito-alto':'c-red', 'alto':'c-green', 'normal':'c-teal', 'baixo':'c-amber', 'muito-baixo':'c-amber', 'parado':'c-red' }[cls] || '';

  // Cobertura: cor neutra informativa — sem semáforo consolidado
  // (thresholds fazem sentido por material, não por média de todos os materiais)
  kpiEl.innerHTML = `
    <div class="analitico-detail-summary" style="margin-bottom:0;width:100%">
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label"><i class="ti ti-calendar-time" style="font-size:11px;margin-right:4px"></i>Cobertura Média <span class="macro-help-badge" data-help="giro-cobertura-media">?</span></div>
        <div class="analitico-detail-card-value c-teal">${coberturaGeral !== null ? coberturaGeral.toFixed(1) + 'd' : '—'}</div>
        <div class="analitico-detail-card-sub">Est.Médio ÷ consumo diário</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Giro Geral <span class="macro-help-badge" data-help="giro-geral">?</span></div>
        <div class="analitico-detail-card-value ${giroValColor}">${giroGeral.toFixed(2)}×</div>
        <div class="analitico-detail-card-sub">${label}</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Giro 30 dias <span class="macro-help-badge" data-help="giro-30dias">?</span></div>
        <div class="analitico-detail-card-value">${giro30.toFixed(2)}×</div>
        <div class="analitico-detail-card-sub">Est. Médio: ${dgFmtPeso(totalEstMedioKg, 1)}</div>
      </div>
      <div class="analitico-detail-card">
        <div class="analitico-detail-card-label">Período · Saídas Totais <span class="macro-help-badge" data-help="giro-periodo-saidas">?</span></div>
        <div class="analitico-detail-card-value" style="font-size:16px">${periodoEstimado}d <span style="font-size:12.5px;color:var(--text2);font-weight:600">${dgFmtPeso(totalSaidasKg, 1)}</span></div>
        <div class="analitico-detail-card-sub">dias analisados · consumo total</div>
      </div>
    </div>`;

  // ── Cálculo agregado por Central (Giro, Cobertura, Entradas, Saídas, Est.Médio) ──
  const centralArr = results.map(r => {
    const lancsByMat = new Map();
    const sapByMat   = new Map();
    r.lancsNoPeriodo.forEach(l => { const m=l.material||'—'; if(!lancsByMat.has(m)) lancsByMat.set(m,[]); lancsByMat.get(m).push(l); });
    r.sapNoPeriodo.forEach(s => { const m=s.material||'—'; if(!sapByMat.has(m)) sapByMat.set(m,[]); sapByMat.get(m).push(s); });

    let saidasTotal = 0, estMedioTotal = 0, entradasTotal = 0;
    r.allMats.forEach(mat => {
      const _sapMat = sapByMat.get(mat) || [];
      const catKey = (r.materialCatKeyMap && r.materialCatKeyMap.get(mat)) || null;
      const snap = _giroSnapshotMaterial({ central: r.central, mat, lancs: lancsByMat.get(mat)||[], sap: _sapMat, dtIni, dtFim, catKey, est: r.estPorMat && r.estPorMat[mat] });
      saidasTotal   += _consumoKgSaidas(_sapMat);
      estMedioTotal += (snap.pesoIni + snap.pesoFim) / 2;
      entradasTotal += snap.totalEnt;
    });

    const giro      = estMedioTotal > 0 ? saidasTotal / estMedioTotal : 0;
    const cobertura = saidasTotal > 0 ? (estMedioTotal / saidasTotal) * periodoEstimado : null;
    return { name: r.central, giro, cobertura, saidas: saidasTotal, entradas: entradasTotal, estMedio: estMedioTotal };
  });

  // ── Cálculo agregado por Material (Giro, Cobertura, Entradas, Saídas, Est.Médio) ──
  const matArr = [...matGiroMap.entries()].map(([mat, d]) => ({
    name: mat,
    giro: d.estMedio > 0 ? d.saidas / d.estMedio : 0,
    saidas: d.saidas,
    entradas: d.entradas||0,
    estMedio: d.estMedio,
    cobertura: d.saidas > 0 ? (d.estMedio / d.saidas) * periodoEstimado : null,
  })).filter(m => m.estMedio > 0); // só materiais com estoque real

  centralArr.forEach(c => { c.nivel = _giroNivelInfo(c); });
  matArr.forEach(m => { m.nivel = _giroNivelInfo(m); });

  // ── Helpers visuais compartilhados — Central e Material usam exatamente o mesmo padrão visual ──
  function giroColor(g) {
    if (g > 4.0)  return 'var(--red)';
    if (g >= 2.0) return 'var(--green)';
    if (g >= 1.0) return 'var(--teal)';
    if (g >= 0.5) return 'var(--amber)';
    if (g >= 0.2) return 'var(--urgente)';
    return 'var(--red)';
  }

  function giroTag(g) {
    if (g > 4.0)  return { label:'Muito Alto',   style:'background:var(--red-bg);color:var(--red);border:1px solid var(--red-border)' };
    if (g >= 2.0) return { label:'Alto',          style:'background:var(--green-bg);color:var(--green);border:1px solid var(--green-border)' };
    if (g >= 1.0) return { label:'Saudável',      style:'background:var(--teal-bg);color:var(--teal);border:1px solid var(--teal-border)' };
    if (g >= 0.5) return { label:'Baixo',         style:'background:var(--amber-bg);color:var(--amber);border:1px solid var(--amber-border)' };
    if (g >= 0.2) return { label:'Muito Baixo',   style:'background:var(--urgente-bg);color:var(--urgente);border:1px solid var(--urgente-border)' };
    return { label:'Parado', style:'background:var(--red-bg);color:var(--red);border:1px solid var(--red-border)' };
  }

  function buildCoberturaCell(dias) {
    if (dias === null) {
      return `<span style="font-size:11px;font-family:var(--mono);color:var(--text3);text-align:center">sem consumo</span>`;
    }
    const d = dias.toFixed(1);
    if (dias < 5)   return `<span class="dg-giro-abast risk"    title="Crítico — menos de 5 dias de cobertura"><i class="ti ti-flame" style="font-size:10px"></i> ${d}d</span>`;
    if (dias < 10)  return `<span class="dg-giro-abast warn"    title="Urgente — 5 a 10 dias de cobertura"><i class="ti ti-alert-triangle" style="font-size:10px"></i> ${d}d</span>`;
    if (dias < 20)  return `<span class="dg-giro-abast ok"      title="Saudável — 10 a 20 dias de cobertura"><i class="ti ti-circle-check" style="font-size:10px"></i> ${d}d</span>`;
    if (dias <= 40) return `<span class="dg-giro-abast warn"    title="Atenção — 20 a 40 dias, possível excesso"><i class="ti ti-clock" style="font-size:10px"></i> ${d}d</span>`;
    return              `<span class="dg-giro-abast excess"  title="Excesso — mais de 40 dias parado"><i class="ti ti-lock" style="font-size:10px"></i> ${d}d</span>`;
  }

  function buildAbastCell(entradas, saidas, panel) {
    // panel: 'alto' (alto giro — risco de ruptura) ou 'baixo' (baixo giro — capital parado)
    if (saidas < 0.001 && entradas < 0.001) {
      return `<span class="dg-giro-abast neutral" title="Sem movimentação">—</span>`;
    }
    if (saidas < 0.001) {
      return `<span class="dg-giro-abast excess" title="Entradas sem consumo registrado">↑ acúmulo</span>`;
    }
    const ratio = (entradas / saidas) * 100;
    const ratioLabel = ratio.toFixed(0) + '%';
    if (panel === 'alto') {
      if (ratio >= 100) return `<span class="dg-giro-abast ok"    title="Abastecimento cobre o consumo (${ratioLabel})"><i class="ti ti-circle-check" style="font-size:10px"></i> ${ratioLabel}</span>`;
      if (ratio >= 80)  return `<span class="dg-giro-abast warn"  title="Abastecimento próximo do limite (${ratioLabel})"><i class="ti ti-alert-triangle" style="font-size:10px"></i> ${ratioLabel}</span>`;
      return             `<span class="dg-giro-abast risk"  title="Risco de ruptura — abastecimento insuficiente (${ratioLabel})"><i class="ti ti-flame" style="font-size:10px"></i> ${ratioLabel}</span>`;
    } else {
      if (ratio > 150) return `<span class="dg-giro-abast excess"  title="Excesso de abastecimento — capital imobilizado (${ratioLabel})"><i class="ti ti-currency-dollar" style="font-size:10px"></i> ${ratioLabel}</span>`;
      if (ratio >= 100) return `<span class="dg-giro-abast warn"   title="Abastecimento acima do consumo (${ratioLabel})"><i class="ti ti-arrow-up" style="font-size:10px"></i> ${ratioLabel}</span>`;
      if (ratio >= 80)  return `<span class="dg-giro-abast ok"     title="Abastecimento equilibrado (${ratioLabel})"><i class="ti ti-equal" style="font-size:10px"></i> ${ratioLabel}</span>`;
      return             `<span class="dg-giro-abast risk"   title="Consumo supera o abastecimento (${ratioLabel})"><i class="ti ti-trending-down" style="font-size:10px"></i> ${ratioLabel}</span>`;
    }
  }

  // ── Coluna "Situação" (só no modal de detalhe) — resume em poucas palavras
  //    por que a central/material está naquele nível: parte da cobertura e
  //    aponta o(s) eixo(s) que puxaram o risco (giro e/ou abastecimento).
  //    Texto curto na célula (2 linhas no máximo), frase completa no title.
  const _NIVEL_COLOR = { bom:'var(--green)', atencao:'var(--amber)', urgente:'var(--urgente)', critico:'var(--red)' };

  function _situacaoCausas(item, ratio) {
    const causas = [];
    if (item.giro > 4.0)       causas.push('giro muito alto');
    else if (item.giro < 0.2)  causas.push('giro parado');
    else if (item.giro < 0.5)  causas.push('giro muito baixo');
    else if (item.giro < 1.0)  causas.push('giro baixo');
    if (ratio !== null) {
      if (ratio < 80)       causas.push('abast. abaixo do consumo');
      else if (ratio > 150) causas.push('abast. acima do consumo');
    }
    return causas.slice(0, 2);
  }

  function buildSituacaoCell(item, sitLabel) {
    const cob      = item.cobertura;
    const semSaida = item.saidas < 0.001;
    const semEnt   = item.entradas < 0.001;
    const ratio    = semSaida ? null : (item.entradas / item.saidas) * 100;
    const nv       = item.nivel || _giroNivelInfo(item);
    // Sem saída no período o próprio texto-base já diz tudo ("acúmulo" /
    // "sem movimentação") — listar "giro parado" ali só repetiria o mesmo fato.
    const causas   = semSaida ? [] : _situacaoCausas(item, ratio);

    let base;
    if (semSaida && semEnt) base = 'Sem movimentação no período';
    else if (semSaida)      base = 'Entradas sem consumo — acúmulo';
    else if (cob === null)  base = 'Sem cobertura calculável';
    else if (cob < 5)       base = `Só ${cob.toFixed(1)}d de cobertura`;
    else if (cob < 10)      base = `Cobertura curta — ${cob.toFixed(1)}d`;
    else if (cob < 20)      base = `Cobertura saudável — ${cob.toFixed(1)}d`;
    else if (cob <= 40)     base = `Cobertura folgada — ${cob.toFixed(1)}d`;
    else                    base = `Estoque parado — ${cob.toFixed(0)}d de cobertura`;

    const curto = causas.length ? `${base}, por ${causas.join(' e ')}` : base;

    const frase = [
      `${sitLabel} ${item.name} ${cob !== null ? `possui cobertura para ${cob.toFixed(1)} dias` : 'não tem cobertura calculável (sem consumo no período)'}.`,
      `Giro ${item.giro.toFixed(2)}× (${giroTag(item.giro).label})${ratio !== null ? ` e abastecimento em ${ratio.toFixed(0)}% do consumo` : ''}.`,
      `Nível ${nv.label}${causas.length ? ` por ${causas.join(' e ')}` : semSaida ? ' — sem consumo registrado no período' : ' — eixos equilibrados'}.`
    ].join(' ');

    return `<span class="dg-giro-situacao" style="color:${_NIVEL_COLOR[nv.level] || 'var(--text2)'}" title="${escapeHtml(frase)}">${escapeHtml(curto)}</span>`;
  }

  function buildGiroHead(nameLabel, sitLabel) {
    const withBadge = (label, helpKey, align) => `
      <span style="text-align:${align};display:inline-flex;align-items:center;gap:3px;${align === 'right' ? 'justify-content:flex-end' : align === 'center' ? 'justify-content:center' : ''}">
        ${label}<span class="macro-help-badge" data-help="${helpKey}" style="width:12px;height:12px;font-size:8px">?</span>
      </span>`;
    // Ordem = fluxo de leitura: quem é → em que estado está → o que entrou e
    // saiu → o abastecimento acompanhou → quanto ficou parado → quantas vezes
    // girou → dá pra quantos dias → a explicação. Cru antes de derivado, e
    // cada derivada encostada nos seus insumos.
    return `
    <div class="dg-giro-mat-head-row">
      <span>${nameLabel}</span>
      ${withBadge('Nível', 'giro-tabela-nivel', 'center')}
      <span style="text-align:right">Entradas</span>
      <span style="text-align:right">Saídas</span>
      ${withBadge('Abast.', 'giro-tabela-abast', 'center')}
      <span style="text-align:right">Est.Médio</span>
      ${withBadge('Giro×', 'giro-tabela-giro', 'right')}
      ${withBadge('Cobertura', 'giro-tabela-cobertura', 'center')}
      ${sitLabel ? '<span>Situação</span>' : ''}
    </div>`;
  }

  function buildGiroRow(item, panel, sitLabel) {
    const col = giroColor(item.giro);
    const tag = giroTag(item.giro);
    const nv  = item.nivel || _giroNivelInfo(item);
    // A tonelada é curta o bastante pra caber por extenso mesmo nos cards
    // estreitos da página — não precisa mais alternar pra uma versão
    // abreviada como no antigo kg (K/M) só pro modal de detalhe.
    const kg  = v => dgFmtPeso(v);
    return `<div class="dg-giro-mat-row" title="Nível: ${nv.label} — correlaciona Cobertura, Giro e Abastecimento&#10;Cobertura: ${item.cobertura !== null ? item.cobertura.toFixed(1)+'d' : '—'}&#10;Giro: ${item.giro.toFixed(4)}× — ${tag.label}&#10;Entradas: ${dgFmtPeso(item.entradas)}&#10;Saídas: ${dgFmtPeso(item.saidas)}&#10;Est.Médio: ${dgFmtPeso(item.estMedio)}">
      <span class="dg-giro-mat-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
      <span class="dg-giro-abast" style="${nv.style}">${nv.label}</span>
      <span class="dg-giro-mat-num" style="color:var(--green)" title="${dgFmtPeso(item.entradas)}">${kg(item.entradas)}</span>
      <span class="dg-giro-mat-num" style="color:var(--red)" title="${dgFmtPeso(item.saidas)}">${kg(item.saidas)}</span>
      ${buildAbastCell(item.entradas, item.saidas, panel)}
      <span class="dg-giro-mat-num" style="color:var(--text2)" title="${dgFmtPeso(item.estMedio)}">${kg(item.estMedio)}</span>
      <span class="dg-giro-mat-num" style="color:${col};text-align:right">${item.giro.toFixed(2)}×</span>
      ${buildCoberturaCell(item.cobertura)}
      ${sitLabel ? buildSituacaoCell(item, sitLabel) : ''}
    </div>`;
  }

  function buildBaixoFooter(arr) {
    const parados   = arr.filter(m => m.giro < 0.1).length;
    const baixoGiro = arr.filter(m => m.giro >= 0.1 && m.giro < 1).length;
    const estTotal  = arr.reduce((s, m) => s + m.estMedio, 0);
    return `
      <div style="display:flex;gap:12px;padding:10px 0 2px;border-top:1px solid var(--border);margin-top:8px;flex-wrap:wrap">
        <span style="font-size:10.5px;font-family:var(--mono);color:var(--red);display:flex;align-items:center;gap:5px">
          <i class="ti ti-lock" style="font-size:12px"></i> ${parados} parado${parados!==1?'s':''}
        </span>
        <span style="font-size:10.5px;font-family:var(--mono);color:var(--amber);display:flex;align-items:center;gap:5px">
          <i class="ti ti-alert-triangle" style="font-size:12px"></i> ${baixoGiro} baixo giro
        </span>
        <span style="font-size:10.5px;font-family:var(--mono);color:var(--text3);margin-left:auto" title="${dgFmtPeso(estTotal)}">
          Est. total parado: ${dgFmtPeso(estTotal, 1)}
        </span>
      </div>`;
  }

  function renderPanel(id, arr, panel, nameLabel, withFooter) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!arr.length) {
      el.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados de giro.</span></div>';
      return;
    }
    const footer = withFooter ? buildBaixoFooter(arr) : '';
    el.innerHTML = buildGiroHead(nameLabel) + arr.map(item => buildGiroRow(item, panel)).join('') + footer;
  }

  // ── Materiais: Top 5 mais saudáveis / mais críticos na Visão Geral condensada
  //    (lista completa fica no modal) — ordenado pelo Nível combinado, giro como desempate.
  const matPorNivelAsc  = [...matArr].sort((a,b) => a.nivel.pontos - b.nivel.pontos || b.giro - a.giro); // bom primeiro
  const matPorNivelDesc = [...matArr].sort((a,b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro); // crítico primeiro

  renderPanel('dg-vg-giro-mat-alto-body',  matPorNivelAsc.slice(0, 5),  'alto',  'Material', false);
  renderPanel('dg-vg-giro-mat-baixo-body', matPorNivelDesc.slice(0, 5), 'baixo', 'Material', true);

  // Modal: TODOS os materiais, do pior nível pro melhor (giro como desempate dentro do mesmo nível).
  const matPorGiro = [...matArr].sort((a,b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro);
  const matModalEl = document.getElementById('dg-giro-mat-todos-body');
  if (matModalEl) {
    if (!matPorGiro.length) {
      matModalEl.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados de giro.</span></div>';
    } else {
      matModalEl.innerHTML = buildGiroHead('Material', 'Material') + matPorGiro.map(m => buildGiroRow(m, m.giro >= 1 ? 'alto' : 'baixo', 'Material')).join('');
    }
  }

  // ── Centrais: lista completa do pior nível pro melhor no modal de detalhe,
  //    Top 5 mais saudáveis/críticas na Visão Geral, tudo pelo mesmo Nível combinado.
  const centralPorGiro   = [...centralArr].sort((a,b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro);
  const top5CentralAlto  = [...centralArr].sort((a,b) => a.nivel.pontos - b.nivel.pontos || b.giro - a.giro).slice(0, 5);
  const top5CentralBaixo = [...centralArr].sort((a,b) => b.nivel.pontos - a.nivel.pontos || a.giro - b.giro).slice(0, 5);

  const centralModalEl = document.getElementById('dg-giro-central-body');
  if (centralModalEl) {
    if (!centralPorGiro.length) {
      centralModalEl.innerHTML = '<div class="dg-empty-riscos"><i class="ti ti-database-off"></i><span>Sem dados de giro.</span></div>';
    } else {
      // Lista única, sem corte — classificação de painel (alto/baixo) decidida por linha
      // conforme o próprio giro da central, já que aqui não há separação melhor/pior.
      centralModalEl.innerHTML = buildGiroHead('Central', 'Central') + centralPorGiro.map(c => buildGiroRow(c, c.giro >= 1 ? 'alto' : 'baixo', 'Central')).join('');
    }
  }
  renderPanel('dg-vg-giro-central-alto-body',  top5CentralAlto,  'alto',  'Central', false);
  renderPanel('dg-vg-giro-central-baixo-body', top5CentralBaixo, 'baixo', 'Central', false);

  // Cache pro botão "Relatório Gerencial" (ver relatorio.js) — mesmos Top 5
  // já calculados/ordenados aqui, sem duplicar a lógica de classificação de
  // giro/nível. window._dgVgLastData já existe neste ponto: renderDgGiro é
  // sempre chamada logo depois de renderDgVisaoGeralPdf, na mesma
  // _renderDashboardConteudo (ver rodarDashboardGerencial).
  if (window._dgVgLastData) {
    window._dgVgLastData.giro = {
      matAlto: matPorNivelAsc.slice(0, 5),
      matBaixo: matPorNivelDesc.slice(0, 5),
      centralAlto: top5CentralAlto,
      centralBaixo: top5CentralBaixo,
      // Array completo (não só o Top 5) — necessário pro rodapé de resumo
      // "X parados / Y baixo giro / Est. total parado" do painel Materiais
      // Mais Críticos no relatório (ver buildBaixoFooter acima, que soma
      // sobre o array inteiro, não só os 5 exibidos).
      matArrFull: matArr
    };
  }

  // Ativa os badges "?" injetados dinamicamente acima (KPIs + cabeçalhos de
  // tabela) — initHelpBadges() é idempotente, pula quem já foi ligado.
  if (typeof initHelpBadges === 'function') initHelpBadges();
}


  function renderEntradas() {
  const tb = document.getElementById('tb-entradas');
  if (!tb) return;
  const data = pageSlice('entradas');
  updatePageInfo('entradas');
  renderSemCadastroModuloBox('entradas');
  if (typeof renderEntradasSummary === 'function') renderEntradasSummary();

  if (!_lastFiltered.entradas.length) {
    tb.innerHTML = '<tr><td colspan="14"><div class="empty-state"><i class="ti ti-package"></i><p>Nenhuma entrada cadastrada.</p></div></td></tr>';
    atualizarBarraLote('entradas');
    return;
  }

  tb.innerHTML = data.map((r, i) => `
    <tr>
      <td class="th-checkbox"><input type="checkbox" ${bulkSelected.entradas.has(r) ? 'checked' : ''} onchange="toggleSelecaoRegistro('entradas', ${i}, this.checked)"></td>
      <td class="td-mono">${r.fonte === 'manual' ? '<span class="badge-manual" title="Registro inserido manualmente"><i class="ti ti-pencil"></i></span>' : ''}${r.centralCompra || '—'}</td>
      <td class="td-mono">${r.centralDestino || '—'}</td>
      <td class="td-mono">${r.nf || '—'}</td>
      <td class="td-muted">${r.dtEmissao || '—'}</td>
      <td class="td-muted">${r.dtDescarga || '—'}</td>
      <td>${r.fornecedor || '—'}</td>
      <td class="td-muted">${getCatKeyDoCadastro(r.materialOriginal) ? (r.categoria || '—') : semCadastroBadgeHtml(r.materialOriginal)}</td>
      <td class="td-mono">${r.material || r.materialOriginal || '—'}</td>
      <td class="td-mono" style="color:var(--teal)">${num(r.peso) || 0}</td>
      <td>${r.um || '—'}</td>
      <td class="td-mono">${money(r.custo)}</td>
      <td class="td-mono" style="color:var(--green)">${money(r.valorTotal)}</td>
      <td><button class="btn-icon danger" onclick="removerRegistro('entradas', ${i})"><i class="ti ti-trash"></i></button></td>
    </tr>
  `).join('');
  makeResizable(tb.closest('table'));
  injectColFilterButtons(tb.closest('table'), 'entradas');
  atualizarBarraLote('entradas');
}

// ═══════════════════════════════════════════════════════════
// VISÃO DE CONSUMO (Saídas) — Fase 1 das 3 abas novas do Gerencial
// (Fornecimento/Consumo/Custos). KPIs de topo com comparativo automático
// vs. período anterior equivalente (mesma duração, encostado antes de
// dtIni — decisão confirmada com o Hugo), rankings de Centrais/Materiais
// por consumo e a seção Giro & Cobertura migrada da Visão Geral (deixou
// de existir lá pra não duplicar conteúdo entre abas).
// ═══════════════════════════════════════════════════════════

// Período anterior equivalente — mesma duração do período selecionado,
// encostado imediatamente antes de dtIni. Reaproveitado por Fornecimento
// e Custos nas próximas fases, não só por Consumo.
function getPeriodoAnteriorEquivalente(dtIni, dtFim) {
  if (!dtIni || !dtFim) return { dtIniAnt: null, dtFimAnt: null };
  const duracaoMs = dtFim.getTime() - dtIni.getTime();
  const dtFimAnt = new Date(dtIni.getTime() - 1);
  const dtIniAnt = new Date(dtFimAnt.getTime() - duracaoMs);
  return { dtIniAnt, dtFimAnt };
}

// Badge de comparativo (▲/▼/estável) — atual vs. período anterior
// equivalente. Sem juízo de valor sobre alta/baixa (verde=alta,
// vermelho=baixa, sempre) — o significado de "bom"/"ruim" depende do
// KPI e fica a cargo de quem lê o card, não da cor do badge.
function _dgDeltaBadgeHtml(atual, anterior) {
  if (anterior === null || anterior === undefined || Math.abs(anterior) < 0.0001) {
    if (Math.abs(atual) < 0.0001) return '';
    return `<span class="macro-kpi-delta flat"><i class="ti ti-minus"></i> sem base no período anterior</span>`;
  }
  const pct = ((atual - anterior) / Math.abs(anterior)) * 100;
  if (Math.abs(pct) < 0.05) return `<span class="macro-kpi-delta flat"><i class="ti ti-minus"></i> estável</span>`;
  const isUp = pct > 0;
  const cls  = isUp ? 'up' : 'down';
  const icon = isUp ? 'ti-trending-up' : 'ti-trending-down';
  return `<span class="macro-kpi-delta ${cls}"><i class="ti ${icon}"></i> ${isUp ? '+' : ''}${pct.toFixed(1)}%</span>`;
}

// Giro Geral / Cobertura Geral agregados — MESMA metodologia já usada em
// renderDgGiro (KPI do modal detalhado, acima), replicada aqui de forma
// independente pra não alterar uma função já validada. Usada pelos KPIs
// de topo da Visão de Consumo (e pelo comparativo vs. período anterior).
function _dcCalcGiroCoberturaGeral(results) {
  let totalSaidasKg = 0, totalEstMedioKg = 0;
  results.forEach(r => {
    const lancsByMat = new Map(), sapByMat = new Map();
    r.lancsNoPeriodo.forEach(l => { const m = l.material || '—'; if (!lancsByMat.has(m)) lancsByMat.set(m, []); lancsByMat.get(m).push(l); });
    r.sapNoPeriodo.forEach(s   => { const m = s.material  || '—'; if (!sapByMat.has(m))   sapByMat.set(m, []);   sapByMat.get(m).push(s); });
    (r.allMats || []).forEach(mat => {
      const _sapMat = sapByMat.get(mat) || [];
      const snap = buildSnapshot({ lancs: lancsByMat.get(mat) || [], sap: _sapMat });
      totalSaidasKg   += _consumoKgSaidas(_sapMat);
      totalEstMedioKg += (snap.pesoIni + snap.pesoFim) / 2;
    });
  });
  const periodoEstimado = results.length ? (() => {
    let minDate = null, maxDate = null;
    results.forEach(r => r.lancsNoPeriodo.forEach(l => {
      const d = parseDate(l.dtLanc); if (!d) return;
      if (!minDate || d < minDate) minDate = d;
      if (!maxDate || d > maxDate) maxDate = d;
    }));
    return (minDate && maxDate) ? Math.max(1, Math.round((maxDate - minDate) / 86400000) + 1) : 30;
  })() : 30;
  const giroGeral      = totalEstMedioKg > 0 ? totalSaidasKg / totalEstMedioKg : 0;
  const coberturaGeral = totalSaidasKg   > 0 ? (totalEstMedioKg / totalSaidasKg) * periodoEstimado : null;
  return { giroGeral, coberturaGeral, totalSaidasKg, totalEstMedioKg };
}

// Ranking Centrais com Maior Consumo — agrupa os pares Central×Material
// (já resolvidos por _dgVgBuildPares, mesma fonte usada em toda a Visão
// Geral) por central, somando saiKg e o custo de saída (saiKg × custo
// médio ponderado do material naquela central — mesma base de custo já
// usada no resto do Gerencial, não o valorTotal registrado no SAP).
function _dcBuildRankingCentrais(pares) {
  const map = new Map();
  pares.forEach(p => {
    if (!map.has(p.central)) map.set(p.central, { nome: p.central, sub: p.regional || '—', saiKg: 0, custoSaida: 0 });
    const m = map.get(p.central);
    m.saiKg      += p.saiKg || 0;
    m.custoSaida += (p.saiKg || 0) * (p.custoMed || 0);
  });
  return [...map.values()].filter(m => m.saiKg > 0.0001).sort((a, b) => b.saiKg - a.saiKg);
}

// Ranking Materiais Mais Consumidos — mesma fonte (pares), agrupado por
// material em vez de central.
function _dcBuildRankingMateriais(pares) {
  const map = new Map();
  pares.forEach(p => {
    if (!map.has(p.mat)) map.set(p.mat, { nome: p.mat, sub: DG_VG_CAT_LABELS[p.catKey] || '—', saiKg: 0, custoSaida: 0 });
    const m = map.get(p.mat);
    m.saiKg      += p.saiKg || 0;
    m.custoSaida += (p.saiKg || 0) * (p.custoMed || 0);
  });
  return [...map.values()].filter(m => m.saiKg > 0.0001).sort((a, b) => b.saiKg - a.saiKg);
}

// Renderiza um card de ranking genérico (.dg-rank-card) — reaproveitado
// pelas 3 abas novas do Gerencial (Consumo agora; Fornecimento/Custos
// nas próximas fases), não só por esta lista de centrais/materiais.
function _dgRankCardHtml(rows, opts = {}) {
  if (!rows.length) {
    return '<div class="dg-empty-riscos" style="padding:16px"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
  }
  const nameLabel = opts.nameLabel || 'Nome';
  const subLabel  = opts.subLabel  || '';
  const valLabel  = opts.valLabel  || 'Valor';
  const color     = opts.color     || 'var(--accent)';
  const valFmt    = opts.valFmt    || (r => dgFmtPeso(r.saiKg, 1));
  const subFmt    = opts.subFmt    || (r => escapeHtml(r.sub || '—'));
  const max = Math.max(...rows.map(r => r.saiKg), 0.0001);
  const head = `<div class="dg-rank-head2"><span>${nameLabel}${subLabel ? ' · ' + subLabel : ''}</span><span>${valLabel}</span></div>`;
  const body = rows.map(r => {
    const pct = Math.min(100, (r.saiKg / max) * 100);
    return `<div class="dg-rank-item">
      <div class="dg-rank-item-top">
        <span class="dg-rank-item-name" title="${escapeHtml(r.nome)}">${escapeHtml(r.nome)}<span class="dg-rank-item-sub"> · ${subFmt(r)}</span></span>
        <span class="dg-rank-item-val">${valFmt(r)}</span>
      </div>
      <div class="dg-rank-item-bar-track"><div class="dg-rank-item-bar-fill" style="width:${pct}%;background:${color}"></div></div>
    </div>`;
  }).join('');
  return `${head}<div class="dg-rank-list">${body}</div>`;
}

// Gráfico de barras (Chart.js) — MESMO padrão visual/tema já usado nos
// gráficos de variação da Visão Geral (_dgVgRenderChartVariacaoPorChave),
// reaproveitando o registro global _dgVgCharts pra destruir/recriar sem
// vazar instâncias antigas do Chart.js entre re-renderizações.
function _dcRenderChartRanking(canvasId, chartKey, rows, color) {
  const ctx = document.getElementById(canvasId);
  if (!ctx) return;
  _dgVgDestroyChart(chartKey);
  const { textCol, gridCol, tickFont } = _dgVgTheme();
  const inner = ctx.parentElement;
  if (inner) inner.style.width = '100%';

  if (!rows.length) {
    const c2d = ctx.getContext('2d');
    c2d.clearRect(0, 0, ctx.width, ctx.height);
    c2d.fillStyle = textCol;
    c2d.font = "11px 'DM Mono', monospace";
    c2d.textAlign = 'center';
    c2d.fillText('Sem dados no período.', ctx.width / 2, 40);
    return;
  }

  const top = rows.slice(0, 10);
  const labels = top.map(r => r.nome);
  const data   = top.map(r => r.saiKg);

  _dgVgCharts[chartKey] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: color, borderRadius: 3, borderSkipped: false }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: c => dgFmtPeso(c.raw) } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: textCol, font: { ...tickFont, size: 9.5 }, maxRotation: 55, minRotation: 35, autoSkip: false } },
        y: { grid: { color: gridCol }, ticks: { color: textCol, font: tickFont, callback: v => dgFmtPeso(v, 1) } }
      }
    }
  });
}

// KPIs de topo da Visão de Consumo, com badge de comparativo automático
// vs. período anterior equivalente.
function _dcRenderKpiStrip(results, resultsAnt, ranking) {
  const el = document.getElementById('dg-cons-kpi-strip');
  if (!el) return;

  // Mês congelado: o comparativo vem da fotografia (consumoAnt), não do
  // período anterior recalculado agora.
  const antFz = results._fotografia?.consumoAnt;
  const movAtual = _dgVgMovimentacaoTotais(results);
  const movAnt   = antFz ? { totalSai: antFz.totalSai } : resultsAnt.length ? _dgVgMovimentacaoTotais(resultsAnt) : { totalSai: 0 };
  const custoAtual = _dgVgCustoMovimentacaoTotais(results);
  const custoAnt   = antFz ? { custoSai: antFz.custoSai } : resultsAnt.length ? _dgVgCustoMovimentacaoTotais(resultsAnt) : { custoSai: 0 };
  const giroAtual = _dcCalcGiroCoberturaGeral(results);
  const giroAnt   = antFz ? { giroGeral: antFz.giroGeral, coberturaGeral: antFz.coberturaGeral } : resultsAnt.length ? _dcCalcGiroCoberturaGeral(resultsAnt) : { giroGeral: 0, coberturaGeral: null };
  const destaque = ranking[0] || null;

  el.innerHTML = `
    <div class="macro-kpi-card kc-blue">
      <div class="macro-kpi-label"><i class="ti ti-scale"></i> Volume Consumido</div>
      <div class="macro-kpi-cost">${dgFmtPeso(Math.abs(movAtual.totalSai), 1)}</div>
      <div class="macro-kpi-delta-row">
        <span class="macro-kpi-delta-label">vs. período anterior</span>
        ${_dgDeltaBadgeHtml(Math.abs(movAtual.totalSai), Math.abs(movAnt.totalSai || 0))}
      </div>
    </div>
    <div class="macro-kpi-card kc-amber">
      <div class="macro-kpi-label"><i class="ti ti-coin"></i> Custo Total de Saídas</div>
      <div class="macro-kpi-cost">${money(custoAtual.custoSai || 0)}</div>
      <div class="macro-kpi-delta-row">
        <span class="macro-kpi-delta-label">vs. período anterior</span>
        ${_dgDeltaBadgeHtml(custoAtual.custoSai || 0, custoAnt.custoSai || 0)}
      </div>
    </div>
    <div class="macro-kpi-card kc-teal">
      <div class="macro-kpi-label"><i class="ti ti-refresh"></i> Giro Geral</div>
      <div class="macro-kpi-cost">${giroAtual.giroGeral.toFixed(2)}x</div>
      <div class="macro-kpi-delta-row">
        <span class="macro-kpi-delta-label">vs. período anterior</span>
        ${_dgDeltaBadgeHtml(giroAtual.giroGeral, giroAnt.giroGeral)}
      </div>
    </div>
    <div class="macro-kpi-card kc-purple">
      <div class="macro-kpi-label"><i class="ti ti-calendar-time"></i> Cobertura Geral</div>
      <div class="macro-kpi-cost">${giroAtual.coberturaGeral !== null ? Math.round(giroAtual.coberturaGeral) + ' dias' : '—'}</div>
      <div class="macro-kpi-delta-row">
        <span class="macro-kpi-delta-label">vs. período anterior</span>
        ${_dgDeltaBadgeHtml(giroAtual.coberturaGeral || 0, giroAnt.coberturaGeral || 0)}
      </div>
    </div>
    <div class="macro-kpi-card kc-green">
      <div class="macro-kpi-label"><i class="ti ti-building-factory-2"></i> Central com Maior Consumo</div>
      <div class="macro-kpi-cost" style="font-size:clamp(13px,1.6vw,17px)">${destaque ? escapeHtml(destaque.nome) : '—'}</div>
      <div class="macro-kpi-sub">${destaque ? dgFmtPeso(destaque.saiKg, 1) + ' no período' : 'Sem dados'}</div>
    </div>`;
}

// Orquestra a Visão de Consumo inteira — chamada por _renderDashboardConteudo
// toda vez que o usuário clica "Analisar". resultsAnt vem do período
// anterior equivalente (getPeriodoAnteriorEquivalente), calculado uma
// única vez ali e repassado pra cá (evita recalcular duas vezes por
// render caso outras seções também precisem do período anterior no
// futuro — Fornecimento e Custos, nas próximas fases).
function renderDgConsumo(results, resultsAnt, dtIni, dtFim) {
  const kpiEl = document.getElementById('dg-cons-kpi-strip');
  if (!kpiEl) return;

  const rankCentraisEl  = document.getElementById('dg-cons-rank-centrais');
  const rankMateriaisEl = document.getElementById('dg-cons-rank-materiais');

  if (!results.length) {
    kpiEl.innerHTML = '<div class="dg-empty-riscos" style="padding:16px"><i class="ti ti-database-off"></i><span>Sem dados no período.</span></div>';
    if (rankCentraisEl)  rankCentraisEl.innerHTML  = '';
    if (rankMateriaisEl) rankMateriaisEl.innerHTML = '';
    _dgVgDestroyChart('consCentrais');
    _dgVgDestroyChart('consMateriais');
    return;
  }

  const thresholds = getHealthThresholds();
  const pares = _dgVgBuildPares(results, thresholds, null, null);

  const rankingCentrais  = _dcBuildRankingCentrais(pares);
  const rankingMateriais = _dcBuildRankingMateriais(pares);

  _dcRenderKpiStrip(results, resultsAnt, rankingCentrais);

  if (rankCentraisEl) {
    rankCentraisEl.innerHTML = _dgRankCardHtml(rankingCentrais, {
      nameLabel: 'Central', subLabel: 'Regional', valLabel: 'Consumo (TON)',
      color: 'var(--accent)',
      valFmt: r => dgFmtPeso(r.saiKg, 1),
      subFmt: r => escapeHtml(r.sub)
    });
  }
  if (rankMateriaisEl) {
    rankMateriaisEl.innerHTML = _dgRankCardHtml(rankingMateriais, {
      nameLabel: 'Material', subLabel: 'Categoria', valLabel: 'Consumo (TON)',
      color: 'var(--purple)',
      valFmt: r => dgFmtPeso(r.saiKg, 1),
      subFmt: r => escapeHtml(r.sub)
    });
  }

  _dcRenderChartRanking('dg-cons-chart-centrais',  'consCentrais',  rankingCentrais,  _dgResolveCssColor('--accent', '#3b82f6'));
  _dcRenderChartRanking('dg-cons-chart-materiais', 'consMateriais', rankingMateriais, _dgResolveCssColor('--purple', '#8b5cf6'));

  // Giro & Cobertura — migrado da Visão Geral, mesma função/ids de antes.
  renderDgGiro(results, dtIni, dtFim);
}

function renderSaidas() {
  const tb = document.getElementById('tb-saidas');
  if (!tb) return;
  const data = pageSlice('saidas');
  updatePageInfo('saidas');
  renderSemCadastroModuloBox('saidas');
  if (typeof renderSaidasSummary === 'function') renderSaidasSummary();

  if (!_lastFiltered.saidas.length) {
    tb.innerHTML = '<tr><td colspan="13"><div class="empty-state"><i class="ti ti-truck"></i><p>Nenhuma saída cadastrada.</p></div></td></tr>';
    atualizarBarraLote('saidas');
    return;
  }

  tb.innerHTML = data.map((r, i) => `
    <tr>
      <td class="th-checkbox"><input type="checkbox" ${bulkSelected.saidas.has(r) ? 'checked' : ''} onchange="toggleSelecaoRegistro('saidas', ${i}, this.checked)"></td>
      <td class="td-mono">${r.fonte === 'manual' ? '<span class="badge-manual" title="Registro inserido manualmente"><i class="ti ti-pencil"></i></span>' : ''}${r.central || '—'}</td>
      <td class="td-muted">${r.dtEmissao || '—'}</td>
      <td class="td-mono">${r.os || '—'}</td>
      <td class="td-muted">${r.contrato || '—'}</td>
      <td class="td-muted">${getCatKeyDoCadastro(r.materialOriginal) ? (r.categoria || '—') : semCadastroBadgeHtml(r.materialOriginal)}</td>
      <td>${r.fornecedor || '—'}</td>
      <td class="td-mono">${r.material || r.materialOriginal || '—'}</td>
      <td class="td-mono" style="color:var(--teal)">${num(r.peso) || 0}</td>
      <td>${r.um || '—'}</td>
      <td class="td-mono">${money(r.custo)}</td>
      <td class="td-mono" style="color:var(--green)">${money(r.valorTotal)}</td>
      <td><button class="btn-icon danger" onclick="removerRegistro('saidas', ${i})"><i class="ti ti-trash"></i></button></td>
    </tr>
  `).join('');
  makeResizable(tb.closest('table'));
  injectColFilterButtons(tb.closest('table'), 'saidas');
  atualizarBarraLote('saidas');
}

function renderLancamentos() {
  const tb = document.getElementById('tb-lancamentos');
  if (!tb) return;
  // Inicializa painel de ausências na primeira abertura
  if (typeof initAusencias === 'function') initAusencias();
  const data = pageSlice('lancamentos');
  updatePageInfo('lancamentos');
  renderSemCadastroModuloBox('lancamentos');
  if (typeof renderLancamentosSummary === 'function') renderLancamentosSummary();

  if (!_lastFiltered.lancamentos.length) {
    tb.innerHTML = '<tr><td colspan="11"><div class="empty-state"><i class="ti ti-clipboard"></i><p>Nenhum lançamento de saldo real.</p></div></td></tr>';
    atualizarBarraLote('lancamentos');
    return;
  }

  // Mapa de índice de página → objeto real no state (para edição inline)
  window._lancPageData = data;

  const _lancDupKeys = getLancamentoDuplicateKeys();

  tb.innerHTML = data.map((r, i) => {
  const isDup = _lancDupKeys.has(getLancamentoRecordKey(r));
  const trClass = isDup ? ' class="lanc-duplicata"' : '';
  const trTitle = isDup ? ' title="Lançamento duplicado: mesma central, data e material"' : '';
  const _lancSemCad = !getCatKeyDoCadastro(r.materialOriginal);
  const _lancCatCell = _lancSemCad
    ? `<td class="td-muted">${semCadastroBadgeHtml(r.materialOriginal)}</td>`
    : `<td class="td-muted td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="categoria"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${escapeHtml(r.categoria || '—')}</td>`;
  return `
    <tr${trClass}${trTitle}>
      <td class="th-checkbox"><input type="checkbox" ${bulkSelected.lancamentos.has(r) ? 'checked' : ''} onchange="toggleSelecaoRegistro('lancamentos', ${i}, this.checked)"></td>
      <td class="td-mono lanc-central-cell" style="display:flex;align-items:center;">
        ${r.fonte === 'manual' ? '<span class="badge-manual" title="Registro inserido manualmente"><i class="ti ti-pencil"></i></span>' : ''}
        ${r.editado ? '<span class="badge-editado" title="Registro editado manualmente"><i class="ti ti-pencil"></i></span>' : ''}
        <span class="lanc-central-edit" contenteditable="true" spellcheck="false"
          data-lanc-idx="${i}" data-lanc-field="central"
          onkeydown="lancEditKeydown(event)"
          onblur="lancEditSave(this)">${escapeHtml(r.central || '—')}</span>
      </td>
      <td class="td-muted td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="dtLanc"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${r.dtLanc || '—'}</td>
      <td class="td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="fornecedor"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${escapeHtml(r.fornecedor || '—')}</td>
      ${_lancCatCell}
      <td class="td-mono td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="material"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${escapeHtml(r.material || r.materialOriginal || '—')}</td>
      <td class="td-mono td-editable" style="color:var(--teal)"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="peso"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${num(r.peso) || 0}</td>
      <td class="td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="um"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${escapeHtml(r.um || '—')}</td>
      <td class="td-mono td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="custo"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${money(r.custo)}</td>
      <td class="td-mono td-editable"
        contenteditable="true" spellcheck="false"
        data-lanc-idx="${i}" data-lanc-field="valorTotal"
        onkeydown="lancEditKeydown(event)"
        onblur="lancEditSave(this)">${money(r.valorTotal)}</td>
      <td><button class="btn-icon danger" onclick="removerRegistro('lancamentos', ${i})"><i class="ti ti-trash"></i></button></td>
    </tr>
  `;
  }).join('');
  makeResizable(tb.closest('table'));
  injectColFilterButtons(tb.closest('table'), 'lancamentos');
  atualizarBarraLote('lancamentos');
}

// Exporta os lançamentos FILTRADOS na tela (todas as páginas) com as mesmas
// colunas e cabeçalhos da tabela — buildLancamentoColumnMap reconhece esses
// cabeçalhos, então o arquivo volta pelo Importar Dados → Lançamento.
function exportarLancamentosExcel() {
  const rows = _lastFiltered.lancamentos || [];
  if (!rows.length) { toast('Nenhum lançamento para exportar', 'error'); return; }
  if (typeof XLSX === 'undefined') { toast('Biblioteca XLSX não carregada.', 'error'); return; }
  const aoa = [['Central Estoque', 'Dt. Lançamento', 'Fornecedor', 'Categoria', 'Material', 'Peso', 'UM', 'Custo Unit.', 'Valor Total']];
  for (const r of rows) {
    aoa.push([r.central || '', r.dtLanc || '', r.fornecedor || '', r.categoria || '', r.material || r.materialOriginal || '',
      num(r.peso) || 0, r.um || '', num(r.custo) || 0, num(r.valorTotal) || 0]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Lançamentos');
  XLSX.writeFile(wb, `lancamentos_${new Date().toISOString().slice(0, 10)}.xlsx`);
}


// ── Edição inline — todos os campos dos lançamentos ─────────

// Retorna o valor de exibição correto para cada campo (usado no Escape e pós-save)
function _lancFieldDisplay(r, field) {
  switch (field) {
    case 'peso':       return num(r.peso) || 0;
    case 'custo':      return money(r.custo);
    case 'valorTotal': return money(r.valorTotal);
    case 'central':    return r.central || '—';
    case 'dtLanc':     return r.dtLanc || '—';
    case 'fornecedor': return r.fornecedor || '—';
    case 'categoria':  return r.categoria || '—';
    case 'material':   return r.material || r.materialOriginal || '—';
    case 'um':         return r.um || '—';
    default:           return r[field] ?? '—';
  }
}

function lancEditKeydown(e) {
  // Enter confirma (blur), Escape cancela e restaura valor original
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') {
    const cell  = e.target;
    const idx   = parseInt(cell.dataset.lancIdx);
    const field = cell.dataset.lancField;
    const r = window._lancPageData?.[idx];
    if (!r) return;
    cell.textContent = _lancFieldDisplay(r, field);
    cell.blur();
  }
}

function lancEditSave(cell) {
  const idx   = parseInt(cell.dataset.lancIdx);
  const field = cell.dataset.lancField;
  const r = window._lancPageData?.[idx];
  if (!r) return;

  // Guarda de período fechado (vale pro ADM também) — única edição inline
  // que existe hoje pros 4 módulos grandes (Entradas/Saídas/SAP só têm
  // criar+excluir, sem contenteditable). Reverte a célula pro valor
  // original: o navegador já exibe o que o usuário digitou antes do blur
  // chegar aqui. Data nova também conta: mover um lançamento PARA DENTRO de
  // um mês fechado é alterar aquele mês.
  if (_periodoFechadoDoRegistro('lancamentos', r)
      || (field === 'dtLanc' && _periodoFechadoDoRegistro('lancamentos', { dtLanc: cell.textContent.trim() }))) {
    cell.textContent = _lancFieldDisplay(r, field);
    periodoAvisarFechado('editar este lançamento');
    return;
  }

  const numericFields = ['peso', 'custo', 'valorTotal'];

  if (numericFields.includes(field)) {
    // Parse: aceita vírgula como decimal e ignora R$, pontos de milhar
    const raw = cell.textContent.replace(/R\$\s*/g, '').replace(/\./g, '').replace(',', '.').trim();
    const val = parseFloat(raw);
    if (isNaN(val)) {
      cell.textContent = _lancFieldDisplay(r, field);
      toast('Valor inválido — alteração descartada', 'error');
      return;
    }
    const oldVal = num(r[field]);
    if (Math.abs(val - oldVal) < 0.001) return; // sem mudança
    r[field] = val;
    // Recalcular valorTotal quando peso ou custo mudam
    if (field === 'peso' && num(r.custo) > 0) r.valorTotal = val * num(r.custo);
    if (field === 'custo' && num(r.peso) > 0) r.valorTotal = num(r.peso) * val;
  } else {
    const newVal = cell.textContent.trim();
    // Guard primário: texto visível idêntico ao renderizado → sem mudança
    if (newVal === String(_lancFieldDisplay(r, field))) return;
    if (field === 'central') {
      r.centralOriginal = newVal;
      r.central = normalizarCentral(newVal) || newVal;
    } else if (field === 'material') {
      r.materialOriginal = newVal;
      r.material = normalizarMaterial(newVal) || newVal;
    } else {
      r[field] = newVal || '—';
    }
  }

  // Marca como editado e injeta badge azul se ainda não existir
  if (!r.editado) {
    r.editado = true;
    const row     = cell.closest('tr');
    const firstTd = row?.querySelector('.lanc-central-cell');
    if (firstTd && !firstTd.querySelector('.badge-editado')) {
      const badge = document.createElement('span');
      badge.className = 'badge-editado';
      badge.title     = 'Registro editado manualmente';
      badge.innerHTML = '<i class="ti ti-pencil"></i>';
      // Insere após badge-manual (se houver), senão no início da célula
      const manualBadge = firstTd.querySelector('.badge-manual');
      if (manualBadge) manualBadge.after(badge);
      else firstTd.prepend(badge);
    }
  }

  invalidateLancIndex();
  persistStateNow().catch(e => console.warn('Falha ao salvar lançamento:', e));
  toast('Lançamento atualizado');

  // Sincroniza com a nuvem — edição é ação manual e deliberada, sincroniza
  // mesmo que o registro tenha vindo de importação (decisão de 27/07,
  // revisada). _lancSyncUpsert já sabe verificar rec.editado internamente.
  if (typeof _lancSyncUpsert === 'function') _lancSyncUpsert(r);
  // Reforça o backup condensado também (30/07) — mantém o snapshot da
  // nuvem com o valor corrigido, sem esperar o reforço periódico.
  if (typeof _cbUploadModulo === 'function') _cbUploadModulo('lancamentos');

  // Atualiza célula com formato correto
  cell.textContent = _lancFieldDisplay(r, field);

  // Se peso ou custo mudaram, atualizar célula valorTotal
  if (field === 'peso' || field === 'custo') {
    const row    = cell.closest('tr');
    const vtCell = row?.querySelector('[data-lanc-field="valorTotal"]');
    if (vtCell) vtCell.textContent = money(r.valorTotal);
  }
}

Object.assign(window, { _lancFieldDisplay, lancEditKeydown, lancEditSave });

// ═══════════════════════════════════════════════════════════
// AUSÊNCIAS DE LANÇAMENTO
// ═══════════════════════════════════════════════════════════

function toggleAusencias() {
  const body    = document.getElementById('ausencias-body');
  const chevron = document.getElementById('ausencias-chevron');
  if (!body) return;
  const isOpen = body.style.display !== 'none';
  body.style.display = isOpen ? 'none' : '';
  chevron?.classList.toggle('open', !isOpen);
}

function _ausDateStr(d) {
  // dd/mm/yyyy
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

// Calcula quais dias de um intervalo esperavam lançamento para
// um material de tipo isSemanal (terça) ou diário (seg-sáb)
function _diasEsperados(dtIni, dtFim, isSemanal) {
  const dias = [];
  const cur  = new Date(dtIni);
  cur.setHours(0, 0, 0, 0);
  const fim  = new Date(dtFim);
  fim.setHours(23, 59, 59, 999);

  while (cur <= fim) {
    const dow = cur.getDay(); // 0=dom, 2=ter, 6=sab
    if (isSemanal) {
      if (dow === 2) dias.push(new Date(cur)); // só terça
    } else {
      if (dow !== 0) dias.push(new Date(cur)); // seg-sab
    }
    cur.setDate(cur.getDate() + 1);
  }
  return dias;
}

// ── Cache de ausências computadas (período atual) ────────────────────────
let _ausCache = null;  // Array completo de ausências do período atual
let _ausCachePeriod = '';  // 'dtIni|dtFim' para invalidar se período mudar

function _ausInvalidateCache() {
  _ausCache = null;
  _ausCachePeriod = '';
  _ausInvalidateEntSaiIdx();
}

// Último dia útil do mês (recua domingo → sábado) — mesma regra de
// getLastPeriodLaunchStockWithFallback (ui.js) para o fechamento mensal.
// Fim de mês é sempre esperado, mesmo para materiais semanais (Agregado):
// é quando o estoque do mês precisa fechar, categoria à parte.
function _ausUltimoDiaUtilMes(ano, mes1) {
  const d = new Date(ano, mes1, 0); // mes1 (1-indexado) vira "dia 0" do mês seguinte
  if (d.getDay() === 0) d.setDate(d.getDate() - 1);
  return d;
}

// Chamada quando período muda — recalcula tudo e guarda no cache
function _ausComputar(dtIni, dtFim) {
  _ausInvalidateEntSaiIdx(); // garante índices frescos

  // ── Monta índice de dias lançados no período ──
  // parseDate necessário pois dtLanc é dd/mm/yyyy, não ISO
  const lancIndex = new Map();
  (state.lancamentos || []).forEach(r => {
    const d = parseDate(r.dtLanc);
    if (!d || d < dtIni || d > dtFim) return;
    const dk = localISODate(d);
    const key = normalizeText(r.central) + '|' + normalizeText(r.material || '—');
    if (!lancIndex.has(key)) lancIndex.set(key, new Set());
    lancIndex.get(key).add(dk);
  });

  // ── Pares candidatos: união de SAP histórico + Lançamentos históricos ──
  // Varre os índices completos para encontrar todos os pares conhecidos.
  // A elegibilidade real (ativo/inativo) é decidida pelo estoque teórico
  // calculado dia a dia — não por heurísticas de código de movimento.
  const { byCentralMat: lancIdxAll } = getLancIndex();
  const { byCentralMat: sapIdxAll  } = getSapIndex();

  const paresInfo = new Map(); // normKey → { central, mat, materialOriginal }
  sapIdxAll.forEach((matMap, central) => {
    matMap.forEach((arr, mat) => {
      if (!arr.length || !central || !mat || mat === '—') return;
      const key = normalizeText(central) + '|' + normalizeText(mat);
      if (!paresInfo.has(key))
        paresInfo.set(key, { central, mat, materialOriginal: arr[0]?.materialOriginal || mat });
    });
  });
  lancIdxAll.forEach((matMap, central) => {
    matMap.forEach((arr, mat) => {
      if (!arr.length || !central || !mat || mat === '—') return;
      const key = normalizeText(central) + '|' + normalizeText(mat);
      // Lançamentos têm prioridade como fonte do materialOriginal
      // representativo (mesmo critério de prioridade que já existia p/
      // categoria).
      paresInfo.set(key, { central, mat, materialOriginal: arr[0]?.materialOriginal || mat });
    });
  });

  // ── Dias do período (ISO strings) ─────────────────────────────────────
  const diasPeriodoISO = [];
  { const cur = new Date(dtIni); cur.setHours(0,0,0,0);
    const fim = new Date(dtFim); fim.setHours(0,0,0,0);
    while (cur <= fim) { diasPeriodoISO.push(localISODate(cur)); cur.setDate(cur.getDate()+1); }
  }

  // ── Dias de fim de mês (último dia útil) cobertos pelo período — sempre
  //    esperados, independente da categoria do material (ver _ausUltimoDiaUtilMes) ──
  const fimDeMesISO = new Set();
  { const vistos = new Set();
    diasPeriodoISO.forEach(dk => {
      const [y, m] = dk.split('-').map(Number);
      const mk = y + '-' + m;
      if (vistos.has(mk)) return;
      vistos.add(mk);
      fimDeMesISO.add(localISODate(_ausUltimoDiaUtilMes(y, m)));
    });
  }

  // ── SAP acumulado por dia: Map<normKey, Map<ISO, deltaSAP>> ───────────
  // delta = soma de todos os pesos SAP até e incluindo aquele dia
  // Construído uma única vez para todo o período
  // sapDeltaByPar: só SAP do período selecionado, dia a dia
  // pesoIni (lançamento anterior ao período) já resume o histórico completo
  const sapDeltaByPar = new Map(); // normKey → Map<isoDay, somaDoDia>
  const dkIni = diasPeriodoISO[0];
  const dkFim = diasPeriodoISO[diasPeriodoISO.length - 1];
  sapIdxAll.forEach((matMap, central) => {
    matMap.forEach((sapArr, mat) => {
      if (!central || !mat || mat === '—') return;
      const key = normalizeText(central) + '|' + normalizeText(mat);
      const deltaByDay = new Map();
      sapArr.forEach(r => {
        const d = parseDate(r.dtLanc);
        if (!d) return;
        const dk = localISODate(d);
        if (dk >= dkIni && dk <= dkFim)
          deltaByDay.set(dk, (deltaByDay.get(dk) || 0) + num(r.peso));
      });
      if (deltaByDay.size) sapDeltaByPar.set(key, deltaByDay);
    });
  });

  // ── Pré-computa dia-da-semana de cada ISO uma única vez ──────────────────
  const dowByISO = new Map(); // isoDay → 0..6
  diasPeriodoISO.forEach(dk => {
    const [y,m,d] = dk.split('-').map(Number);
    dowByISO.set(dk, new Date(y, m-1, d).getDay());
  });
  const esperadosDiario  = diasPeriodoISO.filter(dk => dowByISO.get(dk) !== 0 || fimDeMesISO.has(dk));
  const esperadosSemanal = diasPeriodoISO.filter(dk => dowByISO.get(dk) === 2 || fimDeMesISO.has(dk));

  // ── Calcula ausências ─────────────────────────────────────────────────
  const limiteInatividade = new Date(dtIni);
  limiteInatividade.setDate(limiteInatividade.getDate() - 30);

  const filIdx = getFilialLookupIndex();
  const getRegional = c => {
    const f = filIdx.exact.get(normalizeText(c));
    return (f?.regional || '').trim() || 'Sem regional';
  };

  const ausencias = [];
  paresInfo.forEach(({ central, mat, materialOriginal }, key) => {
    // catKey busca SEMPRE via materialOriginal — nunca via mat (nome já
    // resolvido, que pode coincidir por acaso com o alias/origem de outro
    // cadastro não relacionado). Sem cadastro: mantém a regra diária
    // (padrão seguro já existente), mas fica marcado como semCadastro=true
    // para o resultado exibir isso visivelmente (decisão confirmada).
    const catKey      = getCatKeyDoCadastro(materialOriginal);
    const semCadastro = !catKey;
    const isSemanal    = isCatKeySemanal(catKey);
    const esperadosISO = isSemanal ? esperadosSemanal : esperadosDiario;
    if (!esperadosISO.length) return;

    const lancados = lancIndex.get(key) || new Set();

    // ── Estoque teórico acumulado dia a dia ──────────────────────────────
    const deltaByDay = sapDeltaByPar.get(key) || new Map();

    // lancValByDay: lançamentos do período para este par (isoDay → peso total)
    // Usa o bucket do lancIdxAll com a chave normalizada para evitar mismatch
    const lancValByDay = new Map();
    let   lastLancBeforePeriod = null; // para derivar pesoIni sem chamada extra

    // Iterar o bucket de lançamentos históricos uma única vez:
    // – antes do período: guarda o mais recente (pesoIni)
    // – durante o período: acumula por dia
    const lancBucket = lancIndex.get(key); // lancIndex já usa chaves normalizadas
    // lancIndex só tem lançamentos DO período; precisamos dos anteriores via lancIdxAll
    // Busca o bucket pelo par original (central/mat vêm de paresInfo, valores originais)
    const lancBucketAll = lancIdxAll.get(central)?.get(mat) || [];
    lancBucketAll.forEach(r => {
      const d = parseDate(r.dtLanc);
      if (!d) return;
      const dk = localISODate(d);
      if (dk < dkIni) {
        // Antes do período: guarda o mais recente como pesoIni
        if (!lastLancBeforePeriod || d > lastLancBeforePeriod.d)
          lastLancBeforePeriod = { d, peso: num(r.peso) };
      } else if (dk <= dkFim) {
        lancValByDay.set(dk, (lancValByDay.get(dk) || 0) + num(r.peso));
      }
    });

    // Se não encontrou lançamento anterior via lancIdxAll, tenta normalizado
    // (fallback para cobrir variações de capitalização entre fontes)
    if (!lastLancBeforePeriod) {
      const prev = getPrePeriodLaunchStock({ central, material: mat, dtIni });
      lastLancBeforePeriod = prev?.missing === false ? { d: dtIni, peso: prev.value } : null;
    }

    // Limiar de "zerado": valores <= 0.01 kg são considerados estoque zero
    const LIMIAR_ZERO = 0.01;

    let baseEstoque      = lastLancBeforePeriod?.peso ?? null; // null = nunca houve lançamento
    let baseZerada       = lastLancBeforePeriod !== null && (lastLancBeforePeriod.peso <= LIMIAR_ZERO);
    let sapAcumDesdeBase = 0;

    const diasAusentesISO = [];
    for (const dk of diasPeriodoISO) {
      // 1. Acumula SAP do dia
      sapAcumDesdeBase += deltaByDay.get(dk) || 0;

      // 2. Se houve lançamento nesse dia → atualiza base e reseta SAP acumulado
      if (lancValByDay.has(dk)) {
        const pesoLanc   = lancValByDay.get(dk);
        baseEstoque      = pesoLanc;
        baseZerada       = pesoLanc <= LIMIAR_ZERO;
        sapAcumDesdeBase = 0;
        continue; // dia com lançamento nunca é ausência
      }

      // 3. Dia sem lançamento: verifica se é dia esperado (usa dow pré-computado)
      //    Fim de mês (último dia útil) é sempre esperado, mesmo p/ Agregado.
      const dow = dowByISO.get(dk);
      const ehEsperado = fimDeMesISO.has(dk) || (isSemanal ? dow === 2 : dow !== 0);
      if (!ehEsperado) continue;

      // 4. Teórico = base (último lançamento) + SAP acumulado desde então
      const teorAcum = (baseEstoque ?? 0) + sapAcumDesdeBase;

      // 5. Decide se cobra ausência:
      //    a) Nunca houve lançamento (baseEstoque === null) E teórico <= limiar → inativo
      if (baseEstoque === null && teorAcum <= LIMIAR_ZERO) continue;
      //    b) Lançamento zerado (baseZerada) → cobra como ausência zerada
      //    c) Teórico > limiar → material ativo → cobra ausência normalmente
      if (!baseZerada && teorAcum <= LIMIAR_ZERO) continue;

      // 6. Ausência confirmada
      diasAusentesISO.push(dk);
    }
    if (!diasAusentesISO.length) return;

    const diasAusentes = diasAusentesISO.map(dk => new Date(dk + 'T12:00:00'));

    const ctx = _ausContextoMaterial(central, mat);
    const ultimaData = ctx.ultimoLanc?.d ?? null;
    const zeradoPorPeso        = ctx.ultimoLanc !== null && ctx.ultimoLanc.peso <= 0.01;
    const zeradoPorInatividade = ultimaData !== null && ultimaData < limiteInatividade;
    const estoqueZerado = zeradoPorPeso || zeradoPorInatividade;
    const motivoZerado  = zeradoPorPeso ? 'peso_zero' : zeradoPorInatividade ? 'inatividade' : null;

    ausencias.push({
      central, mat, isSemanal, semCadastro, categoria: getCategoriaPorGrupo(mat) || '—', diasAusentes,
      estoqueZerado, motivoZerado,
      ultimoPeso:    ctx.ultimoLanc?.peso    ?? null,
      ultimaData,
      ultimaEntrada: ctx.ultimaEntrada?.d    ?? null,
      ultimaSaida:   ctx.ultimaSaida?.d      ?? null,
      ultimoSap:     ctx.ultimoSap?.d        ?? null,
      totalLancs:    ctx.totalLancs,
      regional:      getRegional(central),
    });
  });

  // ── Sort: regional maior→menor, central maior→menor ──
  const totReg = new Map(), totCen = new Map();
  ausencias.forEach(a => {
    totReg.set(a.regional, (totReg.get(a.regional) || 0) + a.diasAusentes.length);
    totCen.set(a.central,  (totCen.get(a.central)  || 0) + a.diasAusentes.length);
  });
  ausencias.sort((a, b) =>
    (totReg.get(b.regional) - totReg.get(a.regional)) ||
    a.regional.localeCompare(b.regional) ||
    (totCen.get(b.central) - totCen.get(a.central)) ||
    a.central.localeCompare(b.central)
  );

  return ausencias;
}

// Chamada em toda interação de filtro — usa o cache, só re-renderiza
function renderAusencias() {
  const iniEl   = document.getElementById('aus-dt-ini');
  const fimEl   = document.getElementById('aus-dt-fim');
  const content  = document.getElementById('ausencias-content');
  const subtitle = document.getElementById('ausencias-subtitle');
  const card     = document.getElementById('ausencias-card');
  if (!content) return;

  const iniStr = iniEl?.value || '';
  const fimStr = fimEl?.value || '';
  if (!iniStr || !fimStr) {
    subtitle.textContent = 'Selecione um período para analisar';
    content.innerHTML = `
      <div class="ausencias-empty" style="color:var(--text3)">
        <i class="ti ti-calendar-search" style="font-size:20px"></i>
        Selecione um período acima para identificar ausências de lançamento.
      </div>`;
    return;
  }

  const dtIni = new Date(iniStr + 'T00:00:00');
  const dtFim = new Date(fimStr + 'T23:59:59');
  if (isNaN(dtIni) || isNaN(dtFim) || dtIni > dtFim) {
    subtitle.textContent = 'Período inválido';
    return;
  }

  // Recomputa apenas se o período mudou
  const periodKey = iniStr + '|' + fimStr;
  if (_ausCache === null || _ausCachePeriod !== periodKey) {
    _ausCachePeriod = periodKey;
    _ausCache = _ausComputar(dtIni, dtFim);
  }

  // ── Usa cache — popula opções dos filtros ──
  const ausencias = _ausCache;

  const allRegionais = [...new Set(ausencias.map(a => a.regional))].sort();
  const allCentrals  = [...new Set(ausencias.map(a => a.central))].sort();
  const allCategorias = [...new Set(ausencias.map(a => a.categoria))].sort();
  const allMats      = [...new Set(ausencias.map(a => a.mat))].sort();
  _ausFilter.options.regional = allRegionais;
  _ausFilter.options.central  = allCentrals;
  _ausFilter.options.categoria = allCategorias;
  _ausFilter.options.mat      = allMats;
  _ausFilterBuildOptions('regional');
  _ausFilterBuildOptions('central');
  _ausFilterBuildOptions('categoria');
  _ausFilterBuildOptions('mat');
  _ausFilterSyncLabel('regional');
  _ausFilterSyncLabel('central');
  _ausFilterSyncLabel('categoria');
  _ausFilterSyncLabel('mat');
  _ausFilterSyncClear();

  // ── Aplica filtros ──
  const filtered = ausencias.filter(a =>
    (!_ausFilter.applied.regional.size || _ausFilter.applied.regional.has(a.regional)) &&
    (!_ausFilter.applied.central.size  || _ausFilter.applied.central.has(a.central))   &&
    (!_ausFilter.applied.categoria.size || _ausFilter.applied.categoria.has(a.categoria)) &&
    (!_ausFilter.applied.mat.size      || _ausFilter.applied.mat.has(a.mat))            &&
    (!_ausFilter.ocultarZerados        || !a.estoqueZerado)
  );

  // ── Atualiza header summary (sobre os dados filtrados) ──
  const lancAusentes = filtered.length;
  const matsUnicos   = new Set(filtered.map(a => a.mat)).size;
  const centrais     = new Set(filtered.map(a => a.central)).size;

  card?.classList.toggle('has-ausencias', ausencias.length > 0);
  // Expõe para gerarRelatorioAusencias*
  window._ausenciasData = filtered;

  if (!filtered.length) {
    const msg = ausencias.length > 0
      ? 'Nenhuma ausência para os filtros selecionados.'
      : 'Nenhuma ausência no período — todos os lançamentos presentes.';
    content.innerHTML = `
      <div class="ausencias-empty">
        <i class="ti ti-circle-check"></i>
        ${msg}
      </div>`;
    return;
  }

  const regionaisCount = new Set(filtered.map(a => a.regional)).size;
  const semCadastroCount = new Set(filtered.filter(a => a.semCadastro).map(a => a.mat)).size;
  subtitle.innerHTML = `
    <span class="aus-summary-chips">
      <span class="aus-chip red">${lancAusentes} ausência${lancAusentes !== 1 ? 's' : ''}</span>
      <span class="aus-chip amber">${matsUnicos} ${matsUnicos !== 1 ? 'materiais' : 'material'}</span>
      <span class="aus-chip teal">${centrais} ${centrais !== 1 ? 'centrais' : 'central'}</span>
      <span class="aus-chip purple">${regionaisCount} ${regionaisCount !== 1 ? 'regionais' : 'regional'}</span>
      ${semCadastroCount > 0 ? `<span class="aus-chip amber" style="opacity:.85" title="Cadência assumida como diária por falta de cadastro"><i class="ti ti-help-circle" style="font-size:10px"></i> ${semCadastroCount} sem cadastro</span>` : ''}
    </span>`;

    // ── Render agrupado por regional → central ──
  const byRegional = new Map();
  filtered.forEach(a => {
    if (!byRegional.has(a.regional)) byRegional.set(a.regional, new Map());
    const byCentral = byRegional.get(a.regional);
    if (!byCentral.has(a.central)) byCentral.set(a.central, []);
    byCentral.get(a.central).push(a);
  });

  // Reset estado dos toggles a cada render (DOM reconstruído)
  _ausRegionaisExpanded = true;
  _ausCentralisExpanded = true;

  content.innerHTML = [...byRegional.entries()].map(([regional, byCentral]) => {
    const totalRegional = [...byCentral.values()].reduce((s, rows) => s + rows.length, 0);
    const nCentrals = byCentral.size;

    const centraisHtml = [...byCentral.entries()].map(([central, rows]) => {
      const totalAus = rows.length;
      const matRows = rows.map(r => {
        const chips = r.diasAusentes
          .map(d => `<span class="aus-dia-chip">${_ausDateStr(d)}</span>`)
          .join('');
        const typeLabel = r.isSemanal ? 'Semanal' : (r.semCadastro ? 'Diário (sem cadastro)' : 'Diário');
        const zeroClass = r.estoqueZerado ? ' aus-mat-row--zerado' : '';
        const _fmtD = d => d ? d.toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit', year:'numeric' }) : '—';
        const _buildZeroTipHtml = () => {
          const isInativ = r.motivoZerado === 'inatividade';
          const col = isInativ ? 'var(--amber)' : 'var(--red)';
          const icon = isInativ ? 'ti-clock-stop' : 'ti-circle-x';
          const titulo = isInativ ? 'Sem Movimentação' : 'Estoque Zerado';
          const motivo = isInativ
            ? 'Sem lançamento há mais de 30 dias antes do período'
            : 'Último lançamento registrou <strong>0 kg</strong>';
          const row = (label, val, color) => val
            ? `<div style="display:flex;justify-content:space-between;gap:16px;padding:3px 0;border-bottom:1px solid var(--border)">
                 <span style="color:var(--text3);font-size:11px">${label}</span>
                 <span style="color:${color||'var(--text)'};font-size:11px;font-family:var(--mono);font-weight:600">${val}</span>
               </div>`
            : '';
          return `
            <div style="min-width:230px">
              <div style="display:flex;align-items:center;gap:7px;margin-bottom:9px;padding-bottom:8px;border-bottom:1px solid var(--border2)">
                <i class="ti ${icon}" style="color:${col};font-size:14px"></i>
                <span style="font-weight:700;font-size:13px;color:${col}">${titulo}</span>
              </div>
              <div style="font-size:11px;color:var(--text2);margin-bottom:9px">${motivo}</div>
              <div style="display:flex;flex-direction:column;gap:0">
                ${row('Últ. estoque lançado', _fmtD(r.ultimaData) + (r.ultimoPeso != null ? ' · ' + num(r.ultimoPeso).toLocaleString('pt-BR') + ' kg' : ''), r.motivoZerado === 'peso_zero' ? 'var(--red)' : 'var(--text)')}
                ${row('Últ. entrada (NF)', r.ultimaEntrada ? _fmtD(r.ultimaEntrada) : null, 'var(--green)')}
                ${row('Últ. saída (OS)', r.ultimaSaida ? _fmtD(r.ultimaSaida) : null, 'var(--red)')}
                ${row('Últ. mov. SAP', r.ultimoSap ? _fmtD(r.ultimoSap) : null, 'var(--accent)')}
                ${row('Total lançamentos', r.totalLancs != null ? r.totalLancs + ' registros' : null, 'var(--text2)')}
              </div>
            </div>`;
        };
        const zeroBadge = r.estoqueZerado
          ? `<span class="aus-zero-badge aus-zero-badge--tip"
               data-tip-col="${r.motivoZerado === 'inatividade' ? '#f59e0b' : '#e8666a'}"
               data-tip-html="${encodeURIComponent(_buildZeroTipHtml())}">
               <i class="ti ti-circle-x"></i> ${r.motivoZerado === 'inatividade' ? 'SEM MOVIMENTAÇÃO' : 'ESTOQUE ZERADO'}
             </span>`
          : '';
        return `
          <div class="aus-mat-row${zeroClass}">
            <span class="aus-mat-name">${escapeHtml(r.mat)}</span>
            <span class="aus-mat-type${r.semCadastro ? ' aus-mat-type--sem-cadastro' : ''}"
              ${r.semCadastro ? `title="Cadência assumida como diária por falta de cadastro — clique para cadastrar" onclick="event.stopPropagation();analiticoCadastrarMaterial('${escapeHtml(r.mat)}', event)"` : ''}
            >${typeLabel}</span>
            <div class="aus-dias-wrap">${chips}${zeroBadge}</div>
          </div>`;
      }).join('');

      const centId = (regional + '_' + central).replace(/[^\w]/g, '_');
      const centCollapsed = _ausCollapsed.central.has(centId);
      return `
        <div class="aus-central-group${centCollapsed ? ' collapsed' : ''}" data-id="${escapeHtml(centId)}">
          <div class="aus-central-label" onclick="event.stopPropagation();ausToggleCentral('${escapeHtml(centId)}')" style="cursor:pointer">
            <i class="ti ti-chevron-down aus-central-chev" style="font-size:12px;transition:transform .18s${centCollapsed ? ';transform:rotate(-90deg)' : ''}"></i>
            <i class="ti ti-building-factory-2"></i>
            ${escapeHtml(central)}
            <span class="aus-central-badge">${totalAus} ausência${totalAus !== 1 ? "s" : ""}</span>
            <button onclick="event.stopPropagation();gerarRelatorioAusenciasCentral('${escapeHtml(central).replace(/'/g, "\x27")}')"
              style="margin-left:auto;display:inline-flex;align-items:center;gap:4px;background:transparent;
                border:1px solid var(--border2);border-radius:4px;padding:1px 8px;font-size:9.5px;
                font-family:var(--mono);font-weight:600;color:var(--text3);cursor:pointer;
                transition:border-color .15s,color .15s" title="Gerar relatório desta central"
              onmouseover="this.style.borderColor='var(--accent)';this.style.color='var(--accent)'"
              onmouseout="this.style.borderColor='var(--border2)';this.style.color='var(--text3)'">
              <i class="ti ti-file-report" style="font-size:10px"></i> Relatório
            </button>
          </div>
          <div class="aus-central-body">
            ${matRows}
          </div>
        </div>`;
    }).join('');

    const regId = regional.replace(/[^\w]/g, '_');
    const regCollapsed = _ausCollapsed.regional.has(regId);
    return `
      <div class="aus-regional-group${regCollapsed ? ' collapsed' : ''}" data-id="${escapeHtml(regId)}">
        <div class="aus-regional-label" onclick="ausToggleRegional('${escapeHtml(regId)}')" style="cursor:pointer">
          <i class="ti ti-chevron-down aus-regional-chev" style="font-size:13px;transition:transform .18s${regCollapsed ? ';transform:rotate(-90deg)' : ''}"></i>
          <i class="ti ti-users-group"></i>
          ${escapeHtml(regional)}
          <span class="aus-regional-badge">${totalRegional} ausência${totalRegional !== 1 ? "s" : ""}</span>
          <span class="aus-regional-sub">${nCentrals} ${nCentrals !== 1 ? "centrais" : "central"}</span>
          <button onclick="event.stopPropagation();gerarRelatorioAusenciasRegional('${escapeHtml(regional).replace(/'/g, "\x27")}')"
            style="margin-left:auto;display:inline-flex;align-items:center;gap:4px;background:transparent;
              border:1px solid var(--border2);border-radius:4px;padding:1px 8px;font-size:9.5px;
              font-family:var(--mono);font-weight:600;color:var(--text3);cursor:pointer;
              transition:border-color .15s,color .15s" title="Gerar relatório desta regional"
            onmouseover="this.style.borderColor='var(--accent)';this.style.color='var(--accent)'"
            onmouseout="this.style.borderColor='var(--border2)';this.style.color='var(--text3)'">
            <i class="ti ti-file-report" style="font-size:10px"></i> Relatório
          </button>
        </div>
        <div class="aus-regional-body">
          ${centraisHtml}
        </div>
      </div>`;
  }).join('');

  // Sincronizar labels dos botões após render
  _ausUpdateToggleRegionaisBtn();
  _ausUpdateToggleCentralisBtn();
  // Ativa delegação de tooltips (safe to call multiple times)
  _initAusTooltipDelegation();
}
// ── Event delegation para tooltips dos badges de ausência ─────────────────
function _initAusTooltipDelegation() {
  const container = document.getElementById('ausencias-content');
  if (!container || container._ausTipBound) return;
  container._ausTipBound = true;

  container.addEventListener('mouseenter', e => {
    const badge = e.target.closest('.aus-zero-badge--tip');
    if (!badge) return;
    if (!window._showTip) return;
    const html = decodeURIComponent(badge.dataset.tipHtml || '');
    const col  = badge.dataset.tipCol || 'var(--red)';
    _showTip(e, html, col);
  }, true);

  container.addEventListener('mousemove', e => {
    if (!e.target.closest('.aus-zero-badge--tip')) return;
    if (window._moveTip) _moveTip(e);
  }, true);

  container.addEventListener('mouseleave', e => {
    if (!e.target.closest('.aus-zero-badge--tip')) return;
    if (window._hideTip) _hideTip();
  }, true);
}

function initAusencias() {
  // Só inicializa uma vez por sessão; re-render é feito via callbacks do cal-picker
  const iniEl = document.getElementById('aus-dt-ini');
  const fimEl = document.getElementById('aus-dt-fim');
  if (!iniEl) return;

  // Já tem período definido — só re-renderiza
  if (iniEl.value && fimEl?.value) {
    renderAusencias();
    return;
  }

  // Sem período ainda — mostrar empty state sem processar dados
  const subtitle = document.getElementById('ausencias-subtitle');
  const content  = document.getElementById('ausencias-content');
  if (subtitle) subtitle.textContent = 'Selecione um período para analisar';
  if (content)  content.innerHTML = `
    <div class="ausencias-empty" style="color:var(--text3)">
      <i class="ti ti-calendar-search" style="font-size:20px"></i>
      Selecione um período acima para identificar ausências de lançamento.
    </div>`;
}

// ── Aus filter state (pending/applied pattern) ──────────────
const _ausFilter = {
  options: { regional: [], central: [], categoria: [], mat: [] },
  applied: { regional: new Set(), central: new Set(), categoria: new Set(), mat: new Set() },
  pending: { regional: new Set(), central: new Set(), categoria: new Set(), mat: new Set() },
  ocultarZerados: false
};

function ausToggleOcultarZerados() {
  _ausFilter.ocultarZerados = !_ausFilter.ocultarZerados;
  const btn = document.getElementById('aus-ft-ocultar-zerados');
  if (btn) btn.classList.toggle('active', _ausFilter.ocultarZerados);
  _ausFilterSyncClear();
  renderAusencias();
}

// ── Índices de entradas/saídas por 'CENTRAL_NORM|MAT_NORM' ──────────────
// Construídos uma única vez, reutilizados em todos os _ausContextoMaterial.
let _ausEntIdx = null;  // Map<key, { d, peso }>  — última entrada
let _ausSaiIdx = null;  // Map<key, { d, peso }>  — última saída

function _ausEnsureEntSaiIdx() {
  if (_ausEntIdx) return;
  _ausEntIdx = new Map();
  _ausSaiIdx = new Map();

  (state.entradas || []).forEach(r => {
    const central_ = r.centralDestino || r.centralCompra || '';
    if (!central_ || !r.material) return;
    const key = normalizeText(central_) + '|' + normalizeText(r.material);
    const d = parseDate(r.dtEmissao || r.dtDescarga);
    if (!d) return;
    const cur = _ausEntIdx.get(key);
    if (!cur || d > cur.d) _ausEntIdx.set(key, { d, peso: num(r.peso) });
  });

  (state.saidas || []).forEach(r => {
    if (!r.central || !r.material) return;
    const key = normalizeText(r.central) + '|' + normalizeText(r.material);
    const d = parseDate(r.dtEmissao);
    if (!d) return;
    const cur = _ausSaiIdx.get(key);
    if (!cur || d > cur.d) _ausSaiIdx.set(key, { d, peso: num(r.peso) });
  });
}

function _ausInvalidateEntSaiIdx() {
  _ausEntIdx = null;
  _ausSaiIdx = null;
}

// ── Contexto completo de um par central × material ────────────────────────
// O(1) após índices construídos — sem scan linear de entradas/saídas.
function _ausContextoMaterial(central, mat) {
  _ausEnsureEntSaiIdx();

  // Lançamentos: bucket já ordenado ASC — pegar o último (index -1)
  const { byCentralMat: lancIdx } = getLancIndex();
  const lancsArr = lancIdx.get(central)?.get(mat) || [];
  let ultimoLanc = null;
  if (lancsArr.length) {
    // Bucket ordenado ASC — iterar do fim até achar com data válida
    for (let i = lancsArr.length - 1; i >= 0; i--) {
      const d = parseDate(lancsArr[i].dtLanc);
      if (d) { ultimoLanc = { peso: num(lancsArr[i].peso), d }; break; }
    }
  }

  // Entradas/saídas: O(1) via índice pré-computado
  const eKey = normalizeText(central) + '|' + normalizeText(mat);
  const ultimaEntrada = _ausEntIdx.get(eKey) || null;
  const ultimaSaida   = _ausSaiIdx.get(eKey) || null;

  // SAP: bucket do índice global — sem re-sort (pegar mais recente)
  const { byCentralMat: sapIdx } = getSapIndex();
  const sapArr = sapIdx.get(central)?.get(mat) || [];
  let ultimoSap = null;
  for (let i = sapArr.length - 1; i >= 0; i--) {
    const d = parseDate(sapArr[i].dtLanc);
    if (d) { ultimoSap = { d, peso: num(sapArr[i].peso) }; break; }
  }

  return { ultimoLanc, ultimaEntrada, ultimaSaida, ultimoSap, totalLancs: lancsArr.length };
}

// Compat
function _ausUltimoLanc(central, mat) {
  return _ausContextoMaterial(central, mat).ultimoLanc;
}

// ── Estado de collapse (regional e central) ──────────────────────────────
// Set de IDs colapsados — persiste entre renders via referência (não localStorage,
// pois o render reconstrói o DOM a cada vez)
const _ausCollapsed = {
  regional: new Set(), // armazena normalizeText(regional)
  central:  new Set(), // armazena normalizeText(central)
};

// ── Estado dos toggles globais ───────────────────────────────────────────
let _ausRegionaisExpanded = true;
let _ausCentralisExpanded = true;

function ausToggleRegional(id) {
  if (_ausCollapsed.regional.has(id)) _ausCollapsed.regional.delete(id);
  else _ausCollapsed.regional.add(id);
  const group = document.querySelector(`.aus-regional-group[data-id="${CSS.escape(id)}"]`);
  if (!group) return;
  const collapsed = _ausCollapsed.regional.has(id);
  group.classList.toggle('collapsed', collapsed);
  const chev = group.querySelector('.aus-regional-chev');
  if (chev) chev.style.transform = collapsed ? 'rotate(-90deg)' : '';
  // Recalcula estado global baseado no que está na tela
  const total     = document.querySelectorAll('.aus-regional-group').length;
  const colapsed  = document.querySelectorAll('.aus-regional-group.collapsed').length;
  _ausRegionaisExpanded = colapsed < total;
  _ausUpdateToggleRegionaisBtn();
}

function ausToggleCentral(id) {
  if (_ausCollapsed.central.has(id)) _ausCollapsed.central.delete(id);
  else _ausCollapsed.central.add(id);
  const group = document.querySelector(`.aus-central-group[data-id="${CSS.escape(id)}"]`);
  if (!group) return;
  const collapsed = _ausCollapsed.central.has(id);
  group.classList.toggle('collapsed', collapsed);
  const chev = group.querySelector('.aus-central-chev');
  if (chev) chev.style.transform = collapsed ? 'rotate(-90deg)' : '';
  const total    = document.querySelectorAll('.aus-central-group').length;
  const colapsed = document.querySelectorAll('.aus-central-group.collapsed').length;
  _ausCentralisExpanded = colapsed < total;
  _ausUpdateToggleCentralisBtn();
}

function ausToggleAllRegionais() {
  _ausRegionaisExpanded = !_ausRegionaisExpanded;
  document.querySelectorAll('.aus-regional-group').forEach(el => {
    const id = el.dataset.id;
    if (!id) return;
    el.classList.toggle('collapsed', !_ausRegionaisExpanded);
    if (_ausRegionaisExpanded) _ausCollapsed.regional.delete(id);
    else _ausCollapsed.regional.add(id);
    const chev = el.querySelector('.aus-regional-chev');
    if (chev) chev.style.transform = _ausRegionaisExpanded ? '' : 'rotate(-90deg)';
  });
  _ausUpdateToggleRegionaisBtn();
}

function ausToggleAllCentralis() {
  _ausCentralisExpanded = !_ausCentralisExpanded;
  document.querySelectorAll('.aus-central-group').forEach(el => {
    const id = el.dataset.id;
    if (!id) return;
    el.classList.toggle('collapsed', !_ausCentralisExpanded);
    if (_ausCentralisExpanded) _ausCollapsed.central.delete(id);
    else _ausCollapsed.central.add(id);
    const chev = el.querySelector('.aus-central-chev');
    if (chev) chev.style.transform = _ausCentralisExpanded ? '' : 'rotate(-90deg)';
  });
  _ausUpdateToggleCentralisBtn();
}

function _ausUpdateToggleRegionaisBtn() {
  const btn  = document.getElementById('aus-btn-toggle-regionais');
  const lbl  = document.getElementById('aus-label-toggle-regionais');
  const chev = document.getElementById('aus-chev-toggle-regionais');
  if (lbl)  lbl.textContent = _ausRegionaisExpanded ? 'Recolher Regionais' : 'Expandir Regionais';
  if (chev) chev.style.transform = _ausRegionaisExpanded ? '' : 'rotate(-90deg)';
  if (btn)  btn.classList.toggle('active', !_ausRegionaisExpanded);
}

function _ausUpdateToggleCentralisBtn() {
  const btn  = document.getElementById('aus-btn-toggle-centrais');
  const lbl  = document.getElementById('aus-label-toggle-centrais');
  const chev = document.getElementById('aus-chev-toggle-centrais');
  if (lbl)  lbl.textContent = _ausCentralisExpanded ? 'Recolher Centrais' : 'Expandir Centrais';
  if (chev) chev.style.transform = _ausCentralisExpanded ? '' : 'rotate(-90deg)';
  if (btn)  btn.classList.toggle('active', !_ausCentralisExpanded);
}

function ausExpandAll()   {
  if (!_ausRegionaisExpanded) ausToggleAllRegionais();
  if (!_ausCentralisExpanded) ausToggleAllCentralis();
}
function ausCollapseAll() {
  if (_ausRegionaisExpanded)  ausToggleAllRegionais();
  if (_ausCentralisExpanded)  ausToggleAllCentralis();
}

function _ausFilterBuildOptions(key, query = '') {
  const container = document.getElementById(`aus-fo-${key}`);
  if (!container) return;
  const opts = _ausFilter.options[key];
  const q = query.toLowerCase().trim();
  const filtered = q ? opts.filter(o => o.toLowerCase().includes(q)) : opts;
  const pending  = _ausFilter.pending[key];
  const applied  = _ausFilter.applied[key];
  if (!filtered.length) {
    container.innerHTML = `<div style="padding:12px 10px;color:var(--text3);font-size:12px;text-align:center">Nenhum resultado</div>`;
    return;
  }
  container.innerHTML = filtered.map(opt => {
    const checked = pending.size ? pending.has(opt) : applied.has(opt);
    const id = `aus-fopt-${key}-${opt.replace(/[^a-z0-9]/gi,'_')}`;
    return `<label class="micro-filter-option" for="${id}">
      <input type="checkbox" id="${id}" value="${escapeHtml(opt)}" ${checked ? 'checked' : ''}
        onchange="_ausFilterCheck('${key}', this)">
      <span class="micro-filter-option-label" title="${escapeHtml(opt)}">${escapeHtml(opt)}</span>
    </label>`;
  }).join('');
}

function _ausFilterCheck(key, checkbox) {
  const pending = _ausFilter.pending[key];
  if (checkbox.checked) pending.add(checkbox.value);
  else pending.delete(checkbox.value);
}

function _ausFilterSyncLabel(key) {
  const btn   = document.getElementById(`aus-ft-${key}`);
  const label = document.getElementById(`aus-ft-${key}-label`);
  if (!label || !btn) return;
  const keyLabel = key === 'regional' ? 'Regional' : key === 'central' ? 'Central' : key === 'categoria' ? 'Categoria' : 'Material';
  const applied  = _ausFilter.applied[key];
  if (!applied.size) {
    label.innerHTML = keyLabel;
    btn.classList.remove('active');
  } else if (applied.size === 1) {
    const val = [...applied][0];
    label.innerHTML = `${keyLabel}: <strong>${escapeHtml(val.length > 18 ? val.slice(0,18)+'…' : val)}</strong>`;
    btn.classList.add('active');
  } else {
    label.innerHTML = `${keyLabel} <span class="micro-filter-badge">${applied.size}</span>`;
    btn.classList.add('active');
  }
}

function _ausFilterSyncClear() {
  const btn = document.getElementById('aus-filter-clear-btn');
  if (!btn) return;
  const hasFilter = _ausFilter.applied.regional.size || _ausFilter.applied.central.size || _ausFilter.applied.categoria.size || _ausFilter.applied.mat.size || _ausFilter.ocultarZerados;
  btn.disabled = !hasFilter;
  btn.classList.toggle('active', !!hasFilter);
}

function toggleAusFilter(key) {
  const dd   = document.getElementById(`aus-fd-${key}`);
  const chev = document.getElementById(`aus-fc-${key}`);
  const keys = ['regional', 'central', 'categoria', 'mat'];
  // Close others
  keys.filter(k => k !== key).forEach(k => {
    document.getElementById(`aus-fd-${k}`)?.classList.remove('open');
    document.getElementById(`aus-fc-${k}`)?.classList.remove('open');
    _ausFilter.pending[k] = new Set(_ausFilter.applied[k]);
  });
  const isOpen = dd.classList.toggle('open');
  chev.classList.toggle('open', isOpen);
  if (isOpen) {
    _ausFilter.pending[key] = new Set(_ausFilter.applied[key]);
    const searchEl = document.getElementById(`aus-fs-${key}`);
    if (searchEl) searchEl.value = '';
    _ausFilterBuildOptions(key);
    setTimeout(() => searchEl?.focus(), 50);
  }
}

function filterAusOptions(key, query) { _ausFilterBuildOptions(key, query); }

function applyAusFilter(key) {
  _ausFilter.applied[key] = new Set(_ausFilter.pending[key]);
  document.getElementById(`aus-fd-${key}`)?.classList.remove('open');
  document.getElementById(`aus-fc-${key}`)?.classList.remove('open');
  _ausFilterSyncLabel(key);
  _ausFilterSyncClear();
  renderAusencias();
}

function cancelAusFilter(key) {
  _ausFilter.pending[key] = new Set(_ausFilter.applied[key]);
  document.getElementById(`aus-fd-${key}`)?.classList.remove('open');
  document.getElementById(`aus-fc-${key}`)?.classList.remove('open');
}

function clearAusFilterSingle(key) {
  _ausFilter.pending[key] = new Set();
  _ausFilter.applied[key] = new Set();
  document.getElementById(`aus-fd-${key}`)?.classList.remove('open');
  document.getElementById(`aus-fc-${key}`)?.classList.remove('open');
  _ausFilterSyncLabel(key);
  _ausFilterSyncClear();
  renderAusencias();
}

function clearAusFilters() {
  _ausFilter.applied.regional = new Set();
  _ausFilter.applied.central  = new Set();
  _ausFilter.applied.categoria = new Set();
  _ausFilter.applied.mat      = new Set();
  _ausFilter.pending.regional = new Set();
  _ausFilter.pending.central  = new Set();
  _ausFilter.pending.categoria = new Set();
  _ausFilter.pending.mat      = new Set();
  _ausFilter.ocultarZerados   = false;
  const btnZ = document.getElementById('aus-ft-ocultar-zerados');
  if (btnZ) btnZ.classList.remove('active');
  ['regional','central','categoria','mat'].forEach(k => _ausFilterSyncLabel(k));
  _ausFilterSyncClear();
  renderAusencias();
}

function ausQuickOntem() {
  const d = new Date();
  d.setHours(12, 0, 0, 0); // meio-dia para evitar problemas de fuso/DST
  d.setDate(d.getDate() - 1);
  if (typeof calSetRange === 'function') calSetRange('aus', localISODate(d), localISODate(d));
}

function ausQuickTercaAnterior() {
  const today = new Date();
  today.setHours(12, 0, 0, 0); // meio-dia para evitar problemas de DST
  const dow = today.getDay(); // 0=dom, 2=ter
  // Voltar até a última terça — se hoje já é terça, pega a terça da semana passada
  const daysBack = dow === 2 ? 7 : (dow > 2 ? dow - 2 : dow + 5);
  const terca = new Date(today);
  terca.setDate(today.getDate() - daysBack);
  if (typeof calSetRange === 'function') calSetRange('aus', localISODate(terca), localISODate(terca));
}

Object.assign(window, {
  toggleAusencias, renderAusencias, initAusencias,
  ausQuickOntem, ausQuickTercaAnterior,
  toggleAusFilter, filterAusOptions, applyAusFilter, cancelAusFilter, clearAusFilterSingle,
  clearAusFilters, _ausFilterCheck
});

function renderSAP() {
  const tb = document.getElementById('tb-sap');
  if (!tb) return;
  const data = pageSlice('sap');
  updatePageInfo('sap');
  renderSemCadastroModuloBox('sap');
  if (typeof renderSapSummary === 'function') renderSapSummary();

  if (!_lastFiltered.sap.length) {
    tb.innerHTML = '<tr><td colspan="17"><div class="empty-state"><i class="ti ti-database"></i><p>Nenhuma movimentação SAP importada.</p></div></td></tr>';
    atualizarBarraLote('sap');
    return;
  }

  const _sapDupKeys = getSapDuplicateKeys();

  tb.innerHTML = data.map((r, i) => {
    const neg = num(r.peso) < 0;
    const red = '#ef4444';
    const green = '#22c55e';
    const text = 'inherit';
    const rKey = getSapRecordKey(r);
    const isDupReal      = _sapDupKeys.real.has(rKey);
    const isDupCancelled = !isDupReal && _sapDupKeys.cancelled.has(rKey);
    const isFechPattern  = typeof isSapFechamentoPattern === 'function' && isSapFechamentoPattern(r);
    // Documento justificado no Inventário tem prioridade sobre o resultado
    // padrão de isSapExcluidoPorFechamento — mesma trava, só que aqui
    // precisamos saber o MOTIVO específico pra escolher o badge certo
    // (ver isSapDocJustificadoInventario, ui.js).
    const isFechTravadoInv = isFechPattern && typeof isSapDocJustificadoInventario === 'function' && isSapDocJustificadoInventario(r);
    const isFechExcluido = isFechPattern && typeof isSapExcluidoPorFechamento === 'function' && isSapExcluidoPorFechamento(r);
    const trClass = isDupReal ? ' class="sap-duplicata"' : isDupCancelled ? ' class="sap-duplicata-anulada"' : isFechPattern ? ' class="sap-fechamento"' : '';
    const trTitle = isDupReal ? ' title="Integração duplicada sem estorno correspondente"' : isDupCancelled ? ' title="Duplicata anulada por estorno"' : '';
    const _sapSemCad = !getCatKeyDoCadastro(r.materialOriginal);
    const fechBadgeHtml = isFechPattern
      ? (isFechTravadoInv
          ? '<span class="badge-fechamento badge-fechamento--inventario" title="Documento SAP preenchido em uma justificativa do Inventário — sempre desconsiderado do cálculo de variação. Para reverter, remova esse documento da lista Documento SAP naquela justificativa.">Justificado no Inventário</span>'
          : isFechExcluido
            ? '<span class="badge-fechamento" title="Ajuste de Fechamento Mensal — desconsiderado do cálculo de variação. Gerencie em Movimentações SAP → botão Fechamento.">Fechamento</span>'
            : '<span class="badge-fechamento badge-fechamento--incluido" title="Ajuste de Fechamento Mensal — reincluído manualmente no cálculo. Gerencie em Movimentações SAP → botão Fechamento.">Fechamento · incluído</span>')
      : '';
    return `
    <tr${trClass}${trTitle}>
      <td class="th-checkbox"><input type="checkbox" ${bulkSelected.sap.has(r) ? 'checked' : ''} onchange="toggleSelecaoRegistro('sap', ${i}, this.checked)"></td>
      <td class="td-mono">${r.fonte === 'manual' ? '<span class="badge-manual" title="Registro inserido manualmente"><i class="ti ti-pencil"></i></span>' : ''}${r.usuario || '—'}</td>
      <td class="td-mono" style="color:${neg ? red : green}">${r.movimento || '—'}${fechBadgeHtml}</td>
      <td class="td-muted">${r.ref || '—'}</td>
      <td class="td-mono">${r.pedido || '—'}</td>
      <td class="td-mono">${r.documento || '—'}</td>
      <td class="td-mono">${r.central || '—'}</td>
      <td class="td-muted">${r.deposito || '—'}</td>
      <td class="td-muted">${r.dtDoc || '—'}</td>
      <td class="td-muted">${r.dtLanc || '—'}</td>
      <td class="td-muted">${r.dtReg || '—'}</td>
      <td class="td-mono">${r.material || r.materialOriginal || '—'}${_sapSemCad ? ' ' + semCadastroBadgeHtml(r.materialOriginal) : ''}</td>
      <td class="td-mono" style="color:${neg ? red : green}">${num(r.peso).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      <td>${r.um || '—'}</td>
      <td class="td-mono" style="color:${neg ? red : text}">${money(r.custoUnit, 4)}</td>
      <td class="td-mono" style="color:#60a5fa">${money(r.valorTotal, 2)}</td>
      <td><button class="btn-icon danger" onclick="removerRegistro('sap', ${i})"><i class="ti ti-trash"></i></button></td>
    </tr>`;
  }).join('');
  makeResizable(tb.closest('table'));
  injectColFilterButtons(tb.closest('table'), 'sap');
  atualizarBarraLote('sap');
}

// ═══════════════════════════════════════════════════════════════════════
// EXPORTAR MOVIMENTAÇÕES SAP (.xlsx / .csv)
// Exporta exatamente o que está filtrado na tela — getFilteredData('sap')
// é a mesma fonte do render (busca, filtros de coluna e ordenação já
// aplicados), só que sem o recorte de página do pageSlice.
// ═══════════════════════════════════════════════════════════════════════
const SAP_EXPORT_COLS = [
  ['Usuário',        r => r.usuario || ''],
  ['Movimento',      r => r.movimento || ''],
  ['Ref.',           r => r.ref || ''],
  ['Pedido',         r => r.pedido || ''],
  ['Doc MIGO',       r => r.documento || ''],
  ['Central',        r => r.central || ''],
  ['Depósito',       r => r.deposito || ''],
  ['Dt. Doc.',       r => r.dtDoc || ''],
  ['Dt. Lançamento', r => r.dtLanc || ''],
  ['Dt. Registro',   r => r.dtReg || ''],
  ['Material',       r => r.material || r.materialOriginal || ''],
  ['Peso',           r => num(r.peso)],
  ['UM',             r => r.um || ''],
  ['Custo Unit.',    r => num(r.custoUnit)],
  ['Custo Total',    r => num(r.valorTotal)],
  ['Origem',         r => r.fonte === 'manual' ? 'Manual' : 'Importado']
];

function _sapExportRows() {
  // _lastFiltered.sap é o resultado já resolvido pelo render (mesmo atalho
  // do renderSapSummary, ui.js) — evita refazer filtro+sort em bases grandes.
  const data = _lastFiltered.sap || getFilteredData('sap');
  if (!data.length) { toast('Nenhum registro filtrado para exportar', 'error'); return null; }
  return data.map(r => Object.fromEntries(SAP_EXPORT_COLS.map(([h, get]) => [h, get(r)])));
}

function _sapExportFilename(ext) {
  return `movimentacoes_sap_${new Date().toISOString().slice(0, 10)}.${ext}`;
}

function toggleSapExportMenu() {
  const dd   = document.getElementById('sap-export-dropdown');
  const chev = document.getElementById('sap-export-chev');
  const open = dd?.classList.toggle('open');
  chev?.classList.toggle('open', !!open);
}

function _closeSapExportMenu() {
  document.getElementById('sap-export-dropdown')?.classList.remove('open');
  document.getElementById('sap-export-chev')?.classList.remove('open');
}

function exportarSapExcel() {
  _closeSapExportMenu();
  if (typeof XLSX === 'undefined') { toast('Biblioteca XLSX não carregada.', 'error'); return; }
  const rows = _sapExportRows();
  if (!rows) return;
  const ws = XLSX.utils.json_to_sheet(rows, { header: SAP_EXPORT_COLS.map(c => c[0]) });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Movimentacoes SAP');
  XLSX.writeFile(wb, _sapExportFilename('xlsx'));
  toast(`${rows.length} registro(s) exportado(s)`);
}

// CSV em padrão pt-BR: separador ";", decimal com vírgula e BOM UTF-8,
// pra abrir direto no Excel brasileiro sem passar pelo assistente de texto.
function _sapCsvCell(v) {
  const s = typeof v === 'number'
    ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : String(v ?? '');
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportarSapCsv() {
  _closeSapExportMenu();
  const rows = _sapExportRows();
  if (!rows) return;
  const headers = SAP_EXPORT_COLS.map(c => c[0]);
  const csv = '\ufeff' + [
    headers.join(';'),
    ...rows.map(r => headers.map(h => _sapCsvCell(r[h])).join(';'))
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = _sapExportFilename('csv');
  a.click();
  URL.revokeObjectURL(url);
  toast(`${rows.length} registro(s) exportado(s)`);
}

// Fecha ao clicar fora (mesmo padrão do dg-month-dropdown, acima)
document.addEventListener('click', e => {
  const wrap = document.getElementById('sap-export-wrap');
  const dd   = document.getElementById('sap-export-dropdown');
  if (wrap && dd?.classList.contains('open') && !wrap.contains(e.target)) _closeSapExportMenu();
});

Object.assign(window, { toggleSapExportMenu, exportarSapExcel, exportarSapCsv });

// Índice Cód SAP -> Grupo SAP (materiais.codSap -> materiais.alias),
// cacheado igual ao padrão de getTransferPairIndex (ui.js): versão pelo
// tamanho de state.materiais, recalcula só quando o cadastro muda.
let _grupoSapPorCodigoCache = null;
let _grupoSapPorCodigoCacheVersion = -1;
function getGrupoSapPorCodigoIndex() {
  const version = (state.materiais || []).length;
  if (_grupoSapPorCodigoCache && _grupoSapPorCodigoCacheVersion === version) return _grupoSapPorCodigoCache;
  const idx = new Map();
  (state.materiais || []).forEach(m => {
    const cod = normalizarCodSap(m.codSap);
    if (cod && !idx.has(cod)) idx.set(cod, m.alias);
  });
  _grupoSapPorCodigoCache = idx;
  _grupoSapPorCodigoCacheVersion = version;
  return idx;
}

// O export SAP (MB52-like) chama a coluna de código de "Material" — daqui
// vem r.material, que na verdade é o Cód SAP (ver comentário em
// processImportedRows). Resolve o Grupo SAP de verdade batendo esse código
// contra materiais.codSap (Configurações → Materiais). Usado tanto no
// render da coluna quanto no filtro de coluna (colFilterMeta.custosSap,
// ui.js) e no botão "Sem Cadastro" (toggleFiltroCustosSapSemCadastro).
function _custosSapResolveMaterial(r) {
  const codigo = normalizarCodSap(r?.material);
  if (!codigo) return '';
  return getGrupoSapPorCodigoIndex().get(codigo) || 'SEM CADASTRO';
}

// Opções de <select> de Material por Cód SAP, formato "código — grupo" —
// mesma fonte (getGrupoSapPorCodigoIndex) e mesmo formato usados em
// _custosSapManualPopularSelects (import.js, aba Custo SAP do modal-manual)
// e na edição em massa (_addCustosSapLoteEditRow, abaixo), pra manter as
// duas telas sempre em sincronia com o cadastro atual.
function _custosSapMaterialOptionsHtml(placeholder) {
  const porCodigo = [...getGrupoSapPorCodigoIndex().entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true }));
  return `<option value="">${escapeHtml(placeholder)}</option>`
    + porCodigo.map(([cod, alias]) => `<option value="${escapeHtml(cod)}">${escapeHtml(cod)} — ${escapeHtml(alias)}</option>`).join('');
}

// Botão "Sem Cadastro" do toolbar — alterna o filtro da coluna Material
// (índice 1 — índice 0 é a coluna de checkbox da seleção em massa, ver
// colFilterMeta.custosSap acima) pra mostrar só os códigos sem
// correspondência no cadastro, reaproveitando o mesmo mecanismo do filtro
// de coluna (ui.js).
function toggleFiltroCustosSapSemCadastro(btn) {
  ensureColFilters('custosSap');
  const atual = colFilters.custosSap[1];
  const jaAtivo = atual && atual.size === 1 && atual.has('SEM CADASTRO');
  colFilters.custosSap[1] = jaAtivo ? new Set() : new Set(['SEM CADASTRO']);
  _invalidateColFilterPassCache('custosSap');
  resetPageForModule('custosSap');
  renderCustosSap();
  updateAllColFilterIcons('custosSap');
  if (btn) btn.classList.toggle('btn-primary', !jaAtivo);
}

// Preço de referência por material (mediana de custo > 0 entre TODOS os
// registros daquele material, todas as centrais/meses) — usado só pra
// avisar "isso foge do padrão", sem tentar explicar a causa (estoque
// final muito baixo distorce o Preço Médio Móvel do SAP — valorTotal/
// estoqueTotal —, mas não é a única causa possível de um valor errado;
// decisão do Hugo: comparar contra o padrão do material, sem modelar o
// motivo). Agrupa por normalizarCodSap(r.material), mesma chave de
// buildCustosSapIndex (normalize.js) — "material" aqui já é o Cód SAP,
// não o nome (ver _custosSapResolveMaterial, acima).
const CUSTOS_SAP_OUTLIER_MIN_AMOSTRAS = 4; // precisa de pelo menos isso pra confiar na mediana
const CUSTOS_SAP_OUTLIER_LIMITE = 3;       // custo > 3x a mediana do material = alerta
function _custosSapOutlierInfo(records) {
  const porMat = new Map(); // codNorm -> [custos válidos]
  records.forEach(r => {
    const c = num(r.custo);
    if (c <= 0) return;
    const cod = normalizarCodSap(r.material);
    if (!porMat.has(cod)) porMat.set(cod, []);
    porMat.get(cod).push(c);
  });
  const medianas = new Map();
  porMat.forEach((custos, cod) => {
    if (custos.length < CUSTOS_SAP_OUTLIER_MIN_AMOSTRAS) return;
    const ord = [...custos].sort((a, b) => a - b);
    const mid = Math.floor(ord.length / 2);
    medianas.set(cod, ord.length % 2 ? ord[mid] : (ord[mid - 1] + ord[mid]) / 2);
  });
  return medianas; // cod -> mediana (só materiais com amostra suficiente)
}

function renderCustosSap() {
  const tb = document.getElementById('tb-custos-sap');
  if (!tb) return;

  const data = getFilteredData('custosSap');
  _lastFiltered.custosSap = data; // cache pra toggleSelecaoCustosSap resolver por índice sem re-filtrar/re-ordenar a cada clique (mesmo padrão de _lastFiltered, ui.js)
  const totalPages = Math.max(1, Math.ceil(data.length / PAGE_SIZE));
  if (currentPageCustosSap >= totalPages) currentPageCustosSap = totalPages - 1;
  if (currentPageCustosSap < 0) currentPageCustosSap = 0;

  const pageData = data.slice(currentPageCustosSap * PAGE_SIZE, (currentPageCustosSap + 1) * PAGE_SIZE);
  updatePageInfo('custosSap');

  const centrais = new Set(data.map(r => r.central).filter(Boolean));
  const materiais = new Set(data.map(r => r.material).filter(Boolean));
  const estoqueTotal = data.reduce((a, b) => a + num(b.estoqueTotal), 0);
  const valorTotal = data.reduce((a, b) => a + num(b.valorTotal), 0);
  const custoMedio = data.length ? data.reduce((a, b) => a + num(b.custo), 0) / data.length : 0;

  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  set('cs-centrais', centrais.size);
  set('cs-materiais', materiais.size);
  set('cs-estoque', estoqueTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  set('cs-valor', money(valorTotal));
  set('cs-custo', money(custoMedio));

  const btnSemCad = document.getElementById('btn-custos-sap-sem-cadastro');
  if (btnSemCad) {
    const filtroAtivo = colFilters.custosSap?.[1];
    btnSemCad.classList.toggle('btn-primary', !!(filtroAtivo && filtroAtivo.size === 1 && filtroAtivo.has('SEM CADASTRO')));
  }

  if (!data.length) {
    tb.innerHTML = '<tr><td colspan="10"><div class="empty-state"><i class="ti ti-chart-bar"></i><p>Nenhum registro de Custos SAP importado.</p></div></td></tr>';
    atualizarBarraLoteCustosSap();
    return;
  }

  const _medianas = _custosSapOutlierInfo(state.custosSap);

  tb.innerHTML = pageData.map((r, i) => {
    const grupoSap = _custosSapResolveMaterial(r);
    const materialCellHtml = grupoSap === 'SEM CADASTRO'
      ? '<span class="badge badge-red"><i class="ti ti-alert-triangle" style="font-size:10px"></i> SEM CADASTRO</span>'
      : (grupoSap ? escapeHtml(grupoSap) : '—');
    const mediana = _medianas.get(normalizarCodSap(r.material));
    const isOutlier = mediana && num(r.custo) > mediana * CUSTOS_SAP_OUTLIER_LIMITE;
    const custoOutlierBadge = isOutlier
      ? `<span class="badge badge-amber" style="margin-left:4px" title="Custo muito acima do padrão desse material (mediana entre outras centrais/meses: ${money(mediana, 4)}/kg) — considere revisar"><i class="ti ti-alert-triangle" style="font-size:10px"></i></span>`
      : '';
    // ponytail: "sem custo" é inferido de custo === 0 em vez de um campo
    // próprio no registro — evita migração na tabela custos_sap do Supabase
    // (_custosSapToDbRow tem lista fixa de colunas). Teto: um custo
    // legitimamente zerado também aparece marcado — o que, na prática, também
    // merece revisão. Upgrade: coluna sem_custo no banco, se um dia precisar
    // distinguir "não veio na MBEWH" de "veio zerado".
    const semCustoBadge = num(r.custo) === 0
      ? `<span class="badge badge-red" style="margin-left:4px" title="Sem custo correspondente na MBEWH para esta central/material/período — o valor total fica zerado até importar uma MBEWH que cubra este par ou cadastrar o custo manualmente"><i class="ti ti-alert-triangle" style="font-size:10px"></i> SEM CUSTO</span>`
      : '';
    const absIndex = currentPageCustosSap * PAGE_SIZE + i;
    const isAdmin = window.currentUser?.role === 'admin';
    return `
    <tr>
      <td class="th-checkbox">${isAdmin ? `<input type="checkbox" ${bulkSelected.custosSap.has(r) ? 'checked' : ''} onchange="toggleSelecaoCustosSap(${absIndex}, this.checked)">` : ''}</td>
      <td class="td-mono">${r.fonte === 'manual' ? '<span class="badge-manual" title="Registro inserido manualmente"><i class="ti ti-pencil"></i></span>' : ''}${materialCellHtml}</td>
      <td class="td-mono">${r.material || '—'}</td>
      <td class="td-mono">${r.central || '—'}</td>
      <td class="td-mono">${r.ano || '—'}</td>
      <td class="td-mono">${r.mes || '—'}</td>
      <td class="td-mono" style="color:var(--teal)">${num(r.estoqueTotal).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      <td class="td-mono" style="color:#f59e0b">${money(r.valorTotal)}</td>
      <td class="td-mono">${money(r.custo, 4)}${custoOutlierBadge}${semCustoBadge}</td>
      <td>${isAdmin ? `<button class="btn-icon" onclick="editarCustosSap(${absIndex})" title="Editar"><i class="ti ti-pencil"></i></button><button class="btn-icon danger" onclick="excluirCustosSap(${absIndex})"><i class="ti ti-trash"></i></button>` : ''}</td>
    </tr>`;
  }).join('');
  makeResizable(tb.closest('table'));
  injectColFilterButtons(tb.closest('table'), 'custosSap');
  atualizarBarraLoteCustosSap();
}

// ── Seleção em massa (Custos SAP) ────────────────────────────────────────
// Mesmo padrão de bulkSelected/toggleSelecaoRegistro/excluirSelecionados
// (Entradas/Saídas/Lançamentos/SAP, acima), mas dedicado: Custos SAP pagina
// por currentPageCustosSap (não pages[module]) e as ações em massa são
// admin-only (RLS restringe INSERT/UPDATE/DELETE de custos_sap a
// is_admin(), ver auth.js) — os checkboxes só renderizam pro admin
// (renderCustosSap, acima) e cada ação revalida a role por segurança em
// profundidade (mesmo padrão de excluirCustosSap/editarCustosSap, import.js).
function toggleSelecaoCustosSap(absIndex, checked) {
  const r = (_lastFiltered.custosSap || [])[absIndex];
  if (!r) return;
  if (checked) bulkSelected.custosSap.add(r);
  else bulkSelected.custosSap.delete(r);
  atualizarBarraLoteCustosSap();
}

function toggleSelecionarTudoPaginaCustosSap(checked) {
  const pagina = (_lastFiltered.custosSap || []).slice(currentPageCustosSap * PAGE_SIZE, (currentPageCustosSap + 1) * PAGE_SIZE);
  pagina.forEach(r => checked ? bulkSelected.custosSap.add(r) : bulkSelected.custosSap.delete(r));
  renderCustosSap();
}

function selecionarTodosFiltradosCustosSap() {
  getFilteredData('custosSap').forEach(r => bulkSelected.custosSap.add(r));
  renderCustosSap();
  toast(`${bulkSelected.custosSap.size.toLocaleString('pt-BR')} registro(s) selecionado(s).`);
}

function limparSelecaoLoteCustosSap() {
  bulkSelected.custosSap.clear();
  renderCustosSap();
}

function atualizarBarraLoteCustosSap() {
  const bar = document.getElementById('lote-bar-custosSap');
  const countEl = document.getElementById('lote-count-custosSap');
  const n = bulkSelected.custosSap.size;
  if (bar) bar.style.display = n > 0 ? 'flex' : 'none';
  if (countEl) countEl.innerHTML = `<i class="ti ti-checks"></i> ${n === 1 ? '1 registro selecionado' : n.toLocaleString('pt-BR') + ' registros selecionados'}`;

  const todos = _lastFiltered.custosSap || [];
  const pagina = todos.slice(currentPageCustosSap * PAGE_SIZE, (currentPageCustosSap + 1) * PAGE_SIZE);
  const todosMarcados = pagina.length > 0 && pagina.every(r => bulkSelected.custosSap.has(r));

  const chkAll = document.getElementById('chk-all-custosSap');
  if (chkAll) {
    chkAll.checked = todosMarcados;
    chkAll.indeterminate = !todosMarcados && pagina.some(r => bulkSelected.custosSap.has(r));
  }

  const banner = document.getElementById('selectall-banner-custosSap');
  if (banner) {
    const mostrar = todosMarcados && n < todos.length;
    banner.style.display = mostrar ? 'flex' : 'none';
    if (mostrar) {
      banner.innerHTML = `<span><i class="ti ti-info-circle"></i> Todos os ${pagina.length} registros desta página estão selecionados.</span> <button type="button" class="fechmgr-selectall-link" onclick="selecionarTodosFiltradosCustosSap()">Selecionar todos os ${todos.length.toLocaleString('pt-BR')} registros do filtro atual</button>`;
    }
  }
}

function excluirSelecionadosCustosSap() {
  if (window.currentUser?.role !== 'admin') { toast('Só o administrador pode excluir Custos SAP', 'error'); return; }
  let selecionados = [...bulkSelected.custosSap];
  if (!selecionados.length) return;
  const _trava = periodoSepararFechados('custosSap', selecionados);
  if (_trava.bloqueados.length) {
    _trava.bloqueados.forEach(r => bulkSelected.custosSap.delete(r));
    selecionados = _trava.livres;
    periodoAvisarFechado(`excluir ${_trava.bloqueados.length} registro(s) de Custos SAP — foram ignorados`, _trava.meses);
    if (!selecionados.length) { renderCustosSap(); return; }
  }

  confirmarDestrutivo({
    title: 'Confirmar exclusão em massa',
    sub: 'Custos SAP',
    body: `Você está prestes a excluir definitivamente <strong>${selecionados.length.toLocaleString('pt-BR')}</strong> registro(s) de Custos SAP, aqui e na nuvem. Esta ação não pode ser desfeita.`,
    confirmLabel: 'Excluir em massa',
    requireConsent: true,
    consentLabel: `Entendo que isso exclui ${selecionados.length.toLocaleString('pt-BR')} registro(s) permanentemente.`,
    onConfirm: () => {
      const selSet = bulkSelected.custosSap;
      state.custosSap = state.custosSap.filter(r => !selSet.has(r));
      persist({ semSap: true, semMeses: true });

      // Todo registro de Custos SAP sincroniza, manual ou importado (ver
      // _custosSapSyncUpsert acima) — sem o filtro por importId/editado que
      // excluirSelecionados aplica pros outros 4 módulos.
      const ids = selecionados.filter(r => r.id).map(r => r.id);
      if (typeof _custosSapSyncDeleteBatch === 'function') _custosSapSyncDeleteBatch(ids);

      bulkSelected.custosSap.clear();
      renderCustosSap();
      updateDashboard();
      toast(`${selecionados.length.toLocaleString('pt-BR')} registro(s) excluído(s) com sucesso`);
    },
  });
}

// ── Edição em massa (Custos SAP) — uma linha por registro ────────────────
// Mesmo padrão da Edição em massa de Materiais (Configurações →
// abrirEdicaoMateriaisEmLote/salvarMateriaisIndividual, config.js): abre uma
// LINHA por registro selecionado, já preenchida com os valores reais dele
// (mesmos campos da edição individual — editarCustosSap/modal-manual, aba
// Custo SAP), edita linha a linha e salva tudo de uma vez. Material é
// editável como select por Cód SAP (mesmas opções "código — grupo" do
// modal-manual, ver _custosSapMaterialOptionsHtml) — pedido do Hugo (17/09)
// pra corrigir em lote registros importados com o código errado (ex.: caiu
// em "SEM CADASTRO").
function abrirEdicaoLoteCustosSap() {
  if (window.currentUser?.role !== 'admin') { toast('Só o administrador pode editar Custos SAP', 'error'); return; }
  const selecionados = [...bulkSelected.custosSap];
  if (!selecionados.length) return;

  const subEl = document.getElementById('csle-sub');
  if (subEl) subEl.textContent = `${selecionados.length.toLocaleString('pt-BR')} registro(s) selecionado(s) — ajuste linha a linha e salve tudo de uma vez`;
  const container = document.getElementById('csle-rows');
  if (container) {
    container.innerHTML = '';
    selecionados.forEach(rec => _addCustosSapLoteEditRow(rec));
  }
  const errEl = document.getElementById('csle-error');
  if (errEl) errEl.style.display = 'none';
  openModal('modal-custos-sap-lote-edit');
}

function _addCustosSapLoteEditRow(rec) {
  const container = document.getElementById('csle-rows');
  if (!container) return;
  const row = document.createElement('div');
  row.className = 'reg-individual-row reg-row-custos-sap';
  row.dataset.recId = rec.id;
  // Rótulos de cada campo (Material/Central/Ano-Mês/...) não repetem aqui —
  // aparecem uma vez só no cabeçalho .reg-row-head acima da lista. No
  // mobile o cabeçalho some e data-label reaparece como rótulo por campo
  // (ver @media 720px, modules.css).
  row.innerHTML = `
    <div class="form-group" data-label="Material">
      <div style="display:flex; gap:6px">
        <select class="form-select" data-field="material" style="flex:1; min-width:0">${_custosSapMaterialOptionsHtml('Selecione')}</select>
        <button type="button" class="btn-icon" title="Copiar este material para todas as outras linhas" onclick="_custosSapLoteEditReplicarMaterial(this)"><i class="ti ti-copy"></i></button>
      </div>
    </div>
    <div class="form-group" data-label="Central">
      <select class="form-select" data-field="central">${_buildCentralOptionsHtml('Selecione')}</select>
    </div>
    <div class="form-group" data-label="Ano / Mês">
      <input type="month" class="form-input" data-field="data">
    </div>
    <div class="form-group" data-label="Estoque Total">
      <input type="number" class="form-input" data-field="estoqueTotal" oninput="_custosSapLoteEditRecalcTotal(this)">
    </div>
    <div class="form-group" data-label="Valor Total">
      <input type="number" class="form-input" data-field="valorTotal" placeholder="calculado" disabled>
    </div>
    <div class="form-group" data-label="Custo">
      <input type="number" class="form-input" data-field="custo" oninput="_custosSapLoteEditRecalcTotal(this)">
    </div>
    <div class="reg-row-remove" title="Remover esta linha da edição (não exclui o registro)" onclick="this.closest('.reg-individual-row').remove()"><i class="ti ti-x"></i></div>
  `;
  container.appendChild(row);
  row.querySelector('[data-field="material"]').value = normalizarCodSap(rec.material);
  row.querySelector('[data-field="central"]').value = rec.central || '';
  row.querySelector('[data-field="data"]').value = (rec.ano && rec.mes) ? `${rec.ano}-${String(rec.mes).padStart(2, '0')}` : '';
  row.querySelector('[data-field="estoqueTotal"]').value = rec.estoqueTotal ?? '';
  row.querySelector('[data-field="valorTotal"]').value = rec.valorTotal ?? '';
  row.querySelector('[data-field="custo"]').value = rec.custo ?? '';
}

// Botão "copiar" ao lado do select de Material (ver _addCustosSapLoteEditRow
// acima) — pedido do Hugo (17/09) pra não precisar escolher o mesmo
// material manualmente em cada uma das N linhas quando o lote inteiro é do
// mesmo material (ex.: 17 registros de CIMENTO importados com código
// errado). Mesma ideia do ícone de replicar do lote de Justificativas do
// Inventário (_invLoteReplicar, inventario.js), mas aqui SOBRESCREVE as
// outras linhas em vez de só preencher as vazias — o material aqui nunca
// fica vazio de verdade (sempre carrega o código atual do registro, mesmo
// que sem cadastro), então "só preencher vazio" nunca copiaria nada.
function _custosSapLoteEditReplicarMaterial(btn) {
  const rowOrigem = btn.closest('.reg-individual-row');
  const valor = rowOrigem?.querySelector('[data-field="material"]')?.value || '';
  if (!valor) { toast('Selecione um material antes de replicar.', 'error'); return; }
  let aplicados = 0;
  document.querySelectorAll('#csle-rows .reg-individual-row').forEach(row => {
    if (row === rowOrigem) return;
    const sel = row.querySelector('[data-field="material"]');
    if (sel && sel.value !== valor) { sel.value = valor; aplicados++; }
  });
  toast(aplicados > 0 ? `Material copiado para ${aplicados} linha(s).` : 'Todas as outras linhas já tinham esse material.', aplicados > 0 ? 'success' : 'error');
}

// Mesmo cálculo automático da edição individual (_modalAutoCalcTotal,
// import.js), mas escopado à linha (várias linhas abertas ao mesmo tempo
// no mesmo modal, cada uma com seu próprio Estoque/Custo/Total).
function _custosSapLoteEditRecalcTotal(inputEl) {
  const row = inputEl.closest('.reg-individual-row');
  if (!row) return;
  const estoque = num(row.querySelector('[data-field="estoqueTotal"]')?.value);
  const custo = num(row.querySelector('[data-field="custo"]')?.value);
  if (estoque && custo) {
    const totalEl = row.querySelector('[data-field="valorTotal"]');
    if (totalEl) totalEl.value = (estoque * custo).toFixed(2);
  }
}

function aplicarEdicaoLoteCustosSap(btn) {
  if (window.currentUser?.role !== 'admin') { toast('Só o administrador pode editar Custos SAP', 'error'); return; }
  const errEl = document.getElementById('csle-error');
  if (errEl) errEl.style.display = 'none';

  const rows = [...document.querySelectorAll('#csle-rows .reg-individual-row')];
  if (!rows.length) {
    if (errEl) { errEl.textContent = 'Nenhuma linha para salvar — todas foram removidas da edição.'; errEl.style.display = 'block'; }
    return;
  }

  const patches = [];
  for (const row of rows) {
    const rec = state.custosSap.find(r => r.id === row.dataset.recId);
    if (!rec) continue; // registro pode ter sido excluído por outra aba/usuário nesse meio-tempo
    const material = row.querySelector('[data-field="material"]')?.value.trim() || '';
    const central = row.querySelector('[data-field="central"]')?.value.trim() || '';
    const [ano, mesComZero] = (row.querySelector('[data-field="data"]')?.value || '').split('-');
    const mes = mesComZero ? String(Number(mesComZero)) : '';
    const custoStr = row.querySelector('[data-field="custo"]')?.value || '';
    if (!material || !central || !ano || !mes || !num(custoStr)) {
      if (errEl) { errEl.textContent = `Preencha Material, Central, Ano/Mês e Custo em todas as linhas (falta em "${rec.central || rec.material}").`; errEl.style.display = 'block'; }
      return;
    }
    patches.push({
      rec, material, central,
      ano, mes,
      estoqueTotal: num(row.querySelector('[data-field="estoqueTotal"]')?.value),
      valorTotal: num(row.querySelector('[data-field="valorTotal"]')?.value),
      custo: num(custoStr),
    });
  }
  if (!patches.length) return;

  closeModal('modal-custos-sap-lote-edit');

  confirmarDestrutivo({
    title: 'Confirmar edição em massa',
    sub: 'Custos SAP',
    body: `Você está prestes a atualizar <strong>${patches.length.toLocaleString('pt-BR')}</strong> registro(s) de Custos SAP com os valores informados nas linhas. Esta ação não pode ser desfeita.`,
    confirmLabel: 'Salvar Alterações',
    requireConsent: true,
    consentLabel: `Entendo que isso altera ${patches.length.toLocaleString('pt-BR')} registro(s) permanentemente.`,
    onConfirm: () => {
      patches.forEach(({ rec, material, central, ano, mes, estoqueTotal, valorTotal, custo }) => {
        // Mesmo selo de "corrigido à mão" da edição individual
        // (_atualizarRegistroCustosSap, import.js) — uma vez editado, deixa
        // de ser só um dado de importação, mesmo que a origem original não
        // fosse manual.
        rec.fonte = 'manual';
        rec.materialOriginal = material;
        rec.material = normalizarMaterial(material);
        rec.centralOriginal = central;
        rec.central = normalizarCentral(central);
        rec.ano = ano;
        rec.mes = mes;
        rec.estoqueTotal = estoqueTotal;
        rec.valorTotal = valorTotal;
        rec.custo = custo;
      });
      persist({ semSap: true, semMeses: true });
      if (typeof _custosSapSyncUpsertBatch === 'function') _custosSapSyncUpsertBatch(patches.map(p => p.rec));
      bulkSelected.custosSap.clear();
      renderCustosSap();
      updateDashboard();
      toast(`${patches.length.toLocaleString('pt-BR')} registro(s) atualizado(s) com sucesso`);
    },
  });
}

function renderConfigs() {
  if (typeof shortcutsRender === 'function') shortcutsRender();
  const tb = document.getElementById('tb-configs');
  if (!tb) return;
  const { data, pageData } = getListPageData('configs');
  updateListPageInfo('configs');
  if (!data.length) {
    tb.innerHTML = '<tr><td colspan="5"><div class="empty-state"><i class="ti ti-adjustments"></i><p>Nenhuma configuração personalizada.</p></div></td></tr>';
    return;
  }
  tb.innerHTML = pageData.map((c, i) => `
    <tr>
      <td class="td-mono">${c.key}</td>
      <td>${c.value}</td>
      <td class="td-muted">${c.desc || '—'}</td>
      <td class="td-muted">${c.created || '—'}</td>
      <td><button class="btn-icon danger" onclick="removerConfig(${listPages.configs * PAGE_SIZE + i})"><i class="ti ti-trash"></i></button></td>
    </tr>
  `).join('');
  const _tbl_configs = document.getElementById('tb-configs')?.closest('table');
  if (_tbl_configs) injectColFilterButtons(_tbl_configs, 'configs');
  updateImportPrereqUI();
}

function updateParamGerais() {
  // centrais_ativas — unique centrals from SAP module
  const centraisSap = new Set(state.sap.map(r => r.central).filter(Boolean));
  const cfgCentrais = document.getElementById('cfg-centrais');
  if (cfgCentrais) {
    const count = centraisSap.size;
    cfgCentrais.textContent = count > 0 ? count : '—';
    cfgCentrais.style.color = count > 0 ? 'var(--accent)' : '';
    cfgCentrais.title = count > 0 ? [...centraisSap].sort().join(', ') : '';
  }

  // responsavel_padrao — load from configs state
  const respInput = document.getElementById('cfg-resp-input');
  if (respInput) {
    const saved = (state.configs.find(c => c.key === '__responsavel_padrao__') || {}).value || '';
    respInput.value = saved;
  }
}

function saveResponsavel(value) {
  const trimmed = value.trim();
  const existing = state.configs.findIndex(c => c.key === '__responsavel_padrao__');
  const rec = { key: '__responsavel_padrao__', value: trimmed, desc: 'Analista responsável padrão', created: new Date().toLocaleDateString('pt-BR') };
  if (existing >= 0) state.configs[existing] = rec;
  else state.configs.unshift(rec);
  persist({ semSap: true, semMeses: true });
  updateImportPrereqUI();
  if (typeof _configsSyncUpsert === 'function') _configsSyncUpsert(rec);
}

// ═══════════════════════════════════════════════════════════
// INDICADOR DE PENDÊNCIAS DE PADRONIZAÇÃO — Configurações
// ═══════════════════════════════════════════════════════════
// Preenche #pend-centrais-box e #pend-materiais-box (logo acima de cada
// tabela de cadastro) com um botão pulsante que abre um modal sob demanda
// com o resultado de getPendenciasPadronizacao() (normalize.js). Chamado
// ao final de renderFiliais()/renderMateriais(), então se atualiza
// sozinho sempre que essas tabelas são redesenhadas — cadastro novo,
// exclusão, importação em lote, "Atualizar Cadastros" etc. — sem precisar
// espalhar chamadas extras pelo código.
function _pendPadrItemMaterialHtml(item) {
  const semCategoria = item.motivo === 'sem_categoria';
  const motivoLabel  = semCategoria ? 'sem categoria' : 'não cadastrado';
  const info = semCategoria
    ? `<span class="pend-padr-info">→ já padronizado como "${escapeHtml(item.aliasPadronizado)}"</span>`
    : '';
  return `
    <div class="pend-padr-item">
      <div class="pend-padr-main">
        <span class="pend-padr-nome" title="${escapeHtml(item.nome)}">${escapeHtml(item.nome)}</span>
        <span class="pend-padr-motivo pend-padr-motivo-${item.motivo}">${motivoLabel}</span>
        ${info}
      </div>
      <span class="pend-padr-count">${item.count} registro(s)</span>
      <button class="btn-icon pend-padr-add" type="button" title="${semCategoria ? 'Completar categoria no cadastro' : 'Cadastrar agora'}"
        data-tipo="material" data-motivo="${item.motivo}"
        data-nome="${escapeHtml(item.nome)}"
        data-origem="${escapeHtml(item.origemCadastro || item.nome)}"
        data-alias="${escapeHtml(item.aliasPadronizado || '')}">
        <i class="ti ${semCategoria ? 'ti-edit' : 'ti-plus'}"></i>
      </button>
    </div>`;
}

function _pendPadrItemCentralHtml(item) {
  return `
    <div class="pend-padr-item">
      <div class="pend-padr-main">
        <span class="pend-padr-nome" title="${escapeHtml(item.nome)}">${escapeHtml(item.nome)}</span>
        <span class="pend-padr-motivo pend-padr-motivo-nao_cadastrado">não cadastrada</span>
      </div>
      <span class="pend-padr-count">${item.count} registro(s)</span>
      <button class="btn-icon pend-padr-add" type="button" title="Cadastrar agora"
        data-tipo="central" data-motivo="nao_cadastrado" data-nome="${escapeHtml(item.nome)}">
        <i class="ti ti-plus"></i>
      </button>
    </div>`;
}

// Foca o textarea de cadastro em lote com o cursor no final do texto
// pré-preenchido, pra o analista só completar o que falta.
function _pendPadronizacaoFocarFinal(id) {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el) { el.focus(); el.selectionStart = el.selectionEnd = el.value.length; }
  }, 50);
}

// Ação do botão "cadastrar/completar" de cada item pendente:
//   - central / material não cadastrado → abre o modal já com "NOME = "
//     pronto pro analista completar o alias (e a categoria, se material).
//   - material sem categoria → usa origem/alias EXATOS do cadastro já
//     existente ("ORIGEM = ALIAS = "), pra reimportar como UPDATE
//     (upsertMateriais casa por origem+alias) em vez de criar duplicata.
function _pendPadronizacaoAbrirCadastro(btn) {
  const { tipo, motivo, nome, origem, alias } = btn.dataset;
  document.getElementById('alert-modal-pend-material')?.remove();
  document.getElementById('alert-modal-pend-central')?.remove();
  if (tipo === 'central') {
    abrirCadastroFilialIndividual({ origem: nome, focus: 'alias' });
    return;
  }
  if (motivo === 'sem_categoria') {
    // Origem/alias exatos do cadastro já existente — o analista só precisa
    // completar a categoria (upsertMateriais casa por origem+alias, então
    // isso atualiza o registro em vez de criar duplicata).
    abrirCadastroMaterialIndividual({ origem, alias, focus: 'categoria' });
  } else {
    abrirCadastroMaterialIndividual({ origem: nome, focus: 'alias' });
  }
}

document.addEventListener('click', e => {
  const btn = e.target.closest('.pend-padr-add');
  if (btn) _pendPadronizacaoAbrirCadastro(btn);
});

// Abre o modal com a lista completa de pendências (material ou central) —
// scroll interno, sem paginação "ver mais".
function _pendPadronizacaoAbrirModal(tipo) {
  const modalId = `alert-modal-pend-${tipo}`;
  document.getElementById(modalId)?.remove();
  if (typeof getPendenciasPadronizacao !== 'function') return;

  const { materiais, centrais } = getPendenciasPadronizacao();
  const isMaterial = tipo === 'material';
  const lista   = isMaterial ? materiais : centrais;
  const itemFn  = isMaterial ? _pendPadrItemMaterialHtml : _pendPadrItemCentralHtml;
  const singular = isMaterial ? 'material' : 'central';
  const plural   = isMaterial ? 'materiais' : 'centrais';
  const fontes   = isMaterial ? 'Entradas/Saídas/Lançamentos/SAP' : 'Entradas/Saídas/Lançamentos/SAP/Custos SAP';
  const criterio = isMaterial ? 'sem cadastro ou cadastrado sem categoria' : 'sem cadastro';
  if (!lista.length) return;

  const total = lista.length;
  const overlay = document.createElement('div');
  overlay.id = modalId;
  overlay.className = 'alert-modal-overlay';
  const _escPendPadr = (e) => {
    if (!document.body.contains(overlay)) { document.removeEventListener('keydown', _escPendPadr); return; }
    if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _escPendPadr); }
  };
  document.addEventListener('keydown', _escPendPadr);
  overlay.innerHTML = `
    <div class="alert-modal-card">
      <div class="alert-modal-header">
        <div>
          <div class="alert-modal-title is-amber"><i class="ti ti-alert-triangle"></i> Há ${plural} pendentes de padronização</div>
          <div class="alert-modal-sub">${total} ${total === 1 ? singular : plural} vist${isMaterial ? (total === 1 ? 'o' : 'os') : (total === 1 ? 'a' : 'as')} em ${fontes}, ${criterio}</div>
        </div>
        <div style="display:flex; align-items:center; gap:8px">
          <button type="button" class="btn btn-sm" onclick="_pendPadronizacaoCadastrarTodos('${tipo}')">
            <i class="ti ti-list-check"></i> Cadastrar Todos
          </button>
          <button class="alert-modal-close" onclick="document.getElementById('${modalId}').remove()"><i class="ti ti-x"></i></button>
        </div>
      </div>
      <div class="alert-modal-body"><div class="pend-padr-list">${lista.map(itemFn).join('')}</div></div>
    </div>`;
  document.body.appendChild(overlay);
}
window._pendPadronizacaoAbrirModal = _pendPadronizacaoAbrirModal;

// Ação do botão "Cadastrar Todos" do modal de pendências: fecha o modal e
// abre o Cadastro Individual (Centrais/Materiais) já com uma linha por
// pendência, pra cadastrar tudo de uma vez em vez de item por item.
function _pendPadronizacaoCadastrarTodos(tipo) {
  if (typeof getPendenciasPadronizacao !== 'function') return;
  const { materiais, centrais } = getPendenciasPadronizacao();
  const lista = tipo === 'material' ? materiais : centrais;
  if (!lista.length) return;
  document.getElementById(`alert-modal-pend-${tipo}`)?.remove();
  if (tipo === 'central') abrirCadastroFiliaisEmLote(lista.map(item => item.nome));
  else abrirCadastroMateriaisEmLote(lista);
}
window._pendPadronizacaoCadastrarTodos = _pendPadronizacaoCadastrarTodos;

// Renderiza o botão pulsante para materiais OU centrais, conforme total.
function _pendPadronizacaoBtnHtml(tipo, total) {
  const isMaterial = tipo === 'material';
  const singular = isMaterial ? 'material' : 'central';
  const plural   = isMaterial ? 'materiais' : 'centrais';

  if (!total) {
    return `
      <button type="button" class="alert-pulse-btn is-ok" disabled>
        <i class="ti ti-circle-check"></i>
        ${isMaterial ? 'Materiais' : 'Centrais'} padronizad${isMaterial ? 'os' : 'as'} OK
      </button>`;
  }

  return `
    <button type="button" class="alert-pulse-btn is-amber" onclick="_pendPadronizacaoAbrirModal('${tipo}')">
      <i class="ti ti-alert-triangle"></i>
      Há ${total} ${total === 1 ? singular : plural} pendente${total === 1 ? '' : 's'} de padronização
    </button>`;
}

// A varredura passa pelos 5,7 M registros (~3 s na escala 1) e o boot chama
// 2× (renderFiliais + renderMateriais). Os botões só existem em
// Configurações: fora dela marca pendente e pageRenderers.configuracoes refaz.
let _pendPadronizacaoPendente = false;
function renderPendenciasPadronizacao() {
  const elMat = document.getElementById('pend-materiais-box');
  const elCen = document.getElementById('pend-centrais-box');
  if ((!elMat && !elCen) || typeof getPendenciasPadronizacao !== 'function') return;
  if (!document.getElementById('page-configuracoes')?.classList.contains('active')) { _pendPadronizacaoPendente = true; return; }
  _pendPadronizacaoPendente = false;

  const { materiais, centrais } = getPendenciasPadronizacao();
  if (elMat) elMat.innerHTML = _pendPadronizacaoBtnHtml('material', materiais.length);
  if (elCen) elCen.innerHTML = _pendPadronizacaoBtnHtml('central', centrais.length);
}

// ═══════════════════════════════════════════════════════════
// INDICADOR DE CADASTROS DUPLICADOS/CONFLITANTES — Configurações → Materiais
// ═══════════════════════════════════════════════════════════
// Botão pulsante (#dup-materiais-box) que abre um modal sob demanda com o
// resultado de getDuplicatasCadastroMateriais() (normalize.js). Mesmo
// padrão de chamada de renderPendenciasPadronizacao: acionado ao final de
// renderMateriais(), se atualiza sozinho a cada redesenho da tabela.
function _dupCadGroupHtml(grupo) {
  const rows = grupo.registros.map(r => `
    <div class="dup-cad-row">
      <span class="dup-cad-alias" title="${escapeHtml(r.alias)}">${escapeHtml(r.alias)}</span>
      ${r.categoria ? `<span style="font-size:10px;color:var(--text3)">${escapeHtml(r.categoria)}</span>` : ''}
      <span class="dup-cad-badge ${r.vencendo ? 'dup-cad-badge-venc' : 'dup-cad-badge-morto'}">
        ${r.vencendo ? 'aplicado hoje' : 'ignorado'}
      </span>
      <button class="btn-icon" type="button" title="Editar este cadastro"
        onclick="_dupCadEditar('${escapeHtml(r.id)}')">
        <i class="ti ti-edit"></i>
      </button>
    </div>`).join('');

  return `
    <div class="dup-cad-group">
      <div class="dup-cad-origem"><i class="ti ti-git-branch"></i> Origem: <b title="${escapeHtml(grupo.origem)}">${escapeHtml(grupo.origem)}</b></div>
      ${rows}
    </div>`;
}

function _dupCadEditar(id) {
  const item = (state.materiais || []).find(m => m.id === id);
  if (!item) return;
  document.getElementById('alert-modal-dup-cad')?.remove();
  abrirCadastroMaterialIndividual({ origem: item.origem, alias: item.alias, categoria: item.categoria, focus: 'alias' });
}
window._dupCadEditar = _dupCadEditar;

// Abre o modal com a lista completa de conflitos (scroll interno — sem
// paginação "ver mais", já que o modal comporta a lista inteira).
function _dupCadAbrirModal() {
  document.getElementById('alert-modal-dup-cad')?.remove();
  if (typeof getDuplicatasCadastroMateriais !== 'function') return;
  const conflitos = getDuplicatasCadastroMateriais();
  if (!conflitos.length) return;

  const overlay = document.createElement('div');
  overlay.id = 'alert-modal-dup-cad';
  overlay.className = 'alert-modal-overlay';
  const _escDupCad = (e) => {
    if (!document.body.contains(overlay)) { document.removeEventListener('keydown', _escDupCad); return; }
    if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', _escDupCad); }
  };
  document.addEventListener('keydown', _escDupCad);
  overlay.innerHTML = `
    <div class="alert-modal-card">
      <div class="alert-modal-header">
        <div>
          <div class="alert-modal-title is-red"><i class="ti ti-alert-octagon"></i> Há cadastro de materiais conflitantes</div>
          <div class="alert-modal-sub">${conflitos.length} origem${conflitos.length === 1 ? '' : 's'} com o mesmo nome apontando para Grupos SAP diferentes — apenas um cadastro é aplicado, o(s) outro(s) fica(m) ignorado(s) silenciosamente</div>
        </div>
        <button class="alert-modal-close" onclick="document.getElementById('alert-modal-dup-cad').remove()"><i class="ti ti-x"></i></button>
      </div>
      <div class="alert-modal-body">${conflitos.map(_dupCadGroupHtml).join('')}</div>
    </div>`;
  document.body.appendChild(overlay);
}
window._dupCadAbrirModal = _dupCadAbrirModal;

function renderDuplicatasCadastroMateriais() {
  const el = document.getElementById('dup-materiais-box');
  if (!el || typeof getDuplicatasCadastroMateriais !== 'function') return;

  const conflitos = getDuplicatasCadastroMateriais();
  const total = conflitos.length;

  if (!total) {
    el.innerHTML = `
      <button type="button" class="alert-pulse-btn is-ok" disabled>
        <i class="ti ti-circle-check"></i>
        Cadastros de materiais OK
      </button>`;
    return;
  }

  el.innerHTML = `
    <button type="button" class="alert-pulse-btn is-red" onclick="_dupCadAbrirModal()">
      <i class="ti ti-alert-octagon"></i>
      Há ${total} cadastro${total === 1 ? '' : 's'} de materiais conflitante${total === 1 ? '' : 's'}
    </button>`;
}

function renderFiliais() {
  const tb = document.getElementById('tb-filiais');
  if (!tb) return;
  const { data, pageData } = getListPageData('filiais');
  updateListPageInfo('filiais');
  if (!data.length) {
    tb.innerHTML = '<tr><td colspan="9"><div class="empty-state"><i class="ti ti-map-pin"></i><p>Nenhuma filial cadastrada.</p></div></td></tr>';
    renderPendenciasPadronizacao();
    _renderNovosPendentesBox('filiais');
    return;
  }
  tb.innerHTML = pageData.map((f, i) => `
    <tr>
      <td><input type="checkbox" class="chk-filiais-row" value="${escapeHtml(filialMatchKey(f))}"></td>
      <td class="td-mono">${f.origem}</td>
      <td class="td-mono">${f.alias}</td>
      <td class="td-muted">${f.cnpj || '—'}</td>
      <td class="td-muted">${f.uf || '—'}</td>
      <td class="td-muted">${f.regional || '—'}</td>
      <td class="td-muted">${_donoDisplay(f)}</td>
      <td class="td-muted">${f.created || '—'}</td>
      <td>
        <button class="btn-icon" title="Editar" onclick="abrirEdicaoFilial(${listPages.filiais * PAGE_SIZE + i})"><i class="ti ti-pencil"></i></button>
        <button class="btn-icon danger" title="Excluir" onclick="removerFilial(${listPages.filiais * PAGE_SIZE + i})"><i class="ti ti-trash"></i></button>
      </td>
    </tr>
  `).join('');
  const _tbl_filiais = document.getElementById('tb-filiais')?.closest('table');
  if (_tbl_filiais) injectColFilterButtons(_tbl_filiais, 'filiais');
  updateImportPrereqUI();
  renderPendenciasPadronizacao();
  _renderNovosPendentesBox('filiais');
}

// Coluna "Dono" (Materiais/Filiais) — mostra de qual usuário o registro foi
// IMPORTADO (não o dono técnico atual, que depois de "Importar de" é
// sempre o próprio ADM — ver abrirImportarDe/confirmarImportarDe,
// config.js). Registro sem importadoDeId (criado pelo próprio dono, ou
// qualquer registro pra usuário comum, já que ele só vê os dele) mostra
// "—". _perfisCache é populado por _carregarPerfis() (config.js).
function _donoDisplay(rec) {
  if (!rec.importadoDeId) return '—';
  const email = (typeof _perfisCache !== 'undefined' && _perfisCache?.[rec.importadoDeId]) || rec.importadoDeId;
  return `<span title="Importado de ${escapeHtml(email)}"><i class="ti ti-arrow-down-circle" style="color:var(--accent)"></i> ${escapeHtml(email)}</span>`;
}

// Box de alerta (mesmo padrão visual de renderDuplicatasCadastroMateriais/
// renderPendenciasPadronizacao) — só tem conteúdo pro ADM, já que
// _checarNovosParaImportar (config.js) só roda pra admin; pra usuário
// comum a lista fica sempre vazia e o box não aparece, sem precisar de
// nenhuma checagem de papel aqui.
function _renderNovosPendentesBox(tipo) {
  const cfg = (typeof _IMPORTAR_DE_CFG !== 'undefined') ? _IMPORTAR_DE_CFG[tipo] : null;
  if (!cfg) return;
  const el = document.getElementById(cfg.boxId);
  if (!el) return;
  const itens = (typeof _itensNovosDe === 'function') ? _itensNovosDe(tipo) : [];
  if (!itens.length) { el.innerHTML = ''; return; }
  const porEmail = new Map();
  itens.forEach(it => porEmail.set(it.email, (porEmail.get(it.email) || 0) + 1));
  const detalhe = [...porEmail.entries()].map(([email, n]) => `${n} de ${escapeHtml(email)}`).join(', ');
  const label = cfg.novosLabel(itens.length);
  el.innerHTML = `
    <button type="button" class="alert-pulse-btn is-amber" onclick="abrirNovosPendentesDetalhe('${tipo}')" title="${detalhe}">
      <i class="ti ti-bell"></i>
      ${itens.length} ${label}
    </button>`;
}

function renderMateriais() {
  const tb = document.getElementById('tb-materiais');
  if (!tb) return;
  if (typeof migrarCategoriaLegadaMateriais === 'function' && migrarCategoriaLegadaMateriais()) {
    persistStateNow().catch(e => console.warn('Falha ao salvar migração de categoria de materiais:', e));
  }
  const { data, pageData } = getListPageData('materiais');
  updateListPageInfo('materiais');
  if (!data.length) {
    tb.innerHTML = '<tr><td colspan="8"><div class="empty-state"><i class="ti ti-stack-2"></i><p>Nenhum material cadastrado.</p></div></td></tr>';
    renderDuplicatasCadastroMateriais();
    renderPendenciasPadronizacao();
    _renderNovosPendentesBox('materiais');
    return;
  }
  tb.innerHTML = pageData.map((m, i) => `
    <tr>
      <td><input type="checkbox" class="chk-materiais-row" value="${m.id}"></td>
      <td class="td-mono">${m.origem}</td>
      <td class="td-mono">${m.alias}</td>
      <td class="td-mono">${m.codSap || '—'}</td>
      <td class="td-muted">${m.categoria ? `<span style="font-size:10px;background:var(--bg4);border:1px solid var(--border2);border-radius:20px;padding:2px 8px;color:var(--text2);white-space:nowrap">${escapeHtml(m.categoria)}</span>` : '—'}</td>
      <td class="td-muted">${_donoDisplay(m)}</td>
      <td class="td-muted">${m.created || '—'}</td>
      <td>
        <button class="btn-icon" title="Editar" onclick="abrirEdicaoMaterial('${m.id}')"><i class="ti ti-pencil"></i></button>
        <button class="btn-icon danger" title="Excluir" onclick="removerMaterial('${m.id}', this)"><i class="ti ti-trash"></i></button>
      </td>
    </tr>
  `).join('');
  const _tbl_materiais = document.getElementById('tb-materiais')?.closest('table');
  if (_tbl_materiais) injectColFilterButtons(_tbl_materiais, 'materiais');
  updateImportPrereqUI();
  renderDuplicatasCadastroMateriais();
  renderPendenciasPadronizacao();
  _renderNovosPendentesBox('materiais');
}

function renderAcoesRelatorio() {
  const tb = document.getElementById('tb-acoes-relatorio');
  if (!tb) return;
  const { data, pageData } = getListPageData('acoesRelatorio');
  updateListPageInfo('acoesRelatorio');
  if (!data.length) {
    tb.innerHTML = '<tr><td colspan="5"><div class="empty-state"><i class="ti ti-list-check"></i><p>Nenhuma ação cadastrada.</p></div></td></tr>';
    return;
  }
  const nivelLabel = {
    'bom':     '<span style="color:#22c55e;font-weight:700">🟢 BOM</span>',
    'atencao': '<span style="color:#f59e0b;font-weight:700">⚠️ ATENÇÃO</span>',
    'urgente': '<span style="color:#f97316;font-weight:700">🟠 URGENTE</span>',
    'critico': '<span style="color:#ef4444;font-weight:700">🔴 CRÍTICO</span>',
  };
  const catLabel = {
    'AGREGADOS':          'Agregados',
    'AGREGADOS MIUDOS':   'Agregados',  // legado (unificado)
    'AGREGADOS GRAUDOS':  'Agregados',  // legado (unificado)
    'AGLOMERANTES':       'Aglomerantes',
    'ADITIVOS E ADICOES': 'Aditivos e Adições',
  };
  tb.innerHTML = pageData.map((a, i) => {
    const cats = (Array.isArray(a.categorias) ? a.categorias : (a.material ? [a.material] : []));
    const catsHtml = [...new Set(cats.map(c => catLabel[c] || c))].map(c => `<span style="display:inline-block;padding:1px 7px;border-radius:10px;font-size:10px;background:var(--bg3);border:1px solid var(--border);color:var(--text2);margin:1px 2px 1px 0">${escapeHtml(c)}</span>`).join('');
    const nivel = a.nivel || (a.operador ? 'legado' : '');
    return `
    <tr>
      <td style="min-width:160px">${catsHtml}</td>
      <td class="td-mono" style="white-space:nowrap">${nivelLabel[nivel] || escapeHtml(nivel)}</td>
      <td style="max-width:340px;line-height:1.5">${escapeHtml(a.acoes)}</td>
      <td class="td-muted">${a.created || '—'}</td>
      <td>
        <div style="display:flex;gap:6px">
          <button class="btn-icon" onclick="editarAcaoRelatorio('${escapeHtml(a.id)}')" title="Editar"><i class="ti ti-pencil"></i></button>
          <button class="btn-icon danger" onclick="removerAcaoRelatorio('${escapeHtml(a.id)}')" title="Excluir"><i class="ti ti-trash"></i></button>
        </div>
      </td>
    </tr>
  `}).join('');
  const _tbl = document.getElementById('tb-acoes-relatorio')?.closest('table');
  if (_tbl) injectColFilterButtons(_tbl, 'acoesRelatorio');
}


function pageFromModulo(modulo) {
  const map = {
    'Entrada': 'entradas',
    'Saída': 'saidas',
    'Lançamento': 'lancamentos',
    'SAP': 'sap',
    'Custos SAP': 'custosSap'
  };
  return map[modulo] || 'dashboard';
}

function renderModule(module) {
  switch (module) {
    case 'dashboard': return updateDashboard();
    case 'entradas': return renderEntradas();
    case 'saidas': return renderSaidas();
    case 'lancamentos': return renderLancamentos();
    case 'sap': return renderSAP();
    case 'custosSap': return renderCustosSap();
    case 'importar': return renderImports();
    case 'configuracoes': if (typeof tratContatosRender === 'function') tratContatosRender(); renderConfigs(); renderAcoesRelatorio(); loadHealthConfigInputs(); updateParamGerais(); renderCapacidades(); if (typeof renderFatoresConversao === 'function') renderFatoresConversao(); return;
    case 'filiais': return renderFiliais();
    case 'materiais': return renderMateriais();
    default: return;
  }
}

function removerRegistro(module, index) {
  const data = getFilteredData(module);
  const actual = data[(module === 'custosSap' ? currentPageCustosSap : pages[module]) * PAGE_SIZE + index];
  if (!actual) return;
  if (_periodoFechadoDoRegistro(module, actual)) {
    periodoAvisarFechado('excluir este registro');
    return;
  }
  const _baseES = module === 'entradas' || module === 'saidas';
  if (_baseES && !basePodeEditar()) {
    toast('Entradas e Saídas são mantidas pelo setor de Insumos — analistas só consultam.', 'error');
    return;
  }
  if (!confirm('Deseja realmente excluir este registro?')) return;

  state[module] = state[module].filter(r => r !== actual);
  if (_baseES) basePublicar(module, [actual.importId]);

  // Invalida índices do módulo removido
  if (module === 'lancamentos') invalidateLancIndex();
  else if (module === 'sap')    invalidateSapIndex();
  else if (module === 'saidas') invalidateSaidasIndex();
  else invalidateSearchIndex(module);

  persist();
  renderModule(module);
  updateDashboard();
  toast('Registro excluído com sucesso');

  // Sincroniza a exclusão com o Supabase — só os módulos já migrados na
  // Fase 4 têm função aqui; os demais simplesmente não entram no mapa.
  // Dispara pra registros manuais OU editados — os importados nunca-
  // editados nunca foram sincronizados (decisão de 27/07), então não há
  // o que excluir lá.
  const syncDeleteByModule = {
    lancamentos: (typeof _lancSyncDelete === 'function') ? _lancSyncDelete : null,
    entradas:    (typeof _entradasSyncDelete === 'function') ? _entradasSyncDelete : null,
    saidas:      (typeof _saidasSyncDelete === 'function') ? _saidasSyncDelete : null,
    sap:         (typeof _sapSyncDelete === 'function') ? _sapSyncDelete : null,
  };
  const syncDelete = syncDeleteByModule[module];
  if (syncDelete && actual.id && (!actual.importId || actual.editado)) syncDelete(actual.id);

  // Reforça o backup condensado na hora (30/07) — antes só o gatilho
  // pós-importação e o reforço periódico (até 3h de atraso) atualizavam
  // este snapshot; excluir um registro importado só sumia localmente até
  // lá, deixando a cópia na nuvem com o registro já excluído por horas.
  // permitirReducao: a contagem cair é o próprio objetivo da exclusão — sem
  // isso a guarda de encolhimento bloquearia o envio e o registro excluído
  // voltaria na próxima restauração.
  if (typeof _cbUploadModulo === 'function' && typeof CLOUD_BACKUP_MODULOS !== 'undefined' && CLOUD_BACKUP_MODULOS.includes(module)) {
    _cbUploadModulo(module, { permitirReducao: true });
  }
}

// ── Exclusão em massa (Entradas/Saídas/Lançamentos/SAP) ─────────────────
// Mesma lógica de removerRegistro, mas para um conjunto de linhas marcadas
// via checkbox (bulkSelected[module], ver state.js). Seleção só cobre a
// página atual por vez — "selecionar tudo do filtro" fica de fora por ora,
// sem pedido explícito pra isso.
function toggleSelecaoRegistro(module, index, checked) {
  // Lê do cache que pageSlice já deixou pronto no último render (ver
  // _lastFiltered, ui.js) em vez de rodar filtro+sort de novo a cada
  // clique — com sort ativo numa tabela grande isso custava um re-sort
  // completo por clique.
  const r = (_lastFiltered[module] || [])[pages[module] * PAGE_SIZE + index];
  if (!r) return;
  if (checked) bulkSelected[module].add(r);
  else bulkSelected[module].delete(r);
  atualizarBarraLote(module);
}

function toggleSelecionarTudoPagina(module, checked) {
  pageSlice(module).forEach(r => checked ? bulkSelected[module].add(r) : bulkSelected[module].delete(r));
  renderModule(module);
}

// Marca TODOS os registros do filtro atual (todas as páginas, não só a
// visível) — os módulos rodam 100% no cliente (state[module] já está
// inteiro na memória, a paginação é só de exibição), então "selecionar
// tudo" é simplesmente popular o Set com cada referência já filtrada, sem
// precisar do modo "todos" à parte que o Admin usa (lá a tabela pagina via
// cursor no Supabase e a maioria das linhas nunca chega ao cliente).
function selecionarTodosFiltrados(module) {
  getFilteredData(module).forEach(r => bulkSelected[module].add(r));
  renderModule(module);
  toast(`${bulkSelected[module].size.toLocaleString('pt-BR')} registro(s) selecionado(s).`);
}

function limparSelecaoLote(module) {
  bulkSelected[module].clear();
  renderModule(module);
}

function atualizarBarraLote(module) {
  const bar = document.getElementById('lote-bar-' + module);
  const countEl = document.getElementById('lote-count-' + module);
  const n = bulkSelected[module].size;
  if (bar) bar.style.display = n > 0 ? 'flex' : 'none';
  if (countEl) countEl.textContent = n === 1 ? '1 registro selecionado' : `${n} registros selecionados`;

  // Mesmo cache de toggleSelecaoRegistro — evita repetir filtro+sort a cada
  // clique (ver _lastFiltered, ui.js).
  const todos = _lastFiltered[module] || [];
  const pagina = todos.slice(pages[module] * PAGE_SIZE, (pages[module] + 1) * PAGE_SIZE);
  const todosMarcados = pagina.length > 0 && pagina.every(r => bulkSelected[module].has(r));

  const chkAll = document.getElementById('chk-all-' + module);
  if (chkAll) {
    chkAll.checked = todosMarcados;
    chkAll.indeterminate = !todosMarcados && pagina.some(r => bulkSelected[module].has(r));
  }

  // Banner "selecionar todos os N do filtro" (padrão Gmail, mesmo já usado
  // no Gerenciador de Fechamento e no Admin) — só aparece depois que a
  // página inteira já foi marcada e ainda sobra mais alguma coisa no
  // filtro atual pra selecionar.
  const banner = document.getElementById('selectall-banner-' + module);
  if (banner) {
    const mostrar = todosMarcados && n < todos.length;
    banner.style.display = mostrar ? 'flex' : 'none';
    if (mostrar) {
      banner.innerHTML = `<span><i class="ti ti-info-circle"></i> Todos os ${pagina.length} registros desta página estão selecionados.</span> <button type="button" class="fechmgr-selectall-link" onclick="selecionarTodosFiltrados('${module}')">Selecionar todos os ${todos.length.toLocaleString('pt-BR')} registros do filtro atual</button>`;
    }
  }
}

function excluirSelecionados(module) {
  let selecionados = [...bulkSelected[module]];
  if (!selecionados.length) return;

  {
    const { livres, bloqueados, meses } = periodoSepararFechados(module, selecionados);
    if (bloqueados.length) {
      bloqueados.forEach(r => bulkSelected[module].delete(r));
      selecionados = livres;
      periodoAvisarFechado(`excluir ${bloqueados.length} registro(s) — foram ignorados`, meses);
      if (!selecionados.length) return;
    }
  }
  const _baseES = module === 'entradas' || module === 'saidas';
  if (_baseES && !basePodeEditar()) {
    toast('Entradas e Saídas são mantidas pelo setor de Insumos — analistas só consultam.', 'error');
    return;
  }
  if (!confirm(`Excluir ${selecionados.length} registro(s) selecionado(s)? Esta ação não pode ser desfeita.`)) return;

  const selSet = bulkSelected[module];
  state[module] = state[module].filter(r => !selSet.has(r));
  if (_baseES) basePublicar(module, selecionados.map(r => r.importId));

  if (module === 'lancamentos') invalidateLancIndex();
  else if (module === 'sap')    invalidateSapIndex();
  else if (module === 'saidas') invalidateSaidasIndex();
  else invalidateSearchIndex(module);

  // Mesma regra de removerRegistro (decisão de 27/07): só sincroniza exclusão
  // pra registros manuais OU editados — importados nunca-editados nunca
  // subiram pro Supabase, então não há o que excluir lá. Um único DELETE
  // ... IN (...) por módulo em vez de N chamadas individuais — o nome do
  // módulo já é o nome da tabela (ver _entradasSyncDelete etc., import.js).
  if (window.supabaseClient) {
    const idsParaSync = selecionados.filter(r => r.id && (!r.importId || r.editado)).map(r => r.id);
    if (idsParaSync.length) {
      window.supabaseClient.from(module).delete().in('id', idsParaSync)
        .then(({ error }) => { if (error) console.warn(`[Supabase] Falha ao excluir em massa (${module}):`, error); });
    }
  }

  bulkSelected[module].clear();
  persist();
  renderModule(module);
  updateDashboard();
  toast(`${selecionados.length} registro(s) excluído(s) com sucesso`);

  if (typeof _cbUploadModulo === 'function' && typeof CLOUD_BACKUP_MODULOS !== 'undefined' && CLOUD_BACKUP_MODULOS.includes(module)) {
    _cbUploadModulo(module, { permitirReducao: true });
  }
}


// ── Detecção de conflitos entre registros manuais e importação ──────────────
// Um conflito ocorre quando um registro importado tem a mesma "identidade base"
// que um registro manual, mas com dados diferentes (ex: peso diferente).
// A "identidade base" exclui o peso do fingerprint para detectar registros
// do mesmo evento com valores distintos.

function _fpBaseEntrada(r) {
  return [normalizeText(r.centralDestino || r.centralCompra || ''), normalizeText(r.material || ''), r.nf || '', r.dtEmissao || ''].join('|');
}
function _fpBaseSaida(r) {
  return [normalizeText(r.central || ''), normalizeText(r.material || ''), r.os || '', r.dtEmissao || ''].join('|');
}
function _fpBaseLancamento(r) {
  return [normalizeText(r.central || ''), normalizeText(r.material || ''), r.dtLanc || ''].join('|');
}
function _fpBaseSap(r) {
  return [normalizeText(r.central || ''), normalizeText(r.material || ''), r.documento || '', r.movimento || '', r.dtLanc || ''].join('|');
}
function _fpBaseCustosSap(r) {
  return [normalizeText(r.central || ''), normalizeText(r.material || ''), r.ano || '', r.mes || ''].join('|');
}

const _fpBaseFns = {
  'Entrada': _fpBaseEntrada, 'Saída': _fpBaseSaida,
  'Lançamento': _fpBaseLancamento, 'SAP': _fpBaseSap, 'Custos SAP': _fpBaseCustosSap
};
const _fpFns = {
  'Entrada': _fpEntrada, 'Saída': _fpSaida,
  'Lançamento': _fpLancamento, 'SAP': _fpSap, 'Custos SAP': _fpCustosSap
};
const _stateArrays = () => ({
  'Entrada': state.entradas, 'Saída': state.saidas,
  'Lançamento': state.lancamentos, 'SAP': state.sap, 'Custos SAP': state.custosSap
});

function _detectConflicts(modulo, incoming) {
  const fpBase = _fpBaseFns[modulo];
  const fp     = _fpFns[modulo];
  if (!fpBase || !fp) return [];

  const existing = _stateArrays()[modulo] || [];
  const manuais  = existing.filter(r => r.fonte === 'manual');
  if (!manuais.length) return [];

  // Índice dos manuais por base-fingerprint
  const manualByBase = new Map();
  manuais.forEach(r => {
    const b = fpBase(r);
    if (!manualByBase.has(b)) manualByBase.set(b, []);
    manualByBase.get(b).push(r);
  });

  const conflicts = [];
  incoming.forEach(rec => {
    const b  = fpBase(rec);
    const f  = fp(rec);
    const ms = manualByBase.get(b);
    if (!ms) return;
    ms.forEach(manual => {
      // Mesmo evento base mas fingerprint completo diferente = dados divergem
      if (fp(manual) !== f) {
        conflicts.push({ manual, importado: rec });
      }
    });
  });

  // Deduplicar conflitos (mesmo par pode aparecer várias vezes)
  const seen = new Set();
  return conflicts.filter(c => {
    const k = fp(c.manual) + '|||' + fp(c.importado);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
}

// Resolução dos conflitos — chamada pelo modal
// decisions: Map<idx, 'manual'|'importado'|'ambos'>
let _pendingMerge = null;
function _resolveConflicts(decisions) {
  if (!_pendingMerge) return;
  const { modulo, incoming, conflicts, resolve } = _pendingMerge;
  _pendingMerge = null;

  const fp       = _fpFns[modulo];
  const toRemove = new Set(); // fps de manuais a remover
  const toSkip   = new Set(); // fps de importados a não inserir

  conflicts.forEach((c, idx) => {
    const dec = decisions.get(idx) || 'importado';
    if (dec === 'manual') {
      // Mantém manual — ignora importado com mesmo base
      toSkip.add(fp(c.importado));
    } else if (dec === 'importado') {
      // Usa importado — remove manual
      toRemove.add(fp(c.manual));
    }
    // 'ambos': não faz nada — mantém os dois
  });

  // Aplica remoções de manuais
  const arr = _stateArrays();
  if (toRemove.size) {
    const stateKey = { 'Entrada': 'entradas', 'Saída': 'saidas', 'Lançamento': 'lancamentos', 'SAP': 'sap', 'Custos SAP': 'custosSap' }[modulo];
    if (stateKey) {
      // Fase 4: registros já sincronizados com a nuvem precisam ser
      // removidos lá também — senão, no próximo boot, o sync mescla
      // local ∪ nuvem por id e o registro que você descartou aqui
      // "ressuscita" porque ainda existe do lado da nuvem. Mapa de função
      // de exclusão por módulo — só os módulos já migrados na Fase 4 têm
      // uma função aqui; os demais (Entrada/Saída/SAP ainda não
      // sincronizados) simplesmente não entram no mapa.
      const syncDeleteByModulo = {
        'Lançamento': (typeof _lancSyncDelete === 'function') ? _lancSyncDelete : null,
        'Custos SAP': (typeof _custosSapSyncDelete === 'function') ? _custosSapSyncDelete : null,
        'Entrada':    (typeof _entradasSyncDelete === 'function') ? _entradasSyncDelete : null,
        'Saída':      (typeof _saidasSyncDelete === 'function') ? _saidasSyncDelete : null,
      };
      const syncDelete = syncDeleteByModulo[modulo];
      if (syncDelete) {
        conflicts.forEach(c => {
          if (toRemove.has(fp(c.manual)) && c.manual.id) syncDelete(c.manual.id);
        });
      }
      state[stateKey] = state[stateKey].filter(r => !toRemove.has(fp(r)));
    }
  }

  // Filtra importados conforme decisão
  const filteredIncoming = incoming.filter(r => !toSkip.has(fp(r)));
  resolve(filteredIncoming);
}
window._resolveConflicts = _resolveConflicts;

function _showConflictModal(modulo, conflicts) {
  const sub  = document.getElementById('conflict-modal-sub');
  const list = document.getElementById('conflict-list');
  if (!sub || !list) return;

  // Esconde o loading overlay temporariamente para que o modal de conflito
  // fique visível sem sobreposição. O overlay é restaurado em conflictConfirm()
  // logo antes de o processamento retomar.
  const overlay = document.getElementById('loading-overlay');
  if (overlay) overlay.classList.remove('open');

  sub.textContent = `${conflicts.length} conflito${conflicts.length !== 1 ? 's' : ''} encontrado${conflicts.length !== 1 ? 's' : ''} em ${modulo}`;

  const fmtVal = (r, modulo) => {
    if (modulo === 'Lançamento' || modulo === 'SAP') return `${num(r.peso).toLocaleString('pt-BR')} kg · ${r.dtLanc || '—'}`;
    if (modulo === 'Entrada')  return `${num(r.peso).toLocaleString('pt-BR')} kg · NF ${r.nf || '—'} · ${r.dtEmissao || '—'}`;
    if (modulo === 'Saída')    return `${num(r.peso).toLocaleString('pt-BR')} kg · OS ${r.os || '—'} · ${r.dtEmissao || '—'}`;
    if (modulo === 'Custos SAP') return `${num(r.estoqueTotal).toLocaleString('pt-BR')} · ${r.ano || '—'}/${r.mes || '—'}`;
    return JSON.stringify(r).slice(0, 80);
  };

  list.innerHTML = conflicts.map((c, idx) => `
    <div class="conflict-row" id="conflict-row-${idx}">
      <div class="conflict-row-header">
        <span class="conflict-idx">#${idx + 1}</span>
        <span class="conflict-entity">${escapeHtml(c.manual.central || c.manual.centralDestino || '—')} · ${escapeHtml(c.manual.material || '—')}</span>
      </div>
      <div class="conflict-cols">
        <label class="conflict-option" id="conflict-opt-${idx}-manual">
          <input type="radio" name="conflict-${idx}" value="manual" onchange="conflictMark(${idx},'manual')">
          <div class="conflict-option-body conflict-manual">
            <div class="conflict-option-label"><i class="ti ti-hand-stop"></i> Manual</div>
            <div class="conflict-option-val">${escapeHtml(fmtVal(c.manual, modulo))}</div>
          </div>
        </label>
        <label class="conflict-option" id="conflict-opt-${idx}-importado">
          <input type="radio" name="conflict-${idx}" value="importado" checked onchange="conflictMark(${idx},'importado')">
          <div class="conflict-option-body conflict-importado">
            <div class="conflict-option-label"><i class="ti ti-file-import"></i> Arquivo</div>
            <div class="conflict-option-val">${escapeHtml(fmtVal(c.importado, modulo))}</div>
          </div>
        </label>
        <label class="conflict-option" id="conflict-opt-${idx}-ambos">
          <input type="radio" name="conflict-${idx}" value="ambos" onchange="conflictMark(${idx},'ambos')">
          <div class="conflict-option-body conflict-ambos">
            <div class="conflict-option-label"><i class="ti ti-copy-plus"></i> Manter ambos</div>
            <div class="conflict-option-val" style="color:var(--text3)">Insere os dois registros</div>
          </div>
        </label>
      </div>
    </div>`).join('');

  openModal('modal-import-conflicts');
}

function conflictMark(idx, val) {
  ['manual','importado','ambos'].forEach(v => {
    const opt = document.getElementById(`conflict-opt-${idx}-${v}`);
    if (opt) opt.classList.toggle('selected', v === val);
  });
}

function conflictSelectAll(val) {
  const rows = document.querySelectorAll('#conflict-list .conflict-row');
  rows.forEach((row, idx) => {
    const radio = row.querySelector(`input[value="${val}"]`);
    if (radio) { radio.checked = true; conflictMark(idx, val); }
  });
}

function conflictConfirm() {
  const rows = document.querySelectorAll('#conflict-list .conflict-row');
  const decisions = new Map();
  rows.forEach((_, idx) => {
    const checked = document.querySelector(`input[name="conflict-${idx}"]:checked`);
    decisions.set(idx, checked ? checked.value : 'importado');
  });
  closeModal('modal-import-conflicts');
  // Restaura o loading overlay antes de retomar o processamento da importação,
  // que ainda pode ter batches restantes para executar após a resolução do conflito.
  const overlay = document.getElementById('loading-overlay');
  if (overlay && loadingOverlayState.visible) overlay.classList.add('open');
  _resolveConflicts(decisions);
}

Object.assign(window, { conflictMark, conflictSelectAll, conflictConfirm });

// ── Merge com verificação de conflitos ───────────────────────────────────────
// _importAddedCount acumula os registros realmente adicionados na importação atual
let _importAddedCount = 0;

async function _mergeWithConflictCheck(modulo, incoming) {
  const fp = _fpFns[modulo];
  if (!fp || !incoming.length) return _stateArrays()[modulo] || [];

  const conflicts = _detectConflicts(modulo, incoming);

  let resolvedIncoming = incoming;
  if (conflicts.length) {
    resolvedIncoming = await new Promise(resolve => {
      _pendingMerge = { modulo, incoming, conflicts, resolve };
      _showConflictModal(modulo, conflicts);
    });
  }

  const stateKey = { 'Entrada': 'entradas', 'Saída': 'saidas', 'Lançamento': 'lancamentos', 'SAP': 'sap', 'Custos SAP': 'custosSap' }[modulo];
  const existingCount = (state[stateKey] || []).length;
  const incomingCount = resolvedIncoming.length;

  // Feedback visual: informa que o merge está em andamento.
  // Em arquivos grandes (centenas de milhares de registros) esse passo pode
  // levar vários segundos — sem esse aviso a barra de progresso ficaria parada
  // em 100% dando impressão de travamento.
  if (isLoadingOverlayVisible()) {
    updateLoadingOverlay(
      `Consolidando ${incomingCount.toLocaleString('pt-BR')} registros novos com ${existingCount.toLocaleString('pt-BR')} existentes…`,
      `Importando ${modulo}`,
      'Removendo duplicatas e mesclando os dados. Isso pode levar alguns instantes em arquivos grandes…'
    );
    await nextFrame(); // garante que o browser pinta a mensagem antes de bloquear no merge
  }

  // Melhoria 2: para o módulo SAP, usa uma cópia compactada do existing no _mergeDedup.
  // A compactação (que remove campos extras não persistidos como createdAt) reduz o
  // volume de dados percorridos pelo merge em memória, tornando-o mais rápido em
  // arquivos grandes. O state.sap em memória NÃO é alterado aqui — a cópia compactada
  // é usada apenas como entrada do merge; o resultado retornado ainda contém os campos
  // completos dos registros do incoming (que chegam com createdAt do stamp()).
  const existingForMerge = (modulo === 'SAP')
    ? compactSapRecords(state[stateKey] || [])
    : (state[stateKey] || []);

  const { result, added } = _mergeDedup(existingForMerge, resolvedIncoming, fp, _fpBaseFns[modulo]);
  _importAddedCount += added;

  // Feedback pós-merge
  if (isLoadingOverlayVisible()) {
    updateLoadingOverlay(
      `Mesclagem concluída — ${added.toLocaleString('pt-BR')} registro${added !== 1 ? 's' : ''} novo${added !== 1 ? 's' : ''} adicionado${added !== 1 ? 's' : ''}`,
      `Importando ${modulo}`,
      'Salvando e atualizando os painéis…'
    );
  }

  return result;
}

// ── Fingerprints de deduplicação por módulo ──────────────────────────────
// Garante que reimportar o mesmo arquivo não duplica registros.
// Chave escolhida para ser estável entre importações do mesmo dado.

function _fpEntrada(r) {
  return [
    normalizeText(r.centralDestino || r.centralCompra || ''),
    normalizeText(r.material || ''),
    r.nf || '',
    r.dtEmissao || '',
    String(num(r.peso))
  ].join('|');
}

function _fpSaida(r) {
  return [
    normalizeText(r.central || ''),
    normalizeText(r.material || ''),
    r.os || '',
    r.dtEmissao || '',
    String(num(r.peso))
  ].join('|');
}

function _fpLancamento(r) {
  return [
    normalizeText(r.central || ''),
    normalizeText(r.material || ''),
    r.dtLanc || '',
    String(num(r.peso))
  ].join('|');
}

function _fpSap(r) {
  return [
    normalizeText(r.central || ''),
    normalizeText(r.material || ''),
    r.documento || '',
    r.movimento || '',
    r.dtLanc || '',
    String(num(r.peso))
  ].join('|');
}

function _fpCustosSap(r) {
  return [
    normalizeText(r.central || ''),
    normalizeText(r.material || ''),
    r.ano || '',
    r.mes || ''
  ].join('|');
}

// Merge deduplicado: mantém registros existentes que não conflitem com os novos,
// depois adiciona os novos. Novos têm prioridade (substituem o existente se mesma chave)
// — EXCETO quando o existente foi editado manualmente (ver abaixo).
// Retorna { result, added } onde added = quantos registros foram de fato inseridos.
//
// CORREÇÃO (duplicidade): a chave completa de dedup inclui o peso (pra não
// colapsar duplicatas legítimas — dois eventos reais no mesmo dia). Isso tem
// um efeito colateral: se o usuário edita o peso de um registro inline, a
// chave completa dele muda, e reimportar o arquivo original (peso antigo)
// deixa de reconhecer aquele registro como "o mesmo" — criava um segundo
// registro duplicado com o valor antigo. Pior: mesmo quando o peso não muda,
// editar OUTRO campo (fornecedor, custo etc.) e depois reimportar sobrescrevia
// a edição em silêncio, porque o registro reimportado tomava conta de tudo
// exceto id/importId.
//
// Regra nova: registros com editado=true nunca são sobrescritos por
// reimportação — nem quando a chave completa bate (o dado reimportado é
// descartado, a edição prevalece), nem quando só a chave-base bate (peso
// mudou) — nesse caso a linha reimportada é reconhecida como "o mesmo
// evento, já corrigido" e simplesmente descartada, em vez de virar um
// registro novo. fpBaseFn é opcional — se omitido, só a primeira proteção
// (preservar edição em match exato) se aplica.
function _mergeDedup(existing, incoming, fpFn, fpBaseFn) {
  if (!incoming.length) return { result: existing, added: 0 };
  const incomingFps = new Set(incoming.map(fpFn));
  // Monta mapa de fingerprint → registro existente para recuperar o importId original
  const existingByFp = new Map(existing.map(r => [fpFn(r), r]));

  // Candidatos editados indexados pela chave-base (sem peso) — só entra no
  // mapa se a chave-base for única entre os editados, pra não casar errado
  // quando há mais de uma edição no mesmo evento-base.
  const editedByBase = new Map();
  if (fpBaseFn) {
    const baseCounts = new Map();
    existing.forEach(r => {
      if (!r.editado) return;
      const b = fpBaseFn(r);
      baseCounts.set(b, (baseCounts.get(b) || 0) + 1);
    });
    existing.forEach(r => {
      if (!r.editado || baseCounts.get(fpBaseFn(r)) !== 1) return;
      editedByBase.set(fpBaseFn(r), r);
    });
  }

  // Registros que já existiam (chave completa bate) — atualizados com os
  // dados novos, preservando importId/id. MAS se o existente foi editado
  // manualmente, a edição prevalece por completo — só preenche importId se
  // ainda estava vazio.
  //
  // BLINDAGEM (28/07): createdAt também precisa ser preservado do
  // ORIGINAL aqui — sem isso, reimportar o MESMO arquivo (0 registros
  // novos) mudava silenciosamente o createdAt de todo registro batido,
  // porque `r` (a linha recém-parseada desta reimportação) já vem
  // carimbada com Date.now() em stamp() (normalize.js), e só id/importId
  // eram sobrescritos de volta pro original — createdAt ficava com o
  // valor novo. Efeito visível: reimportar um arquivo idêntico gerava
  // chunks condensados DIFERENTES na nuvem (cloud-backup.js) pros MESMOS
  // dados de negócio, só por causa desse campo mudando toda vez.
  const updatedExisting = incoming
    .filter(r => existingByFp.has(fpFn(r)))
    .map(r => {
      const original = existingByFp.get(fpFn(r));
      if (original.editado) return { ...original, importId: original.importId || r.importId };
      return { ...r, importId: original.importId, id: original.id, createdAt: original.createdAt };
    });

  // Novos registros que não bateram por chave completa. Antes de tratar como
  // "novo de verdade", checa se a chave-base bate com um editado (mesmo
  // evento, peso corrigido manualmente) — se bater, descarta a linha
  // reimportada em vez de duplicar.
  const trulyNew = incoming
    .filter(r => !existingByFp.has(fpFn(r)))
    .filter(r => !(fpBaseFn && editedByBase.has(fpBaseFn(r))));

  // Registros que existem e não colidiram com nenhum incoming — mantidos
  // intactos (isso já inclui os editados reconhecidos acima, porque a
  // chave completa deles não está em incomingFps).
  const kept = existing.filter(r => !incomingFps.has(fpFn(r)));

  return { result: [...updatedExisting, ...trulyNew, ...kept], added: trulyNew.length };
}

// ── Controle de abort de importação ─────────────────────────────────────────
let _importAborted = false;

function abortImport() {
  _importAborted = true;
  const btn = document.getElementById('loading-abort-btn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="ti ti-loader"></i> Abortando...';
  }
  updateLoadingOverlay('Abortando importação...', 'Importação', 'Aguarde a operação atual terminar o lote...');
}
window.abortImport = abortImport;

async function processImportedRows(modulo, rows, fileName, extra = {}) {
  // Custos SAP (05/08): cadastro único e compartilhado do time — só ADM
  // importa. Defesa em profundidade: o botão/input já fica escondido pra
  // quem não é ADM (ver auth.js), e o RLS do Supabase bloqueia o insert de
  // qualquer jeito — isso aqui só evita processar tudo localmente à toa.
  if (modulo === 'Custos SAP' && window.currentUser?.role !== 'admin') {
    toast('Só o administrador pode importar Custos SAP', 'error');
    return;
  }
  // Ativa modo batch: desabilita fuzzy matching em normalizarMaterial
  // para evitar Maximum call stack size exceeded com arquivos grandes.
  _batchImportMode = true;
  // Declarados fora do try para ficarem acessíveis no catch (abort e erros)
  _importAddedCount = 0;
  _importAborted = false;
  const importId = `imp_${modulo}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const parsed = [];
  const total = rows.length || 0;
  // _mergedResult acumula o resultado do merge ANTES de ser atribuído ao state.
  // Só é aplicado ao state após todos os batches concluírem sem abort,
  // evitando que um abort tardio deixe o state com dados parciais.
  let _mergedResult = null;
  // Mês fechado não recebe importação (vale pro ADM também). Os registros
  // com data num período fechado saem ANTES do merge — depois seria tarde:
  // o merge sobrescreve o registro existente de mesma chave e o modal de
  // conflito pode excluir o lançamento manual do mês fechado.
  let _fechadosIgnorados = 0;
  const _fechadosMeses = new Set();
  const _semFechados = (stateKey, recs) => {
    const { livres, bloqueados, meses } = periodoSepararFechados(stateKey, recs);
    _fechadosIgnorados += bloqueados.length;
    meses.forEach(m => _fechadosMeses.add(m));
    return livres;
  };
  let _custosLivres = null;
  try {
  // Mostra botão abortar no loading overlay
  const _abortRow = document.getElementById('loading-abort-row');
  if (_abortRow) _abortRow.style.display = 'flex';
  const batchSize = Math.max(200, Math.min(700, Math.floor(total / 8) || 300));

  const updateStep = (message) => {
    if (isLoadingOverlayVisible()) {
      updateLoadingOverlay(message, `Importando ${modulo}`, message);
    }
  };

  const processSlice = async (start, end, handler) => {
    if (_importAborted) return; // pula o slice se abortado
    for (let i = start; i < end; i++) {
      const item = handler(rows[i]);
      if (item) parsed.push(item);
    }
    if (isLoadingOverlayVisible()) {
      updateLoadingOverlay(`Lidos ${Math.min(end, total)} de ${total} registros`, `Importando ${modulo}`, 'Convertendo lotes para o armazenamento local...');
    }
    await nextFrame();
    if (_importAborted) throw new Error('__IMPORT_ABORTED__'); // sinaliza abort ao loop pai
  };

  if (modulo === 'Entrada') {
    const cm = extra.colMap || {};
    const usedIdx = cm.__usedIdx || new Set();
    // O fallback posicional só é usado se o índice não pertencer a outro campo já
    // reconhecido pelo cabeçalho — evita que um campo não reconhecido "roube" por
    // coincidência de posição a coluna correta de outro campo (ex.: CNPJ vazando
    // para Central Destino quando o cabeçalho de destino não é reconhecido).
    const ci = (field, fallback) => {
      if (cm[field] !== undefined) return cm[field];
      if (usedIdx.has(fallback)) return -1;
      return fallback;
    };
    for (let i = 0; i < total; i += batchSize) {
      updateStep('Lendo entradas e normalizando materiais...');
      await processSlice(i, Math.min(i + batchSize, total), (r) => {
        const materialOriginal = String(r[ci('material', 10)] || '').trim();
        if (!materialOriginal) return null;
        registrarNomeOriginalMaterial('entradas', materialOriginal);
        const categoriaOriginal = String(r[ci('categoria', 9)] || '').trim();
        // Campos novos (aba Custos) só entram no registro quando vêm preenchidos:
        // a base tem ~1 mi de linhas e a maioria não tem frete.
        const extras = {};
        ENTRADA_EXTRAS.forEach(([campo, conv]) => {
          const idx = cm[campo];
          const v = idx !== undefined ? conv(r[idx]) : '';
          if (v !== '' && v !== 0) extras[campo] = v;
        });
        return stamp(normalizarCentraisRecord({
          ...extras,
          importId,
          centralCompra:    String(r[ci('centralCompra',  0)] || ''),
          centralDestino:   String(r[ci('centralDestino', 1)] || ''),
          nf:               String(r[ci('nf',             11)] || ''),
          dtEmissao:        fmtDate(r[ci('dtEmissao',     13)]),
          dtDescarga:       fmtDate(r[ci('dtDescarga',     3)]),
          fornecedor:       String(r[ci('fornecedor',      4)] || ''),
          categoriaOriginal,
          categoria:        getCategoriaPorGrupo(materialOriginal) || categoriaOriginal,
          materialOriginal,
          material:         normalizarMaterial(materialOriginal),
          peso:             num(r[ci('peso',              18)]),
          um:               String(r[ci('um',             17)] || 'KG'),
          custo:            num(r[ci('custo',             19)]),
          valorTotal:       num(r[ci('valorTotal',        20)])
        }, ['centralCompra','centralDestino']));
      });
    }
    _mergedResult = await _mergeWithConflictCheck('Entrada', _semFechados('entradas', parsed.filter(r => r.material || r.nf)));
  } else if (modulo === 'Saída') {
    const cm = extra.colMap || {};
    const ci = (field, fallback) => cm[field] !== undefined ? cm[field] : fallback;
    for (let i = 0; i < total; i += batchSize) {
      updateStep('Lendo saídas e conferindo saldos...');
      await processSlice(i, Math.min(i + batchSize, total), (r) => {
        const materialOriginal = String(r[ci('material', 6)] || '').trim();
        if (!materialOriginal) return null;
        // Material do CLIENTE (ex.: "MACROFIBRA SINTÉTICA: CLIENTE (DIVERSOS)") não
        // é da central e não dá baixa no SAP: não entra nas Saídas (Hugo, 11/12/2026).
        if (/CLIENTE/i.test(materialOriginal)) return null;
        // Linha com "CLIENTE" na coluna Cliente ou Fornecedor = material do cliente, não dá baixa no SAP.
        if (/\bCLIENTE\b/i.test(String(r[ci('cliente', -1)] ?? '')) || /\bCLIENTE\b/i.test(String(r[ci('fornecedor', 5)] ?? ''))) return null;
        registrarNomeOriginalMaterial('saidas', materialOriginal);
        const peso = num(r[ci('peso', 10)]);
        const custo = num(r[ci('custo', 11)]);
        const categoriaOriginal = String(r[ci('categoria', 4)] || '').trim();
        return stamp(normalizarCentraisRecord({
          importId,
          central:          String(r[ci('central',    0)] || ''),
          dtEmissao:        fmtDate(r[ci('dtEmissao', 1)]),
          os:               String(r[ci('os',         2)] || ''),
          contrato:         String(r[ci('contrato',   3)] || ''),
          categoriaOriginal,
          categoria:        getCategoriaPorGrupo(materialOriginal) || categoriaOriginal,
          fornecedor:       String(r[ci('fornecedor', 5)] || ''),
          materialOriginal,
          material:         normalizarMaterial(materialOriginal),
          peso,
          um:               String(r[ci('um', -1)] || 'KG'),
          custo,
          valorTotal:       peso * custo
        }, ['central']));
      });
    }
    _mergedResult = await _mergeWithConflictCheck('Saída', _semFechados('saidas', parsed.filter(r => r.material || r.os)));
  } else if (modulo === 'Lançamento') {
    const cm = extra.colMap || {};
    const ci = (field, fallback) => cm[field] !== undefined ? cm[field] : fallback;
    // isCsv determina a função de conversão numérica:
    // - XLSX pt-BR: numXls() trata ponto de milhar e formato contábil (ex: "55.000", "R$ 0,37")
    // - CSV: numCsv() trata vírgula decimal (ex: "55000,00")
    // - fallback: num() para casos já numéricos
    const toNum = extra.isCsv ? numCsv : numXls;
    for (let i = 0; i < total; i += batchSize) {
      updateStep('Consolidando lançamentos...');
      await processSlice(i, Math.min(i + batchSize, total), (r) => {
        // O campo material pode vir combinado "Material | Fornecedor | Municipio"
        // ou em coluna separada dependendo do layout
        const matRaw = String(r[ci('material', 2)] || '').trim();
        const partes = matRaw.split(/\s*\|\s*/).map(v => v.trim()).filter(Boolean);
        const materialOriginal = partes[0] || '';
        const fornecedor = partes.length > 1 ? partes[1] : String(r[ci('fornecedor', -1)] || '');
        const municipio  = partes.length > 2 ? partes[2] : '';
        if (!materialOriginal) return null;
        registrarNomeOriginalMaterial('lancamentos', materialOriginal);

        const peso  = toNum(r[ci('peso',  4)]);
        const custo = toNum(r[ci('custo', 5)]);
        const categoriaOriginal = String(r[ci('categoria', 3)] || '').trim();
        return stamp(normalizarCentraisRecord({
          importId,
          dtLanc:          fmtDate(r[ci('dtLanc',   0)]),
          central:         String(r[ci('central',    1)] || ''),
          fornecedor,
          municipio,
          categoriaOriginal,
          categoria:       getCategoriaPorGrupo(materialOriginal) || categoriaOriginal,
          materialOriginal,
          material:        normalizarMaterial(materialOriginal),
          peso,
          um:              'KG',
          custo,
          valorTotal:      toNum(r[ci('valorTotal', -1)]) || (peso * custo)
        }, ['central']));
      });
    }
    _mergedResult = await _mergeWithConflictCheck('Lançamento', _semFechados('lancamentos', parsed.filter(r => r.material)));
  } else if (modulo === 'SAP') {
    // Usa mapeamento dinâmico de colunas (passado via extra.sapColMap) quando disponível.
    // Fallback para índices fixos do layout padrão MB51 caso o mapa não seja fornecido.
    const cm = extra.sapColMap || {};
    const ci = (field, fallback) => cm[field] !== undefined ? cm[field] : fallback;


    for (let i = 0; i < total; i += batchSize) {
      updateStep('Lendo banco de dados SAP...');
      await processSlice(i, Math.min(i + batchSize, total), (r) => {
        if (!r || !Array.isArray(r)) return null;

        // ── Detectar e descartar linhas de SUBTOTAL do MB51 ──────────────
        // Subtotais têm movimento vazio E data vazia — nunca têm dtLanc preenchido.
        // Critério anterior (!usuario && !mov && !doc) era muito agressivo:
        // arquivos com colunas em ordem diferente do esperado resultavam em
        // todos os campos em branco → tudo descartado como "subtotal".
        const movRaw      = String(r[ci('movimento', 1)] ?? '').trim();
        const dtLancRaw   = String(r[ci('dtLanc',    8)] ?? '').trim();
        const docRaw      = String(r[ci('documento', 4)] ?? '').trim();
        const usuarioRaw  = String(r[ci('usuario',   0)] ?? '').trim();

        // É subtotal se: sem movimento E sem data de lançamento
        // (mesmo que tenha material e quantidade — que são os totais agregados)
        const isSubtotal = !movRaw && !dtLancRaw;
        if (isSubtotal) return null;

        // CSV exportado pelo SAP usa formato pt-BR ("1.234,56") — usar numCsv
        const _num = extra.isCsv ? numCsv : num;
        const peso = _num(r[ci('peso', 11)]);
        const valorTotal = _num(r[ci('valorTotal', 13)]);
        const materialOriginal = String(r[ci('material', 10)] || '').trim();

        // Descarta linhas realmente vazias (sem material e sem documento)
        if (!materialOriginal && !docRaw && !movRaw) return null;

        return stamp(normalizarCentraisRecord({
          importId,
          usuario:    usuarioRaw,
          movimento:  movRaw,
          txtMov:     String(r[ci('txtMov',     2)] || ''),
          ref:        String(r[ci('ref',         3)] || ''),
          // Sem fallback posicional: o layout MB51 padrão não tinha coluna
          // Pedido, então só vem preenchido quando o cabeçalho do arquivo
          // realmente traz "Pedido" (ver COL_DEFS.pedido em buildSapColumnMap).
          pedido:     String(r[ci('pedido',     -1)] ?? '').trim(),
          documento:  docRaw,
          central:    String(r[ci('central',    5)] || ''),
          deposito:   String(r[ci('deposito',   6)] || ''),
          dtDoc:      fmtDate(r[ci('dtDoc',     7)]),
          dtLanc:     fmtDate(r[ci('dtLanc',    8)]),
          dtReg:      fmtDate(r[ci('dtReg',     9)]),
          materialOriginal,
          material: normalizarMaterial(materialOriginal),
          peso,
          um:         'KG',
          custoUnit:  peso !== 0 ? valorTotal / peso : 0,
          valorTotal
        }, ['central']));
      });
    }
    _mergedResult = await _mergeWithConflictCheck('SAP', _semFechados('sap', parsed.filter(r => r.material || r.documento)));
  } else if (modulo === 'Custos SAP') {
    // Conciliação de dois arquivos (14/08). `rows` é a MARDH — ela define o
    // universo (central × material × período) e o estoque; a MBEWH
    // (extra.mbewhRows) entra SÓ com o custo. Layouts posicionais do SE16N:
    //   MARDH: 0 Material, 1 Centro, 2 Depósito, 3 Exerc.período atual,
    //          4 Período atual, 5 Utilização livre (LABST)
    //   MBEWH: 0 Material, 1 Área de avaliação, 3 Exerc.período atual,
    //          4 Período atual, 8 Preço médio móvel
    // Posicional e não por nome de coluna porque a MARDH REPETE cabeçalhos —
    // "Utilização livre" aparece no índice 5 e de novo no 13 (bloco do período
    // anterior); casar por texto pegaria a coluna errada.
    //
    // A chave dos dois lados é a mesma de _fpBaseCustosSap, montada aqui pelas
    // mesmas funções de normalização — sem isso o "BAU1" bruto da MARDH não
    // encontraria a central já padronizada vinda da MBEWH.
    const _chave = (central, material, ano, mes) => _fpBaseCustosSap(
      normalizarCentraisRecord({
        central:  String(central || ''),
        material: normalizarMaterial(String(material || '').trim()),
        ano:      String(ano || '').trim(),
        mes:      String(mes || '').trim()
      }, ['central'])
    );

    // numCsv e não num nos dois arquivos: para os números crus do XLSX os dois
    // são idênticos (Number passa direto), mas num() lê "1.234,56" de um export
    // CSV pt-BR como 1.234 — e o card aceita .csv.
    const _n = numCsv;

    const custoPorChave = new Map();
    for (const r of (extra.mbewhRows || [])) {
      if (!r || !String(r[0] || '').trim()) continue;
      const k = _chave(r[1], r[0], r[3], r[4]);
      if (!custoPorChave.has(k)) custoPorChave.set(k, _n(r[8]));
    }

    // Depósito não cabe na chave de Custos SAP (central|material|ano|mês). Se o
    // export trouxer mais de um depósito do mesmo par — o Hugo filtra no SAP,
    // mas nada garante que sobre um só — soma os LABST em vez de deixar uma
    // linha sobrescrever a outra silenciosamente. O registro em porChave é a
    // MESMA referência que foi pra parsed, então somar aqui já reflete lá.
    const porChave = new Map();
    for (let i = 0; i < total; i += batchSize) {
      updateStep('Lendo o estoque por depósito (MARDH)...');
      await processSlice(i, Math.min(i + batchSize, total), (r) => {
        if (!r) return null;
        const materialOriginal = String(r[0] || '').trim();
        if (!materialOriginal) return null;
        const rec = stamp(normalizarCentraisRecord({
          importId,
          materialOriginal,
          material: normalizarMaterial(materialOriginal),
          central: String(r[1] || ''),
          ano: String(r[3] || '').trim(),
          mes: String(r[4] || '').trim(),
          estoqueTotal: _n(r[5]),
          valorTotal: 0,   // preenchidos no passe de conciliação abaixo
          custo: 0
        }, ['central']));
        const k = _fpBaseCustosSap(rec);
        const jaVisto = porChave.get(k);
        if (jaVisto) { jaVisto.estoqueTotal += rec.estoqueTotal; return null; }
        porChave.set(k, rec);
        return rec;
      });
    }

    // Custo e valor só depois da soma dos depósitos fechar. valorTotal é
    // recalculado (estoque × custo) em vez de usar o SALK3 da MBEWH: aquele é
    // do centro inteiro e não bateria com um estoque filtrado por depósito.
    let _semCusto = 0;
    for (const rec of parsed) {
      const c = custoPorChave.get(_fpBaseCustosSap(rec));
      if (c === undefined) _semCusto++;
      rec.custo = c || 0;
      rec.valorTotal = rec.estoqueTotal * rec.custo;
    }
    extra._semCusto = _semCusto;
    console.info('[Custos SAP Import] ✓ MARDH:', total, 'linhas →', parsed.length, 'pares | MBEWH:', custoPorChave.size, 'custos | sem custo:', _semCusto);

    _custosLivres = _semFechados('custosSap', parsed.filter(r => r.central || r.material));
    _mergedResult = await _mergeWithConflictCheck('Custos SAP', _custosLivres);
  }

  // Aplica o resultado do merge ao state somente aqui, após todos os batches
  // concluírem sem abort. Desta forma, se o usuário abortar durante o processamento,
  // o state permanece intacto com os dados anteriores à importação.
  if (_mergedResult !== null) {
    const stateKeyMap = {
      'Entrada':    'entradas',
      'Saída':      'saidas',
      'Lançamento': 'lancamentos',
      'SAP':        'sap',
      'Custos SAP': 'custosSap',
    };
    const stateKey = stateKeyMap[modulo];
    if (stateKey) state[stateKey] = _mergedResult;

    // Base compartilhada (base-compartilhada.js): publica o pacote novo e
    // todo pacote antigo que teve registro batido pelo merge (ele mantém o
    // importId original e pode trocar os dados). Chamado JÁ aqui pra marcar
    // os pacotes como pendentes antes de qualquer sync rodar.
    if ((stateKey === 'entradas' || stateKey === 'saidas') && _importAddedCount > 0 && typeof basePublicar === 'function') {
      const fp = stateKey === 'entradas' ? _fpEntrada : _fpSaida;
      const fps = new Set(parsed.map(fp));
      const ids = new Set([importId]);
      for (const r of _mergedResult) if (r.importId && fps.has(fp(r))) ids.add(r.importId);
      basePublicar(stateKey, ids, { nomes: { [importId]: fileName } });
    }

    // Decisão de 27/07: Entradas/Saídas/Lançamentos/SAP NÃO sincronizam
    // importação em lote com a nuvem — só registros manuais. Motivo: volume
    // de importação é ordens de grandeza maior que manual (ex.: 813k
    // importados vs. 31 manuais em Lançamentos), o plano gratuito do
    // Supabase (500MB) não tem opção de upgrade, e os arquivos originais já
    // são a cópia de segurança (o Hugo mantém localmente e reimporta se
    // precisar). Por isso NÃO existe push pós-importação em lote pra esses
    // 4 módulos — a sincronização acontece só na criação/edição/exclusão
    // manual (ver import.js, funções _*SyncUpsert).
    //
    // Custos SAP é a EXCEÇÃO (05/08): virou cadastro único e compartilhado
    // do time (só ADM importa/cadastra/exclui, todo mundo vê) — pra isso
    // funcionar, a importação em lote também precisa chegar na nuvem. Volume
    // é ordens de grandeza menor que os outros 4 módulos (custo por
    // material/central/mês, não por lançamento), cabe tranquilo no limite
    // gratuito.
    //
    // Sincroniza os registros COMO FICARAM no state, não os recém-parseados:
    // _mergeDedup reaproveita o id do registro que já existia, então mandar
    // `parsed` (ids novos em folha) criava uma SEGUNDA linha na nuvem pro mesmo
    // central|material|ano|mês a cada reimportação. Como o boot substitui
    // state.custosSap pelo que vem do banco (syncCustosSapFromSupabase, "o
    // banco manda") e buildCustosSapIndex fica com o PRIMEIRO registro de cada
    // chave, a linha velha podia vencer a nova no lookup de custo. Passou a
    // importar de verdade em 14/08, quando a reimportação mensal do mesmo
    // período virou o fluxo normal (conciliação MARDH + MBEWH).
    if (modulo === 'Custos SAP' && typeof _custosSapSyncUpsertBatch === 'function') {
      // Só os de mês aberto — o registro de mês fechado que já existe tem a
      // mesma chave e iria junto, e a RLS recusaria o lote inteiro.
      const _fpsImportados = new Set((_custosLivres || []).map(_fpCustosSap));
      await _custosSapSyncUpsertBatch(_mergedResult.filter(r => _fpsImportados.has(_fpCustosSap(r))));
    }
  }

  if (!parsed.length) {
    toast('Nenhum registro válido encontrado', 'error');
    return;
  }

  // Calcula quantos registros foram de fato adicionados (não duplicados)
  const fpFnByModulo = {
    'Entrada':    _fpEntrada,
    'Saída':      _fpSaida,
    'Lançamento': _fpLancamento,
    'SAP':        _fpSap,
    'Custos SAP': _fpCustosSap,
  };
  const fpFn = fpFnByModulo[modulo];
  const stateArrayByModulo = {
    'Entrada':    state.entradas,
    'Saída':      state.saidas,
    'Lançamento': state.lancamentos,
    'SAP':        state.sap,
    'Custos SAP': state.custosSap,
  };
  // parsed contém os registros novos — contar quantos já existiam no state anterior
  // (state já foi atualizado, então comparamos com os parsed)
  const totalNovos   = parsed.length;
  const _incomingFps = fpFn ? new Set(parsed.map(fpFn)) : new Set();
  const _stateArr    = stateArrayByModulo[modulo] || [];
  // Registros novos = os que estão no state E cujo fp está nos incoming
  // (todos os incoming que passaram pelo filter)
  // Simplificado: mostrar total importado e deixar o sistema de dedup cuidar do resto
  extra._totalImportado = totalNovos;

  updateStep('Salvando e atualizando os painéis...');
  _lstepSet('imp-convert', 'done'); _lstepSet('imp-validate', 'done'); _lstepSet('imp-save', 'running'); _lbarSet(75);

  const _novosStr = extra._totalImportado !== undefined
    ? `${extra._totalImportado.toLocaleString('pt-BR')} registros processados`
    : 'Importação concluída';

  // Invalida os índices dos módulos que foram alterados
  if (modulo === 'Entrada')     { invalidateSearchIndex('entradas'); solPublicarFornecedores(); }
  if (modulo === 'Saída')       { invalidateSaidasIndex(); }
  if (modulo === 'Lançamento')  invalidateLancIndex();
  if (modulo === 'SAP')         invalidateSapIndex();

  const novosAdicionados = _importAddedCount;

  const importRecord = {
    id: importId, arquivo: fileName, modulo,
    registros: novosAdicionados, totalArquivo: parsed.length,
    dataHora: new Date().toLocaleString('pt-BR'),
    status: 'Processando', statusTip: 'Salvando no banco local...', createdAt: Date.now()
  };
  state.imports.unshift(importRecord);

  _lstepSet('imp-index', 'running'); _lbarSet(88);
  renderImports();
  renderModule(pageFromModulo(modulo));
  updateDashboard();
  await nextFrame();
  initResizable();
  _lstepSet('imp-save', 'done'); _lstepSet('imp-index', 'done'); _lbarSet(100);

  hideLoadingOverlay('Importação concluída');
  if (typeof loadingHideSteps === 'function') loadingHideSteps();

  if (novosAdicionados > 0) {
    toast(`${novosAdicionados.toLocaleString('pt-BR')} novo${novosAdicionados !== 1 ? 's' : ''} registro${novosAdicionados !== 1 ? 's' : ''} importado${novosAdicionados !== 1 ? 's' : ''} de "${fileName}"`);
  } else {
    toast(`Nenhum registro novo encontrado em "${fileName}" — todos já estavam no sistema`, 'info');
  }

  // Pares que a MARDH trouxe e a MBEWH não cobriu: entram com custo zerado
  // (decisão do Hugo, 14/08 — importar e sinalizar, não descartar estoque).
  if (extra._semCusto > 0) {
    toast(`${extra._semCusto.toLocaleString('pt-BR')} par(es) central × material sem custo na MBEWH — importados com custo zerado e sinalizados na tabela.`, 'info');
  }
  if (_fechadosIgnorados > 0) {
    toast(`${_fechadosIgnorados.toLocaleString('pt-BR')} registro(s) de período fechado (${[..._fechadosMeses].join(', ')}) NÃO foram importados — o mês está travado. Para importá-los, o ADM precisa reabrir o período.`, 'error');
  }

  // Persiste em background e atualiza status sem bloquear a UI
  persistStateNow().then(ok => {
    const rec = state.imports.find(r => r.id === importId);
    if (!rec) return;
    if (novosAdicionados === 0) {
      rec.status = 'Já existia';
      rec.statusTip = 'Todos os registros já estavam no sistema';
    } else if (ok !== false) {
      rec.status = 'Salvo';
      rec.statusTip = `${novosAdicionados.toLocaleString('pt-BR')} registros salvos com sucesso`;
    } else {
      rec.status = 'Sem persistência';
      rec.statusTip = 'Não foi possível salvar no banco local. Os dados existem nesta sessão mas serão perdidos ao recarregar.';
    }
    renderImports();
    // Fase 4 — Etapa 3: sincroniza o log já com o status definitivo.
    if (typeof _importsSyncUpsert === 'function') _importsSyncUpsert(rec);
    // Erros de saldo: SAP/Saídas novos refazem as OS pendentes e os erros (sem refazer a análise).
    if ((modulo === 'Saída' || modulo === 'SAP') && novosAdicionados && typeof errosSaldoAposDados === 'function') errosSaldoAposDados();
  }).catch(() => {
    const rec = state.imports.find(r => r.id === importId);
    if (rec) {
      rec.status = 'Sem persistência';
      rec.statusTip = 'Falha ao salvar no banco local.';
      renderImports();
      if (typeof _importsSyncUpsert === 'function') _importsSyncUpsert(rec);
    }
  });
  } catch(outerErr) {
    if (outerErr?.message === '__IMPORT_ABORTED__') {
      hideLoadingOverlay('Importação abortada');
      toast(`Importação de "${fileName}" abortada pelo usuário.`, 'info');
      state.imports.unshift({
        id: importId,
        arquivo: fileName,
        modulo,
        registros: 0,
        totalArquivo: rows.length,
        dataHora: new Date().toLocaleString('pt-BR'),
        status: 'Abortado',
        statusTip: `Abortado — nenhum dado foi importado (arquivo continha ${rows.length.toLocaleString('pt-BR')} registros)`,
        createdAt: Date.now()
      });
      persist({ semSap: true, semMeses: true });
      renderImports();
    } else {
      throw outerErr;
    }
  } finally {
    // Durante o batch, o fuzzy match ficava desligado (_batchImportMode) —
    // textos brutos que não bateram exato com o cadastro de Materiais
    // ficaram gravados sem padronização. Agora que o batch terminou,
    // reaplica a padronização completa (fuzzy incluso) sobre os módulos
    // recém-importados, para não depender da próxima edição manual do
    // cadastro de Materiais para corrigir isso. Roda ANTES de zerar
    // _batchImportMode ser observável por outros fluxos concorrentes, mas
    // findMaterialMatch já checa _batchImportMode a cada chamada, então
    // precisamos desligar a flag primeiro para o fuzzy scan funcionar.
    _batchImportMode = false;
    const _stateModuloBkp = pageFromModulo(modulo); // 'Entrada' -> 'entradas', etc. — usado também no backup condensado abaixo
    if (typeof reaplicarPadronizacaoMateriais === 'function') {
      try {
        if (['entradas', 'saidas', 'lancamentos', 'sap'].includes(_stateModuloBkp)) {
          reaplicarPadronizacaoMateriais([_stateModuloBkp]);
        }
      } catch (err) {
        console.warn('[Importação] Falha ao reaplicar padronização de materiais pós-batch:', err);
      }
    }
    // Backup condensado na nuvem (27/07) — gatilho automático principal:
    // roda logo após qualquer importação em lote de um dos 5 módulos
    // grandes, que é justamente o momento em que o volume que NUNCA
    // sincroniza linha a linha (ver decisão de 27/07 em import.js) muda
    // de verdade. Em segundo plano, não bloqueia nem atrasa a conclusão
    // da importação — falha (rede fora, navegador sem suporte) só gera
    // um aviso no console, nunca interrompe o fluxo do analista.
    //
    // BLINDAGEM (28/07): só dispara se ALGO novo foi realmente
    // adicionado (_importAddedCount > 0). Reimportar o mesmo arquivo (0
    // registros novos, dedup funcionando corretamente) não deve gerar um
    // backup condensado novo — mesmo com o createdAt já preservado
    // acima (_mergeDedup), o merge ainda pode reordenar o array
    // (registros batidos voltam na ordem do arquivo reimportado, não na
    // ordem em que já estavam), o que sozinho já produziria chunks
    // comprimidos diferentes pros mesmos dados. Sem essa checagem, cada
    // reimportação do mesmo arquivo desperdiçava espaço no Storage.
    if (typeof _cbUploadModulo === 'function' && CLOUD_BACKUP_MODULOS.includes(_stateModuloBkp) && _importAddedCount > 0) {
      _cbUploadModulo(_stateModuloBkp);
    }
    _importAborted = false;
    const _abortRowEnd = document.getElementById('loading-abort-row');
    if (_abortRowEnd) _abortRowEnd.style.display = 'none';
    const _abortBtn = document.getElementById('loading-abort-btn');
    if (_abortBtn) { _abortBtn.disabled = false; _abortBtn.innerHTML = '<i class="ti ti-x"></i> Abortar importação'; }
  }
}

// ─── Detecção automática da linha de cabeçalho para o MB51 do SAP ───────────
// O relatório MB51 exportado do SAP costuma ter linhas de título/metadados
// ANTES da linha de cabeçalho real das colunas. Esta função varre as primeiras
// linhas em busca de palavras-chave típicas do cabeçalho do MB51.
function detectSapHeaderRow(rows) {
  // Palavras-chave que tipicamente aparecem no cabeçalho real do MB51
  const SAP_HEADER_KEYWORDS = [
    // Nomes exatos mais comuns no MB51
    'nome do usuario', 'nome do usuário', 'usuario', 'usuário', 'user',
    'tipo de movimento', 'tp.mv', 'tp. mv', 'tipo', 'movimento',
    'texto breve material', 'texto breve', 'material',
    'quantidade', 'qtde', 'qtd.',
    'montante em mi', 'montante', 'valor',
    'centro', 'deposito', 'depósito',
    'data do documento', 'data de lancamento', 'data de lançamento', 'data de entrada',
    'data', 'date', 'dt.',
    'doc.material', 'referencia', 'referência'
  ];

  const normalize = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

  // Testa se uma linha parece ser cabeçalho: ≥3 colunas contendo keywords
  const looksLikeHeader = (row) => {
    const cells = row.map(normalize).filter(Boolean);
    if (cells.length < 3) return false;
    let hits = 0;
    for (const cell of cells) {
      if (SAP_HEADER_KEYWORDS.some(kw => cell.includes(kw))) hits++;
    }
    return hits >= 2;
  };

  // Varre as primeiras 20 linhas
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    if (looksLikeHeader(rows[i])) return i;
  }
  // Fallback: linha 0 (comportamento anterior)
  return 0;
}

// ─── Mapeia índices de coluna do MB51 por nome ────────────────────────────
// Permite que a importação SAP funcione independentemente da ordem das colunas
// ou de colunas extras presentes no arquivo exportado.
function buildSapColumnMap(headerRow) {
  const normalize = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const map = {};

  // Cada campo possui duas listas de aliases:
  //   exact  → o cabeçalho normalizado deve ser IGUAL ao alias (match exato)
  //   starts → o cabeçalho normalizado deve COMEÇAR com o alias
  //            (nunca "includes" puro para evitar que "doc.material" capture "material")
  // A resolução é feita em dois passos: primeiro todos os exatos, depois todos os starts.
  // Isso garante que "texto breve material" (exato) seja mapeado para `material` antes de
  // qualquer tentativa de match parcial, e que "doc.material" nunca seja confundido com
  // a descrição do material.
  const COL_DEFS = {
    usuario:   {
      exact:  ['nome do usuario', 'nome do usuário', 'usuario', 'usuário', 'user', 'nome usuario'],
      starts: ['nome do usu', 'nome usu']
    },
    movimento: {
      exact:  ['tipo de movimento', 'tp.mv', 'tp. mv', 'tpmv', 't.mv', 'movimento', 'mov', 'mvt',
               'tipo mov', 'tipo mvt'],
      starts: ['tipo de mov', 'tipo mov', 'tp.mv', 'tp. mv']
    },
    txtMov:    {
      exact:  ['txt.tipo movimento', 'txt. tipo movimento', 'texto tipo movimento', 'descricao movimento',
               'descrição movimento', 'texto movimento', 'txt movimento'],
      starts: ['txt.tipo mov', 'txt. tipo mov', 'texto tipo mov', 'texto mov']
    },
    ref:       {
      exact:  ['referencia', 'referência', 'ref.doc.', 'ref. doc.', 'ref doc', 'nro.ref.', 'nro. ref.', 'ref'],
      starts: ['referenc', 'ref.doc', 'ref. doc', 'nro.ref', 'nro. ref']
    },
    documento: {
      exact:  ['doc.material', 'doc. material', 'documento', 'doc.mat.', 'doc. mat.',
               'num.doc.mat.', 'num doc mat', 'doc material', 'doc migo', 'doc.migo'],
      starts: ['doc.mat', 'doc. mat', 'num.doc.mat', 'doc material', 'doc migo', 'doc.migo']
    },
    // Pedido de compra (EBELN) — coluna "Pedido" do MB51. Fica ANTES de
    // `documento` na tabela, mas a ordem aqui não importa: o mapa é por nome
    // de cabeçalho. Os aliases não colidem com `documento` porque este casa
    // por "doc.*" e nunca por "pedido".
    pedido:    {
      exact:  ['pedido', 'no.pedido', 'nro.pedido', 'nro. pedido', 'num.pedido', 'num pedido',
               'n.pedido', 'nº pedido', 'no pedido', 'pedido de compra', 'documento de compras',
               'doc.compras', 'doc. compras', 'purchase order'],
      starts: ['pedido', 'nro.pedido', 'nro. pedido', 'num.pedido', 'num pedido',
               'documento de compra', 'doc.compras', 'doc. compras', 'purchase order']
    },
    central:   {
      exact:  ['centro', 'central', 'plant', 'filial', 'unidade'],
      starts: ['centro', 'plant']
    },
    deposito:  {
      exact:  ['deposito', 'depósito', 'dep', 'almoxarifado', 'sloc', 'estoque', 'storage location'],
      starts: ['deposito', 'depósito', 'almox', 'storage loc']
    },
    dtDoc:     {
      exact:  ['data do documento', 'dt.doc.', 'dt. doc.', 'data doc', 'data documento', 'posting date'],
      starts: ['data do doc', 'dt.doc', 'dt. doc', 'data doc']
    },
    dtLanc:    {
      exact:  ['data de lancamento', 'data de lançamento', 'dt.lancamento', 'dt. lancamento',
               'data lancamento', 'data lançamento', 'dt.lanc.', 'dt. lanç.', 'entry date'],
      starts: ['data de lanc', 'data de lança', 'dt.lanc', 'dt. lanc', 'data lanc', 'data lança']
    },
    dtReg:     {
      exact:  ['data de entrada', 'dt.registro', 'dt. registro', 'data registro',
               'dt.reg.', 'dt. reg.', 'creation date'],
      starts: ['data de entrada', 'dt.reg', 'dt. reg', 'data reg', 'creation date']
    },
    material:  {
      exact:  ['texto breve material', 'texto breve do material', 'texto breve',
               'descricao material', 'descrição material', 'short text',
               'material description', 'material text'],
      starts: ['texto breve', 'descricao material', 'descrição material', 'short text',
               'material desc', 'material text']
    },
    peso:      {
      exact:  ['quantidade', 'qtde', 'qtd.', 'qtd', 'qty', 'quantidade em um.',
               'quant.', 'quantidade em um'],
      starts: ['quantidade', 'qtde', 'qtd', 'qty', 'quant']
    },
    um:        {
      exact:  ['umb', 'u.m.b.', 'um base', 'um', 'u.m.', 'unid.', 'unidade', 'unit'],
      starts: ['u.m.b', 'u.m.', 'unid']
    },
    valorTotal:{
      exact:  ['montante em mi', 'montante em moeda interna', 'montante em moeda local',
               'montante', 'val.em mo.co.', 'val. em mo.co.',
               'valor total', 'valor', 'amount in lc', 'val.mo.co.', 'total'],
      starts: ['montante em mi', 'montante em mo', 'montante', 'val.em mo', 'val. em mo',
               'valor total', 'amount in lc', 'val.mo.co']
    }
  };

  // Passo 1 — match exato para todos os campos
  headerRow.forEach((cell, idx) => {
    const norm = normalize(cell);
    for (const [field, { exact }] of Object.entries(COL_DEFS)) {
      if (map[field] !== undefined) continue;
      if (exact.some(a => norm === a)) {
        map[field] = idx;
      }
    }
  });

  // Passo 2 — match startsWith apenas para campos ainda não mapeados
  headerRow.forEach((cell, idx) => {
    const norm = normalize(cell);
    for (const [field, { starts }] of Object.entries(COL_DEFS)) {
      if (map[field] !== undefined) continue;
      if (starts.some(a => norm.startsWith(a))) {
        map[field] = idx;
      }
    }
  });

  return map;
}

// ─── Mapeamento de colunas para Entradas ────────────────────────────────────
// Cada campo pode ter várias "camadas" (tiers) de sinônimos. A camada 0 de TODOS os campos
// é testada, em todas as colunas do arquivo, antes de qualquer campo avançar para a camada 1.
// Isso garante prioridade real (ex.: CNPJ Comprador sempre vence Central Compradora) independente
// da ordem física das colunas no arquivo — e não apenas "primeira coluna que aparecer".
// Colunas extras das Entradas (aba Custos): [campo, conversão]. Na planilha
// padrão ficam em F (CNPJ FORNECEDOR) e W–AD (frete), mas só são lidas pelo
// CABEÇALHO, sem fallback de posição: planilha antiga com outro layout
// gravaria lixo em ~1 mi de linhas. O frete só é guardado por enquanto; o
// cálculo de custo com frete vem depois.
const _entTxt = v => String(v ?? '').trim();
const _entCnpj = v => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 12 && d.length < 14 ? d.padStart(14, '0') : d; // Excel come zeros à esquerda
};
const ENTRADA_EXTRAS = [
  ['cnpjFornecedor',     _entCnpj],
  ['freteTipo',          _entTxt],
  ['transportadora',     _entTxt],
  ['cnpjTransportadora', _entCnpj],
  ['freteData',          v => { const d = fmtDate(v); return d === '—' ? '' : d; }],
  ['freteNumero',        _entTxt],
  ['freteTotal',         v => num(v)],
  ['freteChave',         v => String(v ?? '').replace(/\D/g, '')],
  // Chave de acesso da NF (aba Acordos: central da nota mãe/filha; e tira as
  // notas mães da base dos analistas de estoque — base-compartilhada.js).
  ['chave',              v => String(v ?? '').replace(/\D/g, '')],
];

function buildEntradaColumnMap(headerRow) {
  const n = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const norms = headerRow.map(n);
  const map = {};
  const usedIdx = new Set();

  // Campos da aba Custos primeiro: no tier 0 eles pegam a coluna antes que um
  // sinônimo solto de outro campo (ex.: 'total' de valorTotal) a roube.
  const defs = {
    cnpjFornecedor:     [['cnpj fornecedor','cnpj do fornecedor','cnpj forn']],
    freteTipo:          [['tipo de frete','tipo frete']],
    cnpjTransportadora: [['cnpj transportadora','cnpj da transportadora','cnpj transp']],
    transportadora:     [['transportadora']],
    freteData:          [['data frete','data do frete','dt frete']],
    freteNumero:        [['nº frete','n° frete','no frete','nro frete','numero frete','número frete']],
    freteTotal:         [['total frete','valor frete','vl frete']],
    freteChave:         [['chave frete','chave do frete']],
    chave:              [['chave de acesso','chave acesso','chave da nf','chave nf','chave nfe','chave da nota']],
    centralCompra:  [
      ['cnpj comprador','cnpj do comprador','cnpj compra','cnpj da compra','cnpj central compra','cnpj filial compra'],
      ['central compra','central de compra','central compradora','c. compra','compra','centro compra'],
    ],
    centralDestino: [
      ['central destino','central de destino','central descarga','central de descarga','central entrada','c. destino','c. descarga','destino','centro destino'],
    ],
    nf:             [['nf','nota fiscal','n.f.','numero nf','nro. nf','nro nf','num. nf','num nf','documento']],
    dtEmissao:      [['dt emissao','dt. emissao','data emissao','data de emissão','dt emissão','data emissão','emissao','emissão']],
    dtDescarga:     [['dt descarga','dt. descarga','data descarga','data de descarga','descarga','dt.descarga']],
    fornecedor:     [['fornecedor','supplier','forn.','forn']],
    categoria:      [['categoria','category','cat.','cat']],
    material:       [['material','descricao material','descrição material','produto','item','mat.']],
    peso:           [['peso','quantidade','qtde','qtd','weight','qty','peso (kg)','quant.']],
    um:             [['um','u.m.','unidade','unit','und']],
    custo:          [['custo','custo unit','custo unitario','custo unitário','preco','preço','unit price','valor unit']],
    valorTotal:     [['valor total','total','valor','amount','montante','vl total','vl. total']],
  };

  const maxTiers = Math.max(...Object.values(defs).map(t => t.length));

  for (let tier = 0; tier < maxTiers; tier++) {
    for (const [field, tiers] of Object.entries(defs)) {
      if (map[field] !== undefined) continue;
      const synonyms = tiers[tier];
      if (!synonyms) continue;
      for (let idx = 0; idx < norms.length; idx++) {
        if (usedIdx.has(idx)) continue;
        const norm = norms[idx];
        if (synonyms.some(a => norm === a || norm.startsWith(a))) {
          map[field] = idx;
          usedIdx.add(idx);
          break;
        }
      }
    }
  }

  // Índices já reconhecidos ficam disponíveis para o import.js/dashboard.js evitar
  // que um fallback fixo (posicional) roube uma coluna que já pertence a outro campo.
  map.__usedIdx = usedIdx;
  return map;
}


function buildSaidaColumnMap(headerRow) {
  const n = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const map = {};
  const defs = {
    central:    { exact: ['central','centro','filial','unidade','plant'] },
    dtEmissao:  { exact: ['dt emissao','dt. emissao','data emissao','data emissão','dt emissão','emissao','emissão','data','dt.','dt'] },
    os:         { exact: ['os','ordem de servico','ordem de serviço','ordem serv','o.s.','num os','nro os','nr os'] },
    contrato:   { exact: ['contrato','contract','num contrato','nro contrato'] },
    categoria:  { exact: ['categoria','category','cat'] },
    // O arquivo tem CLIENTE e FORNECEDOR separados: cada um na sua (Hugo, 11/12/2026).
    fornecedor: { exact: ['fornecedor','supplier'] },
    cliente:    { exact: ['cliente','customer'] },
    material:   { exact: ['material','produto','item','descricao','descrição','mat.'] },
    // Peso = "Total Real" (col. K); custo = "MÉDIA R$ POR KG" (col. L).
    // Valor total não é lido: sempre peso × custo no processamento.
    peso:       { exact: ['total real'] },
    um:         { exact: ['um','u.m.','unidade','unit'] },
    custo:      { exact: ['media r$ por kg','media r$'] },
  };
  headerRow.forEach((cell, idx) => {
    const norm = n(cell);
    for (const [field, { exact }] of Object.entries(defs)) {
      if (map[field] !== undefined) continue;
      if (exact.some(a => norm === a || norm.startsWith(a))) map[field] = idx;
    }
  });
  return map;
}

function buildLancamentoColumnMap(headerRow) {
  const n = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const map = {};
  const defs = {
    dtLanc:     { exact: ['data','data lancamento','data lançamento','dt lancamento','dt lançamento','dt.','dt lanc','dt. lanc','data lanc','dt. lancamento'],
                  starts: ['data'] },
    central:    { exact: ['central','centro','filial','unidade','plant','central estoque'] },
    fornecedor: { exact: ['fornecedor'] },
    material:   { exact: ['material','produto','item','descricao','descrição','mat.','material | fornecedor',
                          'mcc','cod material','codigo material','código material','cod. material'] },
    categoria:  { exact: ['categoria','category','cat'] },
    peso:       { exact: ['peso','estoque','saldo','quantidade','qtde','weight','qty'],
                  starts: ['estoque','peso','saldo','quant'] },
    custo:      { exact: ['custo','custo unit','custo unitario','preco','preço','valor unit',
                          'preco medio','preço medio','preco medio (kg)','preço médio (kg)',
                          'custo medio','custo médio'],
                  starts: ['custo','preco','preço'] },
    valorTotal: { exact: ['valor total','total','valor','amount','montante'] },
  };
  headerRow.forEach((cell, idx) => {
    const norm = n(cell);
    for (const [field, { exact, starts = [] }] of Object.entries(defs)) {
      if (map[field] !== undefined) continue;
      if (exact.some(a => norm === a) || starts.some(a => norm.startsWith(a))) map[field] = idx;
    }
  });
  return map;
}

// Helper: detecta linha de cabeçalho nas primeiras 15 linhas
function detectModuleHeaderRow(rows, requiredFields, minHits = 2) {
  const n = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const cells = (rows[i] || []).map(n).filter(Boolean);
    let hits = 0;
    for (const cell of cells) {
      if (requiredFields.some(f => cell.includes(f))) hits++;
    }
    if (hits >= minHits) return i;
  }
  return 0;
}

// ── Parser CSV nativo — sem XLSX, suporta milhões de linhas ─────────────
// Suporta delimitadores , e ; e campos com aspas duplas.
// Retorna array de arrays (mesmo formato do sheet_to_json header:1).
function _parseCsvToRows(text) {
  const lines = text.split(/\r?\n/);
  if (!lines.length) return [];

  // Detecta delimitador: conta ocorrências de , e ; na primeira linha
  const first = lines[0] || '';
  const delim = (first.split(';').length > first.split(',').length) ? ';' : ',';

  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    rows.push(_parseCsvLine(line, delim));
  }
  return rows;
}

function _parseCsvLine(line, delim) {
  const cells = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i+1] === '"') { cur += '"'; i++; }
      else inQuote = !inQuote;
    } else if (ch === delim && !inQuote) {
      cells.push(_csvCellValue(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(_csvCellValue(cur));
  return cells;
}

function _csvCellValue(s) {
  const t = s.trim();
  if (t === '') return '';
  // Retorna como string — num() no processamento já trata a conversão
  // Tentar converter aqui causa erros com datas e códigos numéricos
  return t;
}

// MARDH lida e aguardando a MBEWH ({ rows, fileName }) — ver handleImport.
// Só em memória, de propósito: recarregar a página descarta e o analista
// recomeça pelos dois arquivos, o que é preferível a persistir metade de uma
// importação que ainda não foi conciliada.
let _csMardhStage = null;

function _csUpdateImportCard() {
  const label = document.getElementById('dz-custos-sap-mardh-label');
  const zone  = document.getElementById('dz-custos-sap-mbewh');
  if (!label || !zone) return;
  label.textContent = _csMardhStage
    ? `1º — MARDH: ${_csMardhStage.fileName} (${_csMardhStage.rows.length.toLocaleString('pt-BR')} linhas)`
    : '1º — MARDH (estoque)';
  zone.style.opacity = _csMardhStage ? '' : '.45';
  zone.style.pointerEvents = _csMardhStage ? '' : 'none';
}

async function handleImport(event, modulo) {
  const file = event.target.files?.[0];
  if (!file) return;
  // Boot com a tela aberta ainda sincronizando: a mescla do boot pode
  // descartar uma importação que ainda não chegou à nuvem (restoreAndRender).
  if (window._bootSyncDesde) {
    event.target.value = '';
    toast('Aguarde terminar a sincronização (aviso no canto da tela) para importar.', 'error');
    return;
  }
  if (typeof XLSX === 'undefined') {
    toast('Biblioteca XLSX não carregada. Verifique a conexão.', 'error');
    return;
  }

  // Entradas/Saídas = base compartilhada (base-compartilhada.js): só admin +
  // insumos importam, e o insumos só depois que o ADM publicou a base (antes
  // disso a importação dele ficaria só no navegador dele).
  const _baseES = modulo === 'Entrada' || modulo === 'Saída';
  if (_baseES && !basePodeEditar()) {
    event.target.value = '';
    toast('Entradas e Saídas são importadas pelo setor de Insumos — você recebe os dados automaticamente.', 'error');
    return;
  }
  if (_baseES && window.currentUser?.role === 'insumos' && !baseAtiva()) {
    event.target.value = '';
    toast('A base compartilhada de Entradas/Saídas ainda não foi publicada pelo administrador.', 'error');
    return;
  }

  // Perfil insumos não tem a padronização de centrais/materiais — quem recebe
  // reaplica a sua sobre o nome original (base-compartilhada.js).
  if (!hasRequiredReferenceData() && window.currentUser?.role !== 'insumos') {
    showImportPrereqMessage();
    return;
  }

  showLoadingOverlay(`Importando ${modulo}`, 'Lendo o arquivo selecionado...');
  if (typeof loadingShowSteps === 'function') loadingShowSteps([
    { id: 'imp-read',    icon: 'ti-file-spreadsheet', label: 'Lendo o arquivo' },
    { id: 'imp-header',  icon: 'ti-table',            label: 'Detectando cabeçalho' },
    { id: 'imp-convert', icon: 'ti-transform',        label: 'Convertendo registros' },
    { id: 'imp-validate',icon: 'ti-shield-check',     label: 'Validando dados' },
    { id: 'imp-save',    icon: 'ti-device-floppy',    label: 'Salvando no banco local' },
    { id: 'imp-index',   icon: 'ti-list-search',      label: 'Atualizando índices' },
  ]);

  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      _lstepSet('imp-read', 'running'); _lbarSet(5);
      updateLoadingOverlay('Lendo planilha e extraindo linhas...', `Importando ${modulo}`, 'Interpretando a estrutura do arquivo...');

      const isCsv = file.name.toLowerCase().endsWith('.csv');
      let rows;
      let sheetUsed = isCsv ? 'CSV' : '—'; // disponível para logs fora do bloco else

      if (isCsv) {
        // ── CSV: lido como texto diretamente (readAsText já decodificou o encoding) ──
        updateLoadingOverlay('Lendo CSV...', `Importando ${modulo}`, 'Processando linhas...');
        const text = typeof e.target.result === 'string'
          ? e.target.result
          : new TextDecoder('windows-1252').decode(e.target.result);
        rows = _parseCsvToRows(text);
        console.info('[Import] CSV lido. Linhas:', rows.length, '| Amostra linha 0:', rows[0]);
      } else {
        // ── XLSX: leitura completa ──────────────────────────────────────────
        let wb;
        try {
          wb = XLSX.read(e.target.result, { type: 'array', cellDates: false, dense: false });
          console.info('[Import] Workbook lido. Abas:', wb.SheetNames);
        } catch (readErr) {
          console.error('[Import] Erro na leitura do arquivo:', readErr);
          throw new Error('Não foi possível ler o arquivo Excel: ' + (readErr.message || String(readErr)));
        }

        if (!wb || !wb.SheetNames || wb.SheetNames.length === 0) {
          toast('Arquivo inválido ou corrompido: nenhuma planilha encontrada.', 'error');
          hideLoadingOverlay('Falha na importação');
          event.target.value = '';
          return;
        }

        // ── Seleção da aba ──────────────────────────────────────────────────
        let sheetName = wb.SheetNames[0];
        if (modulo === 'SAP' && wb.SheetNames.length > 1) {
          const sapSheetHints = ['mb51', 'sap', 'movimentacao', 'movimentações', 'dados', 'data', 'sheet1', 'planilha1'];
          const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          const found = wb.SheetNames.find(n => sapSheetHints.some(h => norm(n).includes(h)));
          if (found) sheetName = found;
        }

        // Usar chave real de wb.Sheets (encoding pode divergir de SheetNames)
        const realKey = Object.keys(wb.Sheets).find(k => !k.startsWith('!') && k.trim() === sheetName.trim())
                     || Object.keys(wb.Sheets).find(k => !k.startsWith('!'))
                     || sheetName;
        sheetUsed = realKey;
        console.info('[Import] Aba:', realKey);

        // BLINDAGEM (28/07): já vimos, num arquivo real de exportação do
        // SAP, o nome da aba em wb.SheetNames não bater com NENHUMA chave
        // de wb.Sheets (nem exata nem por fallback) — provável diferença
        // de encoding/caractere invisível introduzida pela ferramenta que
        // gerou o arquivo. Sem esta checagem, wb.Sheets[realKey] vinha
        // undefined e quebrava lá na frente com um TypeError nativo
        // confuso ("Cannot convert undefined or null to object"), sem
        // dar nenhuma pista do que fazer. Agora para aqui, de forma
        // controlada, com uma mensagem que o analista consegue agir.
        if (!wb.Sheets[realKey]) {
          throw new Error(`Não foi possível localizar os dados da aba "${realKey}" neste arquivo — pode ser um problema na exportação. Tente reexportar o arquivo na origem (SAP/sistema) e importar de novo.`);
        }

        const ws = sanitizeWorksheet(wb.Sheets[realKey]);
        rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
      }

      if (!rows || rows.length < 2) {
        toast('O arquivo parece estar vazio ou não contém linhas de dados.', 'error');
        hideLoadingOverlay('Falha na importação');
        if (typeof loadingHideSteps === 'function') loadingHideSteps();
        event.target.value = '';
        return;
      }

      _lstepSet('imp-read', 'done'); _lstepSet('imp-header', 'running'); _lbarSet(20);

      let data;
      let extra = {};
      let fileLabel = file.name;

      if (modulo === 'SAP') {
        // Detecta automaticamente onde está a linha de cabeçalho real
        const headerIdx = detectSapHeaderRow(rows);
        const headerRow = rows[headerIdx] || [];
        const colMap = buildSapColumnMap(headerRow);
        // Dados começam na linha seguinte ao cabeçalho
        data = rows.slice(headerIdx + 1).filter(r => r.some(c => c !== '' && c !== null && c !== undefined));
        extra = { sapColMap: colMap, sapHeaderFound: headerIdx, isCsv };

        // Log diagnóstico no console — abra o DevTools (F12) para ver detalhes
        console.info('[SAP Import] ✓ Fonte:', sheetUsed);
        console.info('[SAP Import] ✓ Cabeçalho detectado na linha:', headerIdx, '| Conteúdo:', rows[headerIdx]);
        console.info('[SAP Import] ✓ Mapeamento de colunas:', colMap);
        console.info('[SAP Import] ✓ Total de linhas de dados (após cabeçalho):', data.length);
        console.info('[SAP Import] ✓ Amostra da 1ª linha de dados:', data[0]);

        if (data.length === 0) {
          toast('Nenhuma linha de dados encontrada. Verifique se o arquivo é o MB51 correto.', 'error');
          hideLoadingOverlay('Falha na importação');
          event.target.value = '';
          return;
        }
      } else if (modulo === 'Lançamento') {
        // ── Etapa 1: detecção automática do cabeçalho ──────────────────────
        // O arquivo de Lançamentos pode vir com N linhas de metadados antes do
        // cabeçalho real (ex: período, responsável, central…). Reutilizamos
        // detectModuleHeaderRow — a mesma lógica já usada no SAP — para varrer
        // as primeiras 15 linhas e encontrar onde começa o cabeçalho real.
        const lancHeaderFields = ['data', 'central', 'material', 'mcc', 'categoria', 'estoque', 'preco', 'preço'];
        const headerIdx = detectModuleHeaderRow(rows, lancHeaderFields, 2);
        const headerRow = rows[headerIdx] || [];
        const colMap    = buildLancamentoColumnMap(headerRow);

        data  = rows.slice(headerIdx + 1).filter(r => r.some(c => c !== '' && c !== null && c !== undefined));
        extra = { colMap, lancHeaderFound: headerIdx, isCsv };

        console.info('[Lançamento Import] ✓ Cabeçalho detectado na linha:', headerIdx, '| Conteúdo:', headerRow);
        console.info('[Lançamento Import] ✓ Mapeamento de colunas:', colMap);
        console.info('[Lançamento Import] ✓ Total de linhas de dados:', data.length);
        console.info('[Lançamento Import] ✓ Amostra da 1ª linha:', data[0]);

        if (data.length === 0) {
          toast('Nenhuma linha de dados encontrada no arquivo de Lançamentos.', 'error');
          hideLoadingOverlay('Falha na importação');
          event.target.value = '';
          return;
        }
      } else if (modulo === 'Entrada') {
        // O cabeçalho de Entradas é sempre a primeira linha (sem metadados antes).
        const headerRow = rows[0] || [];
        const colMap    = buildEntradaColumnMap(headerRow);

        data  = rows.slice(1).filter(r => r.some(c => c !== '' && c !== null && c !== undefined));
        extra = { colMap, isCsv };

        console.info('[Entrada Import] ✓ Cabeçalho:', headerRow);
        console.info('[Entrada Import] ✓ Mapeamento de colunas:', colMap);
        console.info('[Entrada Import] ✓ Total de linhas de dados:', data.length);
        console.info('[Entrada Import] ✓ Amostra da 1ª linha:', data[0]);
      } else if (modulo === 'Saída') {
        // BUG CORRIGIDO (Etapa 6): faltava este ramo — Saída caía no `else`
        // genérico sem colMap, e processImportedRows sempre usava o fallback
        // posicional fixo (buildSaidaColumnMap existia mas nunca era chamada).
        // Mesmo padrão de Entrada: cabeçalho é sempre a primeira linha.
        const headerRow = rows[0] || [];
        const colMap    = buildSaidaColumnMap(headerRow);

        data  = rows.slice(1).filter(r => r.some(c => c !== '' && c !== null && c !== undefined));
        extra = { colMap, isCsv };

        console.info('[Saída Import] ✓ Cabeçalho:', headerRow);
        console.info('[Saída Import] ✓ Mapeamento de colunas:', colMap);
        console.info('[Saída Import] ✓ Total de linhas de dados:', data.length);
        console.info('[Saída Import] ✓ Amostra da 1ª linha:', data[0]);
      } else {
        data = rows.slice(1).filter(r => r.some(c => c !== '' && c !== null && c !== undefined));
      }

      // Custos SAP virou importação de DOIS arquivos (14/08) — os dois caem no
      // else genérico acima (cabeçalho na linha 1). A MARDH só fica em memória
      // aqui: nada é gravado enquanto a MBEWH não chegar, senão uma desistência
      // no meio deixaria estoque sem custo no banco. A MBEWH então reassume a
      // identidade 'Custos SAP' e passa a MARDH como `rows` — ela é quem manda
      // no universo de central × material × período, então é ela que dirige o
      // loop de processImportedRows.
      // Trocar os dois arquivos de lugar não geraria erro nenhum: os layouts
      // são parecidos e a MBEWH também tem estoque na coluna 5 — a importação
      // invertida gravaria custo e estoque errados EM SILÊNCIO. O que separa
      // os dois é a coluna 2: Depósito na MARDH, Tipo de avaliação na MBEWH.
      if (modulo === 'MARDH' || modulo === 'MBEWH') {
        const temDeposito = normalizeText((rows[0] || [])[2]).includes('DEPOSITO');
        if (modulo === 'MARDH' && !temDeposito) throw new Error('Este arquivo não parece ser a MARDH — a 3ª coluna deveria ser "Depósito".');
        if (modulo === 'MBEWH' && temDeposito)  throw new Error('Este arquivo tem coluna "Depósito" — é a MARDH, não a MBEWH de custos.');
      }

      if (modulo === 'MARDH') {
        _csMardhStage = { rows: data, fileName: file.name };
        _csUpdateImportCard();
        toast(`MARDH lida: ${data.length.toLocaleString('pt-BR')} linhas. Agora selecione a MBEWH para concluir.`, 'info');
        event.target.value = '';
        return;
      }
      if (modulo === 'MBEWH') {
        if (!_csMardhStage) {
          toast('Importe primeiro a MARDH — é ela que define centrais, materiais, período e estoque.', 'error');
          event.target.value = '';
          return;
        }
        extra = { mbewhRows: data };
        fileLabel = `${_csMardhStage.fileName} + ${file.name}`;
        data = _csMardhStage.rows;
        modulo = 'Custos SAP';
      }

      _lstepSet('imp-header', 'done'); _lstepSet('imp-convert', 'running'); _lbarSet(35);
      updateLoadingOverlay('Aplicando a importação no sistema...', `Importando ${modulo}`, 'Gravando dados no armazenamento local...');
      await processImportedRows(modulo, data, fileLabel, extra);
      // Só limpa depois de gravar: se a importação falhar ou for abortada, a
      // MARDH continua em memória e basta reescolher a MBEWH.
      if (modulo === 'Custos SAP') { _csMardhStage = null; _csUpdateImportCard(); }
      event.target.value = '';
    } catch (err) {
      if (err?.message === '__IMPORT_ABORTED__') {
        // Abort tratado silenciosamente
      } else {
        console.error('[Import Error]', modulo, err);
        const msg = (err && err.message) ? err.message : String(err);
        const shortMsg = msg.length > 100 ? msg.slice(0, 100) + '…' : msg;
        toast('Erro ao processar: ' + shortMsg, 'error');
      }
    } finally {
      hideLoadingOverlay('Importação concluída');
      if (typeof loadingHideSteps === 'function') loadingHideSteps();
    }
  };
  reader.onerror = () => {
    toast('Não foi possível ler o arquivo selecionado', 'error');
    hideLoadingOverlay('Falha na importação');
  };

  // CSV: tenta latin-1 primeiro (encoding padrão de exports SAP em PT-BR)
  // XLSX: ArrayBuffer
  if (file.name.toLowerCase().endsWith('.csv')) {
    // Lê duas vezes se necessário: latin-1 para SAP BR, fallback UTF-8
    reader.readAsText(file, 'windows-1252');
  } else {
    reader.readAsArrayBuffer(file);
  }
}

function dgSwitchTab(tab) {
  document.querySelectorAll('.dg-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.dg-tab-pane').forEach(p => p.classList.remove('active'));
  const btn  = document.getElementById('dg-tab-btn-' + tab);
  const pane = document.getElementById('dg-pane-' + tab);
  if (btn)  btn.classList.add('active');
  if (pane) pane.classList.add('active');

  // Controle de Corte usa o período do cabeçalho unificado do DG
  if (tab === 'corte') {
    const iniStr = document.getElementById('dg-dt-ini')?.value;
    const fimStr = document.getElementById('dg-dt-fim')?.value;
    if (iniStr && fimStr && typeof rodarControleAgregadosPorPeriodo === 'function') {
      const dtIni = new Date(iniStr + 'T00:00:00');
      const dtFim = new Date(fimStr + 'T23:59:59');
      if (!isNaN(dtIni) && !isNaN(dtFim)) rodarControleAgregadosPorPeriodo(dtIni, dtFim);
    }
  }
}
window.dgSwitchTab = dgSwitchTab;

// ── Modal: Giro & Cobertura — Detalhado (Centrais / Materiais) ─────────────
function dgGiroModalSwitchTab(tab) {
  const isCentrais = tab === 'centrais';
  document.getElementById('dg-giro-modal-panel-centrais').style.display  = isCentrais ? '' : 'none';
  document.getElementById('dg-giro-modal-panel-materiais').style.display = isCentrais ? 'none' : '';

  const btnCentrais  = document.getElementById('dg-giro-modal-tab-centrais');
  const btnMateriais = document.getElementById('dg-giro-modal-tab-materiais');
  if (btnCentrais)  btnCentrais.classList.toggle('btn-primary', isCentrais);
  if (btnMateriais) btnMateriais.classList.toggle('btn-primary', !isCentrais);

  // Busca é por aba — limpa e ajusta o placeholder ao trocar, evita filtro
  // "fantasma" aplicado num painel que o usuário nem está vendo mais.
  const searchEl = document.getElementById('dg-giro-modal-search');
  if (searchEl) {
    searchEl.value = '';
    searchEl.placeholder = isCentrais ? 'Buscar central...' : 'Buscar material...';
  }
  // Primeiro passo da legenda de fluxo acompanha a aba (a coluna muda de nome)
  const fluxoNomeEl = document.getElementById('dg-giro-fluxo-nome');
  if (fluxoNomeEl) fluxoNomeEl.textContent = isCentrais ? 'Central' : 'Material';
  dgGiroModalFilter('');
}
window.dgGiroModalSwitchTab = dgGiroModalSwitchTab;

function dgGiroModalFilter(value) {
  const isCentrais = document.getElementById('dg-giro-modal-panel-centrais')?.style.display !== 'none';
  const panel = document.getElementById(isCentrais ? 'dg-giro-central-body' : 'dg-giro-mat-todos-body');
  if (!panel) return;

  const q = normalizeText((value || '').trim());
  let visibleCount = 0;
  panel.querySelectorAll('.dg-giro-mat-row').forEach(row => {
    const name = row.querySelector('.dg-giro-mat-name')?.textContent || '';
    const match = !q || normalizeText(name).includes(q);
    row.style.display = match ? '' : 'none';
    if (match) visibleCount++;
  });

  let emptyMsg = panel.querySelector('.dg-giro-search-empty');
  if (q && !visibleCount) {
    if (!emptyMsg) {
      emptyMsg = document.createElement('div');
      emptyMsg.className = 'dg-giro-search-empty dg-empty-riscos';
      emptyMsg.innerHTML = '<i class="ti ti-search-off"></i><span>Nenhum resultado para essa busca.</span>';
      panel.appendChild(emptyMsg);
    }
    emptyMsg.style.display = '';
  } else if (emptyMsg) {
    emptyMsg.style.display = 'none';
  }
}
window.dgGiroModalFilter = dgGiroModalFilter;

function _escDgGiroModal(e) {
  if (e.key === 'Escape') dgFecharGiroDetalhe();
}

function dgAbrirGiroDetalhe() {
  dgGiroModalSwitchTab('centrais');
  openModal('modal-giro-detalhe');
  document.addEventListener('keydown', _escDgGiroModal);
}
window.dgAbrirGiroDetalhe = dgAbrirGiroDetalhe;

function dgFecharGiroDetalhe() {
  closeModal('modal-giro-detalhe');
  document.removeEventListener('keydown', _escDgGiroModal);
}
window.dgFecharGiroDetalhe = dgFecharGiroDetalhe;


function renderAll() {
  renderEntradas();
  renderSaidas();
  renderLancamentos();
  renderSAP();
  renderCustosSap();
  renderImports();
  renderConfigs();
  renderAcoesRelatorio();
  renderFiliais();
  renderMateriais();
  renderCapacidades();
  if (typeof renderFatoresConversao === 'function') renderFatoresConversao();
  updateImportPrereqUI();
  updateDashboard();
  initResizable();
}


const pageRenderers = {
  dashboard: () => updateDashboard(),
  entradas: () => renderEntradas(),
  saidas: () => renderSaidas(),
  lancamentos: () => renderLancamentos(),
  sap: () => renderSAP(),
  custosSap: () => renderCustosSap(),
  importar: () => renderImports(),
  configuracoes: () => { if (typeof tratContatosRender === 'function') tratContatosRender(); renderConfigs(); renderAcoesRelatorio(); if (typeof reConfigRender === 'function') reConfigRender(); loadHealthConfigInputs(); updateParamGerais(); renderCapacidades(); if (typeof renderFatoresConversao === 'function') renderFatoresConversao(); if (_pendPadronizacaoPendente) renderPendenciasPadronizacao(); },
  filiais: () => renderFiliais(),
  materiais: () => renderMateriais(),
  ocorrencias: () => renderOcorrenciasPage(),
  custos: () => { if (typeof custosRender === 'function') custosRender(); },
  acordos: () => { if (typeof acordosRender === 'function') acordosRender(); },
  reposicoes: () => { if (typeof reposicoesRender === 'function') reposicoesRender(); },
  admin: () => { if (typeof renderAdminPage === 'function') renderAdminPage(); },
  // Analítico/Inventário não se redesenham ao abrir (o usuário roda por
  // período) — só quando o cadastro mudou desde a última vez que rodaram
  // (ver aplicarMudancaCadastro, config.js).
  analitico: () => { if (_analiticoDesatualizado) refazerAnaliticoAposCadastro(); }
};

// Páginas que são estáticas após o primeiro render (sem dados que mudam externamente)
const _staticPages = new Set(['filiais', 'materiais']);
const _renderedPages = new Set();

function renderPage(page) {
  // Páginas estáticas: renderizar só uma vez
  if (_staticPages.has(page) && _renderedPages.has(page)) return;
  const fn = pageRenderers[page];
  if (fn) {
    fn();
    _renderedPages.add(page);
  }
}

// Invalida o cache de uma página (chamar quando os dados dessa página mudam)
function invalidatePageCache(page) {
  _renderedPages.delete(page);
}



function initDropZones() {
  qsa('.drop-zone').forEach(zone => {
    zone.addEventListener('dragover', e => {
      e.preventDefault();
      zone.style.borderColor = 'var(--accent)';
    });
    zone.addEventListener('dragleave', () => zone.style.borderColor = '');
    zone.addEventListener('drop', e => {
      e.preventDefault();
      zone.style.borderColor = '';
      toast('Arraste e solte: use o botão para selecionar o arquivo.', 'error');
    });
  });
}

// _lstepSet/_lbarSet removidas daqui (28/07) — eram cópias divergentes das
// que já existem em format.js (que carrega antes deste arquivo). Essa
// duplicata era inferior: não tratava o estado 'error' e nunca gerenciava
// a classe 'lstep-active' (a de format.js trata os 4 estados e cuida da
// classe corretamente), e a barra ficava sem a transição de largura
// ('width .35s ease'). Como function declarations de mesmo nome em
// scripts diferentes não geram erro — só a última carregada "vence" —
// essa cópia daqui vinha silenciosamente sobrescrevendo a boa. format.js
// carrega antes de dashboard.js no index.html, então as chamadas abaixo
// (_lstepSet/_lbarSet, usadas ao longo deste arquivo) continuam
// funcionando normalmente, agora usando a versão completa e correta.

// Sincronização com o Supabase no boot — registro em vez de repetir o
// mesmo bloco "if (typeof X === 'function') await X()" onze vezes
// (facilita adicionar os módulos da Fase 4 aqui depois). Rodam em
// PARALELO (Promise.all), não uma esperando a outra: são buscas
// totalmente independentes entre si (cada uma só lê/mescla o seu
// próprio state.X), e cada função já trata o próprio erro
// internamente — uma falhar não derruba as demais nem quebra o boot.
// Cada uma mantém os dados locais como fallback se a rede falhar.
// Elevada pro escopo do arquivo (27/07) — antes vivia só dentro de
// restoreAndRender(); agora sincronizarDadosLocaisAgora() (menu
// Ferramentas → Dados) também reaproveita a mesma lista, sem duplicar.
const SUPABASE_BOOT_SYNCS = [
  'syncAcoesRelatorioFromSupabase',
  'syncOcorrenciasFromSupabase',
  'syncConfigsFromSupabase',
  'syncCapacidadesFromSupabase',
  'syncCatalogosFromSupabase',
  'syncFiliaisFromSupabase',
  'syncMateriaisFromSupabase',
  'syncFatoresConversaoFromSupabase',
  'syncInvJustificativasFromSupabase',
  'syncSapFechamentoOverridesFromSupabase',
  'syncSapFechInvUnlockOverridesFromSupabase',
  'syncPeriodoFechamentosFromSupabase',
  'syncAjustesSistemicosFromSupabase',
  'syncAjustesExcluidosFromSupabase',
  'syncNotasAjusteFromSupabase',
  'syncLancamentosFromSupabase', // Fase 4 — Etapa 1 (módulos grandes)
  'syncImportsFromSupabase', // Fase 4 — Etapa 3 (log de importações)
  'syncCustosSapFromSupabase', // Fase 4 — Etapa 4
  'syncEntradasFromSupabase', // Fase 4 — Etapa 5
  'syncSaidasFromSupabase', // Fase 4 — Etapa 6
  'syncSAPFromSupabase', // Fase 4 — Etapa 8
  'syncNotesFromSupabase', // Bloco de Notas — migração automática do localStorage
  'syncVariacaoComentariosFromSupabase', // Comentários de Variação (Visão Micro)
  'syncTratativasFromSupabase', // Tratativas (substituem as ocorrências comuns, 01/12/2026)
  'syncErrosSaldoFromSupabase', // Erros de saldo (OS sem baixa no SAP, 11/12/2026)
];

// Roda a mesma sincronização do boot, sob demanda — botão "Sincronizar
// dados locais" no menu Ferramentas (index.html). Cobre o caso de dado
// criado localmente antes de existir sync pra aquele módulo, ou que
// falhou por rede na hora e nunca foi tentado de novo (Corte de
// produção, 27/07) — sem precisar recarregar a página pra disparar.
async function sincronizarDadosLocaisAgora() {
  if (!window.supabaseClient) {
    toast('Sem conexão com o Supabase agora — tente de novo mais tarde.', 'error');
    return false;
  }
  toast('Sincronizando dados locais com a nuvem...', 'success');
  // Mesmo cuidado do boot: se um pedido de reset remoto (admin.js) ainda
  // não tiver sido aplicado (ex.: Realtime perdeu o evento), aplica agora
  // antes dos syncs — ver checarWipePendente (normalize.js).
  if (typeof checarWipePendente === 'function') await checarWipePendente();
  await Promise.all(
    SUPABASE_BOOT_SYNCS.map(fnName => {
      const fn = window[fnName];
      return typeof fn === 'function' ? fn() : Promise.resolve();
    })
  );
  if (typeof limparAnexosDaiOrfaos === 'function') limparAnexosDaiOrfaos();
  // Backup condensado dos 5 módulos grandes (27/07) — este botão não
  // dispara mais só a sincronização normal, também força uma cópia de
  // segurança na nuvem, pra quem quiser ter certeza antes de trocar de
  // dispositivo, por exemplo. Não é o gatilho principal (esse é
  // automático, pós-importação — ver processImportedRows), só um
  // reforço sob demanda reaproveitando o botão que já existe.
  if (typeof _cbBackupTodosModulos === 'function') {
    await _cbBackupTodosModulos();
  }
  if (typeof persist === 'function') persist();
  if (typeof renderAll === 'function') renderAll();
  toast('Sincronização concluída.', 'success');
  return true;
}

async function restoreAndRender() {
  let _analiticoBoot = null;
  let _revelarCedo = false, _sapFonteRevelar = false;
  showLoadingOverlay('Inicializando o sistema', 'Preparando para carregar os dados...');
  // Cronômetro do boot: tempo de cada etapa num console.table no fim.
  const _bootT = [['início', performance.now()]];
  const _marca = etapa => _bootT.push([etapa, performance.now()]);

  // Mostra os steps
  const stepsEl = document.getElementById('loading-steps');
  if (stepsEl) stepsEl.style.display = '';

  _lbarSet(0);
  await nextFrame();

  // persist() agendado durante o boot espera o passo 8 (que grava tudo e o
  // absorve) — uma gravação completa em vez de duas. Solto no finally.
  if (typeof segurarGravacoesAgendadas === 'function') segurarGravacoesAgendadas(true);
  try {
    // ── STEP 1: Ler banco de dados ────────────────────────────────────────
    _lstepSet('idb', 'running');
    updateLoadingOverlay('Lendo o banco de dados local...', 'Inicializando o sistema');
    await nextFrame();
    await loadState();
    _marca('Ler IndexedDB local');

    // ── Tela aberta com o cache local ─────────────────────────────────────
    // Com dados no IndexedDB a tela abre JÁ: padroniza, indexa e monta com o
    // cache local, e o resto deste boot (sincronização, base compartilhada,
    // Analítico, gravação) segue com a tela aberta e o aviso "Sincronizando".
    // Dispositivo novo (sem cache) mantém a tela de carregamento: não há o
    // que mostrar antes de baixar.
    _revelarCedo = ['sap', 'lancamentos', 'entradas', 'saidas'].some(m => state[m]?.length);
    if (_revelarCedo) try {
      if (typeof migrarCategoriaLegadaMateriais === 'function') migrarCategoriaLegadaMateriais();
      if (typeof reaplicarPadronizacaoMateriais === 'function') _sapFonteRevelar = !!reaplicarPadronizacaoMateriais()?.sapFonteAlterada;
      invalidateLancIndex(); invalidateSapIndex(); invalidateSaidasIndex(); invalidateAllSearchIndexes();
      if (typeof calQuickUltimaTerca === 'function') calQuickUltimaTerca('an');
      if (typeof calQuickMesAtual === 'function') calQuickMesAtual('dg');
      updateDashboard(); updateParamGerais(); renderFiliais(); renderMateriais();
      navigate('analitico');
      initResizable();
      if (!Array.isArray(state.notifications)) state.notifications = [];
      if (typeof _notifRenderBadge === 'function') _notifRenderBadge();
      if (window.currentUser?.role !== 'insumos') anSkelLigar();
      document.body.classList.add('boot-sincronizando');
      window._bootSyncDesde = Date.now(); // ver _mesclarGrandeComBanco (import.js)
      hideLoadingOverlay('Sistema pronto');
      _marca('Abrir tela (cache local)');
      await nextFrame();
    } catch (e) {
      // Falha ao montar com o cache não pode pular a sincronização: segue o
      // boot normal, com a tela de carregamento (se ainda estiver aberta).
      console.warn('[Boot] Abrir tela com o cache local falhou — seguindo o boot normal:', e);
      _revelarCedo = false;
    }

    // Reset remoto de dados locais (módulos híbridos) — precisa rodar
    // ANTES dos boot syncs abaixo e da restauração do backup condensado
    // (STEP 2.5): se o ADM pediu limpeza de um módulo híbrido, este
    // navegador precisa esvaziar o próprio estado ANTES de qualquer coisa
    // decidir "restaurar backup" ou mesclar dado remanescente. Ver
    // checarWipePendente (normalize.js).
    if (typeof checarWipePendente === 'function') await checarWipePendente();

    // Sincronização com o Supabase no boot — lista SUPABASE_BOOT_SYNCS
    // (escopo do arquivo, ver acima) roda em PARALELO (Promise.all), não
    // uma esperando a outra: são buscas totalmente independentes entre
    // si, e cada função já trata o próprio erro internamente.
    // SAP sujo = o que vai pro disco mudou neste boot; sem isso o passo 8
    // regrava a base SAP inteira (segundos) a cada F5 sem mudança nenhuma.
    // ponytail: manuais comparados só por id — edição de conteúdo feita em
    // outro dispositivo fica no disco com 1 boot de atraso (o Postgres manda
    // de novo no próximo boot online); comparar campos se isso importar offline.
    const _sigManuaisSap = () => (state.sap || []).filter(r => !r.importId).map(r => r.id).join();
    const _sigAntes = _sigManuaisSap();
    await Promise.all(
      SUPABASE_BOOT_SYNCS.map(fnName => {
        const fn = window[fnName];
        return typeof fn === 'function' ? fn() : Promise.resolve();
      })
    );
    _marca('Sincronizar tabelas (Supabase)');
    // Motivos de regravar o SAP neste boot (vazio = só a gravação leve).
    const sapSujo = [];
    if (_sapFonteRevelar) sapSujo.push('materialOriginal novo');
    if (_sigManuaisSap() !== _sigAntes) sapSujo.push('manuais do Supabase');
    // Depois que ajustesSistemicos já veio do Postgres (fonte de verdade) —
    // limpa cópias locais de anexo de DAI que já não têm dono. Ver
    // limparAnexosDaiOrfaos (persist.js).
    if (typeof limparAnexosDaiOrfaos === 'function') limparAnexosDaiOrfaos();

    _lstepSet('idb', 'done');
    _lbarSet(15);
    await nextFrame();

    // ── STEP 2: Estado já foi aplicado em loadState (applySavedState) ────
    _lstepSet('state', 'running');
    updateLoadingOverlay('Restaurando estado da sessão anterior...', 'Inicializando o sistema');
    await yieldToUI();
    // Corrige status de importações pendentes (já feito em applySavedState, confirma)
    if (Array.isArray(state.imports)) {
      state.imports.forEach(rec => {
        if (rec.status === 'Processando') { rec.status = 'Salvo'; rec.statusTip = 'Registros salvos com sucesso'; }
      });
    }
    _lstepSet('state', 'done');
    _lbarSet(30);
    await nextFrame();

    // ── STEP 2.5: Restaurar backup condensado da nuvem (27/07) ───────────
    // Só entra em ação se algum dos 5 módulos grandes estiver VAZIO
    // localmente (dispositivo novo, ou IndexedDB limpo/corrompido) — em
    // uso normal, com dado local presente, esta etapa não faz nada (só
    // confere e passa direto). Roda ANTES da padronização de materiais
    // (step seguinte) de propósito: se algo for restaurado aqui, precisa
    // ser padronizado/indexado junto com o resto, não depois.
    _lstepSet('cloudbkp', 'running');
    updateLoadingOverlay('Verificando cópia de segurança na nuvem...', 'Inicializando o sistema');
    await yieldToUI();
    const _sapAntesRestore = state.sap;
    if (typeof restaurarBackupCondensadoSeNecessario === 'function') {
      await restaurarBackupCondensadoSeNecessario();
    }
    if (state.sap !== _sapAntesRestore) sapSujo.push('backup restaurado');
    _marca('Restaurar backup condensado');
    // Base compartilhada de Entradas/Saídas (base-compartilhada.js) — antes
    // da padronização, que roda logo abaixo sobre o que chegar.
    if (typeof baseSync === 'function') await baseSync({ boot: true });
    _marca('Base compartilhada (Entradas/Saídas)');
    _lstepSet('cloudbkp', 'done');
    _lbarSet(35);
    await nextFrame();

    // ── STEP 3: Padronizar materiais ─────────────────────────────────────
    // INVARIANTE: tem de rodar em todo boot, DEPOIS dos syncs (STEP 1).
    // aplicarMudancaCadastro (config.js) deixa de regravar os chunks SAP
    // quando só o `material` padronizado mudou, contando com este passo
    // para recalculá-lo a partir de materialOriginal. Pular este passo
    // (ex.: "só reaplicar se o cadastro mudou") exige rever aquela regra.
    const totalRecs = (state.entradas?.length || 0) + (state.saidas?.length || 0) +
                      (state.lancamentos?.length || 0) + (state.sap?.length || 0);
    if (typeof migrarCategoriaLegadaMateriais === 'function') migrarCategoriaLegadaMateriais();
    if (totalRecs > 0) {
      _lstepSet('norm', 'running');
      updateLoadingOverlay(`Padronizando materiais — ${totalRecs.toLocaleString('pt-BR')} registros...`, 'Inicializando o sistema');
      await nextFrame();
      if (typeof reaplicarPadronizacaoMateriais === 'function') {
        if (reaplicarPadronizacaoMateriais()?.sapFonteAlterada) sapSujo.push('materialOriginal novo');
      }
      _lstepSet('norm', 'done');
    } else {
      _lstepSet('norm', 'skip');
    }
    // INSUMOS espelha o cadastro do ADM: se ele mudou desde o último boot, reaplica as centrais
    // (os materiais o passo acima já repadronizou). Ver padraoAdmAposBoot (config.js).
    if (typeof padraoAdmAposBoot === 'function') await padraoAdmAposBoot();
    _marca('Padronizar materiais');
    _lbarSet(50);
    await nextFrame();

    // ── STEP 4: Construir índices de busca ───────────────────────────────
    _lstepSet('index', 'running');
    updateLoadingOverlay('Construindo índices de busca e navegação...', 'Inicializando o sistema');
    await yieldToUI();
    invalidateLancIndex();
    invalidateSapIndex();
    invalidateSaidasIndex();
    invalidateAllSearchIndexes();
    // Pré-aquece os índices mais pesados para que a primeira interação seja rápida
    if (typeof getLancIndex === 'function') getLancIndex();
    if (typeof getSapIndex === 'function') getSapIndex();
    _lstepSet('index', 'done');
    _marca('Índices de busca');
    _lbarSet(65);
    await nextFrame();

    // ── STEP 5: Alertas e ocorrências ────────────────────────────────────
    _lstepSet('notif', 'running');
    updateLoadingOverlay('Verificando alertas e ocorrências...', 'Inicializando o sistema');
    await yieldToUI();
    if (typeof notifSync === 'function') notifSync(null);
    // Fase 5 — canal Realtime de atividade (activity_log). Idempotente:
    // se a aba já tiver um canal aberto (ex.: chamado duas vezes por
    // algum motivo), a própria função não faz nada na segunda vez.
    if (typeof _activityRealtimeInit === 'function') _activityRealtimeInit();
    // Reset remoto de dados locais (módulos híbridos) — aplica na hora se
    // o ADM agir enquanto esta sessão está aberta, em vez de só no próximo
    // boot. Ver checarWipePendente/wipeRealtimeInit (normalize.js).
    if (typeof wipeRealtimeInit === 'function') wipeRealtimeInit();
    // Presença global (Mensagens, Etapa 3) — fileira de avatares online
    // no topbar. Independente do polling do Admin: roda pra qualquer
    // usuário logado, sempre, não só com a tela de Usuários aberta.
    if (typeof _presenceGlobalInit === 'function') _presenceGlobalInit();
    // Canal Realtime de mensagens (Etapa 8) — mesmo padrão do canal de
    // atividade acima. RLS da tabela `mensagens` já filtra o que cada
    // usuário recebe (remetente/destinatário/geral/admin).
    if (typeof _msgsRealtimeInit === 'function') _msgsRealtimeInit();
    // Canais Realtime de Ocorrências e DAI (31/07) — mesmo padrão dos
    // acima. Cada handler já reaplica a regra de relevância do fetch
    // inicial (mine + integrada + visão do Supervisor pra Ocorrências) —
    // ver ocorrencias.js/dai.js.
    if (typeof _ocRealtimeInit === 'function') _ocRealtimeInit();
    if (typeof _daiRealtimeInit === 'function') _daiRealtimeInit();
    // Comentários de variação em tempo real + aviso no sino (10/11/2026).
    if (typeof _varComRealtimeInit === 'function') _varComRealtimeInit();
    // Canal Realtime de Custos SAP (05/08) — cadastro compartilhado do
    // time, RLS libera SELECT geral: todo mundo recebe INSERT/UPDATE/
    // DELETE de qualquer usuário, sem filtro de relevância (ver import.js).
    if (typeof _custosSapRealtimeInit === 'function') _custosSapRealtimeInit();
    // Canal Realtime de Ajustes de Fechamento SAP (07/08) — mesmo padrão,
    // avisa o dono do registro na hora quando o ADM considera/desconsidera
    // (ver _fechRealtimeInit, ui.js).
    if (typeof _fechRealtimeInit === 'function') _fechRealtimeInit();
    // Canal Realtime de Desbloqueio de Fechamento via Inventário (11/08) —
    // mesmo padrão do de cima, tabela separada (ver _fechInvUnlockRealtimeInit).
    if (typeof _fechInvUnlockRealtimeInit === 'function') _fechInvUnlockRealtimeInit();
    // Canal Realtime de Fechamento de Período — mesmo padrão, avisa todo
    // mundo na hora quando o ADM fecha/reabre um mês (ver _periodoFechRealtimeInit, ui.js).
    if (typeof _periodoFechRealtimeInit === 'function') _periodoFechRealtimeInit();
    // Canal Realtime de Capacidades — desde 25/08/2026 o canal é FILTRADO
    // por user_id: sincroniza as abas/dispositivos do próprio usuário e nada
    // mais. O cadastro de outra pessoa só chega no ADM por "Importar de"
    // (ver capRealtimeStart e o bloco ARMAZENAMENTO em capacidades.js).
    if (typeof capRealtimeStart === 'function') capRealtimeStart();
    if (typeof baseRealtimeInit === 'function') baseRealtimeInit();
    // Backup condensado (27/07) — reforço periódico silencioso (Etapa 4),
    // cobre o que muda entre importações. Idempotente: seguro chamar de
    // novo em qualquer reboot da mesma aba.
    if (typeof cloudBackupPeriodicoInit === 'function') cloudBackupPeriodicoInit();
    _lstepSet('notif', 'done');
    _marca('Alertas e ocorrências');
    _lbarSet(75);
    await nextFrame();

    // (STEP 6 — saúde do estoque para o sino — removido em 09/11/2026: o
    // sino não mostra mais saúde; a nota continua na Visão Macro.)

    // ── STEP 6.5: Pré-carregar Dashboard Analítico com "Última terça"
    // ────────────────────────────────────────────────────────────────────
    // Roda a mesma lógica de cálculo usada pelo botão "Analisar" (Dashboard
    // Analítico), mas de forma síncrona e "silenciosa" (silent=true), sem
    // abrir um novo overlay — o overlay de boot já está aberto e cobre esta
    // etapa. Assim, como o Analítico é a home do sistema (navigate() logo
    // abaixo), os dados de 1º do mês até a última terça já estão prontos
    // assim que a tela aparece, sem precisar clicar em Analisar.
    //
    // Decisão (Hugo, jul/2026): o Dashboard Gerencial NÃO é mais pré-
    // calculado aqui — seu motor (_renderDashboardConteudo) permanece
    // disponível via botão "Atualizar" na própria tela, calculado sob
    // demanda. Isso reduz o tempo de boot, ao custo de exigir um clique
    // extra ao abrir o Gerencial pela primeira vez na sessão.
    _lstepSet('dash', 'running');
    updateLoadingOverlay('Pré-carregando Dashboard Analítico...', 'Inicializando o sistema');
    await yieldToUI();
    // Perfil insumos não vê o Analítico — não pré-calcula à toa.
    if (window.currentUser?.role !== 'insumos') try {
      // Define o período "Última terça" (1º do mês atual → última terça-feira
      // antes de hoje) no Analítico — mesma função usada pelo chip "Última
      // terça" da interface, que já marca o chip como ativo. É o corte que o
      // Hugo usa no dia a dia (o Agregado só tem lançamento semanal, na
      // terça), então é ele que abre por padrão. O Gerencial recebe "Mês
      // atual" (mês cheio) só pra não abrir sem período selecionado, mesmo
      // não sendo pré-calculado.
      // Tela já aberta: o período foi posto lá e o usuário pode ter mudado.
      if (!_revelarCedo) {
        if (typeof calQuickUltimaTerca === 'function') calQuickUltimaTerca('an');
        if (typeof calQuickMesAtual === 'function') calQuickMesAtual('dg');
      }

      // Dashboard Analítico — reaproveita o mesmo motor de cálculo do botão
      // "Analisar" (_rodarAnaliticoCore), chamando direto (sem passar pelo
      // wrapper rodarAnalitico, que abriria seu próprio overlay).
      const anIniStr = document.getElementById('an-dt-ini')?.value;
      const anFimStr = document.getElementById('an-dt-fim')?.value;
      if (anIniStr && anFimStr && typeof _rodarAnaliticoCore === 'function') {
        const anDtIni = new Date(anIniStr + 'T00:00:00');
        const anDtFim = new Date(anFimStr + 'T23:59:59');
        // Calculado DEPOIS que a tela abre (ver finally), com skeleton por
        // cima — o shell aparece ~2 s antes em vez de esperar o cálculo.
        if (!isNaN(anDtIni) && !isNaN(anDtFim)) {
          _analiticoBoot = () => _rodarAnaliticoCore(anDtIni, anDtFim, null, /* silent */ true);
        }
      }
    } catch (e) {
      // Falha na pré-carga não deve interromper o boot — o Dashboard
      // Analítico continua disponível manualmente via botão Analisar.
      console.warn('[Boot] Pré-carga do Dashboard Analítico (última terça):', e);
    }
    // Restaura o progresso do overlay de boot (a pré-carga acima mexe
    // internamente na barra de progresso para os próprios steps dela,
    // que não existem durante o boot — como tudo roda de forma síncrona,
    // isso nunca chega a ser pintado na tela antes deste ajuste).
    _lstepSet('dash', 'done');
    _lbarSet(80);
    await nextFrame();

    // ── STEP 7: Montar interface ──────────────────────────────────────────
    _lstepSet('ui', 'running');
    updateLoadingOverlay('Montando a interface...', 'Inicializando o sistema');
    await yieldToUI();
    updateDashboard();
    updateParamGerais();
    await yieldToUI();
    renderFiliais();
    renderMateriais();
    await yieldToUI();
    // Home oficial do sistema: garante página + item do menu sincronizados
    // via navigate() (única função que mantém esse par consistente), em vez
    // de confiar num "page active" fixo no HTML sem aba correspondente.
    // Tela já aberta: não arranca o usuário da aba onde ele está — só
    // redesenha a aba atual com os dados sincronizados.
    if (!_revelarCedo) navigate('analitico');
    else {
      const atual = document.querySelector('.page.active')?.id?.replace('page-', '');
      if (atual && atual !== 'analitico') pageRenderers[atual]?.();
    }
    await yieldToUI();
    initResizable();
    if (!Array.isArray(state.notifications)) state.notifications = [];
    if (typeof _notifRenderBadge === 'function') _notifRenderBadge();
    _lstepSet('ui', 'done');
    _marca('Montar interface');
    _lbarSet(88);
    // Dispositivo novo: a sincronização acabou, abre a tela já e grava com ela
    // aberta (~14 s na escala 1), igual ao F5 (ver "Tela aberta com o cache local").
    if (!_revelarCedo) {
      if (window.currentUser?.role !== 'insumos') anSkelLigar();
      document.body.classList.add('boot-sincronizando');
      window._bootSyncDesde = Date.now(); // bloqueia importar até gravar (handleImport)
      hideLoadingOverlay('Sistema pronto');
      _revelarCedo = true;
      _marca('Abrir tela');
    }
    await nextFrame();

    // ── STEP 8: Salvar estado ─────────────────────────────────────────────
    _lstepSet('save', 'running');
    updateLoadingOverlay('Salvando estado no banco local...', 'Inicializando o sistema');
    await yieldToUI();
    if (typeof persistStateNow === 'function') {
      if (sapSujo.length) console.info('[Boot] Regravando SAP:', sapSujo.join(', '));
      try { await persistStateNow({ semSap: !sapSujo.length, sapDecidido: true }); } catch(e) { console.warn('[Boot] persist:', e); }
    }
    _lstepSet('save', 'done');
    _marca('Salvar estado local');
    _lbarSet(100);
    await nextFrame();

  } catch (err) {
    // Captura exceções inesperadas que escaparam dos try/catch individuais de cada step.
    // O finally abaixo garante que o overlay será fechado independentemente.
    // O toast é atrasado para aparecer após o overlay terminar de fechar.
    console.error('[Boot] Erro inesperado durante o carregamento:', err);
    setTimeout(() => {
      if (typeof toast === 'function') {
        toast('⚠ Ocorreu um erro durante o carregamento. Alguns dados podem não ter sido processados corretamente.', 'error');
      }
    }, 400);
  } finally {
    // Grava o que ficou segurado se o passo 8 não o absorveu (boot com erro).
    if (typeof segurarGravacoesAgendadas === 'function') segurarGravacoesAgendadas(false);
    document.body.classList.remove('boot-sincronizando');
    window._bootSyncDesde = null;
    if (_revelarCedo) _marca('Sincronizar em segundo plano');
    else { hideLoadingOverlay('Sistema pronto'); _marca('Fechar tela de carregamento'); }
    const _tabelaBoot = () => {
      console.table(_bootT.slice(1).map(([etapa, t], i) => ({ etapa, segundos: +((t - _bootT[i][1]) / 1000).toFixed(2) })));
      console.info(`[Boot] Total: ${((performance.now() - _bootT[0][1]) / 1000).toFixed(1)} s · SAP ${state.sap?.length || 0} · Saídas ${state.saidas?.length || 0} · Entradas ${state.entradas?.length || 0} · Lançamentos ${state.lancamentos?.length || 0}`);
    };
    // Alerta broadcast do ADM — só depois do overlay de boot fechar de
    // verdade (hideLoadingOverlay remove a classe 'open' num setTimeout
    // próprio, não é síncrono), senão o modal nasceria por baixo/junto
    // da tela de carregamento em vez de aparecer depois dela.
    setTimeout(() => {
      if (typeof adminAlertCheckPendente === 'function') adminAlertCheckPendente();
      if (typeof adminAlertRealtimeInit === 'function') adminAlertRealtimeInit();
    }, 300);
    // Analítico (home) calculado com a tela já aberta: skeleton por cima até
    // terminar. O cálculo é síncrono (~2 s em 600 mil SAP) — a animação do
    // skeleton roda no compositor e não congela junto.
    // ponytail: ainda trava cliques por ~2 s; tirar isso exige fatiar
    // _rodarAnaliticoCore ou levá-lo a um Web Worker (Fase 4).
    const pageAn = document.getElementById('page-analitico');
    const _depoisDoAnalitico = () => {
      pageAn?.classList.remove('carregando');
      _marca('Calcular Analítico (tela aberta)');
      _tabelaBoot();
      // Operações: leem a análise da Visão Micro (window.__anPares); sem
      // análise ainda, mostram o aviso para analisar.
      // Libera memória sem travar: textos repetidos viram uma string só.
      // Antes do Mural, para um erro lá não impedir isto.
      try {
        const t0 = performance.now();
        console.info('[Memória] Compartilhando textos repetidos em segundo plano…');
        compartilharTextos([state.sap, state.saidas, state.entradas, state.lancamentos])
          .then(n => console.info(`[Memória] Textos compartilhados em ${((performance.now() - t0) / 1000).toFixed(1)} s (${n.toLocaleString('pt-BR')} valores distintos).`))
          .catch(e => console.warn('[Memória] compartilharTextos:', e));
      } catch (e) { console.warn('[Memória] compartilharTextos:', e); }
      if (typeof muralRender === 'function') muralRender();
    };
    if (_analiticoBoot) {
      anSkelLigar();
      // Dois frames: deixa o navegador pintar a tela e o skeleton antes.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        try { _analiticoBoot(); } catch (e) { console.warn('[Boot] Analítico:', e); }
        _depoisDoAnalitico();
      }));
    } else _depoisDoAnalitico();
  }
}




// ═══════════════════════════════════════════════════════════
// DASHBOARD ANALÍTICO

// ═══════════════════════════════════════════════════════════
// DASHBOARD ANALÍTICO
// ═══════════════════════════════════════════════════════════

/**
 * Parse a date string "DD/MM/AAAA" → Date (midnight local).
 * Returns null for invalid strings.
 */
// Cache string → timestamp: milhões de registros repetem poucos milhares de
// datas, e parseDate roda por registro em todo filtro de período (regex +
// split + new Date a cada chamada custava ~1 s por milhão). parseDate
// devolve sempre um Date NOVO — há chamadores que mutam o resultado
// (setHours/setDate) e um objeto compartilhado propagaria a mutação.
// parseDateTs devolve o timestamp direto, para laços quentes que só comparam.
// ponytail: teto = cache sem LRU, zerado ao passar de 200 mil chaves (só
// strings entram; distintas reais são poucos milhares).
const _parseDateCache = new Map();
function parseDateTs(str) {
  if (typeof str !== 'string') { const d = _parseDateSemCache(str); return d ? d.getTime() : null; }
  let ts = _parseDateCache.get(str);
  if (ts === undefined) {
    const d = _parseDateSemCache(str);
    ts = d ? d.getTime() : null;
    if (_parseDateCache.size >= 200000) _parseDateCache.clear();
    _parseDateCache.set(str, ts);
  }
  return ts;
}

function parseDate(str) {
  const ts = parseDateTs(str);
  return ts === null ? null : new Date(ts);
}

function _parseDateSemCache(str) {
  if (!str || str === '—') return null;
  // Accept DD/MM/AAAA or AAAA-MM-DD
  let d, m, y;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    [d, m, y] = str.split('/').map(Number);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    [y, m, d] = str.split('-').map(Number);
  } else {
    return null;
  }
  const dt = new Date(y, m - 1, d);
  return isNaN(dt) ? null : dt;
}

function dateCmp(a, b) { return a - b; }

function localISODate(d) {
  const dt = d instanceof Date ? new Date(d.getTime()) : new Date(d);
  if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function fmtPtDate(d) {
  if (!d) return '—';
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}

// Um Intl.NumberFormat por nº de casas, reaproveitado: toLocaleString com
// opções monta o formatador a cada chamada (9 s do Analisar e 5 s do
// Inventário no perfil de 01/12/2026). Mesma string — toLocaleString usa o
// mesmo Intl.NumberFormat por baixo (ver tests/fmtkg-formatador.test.mjs).
const _fmtKgFormatadores = new Map();
function fmtKg(v, decimals = 2) {
  const n = num(v);
  let nf = _fmtKgFormatadores.get(decimals);
  if (!nf) {
    nf = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    _fmtKgFormatadores.set(decimals, nf);
  }
  return nf.format(n) + ' kg';
}

// Mesma formatação do fmtKg, mas com o sinal SEMPRE explícito (+/−).
// Decisão do Hugo (27/08/2026): o INDICADOR (varSymbol — as setas ▲/▼/✓)
// fica reservado aos campos que indicam VARIAÇÃO. Colunas de MOVIMENTO
// (Entradas/Saídas/Ajustes) mostram uma quantidade com direção, não uma
// variação, então usam sinal em vez de ícone. Sem isso o "+"/"−" ficaria
// implícito (positivo sem sinal, negativo com hífen) e a leitura de uma
// coluna LÍQUIDA — que pode virar negativa por estorno ou transferência —
// ficaria ambígua.
//
// Usa o sinal de menos tipográfico (−, U+2212) em vez do hífen, igual ao
// resto da interface ("Real − Teórico"). Zero sai sem sinal.
function fmtKgSigned(v, decimals = 2) {
  const n = num(v);
  if (Math.abs(n) < 0.0001) return fmtKg(0, decimals);
  return (n > 0 ? '+' : '−') + fmtKg(Math.abs(n), decimals);
}

// Cor de um valor de MOVIMENTO pelo SINAL: positivo verde, negativo vermelho.
// Decisão do Hugo (27/08/2026). Antes, no modal de Movimentações, a coluna
// inteira usava a cor do BALDE (verde em Entradas, vermelho em Saídas) — com
// o rateio por natureza, um 862 (transferência saindo) ou um 102 (estorno)
// aparecia VERDE dentro de Entradas só por estar naquela coluna, apesar de
// ser um valor negativo. Cor por sinal remove a leitura errada.
//
// NÃO confundir com varClass (Variação), onde positivo é ÂMBAR: lá positivo
// significa SOBRA, que é um alerta a investigar, não algo bom. Aqui é
// quantidade com direção — entrou (verde) ou saiu (vermelho).
// `corZero` existe por causa da coluna AJUSTES (Hugo, 27/08/2026): lá o zero
// é informação, não ausência — significa que os ajustes do período se
// anularam (ex.: um 551 e o 552 que o estorna), e sai ÂMBAR pra sinalizar
// "teve ajuste aqui, olhe". Nas demais colunas zero é só neutro (text3).
function movValorCor(v, corZero = 'var(--text3)') {
  const n = num(v);
  if (n > 0.0001)  return 'var(--green)';
  if (n < -0.0001) return 'var(--red)';
  return corZero;
}

// Compact kg formatter for tight table cells — e.g. 33.5 M kg / 1,2 K kg
function fmtKgShort(v) {
  const n = num(v);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e9) return sign + (abs / 1e9).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' G kg';
  if (abs >= 1e6) return sign + (abs / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' M kg';
  if (abs >= 1e3) return sign + (abs / 1e3).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' K kg';
  return sign + abs.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 }) + ' kg';
}

// ═══════════════════════════════════════════════════════════════════════
// FORMATAÇÃO EM TONELADA — só do Dashboard Gerencial (Visão Geral, Visão
// de Consumo/Giro, Controle de Corte). Decisão do Hugo (09/09/2026): ali
// os pesos somados (central/regional/empresa inteira) já são grandes o
// bastante pra tonelada ficar mais legível que kg — e sem as abreviações
// K/M/G do fmtKgShort (que misturavam "K kg" com escala numérica). Sigla
// "TON" (não "t") por pedido do Hugo, mesma sigla já usada em UM.
// Só cai pra kg (via fmtKg) quando o valor for pequeno demais pra ter
// alguma casa decimal relevante em tonelada (< 1.000 kg = < 1 TON): nesse
// caso "0,32 TON" perde a precisão que "315,60 kg" mantém. O resto do
// sistema (Inventário, Materiais, Analítico...) continua em kg — por
// isso isto NÃO substitui fmtKg/fmtKgShort, que continuam globais.
const DG_TON_THRESHOLD_KG = 1000;

function dgFmtPeso(v, decimals = 2) {
  const n = num(v);
  if (Math.abs(n) < DG_TON_THRESHOLD_KG) return fmtKg(n, decimals);
  return (n / 1000).toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + ' TON';
}

// Mesma regra do fmtKgSigned, em tonelada (ver dgFmtPeso).
function dgFmtPesoSigned(v, decimals = 2) {
  const n = num(v);
  if (Math.abs(n) < 0.0001) return dgFmtPeso(0, decimals);
  return (n > 0 ? '+' : '−') + dgFmtPeso(Math.abs(n), decimals);
}

// Unidade que dgFmtPeso realmente usou pra este valor — pra rótulos
// estáticos ("kg bruto"/"TON bruto") concordarem com o número ao lado.
function dgPesoUnit(v) {
  return Math.abs(num(v)) < DG_TON_THRESHOLD_KG ? 'kg' : 'TON';
}

function varClass(v) {
  if (v > 0.0001)  return 'diff-pos';
  if (v < -0.0001) return 'diff-neg';
  return 'diff-zero';
}
function varIcon(v) {
  if (v > 0.0001)  return '<i class="ti ti-trending-up" style="color:var(--amber)"></i>';
  if (v < -0.0001) return '<i class="ti ti-trending-down" style="color:var(--red)"></i>';
  return '<i class="ti ti-minus" style="color:var(--text3)"></i>';
}
// O indicador acompanha o TAMANHO DO TEXTO ao lado dele (font-size:1em, que
// herda do contexto) — antes era 11px fixo, calibrado pra linha de tabela.
// Nos cards de valor grande (Variação do modal de detalhe = 20px, Resumo do
// Período = 25px, extremos do DG = clamp(22-28px)) o ícone de 11px virava um
// ponto minúsculo ao lado do número e comprometia a leitura. Já tinha sido
// remendado duas vezes com `!important` no CSS, escopado a cada tela — os
// dois blocos de override saíram junto com esta mudança (ver components.css
// e modules.css). Não recolocar tamanho fixo aqui: quem precisar de outra
// proporção deve mudar o font-size do PRÓPRIO contêiner.
function varSymbol(v) {
  if (v > 0.0001)  return '<i class="ti ti-circle-arrow-up" title="Sobra" style="font-size:1em;vertical-align:middle"></i>';
  if (v < -0.0001) return '<i class="ti ti-circle-arrow-down" title="Desfalque" style="font-size:1em;vertical-align:middle"></i>';
  return '<i class="ti ti-circle-check" title="Equilibrado" style="font-size:1em;vertical-align:middle"></i>';
}
function varLabel(v) {
  if (v > 0.0001)  return 'Sobra';
  if (v < -0.0001) return 'Desfalque';
  return 'Equilibrado';
}

/**
 * Normalise a movement code: trim, uppercase, strip leading zeros.
 * "101" → "101", " 101 " → "101", "0101" → "101"
 */
function normMov(v) {
  return String(v ?? '').trim().toUpperCase().replace(/^0+/, '') || '0';
}

const CODIGOS_ENTRADA = new Set(['101', '801']);
const CODIGOS_SAIDA   = new Set(['201']);

// Expor funções de collapse para o HTML
if (typeof window !== 'undefined') {
  window.ausToggleRegional       = ausToggleRegional;
  window.ausToggleCentral        = ausToggleCentral;
  window.ausToggleAllRegionais   = ausToggleAllRegionais;
  window.ausToggleAllCentralis   = ausToggleAllCentralis;
  window.ausExpandAll            = ausExpandAll;
  window.ausCollapseAll          = ausCollapseAll;
  window.ausToggleOcultarZerados = ausToggleOcultarZerados;
  window.ausInvalidateCache      = _ausInvalidateCache;
}
