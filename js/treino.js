// treino.js — motor puro de treino: 1RM, anilhas, progressão dupla, fadiga/recuperação por sub-região,
// detector de musculatura negligenciada, gerador inteligente de sessão e importação de CSV do Hevy.

import { SUBMUSCULOS, SUBMUSCULO_POR_ID, EXERCICIOS, buscarExercicio, compativelComEquipamentos, enriquecerExercicio } from './exercicios.js';
import { chaveData } from './utils.js';

const LN2 = Math.LN2;
const HORA_MS = 3600000;
const DIA_MS = 86400000;

/** 1RM estimado pela fórmula de Epley (1985): kg × (1 + reps / 30). */
export function calcular1RM(kg, reps) {
  const k = Number(kg), r = Number(reps);
  if (!(k > 0) || !(r > 0)) return 0;
  if (r <= 1) return Math.round(k * 10) / 10;
  return Math.round(k * (1 + r / 30) * 10) / 10;
}

/**
 * Calculadora de anilhas por lado para barra olímpica.
 * Retorna { porLado: [{ kg, qtd }], sobraKg, totalAlcancado, pesoPorLado }.
 */
export function calcularAnilhas(pesoTotalKg, barraKg = 20, disponiveis = [20, 15, 10, 5, 2.5, 1.25]) {
  const total = Number(pesoTotalKg) || 0;
  const barraNum = Number(barraKg);
  const barra = Number.isFinite(barraNum) && barraNum >= 0 ? barraNum : 20;
  if (total <= barra) return { porLado: [], sobraKg: Math.max(0, total - barra), totalAlcancado: barra, pesoPorLado: 0 };
  const alvoLado = (total - barra) / 2;
  let resta = Math.round(alvoLado * 1000) / 1000;
  const ordenadas = [...new Set(disponiveis.map(Number).filter((x) => x > 0))].sort((a, b) => b - a);
  const porLado = [];
  for (const kg of ordenadas) {
    const qtd = Math.floor((resta + 1e-6) / kg);
    if (qtd > 0) {
      porLado.push({ kg, qtd });
      resta = Math.round((resta - qtd * kg) * 1000) / 1000;
    }
  }
  const ladoReal = Math.round((alvoLado - resta) * 1000) / 1000;
  return {
    porLado,
    sobraKg: Math.round(resta * 2 * 100) / 100,
    totalAlcancado: Math.round((barra + ladoReal * 2) * 100) / 100,
    pesoPorLado: Math.round(ladoReal * 100) / 100,
  };
}

/** Volume total (kg) de uma lista de exercícios, ignorando séries de aquecimento e não concluídas. */
export function volumeSessao(sessao) {
  let vol = 0, series = 0;
  for (const ex of sessao?.exercicios || []) {
    for (const s of ex.series || []) {
      if (s.feita === false || s.tipo === 'aquec') continue;
      const kg = Number(s.kg) || 0, reps = Number(s.reps) || 0;
      if (!(reps > 0)) continue;
      series += 1;
      if (kg > 0) vol += kg * reps;
    }
  }
  return { volumeKg: Math.round(vol), seriesEfetivas: series };
}

/** Fator de intensidade/fadiga conforme tipo e RIR (repetições na reserva). */
function fatorSerie(s) {
  if (s.tipo === 'aquec' || s.feita === false || !(Number(s.reps) > 0)) return 0;
  if (s.tipo === 'falha') return 1.2;
  if (s.tipo === 'drop') return 1.15;
  const rir = s.rir === '' || s.rir == null ? null : Number(s.rir);
  if (rir === 0) return 1.15;
  if (rir != null && rir <= 2) return 1.0;
  if (rir != null && rir >= 3) return 0.85;
  return 1.0;
}

/** Retorna as sessões ordenadas da mais recente para a mais antiga. */
export function ordenarSessoes(sessoes = []) {
  return [...sessoes].sort((a, b) => (b.inicioMs || 0) - (a.inicioMs || 0));
}

/** Última execução de um exercício em sessões anteriores. */
export function ultimaExecucao(exercicioId, sessoes = []) {
  for (const ses of ordenarSessoes(sessoes)) {
    const achou = (ses.exercicios || []).find((e) => e.id === exercicioId && (e.series || []).some((s) => s.tipo !== 'aquec' && s.feita !== false && (Number(s.reps) > 0)));
    if (achou) return { sessao: ses, exercicio: achou };
  }
  return null;
}

/** Maior 1RM estimado já registrado para o exercício. */
export function melhor1RM(exercicioId, sessoes = []) {
  let max = 0;
  for (const ses of sessoes) {
    for (const ex of ses.exercicios || []) {
      if (ex.id !== exercicioId) continue;
      for (const s of ex.series || []) {
        if (s.tipo === 'aquec' || s.feita === false) continue;
        const rm = calcular1RM(s.kg, s.reps);
        if (rm > max) max = rm;
      }
    }
  }
  return max;
}

/**
 * Progressão dupla realista: analisa a última execução (e até 2 sessões recentes).
 * Aceita `incrementoKg` numérico OU objeto `{ incrementoKg, maxHalterKg, equipamentos }`.
 * - Se todas as séries de trabalho atingiram o topo da faixa sem falha dura:
 *   sobe carga de forma realista (respeitando teto do halter em casa; no teto, sobe reps!).
 * - Caso contrário: mantém carga atual e busca +1 rep realista.
 */
export function sugerirProximaCarga(exercicioId, sessoes = [], faixaReps = [8, 12], optsOrInc = 2.5) {
  const ult = ultimaExecucao(exercicioId, sessoes);
  if (!ult) return null;
  const trabalho = (ult.exercicio.series || []).filter((s) => s.tipo !== 'aquec' && s.feita !== false && Number(s.reps) > 0);
  if (!trabalho.length) return null;
  const opts = typeof optsOrInc === 'object' && optsOrInc !== null ? optsOrInc : { incrementoKg: optsOrInc };
  const [minR, maxR] = faixaReps;
  const cargaBase = Math.max(...trabalho.map((s) => Number(s.kg) || 0));
  const cargaMin = Math.min(...trabalho.map((s) => Number(s.kg) || 0));
  const repsMin = Math.min(...trabalho.map((s) => Number(s.reps) || 0));
  const repsMax = Math.max(...trabalho.map((s) => Number(s.reps) || 0));
  const mediaReps = trabalho.reduce((s, x) => s + (Number(x.reps) || 0), 0) / trabalho.length;
  const semFalhaDura = trabalho.every((s) => s.tipo !== 'falha' && (s.rir == null || s.rir === '' || Number(s.rir) >= 1));
  const mesmaCarga = cargaMin >= cargaBase;
  const eqs = Array.isArray(opts.equipamentos) ? opts.equipamentos : [];
  const usaHalter = eqs.includes('halteres') && !eqs.includes('barra_olimpica');
  const maxHalter = Number(opts.maxHalterKg) > 0 ? Number(opts.maxHalterKg) : null;
  const incPadrao = usaHalter ? (cargaBase < 16 ? 1 : 2) : (cargaBase < 20 ? 2 : 2.5);
  const incrementoKg = Number(opts.incrementoKg) > 0 ? Number(opts.incrementoKg) : incPadrao;

  if (repsMin >= maxR && semFalhaDura && mesmaCarga) {
    if (cargaBase === 0) {
      return {
        acao: 'subir_reps',
        kg: 0,
        reps: maxR + 1,
        motivo: `Bateu ${maxR} reps no peso corporal — busque ${maxR + 1} reps ou adicione carga.`,
      };
    }
    if (usaHalter && maxHalter && cargaBase >= maxHalter) {
      return {
        acao: 'subir_reps',
        kg: maxHalter,
        reps: Math.round(repsMax) + 1,
        motivo: `No limite do halter (${maxHalter} kg) — busque ${Math.round(repsMax) + 1} reps com controle ou mais tempo sob tensão.`,
      };
    }
    const novaBruta = Math.round((cargaBase + incrementoKg) * 4) / 4;
    const novaCarga = usaHalter && maxHalter ? Math.min(maxHalter, novaBruta) : novaBruta;
    return {
      acao: 'subir_carga',
      kg: novaCarga,
      reps: minR,
      motivo: `Evoluiu! Bateu ${maxR} reps em todas as séries com ${cargaBase} kg — suba para ${novaCarga} kg × ${minR}.`,
    };
  }
  const proxRep = repsMin < maxR
    ? Math.min(maxR, Math.round(mediaReps) + (repsMin === repsMax ? 1 : 0))
    : maxR;
  const metaRep = Math.max(minR, Math.min(maxR + 1, proxRep === repsMin && repsMin < maxR ? repsMin + 1 : proxRep));
  return {
    acao: 'subir_reps',
    kg: cargaBase,
    reps: metaRep,
    motivo: cargaBase > 0
      ? `Mantenha ${cargaBase} kg e busque ${metaRep} reps limpas (meta atual: ${minR}–${maxR}).`
      : `Mantenha peso corporal e busque ${metaRep} reps limpas.`,
  };
}

