// views/treino.js — Aba Treino no padrão Hevy OLED (Rotinas · Corpo · Histórico + Sessão Ativa + Detalhe).

import { db } from '../db.js';
import { estado, salvarConfig, lerDia, gravarDia, pesoAtual } from '../state.js';
import { htmlFaixaProjeto, folhaProjeto } from './projeto-ui.js';
import { ic } from '../icones.js';
import { topo, esc, $, aviso, abrirFolha, fecharFolha, vibrar, confirmar } from '../ui.js';
import { chaveData, somarDias, fmtData, fmtNum, lerNumero } from '../utils.js';
import {
  EQUIPAMENTOS, EQUIPAMENTOS_PADRAO, MODALIDADES_TREINO, MODELOS_ROTINA_MODALIDADE,
  METAS_VOLUME_PRESETS, ROTINAS_PADRAO_INFERIOR,
  SUBMUSCULOS, SUBMUSCULO_POR_ID, ROTINAS_PADRAO, montarCatalogo, carregarExtrasRepcount, buscarExercicio,
  compativelComEquipamentos, formatarNomeExercicio,
} from '../exercicios.js';
import {
  calcular1RM, calcularAnilhas, volumeSessao, ordenarSessoes, ultimaExecucao,
  sugerirProximaCarga, calcularFadigaSubmusculos, calcularFadigaAoVivo, detectarNegligenciados,
  gerarSugestaoTreino, resumoSessao, importarHevyCSV, extrairRotinasDoHistorico,
  decodificarCsvBytes, limparTextoCorrompido, contarSeriesPorGrupo,
  calcularFimSugerido, gerarSeriesAquecimento, equivalentesExercicio, reordenarExerciciosSessao,
} from '../treino.js';
import { lerSessaoAuth } from '../auth.js';
import { renderMapaMuscular, renderMiniMapa, renderAvatarMuscular, resumirPorGrupoMuscular, ligarFallbackMapa } from '../mapa-muscular.js';
import {
  ABAS_TREINO_PADRAO, CARTOES_TREINOS_PADRAO, mesclarOrdemTreino,
  calcularTreinoHoje, assinaturaTreinoHoje,
} from '../treino-hoje.js';
import { ligarArrastar } from '../arrastar.js';
import {
  criarMesociclo, mesocicloStatus, avaliarFeedbackRP, historicoExercicio,
  recordesPorRepeticao, historicoDetalhadoExercicio,
  graficoExercicioSVG, avaliarForcaRelativa, gradeConsistenciaTreino,
} from '../treino-pro.js';
import { imagensExercicio, instrucoesExercicio, REPCOUNT_SLUGS } from '../exercicios-midia.js';
import { renderEspecialista } from './especialista-ui.js';

const CHAVE_ATIVO = 'treinoAtivo';
const TIPOS_SERIE = ['trabalho', 'aquec', 'falha', 'drop'];
const TIPO_LABEL = { aquec: 'A', falha: 'F', drop: 'D' };
const TIPO_NOME = { trabalho: 'Trabalho', aquec: 'Aquecimento', falha: 'Falha', drop: 'Drop-set' };

let telaEl = null;
let sessoesCache = [];
let rotinasCache = [];
let sessaoAtiva = null;
let fadigaAtual = {};
let pesoRecente = 0;
let subAbaHome = 'rotinas';
let modoMultiMapa = false;
let selecionadosMapa = new Set();
let timerDescanso = null;   // { fimMs, totalS }
let intervaloRelogio = null;
let intervaloDemo = null;
let cacheTreinoHoje = { sig: '', dados: null };
let perguntaPersonalPendente = null;
let hojeRenderSeq = 0;

const ABAS_TREINO_ROTULO = {
  rotinas: 'Treinos',
  corpo: 'Corpo',
  personal: 'Personal',
  historico: 'Histórico',
};
const ordemAbasAtual = () => mesclarOrdemTreino(ABAS_TREINO_PADRAO, cfgTreino().ordemAbas);
const ordemCartoesTreinosAtual = () => mesclarOrdemTreino(CARTOES_TREINOS_PADRAO, cfgTreino().ordemCartoes);
const salvarOrdemTreino = (campo, novaOrdem) => {
  estado.config.treino = { ...(estado.config.treino || {}), [campo]: novaOrdem };
  salvarConfig().catch(() => {});
};

function pararDemo() {
  if (intervaloDemo) { clearInterval(intervaloDemo); intervaloDemo = null; }
}

function avatarExHtml(def, exId, nome, tamanho = 44) {
  const realDef = def || (exId ? buscarExercicio(exId, catalogoAtual()) : null);
  const midia = exId ? imagensExercicio(exId, def?.nome || nome) : null;
  if (midia?.repcountSlug && midia.thumb) {
    return `<span class="hv-ex-ava rc-ava" style="width:${tamanho}px;height:${tamanho}px" data-rc-id="${esc(exId)}" data-rc-sz="${tamanho}"><img src="${esc(midia.thumb)}" alt="" loading="lazy" decoding="async"></span>`;
  }
  return renderAvatarMuscular(realDef, tamanho);
}

function ligarFallbackAvatares(raiz) {
  if (!raiz?.querySelectorAll) return;
  const cat = catalogoAtual();
  raiz.querySelectorAll('.hv-ex-ava.rc-ava img').forEach((img) => {
    img.onerror = () => {
      const wrap = img.closest('.hv-ex-ava.rc-ava');
      if (!wrap) return;
      const exId = wrap.dataset.rcId;
      const sz = Number(wrap.dataset.rcSz) || 44;
      const def = exId ? buscarExercicio(exId, cat) : null;
      wrap.outerHTML = renderAvatarMuscular(def, sz);
    };
  });
}

// ---------- Helpers de persistência ----------

const recalcularFadigaAtual = () => {
  fadigaAtual = calcularFadigaAoVivo(sessoesCache, sessaoAtiva, Date.now(), catalogoAtual());
  return fadigaAtual;
};

const lerAtivo = () => { try { return JSON.parse(localStorage.getItem(CHAVE_ATIVO) || 'null'); } catch { return null; } };
let saveListenersAtivo = false;
const gravarAtivo = (s, { tocarAtividade = false } = {}) => {
  const agora = Date.now();
  const payload = s ? { ...s, ...(tocarAtividade ? { ultimaAtividadeMs: agora } : {}), _salvoEm: agora } : null;
  sessaoAtiva = payload;
  recalcularFadigaAtual();
  try {
    if (payload) localStorage.setItem(CHAVE_ATIVO, JSON.stringify(payload));
    else localStorage.removeItem(CHAVE_ATIVO);
  } catch {}
  try { if (typeof window !== 'undefined') window.dispatchEvent(new Event('dieta-treino-ativo')); } catch {}
  // Espelho offline no IndexedDB para sobreviver a reload/limpeza de cache do app (silenciado em db.js para não disparar Drive)
  try {
    if (payload) db.put('kv', CHAVE_ATIVO, payload).catch(() => {});
    else db.del('kv', CHAVE_ATIVO).catch(() => {});
  } catch {}
};

