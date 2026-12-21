// coach-memoria.js — dossiê longitudinal integrado (treino + dieta + corpo + despensa + memória)
// e funções puras para persistência de fatos e histórico dos especialistas IA. Sem imports de DOM.

import { SUBMUSCULO_POR_ID } from './exercicios.js';
import { calcular1RM, volumeSessao } from './treino.js';
import { totalDia, distribuicaoRefeicoes, REFEICOES_PADRAO } from './diary.js';
import { metaAguaEFSA, ultimosValoresExames, alertasExames } from './nutri-plus.js';
import { ehFeminino } from './utils.js';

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
 * Monta um dossiê compacto (~1,5–2 KB) juntando Treino + Dieta + Corpo + Despensa + Memória
 * para enviar ao Personal IA e ao Nutricionista IA com embasamento longitudinal.
 */
export function montarDossieIntegrado({
  perfil = null,
  metas = null,
  config = {},
  dias = [],
  aguas = [],
  pesos = [],
  despensa = [],
  sessoes = [],
  rotinas = [],
  fadiga = {},
  catalogo = [],
  memoriaLonga = [],
  exames = [],
  agoraMs = Date.now(),
} = {}) {
  const ha28 = agoraMs - 28 * 86400000;
  const ha14 = agoraMs - 14 * 86400000;
  const pesoInfo = resumirPesos(pesos, perfil?.peso);
  const pesoKg = pesoInfo.atualKg || Number(perfil?.peso) || 0;

  // --- Treino (28 dias) ---
  const ses28 = (sessoes || []).filter((s) => (s.fimMs || s.inicioMs || 0) >= ha28);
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

  // Séries 7d por grupo e status de fadiga
  const seriesGrupo = {};
  const fadigados = [];
  const negligenciados = [];
  for (const [id, info] of Object.entries(fadiga || {})) {
    const sub = SUBMUSCULO_POR_ID[id];
    const g = sub?.grupo || 'Outros';
    seriesGrupo[g] = r1((seriesGrupo[g] || 0) + (Number(info.series7d) || 0));
    if (info.status === 'fadigado') fadigados.push(`${sub?.curto || id} (${info.recuperacao}%)`);
    else if (info.negligenciado) negligenciados.push(`${sub?.curto || id} (${r1(info.series7d)}/${info.mev})`);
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

  const emCasa = (despensa || [])
    .map((x) => (Array.isArray(x) ? x[1] : x))
    .filter((i) => i && i.status === 'tem')
    .slice(0, 20)
    .map((i) => i.nome);

  const cfgTreino = config?.treino || {};
  const proj = config?.projeto || null;
  const refs = Array.isArray(config?.refeicoes) && config.refeicoes.length ? config.refeicoes : REFEICOES_PADRAO;
  const distRef = distribuicaoRefeicoes(refs, config?.distRef || {});
  const aguaMeta = metaAguaEFSA({ sexo: perfil?.sexo || 'M', pesoKg, calor: !!config?.agua?.calor });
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
  const fem = ehFeminino(perfil);
  const cicloAtual = fem ? ([...dias7].reverse().find((d) => d.prontidao?.ciclo)?.prontidao?.ciclo || null) : null;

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
      seriesSemanaPorGrupo: seriesGrupo,
      metasVolumeSemana: cfgTreino.metasVolume || null,
      fadigadosAgora: fadigados.slice(0, 6),
      abaixoDoMinimo: negligenciados.slice(0, 6),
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
    },
    exames: Object.keys(exCompacto).length ? { ultimos: exCompacto, alertas: exAlertas.map((a) => `${a.titulo}: ${a.valor} ${a.unidade} (${a.acao})`) } : null,
    prontidao7d: fem ? { diasPlantao, noitesSonoRuim, dores, cicloAtual } : { diasPlantao, noitesSonoRuim, dores },
    memoriaLonga: (Array.isArray(memoriaLonga) ? memoriaLonga : []).slice(-40),
  };
}
