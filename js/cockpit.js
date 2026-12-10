'use strict';
// ═══════════════════════════════════════════════════════════════════════
// COCKPIT — 2ª visão do Dashboard Gerencial (protótipo A aprovado pelo Hugo
// em 12/11/2026; implementado em 02/12/2026 AO LADO da visão Clássica, sem
// substituí-la — seletor "Clássica | Cockpit" na barra do Gerencial).
//
// 1ª entrega: abas Resumo, Estoque e Variação, gaveta Visão geral ›
// Regional › Central › item e o Raio-X do item (justificativa do
// Inventário, Doc. SAP, comentários). Auditoria, Ocorrências e o "mês dia a
// dia" ficam para a 2ª entrega.
//
// DADOS — os mesmos números da Clássica, mês a mês:
//  • mês FECHADO com fotografia: os pares congelados (dg_fotografias). A
//    carga é LEVE: baixa, confere o hash, guarda só pares/centrais/Y11-Y12/
//    limiares e descarta o resto (results com SAP e lançamentos), para caber
//    12–24 meses na memória. Mês que o Gerencial já tem em _dgFzCache é
//    reaproveitado sem baixar de novo.
//  • mês ABERTO (ou fechado sem fotografia): calculado ao vivo com as mesmas
//    funções da Clássica (buildDashboardGerencialResults + _dgVgBuildPares).
//  • Saúde: fórmulas oficiais — _dgVgScoreFromCounts (materiais) e
//    _dgVgBuildCentralHealthData/calcHealthScore (centrais). Num período de
//    vários meses conta item-mês (e central-mês): fatias e centro do donut na
//    mesma base (correção P1 #1 da auditoria do protótipo).
//  • período acumulado: Est. Inicial do 1º mês, Est. Final do último, fluxos,
//    variação e custo somados; % sobre a soma dos Est. Teóricos de cada mês.
// ═══════════════════════════════════════════════════════════════════════
(function () {
  /* ───────────── formatos ───────────── */
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
  const soma = (a, f) => a.reduce((s, x) => s + f(x), 0);
  const nf = (v, d = 0) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sg = v => v > 0.0001 ? '+' : v < -0.0001 ? '−' : '';
  const t = (kg, d = 1) => nf(kg / 1000, d) + ' t';
  const ts = kg => sg(kg) + t(Math.abs(kg));
  const t0s = kg => sg(kg) + t(Math.abs(kg), 0);
  const q = kg => Math.abs(kg) >= 1000 ? t(kg) : nf(kg) + ' kg';
  const qs = kg => sg(kg) + q(Math.abs(kg));
  const rs = v => 'R$ ' + nf(Math.round(Math.abs(v)));
  const rss = v => sg(Math.round(v)) + rs(v);
  const pc = (v, d = 2) => nf(v, d) + '%';
  const pcs = (v, d = 2) => sg(v) + pc(Math.abs(v), d);
  const dtBR = iso => iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '';
  const pl = (k, s, p = s + 's') => nf(k) + ' ' + (k === 1 ? s : p);
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const pausa = () => new Promise(r => setTimeout(r, 0));

  /* ───────────── períodos ─────────────
     Mês: índice = ano × 12 + mês 0–11. Semana (fechamento semanal, quarta a
     terça — a contagem da terça fecha a semana): índice = W0 + nº da semana.
     Os dois nunca se misturam num período; ehSem diz qual é. Semana "pertence"
     ao mês da terça que a fecha (mAno/mMes) — custo, justificativa, tratativa. */
  const NM = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const W0 = 1e6, ehSem = i => i >= W0;
  const dia0 = (y, m0, d) => Date.UTC(y, m0, d) / 864e5;  // nº do dia pelos componentes locais (sem fuso)
  const isoDia = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const ddmm = n => isoDia(n).slice(5).split('-').reverse().join('/');
  const terca = wi => (wi - W0) * 7 + 5;                   // 06/01/1970 (dia 5) foi terça
  const wiDoDia = n => W0 + Math.floor((n + 1) / 7);       // quarta (7w−1) … terça (7w+5)
  const mAno = mi => ehSem(mi) ? +isoDia(terca(mi)).slice(0, 4) : Math.floor(mi / 12);
  const mMes = mi => ehSem(mi) ? +isoDia(terca(mi)).slice(5, 7) - 1 : mi % 12;
  const miDe = (ano, mes0) => ano * 12 + mes0;
  const mesDe = i => ehSem(i) ? miDe(mAno(i), mMes(i)) : i;
  const mRot = mi => ehSem(mi) ? ddmm(terca(mi) - 6) + '–' + ddmm(terca(mi)) + '/' + mAno(mi) : NM[mMes(mi)] + '/' + mAno(mi);
  const mCurto = mi => ehSem(mi) ? ddmm(terca(mi)) : NM[mMes(mi)];
  const mKey = mi => mAno(mi) + '-' + String(mMes(mi) + 1).padStart(2, '0');
  const diasDe = mi => ehSem(mi) ? 7 : new Date(mAno(mi), mMes(mi) + 1, 0).getDate();
  const isoIni = mi => ehSem(mi) ? isoDia(terca(mi) - 6) : mKey(mi) + '-01';
  const isoFim = mi => ehSem(mi) ? isoDia(terca(mi)) : mKey(mi) + '-' + String(diasDe(mi)).padStart(2, '0');
  const dtIniDe = i => new Date(isoIni(i) + 'T00:00:00'), dtFimDe = i => new Date(isoFim(i) + 'T23:59:59');
  const diaDoIso = iso => dia0(+String(iso).slice(0, 4), +String(iso).slice(5, 7) - 1, +String(iso).slice(8, 10));
  const mesDoIso = iso => miDe(+String(iso).slice(0, 4), +String(iso).slice(5, 7) - 1);
  let gran = 'mes';  // 'mes' | 'sem' — granularidade escolhida no seletor de período
  const miDoIso = iso => gran === 'sem' ? wiDoDia(diaDoIso(iso)) : mesDoIso(iso);
  const hojeMi = () => { const d = new Date(); return miDe(d.getFullYear(), d.getMonth()); };
  const hojeDia = () => { const d = new Date(); return dia0(d.getFullYear(), d.getMonth(), d.getDate()); };
  // Última semana com a terça já chegada (hoje terça: a semana de hoje).
  const ultSem = () => { const n = hojeDia(), w = wiDoDia(n); return terca(w) <= n ? w : w - 1; };
  // Período = { a, b } (índices de mês ou de semana, inclusive).
  const nM = P => P.b - P.a + 1;
  const cmpDe = (P, modo) => { const d = modo === 'ano' ? (ehSem(P.b) ? 52 : 12) : nM(P); return { a: P.a - d, b: P.b - d }; };
  const rotP = P => P.a === P.b ? mRot(P.b)
    : ehSem(P.b) ? ddmm(terca(P.a) - 6) + (mAno(P.a) === mAno(P.b) ? '' : '/' + mAno(P.a)) + '–' + ddmm(terca(P.b)) + '/' + mAno(P.b)
    : (mAno(P.a) === mAno(P.b) ? mCurto(P.a) : mRot(P.a)) + '–' + mRot(P.b);
  const curtoP = P => P.a === P.b ? mCurto(P.b) : rotP(P);
  const mesesDe = P => { const r = []; for (let mi = P.a; mi <= P.b; mi++) r.push(mi); return r; };
  const fechado = mi => mi <= hojeMi() && isPeriodoFechado(mAno(mi), mMes(mi) + 1);
  // O que o Cockpit mostra: meses fechados + o mês atual (ao vivo), e as
  // semanas cuja terça já chegou (sempre ao vivo).
  const disp = i => ehSem(i) ? i <= ultSem() : (i === hojeMi() || fechado(i));
  const ultFech = () => { const ms = (state.periodoFechamentos || []).map(k => miDe(+k.slice(0, 4), +k.slice(5, 7) - 1)).filter(fechado); return ms.length ? Math.max(...ms) : null; };
  // Textos de unidade do período (mês × semana).
  const uS = () => ehSem(P.b) ? 'semana' : 'mês', uP = () => ehSem(P.b) ? 'semanas' : 'meses';

  /* ───────────── ícones (traço, 24×24 — mesmos do protótipo) ───────────── */
  const IC = {
    flame: 'M12 12c2-2.96 0-7-1-8 0 3.038-1.773 4.741-3 6-1.226 1.26-2 3.24-2 5a6 6 0 1 0 12 0c0-1.532-1.056-3.94-2-5-1.786 3-2.791 3-4 2z',
    'alert-circle': 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 8v4M12 16h.01',
    'alert-triangle': 'M12 9v4M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636-2.87l-8.106-13.536a1.914 1.914 0 0 0-3.274 0zM12 16h.01',
    'circle-check': 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M9 12l2 2l4-4',
    x: 'M18 6l-12 12M6 6l12 12',
    chev: 'M9 6l6 6l-6 6',
    chevd: 'M6 9l6 6l6-6',
    cal: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16',
    back: 'M15 6l-6 6l6 6',
    lock: 'M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-6zM8 11v-4a4 4 0 1 1 8 0v4',
    up: 'M3 17l6-6l4 4l8-8M14 7h7v7',
    down: 'M3 7l6 6l4-4l8 8M21 10v7h-7',
    flat: 'M5 12h14',
    search: 'M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M21 21l-6-6',
    grid: 'M4 4h6v6h-6zM14 4h6v6h-6zM4 14h6v6h-6zM14 14h6v6h-6z',
    live: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M8.5 8.5a5 5 0 0 0 0 7M15.5 15.5a5 5 0 0 0 0-7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 18.4a9 9 0 0 0 0-12.8',
  };
  const ic = (n, s = 16, cor) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${cor ? ` style="color:${cor}"` : ''} aria-hidden="true"><path d="${IC[n]}"/></svg>`;

  /* ───────────── níveis, estados e categorias ───────────── */
  const NIV = {
    critico: { rot: 'Crítico', cor: 'var(--cr)', bg: 'var(--cr2)', ic: 'flame' },
    urgente: { rot: 'Urgente', cor: 'var(--ur)', bg: 'var(--ur2)', ic: 'alert-circle' },
    atencao: { rot: 'Atenção', cor: 'var(--at)', bg: 'var(--at2)', ic: 'alert-triangle' },
    bom: { rot: 'Bom', cor: 'var(--ok)', bg: 'var(--ok2)', ic: 'circle-check' },
    sem_movimento: { rot: 'Sem movimento', cor: 'var(--tx3)', bg: 'var(--bg3)', ic: 'flat' },
  };
  const NIVS = ['critico', 'urgente', 'atencao', 'bom'];
  const ORD = { sem_movimento: -1, bom: 0, atencao: 1, urgente: 2, critico: 3 };
  const FORA = { atencao: 1, urgente: 1, critico: 1 };
  const zc = () => ({ bom: 0, atencao: 0, urgente: 0, critico: 0 });
  // Saúde oficial (mesma da Clássica e do Analítico).
  const saudeDe = cnt => _dgVgScoreFromCounts(cnt);
  const nivelDoScore = sc => sc >= 80 ? 'bom' : sc >= 55 ? 'atencao' : sc >= 30 ? 'urgente' : 'critico';
  // Estado da justificativa do Inventário — mesmos 4 estados de
  // _invEstadoDaLinha (inventario.js); "margem" = item dentro da faixa Bom.
  const ST = {
    margem: { rot: 'Dentro da margem', cor: 'var(--tx3)', bg: 'var(--bg3)', ic: 'circle-check', expl: 'Não exige justificativa' },
    justificar: { rot: 'Sem justificativa', cor: 'var(--cr)', bg: 'var(--cr2)', ic: 'alert-circle', expl: 'Nada preenchido no Inventário' },
    pendente: { rot: 'Pendente', cor: 'var(--at)', bg: 'var(--at2)', ic: 'alert-triangle', expl: 'Falta a justificativa Operacional e/ou Fiscal no Inventário' },
    justificado: { rot: 'Justificado', cor: 'var(--ok)', bg: 'var(--ok2)', ic: 'circle-check', expl: 'Operacional e Fiscal preenchidos; falta Saldo, Custo médio ou Doc. SAP' },
    ajustado: { rot: 'Ajustado', cor: 'var(--ok)', bg: 'var(--ok2)', ic: 'circle-check', expl: 'Justificado e com o Doc. SAP do ajuste' },
    semana: { rot: 'Justificativa mensal', cor: 'var(--tx3)', bg: 'var(--bg3)', ic: 'cal', expl: 'O Inventário justifica por mês — na semana não se cobra justificativa' },
  };
  const JORD = { margem: 0, semana: 1, ajustado: 1, justificado: 2, pendente: 3, justificar: 4 };
  const CAT_COR = { agregado: '#a78bfa', aglomerante: '#3b82f6', aditivo: '#f472b6', adicao: '#94a3b8' };
  const CATS = DG_VG_CAT_ORDER.map(k => ({ k, nome: DG_VG_CAT_LABELS[k], cor: CAT_COR[k] }));
  const catNome = k => DG_VG_CAT_LABELS[k] || 'Sem categoria';
  const cdot = (k, sem) => `<i class="cdot" style="background:${CAT_COR[k] || 'var(--tx3)'}${sem ? ';margin:0' : ''}"></i>`;

  const niv = l => `<span class="lvl lvl-${l}">${ic(NIV[l].ic, 13)}${NIV[l].rot}</span>`;
  const stb = s => `<span class="ck-st" style="color:${ST[s].cor};background:${ST[s].bg}" title="${esc(ST[s].expl)}">${ic(ST[s].ic, 13)}${ST[s].rot}</span>`;
  const sb = sc => { const l = nivelDoScore(sc); return `<span class="lvl lvl-${l}">${ic(NIV[l].ic, 13)}Saúde ${sc}</span>`; };
  // variação: piora quando o módulo cresce
  const dVar = (cur, ant, f = rss) => {
    const d = Math.abs(cur) - Math.abs(ant);
    if (Math.abs(d) < 0.5) return `<span class="dl dim">${ic('flat', 13)}igual</span>`;
    return d > 0 ? `<span class="dl bad">${ic('down', 13)}piorou ${f(Math.abs(d)).replace(/^[+−]/, '')}</span>` : `<span class="dl good">${ic('up', 13)}melhorou ${f(Math.abs(d)).replace(/^[+−]/, '')}</span>`;
  };
  const dNeutro = (cur, ant) => { if (!ant) return ''; const p = (cur - ant) / Math.abs(ant) * 100; return `<span class="dl dim">${sg(p)}${nf(Math.abs(p), 1)}%</span>`; };
  const dSaude = (cur, ant) => { const d = cur - ant; return d === 0 ? `<span class="dl dim">${ic('flat', 13)}igual</span>` : d < 0 ? `<span class="dl bad">${ic('down', 13)}${d} pts</span>` : `<span class="dl good">${ic('up', 13)}+${d} pts</span>`; };
  const cor = (v, txt) => `<span style="color:${v < -0.0001 ? 'var(--cr)' : v > 0.0001 ? 'var(--at)' : 'inherit'}">${txt}</span>`;  // desfalque vermelho, sobra âmbar

  /* ═════════════ DADOS ═════════════ */
  const MES = new Map();   // mi → { mi, origem, meta, erro, th, cenLv, cenTot, fech }
  const ITENS = new Map(); // 'central|||material' → item
  const ARR = [];          // itens pelo id
  const CEN_REG = new Map(); // central → { reg, mi } (regional do mês mais recente carregado)
  const PROM = new Map();  // mi → carga em andamento
  const SPC = new Map();   // cache de sp(item, período)
  let RSD = null;          // cache do detalhe do Impacto financeiro (custosPar); zera junto com os dados
  let metasFz = null;      // 'AAAA-MM' → metadados da fotografia vigente (sem payload)
  let gen = 0;             // Atualizar invalida as cargas em andamento

  function itemDe(p) {
    const k = p.central + '|||' + p.mat;
    let it = ITENS.get(k);
    if (!it) { it = { id: ARR.length, k, cen: p.central, reg: p.regional || '—', mat: p.mat, cat: p.catKey || null, sub: p.catSubKey || null, s: new Map(), refMi: -1 }; ITENS.set(k, it); ARR.push(it); }
    return it;
  }

  // Guarda um mês: { pares, centrais [{central, regional}], th, fech [[central, regSap]] }.
  function registrarMes(mi, d, origem, meta, erro) {
    ARR.forEach(it => it.s.delete(mi));
    SPC.clear(); RSD = null;
    const cenTot = new Map(), sc = d.sc, sm = sc ? null : saidasCustoMes();
    d.pares.forEach(p => {
      const it = itemDe(p);
      if (mi >= it.refMi) { it.refMi = mi; if (p.regional) it.reg = p.regional; if (p.catKey) it.cat = p.catKey; if (p.catSubKey) it.sub = p.catSubKey; }
      const r = { ini: p.estoqueIni || 0, fim: p.estoqueFim || 0, ent: p.entKg || 0, sai: p.saiKg || 0, aju: p.ajuKg || 0, diff: p.diff || 0, ds: p.diffSaude ?? p.diff ?? 0, rs: p.custoImplicado || 0, lvl: p.levelSaude, cm: p.custoMed || 0, ks: 0, cs: 0 };
      if (sc) { const x = sc[p.central + '|||' + p.mat]; if (x && x[2] === 'mes') { r.ks = x[0]; r.cs = x[1]; } }
      else { const x = sm.get(p.central + '|||' + p.mat + '|||' + mesDe(mi)); if (x && x[0] > 0) { r.ks = x[0]; r.cs = x[1] / x[0]; } }
      it.s.set(mi, r);
      const ct = cenTot.get(p.central) || { diff: 0, rs: 0 };
      ct.diff += r.diff; ct.rs += r.rs; cenTot.set(p.central, ct);
    });
    d.centrais.forEach(c => { const x = CEN_REG.get(c.central); if (!x || mi >= x.mi) CEN_REG.set(c.central, { reg: c.regional || '—', mi }); });
    const ch = _dgVgBuildCentralHealthData(d.pares, d.th, d.centrais);
    // Ajustes Y11/Y12 do fechamento DESCONSIDERADOS (já fora de pares/totais na
    // origem, buildDashboardGerencialResults). Guardados só para o pill do
    // cabeçalho e o Raio-X — com os campos que o modal openFechModal (ui.js) lê.
    const fech = new Map();
    d.fech.forEach(([central, x]) => {
      const k = central + '|||' + (x.material || '—');
      if (!fech.has(k)) fech.set(k, []);
      fech.get(k).push({ movimento: x.movimento, central: x.central || central, material: x.material, materialOriginal: x.materialOriginal, pedido: x.pedido, documento: x.documento, dtLanc: x.dtLanc, dtReg: x.dtReg, peso: x.peso, valorTotal: x.valorTotal, custoUnit: x.custoUnit });
    });
    // Trava de custo do mês (precoMesPendente): só em mês calculado ao vivo — a fotografia já fechou com o custo do mês.
    const pp = origem === 'fotografia' ? [] : _dgPrecoMesPendentes(d.pares, mAno(mi), mMes(mi) + 1);
    MES.set(mi, { mi, origem, meta: meta || null, erro: erro || null, th: d.th, cenLv: new Map(ch.linhas.map(l => [l.central, l.level])), cenTot, fech, pp, pm: d.pm, teoK: d.teoK });
  }

  // Visão Simplificada: o que o Detalhado Analítico da Clássica tira de results
  // (descartado depois). pm = Σ peso e nº de entregas por tipo (Caminhões/
  // Carretas/IBCs) — o período soma e só então divide; teoK = Est. Teórico
  // total do mês, mesma conta do KPI hero (denominador da % dos rankings).
  function extrasDe(results, pares) {
    const pm = { caminhoes: [0, 0], carretas: [0, 0], ibcs: [0, 0] };
    _daBuildEntradasFlat(results).forEach(e => { pm[e.tipo][0] += e.peso; pm[e.tipo][1]++; });
    const mv = _dgVgMovimentacaoTotais(results);
    return { pm, teoK: _dgVgEstoqueTotais(pares).totalIni + mv.totalEnt + mv.totalSai + (mv.totalAju || 0) };
  }

  // Fotografia (payload cru ou fz já hidratada pelo Gerencial): só o leve.
  function extrairFz(fz) {
    const fech = [];
    fz.results.forEach(r => (r.sapFechExcluidos || []).forEach(x => fech.push([r.central, x])));
    const sc = fz.saidasCustoV === DG_SAIDAS_CUSTO_V ? fz.saidasCusto : null;
    // payload cru traz o materialCatKeyMap como lista de pares
    const res = fz.results.map(r => r.materialCatKeyMap instanceof Map ? r : { ...r, materialCatKeyMap: new Map(r.materialCatKeyMap || []) });
    return { pares: fz.pares, centrais: _dgVgCentraisDoPeriodo(fz.results), th: fz.thresholds, fech, sc, ...extrasDe(res, fz.pares) };
  }

  // Precisão de custo: custo unit. das Saídas DO PRÓPRIO MÊS por central × material
  // ('central|||mat|||mi' → [kg, Σcusto×kg]) — mesma regra de _dgSaidasCustoPorPar
  // (peso e custo > 0, kg convertido), sem cair na saída de meses anteriores.
  // Uma passada na base inteira, refeita quando os dados mudam.
  let SAIC = null, SAICv = null;
  function saidasCustoMes() {
    const v = (typeof _dadosVersao !== 'undefined' ? _dadosVersao : '') + '|' + state.saidas.length;
    if (SAIC && SAICv === v) return SAIC;
    SAIC = new Map(); SAICv = v;
    for (const x of state.saidas) {
      const custo = num(x.custo), pe = num(x.peso);
      if (!(custo > 0) || !(pe > 0)) continue;
      const ts = parseDateTs(x.dtEmissao); if (ts === null) continue;
      const dt = new Date(ts), k = (x.central || '') + '|||' + (x.material || '—') + '|||' + miDe(dt.getFullYear(), dt.getMonth());
      const kg = _convertNfPesoToKg(pe, x.um, x.material, x.fornecedor), a = SAIC.get(k);
      if (a) { a[0] += kg; a[1] += custo * kg; } else SAIC.set(k, [kg, custo * kg]);
    }
    return SAIC;
  }

  // Mesmo cálculo da Clássica para um mês inteiro (aoVivo: ignora fotografia).
  function calcularVivo(mi) {
    const dtIni = new Date(mAno(mi), mMes(mi), 1), dtFim = new Date(mAno(mi), mMes(mi) + 1, 0, 23, 59, 59);
    const th = getHealthThresholds();
    const results = buildDashboardGerencialResults(dtIni, dtFim, { aoVivo: true });
    const pares = _dgVgBuildPares(results, th, dtIni, dtFim);
    const fech = [];
    results.forEach(r => (r.sapFechExcluidos || []).forEach(x => fech.push([r.central, x])));
    return { pares, centrais: _dgVgCentraisDoPeriodo(results), th, fech, ...extrasDe(results, pares) };
  }

  // Contagens das terças: 'central|||material|||AAAA-MM-DD' → Σ peso dos
  // lançamentos do dia. Uma passada nos lançamentos, refeita quando os dados mudam.
  let CNT = null, CNTv = null;
  function contagensTerca() {
    const v = typeof _dadosVersao !== 'undefined' ? _dadosVersao : '';
    if (CNT && CNTv === v) return CNT;
    CNT = new Map(); CNTv = v;
    getLancIndex().byCentralMat.forEach((mats, cen) => mats.forEach((arr, mat) => arr.forEach(rec => {
      const ts = parseDateTs(rec.dtLanc); if (ts === null) return;
      const d = new Date(ts); if (d.getDay() !== 2) return;
      const k = cen + '|||' + mat + '|||' + localISODate(d);
      CNT.set(k, (CNT.get(k) || 0) + num(rec.peso));
    })));
    return CNT;
  }

  // Semana (quarta a terça), sempre ao vivo: mesmo cálculo da Clássica no
  // intervalo, mas Est. Inicial = contagem da terça anterior e Est. Final =
  // contagem da terça que fecha a semana — o dia exato, sem cair para outro
  // dia (contagem de segunda contra movimento até terça inventaria variação).
  // Par sem as duas contagens fica fora da semana (não há inventário a comparar).
  function calcularSemana(wi) {
    const dtIni = dtIniDe(wi), dtFim = dtFimDe(wi), th = getHealthThresholds(), cnt = contagensTerca();
    const dA = '|||' + isoDia(terca(wi) - 7), dB = '|||' + isoDia(terca(wi));
    const results = buildDashboardGerencialResults(dtIni, dtFim, { aoVivo: true });
    results.forEach(r => {
      const e = {};
      r.allMats.forEach(mat => { const k = r.central + '|||' + mat, a = cnt.get(k + dA), b = cnt.get(k + dB); e[mat] = { ini: a == null ? null : { value: a }, fim: b == null ? null : { value: b } }; });
      r.estPorMat = e;
    });
    const pares = _dgVgBuildPares(results, th, dtIni, dtFim).filter(p => { const k = p.central + '|||' + p.mat; return cnt.has(k + dA) && cnt.has(k + dB); });
    const fech = [];
    results.forEach(r => (r.sapFechExcluidos || []).forEach(x => fech.push([r.central, x])));
    // Semana: pares sem as duas contagens saem, então o Est. Teórico total vem dos próprios pares.
    return { pares, centrais: _dgVgCentraisDoPeriodo(results), th, fech, ...extrasDe(results, pares), teoK: soma(pares, p => (p.estoqueIni || 0) + (p.entKg || 0) + (p.saiKg || 0) + (p.ajuKg || 0)) };
  }

  async function carregarMetas() {
    if (!window.supabaseClient) return;
    const { data, error } = await window.supabaseClient.from('dg_fotografias')
      .select('id, ano, mes, versao, gerado_em, gerado_por_nome, hash').eq('vigente', true);
    if (error) throw error;
    metasFz = new Map((data || []).map(m => [_dgFzChave(m.ano, m.mes), m]));
  }

  // Mesmo download/conferência de dgFotografiasPrefetch, sem guardar o payload inteiro.
  async function baixarFz(meta) {
    const { data, error } = await window.supabaseClient.from('dg_fotografias').select('payload').eq('id', meta.id).single();
    if (error) throw error;
    const blob = await (await fetch('data:application/gzip;base64,' + data.payload)).blob();
    const json = await _cbGunzipBlob(blob);
    if (await _cbSha256Hex(json) !== meta.hash) throw new Error('fotografia corrompida (hash não confere)');
    const payload = JSON.parse(json);
    if (payload.formato !== DG_FZ_FORMATO) throw new Error(`formato ${payload.formato} desconhecido`);
    return extrairFz(payload);
  }

  async function carregarMes(mi, g) {
    const ano = mAno(mi), mes = mMes(mi) + 1, k = mKey(mi);
    let d = null, origem = 'vivo', meta = null, erro = null;
    if (ehSem(mi)) { await pausa(); if (g !== gen) return; return registrarMes(mi, calcularSemana(mi), origem); }
    if (isPeriodoFechado(ano, mes)) {
      origem = 'sem_foto';
      const c = _dgFzCache.get(k), m = metasFz && metasFz.get(k);
      try {
        if (c && c.fz && (!m || c.id === m.id)) { d = extrairFz(c.fz); origem = 'fotografia'; meta = c.meta; }
        else if (m) { d = await baixarFz(m); origem = 'fotografia'; meta = m; }
      } catch (err) {
        console.warn(`[Cockpit] Falha ao carregar a fotografia de ${k}:`, err);
        origem = 'erro'; erro = err.message || String(err);
      }
    }
    if (g !== gen) return;
    // Ao vivo: o Est. Inicial parte da fotografia do mês anterior fechado.
    // ponytail: pode baixar de novo uma fotografia que o Cockpit já leu (extrairFz
    // descarta estPorMat); se pesar, guardar o índice de Est. Final aqui.
    if (!d) { await dgFotografiasPrefetch([{ ano, mes }]); await pausa(); if (g !== gen) return; d = calcularVivo(mi); }
    registrarMes(mi, d, origem, meta, erro);
  }

  function carregar(mi) {
    if (MES.has(mi)) return Promise.resolve();
    if (!PROM.has(mi)) {
      const g = gen;
      PROM.set(mi, carregarMes(mi, g).catch(err => { console.error(`[Cockpit] Erro ao calcular ${mRot(mi)}:`, err); }).finally(() => { if (g === gen) PROM.delete(mi); }));
    }
    return PROM.get(mi);
  }

  // Carrega os meses que faltam, um por vez, com o andamento na barra.
  async function garantir(lista) {
    const g = gen;
    const falta = [...new Set(lista)].filter(mi => disp(mi) && !MES.has(mi)).sort((a, b) => b - a);
    for (let i = 0; i < falta.length; i++) {
      if (g !== gen) return false;
      status(`Carregando ${mRot(falta[i])} (${i + 1} de ${falta.length})…`, true);
      await pausa();
      await carregar(falta[i]);
    }
    return g === gen;
  }

  // Pares com variação sem custo do próprio mês no Custos SAP, nos meses do período (o mês vai no motivo quando são vários).
  function ppDe(P) {
    const L = [];
    for (let mi = P.a; mi <= P.b; mi++) ((MES.get(mi) || {}).pp || []).forEach(x => L.push(nM(P) > 1 ? { ...x, motivo: mRot(mi) + ' · ' + x.motivo } : x));
    return L;
  }

  /* ───────────── agregações ───────────── */
  // Resumo do item no período: fluxos somados, estoques das pontas, pior nível e meses fora da margem.
  function sp(it, P) {
    // Mês avulso é barato (1 consulta) e são muitos (gráficos de 12 meses × itens):
    // só período de vários meses vai para o cache.
    const um = P.a === P.b, ck = um ? null : it.id + '|' + P.a + '|' + P.b, hit = um ? null : SPC.get(ck);
    if (hit) return hit;
    const cnt = zc();
    let ini = 0, fim = 0, ent = 0, sai = 0, aju = 0, diff = 0, rsv = 0, teo = 0, perda = 0, sobra = 0, perdaKg = 0, sobraKg = 0, pDes = 0, pBase = 0, lvl = null, n = 0;
    for (let mi = P.a; mi <= P.b; mi++) {
      const r = it.s.get(mi); if (!r) continue;
      // Pontas do período: Est. Inicial do 1º mês e Est. Final do último (as
      // mesmas da Clássica nesses meses); item sem registro na ponta conta 0.
      if (mi === P.a) ini = r.ini;
      if (mi === P.b) fim = r.fim;
      n++;
      ent += r.ent; sai += r.sai; aju += r.aju; diff += r.diff; rsv += r.rs; teo += r.ini + r.ent + r.sai + r.aju;
      if (r.diff < 0) { perda += r.rs; perdaKg += r.diff; } else { sobra += r.rs; sobraKg += r.diff; }
      if (r.ks > 0 && r.cm > 0) { pDes += Math.abs(r.cm - r.cs) * r.ks; pBase += r.cs * r.ks; }
      if (r.lvl in cnt) { cnt[r.lvl]++; if (lvl == null || ORD[r.lvl] > ORD[lvl]) lvl = r.lvl; }
    }
    const nc = cnt.bom + cnt.atencao + cnt.urgente + cnt.critico;
    const o = { ini, fim, ent, sai, aju, diff, rs: rsv, teo, perda, sobra, perdaKg, sobraKg, pDes, pBase, pct: Math.abs(teo) > 0.0001 ? diff / teo * 100 : 0, lvl: lvl || (n ? 'sem_movimento' : null), cnt, n, nc, ruins: nc - cnt.bom };
    if (!um) SPC.set(ck, o);
    return o;
  }
  // lv = itens pelo pior nível no período; lvM = item-meses por nível (base da Saúde e do donut).
  function agg(items, P) {
    const o = { ini: 0, fim: 0, ent: 0, sai: 0, aju: 0, diff: 0, rs: 0, teo: 0, perda: 0, sobra: 0, perdaKg: 0, sobraKg: 0, pDes: 0, pBase: 0, n: 0, lv: zc(), lvM: zc() };
    items.forEach(it => {
      const s = sp(it, P); if (!s.n) return;
      o.ini += s.ini; o.fim += s.fim; o.ent += s.ent; o.sai += s.sai; o.aju += s.aju; o.diff += s.diff; o.rs += s.rs; o.teo += s.teo;
      o.perda += s.perda; o.sobra += s.sobra; o.perdaKg += s.perdaKg; o.sobraKg += s.sobraKg; o.pDes += s.pDes; o.pBase += s.pBase;
      if (s.lvl in o.lv) o.lv[s.lvl]++;
      for (const k in s.cnt) o.lvM[k] += s.cnt[k];
      o.n++;
    });
    o.pct = Math.abs(o.teo) > 0.0001 ? o.diff / o.teo * 100 : 0;
    o.saude = saudeDe(o.lvM).score;
    o.nItens = o.lv.bom + o.lv.atencao + o.lv.urgente + o.lv.critico;
    o.fora = o.nItens - o.lv.bom;
    o.absRs = o.sobra - o.perda;
    o.absKg = o.sobraKg - o.perdaKg;  // bruto físico: ordena os rankings (estoque físico manda, R$ é secundário)
    o.prec = o.pBase > 0 ? Math.max(0, 100 - o.pDes / o.pBase * 100) : null;  // Precisão de custo (Saídas × Custos SAP)
    return o;
  }
  const grupos = (items, chave) => { const g = new Map(); items.forEach(it => { const k = it[chave]; if (!g.has(k)) g.set(k, []); g.get(k).push(it); }); return g; };
  const regDe = c => (CEN_REG.get(c) || {}).reg || '—';
  const reincidencia = (it, mi) => { const r0 = it.s.get(mi); if (!r0 || !FORA[r0.lvl]) return 0; const s0 = Math.sign(r0.diff); let n = 0; for (let k = mi; MES.has(k); k--) { const r = it.s.get(k); if (!r || !FORA[r.lvl] || Math.sign(r.diff) !== s0) break; n++; } return n; };

  // Saúde das centrais: contagem central-mês. Sem filtro usa a classificação
  // oficial do mês (_dgVgBuildCentralHealthData); com filtro reclassifica
  // cada central só com os itens filtrados (calcHealthScore, mesma função).
  function saudeCentrais(P, items) {
    const cnt = zc(), porCen = new Map();
    for (let mi = P.a; mi <= P.b; mi++) {
      const M = MES.get(mi); if (!M) continue;
      let lv = M.cenLv;
      if (items) {
        lv = new Map(); const md = new Map();
        items.forEach(it => { const r = it.s.get(mi); if (!r) return; if (!md.has(it.cen)) md.set(it.cen, []); if (r.lvl !== 'sem_movimento') md.get(it.cen).push({ mat: it.mat, diff: r.ds, catKey: it.cat }); });
        md.forEach((ds, c) => { const l = calcHealthScore(ds, null, null, M.th).level; lv.set(c, (!l || l === 'ok' || l === 'none') ? 'bom' : l); });
      }
      lv.forEach((l, c) => {
        cnt[l]++;
        let x = porCen.get(c); if (!x) porCen.set(c, x = { c, reg: regDe(c), cnt: zc(), diff: 0, rs: 0 });
        x.cnt[l]++;
        const ct = M.cenTot.get(c); if (ct) { x.diff += ct.diff; x.rs += ct.rs; }
      });
    }
    const s = saudeDe(cnt);
    porCen.forEach(x => { let w = 'bom'; NIVS.forEach(l => { if (x.cnt[l] && ORD[l] > ORD[w]) w = l; }); x.pior = w; });
    return { cnt, score: s.score, nivel: s.level, porCen };
  }

  /* ───────────── justificativas (Inventário) e comentários ───────────── */
  let _jSrc = null, _jLen = -1, JUST = new Map();
  function justIdx() {
    const src = (typeof state !== 'undefined' && Array.isArray(state.invJustificativas)) ? state.invJustificativas : [];
    if (src !== _jSrc || src.length !== _jLen) { JUST = new Map(src.map(r => [r.k, r])); _jSrc = src; _jLen = src.length; }
    return JUST;
  }
  const justDe = (it, mi) => justIdx().get(mKey(mi) + '|||' + it.cen + '|||' + it.mat) || null;
  function estJust(it, mi) {
    const r = it.s.get(mi);
    if (!r || !FORA[r.lvl]) return 'margem';
    if (ehSem(mi)) return 'semana';
    const j = justDe(it, mi);
    if (!j || !(j.op || j.fiscal || j.saldo || j.custoMedioSap || j.documentoSap)) return 'justificar';
    if (!(j.op && j.fiscal)) return 'pendente';
    return (j.saldo && j.custoMedioSap && j.documentoSap && String(j.documentoSap).trim()) ? 'ajustado' : 'justificado';
  }
  const semJ = e => e === 'justificar' || e === 'pendente';
  // Pior estado no período + quantos meses fora da margem estão sem justificativa.
  function jP(it, P) { let st = 'margem', nSem = 0; for (let mi = P.a; mi <= P.b; mi++) { const e = estJust(it, mi); if (JORD[e] > JORD[st]) st = e; if (semJ(e)) nSem++; } return { st, nSem }; }
  // Correção P1 #2: UMA unidade — item-mês fora da margem sem Operacional + Fiscal.
  const semJCount = (items, P) => soma(items, it => jP(it, P).nSem);

  let _cSrc = null, _cLen = -1, COMS = new Map();
  function comsIdx() {
    const src = typeof _varComs !== 'undefined' && Array.isArray(_varComs) ? _varComs : [];
    if (src !== _cSrc || src.length !== _cLen) {
      COMS = new Map();
      src.forEach(r => { if (r.nf_chave || r.oc_id || r.tipo === 'evento' || !r.data) return; const k = r.central + '|||' + r.material; if (!COMS.has(k)) COMS.set(k, []); COMS.get(k).push(r); });
      COMS.forEach(a => a.sort((x, y) => String(x.data).localeCompare(String(y.data)) || String(x.created_at).localeCompare(String(y.created_at))));
      _cSrc = src; _cLen = src.length;
    }
    return COMS;
  }
  const comsDe = (it, ini, fim) => (comsIdx().get(it.k) || []).filter(r => r.data >= ini && r.data <= fim);
  const causaDoTexto = tx => typeof varComCausaDe === 'function' ? varComCausaDe(tx) : null;
  const textoSemCausa = tx => typeof _varComSemCausa === 'function' ? _varComSemCausa(tx) : String(tx || '');
  // Causa do item no mês = a do comentário mais recente com causa. Correção
  // P1 #6: "Em apuração" não é causa — fica separada, junto de "sem comentário".
  const EM_APURACAO = 'Em apuração (causa pendente)', SEM_COM = 'Sem comentário';
  function causaMes(it, mi) {
    const cs = comsDe(it, isoIni(mi), isoFim(mi));
    for (let i = cs.length - 1; i >= 0; i--) { const c = causaDoTexto(cs[i].texto); if (c) return c === 'Em apuração com a central' ? EM_APURACAO : c; }
    return cs.length ? 'Outro' : SEM_COM;
  }
  function causasDe(items, P) {
    const c = {};
    items.forEach(it => { for (let mi = P.a; mi <= P.b; mi++) { const r = it.s.get(mi); if (!r || !FORA[r.lvl]) continue; const k = causaMes(it, mi), x = c[k] = c[k] || { v: 0, r: 0, ps: new Set() }; x.v += Math.abs(r.diff); x.r += Math.abs(r.rs); x.ps.add(it); } });
    const ext = k => k === EM_APURACAO || k === SEM_COM;
    return Object.entries(c).sort((a, b) => (ext(a[0]) - ext(b[0])) || b[1].v - a[1].v)
      .map(([k, v]) => ({ rot: k, v: v.v, cor: k === SEM_COM ? 'var(--cr)' : k === EM_APURACAO ? 'var(--tx3)' : 'var(--at)', val: t(v.v), val2: `${pl(v.ps.size, 'item', 'itens')} · ${rs(v.r)}`, attr: `data-grupo="causa:${esc(k)}"` }));
  }

  /* ═════════════ GRÁFICOS (SVG à mão, portados do protótipo) ═════════════ */
  const REG = new Map(); let regN = 0, RO = null;
  function draw(el) { const w = Math.floor(el.clientWidth); if (!w) return; el._w = w; try { el.innerHTML = el._fn(w); } catch (err) { console.error('[Cockpit] gráfico:', err); el.innerHTML = '<p class="note">Não foi possível desenhar este gráfico.</p>'; } }
  function chart(el, fn) {
    el._fn = fn; draw(el);
    RO = RO || new ResizeObserver(es => es.forEach(e => { const w = Math.floor(e.contentRect.width); if (w && w !== e.target._w) draw(e.target); }));
    RO.observe(el);
  }
  const ph = fn => { const k = 'c' + (++regN); REG.set(k, fn); return `<div class="ch" data-ch="${k}"></div>`; };
  function hydrate(root) { root.querySelectorAll('[data-ch]').forEach(el => { const fn = REG.get(el.dataset.ch); if (fn) { REG.delete(el.dataset.ch); chart(el, fn); } }); }
  // Troca o conteúdo soltando os gráficos antigos do ResizeObserver.
  function pintar(el, html) { if (RO) el.querySelectorAll('.ch').forEach(c => RO.unobserve(c)); el.innerHTML = html; hydrate(el); }

  function ticks(lo, hi, n) {
    if (!(hi > lo)) hi = lo + 1;
    const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
    const st = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw);
    const out = []; for (let v = Math.floor(lo / st) * st; v <= Math.ceil(hi / st) * st + st / 2; v += st) out.push(+v.toFixed(10));
    return out;
  }
  const path = pts => { let d = '', pen = false; pts.forEach(p => { if (!p) { pen = false; return; } d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); pen = true; }); return d; };

  function svgLine(w, o) {
    const h = o.h || 220, L = o.L || 70, R = o.R || 18, T = 16, B = 30, n = o.labels.length;
    if (!n) return '<p class="note">Sem dados.</p>';
    const vals = []; o.series.forEach(s => s.vals.forEach(v => v != null && vals.push(v)));
    if (o.band) vals.push(...o.band); if (o.zero !== false) vals.push(0);
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const tk = ticks(lo, hi, o.nt || 4); lo = tk[0]; hi = tk[tk.length - 1];
    const iw = w - L - R, X = i => L + (n > 1 ? i * iw / (n - 1) : iw / 2), Y = v => T + (hi - v) / (hi - lo) * (h - T - B);
    const f = o.fmt || nf;
    let s = `<svg class="svgc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.aria || '')}">`;
    if (o.sel) { const hw = n > 1 ? iw / (n - 1) / 2 : 0; s += `<rect x="${Math.max(L, X(o.sel[0]) - hw)}" y="${T}" width="${Math.max(0, Math.min(w - R, X(o.sel[1]) + hw) - Math.max(L, X(o.sel[0]) - hw))}" height="${h - T - B}" style="fill:var(--ac2);pointer-events:none"/>`; }
    if (o.band) s += `<rect x="${L}" y="${Y(o.band[1])}" width="${iw}" height="${Math.max(0, Y(o.band[0]) - Y(o.band[1]))}" style="fill:var(--ok2)"/><text x="${w - R - 6}" y="${Y(o.band[1]) + 14}" text-anchor="end" class="ax" style="fill:var(--ok)">${esc(o.bandRot || 'dentro da margem')}</text>`;
    tk.forEach(v => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" class="${Math.abs(v) < 1e-9 ? 'g0' : 'g'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="ax">${esc(f(v))}</text>`; });
    const step = Math.max(1, Math.ceil(n * 48 / iw));
    o.labels.forEach((l, i) => { if ((n - 1 - i) % step === 0) s += `<text x="${X(i)}" y="${h - 8}" text-anchor="middle" class="ax">${esc(l)}</text>`; });
    if (o.tip) for (let i = 0; i < n; i++) { const x0 = i ? (X(i - 1) + X(i)) / 2 : L, x1 = i < n - 1 ? (X(i) + X(i + 1)) / 2 : w - R; s += `<rect class="hov" x="${x0}" y="${T}" width="${Math.max(0, x1 - x0)}" height="${h - T - B}" data-tip="${esc(o.tip(i))}"/>`; }
    o.series.forEach(se => {
      const pts = se.vals.map((v, i) => v == null ? null : [X(i), Y(v)]);
      s += `<path d="${path(pts)}" style="fill:none;stroke:${se.cor};stroke-width:${se.lw || 2.25};stroke-linejoin:round;stroke-linecap:round;pointer-events:none"/>`;
      if (se.dots) pts.forEach((p, i) => { if (p) s += `<circle cx="${p[0]}" cy="${p[1]}" r="3.6" style="fill:${se.dots(i)};stroke:var(--bg2);stroke-width:1.5;pointer-events:none"/>`; });
      const li = pts.map((p, i) => p ? i : -1).filter(i => i >= 0).pop();
      if (li != null) s += `<circle cx="${pts[li][0]}" cy="${pts[li][1]}" r="5" style="fill:${se.dots ? se.dots(li) : se.cor};stroke:var(--bg2);stroke-width:2;pointer-events:none"/>`;
    });
    if (n > 1) (o.markers || []).forEach(mk => {
      const sv = o.series[0].vals, i0 = Math.max(0, Math.floor(mk.x)), i1 = Math.min(n - 1, i0 + 1), fr = mk.x - i0;
      const a = sv[i0] ?? sv[i1] ?? 0, b = sv[i1] ?? a, x = L + mk.x * iw / (n - 1), y = Y(a + (b - a) * fr);
      s += `<g class="mk" data-tip="${esc(mk.tip)}"><circle cx="${x}" cy="${y}" r="8" style="fill:var(--bg2);stroke:var(--ac);stroke-width:2"/><text x="${x}" y="${y + 3.5}" text-anchor="middle" class="mk-t" style="fill:var(--ac)">${mk.n}</text></g>`;
    });
    return s + '</svg>';
  }

  // Evolução do estoque: barras Entradas × Saídas e a linha do Est. Final em
  // cima; embaixo a faixa de sobra/desfalque (escala própria), âmbar acima de
  // zero e vermelha abaixo.
  let gradN = 0;
  function svgEvolucao(w, o) {
    const n = o.labels.length; if (!n) return '<p class="note">Sem dados.</p>';
    const L = o.L || 80, R = 14, T = 14, H1 = 230, GAP = 40, H2 = 110, B = 28, h = T + H1 + GAP + H2 + B;
    const iw = w - L - R, gw = iw / n, cx = i => L + gw * i + gw / 2, bw = Math.max(3, Math.min(18, gw * 0.3));
    const tk1 = ticks(0, Math.max(1, ...o.ent, ...o.sai, ...o.fim), 4), hi1 = tk1[tk1.length - 1], Y1 = v => T + (hi1 - v) / hi1 * H1;
    const tk2 = ticks(Math.min(0, ...o.diff), Math.max(0, ...o.diff), 3), lo2 = tk2[0], hi2 = tk2[tk2.length - 1], t2 = T + H1 + GAP, Y2 = v => t2 + (hi2 - v) / ((hi2 - lo2) || 1) * H2;
    const z = Y2(0), zf = (z - t2) / H2, id = 'ckgev' + (++gradN), f1 = o.fmt || nf, f2 = o.fmtD || nf;
    let s = `<svg class="svgc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Evolução do estoque"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${t2}" x2="0" y2="${t2 + H2}"><stop offset="${Math.max(0, zf - 0.07)}" style="stop-color:var(--at)"/><stop offset="${Math.min(1, zf + 0.07)}" style="stop-color:var(--cr)"/></linearGradient></defs>`;
    if (o.sel) s += `<rect x="${L + gw * o.sel[0]}" y="${T}" width="${gw * (o.sel[1] - o.sel[0] + 1)}" height="${t2 + H2 - T}" style="fill:var(--ac2);pointer-events:none"/>`;
    if (o.tip) for (let i = 0; i < n; i++) s += `<rect class="hov" x="${L + gw * i}" y="${T}" width="${gw}" height="${t2 + H2 - T}" data-tip="${esc(o.tip(i))}"/>`;
    tk1.forEach(v => { s += `<line x1="${L}" x2="${w - R}" y1="${Y1(v)}" y2="${Y1(v)}" class="${v ? 'g' : 'g0'}"/><text x="${L - 8}" y="${Y1(v) + 4}" text-anchor="end" class="ax">${esc(f1(v))}</text>`; });
    tk2.forEach(v => { s += `<line x1="${L}" x2="${w - R}" y1="${Y2(v)}" y2="${Y2(v)}" class="${Math.abs(v) < 1e-9 ? 'g0' : 'g'}"/><text x="${L - 8}" y="${Y2(v) + 4}" text-anchor="end" class="ax">${esc(f2(v))}</text>`; });
    s += `<text x="${L}" y="${t2 - 14}" class="lbl">Sobra / desfalque</text>`;
    const step = Math.max(1, Math.ceil(n * 40 / iw));
    for (let i = 0; i < n; i++) {
      s += `<rect x="${cx(i) - bw - 1}" y="${Y1(o.ent[i])}" width="${bw}" height="${Math.max(0, Y1(0) - Y1(o.ent[i]))}" rx="2" style="fill:var(--ok);opacity:.85;pointer-events:none"/>`
        + `<rect x="${cx(i) + 1}" y="${Y1(o.sai[i])}" width="${bw}" height="${Math.max(0, Y1(0) - Y1(o.sai[i]))}" rx="2" style="fill:var(--cr);opacity:.85;pointer-events:none"/>`;
      if ((n - 1 - i) % step === 0) s += `<text x="${cx(i)}" y="${h - 8}" text-anchor="middle" class="ax">${esc(o.labels[i])}</text>`;
    }
    const pf = o.fim.map((v, i) => [cx(i), Y1(v)]);
    s += `<path d="${path(pf)}" style="fill:none;stroke:var(--ac);stroke-width:2.5;stroke-linejoin:round;pointer-events:none"/>` + pf.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" style="fill:var(--ac);stroke:var(--bg2);stroke-width:1.5;pointer-events:none"/>`).join('');
    const pd = o.diff.map((v, i) => [cx(i), Y2(v)]);
    s += `<path d="M${pd[0][0]} ${z}L${path(pd).slice(1)}L${pd[n - 1][0]} ${z}Z" style="fill:url(#${id});opacity:.16;pointer-events:none"/>`
      + `<path d="${path(pd)}" style="fill:none;stroke:url(#${id});stroke-width:2.5;stroke-linejoin:round;pointer-events:none"/>`
      + pd.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" style="fill:${o.diff[i] < 0 ? 'var(--cr)' : 'var(--at)'};stroke:var(--bg2);stroke-width:1.5;pointer-events:none"/>`).join('');
    return s + '</svg>';
  }

  // Variação de inventário a inventário (barras: vermelho desfalque, âmbar
  // sobra) + duas faixas de Saúde por mês (materiais e centrais), cada célula
  // na cor do nível, com ▲/▼ em relação ao mês anterior. Tela estreita: 6 meses.
  function svgInvSaude(w, o) {
    const cut = w < 600 ? Math.max(0, o.v.length - 6) : 0, V = o.v.slice(cut), LB = o.labels.slice(cut), n = V.length;
    if (!n) return '<p class="note">Sem dados.</p>';
    const estreito = w < 600, L = estreito ? 70 : 112, R = 10, T = 24, H1 = 200, RH = 28, RG = 6, top2 = T + H1 + 34, h = top2 + 2 * RH + RG + 4;
    const iw = w - L - R, gw = iw / n, cx = i => L + gw * i + gw / 2, bw = Math.max(6, Math.min(44, gw * 0.56)), f = o.fmt || nf;
    const tk = ticks(Math.min(0, ...V), Math.max(0, ...V), 4), lo = tk[0], hi = tk[tk.length - 1], Y = v => T + (hi - v) / ((hi - lo) || 1) * H1;
    let s = `<svg class="svgc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.aria || '')}">`;
    if (o.sel && o.sel[1] >= cut) { const a = Math.max(0, o.sel[0] - cut), b = o.sel[1] - cut; s += `<rect x="${L + gw * a}" y="${T - 16}" width="${gw * (b - a + 1)}" height="${h - T + 14}" rx="8" style="fill:var(--ac2);pointer-events:none"/>`; }
    for (let i = 0; i < n; i++) s += `<rect class="hov" x="${L + gw * i}" y="${T - 16}" width="${gw}" height="${h - T + 14}" rx="8"${o.tip ? ` data-tip="${esc(o.tip(i + cut))}"` : ''}${o.attr ? ' ' + o.attr(i + cut) + ' style="cursor:pointer"' : ''}/>`;
    tk.forEach(v => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" class="${Math.abs(v) < 1e-9 ? 'g0' : 'g'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="ax">${esc(f(v))}</text>`; });
    for (let i = 0; i < n; i++) {
      const v = V[i], y0 = Y(0), y1 = Y(v), cr = v < 0 ? 'var(--cr)' : 'var(--at)', top = Math.min(y0, y1), hh = Math.max(2, Math.abs(y1 - y0));
      s += `<rect x="${cx(i) - bw / 2}" y="${top}" width="${bw}" height="${hh}" rx="3" style="fill:${cr};opacity:.85;pointer-events:none"/>`;
      if (gw >= 44) s += `<text x="${cx(i)}" y="${v < 0 ? top + hh + 14 : top - 6}" text-anchor="middle" class="inv-v" style="fill:${cr};pointer-events:none">${esc(f(v))}</text>`;
      s += `<text x="${cx(i)}" y="${T + H1 + 22}" text-anchor="middle" class="ax" style="pointer-events:none">${esc(LB[i])}</text>`;
    }
    [[estreito ? 'Saúde mat.' : 'Saúde materiais', o.sm, o.sm0], [estreito ? 'Saúde cen.' : 'Saúde centrais', o.sc, o.sc0]].forEach(([rot, full, ant0], r) => {
      const y = top2 + r * (RH + RG), arr = full.slice(cut);
      s += `<text x="${L - 8}" y="${y + RH / 2 + 4}" text-anchor="end" class="lbl">${rot}</text>`;
      arr.forEach((sc, i) => {
        const lv = nivelDoScore(sc), a = i + cut ? full[i + cut - 1] : ant0, st = a == null || a === sc ? '' : `<tspan dx="3" class="inv-st" style="fill:${sc > a ? 'var(--ok)' : 'var(--cr)'}">${sc > a ? '▲' : '▼'}</tspan>`;
        s += `<rect x="${L + gw * i + 2}" y="${y}" width="${Math.max(2, gw - 4)}" height="${RH}" rx="6" style="fill:${NIV[lv].bg};pointer-events:none"/><text x="${cx(i)}" y="${y + RH / 2 + 4.5}" text-anchor="middle" class="inv-sc" style="fill:${NIV[lv].cor}">${sc}${st}</text>`;
      });
    });
    return s + '</svg>';
  }

  // Variação por regional/central no formato da Clássica (colunas, nome inclinado),
  // com desfalque para baixo e sobra para cima na mesma coluna; bolinha = líquido.
  function svgColunas(w, o) {
    const n = o.rows.length; if (!n) return '<p class="note">Sem dados.</p>';
    const L = 64, R = 10, T = 12, H = 230, B = 78, h = T + H + B, iw = w - L - R, gw = iw / n, cx = i => L + gw * i + gw / 2, bw = Math.max(8, Math.min(42, gw * 0.6));
    const tk = ticks(Math.min(0, ...o.rows.map(r => r.d)), Math.max(0, ...o.rows.map(r => r.s)), 4), lo = tk[0], hi = tk[tk.length - 1], Y = v => T + (hi - v) / ((hi - lo) || 1) * H;
    let s = `<svg class="svgc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.aria || '')}">`;
    o.rows.forEach((r, i) => { s += `<rect class="hov" x="${L + gw * i}" y="${T}" width="${gw}" height="${h - T}" rx="6" data-tip="${esc(r.tip)}" ${r.attr} style="cursor:pointer"/>`; });
    tk.forEach(v => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" class="${Math.abs(v) < 1e-9 ? 'g0' : 'g'}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="ax">${esc(t0s(v))}</text>`; });
    o.rows.forEach((r, i) => {
      const x = cx(i) - bw / 2, y0 = Y(0), liq = r.d + r.s;
      if (r.d < 0) s += `<rect x="${x}" y="${y0}" width="${bw}" height="${Math.max(1, Y(r.d) - y0)}" rx="3" style="fill:var(--cr);opacity:.85;pointer-events:none"/>`;
      if (r.s > 0) s += `<rect x="${x}" y="${Y(r.s)}" width="${bw}" height="${Math.max(1, y0 - Y(r.s))}" rx="3" style="fill:var(--at);opacity:.85;pointer-events:none"/>`;
      s += `<circle cx="${cx(i)}" cy="${Y(liq)}" r="4" style="fill:var(--tx);stroke:var(--bg2);stroke-width:1.5;pointer-events:none"/>`;
      s += `<text transform="translate(${cx(i) + 4} ${T + H + 14}) rotate(-38)" text-anchor="end" class="ax" style="font-size:11px;pointer-events:none">${esc(r.rot.length > 16 ? r.rot.slice(0, 15) + '…' : r.rot)}</text>`;
    });
    return s + '</svg>';
  }

  function svgWaterfall(w, o) {
    const h = o.h || 240, L = 8, R = 8, T = 30, B = 44, n = o.steps.length, f = o.fmt || ts;
    let cum = 0;
    const bars = o.steps.map(st => { let a, b; if (st.tot) { a = 0; b = st.v; } else { a = cum; b = cum + st.v; } cum = b; return { ...st, a, b }; });
    const lo = Math.min(0, ...bars.flatMap(b => [b.a, b.b])), hi = Math.max(...bars.flatMap(b => [b.a, b.b]));
    const Y = v => T + (hi - v) / ((hi - lo) || 1) * (h - T - B), slot = (w - L - R) / n, bw = Math.min(78, slot * 0.62);
    let s = `<svg class="svgc" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Movimento do estoque">`;
    s += `<line x1="${L}" x2="${w - R}" y1="${Y(0)}" y2="${Y(0)}" class="g0"/>`;
    bars.forEach((b, i) => {
      const x = L + slot * i + (slot - bw) / 2, y0 = Y(Math.max(b.a, b.b)), hh = Math.max(3, Math.abs(Y(b.a) - Y(b.b)));
      const txt = b.tot ? f(b.v).replace(/^[+−]/, '') : f(b.v);
      s += `<rect x="${x}" y="${y0}" width="${bw}" height="${hh}" rx="3" style="fill:${b.cor}" data-tip="${esc(b.rot + ': ' + txt + (b.tip ? '\n' + b.tip : ''))}"/>`;
      s += `<text x="${x + bw / 2}" y="${y0 - 8}" text-anchor="middle" class="val" style="${b.destaque ? `fill:${b.cor};font-weight:600;` : ''}${slot < 90 ? 'font-size:10.5px' : ''}">${esc(slot < 90 ? txt.replace(/\s*t$/, '') : txt)}</text>`;
      const pal = b.rot.split(' ');
      const l1 = pal.length > 1 && slot < 110 ? pal.slice(0, Math.ceil(pal.length / 2)).join(' ') : b.rot, l2 = l1 === b.rot ? '' : pal.slice(Math.ceil(pal.length / 2)).join(' ');
      s += `<text x="${x + bw / 2}" y="${h - 24}" text-anchor="middle" class="lbl">${esc(l1)}</text>${l2 ? `<text x="${x + bw / 2}" y="${h - 9}" text-anchor="middle" class="lbl">${esc(l2)}</text>` : ''}`;
      if (i < n - 1) { const nx = L + slot * (i + 1) + (slot - bw) / 2; s += `<line x1="${x + bw}" x2="${nx}" y1="${Y(b.b)}" y2="${Y(b.b)}" style="stroke:var(--tx3);stroke-dasharray:3 3"/>`; }
    });
    return s + '</svg>';
  }
  // Passos do waterfall: Ajustes só aparece quando houve (outros SAP, fora Y11/Y12).
  const passosEstoque = (g, kg) => [
    { rot: 'Est. Inicial', v: g.ini, tot: 1, cor: 'var(--tx3)' }, { rot: 'Entradas', v: g.ent, cor: 'var(--te)' }, { rot: 'Consumo', v: g.sai, cor: 'var(--pu)' },
    ...(Math.abs(g.aju) > 0.5 ? [{ rot: 'Outros', v: g.aju, cor: 'var(--go)', tip: 'Outros movimentos do SAP no mês (os Y11/Y12 do fechamento ficam fora)' }] : []),
    { rot: 'Variação', v: g.diff, cor: g.diff < 0 ? 'var(--cr)' : 'var(--at)', destaque: 1, tip: `Est. Teórico ${kg(g.teoP)}\nDesfalques ${kg(g.perdaKg)} · sobras ${kg(g.sobraKg)}` },
    { rot: 'Est. Final', v: g.fim, tot: 1, cor: 'var(--ac)' }];

  // Donut no formato da Macro: fatias com respiro, chamadas "% / N itens",
  // Saúde no centro; o mouse numa fatia esmaece as outras.
  const icS = (n, x, y, s) => `<svg x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${IC[n]}"/></svg>`;
  function donutMacro(o) {
    const c = o.counts, total = NIVS.reduce((a, k) => a + (c[k] || 0), 0);
    if (!total) return '<p class="note">Sem dados.</p>';
    const CX = 210, CY = 148, R = 104, ri = 60, CALL = R + 22, ELB = R + 44, TICK = 22, gap = 0.022;
    const pt = (r, a) => (CX + r * Math.cos(a)).toFixed(1) + ',' + (CY + r * Math.sin(a)).toFixed(1);
    let s = `<svg class="dnm" viewBox="-70 0 560 300" role="img" aria-label="${esc(o.aria || '')}">`, co = '', ang = -Math.PI / 2;
    NIVS.forEach(l => {
      const n = c[l] || 0; if (!n) return;
      const pct = n / total, sw = Math.max(pct * 2 * Math.PI - gap, 0.01), a0 = ang + gap / 2, ae = a0 + sw, mid = a0 + sw / 2, lg = sw > Math.PI ? 1 : 0, cr = NIV[l].cor;
      const d = pct > 0.999 ? `M${pt(R, -Math.PI / 2)} A${R},${R} 0 1,1 ${pt(R, -Math.PI / 2 + 6.28)} L${pt(ri, -Math.PI / 2 + 6.28)} A${ri},${ri} 0 1,0 ${pt(ri, -Math.PI / 2)} Z`
        : `M${pt(R, a0)} A${R},${R} 0 ${lg},1 ${pt(R, ae)} L${pt(ri, ae)} A${ri},${ri} 0 ${lg},0 ${pt(ri, a0)} Z`;
      s += `<path class="dnm-s" data-l="${l}" data-tip="${esc(o.tip ? o.tip(l, n, Math.round(pct * 100)) : '')}" d="${d}" style="fill:${cr};color:${cr}"/>`;
      if (pct >= 0.02) {
        const dir = Math.cos(mid) >= 0, ex = CX + ELB * Math.cos(mid), ey = CY + ELB * Math.sin(mid), tx = ex + (dir ? TICK : -TICK), lx = tx + (dir ? 4 : -4), an = dir ? 'start' : 'end';
        co += `<g class="dnm-c" data-l="${l}" style="color:${cr}"><polyline points="${pt(CALL, mid)} ${ex.toFixed(1)},${ey.toFixed(1)} ${tx.toFixed(1)},${ey.toFixed(1)}" style="fill:none;stroke:currentColor;stroke-width:1.2;stroke-opacity:.7;stroke-linecap:round;stroke-linejoin:round"/><circle cx="${(CX + CALL * Math.cos(mid)).toFixed(1)}" cy="${(CY + CALL * Math.sin(mid)).toFixed(1)}" r="2" style="fill:currentColor;opacity:.7"/>`
          + `<text x="${lx.toFixed(1)}" y="${(ey - 3).toFixed(1)}" text-anchor="${an}" class="dnm-p">${Math.round(pct * 100)}%${o.rotN ? ' / ' + o.rotN(n) : ''}</text><text x="${(lx + (dir ? 13 : -13)).toFixed(1)}" y="${(ey + 11).toFixed(1)}" text-anchor="${an}" class="dnm-n">${NIV[l].rot}</text>${icS(NIV[l].ic, dir ? lx : lx - 10, ey + 2.5, 10)}</g>`;
      }
      ang += sw + gap;
    });
    const sc = o.score, lv = nivelDoScore(sc), cr = NIV[lv].cor, SR = ri - 8, C = 2 * Math.PI * SR, rot = { bom: 'SAUDÁVEL', atencao: 'ATENÇÃO', urgente: 'URGENTE', critico: 'CRÍTICO' }[lv];
    s += co + `<g style="color:${cr};pointer-events:none"><circle cx="${CX}" cy="${CY}" r="${SR}" style="fill:none;stroke:var(--line);stroke-width:5"/><circle cx="${CX}" cy="${CY}" r="${SR}" style="fill:none;stroke:currentColor;stroke-width:5;stroke-dasharray:${(sc / 100 * C).toFixed(1)} ${C.toFixed(1)};stroke-dashoffset:${(C / 4).toFixed(1)};stroke-linecap:round;opacity:.55"/>`
      + `<text x="${CX}" y="${CY - 8}" text-anchor="middle" class="dnm-sc">${sc}%</text><text x="${CX + 6}" y="${CY + 13}" text-anchor="middle" class="dnm-lb">${rot}</text>${icS(NIV[lv].ic, CX + 6 - rot.length * 3.1 - 13, CY + 4.5, 10)}`
      + `<text x="${CX}" y="${CY + 32}" text-anchor="middle" class="dnm-t">${esc(o.rodape || '')}</text></g>`;
    return s + '</svg>';
  }

  function spark(vals, o = {}) {
    if (vals.length < 2) return '';
    const w = o.w || 92, h = o.h || 28, lo = Math.min(...vals, o.zero ? 0 : Infinity), hi = Math.max(...vals, o.zero ? 0 : -Infinity), span = (hi - lo) || 1;
    const X = i => 2 + i * (w - 4) / (vals.length - 1), Y = v => 3 + (hi - v) / span * (h - 6), cr = o.cor || 'var(--tx2)';
    const pts = vals.map((v, i) => [X(i), Y(v)]), lp = pts[pts.length - 1];
    let s = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true" style="display:block">`;
    if (o.zero && lo < 0 && hi > 0) s += `<line x1="0" x2="${w}" y1="${Y(0)}" y2="${Y(0)}" style="stroke:var(--line2);stroke-dasharray:2 2"/>`;
    s += `<path d="${path(pts)}L${lp[0]} ${h}L${pts[0][0]} ${h}Z" style="fill:${cr};opacity:.10"/><path d="${path(pts)}" style="fill:none;stroke:${cr};stroke-width:1.6;stroke-linejoin:round"/><circle cx="${lp[0]}" cy="${lp[1]}" r="2.6" style="fill:${cr}"/>`;
    return s + '</svg>';
  }

  // Barras: v (uma barra, divergente se houver + e −) ou neg/pos (perdas à
  // esquerda, sobras à direita no mesmo eixo — "bruto" da correção P1 #3).
  function barras(rows, o = {}) {
    if (!rows.length) return '<p class="note">Nada para mostrar.</p>';
    const dupla = rows.some(r => r.neg != null);
    const max = dupla ? Math.max(...rows.map(r => Math.max(Math.abs(r.neg || 0), r.pos || 0)), 1e-9) : Math.max(...rows.map(r => Math.abs(r.v)), 1e-9);
    const div = dupla || (!o.abs && rows.some(r => r.v < 0) && rows.some(r => r.v > 0));
    return `<div class="bars">${rows.map(r => {
      let bar;
      if (dupla) bar = `<span style="right:50%;width:${Math.abs(r.neg || 0) / max * 50}%;background:var(--cr)"></span><span style="left:50%;width:${(r.pos || 0) / max * 50}%;background:var(--at)"></span>`;
      else { const p = Math.abs(r.v) / max * (div ? 50 : 100); bar = `<span style="${div ? (r.v < 0 ? `right:50%;width:${p}%` : `left:50%;width:${p}%`) : `left:0;width:${p}%`};background:${r.cor}"></span>`; }
      return `<div class="br${r.attr ? ' clk' : ''}" ${r.attr || ''}${r.tip ? ` data-tip="${esc(r.tip)}"` : ''}><div class="bl"><span class="bn" title="${esc(r.rot)}">${r.pre || ''}${esc(r.rot)}</span>${r.sub ? `<small>${r.sub}</small>` : ''}</div><div class="bt">${bar}${div ? '<i class="mid"></i>' : ''}</div><div class="bv">${r.val}${r.val2 ? `<small>${r.val2}</small>` : ''}</div></div>`;
    }).join('')}</div>`;
  }

  // halteres: a = comparação (vazado), b = período (cheio). Piora = módulo cresce.
  function halteres(rows, o = {}) {
    const all = [0]; rows.forEach(r => all.push(r.a, r.b));
    const lo = Math.min(...all), hi = Math.max(...all), span = (hi - lo) || 1, X = v => (v - lo) / span * 100;
    return `<div class="db">${rows.map(r => {
      const pior = Math.abs(r.b) > Math.abs(r.a), cr = pior ? 'var(--cr)' : 'var(--ok)';
      return `<div class="db-r${r.attr ? ' clk' : ''}" ${r.attr || ''} data-tip="${esc(r.rot + '\n' + o.rotA + ': ' + o.fmt(r.a) + '\n' + o.rotB + ': ' + o.fmt(r.b))}"><div class="bl"><span class="bn">${r.pre || ''}${esc(r.rot)}</span>${r.sub ? `<small>${r.sub}</small>` : ''}</div><div class="db-t"><i class="db-z" style="left:${X(0)}%"></i><i class="db-l" style="left:${Math.min(X(r.a), X(r.b))}%;width:${Math.abs(X(r.a) - X(r.b))}%;background:${cr}"></i><i class="db-a" style="left:${X(r.a)}%"></i><i class="db-b" style="left:${X(r.b)}%;background:${cr}"></i></div><div class="bv">${cor(r.b, o.fmt(r.b))}<small>${dVar(r.b, r.a, o.fmt)}</small></div></div>`;
    }).join('')}</div><div class="db-leg"><span><i style="border:2px solid var(--tx3)"></i>${esc(o.rotA)}</span><span><i style="background:var(--cr)"></i>${esc(o.rotB)} (piorou)</span><span><i style="background:var(--ok)"></i>${esc(o.rotB)} (melhorou)</span></div>`;
  }

  /* ═════════════ TELA ═════════════ */
  const ABAS = [['resumo', 'Resumo'], ['variacao', 'Variação'], ['estoque', 'Estoque'], ['simplificada', 'Visão Simplificada']];
  const ATAL_M = [['mes', 'Mês'], ['tri', 'Trimestre'], ['ano', 'Ano'], ['12m', '12 meses']];
  const ATAL_S = [['sem', 'Semana'], ['4s', '4 semanas'], ['12s', '12 semanas']];
  const atal = () => gran === 'sem' ? ATAL_S : ATAL_M;
  let root = null, corpo = null, drawer = null, dB = null, dT = null, dBack = null, scrim = null, tip = null;
  let P = null, C = null, modo = 'ant', atalho = 'mes', aba = 'resumo', estCat = '', varNivel = 'reg', filtro = 'todos', busca = '', verTodos = false;
  let vAno = 0, vMes = 0, pend = null, carregou = false, pedido = 0;  // vMes: mês exibido na grade de semanas
  const pilha = [];
  const minMi = () => miDe(mAno(hojeMi()) - 2, 0);  // grade: de Jan de 2 anos atrás até o mês corrente
  const minW = () => { const j = dia0(mAno(hojeMi()) - 2, 0, 1), w = wiDoDia(j); return terca(w) < j ? w + 1 : w; };  // 1ª semana com a terça nesse Jan
  const minIdx = () => gran === 'sem' ? minW() : minMi();
  const $ = s => root.querySelector(s);

  const ativo = () => !!document.getElementById('page-dashboard')?.classList.contains('ck-on');
  const n = () => nM(P), rP = () => rotP(P), rC = () => rotP(C), cC = () => curtoP(C);
  // meses carregados até o fim do período (janela dos gráficos)
  const janela = k => { const b = (Pdash || P).b, r = []; for (let mi = b - k; mi <= b; mi++) if (MES.has(mi)) r.push(mi); return r; };
  // Mês clicado no gráfico de inventário: filtra SÓ a aba Variação (e a gaveta
  // aberta dela), sem mexer no período do dashboard. Troca P/C só durante o desenho.
  let varMi = null, Pdash = null;
  const comMes = fn => {
    if (varMi == null || aba !== 'variacao' || Pdash) return fn();
    const p0 = P, c0 = C; Pdash = p0; P = { a: varMi, b: varMi }; C = cmpDe(P, 'ant');
    try { return fn(); } finally { P = p0; C = c0; Pdash = null; }
  };
  const W = () => janela(11);
  const selW = w => { const a = w.indexOf(P.a), b = w.indexOf(P.b); return n() > 1 && a >= 0 && b >= 0 && b - a + 1 < w.length ? [a, b] : null; };
  const doPer = () => ARR.filter(it => sp(it, P).n);
  const status = (txt, spin, warn) => { const el = root && root.querySelector('#ck-status'); if (el) { el.className = 'ck-status' + (warn ? ' warn' : ''); el.innerHTML = txt ? (spin ? '<span class="ck-spin"></span>' : '') + txt : ''; } };

  // Pill discreto (fora do conteúdo): quantos ajustes Y11/Y12 do fechamento
  // ficaram fora do cálculo no período — mesmo critério e mesmo modal do
  // selo do card Variação da Clássica (openFechModal).
  let fechAtual = [];
  function pillFech() {
    const el = root.querySelector('#ck-fech'); if (!el) return;
    fechAtual = [];
    mesesDe(P).forEach(mi => { const M = MES.get(mi); if (M) M.fech.forEach(l => fechAtual.push(...l)); });
    const k = fechAtual.length;
    el.innerHTML = k ? `<button type="button" class="ck-fech" data-ck-fech title="${esc(`${nf(k)} ${k === 1 ? 'ajuste' : 'ajustes'} de fechamento (Y11/Y12) desconsiderado${k === 1 ? '' : 's'} em ${rP()} — não ${k === 1 ? 'entra' : 'entram'} na variação, igual à Clássica. Clique para ver.`)}">${ic('cal', 12)}${nf(k)} ${k === 1 ? 'desconsiderado' : 'desconsiderados'}</button>` : '';
  }

  // Origem dos números do período, no lugar do banner da Clássica.
  function statusOrigem() {
    pillFech();
    const ms = mesesDe(P).map(mi => MES.get(mi)).filter(Boolean);
    const foto = ms.filter(m => m.origem === 'fotografia').length, vivo = ms.filter(m => m.origem === 'vivo').length;
    const semF = ms.filter(m => m.origem === 'sem_foto' || m.origem === 'erro');
    if (semF.length) return status(`${ic('alert-triangle', 13)}<span title="${esc(semF.map(m => mRot(m.mi) + (m.erro ? ' — ' + m.erro : '')).join('\n'))}">${pl(semF.length, 'mês fechado', 'meses fechados')} sem fotografia — calculado ao vivo</span>`, false, true);
    if (foto && !vivo) return status(`${ic('lock', 13)}<span title="Números congelados na fotografia oficial do fechamento">Fotografia oficial</span>`);
    if (foto && vivo) return status(`${ic('lock', 13)}${foto} congelado${foto > 1 ? 's' : ''} · ${ic('live', 13)}${vivo} ao vivo`);
    if (ehSem(P.b)) return status(`${ic('live', 13)}<span title="Semana (quarta a terça) calculada ao vivo: Est. Inicial e Final = contagens das terças; par sem as duas contagens fica fora">Semana — ao vivo</span>`);
    return status(`${ic('live', 13)}<span title="Mês aberto: os números podem mudar até o fechamento">Mês aberto — ao vivo</span>`);
  }

  function montar() {
    if (root) return;
    root = document.getElementById('ck-root');
    if (!root) return;
    root.innerHTML = `<div class="ck-head"><nav class="ck-tabs" role="tablist">${ABAS.map(([id, rot]) => `<button class="ck-tab" role="tab" data-tab="${id}" aria-selected="false">${rot}</button>`).join('')}</nav>
      <div class="ck-head-r"><span id="ck-fech"></span><span class="ck-status" id="ck-status"></span>
        <div class="per"><button class="ck-btn per-btn" id="ck-per-btn" type="button" aria-expanded="false" aria-controls="ck-per-pop" title="Escolher o período e a comparação">${ic('cal', 15)}<span id="ck-per-rot">—</span>${ic('chevd', 14)}</button>
        <div class="per-pop" id="ck-per-pop" role="dialog" aria-label="Período" hidden>
          <div><div class="eyebrow">Período</div><div class="seg" data-gran role="group" aria-label="Mês ou semana" style="margin-bottom:8px">${[['mes', 'Mensal'], ['sem', 'Semanal (qua–ter)']].map(([k, r]) => `<button type="button" data-v="${k}">${r}</button>`).join('')}</div><div class="seg" data-atalho role="group" aria-label="Atalhos de período"></div></div>
          <div id="ck-mg"></div>
          <div class="per-rad"><div class="eyebrow">Comparar com</div>${[['ant', 'período anterior'], ['ano', 'mesmo período do ano anterior']].map(([v, r]) => `<label><input type="radio" name="ck-modo" value="${v}"> ${r} <small data-cmp="${v}"></small></label>`).join('')}</div>
        </div></div></div></div>
      <div id="ck-corpo"></div>`;
    corpo = $('#ck-corpo');
    scrim = document.createElement('div'); scrim.className = 'ck-scrim';
    drawer = document.createElement('aside'); drawer.className = 'ck ck-drawer'; drawer.setAttribute('aria-hidden', 'true');
    drawer.innerHTML = `<div class="ck-drawer-h"><button class="ck-btn ck-btn-ic" data-ck-voltar type="button" aria-label="Voltar" hidden>${ic('back', 16)}</button><b style="flex:1"></b><button class="ck-btn ck-btn-ic" data-ck-fechar type="button" aria-label="Fechar">${ic('x', 16)}</button></div><div class="ck-drawer-b"></div>`;
    dB = drawer.querySelector('.ck-drawer-b'); dT = drawer.querySelector('.ck-drawer-h b'); dBack = drawer.querySelector('[data-ck-voltar]');
    tip = document.createElement('div'); tip.id = 'ck-tip'; tip.setAttribute('role', 'tooltip');
    document.body.append(scrim, drawer, tip);
    scrim.onclick = fecharGaveta;
    root.addEventListener('click', onClick);
    drawer.addEventListener('click', onClick);
    root.addEventListener('input', e => {
      if (e.target.id === 'ck-q') { busca = e.target.value; verTodos = false; reCorpo(); }
      if (e.target.hasAttribute('data-vsq')) { const k = norm(e.target.value).trim(); e.target.closest('.vs-pop').querySelectorAll('.vs-lista label').forEach(l => { l.hidden = !!k && !l.dataset.n.includes(k); }); }
    });
    drawer.addEventListener('input', e => { if (e.target.id === 'ck-dq') { detQ = e.target.value; detTodos = false; reDet(); } });
    root.addEventListener('change', e => {
      if (e.target.name === 'ck-modo') { modo = e.target.value; mudou(); }
      if (e.target.dataset.vs != null && selAberto) { SEL[selAberto][e.target.checked ? 'add' : 'delete'](e.target.dataset.vs); vsMudou(); }
    });
    document.addEventListener('mousemove', e => {
      const el = e.target.closest && e.target.closest('[data-tip]');
      if (!el || !el.closest('.ck')) { tip.classList.remove('on'); return; }
      tip.textContent = el.getAttribute('data-tip'); tip.classList.add('on');
      const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14;
      if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
      tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px';
    });
    document.addEventListener('keydown', e => {
      if (!ativo()) return;
      if (e.key === 'Escape') { if (selAberto) { const k = selAberto; selAberto = ''; reVsel(); const b = root.querySelector(`[data-vs-abre="${k}"]`); if (b) b.focus(); } else if (!$('#ck-per-pop').hidden) { abrePer(false); $('#ck-per-btn').focus(); } else if (pilha.length) fecharGaveta(); }
      if (e.key === 'Enter' && e.target.matches && e.target.matches('.ck [data-par], .ck [data-grupo].row')) e.target.click();
    });
    document.addEventListener('click', e => {
      if (root && !$('#ck-per-pop').hidden && !e.target.closest('.ck .per')) abrePer(false);
      if (root && selAberto && !e.target.closest('.ck .vsel')) { selAberto = ''; reVsel(); }
    }, true);
    periodoDaClassica();
    pintar(corpo, `<div class="ck-vazio">${ic('grid', 40)}<p>Clique em <b>Atualizar</b> para carregar o Cockpit.</p></div>`);
  }

  // Começa no mês escolhido na Clássica (_dgMonthState).
  function periodoDaClassica() {
    const d = (typeof _dgMonthState !== 'undefined') ? _dgMonthState : null;
    const sel = d ? miDe(d.selectedYear, d.selectedMonth) : hojeMi(), uf = ultFech();
    let b = uf == null ? hojeMi() : Math.min(sel, uf);
    while (uf != null && !fechado(b) && b > minMi()) b--;  // último mês fechado até o da Clássica
    if (uf != null && !fechado(b)) b = uf;
    gran = 'mes'; P = { a: b, b }; atalho = 'mes'; modo = 'ant'; C = cmpDe(P, modo); vAno = mAno(b);
    sincPer();
  }
  // Troca Mensal ↔ Semanal: semana = a última com a terça já chegada; mês = o da Clássica.
  function trocaGran(g) {
    if (g === gran) return;
    pend = null;
    if (g === 'mes') return periodoDaClassica();
    // Hoje é terça: as contagens de hoje ainda podem não ter chegado — abre na semana anterior.
    gran = 'sem'; const b = ultSem() - (terca(ultSem()) === hojeDia() ? 1 : 0); P = { a: b, b }; atalho = 'sem'; modo = 'ant'; C = cmpDe(P, modo); vMes = mesDe(b);
    sincPer();
  }

  /* ── seletor de período (grade de meses como a do Gerencial) ── */
  const inicioAtalho = (k, b) => Math.max(minIdx(), k === 'mes' || k === 'sem' ? b : k === 'tri' ? b - 2 : k === '4s' ? b - 3 : k === '12m' || k === '12s' ? b - 11 : b - mMes(b));
  const detectaAtalho = () => (atal().find(([k]) => inicioAtalho(k, P.b) === P.a) || [''])[0];
  // Grade de semanas: as semanas cuja terça cai no mês vMes (‹ › troca o mês).
  function gradeSem() {
    const MIN = minW(), U = ultSem(), w0 = wiDoDia(dia0(mAno(vMes), mMes(vMes), 1)), ws = [];
    for (let w = w0; w <= w0 + 5; w++) if (mesDe(w) === vMes) ws.push(w);
    $('#ck-mg').innerHTML = `<div class="mg-h"><button type="button" class="mg-nav" data-mg-ano="-1" aria-label="Mês anterior"${vMes <= mesDe(MIN) ? ' disabled' : ''}>${ic('back', 15)}</button><b>${mRot(vMes)}</b><button type="button" class="mg-nav" data-mg-ano="1" aria-label="Próximo mês"${vMes >= mesDe(U) ? ' disabled' : ''}>${ic('chev', 15)}</button></div>
      <div class="mg-g" style="grid-template-columns:1fr">${ws.map(i => { const ok = i >= MIN && disp(i), dentro = i >= P.a && i <= P.b; return `<button type="button" class="mg-m${dentro ? ' sel' : ''}${i === P.a || i === P.b ? ' ponta' : ''}" data-mg="${i}"${ok ? '' : ' disabled'}>${ddmm(terca(i) - 6)} – ${ddmm(terca(i))}</button>`; }).join('')}</div>
      <p class="mg-dica">${pend != null ? `De ${mRot(pend)}: agora clique na última semana do período (até 12 semanas).` : 'Clique numa semana para vê-la sozinha, ou na primeira e depois na última para um período.'} Semana = quarta a terça; Est. Inicial e Final são as contagens das terças. Sempre ao vivo.</p>`;
  }
  function grade() {
    if (gran === 'sem') return gradeSem();
    const U = hojeMi(), MIN = minMi();
    $('#ck-mg').innerHTML = `<div class="mg-h"><button type="button" class="mg-nav" data-mg-ano="-1" aria-label="Ano anterior"${vAno <= mAno(MIN) ? ' disabled' : ''}>${ic('back', 15)}</button><b>${vAno}</b><button type="button" class="mg-nav" data-mg-ano="1" aria-label="Próximo ano"${vAno >= mAno(U) ? ' disabled' : ''}>${ic('chev', 15)}</button></div>
      <div class="mg-g">${NM.map((nm, m) => { const i = miDe(vAno, m), ok = i >= MIN && disp(i), dentro = i >= P.a && i <= P.b; return `<button type="button" class="mg-m${dentro ? ' sel' : ''}${i === P.a || i === P.b ? ' ponta' : ''}" data-mg="${i}"${ok ? '' : ' disabled'}>${nm}</button>`; }).join('')}</div>
      <p class="mg-dica">${pend != null ? `De ${mRot(pend)}: agora clique no último mês do período (até 12 meses).` : 'Clique num mês para vê-lo sozinho, ou no primeiro e depois no último para um período.'} Meses fechados e o mês atual (ao vivo).</p>`;
  }
  function sincPer() {
    C = cmpDe(P, modo);
    root.querySelectorAll('[data-gran] button').forEach(bt => bt.setAttribute('aria-pressed', bt.dataset.v === gran));
    $('[data-atalho]').innerHTML = atal().map(([k, r]) => `<button type="button" data-v="${k}">${r}</button>`).join('');
    grade();
    root.querySelectorAll('[data-atalho] button').forEach(bt => bt.setAttribute('aria-pressed', bt.dataset.v === atalho));
    root.querySelectorAll('[name="ck-modo"]').forEach(r => { r.checked = r.value === modo; });
    root.querySelectorAll('[data-cmp]').forEach(s => { s.textContent = rotP(cmpDe(P, s.dataset.cmp)); });
    $('#ck-per-rot').textContent = rP() + ' × ' + rC();
  }
  const abrePer = abre => { $('#ck-per-pop').hidden = !abre; $('#ck-per-btn').setAttribute('aria-expanded', abre); pend = null; if (abre) { vAno = mAno(P.b); vMes = mesDe(P.b); grade(); } };

  // Período mudou: carrega P e C (o que falta), desenha, e depois completa a
  // janela de 12 meses dos gráficos em segundo plano e redesenha uma vez.
  async function mudou() {
    if (!root) return;
    varMi = null;  // trocou o período do dashboard: o mês filtrado na Variação sai
    sincPer();
    if (!carregou) return;
    const meu = ++pedido;
    if (!mesesDe(P).some(disp)) { status(''); return pintar(corpo, `<div class="ck-vazio">${ic('lock', 40)}<p>Nada disponível neste período. O Cockpit mostra meses fechados, o mês atual e semanas cuja terça já chegou.</p></div>`); }
    const pre = mesesDe(P).concat(mesesDe(C));
    if (pre.some(mi => disp(mi) && !MES.has(mi))) {
      if (!corpo.querySelector('.ck-grid-ok')) pintar(corpo, `<div class="ck-vazio"><span class="ck-spin"></span><p>Carregando ${esc(rP())}…</p></div>`);
      const ok = await garantir(pre);
      if (!ok || meu !== pedido) return;
    }
    render();
    if (pilha.length) drawerRender();
    const jan = []; for (let mi = P.b - 12; mi <= P.b; mi++) jan.push(mi);
    if (jan.some(mi => disp(mi) && !MES.has(mi))) {
      const ok = await garantir(jan);
      if (!ok || meu !== pedido) return;
      render();
      if (pilha.length) drawerRender();
    }
    statusOrigem();
  }

  /* ── utilidades da tela ── */
  function linhaPar(it, compacta) {
    const s = sp(it, P), a = sp(it, C), j = jP(it, P), N = n(), lv = s.lvl || 'sem_movimento';
    const w = janela(Math.max(5, N - 1)), serie = w.map(mi => (it.s.get(mi) || { diff: 0 }).diff);
    return `<div class="row" data-par="${it.id}" role="button" tabindex="0"><span class="ico-lvl" style="background:${NIV[lv].bg};color:${NIV[lv].cor}">${ic(NIV[lv].ic, 15)}</span>
      <div class="row-t"><b title="${esc(it.mat)}">${esc(it.mat)}</b><small>${esc(it.cen)} · ${esc(it.reg)} · ${ST[j.st].rot}${N > 1 && s.ruins ? ` · fora da margem em ${s.ruins} de ${s.nc} ${uP()}` : ''}</small></div>
      <div style="display:flex;gap:14px;align-items:center"><span class="hide-sm">${spark(serie, { w: 84, h: 26, zero: 1, cor: NIV[lv].cor })}</span>
      <div class="row-v">${compacta
        ? `<span class="num">${cor(s.diff, qs(s.diff))}<span class="dim" style="font-size:12px"> · ${cor(s.rs, rss(s.rs))}</span></span>`
        : `<span class="num">${cor(s.diff, qs(s.diff))}</span><span class="num dim" style="font-size:12px">${cor(s.rs, rss(s.rs))}</span>`}${dVar(s.diff, a.diff, qs)}</div></div></div>`;
  }
  const kpi = (l, v, sub, tone = '') => `<div class="kpi ${tone}"><div class="kpi-l">${l}</div><div class="kpi-v">${v}</div><div class="kpi-s">${sub}</div></div>`;
  const card = o => `<${o.attr ? 'button type="button"' : 'div'} class="kpi kc${o.xl ? ' kpi-xl' : ''} ${o.tone || ''}" ${o.attr || ''}><div class="kc-t"><div class="kpi-l">${o.l}</div><div class="kpi-v">${o.v}</div><div class="kpi-s">${o.s}</div></div>${o.sp ? `<div class="kc-sp">${o.sp}</div>` : ''}${o.det ? `<span class="kc-det">Ver detalhes ${ic('chev', 13)}</span>` : ''}</${o.attr ? 'button' : 'div'}>`;
  const dl = (pior, txt) => `<span class="dl ${pior > 0 ? 'bad' : pior < 0 ? 'good' : 'dim'}">${ic(pior > 0 ? 'down' : pior < 0 ? 'up' : 'flat', 13)}${txt}</span>`;
  // Gravidade: nível primeiro; dentro do nível, t e R$ com peso igual, cada um
  // relativo ao maior da lista (cimento: pouca t, muito R$, também sobe).
  const porGrav = xs => {
    const mx = (f) => xs.reduce((m, it) => Math.max(m, Math.abs(f(sp(it, P)))), 0) || 1;
    const mt = mx(s => s.diff), mr = mx(s => s.rs);
    const g = it => { const s = sp(it, P); return Math.abs(s.diff) / mt + Math.abs(s.rs) / mr; };
    return xs.sort((x, y) => ORD[sp(y, P).lvl] - ORD[sp(x, P).lvl] || g(y) - g(x));
  };
  const brutoSub = g => `perdas ${rs(g.perda)} · sobras ${rs(g.sobra)}`;
  const unid = () => n() > 1 ? ['item-' + uS(), 'itens-' + uS()] : ['item', 'itens'];
  const vazio = txt => `<div class="card"><p class="note">${txt}</p></div>`;

  /* ── Resumo ── */
  function rResumo() {
    const N = n(), c = agg(ARR, P), a = agg(ARR, C);
    if (!c.n) return vazio(`Sem dados em ${esc(rP())}.`);
    const cats = CATS.map(k => { const ps = ARR.filter(it => it.cat === k.k); return { k, ps, g: agg(ps, P), ga: agg(ps, C) }; }).filter(x => x.g.n || x.ga.n);
    const cens = [...grupos(ARR, 'cen')].map(([k, ps]) => ({ k, g: agg(ps, P) })).filter(x => x.g.n).sort((x, y) => x.g.diff - y.g.diff);
    const tr = tratsPer(), trAb = tr.filter(x => x.st.aberta).length, trV = tr.filter(x => x.st.key === 'vencida').length;
    const pior = porGrav(doPer().filter(it => FORA[sp(it, P).lvl])).slice(0, 5);
    const ev = janela(Math.max(7, N - 1)).map(mi => agg(ARR, { a: mi, b: mi })), spk = (f, o) => spark(ev.map(f), { w: 120, h: 44, ...o });
    const vs = ' vs ' + cC(), dp = a.rs ? (Math.abs(c.rs) - Math.abs(a.rs)) / Math.abs(a.rs) * 100 : 0, evo = c.fim - c.ini;
    const pp = ppDe(P);
    const consMes = Math.abs(c.sai) / ((ehSem(P.b) ? 7 : 30) * N), cobre = consMes > 0.0001 ? `cobre ${nf(c.fim / consMes)} dias de consumo` : 'sem consumo no período';
    return `<div class="grid ck-grid-ok">
      ${veredito(c, a, cats, cens)}
      <div class="topo"><div class="topo-l">${donuts(c, a, N)}</div>
        <div class="topo-r">
          ${card({ xl: 1, l: N > 1 ? 'Variação acumulada' : 'Variação física', attr: `data-ir="variacao" data-tip="${esc(`Bruto = desfalques + sobras, sem compensar\nDesfalques ${t(Math.abs(c.perdaKg))} · sobras ${t(c.sobraKg)}`)}"`, v: cor(c.diff, ts(c.diff)), s: `<span>bruto ${t(c.sobraKg - c.perdaKg)} · ${dVar(c.diff, a.diff, t)}${vs}</span>`, sp: spk(x => x.diff, { zero: 1, cor: 'var(--cr)', w: 130, h: 56 }), tone: Math.abs(c.diff) > Math.abs(a.diff) ? 'tone-cr' : 'tone-ok' })}
          ${card({ xl: 1, det: 1, attr: `data-det="rs" data-tip="${esc(`Perdas ${rss(c.perda)}\nSobras ${rss(c.sobra)}\n${rC()}: ${rss(a.rs)}\n\nPrecisão = quanto o custo médio do Custos SAP bate com o custo unit. das Saídas, por central × material, só com saídas do período (ponderado pelos kg)\nFaixas de desvio: até 1% Bom · 1–3% Atenção · 3–5% Urgente · acima de 5% Crítico${a.prec != null ? `\nPrecisão em ${rC()}: ${pc(a.prec)}` : ''}`)}"`, l: 'Impacto financeiro', v: `${cor(c.rs, rss(c.rs))}${pp.length ? ` <i class="ti ti-alert-triangle" data-pp style="color:var(--at);font-size:.6em;vertical-align:.35em;cursor:pointer" data-tip="${esc(`${pl(pp.length, 'par', 'pares')} com variação sem custo do mês no Custos SAP — valor sujeito a mudança
Clique para ver os materiais`)}"></i>` : ''}`, s: `<span>bruto ${rs(c.absRs)} · ${a.rs ? `${dl(dp, `${sg(dp)}${nf(Math.abs(dp))}%`)}${vs}` : `sem custo em ${esc(cC())} para comparar`}</span><br>${c.prec == null ? '<span>precisão — sem saídas com custo no período</span>' : `<span style="color:${NIV[_dgParidadeNivel(100 - c.prec)].cor}">precisão ${pc(c.prec)}</span>`}`, sp: spk(x => x.rs, { zero: 1, cor: 'var(--cr)', w: 130, h: 56 }), tone: Math.abs(c.rs) > Math.abs(a.rs) ? 'tone-cr' : 'tone-ok' })}
          ${card({ l: '% Var.', v: cor(c.pct, pcs(c.pct)), s: `sobre o Est. Teórico · ${pcs(a.pct)} em ${cC()}` })}
          ${card({ l: 'Evolução do estoque', v: cor(evo, ts(evo)), s: `${pcs(c.ini ? evo / c.ini * 100 : 0, 1)} do Est. Inicial ao Final` })}
          ${card({ l: 'Est. Inicial', v: t(c.ini), s: dNeutro(c.ini, a.ini) + vs, sp: spk(x => x.ini, {}) })}
          ${card({ attr: 'data-det="ent"', det: 1, l: 'Entradas', v: t(c.ent), s: dNeutro(c.ent, a.ent) + vs, sp: spk(x => x.ent, { cor: 'var(--te)' }) })}
          ${card({ attr: 'data-det="sai"', det: 1, l: 'Consumo', v: t(Math.abs(c.sai)), s: dNeutro(Math.abs(c.sai), Math.abs(a.sai)) + vs, sp: spk(x => Math.abs(x.sai), { cor: 'var(--pu)' }) })}
          ${card({ attr: 'data-det="aju" data-tip="Outros movimentos do SAP no período (Y11/Y12 do fechamento ficam fora)"', det: 1, l: 'Outros', v: cor(c.aju, ts(c.aju)), s: dNeutro(c.aju, a.aju) + vs, sp: spk(x => x.aju, { zero: 1, cor: 'var(--at)' }) })}
          ${card({ l: 'Est. Final', v: t(c.fim), s: cobre, sp: spk(x => x.fim, { cor: 'var(--ac)' }) })}
          ${card({ attr: 'data-det="trat"', det: 1, l: 'Tratativas', v: `<span class="${trV ? 'bad' : ''}">${nf(tr.length)}</span>`, s: tr.length ? `${nf(trAb)} em aberto · ${pl(trV, 'vencida', 'vencidas')}` : 'nenhuma no período' })}
        </div></div>
      <div class="grid g-2 g-iguais">${colunasVar('reg', 'Regional')}${colunasVar('cen', 'Central')}</div>
      <div class="grid g-wide g-iguais">
        <div class="card"><div class="card-h"><h3>O que está pior</h3><span class="sub">${N > 1 ? 'pior nível no período' : 'fora da margem'}, do mais grave ao menos grave (nível, depois toneladas e R$ com peso igual) · clique para o Raio-X</span></div>${pior.length ? `<div class="rows">${pior.map(it => linhaPar(it, 1)).join('')}</div>` : '<p class="note">Nenhum item fora da margem no período.</p>'}</div>
        <div class="card card-cat"><div class="card-h"><h3>Categorias: ${esc(curtoP(P))} × ${esc(cC())}</h3><span class="sub">variação física</span></div>
          ${halteres(cats.map(x => ({ rot: x.k.nome, pre: cdot(x.k.k), a: x.ga.diff, b: x.g.diff, sub: `Saúde ${x.g.saude} · ${pl(x.g.fora, 'fora da margem', 'fora da margem')} · ${rss(x.g.rs)}`, attr: `data-grupo="cat:${x.k.k}"` })), { fmt: ts, rotA: rC(), rotB: rP() })}</div>
      </div>
    </div>`;
  }
  function veredito(c, a, cats, cens) {
    const tem = a.n > 0, tot = c.absKg, pct = v => nf(Math.abs(v) / tot * 100) + '%';
    const de = (x, y) => tem ? `<b>${x} → ${y}</b>` : `<b>${y}</b>`;
    const sc = saudeCentrais(P).score, sca = saudeCentrais(C).score;
    const L = [];
    L.push(`Saúde: materiais ${de(a.saude, c.saude)}${tem ? ' ' + dSaude(c.saude, a.saude) : ''} · centrais ${de(sca, sc)}${tem ? ' ' + dSaude(sc, sca) : ''}`);
    L.push(`Variação: líquida ${de(ts(a.diff), ts(c.diff))}${tem ? ' ' + dVar(c.diff, a.diff, t) : ''} · bruta ${de(t(a.absKg), t(tot))}${tem ? ' ' + dVar(tot, a.absKg, t) : ''} (desfalques ${t(Math.abs(c.perdaKg))} · sobras ${t(c.sobraKg)})`);
    L.push(`Impacto ${de(rss(a.rs), rss(c.rs))}${tem ? ' ' + dVar(c.rs, a.rs) : ''}`);
    // Onde concentra: categoria e central com mais variação bruta (desfalques + sobras), e em quantos itens está a metade dela.
    let meio = 0;
    if (tot > 0.5) {
      const cp = [...cats].sort((x, y) => y.g.absKg - x.g.absKg)[0], cn = [...cens].sort((x, y) => y.g.absKg - x.g.absKg)[0];
      const ps = doPer().map(it => { const s = sp(it, P); return s.sobraKg - s.perdaKg; }).filter(v => v > 0).sort((x, y) => y - x);
      for (let s = 0; meio < ps.length && s < tot / 2; meio++) s += ps[meio];
      L.push(`Onde: <button type="button" data-grupo="cat:${cp.k.k}">${esc(cp.k.nome)}</button> <b>${pct(cp.g.absKg)}</b> da variação bruta · <button type="button" data-grupo="cen:${esc(cn.k)}">${esc(cn.k)}</button> <b>${pct(cn.g.absKg)}</b> · metade dela em <b>${pl(meio, 'item', 'itens')}</b> de ${nf(ps.length)}`);
    } else L.push('Sem variação no período.');
    // Selo: Piorou/Melhorou só quando Saúde, variação bruta e impacto concordam; senão "Misto".
    const sinais = tem ? [a.saude - c.saude, sca - sc, tot - a.absKg > 500 ? 1 : a.absKg - tot > 500 ? -1 : 0, Math.abs(c.rs) - Math.abs(a.rs) > 0.5 ? 1 : Math.abs(a.rs) - Math.abs(c.rs) > 0.5 ? -1 : 0] : [];
    const pi = sinais.filter(v => v > 0).length, me = sinais.filter(v => v < 0).length;
    const selo = !tem || (!pi && !me) ? `<span class="lvl lvl-bom">${ic('flat', 13)}Estável</span>`
      : !me ? `<span class="lvl lvl-critico">${ic('down', 13)}Piorou</span>`
        : !pi ? `<span class="lvl lvl-bom">${ic('up', 13)}Melhorou</span>`
          : `<span class="lvl lvl-atencao" title="Parte dos indicadores melhorou e parte piorou">${ic('alert-triangle', 13)}Misto</span>`;
    // Saúde e variação em sentidos opostos: a Saúde conta itens fora da margem
    // (por nível), não o tamanho de cada variação — explica de cara.
    const fora = g => g.lvM.atencao + g.lvM.urgente + g.lvM.critico, uN = unid()[1];
    const dV = tot - a.absKg, dS = c.saude - a.saude;
    let pq = '';
    if (tem && Math.abs(dV) > 500 && dS && (dS > 0) === (dV > 0)) {
      const sub = dS > 0;
      pq = `<span class="vered-pq" style="flex-basis:100%">Por que a Saúde ${sub ? 'subiu' : 'caiu'} com ${sub ? 'mais' : 'menos'} variação: ela conta quantos ${uN} ficaram fora da margem e em que nível, não o tamanho de cada variação — fora da margem ${de(nf(fora(a)), nf(fora(c)))}, críticos ${de(nf(a.lvM.critico), nf(c.lvM.critico))}${sub && meio ? `. A variação cresceu concentrada: metade dela está em ${pl(meio, 'item', 'itens')}` : ''}.</span>`;
    }
    return `<div class="card vered"><span class="eyebrow">${esc(rP())} × ${esc(rC())}</span>${selo}<span class="vered-pq">${L.join(' · ')}</span>${pq}</div>`;
  }
  // Donuts na base item-mês / central-mês: fatias e centro batem (P1 #1).
  function donuts(c, a, N) {
    const [u1, uN] = unid(), rotI = k => pl(k, u1, uN), rotC = k => pl(k, N > 1 ? 'central-' + uS() : 'central', N > 1 ? 'centrais-' + uS() : 'centrais');
    // itens do nível l: variação/custo somados só nos meses em que estiveram nele
    const doNivel = l => { const xs = []; let d = 0, r = 0; ARR.forEach(it => { let k = 0; for (let mi = P.a; mi <= P.b; mi++) { const x = it.s.get(mi); if (x && x.lvl === l) { k++; d += x.diff; r += x.rs; } } if (k) xs.push({ it, k, d: sp(it, P).diff }); }); xs.sort((x, y) => y.k - x.k || Math.abs(y.d) - Math.abs(x.d)); return { xs, d, r }; };
    const tipM = (l, k, pct) => { const z = doNivel(l); return `${NIV[l].rot} · ${rotI(k)} (${pct}%)\nVariação: ${ts(z.d)}\nCusto ${z.r < 0 ? '(perda)' : '(sobra)'}: ${rs(z.r)}\nEm ${rC()}: ${rotI(a.lvM[l])}\n\n${z.xs.slice(0, 8).map(x => `${x.it.mat} · ${x.it.cen}${N > 1 ? ` (${pl(x.k, uS(), uP())})` : ''}`).join('\n')}${z.xs.length > 8 ? `\n+ ${z.xs.length - 8} mais…` : ''}`; };
    const sc = saudeCentrais(P), sa = saudeCentrais(C);
    const tipC = (l, k, pct) => { const xs = [...sc.porCen.values()].filter(x => x.cnt[l]).sort((x, y) => y.cnt[l] - x.cnt[l] || Math.abs(y.diff) - Math.abs(x.diff)); return `${NIV[l].rot} · ${rotC(k)} (${pct}%)\nEm ${rC()}: ${rotC(sa.cnt[l])}\n\n${xs.slice(0, 8).map(x => `${x.c} · ${x.reg}${N > 1 ? ` (${pl(x.cnt[l], uS(), uP())})` : ''}`).join('\n')}${xs.length > 8 ? `\n+ ${xs.length - 8} mais…` : ''}`; };
    const totC = NIVS.reduce((s, l) => s + sc.cnt[l], 0);
    return `<div class="card"><div class="card-h"><h3>Saúde dos materiais</h3><span class="sub">${N > 1 ? 'cada material × central em cada ' + uS() : 'nível de cada material × central'}</span></div>
        <div class="dn-g">${donutMacro({ counts: c.lvM, score: c.saude, rotN: rotI, rodape: rotI(c.lvM.bom + c.lvM.atencao + c.lvM.urgente + c.lvM.critico), aria: 'Saúde dos materiais', tip: tipM })}</div></div>
      <div class="card"><div class="card-h"><h3>Saúde das centrais</h3><span class="sub">${N > 1 ? 'nível de cada central em cada ' + uS() : 'nível pela Saúde dos materiais da central'}</span></div>
        <div class="dn-g">${donutMacro({ counts: sc.cnt, score: sc.score, rotN: rotC, rodape: rotC(totC), aria: 'Saúde das centrais', tip: tipC })}</div></div>`;
  }
  // Lado pelo líquido; à esquerda do maior desfalque ao menor, à direita da menor
  // sobra à maior. 5 de cada lado; se um lado tiver menos, o outro completa até 10.
  function colunasVar(chave, nome) {
    const gs = [...grupos(ARR, chave)].map(([k, ps]) => ({ k, g: agg(ps, P), ga: agg(ps, C) })).filter(x => x.g.n), liq = g => g.perdaKg + g.sobraKg;
    const negA = gs.filter(x => liq(x.g) < 0).sort((x, y) => x.g.perdaKg - y.g.perdaKg), posA = gs.filter(x => liq(x.g) >= 0).sort((x, y) => y.g.sobraKg - x.g.sobraKg);
    const nPos = Math.min(posA.length, Math.max(5, 10 - negA.length)), sel = [...negA.slice(0, 10 - nPos), ...posA.slice(0, nPos).reverse()];
    const rows = sel.map(x => ({ rot: x.k, d: x.g.perdaKg, s: x.g.sobraKg, attr: `data-grupo="${chave}:${esc(x.k)}"`,
      tip: `${x.k}${chave === 'cen' ? ` · ${regDe(x.k)}` : ''}\nDesfalques ${ts(x.g.perdaKg)} · sobras ${ts(x.g.sobraKg)}\nLíquido ${ts(liq(x.g))}${x.ga.n ? ` · ${rC()}: ${ts(liq(x.ga))}` : ''}\nImpacto ${rss(x.g.rs)} · Saúde ${x.g.saude}\n\nClique para abrir` }));
    return `<div class="card"><div class="card-h"><h3>Variação por ${nome}</h3><span class="ck-h-r"><span class="sub">do maior desfalque à maior sobra · ${sel.length < gs.length ? `${sel.length} de ${gs.length}` : 'todas'} · clique para abrir</span><button type="button" class="ck-btn" data-ir="variacao" data-nivel="${chave}">Ver detalhes ${ic('chev', 14)}</button></span></div>
      ${ph(wd => svgColunas(wd, { rows, aria: `Variação por ${nome}` }))}
      <div class="db-leg"><span><i style="background:var(--cr);border-radius:3px"></i>desfalque</span><span><i style="background:var(--at);border-radius:3px"></i>sobra</span><span><i style="background:var(--tx)"></i>líquido</span></div></div>`;
  }

  /* ── Estoque ── */
  function rEstoque() {
    const ps = estCat ? ARR.filter(it => it.cat === estCat) : ARR, c = agg(ps, P), N = n();
    if (!c.n) return vazio(`Sem dados em ${esc(rP())}.`);
    c.teoP = c.ini + c.ent + c.sai + c.aju;
    const w = W(), fe = w.map(mi => agg(ps, { a: mi, b: mi }));
    const linha = g => `<td class="n">${t(g.ini)}</td><td class="n">${t(g.ent)}</td><td class="n">${t(Math.abs(g.sai))}</td><td class="n">${ts(g.aju)}</td><td class="n">${t(g.ini + g.ent + g.sai + g.aju)}</td><td class="n">${t(g.fim)}</td><td class="n">${cor(g.diff, ts(g.diff))}</td><td class="n">${cor(g.pct, pcs(g.pct))}</td><td class="n">${cor(g.rs, rss(g.rs))}</td><td>${sb(g.saude)}</td>`;
    const cats = CATS.filter(k => !estCat || k.k === estCat).map(k => ({ k, g: agg(ARR.filter(it => it.cat === k.k), P) })).filter(x => x.g.n);
    const sw = selW(w);
    return `<div class="grid ck-grid-ok">
      <div class="tool"><div class="chips" data-estcat><button type="button" class="chip" aria-pressed="${!estCat}" data-v="">Todas as categorias</button>${CATS.map(k => `<button type="button" class="chip" aria-pressed="${estCat === k.k}" data-v="${k.k}">${cdot(k.k, 1)}${k.nome}</button>`).join('')}</div><span class="dim" style="font-size:13px">valores em toneladas</span></div>
      <div class="grid g-wide">
        <div class="card"><div class="card-h"><h3>Movimento do estoque em ${esc(rP())}</h3><span class="sub">do estoque inicial ao final, passando pela variação ${N > 1 ? 'acumulada dos inventários' : 'do inventário'}</span></div>
          ${ph(wd => svgWaterfall(wd, { h: 280, fmt: t0s, steps: passosEstoque(c, ts) }))}</div>
        <div class="card"><div class="card-h"><h3>Cobertura do estoque final</h3><span class="sub">dias de consumo que o estoque final aguenta${N > 1 ? ' (consumo médio do período)' : ''}</span></div>
          ${barras(cats.map(x => { const cm = Math.abs(x.g.sai) / ((ehSem(P.b) ? 7 : 30) * N), d = cm > 0.0001 ? x.g.fim / cm : 0; return { rot: x.k.nome, pre: cdot(x.k.k), v: d, cor: x.k.cor, val: cm > 0.0001 ? nf(d) + ' dias' : 'sem consumo', val2: t(x.g.fim) }; }), { abs: 1 })}</div>
      </div>
      <div class="card"><div class="card-h"><h3>Evolução do estoque</h3><span class="sub">${w.length} inventários até ${mRot(P.b)}${sw ? ' · área azul = período selecionado' : ''} · passe o mouse para ver os valores</span></div>
        ${ph(wd => svgEvolucao(wd, { fmt: v => nf(v / 1000) + ' t', fmtD: t0s, sel: sw, labels: w.map(mCurto), ent: fe.map(x => x.ent), sai: fe.map(x => Math.abs(x.sai)), fim: fe.map(x => x.fim), diff: fe.map(x => x.diff), tip: i => `${mRot(w[i])}\nEntradas: ${t(fe[i].ent)}\nSaídas (consumo): ${t(Math.abs(fe[i].sai))}\nEst. Final: ${t(fe[i].fim)}\n${fe[i].diff < 0 ? 'Desfalque' : 'Sobra'}: ${ts(fe[i].diff)}` }))}
        <div class="db-leg"><span><i style="background:var(--ok);border-radius:3px"></i>Entradas</span><span><i style="background:var(--cr);border-radius:3px"></i>Saídas (consumo)</span><span><i style="background:var(--ac)"></i>Est. Final</span><span><i style="background:var(--at)"></i>Sobra</span><span><i style="background:var(--cr)"></i>Desfalque</span></div></div>
      <div class="card"><div class="card-h"><h3>Resumo por categoria</h3><span class="sub">${esc(rP())}${N > 1 ? (ehSem(P.b) ? ' · Est. Inicial da primeira semana, Est. Final da última, fluxos somados' : ' · Est. Inicial do primeiro mês, Est. Final do último, fluxos somados') : ''}</span></div><div class="tw"><table class="tbl"><thead><tr><th>Categoria</th><th class="n">Est. Inicial</th><th class="n">Entradas</th><th class="n">Consumo</th><th class="n">Outros</th><th class="n">Est. Teórico</th><th class="n">Est. Final</th><th class="n">Variação</th><th class="n">%</th><th class="n">Impacto</th><th>Saúde</th></tr></thead><tbody>
        ${cats.map(x => `<tr class="clk" data-grupo="cat:${x.k.k}"><td>${cdot(x.k.k)}${x.k.nome}</td>${linha(x.g)}</tr>`).join('')}
        </tbody>${estCat ? '' : `<tfoot><tr><td>Total</td>${linha(c)}</tr></tfoot>`}</table></div></div>
    </div>`;
  }

  /* ── Variação ── */
  const FILTROS = [['todos', 'Todos'], ['fora', 'Fora da margem'], ['piorando', 'Piorando'], ['semj', 'Sem justificativa']];
  const passaF = (it, f) => { const s = sp(it, P); if (!s.n) return false; if (f === 'todos') return true; return f === 'fora' ? !!FORA[s.lvl] : f === 'piorando' ? !!FORA[s.lvl] && Math.abs(s.diff) > Math.abs(sp(it, C).diff) : jP(it, P).nSem > 0; };
  // Seleção dos dropdowns Regional › Central › Material, em cascata: cada nível
  // só lista o que passa nos níveis acima. Nada marcado = todos.
  const NIVEIS = [['reg', 'Regional'], ['cen', 'Central'], ['mat', 'Material']];
  const SEL = { reg: new Set(), cen: new Set(), mat: new Set() };
  let selAberto = '';
  const passaSel = (it, ate = 3) => NIVEIS.slice(0, ate).every(([k]) => !SEL[k].size || SEL[k].has(it[k]));
  const temSel = () => NIVEIS.some(([k]) => SEL[k].size);
  const opcoes = i => { const k = NIVEIS[i][0], o = new Set(); ARR.forEach(it => { if (passaSel(it, i) && sp(it, P).n) o.add(it[k]); }); return o; };
  // Depois de mudar o nível i, tira dos níveis de baixo o que saiu da cascata.
  const podar = i => { for (let j = i + 1; j < NIVEIS.length; j++) { const o = opcoes(j), s = SEL[NIVEIS[j][0]]; s.forEach(v => { if (!o.has(v)) s.delete(v); }); } };
  const passa = it => { const tks = norm(busca).split(',').map(x => x.trim()).filter(Boolean); return passaSel(it) && passaF(it, filtro) && (!tks.length || tks.some(x => norm(it.reg + ' ' + it.cen + ' ' + it.mat).includes(x))); };
  const vsBtn = (k, r) => `${r}${SEL[k].size ? ` <span class="vs-n">${nf(SEL[k].size)}</span>` : ''}${ic('chevd', 13)}`;
  const chipsVar = () => FILTROS.map(([k, r]) => `<button type="button" class="chip" aria-pressed="${filtro === k}" data-v="${k}">${r}${k === 'todos' ? '' : ` <span class="num">${nf(ARR.filter(it => passaSel(it) && passaF(it, k)).length)}</span>`}</button>`).join('');
  function vsPop() {
    const i = NIVEIS.findIndex(([k]) => k === selAberto); if (i < 0) return '';
    const [k, r] = NIVEIS[i], o = opcoes(i);
    SEL[k].forEach(v => o.add(v));  // marcado que sumiu do período continua na lista, para poder desmarcar
    const vs = [...o].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR'));
    // ponytail: lista sem virtualização; se Material passar de alguns milhares, paginar.
    return `<div class="per-pop vs-pop" role="dialog" aria-label="Escolher ${r}">
      <label class="busca">${ic('search', 15)}<input data-vsq type="search" placeholder="Buscar ${r.toLowerCase()}" aria-label="Buscar ${r.toLowerCase()}"></label>
      <div class="vs-acts"><button type="button" class="ck-btn" data-vs-marcar>Marcar visíveis</button><button type="button" class="ck-btn" data-vs-limpar>Limpar</button><span class="dim">${pl(vs.length, 'opção', 'opções')}${i && SEL[NIVEIS[i - 1][0]].size ? ' · filtradas pela escolha acima' : ''}</span></div>
      <div class="vs-lista">${vs.map(v => `<label data-n="${esc(norm(v))}"><input type="checkbox" data-vs="${esc(v)}"${SEL[k].has(v) ? ' checked' : ''}><span>${esc(v)}</span></label>`).join('') || '<p class="note">Nada neste período.</p>'}</div>
      <p class="mg-dica">Nada marcado = todos.</p></div>`;
  }
  const vselHtml = () => `<div class="seg">${NIVEIS.map(([k, r]) => `<button type="button" aria-pressed="${varNivel === k}" aria-expanded="${selAberto === k}" data-vs-abre="${k}" title="Ver por ${r.toLowerCase()} e escolher quais">${vsBtn(k, r)}</button>`).join('')}</div>${vsPop()}`;
  function reVsel() { const el = root.querySelector('[data-varnivel]'); if (!el) return; el.innerHTML = comMes(vselHtml); const q = el.querySelector('[data-vsq]'); if (q) q.focus(); }
  // Marcou/desmarcou: atualiza contadores e o corpo sem redesenhar a lista aberta.
  function vsMudou() {
    const i = NIVEIS.findIndex(([k]) => k === selAberto); comMes(() => podar(i)); verTodos = false;
    root.querySelectorAll('[data-vs-abre]').forEach(b => { const [k, r] = NIVEIS.find(([x]) => x === b.dataset.vsAbre); b.innerHTML = vsBtn(k, r); });
    const ch = root.querySelector('[data-filtro]'); if (ch) ch.innerHTML = comMes(chipsVar);
    reCorpo();
  }
  function rVariacao() {
    if (!agg(ARR, P).n) return vazio(`Sem dados em ${esc(rP())}.`);
    return `<div class="grid ck-grid-ok">
      <div class="tool"><div class="tool-l"><div class="vsel" data-varnivel>${vselHtml()}</div>
        <div class="chips" data-filtro>${chipsVar()}</div></div>
        <label class="busca">${ic('search', 15)}<input id="ck-q" type="search" placeholder="Buscar regional, central ou material" value="${esc(busca)}" aria-label="Buscar regional, central ou material"></label></div>
      <div id="ck-var-corpo">${corpoVariacao()}</div>
    </div>`;
  }
  // Linhas de "Quem puxa": líquido físico no valor, bruto físico (desfalques + sobras) na barra e na ordem (P1 #3); R$ em segundo plano.
  function linhasPuxa(gs, sub) {
    const tot = soma(gs, x => x.g.absKg) || 1; let acum = 0;
    return gs.map(x => {
      acum += x.g.absKg; const lv = x.lv || nivelDoScore(x.g.saude);
      return { rot: x.rot, pre: `<span style="color:${NIV[lv].cor}">${ic(NIV[lv].ic, 13)}</span> `, sub: `${sub(x)} · ${nf(x.g.absKg / tot * 100)}% do bruto (acum. ${nf(acum / tot * 100)}%)`, neg: x.g.perdaKg, pos: x.g.sobraKg, val: cor(x.g.diff, ts(x.g.diff)), val2: `bruto ${t(x.g.absKg)} · ${rss(x.g.rs)}`, attr: x.attr, tip: `${x.rot}\nLíquido ${ts(x.g.diff)}${x.ga ? ` · ${rC()}: ${ts(x.ga.diff)}` : ''}\nDesfalques ${ts(x.g.perdaKg)} · sobras ${ts(x.g.sobraKg)}\nImpacto ${rss(x.g.rs)} (perdas ${rss(x.g.perda)} · sobras ${rss(x.g.sobra)})\nSaúde ${x.g.saude}${x.ga && x.ga.n ? ` (${x.ga.saude} antes)` : ''}` };
    });
  }
  function corpoVariacao() {
    const PS = ARR.filter(passa);
    if (!PS.length) return vazio(`Nenhum item com esse filtro${busca ? ' e essa busca' : ''}.`);
    const fil = filtro !== 'todos' || busca.trim() || temSel();
    const gs = [...grupos(PS, varNivel)].map(([k, ps]) => ({ rot: k, ps, g: agg(ps, P), ga: agg(ps, C), attr: `data-grupo="${varNivel}:${esc(k)}"` })).filter(x => x.g.n).sort((x, y) => y.g.absKg - x.g.absKg);
    const lim = verTodos ? gs.length : 12;
    const top = linhasPuxa(gs.slice(0, lim), x => `${varNivel === 'cen' ? esc(regDe(x.rot)) + ' · ' : ''}${pl(x.g.lv.critico, 'crítico', 'críticos')}`);
    const mais = gs.length > 12 ? `<button type="button" class="ck-btn" data-vertodos style="margin-top:10px">${verTodos ? 'Mostrar só os 12 maiores' : `Ver todos (${gs.length})`}</button>` : '';
    const w = W(), crs = causasDe(PS, P);
    const saudeMes = mi => { const g = agg(PS, { a: mi, b: mi }), sc = saudeCentrais({ a: mi, b: mi }, fil ? PS : null); return { mi, g, sm: g.saude, sc: sc.score, cc: sc.cnt, nc: NIVS.reduce((s, l) => s + sc.cnt[l], 0) }; };
    const inv = w.map(saudeMes), ante = MES.has(w[0] - 1) ? saudeMes(w[0] - 1) : null;
    const seta = (v, a) => a == null || v === a ? '' : v > a ? ` (▲ +${v - a})` : ` (▼ ${v - a})`;
    const dicaInv = i => { const x = inv[i], a = i ? inv[i - 1] : ante, g = x.g; return `${mRot(x.mi)}\nVariação ${ts(g.diff)} (${rss(g.rs)})\nDesfalques ${ts(g.perdaKg)} · sobras ${ts(g.sobraKg)}\nFora da margem: ${nf(g.fora)} de ${pl(g.nItens, 'item', 'itens')}\n\nSaúde dos materiais: ${x.sm} (${NIV[nivelDoScore(x.sm)].rot})${seta(x.sm, a && a.sm)}\nSaúde das centrais: ${x.sc} (${NIV[nivelDoScore(x.sc)].rot})${seta(x.sc, a && a.sc)} · ${x.cc.critico + x.cc.urgente} de ${x.nc} centrais em Urgente ou Crítico\n\n${varMi === x.mi ? 'Clique de novo para voltar ao período do dashboard' : `Clique para ver só ${mRot(x.mi)} nesta aba`}`; };
    const ia = w.indexOf(P.a), ib = w.indexOf(P.b);
    return `<div class="grid">
      <div class="card"><div class="card-h"><h3>Variação de inventário a inventário</h3><span class="sub">${w.length} inventários até ${mRot((Pdash || P).b)}${fil ? ' · só os itens do filtro' : ''} · ${Pdash ? `aba filtrada em <b>${mRot(P.b)}</b> <button type="button" class="ck-btn" data-inv-limpar>Voltar a ${esc(rotP(Pdash))}</button>` : 'clique numa barra para ver só aquele mês nesta aba'}</span></div>
        ${ph(wd => svgInvSaude(wd, { fmt: t0s, labels: w.map(mCurto), v: inv.map(x => x.g.diff), sm: inv.map(x => x.sm), sc: inv.map(x => x.sc), sm0: ante && ante.sm, sc0: ante && ante.sc, sel: ia >= 0 && ib >= 0 ? [ia, ib] : null, tip: dicaInv, attr: i => `data-inv-mes="${w[i]}"`, aria: 'Variação de inventário a inventário e Saúde de cada mês' }))}
        <div class="db-leg"><span><i style="background:var(--cr);border-radius:3px"></i>Desfalque</span><span><i style="background:var(--at);border-radius:3px"></i>Sobra</span><span>Saúde: cada célula na cor do nível (Bom ≥ 80 · Atenção ≥ 55 · Urgente ≥ 30 · Crítico abaixo)</span><span><b style="color:var(--ok)">▲</b> subiu · <b style="color:var(--cr)">▼</b> caiu em relação ao mês anterior</span><span>área azul = período selecionado</span></div></div>
      <div class="grid g-wide">
        <div class="card"><div class="card-h"><h3>Quem puxa a variação</h3><span class="sub">${esc(rP())} · ${pl(PS.length, 'item', 'itens')}${fil ? ' no filtro' : ''} · barra: desfalques (vermelho) à esquerda, sobras (âmbar) à direita · ordem pelo bruto em toneladas · clique para abrir</span></div>${barras(top)}${mais}</div>
        <div class="card"><div class="card-h"><h3>Por que está ruim</h3><span class="sub">causa do comentário mais recente nos ${n() > 1 ? uP() : 'itens'} fora da margem · "Em apuração" e "Sem comentário" ficam à parte</span></div>${crs.length ? barras(crs, { abs: 1 }) : '<p class="note">Todos os itens do filtro estão dentro da margem.</p>'}</div>
      </div>
      <div class="card"><div class="card-h"><h3>Tendência por categoria</h3><span class="sub">variação física de cada inventário · a cor do ponto é a Saúde${selW(w) ? ' · área azul = período' : ''}${fil ? ' · só os itens do filtro' : ''}</span></div><div class="mini">
        ${CATS.filter(k => PS.some(it => it.cat === k.k)).map(k => { const ps = PS.filter(it => it.cat === k.k), ev = w.map(mi => agg(ps, { a: mi, b: mi })), g = agg(ps, P); return `<div class="clk" data-grupo="cat:${k.k}"><h4><span>${cdot(k.k)}${k.nome}</span><span class="num">${cor(g.diff, ts(g.diff))}<span class="dim" style="font-size:12px"> · ${cor(g.rs, rss(g.rs))}</span></span></h4>${ph(wd => svgLine(wd, { h: 150, L: 112, nt: 3, fmt: t0s, sel: selW(w), labels: w.map(mi => mCurto(mi)[0]), series: [{ vals: ev.map(x => x.diff), cor: k.cor, dots: i => NIV[nivelDoScore(ev[i].saude)].cor }], tip: i => `${mRot(w[i])}\nVariação ${ts(ev[i].diff)}\nImpacto ${rss(ev[i].rs)}\nSaúde ${ev[i].saude}` }))}</div>`; }).join('')}
      </div></div>
    </div>`;
  }
  function reCorpo() { const c = root.querySelector('#ck-var-corpo'); if (c) pintar(c, comMes(corpoVariacao)); }

  /* ── gaveta: Visão geral › Regional › Central › item ── */
  const TIPO = { tudo: 'Visão geral', reg: 'Regional', cen: 'Central', mat: 'Material', cat: 'Categoria', rc: 'Regional × categoria', causa: 'Causa' };
  const FILHO = { tudo: 'reg', reg: 'cen', cat: 'mat' };  // os demais descem direto para o item
  const noPer = it => sp(it, P).n || sp(it, C).n;
  function grupo(gr) {
    const [tp, v] = gr.split(/:(.*)/s);
    if (tp === 'tudo') return { t: tp, nome: 'Todas as regionais', ps: ARR.filter(noPer) };
    if (tp === 'rc') { const [r, c] = v.split('|'); return { t: tp, v, r, c, nome: `${catNome(c)} em ${r}`, ps: ARR.filter(it => it.reg === r && it.cat === c && noPer(it)) }; }
    if (tp === 'causa') return { t: tp, v, nome: v, ps: ARR.filter(it => { for (let mi = P.a; mi <= P.b; mi++) { const r = it.s.get(mi); if (r && FORA[r.lvl] && causaMes(it, mi) === v) return true; } return false; }) };
    if (tp === 'cat') return { t: tp, v, nome: catNome(v), ps: ARR.filter(it => it.cat === v && noPer(it)) };
    return { t: tp, v, nome: v, ps: ARR.filter(it => it[tp] === v && noPer(it)) };
  }
  function caminho(x) {
    const it = [['Visão geral', 'tudo:']];
    if (x.it != null) { const p = ARR[x.it]; it.push([p.reg, 'reg:' + p.reg], [p.cen, 'cen:' + p.cen], [p.mat]); }
    else {
      const g = grupo(x.gr);
      if (g.t === 'cen') { const r = regDe(g.v); it.push([r, 'reg:' + r]); }
      if (g.t === 'mat' && g.ps[0]) it.push([catNome(g.ps[0].cat), 'cat:' + g.ps[0].cat]);
      if (g.t === 'rc') it.push([g.r, 'reg:' + g.r]);
      if (g.t !== 'tudo') it.push([g.t === 'causa' ? 'Causa: ' + g.v : g.t === 'rc' ? catNome(g.c) : g.nome]);
    }
    return `<nav class="crumb" aria-label="Caminho">${it.map(([nm, gr], i) => (i ? ic('chev', 12) : '') + (i < it.length - 1 ? `<button type="button" data-grupo="${esc(gr)}">${esc(nm)}</button>` : `<span>${esc(nm)}</span>`)).join('')}</nav>`;
  }
  // Marcadores de comentário na linha dos 12 meses: entre o ponto do mês anterior e o do mês do comentário.
  const posCom = (iso, w) => { const i = w.indexOf(miDoIso(iso)); if (i < 0) return null; return Math.min(w.length - 1, Math.max(0, i - 1 + (diaDoIso(iso) - diaDoIso(isoIni(w[i])) + 1) / diasDe(w[i]))); };
  const comTip = (c, it) => `${dtBR(c.data)} · ${c.autor_nome || '—'}${it ? `\n${it.mat} · ${it.cen}` : ''}\n${causaDoTexto(c.texto) || 'sem causa'}\n${textoSemCausa(c.texto)}`;
  const comHtml = (c, k, it) => `<div class="com${it ? ' clk' : ''}"${it ? ` data-par="${it.id}"` : ''}><span class="com-n">${k + 1}</span><div class="com-t"><b>${dtBR(c.data)} · ${esc(c.autor_nome || '—')}</b>${it ? ` · ${esc(it.mat)} · ${esc(it.cen)}` : ''} · ${esc(causaDoTexto(c.texto) || 'sem causa')}<br>${esc(textoSemCausa(c.texto))}</div></div>`;
  const sec = (tt, sub, html) => `<section class="rx-sec"><h4>${tt}<small>${sub}</small></h4>${html}</section>`;

  function painel(gr) {
    const g = grupo(gr), ps = g.ps, a = agg(ps, P), aa = agg(ps, C), fx = FILHO[g.t] || 'par', N = n();
    a.teoP = a.ini + a.ent + a.sai + a.aju;
    const fl = fx === 'par'
      ? ps.filter(it => sp(it, P).n).map(it => ({ rot: g.t === 'mat' ? it.cen : it.mat, g: agg([it], P), ga: agg([it], C), lv: sp(it, P).lvl, attr: `data-par="${it.id}"`, sb: `${g.t === 'mat' ? esc(it.reg) : esc(it.cen)} · ${ST[jP(it, P).st].rot}` }))
      : [...grupos(ps, fx)].map(([k, l]) => { const x = agg(l, P); return { rot: fx === 'cat' ? catNome(k) : k, g: x, ga: agg(l, C), attr: `data-grupo="${fx}:${esc(k)}"`, sb: `${pl(l.length, 'item', 'itens')} · ${pl(x.lv.critico, 'crítico', 'críticos')}` }; }).filter(x => x.g.n);
    fl.sort((x, y) => y.g.absKg - x.g.absKg);
    const w = W(), ev = w.map(mi => agg(ps, { a: mi, b: mi }));
    // um comentário por mês da janela (o do item de maior variação física naquele mês), os 6 mais recentes
    const porMes = new Map(); ps.forEach(it => comsDe(it, isoIni(w[0] || P.b), isoFim(P.b)).forEach(c => { const mi = miDoIso(c.data), r = it.s.get(mi), peso = r ? Math.abs(r.diff) : 0; if (!porMes.has(mi) || porMes.get(mi).peso < peso) porMes.set(mi, { c, it, peso }); }));
    const coms = [...porMes.entries()].sort((x, y) => x[0] - y[0]).slice(-6).map(e => e[1]);
    const mks = coms.map((x, k) => ({ x: posCom(x.c.data, w), n: k + 1, tip: comTip(x.c, x.it) })).filter(m => m.x != null);
    const crs = causasDe(ps, P), nSem = semJCount(ps, P);
    const cats = CATS.filter(k => ps.some(it => it.cat === k.k));
    const graves = fx === 'par' ? [] : porGrav(ps.filter(it => FORA[sp(it, P).lvl]));
    const sw = selW(w), [u1, uN] = unid();
    return `${caminho({ gr })}<div class="rx">
      <div class="rx-hd"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${sb(a.saude)} ${aa.n ? dSaude(a.saude, aa.saude) : ''}</div><h2>${esc(g.nome)}</h2><div class="sub">${TIPO[g.t]} · ${pl(ps.length, 'item', 'itens')} · ${esc(rP())} comparado a ${esc(rC())}</div></div>
      <div class="kpis">
        ${kpi(N > 1 ? 'Variação acumulada' : 'Variação física', cor(a.diff, ts(a.diff)), `<span>${pcs(a.pct)} do teórico · ${dVar(a.diff, aa.diff, t)}</span>`, Math.abs(a.diff) > Math.abs(aa.diff) ? 'tone-cr' : 'tone-ok')}
        ${kpi('Impacto financeiro', `${cor(a.rs, rss(a.rs))}`, `<span>${dVar(a.rs, aa.rs)} vs ${esc(cC())}</span>`)}
        ${kpi('Fora da margem', nf(a.fora), `<span>de ${pl(a.nItens, 'item', 'itens')} · ${pl(a.lv.critico, 'crítico', 'críticos')}</span>`, a.lv.critico ? 'tone-cr' : '')}
        ${kpi('Sem justificativa', `<span class="${nSem ? 'bad' : ''}">${nf(nSem)}</span>`, `${nSem === 1 ? u1 : uN} fora da margem`, nSem ? 'tone-at' : '')}
      </div>
      ${sec('Quem puxa a variação', `${fx === 'par' ? 'clique para o Raio-X do item' : 'clique para descer um nível'} · ordem pelo bruto em toneladas (desfalques + sobras)`, barras(linhasPuxa(fl, x => x.sb)))}
      ${sec('Tendência da variação', `cor do ponto = Saúde${sw ? ' · área azul = período' : ''} · números = comentários dos analistas`, ph(wd => svgLine(wd, { h: 220, L: 84, fmt: t0s, sel: sw, labels: w.map(mCurto), series: [{ vals: ev.map(x => x.n ? x.diff : null), cor: 'var(--tx2)', dots: i => NIV[nivelDoScore(ev[i].saude)].cor }], markers: mks, tip: i => `${mRot(w[i])}\nVariação ${ts(ev[i].diff)}\nImpacto ${rss(ev[i].rs)}\nSaúde ${ev[i].saude}` }))
        + (coms.length ? `<div class="coms">${coms.map((x, k) => comHtml(x.c, k, x.it)).join('')}</div>` : ''))}
      ${g.t === 'causa' ? '' : sec('Por que está ruim', `causa apontada nos ${N > 1 ? uP() : 'itens'} fora da margem`, crs.length ? barras(crs, { abs: 1 }) : '<p class="note">Todos os itens dentro da margem.</p>')}
      ${cats.length > 1 ? sec(`Categorias: ${esc(curtoP(P))} × ${esc(cC())}`, 'variação física', halteres(cats.map(k => { const l = ps.filter(it => it.cat === k.k), gp = agg(l, P); return { rot: k.nome, pre: cdot(k.k), a: agg(l, C).diff, b: gp.diff, sub: rss(gp.rs), attr: `data-grupo="${g.t === 'reg' ? `rc:${esc(g.v)}|${k.k}` : `cat:${k.k}`}"` }; }), { fmt: ts, rotA: rC(), rotB: rP() })) : ''}
      ${a.n ? sec('Movimento do estoque', esc(rP()), ph(wd => svgWaterfall(wd, { h: 240, fmt: t0s, steps: passosEstoque(a, ts) }))) : ''}
      ${graves.length ? sec('Itens mais graves', `${N > 1 ? 'pior nível no período' : 'fora da margem'} · ${graves.length > 8 ? `8 de ${graves.length}` : graves.length}`, `<div class="rows">${graves.slice(0, 8).map(linhaPar).join('')}</div>`) : ''}
    </div>`;
  }

  // Raio-X do item: variação, impacto, movimento, 12 meses com a margem,
  // comentários (com o botão do sistema) e a justificativa do Inventário.
  const fmtV = v => typeof v === 'number' ? nf(v, 2) : esc(String(v));
  function docsDe(it, mi) { return (((MES.get(mi) || {}).fech) || new Map()).get(it.k) || []; }
  const pesoNum = v => typeof num === 'function' ? num(v) : +v || 0;
  const docsHtml = ds => ds.length ? ds.map(d => `${esc(d.movimento || '')} · Doc. ${esc(d.documento || '—')} · ${qs(pesoNum(d.peso))}${d.dtLanc ? ' · ' + esc(d.dtLanc) : ''}`).join('<br>') : '—';
  const DT_FECH = '<dt title="Ajuste de saldo do fechamento mensal (Y11/Y12): não entra na variação, igual à Clássica">Ajustes desconsiderados (Y11/Y12)</dt>';
  function justHtml(it, mi) {
    const r = it.s.get(mi), st = estJust(it, mi), j = justDe(it, mi) || {}, ds = docsDe(it, mi);
    if (st === 'margem') return `<div class="just">${stb('margem')}<dl class="kv"><div>${DT_FECH}<dd class="num">${docsHtml(ds)}</dd></div></dl></div>`;
    return `<div class="just"${st === 'justificar' ? ' style="border-color:var(--cr2)"' : ''}>${stb(st)}
      ${st === 'justificar' ? '<div class="just-t">Nada preenchido no Inventário deste mês.</div>' : ''}${j.op ? `<div class="just-t"><b>Operacional:</b> ${esc(j.op)}</div>` : ''}${j.fiscal ? `<div class="just-t"><b>Fiscal:</b> ${esc(j.fiscal)}</div>` : ''}
      <dl class="kv"><div><dt>Doc. SAP (Inventário)</dt><dd class="num">${esc(j.documentoSap || '—')}</dd></div><div><dt>Saldo informado</dt><dd class="num">${j.saldo ? fmtV(j.saldo) : '—'}</dd></div><div><dt>Custo médio SAP</dt><dd class="num">${j.custoMedioSap ? fmtV(j.custoMedioSap) : '—'}</dd></div><div><dt>Valor da variação</dt><dd class="num">${rss(r ? r.rs : 0)}</dd></div><div>${DT_FECH}<dd class="num">${docsHtml(ds)}</dd></div></dl></div>`;
  }
  function raioX(it) {
    const N = n(), s = sp(it, P), a = sp(it, C), jp = jP(it, P), rc = reincidencia(it, P.b), lv = s.lvl || 'sem_movimento';
    s.teoP = s.ini + s.ent + s.sai + s.aju;
    const w = W(), S = w.map(mi => it.s.get(mi) || null);
    const M = MES.get(P.b), lim = M && M.th && it.cat && M.th[it.cat] ? M.th[it.cat].bom : null;
    const coms = comsDe(it, isoIni(w[0] || P.b), isoFim(P.b));
    const mks = coms.map((c, k) => ({ x: posCom(c.data, w), n: k + 1, tip: comTip(c) })).filter(m => m.x != null);
    const ult = (() => { for (let mi = P.b; mi >= P.a; mi--) { const r = it.s.get(mi); if (r) return r; } return null; })();
    const fora = []; for (let mi = P.b; mi >= P.a; mi--) { const r = it.s.get(mi); if (r && FORA[r.lvl]) fora.push(mi); }
    const sw = selW(w);
    // Botão de comentário do próprio sistema (modal de comentários/tratativa); a
    // tabela só dá a diferença pro modal (closest('tr').dataset.diff).
    let btn = typeof varComBtnHtml === 'function' ? varComBtnHtml(it.cen, it.mat, rP(), isoIni(P.a), isoFim(P.b)) : '';
    if (btn && FORA[lv]) btn = btn.replace('<button type="button"', `<button type="button" data-nivel="${lv}"`);
    return `<div class="rx">
      <div class="rx-hd"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${niv(lv)}${stb(jp.st)}${N > 1 && s.ruins ? `<span class="tag">fora da margem em ${s.ruins} de ${s.nc} ${uP()}</span>` : ''}${rc >= 3 ? `<span class="tag" style="color:var(--cr)">${rc} inventários seguidos no mesmo sentido</span>` : ''}</div>
        <h2>${esc(it.mat)}</h2><div class="sub">Central ${esc(it.cen)} · Regional ${esc(it.reg)} · ${esc(catNome(it.cat))}</div></div>
      <div class="kpis">
        ${kpi(`Variação ${N > 1 ? 'acumulada' : 'de ' + mRot(P.b)}`, cor(s.diff, qs(s.diff)), `${pcs(s.pct)} do teórico`, lv === 'critico' ? 'tone-cr' : '')}
        ${kpi('Impacto financeiro', `${cor(s.rs, rss(s.rs))}`, ult && ult.cm ? `custo médio R$ ${nf(ult.cm, 3)}/kg` : 'sem custo médio no Custos SAP')}
        ${kpi(`Comparação: ${esc(rC())}`, a.n ? cor(a.diff, qs(a.diff)) : '—', a.n ? `<span>${niv(a.lvl || 'sem_movimento')} ${dVar(s.diff, a.diff, qs)}</span>` : 'sem dados')}
      </div>
      ${s.n ? `<div class="rx-sec"><h4>Movimento do estoque em ${esc(rP())}</h4>${ph(wd => svgWaterfall(wd, { h: 220, fmt: qs, steps: passosEstoque(s, qs) }))}</div>` : ''}
      <div class="rx-sec"><h4>Variação nos últimos ${w.length} inventários <small>${lim != null ? `faixa verde = dentro da margem (±${q(lim)})` : ''}${sw ? ' · área azul = período selecionado' : ''} · números = comentários</small></h4>
        ${ph(wd => svgLine(wd, { h: 230, L: 76, fmt: q, labels: w.map(mCurto), band: lim != null ? [-lim, lim] : null, sel: sw, series: [{ vals: S.map(x => x ? x.diff : null), cor: 'var(--tx2)', dots: i => NIV[(S[i] && S[i].lvl) || 'sem_movimento'].cor }], markers: mks, tip: i => S[i] ? `${mRot(w[i])}\nVariação: ${qs(S[i].diff)} (${NIV[S[i].lvl] ? NIV[S[i].lvl].rot : '—'})\nImpacto: ${rss(S[i].rs)}` : `${mRot(w[i])}\nsem movimento registrado` }))}
        ${coms.length ? `<div class="coms">${coms.map((c, k) => comHtml(c, k)).join('')}</div>` : `<p class="note" style="margin-top:8px">Sem comentários dos analistas ${ehSem(P.b) ? 'nestas semanas' : 'nestes meses'}.</p>`}
        ${btn ? `<div class="rx-com"><table><tr data-diff="${s.diff}"><td>${btn}</td></tr></table><span>Comentar ou ver o histórico de ${esc(rP())}</span></div>` : ''}</div>
      ${ehSem(P.b) ? '' : N === 1 ? `<div class="rx-sec"><h4>Justificativa do fechamento de ${mRot(P.b)} <small>Inventário</small></h4>${justHtml(it, P.b)}</div>`
        : `<div class="rx-sec"><h4>Justificativas dos fechamentos <small>${fora.length} de ${s.nc} inventários fora da margem</small></h4>${fora.length ? `<div class="tw"><table class="tbl"><thead><tr><th>Mês</th><th class="n">Variação</th><th class="n">Valor</th><th>Nível</th><th>Justificativa fiscal</th><th>Estado</th><th>Doc. SAP</th></tr></thead><tbody>${fora.map(mi => { const r = it.s.get(mi), j = justDe(it, mi) || {}, ds = docsDe(it, mi); return `<tr><td class="num">${mRot(mi)}</td><td class="n">${cor(r.diff, qs(r.diff))}</td><td class="n">${cor(r.rs, rss(r.rs))}</td><td>${niv(r.lvl)}</td><td class="nm" title="${esc(j.fiscal || 'Sem justificativa fiscal')}" style="max-width:240px;font-size:12px">${esc(j.fiscal || '—')}</td><td>${stb(estJust(it, mi))}</td><td class="num" style="font-size:12px">${esc(j.documentoSap || ds.map(d => d.documento).join(', ') || '—')}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="note">Todos os inventários do período ficaram dentro da margem.</p>'}</div>`}
    </div>`;
  }

  /* ── "Ver detalhes" dos cards Entradas, Consumo e Tratativas (na gaveta) ── */
  const DET = { sai: 'Consumo', ent: 'Entradas', aju: 'Outros', trat: 'Tratativas', rs: 'Impacto financeiro' };
  let detQ = '', detSt = 'todas', detTodos = false;
  const isoDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hojeIso = () => isoDe(new Date());
  const fimPer = () => [isoFim(P.b), hojeIso()].sort()[0];  // mês aberto: até hoje
  const diasPer = () => Math.max(1, Math.round((Date.parse(fimPer()) - Date.parse(isoIni(P.a))) / 864e5) + 1);
  const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const dSem = iso => SEM[new Date(iso + 'T12:00:00').getDay()];
  const ng = (v, f) => (v < -0.0001 ? '−' : '') + f(Math.abs(v));
  const vt = s => `<span class="vt" title="${esc(s)}">${esc(s)}</span>`;
  const tks = () => norm(detQ).split(',').map(x => x.trim()).filter(Boolean);
  const casa = (h, k) => !k.length || k.some(x => h.includes(x));
  const buscaDet = ph => `<div class="tool"><label class="busca">${ic('search', 15)}<input id="ck-dq" type="search" placeholder="${ph}" value="${esc(detQ)}" aria-label="${ph}"></label>${detQ ? `<button type="button" class="ck-btn" data-detq="">Limpar</button>` : ''}</div>`;
  const maisDet = (n, lim) => n > lim || detTodos ? `<button type="button" class="ck-btn" data-dettodos style="margin-top:10px">${detTodos ? 'Mostrar só as primeiras' : `Ver todas (${nf(n)})`}</button>` : '';

  // Linhas SAP de Entradas e Consumo do período, com os mesmos filtros da
  // Clássica (buildDashboardGerencialResults): material com cadastro, sem os
  // Y11/Y12 do fechamento, natureza por classificarMovSap. Cache por período
  // e versão dos dados — só roda quando alguém abre o detalhe.
  let MOV = null;
  function movsSap() {
    const key = P.a + '|' + P.b + '|' + (typeof _dadosVersao !== 'undefined' ? _dadosVersao : '');
    if (MOV && MOV.key === key) return MOV;
    const dtIni = dtIniDe(P.a), dtFim = dtFimDe(P.b);
    const temCat = new Map(), out = { key, ent: [], sai: [], aju: [] };
    getSapIndex().byCentral.forEach((_, cen) => getSapByCentralInPeriod(cen, dtIni, dtFim).forEach(s => {
      const kg = num(s.peso); if (!kg) return;
      const mo = s.materialOriginal; if (!temCat.has(mo)) temCat.set(mo, !!getCatKeyDoCadastro(mo));
      if (!temCat.get(mo) || isSapExcluidoPorFechamento(s)) return;
      const mov = normMov(s.movimento), nat = classificarMovSap(mov);
      const tm = parseDateTs(s.dtLanc);
      out[nat].push({ cen, reg: regDe(cen), mat: s.material || '—', mov, ref: String(s.ref || '').trim(), ped: String(s.pedido || '').trim(), doc: String(s.documento || '').trim(), dt: tm == null ? '' : isoDe(new Date(tm)), kg, rs: num(s.valorTotal) });
    }));
    return (MOV = out);
  }
  function resumoMov(ls, sinal) {
    const dia = new Map(), cen = new Map(), reg = new Map(), mat = new Map(), refs = new Set(); let tot = 0;
    const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    ls.forEach(l => { const v = sinal * l.kg; tot += v; if (l.dt) add(dia, l.dt, v); add(cen, l.cen, v); add(reg, l.reg, v); add(mat, l.mat, v); if (l.ref) refs.add(l.ref); });
    const ord = m => [...m.entries()].sort((a, b) => b[1] - a[1]);
    const serie = []; for (let d = dtIniDe(P.a), fim = fimPer(); isoDe(d) <= fim; d.setDate(d.getDate() + 1)) { const k = isoDe(d); serie.push([k, dia.get(k) || 0]); }
    return { tot, serie, cen: ord(cen), reg: ord(reg), mat: ord(mat), nRefs: refs.size, pico: serie.reduce((m, x) => x[1] > m[1] ? x : m, ['', 0]) };
  }
  const linhaRank = (tot, c0, sub) => ([k, v]) => ({ rot: k, v, cor: c0, val: t(v), val2: tot ? pc(v / tot * 100, 1) : '', sub: sub ? esc(sub(k)) : '', attr: `data-detq="${esc(k)}"` });

  function detMov(tp) {
    const M = movsSap(), sai = tp === 'sai', sinal = sai ? -1 : 1, R = resumoMov(M[tp], sinal), g = agg(ARR, P);
    const noCard = sai ? Math.abs(g.sai) : g.ent, nome = sai ? 'Consumo' : 'Compras', cr = sai ? 'var(--pu)' : 'var(--te)', dias = diasPer();
    const foto = mesesDe(P).some(mi => (MES.get(mi) || {}).origem === 'fotografia');
    const aviso = Math.abs(R.tot - noCard) > 1 ? `<p class="note">Soma das linhas: ${t(R.tot)} · card: ${t(noCard)}${foto ? ' — o card usa a fotografia do fechamento, as linhas são o SAP de hoje.' : '.'}</p>` : '';
    const pct = v => R.tot ? ` · ${pc(v / R.tot * 100, 1)}` : '';
    const top = (arr, f) => arr[0] ? kpi(f[0], vt(arr[0][0]), `${t(arr[0][1])}${pct(arr[0][1])}${f[1] ? ' · ' + esc(f[1](arr[0][0])) : ''}`) : kpi(f[0], '—', 'sem movimento');
    let k456, blocoCen;
    if (sai) {
      k456 = top(R.reg, ['Regional que mais consumiu']) + top(R.cen, ['Central que mais consumiu', regDe]) + top(R.mat, ['Material mais consumido']);
      blocoCen = sec('Por central', `${R.cen.length > 12 ? `12 maiores de ${R.cen.length}` : pl(R.cen.length, 'central', 'centrais')} · clique para filtrar os movimentos`, barras(R.cen.slice(0, 12).map(linhaRank(R.tot, cr, regDe)), { abs: 1 }));
    } else {
      // Compras × consumo de cada central: quem comprou acima/abaixo do que consumiu.
      const cons = new Map(resumoMov(M.sai, -1).cen), bal = new Map(R.cen.map(([k, v]) => [k, { k, comp: v, cons: cons.get(k) || 0 }]));
      cons.forEach((v, k) => { if (!bal.has(k)) bal.set(k, { k, comp: 0, cons: v }); });
      const B = [...bal.values()].map(x => ({ ...x, sal: x.comp - x.cons })), porSal = [...B].sort((x, y) => y.sal - x.sal);
      const kb = (l, x) => x ? kpi(l, vt(x.k), `comprou ${t(x.comp)} · consumiu ${t(x.cons)}`) : kpi(l, '—', 'sem movimento');
      k456 = top(R.cen, ['Central que mais comprou', regDe]) + kb('Comprou acima do consumo', porSal[0] && porSal[0].sal > 0 ? porSal[0] : null) + kb('Comprou abaixo do consumo', porSal.length && porSal[porSal.length - 1].sal < 0 ? porSal[porSal.length - 1] : null);
      blocoCen = sec('Compras × consumo por central', 'ordem pelas compras · saldo positivo = comprou mais do que consumiu · clique para filtrar', `<div class="tw lim"><table class="tbl"><thead><tr><th>Central</th><th class="n">Compras</th><th class="n">Consumo</th><th class="n">Saldo</th><th class="n">Compras / consumo</th></tr></thead><tbody>${B.sort((x, y) => y.comp - x.comp).map(x => `<tr class="clk" data-detq="${esc(x.k)}"><td>${esc(x.k)}<small> · ${esc(regDe(x.k))}</small></td><td class="n">${t(x.comp)}</td><td class="n">${t(x.cons)}</td><td class="n">${cor(x.sal, ng(x.sal, t))}</td><td class="n">${x.cons > 0.5 ? pc(x.comp / x.cons * 100, 0) : '—'}</td></tr>`).join('')}</tbody></table></div>`);
    }
    return `<div class="rx">
      <div class="rx-hd"><h2>${nome}</h2><div class="sub">${esc(rP())} · todas as centrais · movimentos do SAP de ${sai ? 'consumo' : 'entrada'} (Y11/Y12 do fechamento ficam fora)</div>${aviso}</div>
      <div class="kpis">
        ${kpi(sai ? 'Consumo total' : 'Compras no período', t(R.tot), `${pl(M[tp].length, 'linha', 'linhas')}${sai ? ` · ${pl(R.nRefs, 'OS/Ref.', 'OS/Ref.')}` : ''}`)}
        ${kpi(`Média diária ${sai ? 'de consumo' : 'de compra'}`, t(R.tot / dias), `em ${pl(dias, 'dia', 'dias')} corridos`)}
        ${kpi(`Pico ${sai ? 'de consumo' : 'de compra'}`, R.pico[0] ? t(R.pico[1]) : '—', R.pico[0] ? `${dtBR(R.pico[0])} (${dSem(R.pico[0])}) · ${nf(R.tot / dias ? R.pico[1] / (R.tot / dias) : 0, 1)}× a média` : 'sem movimento')}
        ${k456}
      </div>
      ${sec(`${nome} por dia`, 'passe o mouse para ver o dia', ph(wd => svgLine(wd, { h: 200, L: 70, fmt: v => t(v), labels: R.serie.map(x => x[0].slice(8, 10) + '/' + x[0].slice(5, 7)), series: [{ vals: R.serie.map(x => x[1]), cor: cr }], tip: i => `${dtBR(R.serie[i][0])} (${dSem(R.serie[i][0])})\n${nome}: ${t(R.serie[i][1])}`, aria: `${nome} por dia` })))}
      ${sai ? `<div class="det-2">${sec('Por regional', 'clique para filtrar', barras(R.reg.map(linhaRank(R.tot, cr)), { abs: 1 }))}${blocoCen}</div>` : sec('Por regional', 'clique para filtrar', barras(R.reg.map(linhaRank(R.tot, cr)), { abs: 1 })) + blocoCen}
      ${sec('Movimentos', `busca por regional, central, material, movimento, ${sai ? 'Ref./OS' : 'pedido'} ou documento · vírgula = OU`, buscaDet('Buscar nos movimentos') + `<div id="ck-det-corpo">${corpoMov(tp)}</div>`)}
    </div>`;
  }
  // Outros: movimentos que não são entrada nem consumo, com sinal (+ soma ao
  // estoque, − tira). Rankings pelo módulo, barras divergentes.
  function detAju() {
    const L = movsSap().aju, R = resumoMov(L, 1), g = agg(ARR, P), dias = diasPer();
    const foto = mesesDe(P).some(mi => (MES.get(mi) || {}).origem === 'fotografia');
    const aviso = Math.abs(R.tot - g.aju) > 1 ? `<p class="note">Soma das linhas: ${ts(R.tot)} · card: ${ts(g.aju)}${foto ? ' — o card usa a fotografia do fechamento, as linhas são o SAP de hoje.' : '.'}</p>` : '';
    const pos = L.filter(l => l.kg > 0), neg = L.filter(l => l.kg < 0), kPos = soma(pos, l => l.kg), kNeg = soma(neg, l => l.kg), bruto = kPos - kNeg;
    const porMov = new Map(); L.forEach(l => { const x = porMov.get(l.mov) || [0, 0]; x[0] += l.kg; x[1]++; porMov.set(l.mov, x); });
    const abs = m => [...m].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    const MV = abs([...porMov].map(([k, x]) => [k, x[0], x[1]])), CN = abs(R.cen), MT = abs(R.mat);
    const pb = v => bruto ? ` · ${pc(Math.abs(v) / bruto * 100, 1)} do bruto` : '';
    const top = (arr, l, f) => arr[0] ? kpi(l, vt(arr[0][0]), `${ts(arr[0][1])}${pb(arr[0][1])}${f ? ' · ' + esc(f(arr[0][0])) : ''}`) : kpi(l, '—', 'sem movimento');
    const row = (sub, n) => ([k, v, c]) => ({ rot: k, v, cor: v < 0 ? 'var(--cr)' : 'var(--at)', val: ts(v), val2: n ? pl(c, 'linha', 'linhas') : '', sub: sub ? esc(sub(k)) : '', attr: `data-detq="${esc(k)}"` });
    return `<div class="rx">
      <div class="rx-hd"><h2>Outros</h2><div class="sub">${esc(rP())} · todas as centrais · movimentos do SAP que não são entrada nem consumo (Y11/Y12 do fechamento ficam fora) · + soma ao estoque, − tira</div>${aviso}</div>
      <div class="kpis">
        ${kpi('Líquido no período', cor(R.tot, ts(R.tot)), `${pl(L.length, 'linha', 'linhas')} · ${pl(MV.length, 'tipo de movimento', 'tipos de movimento')}`)}
        ${kpi('Somaram ao estoque', t(kPos), `${pl(pos.length, 'linha', 'linhas')} · média ${t(kPos / dias)}/dia`)}
        ${kpi('Tiraram do estoque', ts(kNeg), `${pl(neg.length, 'linha', 'linhas')} · bruto ${t(bruto)}`)}
        ${MV[0] ? kpi('Movimento de maior volume', vt(MV[0][0]), `${ts(MV[0][1])}${pb(MV[0][1])} · ${pl(MV[0][2], 'linha', 'linhas')}`) : kpi('Movimento de maior volume', '—', 'sem movimento')}
        ${top(CN, 'Central com mais Outros', regDe)}
        ${top(MT, 'Material com mais Outros')}
      </div>
      ${sec('Outros por dia', 'líquido do dia · passe o mouse para ver', ph(wd => svgLine(wd, { h: 200, L: 70, fmt: v => ts(v), labels: R.serie.map(x => x[0].slice(8, 10) + '/' + x[0].slice(5, 7)), series: [{ vals: R.serie.map(x => x[1]), cor: 'var(--at)' }], tip: i => `${dtBR(R.serie[i][0])} (${dSem(R.serie[i][0])})\nOutros: ${ts(R.serie[i][1])}`, aria: 'Outros por dia' })))}
      <div class="det-2">${sec('Por tipo de movimento', 'código do SAP · clique para filtrar', barras(MV.map(row(null, 1))))}${sec('Por central', `${CN.length > 12 ? `12 maiores de ${CN.length}` : pl(CN.length, 'central', 'centrais')} · pelo módulo · clique para filtrar`, barras(CN.slice(0, 12).map(row(regDe))))}</div>
      ${sec('Movimentos', 'busca por regional, central, material, movimento, Ref./pedido ou documento · vírgula = OU', buscaDet('Buscar nos movimentos') + `<div id="ck-det-corpo">${corpoMov('aju')}</div>`)}
    </div>`;
  }
  function corpoMov(tp) {
    const sai = tp === 'sai', sinal = sai ? -1 : 1, k = tks();
    const F = movsSap()[tp].filter(l => casa(norm([l.reg, l.cen, l.mat, l.mov, l.ref, l.ped, l.doc].join(' ')), k));
    if (!F.length) return '<p class="note">Nenhum movimento com essa busca.</p>';
    F.sort((a, b) => b.dt.localeCompare(a.dt) || Math.abs(b.kg) - Math.abs(a.kg));
    const vis = F.slice(0, detTodos ? 3000 : 100);  // ponytail: teto de 3.000 linhas no DOM; acima disso, refinar pela busca
    return `<div class="tw"><table class="tbl"><thead><tr><th>Data</th><th>Central</th><th>Material</th><th>Mov.</th><th>${sai ? 'Ref./OS' : tp === 'aju' ? 'Ref./Pedido' : 'Pedido'}</th><th>Doc.</th><th class="n">Peso</th><th class="n">Valor</th></tr></thead><tbody>
      ${vis.map(l => `<tr><td class="num">${dtBR(l.dt) || '—'}</td><td class="nm" title="${esc(l.cen + ' · ' + l.reg)}">${esc(l.cen)}</td><td class="nm" title="${esc(l.mat)}">${esc(l.mat)}</td><td class="num">${esc(l.mov)}</td><td class="num">${esc((sai ? l.ref : tp === 'aju' ? l.ref || l.ped : l.ped) || '—')}</td><td class="num">${esc(l.doc || '—')}</td><td class="n">${ng(sinal * l.kg, q)}</td><td class="n">${l.rs ? ng(sinal * l.rs, rs) : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="6">${k.length ? 'Total da busca' : 'Total'} · ${pl(F.length, 'linha', 'linhas')}${vis.length < F.length ? ` (mostrando ${nf(vis.length)})` : ''}</td><td class="n">${ng(soma(F, l => sinal * l.kg), t)}</td><td class="n">${ng(soma(F, l => sinal * l.rs), rs)}</td></tr></tfoot></table></div>${maisDet(F.length, 100)}`;
  }

  // Tratativas (tratativas.js) com competência no período — só elas, sem os
  // comentários avulsos. Concluídas = mesmo critério da aba Ocorrências
  // (tratComoOcorrencia: inclui as encerradas no fechamento).
  function tratsPer() {
    if (typeof tratLista !== 'function') return [];
    const a = mKey(P.a), b = mKey(P.b), hoje = hojeIso(), coms = new Map();
    (typeof _varComs !== 'undefined' ? _varComs : []).forEach(r => { if (!r.tratativa_id || r.tipo === 'evento') return; if (!coms.has(r.tratativa_id)) coms.set(r.tratativa_id, []); coms.get(r.tratativa_id).push(r); });
    coms.forEach(l => l.sort((x, y) => String(x.data).localeCompare(String(y.data)) || String(x.created_at).localeCompare(String(y.created_at))));
    return tratLista().filter(tt => { const c = String(tt.competencia || '').slice(0, 7); return c >= a && c <= b; }).map(tt => {
      const cs = coms.get(tt.id) || [], ult = cs[cs.length - 1] || null, o = tratComoOcorrencia(tt, hoje, ult), st = tratStatus(tt, hoje, tratMesFechado(tt.competencia));
      const fim = o.concluida && o.dataConclusao ? String(o.dataConclusao).slice(0, 10) : '';
      return { t: tt, o, st, cs, ult, cen: tt.central, reg: regDe(tt.central), mat: tt.material, fim, dias: fim && o.dataAbertura ? Math.max(0, Math.round((Date.parse(fim) - Date.parse(o.dataAbertura)) / 864e5)) : null };
    });
  }
  const ST_TRAT = [['todas', 'Todas', () => true], ['aberta', 'Em aberto', x => x.st.aberta], ['vencida', 'Vencidas', x => x.st.key === 'vencida'], ['concluida', 'Concluídas', x => x.o.concluida], ['inconclusiva', 'Inconclusivas', x => x.o.inconclusiva]];
  function detTrat() {
    const L = tratsPer(), N = L.length, pcT = v => N ? pc(v / N * 100, 0) + ' do total' : '';
    const ab = L.filter(x => x.st.aberta).length, ve = L.filter(x => x.st.key === 'vencida').length, co = L.filter(x => x.o.concluida), inc = L.filter(x => x.o.inconclusiva).length, enc = L.filter(x => x.st.key === 'encerrada').length;
    const cd = co.filter(x => x.dias != null), med = cd.length ? soma(cd, x => x.dias) / cd.length : null;
    const pc_ = new Map(); L.forEach(x => { const y = pc_.get(x.cen) || { n: 0, ab: 0, ve: 0 }; y.n++; if (x.st.aberta) y.ab++; if (x.st.key === 'vencida') y.ve++; pc_.set(x.cen, y); });
    const cens = [...pc_.entries()].sort((x, y) => y[1].n - x[1].n || x[0].localeCompare(y[0]));
    const semTrat = [...new Set(doPer().map(it => it.cen))].filter(c => !pc_.has(c)).length;
    const mx = cens[0], mn = cens[cens.length - 1];
    return `<div class="rx">
      <div class="rx-hd"><h2>Tratativas</h2><div class="sub">${esc(rP())} · uma tratativa por item × mês, aberta pelo comentário do analista · clique numa linha para o Raio-X</div></div>
      <div class="kpis">
        ${kpi('Tratativas', `<span class="${ve ? 'bad' : ''}">${nf(N)}</span>`, `${nf(ab)} em aberto · ${pl(ve, 'vencida', 'vencidas')}`, ve ? 'tone-cr' : '')}
        ${kpi('Concluídas', nf(co.length), `${pcT(co.length)}${enc ? ` · ${nf(enc)} no fechamento` : ''}`)}
        ${kpi('Inconclusivas', nf(inc), pcT(inc) || '—')}
        ${kpi('Tempo médio de resolução', med == null ? '—' : `${nf(med, 1)} dias`, cd.length ? `em ${pl(cd.length, 'concluída', 'concluídas')} com data` : 'nenhuma concluída com data')}
        ${kpi('Central com mais tratativas', mx ? vt(mx[0]) : '—', mx ? `${nf(mx[1].n)} · ${esc(regDe(mx[0]))}` : 'nenhuma no período')}
        ${kpi('Central com menos tratativas', mn && cens.length > 1 ? vt(mn[0]) : '—', `${mn && cens.length > 1 ? nf(mn[1].n) + ' · ' : ''}${pl(semTrat, 'central sem nenhuma', 'centrais sem nenhuma')}`)}
      </div>
      ${N ? sec('Por central', `${cens.length > 12 ? `12 maiores de ${cens.length}` : pl(cens.length, 'central', 'centrais')} · vermelho = tem vencida · clique para filtrar`, barras(cens.slice(0, 12).map(([k, y]) => ({ rot: k, v: y.n, cor: y.ve ? 'var(--cr)' : 'var(--ac)', val: nf(y.n), val2: `${nf(y.ab)} em aberto`, sub: esc(regDe(k)), attr: `data-detq="${esc(k)}"` })), { abs: 1 })) : ''}
      ${sec('Comentários dos analistas', 'busca por regional, central, material, analista ou texto · vírgula = OU', buscaDet('Buscar nas tratativas') + `<div id="ck-det-corpo">${corpoTrat()}</div>`)}
    </div>`;
  }
  function corpoTrat() {
    const k = tks(), B = tratsPer().filter(x => casa(norm([x.reg, x.cen, x.mat, x.o.criadoPorNome, ...x.cs.map(c => c.autor_nome + ' ' + c.texto)].join(' ')), k));
    const fs = (ST_TRAT.find(s => s[0] === detSt) || ST_TRAT[0])[2], F = B.filter(fs).sort((x, y) => String(y.o.dataAbertura).localeCompare(String(x.o.dataAbertura)));
    const chips = `<div class="chips" data-detst style="margin-bottom:12px">${ST_TRAT.map(([v, r, f]) => `<button type="button" class="chip" aria-pressed="${detSt === v}" data-v="${v}">${r} <span class="num">${nf(B.filter(f).length)}</span></button>`).join('')}</div>`;
    if (!F.length) return chips + '<p class="note">Nenhuma tratativa com esse filtro.</p>';
    const vis = F.slice(0, detTodos ? F.length : 100);
    return chips + `<div class="tw"><table class="tbl"><thead><tr><th>Item</th><th>Faixa</th><th>Status</th><th>Aberta → concluída</th><th>Analista</th><th>Último comentário</th></tr></thead><tbody>
      ${vis.map(x => { const it = ITENS.get(x.cen + '|||' + x.mat), sc = (typeof TRAT_STATUS !== 'undefined' && TRAT_STATUS[x.st.key]) || {}, cz = x.ult ? causaDoTexto(x.ult.texto) : null, tx = x.ult ? textoSemCausa(x.ult.texto) : '';
        const hist = x.cs.map(c => `${dtBR(c.data)} · ${c.autor_nome || '—'}: ${c.texto || ''}`).join('\n\n');
        return `<tr${it ? ` class="clk" data-par="${it.id}"` : ''}><td class="nm"><b title="${esc(x.mat)}">${esc(x.mat)}</b><br><small>${esc(x.cen)} · ${mRot(mesDoIso(x.t.competencia))}</small></td><td>${NIV[x.t.faixa] ? niv(x.t.faixa) : '—'}</td><td><span class="tag" style="color:${sc.cor || 'var(--tx2)'}">${esc(typeof tratStatusLabel === 'function' ? tratStatusLabel(x.t, x.st) : x.st.key)}</span></td><td class="num">${dtBR(x.o.dataAbertura) || '—'}${x.fim ? ' → ' + dtBR(x.fim) : ''}${x.dias != null ? `<br><small>${pl(x.dias, 'dia', 'dias')}</small>` : x.st.aberta && x.o.dataLimite ? `<br><small>prazo ${dtBR(x.o.dataLimite)}</small>` : ''}</td><td class="nm">${esc(x.o.criadoPorNome || '—')}</td><td class="nm" title="${esc(hist || 'Sem comentários')}">${cz ? `<b>${esc(cz)}</b> · ` : ''}${esc(tx || '—')}<br><small>${pl(x.cs.length, 'comentário', 'comentários')}</small></td></tr>`; }).join('')}
      </tbody></table></div>${maisDet(F.length, 100)}`;
  }
  // Impacto financeiro: custo médio do Custos SAP × custo unit. das Saídas por
  // central × material no período. Ponderado pelos kg de saídas de cada mês —
  // mesma conta do sp()/agg(), então a precisão do total bate com a do card.
  function custosPar() {
    const key = P.a + '|' + P.b;
    if (RSD && RSD.key === key) return RSD.L;
    const L = [];
    ARR.forEach(it => {
      const s = sp(it, P); if (!s.n) return;
      // ks/csT: todas as saídas (mostra o custo mesmo sem custo SAP); kc/cmK/csK: só meses com os dois custos (desvio).
      let cm = 0, ks = 0, csT = 0, kc = 0, cmK = 0, csK = 0;
      for (let mi = P.a; mi <= P.b; mi++) { const r = it.s.get(mi); if (!r) continue; if (r.cm > 0) cm = r.cm; if (r.ks > 0) { ks += r.ks; csT += r.cs * r.ks; if (r.cm > 0) { kc += r.ks; cmK += r.cm * r.ks; csK += r.cs * r.ks; } } }
      const prec = s.pBase > 0 ? Math.max(0, 100 - s.pDes / s.pBase * 100) : null;
      L.push({ it, cen: it.cen, reg: it.reg, mat: it.mat, cm: kc ? cmK / kc : cm, cs: ks ? csT / ks : null, ks, desv: csK ? (cmK - csK) / csK * 100 : null, prec, lv: prec == null ? null : _dgParidadeNivel(100 - prec), pDes: s.pDes, pBase: s.pBase, diff: s.diff, rs: s.rs });
    });
    L.sort((a, b) => Math.abs(b.rs) - Math.abs(a.rs));
    return (RSD = { key, L }).L;
  }
  const precDe = l => { const b = soma(l, x => x.pBase); return b > 0 ? Math.max(0, 100 - soma(l, x => x.pDes) / b * 100) : null; };
  const precHtml = (p, semCm) => p == null ? `<span class="note">${semCm ? 'sem custo SAP' : 'sem saídas'}</span>` : `<span style="color:${NIV[_dgParidadeNivel(100 - p)].cor};font-weight:600">${pc(p)}</span>`;
  const rsKg = v => v ? 'R$ ' + nf(v, 3) : '—';
  function detRs() {
    const L = custosPar(), g = agg(ARR, P), comS = L.filter(l => l.prec != null), semCm = L.filter(l => !l.cm);
    const fx = { bom: 0, atencao: 0, urgente: 0, critico: 0 }; comS.forEach(l => fx[l.lv]++);
    const cens = [...grupos(comS, 'cen')].map(([k, l]) => ({ k, p: precDe(l), n: l.length })).sort((a, b) => a.p - b.p);
    return `<div class="rx">
      <div class="rx-hd"><h2>Impacto financeiro</h2><div class="sub">${esc(rP())} · todas as centrais · custo médio do Custos SAP (usado no impacto) comparado ao custo unit. das Saídas do mesmo mês, ponderado pelos kg de saídas</div></div>
      <div class="kpis">
        ${kpi('Impacto financeiro', `${cor(g.rs, rss(g.rs))}`, `perdas ${rss(g.perda)} · sobras ${rss(g.sobra)}`)}
        ${kpi('Precisão geral', precHtml(g.prec), `${pl(comS.length, 'par', 'pares')} com saídas de ${nf(L.length)}`)}
        ${kpi('Desvio até 1% (Bom)', nf(fx.bom), `${pl(fx.atencao, 'atenção', 'atenção')} · ${pl(fx.urgente, 'urgente', 'urgentes')}`)}
        ${kpi('Desvio acima de 5%', `<span class="${fx.critico ? 'bad' : ''}">${nf(fx.critico)}</span>`, 'pares críticos', fx.critico ? 'tone-cr' : '')}
        ${kpi('Sem custo médio SAP', `<span class="${semCm.length ? 'bad' : ''}">${nf(semCm.length)}</span>`, 'impacto fica zerado nesses pares', semCm.length ? 'tone-at' : '')}
      </div>
      ${sec('Precisão por central', `da pior para a melhor · ${cens.length > 12 ? `12 piores de ${cens.length}` : pl(cens.length, 'central', 'centrais')} · clique para filtrar`, barras(cens.slice(0, 12).map(x => ({ rot: x.k, v: x.p, cor: NIV[_dgParidadeNivel(100 - x.p)].cor, val: pc(x.p), val2: pl(x.n, 'material', 'materiais'), sub: esc(regDe(x.k)), attr: `data-detq="${esc(x.k)}"` })), { abs: 1 }))}
      ${sec('Custos por central × material', 'busca por regional, central ou material · vírgula = OU · desvio = custo SAP vs. Saídas · clique na linha para o Raio-X', buscaDet('Buscar central ou material') + `<div id="ck-det-corpo">${corpoRs()}</div>`)}
    </div>`;
  }
  function corpoRs() {
    const k = tks(), F = custosPar().filter(l => casa(norm([l.reg, l.cen, l.mat].join(' ')), k));
    if (!F.length) return '<p class="note">Nenhum par com essa busca.</p>';
    const vis = F.slice(0, detTodos ? 3000 : 100);  // ponytail: teto de 3.000 linhas no DOM; acima disso, refinar pela busca
    return `<div class="tw"><table class="tbl"><thead><tr><th>Central</th><th>Material</th><th class="n">Custo médio SAP</th><th class="n">Custo Saídas</th><th class="n" title="Custo médio SAP vs. custo das Saídas, nas médias do período ponderadas pelos kg. A Precisão é medida mês a mês, por isso em vários meses os dois podem diferir.">Desvio</th><th class="n">Precisão</th><th class="n">Saídas</th><th class="n">Variação</th><th class="n">Impacto</th></tr></thead><tbody>
      ${vis.map(l => `<tr class="clk" data-par="${l.it.id}"><td class="nm" title="${esc(l.cen + ' · ' + l.reg)}">${esc(l.cen)}</td><td class="nm" title="${esc(l.mat)}">${esc(l.mat)}</td><td class="n">${rsKg(l.cm)}</td><td class="n">${l.cs == null ? '—' : rsKg(l.cs)}</td><td class="n">${l.desv == null ? '—' : pcs(l.desv)}</td><td class="n">${precHtml(l.prec, l.ks && !l.cm)}</td><td class="n">${l.ks ? q(l.ks) : '—'}</td><td class="n">${cor(l.diff, qs(l.diff))}</td><td class="n">${l.rs ? `${cor(l.rs, rss(l.rs))}` : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="5">${k.length ? 'Total da busca' : 'Total'} · ${pl(F.length, 'par', 'pares')}${vis.length < F.length ? ` (mostrando ${nf(vis.length)})` : ''}</td><td class="n">${precHtml(precDe(F))}</td><td class="n">${q(soma(F, l => l.ks))}</td><td class="n">${qs(soma(F, l => l.diff))}</td><td class="n">${rss(soma(F, l => l.rs))}</td></tr></tfoot></table></div>${maisDet(F.length, 100)}`;
  }
  const detalhe = tp => tp === 'trat' ? detTrat() : tp === 'aju' ? detAju() : tp === 'rs' ? detRs() : detMov(tp);
  const corpoDet = tp => tp === 'trat' ? corpoTrat() : tp === 'rs' ? corpoRs() : corpoMov(tp);
  function reDet() { const v = pilha[pilha.length - 1], c = dB && dB.querySelector('#ck-det-corpo'); if (c && v && v.det) pintar(c, comMes(() => corpoDet(v.det))); }

  function drawerRender() {
    const v = pilha[pilha.length - 1];
    dT.textContent = v.det ? DET[v.det] : v.it != null ? 'Raio-X do item' : TIPO[grupo(v.gr).t];
    dBack.hidden = pilha.length < 2;
    drawer.classList.toggle('det', !!pilha[0].det);
    pintar(dB, comMes(() => v.det ? detalhe(v.det) : v.it != null ? caminho(v) + raioX(ARR[v.it]) : painel(v.gr)));
    drawer.classList.add('open'); scrim.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
    drawer.scrollTop = 0;
  }
  function fecharGaveta() {
    pilha.length = 0;
    if (!drawer) return;
    drawer.classList.remove('open'); scrim.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true');
    if (tip) tip.classList.remove('on');
  }

  /* ── Visão Simplificada ──
     As tabelas do Detalhado Analítico da Clássica (Regional, Central, Categoria
     e Grupo SAP), com as mesmas funções (_daBuild… e _daRender…). Um par sintético
     por item × mês do período: variação, %, custo e veículos somam mês a mês
     (regra do Cockpit) e um mês sozinho sai igual à Clássica. Clicar numa linha
     filtra as tabelas de baixo e rola até a próxima. */
  let vsF = { reg: '', cen: '', cat: '' };
  const vsCatK = p => p.catKey === 'agregado' ? (p.catSubKey || 'agregado_sem_subcategoria') : p.catKey;
  const vsCatRot = k => DG_VG_CATSUB_LABELS[k] || DG_VG_CAT_LABELS[k] || (k === 'agregado_sem_subcategoria' ? 'Agregado (sem subcategoria)' : k);
  const vsRegRot = k => k === '—' ? 'Sem regional' : k;
  function vsPares() {
    const L = [];
    ARR.forEach(it => { for (let mi = P.a; mi <= P.b; mi++) { const r = it.s.get(mi); if (r) L.push({ mat: it.mat, central: it.cen, regional: it.reg, catKey: it.cat, catSubKey: it.sub, estoqueIni: r.ini, entKg: r.ent, saiKg: r.sai, ajuKg: r.aju, estoqueFim: r.fim, custoImplicado: r.rs, custoMed: r.cm, diff: r.diff, _ini: mi === P.a ? r.ini : 0, _fim: mi === P.b ? r.fim : 0 }); } });
    return L;
  }
  function rSimplificada() {
    if (!doPer().length) return vazio(`Sem dados em ${esc(rP())}.`);
    const chip = (nv, rot) => `<button type="button" class="chip" aria-pressed="true" data-vs-limpa="${nv}" title="Tirar este filtro">${esc(rot)} ${ic('x', 12)}</button>`;
    const fs = [vsF.reg && chip('reg', 'Regional: ' + vsRegRot(vsF.reg)), vsF.cen && chip('cen', 'Central: ' + vsF.cen), vsF.cat && chip('cat', 'Categoria: ' + vsCatRot(vsF.cat))].filter(Boolean);
    const de = [vsF.reg && vsRegRot(vsF.reg), vsF.cen, vsF.cat && vsCatRot(vsF.cat)].filter(Boolean).map(esc).join(' › ');
    const card = (id, tit, sub) => `<div class="card" id="${id}-card"><div class="card-h"><h3>${tit}</h3><span class="sub">${sub}</span></div><div id="${id}"></div></div>`;
    return `<div class="grid ck-grid-ok">
      <div class="tool"><div class="chips">${fs.length ? fs.join('') : '<span class="dim" style="font-size:13px">Clique numa linha para filtrar as tabelas abaixo dela</span>'}</div><span class="dim" style="font-size:13px">${esc(rP())}${n() > 1 ? (ehSem(P.b) ? ' · Est. Inicial da primeira semana, Est. Final da última, fluxos, variação e custo somados' : ' · Est. Inicial do primeiro mês, Est. Final do último, fluxos, variação e custo somados') : ''}</span></div>
      ${card('ck-vs-reg', 'Ranking de Regionais', 'clique numa regional para filtrar as centrais, categorias e materiais')}
      ${card('ck-vs-cen', 'Ranking de Centrais', `${vsF.reg ? esc(vsRegRot(vsF.reg)) + ' · ' : ''}clique numa central para filtrar as categorias e materiais`)}
      ${card('ck-vs-cat', 'Ranking de Categoria', `${vsF.reg || vsF.cen ? esc([vsF.reg && vsRegRot(vsF.reg), vsF.cen].filter(Boolean).join(' › ')) + ' · ' : ''}clique numa categoria para filtrar os materiais`)}
      ${card('ck-vs-grp', 'Detalhamento por Material (Grupo SAP)', de || 'todos os materiais')}
    </div>`;
  }
  // Marca as linhas (mesma ordem de dados.linhas) para o clique e destaca a escolhida.
  function vsLiga(id, nivel, linhas) {
    document.getElementById(id).querySelectorAll('tbody tr').forEach((tr, i) => {
      const k = linhas[i] && linhas[i].key; if (k == null) return;
      tr.dataset.vsNivel = nivel; tr.dataset.vsKey = k;
      if (vsF[nivel] === k) tr.classList.add('ck-vs-sel');
    });
  }
  function preencherVs() {
    const pm = { caminhoes: [0, 0], carretas: [0, 0], ibcs: [0, 0] }; let teoK = 0;
    mesesDe(P).forEach(mi => { const M = MES.get(mi); if (!M || !M.pm) return; teoK += M.teoK || 0; for (const k in pm) { pm[k][0] += M.pm[k][0]; pm[k][1] += M.pm[k][1]; } });
    const peso = {}; for (const k in pm) peso[k] = pm[k][1] ? pm[k][0] / pm[k][1] : 0;
    const todos = vsPares();
    const fR = vsF.reg ? todos.filter(p => p.regional === vsF.reg) : todos;
    const fC = vsF.cen ? fR.filter(p => p.central === vsF.cen) : fR;
    const fK = vsF.cat ? fC.filter(p => vsCatK(p) === vsF.cat) : fC;
    const rk = (ps, fn, rot) => _daBuildRanking(ps, peso, fn, teoK, rot);
    const rReg = rk(todos, p => p.regional, vsRegRot), rCen = rk(fR, p => p.central), rCat = rk(fC, vsCatK, vsCatRot);
    _daRenderRanking('ck-vs-reg', rReg, 'Regional'); vsLiga('ck-vs-reg', 'reg', rReg.linhas);
    _daRenderRanking('ck-vs-cen', rCen, 'Central'); vsLiga('ck-vs-cen', 'cen', rCen.linhas);
    _daRenderRanking('ck-vs-cat', rCat, 'Categoria'); vsLiga('ck-vs-cat', 'cat', rCat.linhas);
    const tab = _daBuildTabelaMaterial(fK);
    if (n() > 1) {  // estoques nas pontas do período (como a aba Estoque); a % segue a soma mês a mês
      const m = new Map(); fK.forEach(p => { const x = m.get(p.mat) || [0, 0]; x[0] += p._ini; x[1] += p._fim; m.set(p.mat, x); });
      const fix = (l, ini, fim) => { l.estIni = ini; l.estFim = fim; l.estTeorico = ini + l.entKg + l.saiKg + l.ajuKg; };
      tab.linhas.forEach(l => { const x = m.get(l.mat) || [0, 0]; fix(l, x[0], x[1]); });
      fix(tab.total, soma(tab.linhas, l => l.estIni), soma(tab.linhas, l => l.estFim));
    }
    _daRenderTabelaMaterial('ck-vs-grp', tab);
  }
  function vsClique(nivel, k) {
    const ja = vsF[nivel] === k;
    if (nivel === 'reg') vsF = { reg: ja ? '' : k, cen: '', cat: '' };
    else if (nivel === 'cen') { vsF.cen = ja ? '' : k; vsF.cat = ''; }
    else vsF.cat = ja ? '' : k;
    render();
    if (ja) return;
    const alvo = document.getElementById({ reg: 'ck-vs-cen', cen: 'ck-vs-cat', cat: 'ck-vs-grp' }[nivel] + '-card');
    if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ── navegação ── */
  const RENDER = { resumo: rResumo, estoque: rEstoque, variacao: rVariacao, simplificada: rSimplificada };
  function render() {
    if (!root || !carregou) return;
    if (SPC.size > 60000) SPC.clear();  // ponytail: teto simples do cache; períodos trocados à toa não acumulam
    root.querySelectorAll('.ck-tab').forEach(tb => tb.setAttribute('aria-selected', tb.dataset.tab === aba));
    let html;
    try { html = comMes(RENDER[aba]); } catch (err) { console.error('[Cockpit] Erro ao montar a aba', aba, err); html = vazio('Não foi possível montar esta aba. Veja o console (F12) e avise o suporte.'); }
    pintar(corpo, html);
    if (aba === 'simplificada' && corpo.querySelector('#ck-vs-reg')) { try { preencherVs(); } catch (err) { console.error('[Cockpit] Erro na Visão Simplificada', err); } }
    const nSem = semJCount(ARR, P);
    const tv = root.querySelector('.ck-tab[data-tab="variacao"]');
    if (tv) tv.innerHTML = `Variação${nSem ? ` <span class="cnt" title="${esc(`${nf(nSem)} ${n() > 1 ? 'itens-' + uS() : 'itens'} fora da margem sem justificativa`)}">${nf(nSem)}</span>` : ''}`;
    statusOrigem();
  }
  function irPara(id) { aba = id; selAberto = ''; render(); if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start' }); }
  function onClick(e) {
    if (e.target.closest('.varcom-btn')) return;  // modal de comentários do sistema
    if (e.target.closest('[data-ck-fechar]')) return fecharGaveta();
    if (e.target.closest('[data-ck-fech]')) { if (typeof openFechModal === 'function') openFechModal(fechAtual, rP()); return; }
    if (e.target.closest('[data-ck-voltar]')) { pilha.pop(); return drawerRender(); }
    if (e.target.closest('#ck-per-btn')) return abrePer($('#ck-per-pop').hidden);
    const tb = e.target.closest('.ck-tab'); if (tb) return irPara(tb.dataset.tab);
    const vl = e.target.closest('[data-vs-limpa]');
    if (vl) { const nv = vl.dataset.vsLimpa; if (nv === 'reg') vsF = { reg: '', cen: '', cat: '' }; else if (nv === 'cen') { vsF.cen = ''; vsF.cat = ''; } else vsF.cat = ''; return render(); }
    const vr = e.target.closest('tr[data-vs-nivel]'); if (vr) return vsClique(vr.dataset.vsNivel, vr.dataset.vsKey);
    const at = e.target.closest('[data-atalho] button');
    if (at) { atalho = at.dataset.v; pend = null; P = { a: inicioAtalho(atalho, P.b), b: P.b }; modo = atalho === 'ano' || atalho === '12m' ? 'ano' : 'ant'; return mudou(); }  // P1 #5
    const gb = e.target.closest('[data-gran] button'); if (gb) { if (gb.dataset.v !== gran) { trocaGran(gb.dataset.v); mudou(); } return; }
    const na = e.target.closest('[data-mg-ano]'); if (na) { if (gran === 'sem') vMes += +na.dataset.mgAno; else vAno += +na.dataset.mgAno; return grade(); }
    const mg = e.target.closest('[data-mg]');
    if (mg) {
      const i = +mg.dataset.mg;
      if (pend == null) { P = { a: i, b: i }; pend = i; }
      else { const b = Math.max(pend, i); P = { a: Math.max(Math.min(pend, i), b - 11), b }; if (Math.abs(i - pend) > 11 && typeof toast === 'function') toast(`Máximo de 12 ${uP()}: o período foi ajustado.`, 'info'); pend = null; }
      atalho = detectaAtalho(); return mudou();
    }
    const im = e.target.closest('[data-inv-mes]'); if (im) { const i = +im.dataset.invMes; varMi = varMi === i ? null : i; verTodos = false; return render(); }
    if (e.target.closest('[data-inv-limpar]')) { varMi = null; return render(); }
    if (e.target.closest('[data-pp]')) return dgAbrirPrecoPendente(ppDe(P));
    const dt = e.target.closest('[data-det]'); if (dt) { pilha.length = 0; detQ = ''; detSt = 'todas'; detTodos = false; pilha.push({ det: dt.dataset.det }); return drawerRender(); }
    const dq = e.target.closest('[data-detq]');
    if (dq) { detQ = dq.dataset.detq; detTodos = false; const v = pilha[pilha.length - 1]; if (v && v.det) { const i = dB.querySelector('.busca'); if (i) i.parentElement.outerHTML = buscaDet(v.det === 'trat' ? 'Buscar nas tratativas' : v.det === 'rs' ? 'Buscar central ou material' : 'Buscar nos movimentos'); reDet(); const c = dB.querySelector('#ck-det-corpo'); if (detQ && c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); } return; }
    const ds = e.target.closest('[data-detst] .chip'); if (ds) { detSt = ds.dataset.v; detTodos = false; return reDet(); }
    if (e.target.closest('[data-dettodos]')) { detTodos = !detTodos; return reDet(); }
    const ir = e.target.closest('[data-ir]'); if (ir) { if (ir.dataset.filtro) { filtro = ir.dataset.filtro; verTodos = false; } if (ir.dataset.nivel) { varNivel = ir.dataset.nivel; verTodos = false; } return irPara(ir.dataset.ir); }
    const par = e.target.closest('[data-par]'); if (par) { if (!par.closest('.ck-drawer')) pilha.length = 0; pilha.push({ it: +par.dataset.par }); return drawerRender(); }
    const gr = e.target.closest('[data-grupo]'); if (gr) { if (!gr.closest('.ck-drawer')) pilha.length = 0; pilha.push({ gr: gr.dataset.grupo }); return drawerRender(); }
    const ec = e.target.closest('[data-estcat] .chip'); if (ec) { estCat = ec.dataset.v; return render(); }
    const vn = e.target.closest('[data-vs-abre]');
    if (vn) { const k = vn.dataset.vsAbre; selAberto = selAberto === k ? '' : k; if (varNivel !== k) { varNivel = k; verTodos = false; return render(); } return reVsel(); }
    const vm = e.target.closest('[data-vs-marcar], [data-vs-limpar]');
    if (vm) {
      const pop = vm.closest('.vs-pop'), marcar = vm.hasAttribute('data-vs-marcar');
      pop.querySelectorAll('.vs-lista label').forEach(l => { if (marcar && l.hidden) return; const cb = l.querySelector('input'); cb.checked = marcar; SEL[selAberto][marcar ? 'add' : 'delete'](cb.dataset.vs); });
      return vsMudou();
    }
    const fc = e.target.closest('[data-filtro] .chip'); if (fc) { filtro = fc.dataset.v; verTodos = false; return render(); }
    if (e.target.closest('[data-vertodos]')) { verTodos = !verTodos; return reCorpo(); }
  }

  /* ── API: seletor de visão e Atualizar ── */
  // Atualizar: confere as fotografias vigentes e recalcula os meses ao vivo
  // (mantém só os meses congelados cuja versão não mudou).
  async function atualizar() {
    montar();
    if (!root) return;
    gen++; PROM.clear(); SPC.clear(); RSD = null;
    status('Conferindo as fotografias…', true);
    try { await carregarMetas(); } catch (err) { console.warn('[Cockpit] Não foi possível conferir as fotografias:', err); }
    [...MES.values()].forEach(m => {
      const vig = metasFz && metasFz.get(mKey(m.mi));
      const manter = m.origem === 'fotografia' && isPeriodoFechado(mAno(m.mi), mMes(m.mi) + 1) && (!metasFz || (vig && m.meta && vig.id === m.meta.id));
      if (!manter) { ARR.forEach(it => it.s.delete(m.mi)); MES.delete(m.mi); }
    });
    SPC.clear();
    if (!carregou || !disp(P.b)) periodoDaClassica();  // 1ª carga (ou mês reaberto): o mês da Clássica, ou o último fechado antes dele
    carregou = true;
    await mudou();
  }
  function setVisao(v, opts = {}) {
    const pg = document.getElementById('page-dashboard'); if (!pg) return;
    const ck = v === 'cockpit';
    pg.classList.toggle('ck-on', ck);
    document.getElementById('dg-visao-btn-classica')?.classList.toggle('active', !ck);
    document.getElementById('dg-visao-btn-cockpit')?.classList.toggle('active', ck);
    if (!opts.boot) { try { localStorage.setItem('dg.visao', ck ? 'cockpit' : 'classica'); } catch (e) { /* sem storage */ } }
    if (!ck) { fecharGaveta(); if (root && !$('#ck-per-pop').hidden) abrePer(false); return; }
    montar();
    // Na carga da página o estado ainda não chegou do banco: espera o Atualizar.
    if (!opts.boot && !carregou) atualizar();
  }
  /* ── API: Saúde por categoria (modal de categoria do Analítico, mural-painel.js) ──
     Mesma conta do "Variação de inventário a inventário" (agg + saudeCentrais com
     os itens filtrados), só com os itens das categorias pedidas. Os meses/semanas
     carregados ficam no cache do Cockpit (MES), como se o Cockpit os tivesse aberto.
     ponytail: mês ao vivo já carregado não se recalcula aqui (igual ao Cockpit,
     que só recalcula no Atualizar). */
  const CAT_META_MESES = 4; // meta = média dos 4 últimos meses fechados, arredondada para cima
  async function catPontos(cats, lista, onProg) {
    if (!metasFz) { try { await carregarMetas(); } catch (err) { console.warn('[Cockpit] fotografias:', err); } }
    const ok = lista.filter(disp);
    for (let k = 0; k < ok.length; k++) { if (!MES.has(ok[k])) { onProg?.(k + 1, ok.length, mRot(ok[k])); await pausa(); await carregar(ok[k]); } }
    const its = ARR.filter(it => cats.includes(it.cat));
    return ok.filter(mi => MES.has(mi)).map(mi => {
      const P = { a: mi, b: mi }, g = agg(its, P), c = saudeCentrais(P, its);
      return { mi, comp: mKey(mi), rot: mCurto(mi), rotL: mRot(mi), fech: !ehSem(mi) && fechado(mi), sm: g.saude, sc: c.score, diff: g.diff, rs: g.rs, n: g.nItens, fora: g.fora, nc: NIVS.reduce((s, l) => s + c.cnt[l], 0), ncFora: c.cnt.atencao + c.cnt.urgente + c.cnt.critico };
    });
  }
  window.ckCat = {
    // gr 'mes' | 'sem'; n pontos terminando no mês atual / última semana com terça.
    async serie(cats, gr, n, onProg) { const b = gr === 'sem' ? ultSem() : hojeMi(), l = []; for (let i = b - n + 1; i <= b; i++) l.push(i); return catPontos(cats, l, onProg); },
    // Meta do mês seguinte ao último fechado (fecha um mês → meta do próximo).
    async meta(cats, onProg) {
      const uf = ultFech(); if (uf == null) return null;
      const l = []; for (let mi = uf - CAT_META_MESES + 1; mi <= uf; mi++) if (fechado(mi)) l.push(mi);
      const s = await catPontos(cats, l, onProg); if (!s.length) return null;
      const med = k => Math.ceil(soma(s, x => x[k]) / s.length);
      return { sm: med('sm'), sc: med('sc'), alvo: mRot(uf + 1), base: s.map(x => x.rot).join(', '), pts: s };
    },
  };
  window.dgSetVisao = setVisao;
  window.ckAtualizar = atualizar;
  window.ckAtivo = ativo;
  // Só leitura, para conferir números pelo console (F12) e no teste headless.
  window._ckDebug = { ARR, MES, agg, saudeCentrais, semJCount, miDe, periodo: () => ({ P, C }), abrir: gr => { pilha.length = 0; pilha.push(typeof gr === 'number' ? { it: gr } : { gr }); drawerRender(); }, aba: id => irPara(id) };
  try { if (localStorage.getItem('dg.visao') === 'cockpit') setVisao('cockpit', { boot: true }); } catch (e) { /* sem storage */ }
})();