/**
 * Contagem científica de séries por grande grupo muscular (SEM duplicar sub-regiões!).
 * Regra: para cada exercício e cada grupo muscular, pega o MAIOR peso (maxW) dentre as sub-regiões daquele grupo:
 * - maxW >= 0.75 (primário) → 1.0 série por série feita
 * - 0.35 <= maxW < 0.75 (secundário relevante, ex.: bíceps na remada) → 0.5 série por série feita
 * - maxW < 0.35 (estabilizador leve) → 0
 */
export function contarSeriesPorGrupo(sessoesOuSessao, catalogo = EXERCICIOS, { incluirNaoFeitas = false } = {}) {
  const lista = Array.isArray(sessoesOuSessao) ? sessoesOuSessao : (sessoesOuSessao ? [sessoesOuSessao] : []);
  const mapaEx = new Map(catalogo.map((e) => [e.id, e]));
  const subGrupo = new Map(SUBMUSCULOS.map((s) => [s.id, s.grupo]));
  const totais = {};
  for (const s of SUBMUSCULOS) {
    if (!(s.grupo in totais)) totais[s.grupo] = 0;
  }
  for (const ses of lista) {
    for (const ex of ses?.exercicios || []) {
      const def = mapaEx.get(ex.id);
      if (!def?.submusculos) continue;
      const qtd = (ex.series || []).filter((s) => s.tipo !== 'aquec' && (incluirNaoFeitas || s.feita !== false)).length;
      if (!qtd) continue;
      const maxPorGrupo = {};
      for (const [subId, peso] of Object.entries(def.submusculos)) {
        const g = subGrupo.get(subId);
        if (!g) continue;
        if (peso > (maxPorGrupo[g] || 0)) maxPorGrupo[g] = peso;
      }
      for (const [g, w] of Object.entries(maxPorGrupo)) {
        const fator = w >= 0.75 ? 1.0 : w >= 0.35 ? 0.5 : 0;
        if (fator > 0) totais[g] = Math.round(((totais[g] || 0) + qtd * fator) * 10) / 10;
      }
    }
  }
  return totais;
}

/**
 * Calcula fadiga/recuperação e volume semanal (7d e 14d) por sub-região anatômica.
 * Decaimento exponencial: cada estímulo perde metade da fadiga a cada `meiaVidaH` horas.
 */
export function calcularFadigaSubmusculos(sessoes = [], agoraMs = Date.now(), catalogo = EXERCICIOS) {
  const mapaEx = new Map(catalogo.map((e) => [e.id, e]));
  const estado = {};
  for (const sm of SUBMUSCULOS) {
    estado[sm.id] = {
      ...sm,
      cargaFadiga: 0,
      fadiga: 0,
      recuperacao: 100,
      horasAteRecuperar: 0,
      status: 'fresco',
      series7d: 0,
      series14d: 0,
      ultimoEstimuloMs: null,
      ultimosExercicios: [],
    };
  }
  const limite14 = agoraMs - 14 * DIA_MS;
  const limite7 = agoraMs - 7 * DIA_MS;

  for (const ses of ordenarSessoes(sessoes)) {
    const tMs = ses.fimMs || ses.inicioMs || 0;
    if (!tMs || tMs < limite14 || tMs > agoraMs + HORA_MS) continue;
    const horas = Math.max(0, (agoraMs - tMs) / HORA_MS);
    const dentro7 = tMs >= limite7;

    for (const item of ses.exercicios || []) {
      const def = mapaEx.get(item.id);
      if (!def?.submusculos) continue;
      let efetivas = 0;
      for (const s of item.series || []) efetivas += fatorSerie(s);
      if (efetivas <= 0) continue;

      for (const [subId, peso] of Object.entries(def.submusculos)) {
        const alvo = estado[subId];
        if (!alvo) continue;
        const eq = efetivas * peso;
        alvo.series14d += eq;
        if (dentro7) alvo.series7d += eq;
        // Decaimento exponencial: 4 séries efetivas primárias ≈ 60–75% fadiga aguda imediata
        const dec = Math.exp((-LN2 * horas) / alvo.meiaVidaH);
        alvo.cargaFadiga += eq * dec;
        if (!alvo.ultimoEstimuloMs || tMs > alvo.ultimoEstimuloMs) alvo.ultimoEstimuloMs = tMs;
        if (alvo.ultimosExercicios.length < 3 && !alvo.ultimosExercicios.includes(def.nome)) {
          alvo.ultimosExercicios.push(def.nome);
        }
      }
    }
  }

  // Normaliza carga de fadiga → 0–100 (escala saturante suave, proporcional ao MAV semanal)
  for (const sm of SUBMUSCULOS) {
    const alvo = estado[sm.id];
    const escala = Math.max(3.5, alvo.mav * 0.48);
    const fadiga = Math.min(100, Math.round(100 * (1 - Math.exp(-alvo.cargaFadiga / escala))));
    const recuperacao = Math.max(0, 100 - fadiga);
    // Tempo até voltar a >= 85% de recuperação (fadiga <= 15)
    let horasRest = 0;
    if (fadiga > 15 && alvo.cargaFadiga > 0) {
      const cargaAlvo = -escala * Math.log(1 - 15 / 100);
      horasRest = Math.ceil((alvo.meiaVidaH / LN2) * Math.log(alvo.cargaFadiga / cargaAlvo));
    }
    alvo.fadiga = fadiga;
    alvo.recuperacao = recuperacao;
    alvo.horasAteRecuperar = Math.max(0, horasRest);
    alvo.series7d = Math.round(alvo.series7d * 10) / 10;
    alvo.series14d = Math.round(alvo.series14d * 10) / 10;
    alvo.status = recuperacao >= 85 ? 'fresco' : recuperacao >= 55 ? 'recuperando' : 'fadigado';
    alvo.negligenciado = alvo.series7d < alvo.mev;
    alvo.fadigaAntes = fadiga;
    alvo.fadigaSessao = 0;
    alvo.seriesSessao = 0;
  }
  return estado;
}

/**
 * Calcula fadiga muscular ao vivo somando as séries já concluídas (`feita: true`) na sessão ativa
 * sobre a fadiga residual das sessões anteriores.
 * Expõe por sub-região: `fadiga` (total agora), `fadigaAntes`, `fadigaSessao` (aumento neste treino)
 * e `seriesSessao` (séries efetivas ponderadas concluídas hoje).
 */
export function calcularFadigaAoVivo(sessoes = [], sessaoAtiva = null, agoraMs = Date.now(), catalogo = EXERCICIOS) {
  const antes = calcularFadigaSubmusculos(sessoes, agoraMs, catalogo);
  if (!sessaoAtiva?.exercicios?.length) return antes;
  if (sessaoAtiva.id && (sessoes || []).some((s) => s?.id === sessaoAtiva.id)) return antes;

  const exFeitos = [];
  const seriesSubSessao = {};
  const mapaEx = new Map(catalogo.map((e) => [e.id, e]));

  for (const ex of sessaoAtiva.exercicios) {
    const feitas = (ex?.series || []).filter((s) => s && s.feita === true && s.tipo !== 'aquec');
    if (!feitas.length) continue;
    exFeitos.push({ id: ex.id, nome: ex.nome, series: feitas });
    const def = mapaEx.get(ex.id);
    if (!def?.submusculos) continue;
    let ef = 0;
    for (const s of feitas) ef += fatorSerie(s);
    if (ef <= 0) continue;
    for (const [subId, peso] of Object.entries(def.submusculos)) {
      seriesSubSessao[subId] = (seriesSubSessao[subId] || 0) + ef * peso;
    }
  }

  if (!exFeitos.length) return antes;

  const sesSintetica = {
    id: sessaoAtiva.id || '__ativa__',
    nome: sessaoAtiva.nome || 'Treino em andamento',
    inicioMs: sessaoAtiva.inicioMs || agoraMs,
    fimMs: agoraMs,
    exercicios: exFeitos,
  };
  const agora = calcularFadigaSubmusculos([...(sessoes || []), sesSintetica], agoraMs, catalogo);
  for (const sm of SUBMUSCULOS) {
    const a = antes[sm.id];
    const g = agora[sm.id];
    if (!a || !g) continue;
    g.fadigaAntes = a.fadiga;
    g.fadigaSessao = Math.max(0, g.fadiga - a.fadiga);
    g.seriesSessao = Math.round((seriesSubSessao[sm.id] || 0) * 10) / 10;
  }
  return agora;
}