const paraDatetimeLocal = (ms) => {
  const d = new Date(Number(ms) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const deDatetimeLocal = (str) => {
  if (!str) return NaN;
  const [dt, hr] = str.split('T');
  if (!dt || !hr) return NaN;
  const [y, m, d] = dt.split('-').map(Number);
  const [H, M] = hr.split(':').map(Number);
  if (![y, m, d, H, M].every(Number.isFinite)) return NaN;
  return new Date(y, m - 1, d, H, M, 0, 0).getTime();
};
const fmtHoraHHMM = (ms) => {
  const d = new Date(Number(ms) || Date.now());
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const fmtDuracaoHumana = (ms) => {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r ? `${h}h ${r}min` : `${h}h`;
};

function garantirListenersSaida() {
  if (saveListenersAtivo || typeof window === 'undefined') return;
  saveListenersAtivo = true;
  const persistir = () => {
    if (!sessaoAtiva) return;
    try { localStorage.setItem(CHAVE_ATIVO, JSON.stringify({ ...sessaoAtiva, _salvoEm: Date.now() })); } catch {}
    try { db.put('kv', CHAVE_ATIVO, { ...sessaoAtiva, _salvoEm: Date.now() }).catch(() => {}); } catch {}
  };
  window.addEventListener('pagehide', persistir);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistir(); });
}

function propagarParaProximasSeries(ex, ei, si, campo, valor) {
  if (!ex?.series?.length) return;
  const flag = campo === 'kg' ? '_editKg' : '_editReps';
  for (let j = si + 1; j < ex.series.length; j += 1) {
    const prox = ex.series[j];
    if (!prox || prox.feita || prox.tipo === 'aquec' || prox[flag]) continue;
    prox[campo] = valor;
    const inp = telaEl?.querySelector?.(`[data-campo="${campo}:${ei}:${j}"]`);
    if (inp) inp.value = valor === '' ? '' : (campo === 'kg' ? fmtKg(valor) : String(valor));
  }
}

function renderResumoGruposSessao(sessao, cat) {
  const porGrupoFeitas = contarSeriesPorGrupo(sessao, cat, { incluirNaoFeitas: false });
  const porGrupoTotal = contarSeriesPorGrupo(sessao, cat, { incluirNaoFeitas: true });
  return Object.entries(porGrupoTotal)
    .filter(([, tot]) => tot > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([g, tot]) => {
      const f = porGrupoFeitas[g] || 0;
      const gCurto = g.replace('Peitoral', 'Peito');
      return `<span class="hv-grp-chip"><b>${fmtKg(f)}/${fmtKg(tot)}</b> ${esc(gCurto)}</span>`;
    }).join('');
}

const equipsUsuario = () => (Array.isArray(estado.config.equipamentosCasa) && estado.config.equipamentosCasa.length
  ? estado.config.equipamentosCasa : EQUIPAMENTOS_PADRAO);
const cfgTreino = () => {
  const auth = lerSessaoAuth();
  const presetPadrao = auth?.perfilPadrao === 'inferior' ? 'inferior' : 'superior';
  return {
    barraKg: 20, anilhas: [25, 20, 15, 10, 5, 3, 2, 1], descansoCompostoS: 180, descansoIsoladorS: 180,
    cicloPadraoS: 180, // 3 min por série (execução + descanso, padrão Mi Band)
    modalidade: 'academia_casa', qtdHalteres: 2, maxHalterKg: 24,
    presetVolume: presetPadrao,
    metasVolume: { ...METAS_VOLUME_PRESETS[presetPadrao].metas },
    exerciciosCustom: [], mesociclo: null, notasExercicios: {}, feedbacksRP: {},
    ...(estado.config.treino || {}),
  };
};
const metasVolumeAtual = () => ({ ...METAS_VOLUME_PRESETS.superior.metas, ...(cfgTreino().metasVolume || {}) });
const equipOptsUsuario = () => {
  const c = cfgTreino();
  return { qtdHalteres: c.qtdHalteres === 1 ? 1 : 2, maxHalterKg: Number(c.maxHalterKg) > 0 ? Number(c.maxHalterKg) : null };
};
const rotuloModalidadeAtual = () => {
  const c = cfgTreino();
  const mod = MODALIDADES_TREINO[c.modalidade] || MODALIDADES_TREINO.academia_casa;
  if (c.modalidade === 'halteres_corpo') {
    const q = c.qtdHalteres === 1 ? '1 halter' : '2 halteres';
    const kg = Number(c.maxHalterKg) > 0 ? ` ≤ ${fmtKg(c.maxHalterKg)} kg` : '';
    return `${q}${kg} + corpo`;
  }
  return `${mod.nome} · ${equipsUsuario().length} equip.`;
};
const catalogoAtual = () => montarCatalogo(cfgTreino().exerciciosCustom);

let dadosAlteradoEm = null;
let prontidaoRecenteCache = [];
async function carregarDados(forcar = false) {
  const mark = (() => { try { return localStorage.getItem('alteradoEm') || ''; } catch { return ''; } })();
  if (!forcar && dadosAlteradoEm !== null && mark === dadosAlteradoEm && rotinasCache.length) return;
  const hoje = chaveData();
  const [ws, rs, pAtual, dHoje, dOntem] = await Promise.all([
    db.getAll('workouts'),
    db.getAll('routines'),
    pesoAtual().catch(() => 0),
    lerDia(hoje).catch(() => null),
    lerDia(somarDias(hoje, -1)).catch(() => null),
  ]);
  prontidaoRecenteCache = [dHoje, dOntem].filter(Boolean).map((d) => ({
    data: d.data,
    sono: d.prontidao?.sono || (d.tags?.includes('sono') ? 'ruim' : null),
    plantao: !!(d.prontidao?.plantao || d.tags?.includes('plantao')),
    dor: d.prontidao?.dor || '',
    ciclo: d.prontidao?.ciclo || null,
  }));
  pesoRecente = pAtual || estado.perfil?.peso || 0;
  sessoesCache = ordenarSessoes(ws.map(([, v]) => v).filter(Boolean).map((s) => ({
    ...s,
    nome: limparTextoCorrompido(s.nome || 'Treino') || 'Treino',
  })));
  const salvas = rs.map(([, v]) => v).filter(Boolean);
  if (!salvas.length) {
    const padroes = lerSessaoAuth()?.perfilPadrao === 'inferior' ? ROTINAS_PADRAO_INFERIOR : ROTINAS_PADRAO;
    for (const r of padroes) await db.put('routines', r.id, r);
    rotinasCache = [...padroes];
  } else {
    rotinasCache = salvas.map((r) => ({ ...r, nome: limparTextoCorrompido(r.nome) }));
  }
  recalcularFadigaAtual();
  dadosAlteradoEm = (() => { try { return localStorage.getItem('alteradoEm') || ''; } catch { return ''; } })();
}

const fmtTempo = (seg) => {
  const s = Math.max(0, Math.floor(seg));
  const m = Math.floor(s / 60), r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
};

const fmtDurCurta = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

const fmtKg = (v) => fmtNum(Math.round((Number(v) || 0) * 100) / 100);
const fmtDescanso = (s) => (!s ? '--' : s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`);

function inicialEx(def, nome) {
  const cat = def?.categoria || '';
  if (cat) return cat.slice(0, 2).toUpperCase();
  return String(nome || 'EX').slice(0, 2).toUpperCase();
}

function calcularDestaquesSessao(sessao, cat) {
  const destaques = {};
  const seriesSub = {};
  for (const ex of sessao?.exercicios || []) {
    const def = buscarExercicio(ex.id, cat);
    if (!def?.submusculos) continue;
    const feitas = (ex.series || []).filter((s) => s.feita && s.tipo !== 'aquec').length;
    for (const [id, peso] of Object.entries(def.submusculos)) {
      if (peso >= 0.75) destaques[id] = 'primario';
      else if (!destaques[id]) destaques[id] = 'secundario';
      if (feitas > 0) seriesSub[id] = (seriesSub[id] || 0) + feitas * peso;
    }
  }
  return { destaques, seriesSub };
}

// ---------- Entrypoint ----------

export async function render(tela) {
  const seqNav = tela?.dataset?.navSeq || '';
  telaEl = tela;
  garantirListenersSaida();
  const localAtivo = lerAtivo();
  const idbAtivo = await db.get('kv', CHAVE_ATIVO).catch(() => null);
  sessaoAtiva = (idbAtivo && (!localAtivo || (idbAtivo._salvoEm || 0) > (localAtivo._salvoEm || 0)))
    ? idbAtivo
    : localAtivo;
  if (sessaoAtiva && sessaoAtiva !== localAtivo) {
    try { localStorage.setItem(CHAVE_ATIVO, JSON.stringify(sessaoAtiva)); } catch {}
  }
  await carregarDados();
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  // A8: treino ativo que já existe em workouts (concluído em outro aparelho ou antes) não pode ressuscitar
  if (sessaoAtiva && sessoesCache.some((w) => w.id === sessaoAtiva.id)) {
    gravarAtivo(null);
  }
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const abaQ = qs.get('aba');
  const pergQ = qs.get('q');
  const querConcluir = qs.get('concluir') === '1';
  if (abaQ && ABAS_TREINO_ROTULO[abaQ]) subAbaHome = abaQ;
  if (pergQ) perguntaPersonalPendente = pergQ;
  if (!querConcluir && (abaQ || pergQ)) history.replaceState(null, '', '#treino');
  if (sessaoAtiva && (querConcluir || !abaQ)) {
    desenharSessao();
    if (querConcluir) {
      const fimSug = Number(qs.get('fim')) || null;
      history.replaceState(null, '', '#treino');
      finalizarSessao({ fimSugeridoMs: fimSug });
    }
  } else {
    desenharHome();
  }
}

// ---------- Home do Treino (3 sub-abas: Rotinas | Corpo | Histórico) ----------

function desligarArrastaveis(raiz) {
  if (!raiz) return;
  raiz._desligarArrastar?.();
  raiz.querySelectorAll?.('#hv-ex-lista, #tr-subtabs, #tr-treinos-cards, #rt-ex-lista').forEach((el) => el._desligarArrastar?.());
}

function desenharHome() {
  pararRelogios();
  desligarArrastaveis(telaEl);
  recalcularFadigaAtual();
  hojeRenderSeq += 1;
  const seqAtual = hojeRenderSeq;
  const topoEl = $('#topo');
  if (topoEl) topoEl.onclick = null;
  telaEl.oninput = null;
  telaEl.onpointerdown = null;
  telaEl.onpointermove = null;
  telaEl.onpointerup = null;
  telaEl.onpointercancel = null;
  topo('<h1 class="esq">Treino</h1>');

  const abasOrd = ordemAbasAtual();
  const tabsHtml = `<div class="subtabs" id="tr-subtabs" role="tablist" aria-label="Seções de Treino">
    ${abasOrd.map((id) => `<button type="button" role="tab" data-tr-aba="${id}" aria-selected="${subAbaHome === id}">${ABAS_TREINO_ROTULO[id] || id}</button>`).join('')}
  </div>`;

  let corpoHtml = '';
  if (subAbaHome === 'rotinas') corpoHtml = htmlAbaRotinas();
  else if (subAbaHome === 'corpo') corpoHtml = htmlAbaCorpo();
  else if (subAbaHome === 'personal') corpoHtml = '<div id="tr-personal-box"></div>';
  else corpoHtml = htmlAbaHistorico();

  telaEl.innerHTML = `<div class="tr-wrap">${tabsHtml}${corpoHtml}</div>`;
  ligarFallbackMapa(telaEl);
  ligarEventosHome();
  ligarArrastarTreino();

  if (subAbaHome === 'rotinas') agendarTreinoHoje(seqAtual);
  if (subAbaHome === 'personal') {
    const cat = catalogoAtual();
    const pIni = perguntaPersonalPendente;
    perguntaPersonalPendente = null;
    renderEspecialista($('#tr-personal-box', telaEl), {
      papel: 'personal',
      catalogo: cat,
      rotinas: () => rotinasCache,
      perguntaInicial: pIni,
      aoIniciarTreino: async (ts) => {
        const optsEq = equipOptsUsuario();
        const exs = (ts.exercicios || []).map((it) => {
          const def = buscarExercicio(it.id, cat);
          if (!def) return null;
          const rMin = Math.max(1, Math.min(30, Math.round(Number(it.repsMin) || def.faixaReps?.[0] || 8)));
          const rMax = Math.max(rMin, Math.min(40, Math.round(Number(it.repsMax) || def.faixaReps?.[1] || 12)));
          const faixa = [rMin, rMax];
          const qtdSer = Math.max(1, Math.min(8, Math.round(Number(it.series) || 3)));
          const sug = sugerirProximaCarga(def.id, sessoesCache, faixa, { equipamentos: def.equipamentos || [], maxHalterKg: optsEq.maxHalterKg });
          const limKg = optsEq.maxHalterKg && def.equipamentos?.includes('halteres') ? optsEq.maxHalterKg : null;
          const kgIni = limKg ? Math.min(sug?.kg ?? 0, limKg) : (sug?.kg ?? 0);
          return {
            id: def.id,
            nome: def.nome,
            faixaReps: faixa,
            descansoS: it.descansoS ?? cfgTreino().cicloPadraoS ?? 180,
            ...(it.motivo ? { motivo: it.motivo } : {}),
            ...(it.execucao || def.dica ? { dicaExecucao: it.execucao || def.dica } : {}),
            series: Array.from({ length: qtdSer }, () => ({ tipo: 'trabalho', kg: kgIni, reps: sug?.reps ?? faixa[0], rir: '', feita: false })),
          };
        }).filter(Boolean);
        if (!exs.length) return aviso('Nenhum exercício válido encontrado na sugestão.');
        await iniciarSessao({ nome: ts.nome || 'Treino Personal IA', exercicios: exs });
      },
      aoAtualizarRotina: async (ts) => {
        const alvo = rotinasCache.find((r) => r.id === ts.rotinaAlvoId);
        if (!alvo) return aviso('Rotina alvo não encontrada.');
        const exs = (ts.exercicios || []).map((it) => {
          const def = buscarExercicio(it.id, cat);
          if (!def) return null;
          const rMin = Math.max(1, Math.min(30, Math.round(Number(it.repsMin) || def.faixaReps?.[0] || 8)));
          const rMax = Math.max(rMin, Math.min(40, Math.round(Number(it.repsMax) || def.faixaReps?.[1] || 12)));
          return {
            id: def.id,
            series: Math.max(1, Math.min(8, Math.round(Number(it.series) || 3))),
            faixaReps: [rMin, rMax],
          };
        }).filter(Boolean);
        if (!exs.length) return aviso('Nenhum exercício válido para atualizar.');
        if (!(await confirmar(`Substituir os exercícios da rotina "${limparTextoCorrompido(alvo.nome)}" pelos ${exs.length} exercícios sugeridos pelo Personal IA?`, { titulo: 'Atualizar rotina', ok: 'Atualizar' }))) return;
        const antes = structuredClone(alvo);
        const atualizada = {
          ...alvo,
          descricao: ts.objetivoBloco || alvo.descricao || '',
          exercicios: exs,
        };
        await db.put('routines', atualizada.id, atualizada);
        await carregarDados(true);
        aviso(`Rotina "${limparTextoCorrompido(atualizada.nome)}" atualizada.`, {
          acao: async () => { await db.put('routines', antes.id, antes); await carregarDados(true); aviso('Rotina anterior restaurada.'); },
        });
      },
      aoAplicarAjusteTreino: async (aj) => {
        if (!aj || (!aj.iniciarDeload && !aj.metasVolume?.length)) return;
        const partes = [];
        if (aj.iniciarDeload) partes.push('iniciar semana de deload (7 dias)');
        if (aj.metasVolume?.length) partes.push(`ajustar metas semanais de ${aj.metasVolume.map((m) => `${m.grupo} (${m.seriesSemana})`).join(', ')}`);
        if (!(await confirmar(`Aplicar recomendação do Personal IA: ${partes.join(' e ')}?`, { titulo: 'Ajustar planejamento', ok: 'Aplicar' }))) return;
        const cfgAntes = structuredClone(cfgTreino());
        const novoCfg = { ...cfgTreino() };
        if (aj.metasVolume?.length) {
          const metas = { ...metasVolumeAtual() };
          aj.metasVolume.forEach((m) => { metas[m.grupo] = Math.max(4, Math.min(24, Math.round(m.seriesSemana))); });
          novoCfg.metasVolume = metas;
        }
        if (aj.iniciarDeload) {
          const mesoAtual = novoCfg.mesociclo;
          if (mesoAtual?.semanasAcumulo) {
            const ac = Math.max(3, Math.min(8, Number(mesoAtual.semanasAcumulo) || 4));
            novoCfg.mesociclo = { ...mesoAtual, inicio: somarDias(chaveData(), -(ac * 7)) };
          } else {
            novoCfg.mesociclo = criarMesociclo({ nome: 'Deload (Personal IA)', semanasAcumulo: 3, inicio: somarDias(chaveData(), -21) });
          }
        }
        estado.config.treino = novoCfg;
        await salvarConfig();
        aviso('Planejamento de treino atualizado.', {
          acao: async () => { estado.config.treino = cfgAntes; await salvarConfig(); aviso('Planejamento anterior restaurado.'); },
        });
      },
      aoSalvarRotina: async (ts) => {
        const exs = (ts.exercicios || []).map((it) => {
          const def = buscarExercicio(it.id, cat);
          if (!def) return null;
          const rMin = Math.max(1, Math.min(30, Math.round(Number(it.repsMin) || def.faixaReps?.[0] || 8)));
          const rMax = Math.max(rMin, Math.min(40, Math.round(Number(it.repsMax) || def.faixaReps?.[1] || 12)));
          return {
            id: def.id,
            series: Math.max(1, Math.min(8, Math.round(Number(it.series) || 3))),
            faixaReps: [rMin, rMax],
          };
        }).filter(Boolean);
        if (!exs.length) return aviso('Nenhum exercício válido para salvar.');
        const novaRot = {
          id: `rot-ia-${Date.now()}`,
          nome: ts.nome || 'Treino Personal IA',
          descricao: ts.objetivoBloco || 'Sugerido pelo Personal IA.',
          exercicios: exs,
        };
        await db.put('routines', novaRot.id, novaRot);
        await carregarDados(true);
        aviso(`Rotina "${novaRot.nome}" salva em Meus treinos.`);
      },
    });
  }
}

function assinaturaHojeAtual() {
  return assinaturaTreinoHoje({
    rotinas: rotinasCache,
    sessoes: sessoesCache,
    prioridades: estado.config.projeto?.prioridades || [],
    feedbacksRP: cfgTreino().feedbacksRP || {},
    memoriaFatos: estado.config.iaMemoria?.fatos || [],
    prontidaoRecente: prontidaoRecenteCache,
    hoje: chaveData(),
  });
}

function htmlCartaoTreinoHojeSkeleton() {
  return `<article class="th-card" aria-busy="true" aria-label="Carregando treino de hoje">
    <div class="th-head">
      <h2>Treino de hoje</h2>
      <span class="th-esq-linha" style="width:92px;height:20px;border-radius:999px"></span>
    </div>
    <div class="th-grid">
      <div class="th-esq-box"></div>
      <div class="th-info">
        <div class="th-esq-linha curta"></div>
        <div class="th-esq-linha"></div>
        <div class="th-esq-linha btn"></div>
        <div class="th-esq-linha curta"></div>
      </div>
    </div>
    <div class="th-esq-linha" style="height:40px;border-radius:12px"></div>
  </article>`;
}

function htmlCartaoTreinoHoje(dados) {
  if (!dados) return htmlCartaoTreinoHojeSkeleton();
  const prox = dados.proximo?.rotina || null;
  const cat = catalogoAtual();
  const nomeProx = prox ? limparTextoCorrompido(prox.nome) : 'Treino inteligente';
  const qtdEx = prox?.exercicios?.length || 0;
  const metaProx = prox
    ? [
      qtdEx ? `${qtdEx} ${qtdEx === 1 ? 'exercício' : 'exercícios'}` : '',
      dados.proximo.diasDesdeProxima === 0
        ? 'feito hoje'
        : dados.proximo.diasDesdeProxima > 0
          ? `há ${dados.proximo.diasDesdeProxima}d`
          : (sessoesCache.length ? 'ainda não feito' : 'pronto para estrear'),
    ].filter(Boolean).join(' · ')
    : `${equipsUsuario().length} equipamentos disponíveis`;

  const badgeCls = dados.diasSemTreinar !== null && dados.diasSemTreinar >= 4
    ? 'alerta'
    : dados.evitar?.length
      ? ''
      : 'ok';
  const badgeTxt = dados.diasSemTreinar !== null && dados.diasSemTreinar >= 4
    ? `${dados.diasSemTreinar}d sem treinar`
    : dados.evitar?.length
      ? `${dados.evitar.length} em recuperação`
      : 'Pronto para treinar';

  const rotuloAcao = sessaoAtiva ? 'Continuar' : 'Começar';
  const focoChips = (dados.foco || []).map((m) => `
    <button type="button" class="th-chip-foco" data-sub="${esc(m.id)}" title="${esc(m.nome)}: ${m.recuperacao}% recuperado">
      <i class="${m.status}" aria-hidden="true"></i>
      <span>${esc(m.curto)}</span>
    </button>`).join('');

  const probsHtml = (dados.problemas || []).length
    ? `<div class="th-probs" aria-label="Alertas atuais">
        ${dados.problemas.map((p) => {
          const attr = p.acao === 'sub' && p.subId
            ? `data-sub="${esc(p.subId)}"`
            : p.acao === 'rotina' && p.rotinaId
              ? `data-ver-rotina="${esc(p.rotinaId)}"`
              : `data-tr-aba="${esc(p.acao === 'personal' ? 'personal' : p.acao === 'historico' ? 'historico' : 'corpo')}"`;
          return `<button type="button" class="th-prob-chip ${p.tom}" ${attr}>${esc(p.rotulo)}</button>`;
        }).join('')}
      </div>`
    : '';

  const previewEx = prox?.exercicios?.slice(0, 2).map((it) => formatarNomeExercicio(buscarExercicio(it.id, cat)?.nome || limparTextoCorrompido(it.nome) || it.id)).join(', ');

  return `<article class="th-card" aria-label="Treino de hoje">
    <div class="th-head">
      <h2>Treino de hoje</h2>
      <span class="th-status-badge ${badgeCls}">${esc(badgeTxt)}</span>
    </div>
    <div class="th-grid">
      <button type="button" class="th-mapa" data-tr-aba="corpo" aria-label="Abrir mapa muscular completo">
        ${renderMapaMuscular(fadigaAtual, { compacto: true, semLegenda: true, interativo: false })}
        <div class="th-mapa-leg" aria-hidden="true">
          <span><i class="ativo"></i>Ativo</span>
          <span><i class="rec"></i>Rec.</span>
          <span><i class="fad"></i>Fad.</span>
          <span><i class="desc"></i>Desc.</span>
        </div>
      </button>
      <div class="th-info">
        <div>
          <div class="th-rotulo">${prox ? 'Próximo da rotina' : 'Sugestão de hoje'}</div>
          <div class="th-nome">${esc(nomeProx)}</div>
          <div class="th-meta">${esc(metaProx || previewEx || 'Monte sua rotina')}</div>
        </div>
        <button type="button" class="hv-btn-azul th-btn-start" ${sessaoAtiva ? 'data-iniciar-vazio' : prox ? `data-iniciar-rotina="${esc(prox.id)}"` : 'data-gerar-auto'}>
          ${ic('play', 'p')} <span>${rotuloAcao}</span>
        </button>
        ${focoChips ? `<div class="th-foco-bloco">
          <span class="th-foco-tit">Focar hoje</span>
          <div class="th-chips">${focoChips}</div>
        </div>` : ''}
      </div>
    </div>
    <div class="th-rec">
      <p>${esc(dados.recomendacao)}</p>
      <div class="th-rec-rodape">
        <span class="th-rec-tag">Análise local · sem IA</span>
        <button type="button" class="th-ask-btn" data-perguntar-personal>${ic('sparkles', 'p')} Perguntar ao personal</button>
      </div>
    </div>
    ${probsHtml}
  </article>`;
}

function agendarTreinoHoje(seqAtual) {
  const sig = assinaturaHojeAtual();
  if (cacheTreinoHoje.sig === sig && cacheTreinoHoje.dados) return;
  const calcular = () => {
    if (seqAtual !== hojeRenderSeq || subAbaHome !== 'rotinas') return;
    const slot = telaEl?.querySelector('#tr-hoje-slot');
    if (!slot) return;
    const dados = calcularTreinoHoje({
      rotinas: rotinasCache,
      sessoes: sessoesCache,
      estadoFadiga: fadigaAtual,
      prioridades: estado.config.projeto?.prioridades || [],
      feedbacksRP: cfgTreino().feedbacksRP || {},
      memoriaFatos: estado.config.iaMemoria?.fatos || [],
      prontidaoRecente: prontidaoRecenteCache,
      hoje: chaveData(),
      agoraMs: Date.now(),
    });
    cacheTreinoHoje = { sig, dados };
    slot.innerHTML = htmlCartaoTreinoHoje(dados);
    ligarFallbackMapa(slot);
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => setTimeout(calcular, 0));
  } else {
    setTimeout(calcular, 0);
  }
}

function ligarArrastarTreino() {
  const tabsEl = telaEl?.querySelector('#tr-subtabs');
  if (tabsEl) {
    ligarArrastar(tabsEl, {
      seletor: '[data-tr-aba]',
      idDe: (el) => el.dataset.trAba || '',
      eixo: 'x',
      atrasoMs: 400,
      ignorarBotoesInternos: false,
      aoReordenar: (novaOrdem) => {
        if (novaOrdem.length === ABAS_TREINO_PADRAO.length) {
          salvarOrdemTreino('ordemAbas', novaOrdem);
          aviso('Ordem das abas salva.');
        }
      },
    });
  }
  const cardsEl = telaEl?.querySelector('#tr-treinos-cards');
  if (cardsEl) {
    ligarArrastar(cardsEl, {
      seletor: '[data-tr-card]',
      idDe: (el) => el.dataset.trCard || '',
      eixo: 'y',
      atrasoMs: 400,
      aoReordenar: (novaOrdem) => {
        if (novaOrdem.length === CARTOES_TREINOS_PADRAO.length) {
          salvarOrdemTreino('ordemCartoes', novaOrdem);
          aviso('Ordem dos cartões salva.');
        }
      },
    });
  }
}

function htmlAbaRotinas() {
  const cat = catalogoAtual();
  const temAtivo = !!sessaoAtiva;
  const sig = assinaturaHojeAtual();
  const dadosHoje = cacheTreinoHoje.sig === sig ? cacheTreinoHoje.dados : null;

  const blocos = {
    hoje: `<section class="tr-bloco-card" data-tr-card="hoje">
      <div id="tr-hoje-slot">${dadosHoje ? htmlCartaoTreinoHoje(dadosHoje) : htmlCartaoTreinoHojeSkeleton()}</div>
    </section>`,
    acoes: `<section class="tr-bloco-card" data-tr-card="acoes">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <button type="button" class="hv-pill" data-equipamentos aria-label="Alterar modalidade e equipamentos de treino">
          ${ic('sliders-horizontal', 'p')} <span>${esc(rotuloModalidadeAtual())}</span>
        </button>
      </div>
      <div class="hv-start-row">
        <button type="button" class="hv-start-empty${temAtivo ? ' ativo' : ''}" data-iniciar-vazio>
          ${temAtivo
            ? `<span>Continuar: ${esc(sessaoAtiva.nome)}</span>${ic('play', 'p')}`
            : `${ic('plus', 'p')}<span>Iniciar treino vazio</span>`}
        </button>
        ${temAtivo ? `<button type="button" class="hv-cancel-btn" data-descartar-home aria-label="Cancelar treino em andamento" title="Cancelar treino">${ic('x', 'p')}</button>` : ''}
      </div>
      <div class="hv-duo">
        <button type="button" class="hv-duo-btn" data-nova-rotina>${ic('notebook-pen', 'p')} Novo treino</button>
        <button type="button" class="hv-duo-btn" data-gerar-auto>${ic('sparkles', 'p')} Montar treino</button>
      </div>
    </section>`,
    rotinas: `<section class="tr-bloco-card" data-tr-card="rotinas">
      <div class="tr-sec-h"><h2>Meus treinos (${rotinasCache.length})</h2>${sessoesCache.length ? `<button type="button" class="tr-link" data-sinc-hevy>${ic('rotate-ccw', 'p')} Enxugar do histórico</button>` : ''}</div>
      <div class="hv-treinos-grid">
      ${rotinasCache.length ? rotinasCache.map((r) => {
        const listaTxt = (r.exercicios || []).map((item) => formatarNomeExercicio(buscarExercicio(item.id, cat)?.nome || limparTextoCorrompido(item.nome) || item.id)).join(', ');
        return `<article class="hv-rotina">
          <div class="hv-rotina-h" data-ver-rotina="${esc(r.id)}" role="button" tabindex="0">
            <b>${esc(limparTextoCorrompido(r.nome))}</b>
            <button type="button" class="hv-rotina-menu" data-editar-rotina="${esc(r.id)}" aria-label="Editar treino ${esc(limparTextoCorrompido(r.nome))}">${ic('ellipsis', 'p')}</button>
          </div>
          <p class="hv-rotina-desc" data-ver-rotina="${esc(r.id)}" role="button" tabindex="0">${esc(listaTxt || r.descricao || 'Sem exercícios ainda')}</p>
          <button type="button" class="hv-btn-azul" data-iniciar-rotina="${esc(r.id)}">Começar treino</button>
        </article>`;
      }).join('') : `<div class="tr-vazio">Nenhum treino salvo ainda. Toque em "Novo treino" acima.</div>`}
      </div>
    </section>`,
  };

  const ordem = ordemCartoesTreinosAtual();
  return `<div class="tr-treinos-cards" id="tr-treinos-cards">${ordem.map((id) => blocos[id] || '').join('')}</div>`;
}

function htmlAbaCorpo() {
  const prios = estado.config.projeto?.prioridades || [];
  const cat = catalogoAtual();
  const negl = detectarNegligenciados(fadigaAtual, equipsUsuario(), cat, 4, prios, equipOptsUsuario());
  const forca = avaliarForcaRelativa(sessoesCache, pesoRecente, estado.perfil?.sexo || 'M');
  const temAtivoComSeries = !!sessaoAtiva && volumeSessao(sessaoAtiva).seriesEfetivas > 0;
  const sessoes7d = sessoesCache.filter((s) => (s.fimMs || s.inicioMs || 0) >= Date.now() - 7 * 86400000);
  const porGrupo7d = contarSeriesPorGrupo(temAtivoComSeries ? [...sessoes7d, sessaoAtiva] : sessoes7d, cat);
  const grupos = resumirPorGrupoMuscular(fadigaAtual, null, { porGrupo7d });
  const metas = metasVolumeAtual();
  const destMapa = modoMultiMapa && selecionadosMapa.size
    ? Object.fromEntries([...selecionadosMapa].map((id) => [id, 'prioritario']))
    : null;

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <button type="button" class="hv-pill${modoMultiMapa ? ' dest' : ''}" data-toggle-multi aria-pressed="${modoMultiMapa}">
        ${ic('layers', 'p')} ${modoMultiMapa ? 'Seleção múltipla ligada' : 'Selecionar vários músculos'}
      </button>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <button type="button" class="tr-link" data-auditar-corpo-ia>${ic('sparkles', 'p')} Auditar equilíbrio</button>
        <button type="button" class="tr-link" data-editar-metas-vol>${ic('sliders-horizontal', 'p')} Ajustar volume</button>
      </div>
    </div>
    ${temAtivoComSeries ? '<span class="tp-badge ok" style="align-self:flex-start">Ao vivo · inclui séries do treino em andamento</span>' : ''}

    <div class="hv-corpo-grid">
      <div class="hv-corpo-esq">
        <section class="tr-mapa-card" aria-label="Mapa muscular e fadiga">
          <div class="tr-sec-h" style="margin:0 0 8px">
            <h2>Distribuição muscular</h2>
            <span class="mudo" style="font-size:12px">${modoMultiMapa ? 'Toque em vários músculos' : 'Toque num músculo'}</span>
          </div>
          ${renderMapaMuscular(fadigaAtual, { destaques: destMapa })}
        </section>

        ${modoMultiMapa ? `<div class="tp-card" style="margin-top:12px">
          ${selecionadosMapa.size
            ? `<div class="tr-radar-lista">${[...selecionadosMapa].map((id) => `<button type="button" class="tr-pilula ativa" data-rem-multi="${id}">${esc(SUBMUSCULO_POR_ID[id]?.curto || id)} ×</button>`).join('')}</div>
               <button type="button" class="hv-btn-azul" data-treinar-multi>${ic('sparkles', 'p')} Montar treino (${selecionadosMapa.size} ${selecionadosMapa.size === 1 ? 'músculo' : 'músculos'})</button>`
            : '<p class="mudo" style="margin:0;font-size:13px">Toque em 2 ou mais regiões no boneco 3D acima para montar um treino combinado.</p>'}
        </div>` : ''}
      </div>

      <div class="hv-corpo-dir">
        <div class="tr-grupo">
          <div class="hv-musc-cab"><span>Músculo</span><span>Recup. · Séries / Meta</span></div>
          ${grupos.map((g) => {
            const metaG = metas[g.grupo] || 12;
            return `<div class="hv-musc-row">
              <b>${esc(g.grupo)}</b>
              <span class="hv-musc-val">
                <i class="hv-dot ${g.status}"></i>
                <span>${g.piorRec < g.recuperacao - 12 ? `mín. ${g.piorRec}%` : `${g.recuperacao}%`}</span>
                <span style="color:var(--txt2)">· ${fmtKg(g.series7d)}/${metaG}</span>
              </span>
            </div>`;
          }).join('')}
        </div>

        ${negl.length ? `<section class="tr-radar" aria-label="Prioridades da semana">
          <div class="tr-radar-top">
            <b>Prioridades da semana</b>
            <button type="button" class="tr-cel-acao sec" data-gerar-auto>${ic('sparkles', 'p')} Montar treino</button>
          </div>
          <p class="mudo" style="margin:0;font-size:var(--fs-13)">Abaixo do volume mínimo nos últimos 7 dias:</p>
          <div class="tr-radar-lista">
            ${negl.map((n) => `<button type="button" class="tr-pilula" data-sub="${n.id}">${esc(n.curto)} · ${fmtKg(n.series7d)}/${n.mev}</button>`).join('')}
          </div>
        </section>` : ''}

        ${forca.levantamentos.length ? `<section class="tp-card" aria-label="Strength Score">
          <div class="tp-score-topo">
            <div class="tp-score-anel" style="--p:${forca.scoreGeral}"><b>${forca.scoreGeral}</b></div>
            <div>
              <b style="font-size:1.05rem;color:var(--txt)">Força geral: ${forca.nivelGeral}</b>
              <div class="mudo" style="font-size:var(--fs-13)">Melhor 1RM ÷ ${fmtKg(pesoRecente)} kg</div>
            </div>
          </div>
          ${forca.levantamentos.map((l) => `<div class="tp-lift">
            <div class="tp-lift-top"><b>${esc(l.nome)} · ${l.nivel}</b><span>${fmtKg(l.rm)} kg (${fmtNum(l.ratio)}×)</span></div>
            <div class="tp-lift-bar"><i style="width:${l.score}%"></i></div>
          </div>`).join('')}
        </section>` : ''}
      </div>
    </div>`;
}

function htmlAbaHistorico() {
  const agora = Date.now();
  const ha7 = agora - 7 * 86400000;
  const ses7 = sessoesCache.filter((s) => (s.fimMs || s.inicioMs || 0) >= ha7);
  const vol7 = ses7.reduce((s, w) => s + volumeSessao(w).volumeKg, 0);
  const meso = cfgTreino().mesociclo;
  const mesoSt = meso ? mesocicloStatus(meso, chaveData()) : null;
  const consist = gradeConsistenciaTreino(sessoesCache, chaveData(), 12);
  const colsHeat = Array.from({ length: 12 }, (_, w) => consist.dias.slice(w * 7, w * 7 + 7));
  const recentes = sessoesCache.slice(0, 8);

  return `
    ${htmlFaixaProjeto(pesoRecente)}

    <section class="tr-resumo" aria-label="Resumo semanal">
      <div class="tr-resumo-p"><b class="num">${ses7.length}</b><span>treinos em 7d</span></div>
      <div class="tr-resumo-s"><b class="num">${fmtNum(Math.round(vol7))} kg</b><span>volume 7d</span></div>
      <div class="tr-resumo-s"><b class="num">${consist.sequenciaSemanas}</b><span>sem. seguidas</span></div>
    </section>

    <section class="tp-card" aria-label="Mesociclo RP">
      <div class="tp-card-h">
        <h2>${mesoSt ? esc(meso.nome) : 'Mesociclo RP'}</h2>
        ${mesoSt
          ? `<span class="tp-badge ${mesoSt.ehDeload ? 'warn' : mesoSt.concluido ? 'ok' : ''}">${mesoSt.faseLabel}${mesoSt.rirAlvo ? ` · RIR ${mesoSt.rirAlvo}` : ''}</span>`
          : `<button type="button" class="tr-cel-acao sec" data-editar-meso>Iniciar ciclo</button>`}
      </div>
      ${mesoSt ? `<div class="tp-meso-sems">${Array.from({ length: mesoSt.totalSemanas }, (_, i) => {
        const w = i + 1;
        const deload = w === mesoSt.totalSemanas;
        const cls = mesoSt.concluido || w < mesoSt.semana ? 'passada' : !mesoSt.naoIniciado && w === mesoSt.semana ? 'atual' : '';
        return `<span class="tp-sem ${deload ? 'deload' : ''} ${cls}">${deload ? 'Deload' : `S${w}`}</span>`;
      }).join('')}</div>
      <p class="mudo" style="margin:0;font-size:var(--fs-13)">${esc(mesoSt.dica)}</p>
      <div style="display:flex;justify-content:flex-end"><button type="button" class="tr-link" data-editar-meso>Ajustar ciclo</button></div>`
      : `<p class="mudo" style="margin:0;font-size:var(--fs-13)">Blocos de 3–6 semanas com RIR progressivo, feedback pós-exercício e Deload.</p>`}
    </section>

    <section class="tp-card" aria-label="Consistência 12 semanas">
      <div class="tp-card-h"><h2>Consistência (12 sem.)</h2><span class="mudo" style="font-size:13px">${consist.totalPeriodo} treinos</span></div>
      <div class="tp-heat">${colsHeat.map((col) => `<div class="tp-heat-col">${col.map((d) => `<span class="tp-heat-cel ${d.treinos >= 2 ? 'n2' : d.treinos === 1 ? 'n1' : ''}" title="${fmtData(d.data)}: ${d.treinos} treino(s)"></span>`).join('')}</div>`).join('')}</div>
    </section>

    <div class="tr-sec-h">
      <h2>Sessões recentes</h2>
      ${recentes.length ? `<span class="mudo" style="font-size:13px">${sessoesCache.length} total</span>` : ''}
    </div>
    <div class="tr-grupo">
      ${recentes.length ? recentes.map((s) => {
        const v = volumeSessao(s);
        return `<button type="button" class="tr-cel" data-ver-sessao="${esc(s.id)}">
          <span class="tr-cel-ic">${ic('dumbbell', 'p')}</span>
          <span class="tr-cel-txt">
            <b>${esc(limparTextoCorrompido(s.nome || 'Treino'))}</b>
            <small>${fmtData(s.data)} · ${v.seriesEfetivas} séries · ${fmtNum(v.volumeKg)} kg</small>
          </span>
          <span class="tr-cel-fim">${ic('chevron-right', 'p')}</span>
        </button>`;
      }).join('') : `<div class="tr-vazio">Nenhum treino registrado ainda. Comece um treino ou importe do Hevy.</div>`}
    </div>

    <div class="tr-sec-h"><h2>Ferramentas</h2></div>
    <div class="tr-grupo">
      <button type="button" class="tr-cel" data-equipamentos>
        <span class="tr-cel-ic">${ic('sliders-horizontal', 'p')}</span>
        <span class="tr-cel-txt"><b>Modalidade e equipamentos</b><small>${esc(rotuloModalidadeAtual())}</small></span>
        <span class="tr-cel-fim">${equipsUsuario().length} ${ic('chevron-right', 'p')}</span>
      </button>
      <button type="button" class="tr-cel" data-anilhas-avulso>
        <span class="tr-cel-ic">${ic('disc', 'p')}</span>
        <span class="tr-cel-txt"><b>Calculadora de anilhas</b><small>Barra ${fmtKg(cfgTreino().barraKg)} kg · montagem por lado</small></span>
        <span class="tr-cel-fim">${ic('chevron-right', 'p')}</span>
      </button>
      <button type="button" class="tr-cel" data-importar-hevy>
        <span class="tr-cel-ic">${ic('upload', 'p')}</span>
        <span class="tr-cel-txt"><b>Importar do Hevy</b><small>Arquivo CSV exportado do app Hevy</small></span>
        <span class="tr-cel-fim">${ic('chevron-right', 'p')}</span>
      </button>
      <button type="button" class="tr-cel" data-catalogo>
        <span class="tr-cel-ic">${ic('search', 'p')}</span>
        <span class="tr-cel-txt"><b>Catálogo de exercícios</b><small>${catalogoAtual().length} exercícios com sub-regiões</small></span>
        <span class="tr-cel-fim">${ic('chevron-right', 'p')}</span>
      </button>
    </div>`;
}

function ligarEventosHome() {
  telaEl.onclick = async (e) => {
    if (e.target.closest('[data-perguntar-personal]')) {
      perguntaPersonalPendente = cacheTreinoHoje.dados?.perguntaPersonal
        || 'O que você recomenda focar no meu treino de hoje?';
      subAbaHome = 'personal';
      return desenharHome();
    }
    const aba = e.target.closest('[data-tr-aba]');
    if (aba) { subAbaHome = aba.dataset.trAba; return desenharHome(); }
    if (e.target.closest('[data-toggle-multi]')) {
      modoMultiMapa = !modoMultiMapa;
      if (!modoMultiMapa) selecionadosMapa.clear();
      return desenharHome();
    }
    if (e.target.closest('[data-auditar-corpo-ia]')) {
      perguntaPersonalPendente = 'Audite meu equilíbrio muscular e volume semanal dos últimos 7 dias, considerando minha fadiga atual e prioridades. Diga se devo ajustar metas de volume por grupo ou fazer deload.';
      subAbaHome = 'personal';
      return desenharHome();
    }
    if (e.target.closest('[data-editar-metas-vol]')) return folhaMetasVolume();
    const remM = e.target.closest('[data-rem-multi]');
    if (remM) { selecionadosMapa.delete(remM.dataset.remMulti); return desenharHome(); }
    if (e.target.closest('[data-treinar-multi]')) {
      const lista = [...selecionadosMapa];
      modoMultiMapa = false;
      selecionadosMapa.clear();
      return iniciarTreinoInteligente('auto', null, lista);
    }
    const sub = e.target.closest('[data-sub]');
    if (sub) {
      if (modoMultiMapa) {
        const id = sub.dataset.sub;
        if (selecionadosMapa.has(id)) selecionadosMapa.delete(id); else selecionadosMapa.add(id);
        return desenharHome();
      }
      return folhaSubmusculo(sub.dataset.sub);
    }
    if (e.target.closest('[data-abrir-projeto]')) return folhaProjeto(desenharHome);
    if (e.target.closest('[data-editar-meso]')) return folhaMesociclo();
    if (e.target.closest('[data-descartar-home]')) {
      if (await confirmar(`Cancelar e descartar "${sessaoAtiva?.nome || 'este treino'}"? As séries não salvas serão perdidas.`, { titulo: 'Cancelar treino', ok: 'Cancelar treino', perigo: true })) {
        timerDescanso = null;
        gravarAtivo(null);
        desenharHome();
      }
      return;
    }
    if (e.target.closest('[data-sinc-hevy]')) return sincronizarRotinasDoHistorico();
    if (e.target.closest('[data-iniciar-vazio]')) return sessaoAtiva ? desenharSessao() : iniciarSessao({ nome: 'Treino livre', exercicios: [] });
    if (e.target.closest('[data-gerar-auto]')) return iniciarTreinoInteligente('auto');
    const irRot = e.target.closest('[data-iniciar-rotina]');
    if (irRot) return iniciarPorRotina(irRot.dataset.iniciarRotina);
    const edRot = e.target.closest('[data-editar-rotina]');
    if (edRot) return folhaEditarRotina(edRot.dataset.editarRotina);
    const verRot = e.target.closest('[data-ver-rotina]');
    if (verRot) return folhaDetalheRotina(verRot.dataset.verRotina);
    if (e.target.closest('[data-nova-rotina]')) return folhaEditarRotina(null);
    const ver = e.target.closest('[data-ver-sessao]');
    if (ver) return folhaDetalheSessao(ver.dataset.verSessao);
    if (e.target.closest('[data-equipamentos]')) return folhaEquipamentos();
    if (e.target.closest('[data-anilhas-avulso]')) return folhaAnilhas(60);
    if (e.target.closest('[data-importar-hevy]')) return folhaImportarHevy();
    if (e.target.closest('[data-catalogo]')) return folhaSeletorExercicio({ modo: 'ver' });
  };
  telaEl.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const sub = e.target.closest('[data-sub]');
      if (sub) { e.preventDefault(); folhaSubmusculo(sub.dataset.sub); return; }
      const vr = e.target.closest('[data-ver-rotina]');
      if (vr && !e.target.closest('[data-editar-rotina]')) { e.preventDefault(); folhaDetalheRotina(vr.dataset.verRotina); }
    }
  };
}

