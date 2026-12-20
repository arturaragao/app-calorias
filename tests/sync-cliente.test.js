// sync-cliente.test.js — sincronização v45 (lado cliente): backend em memória + servidor falso em memória
// com as regras de conflito da spec (mais novo vence, empate pelo aparelho maior, perdedor vai ao histórico, tombstone).
import { criarBackendMemoria, migrar, KV_LOCAIS, SCHEMA_VERSION } from '../js/db.js';
import { criarSync, localVence } from '../js/sync.js';
import { mesclavel, mesclarValores } from '../js/mesclar.js';

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const macrotarefa = () => new Promise((ok) => setTimeout(ok, 0));

// ---------- Servidor falso ----------
function servidorFalso() {
  const registros = new Map(), historico = [], ouvintes = new Set();
  let seq = 0, enviosRecebidos = 0;
  function aplicar(ap, m) {
    const k = `${m.store}|${m.chave}`, at = registros.get(k);
    const novo = { store: m.store, chave: m.chave, valor: clone(m.valor), excluido: !!m.excluido, ts: m.ts, aparelho: ap };
    const vence = !at || m.ts > at.ts || (m.ts === at.ts && ap > at.aparelho);
    const mescla = at && mesclavel(m.store) && !novo.excluido && !at.excluido;   // igual ao servidor real (sync-logica.js)
    if (vence) {
      if (at) historico.push({ ...at, motivo: 'substituido' });
      if (mescla) novo.valor = mesclarValores(novo.valor, clone(at.valor));
      registros.set(k, { ...novo, seq: ++seq });
    } else {
      historico.push({ ...novo, motivo: 'conflito' });
      if (mescla) {
        const m2 = mesclarValores(clone(at.valor), novo.valor);
        if (JSON.stringify(m2) !== JSON.stringify(at.valor)) registros.set(k, { ...at, valor: m2, seq: ++seq });
      }
    }
  }
  return {
    registros, historico, get seq() { return seq; }, get enviosRecebidos() { return enviosRecebidos; },
    transporteDe(aparelho, rede) {
      const checar = () => { if (!rede.on) throw new Error('sem rede'); };
      return {
        async enviar(body) {
          checar(); enviosRecebidos += 1;
          for (const m of body.mudancas) aplicar(body.aparelho, m);
          for (const o of ouvintes) if (o.aparelho !== aparelho && rede.on) o.cb({ tipo: 'novo', seq });
          return { ok: body.mudancas.map((m) => m.op), seq };
        },
        async puxar(desde, limite) {
          checar();
          const todas = [...registros.values()].filter((r) => r.seq > desde).sort((a, b) => a.seq - b.seq);
          return { mudancas: clone(todas.slice(0, limite)), seq, mais: todas.length > limite };
        },
        abrirWS(cb) { const o = { aparelho, cb }; ouvintes.add(o); return { fechar: () => ouvintes.delete(o) }; },
      };
    },
  };
}

function agendadorFalso() {
  const lista = []; let n = 0;
  return {
    lista,
    agendar(fn, ms) { const h = ++n; lista.push({ h, fn, ms }); return h; },
    cancelar(h) { const i = lista.findIndex((x) => x.h === h); if (i >= 0) lista.splice(i, 1); },
    async rodar(ms) { const i = lista.findIndex((x) => x.ms === ms); if (i < 0) return false; const [x] = lista.splice(i, 1); await x.fn(); return true; },
  };
}

function novoAparelho(id, srv, relogio, extras = {}) {
  const db = criarBackendMemoria({ agora: () => relogio.t });
  const rede = { on: true }, sched = agendadorFalso(), atualizacoes = [];
  const criar = (opcoes = {}) => criarSync({
    db, transporte: opcoes.transporte || srv.transporteDe(id, rede), aparelho: id, agora: () => relogio.t,
    agendar: sched.agendar, cancelar: sched.cancelar, online: () => rede.on, aoAtualizar: async () => { atualizacoes.push(relogio.t); }, ...extras,
  });
  return { id, db, rede, sched, atualizacoes, sync: criar(), criar };
}
const editar = async (ap, relogio, t, store, chave, valor) => { relogio.t = t; await ap.db.put(store, chave, valor); };
const excluir = async (ap, relogio, t, store, chave) => { relogio.t = t; await ap.db.del(store, chave); };
const fila = async (ap) => (await ap.db.cru.getAll('outbox')).map(([k]) => k).sort();
const val = (ap, store, chave) => ap.db.cru.get(store, chave);

