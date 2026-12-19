// projetos.js — Projetos integrados (Dieta × Treino): Bulking, Cutting, Recomposição e Manutenção.
// Conecta ajuste calórico/proteico sugerido com as sub-regiões musculares prioritárias.

import { chaveData } from './utils.js';

const diasEntre = (a, b) => {
  const ms = new Date(`${b}T12:00`) - new Date(`${a}T12:00`);
  return Number.isFinite(ms) ? Math.round(ms / 86400000) : 0;
};

export const FASES_PROJETO = {
  bulking: {
    id: 'bulking',
    nome: 'Ganho de massa',
    curto: 'Bulking',
    kcalDelta: 250,
    protPorKg: 1.9,
    ritmoSemanal: 0.25,
    objetivoMeta: 'ganhar',
    resumo: 'Superávit leve (+250 kcal) e foco em progressão de carga e volume.',
  },
  cutting: {
    id: 'cutting',
    nome: 'Perda de gordura',
    curto: 'Cutting',
    kcalDelta: -400,
    protPorKg: 2.1,
    ritmoSemanal: 0.5,
    objetivoMeta: 'perder',
    resumo: 'Déficit controlado (−400 kcal) com proteína alta para preservar massa magra.',
  },
  recomposicao: {
    id: 'recomposicao',
    nome: 'Recomposição corporal',
    curto: 'Recomposição',
    kcalDelta: -150,
    protPorKg: 2.0,
    ritmoSemanal: 0.15,
    objetivoMeta: 'perder',
    resumo: 'Leve déficit (−150 kcal), proteína alta e ataque às sub-regiões prioritárias.',
  },
  manutencao: {
    id: 'manutencao',
    nome: 'Manutenção e saúde',
    curto: 'Manutenção',
    kcalDelta: 0,
    protPorKg: 1.8,
    ritmoSemanal: 0,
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
    prioridades: [...new Set((prioridades || []).filter(Boolean))].slice(0, 4),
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
