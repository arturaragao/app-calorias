// views/metas.js — editor de metas estilo MacroFactor:
// kcal planejada = meta efetiva; edita-se só Proteína e Gordura e o Carboidrato fecha as calorias
// (carb_g = (kcal − 4·P − 9·G) / 4 — fatores de Atwater, FAO 2003).

import { db } from '../db.js';
import { estado, salvarMetas, salvarConfig, pesoAtual } from '../state.js';

/** Guarda a massa magra da última avaliação nos conjuntos, para o Diário calcular a proteína igual a esta tela. */
const comMassaMagra = (m, mm) => (mm > 0 ? { ...m, base: { ...m.base, massaMagraRef: mm }, semana: (m.semana || []).map((c) => ({ ...c, massaMagraRef: mm })) } : m);
import { ic } from '../icones.js';
import {
  resolverConjunto, gramasParaPct,
  metaCalorica, registrarHistorico, migrarMetas,
  calcularCicloTreino, ATALHOS_MACROS, aplicarAtalhoMacros,
} from '../goals.js';
import { topo, esc, $, aviso, campoPasso, ligarPassos, valorDe, seg } from '../ui.js';
import { chaveData, fmtKcal, fmtMacro, fmtG, fmtNum, fmtData, lerNumero, DIAS_CURTOS, DIAS_SEMANA, diaSemana } from '../utils.js';
import { idadePerfil } from './onboarding.js';

const NOMES = { prot: 'Proteína', carb: 'Carboidrato', gord: 'Gordura' };
const PASSO = { pct: 1, g: 1, gkg: 0.1 };
const SUF = { pct: '%', g: 'g', gkg: 'g/kg' };
const EDITAVEIS = ['prot', 'gord'];

let m, diaSel, peso, dobraRecente, tela;

async function lerUltimaMassaMagra() {
  const rows = await db.getAll('skinfolds').catch(() => []);
  const comMM = rows.map(([, v]) => v).filter((r) => r && Number(r.mMagra) > 0)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.ts || 0) - (b.ts || 0)));
  return comMM.length ? comMM.at(-1) : null;
}

export async function render(t) {
  tela = t;
  const [p, mm] = await Promise.all([pesoAtual(), lerUltimaMassaMagra()]);
  peso = p;
  dobraRecente = mm;
  m = migrarMetas(estado.metas, peso, dobraRecente?.mMagra ?? null);
  if (!m.treinoCiclo) {
    m.treinoCiclo = {
      mediaSemanal: Math.round(m.base?.kcal || 2000),
      diasTreino: 4,
      difKcal: Number(m.treinoExtra) > 0 ? Math.round(Number(m.treinoExtra)) : 300,
    };
  }
  diaSel = diaSemana(chaveData());
  topo('<a class="ico" href="#config" aria-label="Voltar">' + ic('chevron-left') + '</a><h1>Metas</h1><span style="width:48px"></span>');
  desenhar();
}

const atual = () => (m.modo === 'semana' ? m.semana[diaSel] : m.base);

function mediaSemanalAtual() {
  if (m.modo === 'semana') return m.semana.reduce((s, c) => s + (Number(c.kcal) || 0), 0) / 7;
  if (m.modo === 'treino') return calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal).mediaSemanal;
  return Number(m.base.kcal) || 0;
}

function htmlCampoCarbReadonly(r, mm) {
  const valExib = mm === 'pct' ? fmtNum(Math.round(r.pct.carb))
    : mm === 'gkg' ? fmtNum(peso > 0 ? Math.round((r.carb / peso) * 10) / 10 : 0)
    : fmtNum(Math.round(r.carb));
  return `<div class="campo mt-carb-ro${r.carbNegativo ? ' alerta' : ''}">
    <div class="mt-carb-top">
      <span>Carboidrato</span>
      <small>ajusta sozinho para fechar as calorias</small>
    </div>
    <div class="mt-carb-val">
      <input type="text" name="carb" value="${valExib}" readonly aria-readonly="true" aria-label="Carboidrato calculado automaticamente">
      <span class="mudo">${SUF[mm]}</span>
    </div>
  </div>`;
}

