// state.js — estado em memória compartilhado pelas telas + persistência no kv.

import { kvGet, kvSet, db } from './db.js';
import { REFEICOES_PADRAO, diaVazio, temConsumo } from './diary.js';
import { chaveData } from './utils.js';

export const estado = {
  perfil: null,      // {sexo, nascimento, altura, peso, atividade, objetivo, ritmo}
  metas: null,       // ver goals.js
  config: null,      // {tema, refeicoes, ultimaQtd, porcoesUsuario, recalcularComPeso}
  dataAtual: chaveData(),
  refeicaoAlvo: null, // refeição escolhida ao abrir "Adicionar"
};

export const CONFIG_PADRAO = {
  tema: 'sistema',
  refeicoes: REFEICOES_PADRAO,
  ultimaQtd: {},
  porcoesUsuario: {},
  recalcularComPeso: false,
  favoritos: [],
  recentes: [],
  equipamentosCasa: ['barra_olimpica', 'rack_agachamento', 'banco', 'halteres', 'barra_fixa', 'paralelas', 'polia_cabo', 'extensora_flexora', 'peso_corporal'],
  treino: {
    barraKg: 20,
    anilhas: [25, 20, 15, 10, 5, 3, 2, 1],
    descansoCompostoS: 90,
    descansoIsoladorS: 60,
    modalidade: 'academia_casa',
    qtdHalteres: 2,
    maxHalterKg: 24,
    exerciciosCustom: [],
    mesociclo: null,
    notasExercicios: {},
    feedbacksRP: {},
  },
  projeto: null,
  porcoesAprendidas: {},
  ponteIA: { url: '', modo: 'auto' },
};

export async function carregarEstado() {
  const [perfil, metas, salvoBruto] = await Promise.all([
    kvGet('perfil'),
    kvGet('metas'),
    kvGet('config', {}),
  ]);
  estado.perfil = perfil;
  estado.metas = metas;
  const salvo = salvoBruto || {};
  estado.config = {
    ...CONFIG_PADRAO,
    ...salvo,
    treino: {
      ...CONFIG_PADRAO.treino,
      ...(salvo.treino || {}),
      notasExercicios: { ...(salvo.treino?.notasExercicios || {}) },
      feedbacksRP: { ...(salvo.treino?.feedbacksRP || {}) },
    },
    porcoesAprendidas: { ...(salvo.porcoesAprendidas || {}) },
    ponteIA: { ...CONFIG_PADRAO.ponteIA, ...(salvo.ponteIA || {}) },
  };
}

export const salvarPerfil = (p) => kvSet('perfil', (estado.perfil = p));
export const salvarMetas = (m) => kvSet('metas', (estado.metas = m));
export const salvarConfig = () => kvSet('config', estado.config);

export async function lerDia(chave) {
  return (await db.get('diary', chave)) || diaVazio(chave);
}

const temItens = (d) => Object.values(d?.refeicoes || {}).some((l) => l.length);
const temProntidao = (d) => !!(d?.prontidao && (d.prontidao.sono || d.prontidao.plantao || d.prontidao.dor || d.prontidao.ciclo));
let diasAtivos = null;   // Set de datas com algum item (cache em memória, atualizado a cada gravação)

/** Dia sem itens é apagado do banco (mantém o banco enxuto e a contagem de dias correta). */
export async function gravarDia(dia) {
  if (temConsumo(dia)) diasAtivos?.add(dia.data); else diasAtivos?.delete(dia.data);
  if (temItens(dia) || dia.tags?.length || dia.nota || temProntidao(dia)) await db.put('diary', dia.data, dia);
  else await db.del('diary', dia.data);
}

export async function datasComRegistro() {
  if (!diasAtivos) diasAtivos = new Set((await db.getAll('diary')).filter(([, d]) => temConsumo(d)).map(([k]) => k));
  return diasAtivos;
}

/** Peso atual: último registro de peso (Etapa 3) ou o do perfil. */
export async function pesoAtual() {
  const regs = await db.getAll('weights');
  if (regs.length) {
    regs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const ult = regs[regs.length - 1][1];
    return Array.isArray(ult) ? ult[ult.length - 1].kg : ult.kg;
  }
  return estado.perfil?.peso || 0;
}
