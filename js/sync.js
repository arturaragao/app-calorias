// sync.js — sincronização imediata e sem perda entre aparelhos (especificação: docs/SYNC.md).
// Núcleo testável: tudo que toca rede, relógio e tela entra por injeção (transporte, agendar, agora...).
// A parte do navegador (fetch, WebSocket, eventos da janela) fica em sync-rede.js.
//
// Ideia: toda gravação local já cai na fila de saída (outbox, ver db.js). Este módulo esvazia a fila falando
// com o servidor (envio agrupado, retentativa crescente) e traz as mudanças dos outros aparelhos (puxar por seq).

import { STORES, sincronizavel } from './db.js';
import { mesclavel, mesclarValores } from './mesclar.js';

const LOTE = 400;                 // mudanças por envio
const ESPERA_ENVIO = 400;         // agrupa gravações seguidas
const ESPERA_MIN = 1000, ESPERA_MAX = 60000;   // retentativa: 1 s → 60 s
const PUXAR_A_CADA = 30000;       // reserva quando o WebSocket não avisa
const LIMITE_KEEPALIVE = 60000;   // bytes máx. de um envio ao fechar a página

// ---------- Puras ----------

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const espera = (falhas) => Math.min(ESPERA_MAX, ESPERA_MIN * 2 ** Math.max(0, falhas - 1));

/** A versão local (da fila) vence a remota? Mais nova vence; empate → id de aparelho maior (igual ao servidor). */
export function localVence(tsLocal, apLocal, tsRemoto, apRemoto) {
  return tsLocal > tsRemoto || (tsLocal === tsRemoto && String(apLocal) > String(apRemoto));
}

// ---------- Núcleo ----------

