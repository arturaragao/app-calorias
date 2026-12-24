// backup.js — exportar/importar todos os dados em JSON (fotos opcionais, em base64).
// Formato: { app: 'app-calorias', schemaVersion, exportadoEm, comFotos, stores: { nome: [[chave, valor], …] } }

import { db, STORES, SCHEMA_VERSION, migrar, kvGet, kvSet, pausarEventosAlteracao } from './db.js';
import { limparEquivalentesCache, mesclarMapasEquivalentes } from './micros.js';

export const APP_ID = 'app-calorias';

// ---------- Puras ----------

/** Valida a estrutura e a versão antes de gravar. Retorna { ok, erro, contagem }. */
export function validarBackup(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, erro: 'Arquivo não é um JSON válido.' };
  if (obj.app !== APP_ID) return { ok: false, erro: 'Este arquivo não é um backup deste app.' };
  if (!Number.isInteger(obj.schemaVersion) || obj.schemaVersion < 1) return { ok: false, erro: 'Versão do backup ausente ou inválida.' };
  if (obj.schemaVersion > SCHEMA_VERSION) return { ok: false, erro: 'Backup feito por uma versão mais nova do app. Atualize o app antes de importar.' };
  if (!obj.stores || typeof obj.stores !== 'object') return { ok: false, erro: 'Backup sem dados.' };
  const contagem = {};
  for (const [s, linhas] of Object.entries(obj.stores)) {
    if (!STORES.includes(s)) return { ok: false, erro: `Parte desconhecida no backup: ${s}.` };
    if (!Array.isArray(linhas) || linhas.some((l) => !Array.isArray(l) || l.length !== 2 || typeof l[0] !== 'string')) {
      return { ok: false, erro: `Dados corrompidos em "${s}".` };
    }
    contagem[s] = linhas.length;
  }
  if (!obj.stores.kv?.some(([k]) => k === 'perfil')) return { ok: false, erro: 'Backup sem perfil.' };
  return { ok: true, contagem };
}

/** Aplica migrações de esquema ao conteúdo do kv de um backup antigo. */
export function migrarBackup(obj) {
  if (obj.schemaVersion === SCHEMA_VERSION) return obj;
  const kv = Object.fromEntries(obj.stores.kv);
  const novo = migrar({ kv }, obj.schemaVersion);
  return { ...obj, schemaVersion: SCHEMA_VERSION, stores: { ...obj.stores, kv: Object.entries(novo.kv) } };
}

// ---------- Fotos <-> base64 ----------

const blobParaDataURL = (b) => new Promise((ok, erro) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = erro; r.readAsDataURL(b); });
const dataURLParaBlob = (u) => fetch(u).then((r) => r.blob());

// ---------- Banco ----------

/** Monta o objeto de backup (sem marcar "último backup"; usado também pelas cópias automáticas diárias). */
export async function montarBackup(incluirFotos) {
  const stores = {};
  for (const s of STORES) {
    if (s === 'photos' && !incluirFotos) continue;
    let linhas = await db.getAll(s);
    if (s === 'kv' && !incluirFotos) {
      linhas = linhas.filter(([k]) => k !== 'rascunhoRotulo' && !String(k).startsWith('rascMidia:'));
    }
    if (s === 'photos') {
      linhas = await Promise.all(linhas.map(async ([k, v]) => [k, { fotos: await Promise.all(v.fotos.map(async (f) => ({ ...f, blob: await blobParaDataURL(f.blob) }))) }]));
    }
    stores[s] = linhas;
  }
  return { app: APP_ID, schemaVersion: SCHEMA_VERSION, exportadoEm: new Date().toISOString(), comFotos: !!incluirFotos, stores };
}

export async function exportar(incluirFotos) {
  const blob = new Blob([JSON.stringify(await montarBackup(incluirFotos))], { type: 'application/json' });
  const meta = (await kvGet('meta', {})) || {};
  await kvSet('meta', { ...meta, ultimoBackup: Date.now() });
  return blob;
}