// ---------- Iniciar sessão ----------

function iniciarPorRotina(rotinaId) {
  const rot = rotinasCache.find((r) => r.id === rotinaId);
  if (!rot) return;
  const cat = catalogoAtual();
  const exercicios = rot.exercicios.map((item) => {
    const def = buscarExercicio(item.id, cat);
    const faixa = item.faixaReps || def?.faixaReps || [8, 12];
    const sug = sugerirProximaCarga(item.id, sessoesCache, faixa, {
      equipamentos: def?.equipamentos || [],
      maxHalterKg: equipOptsUsuario().maxHalterKg,
    });
    const ult = ultimaExecucao(item.id, sessoesCache);
    const fb = cfgTreino().feedbacksRP?.[item.id];
    const deltaRP = fb?.deltaSeries || 0;
    const baseQtd = Math.max(1, Number(item.series) || 3);
    const mesoRaw = cfgTreino().mesociclo ? mesocicloStatus(cfgTreino().mesociclo, chaveData()) : null;
    const mesoSt = mesoRaw && !mesoRaw.concluido && !mesoRaw.naoIniciado ? mesoRaw : null;
    const qtd = mesoSt?.ehDeload ? Math.max(1, Math.round(baseQtd * 0.5)) : Math.max(1, Math.min(8, baseQtd + deltaRP));
    const ultTrabalho = (ult?.exercicio?.series || []).filter((s) => s.tipo !== 'aquec');
    const limKg = equipOptsUsuario().maxHalterKg && def?.equipamentos?.includes('halteres') ? equipOptsUsuario().maxHalterKg : null;
    return {
      id: item.id,
      nome: def?.nome || item.nome || item.id,
      faixaReps: faixa,
      descansoS: item.descansoS ?? cfgTreino().cicloPadraoS ?? 180,
      series: Array.from({ length: qtd }, (_, i) => {
        const baseKg = mesoSt?.ehDeload ? Math.round(((sug?.kg ?? ultTrabalho[i]?.kg ?? 0) * 0.75) * 2) / 2 : (sug?.kg ?? ultTrabalho[i]?.kg ?? 0);
        return {
          tipo: 'trabalho',
          kg: limKg ? Math.min(baseKg, limKg) : baseKg,
          reps: sug?.reps ?? ultTrabalho[i]?.reps ?? faixa[0],
          rir: '',
          feita: false,
        };
      }),
    };
  });
  iniciarSessao({ nome: rot.nome, exercicios, rotinaId: rot.id });
}

async function iniciarTreinoInteligente(foco, subId = null, prioridadesExtras = null) {
  const basePrios = estado.config.projeto?.prioridades || [];
  const prios = prioridadesExtras?.length ? [...new Set([...prioridadesExtras, ...basePrios])] : basePrios;
  const exercicios = gerarSugestaoTreino(sessoesCache, equipsUsuario(), catalogoAtual(), {
    foco, subId, qtdExercicios: 5, prioridades: prios, sessaoAtiva, ...equipOptsUsuario(),
  });
  const nome = subId
    ? `Foco: ${SUBMUSCULO_POR_ID[subId]?.curto || 'Região'}`
    : prioridadesExtras?.length
      ? `Foco: ${prioridadesExtras.slice(0, 2).map((id) => SUBMUSCULO_POR_ID[id]?.curto || id).join(' + ')}${prioridadesExtras.length > 2 ? ` +${prioridadesExtras.length - 2}` : ''}`
      : 'Treino inteligente';
  if (await iniciarSessao({ nome, exercicios })) {
    aviso('Treino montado com base científica: hipertrofia, coordenação, fadiga e progressão.');
  }
}

async function iniciarSessao({ nome, exercicios, rotinaId = null }) {
  if (sessaoAtiva) {
    const ok = await confirmar(`Você já tem "${sessaoAtiva.nome}" em andamento. Deseja substituí-lo pelo novo treino?`, { titulo: 'Substituir treino ativo', ok: 'Substituir', perigo: true });
    if (!ok) return false;
  }
  const nova = {
    id: `w-${Date.now()}`,
    nome: nome || 'Treino',
    rotinaId,
    data: chaveData(),
    inicioMs: Date.now(),
    ultimaAtividadeMs: Date.now(),
    exercicios: exercicios || [],
  };
  gravarAtivo(nova, { tocarAtividade: true });
  desenharSessao();
  return true;
}

// ---------- Sessão Ativa (Hevy Print 1 & 2) ----------

