// treino-hoje.js — lógica pura (sem DOM, sem IA) do cartão "Treino de hoje" e da ordem das abas/cartões de Treino.
// Reaproveita dados já calculados por treino.js (fadiga, sessões, rotinas) e segue as regras de prioridade da aba Corpo.

import {
  ordenarSessoes, limparTextoCorrompido, gerarSugestaoTreino, estimarDuracaoTreino, MIN_MINUTOS_SERIE,
} from './treino.js';
import { SUBMUSCULO_POR_ID } from './exercicios.js';
import { chaveData } from './utils.js';

export const ABAS_TREINO_PADRAO = ['rotinas', 'corpo', 'personal', 'historico'];
export const CARTOES_TREINOS_PADRAO = ['hoje', 'acoes', 'rotinas'];

const DIA_MS = 86400000;

const normNome = (s) => limparTextoCorrompido(String(s || ''))
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const diasEntreIso = (deIso, paraIso) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(deIso || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(paraIso || ''))) return null;
  const ms = new Date(`${paraIso}T12:00`) - new Date(`${deIso}T12:00`);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / DIA_MS)) : null;
};

const dataDaSessao = (s) => {
  if (s?.data && /^\d{4}-\d{2}-\d{2}$/.test(s.data)) return s.data;
  const ts = s?.fimMs || s?.inicioMs || 0;
  return ts > 0 ? chaveData(new Date(ts)) : null;
};

/**
 * Mescla ordem salva com a ordem padrão: mantém apenas ids válidos e sem repetição,
 * e insere ids novos (ex.: de versão futura) na posição padrão.
 */
export function mesclarOrdemTreino(padrao = [], salva = []) {
  const base = Array.isArray(padrao) ? padrao.slice() : [];
  const entrada = Array.isArray(salva) ? salva : [];
  const ordem = entrada.filter((id, i) => base.includes(id) && entrada.indexOf(id) === i);
  base.forEach((id, i) => {
    if (!ordem.includes(id)) ordem.splice(Math.min(i, ordem.length), 0, id);
  });
  return ordem;
}

const tsDaSessao = (s) => {
  const n = Number(s?.fimMs || s?.inicioMs || 0);
  if (n > 0) return n;
  if (s?.data && /^\d{4}-\d{2}-\d{2}$/.test(s.data)) {
    const p = Date.parse(`${s.data}T12:00:00Z`);
    if (Number.isFinite(p)) return p;
  }
  return 0;
};

/**
 * Identifica o próximo treino da rotina do usuário (rotação sequencial estilo Hevy/Strong).
 * 1) Acha a sessão concluída mais recente que corresponde a uma rotina salva (por rotinaId ou nome).
 * 2) Se achou no índice `i`, devolve a rotina `(i + 1) % rotinas.length`.
 * 3) Se nenhuma rotina bateu com o histórico, escolhe a nunca feita (ou a há mais tempo sem fazer).
 */