export async function testes(t, eq) {
  t('v45 migração 3→4 é pura e sobe schemaVersion', () => {
    const e = migrar({ kv: { perfil: { peso: 80 }, meta: { schemaVersion: 3 } } }, 3, 4);
    eq(e.kv.meta.schemaVersion, 4); eq(e.kv.perfil.peso, 80); eq(SCHEMA_VERSION, 4);
  });

  t('v45 desempate: aparelho maior vence', () => {
    eq(localVence(5, 'a', 4, 'z'), true); eq(localVence(4, 'a', 5, 'z'), false);
    eq(localVence(5, 'b', 5, 'a'), true); eq(localVence(5, 'a', 5, 'b'), false);
  });

  t('v45 fotos e chaves locais de kv não entram na outbox; treinoAtivo entra', async () => {
    const r = { t: 100 }, A = novoAparelho('A', servidorFalso(), r);
    await A.db.put('kv', 'meta', { x: 1 });
    await A.db.put('kv', 'drive', { x: 1 });
    await A.db.put('photos', 'p1', { fotos: [] });
    for (const k of KV_LOCAIS) await A.db.put('kv', k, { k });
    eq(await fila(A), []);
    await A.db.put('kv', 'treinoAtivo', { id: 't1' });
    await A.db.put('diary', '2026-01-01', { refeicoes: {} });
    eq(await fila(A), ['diary|2026-01-01', 'kv|treinoAtivo']);
  });

  t('v45 outbox coalesce por chave e replaceStore registra exclusões', async () => {
    const r = { t: 100 }, A = novoAparelho('A', servidorFalso(), r);
    await editar(A, r, 100, 'weights', 'a', { kg: 1 });
    await editar(A, r, 200, 'weights', 'a', { kg: 2 });
    eq(await fila(A), ['weights|a']);
    eq((await A.db.cru.get('outbox', 'weights|a')).ts, 200);
    await A.db.replaceStore('weights', [['b', { kg: 3 }]]);
    eq(await fila(A), ['weights|a', 'weights|b']);
    eq((await A.db.cru.get('outbox', 'weights|a')).excluido, true);
  });

  t('v45 envio leva o valor ATUAL, esvazia a fila e o outro aparelho recebe sem voltar à outbox', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    await editar(A, r, 200, 'diary', 'd1', { n: 1 });
    await editar(A, r, 300, 'diary', 'd1', { n: 2 });
    await A.sync.enviar();
    eq(await fila(A), []);
    eq(srv.registros.get('diary|d1').valor, { n: 2 });
    await macrotarefa();                       // aviso do WebSocket → B puxa sozinho
    eq(await val(B, 'diary', 'd1'), { n: 2 });
    eq(await fila(B), []);                      // mudança remota não volta para a outbox
    const envios = srv.enviosRecebidos;
    await B.sync.sincronizarAgora();
    eq(srv.enviosRecebidos, envios);            // e B não reenvia nada
    eq(B.atualizacoes.length >= 1, true);
    eq(A.sync.estado().estado, 'ok');
  });

  t('v45 dois aparelhos editando offline convergem e nenhuma versão some (A sobe primeiro)', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    A.rede.on = false; B.rede.on = false;
    await editar(A, r, 1000, 'diary', 'x', { v: 'A' });
    await editar(B, r, 2000, 'diary', 'x', { v: 'B' });
    A.rede.on = true; await A.sync.sincronizarAgora();
    B.rede.on = true; await B.sync.sincronizarAgora();
    await A.sync.sincronizarAgora();
    eq(await val(A, 'diary', 'x'), { v: 'B' }); eq(await val(B, 'diary', 'x'), { v: 'B' });
    eq(srv.registros.get('diary|x').valor, { v: 'B' });
    eq(srv.historico.some((h) => h.chave === 'x' && h.valor?.v === 'A'), true);
    eq(await fila(A), []); eq(await fila(B), []);
  });

  t('v45 dois aparelhos offline convergem (B sobe primeiro: A perde e vai ao histórico)', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    A.rede.on = false; B.rede.on = false;
    await editar(A, r, 1000, 'diary', 'x', { v: 'A' });
    await editar(B, r, 2000, 'diary', 'x', { v: 'B' });
    B.rede.on = true; await B.sync.sincronizarAgora();
    A.rede.on = true; await A.sync.sincronizarAgora();
    eq(await val(A, 'diary', 'x'), { v: 'B' }); eq(await val(B, 'diary', 'x'), { v: 'B' });
    eq(srv.historico.some((h) => h.valor?.v === 'A' && h.motivo === 'conflito'), true);
  });

  t('v45 puxar antes de enviar: versão local mais antiga é guardada (snapshot) e vai ao histórico', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    A.rede.on = false;
    await editar(A, r, 1000, 'weights', 'x', { v: 'A' });
    await editar(B, r, 2000, 'weights', 'x', { v: 'B' }); await B.sync.enviar();
    A.rede.on = true;
    await A.sync.puxar();                                   // remoto mais novo: grava o remoto, guarda o local na fila
    eq(await val(A, 'weights', 'x'), { v: 'B' });
    eq(await fila(A), ['weights|x']);
    await A.sync.enviar();
    eq(await fila(A), []);
    eq(srv.registros.get('weights|x').valor, { v: 'B' });
    eq(srv.historico.some((h) => h.valor?.v === 'A'), true);
  });

  t('v45 exclusão num aparelho e edição no outro (exclusão mais nova vence; edição mais nova vence)', async () => {
    for (const [tDel, tEd, esperado] of [[3000, 2000, undefined], [2000, 3000, { v: 'editado' }]]) {
      const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
      await A.sync.iniciar(); await B.sync.iniciar();
      await editar(A, r, 500, 'recipes', 'r1', { v: 'orig' }); await A.sync.enviar(); await B.sync.puxar();
      A.rede.on = false; B.rede.on = false;
      await excluir(A, r, tDel, 'recipes', 'r1');
      await editar(B, r, tEd, 'recipes', 'r1', { v: 'editado' });
      A.rede.on = true; await A.sync.sincronizarAgora();
      B.rede.on = true; await B.sync.sincronizarAgora();
      await A.sync.sincronizarAgora();
      eq(await val(A, 'recipes', 'r1'), esperado); eq(await val(B, 'recipes', 'r1'), esperado);
      eq(srv.historico.length >= 2, true);               // a versão original e a perdedora ficaram guardadas
    }
  });

  t('v45 outbox persiste ao "recarregar" (novo sync sobre o mesmo banco)', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    A.rede.on = false;
    await A.sync.iniciar();
    await editar(A, r, 500, 'water', '2026-01-01', { ml: 500 });
    eq(await fila(A), ['water|2026-01-01']);
    A.sync.parar();
    const recarregado = A.criar();                          // app reaberto: mesmo IndexedDB, sync novo
    eq(await fila(A), ['water|2026-01-01']);
    A.rede.on = true;
    await recarregado.iniciar();
    eq(srv.registros.get('water|2026-01-01').valor, { ml: 500 });
    eq(await fila(A), []);
  });

  t('v45 treino ativo sincroniza entre aparelhos', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    await editar(A, r, 500, 'kv', 'treinoAtivo', { id: 't1', series: [1] });
    await A.sync.enviar(); await macrotarefa();
    eq(await val(B, 'kv', 'treinoAtivo'), { id: 't1', series: [1] });
    await excluir(A, r, 600, 'kv', 'treinoAtivo'); await A.sync.enviar(); await macrotarefa();
    eq(await val(B, 'kv', 'treinoAtivo'), undefined);
  });

  t('v45 primeira vez: servidor vazio sobe tudo em lotes; servidor com dados puxa e sobe só o que falta/difere', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    for (let i = 0; i < 450; i++) await A.db.cru.put('diary', `d${i}`, { i });
    await A.db.cru.put('kv', 'perfil', { peso: 80 });
    await A.db.cru.put('kv', 'meta', { local: true });
    let drive = 0;
    A.sync.parar();
    const A2 = A.criar(); await A2.iniciar();
    eq(srv.registros.size, 451);                              // 450 diary + perfil (meta é local)
    eq(srv.registros.has('kv|meta'), false);
    eq(await fila(A), []);
    // aparelho novo com dados próprios (um igual, um diferente, um só dele) e Drive para mesclar
    r.t = 5000;
    const B = novoAparelho('B', srv, r, { mesclarDrive: async () => { drive += 1; throw new Error('Drive fora do ar'); } });
    await B.db.cru.put('kv', 'perfil', { peso: 80 });
    await B.db.cru.put('diary', 'd1', { i: 'diferente' });
    await B.db.cru.put('diary', 'so-b', { i: 'b' });
    await B.sync.iniciar();
    eq(drive, 1);                                              // falha do Drive não bloqueia
    eq((await B.db.cru.getAll('diary')).length, 451);
    eq(srv.registros.get('diary|so-b').valor, { i: 'b' });
    eq(srv.registros.get('diary|d1').valor, { i: 'diferente' });   // mudança normal (ts mais novo)
    eq(srv.historico.some((h) => h.chave === 'd1' && h.valor?.i === 1), true);   // a versão antiga ficou no histórico
    eq(await fila(B), []);
  });

  t('v45 envio: entrada alterada durante o envio não é removida da fila', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    await A.sync.iniciar();
    const real = srv.transporteDe('A', A.rede);
    const sync = A.criar({ transporte: { ...real, async enviar(b) { const res = await real.enviar(b); r.t = 900; await A.db.put('weights', 'w', { kg: 2 }); return res; } } });
    await editar(A, r, 500, 'weights', 'w', { kg: 1 });
    await sync.enviar();
    eq(await fila(A), ['weights|w']);                          // a edição nova continua pendente
    eq((await A.db.cru.get('outbox', 'weights|w')).ts, 900);
  });

  t('v45 retentativa com espera crescente e indicador honesto (offline → pendente → ok)', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    await A.sync.iniciar();
    eq(A.sync.estado().estado, 'ok');
    A.rede.on = false;
    await editar(A, r, 500, 'weights', 'w', { kg: 1 });
    eq(A.sync.estado().estado, 'offline'); eq(A.sync.estado().pendentes, 1);
    A.rede.on = true;                                          // voltou, mas o servidor recusa
    srv.travado = true;
    const real = srv.transporteDe('A', { on: false });          // transporte que sempre falha
    const quebrado = A.criar({ transporte: real });
    await quebrado.enviar();
    eq(quebrado.estado().estado, 'pendente');
    eq(A.sched.lista.some((x) => x.ms === 1000), true);          // 1ª retentativa em 1 s
    await A.sched.rodar(1000);
    eq(A.sched.lista.some((x) => x.ms === 2000), true);          // depois 2 s
    // rede boa: sincroniza e confirma
    const bom = A.criar(); await bom.sincronizarAgora();
    eq(bom.estado().estado, 'ok'); eq(bom.estado().pendentes, 0);
    eq(srv.registros.get('weights|w').valor, { kg: 1 });
  });

  t('v45 503 do servidor avisa indisponibilidade (cai para o Drive)', async () => {
    const r = { t: 100 }; let aviso = 0;
    const A = novoAparelho('A', servidorFalso(), r, { aoIndisponivel: () => { aviso += 1; } });
    const sync = A.criar({ transporte: { enviar: async () => { throw Object.assign(new Error('503'), { status: 503 }); }, puxar: async () => { throw Object.assign(new Error('503'), { status: 503 }); } } });
    await sync.iniciar();
    eq(aviso >= 1, true);
  });

  t('v45 restaurar backup: chaves que o backup não tem viram exclusão no servidor e não reaparecem', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    await editar(A, r, 200, 'diary', 'd1', { n: 1 }); await editar(A, r, 200, 'diary', 'd2', { n: 2 });
    await A.sync.enviar(); await B.sync.puxar();
    const antes = await A.sync.chavesSincronizaveis();
    r.t = 500;
    await A.db.cru.del('diary', 'd2');                       // "restauração" sem gancho: o backup só tem d1
    await A.db.cru.put('diary', 'd1', { n: 'restaurado' });
    await A.sync.reenviarTudo(antes);
    await A.sync.enviar(); await B.sync.puxar(); await A.sync.puxar();
    eq(srv.registros.get('diary|d2').excluido, true);
    eq(await val(B, 'diary', 'd2'), undefined); eq(await val(A, 'diary', 'd2'), undefined);
    eq(await val(B, 'diary', 'd1'), { n: 'restaurado' });
  });

  t('v45 primeira sincronização: tombstone remoto não apaga dado local (servidor decide, nada se perde)', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    srv.registros.set('diary|d9', { store: 'diary', chave: 'd9', valor: null, excluido: true, ts: 50, aparelho: 'Z', seq: 1 });
    await A.db.cru.put('diary', 'd9', { n: 'meu' });
    r.t = 1000;
    await A.sync.iniciar();
    eq(await val(A, 'diary', 'd9'), { n: 'meu' });
    eq(srv.registros.get('diary|d9').valor, { n: 'meu' });
    eq(srv.historico.some((h) => h.chave === 'd9' && h.excluido), true);
  });

  t('v45 corrida: gravação do usuário durante aplicarRemoto não é sobrescrita', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    await editar(A, r, 100, 'diary', 'x', { v: 'velho' });
    const get = A.db.cru.get; let disparou = false;
    A.db.cru.get = async (s, k) => { const v = await get(s, k); if (s === 'diary' && !disparou) { disparou = true; r.t = 5000; await A.db.put('diary', 'x', { v: 'usuario' }); } return v; };
    const mudou = await A.sync.aplicarRemoto({ store: 'diary', chave: 'x', valor: { v: 'remoto' }, excluido: false, ts: 3000, aparelho: 'B', seq: 1 });
    A.db.cru.get = get;
    eq(mudou, false);
    eq(await val(A, 'diary', 'x'), { v: 'usuario' });
    eq((await A.db.cru.get('outbox', 'diary|x')).ts, 5000);
  });

  t('v45 erro 400 de um item vai para rejeitados e a fila segue; 413 divide o lote', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r);
    await A.sync.iniciar();
    const real = srv.transporteDe('A', A.rede), tamanhos = [];
    const sync = A.criar({ transporte: { ...real, async enviar(b) {
      tamanhos.push(b.mudancas.length);
      if (b.mudancas.length > 2) throw Object.assign(new Error('grande'), { status: 413 });
      if (b.mudancas.some((m) => m.chave === 'ruim')) throw Object.assign(new Error('ruim'), { status: 400 });
      return real.enviar(b);
    } } });
    for (const k of ['a', 'b', 'ruim', 'c']) await editar(A, r, 200, 'weights', k, { k });
    await sync.enviar();
    eq(await fila(A), []);
    eq(srv.registros.has('weights|c'), true); eq(srv.registros.has('weights|ruim'), false);
    eq((await A.db.cru.get('syncMeta', 'rejeitados')).length, 1);
    eq(tamanhos[0], 4); eq(tamanhos.includes(2), true);
  });

  const dia = (...itens) => ({ data: '2026-12-20', nomes: {}, refeicoes: { almoco: itens } });
  const item = (id, ts = 50) => ({ id, ts, nome: id });
  const ids = (v) => (v?.refeicoes?.almoco || []).map((i) => i.id).sort();

  t('v48 2 aparelhos offline adicionam itens diferentes no mesmo dia: ambos convergem com os 2 itens', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    A.rede.on = false; B.rede.on = false;
    await editar(A, r, 1000, 'diary', 'd', dia(item('a1', 1000)));
    await editar(B, r, 2000, 'diary', 'd', dia(item('b1', 2000)));
    A.rede.on = true; await A.sync.sincronizarAgora();
    B.rede.on = true; await B.sync.sincronizarAgora();
    r.t = 3000; await A.sync.sincronizarAgora(); await B.sync.sincronizarAgora(); await A.sync.sincronizarAgora();
    eq(ids(await val(A, 'diary', 'd')), ['a1', 'b1']); eq(ids(await val(B, 'diary', 'd')), ['a1', 'b1']);
    eq(ids(srv.registros.get('diary|d').valor), ['a1', 'b1']);
    eq(await fila(A), []); eq(await fila(B), []);
  });

  t('v48 um aparelho apaga o item X enquanto o outro adiciona Y: convergem sem X e com Y', async () => {
    const r = { t: 100 }, srv = servidorFalso(), A = novoAparelho('A', srv, r), B = novoAparelho('B', srv, r);
    await A.sync.iniciar(); await B.sync.iniciar();
    await editar(A, r, 200, 'diary', 'd', dia(item('x', 200), item('k', 200)));
    await A.sync.enviar(); await macrotarefa();
    eq(ids(await val(B, 'diary', 'd')), ['k', 'x']);
    A.rede.on = false; B.rede.on = false;
    await editar(A, r, 1000, 'diary', 'd', dia(item('k', 200)));                                    // A apaga X
    await editar(B, r, 2000, 'diary', 'd', dia(item('x', 200), item('k', 200), item('y', 2000)));   // B adiciona Y
    for (const ap of [A, B]) { ap.rede.on = true; await ap.sync.sincronizarAgora(); }
    r.t = 3000; await A.sync.sincronizarAgora(); await B.sync.sincronizarAgora(); await A.sync.sincronizarAgora();
    eq(ids(await val(A, 'diary', 'd')), ['k', 'y']); eq(ids(await val(B, 'diary', 'd')), ['k', 'y']);
    eq(ids(srv.registros.get('diary|d').valor), ['k', 'y']);
  });
}
