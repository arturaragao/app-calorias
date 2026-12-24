// mesclar.js — mesclagem de registros do sync por id de item (puro, sem dependências).
// Usado pelo navegador (db.js, sync.js) e pelo Worker (worker/src/sync-logica.js).
// Ideia: um dia do diário editado em 2 aparelhos não vira "vence um": os itens (objetos com `id` dentro de listas)
// são unidos por id, e uma marca de exclusão (`_apagados`: id → hora da exclusão) impede que item apagado ressuscite.

export const MAX_APAGADOS = 300;

const ehObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const ehItem = (x) => ehObj(x) && x.id !== undefined && x.id !== null;
const ehListaDeItens = (a) => Array.isArray(a) && a.every(ehItem);   // vazia também conta

/** Só as stores cujos valores têm listas de itens com id único (dia do diário). As demais ficam como estão. */
export const mesclavel = (store) => store === 'diary';

/** Conjunto de todos os ids de objetos dentro de listas cujos elementos são todos objetos com `id` (recursivo). */
export function idsDeItens(valor, ids = new Set()) {
  if (Array.isArray(valor)) {
    if (valor.length && ehListaDeItens(valor)) for (const it of valor) ids.add(String(it.id));
    for (const x of valor) idsDeItens(x, ids);
  } else if (ehObj(valor)) {
    for (const k of Object.keys(valor)) if (k !== '_apagados') idsDeItens(valor[k], ids);
  }
  return ids;
}

function uniaoApagados(a, b) {
  const out = {};
  for (const src of [a, b]) {
    if (!ehObj(src)) continue;
    for (const [id, ts] of Object.entries(src)) if (typeof ts === 'number' && !(out[id] >= ts)) out[id] = ts;
  }
  return out;
}

function podar(apagados) {
  const e = Object.entries(apagados);
  if (e.length <= MAX_APAGADOS) return apagados;
  e.sort((x, y) => y[1] - x[1]);
  return Object.fromEntries(e.slice(0, MAX_APAGADOS));
}

/** Devolve `novo` com `_apagados` = marcas antigas + novas + ids que estavam em `antigo` e sumiram de `novo`. */
export function marcarApagados(antigo, novo, agora = Date.now()) {
  if (!ehObj(novo)) return novo;
  const idsNovo = idsDeItens(novo);
  const sumiram = ehObj(antigo) ? [...idsDeItens(antigo)].filter((id) => !idsNovo.has(id)) : [];
  const sumiramPos = [];
  if (ehObj(antigo?.refeicoes) && ehObj(novo.refeicoes)) {
    for (const r of Object.keys(antigo.refeicoes)) {
      const antL = Array.isArray(antigo.refeicoes[r]) ? antigo.refeicoes[r] : [];
      const novIds = new Set((Array.isArray(novo.refeicoes[r]) ? novo.refeicoes[r] : []).filter(ehItem).map((i) => String(i.id)));
      for (const it of antL) {
        if (!ehItem(it)) continue;
        const id = String(it.id);
        if (!novIds.has(id) && idsNovo.has(id)) sumiramPos.push(`${r}:${id}`);
      }
    }
  }
  if (!sumiram.length && !sumiramPos.length && !ehObj(antigo?._apagados) && !ehObj(novo._apagados)) return novo;
  const ap = uniaoApagados(antigo?._apagados, novo._apagados);
  for (const id of idsNovo) delete ap[id];                       // voltou a existir neste aparelho (ex.: "desfazer")
  if (ehObj(novo.refeicoes)) {
    for (const r of Object.keys(novo.refeicoes)) {
      for (const it of (Array.isArray(novo.refeicoes[r]) ? novo.refeicoes[r] : [])) {
        if (ehItem(it)) delete ap[`${r}:${String(it.id)}`];
      }
    }
  }
  for (const id of sumiram) ap[id] = agora;
  for (const kPos of sumiramPos) ap[kPos] = agora;
  if (!Object.keys(ap).length) { const { _apagados, ...resto } = novo; return resto; }
  return { ...novo, _apagados: podar(ap) };
}