function desenharSessao() {
  pararRelogios();
  desligarArrastaveis(telaEl);
  const cat = catalogoAtual();
  recalcularFadigaAtual();
  const { seriesEfetivas } = volumeSessao(sessaoAtiva);
  const seriesTotal = sessaoAtiva.exercicios.reduce((s, e) => s + (e.series || []).filter((x) => x.tipo !== 'aquec').length, 0);
  const { destaques } = calcularDestaquesSessao(sessaoAtiva, cat);

  topo(`<div class="hv-topo-sessao">
    <button type="button" class="ico" data-voltar-home aria-label="Minimizar treino">${ic('chevron-down')}</button>
    <button type="button" class="hv-topo-timer" id="tr-crono-topo" data-editar-inicio aria-label="Editar horário de início">${fmtDurCurta(Date.now() - sessaoAtiva.inicioMs)}</button>
    <button type="button" class="ico" data-descartar aria-label="Cancelar treino" style="color:var(--perigo)">${ic('trash-2')}</button>
    <button type="button" class="ico" data-abrir-timer aria-label="Iniciar timer de descanso">${ic('timer')}</button>
    <button type="button" class="tr-cel-acao" data-finalizar>Concluir</button>
  </div>`);
  $('#topo').onclick = async (e) => {
    if (e.target.closest('[data-editar-inicio]')) return folhaEditarInicioSessao();
    if (e.target.closest('[data-voltar-home]')) { fecharFolha(true); return desenharHome(); }
    if (e.target.closest('[data-descartar]')) {
      if (await confirmar('Cancelar este treino em andamento? As séries não salvas serão perdidas.', { titulo: 'Cancelar treino', ok: 'Cancelar treino', perigo: true })) {
        timerDescanso = null;
        gravarAtivo(null);
        desenharHome();
      }
      return;
    }
    if (e.target.closest('[data-abrir-timer]')) {
      const s = cfgTreino().cicloPadraoS || 180;
      timerDescanso = { fimMs: Date.now() + s * 1000, totalS: s };
      return desenharSessao();
    }
    if (e.target.closest('[data-finalizar]')) return finalizarSessao();
  };

  const mesoRaw = cfgTreino().mesociclo ? mesocicloStatus(cfgTreino().mesociclo, chaveData()) : null;
  const mesoSt = mesoRaw && !mesoRaw.concluido && !mesoRaw.naoIniciado ? mesoRaw : null;
  const notasMap = cfgTreino().notasExercicios || {};
  const fbMap = cfgTreino().feedbacksRP || {};

  telaEl.innerHTML = `<div class="tr-wrap${timerDescanso ? ' com-timer' : ''}">
    <div class="hv-metricas hv-metricas-limpa">
      <div class="hv-met-info">
        <div class="hv-met-item"><span>Séries</span><b id="tr-ser">${seriesEfetivas}/${seriesTotal}</b></div>
        <div class="hv-grp-chips" id="tr-grps">${renderResumoGruposSessao(sessaoAtiva, cat)}</div>
      </div>
      <button type="button" class="hv-dist-btn" data-dist-musc aria-label="Ver distribuição e fadiga muscular ao vivo">
        ${renderMiniMapa(destaques, fadigaAtual)}
        <span>Distribuição</span>
      </button>
    </div>

    ${mesoSt ? `<div style="display:flex;gap:6px;align-items:center"><span class="tp-badge ${mesoSt.ehDeload ? 'warn' : ''}">${mesoSt.ehDeload ? 'Deload · −50% séries / −25% carga' : `${mesoSt.faseLabel} · RIR ${mesoSt.rirAlvo}`}</span></div>` : ''}

    ${sessaoAtiva.exercicios.length > 1 ? '<p class="tr-dica-arraste">Segure e arraste o cabeçalho de um exercício para mudar a posição.</p>' : ''}

    <div class="hv-ex-lista" id="hv-ex-lista">
    ${sessaoAtiva.exercicios.map((ex, ei) => {
      const def = buscarExercicio(ex.id, cat);
      const ult = ultimaExecucao(ex.id, sessoesCache);
      const ultTrab = (ult?.exercicio?.series || []).filter((s) => s.tipo !== 'aquec');
      const sug = sugerirProximaCarga(ex.id, sessoesCache, ex.faixaReps || def?.faixaReps || [8, 12], { equipamentos: def?.equipamentos || [], maxHalterKg: equipOptsUsuario().maxHalterKg });
      const ss = ['A', 'B', 'C'].includes(ex.superserie) ? ex.superserie : '';
      const notaFixa = notasMap[ex.id] || '';
      const fbAtual = fbMap[ex.id];
      let numTrab = 0;
      const descansoTxt = fmtDescanso(ex.descansoS ?? cfgTreino().cicloPadraoS ?? 180);
      const totalSerEx = (ex.series || []).filter((x) => x.tipo !== 'aquec').length;
      const feitasSerEx = (ex.series || []).filter((x) => x.tipo !== 'aquec' && x.feita).length;

      return `<section class="hv-ex${ss ? ` ss-${ss}` : ''}" data-ex="${ei}" data-ex-idx="${ei}">
        <div class="hv-ex-h">
          ${sessaoAtiva.exercicios.length > 1 ? `<span class="hv-ex-alca" aria-hidden="true">${ic('arrow-up-down', 'p')}</span>` : ''}
          ${avatarExHtml(def, ex.id, ex.nome)}
          <button type="button" class="hv-ex-tit" data-det-ex="${esc(ex.id)}">${esc(formatarNomeExercicio(def?.nome || ex.nome))}</button>
          <span class="hv-ex-resumo-drag" aria-hidden="true">${feitasSerEx}/${totalSerEx} séries</span>
          <button type="button" class="hv-ex-more" data-menu-ex="${ei}" aria-label="Opções do exercício">${ic('ellipsis')}</button>
        </div>

        <div class="hv-pills">
          <button type="button" class="hv-pill" data-desc-ex="${ei}" title="Ciclo por série (execução + descanso)">${ic('timer', 'p')} Ciclo: ${descansoTxt}</button>
          <button type="button" class="hv-pill" data-nota-ex="${esc(ex.id)}">${ic('notebook-pen', 'p')} ${notaFixa ? 'Editar nota' : 'Nota'}</button>
          ${ss ? `<span class="hv-pill dest">Supersérie ${ss}</span>` : ''}
          ${fbAtual ? `<span class="hv-pill dest">RP: ${esc(fbAtual.acao)}</span>` : ''}
        </div>

        ${notaFixa ? `<div class="tp-nota-fixa">${esc(notaFixa)}</div>` : ''}
        ${ex.dicaExecucao ? `<div class="hv-exec-dica">${ic('target', 'p')} <span>${esc(ex.dicaExecucao)}${ex.motivo ? ` <b>· ${esc(ex.motivo)}</b>` : ''}</span></div>` : ''}
        ${sug ? `<div class="tr-ex-sug">${ic('sparkles', 'p')} ${esc(sug.motivo)}</div>` : ''}

        <div class="hv-table">
          <div class="hv-cab"><span>Série</span><span>Anterior</span><span>KG</span><span>Reps</span><span>${ic('check', 'p')}</span></div>
          ${ex.series.map((s, si) => {
            const tipoSeguro = TIPO_NOME[s.tipo] ? s.tipo : 'trabalho';
            const antRef = tipoSeguro === 'trabalho' ? ultTrab[numTrab] : null;
            if (tipoSeguro === 'trabalho') numTrab += 1;
            const lbl = TIPO_LABEL[tipoSeguro] || String(numTrab);
            const antTxt = antRef ? `${fmtKg(antRef.kg)}kg×${antRef.reps}` : '—';
            const kgVal = s.kg === '' || s.kg == null ? '' : fmtKg(s.kg);
            const repVal = s.reps === '' || s.reps == null ? '' : esc(String(s.reps));
            return `<div class="hv-row-wrap">
              <div class="hv-del-bg" aria-hidden="true">${ic('trash-2', 'p')} Excluir</div>
              <div class="hv-row${s.feita ? ' feita' : ''}" data-exi="${ei}" data-si="${si}" data-s="${si}">
                <button type="button" class="hv-set-btn ${tipoSeguro}" data-tipo="${ei}:${si}" title="${TIPO_NOME[tipoSeguro]} (toque para alternar)" aria-label="Tipo: ${TIPO_NOME[tipoSeguro]}">${lbl}</button>
                <span class="hv-prev">${s.pr ? `<span class="hv-pr-ico" title="Recorde pessoal" aria-label="Recorde pessoal">${ic('trophy', 'p')}</span>` : ''}<span>${esc(antTxt)}</span></span>
                <div class="hv-num-wrap">
                  <button type="button" class="hv-step-btn" data-step="kg:${ei}:${si}:-2" aria-label="Diminuir kg">−</button>
                  <input class="hv-inp" type="text" inputmode="decimal" value="${kgVal}" data-campo="kg:${ei}:${si}" aria-label="Carga em kg">
                  <button type="button" class="hv-step-btn" data-step="kg:${ei}:${si}:2" aria-label="Aumentar kg">+</button>
                </div>
                <div class="hv-num-wrap">
                  <button type="button" class="hv-step-btn" data-step="reps:${ei}:${si}:-1" aria-label="Diminuir repetições">−</button>
                  <input class="hv-inp" type="text" inputmode="numeric" value="${repVal}" data-campo="reps:${ei}:${si}" aria-label="Repetições">
                  <button type="button" class="hv-step-btn" data-step="reps:${ei}:${si}:1" aria-label="Aumentar repetições">+</button>
                </div>
                <button type="button" class="hv-chk${s.feita ? ' on' : ''}" data-chk="${ei}:${si}" aria-pressed="${!!s.feita}" aria-label="Concluir série">${ic('check', 'p')}</button>
              </div>
            </div>`;
          }).join('')}
        </div>

        <button type="button" class="hv-add-set" data-add-ser="${ei}">${ic('plus', 'p')} Adicionar série</button>
      </section>`;
    }).join('')}
    </div>

    ${!sessaoAtiva.exercicios.length ? `<div class="tr-vazio">Toque em "Adicionar exercício" para montar este treino.</div>` : ''}

    <button type="button" class="tr-btn-largo forte" data-add-ex>${ic('plus', 'p')} Adicionar exercício</button>
    <button type="button" class="tr-btn-largo perigo" data-descartar>${ic('trash-2', 'p')} Descartar treino</button>
  </div>
  ${timerDescanso ? renderTimerHtml() : ''}`;

  ligarFallbackMapa(telaEl);
  ligarFallbackAvatares(telaEl);
  ligarEventosSessao();
  iniciarRelogios();
}

function renderTimerHtml() {
  const restS = Math.max(0, Math.ceil((timerDescanso.fimMs - Date.now()) / 1000));
  return `<div class="tr-timer" id="tr-timer" role="timer" aria-live="polite">
    ${ic('timer', 'p')}
    <b id="tr-timer-val">${fmtTempo(restS)}</b>
    <span>Ciclo</span>
    <button type="button" data-timer-adj="-15">−15s</button>
    <button type="button" data-timer-adj="15">+15s</button>
    <button type="button" data-timer-pular>Pular</button>
  </div>`;
}

function iniciarRelogios() {
  intervaloRelogio = setInterval(() => {
    const crt = $('#tr-crono-topo');
    if (!sessaoAtiva || !crt) return pararRelogios();
    crt.textContent = fmtDurCurta(Date.now() - sessaoAtiva.inicioMs);
    if (timerDescanso) {
      const restS = Math.ceil((timerDescanso.fimMs - Date.now()) / 1000);
      const tv = $('#tr-timer-val');
      if (tv) tv.textContent = fmtTempo(restS);
      if (restS <= 0) {
        timerDescanso = null;
        $('#tr-timer')?.remove();
        telaEl.querySelector('.tr-wrap')?.classList.remove('com-timer');
        vibrar([80, 50, 80]);
        aviso('Ciclo encerrado — próxima série!');
      }
    }
  }, 1000);
}

function pararRelogios() {
  if (intervaloRelogio) { clearInterval(intervaloRelogio); intervaloRelogio = null; }
  pararDemo();
}

function atualizarTotaisTopo() {
  const cat = catalogoAtual();
  recalcularFadigaAtual();
  const { seriesEfetivas } = volumeSessao(sessaoAtiva);
  const seriesTotal = (sessaoAtiva?.exercicios || []).reduce((s, e) => s + (e.series || []).filter((x) => x.tipo !== 'aquec').length, 0);
  const s = $('#tr-ser'), g = $('#tr-grps');
  if (s) s.textContent = `${seriesEfetivas}/${seriesTotal}`;
  if (g) g.innerHTML = renderResumoGruposSessao(sessaoAtiva, cat);
  const distBtn = telaEl?.querySelector('[data-dist-musc]');
  if (distBtn) {
    const { destaques } = calcularDestaquesSessao(sessaoAtiva, cat);
    distBtn.innerHTML = `${renderMiniMapa(destaques, fadigaAtual)}<span>Distribuição</span>`;
    ligarFallbackMapa(distBtn);
  }
}

let ignorarCliqueRow = false;

function ligarEventosSessao() {
  telaEl.onkeydown = null;
  telaEl.oninput = (e) => {
    const inp = e.target.closest('[data-campo]');
    if (!inp) return;
    const [campo, eiS, siS] = inp.dataset.campo.split(':');
    const ei = Number(eiS), si = Number(siS);
    const ex = sessaoAtiva.exercicios[ei];
    const ser = ex?.series[si];
    if (!ser) return;
    const raw = inp.value.trim();
    if (raw === '') ser[campo] = '';
    else {
      const n = lerNumero(raw);
      if (!Number.isNaN(n) && n >= 0) ser[campo] = n;
    }
    if (si > 0) ser[campo === 'kg' ? '_editKg' : '_editReps'] = true;
    propagarParaProximasSeries(ex, ei, si, campo, ser[campo]);
    gravarAtivo(sessaoAtiva, { tocarAtividade: true });
    atualizarTotaisTopo();
  };

  telaEl.onclick = async (e) => {
    if (ignorarCliqueRow) { ignorarCliqueRow = false; return; }
    if (e.target.closest('[data-dist-musc]')) return folhaDistribuicaoMuscular();
    const det = e.target.closest('[data-det-ex]');
    if (det) return folhaDetalheExercicio(det.dataset.detEx);
    const menu = e.target.closest('[data-menu-ex]');
    if (menu) return folhaMenuExercicio(Number(menu.dataset.menuEx));
    const stepBtn = e.target.closest('[data-step]');
    if (stepBtn) {
      const [campo, eiS, siS, deltaS] = stepBtn.dataset.step.split(':');
      const ei = Number(eiS), si = Number(siS), delta = Number(deltaS);
      const ex = sessaoAtiva.exercicios[ei];
      const ser = ex?.series[si];
      if (!ser) return;
      const atual = Number(ser[campo]) || 0;
      const novo = Math.max(0, Math.round((atual + delta) * 100) / 100);
      ser[campo] = novo;
      if (si > 0) ser[campo === 'kg' ? '_editKg' : '_editReps'] = true;
      propagarParaProximasSeries(ex, ei, si, campo, novo);
      gravarAtivo(sessaoAtiva, { tocarAtividade: true });
      const inp = telaEl.querySelector(`[data-campo="${campo}:${ei}:${si}"]`);
      if (inp) inp.value = campo === 'kg' ? fmtKg(novo) : String(novo);
      atualizarTotaisTopo();
      vibrar(8);
      return;
    }
    const desc = e.target.closest('[data-desc-ex]');
    if (desc) {
      const ex = sessaoAtiva.exercicios[Number(desc.dataset.descEx)];
      if (!ex) return;
      const opcoes = [180, 120, 90, 60, 0];
      const base = ex.descansoS ?? cfgTreino().cicloPadraoS ?? 180;
      ex.descansoS = opcoes[(opcoes.indexOf(base) + 1) % opcoes.length];
      gravarAtivo(sessaoAtiva, { tocarAtividade: true });
      return desenharSessao();
    }
    const chk = e.target.closest('[data-chk]');
    if (chk) {
      const [ei, si] = chk.dataset.chk.split(':').map(Number);
      const ex = sessaoAtiva.exercicios[ei];
      const ser = ex?.series[si];
      if (!ser) return;
      ser.feita = !ser.feita;
      let novoPr = false;
      if (ser.feita) ser.feitaEm = Date.now();
      else delete ser.feitaEm;
      if (ser.feita && ser.tipo !== 'aquec') {
        const kg = Number(ser.kg) || 0;
        const reps = Number(ser.reps) || 0;
        const recs = recordesPorRepeticao(ex.id, sessoesCache);
        const temHist = recs.porReps.length > 0;
        const rmAtual = calcular1RM(kg, reps);
        const repRec = recs.porReps.find((r) => r.reps === reps);
        const bateu = (kg > 0 && kg > recs.maiorPeso.kg)
          || (rmAtual > 0 && rmAtual > recs.melhor1RM.rm)
          || (kg > 0 && repRec && kg > repRec.kg);
        ser.pr = !!(temHist && bateu);
        novoPr = ser.pr;
        // Timer desativado por padrão: só inicia se o usuário tocar no botão de relógio no topo.
      } else {
        ser.pr = false;
      }
      gravarAtivo(sessaoAtiva, { tocarAtividade: true });
      vibrar(novoPr ? [20, 40, 20] : 12);
      if (novoPr) aviso('Novo recorde pessoal!');
      return desenharSessao();
    }
    const tp = e.target.closest('[data-tipo]');
    if (tp) {
      const [ei, si] = tp.dataset.tipo.split(':').map(Number);
      const ser = sessaoAtiva.exercicios[ei]?.series[si];
      if (!ser) return;
      ser.tipo = TIPOS_SERIE[(TIPOS_SERIE.indexOf(ser.tipo) + 1) % TIPOS_SERIE.length];
      gravarAtivo(sessaoAtiva, { tocarAtividade: true });
      return desenharSessao();
    }
    const addS = e.target.closest('[data-add-ser]');
    if (addS) {
      const ex = sessaoAtiva.exercicios[Number(addS.dataset.addSer)];
      const ult = ex.series.at(-1) || { tipo: 'trabalho', kg: 0, reps: 10, rir: '' };
      ex.series.push({ tipo: 'trabalho', kg: ult.kg, reps: ult.reps, rir: '', feita: false });
      gravarAtivo(sessaoAtiva, { tocarAtividade: true });
      return desenharSessao();
    }
    const ntBtn = e.target.closest('[data-nota-ex]');
    if (ntBtn) return folhaNotaExercicio(ntBtn.dataset.notaEx);
    if (e.target.closest('[data-add-ex]')) return folhaSeletorExercicio({ modo: 'sessao' });
    if (e.target.closest('[data-descartar]')) {
      if (await confirmar('Descartar este treino em andamento? As séries não salvas serão perdidas.', { titulo: 'Descartar treino', ok: 'Descartar', perigo: true })) {
        timerDescanso = null;
        gravarAtivo(null);
        desenharHome();
      }
      return;
    }
    const adj = e.target.closest('[data-timer-adj]');
    if (adj && timerDescanso) {
      timerDescanso.fimMs += Number(adj.dataset.timerAdj) * 1000;
      const tv = $('#tr-timer-val');
      if (tv) tv.textContent = fmtTempo(Math.ceil((timerDescanso.fimMs - Date.now()) / 1000));
      return;
    }
    if (e.target.closest('[data-timer-pular]')) {
      timerDescanso = null;
      $('#tr-timer')?.remove();
      telaEl.querySelector('.tr-wrap')?.classList.remove('com-timer');
    }
  };

  // Arrastar série para qualquer lado (esquerda ou direita) para excluir (com desfazer)
  let drag = null;
  const finalizarDrag = (cancelar = false) => {
    if (!drag) return;
    const { row, ei, si, dx, travado, pid } = drag;
    drag = null;
    try { if (travado && pid != null) row.releasePointerCapture(pid); } catch {}
    row.classList.remove('arrastando');
    if (travado) {
      ignorarCliqueRow = true;
      setTimeout(() => { ignorarCliqueRow = false; }, 220);
    }
    if (!cancelar && travado && Math.abs(dx) >= 60) {
      const ex = sessaoAtiva.exercicios[ei];
      if (ex?.series[si]) {
        const [removida] = ex.series.splice(si, 1);
        gravarAtivo(sessaoAtiva, { tocarAtividade: true });
        desenharSessao();
        aviso('Série excluída', {
          acao: () => {
            if (!sessaoAtiva?.exercicios[ei]) return;
            sessaoAtiva.exercicios[ei].series.splice(si, 0, removida);
            gravarAtivo(sessaoAtiva, { tocarAtividade: true });
            desenharSessao();
          },
        });
        return;
      }
    }
    row.style.transform = '';
  };
  telaEl.onpointerdown = (e) => {
    const row = e.target.closest('.hv-row[data-exi]');
    if (!row) return;
    drag = {
      row,
      pid: e.pointerId,
      ei: Number(row.dataset.exi),
      si: Number(row.dataset.si),
      x0: e.clientX,
      y0: e.clientY,
      dx: 0,
      travado: false,
    };
  };
  telaEl.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.travado) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { finalizarDrag(true); return; }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        drag.travado = true;
        drag.row.classList.add('arrastando');
        if (document.activeElement?.matches?.('input')) document.activeElement.blur();
        try { drag.row.setPointerCapture(e.pointerId); } catch {}
      } else return;
    }
    drag.dx = Math.max(-140, Math.min(140, dx));
    drag.row.style.transform = `translateX(${drag.dx}px)`;
  };
  telaEl.onpointerup = (e) => { if (drag && e.pointerId === drag.pid) finalizarDrag(false); };
  telaEl.onpointercancel = () => finalizarDrag(true);

  const listaExEl = telaEl.querySelector('#hv-ex-lista');
  if (listaExEl && sessaoAtiva.exercicios.length > 1) {
    ligarArrastar(listaExEl, {
      seletor: '.hv-ex[data-ex-idx]',
      idDe: (el) => el.dataset.exIdx || '',
      eixo: 'y',
      atrasoMs: 360,
      apenasFilhos: true,
      compactarAoArrastar: true,
      permitirBotoes: '.hv-ex-tit',
      ignorar: '.hv-table, .hv-row, .hv-row-wrap, .hv-pills, .hv-add-set, .hv-ex-more, .tp-nota-fixa, .hv-exec-dica, .tr-ex-sug',
      aoReordenar: (novaOrdem, info) => {
        if (!sessaoAtiva) return;
        const antes = sessaoAtiva.exercicios.slice();
        sessaoAtiva.exercicios = reordenarExerciciosSessao(sessaoAtiva.exercicios, novaOrdem);
        gravarAtivo(sessaoAtiva, { tocarAtividade: true });
        desenharSessao();
        if (info?.para >= 0) {
          const alvo = telaEl.querySelector(`.hv-ex[data-ex="${info.para}"]`);
          alvo?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        }
        aviso('Posição do exercício atualizada.', {
          acao: () => {
            if (!sessaoAtiva) return;
            sessaoAtiva.exercicios = antes;
            gravarAtivo(sessaoAtiva, { tocarAtividade: true });
            desenharSessao();
          },
        });
      },
    });
  }
}

function folhaEditarInicioSessao() {
  if (!sessaoAtiva) return;
  const p = abrirFolha('Horário de início', `
    <p class="mudo" style="margin-top:0">Ajuste quando você começou este treino.</p>
    <div class="tr-campo-linha"><label for="ei-ini">Início</label><input id="ei-ini" type="datetime-local" value="${paraDatetimeLocal(sessaoAtiva.inicioMs)}"></div>
    <p class="erro" id="ei-erro"></p>
    <button type="button" class="tr-btn-largo forte" data-salvar-ini>Salvar início</button>`);
  $('[data-salvar-ini]', p).onclick = () => {
    const novoIni = deDatetimeLocal($('#ei-ini', p).value);
    if (!Number.isFinite(novoIni)) { $('#ei-erro', p).textContent = 'Informe uma data e hora válidas.'; return; }
    if (novoIni > Date.now()) { $('#ei-erro', p).textContent = 'O início não pode estar no futuro.'; return; }
    sessaoAtiva.inicioMs = novoIni;
    sessaoAtiva.data = chaveData(new Date(novoIni));
    gravarAtivo(sessaoAtiva, { tocarAtividade: true });
    fecharFolha();
    desenharSessao();
    aviso(`Início atualizado para ${fmtHoraHHMM(novoIni)}.`);
  };
}

