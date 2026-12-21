// consulta.js — consultas periódicas automáticas do Nutricionista IA e Personal IA (a cada 3–4 dias, ajustável),
// isoladas por conta em kv/iaConsultas:<contaId> (sincronizam pelo Worker sem mudar o esquema do IndexedDB).
// Também centraliza a montagem do dossiê completo a partir do banco local. Sem imports de DOM.

import {
  obterContaId, lerMemoriaConta, salvarMemoriaConta, registrarCombinadoMemoria, montarDossieIntegrado,
} from './coach-memoria.js';
import { detectarMotoresIA, rotuloMotor } from './ia-motor.js';
import { consultarPeriodicaIA } from './ia.js';
import { montarCatalogo } from './exercicios.js';
import { ordenarSessoes, calcularFadigaSubmusculos } from './treino.js';
import { diasEntre } from './progress.js';
import { chaveData, uid } from './utils.js';

export const PREFIXO_CONSULTAS_CONTA = 'iaConsultas:';
export const INTERVALO_CONSULTA_PADRAO = 3; // padrão 3 dias (ajustável 2–14, ex.: 3 ou 4 dias)
export const INTERVALOS_CONSULTA_OPCOES = [3, 4, 5, 7];

export function chaveConsultasConta(contaId = 'local') {
  const cid = obterContaId({ contaId });
  return `${PREFIXO_CONSULTAS_CONTA}${cid}`;
}

export function limitarIntervaloDias(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v) || v < 2) return INTERVALO_CONSULTA_PADRAO;
  return Math.min(14, Math.max(2, v));
}

function papelVazio() {
  return {
    pendente: false,
    ultimaGeradaEm: 0,
    ultimaData: '',
    ultimaTentativaEm: 0,
    historico: [],
  };
}

export function estadoConsultasVazio(contaId = 'local') {
  return {
    contaId: obterContaId({ contaId }),
    intervaloDias: INTERVALO_CONSULTA_PADRAO,
    ativo: true,
    atualizadoEm: 0,
    nutricionista: papelVazio(),
    personal: papelVazio(),
  };
}

export function normalizarConsultaIA(o, { papel = 'nutricionista', motorUsado = '', motorRotulo = '', data = chaveData(), em = Date.now() } = {}) {
  const limparLista = (arr) => (Array.isArray(arr) ? arr : [])
    .map((x) => String(x || '').trim().slice(0, 220))
    .filter(Boolean)
    .slice(0, 4);
  const foiBem = limparLista(o?.foi_bem ?? o?.foiBem);
  const corrigir = limparLista(o?.corrigir);
  const foco = String(o?.foco || '').trim().slice(0, 280);
  const porque = String(o?.porque || '').trim().slice(0, 280);
  const resumoCombinado = String(o?.resumo_combinado ?? o?.resumoCombinado ?? foco).trim().slice(0, 260);
  if (!foiBem.length && !corrigir.length && !foco) return null;
  return {
    id: String(o?.id || uid()).slice(0, 40),
    papel: papel === 'personal' ? 'personal' : 'nutricionista',
    data: /^\d{4}-\d{2}-\d{2}$/.test(String(o?.data || data)) ? String(o?.data || data) : chaveData(),
    em: Number(o?.em) || Number(em) || Date.now(),
    motor: String(o?.motor || motorUsado || '').slice(0, 40),
    motorRotulo: String(o?.motorRotulo || motorRotulo || (motorUsado ? rotuloMotor(motorUsado) : 'IA')).slice(0, 60),
    foiBem,
    corrigir,
    foco,
    porque,
    resumoCombinado,
  };
}

function normalizarBlocoPapel(raw, papel) {
  if (!raw || typeof raw !== 'object') return papelVazio();
  const hist = (Array.isArray(raw.historico) ? raw.historico : [])
    .map((item) => normalizarConsultaIA(item, { papel, data: item?.data, em: item?.em, motorUsado: item?.motor, motorRotulo: item?.motorRotulo }))
    .filter(Boolean)
    .slice(0, 20);
  return {
    pendente: !!raw.pendente,
    ultimaGeradaEm: Number(raw.ultimaGeradaEm) || (hist[0]?.em || 0),
    ultimaData: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.ultimaData || '')) ? String(raw.ultimaData) : (hist[0]?.data || ''),
    ultimaTentativaEm: Number(raw.ultimaTentativaEm) || 0,
    historico: hist,
  };
}

