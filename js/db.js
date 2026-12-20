// db.js — armazenamento: IndexedDB com fallback para localStorage e migração de esquema.
// API mínima: get/put/del/getAll por "store". As stores já existem para as próximas etapas.

import { mesclavel, marcarApagados } from './mesclar.js';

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
export const sincronizavel = (store, chave) => STORES.includes(store) && store !== 'photos' && !(store === 'kv' && (KV_LOCAIS.includes(chave) || String(chave).startsWith('rascunho:')));   // rascunhos ficam só no aparelho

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

// v47: espelho em memória por store (write-through). Antes, toda gravação descartava o cache da store e cada
// troca de aba relia o IndexedDB (leituras de 1 ms viravam 150–1100 ms na fila do banco/tela). Agora a primeira
// leitura carrega a store inteira; gravações atualizam o espelho na hora (com cópia, como o IndexedDB faria) e
// avisam outras abas pelo BroadcastChannel, que descartam o espelho daquela store.
export function criarEspelho() {
  const mem = new Map();     // store -> Map(chave -> valor)
  const lista = new Map();   // store -> [[k, v]] memorizado até a próxima gravação
  const gen = new Map();     // store -> contador de gravações (descarta carga que cruzou com gravação)
  const copia = (s, v) => (s === 'photos' || v === undefined ? v : structuredClone(v));
  return {
    tem: (s) => mem.has(s),
    get: (s, k) => copia(s, mem.get(s).get(k)),
    getAll(s) {
      if (!lista.has(s)) lista.set(s, [...mem.get(s).entries()]);
      return lista.get(s);
    },
    geracao: (s) => gen.get(s) || 0,
    carregado(s, g, entradas) { if ((gen.get(s) || 0) === g) { mem.set(s, new Map(entradas)); lista.delete(s); } },
    gravou(s, k, v, apagar = false) {
      gen.set(s, (gen.get(s) || 0) + 1);
      lista.delete(s);
      const m = mem.get(s);
      if (!m) return;
      if (apagar) m.delete(k); else m.set(k, copia(s, v));
    },
    trocou(s, entradas) { gen.set(s, (gen.get(s) || 0) + 1); lista.delete(s); if (mem.has(s)) mem.set(s, new Map(entradas.map(([k, v]) => [k, copia(s, v)]))); },
    descartar(s) { gen.set(s, (gen.get(s) || 0) + 1); mem.delete(s); lista.delete(s); },
  };
}

function idbBackend(db) {
  const esp = criarEspelho();
  const carregando = new Map();
  let canal = null;
  try { canal = new BroadcastChannel('dieta-db'); canal.onmessage = (ev) => { if (ev.data?.store) esp.descartar(ev.data.store); }; } catch {}
  const avisar = (s) => { try { canal?.postMessage({ store: s }); } catch {} };
  const tx = (store, modo, fn) => new Promise((ok, erro) => {
    const t = db.transaction(store, modo);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => ok(r?.result);
    t.onerror = () => erro(t.error);
    t.onabort = () => erro(t.error || new Error('Transação abortada'));
  });
  /** Carrega a store inteira para o espelho (uma vez; chamadas simultâneas compartilham a mesma leitura). */
  // Uma leitura em andamento só é compartilhada se nenhuma gravação aconteceu desde que começou (senão estaria velha).
  function carregar(s) {
    if (esp.tem(s)) return Promise.resolve(null);
    const g = esp.geracao(s);
    const atual = carregando.get(s);
    if (atual && atual.g === g) return atual.p;
    const p = tx(s, 'readonly', (o) => {
      const rk = o.getAllKeys(), rv = o.getAll();
      return { get result() { return [rk.result, rv.result]; } };
    }).then(([keys, vals]) => {
      const entradas = keys.map((k, i) => [k, vals[i]]);
      esp.carregado(s, g, entradas);
      return { g, entradas };
    }).finally(() => { if (carregando.get(s)?.p === p) carregando.delete(s); });
    carregando.set(s, { g, p });
    return p;
  }
  return {
    tipo: 'indexeddb',
    async get(s, k) {
      if (esp.tem(s)) return esp.get(s, k);
      if (s !== 'photos') carregar(s).catch(() => {});   // aquece a store (fotos não: Blobs ficariam todos na memória)
      return tx(s, 'readonly', (o) => o.get(k));
    },
    put: (s, k, v) => tx(s, 'readwrite', (o) => o.put(v, k)).then(() => { esp.gravou(s, k, v); avisar(s); return v; }),
    del: (s, k) => tx(s, 'readwrite', (o) => o.delete(k)).then(() => { esp.gravou(s, k, undefined, true); avisar(s); }),
    replaceStore: (s, entries) => tx(s, 'readwrite', (o) => {
      o.clear();
      for (const [k, v] of entries) o.put(v, k);
    }).then(() => { esp.trocou(s, entries); avisar(s); }),
    async getAll(s) {
      // só devolve leitura sem gravação no meio; com gravações seguidas, tenta de novo (máx. 4) e por fim lê direto
      for (let i = 0; i < 4; i++) {
        if (esp.tem(s)) return esp.getAll(s);
        const r = await carregar(s);
        if (esp.tem(s)) return esp.getAll(s);
        if (r && r.g === esp.geracao(s)) return r.entradas;
      }
      const [keys, vals] = await Promise.all([tx(s, 'readonly', (o) => o.getAllKeys()), tx(s, 'readonly', (o) => o.getAll())]);
      return keys.map((k, i) => [k, vals[i]]);
    },
    /** Carrega as stores em segundo plano (abertura do app), para a 1ª troca de aba já ler da memória. */
    aquecer: (stores) => Promise.all(stores.map((s) => carregar(s).catch(() => {}))),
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
  // stores mescláveis (dia do diário): grava junto as marcas de exclusão dos itens que sumiram (ver mesclar.js)
  b.put = async (s, k, v) => {
    if (mesclavel(s) && sincronizavel(s, k)) v = marcarApagados(await cru.get(s, k), v, agora());
    const r = await cru.put(s, k, v); await registrar(s, [[k, false]]); if (!ehEspelhoAtivo(s, k)) marca(); return r; };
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
