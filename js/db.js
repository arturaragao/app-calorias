// db.js — armazenamento: IndexedDB com fallback para localStorage e migração de esquema.
// API mínima: get/put/del/getAll por "store". As stores já existem para as próximas etapas.

export const SCHEMA_VERSION = 4;
const DB_NOME = 'app-calorias';
const DB_VERSION = 4;
export const STORES = ['kv', 'diary', 'customFoods', 'recipes', 'weights', 'water', 'circumferences', 'skinfolds', 'photos', 'workouts', 'routines', 'pantry', 'evaluations'];
// Stores só deste aparelho (fila de saída e metadados da sincronização): nunca entram em backup nem no sync.
export const STORES_LOCAIS = ['outbox', 'syncMeta'];
const TODAS = [...STORES, ...STORES_LOCAIS];
// Chaves de kv que NÃO sincronizam (estado só deste aparelho). `treinoAtivo` sincroniza de propósito.
export const KV_LOCAIS = ['meta', 'syncMeta', 'drive', 'fileId', 'driveToken', 'driveFalhouEm', 'dietaWorkerSessao', 'dietaWorkerUrl', 'dietaAparelho', 'dietaAuth', 'escalaFonte', 'dicasVistas', 'tema', 'vibrar'];
/** Esta (store, chave) entra na sincronização? Fotos, stores locais e chaves locais de kv ficam fora. */
export const sincronizavel = (store, chave) => STORES.includes(store) && store !== 'photos' && !(store === 'kv' && KV_LOCAIS.includes(chave));

// ---------- Migração (pura, testável) ----------
// Cada função recebe o "estado" { kv: {chave: valor}, ... } e devolve o estado na versão seguinte.
export const MIGRACOES = {
  // 0 -> 1: estado inicial; garante meta.schemaVersion.
  1: (estado) => ({ ...estado, kv: { ...(estado.kv || {}), meta: { ...(estado.kv?.meta || {}), schemaVersion: 1 } } }),
  // 1 -> 2: adiciona stores de treino e equipamentos de casa padrão no config (sem mexer nos dados existentes).
  2: (estado) => {
    const kv = { ...(estado.kv || {}) };
    const cfg = { ...(kv.config || {}) };
    if (!Array.isArray(cfg.equipamentosCasa)) {
      cfg.equipamentosCasa = ['barra_olimpica', 'rack_agachamento', 'banco', 'halteres', 'barra_fixa', 'peso_corporal'];
    }
    kv.config = cfg;
    kv.meta = { ...(kv.meta || {}), schemaVersion: 2 };
    return { ...estado, kv };
  },
  // 2 -> 3: adiciona stores pantry (despensa) e evaluations (avaliações musculares), porções aprendidas e projeto integrado.
  3: (estado) => {
    const kv = { ...(estado.kv || {}) };
    const cfg = { ...(kv.config || {}) };
    if (cfg.projeto === undefined) cfg.projeto = null;
    if (!cfg.porcoesAprendidas || typeof cfg.porcoesAprendidas !== 'object') cfg.porcoesAprendidas = {};
    if (!cfg.ponteIA || typeof cfg.ponteIA !== 'object') cfg.ponteIA = { url: '', modo: 'auto' };
    kv.config = cfg;
    kv.meta = { ...(kv.meta || {}), schemaVersion: 3 };
    return { ...estado, kv };
  },
  // 3 -> 4: stores locais outbox e syncMeta (criadas ao abrir o banco); não mexe nos dados.
  4: (estado) => ({ ...estado, kv: { ...(estado.kv || {}), meta: { ...(estado.kv?.meta || {}), schemaVersion: 4 } } }),
};

export function migrar(estado, de, ate = SCHEMA_VERSION) {
  let e = estado;
  for (let v = de + 1; v <= ate; v++) {
    if (!MIGRACOES[v]) throw new Error(`Migração ausente para a versão ${v}`);
    e = MIGRACOES[v](e);
  }
  return e;
}

