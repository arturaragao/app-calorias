// treino.js — motor puro de treino: 1RM, anilhas, progressão dupla, fadiga/recuperação por sub-região,
// detector de musculatura negligenciada, gerador inteligente de sessão e importação de CSV do Hevy.

import { SUBMUSCULOS, SUBMUSCULO_POR_ID, EXERCICIOS, buscarExercicio, compativelComEquipamentos } from './exercicios.js';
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

export const MIN_EXERCICIOS_SUGESTAO = 5;
export const MAX_EXERCICIOS_SUGESTAO = 6;
export const MIN_SERIES_SUGESTAO = 15;
export const MAX_SERIES_SUGESTAO = 18;
export const MIN_MINUTOS_SERIE = 3; // execução + descanso (180 s por série)

/** Estima total de exercícios, total de séries e duração (min) de um treino. */
export function estimarDuracaoTreino(exercicios = [], minPorSerie = MIN_MINUTOS_SERIE) {
  const lista = Array.isArray(exercicios) ? exercicios : [];
  let totalSeries = 0;
  for (const ex of lista) {
    if (Array.isArray(ex?.series)) totalSeries += ex.series.length;
    else totalSeries += Math.max(0, Number(ex?.series) || 0);
  }
  const passo = Math.max(1, Number(minPorSerie) || MIN_MINUTOS_SERIE);
  return {
    totalExercicios: lista.length,
    totalSeries,
    duracaoMin: Math.round(totalSeries * passo),
  };
}

/**
 * Calcula fadiga/recuperação e volume (7d, 14d e 28d) por sub-região anatômica.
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
      series28d: 0,
      mediaSemanal28d: 0,
      ultimoEstimuloMs: null,
      ultimosExercicios: [],
    };
  }
  const limite28 = agoraMs - 28 * DIA_MS;
  const limite14 = agoraMs - 14 * DIA_MS;
  const limite7 = agoraMs - 7 * DIA_MS;

  for (const ses of ordenarSessoes(sessoes)) {
    const tMs = ses.fimMs || ses.inicioMs || 0;
    if (!tMs || tMs < limite28 || tMs > agoraMs + HORA_MS) continue;
    const horas = Math.max(0, (agoraMs - tMs) / HORA_MS);
    const dentro14 = tMs >= limite14;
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
        alvo.series28d += eq;
        if (dentro14) alvo.series14d += eq;
        if (dentro7) alvo.series7d += eq;
        // Decaimento exponencial (últimos 14 dias; após 14d o resíduo é < 4%)
        if (dentro14) {
          const dec = Math.exp((-LN2 * horas) / alvo.meiaVidaH);
          alvo.cargaFadiga += eq * dec;
        }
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
    alvo.series28d = Math.round(alvo.series28d * 10) / 10;
    alvo.mediaSemanal28d = Math.round((alvo.series28d / 4) * 10) / 10;
    alvo.status = recuperacao >= 85 ? 'fresco' : recuperacao >= 55 ? 'recuperando' : 'fadigado';
    alvo.negligenciado = alvo.series7d < alvo.mev;
  }
  return estado;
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
 * Monta uma sessão inteligente de 5 a 6 exercícios (15 a 18 séries, ~45–55 min a ~3 min/série),
 * avaliando os últimos dias e as últimas 2–4 semanas: prioridades do usuário, volume abaixo do
 * mínimo e recuperação entram primeiro; grupos fadigados ficam fora (ou no máx. 1 leve se faltar opção).
 * Respeita equipamentos disponíveis e o que a rotina do usuário já tem.
 */