export function escolherProximoTreino(rotinas = [], sessoes = [], { hoje = chaveData(), agoraMs = Date.now() } = {}) {
  const lista = (rotinas || []).filter((r) => r && r.id);
  const ordenadas = [...ordenarSessoes(sessoes || [])].sort((a, b) => tsDaSessao(b) - tsDaSessao(a));
  const ultimaGeral = ordenadas[0] || null;
  const dataUltimaGeral = ultimaGeral ? dataDaSessao(ultimaGeral) : null;
  const diasSemTreinar = dataUltimaGeral
    ? (diasEntreIso(dataUltimaGeral, hoje) ?? Math.max(0, Math.floor((agoraMs - (ultimaGeral.fimMs || ultimaGeral.inicioMs || agoraMs)) / DIA_MS)))
    : null;

  if (!lista.length) {
    return {
      rotina: null,
      indice: -1,
      motivo: 'sem_rotina',
      ultimoNome: ultimaGeral ? limparTextoCorrompido(ultimaGeral.nome || 'Treino') : '',
      ultimaData: dataUltimaGeral,
      diasSemTreinar,
      esquecidas: [],
    };
  }

  const idxPorId = new Map();
  const idxPorNome = new Map();
  lista.forEach((r, i) => {
    idxPorId.set(r.id, i);
    const n = normNome(r.nome);
    if (n && !idxPorNome.has(n)) idxPorNome.set(n, i);
  });

  const ultimaPorRotina = new Map();
  let ultimoMatch = null;
  for (const s of ordenadas) {
    let idx = -1;
    if (s?.rotinaId && idxPorId.has(s.rotinaId)) idx = idxPorId.get(s.rotinaId);
    else {
      const n = normNome(s?.nome);
      if (n && idxPorNome.has(n)) idx = idxPorNome.get(n);
    }
    if (idx < 0) continue;
    const dt = dataDaSessao(s);
    if (!ultimaPorRotina.has(lista[idx].id)) ultimaPorRotina.set(lista[idx].id, { data: dt, sessao: s });
    if (!ultimoMatch) ultimoMatch = { idx, sessao: s, data: dt };
  }

  const esquecidas = [];
  if (ordenadas.length) {
    for (const r of lista) {
      const info = ultimaPorRotina.get(r.id);
      if (!info?.data) continue;
      const dias = diasEntreIso(info.data, hoje);
      if (dias !== null && dias >= 10) {
        esquecidas.push({ id: r.id, nome: limparTextoCorrompido(r.nome), dias, data: info.data });
      }
    }
    esquecidas.sort((a, b) => b.dias - a.dias);
  }

  let proxIdx = 0;
  let motivo = 'inicio';
  if (ultimoMatch) {
    proxIdx = (ultimoMatch.idx + 1) % lista.length;
    motivo = lista.length === 1 ? 'unica' : 'sequencia';
  } else if (ordenadas.length) {
    let piorDias = -1;
    lista.forEach((r, i) => {
      const info = ultimaPorRotina.get(r.id);
      if (!info?.data) {
        if (piorDias !== Infinity) { piorDias = Infinity; proxIdx = i; }
      } else if (piorDias !== Infinity) {
        const d = diasEntreIso(info.data, hoje) ?? 0;
        if (d > piorDias) { piorDias = d; proxIdx = i; }
      }
    });
    motivo = 'esquecido';
  }

  const rotina = lista[proxIdx];
  const ultDaProx = ultimaPorRotina.get(rotina.id);
  const diasProx = ultDaProx?.data ? diasEntreIso(ultDaProx.data, hoje) : null;

  return {
    rotina,
    indice: proxIdx,
    motivo,
    ultimoNome: ultimoMatch ? limparTextoCorrompido(ultimoMatch.sessao?.nome || lista[ultimoMatch.idx].nome) : (ultimaGeral ? limparTextoCorrompido(ultimaGeral.nome || '') : ''),
    ultimaData: ultimoMatch?.data || dataUltimaGeral,
    diasDesdeProxima: diasProx,
    diasSemTreinar,
    esquecidas,
  };
}

/**
 * Ranqueia os músculos que vale focar hoje (menos fadigados e abaixo do volume mínimo semanal MEV),
 * reaproveitando a lógica de prioridades da aba Corpo, e separa os fadigados que convém evitar repetir.
 */
