// views/sugestao.js — "O que comer agora" (motor local coerente + Nutri IA integrada com cache de sessão)
// e contexto do histórico para os avisos de lançamento suspeito.

import { estado, lerDia, gravarDia, pesoAtual } from '../state.js';
import { db } from '../db.js';
import { criarItem, criarItemRapido, adicionarItem, distribuicaoRefeicoes, diaTeveTreino } from '../diary.js';
import { metaDoDia } from '../goals.js';
import { catalogo, registrarRecente } from '../custom.js';
import { candidatosFrequentes, sugerirSaudaveis, fracaoProximaRefeicao, BASICOS, tipoRefeicao, saudeAlimento } from '../inteligencia.js';
import { porcoesDe } from '../foods.js';
import { motorIA, sugerirComerAgoraIA } from '../ia.js';
import { montarDossieIntegrado } from '../coach-memoria.js';
import { analisarSaudePeriodo } from '../nutri-plus.js';
import { normalizar, idadeEm } from '../utils.js';
import { abrirFolha, fecharFolha, aviso, esc, $, vibrar, ic } from '../ui.js';
import { chaveData, somarDias, fmtKcal, fmtG } from '../utils.js';

// ---------- Cache de sessão das sugestões da Nutri IA ----------
const chaveCacheAgora = (data, refId, modo = 'ref') => `dieta-agora-ia:${data}:${refId}:${modo}`;
export function lerCacheAgoraIA(data, refId, modo = 'ref') {
  try {
    const raw = sessionStorage.getItem(chaveCacheAgora(data, refId, modo));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return Array.isArray(obj?.opcoes) && obj.opcoes.length ? obj.opcoes : null;
  } catch { return null; }
}
function salvarCacheAgoraIA(data, refId, opcoes, modo = 'ref') {
  try {
    if (!opcoes?.length) sessionStorage.removeItem(chaveCacheAgora(data, refId, modo));
    else sessionStorage.setItem(chaveCacheAgora(data, refId, modo), JSON.stringify({ em: Date.now(), opcoes }));
  } catch {}
}

// ---------- Histórico recente (cache curto em memória) ----------

let cache = null;   // { ts, diarios }
/** Diários dos últimos `dias` dias (cache de 1 min; gravar um dia não exige invalidar: é só sugestão). */
export async function diariosRecentes(dias = 30) {
  if (!cache || Date.now() - cache.ts > 60000) {
    cache = { ts: Date.now(), todos: (await db.getAll('diary')).map(([, d]) => d) };
  }
  const ini = somarDias(chaveData(), -dias);
  return cache.todos.filter((d) => d.data >= ini);
}

/** Contexto para avaliarSuspeito: kcal dos itens dos últimos 90 dias e gramas usuais (mediana) do alimento. */
export async function contextoSuspeito(foodId) {
  const itens = (await diariosRecentes(90)).flatMap((d) => Object.values(d.refeicoes || {}).flat());
  const gs = itens.filter((i) => foodId && i.foodId === foodId && i.g > 0).map((i) => i.g).sort((a, b) => a - b);
  return { kcalItensUsuario: itens.map((i) => i.n?.kcal || 0), gUsual: gs.length >= 2 ? gs[gs.length >> 1] : null };
}

// ---------- Refeição provável pelo horário ----------
export function refeicaoPeloHorario(refs = estado.config.refeicoes) {
  const h = new Date().getHours();
  const id = h < 10 ? 'cafe' : h < 15 ? 'almoco' : h < 18 ? 'lanche' : h < 22 ? 'jantar' : 'ceia';
  return (refs.find((r) => r.id === id) || refs[0])?.id;
}

// ---------- Candidatos: o que você come + despensa + básicos nutritivos da TACO ----------