// ---------- Evidência científica, coordenação motora e consistência/variação ----------

// Exercícios Tier S (máxima evidência de hipertrofia: alta tensão mecânica, alongamento sob carga e sobrecarga progressiva)
const TIER_S_HIPERTROFIA = new Set([
  'supino-inclinado-halter', 'supino-inclinado-barra', 'supino-reto-barra', 'supino-reto-halter',
  'paralelas-peito', 'crucifixo-inclinado-halter', 'crossover-polia', 'peck-deck', 'supino-maquina',
  'barra-fixa-pronada', 'barra-fixa-peso', 'barra-fixa-supinada', 'barra-fixa-neutra',
  'puxada-frente-polia', 'puxada-triangulo-polia', 'remada-curvada-barra', 'remada-apoiada-halter',
  'remada-unilateral-halter', 'remada-cavalinho', 'remada-baixa-cabo', 'remada-unilateral-cabo',
  'levantamento-terra-romeno', 'rdl-halter', 'stiff-barra', 'stiff-halteres',
  'desenvolvimento-halter', 'desenvolvimento-barra', 'desenvolvimento-arnold',
  'elevacao-lateral-cabo', 'elevacao-lateral-inclinada', 'elevacao-lateral-halter', 'elevacao-lateral-sentado',
  'face-pull-cabo', 'crucifixo-inverso-polia', 'crucifixo-inverso-peito-apoiado',
  'rosca-inclinada-halter', 'rosca-scott-barra', 'rosca-polia-baixa', 'rosca-direta-barra', 'rosca-martelo',
  'triceps-frances-polia-corda', 'triceps-frances-halter', 'triceps-testa-barra', 'triceps-testa-halter',
  'triceps-polia-corda', 'paralelas-triceps',
  'agachamento-livre', 'agachamento-frontal', 'agachamento-bulgaro-halter', 'agachamento-bulgaro-barra',
  'agachamento-hack', 'leg-press-45', 'cadeira-extensora', 'cadeira-flexora', 'mesa-flexora',
  'elevacao-pelvica-barra', 'panturrilha-pe-halter', 'panturrilha-pe-barra', 'panturrilha-leg-press',
  'panturrilha-sentado-halter', 'elevacao-pernas-barra', 'abdominal-polia-cabo',
]);

// Exercícios de alta coordenação motora e fortalecimento integrado do corpo inteiro
const ALTA_COORDENACAO = new Set([
  'agachamento-livre', 'agachamento-frontal', 'agachamento-pausa', 'agachamento-bulgaro-halter',
  'agachamento-bulgaro-barra', 'passada-caminhando-barra', 'afundo-barra', 'afundo-halter', 'step-up-halter',
  'levantamento-terra', 'levantamento-terra-sumo', 'levantamento-terra-romeno', 'rdl-halter',
  'stiff-unilateral-halter', 'bom-dia-barra',
  'barra-fixa-pronada', 'barra-fixa-peso', 'barra-fixa-supinada', 'barra-fixa-neutra',
  'paralelas-peito', 'paralelas-triceps', 'desenvolvimento-barra', 'remada-curvada-barra',
  'remada-pendlay', 'remada-unilateral-halter', 'farmers-walk', 'cossack-squat',
  'arranco-completo', 'power-snatch', 'hang-power-snatch', 'arremesso-clean-jerk',
  'power-clean', 'hang-clean', 'push-press', 'split-jerk', 'overhead-squat', 'thruster-barra',
]);

/**
 * Classifica o perfil científico do exercício para montagem inteligente de treinos:
 * - evidenciaHipertrofia (1–3): respaldo científico para hipertrofia/tensão mecânica
 * - coordenacao (0–3): integração neuromuscular, estabilidade e fortalecimento do corpo inteiro
 * - ordem (1–3): posição ideal na sessão (1 = neural/corpo inteiro, 2 = composto secundário, 3 = isolador/acessório)
 */
export function perfilCientificoExercicio(ex) {
  if (!ex) return { evidenciaHipertrofia: 1, coordenacao: 0, ordem: 3 };
  const id = ex.id || '';
  const eq = new Set(ex.equipamentos || []);
  const livre = eq.has('barra_olimpica') || eq.has('halteres') || eq.has('barra_fixa') || eq.has('paralelas') || eq.has('peso_corporal');
  const numSubs = Object.keys(ex.submusculos || {}).length;

  let evidenciaHipertrofia = TIER_S_HIPERTROFIA.has(id) ? 3 : (ex.composto || numSubs >= 2 ? 2 : 1);
  // LPO puro tem excelente transferência atlética/coordenação, mas hipertrofia moderada em relação a compostos controlados
  if (ex.categoria === 'LPO' && !TIER_S_HIPERTROFIA.has(id)) evidenciaHipertrofia = 2;

  let coordenacao = 0;
  if (ALTA_COORDENACAO.has(id) || ex.categoria === 'LPO') coordenacao = 3;
  else if (ex.composto && livre) coordenacao = 2;
  else if (ex.composto || /unilateral|cabo|polia/.test(id)) coordenacao = 1;

  let ordem = 3;
  if (coordenacao === 3 && ex.composto) ordem = 1;
  else if (ex.composto) ordem = 2;

  return { evidenciaHipertrofia, coordenacao, ordem };
}

/**
 * Analisa consistência e necessidade de variação nos últimos 56 dias (8 semanas):
 * - Mantém exercícios em progressão ativa (1–6 semanas) para consolidar adaptação neural e sobrecarga progressiva.
 * - Sinaliza candidatos para variação quando o exercício está em platô (>=3 execuções sem evoluir 1RM após >=4 semanas)
 *   ou mantido há >=7 semanas seguidas.
 */
export function analisarConsistenciaExercicios(sessoes = [], catalogo = EXERCICIOS, agoraMs = Date.now()) {
  const ha56 = agoraMs - 56 * DIA_MS;
  const mapaEx = new Map((catalogo || []).map((e) => [e.id, e]));
  const porId = {};

  const ordenadas = (sessoes || [])
    .filter((s) => {
      const t = s?.fimMs || s?.inicioMs || 0;
      return t >= ha56 && t <= agoraMs + HORA_MS;
    })
    .sort((a, b) => (a.fimMs || a.inicioMs || 0) - (b.fimMs || b.inicioMs || 0)); // do mais antigo para o mais recente

  for (const s of ordenadas) {
    const t = s.fimMs || s.inicioMs || 0;
    const semanaKey = Math.floor(t / (7 * DIA_MS));
    for (const ex of s.exercicios || []) {
      if (!ex?.id) continue;
      const feitas = (ex.series || []).filter((sr) => sr.tipo !== 'aquec' && sr.feita !== false && Number(sr.reps) > 0);
      if (!feitas.length) continue;
      let melhorRm = 0;
      let vol = 0;
      for (const sr of feitas) {
        const rm = calcular1RM(sr.kg, sr.reps);
        if (rm > melhorRm) melhorRm = rm;
        vol += (Number(sr.kg) || 0) * (Number(sr.reps) || 0);
      }
      if (!porId[ex.id]) {
        porId[ex.id] = {
          id: ex.id,
          nome: mapaEx.get(ex.id)?.nome || ex.nome || ex.id,
          execucoes: 0,
          semanas: new Set(),
          primeiroMs: t,
          ultimoMs: t,
          rms: [],
          vols: [],
        };
      }
      const st = porId[ex.id];
      st.execucoes += 1;
      st.semanas.add(semanaKey);
      st.ultimoMs = t;
      st.rms.push(melhorRm);
      st.vols.push(vol);
    }
  }

  const emProgressao = [];
  const prontosParaVariar = [];
  const recentes48h = [];

  for (const st of Object.values(porId)) {
    const diasDesdeUltimo = Math.max(0, Math.round((agoraMs - st.ultimoMs) / DIA_MS));
    const semanasSpan = Math.max(1, Math.round((st.ultimoMs - st.primeiroMs) / (7 * DIA_MS)) + 1);
    const semanasAtivas = st.semanas.size;
    const ult3 = st.rms.slice(-3);
    const ant3 = st.rms.slice(-6, -3);
    const maxUlt = ult3.length ? Math.max(...ult3) : 0;
    const maxAnt = ant3.length ? Math.max(...ant3) : 0;
    const evoluiu = ant3.length > 0
      ? maxUlt > maxAnt * 1.01
      : (ult3.length >= 2 ? ult3.at(-1) > ult3[0] : true);
    const plato = st.execucoes >= 4 && semanasSpan >= 4 && !evoluiu && maxUlt > 0;
    const cicloLongo = semanasAtivas >= 6 && semanasSpan >= 7;

    let statusBloco = 'manter_progredir';
    if ((agoraMs - st.ultimoMs) < 48 * HORA_MS) {
      statusBloco = 'recente_evitar';
      recentes48h.push(st.id);
    } else if (plato || cicloLongo) {
      statusBloco = 'variar_angulo';
      prontosParaVariar.push({
        id: st.id,
        nome: st.nome,
        semanasAtivas,
        execucoes: st.execucoes,
        motivo: plato ? 'platô de carga recente' : `${semanasAtivas} semanas no mesmo exercício`,
      });
    } else {
      emProgressao.push({
        id: st.id,
        nome: st.nome,
        semanasAtivas,
        execucoes: st.execucoes,
        melhor1RM: Math.round(maxUlt * 10) / 10,
      });
    }

    st.diasDesdeUltimo = diasDesdeUltimo;
    st.semanasAtivas = semanasAtivas;
    st.semanasSpan = semanasSpan;
    st.plato = plato;
    st.statusBloco = statusBloco;
    delete st.semanas;
  }

  emProgressao.sort((a, b) => b.execucoes - a.execucoes);
  prontosParaVariar.sort((a, b) => b.semanasAtivas - a.semanasAtivas);

  return { porId, emProgressao: emProgressao.slice(0, 10), prontosParaVariar: prontosParaVariar.slice(0, 6), recentes48h };
}

