// tests/sync-mesclar.test.js — mesclagem por id de item (js/mesclar.js) e seu uso no servidor de sync.
import { idsDeItens, marcarApagados, mesclarValores, mesclavel, MAX_APAGADOS } from '../js/mesclar.js';
import { aplicarMudancas, puxar, historico } from '../worker/src/sync-logica.js';
import { novoSql } from './sync-servidor.test.js';

const it = (id, ts = 10) => ({ id, ts, nome: id });
const dia = (itens, extra = {}) => ({ data: '2026-12-20', refeicoes: { almoco: itens }, ...extra });
const idsAlmoco = (v) => v.refeicoes.almoco.map((i) => i.id);
const mud = (op, valor, ts, extra = {}) => ({ op, store: 'diary', chave: '2026-12-20', valor, excluido: 0, ts, ...extra });
const ler = (sql) => puxar(sql, 0, 100).mudancas.find((m) => m.chave === '2026-12-20');

export async function testes(t, eq) {
  t('mesclar: só o diário é mesclável; idsDeItens acha ids em listas aninhadas', () => {
    eq(mesclavel('diary'), true); eq(mesclavel('weights'), false); eq(mesclavel('kv'), false);
    eq([...idsDeItens(dia([it('a'), it('b')]))].sort(), ['a', 'b']);
    eq([...idsDeItens({ l: [1, 2], m: [{ x: 1 }], n: [it('c')] })], ['c']);   // lista mista ou sem id não conta
  });

  t('mesclar: união por id (ordem do vencedor, depois os só do perdedor); mesmo id = versão do vencedor', () => {
    const v = dia([{ ...it('a'), nome: 'novo' }, it('b')]), p = dia([it('c'), it('a'), it('d')]);
    const r = mesclarValores(v, p);
    eq(idsAlmoco(r), ['a', 'b', 'c', 'd']);
    eq(r.refeicoes.almoco[0].nome, 'novo');
  });

  t('mesclar: chaves extras do perdedor entram; escalar do vencedor; lado nulo devolve o outro', () => {
    const r = mesclarValores({ a: 1, nomes: { x: 'V' } }, { a: 2, b: 3, nomes: { x: 'P', y: 'Q' } });
    eq(r, { a: 1, nomes: { x: 'V', y: 'Q' }, b: 3 });
    eq(mesclarValores(null, { a: 1 }), { a: 1 }); eq(mesclarValores({ a: 1 }, undefined), { a: 1 });
  });

  t('mesclar: item apagado não ressuscita; recriado com ts maior volta', () => {
    const antigo = dia([it('x'), it('k')]);
    const novo = marcarApagados(antigo, dia([it('k')]), 500);
    eq(novo._apagados, { x: 500 });
    eq(idsAlmoco(mesclarValores(novo, antigo)), ['k']);                        // o outro lado ainda tinha X
    eq(idsAlmoco(mesclarValores(antigo, novo)), ['k']);                        // vale nos dois sentidos
    const volta = dia([it('k'), { id: 'x', ts: 900 }]);
    eq(idsAlmoco(mesclarValores(volta, novo)), ['k', 'x']);                    // recriado depois da exclusão
  });

  t('mesclar: marcarApagados não suja valor sem exclusão, ignora não-objetos e tira da marca o que voltou', () => {
    const novo = dia([it('a')]);
    eq(marcarApagados(dia([it('a')]), novo, 1) === novo, true);
    eq(marcarApagados(undefined, novo, 1) === novo, true);
    eq(marcarApagados(1, 2, 1), 2);
    const comMarca = marcarApagados(dia([it('x')]), dia([]), 5);
    eq(comMarca._apagados, { x: 5 });
    eq(marcarApagados(comMarca, dia([it('x')]), 9).hasOwnProperty('_apagados'), false);   // desfazer a exclusão
  });

  t('mesclar: poda _apagados em 300, mantendo as mais recentes', () => {
    const muitos = Array.from({ length: 350 }, (_, i) => it(`i${i}`));
    const r = marcarApagados(dia(muitos), dia([]), 1000);
    const antes = Object.fromEntries(muitos.map((m, i) => [m.id, i]));       // marcas antigas com ts 0..349
    const r2 = marcarApagados(dia([]), dia([], { _apagados: antes }), 1000);
    eq(Object.keys(r._apagados).length, MAX_APAGADOS);
    eq(Object.keys(r2._apagados).length, MAX_APAGADOS);
    eq(r2._apagados.i349, 349); eq('i0' in r2._apagados, false);
  });

  t('sync-servidor: dois envios do mesmo dia com itens diferentes ficam os dois', () => {
    const sql = novoSql();
    aplicarMudancas(sql, { aparelho: 'A', mudancas: [mud(1, dia([it('a')]), 100)] }, 1000);
    const r1 = aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(2, dia([it('b')]), 200)] }, 2000);   // vencedora
    eq(idsAlmoco(ler(sql).valor), ['b', 'a']); eq(ler(sql).ts, 200); eq(r1.avisar, true);
    const seq0 = ler(sql).seq;
    const r2 = aplicarMudancas(sql, { aparelho: 'C', mudancas: [mud(3, dia([it('c')]), 150)] }, 3000);  // perdedora: mescla e manda puxar
    eq(idsAlmoco(ler(sql).valor), ['b', 'a', 'c']); eq(ler(sql).ts, 200); eq(ler(sql).aparelho, 'B');
    eq(r2.avisar, true); eq(ler(sql).seq > seq0, true);
    eq(historico(sql, 'diary', '2026-12-20').some((h) => h.motivo === 'conflito'), true);
  });

  t('sync-servidor: exclusão num aparelho + adição no outro: apagado não volta e o novo fica', () => {
    const sql = novoSql();
    aplicarMudancas(sql, { aparelho: 'A', mudancas: [mud(1, dia([it('x'), it('k')]), 100)] }, 1000);
    const apagou = marcarApagados(dia([it('x'), it('k')]), dia([it('k')]), 150);
    aplicarMudancas(sql, { aparelho: 'A', mudancas: [mud(2, apagou, 150)] }, 1500);
    aplicarMudancas(sql, { aparelho: 'B', mudancas: [mud(3, dia([it('x'), it('k'), it('y', 120)]), 120)] }, 2000);   // B, mais antigo, ainda tinha X
    eq(idsAlmoco(ler(sql).valor).sort(), ['k', 'y']);
  });

  t('sync-servidor: reenvio idempotente não sobe seq; mescla repetida da perdedora também não', () => {
    const sql = novoSql();
    const env = (ap, ts, valor, op) => aplicarMudancas(sql, { aparelho: ap, mudancas: [mud(op, valor, ts)] }, 1000);
    env('A', 100, dia([it('a')]), 1); env('B', 200, dia([it('b')]), 2); env('A', 100, dia([it('a')]), 1);
    const seq = ler(sql).seq;
    const r = env('B', 200, dia([it('b')]), 2);
    eq(ler(sql).seq, seq); eq(r.avisar, false);
    const r2 = env('A', 100, dia([it('a')]), 1);                          // perdedora de novo: já está dentro da mescla
    eq(ler(sql).seq, seq); eq(r2.avisar, false);
  });
}
