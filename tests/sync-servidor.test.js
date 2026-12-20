// tests/sync-servidor.test.js — lógica do servidor de sync com SQLite REAL do Node.
import { DatabaseSync } from 'node:sqlite';
import {
  garantirTabelas, aplicarMudancas, puxar, historico, historicoRecentes, estado, podarHistorico,
} from '../worker/src/sync-logica.js';

// Adaptador que imita SqlStorage: exec(q, ...p) -> { toArray(), one() }
export function novoSql() {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(q, ...p) {
      const st = db.prepare(q);
      const linhas = /^\s*(SELECT|PRAGMA)/i.test(q) ? st.all(...p).map((l) => ({ ...l })) : (st.run(...p), []);
      return { toArray: () => linhas, one: () => linhas[0], [Symbol.iterator]: () => linhas[Symbol.iterator]() };
    },
    transacao(fn) {
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  garantirTabelas(sql);
  return sql;
}

const mud = (op, chave, valor, ts, extra = {}) => ({ op, store: 'diario', chave, valor, excluido: 0, ts, ...extra });
const lerReg = (sql, chave) => puxar(sql, 0, 1000).mudancas.find((m) => m.chave === chave);

export async function testes(t, eq) {
  t('sync-servidor: mais novo vence e a versão substituída vai ao histórico', async () => {
    const sql = novoSql();
    aplicarMudancas(sql, { aparelho: 'A', mudancas: [mud(1, 'k', { v: 1 }, 100)] }, 1000);
    const r = aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(2, 'k', { v: 2 }, 200)] }, 2000);
    eq(r.ok, [2], 'op em ok');
    eq(r.avisar, true, 'avisar');
    eq(lerReg(sql, 'k').valor, { v: 2 }, 'vencedor');
    const h = historico(sql, 'diario', 'k');
    eq(h.length, 1, 'uma versão no histórico');
    eq(h[0].motivo, 'substituido', 'motivo');
    eq(h[0].valor, { v: 1 }, 'valor antigo');
  });

  t('sync-servidor: mais antigo vai ao histórico como conflito e o op ainda volta em ok', async () => {
    const sql = novoSql();
    aplicarMudancas(sql, { aparelho: 'A', mudancas: [mud(1, 'k', { v: 'novo' }, 500)] }, 1);
    const r = aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(7, 'k', { v: 'velho' }, 100)] }, 2);
    eq(r.ok, [7], 'op em ok');
    eq(r.avisar, false, 'nada mudou, não avisa');
    eq(lerReg(sql, 'k').valor, { v: 'novo' }, 'registro intacto');
    const h = historico(sql, 'diario', 'k');
    eq(h.length, 1, 'perdedora guardada');
    eq(h[0].motivo, 'conflito', 'motivo');
    eq(h[0].valor, { v: 'velho' }, 'valor da perdedora');
  });

  t('sync-servidor: tombstone não ressuscita com edição mais antiga; recriação mais nova vence', async () => {
    const sql = novoSql();
    aplicarMudancas(sql, { aparelho: 'A', mudancas: [{ op: 1, store: 'diario', chave: 'k', valor: null, excluido: 1, ts: 300 }] }, 1);
    aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(2, 'k', { v: 'edit' }, 200)] }, 2);
    let reg = lerReg(sql, 'k');
    eq(reg.excluido, 1, 'continua excluído');
    eq(reg.valor, null, 'sem valor');
    eq(historico(sql, 'diario', 'k')[0].motivo, 'conflito', 'edição velha no histórico');
    aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(3, 'k', { v: 'recriado' }, 400)] }, 3);
    reg = lerReg(sql, 'k');
    eq(reg.excluido, 0, 'recriado');
    eq(reg.valor, { v: 'recriado' }, 'valor recriado');
  });

  t('sync-servidor: empate de ts é determinístico pelo aparelho (ordem inversa dá o mesmo)', async () => {
    const a = novoSql(); const b = novoSql();
    const doA = { aparelho: 'A', mudancas: [mud(1, 'k', { de: 'A' }, 100)] };
    const doB = { aparelho: 'B', mudancas: [mud(1, 'k', { de: 'B' }, 100)] };
    aplicarMudancas(a, doA, 1); aplicarMudancas(a, doB, 2);
    aplicarMudancas(b, doB, 1); aplicarMudancas(b, doA, 2);
    eq(lerReg(a, 'k').valor, { de: 'B' }, 'aparelho maior vence (A->B)');
    eq(lerReg(b, 'k').valor, { de: 'B' }, 'aparelho maior vence (B->A)');
    eq(historico(a, 'diario', 'k').length, 1, 'perdedora guardada em A');
    eq(historico(b, 'diario', 'k').length, 1, 'perdedora guardada em B');
  });

  t('sync-servidor: reenvio idêntico é idempotente', async () => {
    const sql = novoSql();
    const env = { aparelho: 'A', mudancas: [mud(1, 'k', { v: 1 }, 100)] };
    aplicarMudancas(sql, env, 1);
    const r = aplicarMudancas(sql, env, 2);
    eq(r.ok, [1], 'ok');
    eq(r.seq, 1, 'seq não sobe');
    eq(historico(sql, 'diario', 'k').length, 0, 'sem ruído no histórico');
  });

  t('sync-servidor: puxar desde seq com paginação e ordem por seq', async () => {
    const sql = novoSql();
    const muds = [];
    for (let i = 1; i <= 5; i++) muds.push(mud(i, `k${i}`, { i }, i));
    aplicarMudancas(sql, { aparelho: 'A', mudancas: muds }, 1);
    aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(9, 'k2', { i: 'novo' }, 99)] }, 2); // k2 vira seq 6
    const p1 = puxar(sql, 0, 3);
    eq(p1.mais, true, 'há mais');
    eq(p1.mudancas.map((m) => m.chave), ['k1', 'k3', 'k4'], 'ordem por seq (k2 foi para o fim)');
    const p2 = puxar(sql, p1.seq, 3);
    eq(p2.mais, false, 'acabou');
    eq(p2.mudancas.map((m) => m.chave), ['k5', 'k2'], 'resto');
    eq(p2.seq, 6, 'seq final');
    eq(puxar(sql, 6, 3).mudancas.length, 0, 'nada novo');
    eq(estado(sql), { seq: 6, total: 5 }, 'estado');
  });

  t('sync-servidor: validação (photos, >400, ts, chave)', async () => {
    const sql = novoSql();
    const falha = (corpo) => { try { aplicarMudancas(sql, corpo, 1); return false; } catch { return true; } };
    eq(falha({ aparelho: 'A', mudancas: [{ op: 1, store: 'photos', chave: 'x', valor: null, ts: 1 }] }), true, 'photos rejeitado');
    const muitas = Array.from({ length: 401 }, (_, i) => mud(i, `k${i}`, {}, 1));
    eq(falha({ aparelho: 'A', mudancas: muitas }), true, '401 rejeitado');
    eq(falha({ aparelho: 'A', mudancas: muitas.slice(0, 400) }), false, '400 aceito');
    eq(falha({ aparelho: 'A', mudancas: [mud(1, 'k', {}, NaN)] }), true, 'ts inválido');
    eq(falha({ aparelho: 'A', mudancas: [mud(1, '', {}, 1)] }), true, 'chave vazia');
    eq(estado(sql).total, 400, 'o lote rejeitado não gravou nada');
  });

  t('sync-servidor: poda mantém 30 por chave e descarta o que passa de 120 dias', async () => {
    const sql = novoSql();
    const DIA = 86400000;
    for (let i = 1; i <= 40; i++) {
      aplicarMudancas(sql, { aparelho: 'A', mudancas: [mud(i, 'k', { i }, i)] }, 1000 + i);
    }
    eq(historico(sql, 'diario', 'k').length, 39, 'antes da poda');
    podarHistorico(sql, 2000);
    const h = historico(sql, 'diario', 'k');
    eq(h.length, 30, 'só 30');
    eq(h[0].valor, { i: 39 }, 'mantém as mais recentes');
    podarHistorico(sql, 1040 + 121 * DIA);
    eq(historicoRecentes(sql, 50).length, 0, 'tudo passou de 120 dias');
  });
}
