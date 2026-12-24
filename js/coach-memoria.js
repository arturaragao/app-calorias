// coach-memoria.js — dossiê longitudinal integrado (treino + dieta + corpo + despensa + memória)
// e funções puras para persistência de fatos e histórico dos especialistas IA. Sem imports de DOM.

import { SUBMUSCULO_POR_ID, compativelComEquipamentos } from './exercicios.js';
import { calcular1RM, volumeSessao, calcularFadigaAoVivo, analisarConsistenciaExercicios, perfilCientificoExercicio, ordenarSessoes, contarSeriesPorGrupo } from './treino.js';
import { totalDia, distribuicaoRefeicoes, REFEICOES_PADRAO, diaTeveTreino } from './diary.js';
import { metaDoDia } from './goals.js';
import { metaAguaEFSA, ultimosValoresExames, alertasExames } from './nutri-plus.js';
import { lerClimaCacheHoje } from './clima.js';

const r0 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

/** Normaliza, deduplica e limita fatos duráveis que a IA aprende sobre o usuário. */
export function mesclarFatosMemoria(atuais = [], novos = [], limite = 40) {
  const mapa = new Map();
  const normKey = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  for (const lista of [atuais, novos]) {
    if (!Array.isArray(lista)) continue;
    for (const raw of lista) {
      const txt = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 180);
      if (txt.length < 4) continue;
      const k = normKey(txt);
      if (!mapa.has(k)) mapa.set(k, txt);
      else {
        // Mantém a versão mais recente (se vier de `novos`)
        mapa.delete(k);
        mapa.set(k, txt);
      }
    }
  }
  const todos = [...mapa.values()];
  return todos.length > limite ? todos.slice(todos.length - limite) : todos;
}

/** Adiciona mensagem ao histórico de conversa do especialista mantendo as `limite` mais recentes. */
export function adicionarMensagemHistorico(lista = [], msg = {}, limite = 20) {
  const base = Array.isArray(lista) ? lista : [];
  const item = {
    papel: msg.papel === 'usuario' ? 'usuario' : 'ia',
    texto: String(msg.texto || '').trim().slice(0, 4000),
    aprendizados: Array.isArray(msg.aprendizados) ? msg.aprendizados.map((x) => String(x || '').trim().slice(0, 280)).filter(Boolean).slice(0, 5) : [],
    treinoSugerido: msg.treinoSugerido && typeof msg.treinoSugerido === 'object' ? msg.treinoSugerido : null,
    ajusteTreino: msg.ajusteTreino && typeof msg.ajusteTreino === 'object' ? msg.ajusteTreino : null,
    planoSugerido: msg.planoSugerido && typeof msg.planoSugerido === 'object' ? msg.planoSugerido : null,
    em: Number(msg.em) || Date.now(),
  };
  if (!item.texto) return base;
  const out = [...base, item];
  return out.length > limite ? out.slice(out.length - limite) : out;
}

/** Resume o peso atual e variação recente (14 d) a partir do histórico de pesagens. */
function resumirPesos(pesos = [], pesoPerfil = null) {
  const pts = [];
  for (const row of pesos || []) {
    const data = Array.isArray(row) ? row[0] : row?.data;
    const val = Array.isArray(row) ? row[1] : row;
    const kg = Array.isArray(val) ? Number(val.at(-1)?.kg) : Number(val?.kg);
    if (data && Number.isFinite(kg) && kg > 0) pts.push({ data, kg });
  }
  pts.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  const atual = pts.at(-1)?.kg ?? (Number(pesoPerfil) > 0 ? Number(pesoPerfil) : null);
  const ant14 = pts.length >= 2 ? pts[Math.max(0, pts.length - Math.min(pts.length, 14))].kg : null;
  return {
    atualKg: r1(atual),
    variacaoRecenteKg: atual != null && ant14 != null ? r1(atual - ant14) : null,
    amostras: pts.length,
  };
}

