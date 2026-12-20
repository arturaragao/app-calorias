// armazenamento.js — mede o que ocupa espaço no endereço arturaragao.github.io (compartilhado por todos os sites dele).
// Caches e bancos de OUTROS sites (Rádio, Pato…) aparecem separados: o Dieta só mede, nunca apaga o que não é dele.

/** Dono de um cache ou banco pelo nome (pura, testada). */
export function donoDoNome(nome) {
  const n = String(nome);
  if (n.startsWith('calorias-') || n === 'compartilhado' || n === 'app-calorias') return 'Dieta';
  if (n.startsWith('bcbr-')) return 'Rádio';
  if (n.startsWith('pato-')) return 'Pato';
  return 'Outros sites';
}

const tamanhoResposta = async (r) => Number(r.headers.get('content-length')) || (r.type === 'opaque' ? 7 * 1048576 : (await r.clone().blob()).size);

/** Soma bytes por dono: caches (pelos cabeçalhos ou corpo) e bancos do Dieta (JSON + fotos). */
export async function medirArmazenamento(db, STORES) {
  const porDono = {}, somar = (d, b) => { porDono[d] = (porDono[d] || 0) + b; };
  const detalhe = { caches: [], stores: [] };
  for (const nome of (await caches?.keys?.()) || []) {
    const c = await caches.open(nome);
    let bytes = 0;
    const resps = await c.matchAll();
    for (const r of resps) bytes += await tamanhoResposta(r);
    somar(donoDoNome(nome), bytes);
    detalhe.caches.push({ nome, itens: resps.length, bytes });
  }
  for (const s of STORES) {
    let bytes = 0;
    for (const [, v] of await db.getAll(s)) {
      bytes += JSON.stringify(v, (k, x) => (x instanceof Blob ? undefined : x))?.length || 0;
      for (const f of v?.fotos || []) bytes += f.blob?.size || 0;
    }
    somar('Dieta', bytes);
    detalhe.stores.push({ nome: s, bytes });
  }
  try {
    const { listarCopias } = await import('./instantaneos.js');
    const b = (await listarCopias()).reduce((t, c) => t + (c.tamanho || 0), 0);
    somar('Dieta', b); detalhe.stores.push({ nome: 'cópias automáticas', bytes: b });
  } catch {}
  return { porDono, detalhe, total: (await navigator.storage?.estimate?.())?.usage || 0 };
}
