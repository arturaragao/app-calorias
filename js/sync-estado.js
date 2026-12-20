// sync-estado.js — regras puras do indicador de sincronização e da decisão de obter a sessão do Worker (testadas em tests/run.js).

const QUINZE_DIAS = 15 * 24 * 3600 * 1000;
const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

/**
 * Cor e texto da bolinha/indicador. `e` = estado do sync novo ({estado, pendentes, ultimoOk}); `modo` = 'novo' | 'antigo'.
 * status: ok (verde) | sincronizando (amarela) | erro (vermelha) | offline (cinza). Pura.
 */
export function corDaBolinha(e, modo, online = true) {
  if (!online || e?.estado === 'offline') return { status: 'offline', txt: 'Sem conexão — salvo no aparelho' };
  if (modo !== 'novo') return { status: 'erro', txt: 'Sem conexão com o servidor: toque para conectar' };
  const s = e || {};
  if (s.estado === 'erro') return { status: 'erro', txt: 'Erro: toque para tentar' };
  if (s.estado === 'ok') return { status: 'ok', txt: `Sincronizado ${hora(s.ultimoOk)}`.trim() };
  const n = Number(s.pendentes) || 0;
  return { status: 'sincronizando', txt: n ? `Sincronizando… ${n} pendente${n === 1 ? '' : 's'}` : 'Sincronizando…' };
}

/** Precisa obter a sessão do Worker sozinho? (login feito, Worker configurado e sessão ausente ou vencendo em < 15 dias.) */
export function precisaSessaoWorker({ url, sessao, agora, loginFeito = true }) {
  if (!url || !loginFeito) return false;
  if (!sessao || !sessao.token) return true;
  return !(sessao.exp - agora >= QUINZE_DIAS);
}