export function ranquearMusculosFoco(estadoFadiga = {}, { limite = 3, prioridades = [], limiteEvitar = 3 } = {}) {
  const prioSet = new Set(prioridades || []);
  const todos = Object.values(estadoFadiga || {}).filter((s) => s && s.id);
  if (!todos.length) return { focar: [], evitar: [], totalAbaixoMev: 0 };

  const totalAbaixoMev = todos.filter((s) => (s.series7d || 0) < (s.mev || 0)).length;

  const evitar = todos
    .filter((s) => s.status === 'fadigado')
    .sort((a, b) => (a.recuperacao - b.recuperacao) || (b.fadiga - a.fadiga))
    .slice(0, limiteEvitar)
    .map((s) => ({
      id: s.id,
      curto: s.curto || SUBMUSCULO_POR_ID[s.id]?.curto || s.nome || s.id,
      nome: s.nome || s.id,
      recuperacao: Math.round(s.recuperacao ?? 0),
      horasAteRecuperar: s.horasAteRecuperar || 0,
      series7d: s.series7d || 0,
      mev: s.mev || 0,
      status: s.status,
    }));

  const enriquecidos = todos.map((s) => {
    const rec = Number(s.recuperacao ?? 100);
    const mev = Number(s.mev || 0);
    const s7 = Number(s.series7d || 0);
    const deficit = Math.max(0, Math.round((mev - s7) * 10) / 10);
    const deficitRel = mev > 0 ? Math.max(0, (mev - s7) / mev) : 0;
    const prioritario = prioSet.has(s.id);
    const fresco = s.status === 'fresco' || rec >= 85;
    const pronto = rec >= 70;
    // Prioridade: descansado + abaixo do MEV + prioridade do projeto; penaliza fadigados
    const score = (fresco ? 1.5 : pronto ? 0.6 : -2.0)
      + deficitRel * 1.4
      + (prioritario ? 0.5 : 0)
      + (rec / 100) * 0.4;
    return {
      id: s.id,
      curto: s.curto || SUBMUSCULO_POR_ID[s.id]?.curto || s.nome || s.id,
      nome: s.nome || s.id,
      grupo: s.grupo || '',
      recuperacao: Math.round(rec),
      series7d: s7,
      mev,
      deficit,
      prioritario,
      status: s.status || (rec >= 85 ? 'fresco' : rec >= 55 ? 'recuperando' : 'fadigado'),
      score,
    };
  });

  // Prefere não fadigados abaixo do MEV (ou prioritários); se não houver suficientes, completa com os menos fadigados
  const preferidos = enriquecidos
    .filter((s) => s.status !== 'fadigado' && (s.deficit > 0 || s.prioritario))
    .sort((a, b) => (b.score - a.score) || (b.recuperacao - a.recuperacao));

  const usados = new Set(preferidos.map((s) => s.id));
  const complemento = enriquecidos
    .filter((s) => !usados.has(s.id) && s.status !== 'fadigado')
    .sort((a, b) => (b.recuperacao - a.recuperacao) || (b.score - a.score));

  const reserva = enriquecidos
    .filter((s) => !usados.has(s.id) && s.status === 'fadigado')
    .sort((a, b) => b.recuperacao - a.recuperacao);

  const focar = [...preferidos, ...complemento, ...reserva].slice(0, Math.max(0, limite));
  return { focar, evitar, totalAbaixoMev };
}

const REGEX_DOR = /\b(dor(?:es)?|les[aã]o|desconforto|tendinite|bursite|inflam|machuc|sens[ií]vel|h[eé]rnia|ombro|joelho|lombar|cotovelo|punho)\b/i;

const encurtarRotulo = (txt, max = 28) => {
  const limpo = String(txt || '').replace(/\s+/g, ' ').trim();
  if (limpo.length <= max) return limpo;
  return `${limpo.slice(0, max - 1).trim()}…`;
};

/**
 * Gera chips curtos de problemas atuais (sem IA): articulação/dor, fadiga,
 * dias sem treinar, treino esquecido e volume semanal baixo.
 */
