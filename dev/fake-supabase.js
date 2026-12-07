'use strict';

// ═══════════════════════════════════════════════════════════
// BASE DE TESTE LOCAL — Supabase falso (ver dev/LEIAME.md)
// ═══════════════════════════════════════════════════════════
// O dev/servidor.mjs entrega ESTE arquivo no lugar de js/supabase-client.js.
// Nenhum outro arquivo do app muda: auth.js, persist.js e todos os módulos
// rodam iguais aos de produção. As consultas e o Storage vão pro servidor
// local (dev/motor.mjs), que faz o papel da nuvem. Nada sai da máquina.
//
// Sem login: getSession() devolve uma sessão do perfil escolhido em
// ?perfil=admin|user|insumos (padrão admin; fica lembrado).
// ?reset=1 apaga só o NAVEGADOR (IndexedDB e localStorage): simula um
// dispositivo novo, que baixa tudo da nuvem no boot.
(function () {
  const VER_KEY = 'baseteste_nuvem_versao';
  const PERFIL_KEY = 'baseteste_perfil';
  const APP_DB = 'central_analise_db_v1';     // persist.js (IDB_DB_NAME)
  const API = location.origin + '/dev';

  const params = new URLSearchParams(location.search);
  if (params.get('perfil')) localStorage.setItem(PERFIL_KEY, params.get('perfil'));
  let usuario = null;

  const idbApagar = nome => new Promise(res => {
    const r = indexedDB.deleteDatabase(nome);
    r.onsuccess = r.onerror = () => res();
    r.onblocked = () => { console.warn('[Base teste] IndexedDB em uso por outra aba — feche-a.'); res(); };
  });

  const pronto = (async () => {
    const { versao, usuarios } = await fetch(API + '/versao').then(r => r.json());
    // Reset pedido, ou cache de outra nuvem (regerada): vira dispositivo novo.
    if (params.has('reset') || localStorage.getItem(VER_KEY) !== versao) {
      const perfil = localStorage.getItem(PERFIL_KEY);
      console.info('[Base teste] Dispositivo novo — apagando o cache do navegador.');
      await idbApagar(APP_DB);
      localStorage.clear();
      if (perfil) localStorage.setItem(PERFIL_KEY, perfil);
      localStorage.setItem(VER_KEY, versao);
      if (params.has('reset')) { params.delete('reset'); history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '')); }
    }
    const perfil = localStorage.getItem(PERFIL_KEY) || 'admin';
    usuario = usuarios.find(p => p.role === perfil) || usuarios[0];
    console.info(`[Base teste] Logado como ${usuario.nome_completo} (${usuario.role}). Trocar: ?perfil=admin|user|insumos · Dispositivo novo: ?reset=1`);
  })();

  const postar = q => fetch(API + '/q', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) })
    .then(r => r.json())
    .catch(err => ({ data: null, error: { message: 'Base teste: servidor fora do ar — ' + err.message }, count: null, status: 0 }));

  // ── Consultas (PostgREST): monta a consulta como dado e manda pro servidor
  function consulta(tabela, rpc, args) {
    const q = { tabela, rpc, args, op: 'select', filtros: [], ordem: [], lim: null, rng: null, payload: null, opts: {}, retornar: false, unico: null, count: null, head: false };
    const f = (...filtro) => { q.filtros.push(filtro); return b; };
    const b = {
      select(_cols, o = {}) { if (q.op === 'select') { q.count = o.count || null; q.head = !!o.head; } else q.retornar = true; return b; },
      insert(v, o) { q.op = 'insert'; q.payload = v; q.opts = o || {}; return b; },
      upsert(v, o) { q.op = 'upsert'; q.payload = v; q.opts = o || {}; return b; },
      update(v) { q.op = 'update'; q.payload = v; return b; },
      delete() { q.op = 'delete'; return b; },
      eq: (c, v) => f(c, 'eq', v), neq: (c, v) => f(c, 'neq', v),
      gt: (c, v) => f(c, 'gt', v), gte: (c, v) => f(c, 'gte', v),
      lt: (c, v) => f(c, 'lt', v), lte: (c, v) => f(c, 'lte', v),
      in: (c, v) => f(c, 'in', v), is: (c, v) => f(c, 'is', v),
      like: (c, v) => f(c, 'like', v), ilike: (c, v) => f(c, 'ilike', v),
      contains: (c, v) => f(c, 'contains', v),
      not: (c, op, v) => f(c, 'not', op, v),
      filter: (c, op, v) => f(c, op, v),
      match: obj => { Object.entries(obj).forEach(([c, v]) => f(c, 'eq', v)); return b; },
      or: s => f('or', s),
      order(c, o = {}) { q.ordem.push([c, o.ascending !== false]); return b; },
      limit(n) { q.lim = n; return b; },
      range(a, z) { q.rng = [a, z]; return b; },
      single() { q.unico = 'single'; return b; },
      maybeSingle() { q.unico = 'maybe'; return b; },
      abortSignal() { return b; }, returns() { return b; },
      then(ok, falha) { return pronto.then(() => postar({ ...q, usuario: { id: usuario.id, role: usuario.role } })).then(ok, falha); },
      catch(falha) { return b.then(undefined, falha); },
      finally(fn) { return b.then().finally(fn); },
    };
    return avisarDesconhecido(b, rpc ? `rpc('${rpc}')` : `from('${tabela}')`);
  }

  // Método que o fake não conhece: avisa no console em vez de quebrar.
  function avisarDesconhecido(alvo, onde) {
    const p = new Proxy(alvo, {
      get(t, k) {
        if (k in t || typeof k === 'symbol') return t[k];
        return () => { console.warn(`[Base teste] ${onde}.${String(k)}() não é simulado — ignorado.`); return p; };
      },
    });
    return p;
  }

  // ── Storage: arquivos em dev/.nuvem/<versão>/storage/ no servidor ───────
  function storage(bucket) {
    const url = path => `${API}/storage/${encodeURIComponent(bucket)}/${String(path).split('/').map(encodeURIComponent).join('/')}`;
    const falhou = r => ({ message: `HTTP ${r.status}`, statusCode: String(r.status) });
    return {
      async upload(path, arquivo) {
        const r = await fetch(url(path), { method: 'PUT', body: arquivo });
        return r.ok ? { data: { path, fullPath: `${bucket}/${path}` }, error: null } : { data: null, error: falhou(r) };
      },
      async update(path, arquivo) { return this.upload(path, arquivo); },
      async download(path) {
        const r = await fetch(url(path));
        return r.ok ? { data: await r.blob(), error: null } : { data: null, error: { message: 'Object not found', statusCode: '404' } };
      },
      async remove(paths) {
        await Promise.all([].concat(paths).map(p => fetch(url(p), { method: 'DELETE' })));
        return { data: [].concat(paths).map(name => ({ name })), error: null };
      },
      async copy(de, para) {
        const r = await fetch(url(de));
        if (!r.ok) return { data: null, error: falhou(r) };
        return this.upload(para, await r.blob());
      },
      async list(pasta = '') {
        const caminho = [bucket, ...String(pasta).split('/').filter(Boolean)].map(encodeURIComponent).join('/');
        return { data: await fetch(`${API}/storage-lista/${caminho}`).then(r => r.json()), error: null };
      },
      getPublicUrl: path => ({ data: { publicUrl: url(path) } }),
      async createSignedUrl(path) { return { data: { signedUrl: url(path) }, error: null }; },
      async createSignedUrls(paths) { return { data: paths.map(path => ({ path, signedUrl: url(path), error: null })), error: null }; },
    };
  }

  // ── Realtime: canais aceitam tudo e nunca disparam ────────
  function canal() {
    const c = {
      on() { return c; },
      subscribe(cb) { if (typeof cb === 'function') setTimeout(() => cb('SUBSCRIBED'), 0); return c; },
      unsubscribe: async () => 'ok', send: async () => 'ok', track: async () => 'ok', untrack: async () => 'ok',
      presenceState: () => ({}),
    };
    return avisarDesconhecido(c, 'channel()');
  }

  // ── Auth ──────────────────────────────────────────────────
  const sessao = () => ({
    access_token: 'base-teste', token_type: 'bearer', expires_at: 4102444800,
    user: { id: usuario.id, email: usuario.email, email_confirmed_at: '2026-01-01T00:00:00Z', user_metadata: {} },
  });
  const auth = {
    getSession: async () => { await pronto; return { data: { session: sessao() }, error: null }; },
    getUser: async () => { await pronto; return { data: { user: sessao().user }, error: null }; },
    onAuthStateChange(cb) {
      pronto.then(() => setTimeout(() => cb('INITIAL_SESSION', sessao()), 0));
      return { data: { subscription: { unsubscribe() {} } } };
    },
    signInWithPassword: async () => { await pronto; return { data: { session: sessao(), user: sessao().user }, error: null }; },
    signOut: async () => ({ error: null }),
    updateUser: async () => ({ data: { user: sessao().user }, error: null }),
    resetPasswordForEmail: async () => ({ data: {}, error: null }),
  };

  window.supabaseClient = avisarDesconhecido({
    from: tabela => consulta(tabela),
    rpc: (nome, args) => consulta(null, nome, args),
    auth: avisarDesconhecido(auth, 'auth'),
    storage: { from: storage },
    functions: { invoke: async (nome) => { console.info(`[Base teste] functions.invoke('${nome}') ignorado.`); return { data: null, error: null }; } },
    channel: canal,
    removeChannel: async () => 'ok',
    removeAllChannels: async () => [],
    getChannels: () => [],
  }, 'supabaseClient');
  window.SUPABASE_URL = location.origin + '/supabase-falso';
  window.SUPABASE_PUBLISHABLE_KEY = 'base-teste';
  window.baseTeste = {
    get usuario() { return usuario; },
    resetar: () => { location.search = '?reset=1'; },
    perfil: p => { location.search = '?perfil=' + p; },
  };
})();