/**
 * Identifica até `limite` sub-regiões com volume semanal abaixo do MEV, ordenadas pelo maior déficit relativo,
 * e sugere exercícios compatíveis com os equipamentos disponíveis na casa do usuário.
 */
export function detectarNegligenciados(estadoFadiga, equipamentosUsuario, catalogo = EXERCICIOS, limite = 5, prioridades = [], equipOpts = {}) {
  const prioSet = new Set(prioridades || []);
  const candidatos = Object.values(estadoFadiga || {})
    .filter((s) => s.series7d < s.mev || prioSet.has(s.id))
    .map((s) => ({
      ...s,
      prioritario: prioSet.has(s.id),
      deficit: Math.max(0, Math.round((s.mev - s.series7d) * 10) / 10),
      deficitRel: (s.mev > 0 ? Math.max(0, (s.mev - s.series7d) / s.mev) : 0) + (prioSet.has(s.id) ? 0.5 : 0),
    }))
    .sort((a, b) => (b.deficitRel - a.deficitRel) || (b.mev - a.mev));

  return candidatos.slice(0, limite).map((sub) => {
    const sugeridos = catalogo
      .filter((ex) => compativelComEquipamentos(ex, equipamentosUsuario, equipOpts) && (ex.submusculos?.[sub.id] || 0) >= 0.5)
      .sort((a, b) => (b.submusculos[sub.id] || 0) - (a.submusculos[sub.id] || 0))
      .slice(0, 3)
      .map((ex) => ({ id: ex.id, nome: ex.nome, peso: ex.submusculos[sub.id] }));
    return { ...sub, sugeridos };
  });
}

/**
 * Monta uma sessão inteligente baseada em evidências científicas:
 * prioriza músculos frescos, abaixo do MEV e prioridades do projeto; favorece exercícios de maior
 * evidência hipertrófica e coordenação de corpo inteiro; preserva consistência nos exercícios em
 * progressão e sugere variação estratégica após platô/ciclo longo; ordena compostos antes de isoladores.
 */
export function gerarSugestaoTreino(sessoes = [], equipamentosUsuario, catalogo = EXERCICIOS, opcoes = {}) {
  const foco = opcoes.foco || 'auto';
  const prioSet = new Set(opcoes.prioridades || []);
  const equipOpts = { qtdHalteres: opcoes.qtdHalteres, maxHalterKg: opcoes.maxHalterKg };
  const qtd = Math.max(3, Math.min(8, Number(opcoes.qtdExercicios) || 5));
  const agoraMs = opcoes.agoraMs || Date.now();
  const fadiga = calcularFadigaAoVivo(sessoes, opcoes.sessaoAtiva || null, agoraMs, catalogo);
  const consistencia = analisarConsistenciaExercicios(sessoes, catalogo, agoraMs);
  const compativeis = catalogo.filter((e) => compativelComEquipamentos(e, equipamentosUsuario, equipOpts));

  const pontuados = compativeis
    .filter((e) => foco === 'auto' || e.categoria === foco || (foco === 'sub' && opcoes.subId && (e.submusculos?.[opcoes.subId] || 0) >= 0.5))
    .map((e) => {
      let score = 0, pesoTotal = 0, penalidade = 0;
      let atacaPrioridade = false;
      let atacaDeficit = false;
      for (const [subId, peso] of Object.entries(e.submusculos || {})) {
        const s = fadiga[subId];
        if (!s) continue;
        pesoTotal += peso;
        score += (s.recuperacao / 100) * peso * 2.1;
        if (s.series7d < s.mev) {
          score += ((s.mev - s.series7d) / s.mev) * peso * 3.0;
          if (peso >= 0.6) atacaDeficit = true;
        }
        if (prioSet.has(subId)) {
          score += peso * 2.6;
          if (peso >= 0.6) atacaPrioridade = true;
        }
        if (s.status === 'fadigado') penalidade += peso * 2.8;
        else if (s.status === 'recuperando') penalidade += peso * 0.7;
        if (opcoes.subId && subId === opcoes.subId) score += peso * 5.2;
      }

      const perfil = perfilCientificoExercicio(e);
      const histEx = consistencia.porId[e.id];
      const ehLpoPuro = e.categoria === 'LPO' && foco === 'auto' && !opcoes.subId;
      let bonusCiencia = (perfil.evidenciaHipertrofia - 1) * 0.75 + perfil.coordenacao * 0.25 + (e.composto ? 0.35 : 0) - (ehLpoPuro ? 1.4 : 0);
      let bonusConsistencia = 0;
      if (histEx?.statusBloco === 'recente_evitar') bonusConsistencia = -2.2;
      else if (histEx?.statusBloco === 'manter_progredir') bonusConsistencia = 0.75;
      else if (histEx?.statusBloco === 'variar_angulo') bonusConsistencia = -0.55;

      // Usa divisão mais forte pela quantidade de sub-músculos para evitar que LPO de 9 sub-músculos domine compostos focados Tier S
      const denom = pesoTotal > 0 ? Math.pow(pesoTotal, 0.72) : 1;
      const norm = (pesoTotal > 0 ? (score - penalidade) / denom : 0) + bonusCiencia + bonusConsistencia;

      const tags = [];
      if (perfil.evidenciaHipertrofia === 3) tags.push('alta evidência');
      if (perfil.coordenacao === 3) tags.push('corpo inteiro/coordenação');
      if (histEx?.statusBloco === 'manter_progredir') tags.push('manter progressão');
      else if (atacaPrioridade) tags.push('prioridade');
      else if (atacaDeficit) tags.push('abaixo da meta semanal');

      return { ex: e, score: norm, perfil, motivo: tags.slice(0, 2).join(' · ') || 'Estímulo equilibrado' };
    })
    .sort((a, b) => b.score - a.score);

  const escolhidos = [];
  const pulados = [];
  const subCobertos = new Set();
  const padroesUsados = new Set();

  // No modo auto, garante que ao menos 1 composto Tier S de alta coordenação/corpo inteiro abra o treino quando disponível
  if (foco === 'auto' && !opcoes.subId) {
    const ancoraCoord = pontuados.find((item) => item.perfil.evidenciaHipertrofia === 3 && item.perfil.coordenacao >= 3 && item.ex.composto && item.score > 1.0)
      || pontuados.find((item) => item.perfil.coordenacao >= 3 && item.ex.composto && item.score > 1.0);
    if (ancoraCoord) {
      escolhidos.push(ancoraCoord);
      for (const [id, p] of Object.entries(ancoraCoord.ex.submusculos || {})) if (p >= 0.8) subCobertos.add(id);
      padroesUsados.add(padraoMovimentoExercicio(ancoraCoord.ex));
    }
  }

  for (const item of pontuados) {
    if (escolhidos.length >= qtd) break;
    if (escolhidos.some((x) => x.ex.id === item.ex.id)) continue;
    const primarios = Object.entries(item.ex.submusculos || {}).filter(([, p]) => p >= 0.8).map(([id]) => id);
    const padrao = padraoMovimentoExercicio(item.ex);
    const jaTemTodos = primarios.length > 0 && primarios.every((id) => subCobertos.has(id));
    const repetePadrao = padrao !== 'geral' && padroesUsados.has(padrao);
    if ((jaTemTodos || repetePadrao) && pontuados.length > qtd * 2) {
      pulados.push(item);
      continue;
    }
    escolhidos.push(item);
    for (const id of primarios) subCobertos.add(id);
    if (padrao !== 'geral') padroesUsados.add(padrao);
  }
  for (const item of pulados) {
    if (escolhidos.length >= qtd) break;
    escolhidos.push(item);
  }

  // Ordena a sessão pela ordem técnica ótima: compostos neurais/corpo inteiro → multiarticulares → isoladores
  escolhidos.sort((a, b) => (a.perfil.ordem - b.perfil.ordem) || (b.perfil.coordenacao - a.perfil.coordenacao) || (b.score - a.score));

  return escolhidos.map(({ ex, motivo }) => {
    const sug = sugerirProximaCarga(ex.id, sessoes, ex.faixaReps, { equipamentos: ex.equipamentos || [], maxHalterKg: opcoes.maxHalterKg });
    const numSeries = ex.composto ? 4 : 3;
    const limKg = Number(opcoes.maxHalterKg) > 0 && (ex.equipamentos || []).includes('halteres') ? Number(opcoes.maxHalterKg) : null;
    const kgIni = limKg ? Math.min(sug?.kg ?? 0, limKg) : (sug?.kg ?? 0);
    return {
      id: ex.id,
      nome: ex.nome,
      faixaReps: ex.faixaReps,
      descansoS: ex.descansoS || (ex.composto ? 150 : 75),
      motivo,
      dicaExecucao: ex.dica || '',
      series: Array.from({ length: numSeries }, (_, idx) => ({
        tipo: 'trabalho',
        kg: kgIni,
        reps: sug?.reps ?? ex.faixaReps[0],
        rir: idx === numSeries - 1 ? 1 : 2,
        feita: false,
      })),
    };
  });
}