let porNome = null;
/** Habituais da refeição (ou do dia) + básicos nutritivos do tipo de refeição (refId null = todos), marcando o que há na despensa. */
export async function candidatosAgora(refId, recentes, despensa = null) {
  const [cat, pantryRows] = await Promise.all([
    catalogo(),
    despensa ? Promise.resolve(null) : db.getAll('pantry').catch(() => []),
  ]);
  const listaDesp = despensa || (pantryRows || []).map(([, v]) => v).filter(Boolean);
  const emCasaNorm = listaDesp.filter((i) => i.status === 'tem').map((i) => normalizar(i.nome)).filter(Boolean);
  const emCasaFoodIds = new Set(listaDesp.filter((i) => i.status === 'tem' && i.foodId).map((i) => i.foodId));
  const estaNaDespensa = (f) => {
    if (!emCasaNorm.length && !emCasaFoodIds.size) return false;
    if (emCasaFoodIds.has(f.id)) return true;
    const nf = normalizar(f.nome.split(',')[0]);
    return emCasaNorm.some((nd) => nd.length >= 3 && (nf === nd || nf.startsWith(nd + ' ') || nd.startsWith(nf + ' ')));
  };

  porNome ||= new Map(cat.base.foods.map((f) => [f.nome, f]));
  const opc = { favoritos: estado.config.favoritos || [], ultimaQtd: estado.config.ultimaQtd || {}, max: 20 };
  let hab = refId ? candidatosFrequentes(recentes, (id) => cat.porId.get(id), { ...opc, refId }) : [];
  if (hab.length < 2) hab = candidatosFrequentes(recentes, (id) => cat.porId.get(id), opc);
  const ids = new Set(hab.map((c) => c.food.id));
  const nomes = refId ? BASICOS[tipoRefeicao(refId)] : [...BASICOS.leve, ...BASICOS.prato];
  const basicos = [...new Set(nomes)].map((n) => porNome.get(n)).filter((f) => f && !ids.has(f.id)).map((food) => ({
    food, vezes: 0, gTipico: estado.config.ultimaQtd[food.id]?.g || porcoesDe(food, cat.porcoes, estado.config.porcoesUsuario)[0]?.g || 100,
    naDespensa: estaNaDespensa(food),
  }));
  return [...hab.map((c) => ({ ...c, habitual: true, naDespensa: estaNaDespensa(c.food) })), ...basicos];
}

// ---------- Consulta integrada à Nutricionista IA para "O que comer agora" ----------

