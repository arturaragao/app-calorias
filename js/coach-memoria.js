// coach-memoria.js — dossiê estruturado em camadas por conta, memória separada por conta,
// compactação por tamanho de motor e exportação em Markdown (1 arquivo por área). Sem imports de DOM.

import { SUBMUSCULO_POR_ID } from './exercicios.js';
import { calcular1RM, volumeSessao, contarSeriesPorGrupo, ordenarSessoes } from './treino.js';
import { escolherProximoTreino, ranquearMusculosFoco } from './treino-hoje.js';
import { totalDia, totalRefeicao, distribuicaoRefeicoes, REFEICOES_PADRAO, diaTeveTreino } from './diary.js';
import { metaDoDia } from './goals.js';
import { tendenciaPeso, ritmoSemanal, tdeeAdaptativo, aderencia } from './progress.js';
import { qualidadeDia } from './nutricao.js';
import { MICROS, refMicro, somarMicros } from './micros.js';
import { metaAguaEFSA, ultimosValoresExames, alertasExames, plantasDaSemana } from './nutri-plus.js';
import { diferencas, CIRC_PADRAO, PROTOCOLOS } from './body.js';
import { chaveData, somarDias, idadeEm, uid } from './utils.js';

const r0 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

export const PREFIXO_MEMORIA_CONTA = 'iaMemoria:';

/** Identificador estável da conta logada (hash SHA-256 da sessão, nunca e-mail em texto puro). */
export function obterContaId(sessao = null) {
  const h = String(sessao?.hash || sessao?.contaId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return h ? h.slice(0, 64) : 'local';
}

/** Chave no store `kv` para a memória da conta (sincroniza automaticamente no Worker por conta). */
export function chaveMemoriaConta(contaId = 'local') {
  const id = String(contaId || 'local').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64) || 'local';
  return `${PREFIXO_MEMORIA_CONTA}${id}`;
}

/** Verdadeiro quando o perfil é explicitamente masculino (remove ciclo e referências femininas). */
export function ehMasculino(perfil = null) {
  return String(perfil?.sexo || '').trim().toUpperCase() === 'M';
}

/** Normaliza, deduplica e limita fatos duráveis que a IA aprende sobre o usuário. */
export function mesclarFatosMemoria(atuais = [], novos = [], limite = 50) {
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
    motorUsado: msg.motorUsado ? String(msg.motorUsado).slice(0, 40) : '',
    em: Number(msg.em) || Date.now(),
  };
  if (!item.texto) return base;
  const out = [...base, item];
  return out.length > limite ? out.slice(out.length - limite) : out;
}

/** Estrutura limpa e isolada de memória para uma conta. */
export function memoriaVaziaConta(contaId = 'local') {
  return {
    contaId: obterContaId({ contaId }),
    atualizadoEm: 0,
    fatos: [],
    nutricionista: { combinados: [], historico: [] },
    personal: { combinados: [], historico: [] },
  };
}