function htmlResumoMacroFactor(r) {
  const kP = r.prot * 4, kC = r.carb * 4, kG = r.gord * 9;
  const kTot = kP + kC + kG || 1;
  const pctP = (kP / kTot) * 100, pctC = (kC / kTot) * 100, pctG = (kG / kTot) * 100;
  const gkg = (v) => (peso > 0 ? `${fmtNum(Math.round((v / peso) * 10) / 10)} g/kg` : '—');
  const media = Math.round(mediaSemanalAtual());
  return `
    <div class="mt-resumo-top">
      <div><b class="num">${fmtKcal(r.kcal)}</b> <span class="mudo">kcal meta</span></div>
      ${m.modo !== 'iguais' ? `<span class="mudo num">Média semanal: <b>${fmtKcal(media)}</b> kcal</span>` : ''}
    </div>
    <div class="pilha mt-pilha" aria-hidden="true">
      <i style="width:${pctP.toFixed(1)}%;background:var(--prot)"></i>
      <i style="width:${pctC.toFixed(1)}%;background:var(--carb)"></i>
      <i style="width:${pctG.toFixed(1)}%;background:var(--gord)"></i>
    </div>
    <div class="mt-macros-grid num">
      <div class="mt-mac-col prot">
        <span class="mt-mac-lbl"><i aria-hidden="true"></i>Proteína</span>
        <b>${fmtMacro(r.prot)} g</b>
        <small>${fmtNum(Math.round(pctP))}% · ${r.protBase === 'massa_magra' && r.pesoProtUsado ? `${fmtNum(Math.round((r.prot / r.pesoProtUsado) * 10) / 10)} g/kg MM` : gkg(r.prot)}</small>
      </div>
      <div class="mt-mac-col carb${r.carbNegativo ? ' alerta' : ''}">
        <span class="mt-mac-lbl"><i aria-hidden="true"></i>Carboidrato</span>
        <b>${fmtMacro(r.carb)} g</b>
        <small>${fmtNum(Math.round(pctC))}% · ${gkg(r.carb)}</small>
      </div>
      <div class="mt-mac-col gord">
        <span class="mt-mac-lbl"><i aria-hidden="true"></i>Gordura</span>
        <b>${fmtMacro(r.gord)} g</b>
        <small>${fmtNum(Math.round(pctG))}% · ${gkg(r.gord)}</small>
      </div>
    </div>
    ${r.carbNegativo ? `<p class="nota alerta mt-aviso-neg">${ic('triangle-alert', 'p')} Proteína e gordura somam ${fmtKcal(r.kcal + r.excessoKcal)} kcal — ${fmtKcal(r.excessoKcal)} kcal acima da meta de ${fmtKcal(r.kcal)} kcal. Carboidrato ficou em 0 g. Aumente as calorias ou reduza P/G.</p>`
    : `<p class="mudo mt-ok-linha">Fecha exatamente em ${fmtKcal(r.kcal)} kcal (4/4/9 kcal/g).</p>`}
  `;
}