/** Mescla dois backups (local × remoto) sem perder lançamentos de nenhum aparelho. Função pura. */
function tsRegistro(v) {
  if (!v || typeof v !== 'object') return 0;
  return Math.max(
    Number(v.atualizadoEm) || 0,
    Number(v.fimMs) || 0,
    Number(v.inicioMs) || 0,
    Number(v.em) || 0,
    Number(v.ts) || 0,
  );
}

function mesclarDia(loc, rem, locMaisRecente = true) {
  const apBruto = {};
  for (const src of [loc._apagados, rem._apagados]) {
    if (!src || typeof src !== 'object') continue;
    for (const [id, ts] of Object.entries(src)) if (typeof ts === 'number' && !(apBruto[id] >= ts)) apBruto[id] = ts;
  }
  const apEntries = Object.entries(apBruto);
  const ap = apEntries.length > 300
    ? Object.fromEntries(apEntries.sort((a, b) => b[1] - a[1]).slice(0, 300))
    : apBruto;
  const apagado = (it, ref) => {
    const id = String(it.id);
    const ts = typeof it.ts === 'number' ? it.ts : -1;
    if (id in ap && !(ts > ap[id])) return true;
    const kp = `${ref}:${id}`;
    return kp in ap && !(ts > ap[kp]);
  };
  const vencedor = locMaisRecente ? loc : rem;
  const refVenc = new Map();
  for (const r of Object.keys(vencedor.refeicoes || {})) {
    for (const it of vencedor.refeicoes[r] || []) {
      if (it?.id && !apagado(it, r) && !refVenc.has(String(it.id))) refVenc.set(String(it.id), r);
    }
  }
  const refs = {};
  const nomes = { ...(rem.nomes || {}), ...(loc.nomes || {}) };
  const chavesRef = new Set([...Object.keys(loc.refeicoes || {}), ...Object.keys(rem.refeicoes || {})]);
  const vistosGlobal = new Set();
  for (const r of chavesRef) {
    const mapa = new Map();
    for (const it of loc.refeicoes?.[r] || []) if (it?.id && !apagado(it, r)) mapa.set(it.id, it);
    for (const it of rem.refeicoes?.[r] || []) {
      if (!it?.id || apagado(it, r)) continue;
      const cur = mapa.get(it.id);
      if (!cur) { mapa.set(it.id, it); continue; }
      // Se qualquer um dos lados confirmou um item planejado, mantém confirmado.
      if (cur.planejado && !it.planejado) mapa.set(it.id, it);
      else if (!cur.planejado && it.planejado) mapa.set(it.id, cur);
      else if ((Number(it.ts) || 0) >= (Number(cur.ts) || 0)) mapa.set(it.id, it);
    }
    refs[r] = [...mapa.values()].filter((it) => {
      const id = String(it.id);
      const dono = refVenc.get(id);
      if (dono && dono !== r) return false;
      if (vistosGlobal.has(id)) return false;
      vistosGlobal.add(id);
      return true;
    });
  }
  const tags = [...new Set([...(loc.tags || []), ...(rem.tags || [])])];
  const nota = (rem.nota && (!loc.nota || rem.nota.length >= loc.nota.length)) ? rem.nota : (loc.nota || '');
  let prontidao = loc.prontidao || rem.prontidao || undefined;
  if (loc.prontidao && rem.prontidao) {
    prontidao = (Number(rem.prontidao.ts) || 0) >= (Number(loc.prontidao.ts) || 0) ? rem.prontidao : loc.prontidao;
  }
  const out = { ...rem, ...loc, data: loc.data || rem.data, nomes, refeicoes: refs, tags, nota };
  if (Object.keys(ap).length) out._apagados = ap;
  if (prontidao) out.prontidao = prontidao;
  return out;
}

