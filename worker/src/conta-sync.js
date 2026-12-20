// worker/src/conta-sync.js — Durable Object (SQLite) que guarda os registros de UMA conta.
// Classe simples (sem 'cloudflare:workers'): o runtime aceita DO via fetch/WebSocket sem RPC, e o módulo pode ser importado no Node (testes).
import {
  garantirTabelas, aplicarMudancas, puxar, historico, historicoRecentes, estado, podarHistorico, ErroSync,
} from './sync-logica.js';

const PODAR_A_CADA = 50; // envios

function resp(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export class ContaSync {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.envios = 0;
    // Adaptador: SqlStorage + transação síncrona do DO.
    const armazem = ctx.storage;
    this.sql = {
      exec: (q, ...p) => armazem.sql.exec(q, ...p),
      transacao: (fn) => armazem.transactionSync(fn),
    };
    ctx.blockConcurrencyWhile(async () => garantirTabelas(this.sql));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const rota = url.pathname;

    // ---- WebSocket (hibernação), tag = aparelho ----
    if (rota === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return resp({ erro: 'Esperado WebSocket.' }, 426);
      const par = new WebSocketPair();
      const [cliente, servidor] = Object.values(par);
      const aparelho = (url.searchParams.get('aparelho') || 'anonimo').slice(0, 64);
      this.ctx.acceptWebSocket(servidor, [aparelho]);
      return new Response(null, { status: 101, webSocket: cliente });
    }

    try {
      if (rota === '/enviar' && request.method === 'POST') {
        const corpo = await request.json().catch(() => null);
        if (!corpo) return resp({ erro: 'JSON inválido.' }, 400);
        const r = aplicarMudancas(this.sql, corpo, Date.now());
        if (r.avisar) this.avisarOutros(corpo.aparelho, r.seq);
        this.envios += 1;
        if (this.envios % PODAR_A_CADA === 0) podarHistorico(this.sql, Date.now());
        return resp({ ok: r.ok, seq: r.seq });
      }
      if (rota === '/puxar') {
        return resp(puxar(this.sql, url.searchParams.get('desde') || 0, url.searchParams.get('limite') || 500));
      }
      if (rota === '/historico/recentes') {
        return resp({ itens: historicoRecentes(this.sql, url.searchParams.get('limite') || 50) });
      }
      if (rota === '/historico') {
        const store = url.searchParams.get('store');
        const chave = url.searchParams.get('chave');
        if (!store || !chave) return resp({ erro: 'store e chave são obrigatórios.' }, 400);
        return resp({ itens: historico(this.sql, store, chave) });
      }
      if (rota === '/estado') return resp(estado(this.sql));
    } catch (e) {
      if (e instanceof ErroSync) return resp({ erro: e.message }, 400);
      throw e;
    }
    return resp({ erro: 'Rota não encontrada.' }, 404);
  }

  // Avisa todos os aparelhos da conta, exceto o que enviou.
  avisarOutros(aparelhoOrigem, seq) {
    const msg = JSON.stringify({ tipo: 'novo', seq });
    for (const ws of this.ctx.getWebSockets()) {
      if (this.ctx.getTags(ws).includes(aparelhoOrigem)) continue;
      try { ws.send(msg); } catch { /* socket caiu; será limpo no close */ }
    }
  }

  webSocketMessage(ws, mensagem) {
    if (mensagem === 'ping') { try { ws.send('pong'); } catch { /* ignora */ } }
  }

  webSocketClose(ws, codigo) {
    try { ws.close(codigo || 1000, 'fechado'); } catch { /* já fechado */ }
  }

  webSocketError(ws) {
    try { ws.close(1011, 'erro'); } catch { /* já fechado */ }
  }
}