export function criarSync({
  db, transporte, aparelho, aoAtualizar = null, aoEstado = null, mesclarDrive = null, aoIndisponivel = null,
  agora = () => Date.now(), agendar = (fn, ms) => setTimeout(fn, ms), cancelar = (h) => clearTimeout(h),
  online = () => true, visivel = () => true,
}) {
  const cru = db.cru || db;                       // backend sem gancho: não volta para a fila
  let timerEnvio = null, timerRetry = null, timerRelogio = null, timerWS = null;
  let ws = null, geracaoWS = 0;
  let enviando = null, reenviar = false, puxando = null, primeira = null;
  let falhas = 0, wsFalhas = 0, lote = LOTE;
  let ativo = false, parado = false, confirmado = false;
  let ultimoOk = 0, erro = '', pendentes = 0;

  const metaGet = (k) => cru.get('syncMeta', k);
  const metaSet = (k, v) => cru.put('syncMeta', k, v);

  // ----- Estado para o indicador -----
  function estado() {
    let e;
    if (!online()) e = 'offline';
    else if (pendentes > 0) e = 'pendente';
    else if (erro) e = 'erro';
    else if (confirmado) e = 'ok';
    else e = 'conectando';
    return { estado: e, pendentes, ultimoOk, erro };
  }
  async function atualizar() {
    pendentes = (await cru.getAll('outbox')).length;
    try { aoEstado?.(estado()); } catch {}
  }

  function tratarErro(e) {
    if (e?.status === 503) { parado = true; try { aoIndisponivel?.(); } catch {} return; }
    erro = e?.message || 'Falha de rede';
    falhas += 1;
    if (timerRetry) cancelar(timerRetry);
    timerRetry = agendar(() => { timerRetry = null; return sincronizarAgora(); }, espera(falhas));
  }
  const sucesso = () => { falhas = 0; erro = ''; confirmado = true; ultimoOk = agora(); metaSet('ultimoOk', ultimoOk).catch(() => {}); };

  // ----- Envio -----
  /** Envia até LOTE entradas da fila. Devolve quantas foram confirmadas e removidas (-1 = não coube no keepalive). */
  async function enviarLote(keepalive) {
    const entradas = (await cru.getAll('outbox')).slice(0, lote);
    if (!entradas.length) return 0;
    const mudancas = [], porOp = new Map();
    for (const [k, e] of entradas) {
      let valor, excluido;
      if (e.snap) { valor = e.snap.excluido ? null : e.snap.valor; excluido = !!e.snap.excluido; }   // versão local que perdeu para um remoto mais novo
      else { const v = await cru.get(e.store, e.chave); excluido = v === undefined; valor = excluido ? null : v; }   // sempre o valor ATUAL
      const op = `${aparelho}:${e.ts}:${k}`;
      mudancas.push({ op, store: e.store, chave: e.chave, valor, excluido, ts: e.ts });
      porOp.set(op, [k, e]);
    }
    const body = { aparelho, mudancas };
    if (keepalive && JSON.stringify(body).length > LIMITE_KEEPALIVE) return -1;
    let r;
    try { r = await transporte.enviar(body, { keepalive }); }
    catch (e) {
      // erro permanente do pedido (400/413): divide o lote ao meio; com 1 item só, ele vai para 'rejeitados' (não se perde) e a fila segue
      if (e?.status !== 400 && e?.status !== 413) throw e;
      if (mudancas.length > 1) { lote = Math.ceil(mudancas.length / 2); return -2; }
      const [k, ent] = entradas[0];
      const rej = (await metaGet('rejeitados')) || [];
      await metaSet('rejeitados', [...rej, { ...ent, chaveFila: k, valor: mudancas[0].valor, erro: e.status, em: agora() }].slice(-100));
      const atualRej = await cru.get('outbox', k);
      if (atualRej && atualRej.ts === ent.ts) await cru.del('outbox', k);
      return -2;
    }
    let tirados = 0;
    for (const op of r?.ok || []) {
      const par = porOp.get(op);
      if (!par) continue;
      const [k, e] = par;
      const atual = await cru.get('outbox', k);
      // só remove se a entrada não foi alterada de novo depois do envio
      if (atual && atual.ts === e.ts && !!atual.snap === !!e.snap) { await cru.del('outbox', k); tirados += 1; }
    }
    return tirados;
  }

  function enviar({ keepalive = false } = {}) {
    if (enviando) { reenviar = true; return enviando; }
    enviando = (async () => {
      let falhou = false;
      try {
        do {
          reenviar = false; lote = LOTE;
          for (;;) {
            const n = await enviarLote(keepalive);
            if (n === -2) continue;
            if (n > 0) sucesso();
            if (n <= 0 || keepalive) break;
          }
        } while (reenviar && !keepalive);
      } catch (e) { falhou = true; tratarErro(e); }
      finally { enviando = null; await atualizar(); }
      return !falhou;
    })();
    return enviando;
  }

  function agendarEnvio(ms = ESPERA_ENVIO) {
    if (timerEnvio) cancelar(timerEnvio);
    timerEnvio = agendar(() => { timerEnvio = null; enviar(); }, ms);
  }

  // ----- Recebimento -----
  /** Aplica uma mudança remota. Devolve true se mudou algo no aparelho. */
  async function aplicarRemoto(m) {
    if (!sincronizavel(m.store, m.chave)) return false;
    const k = `${m.store}|${m.chave}`;
    const ent = await cru.get('outbox', k);
    const atual = await cru.get(m.store, m.chave);
    const mesmo = m.excluido ? atual === undefined : (atual !== undefined && igual(atual, m.valor));
    // se o usuário gravar a mesma chave durante estes awaits, a entrada da fila muda: então o local fica (ele vai subir)
    const mudouFila = async () => (await cru.get('outbox', k))?.ts !== ent?.ts;
    if (ent) {
      if (mesmo) { if (await mudouFila()) return false; await cru.del('outbox', k); return false; }   // já está igual no servidor
      if (mesclavel(m.store) && !m.excluido && atual !== undefined) {
        // dia do diário editado nos dois lados: mescla por id (nada se perde, item apagado não volta) e sobe o resultado
        const mescl = localVence(ent.ts, aparelho, m.ts, m.aparelho) ? mesclarValores(atual, m.valor) : mesclarValores(m.valor, atual);
        if (await mudouFila()) return false;
        if (igual(mescl, atual)) return false;            // o remoto não trouxe nada novo: o local segue para subir
        await cru.put(m.store, m.chave, mescl);
        await cru.put('outbox', k, { store: ent.store, chave: ent.chave, ts: agora(), excluido: false });   // sem snap: o valor mesclado sobe
        return true;
      }
      if (localVence(ent.ts, aparelho, m.ts, m.aparelho)) return false;               // local mais novo: ele vai subir
      if (await mudouFila()) return false;
      // remoto mais novo: guarda a versão local na própria entrada para ela ir ao histórico do servidor (nada se perde)
      if (!ent.snap) await cru.put('outbox', k, { ...ent, snap: { valor: atual === undefined ? null : atual, excluido: atual === undefined } });
    }
    if (mesmo) return false;
    if (await mudouFila()) return false;                // releitura logo antes de gravar
    if (m.excluido) await cru.del(m.store, m.chave);
    else await cru.put(m.store, m.chave, m.valor);
    return true;
  }

  /** Puxa tudo que o servidor tem desde `seq`. `aoPagina(mudancas)` recebe cada página; devolve o seq final. */
  async function puxarPaginas(seq, aoPagina) {
    for (;;) {
      const r = await transporte.puxar(seq, 500);
      const lista = r?.mudancas || [];
      await aoPagina(lista);
      const ultimo = lista.length ? lista[lista.length - 1].seq : seq;
      seq = r?.mais ? ultimo : Math.max(r?.seq ?? ultimo, ultimo);
      await metaSet('seq', seq);
      if (!r?.mais || !lista.length) return seq;
    }
  }

  function puxar() {
    if (puxando) return puxando;
    puxando = (async () => {
      try {
        let mudou = false;
        await puxarPaginas((await metaGet('seq')) || 0, async (lista) => {
          for (const m of lista) if (await aplicarRemoto(m)) mudou = true;
        });
        sucesso();
        await atualizar();
        if (mudou) { try { await aoAtualizar?.(); } catch (e) { console.warn('sync: aoAtualizar', e); } }
        if (pendentes > 0) agendarEnvio(0);       // sobrou item (ex.: versão local que perdeu) para o servidor guardar
      } catch (e) { tratarErro(e); await atualizar(); }
      finally { puxando = null; }
    })();
    return puxando;
  }

  // ----- Primeira vez na conta -----
  /** Coloca na fila as chaves locais que o servidor não tem (ou tem diferentes). `remoto` = Map key→mudança, ou null = tudo. */
  async function subirLocais(remoto) {
    for (const s of STORES) {
      if (s === 'photos') continue;
      for (const [k, v] of await cru.getAll(s)) {
        if (!sincronizavel(s, k)) continue;
        const chave = `${s}|${k}`;
        const rm = remoto?.get(chave);
        if (rm && !rm.excluido && igual(rm.valor, v)) continue;       // igual ao servidor
        // tombstone remoto + valor local: enfileira com ts atual e o servidor decide (a perdedora vai ao histórico)
        if (await cru.get('outbox', chave)) continue;                  // já tem entrada com hora mais exata
        await cru.put('outbox', chave, { store: s, chave: k, ts: agora(), excluido: false });
      }
    }
  }

  function primeiraSincronizacao() {
    return (primeira ||= (async () => {
      try {
        if (mesclarDrive) { try { await mesclarDrive(); } catch (e) { console.warn('sync: mesclagem com o Drive falhou', e?.message || e); } }
        const remoto = new Map();
        const seq = await puxarPaginas(0, (lista) => { for (const m of lista) remoto.set(`${m.store}|${m.chave}`, m); });
        await subirLocais(remoto);
        let mudou = false;
        for (const m of remoto.values()) if (await aplicarRemoto(m)) mudou = true;
        await metaSet('seq', seq);
        await metaSet('primeira', true);
        if (mudou) { try { await aoAtualizar?.(); } catch {} }
      } finally { primeira = null; }
    })());
  }

  /** Para dados que entraram sem passar pelo gancho (ex.: restaurar backup): registra tudo na fila. */
  async function chavesSincronizaveis() {
    const out = [];
    for (const s of STORES) {
      if (s === 'photos') continue;
      for (const [k] of await cru.getAll(s)) if (sincronizavel(s, k)) out.push([s, k]);
    }
    return out;
  }

  /** `antes` = chaves de chavesSincronizaveis() capturadas ANTES da restauração: as que sumiram viram exclusões na fila. */
  async function reenviarTudo(antes = []) {
    await subirLocais(null);
    const agoraExiste = new Set((await chavesSincronizaveis()).map(([s, k]) => `${s}|${k}`));
    for (const [s, k] of antes) {
      const chave = `${s}|${k}`;
      if (!agoraExiste.has(chave)) await cru.put('outbox', chave, { store: s, chave: k, ts: agora(), excluido: true });
    }
    await atualizar();
    if (ativo) agendarEnvio(0);
  }

  async function sincronizarAgora() {
    if (parado) return estado();
    if (!(await metaGet('primeira'))) {
      try { await primeiraSincronizacao(); } catch (e) { tratarErro(e); await atualizar(); return estado(); }
    }
    if (await enviar()) await puxar();          // se o envio falhou, não soma outra falha na espera crescente
    return estado();
  }

  // ----- Tempo real (WebSocket) e relógio de reserva -----
  function abrirTempoReal() {
    if (!ativo || parado || ws || !visivel() || !transporte.abrirWS) return;
    const minha = ++geracaoWS;
    try {
      ws = transporte.abrirWS((msg) => { if (msg?.tipo === 'novo') puxar(); }, {
        aoAbrir: () => { wsFalhas = 0; puxar(); },       // reconectou: pode ter perdido avisos
        aoFechar: () => {
          if (minha !== geracaoWS) return;
          ws = null;
          if (!ativo || parado || !visivel()) return;
          wsFalhas += 1;
          timerWS = agendar(() => { timerWS = null; abrirTempoReal(); }, espera(wsFalhas));
        },
      });
    } catch { ws = null; }
  }
  function fecharTempoReal() {
    geracaoWS += 1;
    if (timerWS) { cancelar(timerWS); timerWS = null; }
    const w = ws; ws = null;
    try { w?.fechar?.(); } catch {}
  }
  function ligarRelogio() {
    if (timerRelogio) return;
    timerRelogio = agendar(() => {
      timerRelogio = null;
      if (!ativo || parado || !visivel()) return;
      if (online()) puxar();
      ligarRelogio();
    }, PUXAR_A_CADA);
  }
  function desligarRelogio() { if (timerRelogio) { cancelar(timerRelogio); timerRelogio = null; } }

  // ----- Ciclo de vida -----
  db.aoOutbox = () => { atualizar(); if (ativo && !parado) agendarEnvio(); };

  return {
    estado, atualizar, sincronizarAgora, enviar, puxar, reenviarTudo, chavesSincronizaveis, aplicarRemoto,
    async iniciar() {
      ativo = true; parado = false;
      ultimoOk = (await metaGet('ultimoOk')) || 0;
      await atualizar();
      if (visivel()) { abrirTempoReal(); ligarRelogio(); }
      await sincronizarAgora();
      return estado();
    },
    aoVisivel() { if (!ativo) return; abrirTempoReal(); ligarRelogio(); return sincronizarAgora(); },
    aoOculto() { if (!ativo) return; fecharTempoReal(); desligarRelogio(); return enviar({ keepalive: true }); },
    aoFicarOnline() { if (!ativo) return; falhas = 0; abrirTempoReal(); return sincronizarAgora(); },
    aoFicarOffline() { atualizar(); },
    aoFocar() { if (ativo) return puxar(); },
    parar() {
      ativo = false;
      fecharTempoReal(); desligarRelogio();
      for (const t of [timerEnvio, timerRetry]) if (t) cancelar(t);
      timerEnvio = timerRetry = null;
      db.aoOutbox = null;
    },
  };
}