export function mesclarBackup(localObj, remotoObj) {
  const loc = migrarBackup(localObj);
  const rem = migrarBackup(remotoObj);
  const tLoc = Date.parse(loc.exportadoEm || '') || 0;
  const tRem = Date.parse(rem.exportadoEm || '') || 0;
  const base = tRem >= tLoc ? rem : loc;
  const outro = tRem >= tLoc ? loc : rem;
  const stores = {};

  for (const s of STORES) {
    const mapLoc = new Map(loc.stores?.[s] || []);
    const mapRem = new Map(rem.stores?.[s] || []);
    if (!mapLoc.size && !mapRem.size) continue;

    if (s === 'kv') {
      const m = new Map([...mapOutroEntries(outro.stores?.kv), ...mapOutroEntries(base.stores?.kv)]);
      const cfgLoc = mapLoc.get('config') || {};
      const cfgRem = mapRem.get('config') || {};
      const cfgBase = tRem >= tLoc ? cfgRem : cfgLoc;
      const cfgOutro = tRem >= tLoc ? cfgLoc : cfgRem;
      const recApagados = {};
      for (const src of [cfgOutro._recorrentesApagados, cfgBase._recorrentesApagados]) {
        if (!src || typeof src !== 'object') continue;
        for (const [id, ts] of Object.entries(src)) {
          if (typeof ts === 'number' && !(recApagados[id] >= ts)) recApagados[id] = ts;
        }
      }
      const recMap = new Map();
      for (const r of [...(cfgOutro.recorrentes || []), ...(cfgBase.recorrentes || [])]) {
        if (!r?.id) continue;
        const tsR = Number(r.ts) || 0;
        if (recApagados[r.id] && recApagados[r.id] >= tsR) continue;
        const cur = recMap.get(r.id);
        if (!cur || tsR >= (Number(cur.ts) || 0)) recMap.set(r.id, r);
      }
      const mesclarListaIds = (a = [], b = [], max = 60) => {
        const out = [];
        const vistos = new Set();
        for (const id of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
          if (!id || vistos.has(id)) continue;
          vistos.add(id);
          out.push(id);
          if (out.length >= max) break;
        }
        return out;
      };
      const cfgJunto = {
        ...cfgOutro,
        ...cfgBase,
        ultimaQtd: { ...(cfgOutro.ultimaQtd || {}), ...(cfgBase.ultimaQtd || {}) },
        escolhas: { ...(cfgOutro.escolhas || {}), ...(cfgBase.escolhas || {}) },
        porcoesAprendidas: { ...(cfgOutro.porcoesAprendidas || {}), ...(cfgBase.porcoesAprendidas || {}) },
        favoritos: mesclarListaIds(cfgBase.favoritos, cfgOutro.favoritos, 60),
        recentes: mesclarListaIds(cfgBase.recentes, cfgOutro.recentes, 40),
        agua: { ...(cfgOutro.agua || {}), ...(cfgBase.agua || {}) },
        treino: {
          ...(cfgOutro.treino || {}),
          ...(cfgBase.treino || {}),
          notasExercicios: { ...(cfgOutro.treino?.notasExercicios || {}), ...(cfgBase.treino?.notasExercicios || {}) },
          feedbacksRP: { ...(cfgOutro.treino?.feedbacksRP || {}), ...(cfgBase.treino?.feedbacksRP || {}) },
        },
      };
      if (recMap.size || Array.isArray(cfgLoc.recorrentes) || Array.isArray(cfgRem.recorrentes)) {
        cfgJunto.recorrentes = [...recMap.values()];
      }
      if (Object.keys(recApagados).length) cfgJunto._recorrentesApagados = recApagados;
      m.set('config', cfgJunto);

      // Rascunho de rótulo e rascunhos de mídia (1 chave por rascunho): vence o mais recente (inclui tombstone).
      for (const k of new Set([...mapLoc.keys(), ...mapRem.keys()])) {
        if (k !== 'rascunhoRotulo' && !String(k).startsWith('rascMidia:')) continue;
        const l = mapLoc.get(k);
        const r = mapRem.get(k);
        const tl = Number(l?.atualizadoEm) || 0;
        const tr = Number(r?.atualizadoEm) || 0;
        if (!l) m.set(k, r);
        else if (!r) m.set(k, l);
        else if (tl > tr) m.set(k, l);
        else if (tr > tl) m.set(k, r);
        else m.set(k, tRem >= tLoc ? r : l);
      }

      // Equivalentes TBCA/TACO por alimento: escolhas manuais e opt-outs (ignorado: true) vencem auto.
      if (mapLoc.has('equivalentesMicros') || mapRem.has('equivalentesMicros')) {
        m.set('equivalentesMicros', mesclarMapasEquivalentes(mapLoc.get('equivalentesMicros'), mapRem.get('equivalentesMicros')));
      }

      stores.kv = [...m.entries()];
      continue;
    }

    if (s === 'diary') {
      const m = new Map();
      for (const k of new Set([...mapLoc.keys(), ...mapRem.keys()])) {
        const l = mapLoc.get(k), r = mapRem.get(k);
        m.set(k, l && r ? mesclarDia(l, r, tLoc >= tRem) : (l || r));
      }
      stores.diary = [...m.entries()];
      continue;
    }

    const m = new Map();
    for (const k of new Set([...mapLoc.keys(), ...mapRem.keys()])) {
      const l = mapLoc.get(k), r = mapRem.get(k);
      if (!l) { m.set(k, r); continue; }
      if (!r) { m.set(k, l); continue; }
      const tl = tsRegistro(l), tr = tsRegistro(r);
      if (tl > tr) m.set(k, l);
      else if (tr > tl) m.set(k, r);
      else m.set(k, tRem >= tLoc ? r : l);
    }
    stores[s] = [...m.entries()];
  }

  return {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportadoEm: new Date().toISOString(),
    comFotos: !!(loc.comFotos || rem.comFotos),
    stores,
  };
}

