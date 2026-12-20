// goals.js — cálculo de metas (funções puras, testadas em tests/run.js).

import { diaSemana } from './utils.js';

// ---------- Gasto energético ----------

/**
 * TMB por Mifflin-St Jeor.
 * Ref.: Mifflin MD, St Jeor ST et al. "A new predictive equation for resting energy
 * expenditure in healthy individuals." Am J Clin Nutr 1990;51(2):241-247.
 * homem: 10·peso(kg) + 6,25·altura(cm) − 5·idade + 5 ; mulher: … − 161
 */
export function tmbMifflin({ sexo, peso, altura, idade }) {
  const base = 10 * peso + 6.25 * altura - 5 * idade;
  return sexo === 'F' ? base - 161 : base + 5;
}

/** Fatores de atividade (multiplicadores convencionais definidos no CLAUDE.md, seção 4.3). */
export const FATORES_ATIVIDADE = {
  sedentario: { fator: 1.2, nome: 'Sedentário' },
  leve: { fator: 1.375, nome: 'Leve (1–3x/semana)' },
  moderado: { fator: 1.55, nome: 'Moderado (3–5x/semana)' },
  intenso: { fator: 1.725, nome: 'Intenso (6–7x/semana)' },
  muito: { fator: 1.9, nome: 'Muito intenso (2x/dia, trabalho físico)' },
};

export function tdee(tmb, atividade) {
  return tmb * (FATORES_ATIVIDADE[atividade]?.fator ?? 1.2);
}

/**
 * Ajuste diário = ritmo (kg/semana) × 7700 ÷ 7.
 * 7700 kcal/kg ≈ 3500 kcal/lb (Wishnofsky M. Am J Clin Nutr 1958;6:542-546) — aproximação.
 * Negativo para perder, positivo para ganhar.
 */
export function ajusteDiario(objetivo, ritmoKgSemana) {
  const a = (Math.abs(ritmoKgSemana) * 7700) / 7;
  if (objetivo === 'perder') return -a;
  if (objetivo === 'ganhar') return a;
  return 0;
}

/** Piso de segurança (CLAUDE.md 4.3): 1200 kcal mulher / 1500 kcal homem. */
export const pisoKcal = (sexo) => (sexo === 'F' ? 1200 : 1500);

/** Meta calórica sugerida a partir do perfil. Retorna detalhes para exibir. */
export function metaCalorica(perfil) {
  const tmb = tmbMifflin(perfil);
  const gasto = tdee(tmb, perfil.atividade);
  const ajuste = ajusteDiario(perfil.objetivo, perfil.ritmo || 0);
  const bruta = gasto + ajuste;
  const piso = pisoKcal(perfil.sexo);
  const abaixoPiso = bruta < piso;
  return { tmb, tdee: gasto, ajuste, bruta, piso, abaixoPiso, kcal: abaixoPiso ? piso : bruta };
}

// ---------- Macros ----------

export const KCAL_G = { prot: 4, carb: 4, gord: 9 };
export const MACROS = ['prot', 'carb', 'gord'];

/** % das kcal -> gramas. */
export function pctParaGramas(kcal, pct) {
  const r = {};
  for (const m of MACROS) r[m] = (kcal * (pct[m] || 0)) / 100 / KCAL_G[m];
  return r;
}

/** gramas -> % das kcal (das kcal derivadas dos próprios macros). */
export function gramasParaPct(g) {
  const kcal = kcalDeMacros(g);
  const r = {};
  for (const m of MACROS) r[m] = kcal ? ((g[m] || 0) * KCAL_G[m] * 100) / kcal : 0;
  return r;
}

export function gkgParaGramas(gkg, peso) {
  const r = {};
  for (const m of MACROS) r[m] = (gkg[m] || 0) * peso;
  return r;
}

export function gramasParaGkg(g, peso) {
  const r = {};
  for (const m of MACROS) r[m] = peso ? (g[m] || 0) / peso : 0;
  return r;
}

export function kcalDeMacros(g) {
  return MACROS.reduce((s, m) => s + (g[m] || 0) * KCAL_G[m], 0);
}

export const somaPct = (pct) => MACROS.reduce((s, m) => s + (Number(pct[m]) || 0), 0);

