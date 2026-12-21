// views/checkin-ui.js — v46: cartão discreto no Diário + ritual semanal guiado em 2 passos
// (Passo 1: resumo da semana; Passo 2: nova meta sugerida com Aplicar, Ajustar ou Manter) e histórico no Progresso.

import { kvGet, kvSet } from '../db.js';
import { estado, salvarMetas } from '../state.js';
import { metaCalorica, registrarHistorico } from '../goals.js';
import { calcularCheckin, checkinDisponivel, aplicarDeltaMetas, registrarCheckin, mediaMetas } from '../checkin.js';
import { abrirFolha, fecharFolha, aviso, esc, ic, campoPasso, ligarPassos, valorDe, vibrar } from '../ui.js';
import { chaveData, fmtKcal, fmtData, fmtNum, DIAS_SEMANA, ehFeminino } from '../utils.js';
import { idadePerfil } from './onboarding.js';
import { dadosHistorico, invalidarHistorico } from './dados.js';

const ROT = { aceitar: 'Aceita', ajustar: 'Ajustada', manter: 'Mantida' };
const sKg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNum(Math.round(Math.abs(v) * 100) / 100)} kg`;

/** Check-in desta semana (calculado agora), ou null sem dados suficientes. */
export async function checkinAtual() {
  const { dias, tend, retencaoDatas, plantaoDatas } = await dadosHistorico();
  const p = estado.perfil;
  if (!p) return null;
  return calcularCheckin({
    dias, tend, hoje: chaveData(), perfil: p, metas: estado.metas,
    mc: metaCalorica({ ...p, idade: idadePerfil(p) }),
    tdeeOpts: { retencaoDatas, plantaoDatas },
  });
}

/** Cartão discreto no Diário quando o check-in semanal está disponível (dia configurável, padrão segunda). */
export async function cartaoCheckin(el, aoMudar) {
  const c = await checkinAtual().catch(() => null);
  const feitos = (await kvGet('checkins', [])) || [];
  if (!el?.isConnected) return;
  const hoje = chaveData();
  const diaConfig = estado.config.checkinDia ?? 0;
  if (!checkinDisponivel({ checkin: c, feitos, hoje, diaConfig })) { el.hidden = true; return; }
  el.hidden = false;
  const segurado = !!(c.pausado || c.oscilacaoHidrica);
  const alinhada = !segurado && Math.abs(c.diferenca) < 50;
  const subResumo = c.pausado
    ? `Ajuste pausado (${c.diasParaRetomar || 1} dia(s) p/ retomar)`
    : c.oscilacaoHidrica
      ? `Oscilação hídrica esperada · manter ${fmtKcal(c.metaAtual)} kcal`
      : alinhada
        ? `Meta alinhada (${fmtKcal(c.metaAtual)} kcal)`
        : `Sugestão: ${fmtKcal(c.metaSugerida)} kcal (${c.diferenca > 0 ? '+' : '−'}${fmtKcal(Math.abs(c.diferenca))})`;
  el.innerHTML = `<div class="ck-discreto">
      <span class="ck-discreto-ico" aria-hidden="true">${ic('calendar-check')}</span>
      <div class="ck-discreto-txt">
        <b>Check-in semanal disponível</b>
        <span class="mudo num">${subResumo}</span>
      </div>
      <button type="button" class="btn peq prim" data-ck-abrir>Iniciar</button>
    </div>`;
  el.onclick = (e) => {
    if (e.target.closest('[data-ck-abrir]')) abrirRitualCheckin(c, aoMudar);
  };
}

/** Ritual semanal em 2 passos numa folha limpa. */
export function abrirRitualCheckin(c, aoMudar) {
  let passo = 1;
  const segurado = !!(c.pausado || c.oscilacaoHidrica);
  const alinhada = segurado || Math.abs(c.diferenca) < 50;
  const p = abrirFolha('Check-in semanal', '<div id="ck-ritual"></div>');
  const box = p.querySelector('#ck-ritual');

  const desenhar = () => {
    const indicador = `<div class="ck-steps" aria-label="Passo ${passo} de 2">
      <span class="ck-step-pill${passo === 1 ? ' on' : ''}">1. Resumo</span>
      <span class="ck-step-pill${passo === 2 ? ' on' : ''}">2. Meta</span>
    </div>`;

    if (passo === 1) {
      const ader = c.aderenciaPct ?? 0;
      const prot = c.mediaProt ?? 0;
      box.innerHTML = `${indicador}
        <p class="mudo" style="margin:0 0 10px">Últimos ${c.periodo} dias registrados · confiança <b>${esc(c.confianca)}</b>.</p>
        <div class="ck-grid num">
          <div class="ck-stat">
            <span>Tendência de peso</span>
            <b style="color:#a78bfa">${sKg(c.deltaKg)}</b>
            <small class="mudo">${c.ritmoReal != null ? `${sKg(c.ritmoReal)}/sem` : 'ritmo inicial'}</small>
          </div>
          <div class="ck-stat">
            <span>Gasto médio (TDEE)</span>
            <b style="color:#e8956a">${fmtKcal(c.tdee)}</b>
            <small class="mudo">kcal/dia</small>
          </div>
          <div class="ck-stat">
            <span>Aderência</span>
            <b>${fmtNum(ader)}%</b>
            <small class="mudo">${c.diasRegistrados ?? 0} de ${c.periodo} dias</small>
          </div>
          <div class="ck-stat">
            <span>Consumo médio</span>
            <b style="color:#1a8cff">${fmtKcal(c.mediaKcal)}</b>
            <small class="mudo">${prot ? `${fmtNum(prot)} g prot/dia` : 'kcal/dia'}</small>
          </div>
        </div>
        <button type="button" class="btn prim bloco" data-ck-passo="2" style="margin-top:12px">Próximo</button>`;
      return;
    }

    box.innerHTML = `${indicador}
      <div class="ck-meta-box num">
        <div class="ck-meta-col">
          <span class="mudo">Atual</span>
          <b>${fmtKcal(c.metaAtual)}</b>
          <small class="mudo">kcal/dia</small>
        </div>
        <span class="ck-seta" aria-hidden="true">${ic('chevron-right')}</span>
        <div class="ck-meta-col ck-nova">
          <span class="mudo">Sugerida</span>
          <b>${fmtKcal(c.metaSugerida)}</b>
          <small class="mudo">${alinhada ? 'manter' : `${c.diferenca > 0 ? '+' : '−'}${fmtKcal(Math.abs(c.diferenca))} kcal`}</small>
        </div>
      </div>
      <p class="mudo" style="margin:8px 0 12px">${c.pausado
        ? `Ajuste pausado por lacuna de registros recentes — retoma automaticamente após mais ${c.diasParaRetomar || 1} dia(s) válido(s). Mantenha ${fmtKcal(c.metaAtual)} kcal por enquanto.`
        : c.oscilacaoHidrica
          ? `Oscilação hídrica esperada (${ehFeminino(estado.perfil)
            ? (c.motivoOscilacao === 'ciclo' ? 'fase do ciclo' : c.motivoOscilacao === 'plantao' ? 'pós-plantão' : 'pós-plantão e fase do ciclo')
            : 'pós-plantão'}) — mantenha ${fmtKcal(c.metaAtual)} kcal esta semana.`
          : alinhada
            ? 'Sua meta atual já está bem alinhada ao seu gasto estimado.'
            : `Para manter seu ritmo planejado, a meta passa para ${fmtKcal(c.metaSugerida)} kcal a partir de hoje.${c.piso ? ' Limitada ao piso de segurança.' : ''}`}</p>
      ${c.emGramas && !alinhada
        ? `<p class="nota" style="margin:0 0 10px">Seus macros estão em gramas (as kcal derivam deles): ajuste os gramas em Metas.</p>
           <div class="linha"><a class="btn suave" href="#metas" data-ck-fechar>Abrir Metas</a><button type="button" class="btn prim" data-ck-op="manter">Manter</button></div>`
        : alinhada
          ? `<div class="ck-btn-stack">
               <button type="button" class="btn prim bloco" data-ck-op="manter">Manter ${fmtKcal(c.metaAtual)} kcal</button>
               <button type="button" class="btn suave bloco" data-ck-op="ajustar">Ajustar manualmente</button>
             </div>`
          : `<div class="ck-btn-stack">
               <button type="button" class="btn prim bloco" data-ck-op="aceitar">Aplicar ${fmtKcal(c.metaSugerida)} kcal</button>
               <div class="linha">
                 <button type="button" class="btn suave" style="flex:1" data-ck-op="ajustar">Ajustar</button>
                 <button type="button" class="btn texto" style="flex:1" data-ck-op="manter">Manter</button>
               </div>
             </div>`}
      <button type="button" class="btn texto bloco" data-ck-passo="1" style="margin-top:6px">Voltar ao resumo</button>`;
  };

  box.onclick = async (e) => {
    const bp = e.target.closest('[data-ck-passo]');
    if (bp) { passo = Number(bp.dataset.ckPasso); desenhar(); return; }
    if (e.target.closest('[data-ck-fechar]')) { fecharFolha(); return; }
    const op = e.target.closest('[data-ck-op]')?.dataset.ckOp;
    if (!op) return;
    if (op === 'ajustar') { fecharFolha(); return folhaAjustar(c, aoMudar); }
    fecharFolha();
    await concluir(c, op, op === 'aceitar' ? c.metaSugerida : null, aoMudar);
  };

  desenhar();
}

/** Grava a decisão (e aplica a meta, se for o caso), com desfazer. */
async function concluir(c, decisao, metaNova, aoMudar) {
  const antesMetas = estado.metas, antesLista = (await kvGet('checkins', [])) || [];
  if (metaNova != null) {
    const delta = Math.round(metaNova - mediaMetas(estado.metas));
    await salvarMetas(registrarHistorico(aplicarDeltaMetas(estado.metas, delta), chaveData()));
  }
  await kvSet('checkins', registrarCheckin(antesLista, { ...c, decisao, metaNova: metaNova ?? c.metaAtual }));
  invalidarHistorico();
  vibrar(12);
  await aoMudar?.();
  aviso(metaNova != null ? `Meta: ${fmtKcal(mediaMetas(estado.metas))} kcal a partir de hoje` : 'Meta mantida', {
    acao: async () => { await salvarMetas(antesMetas); await kvSet('checkins', antesLista); aoMudar?.(); },
  });
}

function folhaAjustar(c, aoMudar) {
  const p = abrirFolha('Ajustar a meta', `<form id="fck" novalidate>
    <p class="mudo" style="margin-top:0">Sugerida: <b>${fmtKcal(c.metaSugerida)} kcal</b> · atual ${fmtKcal(c.metaAtual)} kcal. Vale a partir de hoje; os dias anteriores mantêm a meta da época.</p>
    ${campoPasso('kcal', c.metaSugerida, { passo: 10, rotulo: 'Meta (kcal/dia, média da semana)' })}
    <p class="erro" id="erro"></p><button class="btn prim bloco">Aplicar</button></form>`);
  ligarPassos(p);
  p.querySelector('#fck').onsubmit = async (e) => {
    e.preventDefault();
    const v = Math.round(valorDe(p, 'kcal'));
    if (!(v >= 1000 && v <= 6000)) { p.querySelector('#erro').textContent = 'Use um valor entre 1000 e 6000 kcal.'; return; }
    fecharFolha();
    await concluir(c, 'ajustar', v, aoMudar);
  };
}

/** Histórico de check-ins (Progresso). */
export async function cartaoHistoricoCheckins(el) {
  const lista = ((await kvGet('checkins', [])) || []).slice().reverse();
  if (!el?.isConnected) return;
  const diaNome = DIAS_SEMANA[estado.config.checkinDia ?? 0] || 'Segunda-feira';
  el.innerHTML = `<h2 style="margin-bottom:6px">${ic('calendar-check')} Check-ins semanais</h2>
    ${lista.length ? `<table class="tabela num"><tr><th>Semana</th><th>Gasto</th><th>Meta</th><th>Decisão</th></tr>
      ${lista.slice(0, 8).map((x) => `<tr><td>${esc(fmtData(x.semana).slice(0, 5))}</td><td>${fmtKcal(x.tdee)}</td>
        <td>${x.metaNova !== x.metaAtual ? `${fmtKcal(x.metaAtual)} → <b>${fmtKcal(x.metaNova)}</b>` : fmtKcal(x.metaAtual)}</td><td>${ROT[x.decisao] || ''}</td></tr>`).join('')}</table>`
      : `<p class="mudo" style="margin:0">Toda ${esc(diaNome.toLowerCase())}, com 2+ semanas de registros e pesagens, o Diário mostra o cartão do check-in semanal (resumo + meta sugerida).</p>`}`;
}
