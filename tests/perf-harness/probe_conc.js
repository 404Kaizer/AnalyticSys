// Teste de integridade: duas gravações completas (persistStateNow) sobrepostas,
// a 1ª com um retrato ANTIGO do SAP e a 2ª com o atual. Depois relê o IndexedDB
// e compara com a memória. Usa o persist.js real, sem alterações.
(function () {
  const H = window.__H;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let seq = 0;
  const novo = () => ({ id: 'c' + (++seq), movimento: '261', peso: -100 - seq % 997, material: 'MATERIAL 001', central: 'CENTRAL 01',
    dtLanc: '10/11/2026', dtDoc: '10/11/2026', documento: String(4900000000 + seq), usuario: 'USR', deposito: 'D001', um: 'KG',
    valorTotal: 1, custoUnit: 1, importId: 'imp_SAP_c', materialOriginal: 'MAT ORIGINAL 001', centralOriginal: 'C001', createdAt: 1 });

  async function lerDisco() {
    const db = await openDb();
    const sap = await loadSapChunks(db);
    const meta = await idbGet(db, SAP_META_KEY);
    const app = await idbGet(db, IDB_STATE_KEY);
    return { sap: sap || [], meta, app };
  }
  function comparar(disco) {
    const mem = new Set(state.sap.map(r => r.id));
    const dsk = disco.sap.map(r => r.id);
    const dskSet = new Set(dsk);
    let faltam = 0, sobram = 0;
    for (const id of mem) if (!dskSet.has(id)) faltam++;
    for (const id of dskSet) if (!mem.has(id)) sobram++;
    return { memoria: state.sap.length, disco: dsk.length, duplicadosNoDisco: dsk.length - dskSet.size, faltamNoDisco: faltam, sobramNoDisco: sobram,
      metaTotalRecords: disco.meta && disco.meta.totalRecords, saidasMem: state.saidas.length, saidasDisco: (disco.app && disco.app.saidas || []).length };
  }

  async function cenario(nome, base, mudar, atrasoMs) {
    state.sap = Array.from({ length: base }, novo);
    state.saidas = Array.from({ length: 20000 }, (_, i) => ({ id: 's' + i, central: 'CENTRAL 01', material: 'MATERIAL 001', peso: i, dtEmissao: '10/11/2026', os: String(i) }));
    await persistStateNow();                       // estado inicial limpo no disco
    const p1 = persistStateNow();                  // gravação A: retrato atual
    await sleep(atrasoMs);                         // A já montou o retrato e está gravando
    mudar();                                       // dado muda (importação/exclusão)
    const p2 = persistStateNow();                  // gravação B: chamada direta, fora da trava
    const r = await Promise.allSettled([p1, p2]);
    const res = { cenario: nome, atrasoMs, base, ...comparar(await lerDisco()), status: r.map(x => x.status + ':' + x.value) };
    res.integro = res.faltamNoDisco === 0 && res.sobramNoDisco === 0 && res.duplicadosNoDisco === 0 && res.saidasMem === res.saidasDisco;
    H.out('CONC', res);
    return res;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await sleep(800);
    try { localStorage.clear(); } catch (_) {}
    stateHydrated = true;
    const base = Number(new URLSearchParams(location.search).get('base') || 100000);
    const resumo = { total: 0, corrompidos: 0 };
    for (const atraso of [5, 30, 120, 400]) {
      for (let k = 0; k < 3; k++) {
        for (const [nome, mudar] of [
          ['cresce', () => { for (let i = 0; i < 35000; i++) state.sap.push(novo()); state.saidas.push({ id: 'snovo' + k, peso: 1 }); }],
          ['encolhe', () => { state.sap = state.sap.slice(0, state.sap.length - 45000); state.saidas = state.saidas.slice(0, 15000); }],
        ]) {
          const r = await cenario(nome, base, mudar, atraso);
          resumo.total++; if (!r.integro) resumo.corrompidos++;
        }
      }
    }
    H.out('CONC_RESUMO', resumo);
    H.out('FIM', {});
  });
})();
