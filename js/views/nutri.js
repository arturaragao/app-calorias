// views/nutri.js — Tela unificada Nutrição 2.0 (Kit UI v3):
// Despensa & Geladeira | Chef IA (fechar o dia) | Nutricionista (saúde e micros) | Compras Inteligentes.

import { db } from '../db.js';
import { estado, lerDia, gravarDia, pesoAtual, salvarMetas } from '../state.js';
import { ic } from '../icones.js';
import { topo, esc, $, aviso, abrirFolha, fecharFolha, confirmar, vibrar } from '../ui.js';
import { chaveData, somarDias, fmtKcal, fmtMacro, fmtNum, fmtData, idadeEm, normalizar, uid } from '../utils.js';
import { carregarBase, buscar } from '../foods.js';
import { lerEquivalentesKv } from '../micros.js';
import { lerClimaCacheHoje } from '../clima.js';
import { autoLigarEquivalentesFaltantes } from './micros-ui.js';
import { registrarRecente } from '../custom.js';
import { totalDia, ehTreino, ehPlantao, diaTeveTreino, criarItem, criarItemRapido, adicionarItem, distribuicaoRefeicoes, proximaRefeicao, alvoRefeicao } from '../diary.js';
import { metaDoDia, registrarHistorico } from '../goals.js';
import { comprimirDataUrl, dataUrlParaBlob } from '../photos.js';
import { ligarBotaoCamera } from './camera.js';
import { motorIA, escanearDespensaFoto, escanearListaOuCupomFoto, sugerirChefIA, analiseNutricionistaIA, analisarComprasIA, lerRascunhosMidia, salvarRascunhoMidia, removerRascunhoMidia } from '../ia.js';
import { montarDossieIntegrado } from '../coach-memoria.js';
import { refeicaoPeloHorario } from './sugestao.js';
import { renderEspecialista } from './especialista-ui.js';
import { ordemDe, salvarOrdem, primeiraDaOrdem, BLOCOS } from '../layout.js';
import { ligarArrastar } from '../arrastar.js';
import { suportaVoz, ditar } from '../voz.js';
import {
  CATEGORIAS_DESPENSA, STATUS_DESPENSA, STATUS_ROTULO, proximoStatus, inferirCategoriaDespensa,
  parsearListaItensTexto, normalizarUnidadeItem, fmtQtdItem, mesclarRegistroDespensa,
  analisarSaudePeriodo, sugerirComprasInteligentes, sugerirRefeicoesDespensa,
  calcularRazoesClinicas, oraculoNutrientes,
} from '../nutri-plus.js';

const ABAS_MAPA = Object.fromEntries(BLOCOS.nutriAbas);
const abasOrdenadas = () => ordemDe('nutriAbas').map((id) => [id, ABAS_MAPA[id] || id]);

let telaEl = null;
let abaAtual = null;
let periodoSaude = 7;
let itensDespensa = [];
let baseAlim = [];
let baseObjCache = null;
let indiceAlim = [];
let analiseAtual = null;
let iaChefCache = null;
let iaNutriCache = null;
let iaComprasCache = null;
let chefRefSel = null;
let chefPlantaoOverride = null;
let examesCache = [];
let examesCarregados = false;
let buscaDesp = '';
let perguntaNutriPendente = null;

const idadePerfil = (p) => (p?.nascimento ? idadeEm(p.nascimento) : p?.idade || 30);

function lerCacheIA(chave) {
  try {
    const raw = sessionStorage.getItem(chave);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && obj.data === chaveData() ? obj.val : null;
  } catch { return null; }
}
function gravarCacheIA(chave, val) {
  try {
    if (val == null) sessionStorage.removeItem(chave);
    else sessionStorage.setItem(chave, JSON.stringify({ data: chaveData(), val }));
  } catch {}
}
const chaveChefCache = () => `dieta-ia-chef:${chefRefSel || 'auto'}:${String(chefPlantaoOverride)}`;
const chaveNutriCache = () => `dieta-ia-nutri:${periodoSaude}`;
const CHAVE_COMPRAS_CACHE = 'dieta-ia-compras';

async function carregarDespensa() {
  const [rows, ex] = await Promise.all([
    db.getAll('pantry'),
    db.get('kv', 'exames').catch(() => []),
  ]);
  examesCache = Array.isArray(ex) ? ex : [];
  examesCarregados = true;
  itensDespensa = rows.map(([, v]) => v).filter(Boolean)
    .sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR'));
}

async function calcularSaude(dias = periodoSaude, { lerExames = false } = {}) {
  const hoje = chaveData();
  const ini = somarDias(hoje, -(dias - 1));
  const [dRows, wRows, peso, ws, ex, customRows, eqMapaIni] = await Promise.all([
    db.getAll('diary'),
    db.getAll('water'),
    pesoAtual(),
    db.getAll('workouts').catch(() => []),
    lerExames || !examesCarregados ? db.get('kv', 'exames').catch(() => []) : Promise.resolve(examesCache),
    db.getAll('customFoods').catch(() => []),
    lerEquivalentesKv(db).catch(() => ({})),
  ]);
  if (lerExames || !examesCarregados) {
    examesCache = Array.isArray(ex) ? ex : [];
    examesCarregados = true;
  }
  const customList = (customRows || []).map(([, v]) => v).filter(Boolean);
  const diarios = dRows.map(([, d]) => d).filter((d) => d?.data >= ini && d?.data <= hoje);
  let eqMapa = eqMapaIni;
  if (baseObjCache?.foods?.length) {
    const itensPeriodo = diarios.flatMap((d) => Object.values(d?.refeicoes || {}).flat());
    const resAuto = await autoLigarEquivalentesFaltantes(baseObjCache, {
      itens: itensPeriodo,
      customFoods: customList,
    }).catch(() => ({ adicionados: 0, eqMapa: eqMapaIni }));
    eqMapa = resAuto.eqMapa;
  }
  const metaFn = (dt) => metaDoDia(estado.metas, dt, peso, { treino: diaTeveTreino(diarios.find((x) => x.data === dt), dt, ws) });
  const treinoHoje = diaTeveTreino(diarios.find((x) => x.data === hoje), hoje, ws);
  analiseAtual = analisarSaudePeriodo(diarios, wRows, metaFn, {
    sexo: estado.perfil?.sexo || 'M',
    idade: idadePerfil(estado.perfil),
    peso,
    foods: [...customList, ...baseAlim],
    exames: examesCache,
    calorAgua: !!estado.config.agua?.calor,
    climaAgua: estado.config.agua?.climaAuto !== false ? lerClimaCacheHoje() : null,
    treinoHoje,
    eqMapa,
    base: baseObjCache,
  });
  return analiseAtual;
}

export async function render(tela) {
  const seqNav = tela?.dataset?.navSeq || '';
  telaEl = tela;
  const ordem = ordemDe('nutriAbas');
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const abaQ = q.get('aba');
  const rascMidiaQ = q.get('rascMidia');
  const pergQ = q.get('q');
  if (abaQ && ordem.includes(abaQ)) abaAtual = abaQ;
  else if (!abaAtual || !ordem.includes(abaAtual)) {
    abaAtual = primeiraDaOrdem(BLOCOS.nutriAbas.map(([id]) => id), estado.config?.layout?.nutriAbas?.ordem, estado.config?.layout?.nutriAbas?.ocultos) || 'chef';
  }
  if (pergQ) perguntaNutriPendente = pergQ;
  if (rascMidiaQ || pergQ) history.replaceState(null, '', '#nutri?aba=' + encodeURIComponent(abaAtual));
  if (!iaChefCache) iaChefCache = lerCacheIA(chaveChefCache());
  if (!iaNutriCache) iaNutriCache = lerCacheIA(chaveNutriCache());
  if (!iaComprasCache) iaComprasCache = lerCacheIA(CHAVE_COMPRAS_CACHE);
  await carregarDespensa();
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  if (abaAtual === 'despensa') {
    await desenhar();
    if (rascMidiaQ) retomarMidiaNutri(rascMidiaQ);
    (baseObjCache?.foods?.length ? Promise.resolve(baseObjCache) : carregarBase().catch(() => ({ foods: [], indice: [] })))
      .then((base) => {
        if (base && Array.isArray(base.foods) && base.foods.length) {
          baseObjCache = base;
          baseAlim = base.foods;
          indiceAlim = base.indice || [];
        }
        return calcularSaude(periodoSaude).catch(() => null);
      })
      .then(() => {
        if (telaEl === tela && abaAtual !== 'despensa' && tela.isConnected) desenhar().catch(() => {});
      });
    return;
  }
  const base = baseObjCache?.foods?.length ? baseObjCache : await carregarBase().catch(() => ({ foods: [], indice: [] }));
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  if (Array.isArray(base?.foods) && base.foods.length) {
    baseObjCache = base;
    baseAlim = base.foods;
    indiceAlim = base.indice || [];
  }
  await calcularSaude(periodoSaude);
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  await desenhar();
  if (rascMidiaQ) retomarMidiaNutri(rascMidiaQ);
}

async function retomarMidiaNutri(id) {
  const lista = await lerRascunhosMidia(db).catch(() => ({ itens: [] }));
  const it = lista.itens.find((x) => x.id === id);
  if (!it) return aviso('Este rascunho já foi concluído ou descartado.');
  if (it.tipo === 'geladeira') return folhaFotoDespensa({ rascunhoId: it.id });
  return folhaAdicionarVarios(it.meta?.destino || 'despensa', { rascunhoId: it.id });
}

function ligarArrastarAbasNutri() {
  const bar = telaEl?.querySelector('.subtabs');
  if (!bar) return;
  ligarArrastar(bar, {
    seletor: '[data-aba]',
    apenasFilhos: true,
    idDe: (el) => el.dataset.aba,
    ignorarBotoesInternos: false,
    eixo: 'x',
    atrasoMs: 400,
    aoReordenar: (novaOrdem) => {
      salvarOrdem('nutriAbas', novaOrdem);
      aviso('Ordem das abas salva');
    },
  });
}