/** Calcula PRs e resumo de uma sessão recém-concluída comparando com o histórico anterior. */
export function resumoSessao(sessao, sessoesAnteriores = [], catalogo = EXERCICIOS) {
  const mapaEx = new Map(catalogo.map((e) => [e.id, e]));
  const { volumeKg, seriesEfetivas } = volumeSessao(sessao);
  const prs = [];
  const impacto = {};
  for (const item of sessao.exercicios || []) {
    const def = mapaEx.get(item.id);
    const melhorAntes = melhor1RM(item.id, sessoesAnteriores);
    let melhorHoje = 0;
    for (const s of item.series || []) {
      if (s.tipo === 'aquec' || s.feita === false) continue;
      const rm = calcular1RM(s.kg, s.reps);
      if (rm > melhorHoje) melhorHoje = rm;
      if (def?.submusculos) {
        for (const [subId, peso] of Object.entries(def.submusculos)) {
          impacto[subId] = (impacto[subId] || 0) + peso;
        }
      }
    }
    if (melhorHoje > 0 && melhorAntes > 0 && melhorHoje > melhorAntes) {
      prs.push({ id: item.id, nome: def?.nome || item.nome, antes: melhorAntes, agora: melhorHoje });
    }
  }
  const topSubs = Object.entries(impacto)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, series]) => ({ id, series: Math.round(series * 10) / 10 }));
  return {
    duracaoMin: sessao.inicioMs && sessao.fimMs ? Math.max(1, Math.round((sessao.fimMs - sessao.inicioMs) / 60000)) : 0,
    volumeKg,
    seriesEfetivas,
    prs,
    topSubs,
  };
}

// ---------- Importação de CSV do Hevy ----------

/** Parser CSV compatível com quebras de linha e vírgulas dentro de aspas. */
function parseCSV(texto) {
  const linhas = [];
  let row = [], cur = '', aspas = false;
  const src = String(texto || '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (aspas && src[i + 1] === '"') { cur += '"'; i++; }
      else aspas = !aspas;
    } else if (c === ',' && !aspas) {
      row.push(cur); cur = '';
    } else if ((c === '\n' || c === '\r') && !aspas) {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((cell) => cell.trim() !== '')) linhas.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((cell) => cell.trim() !== '')) linhas.push(row);
  return linhas;
}

const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function detectarEquipHint(alvo) {
  if (/\bdumbbell\b/.test(alvo)) return 'halteres';
  if (/\bbarbell\b/.test(alvo)) return 'barra_olimpica';
  if (/\bbodyweight\b/.test(alvo)) return 'peso_corporal';
  return null;
}

function casarExercicioHevy(nomeHevy, catalogo) {
  const alvo = normTxt(nomeHevy);
  if (!alvo) return null;
  for (const ex of catalogo) {
    if (normTxt(ex.nome) === alvo) return ex;
    if ((ex.aliases || []).some((a) => normTxt(a) === alvo)) return ex;
  }
  const eqHint = detectarEquipHint(alvo);
  const limpo = alvo.replace(/\b(barbell|dumbbell|bodyweight|cable|machine)\b/g, '').trim();
  // casamento parcial por alias — prefere mesmo equipamento e alias mais longo/específico
  let melhorAlias = null, melhorScore = 0;
  for (const ex of catalogo) {
    const eqBonus = eqHint && (ex.equipamentos || []).includes(eqHint) ? 100 : 0;
    for (const a of ex.aliases || []) {
      const na = normTxt(a);
      if (na.length >= 4 && (alvo.includes(na) || limpo.includes(na))) {
        const score = eqBonus + na.length;
        if (score > melhorScore) {
          melhorScore = score;
          melhorAlias = ex;
        }
      }
    }
  }
  if (melhorAlias) return melhorAlias;
  const tokens = limpo.split(' ').filter((t) => t.length >= 3);
  let melhor = null, melhorHits = 0;
  for (const ex of catalogo) {
    const ref = normTxt(ex.nome + ' ' + (ex.aliases || []).join(' '));
    const hits = tokens.filter((t) => ref.includes(t)).length;
    const eqBonus = eqHint && (ex.equipamentos || []).includes(eqHint) ? 0.5 : 0;
    if (tokens.length > 0 && hits / tokens.length >= 0.65 && hits + eqBonus > melhorHits) {
      melhorHits = hits + eqBonus; melhor = ex;
    }
  }
  return melhor;
}

/**
 * Faz parse do CSV exportado pelo Hevy (`workouts.csv`).
 * Retorna { sessoes, customizados, totalLinhas }.
 */