export function gerarSugestaoTreino(sessoes = [], equipamentosUsuario, catalogo = EXERCICIOS, opcoes = {}) {
  const foco = opcoes.foco || 'auto';
  const prioSet = new Set(opcoes.prioridades || []);
  const equipOpts = { qtdHalteres: opcoes.qtdHalteres, maxHalterKg: opcoes.maxHalterKg };
  const cicloS = Math.max(60, Number(opcoes.cicloPadraoS) || MIN_MINUTOS_SERIE * 60);
  const duracaoAlvoMin = Math.max(45, Math.min(55, Number(opcoes.duracaoAlvoMin) || 50));
  const fadiga = opcoes.estadoFadiga || calcularFadigaSubmusculos(sessoes, opcoes.agoraMs || Date.now(), catalogo);
  const compativeis = catalogo.filter((e) => compativelComEquipamentos(e, equipamentosUsuario, equipOpts));
  if (!compativeis.length) return [];

  const idsRotinaPref = new Set((opcoes.rotinaPreferida?.exercicios || []).map((it) => it?.id).filter(Boolean));
  const idsRotinas = new Set();
  for (const r of (opcoes.rotinas || [])) {
    for (const it of (r?.exercicios || [])) if (it?.id) idsRotinas.add(it.id);
  }

  // Avalia cada exercício compatível combinando últimos dias + últimas 2–4 semanas + prioridades + rotina
  const avaliados = compativeis.map((e) => {
    const subs = Object.entries(e.submusculos || {});
    let primarios = subs.filter(([, p]) => p >= 0.75).map(([id]) => id);
    if (!primarios.length && subs.length) {
      const top = [...subs].sort((a, b) => b[1] - a[1])[0];
      primarios = [top[0]];
    }
    const primarioFadigado = primarios.some((id) => fadiga[id]?.status === 'fadigado');
    const recPrimaria = primarios.length
      ? primarios.reduce((acc, id) => acc + (fadiga[id]?.recuperacao ?? 100), 0) / primarios.length
      : 100;

    let score = 0, pesoTotal = 0, penalidade = 0, temPrioridade = false;
    for (const [subId, peso] of subs) {
      const s = fadiga[subId];
      if (!s) continue;
      pesoTotal += peso;
      score += (s.recuperacao / 100) * peso * 2.0;
      if (s.mev > 0 && s.series7d < s.mev) {
        score += ((s.mev - s.series7d) / s.mev) * peso * 3.0;
      }
      const med14 = (s.series14d || 0) / 2;
      const med28 = s.mediaSemanal28d ?? ((s.series28d || 0) / 4);
      if (s.mev > 0 && med28 < s.mev) score += ((s.mev - med28) / s.mev) * peso * 2.0;
      if (s.mev > 0 && med14 < s.mev) score += ((s.mev - med14) / s.mev) * peso * 1.2;
      if (prioSet.has(subId)) {
        score += peso * 3.5;
        if (peso >= 0.5) temPrioridade = true;
      }
      if (s.status === 'fadigado') penalidade += peso * (primarios.includes(subId) ? 5.0 : 2.6);
      if (opcoes.subId && subId === opcoes.subId) score += peso * 5.0;
    }

    const bonusComposto = e.composto ? 0.35 : 0;
    const bonusRotina = !primarioFadigado
      ? (idsRotinaPref.has(e.id) ? 1.6 : idsRotinas.has(e.id) ? 0.5 : 0)
      : 0;
    const noFoco = foco === 'auto'
      || e.categoria === foco
      || (foco === 'sub' && opcoes.subId && (e.submusculos?.[opcoes.subId] || 0) >= 0.5);
    const norm = pesoTotal > 0 ? (score - penalidade) / Math.sqrt(pesoTotal) + bonusComposto + bonusRotina : bonusComposto + bonusRotina;
    return { ex: e, score: norm, primarios, primarioFadigado, recPrimaria, temPrioridade, noFoco };
  });

  const ordScore = (a, b) => (b.score - a.score) || (b.recPrimaria - a.recPrimaria);
  const frescosFoco = avaliados.filter((a) => !a.primarioFadigado && a.noFoco).sort(ordScore);
  const frescosGerais = avaliados.filter((a) => !a.primarioFadigado && !a.noFoco).sort(ordScore);
  const fadigadosLeves = avaliados
    .filter((a) => a.primarioFadigado)
    .sort((a, b) => (b.recPrimaria - a.recPrimaria) || (b.score - a.score));

  let qtdAlvo;
  if (opcoes.qtdExercicios != null) {
    qtdAlvo = Math.max(MIN_EXERCICIOS_SUGESTAO, Math.min(MAX_EXERCICIOS_SUGESTAO, Number(opcoes.qtdExercicios) || MIN_EXERCICIOS_SUGESTAO));
  } else {
    const bonsDisponiveis = frescosFoco.length + (foco === 'auto' ? 0 : frescosGerais.length);
    const temMuitasPrios = prioSet.size >= 3 || idsRotinaPref.size >= 6 || duracaoAlvoMin >= 52;
    qtdAlvo = bonsDisponiveis >= MAX_EXERCICIOS_SUGESTAO && temMuitasPrios ? MAX_EXERCICIOS_SUGESTAO : MIN_EXERCICIOS_SUGESTAO;
  }
  const qtd = Math.min(qtdAlvo, compativeis.length);

  const escolhidos = [];
  const escolhidosIds = new Set();
  const subCobertos = new Set();
  const adicionarDaLista = (lista, { permitirRepetir = false, limite = qtd, leve = false } = {}) => {
    const pulados = [];
    for (const item of lista) {
      if (escolhidos.length >= limite) break;
      if (escolhidosIds.has(item.ex.id)) continue;
      const jaTemTodos = item.primarios.length > 0 && item.primarios.every((id) => subCobertos.has(id));
      if (!permitirRepetir && jaTemTodos && !item.temPrioridade && lista.length > qtd && escolhidos.length < qtd - 1) {
        pulados.push(item);
        continue;
      }
      escolhidos.push({ ...item, ehLeve: leve });
      escolhidosIds.add(item.ex.id);
      for (const id of item.primarios) subCobertos.add(id);
    }
    if (!permitirRepetir) {
      for (const item of pulados) {
        if (escolhidos.length >= limite) break;
        if (escolhidosIds.has(item.ex.id)) continue;
        escolhidos.push({ ...item, ehLeve: leve });
        escolhidosIds.add(item.ex.id);
      }
    }
  };

  // 1) Sempre prioriza não-fadigados no foco
  adicionarDaLista(frescosFoco);
  // 2) Se não bastar, completa com não-fadigados de outros grupos (mantém fadigados de fora!)
  if (escolhidos.length < qtd) adicionarDaLista(frescosGerais);
  // 3) Somente se faltar opção fresca no catálogo inteiro, inclui no máximo 1 exercício leve de grupo fadigado
  if (escolhidos.length < qtd && fadigadosLeves.length) {
    adicionarDaLista(fadigadosLeves.slice(0, 1), { permitirRepetir: true, limite: Math.min(qtd, escolhidos.length + 1), leve: true });
  }

  // Distribuição de séries: média ~3 por exercício, total 15–18 (45–55 min a ~3 min/série)
  const contagens = escolhidos.map((it) => (it.ehLeve ? 2 : 3));
  const soma = () => contagens.reduce((s, n) => s + n, 0);
  if (escolhidos.length >= MIN_EXERCICIOS_SUGESTAO) {
    const alvoSeries = Math.max(
      MIN_SERIES_SUGESTAO,
      Math.min(MAX_SERIES_SUGESTAO, Math.round(duracaoAlvoMin / MIN_MINUTOS_SERIE)),
    );
    const ordemBump = escolhidos
      .map((it, idx) => ({ idx, ehLeve: it.ehLeve, peso: (it.temPrioridade ? 2 : 0) + (it.ex.composto ? 1 : 0) + (it.score * 0.1) }))
      .filter((x) => !x.ehLeve)
      .sort((a, b) => b.peso - a.peso);
    let i = 0;
    while (soma() < Math.max(MIN_SERIES_SUGESTAO, alvoSeries) && ordemBump.length && i < ordemBump.length * 2) {
      const idx = ordemBump[i % ordemBump.length].idx;
      if (contagens[idx] < 4) contagens[idx] += 1;
      i += 1;
      if (soma() >= MAX_SERIES_SUGESTAO) break;
    }
    while (soma() > MAX_SERIES_SUGESTAO) {
      const decIdx = [...ordemBump].reverse().find((x) => contagens[x.idx] > 2)?.idx;
      if (decIdx == null) break;
      contagens[decIdx] -= 1;
    }
  }

  return escolhidos.map(({ ex, ehLeve }, idxEx) => {
    const sug = sugerirProximaCarga(ex.id, sessoes, ex.faixaReps, { equipamentos: ex.equipamentos || [], maxHalterKg: opcoes.maxHalterKg });
    const numSeries = contagens[idxEx];
    const limKg = Number(opcoes.maxHalterKg) > 0 && (ex.equipamentos || []).includes('halteres') ? Number(opcoes.maxHalterKg) : null;
    const baseKg = sug?.kg ?? 0;
    const kgAjustado = ehLeve ? Math.round((baseKg * 0.8) * 2) / 2 : baseKg;
    const kgIni = limKg ? Math.min(kgAjustado, limKg) : kgAjustado;
    return {
      id: ex.id,
      nome: ex.nome,
      faixaReps: ex.faixaReps,
      descansoS: cicloS,
      ...(ehLeve ? { leve: true } : {}),
      series: Array.from({ length: numSeries }, (_, idx) => ({
        tipo: 'trabalho',
        kg: kgIni,
        reps: sug?.reps ?? ex.faixaReps[0],
        rir: ehLeve ? 3 : (idx === numSeries - 1 ? 1 : 2),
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

/**
 * Busca exercícios equivalentes compatíveis com o equipamento disponível,
 * ranqueados pela sobreposição de sub-músculos (peso maior nos primários >= 0,7) e categoria.
 */
export function equivalentesExercicio(exercicioId, equipamentosUsuario, catalogo = EXERCICIOS, {
  maxHalterKg = null,
  qtdHalteres = 2,
  limite = 6,
  excluirIds = new Set(),
} = {}) {
  const alvo = buscarExercicio(exercicioId, catalogo);
  if (!alvo) return [];
  const excluir = excluirIds instanceof Set ? excluirIds : new Set(excluirIds || []);
  const alvoSubs = alvo.submusculos || {};
  const entriesAlvo = Object.entries(alvoSubs);
  if (!entriesAlvo.length) return [];

  const candidatos = [];
  for (const c of catalogo || []) {
    if (!c || c.id === alvo.id || excluir.has(c.id)) continue;
    if (!compativelComEquipamentos(c, equipamentosUsuario, { maxHalterKg, qtdHalteres })) continue;
    let score = 0;
    const emComum = [];
    for (const [subId, pesoAlvo] of entriesAlvo) {
      const pesoCand = Number(c.submusculos?.[subId]) || 0;
      if (pesoCand > 0) {
        score += Math.min(Number(pesoAlvo) || 0, pesoCand) * ((Number(pesoAlvo) || 0) >= 0.7 ? 2.5 : 1);
        emComum.push(SUBMUSCULO_POR_ID[subId]?.curto || subId);
      }
    }
    if (c.categoria && c.categoria === alvo.categoria) score += 0.6;
    if (score <= 0.4) continue;
    candidatos.push({ exercicio: c, score: Math.round(score * 100) / 100, emComum });
  }
  return candidatos.sort((a, b) => b.score - a.score).slice(0, Math.max(1, limite));
}