export function detectarProblemasTreino({
  proximo = null,
  focoInfo = null,
  feedbacksRP = {},
  sessoes = [],
  memoriaFatos = [],
  prontidaoRecente = [],
  maxChips = 4,
} = {}) {
  const chips = [];
  const evitar = focoInfo?.evitar || [];
  const totalAbaixoMev = focoInfo?.totalAbaixoMev || 0;
  const diasSemTreinar = proximo?.diasSemTreinar ?? null;
  const esquecidas = proximo?.esquecidas || [];
  const temHistorico = (sessoes || []).length > 0;

  // 0) Prontidão do dia / pós-plantão / sono ruim / dor articular
  const recList = Array.isArray(prontidaoRecente) ? prontidaoRecente.filter(Boolean) : [];
  const temPlantao = recList.some((p) => p.plantao);
  const temSonoRuim = recList.some((p) => p.sono === 'ruim');
  const dorHoje = recList.find((p) => p.dor)?.dor || '';
  if (temPlantao || temSonoRuim) {
    chips.push({
      id: 'pront-recup',
      tipo: 'prontidao',
      tom: 'alerta',
      rotulo: temPlantao ? 'Pós-plantão: -1 série' : 'Sono curto: RIR conservador',
      texto: temPlantao ? 'Pós-plantão / sono curto: reduza 1 série por exercício' : 'Sono curto hoje: foque em técnica e RIR mais conservador',
      acao: 'personal',
    });
  }
  if (dorHoje) {
    chips.push({
      id: 'pront-dor',
      tipo: 'prontidao',
      tom: 'perigo',
      rotulo: encurtarRotulo(`Dor (${dorHoje}): use equiv.`, 28),
      texto: `Dor em ${dorHoje}: use Trocar por equivalente se incomodar`,
      acao: 'personal',
    });
  }

  // 1) Dor articular relatada no feedback RP
  const doresArt = Object.entries(feedbacksRP || {})
    .filter(([, fb]) => Number(fb?.dorArticular) >= 3);
  if (doresArt.length) {
    chips.push({
      id: 'dor-art',
      tipo: 'articulacao',
      tom: 'perigo',
      rotulo: doresArt.length === 1 ? 'Articulação sensível' : `${doresArt.length} alertas articulares`,
      acao: 'corpo',
    });
  }

  // 2) Músculos fadigados agora
  if (evitar.length === 1) {
    chips.push({
      id: `fad-${evitar[0].id}`,
      tipo: 'fadiga',
      tom: 'perigo',
      rotulo: `${evitar[0].curto} fadigado`,
      subId: evitar[0].id,
      acao: 'sub',
    });
  } else if (evitar.length >= 2) {
    chips.push({
      id: 'fad-multi',
      tipo: 'fadiga',
      tom: 'perigo',
      rotulo: `${evitar.length} músculos fadigados`,
      acao: 'corpo',
    });
  }

  // 3) Sequência de dias sem treinar
  if (diasSemTreinar !== null && diasSemTreinar >= 4) {
    chips.push({
      id: 'sem-treinar',
      tipo: 'pausa',
      tom: 'alerta',
      rotulo: `${diasSemTreinar}d sem treinar`,
      acao: 'historico',
    });
  }

  // 4) Volume baixo na semana (só se já treina ou tem histórico recente)
  if (temHistorico && totalAbaixoMev >= 3) {
    chips.push({
      id: 'vol-baixo',
      tipo: 'volume',
      tom: 'alerta',
      rotulo: `Volume baixo (${totalAbaixoMev})`,
      acao: 'corpo',
    });
  }

  // 5) Treino esquecido há >= 10 dias
  if (esquecidas.length) {
    const e = esquecidas[0];
    chips.push({
      id: `esq-${e.id}`,
      tipo: 'esquecido',
      tom: 'info',
      rotulo: encurtarRotulo(`${e.nome} há ${e.dias}d`, 26),
      acao: 'rotina',
      rotinaId: e.id,
    });
  }

  // 6) Dor muscular/esforço alto no último feedback RP
  if (!doresArt.length) {
    const fadRP = Object.entries(feedbacksRP || {})
      .filter(([, fb]) => Number(fb?.dorMuscular) >= 3 || Number(fb?.esforco) >= 3);
    if (fadRP.length) {
      chips.push({
        id: 'fad-rp',
        tipo: 'rp',
        tom: 'alerta',
        rotulo: 'Fadiga alta no RP',
        acao: 'corpo',
      });
    }
  }

  // 7) Fato durável com menção a dor/restrição na memória do personal (se houver espaço)
  if (chips.length < maxChips && Array.isArray(memoriaFatos)) {
    const fatoDor = memoriaFatos.find((f) => typeof f === 'string' && REGEX_DOR.test(f));
    if (fatoDor) {
      chips.push({
        id: 'mem-dor',
        tipo: 'memoria',
        tom: 'info',
        rotulo: encurtarRotulo(fatoDor.replace(/^[-•*]\s*/, ''), 28),
        acao: 'personal',
      });
    }
  }

  return chips.slice(0, maxChips);
}