/**
 * Carboidrato residual para fechar exatamente as calorias planejadas.
 * Fatores de Atwater: proteína 4 kcal/g, carboidrato 4 kcal/g, gordura 9 kcal/g
 * (FAO Food and Nutrition Paper 77, 2003).
 * Fórmula: carb_g = (kcal − 4·P − 9·G) / 4.
 * Se der negativo, carb = 0 e `carbNegativo = true` com `excessoKcal`.
 */
export function calcularCarbResidual(kcal, protG, gordG) {
  const k = Math.max(0, Number(kcal) || 0);
  const p = Math.max(0, Number(protG) || 0);
  const g = Math.max(0, Number(gordG) || 0);
  const kcalPG = p * KCAL_G.prot + g * KCAL_G.gord;
  const carbBruto = (k - kcalPG) / KCAL_G.carb;
  const carbNegativo = carbBruto < -1e-9;
  const carb = carbNegativo ? 0 : Math.max(0, carbBruto);
  const excessoKcal = carbNegativo ? kcalPG - k : 0;
  return { carb, kcalPG, carbNegativo, excessoKcal };
}

/**
 * Calcula calorias de dia de treino × descanso mantendo a média semanal exata.
 * Seja nT dias de treino, nD = 7 − nT dias de descanso, média M e diferença D = T − R:
 * (nT·T + nD·R) / 7 = M ⇒ R = M − (D·nT) / 7 e T = R + D.
 */
export function calcularCicloTreino(mediaSemanal, diasTreino = 4, difKcal = 0) {
  const media = Math.max(0, Number(mediaSemanal) || 0);
  const nT = Math.min(6, Math.max(1, Math.round(Number(diasTreino) || 4)));
  const nD = 7 - nT;
  const dif = Math.max(0, Number(difKcal) || 0);
  const kcalDescanso = Math.max(0, Math.round(media - (dif * nT) / 7));
  const kcalTreino = Math.round(kcalDescanso + dif);
  const mediaEfetiva = (kcalTreino * nT + kcalDescanso * nD) / 7;
  return { kcalTreino, kcalDescanso, diasTreino: nT, diasDescanso: nD, difKcal: dif, mediaSemanal: mediaEfetiva };
}

/**
 * Atalhos de distribuição de macros (alteram apenas Proteína e Gordura; Carboidrato fecha as kcal).
 * Faixas de proteína baseadas em evidência:
 * - Morton RW et al. Br J Sports Med 2018;52:376-384 (~1,6–2,2 g/kg peso corporal/dia para hipertrofia).
 * - Helms ER et al. JISSN 2014;11:20 (massa livre de gordura em déficit: ~2,3–3,1 g/kg MM).
 */
export const ATALHOS_MACROS = [
  { id: 'equilibrada', nome: 'Equilibrada', gkg: { prot: 1.8, gord: 0.8 }, gkgMM: { prot: 2.2, gord: 0.8 }, pct: { prot: 28, gord: 28 } },
  { id: 'mais_gordura', nome: 'Mais gordura', gkg: { prot: 1.8, gord: 1.1 }, gkgMM: { prot: 2.2, gord: 1.1 }, pct: { prot: 26, gord: 35 } },
  { id: 'mais_carbo', nome: 'Mais carboidrato', gkg: { prot: 1.8, gord: 0.6 }, gkgMM: { prot: 2.2, gord: 0.6 }, pct: { prot: 26, gord: 20 } },
];

/** Aplica um atalho ao conjunto sem alterar calorias planejadas, recalculando apenas P e G (C fecha). */
export function aplicarAtalhoMacros(conjunto, atalhoId, peso = 0, massaMagra = null) {
  const at = ATALHOS_MACROS.find((x) => x.id === atalhoId);
  if (!at) return conjunto;
  const c = structuredCloneSafe(conjunto);
  const usaMM = c.macroModo === 'gkg' && c.protBase === 'massa_magra' && massaMagra > 0;
  if (c.macroModo === 'pct') {
    c.pct = { prot: at.pct.prot, gord: at.pct.gord, carb: Math.max(0, 100 - at.pct.prot - at.pct.gord) };
  } else if (c.macroModo === 'gkg') {
    const ref = usaMM ? at.gkgMM : at.gkg;
    c.gkg = { ...(c.gkg || {}), prot: ref.prot, gord: ref.gord };
    const pesoProt = usaMM ? massaMagra : (peso || 0);
    const { carb } = calcularCarbResidual(c.kcal, c.gkg.prot * pesoProt, c.gkg.gord * (peso || 0));
    c.gkg.carb = peso > 0 ? Math.round((carb / peso) * 100) / 100 : 0;
  } else {
    const protG = peso > 0 ? Math.round((usaMM ? at.gkgMM.prot * massaMagra : at.gkg.prot * peso))
      : Math.round((c.kcal * at.pct.prot) / 100 / KCAL_G.prot);
    const gordG = peso > 0 ? Math.round(at.gkg.gord * peso)
      : Math.round((c.kcal * at.pct.gord) / 100 / KCAL_G.gord);
    const { carb } = calcularCarbResidual(c.kcal, protG, gordG);
    c.g = { prot: protG, gord: gordG, carb: Math.round(carb) };
  }
  c.carbAuto = true;
  return c;
}

