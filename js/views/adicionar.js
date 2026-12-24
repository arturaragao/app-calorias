// views/adicionar.js — v46 estilo MacroFactor:
// abas Código · Buscar · IA · Rápido · Biblioteca, Favoritos redondos com +, Sugestões das HHh,
// registro em lote (+ -> check com contador kcal/meta e Desfazer) e busca em pílula na base no celular.

import { estado, lerDia, gravarDia, pesoAtual } from '../state.js';
import { ic } from '../icones.js';
import { buscar, unidadePadraoAlimento } from '../foods.js';
import { catalogo, registrarRecente, ehFavorito, avisoKcalMacros } from '../custom.js';
import { criarItem, criarItemRapido, adicionarItem, sugestoesPorHorario, nutrientesPorGramas, resumoLote, aplicarLoteNoDia, ehTreino, totalDia, verificarSodioAlto, mensagemAlertaSodio } from '../diary.js';
import { metaDoDia } from '../goals.js';
import { topo, esc, $, $$, aviso, confirmar, ICONES, vibrar } from '../ui.js';
import { fmtKcal, fmtData, fmtNum, fmtG, chaveData, somarDias, normalizar, lerNumero } from '../utils.js';
import { pareceFrase } from '../frase.js';
import { pesosBusca } from '../inteligencia.js';
import { folhaFrase, lembrarEscolha } from './frase-ui.js';
import { buscarNome } from '../off.js';
import { folhaQuantidade } from './quantidade.js';
import { folhaAlimento } from './alimento-form.js';
import { abrirScanner } from './scanner.js';
import { folhaFotoIA, folhaRotulo, folhaCardapioIA, seloNovaHtml, badgeAlertasHtml, bannersRascunhosIAHtml, retomarRascunhoMidia } from './foto-ia.js';
import { folhaCompletarMicros, montarSeletorEquivalente } from './micros-ui.js';
import { precisaEquivalente, lerEquivalentesKv, salvarEquivalenteKv, chaveEquivalenteItem } from '../micros.js';
import { motorIA, CHAVE_RASCUNHO_ROTULO, limparRascunhoRotulo, lerRascunhosMidia, removerRascunhoMidia } from '../ia.js';
import { estadoVazio } from '../vazio.js';
import { folhaSalvas } from './salvas.js';
import { db } from '../db.js';
import { refeicaoPeloHorario as sugerirRefeicao } from './sugestao.js';
import { folhaGerenciarRecorrentes } from './recorrentes-ui.js';

const LOTE = 30;
const MODOS_TOPO = [
  ['codigo', 'Código'],
  ['buscar', 'Buscar'],
  ['ia', 'IA'],
  ['rapido', 'Rápido'],
  ['biblioteca', 'Biblioteca'],
];
let ultimaBusca = '';
let obsMais = null;
let onTrocouRef = null;

/** Escolhe ícone Lucide do sprite pelo grupo/nome do alimento (sem emoji). */
function iconeGrupo(f) {
  const txt = normalizar(`${f?.grupo || ''} ${f?.nome || ''}`);
  if (/cafe|cha\b|espresso|cappuccino|mate/.test(txt)) return ['coffee', 'gasto'];
  if (/whey|creatina|suplement|proteina|albumina|barra/.test(txt)) return ['zap', 'kcal'];
  if (/fruta|banana|maca|laranja|mamao|melancia|uva|morango|abacate|limao|manga|pera|verdura|legume|salada|brocolis|folha|alface|tomate/.test(txt)) return ['leaf', 'prot'];
  if (/leite|iogurte|agua|suco|bebida|refrigerante|vitamina|shake/.test(txt)) return ['droplet', 'peso'];
  if (/bolo|doce|chocolate|sorvete|biscoito|pudim|brigadeiro|sobremesa/.test(txt)) return ['cake-slice', 'gasto'];
  if (/pao|arroz|macarrao|aveia|tapioca|cuscuz|batata|mandioca|farinha|granola|cereal/.test(txt)) return ['chef-hat', 'carb'];
  if (/frango|carne|bife|peixe|salmao|atum|sardinha|ovo|patinho|tilapia|camarao|porco/.test(txt)) return ['utensils', 'prot'];
  return ['apple', 'kcal'];
}