function desenhar() {
  const c = atual();
  const mm = c.macroModo;
  const temMM = Number(dobraRecente?.mMagra) > 0;
  const protBase = c.protBase === 'massa_magra' && temMM ? 'massa_magra' : 'peso';
  const ciclo = m.modo === 'treino'
    ? calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal)
    : null;

  tela.innerHTML = `
    <div class="card">
      ${seg('modo', [['iguais', 'Iguais'], ['treino', 'Treino × descanso'], ['semana', 'Por semana']], m.modo)}
      ${m.modo === 'semana' ? `<div class="dias" role="group" aria-label="Dia da semana">${DIAS_CURTOS.map((d, i) =>
        `<button type="button" data-diasel="${i}" aria-pressed="${i === diaSel}" aria-label="${DIAS_SEMANA[i]}">${d}</button>`).join('')}</div>
        <div class="mt-sem-rodape">
          <button type="button" class="btn peq" data-copiar>Copiar ${DIAS_SEMANA[diaSel].toLowerCase()} para todos</button>
          <span class="mudo num" id="mt-media-sem">Média: <b>${fmtKcal(mediaSemanalAtual())}</b> kcal</span>
        </div>` : ''}
      ${m.modo === 'treino' ? `
        <div class="mt-ciclo-wrap">
          <div class="grade2">
            ${campoPasso('mediaSemanal', m.treinoCiclo.mediaSemanal, { passo: 25, rotulo: 'Média semanal (kcal)', sufixo: 'kcal' })}
            ${campoPasso('difKcal', m.treinoCiclo.difKcal, { passo: 25, rotulo: 'A mais no treino', sufixo: 'kcal' })}
          </div>
          ${campoPasso('diasTreino', m.treinoCiclo.diasTreino, { passo: 1, rotulo: 'Dias de treino por semana (1–6)', sufixo: 'dias' })}
          <div class="mt-ciclo-res num" id="mt-ciclo-res">
            <span><b>${ic('dumbbell', 'p')} Treino (${ciclo.diasTreino}×):</b> ${fmtKcal(ciclo.kcalTreino)} kcal</span>
            <span><b>Descanso (${ciclo.diasDescanso}×):</b> ${fmtKcal(ciclo.kcalDescanso)} kcal</span>
          </div>
          <p class="mudo" style="margin:4px 0 0;font-size:var(--fs-13)">Usa automaticamente os dias marcados como treino no Diário ou com treino salvo, mantendo a média semanal.</p>
        </div>` : ''}
    </div>

    <form class="card" id="f" novalidate>
      <div class="card-tit">
        <h2>Calorias ${m.modo === 'semana' ? '— ' + DIAS_SEMANA[diaSel] : ''}</h2>
        <button type="button" class="btn peq" data-sugerir>Usar perfil</button>
      </div>
      ${m.modo === 'treino'
        ? `<p class="mudo" style="margin:0 0 10px">No modo Treino × descanso, o resumo abaixo usa o dia de descanso (${fmtKcal(ciclo.kcalDescanso)} kcal); nos dias de treino sobe para ${fmtKcal(ciclo.kcalTreino)} kcal (diferença em carboidrato).</p>`
        : campoPasso('kcal', c.kcal, { passo: 10, rotulo: 'Meta de calorias (kcal)', sufixo: 'kcal' })}

      <div class="card-tit" style="margin:14px 0 6px">
        <h2>Macronutrientes</h2>
      </div>
      ${seg('macroModo', [['pct', '% das kcal'], ['g', 'Gramas'], ['gkg', 'g/kg']], mm)}

      <div class="mt-atalhos" role="group" aria-label="Atalhos de distribuição">
        ${ATALHOS_MACROS.map((at) => `<button type="button" class="chip-tog" data-atalho="${at.id}">${esc(at.nome)}</button>`).join('')}
      </div>

      ${mm === 'gkg' ? `
        <div class="mt-base-prot">
          <span class="mudo">Base da proteína:</span>
          <div class="seg peq" role="group" data-seg="protBase">
            <button type="button" data-v="peso" aria-pressed="${protBase === 'peso'}">Peso total</button>
            <button type="button" data-v="massa_magra" aria-pressed="${protBase === 'massa_magra'}" ${temMM ? '' : 'disabled'}>Massa magra</button>
          </div>
          <small class="mudo">${protBase === 'massa_magra' && temMM
            ? `Proteína usa ${fmtNum(Math.round(dobraRecente.mMagra * 10) / 10)} kg de massa magra (${fmtData(dobraRecente.data)}); gordura usa ${peso ? fmtNum(peso) + ' kg' : 'peso total'}.`
            : temMM
              ? `Peso usado: ${peso ? fmtNum(peso) + ' kg' : '— cadastre no perfil'} (última dobra: ${fmtNum(Math.round(dobraRecente.mMagra * 10) / 10)} kg MM).`
              : `Peso usado: ${peso ? fmtNum(peso) + ' kg' : '— cadastre no perfil'}. Para usar massa magra, registre dobras em Corpo › Registros.`}</small>
        </div>` : ''}

      ${EDITAVEIS.map((k) => campoPasso(k, c[mm][k], { passo: PASSO[mm], rotulo: NOMES[k], sufixo: SUF[mm] })).join('')}
      <div id="mt-carb-box">${htmlCampoCarbReadonly(resolverConjunto(m.modo === 'treino' ? { ...c, kcal: ciclo.kcalDescanso } : c, peso, { massaMagra: dobraRecente?.mMagra }), mm)}</div>

      <div id="resumo" class="mt-resumo"></div>

      <h2 style="margin:14px 0 6px">Fibra e sódio</h2>
      <div class="grade2">${campoPasso('fibra', c.fibra, { passo: 1, rotulo: 'Fibra (g)' })}${campoPasso('sodio', c.sodio, { passo: 100, rotulo: 'Sódio (mg)' })}</div>
      <p class="erro" id="erro"></p>
      <button class="btn prim bloco" type="submit">Salvar metas</button>
      <p class="mudo" style="margin-bottom:0">As metas novas valem a partir de hoje; dias anteriores mantêm a meta que tinham.</p>
    </form>

    <div class="card"><label class="linha"><input type="checkbox" id="recalc" ${estado.config.recalcularComPeso ? 'checked' : ''} style="flex:0;width:22px;height:22px">
      <span>Recalcular a meta calórica quando o peso mudar</span></label></div>

    ${m.modo !== 'treino' ? `<form class="card" id="f-treino" novalidate><h2 style="margin-bottom:6px">${ic('dumbbell')} Dia de treino</h2>
      <p class="mudo" style="margin-top:0">Nos dias marcados como treino no Diário, a meta soma este tanto (em carboidratos; proteína e gordura não mudam). Para compensar nos dias de descanso mantendo a média semanal, use o modo <b>Treino × descanso</b> acima.</p>
      <div class="linha"><input type="text" inputmode="numeric" name="extra" value="${fmtNum(m.treinoExtra || 0)}" style="max-width:120px" aria-label="kcal extras">
        <span class="mudo">kcal a mais</span><button class="btn prim">Salvar</button></div>
      <p class="erro" id="erro-t"></p></form>` : ''}`;

  const f = $('#f', tela);
  const atualizarCalculo = () => {
    lerParaConjunto();
    if (m.modo === 'treino') {
      const cT = calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal);
      const resEl = $('#mt-ciclo-res', tela);
      if (resEl) {
        resEl.innerHTML = `<span><b>${ic('dumbbell', 'p')} Treino (${cT.diasTreino}×):</b> ${fmtKcal(cT.kcalTreino)} kcal</span>
          <span><b>Descanso (${cT.diasDescanso}×):</b> ${fmtKcal(cT.kcalDescanso)} kcal</span>`;
      }
    }
    const medEl = $('#mt-media-sem', tela);
    if (medEl) medEl.innerHTML = `Média: <b>${fmtKcal(mediaSemanalAtual())}</b> kcal`;
    resumo();
  };

  ligarPassos(f, atualizarCalculo);
  const cicloWrap = tela.querySelector('.mt-ciclo-wrap');
  if (cicloWrap) ligarPassos(cicloWrap, atualizarCalculo);
  resumo();

  tela.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const s = b.closest('[data-seg]');
    if (s?.dataset.seg === 'modo') {
      lerParaConjunto();
      const iguais = m.semana.every((x) => JSON.stringify(x) === JSON.stringify(m.semana[0]));
      if (b.dataset.v === 'semana' && m.modo !== 'semana' && iguais) m.semana = m.semana.map(() => structuredClone(m.base));
      if (b.dataset.v === 'treino' && !m.treinoCiclo) {
        m.treinoCiclo = { mediaSemanal: Math.round(m.base.kcal || 2000), diasTreino: 4, difKcal: 300 };
      }
      m.modo = b.dataset.v;
      return desenhar();
    }
    if (s?.dataset.seg === 'macroModo') {
      lerParaConjunto();
      trocarMacroModo(b.dataset.v);
      return desenhar();
    }
    if (s?.dataset.seg === 'protBase') {
      if (b.disabled) return;
      lerParaConjunto();
      atual().protBase = b.dataset.v;
      return desenhar();
    }
    if (b.dataset.atalho) {
      lerParaConjunto();
      const novo = aplicarAtalhoMacros(atual(), b.dataset.atalho, peso, dobraRecente?.mMagra ?? null);
      if (m.modo === 'semana') m.semana[diaSel] = novo; else m.base = novo;
      return desenhar();
    }
    if (b.dataset.diasel) {
      lerParaConjunto();
      diaSel = Number(b.dataset.diasel);
      return desenhar();
    }
    if ('copiar' in b.dataset) {
      lerParaConjunto();
      m.semana = m.semana.map(() => structuredClone(atual()));
      aviso('Copiado para todos os dias (salve para confirmar)');
      return desenhar();
    }
    if ('sugerir' in b.dataset) {
      const p = estado.perfil;
      const k = Math.round(metaCalorica({ ...p, idade: idadePerfil(p) }).kcal);
      if (m.modo === 'treino') {
        m.treinoCiclo.mediaSemanal = k;
        const inp = tela.querySelector('[name="mediaSemanal"]');
        if (inp) inp.value = fmtNum(k);
      } else {
        f.kcal.value = fmtNum(k);
      }
      atualizarCalculo();
    }
  };

  $('#recalc', tela).onchange = (e) => { estado.config.recalcularComPeso = e.target.checked; salvarConfig(); };

  const fTreino = $('#f-treino', tela);
  if (fTreino) fTreino.onsubmit = async (e) => {
    e.preventDefault();
    const v = lerNumero(e.target.extra.value || '0');
    if (!(v >= 0 && v <= 2000)) { $('#erro-t', tela).textContent = 'Use um valor entre 0 e 2000 kcal.'; return; }
    $('#erro-t', tela).textContent = '';
    m.treinoExtra = Math.round(v);
    const salvo = structuredClone(estado.metas);
    salvo.treinoExtra = m.treinoExtra;
    await salvarMetas(registrarHistorico(comMassaMagra(salvo, dobraRecente?.mMagra), chaveData()));
    aviso(m.treinoExtra ? `Dia de treino: +${m.treinoExtra} kcal (vale a partir de hoje)` : 'Dia de treino sem extra de calorias');
  };

  f.onsubmit = async (e) => {
    e.preventDefault();
    lerParaConjunto();
    const erro = validar();
    $('#erro', f).textContent = erro;
    if (erro) return;
    // Garante carb calculado e salvo de forma consistente no conjunto
    const sincronizarCarb = (c) => {
      const r = resolverConjunto(c, peso, { massaMagra: dobraRecente?.mMagra ?? null });
      c.carbAuto = true;
      c.g.carb = Math.round(r.carb * 10) / 10;
      c.pct.carb = Math.round(r.pct.carb * 10) / 10;
      if (peso > 0) c.gkg.carb = Math.round((r.carb / peso) * 100) / 100;
    };
    if (m.modo === 'treino') {
      const cT = calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal);
      m.base.kcal = cT.kcalDescanso;
      m.treinoCiclo = { mediaSemanal: Math.round(m.treinoCiclo.mediaSemanal), diasTreino: cT.diasTreino, difKcal: cT.difKcal };
    }
    sincronizarCarb(m.base);
    m.semana.forEach(sincronizarCarb);
    await salvarMetas(registrarHistorico(comMassaMagra(m, dobraRecente?.mMagra), chaveData()));
    aviso('Metas salvas');
    location.hash = '#diario';
  };
}