export function normalizarEstadoConsultas(raw, contaId = 'local') {
  const cid = obterContaId({ contaId });
  if (!raw || typeof raw !== 'object') return estadoConsultasVazio(cid);
  if (raw.contaId && obterContaId({ contaId: raw.contaId }) !== cid) {
    return estadoConsultasVazio(cid);
  }
  return {
    contaId: cid,
    intervaloDias: limitarIntervaloDias(raw.intervaloDias ?? INTERVALO_CONSULTA_PADRAO),
    ativo: raw.ativo !== false,
    atualizadoEm: Number(raw.atualizadoEm) || 0,
    nutricionista: normalizarBlocoPapel(raw.nutricionista, 'nutricionista'),
    personal: normalizarBlocoPapel(raw.personal, 'personal'),
  };
}

export async function lerConsultasConta(store, contaId = 'local') {
  const cid = obterContaId({ contaId });
  const salvo = store?.get ? await store.get('kv', chaveConsultasConta(cid)).catch(() => null) : null;
  return normalizarEstadoConsultas(salvo, cid);
}

export async function salvarConsultasConta(store, contaId = 'local', estado = {}) {
  const cid = obterContaId({ contaId });
  const limpo = { ...normalizarEstadoConsultas(estado, cid), contaId: cid, atualizadoEm: Date.now() };
  if (store?.put) await store.put('kv', chaveConsultasConta(cid), limpo);
  return limpo;
}

export async function atualizarConfigConsultas(store, contaId = 'local', { intervaloDias, ativo } = {}) {
  const atual = await lerConsultasConta(store, contaId);
  if (intervaloDias !== undefined) atual.intervaloDias = limitarIntervaloDias(intervaloDias);
  if (ativo !== undefined) atual.ativo = !!ativo;
  return salvarConsultasConta(store, contaId, atual);
}

/**
 * Regra pura da consulta periódica (a cada 3–4 dias, ajustável):
 * - Desativada → nunca devida.
 * - Pendente (tentativa anterior sem motor disponível) → devida na próxima abertura.
 * - Nunca gerada → devida.
 * - Passaram >= `intervaloDias` dias desde `ultimaData` (ou `ultimaGeradaEm`) → devida.
 */
export function consultaDevida(blocoPapel = {}, { intervaloDias = INTERVALO_CONSULTA_PADRAO, ativo = true, hoje = chaveData(), agoraMs = Date.now() } = {}) {
  const interv = limitarIntervaloDias(intervaloDias);
  if (!ativo) return { devida: false, motivo: 'desativada', diasPassados: 0, faltamDias: interv };
  if (blocoPapel?.pendente) return { devida: true, motivo: 'pendente', diasPassados: interv, faltamDias: 0 };
  if (!blocoPapel?.ultimaData && !(blocoPapel?.ultimaGeradaEm > 0)) {
    return { devida: true, motivo: 'primeira', diasPassados: interv, faltamDias: 0 };
  }
  let diasPassados = 0;
  if (blocoPapel.ultimaData && /^\d{4}-\d{2}-\d{2}$/.test(blocoPapel.ultimaData)) {
    diasPassados = Math.max(0, diasEntre(blocoPapel.ultimaData, hoje));
  } else {
    diasPassados = Math.max(0, Math.floor((agoraMs - blocoPapel.ultimaGeradaEm) / 86400000));
  }
  const faltamDias = Math.max(0, interv - diasPassados);
  return {
    devida: diasPassados >= interv,
    motivo: diasPassados >= interv ? 'intervalo' : 'recente',
    diasPassados,
    faltamDias,
  };
}