function unir(v, p) {
  if (v === null || v === undefined) return p;
  if (p === null || p === undefined) return v;
  if (Array.isArray(v) && Array.isArray(p)) {
    if (!ehListaDeItens(v) || !ehListaDeItens(p)) return v;
    const tem = new Set(v.map((x) => String(x.id)));
    const vistos = new Set();
    const extra = p.filter((x) => { const id = String(x.id); if (tem.has(id) || vistos.has(id)) return false; vistos.add(id); return true; });
    return [...v, ...extra];
  }
  if (ehObj(v) && ehObj(p)) {
    const out = {};
    for (const k of Object.keys(v)) out[k] = k in p && k !== '_apagados' ? unir(v[k], p[k]) : v[k];
    for (const k of Object.keys(p)) if (!(k in v)) out[k] = p[k];
    return out;
  }
  return v;
}

function foiApagado(it, ap, refChave) {
  const id = String(it.id);
  const tsIt = typeof it.ts === 'number' ? it.ts : -1;
  if (id in ap && !(tsIt > ap[id])) return true;
  if (refChave) {
    const kPos = `${refChave}:${id}`;
    if (kPos in ap && !(tsIt > ap[kPos])) return true;
  }
  return false;
}

function limpar(x, ap, refChave = '') {
  if (Array.isArray(x)) {
    const lista = ehListaDeItens(x);
    return x
      .filter((it) => !(lista && foiApagado(it, ap, refChave)))
      .map((it) => limpar(it, ap, ''));
  }
  if (ehObj(x)) {
    const out = {};
    for (const k of Object.keys(x)) {
      if (k === '_apagados') { out[k] = x[k]; continue; }
      if (k === 'refeicoes' && ehObj(x[k])) {
        const refs = {};
        for (const r of Object.keys(x[k])) refs[r] = limpar(x[k][r], ap, r);
        out[k] = refs;
      } else {
        out[k] = limpar(x[k], ap, '');
      }
    }
    return out;
  }
  return x;
}

function deduplicarRefeicoes(obj, vencedor) {
  if (!ehObj(obj?.refeicoes)) return obj;
  // Se o mesmo id apareceu em duas refeições (ex.: item movido antes da correção), mantém na refeição do vencedor.
  const refVenc = new Map();
  if (ehObj(vencedor?.refeicoes)) {
    for (const r of Object.keys(vencedor.refeicoes)) {
      for (const it of (Array.isArray(vencedor.refeicoes[r]) ? vencedor.refeicoes[r] : [])) {
        if (ehItem(it) && !refVenc.has(String(it.id))) refVenc.set(String(it.id), r);
      }
    }
  }
  const vistos = new Set();
  const refs = {};
  for (const r of Object.keys(obj.refeicoes)) {
    const lista = obj.refeicoes[r];
    if (!Array.isArray(lista) || !ehListaDeItens(lista)) { refs[r] = lista; continue; }
    refs[r] = lista.filter((it) => {
      const id = String(it.id);
      const dono = refVenc.get(id);
      if (dono && dono !== r) return false;
      if (vistos.has(id)) return false;
      vistos.add(id);
      return true;
    });
  }
  return { ...obj, refeicoes: refs };
}

/** Mescla dois valores: `vencedor` manda nos conflitos; nada que só o perdedor tem se perde (salvo o que foi apagado). */
export function mesclarValores(vencedor, perdedor) {
  if (vencedor === null || vencedor === undefined) return perdedor;
  if (perdedor === null || perdedor === undefined) return vencedor;
  const r = unir(vencedor, perdedor);
  if (!ehObj(r)) return r;
  const ap = uniaoApagados(vencedor?._apagados, perdedor?._apagados);
  const temAp = Object.keys(ap).length > 0;
  const limpo = temAp ? { ...limpar(r, ap), _apagados: podar(ap) } : r;
  const vencLimpo = temAp ? limpar(vencedor, ap) : vencedor;
  return deduplicarRefeicoes(limpo, vencLimpo);
}
