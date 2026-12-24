// projetos.js — Projetos integrados PRO (Dieta × Treino): Bulking, Cutting, Recomposição e Manutenção.
// Conecta ajuste calórico/proteico/ritmo semanal com grupos musculares integrados e sub-regiões prioritárias.

import { chaveData } from './utils.js';

const diasEntre = (a, b) => {
  const ms = new Date(`${b}T12:00`) - new Date(`${a}T12:00`);
  return Number.isFinite(ms) ? Math.round(ms / 86400000) : 0;
};

export const MAX_PRIORIDADES_PROJETO = 16;

/** Grupos musculares integrados com suas sub-regiões (permite selecionar o grupo inteiro ou abrir o toggle para fibras específicas). */
export const GRUPOS_PRIORIDADE = [
  { id: 'peitoral', nome: 'Peitoral', subs: ['peito_sup', 'peito_med', 'peito_inf'] },
  { id: 'costas', nome: 'Costas', subs: ['latissimo', 'trap_sup', 'trap_med', 'trap_inf', 'romboides', 'eretores'] },
  { id: 'ombros', nome: 'Ombros', subs: ['delt_ant', 'delt_lat', 'delt_post'] },
  { id: 'biceps', nome: 'Bíceps', subs: ['biceps_longa', 'biceps_curta', 'braquial'] },
  { id: 'triceps', nome: 'Tríceps', subs: ['triceps_longa', 'triceps_lat_med'] },
  { id: 'antebraco', nome: 'Antebraço', subs: ['antebraco'] },
  { id: 'quadriceps', nome: 'Quadríceps', subs: ['quad_reto', 'quad_vastos'] },
  { id: 'posteriores', nome: 'Posteriores', subs: ['isquiotibiais'] },
  { id: 'gluteos', nome: 'Glúteos', subs: ['gluteo_max', 'gluteo_med'] },
  { id: 'panturrilha', nome: 'Panturrilha', subs: ['pant_gastro', 'pant_soleo'] },
  { id: 'core', nome: 'Core / Abdômen', subs: ['reto_abd', 'obliquos'] },
];

export const FASES_PROJETO = {
  bulking: {
    id: 'bulking',
    nome: 'Ganho de massa',
    curto: 'Bulking',
    kcalDelta: 250,
    protPorKg: 1.9,
    ritmoSemanal: 0.25,
    bonusSeries: '+3–4 sér./sem',
    objetivoMeta: 'ganhar',
    resumo: 'Superávit leve (+250 kcal) e foco em progressão de carga e volume.',
  },
  cutting: {
    id: 'cutting',
    nome: 'Perda de gordura',
    curto: 'Cutting',
    kcalDelta: -400,
    protPorKg: 2.1,
    ritmoSemanal: -0.5,
    bonusSeries: '+1–2 sér./sem',
    objetivoMeta: 'perder',
    resumo: 'Déficit controlado (−400 kcal) com proteína alta para preservar massa magra.',
  },
  recomposicao: {
    id: 'recomposicao',
    nome: 'Recomposição corporal',
    curto: 'Recomposição',
    kcalDelta: -150,
    protPorKg: 2.0,
    ritmoSemanal: -0.15,
    bonusSeries: '+2–3 sér./sem',
    objetivoMeta: 'perder',
    resumo: 'Leve déficit (−150 kcal), proteína alta e ataque às regiões prioritárias.',
  },
  manutencao: {
    id: 'manutencao',
    nome: 'Manutenção e saúde',
    curto: 'Manutenção',
    kcalDelta: 0,
    protPorKg: 1.8,
    ritmoSemanal: 0,
    bonusSeries: '+2 sér./sem',
    objetivoMeta: 'manter',
    resumo: 'Equilíbrio calórico com foco em performance, micronutrientes e recuperação.',
  },
};

export function criarProjeto({ fase = 'recomposicao', inicio = chaveData(), duracaoSemanas = 12, pesoInicial = 0, pesoAlvo = null, prioridades = [] } = {}) {
  const f = FASES_PROJETO[fase] ? fase : 'recomposicao';
  return {
    id: `proj-${Date.now()}`,
    fase: f,
    inicio,
    duracaoSemanas: Math.max(4, Math.min(52, Math.round(Number(duracaoSemanas) || 12))),
    pesoInicial: Number(pesoInicial) || 0,
    pesoAlvo: pesoAlvo != null && Number(pesoAlvo) > 0 ? Number(pesoAlvo) : null,
    prioridades: [...new Set((prioridades || []).filter(Boolean))].slice(0, MAX_PRIORIDADES_PROJETO),
  };
}

export function resumirPrioridadesPorGrupo(prioridades = [], submusculoPorId = {}) {
  const set = new Set(prioridades || []);
  const nomes = [];
  for (const g of GRUPOS_PRIORIDADE) {
    const marcados = g.subs.filter((id) => set.has(id));
    if (!marcados.length) continue;
    if (marcados.length === g.subs.length) nomes.push(g.nome);
    else nomes.push(...marcados.map((id) => submusculoPorId[id]?.curto || id));
  }
  return nomes;
}

export function resumoIntegradoProjeto(faseId, peso = 0, tdee = 0, prioridades = [], sexo = 'M') {
  const f = FASES_PROJETO[faseId] || FASES_PROJETO.recomposicao;
  const piso = sexo === 'F' ? 1200 : 1500;
  const kcalAlvo = tdee > 0 ? Math.max(piso, Math.round((tdee + f.kcalDelta) / 10) * 10) : null;
  const protG = peso > 0 ? Math.round(peso * f.protPorKg) : null;
  return {
    fase: f,
    kcalAlvo,
    kcalDelta: f.kcalDelta,
    protG,
    protPorKg: f.protPorKg,
    ritmoSemanal: f.ritmoSemanal,
    bonusSeries: prioridades.length ? f.bonusSeries : 'Padrão',
  };
}

export function progressoProjeto(projeto, hoje = chaveData(), pesoAtual = 0) {
  if (!projeto) return null;
  const f = FASES_PROJETO[projeto.fase] || FASES_PROJETO.manutencao;
  const dias = Math.max(0, diasEntre(projeto.inicio, hoje));
  const totalDias = (projeto.duracaoSemanas || 12) * 7;
  const semanaAtual = Math.min(projeto.duracaoSemanas, Math.floor(dias / 7) + 1);
  const pctTempo = Math.min(100, Math.round((dias / Math.max(1, totalDias)) * 100));
  const deltaPeso = projeto.pesoInicial > 0 && pesoAtual > 0 ? Math.round((pesoAtual - projeto.pesoInicial) * 10) / 10 : null;
  return { fase: f, semanaAtual, duracaoSemanas: projeto.duracaoSemanas, pctTempo, deltaPeso, concluido: dias >= totalDias };
}