const juntarNomes = (lista = []) => {
  const n = lista.filter(Boolean);
  if (!n.length) return '';
  if (n.length === 1) return n[0];
  if (n.length === 2) return `${n[0]} e ${n[1]}`;
  return `${n.slice(0, -1).join(', ')} e ${n.at(-1)}`;
};

/**
 * Recomendação curta do personal (2 a 3 linhas) por regras locais, sem IA.
 */
export function gerarRecomendacaoLocal({
  proximo = null,
  focoInfo = null,
  problemas = [],
  temSessoes = false,
} = {}) {
  const frases = [];
  const evitar = focoInfo?.evitar || [];
  const focar = (focoInfo?.focar || []).filter((s) => s.status !== 'fadigado');
  const focarBaixoVol = focar.filter((s) => s.deficit > 0);
  const diasSemTreinar = proximo?.diasSemTreinar ?? null;
  const esquecida = proximo?.esquecidas?.[0] || null;
  const temArticulacao = (problemas || []).some((p) => p.tipo === 'articulacao');
  const chipPront = (problemas || []).find((p) => p.tipo === 'prontidao');

  if (chipPront) {
    frases.push(chipPront.texto || chipPront.rotulo);
  }
  if (temArticulacao) {
    frases.push('Há alerta articular recente: aqueça bem e evite carga que piore o incômodo.');
  }

  if (evitar.length) {
    const nomes = juntarNomes(evitar.slice(0, 2).map((e) => e.curto));
    frases.push(`Evite repetir ${nomes} hoje — ainda em recuperação.`);
  }

  if (diasSemTreinar !== null && diasSemTreinar >= 4) {
    frases.push(`Já faz ${diasSemTreinar} dias desde o último treino; retome com técnica limpa e margem.`);
  }

  if (frases.length < 2 && focarBaixoVol.length) {
    const nomes = juntarNomes(focarBaixoVol.slice(0, 2).map((f) => f.curto));
    frases.push(`Bom dia para focar em ${nomes} (recuperados e abaixo da meta semanal).`);
  } else if (frases.length < 2 && esquecida && (!proximo?.rotina || esquecida.id !== proximo.rotina.id)) {
    frases.push(`O treino "${limparTextoCorrompido(esquecida.nome)}" não sai há ${esquecida.dias} dias.`);
  }

  if (!frases.length) {
    if (!temSessoes) {
      return proximo?.rotina
        ? `Tudo descansado para estrear. Comece por "${limparTextoCorrompido(proximo.rotina.nome)}" com cargas moderadas e foque na execução.`
        : 'Tudo descansado para começar. Crie um treino ou monte uma sugestão pelos seus equipamentos.';
    }
    const nomes = juntarNomes(focar.slice(0, 2).map((f) => f.curto));
    if (nomes) frases.push(`Músculos descansados hoje: bom foco em ${nomes}.`);
  }

  if (frases.length < 3 && proximo?.rotina && !frases.some((f) => f.includes(limparTextoCorrompido(proximo.rotina.nome)))) {
    frases.push(`Próximo da rotina: ${limparTextoCorrompido(proximo.rotina.nome)}.`);
  } else if (frases.length < 2 && !proximo?.rotina) {
    frases.push('Use "Montar treino" para gerar uma sessão pelos músculos descansados.');
  }

  return frases.slice(0, 3).join(' ');
}

