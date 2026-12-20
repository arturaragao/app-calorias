// worker/src/sync-logica.js — Lógica PURA da sincronização v45 (sem Cloudflare).
// Recebe um adaptador `sql` com a forma da API SqlStorage do Durable Object:
//   sql.exec(query, ...params) -> cursor com .toArray() e .one()
// Opcional: sql.transacao(fn) (no DO: ctx.storage.transactionSync). Padrão: chama fn direto.

import { mesclavel, mesclarValores } from '../../js/mesclar.js';

const MAX_MUDANCAS = 400;
const HIST_POR_CHAVE = 30;
const HIST_DIAS = 120;
const STORES_FORA = new Set(['photos']); // fotos só no backup do Drive

export class ErroSync extends Error {
  constructor(msg) { super(msg); this.name = 'ErroSync'; }
}

// ---------- Esquema ----------
export function garantirTabelas(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS registros (
    store TEXT NOT NULL, chave TEXT NOT NULL, valor TEXT, excluido INTEGER NOT NULL DEFAULT 0,
    ts INTEGER NOT NULL, aparelho TEXT NOT NULL DEFAULT '', seq INTEGER NOT NULL,
    PRIMARY KEY (store, chave))`);
  sql.exec('CREATE INDEX IF NOT EXISTS idx_registros_seq ON registros(seq)');
  sql.exec(`CREATE TABLE IF NOT EXISTS historico (
    id INTEGER PRIMARY KEY AUTOINCREMENT, store TEXT NOT NULL, chave TEXT NOT NULL, valor TEXT,
    excluido INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL, aparelho TEXT NOT NULL DEFAULT '',
    substituidoEm INTEGER NOT NULL, motivo TEXT NOT NULL)`);
  sql.exec('CREATE INDEX IF NOT EXISTS idx_historico_chave ON historico(store, chave)');
  sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
}

// ---------- Auxiliares ----------
function transacao(sql, fn) {
  return typeof sql.transacao === 'function' ? sql.transacao(fn) : fn();
}

function lerSeq(sql) {
  const l = sql.exec("SELECT v FROM meta WHERE k = 'seq'").toArray();
  return l.length ? Number(l[0].v) : 0;
}

function gravarSeq(sql, seq) {
  sql.exec("INSERT INTO meta (k, v) VALUES ('seq', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", String(seq));
}

function paraHistorico(sql, reg, motivo, agora) {
  sql.exec(
    'INSERT INTO historico (store, chave, valor, excluido, ts, aparelho, substituidoEm, motivo) VALUES (?,?,?,?,?,?,?,?)',
    reg.store, reg.chave, reg.valor, reg.excluido ? 1 : 0, reg.ts, reg.aparelho || '', agora, motivo,
  );
}

function linhaParaObj(l) {
  let valor = null;
  if (l.valor != null) { try { valor = JSON.parse(l.valor); } catch { valor = null; } }
  return { ...l, valor, excluido: l.excluido ? 1 : 0 };
}

// Vence quem tem ts maior; empate: aparelho maior (comparação de string). Determinístico.
function recebidaVence(nova, atual) {
  if (nova.ts !== atual.ts) return nova.ts > atual.ts;
  return nova.aparelho > atual.aparelho;
}

// Mescla por id de item só quando as duas versões são valores de uma store mesclável (nenhuma é exclusão).
function mesclaveis(nova, atual) {
  return mesclavel(nova.store) && !nova.excluido && !atual.excluido && nova.valor != null && atual.valor != null;
}

// ---------- Validação ----------
function validar({ aparelho, mudancas }) {
  if (typeof aparelho !== 'string' || !aparelho) throw new ErroSync('aparelho ausente');
  if (!Array.isArray(mudancas)) throw new ErroSync('mudancas inválidas');
  if (mudancas.length > MAX_MUDANCAS) throw new ErroSync(`máximo de ${MAX_MUDANCAS} mudanças por envio`);
  for (const m of mudancas) {
    if (!m || typeof m !== 'object') throw new ErroSync('mudança inválida');
    if (typeof m.store !== 'string' || !m.store) throw new ErroSync('store inválido');
    if (STORES_FORA.has(m.store)) throw new ErroSync(`store ${m.store} não sincroniza`);
    if (typeof m.chave !== 'string' || !m.chave) throw new ErroSync('chave inválida');
    if (typeof m.ts !== 'number' || !Number.isFinite(m.ts)) throw new ErroSync('ts inválido');
  }
}

// ---------- Aplicar mudanças ----------
// Retorna { ok:[op...], seq, avisar }. Toda mudança recebida entra em `ok` (foi guardada,
// no registro ou no histórico). Tombstone é um registro normal (valor null, excluido=1):
// edição com ts MENOR que o tombstone não ressuscita (vai ao histórico como conflito);
// edição com ts MAIOR depois da exclusão é recriação legítima e vence.
// Reenvio idêntico (mesmo ts e aparelho do registro atual) é idempotente: sem efeito nem ruído no histórico.
export function aplicarMudancas(sql, corpo, agora = Date.now()) {
  validar(corpo);
  const { aparelho, mudancas } = corpo;
  return transacao(sql, () => {
    let seq = lerSeq(sql);
    const ok = [];
    let avisar = false;
    for (const m of mudancas) {
      const excluido = m.excluido ? 1 : 0;
      const nova = {
        store: m.store, chave: m.chave, aparelho, ts: m.ts, excluido,
        valor: excluido || m.valor === undefined || m.valor === null ? null : JSON.stringify(m.valor),
      };
      const atual = sql.exec('SELECT * FROM registros WHERE store = ? AND chave = ?', nova.store, nova.chave).toArray()[0];
      if (!atual) {
        seq += 1;
        sql.exec('INSERT INTO registros (store, chave, valor, excluido, ts, aparelho, seq) VALUES (?,?,?,?,?,?,?)',
          nova.store, nova.chave, nova.valor, excluido, nova.ts, aparelho, seq);
        avisar = true;
      } else if (atual.ts === nova.ts && atual.aparelho === aparelho) {
        // reenvio idempotente
      } else if (recebidaVence(nova, atual)) {
        paraHistorico(sql, atual, 'substituido', agora);
        seq += 1;
        let valor = nova.valor;
        if (mesclaveis(nova, atual)) valor = JSON.stringify(mesclarValores(JSON.parse(nova.valor), JSON.parse(atual.valor)));
        sql.exec('UPDATE registros SET valor=?, excluido=?, ts=?, aparelho=?, seq=? WHERE store=? AND chave=?',
          valor, excluido, nova.ts, aparelho, seq, nova.store, nova.chave);
        avisar = true;
      } else {
        paraHistorico(sql, nova, 'conflito', agora);
        if (mesclaveis(nova, atual)) {
          // a perdedora pode ter itens que a vencedora não tem: mescla (ts/aparelho do vencedor ficam) e manda todos puxarem
          const antes = JSON.parse(atual.valor);
          const mescl = mesclarValores(antes, JSON.parse(nova.valor));
          if (JSON.stringify(mescl) !== JSON.stringify(antes)) {
            seq += 1;
            sql.exec('UPDATE registros SET valor=?, seq=? WHERE store=? AND chave=?', JSON.stringify(mescl), seq, nova.store, nova.chave);
            avisar = true;
          }
        }
      }
      ok.push(m.op);
    }
    gravarSeq(sql, seq);
    return { ok, seq, avisar };
  });
}

// ---------- Puxar ----------
export function puxar(sql, desde = 0, limite = 500) {
  const d = Number.isFinite(Number(desde)) ? Number(desde) : 0;
  const lim = Math.min(Math.max(parseInt(limite, 10) || 500, 1), 1000);
  const linhas = sql.exec(
    'SELECT store, chave, valor, excluido, ts, aparelho, seq FROM registros WHERE seq > ? ORDER BY seq LIMIT ?',
    d, lim + 1,
  ).toArray();
  const mais = linhas.length > lim;
  const mudancas = linhas.slice(0, lim).map(linhaParaObj);
  return { mudancas, seq: mudancas.length ? mudancas[mudancas.length - 1].seq : lerSeq(sql), mais };
}

// ---------- Histórico ----------
const COLS_HIST = 'id, store, chave, valor, excluido, ts, aparelho, substituidoEm, motivo';

export function historico(sql, store, chave) {
  return sql.exec(`SELECT ${COLS_HIST} FROM historico WHERE store = ? AND chave = ? ORDER BY id DESC`, store, chave)
    .toArray().map(linhaParaObj);
}

export function historicoRecentes(sql, limite = 50) {
  const lim = Math.min(Math.max(parseInt(limite, 10) || 50, 1), 200);
  return sql.exec(`SELECT ${COLS_HIST} FROM historico ORDER BY id DESC LIMIT ?`, lim)
    .toArray().map(linhaParaObj);
}

export function estado(sql) {
  const total = sql.exec('SELECT COUNT(*) AS n FROM registros').toArray()[0].n;
  return { seq: lerSeq(sql), total: Number(total) };
}

// ---------- Poda: 30 últimas por chave e no máximo 120 dias ----------
export function podarHistorico(sql, agora = Date.now()) {
  sql.exec('DELETE FROM historico WHERE substituidoEm < ?', agora - HIST_DIAS * 86400000);
  sql.exec(`DELETE FROM historico WHERE id NOT IN (
    SELECT id FROM historico h2 WHERE h2.store = historico.store AND h2.chave = historico.chave
    ORDER BY h2.id DESC LIMIT ${HIST_POR_CHAVE})`);
}