async function desenhar() {
  topo('<h1 class="esq">Nutrição</h1>');
  const abas = abasOrdenadas();

  if (abaAtual === 'ia') {
    telaEl.innerHTML = `<div class="nt-wrap">
      <div class="subtabs" role="tablist" aria-label="Seções de Nutrição">
        ${abas.map(([id, rot]) => `<button type="button" role="tab" data-aba="${id}" aria-selected="${abaAtual === id}">${rot}</button>`).join('')}
      </div>
      <div id="nt-ia-box"></div>
    </div>`;
    telaEl.querySelectorAll('[data-aba]').forEach((b) => {
      b.onclick = () => { abaAtual = b.dataset.aba; desenhar(); };
    });
    ligarArrastarAbasNutri();
    const pIni = perguntaNutriPendente;
    perguntaNutriPendente = null;
    await renderEspecialista(telaEl.querySelector('#nt-ia-box'), {
      papel: 'nutricionista',
      perguntaInicial: pIni,
      aoLancarRefeicao: async (refSug) => {
        if (!refSug?.itens?.length) return;
        if (!baseAlim.length) {
          const b = await carregarBase().catch(() => ({ foods: [], indice: [] }));
          baseAlim = Array.isArray(b?.foods) ? b.foods : [];
          indiceAlim = b?.indice || [];
        }
        const hoje = chaveData();
        const refs = estado.config.refeicoes || [];
        const refMatch = refSug.refeicaoId && refs.find((r) => r.id === refSug.refeicaoId);
        const refId = refMatch ? refMatch.id : refeicaoPeloHorario();
        const nomeRef = refs.find((r) => r.id === refId)?.nome || 'Refeição';
        const antes = await lerDia(hoje);
        let d = antes;
        for (const it of refSug.itens) {
          const kNome = normalizar(it.nome);
          const gItem = Math.max(1, Math.round(it.g || 100));
          const foodExato = kNome.length >= 3
            ? baseAlim.find((f) => normalizar(f.nome) === kNome || normalizar(f.nome.split(',')[0]) === kNome)
            : null;
          const kcalEstFood = foodExato && foodExato.kcal != null ? (foodExato.kcal * gItem) / 100 : null;
          const kcalCompativel = kcalEstFood != null && (it.kcal <= 0 || Math.abs(kcalEstFood - it.kcal) <= Math.max(45, it.kcal * 0.3));
          const item = (foodExato && kcalCompativel)
            ? criarItem(foodExato, gItem)
            : { ...criarItemRapido({ nome: `${it.nome} (≈${fmtNum(gItem)} g)`, kcal: it.kcal, prot: it.prot, carb: it.carb, gord: it.gord, fibra: it.fibra ?? null, sodio_mg: null }), fonte: 'Nutri IA' };
          if (foodExato && kcalCompativel) registrarRecente(foodExato.id);
          d = adicionarItem(d, refId, nomeRef, item);
        }
        await gravarDia(d);
        vibrar(15);
        aviso(`"${refSug.titulo}" lançado em ${nomeRef}.`, {
          acao: async () => { await gravarDia(antes); aviso('Lançamento desfeito.'); },
        });
      },
      aoAdicionarCompras: async (itens) => {
        if (!itens?.length) return;
        const { paraGravar, novos, atualizados } = salvarItensMesclados(
          itens.map((x) => ({ nome: x.nome, quantidade: 1, unidade: 'un', categoria: inferirCategoriaDespensa(x.nome) })),
          'compras',
        );
        await Promise.all(paraGravar.map((it) => db.put('pantry', it.id, it)));
        await carregarDespensa();
        const partes = [];
        if (novos) partes.push(`${novos} ${novos === 1 ? 'novo' : 'novos'}`);
        if (atualizados) partes.push(`${atualizados} ${atualizados === 1 ? 'atualizado' : 'atualizados'}`);
        aviso(`Lista de compras atualizada (${partes.join(', ') || paraGravar.length + ' itens'}).`);
      },
      aoAjustarMetas: async (ms) => {
        if (!ms?.kcal) return;
        if (!estado.metas?.base) return aviso('Configure suas metas iniciais primeiro em Configurações › Metas.');
        const piso = estado.perfil?.sexo === 'F' ? 1200 : 1500;
        const kcalAlvo = Math.max(piso, Math.round(ms.kcal));
        const pesoRef = (await pesoAtual().catch(() => 0)) || Number(estado.perfil?.peso) || 0;
        const m = structuredClone(estado.metas);
        const media = (x) => (
          x.modo === 'semana' && Array.isArray(x.semana) && x.semana.length
            ? x.semana.reduce((s, c) => s + (Number(c.kcal) || 0), 0) / x.semana.length
            : x.modo === 'treino' && x.treinoCiclo?.mediaSemanal > 0
              ? x.treinoCiclo.mediaSemanal
              : Number(x.base?.kcal) || kcalAlvo
        );
        const delta = Math.round(kcalAlvo - media(m));
        const detalhes = [
          `~${fmtKcal(kcalAlvo)} kcal/dia (${delta >= 0 ? '+' : ''}${fmtKcal(delta)} kcal)`,
          ms.prot != null ? `P ${fmtNum(ms.prot)} g` : '',
          ms.carb != null ? `C ${fmtNum(ms.carb)} g` : '',
          ms.gord != null ? `G ${fmtNum(ms.gord)} g` : '',
        ].filter(Boolean).join(' · ');
        if (!(await confirmar(`Aplicar nova meta a partir de hoje: ${detalhes}? Dias anteriores mantêm a meta da época.`, { titulo: 'Aplicar meta da Nutri IA', ok: 'Aplicar' }))) return;
        const antes = estado.metas;
        const aplicarMacros = (conj, novoKcal) => {
          conj.kcal = novoKcal;
          if (ms.prot == null && ms.gord == null) return;
          if (conj.macroModo === 'g') {
            conj.g = {
              ...(conj.g || {}),
              ...(ms.prot != null ? { prot: Math.round(ms.prot) } : {}),
              ...(ms.gord != null ? { gord: Math.round(ms.gord) } : {}),
            };
          } else if (conj.macroModo === 'gkg' && pesoRef > 0) {
            conj.gkg = {
              ...(conj.gkg || {}),
              ...(ms.prot != null ? { prot: Math.round((ms.prot / pesoRef) * 100) / 100 } : {}),
              ...(ms.gord != null ? { gord: Math.round((ms.gord / pesoRef) * 100) / 100 } : {}),
            };
          } else {
            const pPct = ms.prot != null ? Math.min(45, Math.max(12, Math.round(((ms.prot * 4) / novoKcal) * 100))) : (conj.pct?.prot ?? 28);
            const gPct = ms.gord != null ? Math.min(45, Math.max(15, Math.round(((ms.gord * 9) / novoKcal) * 100))) : (conj.pct?.gord ?? 27);
            const cPct = Math.max(5, 100 - pPct - gPct);
            conj.pct = { prot: pPct, carb: cPct, gord: Math.max(5, 100 - pPct - cPct) };
          }
        };
        aplicarMacros(m.base, Math.max(piso, Math.round((Number(m.base.kcal) || kcalAlvo) + delta)));
        if (Array.isArray(m.semana)) {
          m.semana.forEach((c) => aplicarMacros(c, Math.max(piso, Math.round((Number(c.kcal) || kcalAlvo) + delta))));
        }
        if (m.treinoCiclo && Number(m.treinoCiclo.mediaSemanal) > 0) {
          m.treinoCiclo.mediaSemanal = Math.max(piso, Math.round(m.treinoCiclo.mediaSemanal + delta));
        }
        await salvarMetas(registrarHistorico(m, chaveData()));
        aviso(`Meta atualizada para ${fmtKcal(kcalAlvo)} kcal.`, {
          acao: async () => { await salvarMetas(antes); aviso('Meta anterior restaurada.'); },
        });
      },
    });
    return;
  }

  let corpo = '';
  if (abaAtual === 'despensa') corpo = renderDespensa();
  else if (abaAtual === 'chef') corpo = await renderChef();
  else if (abaAtual === 'nutri') corpo = renderSaude();
  else corpo = renderCompras();

  telaEl.innerHTML = `<div class="nt-wrap">
    <div class="subtabs" role="tablist" aria-label="Seções de Nutrição">
      ${abas.map(([id, rot]) => `<button type="button" role="tab" data-aba="${id}" aria-selected="${abaAtual === id}">${rot}</button>`).join('')}
    </div>
    ${corpo}
  </div>`;

  ligarEventos();
  ligarArrastarAbasNutri();
}

// ---------- Sub-aba 1: Despensa & Geladeira ----------

function renderListaDespensa() {
  const q = normalizar(buscaDesp);
  const filtrados = q ? itensDespensa.filter((i) => normalizar(`${i.nome} ${i.categoria}`).includes(q)) : itensDespensa;
  if (!filtrados.length) {
    return `<div class="tr-grupo"><div class="tr-vazio">${q ? 'Nenhum item encontrado para esse filtro.' : 'Sua despensa ainda está vazia. Adicione itens acima ou tire uma foto da geladeira para o Chef IA sugerir refeições.'}</div></div>`;
  }
  const porCat = new Map();
  for (const it of filtrados) (porCat.get(it.categoria) || porCat.set(it.categoria, []).get(it.categoria)).push(it);
  return [...porCat.entries()].map(([cat, lista]) => `
    <div class="tr-sec-h"><h2>${esc(cat)}</h2><span class="mudo">${lista.length}</span></div>
    <div class="tr-grupo">
      ${lista.map((it) => {
        const stSeguro = STATUS_DESPENSA.includes(it.status) ? it.status : 'tem';
        const qtdTxt = fmtQtdItem(it.quantidade, it.unidade);
        const sub = [qtdTxt, it.validade ? `Validade: ${esc(fmtData(it.validade))}` : ''].filter(Boolean).join(' · ') || 'Toque no selo para mudar status';
        return `<div class="tr-cel sem-ic">
          <div class="tr-cel-txt" data-editar-item="${esc(it.id)}" role="button" tabindex="0">
            <b>${esc(it.nome)}</b>
            <small>${sub}</small>
          </div>
          <button type="button" class="nt-status ${stSeguro}" data-status="${esc(it.id)}">${STATUS_ROTULO[stSeguro]}</button>
        </div>`;
      }).join('')}
    </div>`).join('');
}