// ---------- Backend IndexedDB ----------

function abrirIDB() {
  return new Promise((ok, erro) => {
    let finalizado = false;
    const timer = setTimeout(() => {
      if (!finalizado) { finalizado = true; erro(new Error('Tempo esgotado ao abrir IndexedDB')); }
    }, 3500);
    const req = indexedDB.open(DB_NOME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of TODAS) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => {
      if (finalizado) { try { req.result.close(); } catch {} return; }
      finalizado = true; clearTimeout(timer);
      req.result.onversionchange = () => { try { req.result.close(); } catch {} };
      ok(req.result);
    };
    req.onerror = () => {
      if (finalizado) return;
      finalizado = true; clearTimeout(timer);
      erro(req.error);
    };
    req.onblocked = () => {
      if (finalizado) return;
      finalizado = true; clearTimeout(timer);
      const e = new Error('Banco bloqueado por outra aba');
      e.bloqueado = true;
      erro(e);
    };
  });
}

function idbBackend(db) {
  const allCache = new Map();
  const tx = (store, modo, fn) => new Promise((ok, erro) => {
    const t = db.transaction(store, modo);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => ok(r?.result);
    t.onerror = () => erro(t.error);
    t.onabort = () => erro(t.error || new Error('Transação abortada'));
  });
  return {
    tipo: 'indexeddb',
    get: (s, k) => tx(s, 'readonly', (o) => o.get(k)),
    put: (s, k, v) => tx(s, 'readwrite', (o) => o.put(v, k)).then(() => { allCache.delete(s); return v; }),
    del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)).then(() => { allCache.delete(s); }),
    replaceStore: (s, entries) => tx(s, 'readwrite', (o) => {
      o.clear();
      for (const [k, v] of entries) o.put(v, k);
    }).then(() => { allCache.delete(s); }),
    async getAll(s) {
      if (s !== 'photos' && allCache.has(s)) return allCache.get(s);
      const [keys, vals] = await Promise.all([tx(s, 'readonly', (o) => o.getAllKeys()), tx(s, 'readonly', (o) => o.getAll())]);
      const out = keys.map((k, i) => [k, vals[i]]);
      if (s !== 'photos') allCache.set(s, out);
      return out;
    },
  };
}

// ---------- Backend localStorage (fallback para o essencial) ----------

function lsBackend() {
  const chave = (s) => `${DB_NOME}:${s}`;
  const ler = (s) => { try { return JSON.parse(localStorage.getItem(chave(s)) || '{}'); } catch { return {}; } };
  const gravar = (s, o) => localStorage.setItem(chave(s), JSON.stringify(o));
  return {
    tipo: 'localStorage',
    get: async (s, k) => ler(s)[k],
    async put(s, k, v) { if (s === 'photos') throw new Error('Fotos exigem IndexedDB'); const o = ler(s); o[k] = v; gravar(s, o); return v; },
    async del(s, k) { const o = ler(s); delete o[k]; gravar(s, o); },
    async replaceStore(s, entries) { const o = {}; for (const [k, v] of entries) o[k] = v; gravar(s, o); },
    getAll: async (s) => Object.entries(ler(s)),
  };
}

function memoriaBackend() {
  const m = Object.fromEntries(TODAS.map((s) => [s, new Map()]));
  return {
    tipo: 'memoria',
    get: async (s, k) => m[s].get(k),
    put: async (s, k, v) => (m[s].set(k, v), v),
    del: async (s, k) => { m[s].delete(k); },
    replaceStore: async (s, entries) => { m[s].clear(); for (const [k, v] of entries) m[s].set(k, v); },
    getAll: async (s) => [...m[s].entries()],
  };
}

// ---------- Inicialização ----------

export let db = null;
let eventosPausados = 0;

/** Executa gravações em lote (ex.: importação da nuvem) sem disparar novo envio automático. */
export async function pausarEventosAlteracao(fn) {
  eventosPausados += 1;
  try { return await fn(); }
  finally { eventosPausados -= 1; }
}