export async function consultarComerAgoraIA({ dia, restante, refId, modo = 'ref' }) {
  if (!(await motorIA())) throw new Error('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a Nutri IA.');
  const refs = estado.config.refeicoes;
  const dist = distribuicaoRefeicoes(refs, estado.config.distRef);
  const { vazias } = refeicaoAlvo(dia, refs);
  const f = modo === 'dia' ? 1 : fracaoProximaRefeicao(refId, refs.map((r) => r.id), vazias, dist);
  const metaRefeicao = Object.fromEntries(['kcal', 'prot', 'carb', 'gord'].map((k) => [k, Math.max(0, restante[k] || 0) * f]));
  const [recentes, pantryRows, waterRows, weightRows, workoutRows, routineRows, exames, pAtual, cat] = await Promise.all([
    diariosRecentes(30),
    db.getAll('pantry').catch(() => []),
    db.getAll('water').catch(() => []),
    db.getAll('weights').catch(() => []),
    db.getAll('workouts').catch(() => []),
    db.getAll('routines').catch(() => []),
    db.get('kv', 'exames').catch(() => []),
    pesoAtual().catch(() => 0),
    catalogo(),
  ]);
  const despensa = pantryRows.map(([, v]) => v).filter(Boolean);
  const sessoes = workoutRows.map(([, v]) => v).filter(Boolean);
  const rotinas = routineRows.map(([, v]) => v).filter(Boolean);
  const { montarCatalogo } = await import('../exercicios.js');
  const catTreino = montarCatalogo(estado.config.treino?.exerciciosCustom);
  const sessaoAtiva = (() => { try { return JSON.parse(localStorage.getItem('treinoAtivo') || 'null'); } catch { return null; } })();

  const habCand = candidatosFrequentes(recentes, (id) => cat.porId.get(id), { favoritos: estado.config.favoritos || [], refId, max: 14 })
    .filter((c) => !saudeAlimento(c.food).guloseima && saudeAlimento(c.food).nota >= 0.45);
  const habitos = habCand.map((c) => `${c.food.nome.split(',')[0]} (~${Math.round(c.gTipico)} g)`);

  let lacunasMicros = [];
  let saudeResumo = null;
  try {
    const hoje = chaveData();
    const ini = somarDias(hoje, -6);
    const d7 = recentes.filter((d) => d?.data >= ini && d?.data <= hoje);
    if (d7.length) {
      const pesoRef = pAtual || estado.perfil?.peso || 75;
      const idadeRef = estado.perfil?.nascimento ? idadeEm(estado.perfil.nascimento) : (estado.perfil?.idade || 30);
      const a7 = analisarSaudePeriodo(
        d7,
        waterRows,
        (dt) => metaDoDia(estado.metas, dt, pesoRef, { treino: diaTeveTreino(d7.find((x) => x.data === dt), dt, workoutRows) }),
        { sexo: estado.perfil?.sexo || 'M', idade: idadeRef, peso: pesoRef, foods: [...cat.meus, ...cat.base.foods], exames: Array.isArray(exames) ? exames : [], calorAgua: !!estado.config.agua?.calor },
      );
      lacunasMicros = (a7.lacunas || []).slice(0, 4).map((l) => `${l.nome} (${l.pct}%)`);
      saudeResumo = { qualidadeMedia: a7.qualidadeMedia, novaPctKcal: a7.novaRuinsPctKcal ?? a7.novaPctKcal, plantasSemanaEst: a7.plantasSemanaEst, lacunasTop: lacunasMicros };
    }
  } catch {}

  const dossie = montarDossieIntegrado({
    perfil: estado.perfil ? { ...estado.perfil, peso: pAtual || estado.perfil.peso } : null,
    metas: estado.metas,
    config: estado.config,
    dias: recentes,
    diarioHoje: dia,
    aguas: waterRows,
    pesos: weightRows,
    despensa,
    sessoes,
    sessaoAtiva,
    rotinas,
    catalogo: catTreino,
    memoriaLonga: estado.config.iaMemoria?.fatos || [],
    exames: Array.isArray(exames) ? exames : [],
    saudeResumo,
  });
  const nomeRef = refs.find((x) => x.id === refId)?.nome || 'próxima refeição';
  const opcoes = await sugerirComerAgoraIA({ dossie, despensa, restante, metaRefeicao, refeicao: nomeRef, distribuicao: dist, habitos, lacunasMicros });
  if (opcoes?.length) salvarCacheAgoraIA(dia.data, refId, opcoes, modo);
  return opcoes;
}

/** Lança uma opção sugerida pela Nutri IA na refeição escolhida, com match exato (incluindo alimentos criados pelo usuário) e Desfazer. */
export async function lancarOpcaoIA(data, refId, op, aoLancar) {
  if (!op?.itens?.length) return;
  const cat = await catalogo();
  const todosFoods = [...cat.meus, ...cat.base.foods];
  const refs = estado.config.refeicoes || [];
  const nomeRef = refs.find((x) => x.id === refId)?.nome || 'Refeição';
  const antes = await lerDia(data);
  let d = antes;
  for (const it of op.itens) {
    const kTaco = normalizar(it.nomeTaco || '');
    const kNome = normalizar(it.nome || '');
    const gItem = Math.max(1, Math.round(it.g || 100));
    const foodExato = (kNome.length >= 3 && todosFoods.find((f) => normalizar(f.nome) === kNome || normalizar(f.nome.split(',')[0]) === kNome))
      || (kTaco.length >= 3 && todosFoods.find((f) => normalizar(f.nome) === kTaco))
      || null;
    const kcalFood = foodExato && foodExato.kcal != null ? (foodExato.kcal * gItem) / 100 : null;
    const compativel = kcalFood != null && (it.kcal <= 0 || Math.abs(kcalFood - it.kcal) <= Math.max(45, it.kcal * 0.3));
    const item = (foodExato && compativel)
      ? criarItem(foodExato, gItem)
      : { ...criarItemRapido({ nome: `${it.nome} (≈${fmtG(gItem)} g)`, kcal: it.kcal, prot: it.prot, carb: it.carb, gord: it.gord, fibra: it.fibra ?? null, sodio_mg: null }), fonte: 'Nutri IA' };
    if (foodExato && compativel) registrarRecente(foodExato.id);
    d = adicionarItem(d, refId, nomeRef, item);
  }
  await gravarDia(d);
  salvarCacheAgoraIA(data, refId, null, 'ref');
  salvarCacheAgoraIA(data, refId, null, 'dia');
  vibrar(15);
  await aoLancar?.();
  aviso(`"${op.titulo}" → ${nomeRef}`, { acao: async () => { await gravarDia(antes); aoLancar?.(); } });
}