async function finalizarSessao({ fimSugeridoMs = null } = {}) {
  const { seriesEfetivas } = volumeSessao(sessaoAtiva);
  if (!seriesEfetivas) {
    aviso('Conclua pelo menos uma série antes de finalizar.');
    return;
  }
  const sug = calcularFimSugerido(sessaoAtiva, Date.now());
  const fimPadrao = fimSugeridoMs && Number.isFinite(fimSugeridoMs) && fimSugeridoMs > sessaoAtiva.inicioMs
    ? fimSugeridoMs
    : sug.fimMs;
  const mostrarAvisoEsquecido = sug.esquecido || (fimSugeridoMs && fimSugeridoMs < Date.now() - 5 * 60000);

  const p = abrirFolha('Concluir treino', `
    ${mostrarAvisoEsquecido ? `<p class="nota" style="margin:0 0 10px">${ic('clock', 'p')} Parece que você terminou às <b>${fmtHoraHHMM(fimPadrao)}</b>. Confira ou ajuste os horários abaixo.</p>` : ''}
    <div class="tr-campo-linha"><label for="cf-ini">Início</label><input id="cf-ini" type="datetime-local" value="${paraDatetimeLocal(sessaoAtiva.inicioMs)}"></div>
    <div class="tr-campo-linha"><label for="cf-fim">Fim</label><input id="cf-fim" type="datetime-local" value="${paraDatetimeLocal(fimPadrao)}"></div>
    <p class="mudo" id="cf-dur" style="margin:4px 0 6px"></p>
    <p class="erro" id="cf-erro" style="margin:0 0 8px"></p>
    <button type="button" class="tr-btn-largo forte" data-confirmar-fim>Concluir</button>`);

  const atualizarDur = () => {
    const ini = deDatetimeLocal($('#cf-ini', p).value);
    const fim = deDatetimeLocal($('#cf-fim', p).value);
    const durEl = $('#cf-dur', p);
    const errEl = $('#cf-erro', p);
    const btn = $('[data-confirmar-fim]', p);
    if (!Number.isFinite(ini) || !Number.isFinite(fim)) {
      durEl.textContent = ''; errEl.textContent = 'Informe datas e horas válidas.'; btn.disabled = true; return null;
    }
    if (fim <= ini) {
      durEl.textContent = ''; errEl.textContent = 'O fim precisa ser depois do início.'; btn.disabled = true; return null;
    }
    const ms = fim - ini;
    durEl.innerHTML = `Duração: <b>${fmtDuracaoHumana(ms)}</b>`;
    errEl.textContent = ms > 4 * 3600000 ? 'Atenção: duração acima de 4 horas — confira os horários.' : '';
    btn.disabled = false;
    return { ini, fim };
  };
  $('#cf-ini', p).oninput = atualizarDur;
  $('#cf-fim', p).oninput = atualizarDur;
  atualizarDur();

  $('[data-confirmar-fim]', p).onclick = async () => {
    const vals = atualizarDur();
    if (!vals) return;
    const final = {
      ...sessaoAtiva,
      data: chaveData(new Date(vals.ini)),
      inicioMs: vals.ini,
      fimMs: vals.fim,
      exercicios: sessaoAtiva.exercicios
        .map((e) => ({ ...e, series: e.series.filter((s) => s.feita).map(({ _editKg, _editReps, ...s }) => s) }))
        .filter((e) => e.series.length > 0),
    };
    const res = resumoSessao(final, sessoesCache, catalogoAtual());
    await db.put('workouts', final.id, final);
    try {
      const dt = final.data || chaveData();
      const d = await lerDia(dt);
      const tags = new Set(d.tags || []);
      if (!tags.has('treino')) {
        tags.add('treino');
        await gravarDia({ ...d, tags: [...tags] });
      }
    } catch (e) { console.warn('Não foi possível marcar dia de treino no diário', e); }
    timerDescanso = null;
    gravarAtivo(null);
    fecharFolha();
    await carregarDados(true);
    desenharHome();
    folhaResumoSessao(final, res);
  };
}

// ---------- Folhas Hevy (Distribuição muscular, Menu do exercício, Detalhe 3 abas) ----------

function folhaDistribuicaoMuscular() {
  const cat = catalogoAtual();
  recalcularFadigaAtual();
  const { destaques } = calcularDestaquesSessao(sessaoAtiva, cat);
  const porGrupoSessao = contarSeriesPorGrupo(sessaoAtiva, cat);
  const grupos = resumirPorGrupoMuscular(fadigaAtual, null, { porGrupoSessao })
    .sort((a, b) => (b.fadiga - a.fadiga) || (b.seriesSessao - a.seriesSessao));

  const subsTodos = Object.values(fadigaAtual || {});
  const qtdFad = subsTodos.filter((s) => s.status === 'fadigado').length;
  const qtdRec = subsTodos.filter((s) => s.status === 'recuperando').length;
  const qtdFresco = subsTodos.length - qtdFad - qtdRec;
  const ativadosHoje = subsTodos
    .filter((s) => (s.seriesSessao || 0) > 0)
    .sort((a, b) => (b.fadiga - a.fadiga) || (b.seriesSessao - a.seriesSessao));

  let modoMapa = 'fadiga';

  const p = abrirFolha('Distribuição e fadiga ao vivo', `
    <div class="subtabs" role="tablist" id="dist-modo-tabs" style="margin:-4px 0 10px">
      <button type="button" role="tab" data-dist-modo="fadiga" aria-selected="true">Fadiga ao vivo</button>
      <button type="button" role="tab" data-dist-modo="alvos" aria-selected="false">Alvos do treino</button>
    </div>
    <div class="tr-mapa-card" id="dist-mapa-box" style="margin-bottom:10px"></div>
    <div class="hv-fad-resumo" style="margin-bottom:12px">
      <span class="hv-fad-pill perigo"><i class="hv-dot fadigado"></i>${qtdFad === 1 ? '1 fadigado' : `${qtdFad} fadigados`}</span>
      <span class="hv-fad-pill alerta"><i class="hv-dot recuperando"></i>${qtdRec} em carga</span>
      <span class="hv-fad-pill ok"><i class="hv-dot fresco"></i>${qtdFresco === 1 ? '1 fresco' : `${qtdFresco} frescos`}</span>
    </div>
    <div class="tr-grupo" style="margin-bottom:12px">
      <div class="hv-musc-cab"><span>Grupo · Fadiga acumulada</span><span>Hoje · Fadiga</span></div>
      ${grupos.map((g) => {
        const clsBar = g.status === 'fadigado' ? 'alto' : g.status === 'recuperando' ? 'baixo' : '';
        const corVal = g.status === 'fadigado' ? 'var(--perigo)' : g.status === 'recuperando' ? 'var(--alerta)' : 'var(--txt)';
        return `<div class="hv-musc-row hv-fad-row">
          <div class="hv-fad-col">
            <div class="hv-fad-top">
              <b><i class="hv-dot ${g.status}"></i> ${esc(g.grupo)}</b>
              <span class="hv-musc-val">
                ${g.seriesSessao > 0 ? `<span class="hv-fad-hoje">${fmtKg(g.seriesSessao)} sér.</span>` : ''}
                ${g.fadigaSessao > 0 ? `<span class="hv-fad-delta">+${g.fadigaSessao}%</span>` : ''}
                <b class="num" style="color:${corVal}">${g.fadiga}%</b>
              </span>
            </div>
            <div class="tr-vol-bar ${clsBar}" style="margin:5px 0 0"><i style="width:${g.fadiga}%"></i></div>
          </div>
        </div>`;
      }).join('')}
    </div>
    ${ativadosHoje.length ? `
    <div class="tr-sec-h" style="margin:4px 2px 6px"><h2>Ativados neste treino</h2><span class="mudo" style="font-size:13px">Toque para detalhe</span></div>
    <div class="tr-grupo">
      ${ativadosHoje.map((s) => {
        const cor = s.status === 'fadigado' ? 'var(--perigo)' : s.status === 'recuperando' ? 'var(--alerta)' : 'var(--acento)';
        return `<button type="button" class="tr-cel sem-ic" data-sub="${esc(s.id)}">
          <span class="tr-cel-txt">
            <b><i class="hv-dot ${s.status}" style="display:inline-block;margin-right:6px"></i>${esc(s.curto)}</b>
            <small>${fmtKg(s.seriesSessao)} sér. hoje${s.fadigaSessao > 0 ? ` · +${s.fadigaSessao}% fadiga neste treino` : ''}${s.horasAteRecuperar ? ` · ~${s.horasAteRecuperar} h p/ recuperar` : ''}</small>
          </span>
          <span class="hv-musc-val"><b class="num" style="color:${cor}">${s.fadiga}%</b></span>
        </button>`;
      }).join('')}
    </div>` : '<p class="mudo" style="margin:0;font-size:13px">Conclua séries durante o treino para acompanhar a fadiga muscular subir em tempo real.</p>'}`);

  const pintarMapa = () => {
    p.querySelectorAll('[data-dist-modo]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.distModo === modoMapa)));
    const box = $('#dist-mapa-box', p);
    if (!box) return;
    box.innerHTML = modoMapa === 'fadiga'
      ? renderMapaMuscular(fadigaAtual)
      : renderMapaMuscular(fadigaAtual, { destaques });
    ligarFallbackMapa(box);
  };
  pintarMapa();

  p.onclick = (e) => {
    const tab = e.target.closest('[data-dist-modo]');
    if (tab) { modoMapa = tab.dataset.distModo; pintarMapa(); return; }
    const sub = e.target.closest('[data-sub]');
    if (sub) folhaSubmusculo(sub.dataset.sub);
  };
  p.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const sub = e.target.closest('[data-sub]');
      if (sub) { e.preventDefault(); folhaSubmusculo(sub.dataset.sub); }
    }
  };
}

function folhaMenuExercicio(ei) {
  const ex = sessaoAtiva.exercicios[ei];
  if (!ex) return;
  const def = buscarExercicio(ex.id, catalogoAtual());
  const usaBarra = def?.equipamentos?.includes('barra_olimpica');
  const p = abrirFolha(def?.nome || ex.nome, `
    <div class="tr-grupo">
      <button type="button" class="tr-cel" data-m-det>
        <span class="tr-cel-ic">${ic('chart-line', 'p')}</span>
        <span class="tr-cel-txt"><b>Ver detalhe e evolução</b><small>Histórico, 1RM e instruções</small></span>
      </button>
      <button type="button" class="tr-cel" data-m-aquec>
        <span class="tr-cel-ic">${ic('zap', 'p')}</span>
        <span class="tr-cel-txt"><b>Gerar aquecimento</b><small>Rampas 40% / 60% / 80% já arredondadas</small></span>
      </button>
      <button type="button" class="tr-cel" data-m-equiv>
        <span class="tr-cel-ic">${ic('rotate-ccw', 'p')}</span>
        <span class="tr-cel-txt"><b>Substituir por semelhante</b><small>Mesmo padrão de movimento e músculo principal</small></span>
      </button>
      <button type="button" class="tr-cel" data-m-ss>
        <span class="tr-cel-ic">${ic('layers', 'p')}</span>
        <span class="tr-cel-txt"><b>Agrupar supersérie</b><small>Atual: ${esc(ex.superserie || 'Nenhuma')} (toque para alternar A/B/C)</small></span>
      </button>
      ${usaBarra ? `<button type="button" class="tr-cel" data-m-an>
        <span class="tr-cel-ic">${ic('disc', 'p')}</span>
        <span class="tr-cel-txt"><b>Calculadora de anilhas</b><small>Montagem exata por lado na barra</small></span>
      </button>` : ''}
      <button type="button" class="tr-cel" data-m-rp>
        <span class="tr-cel-ic">${ic('activity', 'p')}</span>
        <span class="tr-cel-txt"><b>Feedback RP pós-exercício</b><small>Pump, dor e fadiga ajustam a próxima semana</small></span>
      </button>
      ${ex.series.length > 1 ? `<button type="button" class="tr-cel" data-m-rem-ser>
        <span class="tr-cel-ic">${ic('minus', 'p')}</span>
        <span class="tr-cel-txt"><b>Remover última série</b><small>Atualmente com ${ex.series.length} séries</small></span>
      </button>` : ''}
      <button type="button" class="tr-cel" data-m-rem-ex>
        <span class="tr-cel-ic perigo">${ic('trash-2', 'p')}</span>
        <span class="tr-cel-txt"><b style="color:var(--perigo)">Remover exercício</b><small>Tira deste treino em andamento</small></span>
      </button>
    </div>`);
  $('[data-m-det]', p).onclick = () => folhaDetalheExercicio(ex.id);
  $('[data-m-aquec]', p).onclick = () => {
    const trabalho = (ex.series || []).find((s) => s.tipo !== 'aquec' && Number(s.kg) > 0);
    const sug = !trabalho ? sugerirProximaCarga(ex.id, sessoesCache, ex.faixaReps || def?.faixaReps || [8, 12], { equipamentos: def?.equipamentos || [], maxHalterKg: equipOptsUsuario().maxHalterKg }) : null;
    const carga = Number(trabalho?.kg) || Number(sug?.kg) || 0;
    const rampas = gerarSeriesAquecimento(carga, {
      equipamentos: def?.equipamentos || [],
      barraKg: Number(cfgTreino().barraKg) || 20,
      anilhas: cfgTreino().anilhas || [25, 20, 15, 10, 5, 3, 2, 1],
      maxHalterKg: equipOptsUsuario().maxHalterKg,
    });
    if (!rampas.length) {
      return aviso(carga > 0 ? 'Peso corporal ou carga leve demais para gerar rampas.' : 'Informe o peso da série de trabalho primeiro.');
    }
    const antes = structuredClone(ex.series);
    const restantes = (ex.series || []).filter((s) => s.tipo !== 'aquec' || s.feita);
    ex.series = [...rampas, ...restantes];
    gravarAtivo(sessaoAtiva);
    fecharFolha();
    desenharSessao();
    aviso(`${rampas.length} série(s) de aquecimento adicionada(s)`, {
      acao: () => { if (!sessaoAtiva || !sessaoAtiva.exercicios[ei]) return; sessaoAtiva.exercicios[ei].series = antes; gravarAtivo(sessaoAtiva); desenharSessao(); },
    });
  };
  $('[data-m-equiv]', p).onclick = () => folhaTrocarEquivalente(ei);
  $('[data-m-ss]', p).onclick = () => {
    const ord = ['', 'A', 'B', 'C'];
    ex.superserie = ord[(ord.indexOf(ex.superserie || '') + 1) % ord.length];
    gravarAtivo(sessaoAtiva);
    fecharFolha();
    desenharSessao();
  };
  const an = $('[data-m-an]', p);
  if (an) an.onclick = () => folhaAnilhas(Number(ex.series.find((s) => Number(s.kg) > 0)?.kg) || 60);
  $('[data-m-rp]', p).onclick = () => folhaFeedbackRP(ex.id);
  const rs = $('[data-m-rem-ser]', p);
  if (rs) rs.onclick = () => { ex.series.pop(); gravarAtivo(sessaoAtiva); fecharFolha(); desenharSessao(); };
  $('[data-m-rem-ex]', p).onclick = () => {
    const [removido] = sessaoAtiva.exercicios.splice(ei, 1);
    gravarAtivo(sessaoAtiva);
    fecharFolha();
    desenharSessao();
    aviso(`${removido.nome} removido`, { acao: () => { if (!sessaoAtiva) return; sessaoAtiva.exercicios.splice(ei, 0, removido); gravarAtivo(sessaoAtiva); desenharSessao(); } });
  };
}

function folhaTrocarEquivalente(ei) {
  const ex = sessaoAtiva?.exercicios?.[ei];
  if (!ex) return;
  const excluir = new Set(sessaoAtiva.exercicios.map((x) => x.id));
  const opts = equipOptsUsuario();
  const equips = equipsUsuario();
  const eqCurtoMap = Object.fromEntries(EQUIPAMENTOS.map((e) => [e.id, e.curto]));
  let cat = catalogoAtual();
  let soMeusEq = true;
  let equivsAtuais = [];

  const aplicarTroca = (chosen) => {
    if (!chosen || !sessaoAtiva?.exercicios?.[ei]) return;
    const anterior = structuredClone(sessaoAtiva.exercicios[ei]);
    const qtdSeries = Math.max(1, (anterior.series || []).filter((s) => s.tipo !== 'aquec').length || 3);
    const sug = sugerirProximaCarga(chosen.id, sessoesCache, chosen.faixaReps || [8, 12], { equipamentos: chosen.equipamentos || [], maxHalterKg: opts.maxHalterKg });
    const kgIni = sug?.kg > 0 ? sug.kg : '';
    const repsIni = sug?.reps ?? (Array.isArray(chosen.faixaReps) ? chosen.faixaReps[0] : 10);
    sessaoAtiva.exercicios[ei] = {
      id: chosen.id,
      nome: chosen.nome,
      faixaReps: chosen.faixaReps || [8, 12],
      descansoS: anterior.descansoS ?? chosen.descansoS ?? cfgTreino().cicloPadraoS ?? 180,
      superserie: anterior.superserie || '',
      series: Array.from({ length: qtdSeries }, () => ({ kg: kgIni, reps: repsIni, feita: false, tipo: 'trabalho' })),
    };
    gravarAtivo(sessaoAtiva, { tocarAtividade: true });
    fecharFolha();
    desenharSessao();
    aviso(`Substituído por ${chosen.nome}`, {
      acao: () => { if (!sessaoAtiva || ei >= sessaoAtiva.exercicios.length) return; sessaoAtiva.exercicios[ei] = anterior; gravarAtivo(sessaoAtiva, { tocarAtividade: true }); desenharSessao(); },
    });
  };

  const p = abrirFolha('Substituir por semelhante', `
    <p class="mudo" style="margin:0 0 8px">Selecionados pelo mesmo padrão de movimento e músculo principal (${esc(rotuloModalidadeAtual())}).</p>
    <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--txt2);margin-bottom:10px">
      <input type="checkbox" id="eq-so-meus" checked style="width:18px;height:18px;accent-color:var(--acento)"> Só compatíveis com meus equipamentos
    </label>
    <div id="eq-lista-box"></div>
    <button type="button" class="tr-btn-largo" style="margin-top:10px" data-eq-outro>${ic('search', 'p')} Escolher outro exercício</button>`);

  const pintar = () => {
    equivsAtuais = equivalentesExercicio(ex.id, equips, cat, {
      maxHalterKg: opts.maxHalterKg,
      qtdHalteres: opts.qtdHalteres,
      limite: 10,
      excluirIds: excluir,
      exercicioAlvo: { nome: ex.nome },
      ignorarEquipamentos: !soMeusEq,
    });
    const box = $('#eq-lista-box', p);
    if (!box) return;
    if (!equivsAtuais.length) {
      box.innerHTML = `<div class="tr-vazio">${soMeusEq
        ? 'Nenhum semelhante compatível com seus equipamentos atuais. Desmarque o filtro acima ou escolha outro exercício.'
        : 'Nenhum exercício semelhante encontrado. Use o botão abaixo para buscar no catálogo.'}</div>`;
      return;
    }
    box.innerHTML = `<div class="tr-grupo">${equivsAtuais.map(({ exercicio: c, emComum, afinidadePct, motivo, mesmoPadrao }, i) => {
      const sug = sugerirProximaCarga(c.id, sessoesCache, c.faixaReps || [8, 12], { equipamentos: c.equipamentos || [], maxHalterKg: opts.maxHalterKg });
      const eqTxt = (c.equipamentos || []).map((id) => eqCurtoMap[id] || id).slice(0, 2).join('/');
      const cargaTxt = sug?.kg > 0 ? ` · sug. ${fmtKg(sug.kg)} kg` : '';
      const muscTxt = emComum.slice(0, 2).join(', ');
      const subLinha = [motivo, muscTxt, eqTxt].filter(Boolean).join(' · ') + cargaTxt;
      return `<button type="button" class="tr-cel" data-pick-eq="${i}" style="gap:10px">
        ${avatarExHtml(c, c.id, c.nome, 40)}
        <span class="tr-cel-txt"><b>${esc(formatarNomeExercicio(c.nome))}</b><small>${esc(subLinha)}</small></span>
        <span class="hv-eq-pct${mesmoPadrao ? ' alta' : ''}">${afinidadePct}%</span>
      </button>`;
    }).join('')}</div>`;
    ligarFallbackAvatares(box);
  };

  pintar();
  // Carrega biblioteca extra RepCount (sem duplicar slugs já cobertos pelo catálogo curado)
  const slugsBase = new Set(Object.values(REPCOUNT_SLUGS).map(([s]) => s));
  carregarExtrasRepcount().then((extras) => {
    if (!extras?.length || !document.body.contains(p)) return;
    const ids = new Set(cat.map((e) => e.id));
    const novos = extras.filter((e) => !ids.has(e.id) && (e.id === ex.id || !slugsBase.has(e.repcountSlug)));
    if (!novos.length) return;
    cat = [...cat, ...novos];
    pintar();
  }).catch(() => {});
  $('#eq-so-meus', p).onchange = (e) => { soMeusEq = e.target.checked; pintar(); };
  p.onclick = (e) => {
    const b = e.target.closest('[data-pick-eq]');
    if (b) return aplicarTroca(equivsAtuais[Number(b.dataset.pickEq)]?.exercicio);
    if (e.target.closest('[data-eq-outro]')) {
      folhaSeletorExercicio({ modo: 'rotina', aoEscolher: (def) => aplicarTroca(def) });
    }
  };
}