/** Grava em localStorage a hora da última alteração e avisa a sincronização em tempo real. */
// Também registra cada chave alterada na fila de saída (outbox) da sincronização: `store|chave` → {store, chave, ts, excluido}.
// A fila é gravada com o backend CRU (b.cru), então não gera outra entrada. `b.cru` também serve ao próprio sync
// para aplicar mudanças remotas sem voltar para a fila. `b.aoOutbox` (opcional) é chamado após cada registro.
export function marcarAlteracoes(b, { agora = () => Date.now() } = {}) {
  const cru = { get: b.get, put: b.put, del: b.del, getAll: b.getAll, replaceStore: b.replaceStore };
  b.cru = cru;
  const marca = () => {
    if (eventosPausados > 0) return;
    try { localStorage.setItem('alteradoEm', String(Date.now())); } catch {}
    try { if (typeof window !== 'undefined') window.dispatchEvent(new Event('dieta-mudou')); } catch {}
  };
  const ehEspelhoAtivo = (s, k) => s === 'kv' && k === 'treinoAtivo';
  const registrar = async (store, chaves) => {   // chaves: [[chave, excluido]]
    if (eventosPausados > 0) return;
    let algum = false;
    for (const [chave, excluido] of chaves) {
      if (!sincronizavel(store, chave)) continue;
      await cru.put('outbox', `${store}|${chave}`, { store, chave, ts: agora(), excluido: !!excluido });
      algum = true;
    }
    if (algum) { try { b.aoOutbox?.(); } catch {} }
  };
  b.put = async (s, k, v) => { const r = await cru.put(s, k, v); await registrar(s, [[k, false]]); if (!ehEspelhoAtivo(s, k)) marca(); return r; };
  b.del = async (s, k) => { const r = await cru.del(s, k); await registrar(s, [[k, true]]); if (!ehEspelhoAtivo(s, k)) marca(); return r; };
  if (cru.replaceStore) b.replaceStore = async (s, entries) => {
    const antes = sincronizavel(s, '') || s === 'kv' ? (await cru.getAll(s)).map(([k]) => k) : [];
    const r = await cru.replaceStore(s, entries);
    const novas = new Set(entries.map(([k]) => k));
    await registrar(s, [...entries.map(([k]) => [k, false]), ...antes.filter((k) => !novas.has(k)).map((k) => [k, true])]);
    marca();
    return r;
  };
  return b;
}

/** Backend em memória já instrumentado (usado por iniciarDB sem armazenamento e pelos testes de sincronização). */
export const criarBackendMemoria = (opcoes) => marcarAlteracoes(memoriaBackend(), opcoes);

export async function iniciarDB() {
  try {
    db = idbBackend(await abrirIDB());
  } catch (e) {
    if (e?.bloqueado) throw e;   // não cai para localStorage vazio se outra aba está segurando a migração
    console.warn('IndexedDB indisponível, usando localStorage', e);
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); db = lsBackend(); }
    catch { db = memoriaBackend(); }
  }
  marcarAlteracoes(db);
  // migração de esquema
  const meta = (await db.get('kv', 'meta')) || {};
  const v = meta.schemaVersion || 0;
  if (v < SCHEMA_VERSION) {
    const kv = Object.fromEntries(await db.getAll('kv'));
    const novo = migrar({ kv }, v);
    for (const [k, val] of Object.entries(novo.kv)) await db.put('kv', k, val);
  }
  // pedir armazenamento persistente sem travar a abertura inicial do app
  try {
    if (navigator.storage?.persist) {
      navigator.storage.persisted().then((ok) => { if (!ok) return navigator.storage.persist(); }).catch(() => {});
    }
  } catch {}
  return db;
}

export const kvGet = (k, padrao = null) => db.get('kv', k).then((v) => (v === undefined ? padrao : v));
export const kvSet = (k, v) => db.put('kv', k, v);