function mapOutroEntries(arr) {
  return Array.isArray(arr) ? arr : [];
}

/** Substitui todos os dados pelos do backup (já validado e confirmado) em 1 transação por store. Fotos só são trocadas se o backup as tiver. */
export async function importar(obj, { preservarTreinoAtivo = false } = {}) {
  const b = migrarBackup(obj);
  await pausarEventosAlteracao(async () => {
    for (const s of STORES) {
      if (s === 'photos' && !b.comFotos) continue;
      let linhas = b.stores[s] || [];
      if (s === 'photos') {
        linhas = await Promise.all(linhas.map(async ([k, v]) => [
          k,
          { fotos: await Promise.all(v.fotos.map(async (f) => ({ ...f, blob: await dataURLParaBlob(f.blob) }))) },
        ]));
      }
      if (typeof db.replaceStore === 'function') {
        await db.replaceStore(s, linhas);
      } else {
        for (const [k] of await db.getAll(s)) await db.del(s, k);
        for (const [k, v] of linhas) await db.put(s, k, v);
      }
    }
    const meta = (await kvGet('meta', {})) || {};
    await kvSet('meta', { ...meta, schemaVersion: SCHEMA_VERSION, ultimoBackup: Date.now() });
  });
  limparEquivalentesCache();
  if (!preservarTreinoAtivo) {
    try { localStorage.removeItem('treinoAtivo'); } catch {}
  }
}

export async function apagarTudo() {
  for (const s of STORES) for (const [k] of await db.getAll(s)) await db.del(s, k);
  limparEquivalentesCache();
  try { localStorage.clear(); } catch {}
}

/** { dias, nunca }: dias desde o último backup (ou desde o 1º uso, se nunca houve backup). */
export async function diasSemBackup() {
  const meta = (await kvGet('meta', {})) || {};
  const ref = meta.ultimoBackup || meta.primeiroUso;
  if (!ref) { await kvSet('meta', { ...meta, primeiroUso: Date.now() }); return { dias: 0, nunca: true }; }
  return { dias: Math.floor((Date.now() - ref) / 86400000), nunca: !meta.ultimoBackup };
}