/** Calcula tudo que o cartão "Treino de hoje" precisa em uma chamada pura. */
export function calcularTreinoHoje({
  rotinas = [],
  sessoes = [],
  estadoFadiga = {},
  prioridades = [],
  feedbacksRP = {},
  memoriaFatos = [],
  prontidaoRecente = [],
  equipamentos = [],
  catalogo = [],
  maxHalterKg = null,
  qtdHalteres = null,
  cicloPadraoS = MIN_MINUTOS_SERIE * 60,
  hoje = chaveData(),
  agoraMs = Date.now(),
} = {}) {
  const proximo = escolherProximoTreino(rotinas, sessoes, { hoje, agoraMs });
  const focoInfo = ranquearMusculosFoco(estadoFadiga, { limite: 3, prioridades, limiteEvitar: 3 });
  const problemas = detectarProblemasTreino({
    proximo,
    focoInfo,
    feedbacksRP,
    sessoes,
    memoriaFatos,
    prontidaoRecente,
    maxChips: 4,
  });
  const recomendacao = gerarRecomendacaoLocal({
    proximo,
    focoInfo,
    problemas,
    temSessoes: (sessoes || []).length > 0,
  });

  let sugestao = null;
  if (Array.isArray(catalogo) && catalogo.length && Array.isArray(equipamentos) && equipamentos.length) {
    const exercicios = gerarSugestaoTreino(sessoes, equipamentos, catalogo, {
      prioridades,
      rotinas,
      rotinaPreferida: proximo?.rotina || null,
      estadoFadiga,
      maxHalterKg,
      qtdHalteres,
      cicloPadraoS,
      agoraMs,
    });
    if (exercicios.length) {
      const est = estimarDuracaoTreino(exercicios, MIN_MINUTOS_SERIE);
      const baseNome = proximo?.rotina ? limparTextoCorrompido(proximo.rotina.nome) : '';
      sugestao = {
        nome: baseNome ? `${baseNome} (sugerido)` : 'Treino de hoje',
        baseRotinaId: proximo?.rotina?.id || null,
        baseRotinaNome: baseNome || null,
        exercicios,
        ...est,
      };
    }
  }

  const perguntaPersonal = proximo?.rotina
    ? `Hoje é dia de "${limparTextoCorrompido(proximo.rotina.nome)}". ${recomendacao} O que você recomenda ajustar?`
    : `${recomendacao} Monte uma sugestão curta para o treino de hoje.`;

  return {
    proximo,
    sugestao,
    foco: focoInfo.focar,
    evitar: focoInfo.evitar,
    totalAbaixoMev: focoInfo.totalAbaixoMev,
    problemas,
    recomendacao,
    perguntaPersonal,
    diasSemTreinar: proximo.diasSemTreinar,
    geradoEm: agoraMs,
  };
}

/** Assinatura leve para guardar o resultado em memória e recalcular só quando algo muda. */
export function assinaturaTreinoHoje({ rotinas = [], sessoes = [], prioridades = [], feedbacksRP = {}, memoriaFatos = [], prontidaoRecente = [], equipamentos = [], maxHalterKg = null, catalogoTam = 0, hoje = chaveData() } = {}) {
  const ultSes = sessoes?.[0];
  return [
    hoje,
    rotinas.length,
    rotinas.map((r) => `${r.id}:${r.nome || ''}`).join(','),
    sessoes.length,
    ultSes?.id || '',
    ultSes?.fimMs || ultSes?.inicioMs || '',
    (prioridades || []).join(','),
    Object.keys(feedbacksRP || {}).length,
    Object.values(feedbacksRP || {}).map((f) => `${f?.dorArticular || 0}${f?.dorMuscular || 0}${f?.esforco || 0}`).join(''),
    (memoriaFatos || []).length,
    (prontidaoRecente || []).map((p) => `${p?.plantao ? 1 : 0}${p?.sono || ''}${p?.dor || ''}`).join(','),
    (equipamentos || []).join(','),
    maxHalterKg ?? '',
    catalogoTam,
  ].join('|');
}
