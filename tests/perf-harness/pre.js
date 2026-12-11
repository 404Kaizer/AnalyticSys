// Roda antes de qualquer script do sistema. Modo pelo hash: #populate | #boot.
(function () {
  const MODE = (location.hash || '#boot').slice(1);
  const P = new URLSearchParams(location.search);
  const H = window.__H = {
    mode: MODE, scale: Number(P.get('scale') || 1), run: P.get('run') || '0',
    gaps: [], peakHeap: 0, calls: {}, steps: [], erros: 0
  };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  window.currentUser = { id: 'harness-user', email: 'harness@local.test', role: 'admin', nome: 'Harness' };
  window.AuthGate = {
    ensureSession: async () => (MODE === 'boot' || MODE === 'perfil' || MODE === 'equiv' || MODE === 'rxmeses' || MODE === 'rxmodal' || MODE === 'rxmodalui' || MODE === 'erros' || MODE === 'bootonly' ? { user: window.currentUser } : null),
    signOut: async () => {}, getCurrentUser: () => window.currentUser, validarSenha: () => true
  };
  H.out = (tag, obj) => console.log('RESULTADO>>' + tag + '>>' + encodeURIComponent(JSON.stringify(obj)));
  // Batimento de 50 ms: o atraso além dos 50 ms é tempo de tela presa.
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const gap = now - last - 50;
    last = now;
    if (gap > 30) H.gaps.push([Math.round(now), Math.round(gap)]);
    const m = performance.memory ? performance.memory.usedJSHeapSize : 0;
    if (m > H.peakHeap) H.peakHeap = m;
  }, 50);
  window.addEventListener('error', e => { H.erros++; if (H.erros <= 30) H.out('ERRO', { msg: String(e.message), src: String(e.filename).split('/').pop(), line: e.lineno }); });
  window.addEventListener('unhandledrejection', e => { H.erros++; if (H.erros <= 30) H.out('ERRO', { msg: String(e.reason && (e.reason.stack || e.reason)).slice(0, 400) }); });
  H.out('INICIO', { mode: MODE, scale: H.scale, run: H.run, ua: navigator.userAgent, cpus: navigator.hardwareConcurrency, vis: document.visibilityState });
})();
