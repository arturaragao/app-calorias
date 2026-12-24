// sync-rede.js — parte do navegador da sincronização v45: fetch/WebSocket com a sessão do Worker e eventos da janela.
// O núcleo (testado em tests/sync-cliente.test.js) fica em sync.js.

import { lerWorkerUrl, lerSessaoWorker } from './worker-cli.js';
import { criarSync } from './sync.js';

const ID_LS = 'dietaAparelho';
let instancia = null;
let primeiroPullFeito = false;

/** Verdadeiro quando não há sync em tempo real ativo ou o primeiro pull inicial já concluiu. */
export const syncInicialPronto = () => !syncNovoDisponivel() || primeiroPullFeito;

/** Id aleatório fixo deste aparelho (usado no desempate e para não receber o próprio aviso). */
export function aparelhoId() {
  try {
    let id = localStorage.getItem(ID_LS);
    if (!id) { id = Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); localStorage.setItem(ID_LS, id); }
    return id;
  } catch { return 'sem-ls'; }
}

/** Há Worker configurado e sessão válida? Então o sync novo (e não o do Drive) é o meio de sincronizar. */
export const syncNovoDisponivel = () => !!(lerWorkerUrl() && lerSessaoWorker());

export function criarTransporteReal() {
  async function chamar(caminho, opcoes = {}) {
    const url = lerWorkerUrl(), ses = lerSessaoWorker();
    if (!url || !ses) throw Object.assign(new Error('Sem sessão do Worker'), { status: 401 });
    const r = await fetch(url + caminho, { ...opcoes, headers: { Authorization: `Bearer ${ses.token}`, ...(opcoes.headers || {}) } });
    if (!r.ok) throw Object.assign(new Error(`Sincronização: erro ${r.status}`), { status: r.status });
    return r.json();
  }
  return {
    enviar: (body, { keepalive = false } = {}) => chamar('/sync/enviar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive,
    }),
    puxar: (desde, limite = 500) => chamar(`/sync/puxar?desde=${desde}&limite=${limite}`),
    historicoRecentes: (limite = 50) => chamar(`/sync/historico/recentes?limite=${limite}`),
    estado: () => chamar('/sync/estado'),
    abrirWS(aoMensagem, { aoAbrir, aoFechar } = {}) {
      const url = lerWorkerUrl(), ses = lerSessaoWorker();
      if (!url || !ses || typeof WebSocket === 'undefined') throw new Error('WebSocket indisponível');
      const sock = new WebSocket(`${url.replace(/^http/i, 'ws')}/sync/ws?token=${encodeURIComponent(ses.token)}&aparelho=${encodeURIComponent(aparelhoId())}`);
      let ping = null;
      sock.onopen = () => { ping = setInterval(() => { try { sock.send('ping'); } catch {} }, 25000); aoAbrir?.(); };
      sock.onmessage = (ev) => {
        if (typeof ev.data !== 'string' || ev.data === 'pong') return;
        try { aoMensagem(JSON.parse(ev.data)); } catch {}
      };
      sock.onclose = () => { clearInterval(ping); aoFechar?.(); };
      sock.onerror = () => { try { sock.close(); } catch {} };
      return { fechar: () => { clearInterval(ping); sock.onclose = null; try { sock.close(); } catch {} } };
    },
  };
}

/** Cria e inicia o sync real (uma instância por página) e liga os eventos da janela. */
export function iniciarSyncReal({ db, aoAtualizar, aoEstado, mesclarDrive, aoIndisponivel }) {
  if (instancia) return instancia.sync;
  const transporte = criarTransporteReal();
  const sync = criarSync({
    db, transporte, aparelho: aparelhoId(), aoAtualizar, aoEstado, mesclarDrive, aoIndisponivel,
    online: () => navigator.onLine !== false, visivel: () => document.visibilityState !== 'hidden',
  });
  const aoVisibilidade = () => (document.visibilityState === 'hidden' ? sync.aoOculto() : sync.aoVisivel());
  const ouvintes = [
    ['visibilitychange', aoVisibilidade], ['pagehide', () => sync.aoOculto()], ['focus', () => sync.aoFocar()],
    ['online', () => sync.aoFicarOnline()], ['offline', () => sync.aoFicarOffline()],
  ];
  for (const [ev, fn] of ouvintes) window.addEventListener(ev, fn);
  primeiroPullFeito = false;
  instancia = { sync, transporte, desligar() { for (const [ev, fn] of ouvintes) window.removeEventListener(ev, fn); sync.parar(); } };
  sync.iniciar()
    .catch((e) => console.warn('sync:', e?.message || e))
    .finally(() => {
      primeiroPullFeito = true;
      window.dispatchEvent(new CustomEvent('dieta-sync-inicial'));
    });
  return sync;
}

export const syncInstancia = () => instancia?.sync || null;
export const transporteInstancia = () => instancia?.transporte || null;
export function pararSyncReal() { instancia?.desligar(); instancia = null; }