function agruparMusculoChip(def, nomeFallback = '') {
  const subs = Object.entries(def?.submusculos || {}).sort((a, b) => b[1] - a[1]);
  const topId = subs[0]?.[0] || '';
  const grp = SUBMUSCULO_POR_ID[topId]?.grupo || def?.categoria || '';
  const ref = `${grp} ${topId} ${nomeFallback}`;
  if (/supino|crucifixo|peit|flex[aã]o de bra/i.test(ref)) return 'Peito';
  if (/tr[ií]c|testa|paralela|mergulho/i.test(ref)) return 'Tríceps';
  if (/b[ií]c|rosca/i.test(ref)) return 'Bíceps';
  if (/barra fixa|remada|puxada|pulldown|cost|dors/i.test(ref)) return 'Costas';
  if (/ombro|delt|desenvolvimento|eleva[çc][aã]o lateral|face pull/i.test(ref)) return 'Ombros';
  if (/perna|quad|post|glut|pant|agach|terra|leg|stiff|extens|flexor/i.test(ref)) return 'Pernas';
  if (/core|abd|prancha/i.test(ref)) return 'Core';
  return grp || 'Geral';
}

function folhaDetalheRotina(rotinaId) {
  const rot = rotinasCache.find((r) => r.id === rotinaId);
  if (!rot) return;
  const cat = catalogoAtual();
  const nomeRot = limparTextoCorrompido(rot.nome || 'Treino') || 'Treino';
  let totalSets = 0;
  const porGrupo = new Map();
  const itens = (rot.exercicios || []).map((item) => {
    const def = buscarExercicio(item.id, cat);
    const ult = ultimaExecucao(item.id, sessoesCache);
    const ultTrab = (ult?.exercicio?.series || []).filter((s) => s.tipo !== 'aquec');
    const qtd = Math.max(1, Number(item.series) || 3);
    const faixa = item.faixaReps || def?.faixaReps || [8, 12];
    const refKg = Math.max(0, ...ultTrab.map((s) => Number(s.kg) || 0));
    const nomeEx = formatarNomeExercicio(limparTextoCorrompido(def?.nome || item.nome || item.id));
    const grp = agruparMusculoChip(def, nomeEx);
    totalSets += qtd;
    porGrupo.set(grp, (porGrupo.get(grp) || 0) + qtd);
    const subTxt = `${faixa[0]}–${faixa[1]} reps${refKg > 0 ? ` · último ${fmtKg(refKg)} kg` : ''}`;
    return `<button type="button" class="hv-prev-card" data-det-ex="${esc(item.id)}">
      ${avatarExHtml(def, item.id, nomeEx)}
      <span class="hv-prev-card-txt">
        <b>${esc(nomeEx)}</b>
        <small>${esc(grp)} · ${esc(subTxt)}</small>
      </span>
      <span class="hv-prev-card-ser">${qtd} sér.</span>
    </button>`;
  }).join('');

  const chips = [...porGrupo.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([g, n]) => `<span class="hv-grp-chip"><b>${n}</b> ${esc(g)}</span>`).join('');
  const qtdEx = (rot.exercicios || []).length;

  const p = abrirFolha(nomeRot, `
    <div class="hv-prev-top">
      <div class="hv-prev-meta">
        <span class="hv-prev-resumo num">${qtdEx} ${qtdEx === 1 ? 'exercício' : 'exercícios'} · ${totalSets} ${totalSets === 1 ? 'série' : 'séries'}</span>
        ${chips ? `<div class="hv-grp-chips">${chips}</div>` : ''}
      </div>
      <button type="button" class="tr-link" data-edit-rot-det>Editar treino</button>
    </div>
    <div class="hv-prev-lista">${itens || '<div class="tr-vazio">Nenhum exercício neste treino.</div>'}</div>
    <button type="button" class="hv-btn-azul" data-start-rot-det>Começar treino</button>`);
  ligarFallbackAvatares(p);
  $('[data-edit-rot-det]', p).onclick = () => folhaEditarRotina(rot.id);
  $('[data-start-rot-det]', p).onclick = () => { fecharFolha(); iniciarPorRotina(rot.id); };
  p.querySelectorAll('[data-det-ex]').forEach((el) => {
    el.onclick = () => folhaDetalheExercicio(el.dataset.detEx);
  });
}

function ligarGraficoExercicio(box) {
  const svg = box.querySelector('.tp-chart');
  if (!svg) return;
  const pts = [...svg.querySelectorAll('.tp-pt')];
  if (!pts.length) return;
  const cursor = svg.querySelector('.tp-cursor');
  const tip = svg.querySelector('.tp-tip');
  const read = box.querySelector('[data-tp-read]');
  const un = svg.dataset.un || '';
  const readOriginal = read ? read.innerHTML : '';
  const vb = (svg.getAttribute('viewBox') || '0 0 360 178').split(/\s+/).map(Number);
  const W = vb[2] || 360;

  const mostrar = (e) => {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const xSvg = ((e.clientX - r.left) / r.width) * W;
    let alvo = pts[0], melhor = Infinity;
    for (const pt of pts) {
      const d = Math.abs(Number(pt.dataset.x) - xSvg);
      if (d < melhor) { melhor = d; alvo = pt; }
    }
    pts.forEach((pt) => pt.classList.toggle('ativo', pt === alvo));
    const px = Number(alvo.dataset.x), py = Number(alvo.dataset.y);
    const txt = `${alvo.dataset.dt}: ${alvo.dataset.val} ${un}`.trim();
    if (cursor) { cursor.setAttribute('x1', px); cursor.setAttribute('x2', px); cursor.setAttribute('visibility', 'visible'); }
    if (read) read.innerHTML = `<span>${esc(alvo.dataset.dt)} · <b class="num">${esc(alvo.dataset.val)} ${esc(un)}</b></span><span class="mudo">Toque/arraste</span>`;
    if (tip) {
      const rect = tip.querySelector('rect'), text = tip.querySelector('text');
      text.textContent = txt;
      const w = txt.length * 6.3 + 14;
      const cx = Math.min(Math.max(px - w / 2, 4), W - w - 4);
      const cy = Math.max(py - 31, 4);
      rect.setAttribute('x', cx); rect.setAttribute('y', cy); rect.setAttribute('width', w);
      text.setAttribute('x', cx + 7); text.setAttribute('y', cy + 15);
      tip.hidden = false;
    }
  };
  let arrastando = false;
  svg.addEventListener('pointerdown', (e) => { arrastando = true; mostrar(e); });
  svg.addEventListener('pointermove', (e) => { if (arrastando || e.pointerType === 'mouse') mostrar(e); });
  const limpar = () => {
    arrastando = false;
    pts.forEach((pt) => pt.classList.remove('ativo'));
    if (cursor) cursor.setAttribute('visibility', 'hidden');
    if (tip) tip.hidden = true;
    if (read) read.innerHTML = readOriginal;
  };
  svg.addEventListener('pointerup', () => { arrastando = false; });
  svg.addEventListener('pointercancel', limpar);
  svg.addEventListener('pointerleave', limpar);
}

function folhaDetalheExercicio(exId) {
  pararDemo();
  const def = buscarExercicio(exId, catalogoAtual());
  const midia = imagensExercicio(exId, def?.nome || exId);
  const subsOrd = Object.entries(def?.submusculos || {}).sort((a, b) => b[1] - a[1]);
  const primariosIds = subsOrd.filter(([, w]) => w >= 0.75).map(([id]) => id);
  const secundariosIds = subsOrd.filter(([, w]) => w < 0.75).map(([id]) => id);
  const primarios = primariosIds.map((id) => SUBMUSCULO_POR_ID[id]?.nome || id);
  const secundarios = secundariosIds.map((id) => SUBMUSCULO_POR_ID[id]?.curto || id);
  const recs = recordesPorRepeticao(exId, sessoesCache);
  const histDet = historicoDetalhadoExercicio(exId, sessoesCache);
  const passos = instrucoesExercicio(def);

  const destaquesMusc = {};
  for (const id of primariosIds) destaquesMusc[id] = 'primario_vermelho';
  for (const id of secundariosIds) if (!destaquesMusc[id]) destaquesMusc[id] = 'secundario';

  let aba = 'resumo';
  let metrica = 'melhorVolumeSerie';
  let periodoDias = 0;
  let modoVisual = midia ? 'demo' : 'musculos';
  let animando = true;
  let quadro = 0;

  const METRICAS = [
    ['maiorCarga', 'Maior peso', 'kg'],
    ['melhorVolumeSerie', 'Melhor volume de série', 'kg'],
    ['volume', 'Volume total', 'kg'],
    ['repsTotais', 'Repetições totais', 'reps'],
    ['melhor1RM', '1RM estimado', 'kg'],
  ];

  const htmlPalco = () => {
    if (modoVisual === 'musculos' || !midia) {
      return `<div class="hv-media-stage escuro">
        <div style="width:100%;max-width:250px">${renderMapaMuscular({}, { destaques: destaquesMusc, semLegenda: true })}</div>
        ${midia ? `<div class="hv-media-mode">
          <button type="button" data-mv="demo" aria-pressed="false">Demonstração</button>
          <button type="button" data-mv="musculos" aria-pressed="true">Músculos</button>
        </div>` : ''}
      </div>`;
    }
    if (midia.video) {
      return `<div class="hv-media-stage rc-stage">
        <video class="hv-demo-vid" id="hv-demo-vid" src="${esc(midia.video)}" poster="${esc(midia.thumb)}" ${animando ? 'autoplay' : ''} loop muted playsinline preload="metadata"></video>
        <button type="button" class="hv-media-toggle" data-toggle-anim aria-label="${animando ? 'Pausar demonstração' : 'Retomar demonstração'}">${ic(animando ? 'pause' : 'play', 'p')}</button>
        <div class="hv-media-mode">
          <button type="button" data-mv="demo" aria-pressed="true">Demonstração</button>
          <button type="button" data-mv="musculos" aria-pressed="false">Músculos</button>
        </div>
      </div>`;
    }
    const usaRepcountImg = !!(midia.repcountSlug && midia.thumb);
    const imgSrc = usaRepcountImg ? midia.thumb : (midia.frames?.length ? midia.frames[quadro] : midia.thumb);
    const temFramesAnim = !usaRepcountImg && (midia.frames?.length > 1);
    return `<div class="hv-media-stage${usaRepcountImg ? ' rc-stage' : ''}">
      <img class="hv-demo-img" id="hv-demo-img" src="${esc(imgSrc)}" alt="Demonstração de ${esc(def?.nome || 'exercício')}" decoding="async"${usaRepcountImg ? ' style="object-fit:contain;background:#fff"' : ''}>
      ${temFramesAnim ? `<button type="button" class="hv-media-toggle" data-toggle-anim aria-label="${animando ? 'Pausar demonstração' : 'Retomar demonstração'}">${ic(animando ? 'pause' : 'play', 'p')}</button>` : ''}
      <div class="hv-media-mode">
        <button type="button" data-mv="demo" aria-pressed="true">Demonstração</button>
        <button type="button" data-mv="musculos" aria-pressed="false">Músculos</button>
      </div>
    </div>`;
  };

  const iniciarAnim = () => {
    pararDemo();
    const usaRepcountImg = !!(midia?.repcountSlug && midia?.thumb);
    if (!midia || midia.video || usaRepcountImg || modoVisual !== 'demo' || !animando || !midia.frames || midia.frames.length < 2) return;
    intervaloDemo = setInterval(() => {
      const img = $('#hv-demo-img', p);
      if (!img || !document.body.contains(p)) { pararDemo(); return; }
      quadro = (quadro + 1) % midia.frames.length;
      img.src = midia.frames[quadro];
    }, 1150);
  };

  const p = abrirFolha(def?.nome || 'Exercício', `
    <div class="subtabs" role="tablist" id="ex-det-tabs">
      <button type="button" role="tab" data-ex-aba="resumo" aria-selected="true">Resumo</button>
      <button type="button" role="tab" data-ex-aba="historico" aria-selected="false">Histórico</button>
      <button type="button" role="tab" data-ex-aba="instrucoes" aria-selected="false">Instruções</button>
    </div>
    <div id="ex-det-corpo"></div>`);

  const ligarPalco = (box) => {
    ligarFallbackMapa(box);
    box.querySelectorAll('[data-mv]').forEach((b) => {
      b.onclick = () => { modoVisual = b.dataset.mv; pintar(); };
    });
    const tog = $('[data-toggle-anim]', box);
    const vid = $('#hv-demo-vid', box);
    if (tog) tog.onclick = () => {
      animando = !animando;
      if (vid) {
        if (animando) vid.play().catch(() => {}); else vid.pause();
        tog.innerHTML = ic(animando ? 'pause' : 'play', 'p');
        tog.setAttribute('aria-label', animando ? 'Pausar demonstração' : 'Retomar demonstração');
      } else {
        pintar();
      }
    };
    if (vid) vid.onerror = () => {
      if (midia?.thumb) { midia.video = null; pintar(); }
      else { modoVisual = 'musculos'; pintar(); }
    };
    const img = $('#hv-demo-img', box);
    if (img) img.onerror = () => {
      if (midia?.repcountSlug && midia?.frames?.length) { midia.repcountSlug = null; pintar(); }
      else { modoVisual = 'musculos'; pintar(); }
    };
    iniciarAnim();
  };

  const pintar = () => {
    pararDemo();
    p.querySelectorAll('[data-ex-aba]').forEach((b) => b.setAttribute('aria-selected', b.dataset.exAba === aba));
    const box = $('#ex-det-corpo', p);

    if (aba === 'resumo') {
      const pts = historicoExercicio(exId, sessoesCache, { diasPeriodo: periodoDias });
      const metInfo = METRICAS.find(([id]) => id === metrica) || METRICAS[0];
      box.innerHTML = `
        ${htmlPalco()}
        <h2 style="font-size:1.18rem;margin:0 0 4px">${esc(formatarNomeExercicio(def?.nome || exId))}</h2>
        <p style="margin:0 0 3px;font-size:14px"><b style="color:var(--txt)">Primário:</b> <span style="color:var(--txt2)">${esc(primarios.join(', ') || def?.categoria || '—')}</span></p>
        ${secundarios.length ? `<p style="margin:0 0 12px;font-size:14px"><b style="color:var(--txt)">Secundário:</b> <span style="color:var(--txt2)">${esc(secundarios.join(', '))}</span></p>` : ''}
        <a class="hv-pill" style="text-decoration:none;margin-bottom:12px" href="https://www.youtube.com/results?search_query=${encodeURIComponent((def?.nome || exId) + ' execução correta')}" target="_blank" rel="noopener noreferrer">${ic('play', 'p')} Ver vídeo curto de execução</a>

        <div style="display:flex;justify-content:flex-end;margin-bottom:4px">
          <select class="hv-per-sel" id="hv-per-sel" aria-label="Período do gráfico">
            <option value="90"${periodoDias === 90 ? ' selected' : ''}>Últimos 3 meses</option>
            <option value="365"${periodoDias === 365 ? ' selected' : ''}>Último ano</option>
            <option value="0"${periodoDias === 0 ? ' selected' : ''}>Todo o histórico</option>
          </select>
        </div>

        <div class="tp-card" style="padding:12px">
          ${graficoExercicioSVG(pts, metrica, metInfo[2])}
          <div class="tp-chart-pills scroll" id="gr-pills">
            ${METRICAS.map(([id, rot]) => `<button type="button" data-met="${id}" aria-selected="${metrica === id}">${rot}</button>`).join('')}
          </div>
        </div>

        <div class="hv-pr-card">
          <div class="hv-pr-head">${ic('trophy', 'p')}<span>De todos os tempos</span></div>
          <div class="hv-musc-row"><b>Maior peso</b><span class="hv-musc-val" style="color:var(--acento);font-weight:700">${recs.maiorPeso.kg > 0 ? `${fmtKg(recs.maiorPeso.kg)} kg` : '—'}</span></div>
          <div class="hv-musc-row"><b>Melhor volume de série</b><span class="hv-musc-val" style="color:var(--acento);font-weight:700">${recs.melhorVolumeSerie.vol > 0 ? `${fmtKg(recs.melhorVolumeSerie.kg)} kg × ${recs.melhorVolumeSerie.reps}` : '—'}</span></div>
          <div class="hv-musc-row"><b>Melhor 1RM estimado</b><span class="hv-musc-val" style="color:var(--acento);font-weight:700">${recs.melhor1RM.rm > 0 ? `${fmtKg(recs.melhor1RM.rm)} kg` : '—'}</span></div>
        </div>

        ${recs.porReps.length ? `<div class="tr-sec-h" style="margin:16px 2px 6px"><h2>Recordes de série</h2></div>
        <div class="tr-grupo">
          <table class="hv-zebra">
            <thead><tr><th>Repetições</th><th>Melhor marca pessoal</th></tr></thead>
            <tbody>${recs.porReps.map((r) => `<tr><td>${r.reps}</td><td style="font-weight:600">${r.kg > 0 ? `${fmtKg(r.kg)} kg` : 'Corpo'}</td></tr>`).join('')}</tbody>
          </table>
        </div>` : ''}`;
      ligarPalco(box);
      ligarGraficoExercicio(box);
      $('#hv-per-sel', box).onchange = (e) => { periodoDias = Number(e.target.value); pintar(); };
      const pills = $('#gr-pills', box);
      if (pills) pills.onclick = (e) => {
        const b = e.target.closest('[data-met]');
        if (!b) return;
        metrica = b.dataset.met;
        pintar();
      };
    } else if (aba === 'historico') {
      box.innerHTML = histDet.length ? histDet.map((h) => `<div class="hv-hist-bloco">
        <div class="hv-hist-top">
          <div><b>${esc(limparTextoCorrompido(h.nome))}</b><small>${fmtData(h.data)}</small></div>
        </div>
        <div class="hv-hist-ex">${avatarExHtml(def, exId, def?.nome)}<b>${esc(def?.nome || exId)}</b></div>
        <table class="hv-zebra esq">
          <thead><tr><th style="width:68px">SÉRIE</th><th>PESO E REPETIÇÕES</th></tr></thead>
          <tbody>${h.series.map((s) => `<tr><td>${s.tipo === 'aquec' ? 'A' : s.num}</td><td>${s.kg > 0 ? `${fmtKg(s.kg)} kg` : 'Corpo'} × ${s.reps}</td></tr>`).join('')}</tbody>
        </table>
      </div>`).join('') : '<div class="tr-vazio">Conclua este exercício em 1 ou mais treinos para ver cada série registrada.</div>';
      ligarFallbackAvatares(box);
    } else {
      const notaAtual = cfgTreino().notasExercicios?.[exId] || '';
      box.innerHTML = `
        ${htmlPalco()}
        <h2 style="font-size:1.18rem;margin:0 0 12px">${esc(def?.nome || exId)}</h2>
        <ol class="hv-steps" style="margin-bottom:16px">
          ${passos.map((txt) => `<li>${esc(txt)}</li>`).join('')}
        </ol>
        <p class="mudo" style="margin:0 0 10px;font-size:13px">Faixa sugerida: ${def?.faixaReps?.[0] || 8}–${def?.faixaReps?.[1] || 12} reps · Descanso padrão: ${fmtDescanso(def?.descansoS ?? 90)}</p>
        ${notaAtual ? `<div class="tp-nota-fixa" style="margin-bottom:10px"><b>Sua nota:</b> ${esc(notaAtual)}</div>` : ''}
        <button type="button" class="tr-btn-largo" data-editar-nota-det>${ic('notebook-pen', 'p')} ${notaAtual ? 'Editar nota fixa' : 'Adicionar nota fixa'}</button>`;
      ligarPalco(box);
      $('[data-editar-nota-det]', box).onclick = () => folhaNotaExercicio(exId);
    }
  };
  pintar();
  $('#ex-det-tabs', p).onclick = (e) => {
    const b = e.target.closest('[data-ex-aba]');
    if (!b) return;
    aba = b.dataset.exAba;
    pintar();
  };
}

