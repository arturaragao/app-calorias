// views/projeto-ui.js — faixa e folha de edição do Projeto Integrado (Dieta × Treino).

import { estado, salvarConfig, salvarMetas, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { esc, $, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { chaveData, fmtNum, lerNumero } from '../utils.js';
import { SUBMUSCULOS, SUBMUSCULO_POR_ID } from '../exercicios.js';
import { FASES_PROJETO, criarProjeto, progressoProjeto } from '../projetos.js';
import { metasIniciais, registrarHistorico, metaCalorica } from '../goals.js';
import { idadeEm } from '../utils.js';

/** HTML compacto da faixa clicável do Projeto Atual (usada no Diário e no Treino). */
export function htmlFaixaProjeto(peso = 0) {
  const p = estado.config.projeto;
  if (!p) {
    return `<button type="button" class="proj-faixa" data-abrir-projeto>
      <div><b>Definir Projeto (Bulking / Cutting / Recomposição)</b><small>Integra meta calórica, proteína e sub-regiões prioritárias do treino.</small></div>
      ${ic('chevron-right', 'p')}
    </button>`;
  }
  const prog = progressoProjeto(p, chaveData(), peso);
  const focos = (p.prioridades || []).map((id) => SUBMUSCULO_POR_ID[id]?.curto || id).join(', ');
  return `<button type="button" class="proj-faixa" data-abrir-projeto>
    <div>
      <b>${esc(prog.fase.nome)} · Sem. ${prog.semanaAtual}/${prog.duracaoSemanas}${prog.deltaPeso != null ? ` (${prog.deltaPeso > 0 ? '+' : ''}${fmtNum(prog.deltaPeso)} kg)` : ''}</b>
      <small>${focos ? `Foco: ${esc(focos)}` : esc(prog.fase.resumo)}</small>
    </div>
    ${ic('chevron-right', 'p')}
  </button>`;
}

export async function folhaProjeto(aoSalvar) {
  const atual = estado.config.projeto;
  const peso = await pesoAtual();
  let faseSel = atual?.fase && FASES_PROJETO[atual.fase] ? atual.fase : 'recomposicao';
  const prios = new Set(atual?.prioridades || []);

  const p = abrirFolha('Projeto integrado (Dieta × Treino)', `
    <div class="tr-campo-linha"><label for="pj-fase">Fase atual</label>
      <select id="pj-fase">${Object.values(FASES_PROJETO).map((f) => `<option value="${f.id}" ${f.id === faseSel ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select>
    </div>
    <p class="mudo" id="pj-desc" style="margin:-4px 0 10px">${esc(FASES_PROJETO[faseSel].resumo)}</p>
    <div class="tr-grid-2">
      <div class="tr-campo-linha"><label for="pj-sem">Duração (semanas)</label><input id="pj-sem" type="text" inputmode="numeric" value="${atual?.duracaoSemanas || 12}"></div>
      <div class="tr-campo-linha"><label for="pj-alvo">Peso-alvo (kg, opc.)</label><input id="pj-alvo" type="text" inputmode="decimal" value="${atual?.pesoAlvo ? fmtNum(atual.pesoAlvo) : ''}"></div>
    </div>
    <div class="tr-campo-linha"><label>Sub-regiões prioritárias (até 4)</label>
      <div class="tr-radar-lista" id="pj-prios" style="margin-top:4px">
        ${SUBMUSCULOS.map((s) => `<button type="button" class="tr-pilula ${prios.has(s.id) ? 'ativa' : 'pedra'}" data-sub-p="${s.id}">${esc(s.curto)}</button>`).join('')}
      </div>
    </div>
    <label style="display:flex;align-items:center;gap:8px;font-size:var(--fs-13);color:var(--txt2);margin:10px 0 12px">
      <input type="checkbox" id="pj-aplicar-meta" style="width:18px;height:18px;accent-color:var(--salvia-ink)">
      Ajustar minhas metas de calorias e proteína para esta fase
    </label>
    <button type="button" class="tr-btn-largo forte" data-salvar-pj>Salvar projeto</button>
    ${atual ? '<button type="button" class="tr-btn-largo perigo" style="margin-top:8px" data-encerrar-pj>Encerrar projeto</button>' : ''}`);

  $('#pj-fase', p).onchange = (e) => { faseSel = e.target.value; $('#pj-desc', p).textContent = FASES_PROJETO[faseSel].resumo; };
  $('#pj-prios', p).onclick = (e) => {
    const b = e.target.closest('[data-sub-p]');
    if (!b) return;
    const id = b.dataset.subP;
    if (prios.has(id)) prios.delete(id);
    else if (prios.size < 4) prios.add(id);
    else return aviso('Escolha até 4 sub-regiões prioritárias.');
    b.classList.toggle('ativa', prios.has(id));
    b.classList.toggle('pedra', !prios.has(id));
  };
  $('[data-salvar-pj]', p).onclick = async () => {
    const sem = lerNumero($('#pj-sem', p).value) || 12;
    const alvoRaw = $('#pj-alvo', p).value.trim();
    const alvo = alvoRaw ? lerNumero(alvoRaw) : null;
    const proj = criarProjeto({
      fase: faseSel,
      inicio: atual?.fase === faseSel ? atual.inicio : chaveData(),
      duracaoSemanas: sem,
      pesoInicial: atual?.fase === faseSel && atual?.pesoInicial ? atual.pesoInicial : peso,
      pesoAlvo: alvo > 0 ? alvo : null,
      prioridades: [...prios],
    });
    estado.config.projeto = proj;
    if ($('#pj-aplicar-meta', p).checked && estado.perfil && peso > 0) {
      const f = FASES_PROJETO[faseSel];
      const idade = estado.perfil.nascimento ? idadeEm(estado.perfil.nascimento) : estado.perfil.idade || 30;
      const tdee = metaCalorica({ ...estado.perfil, idade, peso }).tdee;
      const kcalAlvo = Math.max(1200, Math.round((tdee + f.kcalDelta) / 10) * 10);
      const protG = Math.round(peso * f.protPorKg);
      let m = estado.metas ? structuredClone(estado.metas) : metasIniciais({ ...estado.perfil, idade, peso, objetivo: f.objetivoMeta, ritmo: f.ritmoSemanal }, chaveData());
      const base = { ...(m.base || {}) };
      base.kcal = kcalAlvo;
      if (base.macroModo === 'g') {
        base.g = { ...(base.g || {}), prot: protG };
      } else if (base.macroModo === 'gkg') {
        base.gkg = { ...(base.gkg || {}), prot: f.protPorKg };
      } else {
        const pPct = Math.min(45, Math.max(15, Math.round(((protG * 4) / kcalAlvo) * 100)));
        const gPct = base.pct?.gord ?? 28;
        const cPct = Math.max(10, 100 - pPct - gPct);
        base.pct = { prot: pPct, carb: cPct, gord: Math.max(10, 100 - pPct - cPct) };
        base.g = { ...(base.g || {}), prot: protG };
      }
      m.base = base;
      await salvarMetas(registrarHistorico(m, chaveData()));
    }
    await salvarConfig();
    fecharFolha();
    aviso(`Projeto "${FASES_PROJETO[faseSel].curto}" salvo.`);
    aoSalvar?.();
  };
  const enc = $('[data-encerrar-pj]', p);
  if (enc) enc.onclick = async () => {
    estado.config.projeto = null;
    await salvarConfig();
    fecharFolha();
    aviso('Projeto encerrado.');
    aoSalvar?.();
  };
}