function normalizarCombinados(lista = [], limite = 40) {
  const out = [];
  const vistos = new Set();
  for (const raw of Array.isArray(lista) ? lista : []) {
    const resumo = String(typeof raw === 'string' ? raw : raw?.resumo || '').trim().replace(/\s+/g, ' ').slice(0, 260);
    if (resumo.length < 4) continue;
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(raw?.data || '')) ? String(raw.data) : '';
    const chave = `${data}|${resumo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    out.push({
      id: String(raw?.id || uid()).slice(0, 40),
      data,
      em: Number(raw?.em) || Date.now(),
      origem: raw?.origem === 'consulta' ? 'consulta' : 'chat',
      motor: raw?.motor ? String(raw.motor).slice(0, 40) : '',
      resumo,
    });
  }
  return out.length > limite ? out.slice(out.length - limite) : out;
}

/** Normaliza objeto de memória garantindo que pertence estritamente à conta solicitada. */
export function normalizarMemoriaConta(raw, contaId = 'local') {
  const cid = obterContaId({ contaId });
  if (!raw || typeof raw !== 'object') return memoriaVaziaConta(cid);
  if (raw.contaId && obterContaId({ contaId: raw.contaId }) !== cid) {
    return memoriaVaziaConta(cid);
  }
  const lerPapel = (p) => {
    const bloco = raw[p];
    if (Array.isArray(bloco)) {
      return { combinados: [], historico: bloco.slice(-20) };
    }
    return {
      combinados: normalizarCombinados(bloco?.combinados || []),
      historico: Array.isArray(bloco?.historico) ? bloco.historico.slice(-20) : [],
    };
  };
  return {
    contaId: cid,
    atualizadoEm: Number(raw.atualizadoEm) || 0,
    fatos: mesclarFatosMemoria([], raw.fatos || [], 50),
    nutricionista: lerPapel('nutricionista'),
    personal: lerPapel('personal'),
  };
}

/**
 * Registra um combinado / conclusão de consulta ou conversa na memória da conta (nutricionista ou personal),
 * mantendo histórico resumido para não perder decisões ao longo do tempo.
 */
export function registrarCombinadoMemoria(memoria, papel, { resumo, data = chaveData(), origem = 'chat', motor = '', em = Date.now() } = {}) {
  const base = normalizarMemoriaConta(memoria, memoria?.contaId || 'local');
  const p = papel === 'personal' ? 'personal' : 'nutricionista';
  const txt = String(resumo || '').trim().replace(/\s+/g, ' ').slice(0, 260);
  if (txt.length < 4) return base;
  const atual = base[p].combinados || [];
  base[p] = {
    ...base[p],
    combinados: normalizarCombinados([...atual, { id: uid(), data, em, origem, motor, resumo: txt }], 40),
  };
  base.atualizadoEm = Date.now();
  return base;
}

/**
 * Lê a memória da conta no `kv` (chave `iaMemoria:<contaId>`).
 * Migra o legado `config.iaMemoria` apenas uma vez e somente se pertencer à mesma conta (ou ainda não tiver dono).
 * Nunca retorna dados de outra conta.
 */
export async function lerMemoriaConta(store, contaId = 'local', fallbackConfig = null) {
  const cid = obterContaId({ contaId });
  const chave = chaveMemoriaConta(cid);
  const salvo = store?.get ? await store.get('kv', chave).catch(() => null) : null;
  if (salvo && typeof salvo === 'object') {
    if (!salvo.contaId || obterContaId({ contaId: salvo.contaId }) === cid) {
      return normalizarMemoriaConta({ ...salvo, contaId: cid }, cid);
    }
    return memoriaVaziaConta(cid);
  }
  const leg = fallbackConfig?.iaMemoria;
  if (leg && typeof leg === 'object') {
    const donoLeg = leg._contaId || leg.contaId || '';
    if (!donoLeg || obterContaId({ contaId: donoLeg }) === cid) {
      const migrada = normalizarMemoriaConta({ ...leg, contaId: cid }, cid);
      if (store?.put && (migrada.fatos.length || migrada.nutricionista.historico.length || migrada.personal.historico.length)) {
        await store.put('kv', chave, { ...migrada, atualizadoEm: Date.now() }).catch(() => {});
      }
      return migrada;
    }
  }
  return memoriaVaziaConta(cid);
}

/** Grava a memória da conta em `kv/iaMemoria:<contaId>` (sincroniza automaticamente pelo Worker). */
export async function salvarMemoriaConta(store, contaId = 'local', memoria = {}) {
  const cid = obterContaId({ contaId });
  const limpa = { ...normalizarMemoriaConta(memoria, cid), contaId: cid, atualizadoEm: Date.now() };
  if (store?.put) await store.put('kv', chaveMemoriaConta(cid), limpa);
  return limpa;
}

// ---------- Helpers internos do dossiê ----------

function normalizarPesos(pesos = []) {
  const pts = [];
  for (const row of pesos || []) {
    const data = Array.isArray(row) ? row[0] : row?.data;
    const val = Array.isArray(row) ? row[1] : row;
    const kg = Array.isArray(val) ? Number(val.at(-1)?.kg) : Number(val?.kg);
    if (data && Number.isFinite(kg) && kg > 0) pts.push({ data, kg });
  }
  pts.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  return pts;
}

function resumirPesos(pts = [], pesoPerfil = null) {
  const atual = pts.at(-1)?.kg ?? (Number(pesoPerfil) > 0 ? Number(pesoPerfil) : null);
  const ant14 = pts.length >= 2 ? pts[Math.max(0, pts.length - Math.min(pts.length, 14))].kg : null;
  return {
    atualKg: r1(atual),
    variacaoRecenteKg: atual != null && ant14 != null ? r1(atual - ant14) : null,
    amostras: pts.length,
  };
}

function normalizarDiasLista(dias = []) {
  const out = [];
  for (const row of dias || []) {
    const d = Array.isArray(row) ? row[1] : row;
    if (d && d.data) out.push(d);
  }
  out.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  return out;
}

function mapaAguaPorData(aguas = []) {
  const m = new Map();
  for (const row of aguas || []) {
    const data = Array.isArray(row) ? row[0] : row?.data;
    const val = Array.isArray(row) ? row[1] : row;
    if (!data) continue;
    const ml = (val?.itens || []).reduce((s, it) => s + (Number(it.ml) || 0), 0);
    if (ml > 0) m.set(data, Math.round(ml));
  }
  return m;
}

function microsEmFaltaPeriodo(diasLista = [], { sexo = 'M', idade = 30, limite = 5 } = {}) {
  const itens = [];
  let nDias = 0;
  for (const d of diasLista) {
    const lista = Object.values(d.refeicoes || {}).flat().filter((i) => !i?.planejado);
    if (!lista.length) continue;
    nDias += 1;
    itens.push(...lista);
  }
  if (!nDias) return [];
  const { tot, cobertura } = somarMicros(itens);
  if (!(cobertura > 0)) return [];
  return MICROS
    .filter((m) => refMicro(m, sexo, idade) > 0)
    .map((m) => {
      const ref = refMicro(m, sexo, idade);
      const media = (tot[m[0]] || 0) / nDias;
      const pctRef = Math.round((media / ref) * 100);
      return { campo: m[0], nome: m[1], un: m[2], media: r1(media), ref: r1(ref), pctRef };
    })
    .filter((x) => x.pctRef < 85)
    .sort((a, b) => a.pctRef - b.pctRef)
    .slice(0, limite);
}

function resumirPeriodoNutricao({ diasLista, aguaMapa, metas, workouts, pesoKg, sexo, idade, hoje, foodById }) {
  const enriquecidos = [];
  const qualidades = [];
  const ultras = [];
  const aguas = [];
  for (const d of diasLista) {
    const tot = totalDia(d);
    if (!(tot.kcal > 0)) continue;
    const treinou = diaTeveTreino(d, d.data, workouts);
    const meta = metas ? metaDoDia(metas, d.data, pesoKg || 70, { treino: treinou }) : { kcal: 2000, prot: 150, carb: 200, gord: 65, fibra: 30, sodio: 2000 };
    enriquecidos.push({ data: d.data, tot, meta, dia: d });
    const itens = Object.values(d.refeicoes || {}).flat().filter((i) => !i?.planejado);
    const q = qualidadeDia(tot, meta, itens, { sexo, idade, foodById });
    if (q?.nota != null) qualidades.push(q.nota);
    if (q?.ultra?.pct != null) ultras.push(q.ultra.pct);
    const ml = aguaMapa.get(d.data);
    if (ml > 0) aguas.push(ml);
  }
  const n = enriquecidos.length;
  const med = (k) => (n ? enriquecidos.reduce((s, x) => s + (Number(x.tot[k]) || 0), 0) / n : null);
  const ad = aderencia(enriquecidos, 0.1);
  const mediaProt = med('prot');
  return {
    diasRegistrados: n,
    mediaKcal: r0(med('kcal')),
    mediaProtG: r0(mediaProt),
    protPorKg: pesoKg > 0 && mediaProt != null ? r1(mediaProt / pesoKg) : null,
    mediaCarbG: r0(med('carb')),
    mediaGordG: r0(med('gord')),
    mediaFibraG: r1(med('fibra')),
    mediaSodioMg: r0(med('sodio_mg')),
    aderenciaPct: ad.pct != null ? r0(ad.pct) : null,
    qualidadeMedia: qualidades.length ? r0(qualidades.reduce((s, x) => s + x, 0) / qualidades.length) : null,
    ultraPct: ultras.length ? r1(ultras.reduce((s, x) => s + x, 0) / ultras.length) : null,
    mediaAguaMl: aguas.length ? r0(aguas.reduce((s, x) => s + x, 0) / aguas.length) : null,
    microsEmFalta: microsEmFaltaPeriodo(diasLista, { sexo, idade, limite: 5 }),
    enriquecidos,
  };
}

function calcularProgressaoCarga(sessoes = [], catalogo = [], limite = 8) {
  const porEx = new Map();
  const ordenadas = [...ordenarSessoes(sessoes || [])].reverse(); // mais antiga -> mais recente
  for (const s of ordenadas) {
    const dt = s.data || (s.fimMs || s.inicioMs ? chaveData(new Date(s.fimMs || s.inicioMs)) : '');
    for (const ex of s.exercicios || []) {
      const def = (catalogo || []).find((c) => c.id === ex.id);
      const nome = def?.nome || ex.nome || ex.id;
      let bestKg = 0;
      let bestRm = 0;
      for (const ser of ex.series || []) {
        if (!ser.feita || ser.tipo === 'aquec') continue;
        const kg = Number(ser.kg) || 0;
        const rm = calcular1RM(kg, ser.reps);
        if (kg > bestKg) bestKg = kg;
        if (rm > bestRm) bestRm = rm;
      }
      if (bestRm <= 0 && bestKg <= 0) continue;
      if (!porEx.has(nome)) porEx.set(nome, []);
      porEx.get(nome).push({ data: dt, kg: r1(bestKg), rm1: r1(bestRm) });
    }
  }
  const out = [];
  for (const [exercicio, hist] of porEx.entries()) {
    const atual = hist.at(-1);
    const ant = hist.length >= 2 ? hist[Math.max(0, hist.length - Math.min(hist.length, 4))] : null;
    out.push({
      exercicio,
      sessoes: hist.length,
      cargaAtualKg: atual.kg,
      cargaAnteriorKg: ant ? ant.kg : null,
      deltaKg: ant ? r1(atual.kg - ant.kg) : null,
      rm1EstKg: atual.rm1,
      rm1DeltaKg: ant ? r1(atual.rm1 - ant.rm1) : null,
      ultimaData: atual.data,
    });
  }
  return out
    .sort((a, b) => (b.sessoes - a.sessoes) || ((b.rm1EstKg || 0) - (a.rm1EstKg || 0)))
    .slice(0, limite);
}

function resumirDobras(dobras = []) {
  const lista = (dobras || [])
    .map((x) => (Array.isArray(x) ? x[1] : x))
    .filter((d) => d && d.data)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : (a.ts || 0) - (b.ts || 0)));
  if (!lista.length) return null;
  const ult = lista.at(-1);
  const mesmoProt = lista.filter((d) => d.protocolo === ult.protocolo);
  const ant = mesmoProt.length >= 2 ? mesmoProt.at(-2) : null;
  const fmtReg = (r) => ({
    data: r.data,
    protocolo: PROTOCOLOS[r.protocolo]?.nome || r.protocolo || '',
    somaMm: r1(r.soma),
    pctGordura: r1(r.pct),
    massaMagraKg: r1(r.mMagra),
    massaGordaKg: r1(r.mGorda),
  });
  return {
    atual: fmtReg(ult),
    evolucao: ant ? {
      anteriorData: ant.data,
      deltaSomaMm: ult.soma != null && ant.soma != null ? r1(ult.soma - ant.soma) : null,
      deltaPctG: ult.pct != null && ant.pct != null ? r1(ult.pct - ant.pct) : null,
      deltaMassaMagraKg: ult.mMagra != null && ant.mMagra != null ? r1(ult.mMagra - ant.mMagra) : null,
    } : null,
    historico: mesmoProt.slice(-6).map(fmtReg),
  };
}

function resumirMedidas(medidas = [], circDef = null) {
  const nomes = Object.fromEntries((Array.isArray(circDef) && circDef.length ? circDef : CIRC_PADRAO).map((c) => [c.id, c.nome]));
  const lista = (medidas || [])
    .map((x) => (Array.isArray(x) ? { data: x[0], valores: x[1]?.valores || {} } : { data: x?.data, valores: x?.valores || {} }))
    .filter((m) => m.data && Object.keys(m.valores).length)
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  if (!lista.length) return null;
  const comDif = diferencas(lista);
  const ult = comDif.at(-1);
  const ant = comDif.length >= 2 ? comDif.at(-2) : null;
  const rotular = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [nomes[k] || k, r1(v)]));
  return {
    atual: { data: ult.data, valoresCm: rotular(ult.valores) },
    evolucao: ant ? { anteriorData: ant.data, deltasCm: rotular(ult.dif) } : null,
    historico: lista.slice(-5).map((r) => ({ data: r.data, valoresCm: rotular(r.valores) })),
  };
}

/**
 * Monta um dossiê completo e estruturado em camadas para o usuário logado:
 * perfil, metas (treino/descanso), hoje, últimos 7d, médias 4 semanas, tendência 3 meses,
 * treinos, dobras/medidas com evolução, exames, despensa e memória do coach.
 * Mantém também as chaves anteriores (`treino28d`, `dieta14d`, `equipamentos`, `prontidao7d`, `memoriaLonga`)
 * para compatibilidade total. Para contas masculinas (`sexo: 'M'`), remove qualquer dado de ciclo/mulher.
 */
export function montarDossieIntegrado({
  contaId = 'local',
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
  dobras = [],
  medidas = [],
  memoriaLonga = [],
  memoriaConta = null,
  consultas = null,
  exames = [],
  foodById = null,
  agoraMs = Date.now(),
} = {}) {
  const cid = obterContaId({ contaId: contaId && contaId !== 'local' ? contaId : (memoriaConta?.contaId || contaId) });
  const hoje = chaveData(new Date(agoraMs));
  const masc = ehMasculino(perfil);
  const sexo = perfil?.sexo || null;
  const sexoCalc = sexo || 'M';
  const idade = perfil?.nascimento ? idadeEm(perfil.nascimento, hoje) : (Number(perfil?.idade) || 30);

  const pesosPts = normalizarPesos(pesos);
  const pesoInfo = resumirPesos(pesosPts, perfil?.peso);
  const pesoKg = pesoInfo.atualKg || Number(perfil?.peso) || 0;
  const tendPts = tendenciaPeso(pesosPts);
  const diasOrdenados = normalizarDiasLista(dias);
  const aguaMapa = mapaAguaPorData(aguas);
  const sesOrd = ordenarSessoes(sessoes || []);

  // --- Metas (atual, dia de treino, dia de descanso) ---
  const diaHojeObj = diasOrdenados.find((d) => d.data === hoje) || null;
  const treinouHoje = diaHojeObj ? diaTeveTreino(diaHojeObj, hoje, sesOrd) : diaTeveTreino(null, hoje, sesOrd);
  const metaHoje = metas ? metaDoDia(metas, hoje, pesoKg || 70, { treino: treinouHoje }) : null;
  const metaTreino = metas ? metaDoDia(metas, hoje, pesoKg || 70, { treino: true }) : null;
  const metaDescanso = metas ? metaDoDia(metas, hoje, pesoKg || 70, { treino: false }) : null;
  const fmtMeta = (m) => (m ? {
    kcal: r0(m.kcal), protG: r0(m.prot), carbG: r0(m.carb), gordG: r0(m.gord),
    fibraG: r0(m.fibra), sodioMg: r0(m.sodio),
  } : null);

  // --- Hoje ---
  const refs = Array.isArray(config?.refeicoes) && config.refeicoes.length ? config.refeicoes : REFEICOES_PADRAO;
  const distRef = distribuicaoRefeicoes(refs, config?.distRef || {});
  const aguaMeta = metaAguaEFSA({ sexo: sexoCalc, pesoKg, calor: !!config?.agua?.calor, treino: treinouHoje });
  const totHoje = diaHojeObj ? totalDia(diaHojeObj) : { kcal: 0, prot: 0, carb: 0, gord: 0, fibra: 0, sodio_mg: 0 };
  const aguaHojeMl = aguaMapa.get(hoje) || 0;
  const refeicoesHoje = diaHojeObj ? refs.map((r) => {
    const itens = (diaHojeObj.refeicoes?.[r.id] || []).filter((i) => !i?.planejado);
    if (!itens.length) return null;
    const t = totalRefeicao(diaHojeObj, r.id);
    return {
      nome: r.nome,
      kcal: r0(t.kcal),
      protG: r0(t.prot),
      itens: itens.slice(0, 8).map((i) => `${i.nome}${i.g ? ` (${Math.round(i.g)}g)` : ''}`),
    };
  }).filter(Boolean) : [];
  const prontHojeRaw = diaHojeObj?.prontidao || null;
  const prontHoje = prontHojeRaw ? {
    ...(prontHojeRaw.sono ? { sono: prontHojeRaw.sono } : {}),
    ...(prontHojeRaw.plantao ? { plantao: true } : {}),
    ...(prontHojeRaw.dor ? { dor: prontHojeRaw.dor } : {}),
    ...(!masc && prontHojeRaw.ciclo ? { ciclo: prontHojeRaw.ciclo } : {}),
  } : null;

  const camadaHoje = {
    data: hoje,
    treinou: treinouHoje,
    consumido: {
      kcal: r0(totHoje.kcal), protG: r0(totHoje.prot), carbG: r0(totHoje.carb),
      gordG: r0(totHoje.gord), fibraG: r1(totHoje.fibra), sodioMg: r0(totHoje.sodio_mg),
    },
    falta: metaHoje ? {
      kcal: r0(metaHoje.kcal - totHoje.kcal),
      protG: r0(metaHoje.prot - totHoje.prot),
      carbG: r0(metaHoje.carb - totHoje.carb),
      gordG: r0(metaHoje.gord - totHoje.gord),
    } : null,
    aguaMl: aguaHojeMl,
    aguaMetaMl: aguaMeta.metaBebidaMl,
    refeicoes: refeicoesHoje,
    ...(prontHoje && Object.keys(prontHoje).length ? { prontidao: prontHoje } : {}),
  };

  // --- Janelas: 7 dias, 14 dias (compat), 4 semanas (28d), 3 meses (90d) ---
  const ini7 = somarDias(hoje, -6);
  const ini14 = somarDias(hoje, -13);
  const ini28 = somarDias(hoje, -27);
  const ini90 = somarDias(hoje, -89);
  const dias7Lista = diasOrdenados.filter((d) => d.data >= ini7 && d.data <= hoje);
  const dias14Lista = diasOrdenados.filter((d) => d.data >= ini14 && d.data <= hoje);
  const dias28Lista = diasOrdenados.filter((d) => d.data >= ini28 && d.data <= hoje);
  const dias90Lista = diasOrdenados.filter((d) => d.data >= ini90 && d.data <= hoje);

  const res7 = resumirPeriodoNutricao({ diasLista: dias7Lista, aguaMapa, metas, workouts: sesOrd, pesoKg, sexo: sexoCalc, idade, hoje, foodById });
  const res28 = resumirPeriodoNutricao({ diasLista: dias28Lista, aguaMapa, metas, workouts: sesOrd, pesoKg, sexo: sexoCalc, idade, hoje, foodById });
  const res90 = resumirPeriodoNutricao({ diasLista: dias90Lista, aguaMapa, metas, workouts: sesOrd, pesoKg, sexo: sexoCalc, idade, hoje, foodById });

  const plantas7 = plantasDaSemana(dias7Lista, hoje, foodById || new Map());
  const pesos28 = pesosPts.filter((p) => p.data >= ini28 && p.data <= hoje);
  const pesos90 = pesosPts.filter((p) => p.data >= ini90 && p.data <= hoje);
  const tdee28 = tdeeAdaptativo(res28.enriquecidos, tendPts, hoje, 28);
  const ritmo4s = ritmoSemanal(tendPts, hoje, 28);
  const ritmo3m = ritmoSemanal(tendPts, hoje, 90);

  const camada7d = {
    diasRegistrados: res7.diasRegistrados,
    mediaKcal: res7.mediaKcal,
    mediaProtG: res7.mediaProtG,
    protPorKg: res7.protPorKg,
    mediaCarbG: res7.mediaCarbG,
    mediaGordG: res7.mediaGordG,
    mediaFibraG: res7.mediaFibraG,
    mediaSodioMg: res7.mediaSodioMg,
    aderenciaPct: res7.aderenciaPct,
    qualidadeMedia: res7.qualidadeMedia,
    ultraPct: res7.ultraPct,
    plantasUnicas: plantas7?.plantasUnicas ?? null,
    mediaAguaMl: res7.mediaAguaMl,
    dias: res7.enriquecidos.map((x) => ({
      data: x.data,
      kcal: r0(x.tot.kcal),
      protG: r0(x.tot.prot),
      metaKcal: r0(x.meta.kcal),
      aguaMl: aguaMapa.get(x.data) || 0,
    })),
  };

  const camada4s = {
    diasRegistrados: res28.diasRegistrados,
    mediaKcal: res28.mediaKcal,
    mediaProtG: res28.mediaProtG,
    protPorKg: res28.protPorKg,
    mediaCarbG: res28.mediaCarbG,
    mediaGordG: res28.mediaGordG,
    mediaFibraG: res28.mediaFibraG,
    mediaSodioMg: res28.mediaSodioMg,
    aderenciaPct: res28.aderenciaPct,
    qualidadeMedia: res28.qualidadeMedia,
    ultraPct: res28.ultraPct,
    mediaAguaMl: res28.mediaAguaMl,
    microsEmFalta: res28.microsEmFalta,
    pesoMediaKg: pesos28.length ? r1(pesos28.reduce((s, p) => s + p.kg, 0) / pesos28.length) : null,
    pesoDelta4sKg: pesos28.length >= 2 ? r1(pesos28.at(-1).kg - pesos28[0].kg) : null,
    ritmoSemanalKg: ritmo4s != null ? r2(ritmo4s) : null,
    tdeeEstimadoKcal: tdee28?.tdee ? r0(tdee28.tdee) : null,
  };

  const camada3m = {
    diasRegistrados: res90.diasRegistrados,
    pesoInicioKg: pesos90.length ? r1(pesos90[0].kg) : null,
    pesoAtualKg: pesos90.length ? r1(pesos90.at(-1).kg) : pesoInfo.atualKg,
    pesoDelta3mKg: pesos90.length >= 2 ? r1(pesos90.at(-1).kg - pesos90[0].kg) : null,
    ritmoSemanalKg: ritmo3m != null ? r2(ritmo3m) : null,
    mediaKcal: res90.mediaKcal,
    mediaProtG: res90.mediaProtG,
    aderenciaPct: res90.aderenciaPct,
    qualidadeMedia: res90.qualidadeMedia,
    microsEmFalta: res90.microsEmFalta,
  };

  // --- Treinos (28d + recentes + volume por grupo + progressão + fadiga + grupos atrasados + próximo treino) ---
  const ha28 = agoraMs - 28 * 86400000;
  const ha7 = agoraMs - 7 * 86400000;
  const ses28 = sesOrd.filter((s) => (s.fimMs || s.inicioMs || 0) >= ha28);
  const ses7 = sesOrd.filter((s) => (s.fimMs || s.inicioMs || 0) >= ha7);
  const volSemanal = Math.round(ses28.reduce((acc, s) => acc + volumeSessao(s).volumeKg, 0) / 4);
  const seriesGrupo7d = contarSeriesPorGrupo(ses7, catalogo);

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

  const seriesGrupo = {};
  const fadigados = [];
  const recuperando = [];
  const negligenciados = [];
  for (const [id, info] of Object.entries(fadiga || {})) {
    const sub = SUBMUSCULO_POR_ID[id];
    const g = sub?.grupo || 'Outros';
    seriesGrupo[g] = r1((seriesGrupo[g] || 0) + (Number(info.series7d) || 0));
    if (info.status === 'fadigado') fadigados.push(`${sub?.curto || id} (${Math.round(info.recuperacao ?? 0)}%)`);
    else if (info.status === 'recuperando') recuperando.push(`${sub?.curto || id} (${Math.round(info.recuperacao ?? 0)}%)`);
    if (info.negligenciado) negligenciados.push(`${sub?.curto || id} (${r1(info.series7d)}/${info.mev})`);
  }

  const cfgTreino = config?.treino || {};
  const proj = config?.projeto || null;
  const proxInfo = escolherProximoTreino(rotinas, sesOrd, { hoje, agoraMs });
  const focoInfo = ranquearMusculosFoco(fadiga, { limite: 4, prioridades: proj?.prioridades || [] });
  const progressaoCarga = calcularProgressaoCarga(sesOrd.slice(0, 40), catalogo, 8);
  const treinosRecentes = ses28.slice(0, 8).map((s) => {
    const vol = volumeSessao(s);
    const durMin = s.inicioMs && s.fimMs && s.fimMs > s.inicioMs ? Math.round((s.fimMs - s.inicioMs) / 60000) : null;
    return {
      data: s.data || (s.fimMs || s.inicioMs ? chaveData(new Date(s.fimMs || s.inicioMs)) : ''),
      nome: s.nome || 'Treino',
      duracaoMin: durMin,
      series: vol.seriesFeitas,
      volumeKg: Math.round(vol.volumeKg),
      exercicios: (s.exercicios || []).slice(0, 8).map((ex) => {
        const def = (catalogo || []).find((c) => c.id === ex.id);
        const feitas = (ex.series || []).filter((sr) => sr.feita && sr.tipo !== 'aquec');
        const maxKg = feitas.reduce((m, sr) => Math.max(m, Number(sr.kg) || 0), 0);
        return `${def?.nome || ex.nome || ex.id} (${feitas.length}x${maxKg ? ` ${r1(maxKg)}kg` : ''})`;
      }),
    };
  });

  // --- Compatibilidade dieta14d ---
  const totais14 = dias14Lista.map((d) => totalDia(d)).filter((t) => t.kcal > 0);
  const nD14 = totais14.length;
  const media14 = (k) => (nD14 ? totais14.reduce((s, t) => s + (Number(t[k]) || 0), 0) / nD14 : null);
  const aguas14 = dias14Lista.map((d) => aguaMapa.get(d.data)).filter((ml) => ml > 0);
  // também considera águas em datas dos últimos 14d mesmo sem diário alimentar
  for (const [dt, ml] of aguaMapa.entries()) {
    if (dt >= ini14 && dt <= hoje && !dias14Lista.some((d) => d.data === dt)) aguas14.push(ml);
  }
  const mediaAgua14 = aguas14.length ? Math.round(aguas14.reduce((s, x) => s + x, 0) / aguas14.length) : null;
  const prot14 = media14('prot');
  const fibra14 = media14('fibra');
  const sodio14 = media14('sodio_mg');
  const potassio14 = media14('potassio_mg');
  const kcal14 = media14('kcal');

  // --- Despensa ---
  const despLista = (despensa || []).map((x) => (Array.isArray(x) ? x[1] : x)).filter(Boolean);
  const emCasa = despLista.filter((i) => i.status === 'tem').slice(0, 35).map((i) => i.nome);
  const acabando = despLista.filter((i) => i.status === 'acabando').slice(0, 20).map((i) => i.nome);
  const emFalta = despLista.filter((i) => i.status === 'faltando' || i.status === 'acabou').slice(0, 20).map((i) => i.nome);

  // --- Exames ---
  const exUltimos = ultimosValoresExames(exames, sexoCalc);
  const exAlertas = alertasExames(exames, sexoCalc);
  const exCompacto = Object.fromEntries(
    Object.values(exUltimos).map((x) => [x.id, { valor: x.valor, unidade: x.unidade, status: x.status, data: x.data }]),
  );

  // --- Prontidão 7d (sem ciclo para conta masculina!) ---
  const diasPlantao = dias7Lista.filter((d) => d.prontidao?.plantao || d.tags?.includes('plantao')).length;
  const noitesSonoRuim = dias7Lista.filter((d) => d.prontidao?.sono === 'ruim' || d.tags?.includes('sono')).length;
  const dores = [...new Set(dias7Lista.map((d) => d.prontidao?.dor).filter(Boolean))];
  const cicloBruto = [...dias7Lista].reverse().find((d) => d.prontidao?.ciclo)?.prontidao?.ciclo || null;
  const prontidao7d = {
    diasPlantao,
    noitesSonoRuim,
    dores,
    ...(!masc ? { cicloAtual: cicloBruto } : {}),
  };

  // --- Dobras e Medidas ---
  const corpoDobras = resumirDobras(dobras);
  const corpoMedidas = resumirMedidas(medidas, config?.circDef);

  // --- Memória isolada por conta ---
  const memNorm = memoriaConta ? normalizarMemoriaConta(memoriaConta, cid) : null;
  const fatosFinais = memNorm
    ? memNorm.fatos
    : (Array.isArray(memoriaLonga) ? memoriaLonga : []).slice(-50);
  const combinadosNutri = memNorm ? memNorm.nutricionista.combinados.slice(-15) : [];
  const combinadosPersonal = memNorm ? memNorm.personal.combinados.slice(-15) : [];

  const ultConsultaResumo = (c) => (c ? {
    data: c.data,
    foiBem: (c.foiBem || []).slice(0, 3),
    corrigir: (c.corrigir || []).slice(0, 3),
    foco: c.foco || '',
  } : null);

  return {
    contaId: cid,
    geradoEm: agoraMs,
    perfil: {
      idade: perfil?.nascimento || perfil?.idade ? idade : null,
      sexo,
      alturaCm: perfil?.altura || null,
      objetivo: proj?.fase || perfil?.objetivo || null,
      ritmo: perfil?.ritmo || null,
      atividade: perfil?.atividade || null,
      pesoKg: pesoInfo.atualKg,
      variacao14dKg: pesoInfo.variacaoRecenteKg,
      prioridadesMusculares: (proj?.prioridades || []).slice(0, 12).map((id) => SUBMUSCULO_POR_ID[id]?.curto || id),
    },
    metas: {
      atual: fmtMeta(metaHoje) || (metas?.base ? { kcal: r0(metas.base.kcal) } : null),
      diaTreino: fmtMeta(metaTreino),
      diaDescanso: fmtMeta(metaDescanso),
      treinoExtraKcal: r0(metas?.treinoExtra ?? metas?.base?.treinoExtra ?? 0),
      modo: metas?.modo || null,
    },
    hoje: camadaHoje,
    ultimos7d: camada7d,
    medias4semanas: camada4s,
    tendencia3meses: camada3m,
    equipamentos: {
      modalidade: cfgTreino.modalidade || 'academia_casa',
      lista: (config?.equipamentosCasa || []).slice(0, 12),
      barraKg: cfgTreino.barraKg || 20,
      maxHalterKg: cfgTreino.maxHalterKg || 24,
    },
    treinos: {
      sessoes28d: ses28.length,
      mediaPorSemana: r1(ses28.length / 4),
      volumeMedioSemanalKg: volSemanal,
      recentes: treinosRecentes,
      seriesSemanaPorGrupo: Object.keys(seriesGrupo7d).length ? seriesGrupo7d : seriesGrupo,
      metasVolumeSemana: cfgTreino.metasVolume || null,
      progressaoCarga,
      fadiga: {
        fadigados: fadigados.slice(0, 8),
        recuperando: recuperando.slice(0, 8),
      },
      gruposAtrasados: negligenciados.slice(0, 8),
      proximoTreino: proxInfo?.rotina ? {
        nome: proxInfo.rotina.nome,
        motivo: proxInfo.motivo,
        diasDesdeProxima: proxInfo.diasDesdeProxima,
        diasSemTreinar: proxInfo.diasSemTreinar,
        focoHoje: (focoInfo.focar || []).map((f) => f.curto),
      } : {
        nome: null,
        diasSemTreinar: proxInfo?.diasSemTreinar ?? null,
        focoHoje: (focoInfo.focar || []).map((f) => f.curto),
      },
      rotinasAtuais: (rotinas || []).slice(0, 8).map((r) => r.nome),
      mesocicloAtivo: cfgTreino.mesociclo ? { nome: cfgTreino.mesociclo.nome, semanasAcumulo: cfgTreino.mesociclo.semanasAcumulo } : null,
      feedbacksRP: Object.keys(cfgTreino.feedbacksRP || {}).slice(0, 8).map((id) => ({ id, acao: cfgTreino.feedbacksRP[id]?.acao })),
    },
    // Compatibilidade com código/testes existentes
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
      diasRegistrados: nD14,
      mediaKcal: r0(kcal14),
      metaKcal: r0(metas?.base?.kcal),
      mediaProtG: r0(prot14),
      protPorKg: pesoKg > 0 && prot14 != null ? r1(prot14 / pesoKg) : null,
      mediaCarbG: r0(media14('carb')),
      mediaGordG: r0(media14('gord')),
      mediaFibraG: r1(fibra14),
      mediaSodioMg: r0(sodio14),
      razaoKNa: potassio14 > 0 && sodio14 > 0 ? r1(potassio14 / sodio14) : null,
      mediaAguaMl: mediaAgua14,
      aguaMetaEfsaMl: aguaMeta.metaBebidaMl,
      distribuicaoRefeicoesPct: Object.fromEntries(Object.entries(distRef).map(([k, v]) => [k, Math.round(v * 100)])),
      despensaEmCasa: emCasa.slice(0, 20),
    },
    corpo: {
      dobras: corpoDobras,
      medidas: corpoMedidas,
    },
    exames: Object.keys(exCompacto).length ? { ultimos: exCompacto, alertas: exAlertas.map((a) => `${a.titulo}: ${a.valor} ${a.unidade} (${a.acao})`) } : null,
    despensa: { emCasa, acabando, emFalta },
    prontidao7d,
    memoriaLonga: fatosFinais.slice(-40),
    memoria: {
      contaId: cid,
      fatos: fatosFinais,
      combinadosNutri: combinadosNutri.map((c) => ({ data: c.data, origem: c.origem, resumo: c.resumo })),
      combinadosPersonal: combinadosPersonal.map((c) => ({ data: c.data, origem: c.origem, resumo: c.resumo })),
      ultimasConsultas: consultas ? {
        nutricionista: ultConsultaResumo(consultas.nutricionista?.historico?.[0]),
        personal: ultConsultaResumo(consultas.personal?.historico?.[0]),
      } : null,
    },
  };
}

/**
 * Ajusta o tamanho do dossiê ao motor que vai responder:
 * - 'ponte-agy' / 'ponte-claude' / 'gemini-app' / 'ponte' → completo (todas as camadas detalhadas).
 * - 'gemini-worker' / 'gemini' → resumido (sem listas extensas dia a dia / histórico, mantendo todos os indicadores-chave).
 */
export function compactarDossieParaMotor(dossie = {}, motor = 'ponte-agy') {
  const completo = motor === 'ponte-agy' || motor === 'ponte-claude' || motor === 'gemini-app' || motor === 'ponte';
  const base = dossie && typeof dossie === 'object' ? dossie : {};
  const masc = ehMasculino(base.perfil);
  const limparPront = (p) => {
    if (!p || typeof p !== 'object') return p;
    if (!masc) return p;
    const copia = { ...p };
    delete copia.ciclo;
    delete copia.cicloAtual;
    return copia;
  };

  if (completo) {
    // Remove redundâncias antigas (`dieta14d`, `treino28d`, `memoriaLonga`) mantendo todas as camadas completas
    return {
      nivelDossie: 'completo',
      perfil: base.perfil || null,
      metas: base.metas || null,
      hoje: base.hoje ? { ...base.hoje, ...(base.hoje.prontidao ? { prontidao: limparPront(base.hoje.prontidao) } : {}) } : null,
      ultimos7d: base.ultimos7d || null,
      medias4semanas: base.medias4semanas || null,
      tendencia3meses: base.tendencia3meses || null,
      treinos: base.treinos || base.treino28d || null,
      equipamentos: base.equipamentos || null,
      corpo: base.corpo || null,
      exames: base.exames || null,
      despensa: base.despensa || null,
      prontidao7d: limparPront(base.prontidao7d),
      memoria: base.memoria || { fatos: base.memoriaLonga || [] },
    };
  }

  // Modo resumido para Gemini API (cota grátis, payload enxuto)
  const hoje = base.hoje ? {
    data: base.hoje.data,
    treinou: base.hoje.treinou,
    consumido: base.hoje.consumido,
    falta: base.hoje.falta,
    aguaMl: base.hoje.aguaMl,
    aguaMetaMl: base.hoje.aguaMetaMl,
    refeicoes: (base.hoje.refeicoes || []).slice(0, 5).map((r) => `${r.nome}: ${r.kcal} kcal, ${r.protG}g P`),
  } : null;

  const u7 = base.ultimos7d ? {
    diasRegistrados: base.ultimos7d.diasRegistrados,
    mediaKcal: base.ultimos7d.mediaKcal,
    mediaProtG: base.ultimos7d.mediaProtG,
    protPorKg: base.ultimos7d.protPorKg,
    mediaFibraG: base.ultimos7d.mediaFibraG,
    mediaSodioMg: base.ultimos7d.mediaSodioMg,
    aderenciaPct: base.ultimos7d.aderenciaPct,
    qualidadeMedia: base.ultimos7d.qualidadeMedia,
    mediaAguaMl: base.ultimos7d.mediaAguaMl,
  } : null;

  const m4 = base.medias4semanas ? {
    mediaKcal: base.medias4semanas.mediaKcal,
    mediaProtG: base.medias4semanas.mediaProtG,
    aderenciaPct: base.medias4semanas.aderenciaPct,
    qualidadeMedia: base.medias4semanas.qualidadeMedia,
    pesoDelta4sKg: base.medias4semanas.pesoDelta4sKg,
    tdeeEstimadoKcal: base.medias4semanas.tdeeEstimadoKcal,
    microsEmFalta: (base.medias4semanas.microsEmFalta || []).slice(0, 3).map((x) => `${x.nome} (${x.pctRef}%)`),
  } : null;

  const t3 = base.tendencia3meses ? {
    pesoDelta3mKg: base.tendencia3meses.pesoDelta3mKg,
    ritmoSemanalKg: base.tendencia3meses.ritmoSemanalKg,
    aderenciaPct: base.tendencia3meses.aderenciaPct,
  } : null;

  const tr = base.treinos ? {
    sessoes28d: base.treinos.sessoes28d,
    mediaPorSemana: base.treinos.mediaPorSemana,
    seriesSemanaPorGrupo: base.treinos.seriesSemanaPorGrupo,
    recentes: (base.treinos.recentes || []).slice(0, 3).map((s) => `${s.data} ${s.nome} (${s.series}s)`),
    progressaoCarga: (base.treinos.progressaoCarga || []).slice(0, 4).map((p) => `${p.exercicio}: ${p.cargaAtualKg}kg${p.deltaKg ? ` (${p.deltaKg > 0 ? '+' : ''}${p.deltaKg})` : ''}`),
    fadigados: (base.treinos.fadiga?.fadigados || []).slice(0, 4),
    gruposAtrasados: (base.treinos.gruposAtrasados || []).slice(0, 4),
    proximoTreino: base.treinos.proximoTreino?.nome || null,
  } : null;

  const corpo = base.corpo ? {
    dobras: base.corpo.dobras ? { atual: base.corpo.dobras.atual, evolucao: base.corpo.dobras.evolucao } : null,
    medidas: base.corpo.medidas ? { data: base.corpo.medidas.atual?.data, evolucao: base.corpo.medidas.evolucao } : null,
  } : null;

  const mem = base.memoria || { fatos: base.memoriaLonga || [] };
  return {
    nivelDossie: 'resumido',
    perfil: base.perfil || null,
    metas: base.metas || null,
    hoje,
    ultimos7d: u7,
    medias4semanas: m4,
    tendencia3meses: t3,
    treinos: tr,
    equipamentos: base.equipamentos ? { modalidade: base.equipamentos.modalidade, maxHalterKg: base.equipamentos.maxHalterKg } : null,
    corpo,
    exames: base.exames ? { alertas: (base.exames.alertas || []).slice(0, 5) } : null,
    despensa: (base.despensa?.emCasa || base.dieta14d?.despensaEmCasa || []).slice(0, 12),
    prontidao7d: limparPront(base.prontidao7d),
    memoria: {
      fatos: (mem.fatos || []).slice(-12),
      combinadosNutri: (mem.combinadosNutri || []).slice(-4).map((c) => c.resumo || c),
      combinadosPersonal: (mem.combinadosPersonal || []).slice(-4).map((c) => c.resumo || c),
    },
  };
}

// ---------- Exportação em Markdown (1 arquivo por área, para espelhar em repo privado) ----------

const dash = (v, suf = '') => (v == null || v === '' ? '—' : `${v}${suf}`);

/**
 * Gera os arquivos Markdown do dossiê + memória da conta (um arquivo por área),
 * prontos para baixar/espelhar em repositório privado do usuário.
 * Nunca inclui dados de ciclo para contas masculinas e nunca grava no repo público.
 */
export function exportarDossieMarkdown({ dossie = {}, memoria = null, consultas = null, geradoEm = Date.now() } = {}) {
  const dataIso = chaveData(new Date(geradoEm));
  const p = dossie.perfil || {};
  const masc = ehMasculino(p);
  const m = dossie.metas || {};
  const hoje = dossie.hoje || {};
  const u7 = dossie.ultimos7d || {};
  const m4 = dossie.medias4semanas || {};
  const t3 = dossie.tendencia3meses || {};
  const tr = dossie.treinos || {};
  const corpo = dossie.corpo || {};
  const desp = dossie.despensa || {};
  const mem = memoria ? normalizarMemoriaConta(memoria, dossie.contaId || memoria.contaId || 'local') : null;
  const fatos = mem ? mem.fatos : (dossie.memoria?.fatos || dossie.memoriaLonga || []);
  const combNutri = mem ? mem.nutricionista.combinados : (dossie.memoria?.combinadosNutri || []);
  const combPers = mem ? mem.personal.combinados : (dossie.memoria?.combinadosPersonal || []);
  const histNutri = consultas?.nutricionista?.historico || [];
  const histPers = consultas?.personal?.historico || [];

  const mdPerfil = [
    `# Perfil e Metas (${dataIso})`,
    '',
    '## Perfil',
    `- Idade: ${dash(p.idade, ' anos')}`,
    `- Sexo: ${dash(p.sexo)}`,
    `- Altura: ${dash(p.alturaCm, ' cm')}`,
    `- Peso atual: ${dash(p.pesoKg, ' kg')} (variação 14d: ${dash(p.variacao14dKg, ' kg')})`,
    `- Objetivo: ${dash(p.objetivo)}`,
    p.prioridadesMusculares?.length ? `- Prioridades musculares: ${p.prioridadesMusculares.join(', ')}` : '',
    '',
    '## Metas',
    m.atual ? `- Meta atual: ${dash(m.atual.kcal, ' kcal')} · P ${dash(m.atual.protG, ' g')} · C ${dash(m.atual.carbG, ' g')} · G ${dash(m.atual.gordG, ' g')}` : '- Meta atual: não configurada',
    m.diaTreino ? `- Dia de treino: ${dash(m.diaTreino.kcal, ' kcal')} · P ${dash(m.diaTreino.protG, ' g')} · C ${dash(m.diaTreino.carbG, ' g')} · G ${dash(m.diaTreino.gordG, ' g')}` : '',
    m.diaDescanso ? `- Dia de descanso: ${dash(m.diaDescanso.kcal, ' kcal')} · P ${dash(m.diaDescanso.protG, ' g')} · C ${dash(m.diaDescanso.carbG, ' g')} · G ${dash(m.diaDescanso.gordG, ' g')}` : '',
  ].filter((x) => x !== '').join('\n') + '\n';

  const mdNutricao = [
    `# Nutrição (${dataIso})`,
    '',
    '## Hoje',
    `- Consumido: ${dash(hoje.consumido?.kcal, ' kcal')} · P ${dash(hoje.consumido?.protG, ' g')} · C ${dash(hoje.consumido?.carbG, ' g')} · G ${dash(hoje.consumido?.gordG, ' g')} · Fibra ${dash(hoje.consumido?.fibraG, ' g')} · Sódio ${dash(hoje.consumido?.sodioMg, ' mg')}`,
    hoje.falta ? `- Restante: ${dash(hoje.falta.kcal, ' kcal')} · P ${dash(hoje.falta.protG, ' g')} · C ${dash(hoje.falta.carbG, ' g')} · G ${dash(hoje.falta.gordG, ' g')}` : '',
    `- Água: ${dash(hoje.aguaMl, ' mL')} / ${dash(hoje.aguaMetaMl, ' mL')}`,
    ...(hoje.refeicoes?.length ? ['', '### Refeições de hoje', ...hoje.refeicoes.map((r) => `- **${r.nome}** (${r.kcal} kcal, ${r.protG} g P): ${(r.itens || []).join(', ')}`)] : []),
    '',
    '## Últimos 7 dias',
    `- Dias registrados: ${dash(u7.diasRegistrados)}`,
    `- Médias: ${dash(u7.mediaKcal, ' kcal')} · P ${dash(u7.mediaProtG, ' g')} (${dash(u7.protPorKg, ' g/kg')}) · Fibra ${dash(u7.mediaFibraG, ' g')} · Sódio ${dash(u7.mediaSodioMg, ' mg')}`,
    `- Aderência: ${dash(u7.aderenciaPct, '%')} · Qualidade média: ${dash(u7.qualidadeMedia)} · Ultraprocessados: ${dash(u7.ultraPct, '%')} · Plantas/semana: ${dash(u7.plantasUnicas)}`,
    '',
    '## Médias de 4 semanas',
    `- Médias: ${dash(m4.mediaKcal, ' kcal')} · P ${dash(m4.mediaProtG, ' g')} · Aderência ${dash(m4.aderenciaPct, '%')} · Qualidade ${dash(m4.qualidadeMedia)} · TDEE estimado ${dash(m4.tdeeEstimadoKcal, ' kcal')}`,
    m4.microsEmFalta?.length ? `- Micronutrientes em falta: ${m4.microsEmFalta.map((x) => `${x.nome} (${x.pctRef}% da DRI)`).join(', ')}` : '- Micronutrientes em falta: sem déficit claro registrado',
    '',
    '## Tendência de 3 meses',
    `- Peso: ${dash(t3.pesoInicioKg, ' kg')} → ${dash(t3.pesoAtualKg, ' kg')} (Δ ${dash(t3.pesoDelta3mKg, ' kg')}, ritmo ${dash(t3.ritmoSemanalKg, ' kg/sem')})`,
    `- Calorias médias: ${dash(t3.mediaKcal, ' kcal')} · Aderência: ${dash(t3.aderenciaPct, '%')}`,
    '',
    '## Despensa',
    `- Em casa: ${(desp.emCasa || []).join(', ') || 'nenhum item listado'}`,
    desp.acabando?.length ? `- Acabando: ${desp.acabando.join(', ')}` : '',
  ].filter((x) => x !== '').join('\n') + '\n';

  const mdTreino = [
    `# Treino (${dataIso})`,
    '',
    `- Sessões em 28d: ${dash(tr.sessoes28d)} (${dash(tr.mediaPorSemana, '/sem')}) · Volume médio semanal: ${dash(tr.volumeMedioSemanalKg, ' kg')}`,
    `- Próximo treino: ${dash(tr.proximoTreino?.nome)} · Foco sugerido: ${(tr.proximoTreino?.focoHoje || []).join(', ') || '—'}`,
    `- Equipamentos: ${dash(dossie.equipamentos?.modalidade)} (${(dossie.equipamentos?.lista || []).join(', ') || 'padrão'})`,
    '',
    '## Volume semanal por grupo',
    ...(Object.entries(tr.seriesSemanaPorGrupo || {}).length
      ? Object.entries(tr.seriesSemanaPorGrupo).map(([g, s]) => `- ${g}: ${s} séries`)
      : ['- Sem volume registrado na última semana']),
    '',
    '## Fadiga e grupos atrasados',
    `- Fadigados agora: ${(tr.fadiga?.fadigados || []).join(', ') || 'nenhum'}`,
    `- Abaixo do mínimo (MEV): ${(tr.gruposAtrasados || []).join(', ') || 'nenhum'}`,
    '',
    '## Progressão de carga',
    ...(tr.progressaoCarga?.length
      ? tr.progressaoCarga.map((x) => `- ${x.exercicio}: ${dash(x.cargaAtualKg, ' kg')} (1RM est. ${dash(x.rm1EstKg, ' kg')}${x.deltaKg != null ? `, Δ ${x.deltaKg > 0 ? '+' : ''}${x.deltaKg} kg` : ''})`)
      : ['- Sem histórico suficiente para progressão']),
    '',
    '## Treinos recentes',
    ...(tr.recentes?.length
      ? tr.recentes.map((s) => `- **${s.data} · ${s.nome}** (${s.series} séries, ${s.volumeKg} kg): ${(s.exercicios || []).join('; ')}`)
      : ['- Nenhum treino recente']),
  ].join('\n') + '\n';

  const mdCorpoExames = [
    `# Corpo e Exames (${dataIso})`,
    '',
    '## Dobras cutâneas',
    corpo.dobras?.atual
      ? `- Última (${corpo.dobras.atual.data} · ${corpo.dobras.atual.protocolo}): soma ${dash(corpo.dobras.atual.somaMm, ' mm')}, gordura ${dash(corpo.dobras.atual.pctGordura, '%')}, MM ${dash(corpo.dobras.atual.massaMagraKg, ' kg')}, MG ${dash(corpo.dobras.atual.massaGordaKg, ' kg')}`
      : '- Nenhuma avaliação de dobras registrada',
    corpo.dobras?.evolucao
      ? `- Evolução vs ${corpo.dobras.evolucao.anteriorData}: Δ soma ${dash(corpo.dobras.evolucao.deltaSomaMm, ' mm')}, Δ %G ${dash(corpo.dobras.evolucao.deltaPctG, ' pp')}, Δ MM ${dash(corpo.dobras.evolucao.deltaMassaMagraKg, ' kg')}`
      : '',
    '',
    '## Circunferências',
    corpo.medidas?.atual
      ? `- Última (${corpo.medidas.atual.data}): ${Object.entries(corpo.medidas.atual.valoresCm || {}).map(([k, v]) => `${k} ${v} cm`).join(', ')}`
      : '- Nenhuma circunferência registrada',
    corpo.medidas?.evolucao
      ? `- Evolução vs ${corpo.medidas.evolucao.anteriorData}: ${Object.entries(corpo.medidas.evolucao.deltasCm || {}).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v} cm`).join(', ')}`
      : '',
    '',
    '## Prontidão (7 dias)',
    `- Dias de plantão: ${dash(dossie.prontidao7d?.diasPlantao ?? 0)}`,
    `- Noites de sono ruim: ${dash(dossie.prontidao7d?.noitesSonoRuim ?? 0)}`,
    `- Dores relatadas: ${(dossie.prontidao7d?.dores || []).join(', ') || 'nenhuma'}`,
    ...(!masc && dossie.prontidao7d?.cicloAtual ? [`- Ciclo atual: ${dossie.prontidao7d.cicloAtual}`] : []),
    '',
    '## Exames laboratoriais',
    ...(dossie.exames?.ultimos
      ? Object.entries(dossie.exames.ultimos).map(([id, ex]) => `- ${id}: ${ex.valor} ${ex.unidade || ''} (${ex.status || 'ok'}, ${ex.data || ''})`)
      : ['- Nenhum exame registrado']),
    ...(dossie.exames?.alertas?.length ? ['', '### Alertas de exames', ...dossie.exames.alertas.map((a) => `- ${a}`)] : []),
  ].filter((x) => x !== '').join('\n') + '\n';

  const formatarConsultasMd = (lista) => (lista.length
    ? lista.slice(0, 10).flatMap((c) => [
        `### ${c.data || 'Consulta'} (${c.motorRotulo || c.motor || 'IA'})`,
        `- **Foi bem:** ${(c.foiBem || []).join('; ') || '—'}`,
        `- **Corrigir:** ${(c.corrigir || []).join('; ') || '—'}`,
        `- **Foco:** ${c.foco || '—'}`,
        '',
      ])
    : ['- Nenhuma consulta periódica registrada ainda.']);

  const mdMemNutri = [
    `# Memória do Nutricionista (${dataIso})`,
    '',
    '## Fatos duráveis da conta',
    ...(fatos.length ? fatos.map((f) => `- ${f}`) : ['- Nenhum fato salvo']),
    '',
    '## Combinados e decisões do Nutricionista',
    ...(combNutri.length ? combNutri.map((c) => `- ${c.data ? `[${c.data}] ` : ''}${c.resumo || c}`) : ['- Nenhum combinado registrado']),
    '',
    '## Histórico de consultas periódicas',
    ...formatarConsultasMd(histNutri),
  ].join('\n') + '\n';

  const mdMemPersonal = [
    `# Memória do Personal (${dataIso})`,
    '',
    '## Fatos duráveis da conta',
    ...(fatos.length ? fatos.map((f) => `- ${f}`) : ['- Nenhum fato salvo']),
    '',
    '## Combinados e decisões do Personal',
    ...(combPers.length ? combPers.map((c) => `- ${c.data ? `[${c.data}] ` : ''}${c.resumo || c}`) : ['- Nenhum combinado registrado']),
    '',
    '## Histórico de consultas periódicas',
    ...formatarConsultasMd(histPers),
  ].join('\n') + '\n';

  return [
    { arquivo: '01-perfil-e-metas.md', titulo: 'Perfil e metas', conteudo: mdPerfil },
    { arquivo: '02-nutricao.md', titulo: 'Nutrição', conteudo: mdNutricao },
    { arquivo: '03-treino.md', titulo: 'Treino', conteudo: mdTreino },
    { arquivo: '04-corpo-e-exames.md', titulo: 'Corpo e exames', conteudo: mdCorpoExames },
    { arquivo: '05-memoria-nutricionista.md', titulo: 'Memória do Nutricionista', conteudo: mdMemNutri },
    { arquivo: '06-memoria-personal.md', titulo: 'Memória do Personal', conteudo: mdMemPersonal },
  ];
}
