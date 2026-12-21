// views/consulta-ui.js — Cartões de Consulta periódica (Diário = Nutri IA, Treino = Personal IA)
// e folha de histórico + frequência ajustável (3–4 dias).

import { db } from '../db.js';
import { estado, pesoAtual } from '../state.js';
import { lerSessaoAuth } from '../auth.js';
import { ic } from '../icones.js';
import { esc, aviso, abrirFolha, vibrar } from '../ui.js';
import { fmtData } from '../utils.js';
import { obterContaId } from '../coach-memoria.js';
import {
  lerConsultasConta, atualizarConfigConsultas, gerarConsultaPeriodica,
  montarDossieCompletoDoBanco, consultaDevida, INTERVALOS_CONSULTA_OPCOES,
} from '../consulta.js';

const contaAtual = () => obterContaId(lerSessaoAuth());

function metaPapel(papel) {
  return papel === 'personal'
    ? {
        titulo: 'Consulta do Personal',
        focoLabel: 'Foco do treino',
        btnChat: 'Falar com Personal',
        icone: 'dumbbell',
      }
    : {
        titulo: 'Consulta da Nutri',
        focoLabel: 'Foco da alimentação',
        btnChat: 'Falar com Nutri',
        icone: 'sparkles',
      };
}

function htmlCorpoConsulta(c, info) {
  return `
    ${c.foiBem?.length ? `<div class="cons-sec">
      <div class="cons-sec-tit">${ic('circle-check', 'p')} O que foi bem</div>
      <ul>${c.foiBem.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>` : ''}
    ${c.corrigir?.length ? `<div class="cons-sec">
      <div class="cons-sec-tit">${ic('target', 'p')} Corrigir nesta semana</div>
      <ul>${c.corrigir.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>` : ''}
    ${c.foco ? `<div class="cons-foco">
      <span class="cons-foco-lbl">${esc(info.focoLabel)}</span>
      <p>${esc(c.foco)}</p>
      ${c.porque ? `<small class="mudo">${esc(c.porque)}</small>` : ''}
    </div>` : ''}`;
}

export async function abrirFolhaHistoricoConsultas(papel = 'nutricionista', aoMudar = null) {
  const cid = contaAtual();
  const info = metaPapel(papel);
  const p = abrirFolha(`Histórico · ${info.titulo}`, '<p class="mudo">Carregando…</p>', { foco: false });

  const pintar = async () => {
    const est = await lerConsultasConta(db, cid);
    const bloco = est[papel] || { historico: [], pendente: false };
    const hist = bloco.historico || [];
    const corpo = p.querySelector('.cons-hist-body') || (() => {
      const d = document.createElement('div');
      d.className = 'cons-hist-body';
      p.querySelector('h2').insertAdjacentElement('afterend', d);
      p.querySelectorAll(':scope > p.mudo').forEach((x) => x.remove());
      return d;
    })();

    corpo.innerHTML = `
      <div class="cons-freq-box">
        <div class="cons-freq-top">
          <b>Frequência automática</b>
          <span class="mudo">${est.ativo ? `A cada ${est.intervaloDias} dias` : 'Pausada'}</span>
        </div>
        <div class="ia-motor-chips" role="group" aria-label="Frequência da consulta periódica">
          ${INTERVALOS_CONSULTA_OPCOES.map((d) => `<button type="button" class="ia-motor-chip${est.ativo && est.intervaloDias === d ? ' ativo' : ''}" data-cons-int="${d}" aria-pressed="${est.ativo && est.intervaloDias === d}">${d} dias</button>`).join('')}
          <button type="button" class="ia-motor-chip${!est.ativo ? ' ativo' : ''}" data-cons-pausar aria-pressed="${!est.ativo}">Pausar</button>
        </div>
      </div>

      ${hist.length ? `<div class="cons-hist-lista">
        ${hist.map((c) => `<article class="cons-hist-item">
          <div class="cons-hist-head">
            <b>${esc(fmtData(c.data))}</b>
            <span class="cons-badge">${esc(c.motorRotulo || c.motor || 'IA')}</span>
          </div>
          ${htmlCorpoConsulta(c, info)}
        </article>`).join('')}
      </div>` : '<p class="mudo">Nenhuma consulta registrada ainda para esta conta.</p>'}`;

    corpo.querySelectorAll('[data-cons-int]').forEach((b) => {
      b.onclick = async () => {
        const d = Number(b.dataset.consInt);
        await atualizarConfigConsultas(db, cid, { intervaloDias: d, ativo: true });
        vibrar(8);
        aviso(`Consultas ajustadas para cada ${d} dias.`);
        await pintar();
        aoMudar?.();
      };
    });
    const bPausar = corpo.querySelector('[data-cons-pausar]');
    if (bPausar) bPausar.onclick = async () => {
      await atualizarConfigConsultas(db, cid, { ativo: false });
      vibrar(8);
      aviso('Consultas automáticas pausadas.');
      await pintar();
      aoMudar?.();
    };
  };

  await pintar();
}

/**
 * Renderiza o cartão de consulta periódica no Diário (`nutricionista`) ou no Treino (`personal`).
 */
export async function renderCartaoConsulta(el, { papel = 'nutricionista', aoConversar = null } = {}) {
  if (!el || !el.isConnected) return;
  const cid = contaAtual();
  const info = metaPapel(papel);
  let gerando = false;

  const pintar = async () => {
    if (!el.isConnected) return;
    const est = await lerConsultasConta(db, cid);
    const bloco = est[papel] || { historico: [], pendente: false };
    const ultima = bloco.historico?.[0] || null;
    const dev = consultaDevida(bloco, { intervaloDias: est.intervaloDias, ativo: est.ativo });

    if (!ultima && !bloco.pendente && !est.ativo) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }

    el.hidden = false;
    const subStatus = ultima
      ? `${fmtData(ultima.data)} · ${ultima.motorRotulo || ultima.motor || 'IA'}`
      : bloco.pendente
        ? 'Aguardando IA disponível'
        : (est.ativo ? `Automática a cada ${est.intervaloDias} dias` : 'Pausada');

    el.innerHTML = `
      <div class="cons-head">
        <div class="cons-head-esq">
          <h2>${ic(info.icone, 'p')} ${esc(info.titulo)}</h2>
          <small class="mudo">${esc(subStatus)}</small>
        </div>
        <button type="button" class="cons-freq-pill" data-cons-hist aria-label="Histórico e frequência das consultas">
          ${ic('history', 'p')} <span>${est.ativo ? `${est.intervaloDias}d` : 'Off'}</span>
        </button>
      </div>

      ${gerando ? '<div class="esqueleto"><i></i><i class="medio"></i><i></i></div><p class="mudo" style="margin:6px 0 0">Gerando consulta pelos seus dados…</p>'
        : ultima ? htmlCorpoConsulta(ultima, info)
        : `<p class="mudo" style="margin:4px 0 0">${bloco.pendente
            ? 'Nenhuma IA estava disponível na última abertura. Ela será gerada automaticamente assim que uma responder, ou toque abaixo.'
            : 'Sua primeira consulta periódica resume o que foi bem, o que ajustar na semana e o foco dos próximos dias.'}</p>`}

      <div class="cons-acoes">
        ${aoConversar ? `<button type="button" class="btn peq suave" data-cons-chat>${ic('sparkles', 'p')} ${esc(info.btnChat)}</button>` : ''}
        <button type="button" class="btn peq${ultima ? ' texto' : ' prim'}" data-cons-gerar ${gerando ? 'disabled' : ''}>
          ${ic('rotate-ccw', 'p')} ${gerando ? 'Gerando…' : (ultima ? (dev.devida ? 'Nova consulta' : 'Atualizar') : 'Gerar agora')}
        </button>
        ${bloco.historico?.length > 1 ? `<button type="button" class="btn peq texto" data-cons-hist>Histórico (${bloco.historico.length})</button>` : ''}
      </div>`;

    el.querySelectorAll('[data-cons-hist]').forEach((b) => {
      b.onclick = () => abrirFolhaHistoricoConsultas(papel, pintar);
    });
    const bChat = el.querySelector('[data-cons-chat]');
    if (bChat && aoConversar) bChat.onclick = () => aoConversar(ultima);
    const bGerar = el.querySelector('[data-cons-gerar]');
    if (bGerar) bGerar.onclick = async () => {
      if (gerando) return;
      gerando = true;
      await pintar();
      try {
        const ctx = await montarDossieCompletoDoBanco({ db, estado, pesoAtualFn: pesoAtual, contaId: cid });
        const r = await gerarConsultaPeriodica({
          store: db,
          contaId: cid,
          papel,
          dossie: ctx.dossie,
          memoria: ctx.memoria,
        });
        if (r.ok) {
          vibrar(10);
          aviso(r.fallback && r.avisoFallback ? r.avisoFallback : `${info.titulo} atualizada.`);
        } else {
          aviso('Nenhuma IA automática respondeu agora — guardada para tentar na próxima abertura.');
        }
      } catch (e) {
        aviso(e?.message || 'Não consegui gerar a consulta agora.');
      } finally {
        gerando = false;
        await pintar();
      }
    };
  };

  await pintar();

  // Atualiza automaticamente se a consulta em segundo plano terminar enquanto a tela está aberta
  if (!el._consListener) {
    const onPronta = (ev) => {
      if (!el.isConnected) { window.removeEventListener('dieta-consulta-pronta', onPronta); return; }
      if (ev?.detail?.papel === papel) pintar();
    };
    el._consListener = onPronta;
    window.addEventListener('dieta-consulta-pronta', onPronta);
  }
}