function folhaResumoSessao(sessao, res) {
  const p = abrirFolha('Treino concluído', `
    <div class="tr-resumo" style="margin-bottom:12px">
      <div class="tr-resumo-p"><b class="num">${fmtNum(res.volumeKg)} kg</b><span>volume total</span></div>
      <div class="tr-resumo-s"><b class="num">${res.seriesEfetivas}</b><span>séries</span></div>
      <div class="tr-resumo-s"><b class="num">${res.duracaoMin} min</b><span>duração</span></div>
    </div>
    ${res.prs.length ? `<div class="tr-sec-h" style="margin:8px 0 6px"><h2>Recordes (1RM)</h2></div>
      <div class="tr-grupo" style="margin-bottom:12px">${res.prs.map((pr) => `<div class="tr-cel sem-ic">
        <span class="tr-cel-txt"><b>${esc(pr.nome)}</b><small>${fmtKg(pr.antes)} kg → ${fmtKg(pr.agora)} kg</small></span>
        <span class="tr-cel-fim" style="color:var(--alerta);font-weight:700">${ic('trophy', 'p')} PR</span>
      </div>`).join('')}</div>` : ''}
    ${res.topSubs.length ? `<div class="tr-radar-lista" style="margin-bottom:14px">${res.topSubs.map((t) => `<span class="tr-pilula azul">${esc(SUBMUSCULO_POR_ID[t.id]?.curto || t.id)} · ${fmtKg(t.series)} sér.</span>`).join('')}</div>` : ''}
    <button type="button" class="tr-btn-largo" style="margin-bottom:8px" data-analisar-sessao-ia>${ic('sparkles', 'p')} Analisar treino com Personal IA</button>
    <button type="button" class="tr-btn-largo forte" data-fechar>Concluir</button>`);
  $('[data-analisar-sessao-ia]', p).onclick = () => {
    const nomeS = limparTextoCorrompido(sessao?.nome || 'Treino');
    const prsTxt = res.prs.length ? ` Com ${res.prs.length} PR(s): ${res.prs.slice(0, 3).map((x) => x.nome).join(', ')}.` : '';
    perguntaPersonalPendente = `Acabei de concluir o treino "${nomeS}" (${res.seriesEfetivas} séries, ${fmtNum(res.volumeKg)} kg em ${res.duracaoMin} min).${prsTxt} Avalie a qualidade do estímulo, a fadiga gerada e o que priorizar na próxima sessão.`;
    fecharFolha();
    subAbaHome = 'personal';
    desenharHome();
  };
  $('[data-fechar]', p).onclick = () => fecharFolha();
}

function folhaMetasVolume() {
  const cfg = cfgTreino();
  let presetSel = METAS_VOLUME_PRESETS[cfg.presetVolume] ? cfg.presetVolume : 'superior';
  let metas = { ...metasVolumeAtual() };
  const grupos = ['Peitoral', 'Costas', 'Ombros', 'Braços', 'Pernas', 'Core'];
  const p = abrirFolha('Metas de volume semanal', '<div id="mv-corpo"></div>');
  const pintar = () => {
    $('#mv-corpo', p).innerHTML = `
      <p class="mudo" style="margin-top:0">Séries efetivas por semana. Evidência atual de hipertrofia recomenda 10–20 séries/semana por grupo (menos em manutenção, mais em prioridade).</p>
      <div class="tr-grupo" style="margin-bottom:12px">
        ${Object.values(METAS_VOLUME_PRESETS).map((pr) => `<button type="button" class="tr-cel sem-ic" data-mv-pre="${pr.id}" style="justify-content:space-between;background:${pr.id === presetSel ? 'var(--acento-suave)' : 'transparent'}">
          <span class="tr-cel-txt"><b style="color:${pr.id === presetSel ? 'var(--acento)' : 'var(--txt)'}">${esc(pr.nome)}</b></span>
          ${pr.id === presetSel ? `<span style="color:var(--acento)">${ic('check', 'p')}</span>` : ''}
        </button>`).join('')}
      </div>
      <div class="tr-grupo" style="margin-bottom:14px">
        ${grupos.map((g) => `<div class="hv-musc-row">
          <b>${esc(g)}</b>
          <div style="display:flex;align-items:center;gap:8px">
            <button type="button" class="hv-step-btn" style="width:32px;height:32px;border-radius:8px" data-mv-adj="${g}:-2" aria-label="Diminuir meta de ${esc(g)}">−</button>
            <span class="num" style="min-width:52px;text-align:center;font-weight:700">${metas[g] || 10} sér.</span>
            <button type="button" class="hv-step-btn" style="width:32px;height:32px;border-radius:8px" data-mv-adj="${g}:2" aria-label="Aumentar meta de ${esc(g)}">+</button>
          </div>
        </div>`).join('')}
      </div>
      <button type="button" class="hv-btn-azul" data-mv-salvar>Salvar metas semanais</button>`;
    p.querySelectorAll('[data-mv-pre]').forEach((b) => {
      b.onclick = () => {
        presetSel = b.dataset.mvPre;
        metas = { ...METAS_VOLUME_PRESETS[presetSel].metas };
        pintar();
      };
    });
    p.querySelectorAll('[data-mv-adj]').forEach((b) => {
      b.onclick = () => {
        const [g, dS] = b.dataset.mvAdj.split(':');
        metas[g] = Math.max(4, Math.min(28, (metas[g] || 10) + Number(dS)));
        pintar();
      };
    });
    $('[data-mv-salvar]', p).onclick = async () => {
      estado.config.treino = { ...cfgTreino(), presetVolume: presetSel, metasVolume: { ...metas } };
      await salvarConfig();
      fecharFolha();
      aviso('Metas semanais atualizadas.');
      desenharHome();
    };
  };
  pintar();
}

function folhaSubmusculo(subId) {
  recalcularFadigaAtual();
  const s = fadigaAtual[subId];
  if (!s) return;
  const pctVol = Math.min(100, Math.round((s.series7d / s.mav) * 100));
  const clsVol = s.series7d < s.mev ? 'baixo' : s.series7d > s.mrv ? 'alto' : '';
  const statusTxt = s.status === 'fresco' ? 'Recuperado' : s.status === 'recuperando' ? 'Recuperando' : 'Fadigado';
  const corSt = s.status === 'fadigado' ? 'var(--perigo)' : s.status === 'recuperando' ? 'var(--alerta)' : 'var(--acento)';
  const p = abrirFolha(s.nome, `
    <div class="tr-resumo" style="margin-bottom:12px;border-left:3px solid ${corSt}">
      <div class="tr-resumo-p"><b class="num" style="color:${corSt}">${s.recuperacao}%</b><span>${statusTxt} · fadiga ${s.fadiga}%${s.horasAteRecuperar ? ` · ~${s.horasAteRecuperar} h` : ''}</span></div>
      <div class="tr-resumo-s"><b class="num">${fmtKg(s.series7d)}</b><span>séries 7d</span></div>
      <div class="tr-resumo-s"><b class="num">${s.mev}–${s.mav}</b><span>MEV–MAV</span></div>
    </div>
    ${s.seriesSessao > 0 ? `<p class="nota" style="margin:0 0 12px;font-size:13px"><b>Neste treino:</b> ${fmtKg(s.seriesSessao)} séries efetivas${s.fadigaSessao > 0 ? ` (+${s.fadigaSessao}% de fadiga acumulada agora)` : ''}.</p>` : ''}
    <div style="margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--txt2)">
        <span>Volume semanal</span><span class="num">${fmtKg(s.series7d)} / ${s.mav} sér. (MRV ${s.mrv})</span>
      </div>
      <div class="tr-vol-bar ${clsVol}"><i style="width:${pctVol}%"></i></div>
      ${s.series7d < s.mev ? `<small style="color:var(--alerta);font-weight:600">Abaixo do mínimo efetivo — vale incluir no próximo treino.</small>` : ''}
    </div>
    ${s.ultimosExercicios.length ? `<p class="mudo" style="margin:0 0 12px;font-size:13px"><b>Últimos exercícios:</b> ${s.ultimosExercicios.map(esc).join(' · ')}</p>` : ''}
    <button type="button" class="tr-btn-largo forte" data-treinar-sub>${ic('sparkles', 'p')} Treinar esta região</button>`);
  $('[data-treinar-sub]', p).onclick = () => { fecharFolha(); iniciarTreinoInteligente('sub', subId); };
}

function folhaAnilhas(pesoInicial = 60) {
  const cfg = cfgTreino();
  let peso = pesoInicial;
  const p = abrirFolha('Calculadora de anilhas', `
    <div class="tr-campo-linha">
      <label for="an-peso">Peso total desejado (kg) · Barra ${fmtKg(cfg.barraKg)} kg</label>
      <input id="an-peso" type="text" inputmode="decimal" value="${fmtKg(peso)}">
    </div>
    <div id="an-res"></div>
    <div class="tr-chips-scroll" style="justify-content:center;margin-top:12px">
      ${[-10, -5, -2.5, 2.5, 5, 10].map((d) => `<button type="button" class="tr-pilula azul" data-adj="${d}">${d > 0 ? '+' : ''}${fmtKg(d)}</button>`).join('')}
    </div>`);
  const renderRes = () => {
    const res = calcularAnilhas(peso, cfg.barraKg, cfg.anilhas);
    const chips = res.porLado.flatMap((x) => Array.from({ length: x.qtd }, () => x.kg));
    $('#an-res', p).innerHTML = `
      <div class="tr-barra-vis" aria-label="Anilhas por lado">
        <span class="tr-barra-haste"></span>
        ${chips.length ? chips.map((kg) => `<span class="tr-anilha" style="height:${Math.min(60, 26 + kg * 1.6)}px">${fmtKg(kg)}</span>`).join('') : '<span class="mudo">Só a barra</span>'}
      </div>
      <p style="text-align:center;margin:6px 0;font-weight:600" class="num">
        ${res.porLado.length ? `${fmtKg(res.pesoPorLado)} kg por lado (${res.porLado.map((x) => `${x.qtd}×${fmtKg(x.kg)}`).join(' + ')})` : 'Sem anilhas'}
      </p>
      ${res.sobraKg > 0 ? `<p class="mudo" style="text-align:center;margin:0">Total atingido: ${fmtKg(res.totalAlcancado)} kg (dif. ${fmtKg(res.sobraKg)} kg)</p>` : ''}`;
  };
  renderRes();
  const inp = $('#an-peso', p);
  inp.oninput = () => {
    const n = lerNumero(inp.value);
    if (Number.isFinite(n) && n >= 0 && n <= 400) { peso = n; renderRes(); }
  };
  p.querySelectorAll('[data-adj]').forEach((b) => {
    b.onclick = () => {
      peso = Math.max(cfg.barraKg, Math.round((peso + Number(b.dataset.adj)) * 100) / 100);
      inp.value = fmtKg(peso);
      renderRes();
    };
  });
}

function folhaEquipamentos() {
  const cfg = cfgTreino();
  let modSel = MODALIDADES_TREINO[cfg.modalidade] ? cfg.modalidade : 'academia_casa';
  let selecionados = new Set(equipsUsuario());
  let qtdHalteres = cfg.qtdHalteres === 1 ? 1 : 2;
  let maxHalterKg = Number(cfg.maxHalterKg) > 0 ? Number(cfg.maxHalterKg) : 24;

  const p = abrirFolha('Modalidade e equipamentos', '<div id="eq-corpo"></div>');
  const pintar = () => {
    const modInfo = MODALIDADES_TREINO[modSel];
    const modelos = MODELOS_ROTINA_MODALIDADE[modSel] || [];
    const temHalter = selecionados.has('halteres');

    $('#eq-corpo', p).innerHTML = `
      <p class="mudo" style="margin-top:0">Escolha onde você treina hoje. O catálogo, o radar e o gerador de treinos respeitam os equipamentos e o limite de halteres.</p>
      <div class="tr-grupo" style="margin-bottom:12px">
        ${Object.values(MODALIDADES_TREINO).map((m) => `<button type="button" class="tr-cel sem-ic" data-mod="${m.id}" style="justify-content:space-between;background:${m.id === modSel ? 'var(--acento-suave)' : 'transparent'}">
          <span class="tr-cel-txt"><b style="color:${m.id === modSel ? 'var(--acento)' : 'var(--txt)'}">${esc(m.nome)}</b><small>${esc(m.resumo)}</small></span>
          ${m.id === modSel ? `<span style="color:var(--acento)">${ic('check', 'p')}</span>` : ''}
        </button>`).join('')}
      </div>

      ${temHalter && modSel === 'halteres_corpo' ? `<div class="tp-card" style="margin-bottom:12px">
        <b style="font-size:14px">Quantidade de halteres (até 24 kg cada)</b>
        <div class="seg" style="margin:4px 0 0">
          <button type="button" data-qtd-h="1" aria-pressed="${qtdHalteres === 1}">1 halter (unilateral)</button>
          <button type="button" data-qtd-h="2" aria-pressed="${qtdHalteres === 2}">2 halteres (par)</button>
        </div>
      </div>` : ''}

      <div class="tr-sec-h" style="margin:4px 2px 6px"><h2>Ajuste fino dos equipamentos</h2></div>
      <div class="tr-grupo" style="margin-bottom:14px">
        ${EQUIPAMENTOS.map((eq) => `<label class="tr-cel sem-ic" style="justify-content:space-between">
          <span class="tr-cel-txt"><b>${esc(eq.nome)}</b></span>
          <input type="checkbox" data-eq-chk value="${eq.id}" ${selecionados.has(eq.id) ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--acento)">
        </label>`).join('')}
      </div>

      ${modelos.length ? `<button type="button" class="tr-btn-largo" style="margin-bottom:8px" data-add-modelos>${ic('plus', 'p')} Adicionar ${modelos.length} treinos prontos de ${esc(modInfo.curto)}</button>` : ''}
      <button type="button" class="tr-btn-largo forte" data-salvar-eq>Salvar modalidade</button>`;

    $('#eq-corpo', p).querySelectorAll('[data-mod]').forEach((b) => {
      b.onclick = () => {
        modSel = b.dataset.mod;
        const info = MODALIDADES_TREINO[modSel];
        selecionados = new Set(info.equipamentos);
        qtdHalteres = info.qtdHalteres;
        maxHalterKg = info.maxHalterKg || 24;
        pintar();
      };
    });
    $('#eq-corpo', p).querySelectorAll('[data-qtd-h]').forEach((b) => {
      b.onclick = () => { qtdHalteres = Number(b.dataset.qtdH); pintar(); };
    });
    $('#eq-corpo', p).querySelectorAll('[data-eq-chk]').forEach((chk) => {
      chk.onchange = () => {
        if (chk.checked) selecionados.add(chk.value); else selecionados.delete(chk.value);
      };
    });
    const btnMod = $('[data-add-modelos]', p);
    if (btnMod) btnMod.onclick = async () => {
      const existentes = new Set(rotinasCache.map((r) => r.id));
      let add = 0;
      for (const m of modelos) {
        if (!existentes.has(m.id)) {
          await db.put('routines', m.id, structuredClone(m));
          add += 1;
        }
      }
      await carregarDados();
      aviso(add ? `${add} treino(s) adicionado(s) sem apagar os seus.` : 'Esses treinos já estão na sua lista.');
    };
    $('[data-salvar-eq]', p).onclick = async () => {
      if (!selecionados.size) return aviso('Deixe pelo menos um equipamento marcado.');
      estado.config.equipamentosCasa = [...selecionados];
      estado.config.treino = {
        ...cfgTreino(),
        modalidade: modSel,
        qtdHalteres: modSel === 'halteres_corpo' ? qtdHalteres : 2,
        maxHalterKg: modSel === 'academia_completa' ? null : (selecionados.has('halteres') ? maxHalterKg : null),
      };
      await salvarConfig();
      fecharFolha();
      aviso(`Modalidade salva: ${MODALIDADES_TREINO[modSel].nome}`);
      desenharHome();
    };
  };
  pintar();
}