export async function render(tela) {
  if (obsMais) { obsMais.disconnect(); obsMais = null; }
  if (onTrocouRef) { tela.removeEventListener('trocou-ref', onTrocouRef); onTrocouRef = null; }
  const seqNav = tela?.dataset?.navSeq || '';
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const abaQ = params.get('aba');
  const temOverlay = !!(params.get('falar') || params.get('restaurante') || params.get('foto') || params.get('rotulo') || params.get('scan'));
  tela.dataset.addSemFoco = temOverlay ? '1' : '';
  if (abaQ === 'meus' || abaQ === 'receitas') {
    estado.modoAdicionar = 'biblioteca';
    estado.abaBiblioteca = abaQ;
  } else if (abaQ && MODOS_TOPO.some(([id]) => id === abaQ)) {
    estado.modoAdicionar = abaQ;
  } else {
    // Ao abrir a aba Adicionar diretamente (barra ou + do diário), abre sempre na busca
    estado.modoAdicionar = 'buscar';
  }
  estado.abaBiblioteca ||= 'meus';
  ultimaBusca = '';

  const refs = estado.config.refeicoes;
  if (!estado.refeicaoDoDiario || !refs.some((r) => r.id === estado.refeicaoAlvo)) estado.refeicaoAlvo = sugerirRefeicao(refs);
  estado.refeicaoDoDiario = false;

  const horaAtual = new Date().getHours();
  const [peso, diaHoje] = await Promise.all([pesoAtual().catch(() => 0), lerDia(estado.dataAtual).catch(() => null)]);
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  const metaDia = metaDoDia(estado.metas, estado.dataAtual, peso, { treino: ehTreino(diaHoje) });
  const jaConsumido = diaHoje ? totalDia(diaHoje).kcal : 0;

  // Topo em cápsulas: Voltar | Refeição | kcal da seleção / meta do dia
  topo(`<a class="ico mf-cap-ico" href="#diario" aria-label="Voltar ao diário">${ICONES.voltar}</a>
    <div class="mf-top-caps">
      <label class="mf-cap-ref" aria-label="Refeição de destino">
        ${ic('clock', 'p')}
        <select id="ref-alvo">${refs.map((r) => `<option value="${r.id}" ${r.id === estado.refeicaoAlvo ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</select>
      </label>
      <div class="mf-cap-kcal" id="cap-kcal" aria-live="polite">
        <div class="mf-cap-kcal-bar" id="cap-kcal-bar" style="width:0%"></div>
        <span class="mf-cap-kcal-txt num"><b id="cap-kcal-sel">0</b><span class="mudo"> / ${fmtKcal(metaDia.kcal)} kcal</span></span>
      </div>
    </div>`);

  $('#ref-alvo').onchange = (e) => { estado.refeicaoAlvo = e.target.value; tela.dispatchEvent(new Event('trocou-ref')); };

  // Estrutura com busca no topo (PC) e pílula fixa na base (celular), controlada via CSS
  tela.innerHTML = `
    <div class="add-wrap">
      <div class="add-tabs" role="tablist" aria-label="Modos de registro">
        ${MODOS_TOPO.map(([id, rot]) => `<button type="button" role="tab" data-modo-add="${id}" aria-selected="${id === estado.modoAdicionar}">${rot}</button>`).join('')}
      </div>

      <div id="add-painel-buscar">
        <div id="add-rasc-rotulo"></div>
        <div id="add-favs"></div>
        <div id="add-sug"></div>
        <div class="mudo" id="info" style="margin:6px 0"></div>
        <ul class="lista add-lista" id="res"></ul>
        <div id="mais" style="height:1px"></div>
        <div id="off" hidden><button type="button" class="btn bloco off-btn" data-off-buscar style="margin-top:10px"></button><ul class="lista" id="resoff"></ul></div>
      </div>

      <div id="add-painel-alt" hidden></div>
    </div>

    <div class="add-dock" role="region" aria-label="Busca e confirmação em lote">
      <label class="add-search-pill" aria-label="Buscar alimento ou marca">
        ${ICONES.lupa}
        <input type="search" id="q" placeholder="Buscar alimento ou marca…" aria-label="Buscar alimento ou marca" autocomplete="off" enterkeyhint="search" value="${esc(ultimaBusca)}">
        <button type="button" class="ico add-scan-btn" data-scan aria-label="Ler código de barras">${ICONES.codigo}</button>
      </label>
      <button type="button" class="btn add-cta-lote" id="btn-registrar-lote" disabled hidden>Registrar (0)</button>
    </div>`;

  const deveFocarBusca = estado.modoAdicionar === 'buscar' && !temOverlay;
  const focarBusca = () => {
    if (seqNav && tela.dataset.navSeq !== seqNav) return;
    const inp = $('#q', tela);
    if (!inp || !inp.isConnected || !$('#folha')?.hidden) return;
    try { inp.focus({ preventScroll: true }); } catch { try { inp.focus(); } catch {} }
    if (inp.value) { try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {} }
  };
  if (deveFocarBusca) focarBusca();

  const ini30 = somarDias(chaveData(), -30), ini60 = somarDias(chaveData(), -60);
  let [cat, diaryRows, rascRotulo, rascMidias, eqMapaCache] = await Promise.all([
    catalogo(),
    db.getAll('diary'),
    db.get('kv', CHAVE_RASCUNHO_ROTULO).catch(() => null),
    lerRascunhosMidia(db).catch(() => ({ itens: [] })),
    lerEquivalentesKv(db).catch(() => ({})),
  ]);
  if (seqNav && tela.dataset.navSeq !== seqNav) return;
  const rascBox = $('#add-rasc-rotulo', tela);
  const atualizarBanners = async () => {
    if (!rascBox) return;
    const [rr, rm] = await Promise.all([
      db.get('kv', CHAVE_RASCUNHO_ROTULO).catch(() => null),
      lerRascunhosMidia(db).catch(() => ({ itens: [] })),
    ]);
    rascBox.innerHTML = bannersRascunhosIAHtml(rr, rm);
  };
  if (rascBox) rascBox.innerHTML = bannersRascunhosIAHtml(rascRotulo, rascMidias);

  let diarios60 = diaryRows.map(([, d]) => d).filter((d) => d.data >= ini60);
  let recentesDiario = diarios60.filter((d) => d.data >= ini30);
  let bonus = pesosBusca(diarios60, { refId: estado.refeicaoAlvo, hoje: chaveData() });
  let criadosSet = new Set([...cat.meus.map((f) => f.id), ...cat.recFoods.map((f) => f.id)]);
  let recentesSet = new Set(estado.config.recentes || []);
  let idsSugHora = new Set();

  const atualizarUsoLocal = (diaAtualizado = null) => {
    if (diaAtualizado?.data) {
      diarios60 = [diaAtualizado, ...diarios60.filter((d) => d.data !== diaAtualizado.data)].filter((d) => d.data >= ini60);
      recentesDiario = diarios60.filter((d) => d.data >= ini30);
    }
    bonus = pesosBusca(diarios60, { refId: estado.refeicaoAlvo, hoje: chaveData() });
    criadosSet = new Set([...cat.meus.map((f) => f.id), ...cat.recFoods.map((f) => f.id)]);
    recentesSet = new Set(estado.config.recentes || []);
  };

  // Seleção em lote: foodId -> { food, g, porcao }
  const lote = new Map();
  let lista = [], mostrados = 0, offRes = [];
  let temIAImagem = true;
  motorIA({ comImagem: true }).then((m) => { temIAImagem = !!m; if (estado.modoAdicionar === 'ia') desenharAlt(); }).catch(() => {});

  const q = $('#q', tela), res = $('#res', tela), info = $('#info', tela);
  const btnLote = $('#btn-registrar-lote', tela);

  /** Unidade e quantidade padrão: sempre g (sólidos) ou mL (líquidos); nunca porção. */
  const porcaoPadrao = (f) => unidadePadraoAlimento(f, { ultima: estado.config.ultimaQtd[f.id], tabela: cat.porcoes });

  function atualizarTopoELote() {
    const tot = resumoLote(lote.values());
    const selKcal = Math.round(tot.kcal);
    const numEl = $('#cap-kcal-sel');
    const barEl = $('#cap-kcal-bar');
    if (numEl) numEl.textContent = tot.count ? `+${fmtKcal(selKcal)}` : fmtKcal(jaConsumido);
    if (barEl) {
      const pct = metaDia.kcal > 0 ? Math.min(100, ((jaConsumido + selKcal) / metaDia.kcal) * 100) : 0;
      barEl.style.width = `${pct}%`;
    }
    const capTxt = $('#cap-kcal .mf-cap-kcal-txt');
    if (capTxt) {
      capTxt.innerHTML = tot.count
        ? `<b id="cap-kcal-sel">${fmtKcal(selKcal)}</b><span class="mudo"> / ${fmtKcal(metaDia.kcal)} kcal sel.</span>`
        : `<b id="cap-kcal-sel">${fmtKcal(jaConsumido)}</b><span class="mudo"> / ${fmtKcal(metaDia.kcal)} kcal</span>`;
    }
    btnLote.disabled = !tot.count;
    btnLote.hidden = !tot.count;
    btnLote.textContent = `Registrar (${tot.count})`;
    btnLote.classList.toggle('pronto', tot.count > 0);
  }

  function alternarLote(food) {
    if (!food) return;
    if (lote.has(food.id)) lote.delete(food.id);
    else {
      const p = porcaoPadrao(food);
      lote.set(food.id, { food, g: p.g, porcao: p.porcao });
    }
    vibrar(8);
    atualizarTopoELote();
    redesenharLinhas();
  }

  function linhaAlimento(f) {
    const pu = porcaoPadrao(f);
    const marcado = lote.has(f.id);
    const n = f.kcal == null ? null : nutrientesPorGramas(f, pu.g).n;
    const selos = `${seloNovaHtml(f.nova, { compacto: true, food: f })}${badgeAlertasHtml(f.alertas)}`;
    const marcaRot = f.marca && !String(f.nome || '').toLowerCase().includes(String(f.marca).toLowerCase()) ? ` · ${f.marca}` : '';
    const fonteRot = f.fonte && f.fonte !== 'TACO' ? ` · ${f.fonte}` : '';
    return `<li class="add-row${marcado ? ' sel' : ''}">
      <button type="button" data-id="${esc(f.id)}" class="res">
        <span class="res-txt">
          <span class="nome"><span class="nome-txt">${ehFavorito(f.id) ? ic('star', 'p cheio') + ' ' : ''}${esc(f.nome)}</span>${selos ? `<span class="res-selos">${selos}</span>` : ''}</span>
          ${n
            ? `<span class="mudo num">${esc(pu.rot)} · <b>${fmtKcal(n.kcal)} kcal</b> · P ${fmtG(n.prot)} C ${fmtG(n.carb)} G ${fmtG(n.gord)}${esc(marcaRot)}${esc(fonteRot)}</span>`
            : `<span class="mudo">${ic('triangle-alert', 'p')} sem dados na ${esc(f.fonte || 'fonte')}${esc(marcaRot)}</span>`}
        </span>
      </button>
      <button type="button" class="rapido add-check${marcado ? ' on' : ''}" data-lote="${esc(f.id)}" aria-pressed="${marcado}"
        aria-label="${marcado ? 'Remover' : 'Marcar'} ${esc(f.nome)} (${esc(pu.rot)}) no lote">
        ${marcado ? ic('check', 'p') : ic('plus', 'p')}
      </button>
    </li>`;
  }

  function desenharFavoritos(buscando) {
    const box = $('#add-favs', tela);
    if (!box) return;
    const favs = (estado.config.favoritos || []).map((id) => cat.porId.get(id)).filter(Boolean);
    if (buscando || !favs.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="add-sec-h"><h2>Favoritos</h2><span class="mudo">1 toque</span></div>
      <div class="add-favs-row" role="list" aria-label="Favoritos">${favs.map((f) => {
        const [nomeIc, tom] = iconeGrupo(f);
        const marcado = lote.has(f.id);
        const curto = f.nome.split(',')[0];
        return `<button type="button" role="listitem" class="add-fav-item${marcado ? ' on' : ''}" data-lote="${esc(f.id)}" aria-pressed="${marcado}"
          aria-label="${marcado ? 'Remover' : 'Selecionar'} favorito ${esc(f.nome)}">
          <span class="add-fav-circ tom-${tom}">
            ${ic(nomeIc)}
            <span class="add-fav-plus" aria-hidden="true">${marcado ? ic('check', 'p') : ic('plus', 'p')}</span>
          </span>
          <span class="add-fav-nome">${esc(curto)}</span>
        </button>`;
      }).join('')}</div>`;
  }

  function desenharSugestoes(buscando) {
    const el = $('#add-sug', tela);
    if (!el) return;
    if (buscando) { idsSugHora = new Set(); el.innerHTML = ''; return; }
    const porHora = sugestoesPorHorario(recentesDiario, horaAtual, { janelaH: 1, diasMax: 30, hoje: chaveData(), limite: 6 })
      .map((s) => cat.porId.get(s.foodId)).filter(Boolean);
    idsSugHora = new Set(porHora.map((f) => f.id));
    const hh = `${String(horaAtual).padStart(2, '0')}h`;
    const temRecentesRest = (estado.config.recentes || []).some((id) => !idsSugHora.has(id) && cat.porId.has(id));
    if (porHora.length) {
      el.innerHTML = `<div class="add-sec-h"><h2>Sugestões das ${hh}</h2><span class="mudo">${porHora.length} ${porHora.length === 1 ? 'item' : 'itens'}</span></div>
        <ul class="lista add-lista">${porHora.map(linhaAlimento).join('')}</ul>
        ${temRecentesRest ? '<div class="add-sec-h" style="margin-top:10px"><h2>Recentes</h2></div>' : ''}`;
    } else if (temRecentesRest) {
      el.innerHTML = `<div class="add-sec-h"><h2>Recentes</h2><span class="mudo">seus últimos lançamentos</span></div>`;
    } else {
      el.innerHTML = '';
    }
  }

  const desenharLote = () => {
    const fatia = lista.slice(mostrados, mostrados + LOTE);
    res.insertAdjacentHTML('beforeend', fatia.map(linhaAlimento).join(''));
    mostrados += fatia.length;
  };

  function redesenharLinhas() {
    const buscando = !!q.value.trim();
    desenharFavoritos(buscando);
    desenharSugestoes(buscando);
    res.innerHTML = lista.slice(0, mostrados).map(linhaAlimento).join('');
  }

  const pesquisar = () => {
    ultimaBusca = q.value;
    const buscando = !!q.value.trim();
    if (buscando && estado.modoAdicionar !== 'buscar') {
      estado.modoAdicionar = 'buscar';
      atualizarAbas();
    }
    desenharFavoritos(buscando);
    desenharSugestoes(buscando);
    if (buscando) {
      lista = buscar(cat.indice, q.value, {
        limite: 500,
        criados: criadosSet,
        prioridade: recentesSet,
        bonus,
        sinonimos: cat.porcoes?.sinonimos,
        escolha: estado.config.escolhas?.[normalizar(q.value)],
      });
      info.innerHTML = (pareceFrase(q.value) ? `<button type="button" class="btn bloco suave frase-btn" data-frase>${ic('sparkles')} Lançar como frase: “${esc(q.value.trim())}”</button>` : '')
        + (lista.length ? `${lista.length} resultado(s)` : 'Nada encontrado. Tente outra palavra ou adicione em Biblioteca.');
    } else {
      lista = (estado.config.recentes || []).filter((id) => !idsSugHora.has(id)).map((id) => cat.porId.get(id)).filter(Boolean);
      const temAlgo = lista.length > 0 || idsSugHora.size > 0;
      info.innerHTML = temAlgo ? '' : estadoVazio('relogio', 'Nada recente ainda', 'Busque um alimento abaixo ou use os favoritos e as abas do topo.');
    }
    res.innerHTML = ''; mostrados = 0;
    desenharLote();
    $('#off', tela).hidden = !buscando;
    $('[data-off-buscar]', tela).innerHTML = `${ic('search', 'p')} <span>Buscar “<b>${esc(q.value.trim())}</b>” no Open Food Facts</span>`;
    $('#resoff', tela).innerHTML = '';
    offRes = [];
  };

  function atualizarAbas() {
    $$('[data-modo-add]', tela).forEach((b) => b.setAttribute('aria-selected', b.dataset.modoAdd === estado.modoAdicionar));
    const ehBuscar = estado.modoAdicionar === 'buscar';
    $('#add-painel-buscar', tela).hidden = !ehBuscar;
    $('#add-painel-alt', tela).hidden = ehBuscar;
    if (!ehBuscar) desenharAlt();
  }

  function desenharAlt() {
    const box = $('#add-painel-alt', tela);
    const modo = estado.modoAdicionar;
    if (modo === 'codigo') {
      box.innerHTML = `<div class="card add-alt-card">
        <span class="add-alt-ico">${ICONES.codigo}</span>
        <h2>Leitor de código de barras</h2>
        <p class="mudo">Aponte a câmera para o código do produto. Se não existir no Open Food Facts, o app lê o rótulo.</p>
        <button type="button" class="btn prim bloco" data-scan>Abrir câmera</button>
      </div>`;
      return;
    }
    if (modo === 'ia') {
      box.innerHTML = `<div class="card add-alt-grid">
        <button type="button" class="add-ia-tile" data-foto-ia>${ICONES.camera}<b>Foto do prato</b><small class="mudo">Estima itens e porções</small></button>
        <button type="button" class="add-ia-tile" data-texto-ia>${ic('mic')}<b>Falar / texto</b><small class="mudo">Descreva o que comeu</small></button>
        <button type="button" class="add-ia-tile" data-rotulo>${ic('tag')}<b>Ler rótulo</b><small class="mudo">Tabela nutricional</small></button>
        ${temIAImagem ? `<button type="button" class="add-ia-tile" data-cardapio-ia>${ic('clipboard-list')}<b>Cardápio / receita</b><small class="mudo">Foto ou lista de itens</small></button>` : ''}
      </div>`;
      return;
    }
    if (modo === 'rapido') {
      const refAtual = refs.find((r) => r.id === estado.refeicaoAlvo)?.nome || 'Refeição';
      box.innerHTML = `<form class="card add-rap-form" id="form-rapido" novalidate>
        <h2>Adição rápida · ${esc(refAtual)}</h2>
        <label class="campo"><span>Descrição (opcional)</span><input type="text" name="nome" placeholder="Ex.: Almoço fora"></label>
        <div class="grade2">
          <label class="campo"><span>Calorias (kcal)</span><input type="text" inputmode="decimal" name="kcal" placeholder="0" required></label>
          <label class="campo"><span>Proteína (g)</span><input type="text" inputmode="decimal" name="prot" placeholder="0"></label>
          <label class="campo"><span>Carboidrato (g)</span><input type="text" inputmode="decimal" name="carb" placeholder="0"></label>
          <label class="campo"><span>Gordura (g)</span><input type="text" inputmode="decimal" name="gord" placeholder="0"></label>
        </div>
        <details class="rot-detalhe" id="rap-eq-det"><summary>Equivalente TBCA/TACO para micronutrientes (opcional)</summary>
          <div id="rap-eq-slot" style="padding-top:4px"></div>
        </details>
        <p class="mudo" id="rap-aviso" style="margin:0"></p>
        <p class="erro" id="rap-erro" style="margin:0"></p>
        <button class="btn prim bloco">Registrar agora</button>
      </form>`;
      const form = $('#form-rapido', box);
      let ctrlRapEq = null;
      const eqDet = $('#rap-eq-det', box);
      const eqSlot = $('#rap-eq-slot', box);
      const lerProdRap = () => ({
        nome: form.nome.value.trim(),
        kcal: lerNumero(form.kcal.value),
        prot: lerNumero(form.prot.value) || 0,
        carb: lerNumero(form.carb.value) || 0,
        gord: lerNumero(form.gord.value) || 0,
      });
      eqDet?.addEventListener('toggle', () => {
        if (!eqDet.open || ctrlRapEq) return;
        ctrlRapEq = montarSeletorEquivalente(eqSlot, {
          produto: lerProdRap(),
          base: cat.base,
          preselecionar: false,
        });
      });
      const conferir = (e) => {
        if (e?.target?.closest('[data-eq-busca]')) return;
        const p = lerProdRap();
        const av = avisoKcalMacros(p);
        $('#rap-aviso', box).textContent = av || '';
        if (ctrlRapEq) ctrlRapEq.atualizarProduto(p);
      };
      form.oninput = conferir;
      form.onsubmit = async (e) => {
        e.preventDefault();
        const kcal = lerNumero(form.kcal.value);
        if (!(kcal >= 0 && kcal <= 10000)) { $('#rap-erro', box).textContent = 'Informe calorias válidas.'; return; }
        const item = criarItemRapido({
          nome: form.nome.value.trim() || 'Adição rápida',
          kcal, prot: lerNumero(form.prot.value) || 0,
          carb: lerNumero(form.carb.value) || 0, gord: lerNumero(form.gord.value) || 0,
        });
        const eqReg = ctrlRapEq ? ctrlRapEq.getRegistro() : null;
        if (eqReg) {
          item.g = 100;
          item.por100 = {
            kcal: item.n.kcal, prot: item.n.prot, carb: item.n.carb, gord: item.n.gord,
            fibra: item.n.fibra, sodio_mg: item.n.sodio_mg,
            micEq: eqReg.micEq,
            equivalenteRef: { id: eqReg.id, nome: eqReg.nome, fonte: eqReg.fonte, escolhidoPor: eqReg.escolhidoPor, resumoEscala: eqReg.resumoEscala },
          };
          const chEq = chaveEquivalenteItem(item);
          if (chEq) await salvarEquivalenteKv(db, chEq, eqReg).catch(() => {});
        }
        const antes = await lerDia(estado.dataAtual);
        const ref = refs.find((r) => r.id === estado.refeicaoAlvo);
        const depois = adicionarItem(antes, ref.id, ref.nome, item);
        await gravarDia(depois);
        const sodioAl = verificarSodioAlto(antes, depois, { adicionados: [item] });
        vibrar(12);
        form.reset();
        if (eqDet) eqDet.open = false;
        ctrlRapEq = null;
        if (eqSlot) eqSlot.innerHTML = '';
        $('#rap-aviso', box).textContent = '';
        $('#rap-erro', box).textContent = '';
        aviso(`${item.nome} (${fmtKcal(item.n.kcal)} kcal) → ${ref.nome}`, {
          sub: mensagemAlertaSodio(sodioAl),
          ms: sodioAl ? 5000 : 3000,
          acao: async () => { await gravarDia(antes); aviso('Desfeito'); },
        });
      };
      return;
    }
    if (modo === 'biblioteca') {
      const sub = estado.abaBiblioteca || 'meus';
      const itens = [...(sub === 'meus' ? cat.meus : cat.recFoods)].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      const semEq = sub === 'meus' ? cat.meus.filter((f) => precisaEquivalente(f, eqMapaCache)).length : 0;
      box.innerHTML = `<div class="acoes-rolar" style="margin:2px 0 8px">
          <button type="button" class="btn peq suave" data-novo-alim>+ Novo alimento</button>
          <a class="btn peq suave" href="#receita">+ Nova receita</a>
          <button type="button" class="btn peq suave" data-salvas>${ic('star')} Refeições salvas</button>
          <button type="button" class="btn peq suave" data-recorrentes>${ic('rotate-ccw', 'p')} Recorrentes</button>
          ${sub === 'meus' && cat.meus.length ? `<button type="button" class="btn peq suave" data-completar-micros>${ic('layers', 'p')} Completar micronutrientes${semEq ? ` (${semEq})` : ''}</button>` : ''}
        </div>
        <div class="seg" style="margin-bottom:8px">
          <button type="button" data-bib-sub="meus" aria-pressed="${sub === 'meus'}">Meus alimentos (${cat.meus.length})</button>
          <button type="button" data-bib-sub="receitas" aria-pressed="${sub === 'receitas'}">Receitas (${cat.recFoods.length})</button>
        </div>
        ${itens.length
          ? `<ul class="lista add-lista">${itens.map(linhaAlimento).join('')}</ul>`
          : estadoVazio('caderno', sub === 'meus' ? 'Nenhum alimento seu' : 'Nenhuma receita', sub === 'meus' ? 'Crie alimentos com rótulos ou suplementos.' : 'Monte uma receita para lançar por porção.')}`;
    }
  }

  async function buscarOFF() {
    const termo = q.value.trim();
    if (termo.length < 3) return aviso('Digite ao menos 3 letras.');
    const ul = $('#resoff', tela);
    ul.innerHTML = '<li class="mudo" style="padding:10px 0">Buscando no Open Food Facts…</li>';
    try {
      offRes = await buscarNome(termo);
      ul.innerHTML = offRes.length ? offRes.map((f, i) => `<li class="off-row"><button type="button" data-off="${i}"><span class="off-txt"><span class="nome">${esc(f.nome)}</span>
        <span class="mudo">Open Food Facts${f.falta.length ? ' · dados parciais' : ''}</span></span>
        <span class="num off-kcal"><b>${fmtKcal(f.kcal)}</b> <span class="mudo">kcal/100 g</span></span></button></li>`).join('')
        : '<li class="mudo" style="padding:10px 0">Nada encontrado no Open Food Facts.</li>';
    } catch (e) {
      console.warn(e);
      ul.innerHTML = '<li class="mudo" style="padding:10px 0">Open Food Facts indisponível (sem internet ou bloqueado).</li>';
    }
  }

  async function registrarLote() {
    if (!lote.size) return;
    const ref = refs.find((r) => r.id === estado.refeicaoAlvo);
    const { count, kcal, itens } = resumoLote(lote.values());
    const antes = await lerDia(estado.dataAtual);
    const depois = aplicarLoteNoDia(antes, ref.id, ref.nome, itens);
    await gravarDia(depois);
    const sodioAl = verificarSodioAlto(antes, depois, { adicionados: itens });
    for (const { food } of lote.values()) registrarRecente(food.id);
    atualizarUsoLocal(depois);
    const selN = count;
    lote.clear();
    vibrar(14);
    atualizarTopoELote();
    redesenharLinhas();
    aviso(`${selN} ${selN === 1 ? 'alimento' : 'alimentos'} (${fmtKcal(kcal)} kcal) → ${ref.nome}`, {
      sub: mensagemAlertaSodio(sodioAl),
      ms: sodioAl ? 5000 : 3000,
      acao: async () => { await gravarDia(antes); aviso('Desfeito'); },
    });
  }

  async function lancar(food, { g, porcao, refId, planejado }) {
    const ref = refs.find((r) => r.id === refId);
    const item = criarItem(food, g, porcao);
    if (planejado) item.planejado = true;
    const antes = await lerDia(estado.dataAtual);
    const depois = adicionarItem(antes, refId, ref.nome, item);
    await gravarDia(depois);
    const sodioAl = verificarSodioAlto(antes, depois, { adicionados: [item] });
    estado.refeicaoAlvo = refId;
    const sel = $('#ref-alvo');
    if (sel) sel.value = refId;
    registrarRecente(food.id);
    atualizarUsoLocal(depois);
    vibrar(12);
    aviso(`${food.nome} (${fmtKcal(item.n.kcal)} kcal) → ${ref.nome}${planejado ? ' (planejado)' : ''}`, {
      sub: mensagemAlertaSodio(sodioAl),
      ms: sodioAl ? 5000 : 3000,
      acao: async () => { await gravarDia(antes); atualizarUsoLocal(antes); aviso('Desfeito'); },
    });
    if (!q.value.trim() && estado.modoAdicionar === 'buscar') pesquisar();
  }

  function abrir(food) {
    folhaQuantidade(food, {
      refId: estado.refeicaoAlvo,
      aoMudarCatalogo: recarregar,
      aoConfirmar: (qtd) => lancar(food, qtd),
    });
  }

  const recarregar = async () => {
    [cat, eqMapaCache] = await Promise.all([catalogo(), lerEquivalentesKv(db).catch(() => ({}))]);
    atualizarUsoLocal();
    pesquisar();
    if (estado.modoAdicionar === 'biblioteca') desenharAlt();
  };

  let timerBusca = null;
  q.addEventListener('input', () => {
    clearTimeout(timerBusca);
    if (!q.value.trim()) { pesquisar(); return; }
    timerBusca = setTimeout(() => { if (q.isConnected) pesquisar(); }, 70);
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && q.value.trim().length >= 3) {
      clearTimeout(timerBusca);
      pesquisar();
      if (!lista.length) { e.preventDefault(); buscarOFF(); }
    }
  });
  onTrocouRef = () => {
    atualizarUsoLocal();
    if (q.value.trim()) pesquisar();
    else desenharSugestoes(false);
    if (estado.modoAdicionar === 'rapido') desenharAlt();
  };
  tela.addEventListener('trocou-ref', onTrocouRef);

  btnLote.onclick = registrarLote;

  tela.onclick = (e) => {
    const tab = e.target.closest('[data-modo-add]');
    if (tab) {
      const m = tab.dataset.modoAdd;
      if (m === 'codigo') {
        estado.modoAdicionar = 'codigo';
        atualizarAbas();
        abrirScanner({ aoAlimento: async (f) => { await recarregar(); abrir(f); } });
        return;
      }
      estado.modoAdicionar = m;
      atualizarAbas();
      return;
    }
    const bib = e.target.closest('[data-bib-sub]');
    if (bib) { estado.abaBiblioteca = bib.dataset.bibSub; desenharAlt(); return; }
    if (e.target.closest('[data-foto-ia]')) return folhaFotoIA({ refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
    if (e.target.closest('[data-cardapio-ia]')) return folhaCardapioIA({ refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
    if (e.target.closest('[data-texto-ia]')) return folhaFrase({ refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
    if (e.target.closest('[data-frase]')) return folhaFrase({ texto: q.value, refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
    if (e.target.closest('[data-salvas]')) return folhaSalvas({ refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
    if (e.target.closest('[data-recorrentes]')) return folhaGerenciarRecorrentes();
    if (e.target.closest('[data-rotulo]')) return folhaRotulo({ aoSalvar: async (f) => { await recarregar(); abrir(f); } });
    if (e.target.closest('[data-continuar-rotulo]')) return folhaRotulo({ continuar: true, aoSalvar: async (f) => { await atualizarBanners(); await recarregar(); abrir(f); } });
    if (e.target.closest('[data-descartar-rotulo]')) {
      (async () => {
        if (!(await confirmar('Descartar todas as fotos e campos deste rascunho de rótulo?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
        await limparRascunhoRotulo(db).catch(() => {});
        await atualizarBanners();
        aviso('Rascunho descartado');
      })();
      return;
    }
    const contMid = e.target.closest('[data-continuar-midia]');
    if (contMid) return retomarRascunhoMidia(contMid.dataset.continuarMidia, { aoLancar: atualizarBanners, aoDescartar: atualizarBanners });
    const descMid = e.target.closest('[data-descartar-midia]');
    if (descMid) {
      (async () => {
        if (!(await confirmar('Descartar as fotos salvas deste rascunho?', { titulo: 'Descartar rascunho', ok: 'Descartar', perigo: true }))) return;
        await removerRascunhoMidia(db, descMid.dataset.descartarMidia).catch(() => {});
        await atualizarBanners();
        aviso('Rascunho descartado');
      })();
      return;
    }
    if (e.target.closest('[data-novo-alim]')) return folhaAlimento(null, { aoSalvar: recarregar });
    if (e.target.closest('[data-completar-micros]')) return folhaCompletarMicros({ aoSalvar: recarregar });
    if (e.target.closest('[data-scan]')) return abrirScanner({ aoAlimento: async (f) => { await recarregar(); abrir(f); } });
    if (e.target.closest('[data-off-buscar]')) return buscarOFF();

    const offBtn = e.target.closest('[data-off]');
    if (offBtn) {
      return folhaAlimento(null, {
        prefill: offRes[Number(offBtn.dataset.off)], titulo: 'Revisar e salvar',
        nota: 'Dados do Open Food Facts: confira com o rótulo. Ao salvar, fica em Meus alimentos e funciona offline.',
        aoSalvar: async (f) => { await recarregar(); abrir(f); },
      });
    }

    const lt = e.target.closest('[data-lote]');
    if (lt) {
      e.stopPropagation();
      const food = cat.porId.get(lt.dataset.lote);
      if (food && q.value.trim() && !lote.has(food.id)) lembrarEscolha(q.value, food.id);
      alternarLote(food);
      if (estado.modoAdicionar === 'biblioteca') desenharAlt();
      return;
    }

    const b = e.target.closest('[data-id]');
    if (!b) return;
    const food = cat.porId.get(b.dataset.id);
    if (!food) return;
    if (q.value.trim()) lembrarEscolha(q.value, food.id);
    abrir(food);
  };

  pesquisar();
  atualizarAbas();
  atualizarTopoELote();

  if (params.get('q')) {
    history.replaceState(null, '', '#adicionar');
    q.value = params.get('q'); pesquisar();
  }
  if (deveFocarBusca) requestAnimationFrame(focarBusca);
  if (params.get('falar')) {
    history.replaceState(null, '', '#adicionar');
    folhaFrase({ ditarJa: true, refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
  }
  if (params.get('restaurante')) {
    history.replaceState(null, '', '#adicionar');
    import('./restaurante.js').then((m) => m.folhaRestaurante({ refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } }));
  }
  if (params.get('foto')) {
    history.replaceState(null, '', '#adicionar');
    folhaFotoIA({ refId: estado.refeicaoAlvo, aoLancar: () => { location.hash = '#diario'; } });
  }
  if (params.get('rotulo')) {
    history.replaceState(null, '', '#adicionar');
    folhaRotulo({ aoSalvar: async (f) => { await recarregar(); abrir(f); } });
  }
  if (params.get('scan')) {
    history.replaceState(null, '', '#adicionar');
    abrirScanner({ aoAlimento: async (f) => { await recarregar(); abrir(f); } });
  }

  const sentinela = $('#mais', tela);
  if (sentinela) {
    obsMais = new IntersectionObserver((ent) => {
      if (!sentinela.isConnected) { obsMais?.disconnect(); obsMais = null; return; }
      if (ent[0].isIntersecting && mostrados < lista.length) desenharLote();
    });
    obsMais.observe(sentinela);
  }
}
