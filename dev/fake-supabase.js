'use strict';

// ═══════════════════════════════════════════════════════════
// BASE DE TESTE LOCAL — Supabase falso (ver dev/LEIAME.md)
// ═══════════════════════════════════════════════════════════
// O dev/servidor.mjs entrega ESTE arquivo no lugar de js/supabase-client.js.
// Nenhum outro arquivo do app muda: auth.js, persist.js e todos os módulos
// rodam iguais aos de produção, só que conversando com tabelas em memória
// (salvas no localStorage) em vez do Supabase. Nada sai da máquina.
//
// Sem login: getSession() devolve uma sessão do perfil escolhido em
// ?perfil=admin|user|insumos (padrão admin; fica lembrado).
// Reset: ?reset=1 apaga tudo (IndexedDB, localStorage, arquivos) e
// recarrega a base mock original.
//
// ponytail: sem RLS de verdade — só esconde linhas de outro dono para quem
// não é ADM (exceto TABELAS_GLOBAIS); sem SQL, triggers, Realtime entre abas
// nem trava de mês fechado no banco. Testar isso exige o Supabase real.
(function () {
  const TAB_KEY = 'baseteste_tabelas_v1';
  const VER_KEY = 'baseteste_seed_versao';
  const PERFIL_KEY = 'baseteste_perfil';
  const APP_DB = 'central_analise_db_v1';     // persist.js (IDB_DB_NAME)
  const ARQ_DB = 'baseteste_storage_v1';      // arquivos do Storage falso
  const TABELAS_GLOBAIS = new Set(['profiles', 'periodo_fechamentos', 'periodo_fechamento_log', 'custos_sap',
    'mensagens', 'admin_alerts', 'base_pacotes', 'solicitacoes', 'solicitacao_fornecedores', 'record_integrations']);

  const params = new URLSearchParams(location.search);
  if (params.get('perfil')) localStorage.setItem(PERFIL_KEY, params.get('perfil'));

  let tabelas = {};
  let usuario = null;
  const salvar = () => {
    try { localStorage.setItem(TAB_KEY, JSON.stringify(tabelas)); }
    catch (e) { console.error('[Base teste] localStorage cheio — tabelas não salvas.', e); }
  };

  // ── IndexedDB ─────────────────────────────────────────────
  const idbApagar = nome => new Promise(res => {
    const r = indexedDB.deleteDatabase(nome);
    r.onsuccess = r.onerror = () => res();
    r.onblocked = () => { console.warn('[Base teste] IndexedDB em uso por outra aba — feche-a.'); res(); };
  });
  const idbAbrir = nome => new Promise((res, rej) => {
    const r = indexedDB.open(nome, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv', { keyPath: 'key' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const idbOp = async (nome, modo, fn) => {
    const db = await idbAbrir(nome);
    return new Promise((res, rej) => {
      const tx = db.transaction('kv', modo);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); res(req?.result); };
      tx.onerror = () => { db.close(); rej(tx.error); };
    });
  };

  // Grava o volume importado no MESMO formato do persist.js: snapshot em
  // 'appState' e o SAP em chunks de 10 mil (sap_chunk_N + sap_meta).
  async function gravarEstado(estado) {
    const { sap, ...resto } = estado;
    const agora = Date.now();
    const CH = 10000, total = Math.ceil(sap.length / CH);
    await idbOp(APP_DB, 'readwrite', s => {
      s.put({ key: 'appState', value: { ...resto, sap: [] }, updatedAt: agora, version: 5 });
      for (let i = 0; i < total; i++) s.put({ key: 'sap_chunk_' + i, value: sap.slice(i * CH, (i + 1) * CH), updatedAt: agora, version: 5 });
      s.put({ key: 'sap_meta', value: { totalChunks: total, totalRecords: sap.length, savedAt: agora }, updatedAt: agora, version: 5 });
    });
  }

  const pronto = (async () => {
    const versao = await fetch('/dev/seed-versao').then(r => r.text());
    if (params.has('reset') || localStorage.getItem(VER_KEY) !== versao) {
      const perfil = localStorage.getItem(PERFIL_KEY);
      console.info('[Base teste] Carregando base mock', versao);
      const seed = await fetch('/dev/seed.json').then(r => r.json());
      await Promise.all([idbApagar(APP_DB), idbApagar(ARQ_DB)]);
      localStorage.clear();
      if (perfil) localStorage.setItem(PERFIL_KEY, perfil);
      tabelas = seed.tabelas;
      salvar();
      await gravarEstado(seed.estado);
      localStorage.setItem(VER_KEY, versao);
      if (params.has('reset')) { params.delete('reset'); history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '')); }
    } else {
      tabelas = JSON.parse(localStorage.getItem(TAB_KEY) || '{}');
    }
    const perfil = localStorage.getItem(PERFIL_KEY) || 'admin';
    usuario = (tabelas.profiles || []).find(p => p.role === perfil) || tabelas.profiles?.[0];
    console.info(`[Base teste] Logado como ${usuario?.nome_completo} (${usuario?.role}). Trocar: ?perfil=admin|user|insumos · Resetar: ?reset=1`);
  })();

  // ── Consultas (PostgREST) ─────────────────────────────────
  const uuid = () => crypto.randomUUID();
  const cmp = (a, b) => (a == null) - (b == null) || (a < b ? -1 : a > b ? 1 : 0);
  const comoRegex = p => new RegExp('^' + String(p).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$');
  const OPS = {
    eq: (v, x) => String(v) === String(x), neq: (v, x) => String(v) !== String(x),
    gt: (v, x) => cmp(v, x) > 0, gte: (v, x) => cmp(v, x) >= 0, lt: (v, x) => cmp(v, x) < 0, lte: (v, x) => cmp(v, x) <= 0,
    in: (v, x) => (Array.isArray(x) ? x : String(x).replace(/^\(|\)$/g, '').split(',')).map(String).includes(String(v)),
    is: (v, x) => (x === null || x === 'null') ? v == null : v === (x === 'true' || x === true),
    like: (v, x) => comoRegex(x).test(String(v ?? '')), ilike: (v, x) => new RegExp(comoRegex(x).source, 'i').test(String(v ?? '')),
    contains: (v, x) => Array.isArray(v) ? [].concat(x).every(i => v.includes(i)) : Object.entries(x || {}).every(([k, y]) => v?.[k] === y),
  };
  OPS.cs = OPS.contains;
  // Separa por vírgula fora de parênteses: 'a.eq.1,and(b.eq.2,c.eq.3)'.
  const partes = s => { const out = []; let n = 0, ini = 0; s = String(s);
    for (let i = 0; i <= s.length; i++) {
      if (s[i] === '(') n++; else if (s[i] === ')') n--;
      else if ((s[i] === ',' && !n) || i === s.length) { out.push(s.slice(ini, i)); ini = i + 1; }
    }
    return out.filter(Boolean);
  };
  const operador = op => OPS[op] || ((v, x) => { console.warn(`[Base teste] operador '${op}' não é simulado.`); return true; });
  // .or('a.eq.1,b.is.null,and(c.eq.2,d.eq.3)') — in.(x,y) com vírgula interna não é suportado.
  const parseOr = s => partes(s).map(t => {
    const grupo = t.match(/^(and|or)\((.*)\)$/);
    if (grupo) { const fs = parseOr(grupo[2]); return grupo[1] === 'and' ? r => fs.every(f => f(r)) : r => fs.some(f => f(r)); }
    const [col, op, ...resto] = t.split('.');
    return op === 'not' ? r => !operador(resto[0])(r[col], resto.slice(1).join('.')) : r => operador(op)(r[col], resto.join('.'));
  });

  // fonte: rpc — os filtros/ordem/range rodam sobre o array que ela devolve.
  function consulta(nome, fonte) {
    const q = { op: 'select', filtros: [], ordem: [], lim: null, rng: null, payload: null, opts: {}, retornar: false, unico: null, count: null, head: false };
    const filtro = f => { q.filtros.push(f); return b; };
    const b = {
      select(_cols, o = {}) { if (q.op === 'select') { q.count = o.count || null; q.head = !!o.head; } else q.retornar = true; return b; },
      insert(v, o) { q.op = 'insert'; q.payload = v; q.opts = o || {}; return b; },
      upsert(v, o) { q.op = 'upsert'; q.payload = v; q.opts = o || {}; return b; },
      update(v) { q.op = 'update'; q.payload = v; return b; },
      delete() { q.op = 'delete'; return b; },
      eq: (c, v) => filtro(r => OPS.eq(r[c], v)), neq: (c, v) => filtro(r => OPS.neq(r[c], v)),
      gt: (c, v) => filtro(r => OPS.gt(r[c], v)), gte: (c, v) => filtro(r => OPS.gte(r[c], v)),
      lt: (c, v) => filtro(r => OPS.lt(r[c], v)), lte: (c, v) => filtro(r => OPS.lte(r[c], v)),
      in: (c, v) => filtro(r => OPS.in(r[c], v)), is: (c, v) => filtro(r => OPS.is(r[c], v)),
      like: (c, v) => filtro(r => OPS.like(r[c], v)), ilike: (c, v) => filtro(r => OPS.ilike(r[c], v)),
      contains: (c, v) => filtro(r => OPS.contains(r[c], v)),
      not: (c, op, v) => filtro(r => !OPS[op](r[c], v)),
      filter: (c, op, v) => filtro(r => OPS[op](r[c], v)),
      match: obj => filtro(r => Object.entries(obj).every(([c, v]) => OPS.eq(r[c], v))),
      or: s => { const fs = parseOr(s); return filtro(r => fs.some(f => f(r))); },
      order(c, o = {}) { q.ordem.push([c, o.ascending !== false]); return b; },
      limit(n) { q.lim = n; return b; },
      range(a, z) { q.rng = [a, z]; return b; },
      single() { q.unico = 'single'; return b; },
      maybeSingle() { q.unico = 'maybe'; return b; },
      abortSignal() { return b; }, returns() { return b; },
      then(ok, falha) {
        const exec = fonte ? () => Promise.resolve(fonte()).then(d => Array.isArray(d) ? selecionar(d, q, () => true) : { data: d, error: null })
          : () => executar(nome, q);
        return pronto.then(exec).then(ok, falha);
      },
      catch(falha) { return b.then(undefined, falha); },
      finally(fn) { return b.then().finally(fn); },
    };
    return avisarDesconhecido(b, `from('${nome}')`);
  }

  function visivel(nome, r) {
    return usuario?.role === 'admin' || TABELAS_GLOBAIS.has(nome) || r.user_id == null || r.user_id === usuario?.id;
  }

  function executar(nome, q) {
    const linhas = tabelas[nome] || (tabelas[nome] = []);
    const passa = r => visivel(nome, r) && q.filtros.every(f => f(r));
    let data = null;

    if (q.op === 'select') return selecionar(linhas, q, r => visivel(nome, r));

    const novo = r => ({ id: uuid(), created_at: new Date().toISOString(), user_id: usuario?.id, ...r });
    if (q.op === 'insert') {
      data = [].concat(q.payload).map(novo);
      linhas.push(...data);
    } else if (q.op === 'upsert') {
      const chaves = (q.opts.onConflict || 'id').split(',').map(s => s.trim());
      data = [].concat(q.payload).map(p => {
        const r = novo(p);
        const existente = linhas.find(l => chaves.every(k => String(l[k]) === String(r[k])));
        if (!existente) { linhas.push(r); return r; }
        if (!q.opts.ignoreDuplicates) Object.assign(existente, p);
        return existente;
      });
    } else if (q.op === 'update') {
      data = linhas.filter(passa);
      data.forEach(r => Object.assign(r, q.payload));
    } else if (q.op === 'delete') {
      data = linhas.filter(passa);
      tabelas[nome] = linhas.filter(r => !data.includes(r));
    }
    salvar();
    return fechar(q, q.retornar ? data.map(r => ({ ...r })) : null, data.length);
  }

  function selecionar(linhas, q, ver) {
    let data = linhas.filter(r => ver(r) && q.filtros.every(f => f(r)));
    for (const [c, asc] of [...q.ordem].reverse()) data.sort((a, z) => (asc ? 1 : -1) * cmp(a[c], z[c]));
    const count = data.length;
    if (q.rng) data = data.slice(q.rng[0], q.rng[1] + 1);
    if (q.lim != null) data = data.slice(0, q.lim);
    data = data.map(r => ({ ...r }));
    return fechar(q, q.head ? null : data, count);
  }

  function fechar(q, data, count) {
    if (q.unico && Array.isArray(data)) {
      if (data.length > 1 || (q.unico === 'single' && data.length === 0)) {
        return { data: null, error: { code: 'PGRST116', message: `JSON object requested, ${data.length} rows returned` }, count, status: 406 };
      }
      data = data[0] ?? null;
    }
    return { data, error: null, count: q.count ? count : null, status: 200 };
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

  // ── RPCs usadas pelo app ──────────────────────────────────
  const RPC = {
    usuarios_presenca: () => tabelas.profiles,
    admin_list_auth_users: () => tabelas.profiles.map(p => ({ ...p, last_sign_in_at: null, banned_until: null })),
    mensagens_nao_lidas: () => [],
  };
  // Encadeável como no supabase-js: rpc('x').select().range(0, 999).
  function rpc(nome, args) {
    return consulta(`rpc:${nome}`, () => {
      const adm = tabelas.profiles.find(p => p.role === 'admin');
      if (nome.startsWith('padrao_adm_')) return (tabelas[nome.slice(11)] || []).filter(r => r.user_id === adm.id);   // insumos espelha o cadastro do ADM
      if (RPC[nome]) return RPC[nome](args);
      console.info(`[Base teste] rpc('${nome}') sem simulação — devolvendo [].`);
      return [];
    });
  }

  // ── Storage (arquivos em IndexedDB próprio) ───────────────
  function storage(bucket) {
    const k = p => bucket + '/' + p;
    return {
      async upload(path, arquivo, o = {}) {
        await idbOp(ARQ_DB, 'readwrite', s => s.put({ key: k(path), value: arquivo }));
        return { data: { path, fullPath: k(path) }, error: null };
      },
      async update(path, arquivo) { return this.upload(path, arquivo); },
      async download(path) {
        const r = await idbOp(ARQ_DB, 'readonly', s => s.get(k(path)));
        if (!r) return { data: null, error: { message: 'Object not found', statusCode: '404' } };
        return { data: r.value instanceof Blob ? r.value : new Blob([r.value]), error: null };
      },
      async remove(paths) {
        await idbOp(ARQ_DB, 'readwrite', s => [].concat(paths).forEach(p => s.delete(k(p))));
        return { data: [].concat(paths).map(name => ({ name })), error: null };
      },
      async list(pasta = '') {
        const chaves = await idbOp(ARQ_DB, 'readonly', s => s.getAllKeys());
        const pre = k(pasta ? pasta.replace(/\/$/, '') + '/' : '');
        const nomes = new Set((chaves || []).filter(c => c.startsWith(pre)).map(c => c.slice(pre.length).split('/')[0]));
        return { data: [...nomes].map(name => ({ name, id: name, metadata: {} })), error: null };
      },
      getPublicUrl: path => ({ data: { publicUrl: `${location.origin}/dev/storage/${k(path)}` } }),
      async createSignedUrls(paths) { return { data: paths.map(path => ({ path, signedUrl: null, error: 'não simulado' })), error: null }; },
      async createSignedUrl(path) { return { data: { signedUrl: null }, error: { message: 'não simulado' } }; },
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
    from: consulta,
    rpc,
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
    get tabelas() { return tabelas; },
    get usuario() { return usuario; },
    resetar: () => { location.search = '?reset=1'; },
    perfil: p => { location.search = '?perfil=' + p; },
  };
})();