// ---------- Conjuntos de metas ----------
// conjunto = { kcal, macroModo: 'pct'|'g'|'gkg', protBase: 'peso'|'massa_magra', pct:{prot,carb,gord}, g:{…}, gkg:{…}, fibra, sodio, carbAuto }
// Em todos os modos, kcal é a meta planejada/efetiva; edita-se P e G e o carboidrato fecha as calorias:
// carb_g = (kcal − 4·P − 9·G) / 4.

export function novoConjunto(kcal, extra = {}) {
  const pct = { prot: 25, carb: 45, gord: 30 };
  const g = pctParaGramas(kcal, pct);
  return {
    kcal, macroModo: 'pct', protBase: 'peso', pct, g,
    gkg: { prot: 1.7, carb: 3, gord: 1 },
    fibra: 30, sodio: 2000, carbAuto: true, ...extra,
  };
}

/**
 * Migra um conjunto salvo para a regra de carboidrato automático, preservando P e G salvos
 * (ex.: 1,7 g/kg de proteína e 1 g/kg de gordura).
 */
export function migrarConjunto(c, peso = 0, massaMagra = null) {
  const base = novoConjunto(Number(c?.kcal) || 2000);
  const out = {
    ...base,
    ...c,
    pct: { ...base.pct, ...(c?.pct || {}) },
    g: { ...base.g, ...(c?.g || {}) },
    gkg: { ...base.gkg, ...(c?.gkg || {}) },
    protBase: c?.protBase === 'massa_magra' ? 'massa_magra' : 'peso',
    carbAuto: true,
  };
  const k = Number(out.kcal) || 0;
  // Mantém P e G intactos em todos os modos e recalcula apenas o carboidrato residual
  const carbPct = Math.max(0, Math.round((100 - (Number(out.pct.prot) || 0) - (Number(out.pct.gord) || 0)) * 100) / 100);
  out.pct.carb = carbPct;
  out.g.carb = Math.round(calcularCarbResidual(k, out.g.prot, out.g.gord).carb * 10) / 10;
  if (peso > 0) {
    const pesoProt = out.protBase === 'massa_magra' && massaMagra > 0 ? massaMagra : peso;
    const res = calcularCarbResidual(k, out.gkg.prot * pesoProt, out.gkg.gord * peso);
    out.gkg.carb = Math.round((res.carb / peso) * 100) / 100;
  }
  return out;
}

/** Migra o objeto metas completo sem perder valores atuais nem entradas históricas. */
export function migrarMetas(metas, peso = 0, massaMagra = null) {
  if (!metas) return metas;
  const out = structuredCloneSafe(metas);
  out.base = migrarConjunto(out.base, peso, massaMagra);
  if (Array.isArray(out.semana) && out.semana.length === 7) out.semana = out.semana.map((c) => migrarConjunto(c, peso, massaMagra));
  else out.semana = Array.from({ length: 7 }, () => structuredCloneSafe(out.base));
  return out;
}