/**
 * Monta lista compacta de TODOS os exercícios compatíveis com os equipamentos do usuário para o Personal IA,
 * indicando evidência científica de hipertrofia (S = Tier S) e coordenação/corpo inteiro (C).
 */
export function resumirCatalogoPersonal(catalogo = [], equipamentosUsuario = [], equipOpts = {}) {
  const compat = (catalogo || []).filter((e) => e && !e.extra && compativelComEquipamentos(e, equipamentosUsuario, equipOpts));
  return compat.map((e) => {
    const p = perfilCientificoExercicio(e);
    const flags = [];
    if (p.evidenciaHipertrofia === 3) flags.push('S');
    if (p.coordenacao === 3) flags.push('C');
    return flags.length ? `${e.id}(${flags.join(',')})` : e.id;
  });
}

/**
 * Monta um dossiê compacto (~2–2,5 KB) juntando Treino + Fadiga ao vivo + Consistência + Dieta + Corpo + Despensa + Memória
 * para enviar ao Personal IA e ao Nutricionista IA com embasamento longitudinal.
 */
export function montarDossieIntegrado({
  perfil = null,
  metas = null,
  config = {},
  dias = [],
  diarioHoje = null,
  aguas = [],
  pesos = [],
  despensa = [],
  sessoes = [],
  sessaoAtiva = null,
  rotinas = [],
  fadiga = {},
  catalogo = [],
  memoriaLonga = [],
  exames = [],
  avaliacoes = [],
  saudeResumo = null,
  agoraMs = Date.now(),
} = {}) {
  const ha28 = agoraMs - 28 * 86400000;
  const ha14 = agoraMs - 14 * 86400000;
  const pesoInfo = resumirPesos(pesos, perfil?.peso);
  const pesoKg = pesoInfo.atualKg || Number(perfil?.peso) || 0;

  // --- Treino (28–56 dias) + Fadiga ao vivo + Consistência ---
  const fadigaEfetiva = (fadiga && Object.keys(fadiga).length)
    ? fadiga
    : calcularFadigaAoVivo(sessoes, sessaoAtiva, agoraMs, catalogo.length ? catalogo : undefined);
  const sesOrdenadas = ordenarSessoes(sessoes || []);
  const ses28 = sesOrdenadas.filter((s) => (s.fimMs || s.inicioMs || 0) >= ha28);
  const volSemanal = Math.round(ses28.reduce((acc, s) => acc + volumeSessao(s).volumeKg, 0) / 4);
  const melhores1RM = new Map();
  for (const s of ses28) {
    for (const ex of s.exercicios || []) {
      const def = (catalogo || []).find((c) => c.id === ex.id);
      const nome = def?.nome || ex.nome || ex.id;
      for (const ser of ex.series || []) {
        if (!ser.feita || ser.tipo === 'aquec') continue;
        const rm = calcular1RM(ser.kg, ser.reps);
        if (rm > (melhores1RM.get(nome) || 0)) melhores1RM.set(nome, rm);
      }
    }
  }
  const topPRs = [...melhores1RM.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([ex, rm]) => ({ exercicio: ex, rm1EstKg: r1(rm) }));

  const ultimos5Treinos = sesOrdenadas.slice(0, 5).map((s) => ({
    data: s.data || null,
    nome: s.nome || 'Treino',
    exercicios: (s.exercicios || []).slice(0, 8).map((ex) => {
      const feitas = (ex.series || []).filter((sr) => sr.tipo !== 'aquec' && sr.feita !== false);
      const maxKg = feitas.reduce((m, sr) => Math.max(m, Number(sr.kg) || 0), 0);
      return `${ex.id}:${feitas.length}x${maxKg > 0 ? `${r1(maxKg)}kg` : 'pc'}`;
    }),
  }));

  const consistencia = analisarConsistenciaExercicios(sessoes, catalogo.length ? catalogo : undefined, agoraMs);

  const ha7d = agoraMs - 7 * 86400000;
  const sessoes7d = sesOrdenadas.filter((s) => (s.fimMs || s.inicioMs || 0) >= ha7d);
  const sesAtivaValida = sessaoAtiva?.exercicios?.length && !(sessaoAtiva.id && sesOrdenadas.some((s) => s?.id === sessaoAtiva.id))
    ? sessaoAtiva : null;
  // Contagem científica real por grande grupo (sem somar sub-regiões do mesmo grupo)
  const seriesGrupo = contarSeriesPorGrupo(
    sesAtivaValida ? [...sessoes7d, sesAtivaValida] : sessoes7d,
    catalogo.length ? catalogo : undefined,
  );
  const fadigados = [];
  const emRecuperacao = [];
  const negligenciados = [];
  const trabalhadosHoje = [];
  for (const [id, info] of Object.entries(fadigaEfetiva || {})) {
    const sub = SUBMUSCULO_POR_ID[id];
    const nomeC = sub?.curto || id;
    if (info.status === 'fadigado') {
      fadigados.push(`${nomeC} (fadiga ${info.fadiga}%, ~${info.horasAteRecuperar || 0}h)`);
    } else if (info.status === 'recuperando') {
      emRecuperacao.push(`${nomeC} (fadiga ${info.fadiga}%)`);
    } else if (info.negligenciado) {
      negligenciados.push(`${nomeC} (${r1(info.series7d)}/${info.mev})`);
    }
    if ((Number(info.seriesSessao) || 0) > 0) {
      trabalhadosHoje.push(`${nomeC} (${r1(info.seriesSessao)} sér., fadiga ${info.fadiga}%)`);
    }
  }

  // --- Dieta (14 dias) ---
  const dias14 = (dias || [])
    .map((x) => (Array.isArray(x) ? x[1] : x))
    .filter((d) => d && d.data && Date.parse(d.data + 'T12:00:00Z') >= ha14);
  const totais = dias14.map((d) => totalDia(d)).filter((t) => t.kcal > 0);
  const nD = totais.length;
  const media = (k) => (nD ? totais.reduce((s, t) => s + (Number(t[k]) || 0), 0) / nD : null);

  const aguas14 = (aguas || [])
    .map((x) => (Array.isArray(x) ? { data: x[0], v: x[1] } : { data: x?.data, v: x }))
    .filter((a) => a.data && Date.parse(a.data + 'T12:00:00Z') >= ha14)
    .map((a) => (a.v?.itens || []).reduce((s, it) => s + (Number(it.ml) || 0), 0))
    .filter((ml) => ml > 0);
  const mediaAguaMl = aguas14.length ? Math.round(aguas14.reduce((s, x) => s + x, 0) / aguas14.length) : null;

  const protMedia = media('prot');
  const fibraMedia = media('fibra');
  const sodioMedia = media('sodio_mg');
  const potassioMedia = media('potassio_mg');
  const kcalMedia = media('kcal');

  const despLista = (despensa || []).map((x) => (Array.isArray(x) ? x[1] : x)).filter(Boolean);
  const emCasa = despLista.filter((i) => i.status === 'tem').slice(0, 25).map((i) => i.nome);
  const despensaFaltando = despLista
    .filter((i) => i.status === 'acabando' || i.status === 'acabou')
    .slice(0, 15)
    .map((i) => i.nome);

  const rotinasDetalhes = (rotinas || []).slice(0, 6).map((r) => ({
    id: r.id,
    nome: r.nome,
    exercicios: (r.exercicios || []).slice(0, 10).map((e) => `${e.id}:${e.series || 3}x${e.faixaReps?.[0] || 8}-${e.faixaReps?.[1] || 12}`),
  }));

  const avalOrdenadas = (avaliacoes || [])
    .map((x) => (Array.isArray(x) ? x[1] : x))
    .filter((a) => a && (a.resumo || a.prioridadesMusculares?.length))
    .sort((a, b) => (String(b.data || '') > String(a.data || '') ? 1 : -1));
  const ultAval = avalOrdenadas[0] || null;
  const ultimaAvaliacaoCorporal = ultAval ? {
    data: ultAval.data || null,
    resumo: String(ultAval.resumo || '').slice(0, 220),
    prioridades: (ultAval.prioridadesMusculares || []).slice(0, 4).map((id) => SUBMUSCULO_POR_ID[id]?.curto || id),
  } : null;

  const hojeResumo = (() => {
    if (!diarioHoje?.refeicoes) return null;
    const t = totalDia(diarioHoje);
    const metaHoje = metas && diarioHoje.data
      ? metaDoDia(metas, diarioHoje.data, pesoKg, { treino: diaTeveTreino(diarioHoje, diarioHoje.data, sesOrdenadas) })
      : null;
    const metaK = Number(metaHoje?.kcal || metas?.base?.kcal) || 0;
    const preenchidas = [];
    const vazias = [];
    for (const r of (Array.isArray(config?.refeicoes) && config.refeicoes.length ? config.refeicoes : REFEICOES_PADRAO)) {
      const itensR = (diarioHoje.refeicoes[r.id] || []).filter((i) => !i.planejado);
      if (itensR.length) preenchidas.push(`${r.id} (${r.nome}: ${itensR.length} itens)`);
      else vazias.push(`${r.id} (${r.nome})`);
    }
    return {
      data: diarioHoje.data || null,
      consumido: { kcal: r0(t.kcal), prot: r0(t.prot), carb: r0(t.carb), gord: r0(t.gord), fibra: r1(t.fibra) },
      metaKcalHoje: metaK > 0 ? r0(metaK) : null,
      restanteKcal: metaK > 0 ? r0(metaK - t.kcal) : null,
      refeicoesPreenchidas: preenchidas,
      refeicoesVazias: vazias,
    };
  })();

  const cfgTreino = config?.treino || {};
  const proj = config?.projeto || null;
  const refs = Array.isArray(config?.refeicoes) && config.refeicoes.length ? config.refeicoes : REFEICOES_PADRAO;
  const distRef = distribuicaoRefeicoes(refs, config?.distRef || {});
  const climaAguaHoje = config?.agua?.climaAuto !== false ? lerClimaCacheHoje() : null;
  const aguaMeta = metaAguaEFSA({ sexo: perfil?.sexo || 'M', pesoKg, calor: !!config?.agua?.calor, clima: climaAguaHoje });
  const exUltimos = ultimosValoresExames(exames, perfil?.sexo || 'M');
  const exAlertas = alertasExames(exames, perfil?.sexo || 'M');
  const exCompacto = Object.fromEntries(
    Object.values(exUltimos).map((x) => [x.id, { valor: x.valor, unidade: x.unidade, status: x.status, data: x.data }]),
  );

  const ha7 = agoraMs - 7 * 86400000;
  const dias7 = (dias || [])
    .map((x) => (Array.isArray(x) ? x[1] : x))
    .filter((d) => d && d.data && Date.parse(d.data + 'T12:00:00Z') >= ha7)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  const diasPlantao = dias7.filter((d) => d.prontidao?.plantao || d.tags?.includes('plantao')).length;
  const noitesSonoRuim = dias7.filter((d) => d.prontidao?.sono === 'ruim' || d.tags?.includes('sono')).length;
  const dores = [...new Set(dias7.map((d) => d.prontidao?.dor).filter(Boolean))];
  const cicloAtual = [...dias7].reverse().find((d) => d.prontidao?.ciclo)?.prontidao?.ciclo || null;

  return {
    perfil: {
      sexo: perfil?.sexo || null,
      alturaCm: perfil?.altura || null,
      objetivo: proj?.fase || perfil?.objetivo || null,
      pesoKg: pesoInfo.atualKg,
      variacao14dKg: pesoInfo.variacaoRecenteKg,
      prioridadesMusculares: (proj?.prioridades || []).slice(0, 12).map((id) => SUBMUSCULO_POR_ID[id]?.curto || id),
    },
    equipamentos: {
      modalidade: cfgTreino.modalidade || 'academia_casa',
      lista: (config?.equipamentosCasa || []).slice(0, 12),
      barraKg: cfgTreino.barraKg || 20,
      maxHalterKg: cfgTreino.maxHalterKg || 24,
    },
    treino28d: {
      sessoesTotal: ses28.length,
      mediaPorSemana: r1(ses28.length / 4),
      volumeMedioSemanalKg: volSemanal,
      rotinasAtuais: (rotinas || []).slice(0, 6).map((r) => r.nome),
      rotinasDetalhes,
      ...(ultimaAvaliacaoCorporal ? { ultimaAvaliacaoCorporal } : {}),
      seriesSemanaPorGrupo: seriesGrupo,
      metasVolumeSemana: cfgTreino.metasVolume || null,
      fadigadosAgora: fadigados.slice(0, 8),
      emRecuperacaoAgora: emRecuperacao.slice(0, 8),
      abaixoDoMinimo: negligenciados.slice(0, 8),
      ultimos5Treinos,
      consistenciaExercicios: {
        emProgressaoManter: consistencia.emProgressao.slice(0, 8).map((x) => `${x.id} (${x.semanasAtivas}sem, ${x.execucoes}x${x.melhor1RM > 0 ? `, 1RM~${x.melhor1RM}kg` : ''})`),
        prontosParaVariar: consistencia.prontosParaVariar.slice(0, 5).map((x) => `${x.id} (${x.motivo})`),
        feitosUltimas48h: consistencia.recentes48h.slice(0, 10),
      },
      ...(trabalhadosHoje.length ? { treinoEmAndamentoAgora: { nome: sessaoAtiva?.nome || 'Treino ativo', musculosTrabalhados: trabalhadosHoje.slice(0, 8) } } : {}),
      topPRs,
      mesocicloAtivo: cfgTreino.mesociclo ? { nome: cfgTreino.mesociclo.nome, semanasAcumulo: cfgTreino.mesociclo.semanasAcumulo } : null,
      feedbacksRP: Object.keys(cfgTreino.feedbacksRP || {}).slice(0, 8).map((id) => ({ id, acao: cfgTreino.feedbacksRP[id]?.acao })),
    },
    dieta14d: {
      diasRegistrados: nD,
      mediaKcal: r0(kcalMedia),
      metaKcal: r0(metas?.base?.kcal),
      mediaProtG: r0(protMedia),
      protPorKg: pesoKg > 0 && protMedia != null ? r1(protMedia / pesoKg) : null,
      mediaCarbG: r0(media('carb')),
      mediaGordG: r0(media('gord')),
      mediaFibraG: r1(fibraMedia),
      mediaSodioMg: r0(sodioMedia),
      razaoKNa: potassioMedia > 0 && sodioMedia > 0 ? r1(potassioMedia / sodioMedia) : null,
      mediaAguaMl,
      aguaMetaEfsaMl: aguaMeta.metaBebidaMl,
      distribuicaoRefeicoesPct: Object.fromEntries(Object.entries(distRef).map(([k, v]) => [k, Math.round(v * 100)])),
      despensaEmCasa: emCasa,
      ...(despensaFaltando.length ? { despensaFaltando } : {}),
      ...(hojeResumo ? { hoje: hojeResumo } : {}),
      ...(saudeResumo ? { saude7d: saudeResumo } : {}),
    },
    exames: Object.keys(exCompacto).length ? { ultimos: exCompacto, alertas: exAlertas.map((a) => `${a.titulo}: ${a.valor} ${a.unidade} (${a.acao})`) } : null,
    prontidao7d: { diasPlantao, noitesSonoRuim, dores, cicloAtual },
    memoriaLonga: (Array.isArray(memoriaLonga) ? memoriaLonga : []).slice(-40),
  };
}