function renderDespensa() {
  const tem = itensDespensa.filter((i) => i.status === 'tem').length;
  const acab = itensDespensa.filter((i) => i.status !== 'tem').length;

  return `
    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${tem} ${tem === 1 ? 'item em casa' : 'itens em casa'}</b>
        <span>${acab} acabando ou em falta</span>
      </div>
      <div class="nt-acoes-linha">
        <button type="button" class="tr-btn-largo forte" data-add-item>${ic('plus', 'p')} Adicionar item</button>
        <button type="button" class="tr-btn-largo" data-add-varios="despensa">${ic('list-checks', 'p')} Adicionar vários</button>
      </div>
      <button type="button" class="tr-btn-largo" data-foto-desp>${ic('camera', 'p')} Foto da geladeira</button>
    </div>

    ${itensDespensa.length > 4 ? `<input class="tr-busca" style="margin-bottom:0" type="search" id="nt-busca" placeholder="Filtrar despensa…" value="${esc(buscaDesp)}" aria-label="Filtrar despensa">` : ''}

    <div id="nt-desp-lista">${renderListaDespensa()}</div>
  `;
}

// ---------- Sub-aba 2: Chef (PRÓXIMA refeição calibrada por distribuição + só despensa) ----------

function contextoChef(dia, meta, tot, modoPlantao = false) {
  const refs = estado.config.refeicoes;
  const dist = distribuicaoRefeicoes(refs, estado.config.distRef || {});
  const auto = proximaRefeicao(dia, refs, { dist, modoPlantao });
  const ref = (chefRefSel && refs.find((r) => r.id === chefRefSel)) || auto || refs[0];
  const rest = {
    kcal: Math.max(0, Math.round(meta.kcal - tot.kcal)),
    prot: Math.max(0, Math.round(meta.prot - tot.prot)),
    carb: Math.max(0, Math.round(meta.carb - tot.carb)),
    gord: Math.max(0, Math.round(meta.gord - tot.gord)),
  };
  const alvo = alvoRefeicao(meta, refs, dist, ref?.id);
  return { refs, dist, ref, rest, alvo };
}

