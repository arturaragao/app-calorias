// views/recorrentes-ui.js — folhas para criar e gerenciar itens recorrentes (1 toque por dia da semana).

import { estado, salvarConfig } from '../state.js';
import { REFEICOES_PADRAO, criarRecorrenteDeItem } from '../diary.js';
import { ic } from '../icones.js';
import { abrirFolha, fecharFolha, esc, $, aviso } from '../ui.js';
import { fmtKcal, fmtG } from '../utils.js';

const DIAS_SIGLA = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const DIAS_NOME = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];

const listaRec = () => (Array.isArray(estado.config?.recorrentes) ? estado.config.recorrentes : []);
const refsConfig = () => (Array.isArray(estado.config?.refeicoes) && estado.config.refeicoes.length ? estado.config.refeicoes : REFEICOES_PADRAO);

/** Salva um item existente como recorrente em 1 passo (escolhe refeição e dias da semana). */
export function folhaNovoRecorrente(item, refIdInicial = 'cafe', aoSalvar = null) {
  if (!item) return;
  const refs = refsConfig();
  let refId = refs.some((r) => r.id === refIdInicial) ? refIdInicial : refs[0].id;
  const dias = new Set([0, 1, 2, 3, 4, 5, 6]);
  const p = abrirFolha('Tornar item recorrente', `<div id="rec-form-box"></div>`);
  const pintar = () => {
    const box = $('#rec-form-box', p);
    if (!box) return;
    box.innerHTML = `
      <p style="margin-top:0"><b>${esc(item.nome)}</b><br>
        <span class="mudo num">${fmtKcal(item.n?.kcal || 0)} kcal · P ${fmtG(item.n?.prot || 0)} g · ${fmtG(item.g || 100)} g</span></p>
      <label class="campo"><span>Refeição padrão</span>
        <select id="rec-ref">${refs.map((r) => `<option value="${esc(r.id)}" ${r.id === refId ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>
      </label>
      <div class="campo"><span>Dias da semana</span>
        <div class="rec-dias">${DIAS_SIGLA.map((s, i) => `<button type="button" class="pront-pill" data-rec-dia="${i}" aria-pressed="${dias.has(i)}" aria-label="${DIAS_NOME[i]}">${s}</button>`).join('')}</div>
      </div>
      <div class="linha" style="margin-top:12px">
        <button type="button" class="btn prim bloco" data-rec-salvar>${ic('check', 'p')} Salvar recorrente</button>
      </div>`;
    $('#rec-ref', p).onchange = (e) => { refId = e.target.value; };
    box.querySelectorAll('[data-rec-dia]').forEach((b) => {
      b.onclick = () => {
        const d = Number(b.dataset.recDia);
        if (dias.has(d)) { if (dias.size > 1) dias.delete(d); } else dias.add(d);
        b.setAttribute('aria-pressed', String(dias.has(d)));
      };
    });
    $('[data-rec-salvar]', p).onclick = async () => {
      const novo = criarRecorrenteDeItem(item, { refId, diasSemana: [...dias] });
      estado.config.recorrentes = [...listaRec(), novo];
      await salvarConfig();
      fecharFolha();
      aviso(`"${item.nome}" salvo como recorrente`);
      aoSalvar?.(novo);
    };
  };
  pintar();
}

/** Gerencia todos os itens recorrentes cadastrados (ativar/pausar, dias da semana e excluir). */
export function folhaGerenciarRecorrentes(aoMudar = null) {
  const refs = refsConfig();
  const nomeRef = (id) => refs.find((r) => r.id === id)?.nome || id;
  const p = abrirFolha('Itens recorrentes', '<div id="rec-lista-box"></div>');
  const pintar = () => {
    const box = $('#rec-lista-box', p);
    if (!box) return;
    const lista = listaRec();
    if (!lista.length) {
      box.innerHTML = `<p class="mudo" style="margin-top:0">Você ainda não tem itens recorrentes. Para criar um, toque no botão <b>⋯</b> de uma refeição no Diário e escolha <b>Tornar item recorrente</b> (ex.: creatina, whey, café).</p>`;
      return;
    }
    box.innerHTML = `<p class="mudo" style="margin-top:0">Itens recorrentes aparecem como chips de 1 toque no Diário nos dias marcados.</p>
      <div class="rec-lista">${lista.map((r) => `<div class="rec-item" data-rec-id="${esc(r.id)}">
        <div class="rec-item-top">
          <div><b>${esc(r.nome)}</b><br><span class="mudo num">${esc(nomeRef(r.refId))} · ${fmtKcal(r.n?.kcal || 0)} kcal · P ${fmtG(r.n?.prot || 0)} g</span></div>
          <div class="linha-acoes">
            <button type="button" class="ico" data-rec-tog aria-label="${r.ativo === false ? 'Ativar' : 'Pausar'} ${esc(r.nome)}" aria-pressed="${r.ativo !== false}">${ic(r.ativo === false ? 'play' : 'pause', 'p')}</button>
            <button type="button" class="ico" data-rec-del aria-label="Remover ${esc(r.nome)}">${ic('trash-2', 'p')}</button>
          </div>
        </div>
        <div class="rec-dias">${DIAS_SIGLA.map((s, i) => `<button type="button" class="pront-pill peq" data-rec-d="${i}" aria-pressed="${(r.diasSemana || []).includes(i)}" aria-label="${DIAS_NOME[i]}">${s}</button>`).join('')}</div>
      </div>`).join('')}</div>`;
    box.onclick = async (e) => {
      const card = e.target.closest('[data-rec-id]');
      if (!card) return;
      const id = card.dataset.recId;
      const atual = listaRec();
      const idx = atual.findIndex((x) => x.id === id);
      if (idx < 0) return;
      if (e.target.closest('[data-rec-del]')) {
        const removido = atual[idx];
        estado.config.recorrentes = atual.filter((x) => x.id !== id);
        estado.config._recorrentesApagados = { ...(estado.config._recorrentesApagados || {}), [id]: Date.now() };
        await salvarConfig();
        pintar();
        aoMudar?.();
        aviso(`"${removido.nome}" removido`, {
          acao: async () => {
            const ap = { ...(estado.config._recorrentesApagados || {}) };
            delete ap[id];
            estado.config._recorrentesApagados = ap;
            estado.config.recorrentes = [...listaRec(), { ...removido, ts: Date.now() }];
            await salvarConfig();
            pintar();
            aoMudar?.();
          },
        });
        return;
      }
      if (e.target.closest('[data-rec-tog]')) {
        const copy = atual.slice();
        copy[idx] = { ...copy[idx], ativo: copy[idx].ativo === false, ts: Date.now() };
        estado.config.recorrentes = copy;
        await salvarConfig();
        pintar();
        aoMudar?.();
        return;
      }
      const bd = e.target.closest('[data-rec-d]');
      if (bd) {
        const d = Number(bd.dataset.recD);
        const set = new Set(atual[idx].diasSemana || []);
        if (set.has(d)) { if (set.size > 1) set.delete(d); } else set.add(d);
        const copy = atual.slice();
        copy[idx] = { ...copy[idx], diasSemana: [...set].sort((a, b) => a - b), ts: Date.now() };
        estado.config.recorrentes = copy;
        await salvarConfig();
        pintar();
        aoMudar?.();
      }
    };
  };
  pintar();
}
