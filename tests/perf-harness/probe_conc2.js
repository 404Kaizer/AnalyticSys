// Teste de integridade da gravação (P3): gravações sobrepostas e mistura de
// persist() agendado com persistStateNow() direto, usando o persist.js real.
// Para cada cenário confere: disco = memória (ids do SAP e Saídas), sap_meta
// coerente com os chunks gravados, quantas gravações completas aconteceram e
// o que cada chamada devolveu.
(function () {
  const H = window.__H;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let seq = 0;
  const novo = () => ({ id: 'c' + (++seq), movimento: '261', peso: -100 - seq % 997, material: 'MATERIAL 001', central: 'CENTRAL 01',
    dtLanc: '10/11/2026', dtDoc: '10/11/2026', documento: String(4900000000 + seq), usuario: 'USR', deposito: 'D001', um: 'KG',
    valorTotal: 1, custoUnit: 1, importId: 'imp_SAP_c', materialOriginal: 'MAT ORIGINAL 001', centralOriginal: 'C001', createdAt: 1 });

  // Conta gravações completas pelo put da chave principal (vale para o código antigo e o novo).
  let gravacoes = 0;
  const _idbPut = window.idbPut;
  window.idbPut = function (db, key, value) { if (key === IDB_STATE_KEY) gravacoes++; return _idbPut.apply(this, arguments); };

  async function quieto() { // espera não haver gravação nova por 2,5 s
    let ultimo = -1;
    for (;;) { await sleep(2500); if (gravacoes === ultimo) return; ultimo = gravacoes; }
  }
  async function conferir() {
    const db = await openDb();
    const meta = await idbGet(db, SAP_META_KEY);
    const sap = await loadSapChunks(db) || [];
    const app = await idbGet(db, IDB_STATE_KEY);
    const mem = new Set(state.sap.map(r => r.id)), dsk = new Set(sap.map(r => r.id));
    let faltam = 0, sobram = 0;
    for (const id of mem) if (!dsk.has(id)) faltam++;
    for (const id of dsk) if (!mem.has(id)) sobram++;
    const saidasOk = (app?.saidas || []).length === state.saidas.length;
    const metaOk = !!meta && meta.totalRecords === state.sap.length && meta.totalChunks === Math.ceil(state.sap.length / SAP_CHUNK_SIZE);
    return { memoria: state.sap.length, disco: sap.length, faltam, sobram, dup: sap.length - dsk.size, saidasOk, metaOk,
      metaTotalRecords: meta?.totalRecords, integro: faltam === 0 && sobram === 0 && sap.length === dsk.size && saidasOk && metaOk };
  }
  async function base(n) {
    state.sap = Array.from({ length: n }, novo);
    state.saidas = Array.from({ length: 20000 }, (_, i) => ({ id: 's' + i, central: 'CENTRAL 01', material: 'MATERIAL 001', peso: i, dtEmissao: '10/11/2026', os: String(i) }));
    await persistStateNow(); await quieto();
    gravacoes = 0;
  }
  const cresce = () => { for (let i = 0; i < 35000; i++) state.sap.push(novo()); state.saidas.push({ id: 'snovo' + seq, peso: 1 }); };
  const encolhe = () => { state.sap = state.sap.slice(0, state.sap.length - 45000); state.saidas = state.saidas.slice(0, 15000); };

  const cenarios = {
    // A: duas gravações diretas sobrepostas; a 1ª com o retrato antigo.
    async A(mudar, atraso) {
      const p1 = persistStateNow(); await sleep(atraso); mudar(); const p2 = persistStateNow();
      const r = await Promise.allSettled([p1, p2]); await quieto();
      return r.map(x => x.status === 'fulfilled' ? x.value : 'erro');
    },
    // B: persist() agendado já gravando + gravação direta no meio.
    async B(mudar) {
      persist(); await sleep(1700); mudar(); const r = await persistStateNow().catch(() => 'erro'); await quieto();
      return [r];
    },
    // C: gravação direta com um persist() ainda no aguardo (debounce).
    async C(mudar) {
      mudar(); persist(); await sleep(100); const r = await persistStateNow().catch(() => 'erro'); await quieto();
      return [r];
    },
    // D: três gravações diretas chegando durante uma em andamento.
    async D(mudar) {
      const p1 = persistStateNow(); await sleep(30); mudar();
      const ps = [persistStateNow(), persistStateNow({ semSap: true }), persistStateNow()];
      const r = await Promise.allSettled([p1, ...ps]); await quieto();
      return r.map(x => x.status === 'fulfilled' ? x.value : 'erro');
    },
  };

  document.addEventListener('DOMContentLoaded', async () => {
    await sleep(800);
    try { localStorage.clear(); } catch (_) {}
    stateHydrated = true;
    const n = Number(new URLSearchParams(location.search).get('base') || 100000);
    const resumo = {};
    const rodar = async (nome, fn, mudarNome, mudar, extra) => {
      await base(n);
      const resultados = await fn(mudar, extra);
      const c = await conferir();
      const k = nome + '_' + mudarNome;
      resumo[k] = resumo[k] || { total: 0, integros: 0, gravacoes: [], resultados: [] };
      resumo[k].total++; if (c.integro) resumo[k].integros++;
      resumo[k].gravacoes.push(gravacoes); resumo[k].resultados.push(resultados.join(','));
      H.out('CONC2', { cenario: k, extra, gravacoes, resultados, ...c });
    };
    for (const atraso of [5, 30, 120, 400]) for (const [mn, m] of [['cresce', cresce], ['encolhe', encolhe]]) await rodar('A', cenarios.A, mn, m, atraso);
    for (const [mn, m] of [['cresce', cresce], ['encolhe', encolhe]]) for (let k = 0; k < 2; k++) {
      await rodar('B', cenarios.B, mn, m); await rodar('C', cenarios.C, mn, m); await rodar('D', cenarios.D, mn, m);
    }
    H.out('CONC2_RESUMO', resumo);
    H.out('FIM', {});
  });
})();