export function importarHevyCSV(textoCsv, catalogo = EXERCICIOS) {
  const linhas = parseCSV(textoCsv);
  if (linhas.length < 2) return { sessoes: [], customizados: [], totalLinhas: 0 };
  const cab = linhas[0].map((h) => normTxt(h));
  const idx = (nomes) => {
    for (const n of nomes) {
      const i = cab.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const iTit = idx(['title']);
  const iIni = idx(['start time', 'starttime']);
  const iFim = idx(['end time', 'endtime']);
  const iEx = idx(['exercise title', 'exercisetitle']);
  const iTipo = idx(['set type', 'settype']);
  const iKg = idx(['weight kg', 'weightkg']);
  const iLbs = idx(['weight lbs', 'weightlbs']);
  const iReps = idx(['reps']);
  const iRpe = idx(['rpe']);
  if (iEx < 0 || iIni < 0) return { sessoes: [], customizados: [], totalLinhas: 0, erro: 'Colunas esperadas do Hevy não encontradas (start_time, exercise_title).' };

  const sessoesMap = new Map();
  const customMap = new Map();
  const tipoMap = { warmup: 'aquec', normal: 'trabalho', failure: 'falha', dropset: 'drop' };
  let ignoradasData = 0;

  for (let i = 1; i < linhas.length; i++) {
    const col = linhas[i];
    const nomeEx = (col[iEx] || '').trim();
    const rawIni = (col[iIni] || '').trim();
    if (!nomeEx || !rawIni) continue;
    const parsedIni = Date.parse(rawIni.replace(' ', 'T'));
    const iniMs = Number.isFinite(parsedIni) ? parsedIni : Date.parse(rawIni);
    if (!Number.isFinite(iniMs)) { ignoradasData += 1; continue; }
    const rawFim = iFim >= 0 ? (col[iFim] || '').trim() : '';
    const parsedFim = rawFim ? (Number.isFinite(Date.parse(rawFim.replace(' ', 'T'))) ? Date.parse(rawFim.replace(' ', 'T')) : Date.parse(rawFim)) : NaN;
    const fimMs = Number.isFinite(parsedFim) && parsedFim >= iniMs ? parsedFim : iniMs + 3600000;
    const titulo = (iTit >= 0 ? col[iTit] : '').trim() || 'Treino importado';
    const chaveSes = `${iniMs}|${normTxt(titulo)}`;
    if (!sessoesMap.has(chaveSes)) {
      sessoesMap.set(chaveSes, {
        id: `hevy-${iniMs}-${normTxt(titulo).replace(/ /g, '-').slice(0, 24) || 'treino'}`,
        nome: titulo,
        origem: 'hevy',
        data: chaveData(new Date(iniMs)),
        inicioMs: iniMs,
        fimMs,
        exercicios: [],
        _exMap: new Map(),
      });
    }
    const ses = sessoesMap.get(chaveSes);
    let def = casarExercicioHevy(nomeEx, catalogo);
    if (!def) {
      const slug = 'custom-' + normTxt(nomeEx).replace(/ /g, '-').slice(0, 40);
      if (!customMap.has(slug)) {
        customMap.set(slug, {
          id: slug, nome: nomeEx, categoria: 'Outros', equipamentos: ['peso_corporal'],
          composto: false, faixaReps: [8, 12], descansoS: 75, submusculos: {}, dica: 'Importado do Hevy', custom: true,
        });
      }
      def = customMap.get(slug);
    }
    if (!ses._exMap.has(def.id)) {
      const bloco = { id: def.id, nome: def.nome, faixaReps: def.faixaReps, series: [] };
      ses._exMap.set(def.id, bloco);
      ses.exercicios.push(bloco);
    }
    const rpe = iRpe >= 0 && col[iRpe] !== '' ? Number(col[iRpe]) : null;
    const rir = rpe != null && rpe >= 5 && rpe <= 10 ? Math.max(0, Math.round(10 - rpe)) : null;
    let kg = iKg >= 0 && col[iKg] !== '' ? (Number(String(col[iKg]).replace(',', '.')) || 0) : 0;
    if (!kg && iLbs >= 0 && col[iLbs] !== '') {
      const lbs = Number(String(col[iLbs]).replace(',', '.')) || 0;
      kg = Math.round(lbs * 0.453592 * 100) / 100;
    }
    ses._exMap.get(def.id).series.push({
      tipo: tipoMap[normTxt(col[iTipo])] || 'trabalho',
      kg,
      reps: iReps >= 0 ? (Number(col[iReps]) || 0) : 0,
      rir,
      feita: true,
    });
  }

  const sessoes = [...sessoesMap.values()].map(({ _exMap, ...s }) => s);
  return { sessoes, customizados: [...customMap.values()], totalLinhas: linhas.length - 1, ignoradasData };
}

/** Decodifica bytes de CSV detectando UTF-16LE/BE (BOM), UTF-8 estrito e fallback Windows-1252 (evita acentos corrompidos). */
export function decodificarCsvBytes(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Corrige caracteres corrompidos/substituição comuns em nomes importados do Hevy (ex.: Bceps/Trceps). */
export function limparTextoCorrompido(str) {
  return String(str || '')
    .replace(/\u00C3\u00A1/g, 'á').replace(/\u00C3\u00A0/g, 'à').replace(/\u00C3\u00A2/g, 'â').replace(/\u00C3\u00A3/g, 'ã')
    .replace(/\u00C3\u00A9/g, 'é').replace(/\u00C3\u00AA/g, 'ê').replace(/\u00C3\u00AD/g, 'í').replace(/\u00C3\u00B3/g, 'ó')
    .replace(/\u00C3\u00B4/g, 'ô').replace(/\u00C3\u00B5/g, 'õ').replace(/\u00C3\u00BA/g, 'ú').replace(/\u00C3\u00A7/g, 'ç')
    .replace(/\u00C3\u0081/g, 'Á').replace(/\u00C3\u0089/g, 'É').replace(/\u00C3\u008D/g, 'Í').replace(/\u00C3\u0093/g, 'Ó')
    .replace(/\u00C3\u009A/g, 'Ú').replace(/\u00C3\u0087/g, 'Ç')
    .replace(/B[\uFFFD\u4E00-\u9FFF?]+ceps/gi, 'Bíceps')
    .replace(/Tr[\uFFFD\u4E00-\u9FFF?]+ceps/gi, 'Tríceps')
    .replace(/Gl[\uFFFD\u4E00-\u9FFF?]+teo/gi, 'Glúteo')
    .replace(/M[\uFFFD\u4E00-\u9FFF?]+sculo/gi, 'Músculo')
    .replace(/S[\uFFFD\u4E00-\u9FFF?]+rie/gi, 'Série')
    .replace(/Repeti[\uFFFD\u4E00-\u9FFF?]+(?:o|es)/gi, (m) => (m.endsWith('es') ? 'Repetições' : 'Repetição'))
    .replace(/\uFFFD/g, '')
    .trim();
}

const NOMES_GENERICOS_HEVY = [
  'treinamento de tarde', 'treinamento da tarde', 'treinamento noturno', 'treinamento de noite',
  'treinamento da noite', 'treinamento de madrugada', 'treinamento da madrugada', 'treinamento matinal',
  'treinamento da manha', 'treinamento de manha', 'treino livre', 'morning workout', 'afternoon workout',
  'evening workout', 'night workout', 'midday workout', 'lunch workout', 'workout',
];

/**
 * Agrupa sessões pelo nome limpo, ignora sessões genéricas/incompletas (< 2 exercícios)
 * e devolve até `limite` treinos principais mais recentes.
 */
export function extrairRotinasDoHistorico(sessoes = [], catalogo = EXERCICIOS, { limite = 6 } = {}) {
  const ord = ordenarSessoes(sessoes);
  const vistas = new Map();
  for (const s of ord) {
    const nome = limparTextoCorrompido(s.nome || '');
    if (!nome || (s.exercicios || []).length < 2) continue;
    const chave = normTxt(nome);
    if (!chave || vistas.has(chave)) continue;
    if (NOMES_GENERICOS_HEVY.some((g) => chave === g || chave.startsWith(g + ' '))) continue;
    const exercicios = s.exercicios
      .filter((e) => (e.series || []).some((x) => x.tipo !== 'aquec'))
      .map((e) => {
        const def = catalogo.find((x) => x.id === e.id);
        const trab = e.series.filter((x) => x.tipo !== 'aquec');
        const repsVals = trab.map((x) => Number(x.reps) || 0).filter((v) => v > 0);
        const minR = repsVals.length ? Math.max(1, Math.min(...repsVals)) : (def?.faixaReps?.[0] || 8);
        const maxR = repsVals.length ? Math.max(minR, Math.max(...repsVals)) : (def?.faixaReps?.[1] || 12);
        return {
          id: e.id,
          nome: def?.nome || limparTextoCorrompido(e.nome),
          series: Math.max(1, trab.length),
          faixaReps: [minR, maxR],
        };
      });
    if (exercicios.length < 2) continue;
    vistas.set(chave, {
      id: `hist-${chave.replace(/[^a-z0-9]+/g, '-').slice(0, 36)}`,
      nome,
      descricao: `Sincronizado do último treino (${s.data || ''})`,
      origem: 'historico',
      dataBase: s.data || '',
      exercicios,
    });
    if (vistas.size >= limite) break;
  }
  return [...vistas.values()];
}

export const CHAVE_FIX_DURACAO_2026_12_19 = 'fix-duracao-2026-12-19';
export const LIMITE_INATIVIDADE_MS = 30 * 60000;

/** Retorna o timestamp da última atividade conhecida na sessão (edição, série feita ou início). */
export function ultimaAtividadeSessao(sessao) {
  let max = Number(sessao?.ultimaAtividadeMs) || 0;
  const ini = Number(sessao?.inicioMs) || 0;
  if (ini > max) max = ini;
  for (const ex of sessao?.exercicios || []) {
    for (const s of ex?.series || []) {
      const f = Number(s?.feitaEm) || 0;
      if (f > max) max = f;
    }
  }
  return max;
}

/** Maior timestamp de série concluída (feita && feitaEm), ou 0. */
export function ultimaSerieFeitaEm(sessao) {
  let max = 0;
  for (const ex of sessao?.exercicios || []) {
    for (const s of ex?.series || []) {
      if (s?.feita && Number(s?.feitaEm) > max) max = Number(s.feitaEm);
    }
  }
  return max;
}

/**
 * Calcula o horário de fim sugerido ao concluir um treino:
 * - Se passou mais de 30 min da última atividade: usa última série feita + 3 min (ou última atividade + 3 min).
 * - Caso contrário: agora.
 */
export function calcularFimSugerido(sessao, agoraMs = Date.now(), limiteInatividadeMs = LIMITE_INATIVIDADE_MS) {
  const ini = Number(sessao?.inicioMs) || agoraMs;
  const ultAtiv = ultimaAtividadeSessao(sessao) || ini;
  const ociosoMs = Math.max(0, agoraMs - ultAtiv);
  if (ociosoMs > limiteInatividadeMs) {
    const ultSer = ultimaSerieFeitaEm(sessao);
    const base = ultSer > 0 ? ultSer : ultAtiv;
    const sugerido = Math.min(agoraMs, Math.max(ini + 60000, base + 3 * 60000));
    return { fimMs: sugerido, esquecido: true, ultimaAtividadeMs: ultAtiv, aviso: true };
  }
  return { fimMs: agoraMs, esquecido: false, ultimaAtividadeMs: ultAtiv, aviso: false };
}

/** Correção única (B6): treinos do dia alvo (hora local) com duração > 4 h viram início + 45 min. */
export function corrigirDuracaoDataAlvo(workoutsEntries = [], dataAlvo = '2026-12-19', limiteMs = 4 * 3600000, duracaoMs = 45 * 60000) {
  const corrigidos = [];
  for (const entry of workoutsEntries) {
    const w = Array.isArray(entry) ? entry[1] : entry;
    if (!w || !w.id) continue;
    const ini = Number(w.inicioMs) || 0;
    const fim = Number(w.fimMs) || 0;
    if (!ini || !fim) continue;
    const dataLocal = w.data || chaveData(new Date(ini));
    if (dataLocal === dataAlvo && (fim - ini) > limiteMs) {
      corrigidos.push({ ...w, fimMs: ini + duracaoMs });
    }
  }
  return corrigidos;
}

// ---------- Séries de aquecimento e troca por equivalente (v53) ----------

/**
 * Gera rampas progressivas de aquecimento (baixa fadiga) arredondadas para barra/anilhas da casa,
 * halteres (passo 2 kg e teto configurável) ou máquinas/polias (passo 2,5 kg).
 */
export function gerarSeriesAquecimento(cargaTrabalhoKg, {
  equipamentos = [],
  barraKg = 20,
  anilhas = [25, 20, 15, 10, 5, 3, 2, 1],
  maxHalterKg = 24,
  passoHalterKg = 2,
} = {}) {
  const carga = Number(cargaTrabalhoKg);
  const eqs = Array.isArray(equipamentos) ? equipamentos : [];
  if (!(carga > 0)) return [];
  if (eqs.length === 1 && eqs[0] === 'peso_corporal') return [];

  const usaBarra = eqs.includes('barra_olimpica');
  const usaHalter = !usaBarra && eqs.includes('halteres');

  let rampas;
  if (usaBarra) rampas = carga <= barraKg + 10 ? [[0.55, 8], [0.8, 4]] : [[0.4, 8], [0.6, 5], [0.8, 2]];
  else if (usaHalter) rampas = carga <= 10 ? [[0.5, 8], [0.75, 4]] : [[0.4, 8], [0.6, 5], [0.8, 2]];
  else rampas = [[0.4, 8], [0.6, 5], [0.8, 2]];

  const mapa = new Map();
  for (const [pct, reps] of rampas) {
    const alvo = carga * pct;
    let kg = alvo;
    let anilhasPorLado = null;
    if (usaBarra) {
      const calc = calcularAnilhas(Math.max(barraKg, alvo), barraKg, anilhas);
      kg = calc.totalAlcancado;
      anilhasPorLado = calc.porLado;
    } else if (usaHalter) {
      const passo = Math.max(0.5, Number(passoHalterKg) || 2);
      const teto = Number(maxHalterKg) > 0 ? Number(maxHalterKg) : Infinity;
      kg = Math.min(teto, Math.max(passo, Math.round(alvo / passo) * passo));
    } else {
      kg = Math.max(5, Math.round(alvo / 2.5) * 2.5);
    }
    kg = Math.round(kg * 10) / 10;
    if (kg >= carga) continue;
    const prev = mapa.get(kg);
    if (!prev || reps < prev.reps) {
      const item = { kg, reps, feita: false, tipo: 'aquec' };
      if (anilhasPorLado) item.anilhasPorLado = anilhasPorLado;
      mapa.set(kg, item);
    }
  }
  return [...mapa.values()].sort((a, b) => a.kg - b.kg);
}

const normPadrao = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[-_]+/g, ' ');

const FAMILIA_PADRAO = {
  empurrar_horiz: 'peito_empurrar',
  empurrar_inclinado: 'peito_empurrar',
  aducao_peito: 'peito_empurrar',
  empurrar_vert: 'ombro_empurrar',
  flexao_ombro: 'ombro_empurrar',
  abducao_ombro: 'ombro_lateral',
  abducao_horiz_post: 'ombro_post',
  puxar_vert: 'costas_puxar',
  puxar_horiz: 'costas_puxar',
  elevacao_escapular: 'trapezio',
  flexao_cotovelo: 'biceps',
  extensao_cotovelo: 'triceps',
  antebraco: 'antebraco',
  agachar_bilateral: 'perna_quad',
  agachar_unilateral: 'perna_quad',
  extensao_joelho: 'perna_quad',
  dobradica_quadril: 'perna_post',
  flexao_joelho: 'perna_post',
  extensao_quadril_gluteo: 'gluteo',
  abducao_quadril: 'gluteo_med',
  aducao_quadril: 'adutor',
  panturrilha_pe: 'panturrilha',
  panturrilha_sentado: 'panturrilha',
  core_flexao: 'core',
  core_estabilidade: 'core',
  core_rotacao: 'core',
  lpo: 'lpo',
};

/** Classifica o padrão de movimento biomecânico do exercício para melhorar a troca por semelhantes. */
export function padraoMovimentoExercicio(ex) {
  if (!ex) return 'geral';
  const ref = normPadrao(`${ex.id || ''} ${ex.nome || ''}`);
  const subs = ex.submusculos || {};
  const topSub = Object.entries(subs).sort((a, b) => b[1] - a[1])[0]?.[0] || '';

  if (/\b(arranco|snatch|arremesso|clean|jerk|thruster)\b/.test(ref) || ex.categoria === 'LPO') return 'lpo';
  if (/panturrilha|calf|gemeos|soleo/.test(ref) || topSub === 'pant_gastro' || topSub === 'pant_soleo') {
    return /sentad|seated|joelho 90/.test(ref) || topSub === 'pant_soleo' ? 'panturrilha_sentado' : 'panturrilha_pe';
  }
  if (/encolhimento|shrug/.test(ref)) return 'elevacao_escapular';
  if (/punho|wrist|farmer|fazendeiro/.test(ref) || topSub === 'antebraco') return 'antebraco';
  if (/elevacao de pernas|hanging leg raise/.test(ref)) return 'core_flexao';
  if (/abdutora|abducao|elevacao lateral de perna|side lying leg raise/.test(ref) || topSub === 'gluteo_med') return 'abducao_quadril';
  if (/adutora|aducao|cossack|cossaco/.test(ref) || topSub === 'adutores') return 'aducao_quadril';
  if (/elevacao pelvica|hip thrust|ponte de gluteo|glute bridge|coice de gluteo|glute kickback/.test(ref)) return 'extensao_quadril_gluteo';
  if ((/triceps|testa|frances|mergulho|paralela.*triceps|flexao diamante|skull|pushdown|supino pegada fechada/.test(ref))
    || (/coice.*halter/.test(ref) && !/gluteo/.test(ref))) {
    return 'extensao_cotovelo';
  }
  if (/mesa flexora|cadeira flexora|flexora|flexao de perna|leg curl|hamstring curl|nordic/.test(ref)) return 'flexao_joelho';
  if (/rosca|biceps|curl/.test(ref) && !/leg curl|hamstring|nordic|flexora|punho|wrist/.test(ref)) return 'flexao_cotovelo';
  if (/crucifixo inverso|face pull|y\/t\/w|rear delt|reverse fly/.test(ref) || topSub === 'delt_post') return 'abducao_horiz_post';
  if (/elevacao lateral|lateral raise|remada alta|upright row/.test(ref) || topSub === 'delt_lat') return 'abducao_ombro';
  if (/elevacao frontal|front raise/.test(ref)) return 'flexao_ombro';
  if (/desenvolvimento|militar|arnold|ohp|shoulder press|overhead press/.test(ref)) return 'empurrar_vert';
  if (/crucifixo|peck deck|voador|crossover|cable fly|chest fly|butterfly/.test(ref)) return 'aducao_peito';
  if (/supino inclin|flexao declinada|pes elevados|incline.*press/.test(ref)) return 'empurrar_inclinado';
  if (/supino|floor press|flexao de braco|flexao inclinada|paralela.*peito|chest dip|bench press|chest press/.test(ref)) return 'empurrar_horiz';
  if (/barra fixa|puxada|pulldown|pullover|pull up|chin up/.test(ref)) return 'puxar_vert';
  if (/remada|serrote|row/.test(ref)) return 'puxar_horiz';
  if (/terra|rdl|stiff|bom dia|good morning|rack pull|deadlift/.test(ref)) return 'dobradica_quadril';
  if (/extensora|sissy|leg extension/.test(ref)) return 'extensao_joelho';
  if (/bulgaro|afundo|passada|step up|lunge|split squat/.test(ref)) return 'agachar_unilateral';
  if (/agachamento|leg press|hack|squat/.test(ref)) return 'agachar_bilateral';
  if (/prancha|plank|side bridge/.test(ref)) return 'core_estabilidade';
  if (/giro russo|russian twist|woodchop|lenhador/.test(ref)) return 'core_rotacao';
  if (/abdominal|crunch|sit up|roda abdominal|ab wheel/.test(ref)) return 'core_flexao';

  // Fallback por músculo primário
  if (topSub === 'peito_sup') return 'empurrar_inclinado';
  if (topSub === 'peito_med' || topSub === 'peito_inf') return 'empurrar_horiz';
  if (topSub === 'latissimo') return 'puxar_vert';
  if (topSub === 'romboides' || topSub === 'trap_med' || topSub === 'trap_inf') return 'puxar_horiz';
  if (topSub === 'trap_sup') return 'elevacao_escapular';
  if (topSub === 'eretores' || topSub === 'isquiotibiais') return 'dobradica_quadril';
  if (topSub === 'delt_ant') return 'empurrar_vert';
  if (topSub === 'biceps_longa' || topSub === 'biceps_curta' || topSub === 'braquial') return 'flexao_cotovelo';
  if (topSub === 'triceps_longa' || topSub === 'triceps_lat_med') return 'extensao_cotovelo';
  if (topSub === 'quad_vastos' || topSub === 'quad_reto') return 'agachar_bilateral';
  if (topSub === 'gluteo_max') return 'extensao_quadril_gluteo';
  if (topSub === 'obliquos') return 'core_rotacao';
  if (topSub === 'reto_abd') return 'core_flexao';
  return 'geral';
}

function cossenoSubmusculos(subsA, subsB) {
  let dot = 0, normA = 0, normB = 0;
  const todas = new Set([...Object.keys(subsA || {}), ...Object.keys(subsB || {})]);
  for (const k of todas) {
    const a = Math.max(0, Number(subsA?.[k]) || 0);
    const b = Math.max(0, Number(subsB?.[k]) || 0);
    // Dá mais peso aos motores primários (>= 0.7) sem perder a normalização do cosseno
    const w = (a >= 0.7 || b >= 0.7) ? 1.5 : 1.0;
    dot += w * a * b;
    normA += w * a * a;
    normB += w * b * b;
  }
  if (!(normA > 0) || !(normB > 0)) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Busca exercícios equivalentes compatíveis com o equipamento disponível,
 * combinando similaridade de cosseno nos sub-músculos, exigência de sobreposição no motor primário
 * e padrão biomecânico de movimento (evitando falsos positivos por categoria genérica).
 */
export function equivalentesExercicio(exercicioId, equipamentosUsuario, catalogo = EXERCICIOS, {
  maxHalterKg = null,
  qtdHalteres = 2,
  limite = 6,
  excluirIds = new Set(),
  exercicioAlvo = null,
  ignorarEquipamentos = false,
} = {}) {
  const encontrado = buscarExercicio(exercicioId, catalogo);
  const alvo = encontrado
    || (exercicioAlvo ? enriquecerExercicio({ id: exercicioId, ...exercicioAlvo }) : null);
  if (!alvo) return [];
  const excluir = excluirIds instanceof Set ? excluirIds : new Set(excluirIds || []);
  const alvoSubs = alvo.submusculos || {};
  const entriesAlvo = Object.entries(alvoSubs)
    .map(([k, v]) => [k, Number(v) || 0])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  if (!entriesAlvo.length) return [];

  const maxAlvo = entriesAlvo[0][1];
  const limiarAlvo = Math.min(maxAlvo, Math.max(0.7, maxAlvo * 0.85));
  const primariosAlvo = entriesAlvo.filter(([, v]) => v >= limiarAlvo).map(([k]) => k);
  const topSubAlvo = entriesAlvo[0][0];
  const padraoAlvo = padraoMovimentoExercicio(alvo);
  const famAlvo = FAMILIA_PADRAO[padraoAlvo] || padraoAlvo;
  const nomeAlvoNorm = normPadrao(alvo.nome || alvo.id);

  const candidatos = [];
  const vistosNome = new Set([nomeAlvoNorm]);

  for (const c of catalogo || []) {
    if (!c || c.id === alvo.id || excluir.has(c.id)) continue;
    if (!ignorarEquipamentos && !compativelComEquipamentos(c, equipamentosUsuario, { maxHalterKg, qtdHalteres })) continue;

    const nomeCandNorm = normPadrao(c.nome || c.id);
    if (vistosNome.has(nomeCandNorm)) continue;

    const candSubs = c.submusculos || {};
    const entriesCand = Object.entries(candSubs)
      .map(([k, v]) => [k, Number(v) || 0])
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1]);
    if (!entriesCand.length) continue;

    const cos = cossenoSubmusculos(alvoSubs, candSubs);
    const padraoCand = padraoMovimentoExercicio(c);
    const famCand = FAMILIA_PADRAO[padraoCand] || padraoCand;
    const mesmoPadrao = padraoAlvo !== 'geral' && padraoCand === padraoAlvo;
    const mesmaFamilia = famAlvo !== 'geral' && famCand === famAlvo;

    // Exige sobreposição real em pelo menos um músculo primário do alvo (evita panturrilha sugerir agachamento ou bíceps sugerir tríceps)
    const pesoTopNoCand = Number(candSubs[topSubAlvo]) || 0;
    const maxPrimCompartilhado = Math.max(0, ...primariosAlvo.map((id) => Number(candSubs[id]) || 0));
    const maxCand = entriesCand[0][1];
    const limiarCand = Math.min(maxCand, Math.max(0.7, maxCand * 0.85));
    const primariosCand = entriesCand.filter(([, v]) => v >= limiarCand).map(([k]) => k);
    const primCandNoAlvo = Math.max(0, ...primariosCand.map((id) => Number(alvoSubs[id]) || 0));

    if (maxPrimCompartilhado < 0.45 && !(mesmaFamilia && cos >= 0.45)) continue;
    // Se o músculo principal do candidato nem é trabalhado de forma relevante no alvo, rejeita (ex.: barra fixa como equivalente de rosca isolada)
    if (primCandNoAlvo < 0.35 && !mesmoPadrao && !mesmaFamilia) continue;
    if (cos < 0.42 && !mesmoPadrao && !mesmaFamilia) continue;

    let score = cos * 2.0;
    if (mesmoPadrao) score += 0.95;
    else if (mesmaFamilia) score += 0.42;

    if (pesoTopNoCand >= 0.7) score += 0.35;
    else if (maxPrimCompartilhado >= 0.7) score += 0.2;

    if (Boolean(c.composto) === Boolean(alvo.composto)) score += 0.18;
    // Exercícios curados do catálogo base têm perfil muscular mais completo que extras genéricos
    if (!c.extra) score += 0.08;

    const emComum = entriesAlvo
      .filter(([subId]) => (Number(candSubs[subId]) || 0) > 0)
      .map(([subId]) => SUBMUSCULO_POR_ID[subId]?.curto || subId);

    const afinidadePct = Math.max(50, Math.min(99, Math.round((cos * 0.65 + (mesmoPadrao ? 0.3 : mesmaFamilia ? 0.18 : 0) + (Boolean(c.composto) === Boolean(alvo.composto) ? 0.05 : 0)) * 100)));
    const motivo = mesmoPadrao
      ? 'Mesmo padrão de movimento'
      : (mesmaFamilia ? 'Mesma família muscular' : 'Mesmo músculo principal');

    vistosNome.add(nomeCandNorm);
    candidatos.push({
      exercicio: c,
      score: Math.round(score * 100) / 100,
      afinidadePct,
      mesmoPadrao,
      motivo,
      emComum,
    });
  }

  return candidatos
    .sort((a, b) => b.score - a.score || (a.exercicio.nome || '').localeCompare(b.exercicio.nome || '', 'pt-BR'))
    .slice(0, Math.max(1, limite));
}

/**
 * Reordena a lista de exercícios de um treino/rotina a partir da nova ordem de índices (ex.: ['2', '0', '1']).
 * Retorna nova lista sem mutar o array original; índices inválidos ou faltantes preservam todos os itens sem perda.
 */
export function reordenarExerciciosSessao(exercicios, ordemIndices) {
  if (!Array.isArray(exercicios)) return [];
  if (!Array.isArray(ordemIndices) || !ordemIndices.length) return exercicios.slice();
  const n = exercicios.length;
  const vistos = new Set();
  const nova = [];
  for (const raw of ordemIndices) {
    const idx = Math.trunc(Number(raw));
    if (!Number.isFinite(idx) || idx < 0 || idx >= n || vistos.has(idx)) continue;
    vistos.add(idx);
    nova.push(exercicios[idx]);
  }
  for (let i = 0; i < n; i += 1) {
    if (!vistos.has(i)) nova.push(exercicios[i]);
  }
  return nova;
}