// ---------- Primeira sugestão (cartão do Diário) ----------

/** Refeição alvo: a do horário; se já tem itens, a próxima vazia. */
function refeicaoAlvo(dia, refs) {
  const vazias = new Set(refs.filter((r) => !(dia.refeicoes[r.id] || []).length).map((r) => r.id));
  const ordem = refs.map((r) => r.id), ini = ordem.indexOf(refeicaoPeloHorario(refs));
  return { vazias, refId: ordem.slice(Math.max(0, ini)).find((id) => vazias.has(id)) || ordem[Math.max(0, ini)] };
}

/** Melhor combinação para a próxima refeição (usa cache da Nutri IA se já gerado hoje; senão motor local coerente). */
export async function primeiraSugestao(dia, restante) {
  const refs = estado.config.refeicoes;
  const { vazias, refId } = refeicaoAlvo(dia, refs);
  const nomeRef = refs.find((r) => r.id === refId)?.nome || '';
  const f = fracaoProximaRefeicao(refId, refs.map((r) => r.id), vazias, distribuicaoRefeicoes(refs, estado.config.distRef));
  const alvo = Object.fromEntries(['kcal', 'prot', 'carb', 'gord'].map((k) => [k, Math.max(0, restante[k] || 0) * f]));
  if (alvo.kcal < 50) return null;

  const cacheIA = lerCacheAgoraIA(dia.data, refId);
  if (cacheIA?.length) {
    const op = cacheIA[0];
    const tot = {
      kcal: op.itens.reduce((s, x) => s + (x.kcal || 0), 0),
      prot: op.itens.reduce((s, x) => s + (x.prot || 0), 0),
      carb: op.itens.reduce((s, x) => s + (x.carb || 0), 0),
      gord: op.itens.reduce((s, x) => s + (x.gord || 0), 0),
    };
    return { refId, nomeRef, origem: 'ia', opcaoIA: op, opcoesIA: cacheIA, tot };
  }

  const recentes = await diariosRecentes(30);
  const cands = await candidatosAgora(refId, recentes);
  const combo = sugerirSaudaveis(alvo, cands, { n: 1, agrado: false, coerente: true, refId })[0];
  return combo ? { refId, nomeRef, origem: 'local', combo } : null;
}

/** Lança uma combinação na refeição, com desfazer. */
export async function lancarCombo(data, refId, combo, aoLancar) {
  const nomeRef = estado.config.refeicoes.find((x) => x.id === refId)?.nome;
  const antes = await lerDia(data);
  let d = antes;
  for (const it of combo.itens) { d = adicionarItem(d, refId, nomeRef, criarItem(it.food, it.g)); registrarRecente(it.food.id); }
  await gravarDia(d);
  salvarCacheAgoraIA(data, refId, null, 'ref');
  salvarCacheAgoraIA(data, refId, null, 'dia');
  vibrar(15);
  await aoLancar?.();
  aviso(`${combo.itens.length} item(ns) → ${nomeRef}`, { acao: async () => { await gravarDia(antes); aoLancar?.(); } });
}

// ---------- Folha "O que comer agora" ----------