/** Lê o formulário para o conjunto em edição (sem validar). */
function lerParaConjunto() {
  const f = $('#f', tela);
  if (!f) return;
  const c = atual();
  const num = (raiz, n, padrao) => { const v = valorDe(raiz, n); return isNaN(v) ? padrao : v; };
  if (m.modo === 'treino') {
    const cw = tela.querySelector('.mt-ciclo-wrap');
    if (cw) {
      m.treinoCiclo.mediaSemanal = num(cw, 'mediaSemanal', m.treinoCiclo.mediaSemanal);
      m.treinoCiclo.difKcal = Math.max(0, num(cw, 'difKcal', m.treinoCiclo.difKcal));
      m.treinoCiclo.diasTreino = Math.min(6, Math.max(1, Math.round(num(cw, 'diasTreino', m.treinoCiclo.diasTreino))));
    }
    c.kcal = calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal).kcalDescanso;
  } else if (f.kcal) {
    c.kcal = num(f, 'kcal', c.kcal);
  }
  for (const k of EDITAVEIS) c[c.macroModo][k] = num(f, k, c[c.macroModo][k]);
  c.fibra = num(f, 'fibra', c.fibra);
  c.sodio = num(f, 'sodio', c.sodio);
}

/** Converte os valores atuais para o novo modo, mantendo os mesmos gramas de P e G (C recalcula sozinho). */
function trocarMacroModo(novo) {
  const c = atual();
  const r = resolverConjunto(c, peso, { massaMagra: dobraRecente?.mMagra ?? null });
  const gramas = { prot: r.prot, carb: r.carb, gord: r.gord };
  const arred = (o, casas) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 10 ** casas) / 10 ** casas]));
  if (novo === 'g') c.g = arred(gramas, 0);
  if (novo === 'gkg' && peso) {
    const pesoProt = c.protBase === 'massa_magra' && dobraRecente?.mMagra > 0 ? dobraRecente.mMagra : peso;
    c.gkg = {
      prot: Math.round((gramas.prot / pesoProt) * 10) / 10,
      carb: Math.round((gramas.carb / peso) * 10) / 10,
      gord: Math.round((gramas.gord / peso) * 10) / 10,
    };
  }
  if (novo === 'pct') c.pct = arred(gramasParaPct(gramas), 0);
  c.macroModo = novo;
  c.carbAuto = true;
}