function folhaSeletorExercicio({ modo = 'sessao', aoEscolher = null } = {}) {
  let cat = catalogoAtual();
  let filtroCat = 'Todos', soCasa = true, busca = '';
  const cats = ['Todos', ...new Set(cat.map((e) => e.categoria))];
  const p = abrirFolha(modo === 'ver' ? 'Catálogo de exercícios' : 'Adicionar exercício', `
    <input class="tr-busca" type="search" placeholder="Buscar exercício ou músculo…" id="tr-q" aria-label="Buscar exercício">
    <div class="tr-chips-scroll" id="tr-cats">
      ${cats.map((c) => `<button type="button" class="tr-pilula ${c === filtroCat ? 'ativa' : 'pedra'}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
    <label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--txt2);margin-bottom:8px">
      <input type="checkbox" id="tr-so-casa" checked style="width:18px;height:18px;accent-color:var(--acento)"> Só compatíveis com meus equipamentos
    </label>
    <p class="mudo" id="tr-cat-info" style="margin:0 0 6px;font-size:12px">${cat.length} exercícios (carregando biblioteca completa…)</p>
    <div class="tr-grupo" id="tr-lista" style="max-height:46vh;overflow:auto"></div>
    ${modo === 'sessao' ? `<button type="button" class="tr-btn-largo" style="margin-top:10px" data-novo-ex>${ic('plus', 'p')} Criar exercício personalizado</button>` : ''}`);
  carregarExtrasRepcount().then((extras) => {
    if (!extras?.length || !document.body.contains(p)) return;
    const ids = new Set(cat.map((e) => e.id));
    cat = [...cat, ...extras.filter((e) => !ids.has(e.id))];
    const info = $('#tr-cat-info', p);
    if (info) info.textContent = `${cat.length} exercícios (catálogo + RepCount 3D)`;
    pintar();
  }).catch(() => {});

  const pintar = () => {
    const q = busca.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const eq = equipsUsuario();
    const eqOpts = equipOptsUsuario();
    const lista = cat.filter((e) => {
      if (soCasa && !compativelComEquipamentos(e, eq, eqOpts)) return false;
      if (filtroCat !== 'Todos' && e.categoria !== filtroCat) return false;
      if (!q) return true;
      const alvo = (e.nome + ' ' + e.categoria + ' ' + Object.keys(e.submusculos || {}).map((id) => SUBMUSCULO_POR_ID[id]?.nome || '').join(' '))
        .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return alvo.includes(q);
    });
    $('#tr-lista', p).innerHTML = lista.length ? lista.map((e) => {
      const top = Object.entries(e.submusculos || {}).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([id]) => SUBMUSCULO_POR_ID[id]?.curto || id).join(', ');
      return `<button type="button" class="tr-cel" data-pick="${esc(e.id)}" style="gap:10px">
        ${avatarExHtml(e, e.id, e.nome, 40)}
        <span class="tr-cel-txt"><b>${esc(e.nome)}</b><small>${esc(e.categoria)}${top ? ' · ' + esc(top) : ''}</small></span>
        <span class="tr-cel-fim">${ic(modo === 'ver' ? 'chevron-right' : 'plus', 'p')}</span>
      </button>`;
    }).join('') : '<div class="tr-vazio">Nenhum exercício encontrado.</div>';
    ligarFallbackAvatares($('#tr-lista', p));
  };
  pintar();
  $('#tr-q', p).oninput = (e) => { busca = e.target.value; pintar(); };
  $('#tr-so-casa', p).onchange = (e) => { soCasa = e.target.checked; pintar(); };
  $('#tr-cats', p).onclick = (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    filtroCat = b.dataset.cat;
    p.querySelectorAll('[data-cat]').forEach((x) => { x.classList.toggle('ativa', x === b); x.classList.toggle('pedra', x !== b); });
    pintar();
  };
  $('#tr-lista', p).onclick = (e) => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    const def = buscarExercicio(b.dataset.pick, cat);
    if (!def) return;
    if (aoEscolher) { fecharFolha(); aoEscolher(def); return; }
    if (modo === 'ver') return folhaDetalheExercicio(def.id);
    const sug = sugerirProximaCarga(def.id, sessoesCache, def.faixaReps, { equipamentos: def.equipamentos || [], maxHalterKg: equipOptsUsuario().maxHalterKg });
    sessaoAtiva.exercicios.push({
      id: def.id, nome: def.nome, faixaReps: def.faixaReps, descansoS: def.descansoS || 90,
      series: [{ tipo: 'trabalho', kg: sug?.kg ?? 0, reps: sug?.reps ?? def.faixaReps[0], rir: '', feita: false }],
    });
    gravarAtivo(sessaoAtiva, { tocarAtividade: true });
    fecharFolha();
    desenharSessao();
  };
  const btnNovo = $('[data-novo-ex]', p);
  if (btnNovo) btnNovo.onclick = () => folhaNovoExercicio();
}

function folhaNovoExercicio() {
  const p = abrirFolha('Novo exercício', `
    <div class="tr-campo-linha"><label>Nome</label><input id="nx-nome" type="text" placeholder="Ex.: Rosca 21 na barra"></div>
    <div class="tr-grid-2">
      <div class="tr-campo-linha"><label>Grupo</label><select id="nx-cat"><option>Peitoral</option><option>Costas</option><option>Ombros</option><option>Braços</option><option>Pernas</option><option>LPO</option><option>Core</option></select></div>
      <div class="tr-campo-linha"><label>Músculo principal</label><select id="nx-sub">${SUBMUSCULOS.map((s) => `<option value="${s.id}">${esc(s.curto)}</option>`).join('')}</select></div>
    </div>
    <button type="button" class="tr-btn-largo forte" data-salvar-nx>Salvar e adicionar</button>`);
  $('[data-salvar-nx]', p).onclick = async () => {
    const nome = $('#nx-nome', p).value.trim();
    if (!nome) return aviso('Informe o nome do exercício.');
    const novo = {
      id: `custom-${Date.now()}`, nome, categoria: $('#nx-cat', p).value,
      equipamentos: ['peso_corporal'], composto: false, faixaReps: [8, 12], descansoS: 75,
      submusculos: { [$('#nx-sub', p).value]: 1.0 }, custom: true,
    };
    const cfg = cfgTreino();
    estado.config.treino = { ...cfg, exerciciosCustom: [...(cfg.exerciciosCustom || []), novo] };
    await salvarConfig();
    if (sessaoAtiva) {
      sessaoAtiva.exercicios.push({ id: novo.id, nome: novo.nome, faixaReps: [8, 12], descansoS: 75, series: [{ tipo: 'trabalho', kg: 0, reps: 10, rir: '', feita: false }] });
      gravarAtivo(sessaoAtiva);
      fecharFolha();
      desenharSessao();
    } else { fecharFolha(); aviso('Exercício criado'); }
  };
}

function folhaEditarRotina(rotinaId) {
  const existente = rotinaId ? rotinasCache.find((r) => r.id === rotinaId) : null;
  const r = existente ? structuredClone(existente) : { id: `rot-${Date.now()}`, nome: '', descricao: '', exercicios: [] };
  const cat = catalogoAtual();
  const abrir = () => {
    const p = abrirFolha(existente ? 'Editar treino' : 'Novo treino', `
      <div class="tr-campo-linha"><label>Nome do treino</label><input id="rt-nome" type="text" value="${esc(limparTextoCorrompido(r.nome))}" placeholder="Ex.: Peito e Tríceps"></div>
      ${r.exercicios.length > 1 ? '<p class="tr-dica-arraste" style="margin:0 0 6px">Segure e arraste um exercício para mudar a ordem.</p>' : ''}
      <div class="tr-grupo" id="rt-ex-lista" style="margin-bottom:10px">
        ${r.exercicios.length ? r.exercicios.map((ex, i) => {
          const def = buscarExercicio(ex.id, cat);
          return `<div class="tr-cel rt-ed-item" data-rot-idx="${i}" style="gap:10px">
            ${r.exercicios.length > 1 ? `<span class="hv-ex-alca" aria-hidden="true">${ic('arrow-up-down', 'p')}</span>` : ''}
            ${avatarExHtml(def, ex.id, ex.nome, 36)}
            <span class="tr-cel-txt"><b>${esc(formatarNomeExercicio(def?.nome || limparTextoCorrompido(ex.nome) || ex.id))}</b><small>${ex.series} séries · ${ex.faixaReps?.[0] || 6}–${ex.faixaReps?.[1] || 10} reps</small></span>
            <button type="button" class="tr-btn-peq ico-so" data-rem="${i}" aria-label="Remover">${ic('x', 'p')}</button>
          </div>`;
        }).join('') : '<div class="tr-vazio">Adicione os exercícios do treino.</div>'}
      </div>
      <button type="button" class="tr-btn-largo" style="margin-bottom:8px" data-add>${ic('plus', 'p')} Adicionar exercício</button>
      ${existente && r.exercicios.length ? `<button type="button" class="tr-btn-largo" style="margin-bottom:8px" data-revisar-rotina-ia>${ic('sparkles', 'p')} Revisar com Personal IA</button>` : ''}
      <button type="button" class="tr-btn-largo forte" data-salvar>Salvar treino</button>
      ${existente ? '<button type="button" class="tr-btn-largo perigo" style="margin-top:8px" data-apagar>Excluir treino</button>' : ''}`);
    ligarFallbackAvatares(p);
    const rtLista = $('#rt-ex-lista', p);
    if (rtLista && r.exercicios.length > 1) {
      ligarArrastar(rtLista, {
        seletor: '.rt-ed-item[data-rot-idx]',
        idDe: (el) => el.dataset.rotIdx || '',
        eixo: 'y',
        atrasoMs: 320,
        apenasFilhos: true,
        aoReordenar: (novaOrdem) => {
          r.nome = $('#rt-nome', p).value;
          r.exercicios = reordenarExerciciosSessao(r.exercicios, novaOrdem);
          abrir();
        },
      });
    }
    p.querySelectorAll('[data-rem]').forEach((b) => { b.onclick = () => { r.nome = $('#rt-nome', p).value; r.exercicios.splice(Number(b.dataset.rem), 1); abrir(); }; });
    $('[data-add]', p).onclick = () => {
      r.nome = $('#rt-nome', p).value;
      folhaSeletorExercicio({ modo: 'rotina', aoEscolher: (def) => { r.exercicios.push({ id: def.id, series: 3, faixaReps: def.faixaReps }); abrir(); } });
    };
    const revIa = $('[data-revisar-rotina-ia]', p);
    if (revIa) revIa.onclick = () => {
      const nomeAtual = $('#rt-nome', p).value.trim() || limparTextoCorrompido(r.nome) || 'esta rotina';
      perguntaPersonalPendente = `Revise minha rotina "${nomeAtual}" (id: ${r.id}) pela ciência da hipertrofia, volume semanal, equilíbrio muscular e meus equipamentos. Se sugerir melhorias, preencha rotina_alvo_id com "${r.id}" para eu atualizar em 1 toque.`;
      fecharFolha();
      subAbaHome = 'personal';
      desenharHome();
    };
    $('[data-salvar]', p).onclick = async () => {
      r.nome = $('#rt-nome', p).value.trim() || 'Meu treino';
      if (!r.exercicios.length) return aviso('Adicione pelo menos um exercício.');
      await db.put('routines', r.id, r);
      await carregarDados();
      fecharFolha();
      desenharHome();
      aviso('Treino salvo');
    };
    const ap = $('[data-apagar]', p);
    if (ap) ap.onclick = async () => {
      await db.del('routines', r.id);
      await carregarDados();
      fecharFolha();
      desenharHome();
      aviso('Treino excluído', { acao: async () => { await db.put('routines', r.id, r); await carregarDados(); desenharHome(); } });
    };
  };
  abrir();
}

function folhaDetalheSessao(id) {
  const s = sessoesCache.find((x) => x.id === id);
  if (!s) return;
  const v = volumeSessao(s);
  const cat = catalogoAtual();
  const nomeSes = limparTextoCorrompido(s.nome || 'Treino') || 'Treino';
  const durTxt = s.inicioMs && s.fimMs && s.fimMs > s.inicioMs ? ` · ${fmtDuracaoHumana(s.fimMs - s.inicioMs)}` : '';
  const horTxt = s.inicioMs && s.fimMs ? ` (${fmtHoraHHMM(s.inicioMs)}–${fmtHoraHHMM(s.fimMs)})` : '';
  const p = abrirFolha(nomeSes, `
    <p class="mudo" style="margin-top:0">${fmtData(s.data)}${durTxt}${horTxt} · ${v.seriesEfetivas} séries · ${fmtNum(v.volumeKg)} kg</p>
    <div class="tr-grupo" style="margin-bottom:14px">
      ${(s.exercicios || []).map((ex) => {
        const def = buscarExercicio(ex.id, cat);
        const topRM = Math.max(0, ...(ex.series || []).filter((x) => x.tipo !== 'aquec').map((x) => calcular1RM(x.kg, x.reps)));
        return `<div class="tr-cel sem-ic">
          <span class="tr-cel-txt"><b>${esc(def?.nome || ex.nome)}</b><small>${(ex.series || []).map((x) => `${x.tipo === 'aquec' ? 'A: ' : ''}${fmtKg(x.kg)}×${esc(String(x.reps))}`).join(' · ')}</small></span>
          ${topRM > 0 ? `<span class="tr-cel-fim">1RM ~${fmtKg(topRM)}</span>` : ''}
        </div>`;
      }).join('')}
    </div>
    <button type="button" class="tr-btn-largo forte" style="margin-bottom:8px" data-repetir>${ic('rotate-ccw', 'p')} Repetir este treino</button>
    <button type="button" class="tr-btn-largo" style="margin-bottom:8px" data-editar-horario>${ic('clock', 'p')} Editar horário</button>
    <button type="button" class="tr-btn-largo perigo" data-apagar-ses>Excluir do histórico</button>`);
  $('[data-editar-horario]', p).onclick = () => folhaEditarHorarioSessaoSalva(s);
  $('[data-repetir]', p).onclick = () => {
    fecharFolha();
    iniciarSessao({
      nome: s.nome,
      exercicios: (s.exercicios || []).map((e) => ({
        id: e.id, nome: e.nome, faixaReps: e.faixaReps || [8, 12], descansoS: 90,
        ...(e.superserie ? { superserie: e.superserie } : {}),
        series: (e.series || []).map((x) => ({ ...x, feita: false })),
      })),
    });
  };
  $('[data-apagar-ses]', p).onclick = async () => {
    await db.del('workouts', s.id);
    await carregarDados(true);
    fecharFolha();
    desenharHome();
    aviso('Treino excluído', { acao: async () => { await db.put('workouts', s.id, s); await carregarDados(true); desenharHome(); } });
  };
}

function folhaEditarHorarioSessaoSalva(s) {
  const iniBase = Number(s.inicioMs) || Date.now();
  const fimBase = Number(s.fimMs) || (iniBase + 45 * 60000);
  const p = abrirFolha('Editar horário', `
    <div class="tr-campo-linha"><label for="eh-ini">Início</label><input id="eh-ini" type="datetime-local" value="${paraDatetimeLocal(iniBase)}"></div>
    <div class="tr-campo-linha"><label for="eh-fim">Fim</label><input id="eh-fim" type="datetime-local" value="${paraDatetimeLocal(fimBase)}"></div>
    <p class="mudo" id="eh-dur" style="margin:4px 0 6px"></p>
    <p class="erro" id="eh-erro" style="margin:0 0 8px"></p>
    <button type="button" class="tr-btn-largo forte" data-salvar-eh>Salvar horário</button>`);
  const validar = () => {
    const ini = deDatetimeLocal($('#eh-ini', p).value);
    const fim = deDatetimeLocal($('#eh-fim', p).value);
    const durEl = $('#eh-dur', p), errEl = $('#eh-erro', p), btn = $('[data-salvar-eh]', p);
    if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim <= ini) {
      durEl.textContent = ''; errEl.textContent = 'O fim precisa ser depois do início.'; btn.disabled = true; return null;
    }
    const ms = fim - ini;
    durEl.innerHTML = `Duração: <b>${fmtDuracaoHumana(ms)}</b>`;
    errEl.textContent = ms > 4 * 3600000 ? 'Atenção: duração acima de 4 horas.' : '';
    btn.disabled = false;
    return { ini, fim };
  };
  $('#eh-ini', p).oninput = validar;
  $('#eh-fim', p).oninput = validar;
  validar();
  $('[data-salvar-eh]', p).onclick = async () => {
    const vals = validar();
    if (!vals) return;
    const atualizado = { ...s, data: chaveData(new Date(vals.ini)), inicioMs: vals.ini, fimMs: vals.fim };
    await db.put('workouts', atualizado.id, atualizado);
    await carregarDados(true);
    desenharHome();
    folhaDetalheSessao(atualizado.id);
    aviso('Horário do treino atualizado.');
  };
}

async function sincronizarRotinasDoHistorico(silencioso = false) {
  const extraidas = extrairRotinasDoHistorico(sessoesCache, catalogoAtual());
  if (!extraidas.length) {
    if (!silencioso) aviso('Nenhum treino encontrado no histórico para enxugar.');
    return 0;
  }
  const todas = await db.getAll('routines');
  for (const [k] of todas) {
    if (String(k).startsWith('hist-')) await db.del('routines', k);
  }
  for (const r of extraidas) {
    await db.put('routines', r.id, { ...r, nome: limparTextoCorrompido(r.nome) });
  }
  await carregarDados();
  if (!silencioso) {
    desenharHome();
    aviso(`${extraidas.length} ${extraidas.length === 1 ? 'treino atualizado' : 'treinos atualizados'} a partir do seu histórico.`);
  }
  return extraidas.length;
}

function folhaImportarHevy() {
  const p = abrirFolha('Importar do Hevy', `
    <p class="mudo" style="margin-top:0">No app Hevy: Perfil → Configurações → Exportar dados (CSV). Selecione o arquivo aqui; tudo fica só no seu aparelho.</p>
    <input type="file" id="hv-arq" accept=".csv,text/csv" style="width:100%;margin:8px 0 12px;font-size:1rem">
    <div id="hv-status" class="mudo"></div>`);
  $('#hv-arq', p).onchange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const buf = await f.arrayBuffer();
    const txt = decodificarCsvBytes(buf);
    const res = importarHevyCSV(txt, catalogoAtual());
    if (res.erro) { $('#hv-status', p).textContent = res.erro; return; }
    if (!res.sessoes.length) { $('#hv-status', p).textContent = 'Nenhuma sessão encontrada no CSV.'; return; }
    if (res.customizados.length) {
      const cfg = cfgTreino();
      const existentes = new Set((cfg.exerciciosCustom || []).map((x) => x.id));
      const novos = res.customizados.filter((x) => !existentes.has(x.id));
      if (novos.length) {
        estado.config.treino = { ...cfg, exerciciosCustom: [...(cfg.exerciciosCustom || []), ...novos] };
        await salvarConfig();
      }
    }
    for (const s of res.sessoes) await db.put('workouts', s.id, s);
    await carregarDados();
    const nRot = await sincronizarRotinasDoHistorico(true);
    fecharFolha();
    desenharHome();
    aviso(`${res.sessoes.length} sessões importadas e ${nRot} treinos atualizados.`);
  };
}

function folhaMesociclo() {
  const atual = cfgTreino().mesociclo;
  const p = abrirFolha(atual ? 'Ajustar mesociclo RP' : 'Novo mesociclo RP', `
    <p class="mudo" style="margin-top:0">Ajusta o RIR alvo semana a semana e entra em Deload na última semana (~50% séries e ~25% menos carga).</p>
    <div class="tr-campo-linha"><label for="ms-nome">Nome do ciclo</label><input id="ms-nome" type="text" value="${esc(atual?.nome || 'Hipertrofia Casa')}"></div>
    <div class="tr-grid-2">
      <div class="tr-campo-linha"><label for="ms-sem">Semanas de acúmulo</label>
        <select id="ms-sem">${[3, 4, 5, 6].map((n) => `<option value="${n}" ${(atual?.semanasAcumulo || 4) === n ? 'selected' : ''}>${n} sem. + 1 deload</option>`).join('')}</select>
      </div>
      <div class="tr-campo-linha"><label for="ms-ini">Data de início</label><input id="ms-ini" type="date" value="${esc(atual?.inicio || chaveData())}"></div>
    </div>
    <button type="button" class="tr-btn-largo forte" data-salvar-ms>Salvar mesociclo</button>
    ${atual ? '<button type="button" class="tr-btn-largo perigo" style="margin-top:8px" data-encerrar-ms>Encerrar mesociclo</button>' : ''}`);
  $('[data-salvar-ms]', p).onclick = async () => {
    const cfg = cfgTreino();
    estado.config.treino = {
      ...cfg,
      mesociclo: criarMesociclo({
        nome: $('#ms-nome', p).value.trim() || 'Mesociclo atual',
        semanasAcumulo: Number($('#ms-sem', p).value) || 4,
        inicio: $('#ms-ini', p).value || chaveData(),
      }),
    };
    await salvarConfig();
    fecharFolha();
    aviso('Mesociclo atualizado.');
    desenharHome();
  };
  const enc = $('[data-encerrar-ms]', p);
  if (enc) enc.onclick = async () => {
    const cfg = cfgTreino();
    estado.config.treino = { ...cfg, mesociclo: null };
    await salvarConfig();
    fecharFolha();
    aviso('Mesociclo encerrado.');
    desenharHome();
  };
}

function folhaNotaExercicio(exId) {
  const def = buscarExercicio(exId, catalogoAtual());
  const atual = cfgTreino().notasExercicios?.[exId] || '';
  const p = abrirFolha(`Nota · ${def?.nome || 'Exercício'}`, `
    <p class="mudo" style="margin-top:0">Fica sempre visível neste exercício (ex.: altura do rack, inclinação do banco, pegada).</p>
    <div class="tr-campo-linha"><textarea id="ne-txt" rows="3" maxlength="200" style="min-height:84px;border:1px solid var(--borda);border-radius:10px;background:var(--bg);color:var(--txt);padding:10px;font-size:1rem">${esc(atual)}</textarea></div>
    <button type="button" class="tr-btn-largo forte" data-salvar-ne>Salvar nota</button>`);
  $('[data-salvar-ne]', p).onclick = async () => {
    const cfg = cfgTreino();
    const notas = { ...(cfg.notasExercicios || {}) };
    const txt = $('#ne-txt', p).value.trim();
    if (txt) notas[exId] = txt; else delete notas[exId];
    estado.config.treino = { ...cfg, notasExercicios: notas };
    await salvarConfig();
    fecharFolha();
    aviso('Nota atualizada.');
    if (sessaoAtiva && $('#tr-crono-topo')) desenharSessao();
  };
}

function folhaFeedbackRP(exId) {
  const def = buscarExercicio(exId, catalogoAtual());
  const salvo = cfgTreino().feedbacksRP?.[exId] || { pump: 2, dorMuscular: 2, dorArticular: 1, esforco: 2 };
  const st = { pump: salvo.pump || 2, dorMuscular: salvo.dorMuscular || 2, dorArticular: salvo.dorArticular || 1, esforco: salvo.esforco || 2 };
  const p = abrirFolha(`Feedback RP · ${def?.nome || 'Exercício'}`, `
    <p class="mudo" style="margin-top:0">Ajusta automaticamente as séries deste exercício na próxima sessão do treino.</p>
    <div id="rp-rows"></div>
    <div id="rp-res"></div>
    <button type="button" class="tr-btn-largo forte" style="margin-top:12px" data-salvar-rp>Aplicar para próxima semana</button>`);
  const GRUPOS = [
    ['pump', 'Pump', ['Baixo', 'Bom', 'Forte']],
    ['dorMuscular', 'Dor musc.', ['Zero', 'No ponto', 'Muita']],
    ['dorArticular', 'Articulação', ['Zero', 'Leve', 'Alta']],
    ['esforco', 'Esforço', ['Fácil', 'Certo', 'Limite']],
  ];
  const pintar = () => {
    $('#rp-rows', p).innerHTML = GRUPOS.map(([k, rot, op]) => `<div class="tp-rp-row">
      <b>${rot}</b>
      ${op.map((label, i) => `<button type="button" data-rp-k="${k}" data-rp-v="${i + 1}" aria-pressed="${st[k] === i + 1}">${label}</button>`).join('')}
    </div>`).join('');
    const av = avaliarFeedbackRP(st);
    $('#rp-res', p).innerHTML = `<div class="tp-rp-res ${av.acao}"><b>${av.deltaSeries > 0 ? '+1 série' : av.deltaSeries < 0 ? '−1 série' : 'Manter séries'}:</b> ${esc(av.resumo)}</div>`;
  };
  pintar();
  $('#rp-rows', p).onclick = (e) => {
    const b = e.target.closest('[data-rp-k]');
    if (!b) return;
    st[b.dataset.rpK] = Number(b.dataset.rpV);
    pintar();
  };
  $('[data-salvar-rp]', p).onclick = async () => {
    const av = avaliarFeedbackRP(st);
    const cfg = cfgTreino();
    const fbs = { ...(cfg.feedbacksRP || {}) };
    fbs[exId] = { ...st, ...av, em: chaveData() };
    estado.config.treino = { ...cfg, feedbacksRP: fbs };
    await salvarConfig();
    fecharFolha();
    aviso(`Feedback RP salvo (${av.deltaSeries > 0 ? '+1 série' : av.deltaSeries < 0 ? '−1 série' : 'manter'}).`);
    if (sessaoAtiva && $('#tr-crono-topo')) desenharSessao();
  };
}