export async function folhaOQueComer({ dia, restante, aoLancar, pedirIAJa = false }) {
  const recentes = await diariosRecentes(30);
  const pantryRows = await db.getAll('pantry').catch(() => []);
  const despensa = pantryRows.map(([, v]) => v).filter(Boolean);
  const candsDia = await candidatosAgora(null, recentes, despensa);
  const cacheRef = new Map();
  const candsDe = async (ref) => cacheRef.get(ref) || cacheRef.set(ref, await candidatosAgora(ref, recentes, despensa)).get(ref);
  const refs = estado.config.refeicoes;
  const dist = distribuicaoRefeicoes(refs, estado.config.distRef);
  const alvoInicial = refeicaoAlvo(dia, refs), vazias = alvoInicial.vazias;
  let refId = alvoInicial.refId, modo = 'ref', combos = [], opcoesIA = lerCacheAgoraIA(dia.data, refId), carregandoIA = false, erroIA = '';
  const p = abrirFolha('O que comer agora', '<div id="oqc"></div>', { foco: false });
  const r0 = (o, k) => Math.max(0, o[k] || 0);
  const desenhar = async () => {
    const f = modo === 'dia' ? 1 : fracaoProximaRefeicao(refId, refs.map((r) => r.id), vazias, dist);
    const alvo = Object.fromEntries(['kcal', 'prot', 'carb', 'gord'].map((k) => [k, r0(restante, k) * f]));
    combos = sugerirSaudaveis(alvo, modo === 'dia' ? candsDia : await candsDe(refId), { n: 3, agrado: true, coerente: true, refId });
    const nomeRef = refs.find((x) => x.id === refId)?.nome || '';
    $('#oqc', p).innerHTML = `
      <div class="seg" role="group"><button type="button" data-modo="ref" aria-pressed="${modo === 'ref'}">Próxima refeição</button>
        <button type="button" data-modo="dia" aria-pressed="${modo === 'dia'}">Restante do dia</button></div>
      <label class="campo"><span>Refeição</span><select name="ref">${refs.map((x) =>
        `<option value="${x.id}" ${x.id === refId ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
      <p class="mudo">Alvo${modo === 'ref' ? ` para ${esc(nomeRef)} (${Math.round(f * 100)}% do que falta hoje)` : ' (tudo o que falta hoje)'}:
        <b class="num">${fmtKcal(alvo.kcal)} kcal</b> · P ${fmtG(alvo.prot)} · C ${fmtG(alvo.carb)} · G ${fmtG(alvo.gord)} g.</p>
      <div class="oqc-ia-box">
        <button type="button" class="btn bloco ${opcoesIA?.length ? 'suave' : 'prim'}" data-pedir-ia ${carregandoIA ? 'disabled' : ''}>${ic('sparkles', 'p')} ${carregandoIA ? 'Montando receitas com a Nutri IA…' : opcoesIA?.length ? 'Gerar novas receitas com Nutri IA' : 'Receitas personalizadas (Nutri IA)'}</button>
        ${erroIA ? `<p class="erro" style="margin:6px 0 0">${esc(erroIA)}</p>` : ''}
        ${opcoesIA?.length ? `<div class="oqc-ia-res">
          <p class="mudo" style="margin:10px 0 4px;font-weight:600">Recomendações da Nutri IA</p>
          ${opcoesIA.map((op, i) => {
            const totIA = {
              kcal: op.itens.reduce((s, x) => s + (x.kcal || 0), 0),
              prot: op.itens.reduce((s, x) => s + (x.prot || 0), 0),
              carb: op.itens.reduce((s, x) => s + (x.carb || 0), 0),
              gord: op.itens.reduce((s, x) => s + (x.gord || 0), 0),
            };
            return `<div class="card sug-combo oqc-ia-card" style="margin:8px 0;padding:12px">
              <div class="oqc-ia-topo">
                <b>${esc(op.titulo)}</b>
                <span class="chip">${op.soDespensa ? 'Em casa' : 'Com extras'}</span>
              </div>
              <ul class="lista-simples">${op.itens.map((it) => `<li><span>${esc(it.nome)}</span> <b class="num">${fmtG(it.g)} g</b></li>`).join('')}</ul>
              <p class="num mudo" style="margin:6px 0">${fmtKcal(totIA.kcal)} kcal · P ${fmtG(totIA.prot)} · C ${fmtG(totIA.carb)} · G ${fmtG(totIA.gord)} g</p>
              ${op.justificativa ? `<p class="mudo" style="margin:0 0 6px;font-size:var(--fs-13)">${esc(op.justificativa)}</p>` : ''}
              ${op.preparo ? `<p class="mudo" style="margin:0 0 8px;font-size:var(--fs-13)"><b>Preparo:</b> ${esc(op.preparo)}</p>` : ''}
              <button type="button" class="btn prim bloco" data-lancar-ia="${i}">Lançar em ${esc(nomeRef)}</button>
            </div>`;
          }).join('')}
        </div>` : ''}
      </div>
      <p class="mudo" style="margin:12px 0 4px;font-weight:600">Combinações rápidas (offline, pelos seus hábitos)</p>
      ${combos.length ? combos.map((c, i) => `<div class="card sug-combo${c.tipo === 'agrado' ? ' agrado' : ''}" style="margin:10px 0;padding:12px">
        <div class="oqc-ia-topo" style="margin-bottom:6px">
          <b>${esc(c.titulo || 'Combinação equilibrada')}</b>
          <span class="chip">${c.tipo === 'agrado' ? ic('cake-slice', 'p') + ' agrado' : ic('leaf', 'p') + (c.usaDespensa ? ' em casa' : c.usaHabitos ? ' seu hábito' : ' nutritivo')}</span>
        </div>
        <ul class="lista-simples">${c.itens.map((it) => `<li><span>${esc(it.food.nome.split(',')[0])}</span> <b class="num">${fmtG(it.g)} g</b></li>`).join('')}</ul>
        <p class="num mudo" style="margin:6px 0 8px">${fmtKcal(c.tot.kcal)} kcal · P ${fmtG(c.tot.prot)} · C ${fmtG(c.tot.carb)} · G ${fmtG(c.tot.gord)} g</p>
        <button type="button" class="btn suave bloco" data-lancar-combo="${i}">Lançar em ${esc(nomeRef)}</button></div>`).join('')
        : `<p class="nota">${r0(restante, 'kcal') < 50 ? 'Você já está na meta de hoje.' : alvo.kcal < 50 ? 'Quase nada previsto para esta refeição; veja "Restante do dia".'
          : 'Ainda não há alimentos frequentes ou favoritos suficientes. Lance refeições por alguns dias ou use a Nutri IA acima.'}</p>`}`;
  };

  const dispararIA = async () => {
    if (carregandoIA) return;
    carregandoIA = true; erroIA = '';
    await desenhar();
    try {
      opcoesIA = await consultarComerAgoraIA({ dia, restante, refId, modo });
      if (!opcoesIA?.length) erroIA = 'A Nutri IA não retornou sugestões agora. Tente novamente.';
    } catch (err) {
      erroIA = err?.message || 'Não foi possível consultar a Nutri IA agora.';
    } finally {
      carregandoIA = false;
      if (p.isConnected) await desenhar();
    }
  };

  await desenhar();
  if (pedirIAJa && !opcoesIA?.length) dispararIA();
  p.onchange = (e) => { if (e.target.name === 'ref') { refId = e.target.value; opcoesIA = lerCacheAgoraIA(dia.data, refId, modo); desenhar(); } };
  p.onclick = async (e) => {
    const m = e.target.closest('[data-modo]');
    if (m) { modo = m.dataset.modo; opcoesIA = lerCacheAgoraIA(dia.data, refId, modo); return desenhar(); }
    if (e.target.closest('[data-pedir-ia]')) return dispararIA();
    const bi = e.target.closest('[data-lancar-ia]');
    if (bi && opcoesIA) {
      const op = opcoesIA[Number(bi.dataset.lancarIa)];
      if (!op) return;
      fecharFolha();
      return lancarOpcaoIA(dia.data, refId, op, aoLancar);
    }
    const b = e.target.closest('[data-lancar-combo]');
    if (!b) return;
    fecharFolha();
    await lancarCombo(dia.data, refId, combos[Number(b.dataset.lancarCombo)], aoLancar);
  };
}