async function renderChef() {
  const hoje = chaveData();
  const [dia, peso, ws] = await Promise.all([lerDia(hoje), pesoAtual(), db.getAll('workouts').catch(() => [])]);
  const meta = metaDoDia(estado.metas, hoje, peso, { treino: diaTeveTreino(dia, hoje, ws) });
  const tot = totalDia(dia);
  const modoPlantao = chefPlantaoOverride === null ? ehPlantao(dia) : chefPlantaoOverride;
  const { refs, ref, rest, alvo } = contextoChef(dia, meta, tot, modoPlantao);
  const offline = sugerirRefeicoesDespensa(alvo.cheia.kcal >= 100 ? alvo.cheia : rest, itensDespensa, baseAlim, { n: 3, modoPlantao });
  const lacunas = analiseAtual?.lacunas || [];

  return `
    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${fmtKcal(alvo.cheia.kcal)} kcal</b>
        <span>alvo de ${esc(ref?.nome || 'refeição')} (${alvo.pct}% do dia)</span>
      </div>
      <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
        <label class="campo" style="margin:0;flex:1;min-width:160px"><span>Próxima refeição</span>
          <select id="nt-chef-ref">${refs.map((r) => `<option value="${esc(r.id)}" ${r.id === ref?.id ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>
        </label>
        <button type="button" class="chip-tog${modoPlantao ? ' plantao-on' : ''}" data-chef-plantao aria-pressed="${modoPlantao}" style="min-height:44px">${ic('hospital', 'p')} Modo Plantão (portátil)</button>
      </div>
      <div class="nt-macros">
        <div class="nt-mac"><b>${fmtNum(Math.round(alvo.cheia.prot))} g</b><span>Proteína</span></div>
        <div class="nt-mac"><b>${fmtNum(Math.round(alvo.cheia.carb))} g</b><span>Carbo</span></div>
        <div class="nt-mac"><b>${fmtNum(Math.round(alvo.cheia.gord))} g</b><span>Gordura</span></div>
        <div class="nt-mac"><b>${itensDespensa.filter((i) => i.status === 'tem').length}</b><span>Em casa</span></div>
      </div>
      <small class="mudo" style="margin-top:-4px">Saldo do dia: ${fmtKcal(rest.kcal)} kcal · Ajuste a distribuição em <a href="#config">Configurações</a>.</small>
      <button type="button" class="tr-btn-largo forte" data-chef-ia>${ic('sparkles', 'p')} Receita Chef IA para ${esc(ref?.nome || 'próxima refeição')}</button>
    </div>

    ${lacunas.length ? `<p class="mudo" style="margin:0 4px;font-size:var(--fs-13)">Priorizando lacunas recentes: ${lacunas.map((l) => esc(l.nome)).join(', ')}.</p>` : ''}

    ${iaChefCache?.length ? `
      <div class="tr-sec-h"><h2>Sugestões do Chef IA</h2></div>
      ${iaChefCache.map((s, idx) => renderCardSugestao(s, `ia:${idx}`)).join('')}
    ` : ''}

    <div class="tr-sec-h"><h2>Combinações com a despensa (offline, 0 tokens)</h2></div>
    ${offline.length ? offline.map((s, idx) => renderCardSugestao(s, `off:${idx}`)).join('')
    : `<div class="tr-grupo"><div class="tr-vazio">Cadastre alguns itens marcados como “Tenho” na Despensa (ex.: frango, ovos, arroz, banana, brócolis) para gerar refeições automáticas sem internet.</div></div>`}
  `;
}

function renderCardSugestao(s, chave) {
  const tot = s.totais || {
    kcal: Math.round((s.itens || []).reduce((a, x) => a + (x.kcal || 0), 0)),
    prot: Math.round((s.itens || []).reduce((a, x) => a + (x.prot || 0), 0) * 10) / 10,
    carb: Math.round((s.itens || []).reduce((a, x) => a + (x.carb || 0), 0) * 10) / 10,
    gord: Math.round((s.itens || []).reduce((a, x) => a + (x.gord || 0), 0) * 10) / 10,
  };
  return `<section class="nt-sug">
    <div class="nt-sug-h">
      <div>
        <b>${esc(s.titulo)}</b>
        <div class="nt-sug-meta">${fmtKcal(tot.kcal)} kcal · P ${fmtMacro(tot.prot)} · C ${fmtMacro(tot.carb)} · G ${fmtMacro(tot.gord)}${s.origem === 'ia' ? ` · ${s.soDespensa ? 'só despensa' : 'inclui extra'}` : ''}</div>
      </div>
      <button type="button" class="tr-cel-acao" data-lancar-sug="${chave}">Lançar</button>
    </div>
    <ul class="nt-sug-itens">
      ${(s.itens || []).map((x) => `<li>${esc((x.food?.nome || x.nome || '').split(',')[0])} — <span class="num">${fmtNum(Math.round(x.g || 100))} g</span></li>`).join('')}
    </ul>
    ${s.preparo ? `<p class="nt-sug-preparo">${esc(s.preparo)}</p>` : ''}
    ${s.justificativa ? `<small class="mudo">${esc(s.justificativa)}</small>` : ''}
  </section>`;
}

// ---------- Sub-aba 3: Saúde (análise crítica do período + exames + trocas) ----------

function renderSaude() {
  const a = analiseAtual;
  if (!a || !a.nDias) {
    return `<div class="tr-grupo"><div class="tr-vazio">Registre refeições por alguns dias para liberar a análise de saúde e micronutrientes.</div></div>`;
  }
  const fmtMicro = (v) => fmtNum(v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100);
  const sodOk = a.sodioMedio < 2000;
  const satOk = a.pctKcalGordSat == null ? null : a.pctKcalGordSat < 10;
  const transOk = a.gordTransMediaG == null ? null : a.gordTransMediaG <= 0.2;
  const novaRuins = a.novaRuinsPctKcal ?? a.novaPctKcal;
  const novaOk = novaRuins == null ? null : novaRuins < 15;
  const fibOk = a.fibraMedia >= 25;
  const plOk = a.plantasSemanaEst >= 30;
  const vistosTroca = new Set();
  const trocas = [...(iaNutriCache?.trocas || []), ...(a.trocasLocais || [])].filter((tr) => {
    const k = `${normalizar(tr.tirar)}>${normalizar(tr.colocar)}`;
    if (vistosTroca.has(k)) return false;
    vistosTroca.add(k);
    return true;
  }).slice(0, 6);
  return `
    <div class="seg" role="group" aria-label="Período da análise" style="margin-bottom:0">
      <button type="button" data-per="7" aria-pressed="${periodoSaude === 7}">Últimos 7 dias</button>
      <button type="button" data-per="30" aria-pressed="${periodoSaude === 30}">Últimos 30 dias</button>
    </div>

    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${a.qualidadeMedia != null ? `${a.qualidadeMedia}/100` : '—'}</b>
        <span>qualidade média (${a.nDias} ${a.nDias === 1 ? 'dia' : 'dias'})</span>
      </div>
      <div class="nt-acoes-linha">
        <button type="button" class="tr-btn-largo forte" data-nutri-ia>${ic('sparkles', 'p')} Revisão Saúde IA</button>
        <button type="button" class="tr-btn-largo" data-abrir-nutri-ia="saude">${ic('message-circle-question', 'p')} Discutir com Nutri IA</button>
      </div>
    </div>

    ${a.alertasExames?.length ? `<section class="nt-dicas nt-ex-alerta">
      <b>Exames em atenção</b>
      ${a.alertasExames.slice(0, 4).map((e) => `<p>• <b>${esc(e.titulo)}</b> (${fmtNum(e.valor)} ${esc(e.unidade)}): ${esc(e.acao)}</p>`).join('')}
      <a href="#corpo?aba=exames" class="nt-link-sub">Ver todos os exames</a>
    </section>` : ''}

    ${iaNutriCache ? `<section class="nt-dicas">
      <b>Parecer crítico da IA (${periodoSaude} dias)</b>
      <p>${esc(iaNutriCache.resumo)}</p>
      ${iaNutriCache.pontosFortes.length ? `<p><b>Pontos fortes:</b> ${iaNutriCache.pontosFortes.map(esc).join(' · ')}</p>` : ''}
      ${iaNutriCache.ajustes.length ? `<p><b>Ajustes prioritários:</b> ${iaNutriCache.ajustes.map(esc).join(' · ')}</p>` : ''}
      ${iaNutriCache.incluir.length ? `<p><b>Vale incluir:</b> ${iaNutriCache.incluir.map(esc).join(', ')}</p>` : ''}
    </section>` : ''}

    <div class="nt-kpis">
      <div class="nt-kpi">
        <b>${fmtNum(a.sodioMedio)} mg</b>
        <span>Sódio médio / dia</span>
        <small class="${sodOk ? '' : 'atencao'}">${sodOk ? 'Dentro (< 2.000 mg)' : 'Acima (OMS < 2 g)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.pctKcalGordSat != null ? `${fmtNum(a.pctKcalGordSat)}%` : '—'}</b>
        <span>Gord. saturada (% kcal)</span>
        <small class="${satOk === false ? 'atencao' : ''}">${satOk == null ? 'Sem dados nos itens' : satOk ? 'Ótima (< 10% kcal)' : 'Alta (alvo < 10%)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.gordTransMediaG != null ? `${fmtNum(a.gordTransMediaG)} g` : '—'}</b>
        <span>Gordura trans / dia</span>
        <small class="${transOk === false ? 'atencao' : ''}">${transOk == null ? 'Sem dados nos itens' : transOk ? 'OK (≈ 0 g)' : 'Evitar (alvo ≈ 0)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${novaRuins != null ? `${fmtNum(novaRuins)}%` : '—'}</b>
        <span>Ultraprocessados ruins</span>
        <small class="${novaOk === false ? 'atencao' : ''}">${novaOk == null ? 'Disponível nos rótulos lidos' : a.novaBonsPctKcal > 0 ? `${novaOk ? 'Baixo' : 'Reduzir'} · +${fmtNum(a.novaBonsPctKcal)}% boa comp.` : novaOk ? 'Baixo (< 15% kcal)' : 'Reduzir (evidência forte)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${fmtNum(a.fibraMedia)} g</b>
        <span>Fibra / dia (${fmtNum(a.fibraPor1000)}/1k kcal)</span>
        <small class="${fibOk ? '' : 'atencao'}">${fibOk ? 'Na meta (25–38 g)' : 'Abaixo (meta 25–38 g)'}</small>
      </div>
      <div class="nt-kpi">
        <b>${fmtNum(a.plantasSemanaEst)} / 30</b>
        <span>${periodoSaude <= 7 ? 'Plantas diferentes na semana' : 'Plantas / sem (estim.)'}</span>
        <small class="${plOk ? '' : 'atencao'}">${plOk ? 'Ótima diversidade' : `Faltam ${Math.max(0, 30 - Math.round(a.plantasSemanaEst))} para a meta`}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.protMediaRef != null ? `${fmtNum(a.protMediaRef)} g` : '—'}</b>
        <span>Proteína / refeição${a.protPorKgDia != null ? ` (${fmtNum(a.protPorKgDia)} g/kg/d)` : ''}</span>
        <small class="${a.pctProtRef != null && a.pctProtRef < 65 ? 'atencao' : ''}">${a.pctProtRef != null ? `${a.pctProtRef}% ≥ ${a.alvoProtRefMin} g (0,3 g/kg)` : 'Alvo 0,3–0,4 g/kg/ref.'}</small>
      </div>
      <div class="nt-kpi">
        <b>${a.aguaMediaMl ? `${fmtNum(Math.round(a.aguaMediaMl / 100) / 10)} L` : '—'}</b>
        <span>Água / meta ${fmtNum(Math.round(a.aguaMetaMl / 100) / 10)} L</span>
        <small class="${a.aguaMediaMl && a.aguaMediaMl < a.aguaMetaMl * 0.85 ? 'atencao' : ''}">${a.aguaMediaMl ? (a.aguaMeta?.clima ? esc(a.aguaMeta.clima.resumo) : 'Base EFSA (líquidos)') : 'Sem registro de água'}</small>
      </div>
    </div>

    ${trocas.length ? `<div class="tr-sec-h"><h2>Trocar isto por aquilo</h2><span class="mudo">${iaNutriCache?.trocas?.length ? 'IA + período' : 'Automático'}</span></div>
      <div class="tr-grupo">${trocas.map((tr) => `<div class="nt-troca">
        <div class="nt-troca-linha"><span class="nt-troca-tirar">${esc(tr.tirar)}</span><span class="nt-troca-colocar">${esc(tr.colocar)}</span></div>
        <small class="mudo">${esc(tr.motivo)}</small>
      </div>`).join('')}</div>` : ''}

    <section class="nt-dicas">
      <b>Diagnóstico rápido do período</b>
      ${a.dicas.map((d) => `<p>• ${esc(d)}</p>`).join('')}
    </section>

    <div class="tr-sec-h"><h2>Razões nutricionais</h2><span class="mudo">Faixa ótima</span></div>
    <div class="tr-grupo">
      ${calcularRazoesClinicas(a).map((rz) => `<div class="nt-razao">
        <div class="nt-razao-top"><b>${esc(rz.nome)}</b><span>${rz.valor != null ? `${fmtNum(rz.valor)}${rz.sufixo}` : '—'}</span></div>
        <div class="nt-dial"><span class="nt-dial-zona" style="left:${rz.faixaIni}%;width:${rz.faixaFim - rz.faixaIni}%"></span>${rz.valor != null ? `<span class="nt-dial-ponto ${rz.status}" style="left:${rz.pct}%"></span>` : ''}</div>
        <small>${esc(rz.otimoTxt)}</small>
      </div>`).join('')}
    </div>

    ${(() => {
      const orac = oraculoNutrientes(a.lacunas, baseAlim, { n: 5 });
      if (!orac.length) return '';
      return `<div class="tr-sec-h"><h2>Oráculo de nutrientes</h2><span class="mudo">Resolve várias lacunas</span></div>
      <div class="tr-grupo">${orac.map((o) => `<div class="nt-oraculo-item">
        <div class="nt-oraculo-info">
          <b>${esc(o.nome.split(',').slice(0, 2).join(','))}</b>
          <small>${o.kcal100} kcal/100 g · ${o.coberturas.map((c) => `${esc(c.nome.replace(/\s*\(.*\)/, '').replace(/^Vitamina /, 'Vit. '))} +${c.pct100g}%`).join(' · ')}</small>
        </div>
        <div class="nt-oraculo-acoes">
          <button type="button" class="tr-cel-acao" data-add-sug="${esc(o.id)}">+ Lista</button>
          <button type="button" class="tr-cel-acao" data-lancar-orac="${esc(o.id)}">100 g</button>
        </div>
      </div>`).join('')}</div>`;
    })()}

    <div class="tr-sec-h"><h2>Micronutrientes (média vs DRI)</h2></div>
    ${a.cobertura < 0.3 ? `<p class="mudo" style="margin:0 4px;font-size:var(--fs-13)">Cobertura baixa de micronutrientes neste período — use alimentos da base TACO/TBCA para preencher as vitaminas e minerais.</p>` : ''}
    <div class="tr-grupo">
      ${a.micros.map((m) => `<div class="nt-micro">
        <div class="nt-micro-top"><b>${esc(m.nome)}</b><span>${fmtMicro(m.media)} / ${fmtMicro(m.ref)} ${m.un} (${m.pct}%)</span></div>
        <div class="nt-bar ${m.status === 'baixo' ? 'baixo' : ''}"><i style="width:${Math.min(100, m.pct)}%"></i></div>
      </div>`).join('')}
    </div>

    ${a.topAlimentos.length ? `<div class="tr-sec-h"><h2>O que você mais comeu</h2></div>
      <div class="tr-grupo">${a.topAlimentos.map((x) => `<div class="tr-cel sem-ic">
        <span class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${x.vezes}× no período</small></span>
        <span class="tr-cel-fim">${fmtKcal(x.kcalDia)} kcal/dia</span>
      </div>`).join('')}</div>` : ''}
  `;
}

// ---------- Sub-aba 4: Compras Inteligentes ----------

function renderCompras() {
  const { faltando, sugeridosSaude } = sugerirComprasInteligentes(itensDespensa, analiseAtual?.lacunas || [], baseAlim);
  const compIA = iaComprasCache;
  return `
    <div class="nt-hero">
      <div class="nt-hero-top">
        <b class="num">${faltando.length + sugeridosSaude.length}</b>
        <span>itens na lista inteligente</span>
      </div>
      <div class="nt-acoes-linha">
        <button type="button" class="tr-btn-largo forte" data-add-varios="compras">${ic('list-checks', 'p')} Adicionar vários</button>
        <button type="button" class="tr-btn-largo" data-copiar-lista>${ic('copy', 'p')} Copiar WhatsApp</button>
      </div>
      <button type="button" class="tr-btn-largo" data-compras-ia>${ic('sparkles', 'p')} Analisar despensa</button>
    </div>

    ${compIA ? `<section class="nt-dicas">
      <b>Análise crítica da despensa (IA)</b>
      <p>${esc(compIA.resumo)}</p>
    </section>
    ${compIA.manter.length ? `<div class="tr-sec-h"><h2>Manter</h2><span class="mudo">${compIA.manter.length}</span></div>
      <div class="tr-grupo">${compIA.manter.map((x) => `<div class="tr-cel sem-ic"><div class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${esc(x.motivo)}</small></div><span class="nt-status tem">Manter</span></div>`).join('')}</div>` : ''}
    ${compIA.trocar.length ? `<div class="tr-sec-h"><h2>Trocar</h2><span class="mudo">${compIA.trocar.length}</span></div>
      <div class="tr-grupo">${compIA.trocar.map((x, idx) => `<div class="nt-troca">
        <div class="nt-troca-linha"><span class="nt-troca-tirar">${esc(x.item)}</span><span class="nt-troca-colocar">${esc(x.por)}</span></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px">
          <small class="mudo">${esc(x.motivo)}</small>
          <button type="button" class="tr-cel-acao" style="flex:none" data-aplicar-troca="${idx}">Aplicar troca</button>
        </div>
      </div>`).join('')}</div>` : ''}
    ${compIA.evitar.length ? `<div class="tr-sec-h"><h2>Evitar</h2><span class="mudo">${compIA.evitar.length}</span></div>
      <div class="tr-grupo">${compIA.evitar.map((x) => `<div class="tr-cel sem-ic"><div class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${esc(x.motivo)}</small></div><span class="nt-status acabou">Evitar</span></div>`).join('')}</div>` : ''}
    ${compIA.comprar.length ? `<div class="tr-sec-h"><h2>Vale comprar</h2><span class="mudo">${compIA.comprar.length}</span></div>
      <div class="tr-grupo">${compIA.comprar.map((x) => `<div class="tr-cel sem-ic">
        <div class="tr-cel-txt"><b>${esc(x.nome)}</b><small>${esc(x.motivo)}</small></div>
        <button type="button" class="tr-cel-acao" data-add-nome="${esc(x.nome)}">+ Lista</button>
      </div>`).join('')}</div>` : ''}` : ''}

    <div class="tr-sec-h"><h2>Repor na despensa</h2><span class="mudo">${faltando.length}</span></div>
    <div class="tr-grupo">
      ${faltando.length ? faltando.map((it) => {
        const qtdTxt = fmtQtdItem(it.quantidade, it.unidade);
        return `<div class="tr-cel sem-ic">
          <div class="tr-cel-txt"><b>${esc(it.nome)}</b><small>${esc(it.categoria)}${qtdTxt ? ` · ${esc(qtdTxt)}` : ''} · ${STATUS_ROTULO[it.status]}</small></div>
          <button type="button" class="tr-cel-acao" data-comprei="${esc(it.id)}">Comprei</button>
        </div>`;
      }).join('') : '<div class="tr-vazio">Tudo em dia na despensa! Marque itens como “Acabando” para aparecerem aqui.</div>'}
    </div>

    <div class="tr-sec-h"><h2>Vale a pena comprar (saúde)</h2><span class="mudo">${sugeridosSaude.length}</span></div>
    <div class="tr-grupo">
      ${sugeridosSaude.length ? sugeridosSaude.map((s) => `<div class="tr-cel sem-ic">
        <div class="tr-cel-txt"><b>${esc(s.nome.split(',').slice(0, 2).join(','))}</b><small>${esc(s.motivo)}</small></div>
        <button type="button" class="tr-cel-acao" data-add-sug="${esc(s.id)}">+ Despensa</button>
      </div>`).join('') : '<div class="tr-vazio">Seus micronutrientes estão bem cobertos ou ainda faltam registros da semana.</div>'}
    </div>
  `;
}

// ---------- Eventos e folhas ----------

function ligarEventos() {
  const bInp = $('#nt-busca', telaEl);
  if (bInp) bInp.oninput = (e) => {
    buscaDesp = e.target.value;
    const lista = $('#nt-desp-lista', telaEl);
    if (lista) lista.innerHTML = renderListaDespensa();
  };
  const chefSel = $('#nt-chef-ref', telaEl);
  if (chefSel) chefSel.onchange = (e) => { chefRefSel = e.target.value; iaChefCache = lerCacheIA(chaveChefCache()); desenhar(); };
  telaEl.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const ed = e.target.closest('[data-editar-item]');
      if (ed) { e.preventDefault(); folhaItemDespensa(itensDespensa.find((x) => x.id === ed.dataset.editarItem)); }
    }
  };

  telaEl.onclick = async (e) => {
    const ab = e.target.closest('[data-aba]');
    if (ab) { abaAtual = ab.dataset.aba; return desenhar(); }
    const per = e.target.closest('[data-per]');
    if (per) { periodoSaude = Number(per.dataset.per); iaNutriCache = lerCacheIA(chaveNutriCache()); await calcularSaude(periodoSaude); return desenhar(); }
    const st = e.target.closest('[data-status]');
    if (st) {
      const it = itensDespensa.find((x) => x.id === st.dataset.status);
      if (!it) return;
      const atual = { ...it, status: proximoStatus(it.status) };
      await db.put('pantry', atual.id, atual);
      await carregarDespensa();
      vibrar(8);
      return desenhar();
    }
    const ed = e.target.closest('[data-editar-item]');
    if (ed) return folhaItemDespensa(itensDespensa.find((x) => x.id === ed.dataset.editarItem));
    if (e.target.closest('[data-add-item]')) return folhaItemDespensa(null);
    const av = e.target.closest('[data-add-varios]');
    if (av) return folhaAdicionarVarios(av.dataset.addVarios === 'compras' ? 'compras' : 'despensa');
    if (e.target.closest('[data-foto-desp]')) return folhaFotoDespensa();
    if (e.target.closest('[data-chef-plantao]')) {
      const diaHoje = await lerDia(chaveData());
      const atual = chefPlantaoOverride === null ? ehPlantao(diaHoje) : chefPlantaoOverride;
      chefPlantaoOverride = !atual;
      iaChefCache = lerCacheIA(chaveChefCache());
      return desenhar();
    }
    const abIa = e.target.closest('[data-abrir-nutri-ia]');
    if (abIa) {
      const lac = (analiseAtual?.lacunas || []).slice(0, 3).map((l) => l.nome).join(', ');
      perguntaNutriPendente = `Analise minha saúde nutricional dos últimos ${periodoSaude} dias${lac ? ` (lacunas principais: ${lac})` : ''} e me diga os ajustes práticos mais impactantes.`;
      abaAtual = 'ia';
      return desenhar();
    }
    const trApl = e.target.closest('[data-aplicar-troca]');
    if (trApl && iaComprasCache?.trocar) {
      const tr = iaComprasCache.trocar[Number(trApl.dataset.aplicarTroca)];
      const porNome = String(tr?.por || '').trim();
      if (!porNome) return;
      const ant = tr?.item ? itensDespensa.find((x) => normalizar(x.nome) === normalizar(tr.item)) : null;
      const novoExist = itensDespensa.find((x) => normalizar(x.nome) === normalizar(porNome));
      const antCopia = ant ? { ...ant } : null;
      const novoAntes = novoExist ? { ...novoExist } : null;
      let criadoId = null;
      if (ant && ant.id !== novoExist?.id) await db.del('pantry', ant.id);
      if (novoExist) {
        await db.put('pantry', novoExist.id, { ...novoExist, status: 'acabando' });
      } else {
        const novo = { id: `p-${uid()}`, nome: porNome, foodId: null, categoria: inferirCategoriaDespensa(porNome), status: 'acabando', validade: '' };
        criadoId = novo.id;
        await db.put('pantry', novo.id, novo);
      }
      await carregarDespensa();
      aviso(`Troca aplicada: ${porNome} entrou na lista de compras.`, {
        acao: async () => {
          if (antCopia) await db.put('pantry', antCopia.id, antCopia);
          if (novoAntes) await db.put('pantry', novoAntes.id, novoAntes);
          else if (criadoId) await db.del('pantry', criadoId);
          await carregarDespensa();
          desenhar();
        },
      });
      return desenhar();
    }
    if (e.target.closest('[data-chef-ia]')) return executarChefIA();
    if (e.target.closest('[data-nutri-ia]')) return executarNutriIA();
    if (e.target.closest('[data-compras-ia]')) return executarComprasIA();
    const lc = e.target.closest('[data-lancar-sug]');
    if (lc) return lancarSugestao(lc.dataset.lancarSug);
    const adNome = e.target.closest('[data-add-nome]');
    if (adNome) {
      const nome = adNome.dataset.addNome.trim();
      if (!nome) return;
      const existente = itensDespensa.find((x) => normalizar(x.nome) === normalizar(nome));
      if (existente) {
        await db.put('pantry', existente.id, { ...existente, status: 'acabando' });
        aviso(`${existente.nome} marcado como Acabando.`);
      } else {
        const novo = { id: `p-${uid()}`, nome, foodId: null, categoria: inferirCategoriaDespensa(nome), status: 'acabando', validade: '' };
        await db.put('pantry', novo.id, novo);
        aviso(`${nome} adicionado à lista.`);
      }
      await carregarDespensa();
      return desenhar();
    }
    const cp = e.target.closest('[data-comprei]');
    if (cp) {
      const it = itensDespensa.find((x) => x.id === cp.dataset.comprei);
      if (!it) return;
      await db.put('pantry', it.id, { ...it, status: 'tem' });
      await carregarDespensa();
      aviso(`${it.nome} marcado como Tenho na despensa.`);
      return desenhar();
    }
    const adS = e.target.closest('[data-add-sug]');
    if (adS) {
      const f = baseAlim.find((x) => x.id === adS.dataset.addSug);
      if (!f) return;
      const nomeCurto = f.nome.split(',')[0].trim();
      const existente = itensDespensa.find((x) => x.foodId === f.id || normalizar(x.nome) === normalizar(nomeCurto));
      if (existente) {
        await db.put('pantry', existente.id, { ...existente, status: 'acabando' });
        aviso(`${existente.nome} já estava na despensa — marcado como Acabando.`);
      } else {
        const novo = { id: `p-${uid()}`, nome: nomeCurto, foodId: f.id, categoria: inferirCategoriaDespensa(f.nome, f.grupo), status: 'acabando', validade: '' };
        await db.put('pantry', novo.id, novo);
        aviso(`${novo.nome} adicionado à lista/despensa.`);
      }
      const seqNav = telaEl?.dataset?.navSeq || '';
      await carregarDespensa();
      if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
      return desenhar();
    }
    const lcO = e.target.closest('[data-lancar-orac]');
    if (lcO) {
      const f = baseAlim.find((x) => x.id === lcO.dataset.lancarOrac);
      if (!f) return;
      const hoje = chaveData();
      const refId = refeicaoPeloHorario();
      const nomeRef = estado.config.refeicoes.find((r) => r.id === refId)?.nome || 'Refeição';
      const antes = await lerDia(hoje);
      await gravarDia(adicionarItem(antes, refId, nomeRef, criarItem(f, 100)));
      await calcularSaude(periodoSaude);
      aviso(`100 g de ${f.nome.split(',')[0]} lançado em ${nomeRef}.`, { acao: async () => { await gravarDia(antes); await calcularSaude(periodoSaude); desenhar(); } });
      return desenhar();
    }
    if (e.target.closest('[data-copiar-lista]')) {
      const { faltando, sugeridosSaude } = sugerirComprasInteligentes(itensDespensa, analiseAtual?.lacunas || [], baseAlim);
      const nomesJa = new Set([...faltando.map((i) => normalizar(i.nome)), ...sugeridosSaude.map((s) => normalizar(s.nome.split(',')[0]))]);
      const extrasIA = (iaComprasCache?.comprar || []).filter((x) => x?.nome && !nomesJa.has(normalizar(x.nome)));
      const linhas = ['*Lista de compras — Dieta*'];
      if (faltando.length) linhas.push('', '*Repor*', ...faltando.map((i) => `[ ] ${i.nome} (${STATUS_ROTULO[i.status]})`));
      if (extrasIA.length) linhas.push('', '*Sugeridos pela IA*', ...extrasIA.map((x) => `[ ] ${x.nome}${x.motivo ? ` — ${x.motivo}` : ''}`));
      if (sugeridosSaude.length) linhas.push('', '*Recomendados para saúde*', ...sugeridosSaude.map((s) => `[ ] ${s.nome.split(',').slice(0, 2).join(',')} — ${s.motivo}`));
      try { await navigator.clipboard.writeText(linhas.join('\n')); aviso('Lista copiada para colar no WhatsApp.'); }
      catch { aviso('Não foi possível copiar automaticamente.'); }
    }
  };
}

function folhaItemDespensa(existente) {
  const it = existente ? { ...existente } : { id: `p-${uid()}`, nome: '', foodId: null, categoria: 'Proteínas', status: 'tem', validade: '' };
  const p = abrirFolha(existente ? 'Editar item' : 'Adicionar à despensa', `
    <div class="tr-campo-linha"><label for="dp-nome">Alimento</label><input id="dp-nome" type="text" value="${esc(it.nome)}" placeholder="Ex.: Peito de frango, Aveia, Banana"></div>
    <div id="dp-sugs" class="tr-chips-scroll" style="margin-top:-4px"></div>
    <div class="tr-grid-2">
      <div class="tr-campo-linha"><label for="dp-cat">Categoria</label><select id="dp-cat">${CATEGORIAS_DESPENSA.map((c) => `<option ${c === it.categoria ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div class="tr-campo-linha"><label for="dp-st">Status</label><select id="dp-st">${Object.entries(STATUS_ROTULO).map(([k, v]) => `<option value="${k}" ${k === it.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    </div>
    <div class="tr-campo-linha"><label for="dp-val">Validade (opcional)</label><input id="dp-val" type="date" value="${esc(it.validade || '')}"></div>
    <button type="button" class="tr-btn-largo forte" data-salvar>Salvar item</button>
    ${existente ? '<button type="button" class="tr-btn-largo perigo" style="margin-top:8px" data-apagar>Remover</button>' : ''}`);

  const inpNome = $('#dp-nome', p);
  inpNome.oninput = () => {
    const q = inpNome.value.trim();
    const box = $('#dp-sugs', p);
    if (q.length < 2 || !indiceAlim.length) { box.innerHTML = ''; return; }
    const hits = buscar(indiceAlim, q).slice(0, 4);
    box.innerHTML = hits.map((f) => `<button type="button" class="tr-pilula azul" data-fid="${esc(f.id)}">${esc(f.nome.split(',')[0])}</button>`).join('');
    box.querySelectorAll('[data-fid]').forEach((b) => {
      b.onclick = () => {
        const f = baseAlim.find((x) => x.id === b.dataset.fid);
        if (!f) return;
        it.foodId = f.id;
        inpNome.value = f.nome.split(',')[0].trim();
        $('#dp-cat', p).value = inferirCategoriaDespensa(f.nome, f.grupo);
        box.innerHTML = '';
      };
    });
  };
  $('[data-salvar]', p).onclick = async () => {
    const seqNav = telaEl?.dataset?.navSeq || '';
    it.nome = inpNome.value.trim();
    if (!it.nome) return aviso('Informe o nome do alimento.');
    it.categoria = $('#dp-cat', p).value;
    it.status = $('#dp-st', p).value;
    it.validade = $('#dp-val', p).value || '';
    await db.put('pantry', it.id, it);
    await carregarDespensa();
    if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
    fecharFolha();
    desenhar();
  };
  const ap = $('[data-apagar]', p);
  if (ap) ap.onclick = async () => {
    const seqNav = telaEl?.dataset?.navSeq || '';
    await db.del('pantry', it.id);
    await carregarDespensa();
    if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
    fecharFolha();
    desenhar();
    aviso(`${it.nome} removido`, { acao: async () => { await db.put('pantry', it.id, it); await carregarDespensa(); desenhar(); } });
  };
}

function salvarItensMesclados(selecionados, destino) {
  const copia = itensDespensa.map((x) => ({ ...x }));
  const paraGravar = [];
  let novos = 0, atualizados = 0;
  for (const raw of selecionados) {
    const res = mesclarRegistroDespensa(copia, raw, {
      destino,
      criarId: () => `p-${uid()}`,
    });
    const idx = copia.findIndex((x) => x.id === res.item.id);
    if (idx >= 0) { copia[idx] = res.item; atualizados += 1; }
    else { copia.push(res.item); novos += 1; }
    paraGravar.push(res.item);
  }
  return { paraGravar, novos, atualizados };
}

function abrirPreviaItensLote(itensBrutos, destino = 'despensa', seqNav = '', rascunhoId = null) {
  const lista = (itensBrutos || []).map((it) => ({
    marcado: true,
    nome: String(it.nome || '').trim(),
    quantidade: Number(it.quantidade) > 0 ? Number(it.quantidade) : 1,
    unidade: normalizarUnidadeItem(it.unidade || 'un'),
    categoria: CATEGORIAS_DESPENSA.includes(it.categoria) ? it.categoria : inferirCategoriaDespensa(it.nome),
  })).filter((it) => it.nome);

  const destinoRot = destino === 'compras' ? 'lista de compras' : 'despensa';
  const existePorNome = (nome) => itensDespensa.some((x) => normalizar(x.nome) === normalizar(nome));

  const p = abrirFolha(`Confirmar itens (${destinoRot})`, `
    <p class="mudo" style="margin-top:0">Marque o que deseja adicionar. Itens que já existem somam/atualizam sem duplicar.</p>
    <div id="lv-previa" class="nt-lote-lista"></div>
    <button type="button" class="btn prim bloco" id="lv-salvar" style="margin-top:12px"></button>`, { foco: false });

  const box = $('#lv-previa', p);
  const btnSalvar = $('#lv-salvar', p);

  const atualizarBotao = () => {
    const n = lista.filter((x) => x.marcado && x.nome.trim()).length;
    btnSalvar.disabled = n === 0;
    btnSalvar.textContent = n === 0 ? 'Selecione ao menos 1 item' : `Adicionar ${n} ${n === 1 ? 'item' : 'itens'}`;
  };

  const desenharPrevia = () => {
    if (!lista.length) {
      box.innerHTML = '<p class="mudo">Nenhum item para revisar.</p>';
      atualizarBotao();
      return;
    }
    box.innerHTML = lista.map((it, i) => {
      const ja = existePorNome(it.nome);
      return `<div class="nt-lote-item" data-idx="${i}">
        <label class="nt-lote-chk">
          <input type="checkbox" data-chk="${i}" ${it.marcado ? 'checked' : ''} aria-label="Incluir ${esc(it.nome)}">
        </label>
        <div class="nt-lote-campos">
          <div class="nt-lote-linha">
            <input type="text" data-nome="${i}" value="${esc(it.nome)}" maxlength="60" aria-label="Nome do item">
            ${ja ? '<span class="nt-lote-badge">Atualiza</span>' : ''}
          </div>
          <div class="nt-lote-meta">
            <input type="text" inputmode="decimal" data-qtd="${i}" value="${fmtNum(it.quantidade)}" aria-label="Quantidade" class="nt-lote-qtd">
            <input type="text" data-un="${i}" value="${esc(it.unidade)}" maxlength="12" aria-label="Unidade" class="nt-lote-un">
            <select data-cat="${i}" aria-label="Categoria">
              ${CATEGORIAS_DESPENSA.map((c) => `<option ${c === it.categoria ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>`;
    }).join('');
    atualizarBotao();
  };

  box.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.chk != null) { lista[Number(t.dataset.chk)].marcado = t.checked; atualizarBotao(); }
    if (t.dataset.cat != null) lista[Number(t.dataset.cat)].categoria = t.value;
  });
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.nome != null) { lista[Number(t.dataset.nome)].nome = t.value.trim(); atualizarBotao(); }
    if (t.dataset.qtd != null) {
      const q = Number(String(t.value).replace(',', '.'));
      lista[Number(t.dataset.qtd)].quantidade = Number.isFinite(q) && q > 0 ? q : 1;
    }
    if (t.dataset.un != null) lista[Number(t.dataset.un)].unidade = t.value.trim() || 'un';
  });

  btnSalvar.onclick = async () => {
    const selecionados = lista.filter((x) => x.marcado && x.nome.trim());
    if (!selecionados.length) return;
    btnSalvar.disabled = true;
    const { paraGravar, novos, atualizados } = salvarItensMesclados(selecionados, destino);
    await Promise.all(paraGravar.map((it) => db.put('pantry', it.id, it)));
    if (rascunhoId) await removerRascunhoMidia(db, rascunhoId).catch(() => {});
    await carregarDespensa();
    if (seqNav && telaEl?.dataset?.navSeq !== seqNav) return;
    fecharFolha();
    const partes = [];
    if (novos) partes.push(`${novos} ${novos === 1 ? 'novo' : 'novos'}`);
    if (atualizados) partes.push(`${atualizados} ${atualizados === 1 ? 'atualizado' : 'atualizados'}`);
    aviso(`Salvo na ${destinoRot}: ${partes.join(', ')}.`);
    desenhar();
  };

  desenharPrevia();
}

