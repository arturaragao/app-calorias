// views/projeto-ui.js — faixa e folha PRO do Projeto Integrado (Dieta × Treino)
// com boneco anatômico 3D interativo, grupos musculares integrados e toggle de fibras específicas.

import { estado, salvarConfig, salvarMetas, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { esc, $, aviso, abrirFolha, fecharFolha } from '../ui.js';
import { chaveData, fmtNum, lerNumero, idadeEm } from '../utils.js';
import { SUBMUSCULO_POR_ID } from '../exercicios.js';
import { renderMapaMuscular } from '../mapa-muscular.js';
import {
  FASES_PROJETO, GRUPOS_PRIORIDADE, MAX_PRIORIDADES_PROJETO,
  criarProjeto, progressoProjeto, resumirPrioridadesPorGrupo, resumoIntegradoProjeto,
} from '../projetos.js';
import { metasIniciais, registrarHistorico, metaCalorica } from '../goals.js';

/** HTML compacto da faixa clicável do Projeto Atual (usada no Diário e no Treino). */
export function htmlFaixaProjeto(peso = 0) {
  const p = estado.config.projeto;
  if (!p) {
    return `<button type="button" class="proj-faixa" data-abrir-projeto>
      <div><b>Definir Projeto (Bulking / Cutting / Recomposição)</b><small>Integra meta calórica, proteína e regiões prioritárias do treino.</small></div>
      ${ic('chevron-right', 'p')}
    </button>`;
  }
  const prog = progressoProjeto(p, chaveData(), peso);
  const focos = resumirPrioridadesPorGrupo(p.prioridades || [], SUBMUSCULO_POR_ID).slice(0, 5).join(', ');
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
  const idade = estado.perfil?.nascimento ? idadeEm(estado.perfil.nascimento) : estado.perfil?.idade || 30;
  const tdee = estado.perfil && peso > 0 ? metaCalorica({ ...estado.perfil, idade, peso }).tdee : 0;

  let faseSel = atual?.fase && FASES_PROJETO[atual.fase] ? atual.fase : 'recomposicao';
  const prios = new Set(atual?.prioridades || []);
  const abertos = new Set();

  const p = abrirFolha('Projeto integrado (Dieta × Treino)', `
    <div class="tr-campo-linha"><label for="pj-fase">Fase atual</label>
      <select id="pj-fase">${Object.values(FASES_PROJETO).map((f) => `<option value="${f.id}" ${f.id === faseSel ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select>
    </div>
    <p class="mudo" id="pj-desc" style="margin:-4px 0 10px">${esc(FASES_PROJETO[faseSel].resumo)}</p>
    <div id="pj-resumo"></div>
    <div class="tr-grid-2">
      <div class="tr-campo-linha"><label for="pj-sem">Duração (semanas)</label><input id="pj-sem" type="text" inputmode="numeric" value="${atual?.duracaoSemanas || 12}"></div>
      <div class="tr-campo-linha"><label for="pj-alvo">Peso-alvo (kg, opc.)</label><input id="pj-alvo" type="text" inputmode="decimal" value="${atual?.pesoAlvo ? fmtNum(atual.pesoAlvo) : ''}"></div>
    </div>

    <div class="tr-sec-h" style="margin:6px 0 6px"><h2>Regiões prioritárias (<span id="pj-cnt">${prios.size}</span>/${MAX_PRIORIDADES_PROJETO})</h2></div>
    <p class="mudo" style="margin:0 0 8px;font-size:12px">Toque direto no boneco 3D ou marque grupos inteiros abaixo. Use <b>Fibras</b> para ajustar regiões específicas.</p>
    <div class="tr-mapa-card" id="pj-mapa" style="margin-bottom:10px;padding:10px 8px"></div>
    <div class="tr-grupo" id="pj-grupos" style="margin-bottom:12px"></div>

    <label style="display:flex;align-items:center;gap:8px;font-size:var(--fs-13);color:var(--txt2);margin:8px 0 12px">
      <input type="checkbox" id="pj-aplicar-meta" style="width:18px;height:18px;accent-color:var(--acento)">
      Ajustar minhas metas de calorias e proteína para esta fase
    </label>
    <button type="button" class="tr-btn-largo forte" data-salvar-pj>Salvar projeto</button>
    ${atual ? '<button type="button" class="tr-btn-largo perigo" style="margin-top:8px" data-encerrar-pj>Encerrar projeto</button>' : ''}`);

  const pintarDinamico = () => {
    $('#pj-desc', p).textContent = FASES_PROJETO[faseSel].resumo;
    $('#pj-cnt', p).textContent = String(prios.size);

    const res = resumoIntegradoProjeto(faseSel, peso, tdee, [...prios], estado.perfil?.sexo);
    $('#pj-resumo', p).innerHTML = `<div class="pj-resumo">
      <div><b>${res.kcalAlvo ? `${fmtNum(res.kcalAlvo)} kcal` : `${res.kcalDelta > 0 ? '+' : ''}${res.kcalDelta} kcal`}</b><span>Meta/dia</span></div>
      <div><b>${res.protG ? `${res.protG} g` : `${fmtNum(res.protPorKg)} g/kg`}</b><span>Proteína</span></div>
      <div><b>${esc(res.bonusSeries)}</b><span>Nos focos</span></div>
    </div>`;

    const destaques = {};
    for (const id of prios) destaques[id] = 'prioritario';
    $('#pj-mapa', p).innerHTML = renderMapaMuscular({}, { destaques, compacto: true, semLegenda: true });

    $('#pj-grupos', p).innerHTML = GRUPOS_PRIORIDADE.map((g) => {
      const marcados = g.subs.filter((id) => prios.has(id)).length;
      const todos = marcados === g.subs.length;
      const exp = abertos.has(g.id);
      const temMulti = g.subs.length > 1;
      return `<div class="pj-grupo">
        <div class="pj-grupo-h">
          <button type="button" class="pj-grupo-btn" data-grp="${g.id}" aria-pressed="${marcados > 0}">
            <span class="pj-chk" aria-hidden="true">${todos ? ic('check', 'p') : marcados > 0 ? '−' : ''}</span>
            <span>${esc(g.nome)}${temMulti ? `<small>${marcados}/${g.subs.length}</small>` : ''}</span>
          </button>
          ${temMulti ? `<button type="button" class="pj-exp-btn" data-exp="${g.id}" aria-expanded="${exp}">${exp ? 'Ocultar' : 'Fibras'}</button>` : ''}
        </div>
        ${temMulti && exp ? `<div class="pj-fibras">
          ${g.subs.map((id) => `<button type="button" class="tr-pilula ${prios.has(id) ? 'ativa' : 'pedra'}" data-sub-p="${id}">${esc(SUBMUSCULO_POR_ID[id]?.curto || id)}</button>`).join('')}
        </div>` : ''}
      </div>`;
    }).join('');
  };

  const alternarSub = (id) => {
    if (prios.has(id)) prios.delete(id);
    else if (prios.size < MAX_PRIORIDADES_PROJETO) prios.add(id);
    else return aviso(`Você pode selecionar até ${MAX_PRIORIDADES_PROJETO} sub-regiões.`);
    pintarDinamico();
  };

  pintarDinamico();

  $('#pj-fase', p).onchange = (e) => { faseSel = e.target.value; pintarDinamico(); };
  $('#pj-mapa', p).onclick = (e) => {
    const sub = e.target.closest('[data-sub]');
    if (sub) alternarSub(sub.dataset.sub);
  };
  $('#pj-grupos', p).onclick = (e) => {
    const exp = e.target.closest('[data-exp]');
    if (exp) {
      const id = exp.dataset.exp;
      if (abertos.has(id)) abertos.delete(id); else abertos.add(id);
      return pintarDinamico();
    }
    const sub = e.target.closest('[data-sub-p]');
    if (sub) return alternarSub(sub.dataset.subP);
    const grp = e.target.closest('[data-grp]');
    if (grp) {
      const g = GRUPOS_PRIORIDADE.find((x) => x.id === grp.dataset.grp);
      if (!g) return;
      const todosMarcados = g.subs.every((id) => prios.has(id));
      if (todosMarcados) {
        for (const id of g.subs) prios.delete(id);
      } else {
        for (const id of g.subs) {
          if (!prios.has(id) && prios.size < MAX_PRIORIDADES_PROJETO) prios.add(id);
        }
      }
      pintarDinamico();
    }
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
      const piso = estado.perfil.sexo === 'F' ? 1200 : 1500;
      const kcalAlvo = Math.max(piso, Math.round((tdee + f.kcalDelta) / 10) * 10);
      const protG = Math.round(peso * f.protPorKg);
      let m = estado.metas ? structuredClone(estado.metas) : metasIniciais({ ...estado.perfil, idade, peso, objetivo: f.objetivoMeta, ritmo: Math.abs(f.ritmoSemanal) }, chaveData());
      const mediaAtual = m.modo === 'semana' && Array.isArray(m.semana) && m.semana.length
        ? m.semana.reduce((s, c) => s + (Number(c.kcal) || 0), 0) / m.semana.length
        : m.modo === 'treino' && m.treinoCiclo?.mediaSemanal > 0
          ? m.treinoCiclo.mediaSemanal
          : (Number(m.base?.kcal) || kcalAlvo);
      const delta = Math.round(kcalAlvo - mediaAtual);
      const atualizarProt = (conj, novoKcal) => {
        conj.kcal = novoKcal;
        if (conj.macroModo === 'g') {
          conj.g = { ...(conj.g || {}), prot: protG };
        } else if (conj.macroModo === 'gkg') {
          conj.gkg = { ...(conj.gkg || {}), prot: f.protPorKg };
        } else {
          const pPct = Math.min(45, Math.max(15, Math.round(((protG * 4) / novoKcal) * 100)));
          const gPct = conj.pct?.gord ?? 28;
          const cPct = Math.max(10, 100 - pPct - gPct);
          conj.pct = { prot: pPct, carb: cPct, gord: Math.max(10, 100 - pPct - cPct) };
          conj.g = { ...(conj.g || {}), prot: protG };
        }
      };
      const base = { ...(m.base || {}) };
      atualizarProt(base, kcalAlvo);
      m.base = base;
      if (Array.isArray(m.semana)) {
        m.semana.forEach((c) => atualizarProt(c, Math.max(piso, Math.round((Number(c.kcal) || kcalAlvo) + delta))));
      }
      if (m.treinoCiclo && Number(m.treinoCiclo.mediaSemanal) > 0) {
        m.treinoCiclo.mediaSemanal = kcalAlvo;
      }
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