/** Resolve um conjunto em valores efetivos (kcal e gramas) usando o peso (e massa magra opcional). */
export function resolverConjunto(c, peso, opts = {}) {
  const massaMagra = Number(opts?.massaMagra ?? opts) > 0 && typeof opts === 'object' ? Number(opts.massaMagra) : null;
  const protBase = c.protBase === 'massa_magra' && massaMagra > 0 ? 'massa_magra' : 'peso';
  const k = Math.max(0, Number(c.kcal) || 0);
  let prot = 0, gord = 0;
  if (c.macroModo === 'g') {
    prot = Math.max(0, Number(c.g?.prot) || 0);
    gord = Math.max(0, Number(c.g?.gord) || 0);
  } else if (c.macroModo === 'gkg') {
    const p = Math.max(0, Number(peso) || 0);
    const pesoProt = protBase === 'massa_magra' ? massaMagra : p;
    prot = Math.max(0, Number(c.gkg?.prot) || 0) * pesoProt;
    gord = Math.max(0, Number(c.gkg?.gord) || 0) * p;
  } else {
    prot = (k * Math.max(0, Number(c.pct?.prot) || 0)) / 100 / KCAL_G.prot;
    gord = (k * Math.max(0, Number(c.pct?.gord) || 0)) / 100 / KCAL_G.gord;
  }
  const { carb, carbNegativo, excessoKcal } = calcularCarbResidual(k, prot, gord);
  const pct = gramasParaPct({ prot, carb, gord });
  return {
    kcal: k, prot, carb, gord,
    fibra: c.fibra, sodio: c.sodio,
    kcalPlanejada: k, diferenca: 0, macroModo: c.macroModo,
    carbNegativo, excessoKcal, protBase,
    pesoProtUsado: c.macroModo === 'gkg' ? (protBase === 'massa_magra' ? massaMagra : (Number(peso) || 0)) : (Number(peso) || 0),
    pct,
  };
}

/**
 * metas = { modo: 'iguais'|'treino'|'semana', base: conjunto, semana: [7 conjuntos],
 *           treinoCiclo?: { mediaSemanal, diasTreino, difKcal }, treinoExtra?: number, historico: [...] }
 * Configuração de metas vigente na data (entrada do histórico ou as metas atuais).
 */
export function metasVigentes(metas, chave) {
  if (!metas.historico?.length) return metas;
  const ord = metas.historico.slice().sort((a, b) => (a.desde < b.desde ? -1 : 1));
  const vig = ord.filter((h) => h.desde <= chave);
  return vig.length ? vig[vig.length - 1] : ord[0];
}

export function conjuntoDoDia(metas, chave, { treino = false } = {}) {
  const m = metasVigentes(metas, chave);
  if (m.modo === 'semana' && m.semana?.length === 7) return m.semana[diaSemana(chave)];
  if (m.modo === 'treino' && m.treinoCiclo) {
    const ciclo = calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal);
    return { ...m.base, kcal: treino ? ciclo.kcalTreino : ciclo.kcalDescanso };
  }
  return m.base;
}

/**
 * Meta efetiva do dia. `treino`: dia marcado como treino → no modo 'treino' usa kcalTreino mantendo a média semanal;
 * nos demais modos soma `treinoExtra` kcal (vigente na data), todas em carboidrato (4 kcal/g), sem mexer em P e G.
 */
export function metaDoDia(metas, chave, peso, { treino = false, massaMagra = null } = {}) {
  const m = metasVigentes(metas, chave);
  const c = conjuntoDoDia(metas, chave, { treino });
  const r = resolverConjunto(c, peso, { massaMagra });
  if (m.modo === 'treino' && m.treinoCiclo) {
    r.treinoCiclo = calcularCicloTreino(m.treinoCiclo.mediaSemanal, m.treinoCiclo.diasTreino, m.treinoCiclo.difKcal);
    if (treino) r.diaTreino = true;
    return r;
  }
  const extra = treino ? Number(m.treinoExtra) || 0 : 0;
  if (extra > 0) { r.kcal += extra; r.carb += extra / 4; r.kcalPlanejada += extra; r.treinoExtra = extra; }
  return r;
}

/** Grava a configuração atual no histórico a partir de `desde` (substitui entrada do mesmo dia). */
export function registrarHistorico(metas, desde) {
  const snap = JSON.parse(JSON.stringify({
    desde, modo: metas.modo, base: metas.base, semana: metas.semana,
    treinoExtra: metas.treinoExtra || 0,
    ...(metas.treinoCiclo ? { treinoCiclo: metas.treinoCiclo } : {}),
  }));
  const hist = (metas.historico || []).filter((h) => h.desde !== desde);
  hist.push(snap);
  return { ...metas, historico: hist };
}

/** Cria metas iniciais a partir do perfil (onboarding). */
export function metasIniciais(perfil, hojeChave) {
  const { kcal } = metaCalorica(perfil);
  const base = novoConjunto(Math.round(kcal));
  const metas = { modo: 'iguais', base, semana: Array.from({ length: 7 }, () => structuredCloneSafe(base)), historico: [] };
  return registrarHistorico(metas, hojeChave);
}

export function structuredCloneSafe(o) {
  return JSON.parse(JSON.stringify(o));
}