async function folhaAdicionarVarios(destino = 'despensa', { rascunhoId = null } = {}) {
  const rascSalvo = rascunhoId
    ? (await lerRascunhosMidia(db).catch(() => ({ itens: [] }))).itens.find((x) => x.id === rascunhoId)
    : null;
  if (rascSalvo?.meta?.destino) destino = rascSalvo.meta.destino;
  const rascId = rascSalvo?.id || rascunhoId || uid();
  const seqNav = telaEl?.dataset?.navSeq || '';
  const destinoRot = destino === 'compras' ? 'lista de compras' : 'despensa';
  const temVoz = suportaVoz();
  let pararVoz = null;

  const p = abrirFolha(`Adicionar vários (${destinoRot})`, `
    <div class="nt-lote-form">
      <p class="mudo" style="margin:0">Escreva um item por linha ou separado por vírgula (ex.: <b>2 kg arroz, leite, 6 ovos</b>).</p>
      ${rascSalvo?.fotos?.length ? `<div class="rot-loading-thumbs">${rascSalvo.fotos.map((u, i) => `<img src="${esc(u)}" alt="Foto ${i + 1}" decoding="async">`).join('')}</div>` : ''}
      ${rascSalvo?.erro ? `<p class="erro">${esc(rascSalvo.erro)}</p>` : ''}
      ${rascSalvo?.fotos?.length ? `<button type="button" class="btn prim bloco" id="lv-retomar">Analisar fotos salvas</button>
        <button type="button" class="btn texto perigo bloco" id="lv-descartar">Descartar fotos salvas</button>` : ''}
      <textarea id="lv-txt" rows="4" placeholder="2 kg arroz&#10;leite&#10;6 ovos&#10;500 g peito de frango" aria-label="Lista de itens"></textarea>
      <div class="nt-acoes-linha">
        ${temVoz ? `<button type="button" class="tr-btn-largo" id="lv-voz">${ic('mic', 'p')} Falar lista</button>` : ''}
        <label class="tr-btn-largo" style="cursor:pointer">${ic('receipt', 'p')} Foto de lista/cupom<input type="file" accept="image/*" capture="environment" id="lv-cam" hidden></label>
        <label class="tr-btn-largo" style="cursor:pointer">${ic('upload', 'p')} Galeria (até 3)<input type="file" accept="image/*" multiple id="lv-gal" hidden></label>
      </div>
      <div id="lv-st" class="mudo" aria-live="polite"></div>
      <button type="button" class="btn prim bloco" id="lv-revisar">Revisar itens</button>
    </div>`, {
    fechar: () => { try { pararVoz?.(); } catch {} pararVoz = null; },
  });

  const ta = $('#lv-txt', p);
  const st = $('#lv-st', p);
  const btnVoz = $('#lv-voz', p);
  const btnRev = $('#lv-revisar', p);

  const atualizarBotaoRevisar = () => {
    const n = parsearListaItensTexto(ta.value).length;
    btnRev.disabled = n === 0;
    btnRev.textContent = n === 0 ? 'Revisar itens' : `Revisar ${n} ${n === 1 ? 'item' : 'itens'}`;
  };
  ta.addEventListener('input', atualizarBotaoRevisar);
  atualizarBotaoRevisar();

  if (btnVoz) {
    let baseTxt = '';
    btnVoz.onclick = () => {
      if (pararVoz) {
        pararVoz();
        pararVoz = null;
        btnVoz.innerHTML = `${ic('mic', 'p')} Falar lista`;
        st.textContent = '';
        return;
      }
      baseTxt = ta.value.trim();
      btnVoz.innerHTML = `${ic('square', 'p')} Parar ditado`;
      st.textContent = 'Ouvindo… fale os itens separados por pausa ou vírgula.';
      pararVoz = ditar(
        (final, parcial) => {
          const trecho = [final, parcial].filter(Boolean).join(' ').trim();
          ta.value = [baseTxt, trecho].filter(Boolean).join(baseTxt ? '\n' : '');
          atualizarBotaoRevisar();
        },
        (erro) => {
          pararVoz = null;
          btnVoz.innerHTML = `${ic('mic', 'p')} Falar lista`;
          st.textContent = erro || (ta.value.trim() ? 'Ditado concluído. Toque em Revisar.' : '');
        },
      );
    };
  }

  let ocupadoLista = false;
  const setBusyLista = (busy) => {
    ocupadoLista = busy;
    p.querySelectorAll('#lv-retomar,#lv-descartar').forEach((b) => { b.disabled = busy; });
  };
  const analisarListaBlobs = async (blobs, dataUrls) => {
    if (ocupadoLista) return;
    if (!(await motorIA({ comImagem: true }))) {
      st.textContent = 'Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.';
      return;
    }
    setBusyLista(true);
    await salvarRascunhoMidia(db, {
      id: rascId,
      tipo: 'cupom',
      titulo: 'Lista ou cupom',
      fotos: dataUrls,
      meta: { destino },
      erro: '',
    }).catch(() => {});
    if (!p.isConnected) return;
    st.textContent = 'Lendo lista/cupom e limpando abreviações…';
    try {
      const res = await escanearListaOuCupomFoto(blobs);
      if (!p.isConnected) return;
      if (!res.itens.length) {
        const msg = res.obs || 'Não encontrei itens legíveis na imagem.';
        await salvarRascunhoMidia(db, { id: rascId, erro: msg }).catch(() => {});
        setBusyLista(false);
        st.textContent = msg;
        return;
      }
      const digitados = parsearListaItensTexto(ta.value);
      const todos = [...digitados, ...res.itens];
      fecharFolha();
      setTimeout(() => abrirPreviaItensLote(todos, destino, seqNav, rascId), 280);
    } catch (err) {
      const msg = err?.message || 'Erro ao analisar a foto.';
      await salvarRascunhoMidia(db, { id: rascId, erro: msg }).catch(() => {});
      if (!p.isConnected) return;
      setBusyLista(false);
      st.innerHTML = `<span class="erro">${esc(msg)}</span><br><span class="mudo">Fotos salvas no aparelho e na nuvem — você pode tentar de novo agora ou depois.</span>
        <button type="button" class="btn prim bloco" id="lv-retry" style="margin-top:8px">Tentar de novo</button>`;
      $('#lv-retry', p)?.addEventListener('click', () => { fecharFolha(); setTimeout(() => folhaAdicionarVarios(destino, { rascunhoId: rascId }), 260); });
    }
  };
  const processarArqsLista = async (arqs) => {
    if (!arqs.length || ocupadoLista) return;
    if (!(await motorIA({ comImagem: true }))) {
      st.textContent = 'Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.';
      return;
    }
    try {
      const res = await Promise.all(arqs.map((a) => comprimirDataUrl(a, { max: 896, qualidade: 0.68 })));
      await analisarListaBlobs(res.map((x) => x.blob), res.map((x) => x.dataUrl));
    } catch {
      st.textContent = 'Não consegui ler as imagens.';
    }
  };
  $('#lv-retomar', p)?.addEventListener('click', async () => {
    if (!rascSalvo?.fotos?.length || ocupadoLista) return;
    try {
      const blobs = await Promise.all(rascSalvo.fotos.map((u) => dataUrlParaBlob(u)));
      await analisarListaBlobs(blobs, rascSalvo.fotos);
    } catch { aviso('Não consegui abrir as fotos salvas.'); }
  });
  $('#lv-descartar', p)?.addEventListener('click', async () => {
    if (ocupadoLista) return;
    if (!(await confirmar('Descartar as fotos salvas?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
    await removerRascunhoMidia(db, rascId).catch(() => {});
    fecharFolha();
    aviso('Rascunho descartado');
  });
  ligarBotaoCamera($('#lv-cam', p)?.closest('label'), { titulo: 'Foto de lista ou cupom', aoCapturar: (blob) => processarArqsLista([blob]) });
  $('#lv-cam', p).onchange = (e) => processarArqsLista([...(e.target.files || [])].slice(0, 3));
  $('#lv-gal', p).onchange = (e) => processarArqsLista([...(e.target.files || [])].slice(0, 3));

  btnRev.onclick = () => {
    const itens = parsearListaItensTexto(ta.value);
    if (!itens.length) return;
    try { pararVoz?.(); } catch {}
    fecharFolha();
    setTimeout(() => abrirPreviaItensLote(itens, destino, seqNav), 280);
  };
}

async function folhaFotoDespensa({ rascunhoId = null } = {}) {
  const rascSalvo = rascunhoId
    ? (await lerRascunhosMidia(db).catch(() => ({ itens: [] }))).itens.find((x) => x.id === rascunhoId)
    : null;
  if (!(await motorIA({ comImagem: true }))) {
    return aviso('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.');
  }
  const rascId = rascSalvo?.id || rascunhoId || uid();
  const seqNav = telaEl?.dataset?.navSeq || '';
  const p = abrirFolha('Foto da geladeira ou despensa', `
    <p class="mudo" style="margin-top:0">Tire uma foto aberta da geladeira, armário ou compras para cadastrar vários itens de uma vez.</p>
    ${rascSalvo?.fotos?.length ? `<img src="${esc(rascSalvo.fotos[0])}" alt="Foto salva" class="ia-foto" decoding="async">` : ''}
    ${rascSalvo?.erro ? `<p class="erro">${esc(rascSalvo.erro)}</p>` : ''}
    ${rascSalvo?.fotos?.length ? `<button type="button" class="btn prim bloco" id="fd-retomar" style="margin-bottom:8px">Analisar foto salva</button>
      <button type="button" class="btn texto perigo bloco" id="fd-descartar" style="margin-bottom:8px">Descartar foto salva</button>` : ''}
    <div class="grade2"><label class="btn ${rascSalvo?.fotos?.length ? 'suave' : 'prim'}">${ic('camera', 'p')} Câmera<input type="file" accept="image/*" capture="environment" hidden></label>
      <label class="btn">${ic('upload', 'p')} Galeria<input type="file" accept="image/*" hidden></label></div>
    <div id="fd-st" class="mudo" style="margin-top:10px"></div>`, { foco: false });
  let ocupadoDesp = false;
  const setBusyDesp = (busy) => {
    ocupadoDesp = busy;
    p.querySelectorAll('#fd-retomar,#fd-descartar').forEach((b) => { b.disabled = busy; });
  };
  const analisarDespBlob = async (blob, dataUrl) => {
    if (ocupadoDesp) return;
    setBusyDesp(true);
    await salvarRascunhoMidia(db, {
      id: rascId,
      tipo: 'geladeira',
      titulo: 'Foto da geladeira',
      fotos: [dataUrl],
      meta: {},
      erro: '',
    }).catch(() => {});
    if (!p.isConnected) return;
    $('#fd-st', p).textContent = 'Identificando alimentos na foto…';
    try {
      const res = await escanearDespensaFoto([blob]);
      if (!p.isConnected) return;
      if (!res.itens.length) {
        const msg = res.obs || 'Nenhum alimento identificado.';
        await salvarRascunhoMidia(db, { id: rascId, erro: msg }).catch(() => {});
        setBusyDesp(false);
        $('#fd-st', p).textContent = msg;
        return;
      }
      fecharFolha();
      setTimeout(() => abrirPreviaItensLote(res.itens.map((x) => ({
        nome: x.nome, categoria: x.categoria, quantidade: 1, unidade: 'un',
      })), 'despensa', seqNav, rascId), 280);
    } catch (err) {
      const msg = err.message || 'Erro ao analisar a foto.';
      await salvarRascunhoMidia(db, { id: rascId, erro: msg }).catch(() => {});
      if (!p.isConnected) return;
      setBusyDesp(false);
      $('#fd-st', p).innerHTML = `<span class="erro">${esc(msg)}</span><br><span class="mudo">Foto salva no aparelho e na nuvem — você pode tentar de novo agora ou depois.</span>
        <button type="button" class="btn prim bloco" id="fd-retry" style="margin-top:8px">Tentar de novo</button>`;
      $('#fd-retry', p)?.addEventListener('click', () => { fecharFolha(); setTimeout(() => folhaFotoDespensa({ rascunhoId: rascId }), 260); });
    }
  };
  const lerArqDesp = async (arq) => {
    if (!arq || ocupadoDesp) return;
    try {
      const { blob, dataUrl } = await comprimirDataUrl(arq, { max: 896, qualidade: 0.68 });
      await analisarDespBlob(blob, dataUrl);
    } catch {
      $('#fd-st', p).textContent = 'Não consegui ler a imagem.';
    }
  };
  $('#fd-retomar', p)?.addEventListener('click', async () => {
    if (!rascSalvo?.fotos?.[0] || ocupadoDesp) return;
    try {
      const blob = await dataUrlParaBlob(rascSalvo.fotos[0]);
      await analisarDespBlob(blob, rascSalvo.fotos[0]);
    } catch { aviso('Não consegui abrir a foto salva.'); }
  });
  $('#fd-descartar', p)?.addEventListener('click', async () => {
    if (ocupadoDesp) return;
    if (!(await confirmar('Descartar esta foto salva?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
    await removerRascunhoMidia(db, rascId).catch(() => {});
    fecharFolha();
    aviso('Rascunho descartado');
  });
  ligarBotaoCamera(p.querySelector('input[capture="environment"]')?.closest('label'), { titulo: 'Foto da geladeira', aoCapturar: lerArqDesp });
  p.querySelectorAll('input[type=file]').forEach((inp) => {
    inp.onchange = () => lerArqDesp(inp.files?.[0]);
  });
}

async function executarChefIA() {
  if (!(await motorIA())) return aviso('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.');
  const btn = telaEl.querySelector('[data-chef-ia]');
  if (btn) { btn.disabled = true; btn.textContent = 'Pensando nas melhores opções…'; }
  try {
    const hoje = chaveData();
    const [dia, peso, ws] = await Promise.all([lerDia(hoje), pesoAtual(), db.getAll('workouts').catch(() => [])]);
    const meta = metaDoDia(estado.metas, hoje, peso, { treino: diaTeveTreino(dia, hoje, ws) });
    const tot = totalDia(dia);
    const modoPlantao = chefPlantaoOverride === null ? ehPlantao(dia) : chefPlantaoOverride;
    const { dist, ref, rest, alvo } = contextoChef(dia, meta, tot, modoPlantao);
    const exAtencao = (analiseAtual?.alertasExames || []).map((e) => `${e.titulo}: ${e.valor} ${e.unidade} (${e.acao})`);
    iaChefCache = await sugerirChefIA({
      restante: rest,
      metaRefeicao: alvo.cheia.kcal >= 100 ? alvo.cheia : rest,
      distribuicao: dist,
      despensa: itensDespensa,
      lacunasMicros: analiseAtual?.lacunas || [],
      refeicao: (ref?.nome || 'próxima refeição') + (modoPlantao ? ' (dia de plantão: priorize opções portáteis, rápidas e ricas em proteína)' : ''),
      exames: exAtencao.length ? exAtencao : null,
    });
    gravarCacheIA(chaveChefCache(), iaChefCache);
    desenhar();
  } catch (err) {
    aviso(err.message || 'Erro ao gerar sugestões.');
    desenhar();
  }
}

async function executarComprasIA() {
  if (!(await motorIA())) return aviso('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.');
  const btn = telaEl.querySelector('[data-compras-ia]');
  if (btn) { btn.disabled = true; btn.textContent = 'Analisando despensa…'; }
  try {
    const [diaryRows, peso] = await Promise.all([db.getAll('diary').catch(() => []), pesoAtual().catch(() => 0)]);
    const dossie = montarDossieIntegrado({
      perfil: estado.perfil ? { ...estado.perfil, peso: peso || estado.perfil.peso } : null,
      metas: estado.metas,
      config: estado.config,
      dias: diaryRows,
      despensa: itensDespensa,
      exames: examesCache,
    });
    const exAtencao = (analiseAtual?.alertasExames || []).map((e) => `${e.titulo}: ${e.valor} ${e.unidade}`);
    iaComprasCache = await analisarComprasIA({
      despensa: itensDespensa,
      dossie,
      lacunas: analiseAtual?.lacunas || [],
      exames: exAtencao.length ? exAtencao : null,
    });
    gravarCacheIA(CHAVE_COMPRAS_CACHE, iaComprasCache);
    desenhar();
  } catch (err) {
    aviso(err.message || 'Erro ao analisar despensa.');
    desenhar();
  }
}

async function executarNutriIA() {
  if (!(await motorIA())) return aviso('Entre na sua conta Google no topo do app (ou confira Configurações › IA) para usar a IA.');
  const btn = telaEl.querySelector('[data-nutri-ia]');
  if (btn) { btn.disabled = true; btn.textContent = 'Analisando seu período…'; }
  try {
    const a = analiseAtual;
    iaNutriCache = await analiseNutricionistaIA({
      periodoDias: periodoSaude,
      diasRegistrados: a.nDias,
      qualidadeMedia: a.qualidadeMedia,
      kcalMedia: a.kcalMedia,
      protMedia: a.protMedia,
      protPorKgDia: a.protPorKgDia,
      protMediaRef: a.protMediaRef,
      pctRefeicoesNaMetaProteica: a.pctProtRef,
      fibraMediaG: a.fibraMedia,
      fibraPor1000kcal: a.fibraPor1000,
      sodioMedioMg: a.sodioMedio,
      razaoPotassioSodio: a.razaoKNa,
      gordSatMediaG: a.gordSatMediaG,
      pctKcalGordSat: a.pctKcalGordSat,
      gordTransMediaG: a.gordTransMediaG,
      ultraprocessadosNova4PctKcal: a.novaPctKcal,
      itensUltraprocessados: a.itensUltraprocessados,
      plantasUnicas: a.plantasUnicas,
      plantasSemanaEst: a.plantasSemanaEst,
      aguaMediaMl: a.aguaMediaMl,
      aguaMetaEfsaMl: a.aguaMetaMl,
      alertasExames: (a.alertasExames || []).map((e) => `${e.titulo}: ${e.valor} ${e.unidade} (${e.acao})`),
      lacunas: a.lacunas.map((l) => `${l.nome}: ${l.pct}% da referência`),
      alimentosMaisComidos: a.topAlimentos.map((x) => `${x.nome} (${x.vezes}x)`),
    });
    gravarCacheIA(chaveNutriCache(), iaNutriCache);
    desenhar();
  } catch (err) {
    aviso(err.message || 'Erro na revisão nutricional.');
    desenhar();
  }
}

async function lancarSugestao(chave) {
  const [origem, idxStr] = chave.split(':');
  const idx = Number(idxStr);
  const hoje = chaveData();
  const [dia, peso, ws] = await Promise.all([lerDia(hoje), pesoAtual(), db.getAll('workouts').catch(() => [])]);
  const meta = metaDoDia(estado.metas, hoje, peso, { treino: diaTeveTreino(dia, hoje, ws) });
  const tot = totalDia(dia);
  const modoPlantao = chefPlantaoOverride === null ? ehPlantao(dia) : chefPlantaoOverride;
  const { ref, rest, alvo } = contextoChef(dia, meta, tot, modoPlantao);
  let sug = null;
  if (origem === 'ia') sug = iaChefCache?.[idx];
  else {
    sug = sugerirRefeicoesDespensa(alvo.cheia.kcal >= 100 ? alvo.cheia : rest, itensDespensa, baseAlim, { n: 3, modoPlantao })[idx];
  }
  if (!sug?.itens?.length) return;
  const refId = ref?.id || refeicaoPeloHorario();
  const nomeRef = ref?.nome || estado.config.refeicoes.find((r) => r.id === refId)?.nome || 'Refeição';
  const antes = dia;
  let d = antes;
  for (const x of sug.itens) {
    const item = x.food
      ? criarItem(x.food, Math.round(x.g || 100))
      : { ...criarItemRapido({ nome: `${x.nome} (≈${fmtNum(Math.round(x.g || 100))} g)`, kcal: x.kcal, prot: x.prot, carb: x.carb, gord: x.gord, fibra: x.fibra ?? null, sodio_mg: null }), fonte: 'Chef IA' };
    d = adicionarItem(d, refId, nomeRef, item);
  }
  await gravarDia(d);
  await desenhar();
  aviso(`"${sug.titulo}" lançado em ${nomeRef}.`, { acao: async () => { await gravarDia(antes); await desenhar(); aviso('Lançamento desfeito.'); } });
}