function validar() {
  if (m.modo === 'treino') {
    const cT = calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal);
    if (!(cT.kcalDescanso >= 800 && cT.kcalTreino <= 10000)) return 'Calorias de treino e descanso devem ficar entre 800 e 10000.';
  }
  const lista = m.modo === 'semana' ? m.semana : [m.base];
  for (const [i, c] of lista.entries()) {
    const onde = m.modo === 'semana' ? ` (${DIAS_SEMANA[i]})` : '';
    if (m.modo !== 'treino' && !(c.kcal >= 800 && c.kcal <= 10000)) return `Calorias devem ficar entre 800 e 10000${onde}.`;
    if (EDITAVEIS.some((k) => !(c[c.macroModo][k] >= 0))) return `Proteína e gordura não podem ser negativas${onde}.`;
    if (c.macroModo === 'gkg' && !peso) return 'Para g/kg, informe o peso no perfil.';
    if (!(c.fibra >= 0) || !(c.sodio >= 0)) return `Fibra e sódio não podem ser negativos${onde}.`;
  }
  return '';
}

function resumo() {
  const c = atual();
  const kcalRef = m.modo === 'treino'
    ? calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal).kcalDescanso
    : c.kcal;
  const r = resolverConjunto({ ...c, kcal: kcalRef }, peso, { massaMagra: dobraRecente?.mMagra ?? null });
  const carbBox = $('#mt-carb-box', tela);
  if (carbBox) carbBox.innerHTML = htmlCampoCarbReadonly(r, c.macroModo);
  const resEl = $('#resumo', tela);
  if (resEl) resEl.innerHTML = htmlResumoMacroFactor(r);
}