/** Monta o dossiê completo e isolado por conta lendo todas as stores relevantes do banco local. */
export async function montarDossieCompletoDoBanco({
  db,
  estado,
  pesoAtualFn = null,
  catExtra = null,
  contaId = 'local',
  consultas = null,
  foodById = null,
  agoraMs = Date.now(),
} = {}) {
  const cid = obterContaId({ contaId });
  const [
    diaryRows, waterRows, weightRows, pantryRows, workoutRows, routineRows,
    skinfoldRows, circRows, pAtual, exames, memoriaConta, consultasAtuais,
  ] = await Promise.all([
    db.getAll('diary').catch(() => []),
    db.getAll('water').catch(() => []),
    db.getAll('weights').catch(() => []),
    db.getAll('pantry').catch(() => []),
    db.getAll('workouts').catch(() => []),
    db.getAll('routines').catch(() => []),
    db.getAll('skinfolds').catch(() => []),
    db.getAll('circumferences').catch(() => []),
    pesoAtualFn ? pesoAtualFn().catch(() => 0) : Promise.resolve(0),
    db.get('kv', 'exames').catch(() => []),
    lerMemoriaConta(db, cid, estado?.config),
    consultas ? Promise.resolve(consultas) : lerConsultasConta(db, cid),
  ]);
  const cat = catExtra || montarCatalogo(estado?.config?.treino?.exerciciosCustom);
  const sessoes = ordenarSessoes(workoutRows.map(([, v]) => v).filter(Boolean));
  const rotinas = routineRows.map(([, v]) => v).filter(Boolean);
  const fadiga = calcularFadigaSubmusculos(sessoes, agoraMs, cat);
  const perfil = estado?.perfil ? { ...estado.perfil, peso: pAtual || estado.perfil.peso } : null;

  const dossie = montarDossieIntegrado({
    contaId: cid,
    perfil,
    metas: estado?.metas || null,
    config: estado?.config || {},
    dias: diaryRows,
    aguas: waterRows,
    pesos: weightRows,
    despensa: pantryRows,
    sessoes,
    rotinas,
    fadiga,
    catalogo: cat,
    dobras: skinfoldRows,
    medidas: circRows,
    memoriaConta,
    consultas: consultasAtuais,
    exames: Array.isArray(exames) ? exames : [],
    foodById,
    agoraMs,
  });
  return {
    dossie,
    memoria: memoriaConta,
    consultas: consultasAtuais,
    cat,
    nTreinos: sessoes.length,
    nDias: diaryRows.length,
  };
}

/**
 * Gera uma consulta periódica (nutricionista ou personal) usando a prioridade automática de motores.
 * - Se nenhum motor automático responder, grava `pendente: true` para tentar na próxima abertura.
 * - Se responder, grava no histórico da conta e registra o resumo/combinado na memória da conta.
 */
export async function gerarConsultaPeriodica({
  store,
  contaId = 'local',
  papel = 'nutricionista',
  dossie = {},
  memoria = null,
  disponibilidade = null,
  motorEscolhido = null,
  modeloPonte = 'rapido',
  consultarFn = consultarPeriodicaIA,
  detectarFn = detectarMotoresIA,
  hoje = chaveData(),
  agoraMs = Date.now(),
} = {}) {
  const cid = obterContaId({ contaId });
  const p = papel === 'personal' ? 'personal' : 'nutricionista';
  const atual = await lerConsultasConta(store, cid);
  const disp = disponibilidade || await detectarFn();
  const escolhido = motorEscolhido || disp.selecionado;

  // Se o único motor disponível for o manual (gemini-app), marca pendente e tenta na próxima abertura.
  const temAutomatico = (disp.lista || []).some((m) => m.automatico && m.disponivel);
  if (!temAutomatico) {
    atual[p] = { ...atual[p], pendente: true, ultimaTentativaEm: agoraMs };
    const salvo = await salvarConsultasConta(store, cid, atual);
    return { ok: false, pendente: true, motivo: 'sem_motor_disponivel', estado: salvo, consulta: null };
  }

  const exec = await consultarFn({
    papel: p,
    dossie,
    motorEscolhido: escolhido === 'gemini-app' ? 'ponte-agy' : escolhido,
    modeloPonte,
    disponibilidade: disp,
  });

  if (!exec?.ok || !exec?.dados) {
    atual[p] = { ...atual[p], pendente: true, ultimaTentativaEm: agoraMs };
    const salvo = await salvarConsultasConta(store, cid, atual);
    return { ok: false, pendente: true, motivo: 'falha_motores', erros: exec?.erros || [], estado: salvo, consulta: null };
  }

  const consulta = normalizarConsultaIA(exec.dados, {
    papel: p,
    motorUsado: exec.motorUsado,
    motorRotulo: exec.rotuloUsado || rotuloMotor(exec.motorUsado, modeloPonte),
    data: hoje,
    em: agoraMs,
  });

  if (!consulta) {
    atual[p] = { ...atual[p], pendente: true, ultimaTentativaEm: agoraMs };
    const salvo = await salvarConsultasConta(store, cid, atual);
    return { ok: false, pendente: true, motivo: 'resposta_vazia', estado: salvo, consulta: null };
  }

  const histNovo = [consulta, ...(atual[p].historico || []).filter((x) => x.id !== consulta.id)].slice(0, 20);
  atual[p] = {
    pendente: false,
    ultimaGeradaEm: agoraMs,
    ultimaData: hoje,
    ultimaTentativaEm: agoraMs,
    historico: histNovo,
  };
  const estadoSalvo = await salvarConsultasConta(store, cid, atual);

  // Salva o resumo/combinado da consulta na memória separada por conta
  if (consulta.resumoCombinado) {
    const memBase = memoria || await lerMemoriaConta(store, cid);
    const memAtualizada = registrarCombinadoMemoria(memBase, p, {
      resumo: consulta.resumoCombinado,
      data: hoje,
      origem: 'consulta',
      motor: consulta.motor,
      em: agoraMs,
    });
    await salvarMemoriaConta(store, cid, memAtualizada);
  }

  return {
    ok: true,
    pendente: false,
    consulta,
    estado: estadoSalvo,
    motorUsado: exec.motorUsado,
    fallback: !!exec.fallback,
    avisoFallback: exec.avisoFallback || '',
  };
}

