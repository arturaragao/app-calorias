// rascunhos.js — rascunhos locais (IndexedDB, store kv, chaves `rascunho:<id>`; NÃO sincronizam)
// e a regra pura "pode recarregar agora?". Sem acesso ao DOM: roda também nos testes (Node).

export const TTL_RASCUNHO = 24 * 3600 * 1000;       // rascunho vale 24 h
export const JANELA_VOLTA_MS = 10000;               // nada de recarregar nos 10 s após voltar ao 1º plano
const PREFIXO = 'rascunho:';
const CHAVE_ABERTA = PREFIXO + '__aberta';          // rota + id da folha aberta (para reabrir após recarga/morte da aba)
const CHAVE_FOTO = PREFIXO + '__foto';

/** Decide se o app pode recarregar sozinho. Qualquer trabalho em curso (ou volta recente da câmera) impede. */
export function podeRecarregar({ folhaAberta = false, focoEmCampo = false, treinoAtivo = false, formularioSujo = false, voltouHaMs = Infinity } = {}) {
  if (folhaAberta || focoEmCampo || treinoAtivo || formularioSujo) return false;
  return !(voltouHaMs < JANELA_VOLTA_MS);
}

// ---------- backend (IndexedDB via db.js; trocável nos testes) ----------
let backend = null;
export function usarBackend(b) { backend = b; }
async function bk() {
  if (backend) return backend;
  const { kvGet, kvSet } = await import('./db.js');
  backend = { get: (k) => kvGet(k, null), set: (k, v) => kvSet(k, v) };   // apagar = gravar null (db.js não exporta delete)
  return backend;
}
const ler = async (k) => { try { return (await bk()).get(k); } catch { return null; } };
const gravar = async (k, v) => { try { await (await bk()).set(k, v); } catch {} };

// ---------- rascunho de campos ----------
export async function salvarRascunho(id, dados, agora = Date.now()) {
  await gravar(PREFIXO + id, { t: agora, dados });
}
/** Devolve os dados ou null (ausente ou com mais de 24 h; o vencido é apagado). */
export async function lerRascunho(id, agora = Date.now()) {
  const r = await ler(PREFIXO + id);
  if (!r || typeof r.t !== 'number') return null;
  if (agora - r.t > TTL_RASCUNHO) { await apagarRascunho(id); return null; }
  return r.dados;
}
export const apagarRascunho = (id) => gravar(PREFIXO + id, null);

// ---------- folha aberta (para reabrir depois de recarga) ----------
export const marcarFolhaAberta = (info, agora = Date.now()) => gravar(CHAVE_ABERTA, { ...info, t: agora });
export const limparFolhaAberta = () => gravar(CHAVE_ABERTA, null);
/** {id, rota, titulo, t} da folha que estava aberta quando o app foi recarregado/morto, ou null. */
export async function rascunhoPendente(agora = Date.now()) {
  const r = await ler(CHAVE_ABERTA);
  if (!r || typeof r.t !== 'number' || agora - r.t > TTL_RASCUNHO) return null;
  return r;
}

// ---------- foto do rótulo (imagem como Blob no IndexedDB) ----------
export const salvarRascunhoFoto = (blob, meta = {}, agora = Date.now()) => gravar(CHAVE_FOTO, { t: agora, blob, meta });
/** {blob, meta} ou null (ausente ou vencido). */
export async function lerRascunhoFoto(agora = Date.now()) {
  const r = await ler(CHAVE_FOTO);
  if (!r || typeof r.t !== 'number' || agora - r.t > TTL_RASCUNHO) return null;
  return { blob: r.blob, meta: r.meta || {} };
}
export const apagarRascunhoFoto = () => gravar(CHAVE_FOTO, null);
