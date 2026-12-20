// views/sync-ui.js — detalhes do indicador de sincronização e "Alterações recuperáveis" (Ajustes › Sincronização).

import { db } from '../db.js';
import { carregarEstado } from '../state.js';
import { syncInstancia, transporteInstancia } from '../sync-rede.js';
import { $, esc, aviso, abrirFolha, fecharFolha } from '../ui.js';

const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const quando = (ts) => new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const NOMES = { diary: 'Diário', customFoods: 'Alimento', recipes: 'Receita', weights: 'Peso', water: 'Água', circumferences: 'Medidas',
  skinfolds: 'Dobras', workouts: 'Treino', routines: 'Rotina', pantry: 'Despensa', evaluations: 'Avaliação', kv: 'Ajuste' };

/** Texto e cor do indicador para o estado do sync. Pura. */
export function rotuloSync(e) {
  if (e.estado === 'offline') return { status: 'offline', txt: 'Sem conexão — salvo no aparelho' };
  if (e.estado === 'pendente') return { status: 'pendente', txt: `Salvo no aparelho · ${e.pendentes} pendente${e.pendentes === 1 ? '' : 's'}` };
  if (e.estado === 'erro') return { status: 'pendente', txt: 'Salvo no aparelho · tentando de novo' };
  if (e.estado === 'ok') return { status: 'ok', txt: `Sincronizado ${hora(e.ultimoOk)}`.trim() };
  return { status: 'sincronizando', txt: 'Conectando…' };
}

/** Folha aberta ao tocar no indicador. */
export function abrirDetalhesSync() {
  const s = syncInstancia();
  if (!s) return;
  const e = s.estado(), r = rotuloSync(e);
  const painel = abrirFolha('Sincronização', `
    <p><b>${esc(r.txt)}</b></p>
    <p class="mudo">${e.pendentes ? `${e.pendentes} alteração(ões) ainda não confirmada(s) pelo servidor; estão salvas neste aparelho e sobem sozinhas.` : 'Tudo o que você alterou já foi confirmado pelo servidor.'}
      ${e.ultimoOk ? `Último contato: ${esc(quando(e.ultimoOk))}.` : ''}${e.erro && e.estado !== 'ok' ? ` Último erro: ${esc(e.erro)}.` : ''}</p>
    <button class="btn prim" data-sync-agora style="width:100%">Sincronizar agora</button>`, { foco: false });
  painel.querySelector('[data-sync-agora]').onclick = async (ev) => {
    ev.currentTarget.disabled = true;
    await s.sincronizarAgora();
    fecharFolha();
    const n = s.estado();
    aviso(n.estado === 'ok' ? 'Tudo sincronizado.' : rotuloSync(n).txt);
  };
}

// ---------- Alterações recuperáveis ----------

export const cartaoSync = () => `<div class="card" id="sync-rec" hidden><h2 style="margin-bottom:6px">Sincronização</h2>
  <p class="mudo" id="sync-rec-estado" style="margin-top:0"></p>
  <button class="btn" data-sr="ver" style="width:100%">Alterações recuperáveis</button><div id="sync-rec-lista"></div></div>`;

export function ligarCartaoSync(tela) {
  const raiz = $('#sync-rec', tela);
  const s = syncInstancia(), tr = transporteInstancia();
  if (!raiz || !s || !tr) return;
  raiz.hidden = false;
  $('#sync-rec-estado', raiz).textContent = rotuloSync(s.estado()).txt;
  let itens = [];
  const lista = $('#sync-rec-lista', raiz);
  const desenhar = () => {
    lista.innerHTML = itens.length ? `<p class="mudo">Versões que foram trocadas por outras mais novas. Toque em Restaurar para trazer de volta.</p>` +
      itens.map((h, i) => `<div class="linha" style="align-items:center;margin-bottom:6px"><span style="flex:1;min-width:0"><b>${esc(NOMES[h.store] || h.store)}</b> · ${esc(String(h.chave).slice(0, 40))}
        <span class="mudo" style="display:block">${esc(quando(h.ts))} · ${h.excluido ? 'exclusão' : 'edição'}${h.motivo === 'conflito' ? ' (conflito)' : ''}</span></span>
        <button class="btn peq" data-sr="restaurar" data-i="${i}" style="min-height:44px">Restaurar</button></div>`).join('')
      : '<p class="mudo">Nenhuma alteração recuperável por enquanto.</p>';
  };
  raiz.onclick = async (e) => {
    const b = e.target.closest('[data-sr]');
    if (!b) return;
    b.disabled = true;
    try {
      if (b.dataset.sr === 'ver') {
        const r = await tr.historicoRecentes(50);           // aceita lista pura ou {itens}
        itens = Array.isArray(r) ? r : (r?.itens || r?.historico || []);
        desenhar();
      } else {
        const h = itens[Number(b.dataset.i)];
        // restaurar = gravar aquele valor como mudança nova e normal (entra na outbox e sobe)
        if (h.excluido || h.valor == null) await db.del(h.store, h.chave); else await db.put(h.store, h.chave, h.valor);
        if (h.store === 'kv') await carregarEstado();
        aviso('Versão restaurada.');
        itens.splice(Number(b.dataset.i), 1);
        desenhar();
      }
    } catch (err) { aviso(err?.message || 'Não foi possível carregar.', { ms: 6000 }); }
    b.disabled = false;
  };
}