let verificacaoEmCurso = null;

/**
 * Roda na abertura do app (em segundo plano, sem travar a tela):
 * verifica se a consulta do nutricionista e/ou do personal está devida (3–4 dias ou pendente),
 * gera usando a ordem de prioridade e avisa a interface via evento `dieta-consulta-pronta`.
 */
export async function verificarConsultasNaAbertura({
  db,
  estado,
  pesoAtualFn = null,
  contaId = 'local',
  detectarFn = detectarMotoresIA,
  consultarFn = consultarPeriodicaIA,
  hoje = chaveData(),
  agoraMs = Date.now(),
} = {}) {
  if (!estado?.perfil) return { verificadas: false, motivo: 'sem_perfil' };
  if (verificacaoEmCurso) return verificacaoEmCurso;
  verificacaoEmCurso = (async () => {
    const cid = obterContaId({ contaId });
    const atual = await lerConsultasConta(db, cid);
    if (!atual.ativo) return { verificadas: false, motivo: 'desativada' };

    const devNutri = consultaDevida(atual.nutricionista, { intervaloDias: atual.intervaloDias, ativo: atual.ativo, hoje, agoraMs });
    const devPers = consultaDevida(atual.personal, { intervaloDias: atual.intervaloDias, ativo: atual.ativo, hoje, agoraMs });
    if (!devNutri.devida && !devPers.devida) {
      return { verificadas: true, geradas: [], pendentes: [] };
    }

    const [disp, ctx] = await Promise.all([
      detectarFn(),
      montarDossieCompletoDoBanco({ db, estado, pesoAtualFn, contaId: cid, consultas: atual, agoraMs }),
    ]);

    const geradas = [];
    const pendentes = [];
    for (const [papel, dev] of [['nutricionista', devNutri], ['personal', devPers]]) {
      if (!dev.devida) continue;
      const r = await gerarConsultaPeriodica({
        store: db,
        contaId: cid,
        papel,
        dossie: ctx.dossie,
        memoria: ctx.memoria,
        disponibilidade: disp,
        consultarFn,
        detectarFn,
        hoje,
        agoraMs,
      });
      if (r.ok) {
        geradas.push(papel);
        try {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('dieta-consulta-pronta', { detail: { papel, consulta: r.consulta } }));
          }
        } catch {}
      } else if (r.pendente) {
        pendentes.push(papel);
      }
    }
    return { verificadas: true, geradas, pendentes };
  })().finally(() => { verificacaoEmCurso = null; });
  return verificacaoEmCurso;
}
